import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import fsSync from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Connect } from 'vite'

const execFileAsync = promisify(execFile)

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const STUDIO_ROOT = path.resolve(__dirname, '..')
const REPO_ROOT = path.resolve(STUDIO_ROOT, '..', '..', '..')

export async function readJsonBody(
  req: IncomingMessage,
  maxBytes = 128 * 1024 * 1024
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let totalBytes = 0
  return new Promise((resolve, reject) => {
    req.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length
      if (totalBytes > maxBytes) {
        reject(new Error('Request payload exceeds maximum allowed size.'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim()
        resolve(text ? (JSON.parse(text) as Record<string, unknown>) : {})
      } catch (err) {
        reject(err)
      }
    })
    req.on('error', reject)
  })
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(payload))
}

function resolveOrcaBin(): string {
  return process.env.ORCA_CLI_COMMAND || 'orca'
}

function resolveTsxBin(): string {
  return path.join(
    STUDIO_ROOT,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
  )
}

interface OrcaTerminalInfo {
  handle: string
  title: string
  agent: string
  worktreePath: string
  preview: string
  connected: boolean
}

interface OrcaChatInfo {
  orcaSessionId: string
  agent: string
  state: string
  title: string
  worktreePath: string
}

interface CodexSessionSummary {
  sessionId: string
  cwd: string
  updatedAtMs: number
  snippet: string
  liveTerminalHandle?: string
}

async function listOrcaTargets(): Promise<{
  terminals: OrcaTerminalInfo[]
  chats: OrcaChatInfo[]
}> {
  const orcaBin = resolveOrcaBin()
  const terminals: OrcaTerminalInfo[] = []
  const chats: OrcaChatInfo[] = []

  try {
    const { stdout } = await execFileAsync(orcaBin, ['terminal', 'list', '--json'], {
      cwd: REPO_ROOT,
      timeout: 8000,
    })
    const parsed = JSON.parse(stdout) as {
      ok?: boolean
      result?: { terminals?: Array<Record<string, unknown>> }
    }
    for (const t of parsed.result?.terminals ?? []) {
      const handle = String(t.handle ?? '')
      if (!handle) continue
      terminals.push({
        handle,
        title: String(t.title ?? handle),
        agent: String(t.agentIdentity ?? 'shell'),
        worktreePath: String(t.worktreePath ?? ''),
        preview: String(t.preview ?? ''),
        connected: Boolean(t.connected ?? true),
      })
    }
  } catch {
    // Orca unavailable or returned non-JSON; UI falls back gracefully
  }

  try {
    const { stdout } = await execFileAsync(orcaBin, ['agent', 'list', '--json'], {
      cwd: REPO_ROOT,
      timeout: 8000,
    })
    const parsed = JSON.parse(stdout) as {
      ok?: boolean
      result?: { agents?: Array<Record<string, unknown>> }
    }
    for (const a of parsed.result?.agents ?? []) {
      if (a.kind !== 'chat' || !a.orcaSessionId) continue
      const worktreeId = String(a.worktreeId ?? '')
      const pathPart = worktreeId.includes('::') ? worktreeId.split('::').slice(1).join('::') : ''
      chats.push({
        orcaSessionId: String(a.orcaSessionId),
        agent: String(a.agent ?? 'agent'),
        state: String(a.state ?? 'unknown'),
        title: String(a.title ?? 'Chat session'),
        worktreePath: pathPart,
      })
    }
  } catch {
    // Ignore optional chat discovery failure
  }

  return { terminals, chats }
}

async function readHeadAndTailText(
  filePath: string,
  headBytes = 4096,
  tailBytes = 12288
): Promise<{ head: string; tail: string }> {
  const fh = await fs.open(filePath, 'r')
  try {
    const st = await fh.stat()
    const hLen = Math.min(headBytes, st.size)
    const hBuf = Buffer.alloc(hLen)
    await fh.read(hBuf, 0, hLen, 0)

    const tLen = Math.min(tailBytes, st.size)
    const tBuf = Buffer.alloc(tLen)
    await fh.read(tBuf, 0, tLen, Math.max(0, st.size - tLen))
    return {
      head: hBuf.toString('utf8'),
      tail: tBuf.toString('utf8'),
    }
  } finally {
    await fh.close()
  }
}

