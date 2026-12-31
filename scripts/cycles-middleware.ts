import { spawn, execFile, type ChildProcess } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import fsSync from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import type { ServerResponse } from 'node:http'
import type { Connect } from 'vite'
import { readJsonBody } from './pipeline-middleware.ts'

const execFileAsync = promisify(execFile)

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const STUDIO_ROOT = path.resolve(__dirname, '..')
const RENDER_CYCLES_SCRIPT = path.join(__dirname, 'render-cycles.py')
const CYCLES_CACHE_ROOT = path.join(STUDIO_ROOT, '.cycles-cache')

interface CyclesManifest {
  engine: string
  device: string
  blenderVersion: string
  frames: string[]
  durationMs: number
}

interface CyclesJobRecord {
  jobId: string
  objectId: string
  mode: 'still' | 'turntable'
  totalFrames: number
  transparentBg: boolean
  startedAtMs: number
  finishedAtMs?: number
  state: 'running' | 'done' | 'error' | 'cancelled'
  error?: string
  device?: string
  blenderVersion?: string
  durationMs?: number
  jobDir: string
  outDir: string
  process?: ChildProcess
}

const activeJobs = new Map<string, CyclesJobRecord>()

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(payload))
}

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const n = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, Math.round(n)))
}

function clampFloat(raw: unknown, fallback: number, min: number, max: number): number {
  const n = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, n))
}

function parseQuery(rawUrl: string | undefined): URLSearchParams {
  const idx = (rawUrl ?? '').indexOf('?')
  return new URLSearchParams(idx >= 0 ? (rawUrl ?? '').slice(idx + 1) : '')
}

function sanitizeJobId(raw: string | null): string | null {
  if (!raw) return null
  const clean = raw.replace(/[^a-zA-Z0-9_-]+/g, '')
  return clean.length >= 6 ? clean : null
}

export function normalizeCyclesRenderConfig(body: Record<string, unknown>) {
  const rawId = typeof body.objectId === 'string' ? body.objectId : 'studio-object'
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'studio-object'
  const mode: 'still' | 'turntable' = body.mode === 'turntable' ? 'turntable' : 'still'
  const transparentRaw = body.transparentBg ?? body.transparent
  const frameCountRaw = body.turntableFrames ?? body.frameCount
  const defaultExposure =
    safeId === 'skytrack-pipeline-frosted-ref' ||
    safeId === 'holographic-earth-globe-frosted'
      ? 0.0
      : 0.35

  return {
    safeId,
    config: {
      objectId: safeId,
      viewportWidth: clampInt(body.viewportWidth, 1280, 320, 5120),
      viewportHeight: clampInt(body.viewportHeight, 800, 240, 3600),
      samples: clampInt(body.samples, 48, 8, 256),
      mode,
      turntableFrames: mode === 'turntable' ? clampInt(frameCountRaw, 24, 4, 120) : 1,
      center: Array.isArray(body.center) ? body.center : undefined,
      boundRadius:
        typeof body.boundRadius === 'number' && Number.isFinite(body.boundRadius)
          ? body.boundRadius
          : undefined,
      backdropColor: typeof body.backdropColor === 'string' ? body.backdropColor : '#eef0f4',
      exposure: clampFloat(body.exposure, defaultExposure, -5.0, 5.0),
      transparentBg: Boolean(transparentRaw),
      groundShadow: body.groundShadow !== false,
      camera: body.camera && typeof body.camera === 'object' ? body.camera : undefined,
      upgradeFrostedMaterials:
        body.upgradeFrostedMaterials === undefined ? true : Boolean(body.upgradeFrostedMaterials),
    },
  }
}

async function resolveBlenderBinary(): Promise<string | null> {
  const candidates = [
    process.env.BLENDER_BIN,
    '/Applications/Blender.app/Contents/MacOS/Blender',
    '/opt/homebrew/bin/blender',
    '/usr/local/bin/blender',
  ].filter((c): c is string => Boolean(c))

  for (const binPath of candidates) {
    try {
      await fs.access(binPath)
      return binPath
    } catch {
      // keep probing candidates
    }
  }

  try {
    const { stdout } = await execFileAsync('which', ['blender'])
    const found = stdout.trim()
    if (found) return found
  } catch {
    // blender not on PATH
  }
  return null
}

async function readBlenderVersion(blenderBin: string): Promise<string | undefined> {
  try {
    const { stdout } = await execFileAsync(blenderBin, ['--version'], { timeout: 10000 })
    const firstLine = stdout.split('\n')[0]?.trim()
    return firstLine || undefined
  } catch {
    return undefined
  }
}

async function resolveJobDir(jobId: string): Promise<{ jobDir: string; outDir: string } | null> {
  const rec = activeJobs.get(jobId)
  if (rec) return { jobDir: rec.jobDir, outDir: rec.outDir }
  const jobDir = path.join(CYCLES_CACHE_ROOT, jobId)
  const outDir = path.join(jobDir, 'out')
  try {
    await fs.access(outDir)
    return { jobDir, outDir }
  } catch {
    return null
  }
}

async function listRenderedFrames(outDir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(outDir)
    return entries
      .filter(name => /^frame_\d+\.png$/.test(name))
      .sort()
  } catch {
    return []
  }
}

