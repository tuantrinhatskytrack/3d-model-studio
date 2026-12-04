#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const studioDir = path.resolve(__dirname, '../../../..')
const scriptPath = path.join(studioDir, 'scripts', 'verify-glb.ts')

function resolvePathArgs(args) {
  const next = [...args]
  for (let i = 0; i < next.length; i++) {
    const token = next[i]
    if (token === '--object' || token === '-m') {
      i++
      continue
    }
    if (!token.startsWith('-') && token.endsWith('.glb') && !path.isAbsolute(token)) {
      const fromCwd = path.resolve(process.cwd(), token)
      next[i] = fs.existsSync(fromCwd) ? fromCwd : path.resolve(studioDir, token)
    }
  }
  return next
}

const forwardedArgs = resolvePathArgs(process.argv.slice(2))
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