async function listRecentCodexSessions(
  terminals: OrcaTerminalInfo[],
  limit = 10
): Promise<CodexSessionSummary[]> {
  const baseDir = path.join(os.homedir(), '.codex', 'sessions')
  if (!fsSync.existsSync(baseDir)) return []

  const jsonlFiles: Array<{ file: string; mtimeMs: number }> = []
  async function collectRecent(dir: string, depth: number): Promise<void> {
    if (depth > 4) return
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        await collectRecent(full, depth + 1)
      } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        const st = await fs.stat(full).catch(() => null)
        if (st) jsonlFiles.push({ file: full, mtimeMs: st.mtimeMs })
      }
    }
  }

  await collectRecent(baseDir, 0)
  jsonlFiles.sort((a, b) => b.mtimeMs - a.mtimeMs)

  const codexTerminals = terminals.filter(t => t.agent === 'codex')
  const summaries: CodexSessionSummary[] = []

  for (const item of jsonlFiles.slice(0, limit)) {
    try {
      const { head, tail } = await readHeadAndTailText(item.file)
      const firstLine = head.split('\n')[0]
      if (!firstLine) continue
      const meta = JSON.parse(firstLine) as {
        type?: string
        payload?: { id?: string; cwd?: string }
      }
      const sessionId = meta.payload?.id
      const cwd = meta.payload?.cwd ?? ''
      if (!sessionId) continue

      let lastMessage = ''
      const tailLines = tail.split('\n').filter(Boolean).reverse()
      for (const line of tailLines) {
        try {
          const ev = JSON.parse(line) as {
            type?: string
            payload?: { type?: string; last_agent_message?: string }
          }
          if (
            ev.type === 'event_msg' &&
            ev.payload?.type === 'task_complete' &&
            ev.payload.last_agent_message
          ) {
            lastMessage = ev.payload.last_agent_message
            break
          }
        } catch {
          // Ignore partial head boundary lines inside tail buffer
        }
      }

      const snippet = lastMessage.replace(/\s+/g, ' ').trim().slice(0, 90)
      let liveTerminalHandle: string | undefined
      if (lastMessage) {
        const probe = lastMessage.replace(/\s+/g, ' ').trim().slice(-40)
        const matched = codexTerminals.find(t =>
          t.preview.replace(/\s+/g, ' ').includes(probe.slice(-28))
        )
        if (matched) liveTerminalHandle = matched.handle
      }

      summaries.push({
        sessionId,
        cwd,
        updatedAtMs: item.mtimeMs,
        snippet,
        liveTerminalHandle,
      })
    } catch {
      // Skip malformed session files
    }
  }

  return summaries
}

async function resolveFolderPresets(): Promise<Array<{ label: string; path: string }>> {
  const candidates = [
    {
      label: 'skytrack-mission-studio/src/assets',
      path: path.join(REPO_ROOT, 'designs', 'prototypes', 'skytrack-mission-studio', 'src', 'assets'),
    },
    {
      label: '3d-object-studio/public',
      path: path.join(STUDIO_ROOT, 'public'),
    },
  ]
  const valid: Array<{ label: string; path: string }> = []
  for (const c of candidates) {
    const st = await fs.stat(c.path).catch(() => null)
    if (st?.isDirectory()) valid.push(c)
  }
  return valid
}

function sanitizeSvgFileName(raw: string, fallbackId: string): string {
  const base = path.basename(raw.trim() || `${fallbackId}.svg`)
  const cleaned = base
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+/, '')
  const withExt = cleaned.toLowerCase().endsWith('.svg') ? cleaned : `${cleaned}.svg`
  if (!withExt || withExt === '.svg') {
    return `${fallbackId}.svg`
  }
  return withExt
}