async function resolveBinary(name: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('which', [name], { timeout: 5000 })
    const found = stdout.trim()
    return found || null
  } catch {
    return null
  }
}

let cachedFfmpegWebpEncoder: 'libwebp_anim' | 'libwebp' | null | undefined

async function detectFfmpegWebpEncoder(): Promise<'libwebp_anim' | 'libwebp' | null> {
  if (cachedFfmpegWebpEncoder !== undefined) return cachedFfmpegWebpEncoder
  try {
    const { stdout } = await execFileAsync('ffmpeg', ['-hide_banner', '-encoders'], {
      timeout: 10_000,
      maxBuffer: 4 * 1024 * 1024,
    })
    if (/\blibwebp_anim\b/.test(stdout)) {
      cachedFfmpegWebpEncoder = 'libwebp_anim'
    } else if (/\blibwebp\b/.test(stdout)) {
      cachedFfmpegWebpEncoder = 'libwebp'
    } else {
      cachedFfmpegWebpEncoder = null
    }
  } catch {
    cachedFfmpegWebpEncoder = null
  }
  return cachedFfmpegWebpEncoder
}

function buildFrameUrl(jobId: string, filename: string): string {
  return `./api/cycles-frame?id=${encodeURIComponent(jobId)}&name=${encodeURIComponent(filename)}`
}

async function readPngSize(filePath: string): Promise<{ width: number; height: number } | null> {
  try {
    const fd = await fs.open(filePath, 'r')
    try {
      const header = Buffer.alloc(24)
      await fd.read(header, 0, 24, 0)
      if (header.toString('hex', 0, 8) !== '89504e470d0a1a0a') return null
      return {
        width: header.readUInt32BE(16),
        height: header.readUInt32BE(20),
      }
    } finally {
      await fd.close()
    }
  } catch {
    return null
  }
}

