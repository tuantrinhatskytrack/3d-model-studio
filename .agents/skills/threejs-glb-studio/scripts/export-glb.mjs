#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const studioDir = path.resolve(__dirname, '../../../..')
const scriptPath = path.join(studioDir, 'scripts', 'generate-glb.ts')

function resolveOutArg(args) {
  const next = [...args]
  for (let i = 0; i < next.length; i++) {
    if ((next[i] === '--out' || next[i] === '-o') && next[i + 1]) {
      const raw = next[i + 1]
      if (!path.isAbsolute(raw)) {
        const fromCwd = path.resolve(process.cwd(), raw)
        next[i + 1] = fromCwd.startsWith(studioDir) ? fromCwd : path.resolve(studioDir, raw)
      }
      i++
    }
  }
  return next
}

const forwardedArgs = resolveOutArg(process.argv.slice(2))
const localTsx = path.join(
  studioDir,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
)

const result = fs.existsSync(localTsx)
  ? spawnSync(localTsx, [scriptPath, ...forwardedArgs], { cwd: studioDir, stdio: 'inherit' })
  : spawnSync('npx', ['--prefix', studioDir, 'tsx', scriptPath, ...forwardedArgs], {
      cwd: studioDir,
      stdio: 'inherit',
    })

process.exit(result.status ?? 1)
