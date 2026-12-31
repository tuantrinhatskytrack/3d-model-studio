import { execFile as execFileCallback, spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { inflateSync } from 'node:zlib'
import { MATERIAL_PRESET_DEFAULTS } from '../src/core/materials.ts'

const execFile = promisify(execFileCallback)
const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const studioRoot = path.resolve(scriptDir, '..')
const outputDir = path.join(studioRoot, 'public', 'material-previews')
const viteEntry = path.join(studioRoot, 'node_modules', 'vite', 'bin', 'vite.js')
const rendererUrlPath = '/scripts/material-preview-renderer.html'
const expectedSize = 128

function findExecutable(command: string): string | undefined {
  for (const entry of (process.env.PATH ?? '').split(path.delimiter)) {
    const candidate = path.join(entry, command)
    if (fs.existsSync(candidate)) return candidate
  }
  return undefined
}

function resolveChromium(): string {
  const candidates = [
    process.env.CHROME_BIN,
    process.env.CHROMIUM_BIN,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    findExecutable('chromium'),
    findExecutable('chromium-browser'),
    findExecutable('google-chrome'),
    findExecutable('google-chrome-stable'),
  ].filter((candidate): candidate is string => Boolean(candidate))

  const binary = candidates.find(candidate => fs.existsSync(candidate))
  if (!binary) throw new Error('Chrome/Chromium not found. Set CHROME_BIN or CHROMIUM_BIN to a local browser executable.')
  return binary
}

async function reservePort(): Promise<number> {
  const server = net.createServer()
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Could not reserve a local Vite port.')
  const { port } = address
  await new Promise<void>((resolve, reject) => server.close(error => (error ? reject(error) : resolve())))
  return port
}

async function waitForVite(url: string, child: ReturnType<typeof spawn>, readLogs: () => string): Promise<void> {
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Vite exited before becoming ready:\n${readLogs()}`)
    try {
      const response = await fetch(url)
      if (response.ok) return
    } catch {
      // Keep waiting while the local server starts.
    }
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  throw new Error(`Timed out waiting for local Vite:\n${readLogs()}`)
}

async function stopProcess(child: ReturnType<typeof spawn>): Promise<void> {
  if (child.exitCode !== null || child.killed) return
  child.kill('SIGTERM')
  await Promise.race([
    new Promise<void>(resolve => child.once('exit', () => resolve())),
    new Promise<void>(resolve => setTimeout(resolve, 2_000)),
  ])
  if (child.exitCode === null) child.kill('SIGKILL')
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  if (pb <= pc) return b
  return c
}

function validateTransparentPng(buffer: Buffer, id: string): void {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  if (!buffer.subarray(0, 8).equals(signature)) throw new Error(`${id}: invalid PNG signature.`)

  let width = 0
  let height = 0
  let bitDepth = 0
  let colorType = 0
  const idat: Buffer[] = []
  for (let offset = 8; offset + 12 <= buffer.length;) {
    const length = buffer.readUInt32BE(offset)
    const type = buffer.toString('ascii', offset + 4, offset + 8)
    const dataStart = offset + 8
    const dataEnd = dataStart + length
    if (dataEnd + 4 > buffer.length) throw new Error(`${id}: truncated PNG chunk.`)
    if (type === 'IHDR') {
      width = buffer.readUInt32BE(dataStart)
      height = buffer.readUInt32BE(dataStart + 4)
      bitDepth = buffer[dataStart + 8]
      colorType = buffer[dataStart + 9]
    } else if (type === 'IDAT') {
      idat.push(buffer.subarray(dataStart, dataEnd))
    } else if (type === 'IEND') {
      break
    }
    offset = dataEnd + 4
  }
  if (width !== expectedSize || height !== expectedSize) {
    throw new Error(`${id}: expected ${expectedSize}×${expectedSize}, got ${width}×${height}.`)
  }
  if (bitDepth !== 8 || colorType !== 6) throw new Error(`${id}: expected 8-bit RGBA PNG.`)

  const rowBytes = width * 4
  const raw = inflateSync(Buffer.concat(idat))
  let previous = Buffer.alloc(rowBytes)
  let hasTransparentPixel = false
  let hasVisiblePixel = false
  for (let y = 0; y < height; y++) {
    const start = y * (rowBytes + 1)
    const filter = raw[start]
    const current = Buffer.from(raw.subarray(start + 1, start + 1 + rowBytes))
    for (let x = 0; x < rowBytes; x++) {
      const left = x >= 4 ? current[x - 4] : 0
      const up = previous[x]
      const upperLeft = x >= 4 ? previous[x - 4] : 0
      if (filter === 1) current[x] = (current[x] + left) & 255
      else if (filter === 2) current[x] = (current[x] + up) & 255
      else if (filter === 3) current[x] = (current[x] + Math.floor((left + up) / 2)) & 255
      else if (filter === 4) current[x] = (current[x] + paeth(left, up, upperLeft)) & 255
      else if (filter !== 0) throw new Error(`${id}: unsupported PNG filter ${filter}.`)
    }
    for (let x = 3; x < rowBytes; x += 4) {
      if (current[x] === 0) hasTransparentPixel = true
      if (current[x] > 0) hasVisiblePixel = true
    }
    previous = current
  }
  if (!hasTransparentPixel || !hasVisiblePixel) throw new Error(`${id}: PNG lacks both transparent background and visible sphere pixels.`)
}

async function main(): Promise<void> {
  if (!fs.existsSync(viteEntry)) throw new Error(`Vite entry not found at ${viteEntry}.`)
  const chromium = resolveChromium()
  const port = await reservePort()
  const localUrl = `http://127.0.0.1:${port}${rendererUrlPath}`
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-material-previews-chrome-'))
  let viteLogs = ''
  const vite = spawn(process.execPath, [
    viteEntry,
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
    '--strictPort',
    '--bypass-lock',
  ], {
    cwd: studioRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  vite.stdout?.on('data', chunk => { viteLogs += String(chunk) })
  vite.stderr?.on('data', chunk => { viteLogs += String(chunk) })

  try {
    await waitForVite(localUrl, vite, () => viteLogs)
    const { stdout, stderr } = await execFile(chromium, [
      '--headless=new',
      '--disable-dev-shm-usage',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-sync',
      '--no-first-run',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--use-gl=angle',
      '--use-angle=swiftshader-webgl',
      '--enable-unsafe-swiftshader',
      '--virtual-time-budget=10000',
      `--user-data-dir=${userDataDir}`,
      '--dump-dom',
      localUrl,
    ], { cwd: studioRoot, timeout: 120_000, maxBuffer: 32 * 1024 * 1024 })
    const match = stdout.match(/<pre id="material-preview-result">([\s\S]*?)<\/pre>/)
    if (!match) throw new Error(`Headless Chrome did not return the renderer result.\n${stderr}\n${stdout.slice(-4000)}`)
    const result = JSON.parse(match[1]) as Array<{ id: string; dataUrl: string }> | { error: string }
    if (!Array.isArray(result)) throw new Error(`Browser renderer failed:\n${result.error}`)
    const outputs = result.map(({ id, dataUrl }) => {
      const match = dataUrl.match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/)
      if (!match) throw new Error(`${id}: renderer returned an invalid PNG data URL.`)
      const buffer = Buffer.from(match[1], 'base64')
      validateTransparentPng(buffer, id)
      return { id, buffer }
    })
    const ids = new Set(outputs.map(output => output.id))
    const expectedIds = Object.keys(MATERIAL_PRESET_DEFAULTS)
    if (
      ids.size !== expectedIds.length ||
      expectedIds.some(id => !ids.has(id)) ||
      outputs.some(({ id }) => !expectedIds.includes(id))
    ) {
      throw new Error(`Renderer coverage differs from Studio defaults. Expected [${expectedIds.join(', ')}], received [${[...ids].join(', ')}].`)
    }

    fs.mkdirSync(outputDir, { recursive: true })
    for (const { id, buffer } of outputs) fs.writeFileSync(path.join(outputDir, `${id}.png`), buffer)
    console.log(`[material-previews] Rendered and verified ${outputs.length} transparent 128×128 spheres with ${chromium}.`)
    for (const { id, buffer } of outputs) {
      console.log(`[material-previews] OK ${id} (${(buffer.byteLength / 1024).toFixed(1)} KB)`)
    }
  } finally {
    await stopProcess(vite)
    fs.rmSync(userDataDir, { recursive: true, force: true })
  }
}

main().catch(error => {
  console.error('[material-previews] FAIL:', error)
  process.exit(1)
})
