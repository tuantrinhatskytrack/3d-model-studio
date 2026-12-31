import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { installNodeGltfPolyfills } from '../src/core/node-gltf-polyfills.ts'

installNodeGltfPolyfills()

import { OBJECT_REGISTRY } from '../src/objects/registry.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const studioRoot = path.resolve(__dirname, '..')
const publicDir = path.join(studioRoot, 'public')
const thumbsDir = path.join(publicDir, 'thumbnails')
const blenderScript = path.join(__dirname, 'render-thumbnails.py')

function resolveBlenderBin(): string {
  const candidates = [
    process.env.BLENDER_BIN,
    '/Applications/Blender.app/Contents/MacOS/Blender',
    '/opt/homebrew/bin/blender',
    '/usr/local/bin/blender',
  ].filter((c): c is string => Boolean(c))

  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin
  }
  throw new Error('Blender binary not found. Set BLENDER_BIN or install Blender.')
}

function parseArgs(argv: string[]) {
  const ids = new Set<string>()
  let force = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if ((arg === '--object' || arg === '-m') && argv[i + 1]) {
      ids.add(argv[++i])
    } else if (arg === '--force') {
      force = true
    }
  }
  return { ids, force }
}

async function main() {
  const { ids, force } = parseArgs(process.argv.slice(2))
  fs.mkdirSync(thumbsDir, { recursive: true })

  const items = OBJECT_REGISTRY.filter(def => ids.size === 0 || ids.has(def.id))
    .map(def => {
      const glbPath = path.join(publicDir, `${def.id}.glb`)
      const outPath = path.join(thumbsDir, `${def.id}.png`)
      return {
        id: def.id,
        glbPath,
        outPath,
        azimuthDeg: def.defaultView?.azimuthDeg ?? 42,
        elevationDeg: def.defaultView?.elevationDeg ?? 28,
      }
    })
    .filter(item => {
      if (!fs.existsSync(item.glbPath)) {
        console.warn(`[thumb] SKIP ${item.id}: missing ${item.glbPath}`)
        return false
      }
      if (!force && fs.existsSync(item.outPath)) {
        return false
      }
      return true
    })

  if (items.length === 0) {
    console.log('[thumb] All thumbnails already exist. Pass --force to regenerate.')
    return
  }

  const manifestPath = path.join(os.tmpdir(), `studio-thumbs-${Date.now()}.json`)
  fs.writeFileSync(
    manifestPath,
    JSON.stringify({ width: 384, height: 288, items }, null, 2),
    'utf8'
  )

  const blenderBin = resolveBlenderBin()
  console.log(`[thumb] Rendering ${items.length} thumbnails with ${blenderBin}...`)

  try {
    await new Promise<void>((resolve, reject) => {
      const child = execFile(
        blenderBin,
        ['-b', '--factory-startup', '-P', blenderScript, '--', manifestPath],
        { maxBuffer: 32 * 1024 * 1024 },
        (err, _stdout, stderr) => {
          if (stderr && err) process.stderr.write(stderr)
          if (err) reject(err)
          else resolve()
        }
      )
      child.stdout?.on('data', chunk => {
        const lines = String(chunk)
          .split('\n')
          .filter(line => line.startsWith('[thumb]'))
        if (lines.length > 0) {
          process.stdout.write(lines.join('\n') + '\n')
        }
      })
    })
  } finally {
    fs.rmSync(manifestPath, { force: true })
  }
}

main().catch(err => {
  console.error('[thumb] FAIL:', err)
  process.exit(1)
})