interface AssigneeSpec {
  kind: 'none' | 'orca-terminal' | 'orca-chat' | 'codex-session' | 'custom'
  target: string
}

async function dispatchToAgent(
  assignee: AssigneeSpec,
  subject: string,
  promptText: string,
  codexSessions: CodexSessionSummary[]
): Promise<{
  mode: string
  target: string
  messageId?: string
  logPath?: string
}> {
  const promptFile = path.join(os.tmpdir(), `studio-handoff-${Date.now()}.txt`)
  await fs.writeFile(promptFile, promptText, 'utf8')

  const orcaBin = resolveOrcaBin()

  const sendViaOrca = async (toAddress: string) => {
    const { stdout } = await execFileAsync(
      orcaBin,
      [
        'orchestration',
        'send',
        '--to',
        toAddress,
        '--type',
        'handoff',
        '--subject',
        subject,
        '--body-file',
        promptFile,
        '--json',
      ],
      { cwd: REPO_ROOT, timeout: 15000 }
    )
    const parsed = JSON.parse(stdout) as { ok?: boolean; result?: { messageId?: string } }
    if (!parsed.ok) {
      throw new Error(`Orca send failed: ${stdout}`)
    }
    await fs.rm(promptFile, { force: true }).catch(() => {})
    return {
      mode: 'orca-handoff',
      target: toAddress,
      messageId: parsed.result?.messageId,
    }
  }

  const spawnDetachedCodexResume = async (sessionId: string) => {
    const logPath = path.join(os.tmpdir(), `studio-codex-${sessionId.slice(0, 8)}-${Date.now()}.log`)
    const inFd = fsSync.openSync(promptFile, 'r')
    const outFd = fsSync.openSync(logPath, 'a')
    try {
      const child = spawn('codex', ['exec', 'resume', sessionId, '-'], {
        cwd: REPO_ROOT,
        detached: true,
        stdio: [inFd, outFd, outFd],
      })
      child.unref()
      return {
        mode: 'codex-exec-resume',
        target: sessionId,
        logPath,
      }
    } finally {
      fsSync.closeSync(inFd)
      fsSync.closeSync(outFd)
    }
  }

  if (assignee.kind === 'orca-terminal') {
    return sendViaOrca(assignee.target)
  }
  if (assignee.kind === 'orca-chat') {
    const addr = assignee.target.startsWith('orca_session_id:')
      ? assignee.target
      : `orca_session_id:${assignee.target}`
    return sendViaOrca(addr)
  }
  if (assignee.kind === 'codex-session') {
    const matched = codexSessions.find(s => s.sessionId === assignee.target)
    if (matched?.liveTerminalHandle) {
      return sendViaOrca(matched.liveTerminalHandle)
    }
    return spawnDetachedCodexResume(assignee.target)
  }

  // Custom address: detect term_ / orca_session_id: / Codex UUID
  const raw = assignee.target.trim()
  if (!raw) throw new Error('Target agent handle or session ID is empty.')
  if (raw.startsWith('term_') || raw.startsWith('orca_session_id:')) {
    return sendViaOrca(raw)
  }
  const matched = codexSessions.find(s => s.sessionId === raw)
  if (matched?.liveTerminalHandle) {
    return sendViaOrca(matched.liveTerminalHandle)
  }
  return spawnDetachedCodexResume(raw)
}