async function buildScrollHtmlBundle(options: {
  title: string
  framePaths: string[]
  durationSec: number
  transparentBg: boolean
  tmpDir: string
}): Promise<string> {
  const cwebpPath = await resolveBinary('cwebp')
  const dataUris: string[] = []

  for (let i = 0; i < options.framePaths.length; i++) {
    const src = options.framePaths[i]
    if (cwebpPath) {
      const dst = path.join(options.tmpDir, `scroll_${String(i).padStart(3, '0')}.webp`)
      try {
        await execFileAsync(
          cwebpPath,
          ['-quiet', '-q', '82', '-alpha_q', '90', '-m', '4', src, '-o', dst],
          { timeout: 30_000 }
        )
        const buf = await fs.readFile(dst)
        dataUris.push(`data:image/webp;base64,${buf.toString('base64')}`)
        continue
      } catch {
        // Fallback to raw PNG below
      }
    }
    const pngBuf = await fs.readFile(src)
    dataUris.push(`data:image/png;base64,${pngBuf.toString('base64')}`)
  }

  const safeTitle = options.title.replace(/[&<>"']/g, ch =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch
  )
  const scrollVh = Math.max(260, Math.round(options.durationSec * 85))
  const defaultTheme = options.transparentBg ? 'light' : 'studio'
  const framesJson = JSON.stringify(dataUris)

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${safeTitle} — Scroll Turntable</title>
<style>
  :root {
    --bg: ${defaultTheme === 'light' ? '#f5f7fa' : '#eef0f4'};
    --fg: #111827;
    --muted: #6b7280;
    --card: rgba(255,255,255,0.88);
    --border: rgba(17,24,39,0.1);
    --accent: #7357ff;
  }
  [data-bg="dark"] {
    --bg: #0f1117;
    --fg: #f3f4f6;
    --muted: #9ca3af;
    --card: rgba(20,24,34,0.86);
    --border: rgba(255,255,255,0.14);
  }
  [data-bg="checker"] {
    --bg: #e5e7eb;
    --fg: #111827;
    --muted: #4b5563;
    --card: rgba(255,255,255,0.92);
    --border: rgba(17,24,39,0.12);
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: var(--bg); color: var(--fg); }
  body[data-bg="checker"] .stage {
    background-color: #f3f4f6;
    background-image: linear-gradient(45deg, #d1d5db 25%, transparent 25%),
      linear-gradient(-45deg, #d1d5db 25%, transparent 25%),
      linear-gradient(45deg, transparent 75%, #d1d5db 75%),
      linear-gradient(-45deg, transparent 75%, #d1d5db 75%);
    background-size: 24px 24px;
    background-position: 0 0, 0 12px, 12px -12px, -12px 0;
  }
  .scroll-track { height: ${scrollVh}vh; position: relative; }
  .stage {
    position: sticky; top: 0; width: 100%; height: 100vh;
    display: flex; align-items: center; justify-content: center;
    background: var(--bg); overflow: hidden; user-select: none; touch-action: pan-y;
    transition: background-color 180ms ease;
  }
  canvas { display: block; width: 100%; height: 100%; }
  .header-pill {
    position: fixed; top: 16px; left: 16px; z-index: 10;
    padding: 8px 12px; border-radius: 999px;
    background: var(--card); border: 1px solid var(--border);
    backdrop-filter: blur(12px); font-size: 12px; font-weight: 600;
    display: flex; align-items: center; gap: 8px;
  }
  .header-pill span { font-weight: 400; color: var(--muted); }
  .dock {
    position: fixed; bottom: 18px; left: 50%; transform: translateX(-50%); z-index: 10;
    padding: 7px 12px; border-radius: 999px;
    background: var(--card); border: 1px solid var(--border);
    backdrop-filter: blur(12px); display: flex; align-items: center; gap: 10px;
    box-shadow: 0 8px 30px rgba(0,0,0,0.08);
    font-size: 12px; white-space: nowrap;
  }
  button {
    appearance: none; border: 1px solid var(--border); background: transparent;
    color: var(--fg); border-radius: 999px; padding: 4px 10px;
    font: inherit; font-size: 11px; font-weight: 600; cursor: pointer;
  }
  button:hover { border-color: var(--accent); color: var(--accent); }
  button.active { background: var(--accent); border-color: var(--accent); color: #fff; }
  .bar { width: 120px; height: 4px; border-radius: 999px; background: rgba(128,128,128,0.25); overflow: hidden; }
  .bar-fill { height: 100%; width: 0%; background: var(--accent); }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums; min-width: 78px; text-align: right; }
  .loader { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; background: var(--bg); z-index: 20; font-size: 13px; color: var(--muted); transition: opacity 250ms ease; }
  .loader.done { opacity: 0; pointer-events: none; }
</style>
</head>
<body data-bg="${defaultTheme}">
  <div class="loader" id="loader">Loading frames…</div>
  <div class="header-pill">${safeTitle} <span>${dataUris.length}f · Scroll to rotate</span></div>
  <div class="scroll-track">
    <div class="stage" id="stage">
      <canvas id="cv"></canvas>
    </div>
  </div>
  <div class="dock">
    <button id="playBtn" type="button">Play</button>
    <div class="bar"><div class="bar-fill" id="fill"></div></div>
    <span class="mono" id="readout">1/${dataUris.length} · 0°</span>
    <button id="bgLight" type="button" class="${defaultTheme === 'light' ? 'active' : ''}">Light</button>
    <button id="bgDark" type="button">Dark</button>
    <button id="bgCheck" type="button">Grid</button>
  </div>
<script>
(() => {
  const FRAMES = ${framesJson};
  const DURATION_MS = ${Math.round(options.durationSec * 1000)};
  const total = FRAMES.length;
  const images = new Array(total);
  const canvas = document.getElementById('cv');
  const ctx = canvas.getContext('2d');
  const loader = document.getElementById('loader');
  const fill = document.getElementById('fill');
  const readout = document.getElementById('readout');
  const playBtn = document.getElementById('playBtn');
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let loaded = 0;
  let current = 0;
  let target = 0;
  let lastIdx = -1;
  let playing = false;
  let playStart = 0;

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    lastIdx = -1;
    draw(Math.round(current));
  }

  function draw(idx) {
    const wrapped = ((idx % total) + total) % total;
    const img = images[wrapped];
    if (!img || !img.complete || !img.naturalWidth) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    ctx.clearRect(0, 0, vw, vh);
    const scale = Math.min(vw / img.naturalWidth, vh / img.naturalHeight) * 0.94;
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    ctx.drawImage(img, (vw - dw) / 2, (vh - dh) / 2, dw, dh);
    const deg = Math.round((wrapped / total) * 360);
    fill.style.width = ((wrapped / Math.max(1, total - 1)) * 100).toFixed(1) + '%';
    readout.textContent = (wrapped + 1) + '/' + total + ' · ' + deg + '°';
  }

  function syncFromScroll() {
    if (playing) return;
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const p = Math.max(0, Math.min(1, window.scrollY / maxScroll));
    target = p * Math.max(0, total - 1);
  }

  function tick(now) {
    if (playing && !reducedMotion) {
      const elapsed = (now - playStart) % DURATION_MS;
      current = (elapsed / DURATION_MS) * total;
      target = current;
      const idx = Math.floor(current) % total;
      if (idx !== lastIdx) { lastIdx = idx; draw(idx); }
    } else {
      const diff = target - current;
      if (Math.abs(diff) > 0.004) {
        current += reducedMotion ? diff : diff * 0.14;
      } else {
        current = target;
      }
      const idx = Math.round(current);
      if (idx !== lastIdx) { lastIdx = idx; draw(idx); }
    }
    requestAnimationFrame(tick);
  }

  function setPlay(next) {
    playing = next;
    playBtn.textContent = playing ? 'Pause' : 'Play';
    playBtn.classList.toggle('active', playing);
    if (playing) playStart = performance.now() - ((current / total) * DURATION_MS);
  }

  playBtn.addEventListener('click', () => setPlay(!playing));
  window.addEventListener('scroll', syncFromScroll, { passive: true });
  window.addEventListener('resize', resize);
  window.addEventListener('keydown', e => {
    if (e.key === ' ') { e.preventDefault(); setPlay(!playing); }
    if (e.key === 'ArrowRight') { setPlay(false); target = Math.min(total - 1, Math.round(target) + 1); }
    if (e.key === 'ArrowLeft') { setPlay(false); target = Math.max(0, Math.round(target) - 1); }
  });

  const bgBtns = [
    ['bgLight', 'light'],
    ['bgDark', 'dark'],
    ['bgCheck', 'checker'],
  ];
  bgBtns.forEach(([id, mode]) => {
    document.getElementById(id).addEventListener('click', () => {
      document.body.setAttribute('data-bg', mode);
      bgBtns.forEach(([bid, m]) => document.getElementById(bid).classList.toggle('active', m === mode));
    });
  });

  FRAMES.forEach((src, i) => {
    const img = new Image();
    img.onload = img.onerror = () => {
      loaded++;
      if (i === 0) resize();
      if (loaded >= total) { loader.classList.add('done'); resize(); }
    };
    img.src = src;
    images[i] = img;
  });

  resize();
  requestAnimationFrame(tick);
})();
</script>
</body>
</html>`
}

export function attachCyclesMiddleware(middlewares: Connect.Server): void {
  middlewares.use('/api/cycles-status', async (req, res) => {
    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'Method not allowed' })
      return
    }
    try {
      const binary = await resolveBlenderBinary()
      if (!binary) {
        sendJson(res, 200, { available: false })
        return
      }
      const [version, ffmpegPath, zipPath, img2webpPath, ffmpegWebpEncoder] = await Promise.all([
        readBlenderVersion(binary),
        resolveBinary('ffmpeg'),
        resolveBinary('zip'),
        resolveBinary('img2webp'),
        detectFfmpegWebpEncoder(),
      ])
      sendJson(res, 200, {
        available: true,
        binary,
        version,
        canExportVideo: Boolean(ffmpegPath),
        canExportWebp: Boolean(ffmpegWebpEncoder || img2webpPath),
        canExportZip: Boolean(zipPath),
      })
    } catch (err) {
      sendJson(res, 500, {
        available: false,
        error: err instanceof Error ? err.message : 'Failed to probe Blender installation.',
      })
    }
  })

  // Async non-blocking job start (persistent cache, zero 600s kill)
  middlewares.use('/api/cycles-render-start', async (req, res) => {
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Method not allowed' })
      return
    }
    try {
      const blenderBin = await resolveBlenderBinary()
      if (!blenderBin) {
        sendJson(res, 501, { error: 'Blender executable not found on this machine.' })
        return
      }

      const body = await readJsonBody(req)
      const glbBase64 = typeof body.glbBase64 === 'string' ? body.glbBase64 : ''
      if (!glbBase64) {
        sendJson(res, 400, { error: 'Missing glbBase64 payload.' })
        return
      }

      const { safeId, config } = normalizeCyclesRenderConfig(body)
      const jobId = `${safeId}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`
      const jobDir = path.join(CYCLES_CACHE_ROOT, jobId)
      const outDir = path.join(jobDir, 'out')
      const glbPath = path.join(jobDir, `${safeId}.glb`)
      const cfgPath = path.join(jobDir, 'cycles_config.json')

      await fs.mkdir(outDir, { recursive: true })
      await Promise.all([
        fs.writeFile(glbPath, Buffer.from(glbBase64, 'base64')),
        fs.writeFile(cfgPath, JSON.stringify(config), 'utf8'),
      ])

      const record: CyclesJobRecord = {
        jobId,
        objectId: safeId,
        mode: config.mode,
        totalFrames: config.turntableFrames,
        transparentBg: config.transparentBg,
        startedAtMs: Date.now(),
        state: 'running',
        jobDir,
        outDir,
      }

      const child = spawn(
        blenderBin,
        ['-b', '--factory-startup', '-P', RENDER_CYCLES_SCRIPT, '--', cfgPath, glbPath, outDir],
        { stdio: ['ignore', 'pipe', 'pipe'] }
      )
      record.process = child
      activeJobs.set(jobId, record)

      let tailStderr = ''
      child.stdout.on('data', chunk => {
        const text = chunk.toString('utf8')
        const m = text.match(/\[cycles\] device=(.+?) blender=(.+?) res=/)
        if (m) {
          record.device = m[1].trim()
          record.blenderVersion = m[2].trim()
        }
      })
      child.stderr.on('data', chunk => {
        tailStderr = (tailStderr + chunk.toString('utf8')).slice(-2000)
      })
      child.on('error', err => {
        if (record.state === 'running') {
          record.state = 'error'
          record.error = err.message
          record.finishedAtMs = Date.now()
        }
      })
      child.on('close', async code => {
        record.finishedAtMs = Date.now()
        record.durationMs = record.finishedAtMs - record.startedAtMs
        record.process = undefined
        if (record.state === 'cancelled') return

        if (code === 0) {
          try {
            const manifestRaw = await fs.readFile(path.join(outDir, 'manifest.json'), 'utf8')
            const manifest = JSON.parse(manifestRaw) as CyclesManifest
            record.device = manifest.device ?? record.device
            record.blenderVersion = manifest.blenderVersion ?? record.blenderVersion
            record.durationMs = manifest.durationMs ?? record.durationMs
          } catch {
            // Keep existing metadata
          }
          record.state = 'done'
        } else {
          record.state = 'error'
          record.error = tailStderr.trim() || `Blender exited with code ${code}.`
        }
      })

      sendJson(res, 200, {
        ok: true,
        jobId,
        totalFrames: record.totalFrames,
        cacheDir: jobDir,
      })
    } catch (err) {
      sendJson(res, 500, {
        error: err instanceof Error ? err.message : 'Failed to start Cycles render job.',
      })
    }
  })

  // List all currently running Cycles jobs so reloaded browser tabs can auto-reconnect
  middlewares.use('/api/cycles-active', async (req, res) => {
    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'Method not allowed' })
      return
    }
    try {
      const running = Array.from(activeJobs.values())
        .filter(rec => rec.state === 'running')
        .sort((a, b) => b.startedAtMs - a.startedAtMs)

      const jobs = await Promise.all(
        running.map(async rec => {
          const frameFiles = await listRenderedFrames(rec.outDir)
          const completed = frameFiles.length
          const elapsedMs = Date.now() - rec.startedAtMs
          const etaMs =
            completed > 0 && completed < rec.totalFrames
              ? Math.round((elapsedMs / completed) * (rec.totalFrames - completed))
              : null
          return {
            ok: true,
            jobId: rec.jobId,
            objectId: rec.objectId,
            mode: rec.mode,
            state: rec.state,
            completedFrames: completed,
            totalFrames: rec.totalFrames,
            frames: frameFiles.map(name => buildFrameUrl(rec.jobId, name)),
            elapsedMs,
            etaMs,
            durationMs: elapsedMs,
            device: rec.device,
            blenderVersion: rec.blenderVersion,
            transparentBg: rec.transparentBg,
            cacheDir: rec.jobDir,
          }
        })
      )
      sendJson(res, 200, { ok: true, jobs })
    } catch (err) {
      sendJson(res, 500, {
        ok: false,
        jobs: [],
        error: err instanceof Error ? err.message : 'Failed to list active Cycles jobs.',
      })
    }
  })

  // Poll live progress + frame URLs
  middlewares.use('/api/cycles-job', async (req, res) => {
    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'Method not allowed' })
      return
    }
    const jobId = sanitizeJobId(parseQuery(req.url).get('id'))
    if (!jobId) {
      sendJson(res, 400, { error: 'Invalid job id.' })
      return
    }
    const rec = activeJobs.get(jobId)
    const loc = await resolveJobDir(jobId)
    if (!loc) {
      sendJson(res, 404, { error: 'Cycles job not found.' })
      return
    }
    const frameFiles = await listRenderedFrames(loc.outDir)
    const frameUrls = frameFiles.map(name => buildFrameUrl(jobId, name))
    const elapsedMs = rec ? (rec.finishedAtMs ?? Date.now()) - rec.startedAtMs : 0
    const completed = frameFiles.length
    const total = rec?.totalFrames ?? completed
    const etaMs =
      rec?.state === 'running' && completed > 0 && completed < total
        ? Math.round((elapsedMs / completed) * (total - completed))
        : null

    sendJson(res, 200, {
      ok: true,
      jobId,
      objectId: rec?.objectId,
      state: rec?.state ?? 'done',
      completedFrames: completed,
      totalFrames: total,
      frames: frameUrls,
      elapsedMs,
      etaMs,
      durationMs: rec?.durationMs ?? elapsedMs,
      device: rec?.device,
      blenderVersion: rec?.blenderVersion,
      transparentBg: rec?.transparentBg ?? false,
      error: rec?.error,
      cacheDir: loc.jobDir,
    })
  })

  // Cancel job without deleting already-rendered frames
  middlewares.use('/api/cycles-cancel', async (req, res) => {
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Method not allowed' })
      return
    }
    const jobId = sanitizeJobId(parseQuery(req.url).get('id'))
    if (!jobId) {
      sendJson(res, 400, { error: 'Invalid job id.' })
      return
    }
    const rec = activeJobs.get(jobId)
    if (!rec) {
      sendJson(res, 404, { error: 'Job not found or already unloaded.' })
      return
    }
    if (rec.state === 'running' && rec.process) {
      rec.state = 'cancelled'
      rec.finishedAtMs = Date.now()
      rec.durationMs = rec.finishedAtMs - rec.startedAtMs
      try {
        rec.process.kill('SIGTERM')
      } catch {
        // already exited
      }
      rec.process = undefined
    }
    const frameFiles = await listRenderedFrames(rec.outDir)
    sendJson(res, 200, {
      ok: true,
      jobId,
      state: rec.state,
      completedFrames: frameFiles.length,
      frames: frameFiles.map(name => buildFrameUrl(jobId, name)),
      cacheDir: rec.jobDir,
    })
  })

  // Serve individual cached frame PNG
  middlewares.use('/api/cycles-frame', async (req, res) => {
    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'Method not allowed' })
      return
    }
    const params = parseQuery(req.url)
    const jobId = sanitizeJobId(params.get('id'))
    const rawName = params.get('name') ?? ''
    const safeName = path.basename(rawName)
    if (!jobId || !/^frame_\d+\.png$/.test(safeName)) {
      sendJson(res, 400, { error: 'Invalid frame request.' })
      return
    }
    const loc = await resolveJobDir(jobId)
    if (!loc) {
      sendJson(res, 404, { error: 'Job not found.' })
      return
    }
    try {
      const filePath = path.join(loc.outDir, safeName)
      const bytes = await fs.readFile(filePath)
      res.statusCode = 200
      res.setHeader('Content-Type', 'image/png')
      res.setHeader('Cache-Control', 'no-cache')
      res.setHeader('Content-Length', String(bytes.byteLength))
      res.end(bytes)
    } catch {
      sendJson(res, 404, { error: 'Frame not found.' })
    }
  })

  // Export ALL rendered frames as .zip, .webm (VP9 alpha), .mp4 (H.264), .mov (ProRes 4444 alpha), or .webp (animated WebP alpha)
  middlewares.use('/api/cycles-export', async (req, res) => {
    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'Method not allowed' })
      return
    }
    const params = parseQuery(req.url)
    const jobId = sanitizeJobId(params.get('id'))
    const rawFormat = params.get('format')
    const format: 'zip' | 'webm' | 'mp4' | 'mov' | 'webp' | 'html' =
      rawFormat === 'webm' ||
      rawFormat === 'mp4' ||
      rawFormat === 'mov' ||
      rawFormat === 'webp' ||
      rawFormat === 'html'
        ? rawFormat
        : 'zip'
    const rawDurationSec = Number(params.get('durationSec'))
    const legacyFps = clampInt(params.get('fps'), 24, 6, 60)
    if (!jobId) {
      sendJson(res, 400, { error: 'Invalid job id.' })
      return
    }
    const loc = await resolveJobDir(jobId)
    if (!loc) {
      sendJson(res, 404, { error: 'Job not found.' })
      return
    }
    const frameFiles = await listRenderedFrames(loc.outDir)
    if (frameFiles.length === 0) {
      sendJson(res, 400, { error: 'No rendered frames available to export.' })
      return
    }

    const durationSec =
      Number.isFinite(rawDurationSec) && rawDurationSec >= 0.5 && rawDurationSec <= 60
        ? rawDurationSec
        : frameFiles.length / legacyFps
    const inputFps = Math.max(0.5, Math.min(60, frameFiles.length / durationSec))
    const inputFpsStr = inputFps.toFixed(4)
    const outputFps = 30

    const rec = activeJobs.get(jobId)
    const baseName = `${rec?.objectId ?? jobId}-cycles-${frameFiles.length}f`
    const tmpExportDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cycles-export-'))
    try {
      const pattern = path.join(loc.outDir, 'frame_%03d.png')
      if (format === 'html') {
        const fullPaths = frameFiles.map(name => path.join(loc.outDir, name))
        const html = await buildScrollHtmlBundle({
          title: rec?.objectId ?? jobId,
          framePaths: fullPaths,
          durationSec,
          transparentBg: rec?.transparentBg ?? true,
          tmpDir: tmpExportDir,
        })
        const bytes = Buffer.from(html, 'utf8')
        res.statusCode = 200
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.setHeader('Content-Disposition', `attachment; filename="${baseName}-scroll.html"`)
        res.setHeader('Content-Length', String(bytes.byteLength))
        res.end(bytes)
        return
      }

      if (format === 'zip') {
        const zipPath = path.join(tmpExportDir, `${baseName}.zip`)
        const fullPaths = frameFiles.map(name => path.join(loc.outDir, name))
        await execFileAsync('zip', ['-j', '-0', zipPath, ...fullPaths], {
          timeout: 120_000,
          maxBuffer: 16 * 1024 * 1024,
        })
        const bytes = await fs.readFile(zipPath)
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/zip')
        res.setHeader('Content-Disposition', `attachment; filename="${baseName}.zip"`)
        res.setHeader('Content-Length', String(bytes.byteLength))
        res.end(bytes)
        return
      }

      if (format === 'webm') {
        const outPath = path.join(tmpExportDir, `${baseName}.webm`)
        await execFileAsync(
          'ffmpeg',
          [
            '-y',
            '-framerate',
            inputFpsStr,
            '-i',
            pattern,
            '-vf',
            `setsar=1,fps=${outputFps}`,
            '-c:v',
            'libvpx-vp9',
            '-pix_fmt',
            'yuva420p',
            '-b:v',
            '0',
            '-crf',
            '22',
            '-auto-alt-ref',
            '0',
            outPath,
          ],
          { timeout: 180_000, maxBuffer: 16 * 1024 * 1024 }
        )
        const bytes = await fs.readFile(outPath)
        res.statusCode = 200
        res.setHeader('Content-Type', 'video/webm')
        res.setHeader('Content-Disposition', `attachment; filename="${baseName}.webm"`)
        res.setHeader('Content-Length', String(bytes.byteLength))
        res.end(bytes)
        return
      }

      if (format === 'mov') {
        const outPath = path.join(tmpExportDir, `${baseName}.mov`)
        await execFileAsync(
          'ffmpeg',
          [
            '-y',
            '-framerate',
            inputFpsStr,
            '-i',
            pattern,
            '-vf',
            `setsar=1,fps=${outputFps}`,
            '-c:v',
            'prores_ks',
            '-profile:v',
            '4444',
            '-pix_fmt',
            'yuva444p10le',
            '-alpha_bits',
            '16',
            outPath,
          ],
          { timeout: 240_000, maxBuffer: 16 * 1024 * 1024 }
        )
        const bytes = await fs.readFile(outPath)
        res.statusCode = 200
        res.setHeader('Content-Type', 'video/quicktime')
        res.setHeader('Content-Disposition', `attachment; filename="${baseName}.mov"`)
        res.setHeader('Content-Length', String(bytes.byteLength))
        res.end(bytes)
        return
      }

      if (format === 'webp') {
        const outPath = path.join(tmpExportDir, `${baseName}.webp`)
        const webpEncoder = await detectFfmpegWebpEncoder()
        if (webpEncoder) {
          await execFileAsync(
            'ffmpeg',
            [
              '-y',
              '-framerate',
              inputFpsStr,
              '-i',
              pattern,
              '-c:v',
              webpEncoder,
              '-lossless',
              '0',
              '-q:v',
              '82',
              '-loop',
              '0',
              '-pix_fmt',
              'yuva420p',
              outPath,
            ],
            { timeout: 180_000, maxBuffer: 16 * 1024 * 1024 }
          )
        } else {
          const img2webpPath = await resolveBinary('img2webp')
          if (!img2webpPath) {
            sendJson(res, 501, {
              error:
                'Animated WebP export requires ffmpeg built with libwebp_anim/libwebp or libwebp img2webp.',
            })
            return
          }
          const frameDurationMs = Math.max(16, Math.round((durationSec * 1000) / frameFiles.length))
          const fullPaths = frameFiles.map(name => path.join(loc.outDir, name))
          await execFileAsync(
            img2webpPath,
            [
              '-loop',
              '0',
              '-lossy',
              '-q',
              '82',
              '-m',
              '4',
              '-d',
              String(frameDurationMs),
              ...fullPaths,
              '-o',
              outPath,
            ],
            { timeout: 180_000, maxBuffer: 16 * 1024 * 1024 }
          )
        }
        const bytes = await fs.readFile(outPath)
        res.statusCode = 200
        res.setHeader('Content-Type', 'image/webp')
        res.setHeader('Content-Disposition', `attachment; filename="${baseName}.webp"`)
        res.setHeader('Content-Length', String(bytes.byteLength))
        res.end(bytes)
        return
      }

      // MP4 H.264 (composite transparent PNGs cleanly over exact-size studio light gray #eef0f4 with SAR 1:1!)
      const firstSize = await readPngSize(path.join(loc.outDir, frameFiles[0]))
      const outPath = path.join(tmpExportDir, `${baseName}.mp4`)
      const ffmpegArgs = firstSize
        ? (() => {
            const evenW = Math.max(2, Math.floor(firstSize.width / 2) * 2)
            const evenH = Math.max(2, Math.floor(firstSize.height / 2) * 2)
            return [
              '-y',
              '-f',
              'lavfi',
              '-i',
              `color=c=#eef0f4:s=${evenW}x${evenH}:r=${outputFps}`,
              '-framerate',
              inputFpsStr,
              '-i',
              pattern,
              '-filter_complex',
              `[1:v]scale=${evenW}:${evenH},setsar=1,fps=${outputFps}[fg];[0:v][fg]overlay=0:0:shortest=1,setsar=1,format=yuv420p`,
              '-c:v',
              'libx264',
              '-crf',
              '18',
              '-movflags',
              '+faststart',
              outPath,
            ]
          })()
        : [
            '-y',
            '-framerate',
            inputFpsStr,
            '-i',
            pattern,
            '-vf',
            `scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1,fps=${outputFps},format=yuv420p`,
            '-c:v',
            'libx264',
            '-crf',
            '18',
            '-movflags',
            '+faststart',
            outPath,
          ]
      await execFileAsync('ffmpeg', ffmpegArgs, {
        timeout: 180_000,
        maxBuffer: 16 * 1024 * 1024,
      })
      const bytes = await fs.readFile(outPath)
      res.statusCode = 200
      res.setHeader('Content-Type', 'video/mp4')
      res.setHeader('Content-Disposition', `attachment; filename="${baseName}.mp4"`)
      res.setHeader('Content-Length', String(bytes.byteLength))
      res.end(bytes)
    } catch (err) {
      sendJson(res, 500, {
        error: err instanceof Error ? err.message : `Failed to export ${format.toUpperCase()}.`,
      })
    } finally {
      if (fsSync.existsSync(tmpExportDir)) {
        await fs.rm(tmpExportDir, { recursive: true, force: true }).catch(() => {})
      }
    }
  })

  // Legacy synchronous endpoint kept intact with longer 60m turntable timeout + persistent cache
  middlewares.use('/api/cycles-render', async (req, res) => {
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Method not allowed' })
      return
    }

    try {
      const blenderBin = await resolveBlenderBinary()
      if (!blenderBin) {
        sendJson(res, 501, {
          error:
            'Blender executable not found on this machine. Install Blender or set BLENDER_BIN to render with Cycles.',
        })
        return
      }

      const body = await readJsonBody(req)
      const glbBase64 = typeof body.glbBase64 === 'string' ? body.glbBase64 : ''
      if (!glbBase64) {
        sendJson(res, 400, { error: 'Missing glbBase64 payload.' })
        return
      }

      const { safeId, config } = normalizeCyclesRenderConfig(body)
      const jobId = `${safeId}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`
      const jobDir = path.join(CYCLES_CACHE_ROOT, jobId)
      const glbPath = path.join(jobDir, `${safeId}.glb`)
      const cfgPath = path.join(jobDir, 'cycles_config.json')
      const outDir = path.join(jobDir, 'out')

      await fs.mkdir(outDir, { recursive: true })
      await Promise.all([
        fs.writeFile(glbPath, Buffer.from(glbBase64, 'base64')),
        fs.writeFile(cfgPath, JSON.stringify(config), 'utf8'),
      ])

      const timeoutMs = config.mode === 'turntable' ? 3_600_000 : 600_000
      await execFileAsync(
        blenderBin,
        ['-b', '--factory-startup', '-P', RENDER_CYCLES_SCRIPT, '--', cfgPath, glbPath, outDir],
        { timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024 }
      )

      const manifestRaw = await fs.readFile(path.join(outDir, 'manifest.json'), 'utf8')
      const manifest = JSON.parse(manifestRaw) as CyclesManifest
      const frames = (manifest.frames ?? []).map(name => buildFrameUrl(jobId, path.basename(name)))

      sendJson(res, 200, {
        ok: true,
        jobId,
        frames,
        device: manifest.device,
        blenderVersion: manifest.blenderVersion,
        durationMs: manifest.durationMs,
        cacheDir: jobDir,
      })
    } catch (err) {
      sendJson(res, 500, {
        error: err instanceof Error ? err.message : 'Cycles render failed.',
      })
    }
  })

  // Persistent Cycles versions history (browse, reload, download, export, delete)
  middlewares.use('/api/cycles-history', async (req, res) => {
    const params = parseQuery(req.url)

    if (req.method === 'DELETE') {
      const jobId = sanitizeJobId(params.get('id'))
      if (!jobId) {
        sendJson(res, 400, { error: 'Invalid job id.' })
        return
      }
      const rec = activeJobs.get(jobId)
      if (rec?.state === 'running' && rec.process) {
        sendJson(res, 409, { error: 'Cancel the running job before deleting it.' })
        return
      }
      activeJobs.delete(jobId)
      const jobDir = path.join(CYCLES_CACHE_ROOT, jobId)
      try {
        await fs.rm(jobDir, { recursive: true, force: true })
        sendJson(res, 200, { ok: true, deletedId: jobId })
      } catch (err) {
        sendJson(res, 500, {
          error: err instanceof Error ? err.message : 'Failed to delete history entry.',
        })
      }
      return
    }

    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'Method not allowed' })
      return
    }

    const filterObjectId = params.get('objectId')?.trim() || ''
    try {
      await fs.mkdir(CYCLES_CACHE_ROOT, { recursive: true })
      const entries = await fs.readdir(CYCLES_CACHE_ROOT, { withFileTypes: true })
      const items: Array<{
        jobId: string
        objectId: string
        mode: 'still' | 'turntable'
        samples: number
        width: number
        height: number
        transparentBg: boolean
        completedFrames: number
        totalFrames: number
        createdAtMs: number
        durationMs?: number
        device?: string
        blenderVersion?: string
        state: 'running' | 'done' | 'error' | 'cancelled'
        thumbnailUrl: string
        frames: string[]
      }> = []

      for (const entry of entries) {
        if (!entry.isDirectory()) continue
        const jobId = entry.name
        const jobDir = path.join(CYCLES_CACHE_ROOT, jobId)
        const outDir = path.join(jobDir, 'out')
        const frameFiles = await listRenderedFrames(outDir)
        if (frameFiles.length === 0) continue

        let cfg: Record<string, unknown> = {}
        try {
          cfg = JSON.parse(await fs.readFile(path.join(jobDir, 'cycles_config.json'), 'utf8'))
        } catch {
          // ignore missing config
        }
        const entryObjectId = typeof cfg.objectId === 'string' ? cfg.objectId : ''
        if (filterObjectId && entryObjectId && entryObjectId !== filterObjectId) continue

        let manifest: Partial<CyclesManifest> = {}
        try {
          manifest = JSON.parse(await fs.readFile(path.join(outDir, 'manifest.json'), 'utf8'))
        } catch {
          // partial / cancelled job without manifest
        }

        const stat = await fs.stat(jobDir)
        const rec = activeJobs.get(jobId)
        const frameUrls = frameFiles.map(name => buildFrameUrl(jobId, name))
        const mode: 'still' | 'turntable' =
          cfg.mode === 'turntable' || frameFiles.length > 1 ? 'turntable' : 'still'

        items.push({
          jobId,
          objectId: entryObjectId || jobId,
          mode,
          samples: typeof cfg.samples === 'number' ? cfg.samples : 64,
          width: typeof cfg.viewportWidth === 'number' ? cfg.viewportWidth : 0,
          height: typeof cfg.viewportHeight === 'number' ? cfg.viewportHeight : 0,
          transparentBg: Boolean(cfg.transparentBg),
          completedFrames: frameFiles.length,
          totalFrames:
            typeof cfg.turntableFrames === 'number' ? cfg.turntableFrames : frameFiles.length,
          createdAtMs: rec?.startedAtMs ?? stat.mtimeMs,
          durationMs: manifest.durationMs ?? rec?.durationMs,
          device: manifest.device ?? rec?.device,
          blenderVersion: manifest.blenderVersion ?? rec?.blenderVersion,
          state: rec?.state ?? 'done',
          thumbnailUrl: frameUrls[0],
          frames: frameUrls,
        })
      }

      items.sort((a, b) => b.createdAtMs - a.createdAtMs)
      sendJson(res, 200, { ok: true, items })
    } catch (err) {
      sendJson(res, 500, {
        error: err instanceof Error ? err.message : 'Failed to list Cycles history.',
      })
    }
  })
}
