import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { installNodeGltfPolyfills } from '../src/core/node-gltf-polyfills.ts'

installNodeGltfPolyfills()

import { serializeAssemblyToGlbBuffer } from '../src/core/export-glb.ts'
import { createPrng } from '../src/core/geometry.ts'
import { createMaterialSlotManager, createResourceTracker } from '../src/core/materials.ts'
import { createStudioAssemblyController } from '../src/core/technical-overlays.ts'
import { getObjectDefinition, OBJECT_REGISTRY } from '../src/objects/registry.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const studioRoot = path.resolve(__dirname, '..')

function parseArgs(argv: string[]) {
  let objectId: string | undefined
  let outPath: string | undefined
  let bakeEdges = false
  let exploded = false

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if ((arg === '--object' || arg === '-m') && argv[i + 1]) {
      objectId = argv[++i]
    } else if ((arg === '--out' || arg === '-o') && argv[i + 1]) {
      outPath = argv[++i]
    } else if (arg === '--bake-edges') {
      bakeEdges = true
    } else if (arg === '--exploded') {
      exploded = true
    }
  }
  return { objectId, outPath, bakeEdges, exploded }
}

async function exportOne(
  objectId: string,
  explicitOutPath: string | undefined,
  bakeEdges: boolean,
  exploded: boolean
) {
  const def = getObjectDefinition(objectId)
  if (!def) {
    const available = OBJECT_REGISTRY.map(d => d.id).join(', ')
    throw new Error(`Unknown object "${objectId}". Registered objects: ${available}`)
  }

  const defaultParams: Record<string, number | boolean | string> = {}
  for (const p of def.params ?? []) {
    defaultParams[p.id] = p.defaultValue
  }

  const slotManager = createMaterialSlotManager(def.materialSlots)
  const objectTracker = createResourceTracker()
  const buildCtx = {
    params: defaultParams,
    tracker: objectTracker,
    mat: (slotId: string) => slotManager.get(slotId),
    prng: (seed?: number) => createPrng(seed ?? 1),
  }
  const buildResult = def.buildAsync ? await def.buildAsync(buildCtx) : def.build(buildCtx)

  const controller = createStudioAssemblyController(buildResult, slotManager, objectTracker)
  if (exploded) {
    controller.setExplodeFactor(0.75)
  }

  try {
    const glbArrayBuffer = await serializeAssemblyToGlbBuffer(controller, {
      bakeEdgeLines: bakeEdges,
      exportExplodedPose: exploded,
    })
    const outFile = explicitOutPath
      ? path.resolve(studioRoot, explicitOutPath)
      : path.join(studioRoot, 'public', `${def.id}.glb`)
    fs.mkdirSync(path.dirname(outFile), { recursive: true })
    const nodeBuf = Buffer.from(glbArrayBuffer)
    fs.writeFileSync(outFile, nodeBuf)

    const sizeKb = (nodeBuf.byteLength / 1024).toFixed(1)
    console.log(
      `[export-glb] PASS object=${def.id} parts=${controller.parts.length} size=${sizeKb}KB out=${outFile}`
    )
  } finally {
    controller.dispose()
    slotManager.dispose()
  }
}

async function main() {
  const { objectId, outPath, bakeEdges, exploded } = parseArgs(process.argv.slice(2))
  if (objectId) {
    await exportOne(objectId, outPath, bakeEdges, exploded)
  } else {
    for (const def of OBJECT_REGISTRY) {
      await exportOne(def.id, undefined, bakeEdges, exploded)
    }
  }
}

main().catch(err => {
  console.error('[export-glb] FAIL:', err)
  process.exit(1)
})