export function attachPipelineMiddleware(middlewares: Connect.Server): void {
  middlewares.use('/api/pipeline-targets', async (req, res) => {
    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'Method not allowed' })
      return
    }
    try {
      const [{ terminals, chats }, presets] = await Promise.all([
        listOrcaTargets(),
        resolveFolderPresets(),
      ])
      const cliSessions = await listRecentCodexSessions(terminals, 10)
      sendJson(res, 200, {
        repoRoot: REPO_ROOT,
        presets,
        terminals,
        chats,
        cliSessions,
      })
    } catch (err) {
      sendJson(res, 500, {
        error: err instanceof Error ? err.message : 'Failed to list pipeline targets.',
      })
    }
  })

  middlewares.use('/api/pick-folder', async (req, res) => {
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Method not allowed' })
      return
    }
    if (process.platform !== 'darwin') {
      sendJson(res, 501, { error: 'Native folder picker is only supported on macOS.' })
      return
    }
    try {
      const { stdout } = await execFileAsync(
        'osascript',
        ['-e', 'POSIX path of (choose folder with prompt "Select SVG output folder")'],
        { timeout: 120000 }
      )
      const cleaned = stdout.trim().replace(/\/+$/, '') || '/'
      sendJson(res, 200, { cancelled: false, path: cleaned })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (msg.includes('User canceled') || msg.includes('-128')) {
        sendJson(res, 200, { cancelled: true })
        return
      }
      sendJson(res, 500, { error: msg })
    }
  })

  middlewares.use('/api/publish-svg-handoff', async (req, res) => {
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Method not allowed' })
      return
    }

    let tmpDir: string | null = null
    try {
      const body = await readJsonBody(req)
      const objectId = String(body.objectId ?? '')
      if (!objectId) {
        sendJson(res, 400, { error: 'Missing objectId.' })
        return
      }

      const rawDir = String(body.outputDir ?? '').trim()
      if (!rawDir) {
        sendJson(res, 400, { error: 'Missing outputDir.' })
        return
      }
      const outputDir = path.isAbsolute(rawDir) ? path.resolve(rawDir) : path.resolve(REPO_ROOT, rawDir)
      const dirStat = await fs.stat(outputDir).catch(() => null)
      if (!dirStat?.isDirectory()) {
        sendJson(res, 400, { error: `Output directory does not exist: ${outputDir}` })
        return
      }

      const safeFileName = sanitizeSvgFileName(String(body.fileName ?? ''), objectId)
      const outPath = path.join(outputDir, safeFileName)

      tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-svg-'))
      const cfgPath = path.join(tmpDir, 'svg_config.json')
      const svgConfig = (body.svgConfig ?? {}) as Record<string, unknown>

      await fs.writeFile(
        cfgPath,
        JSON.stringify({
          ...svgConfig,
          objectId,
          out: outPath,
        }),
        'utf8'
      )

      const tsxBin = resolveTsxBin()
      const exportSvgScript = path.join(STUDIO_ROOT, 'scripts', 'export-svg.ts')
      const { stdout } = await execFileAsync(tsxBin, [exportSvgScript, '--config', cfgPath], {
        cwd: STUDIO_ROOT,
        timeout: 60000,
        maxBuffer: 16 * 1024 * 1024,
      })

      const pathsMatch = stdout.match(/visiblePaths=(\d+)/)
      const visiblePaths = pathsMatch ? Number(pathsMatch[1]) : undefined
      const outStat = await fs.stat(outPath)

      const assignee = (body.assignee ?? { kind: 'none', target: '' }) as AssigneeSpec
      let dispatch: Awaited<ReturnType<typeof dispatchToAgent>> | null = null
      if (assignee.kind !== 'none' && assignee.target.trim()) {
        const subject = String(body.subject ?? `Update SVG asset: ${safeFileName}`).trim()
        const promptText = String(body.promptText ?? '').trim()
        if (!promptText) {
          sendJson(res, 400, { error: 'Missing handoff promptText.' })
          return
        }
        const { terminals } = await listOrcaTargets()
        const codexSessions = await listRecentCodexSessions(terminals, 12)
        dispatch = await dispatchToAgent(assignee, subject, promptText, codexSessions)
      }

      sendJson(res, 200, {
        ok: true,
        outPath,
        fileName: safeFileName,
        sizeBytes: outStat.size,
        visiblePaths,
        dispatch,
      })
    } catch (err) {
      sendJson(res, 500, {
        error: err instanceof Error ? err.message : 'SVG publish pipeline failed.',
      })
    } finally {
      if (tmpDir) {
        await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {})
      }
    }
  })
}
