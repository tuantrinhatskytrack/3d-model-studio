import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { installNodeGltfPolyfills } from '../src/core/node-gltf-polyfills.ts'

installNodeGltfPolyfills()

import { createPrng } from '../src/core/geometry.ts'
import type { ActuatorInvariantRecord, ClevisInvariantRecord } from '../src/core/kinematics.ts'
import { createMaterialSlotManager, createResourceTracker } from '../src/core/materials.ts'
import { createStudioAssemblyController, traverseOwnMeshes } from '../src/core/technical-overlays.ts'
import { getObjectDefinition } from '../src/objects/registry.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const studioRoot = path.resolve(__dirname, '..')

const GLB_MAGIC = 0x46546c67 // 'glTF'
const CHUNK_JSON = 0x4e4f534a // 'JSON'
const CHUNK_BIN = 0x004e4942 // 'BIN\0'
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

function parseArgs(argv: string[]) {
  let glbArg: string | undefined
  let objectId: string | undefined

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if ((token === '--object' || token === '-m') && argv[i + 1]) {
      objectId = argv[++i]
    } else if (!token.startsWith('-') && !glbArg) {
      glbArg = token
    }
  }
  return { glbArg, objectId }
}

interface GlbHeaderInspection {
  json: Record<string, unknown>
  binChunk: Uint8Array | null
  pngCount: number
}

function inspectRawGlbChunks(buf: Buffer): GlbHeaderInspection {
  if (buf.byteLength < 20) {
    throw new Error(`GLB file too small (${buf.byteLength} bytes).`)
  }
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  const magic = view.getUint32(0, true)
  const version = view.getUint32(4, true)
  const totalLength = view.getUint32(8, true)

  if (magic !== GLB_MAGIC) {
    throw new Error(`Invalid GLB magic header: 0x${magic.toString(16)}`)
  }
  if (version !== 2) {
    throw new Error(`Unsupported GLB version: ${version} (expected 2)`)
  }
  if (totalLength !== buf.byteLength) {
    throw new Error(`GLB header length (${totalLength}) != file length (${buf.byteLength})`)
  }

  let offset = 12
  let jsonObj: Record<string, unknown> | null = null
  let binChunk: Uint8Array | null = null

  while (offset + 8 <= buf.byteLength) {
    const chunkLen = view.getUint32(offset, true)
    const chunkType = view.getUint32(offset + 4, true)
    const chunkBytes = new Uint8Array(buf.buffer, buf.byteOffset + offset + 8, chunkLen)

    if (chunkType === CHUNK_JSON) {
      const text = new TextDecoder('utf-8').decode(chunkBytes)
      jsonObj = JSON.parse(text) as Record<string, unknown>
    } else if (chunkType === CHUNK_BIN) {
      binChunk = chunkBytes
    }
    offset += 8 + chunkLen
  }

  if (!jsonObj) {
    throw new Error('Missing JSON chunk inside GLB.')
  }

  // Verify embedded PNG signatures in bufferViews
  const images = (jsonObj.images as Array<{ bufferView?: number; mimeType?: string }>) ?? []
  const bufferViews =
    (jsonObj.bufferViews as Array<{ byteOffset?: number; byteLength: number }>) ?? []
  let pngCount = 0

  for (let i = 0; i < images.length; i++) {
    const img = images[i]
    if (img.bufferView === undefined) continue
    if (!binChunk) {
      throw new Error(`Image[${i}] references bufferView ${img.bufferView} but BIN chunk is missing.`)
    }
    const bv = bufferViews[img.bufferView]
    if (!bv) {
      throw new Error(`Image[${i}] references missing bufferView ${img.bufferView}.`)
    }
    const start = bv.byteOffset ?? 0
    if (img.mimeType === 'image/png' || !img.mimeType) {
      for (let b = 0; b < PNG_MAGIC.length; b++) {
        if (binChunk[start + b] !== PNG_MAGIC[b]) {
          throw new Error(`Image[${i}] bufferView ${img.bufferView} failed PNG magic signature check.`)
        }
      }
      pngCount++
    }
  }

  return { json: jsonObj, binChunk, pngCount }
}

const FORBIDDEN_LABEL_RE = /\b(demo|sample|generic model|prototype|mock)\b/i
const VIETNAMESE_DIACRITIC_RE = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i

function assertCleanMetadataLabel(kind: string, id: string, label: string): void {
  if (!label.trim()) {
    throw new Error(`Empty ${kind} label for "${id}".`)
  }
  if (FORBIDDEN_LABEL_RE.test(label)) {
    throw new Error(`Forbidden placeholder term in ${kind} label "${label}" (${id}).`)
  }
  if (VIETNAMESE_DIACRITIC_RE.test(label)) {
    throw new Error(`Non-English studio metadata in ${kind} label "${label}" (${id}); use technical English only.`)
  }
}

async function verifyDefinitionPoses(objectId: string): Promise<{
  partCount: number
  detachedParts: string[]
  sweepCount: number
  actuatorCount: number
  clevisCount: number
}> {
  const def = getObjectDefinition(objectId)
  if (!def) return { partCount: 0, detachedParts: [], sweepCount: 0, actuatorCount: 0, clevisCount: 0 }

  assertCleanMetadataLabel('object', def.id, def.name)
  for (const s of def.materialSlots) assertCleanMetadataLabel('materialSlot', s.id, s.label)
  for (const p of def.params ?? []) assertCleanMetadataLabel('param', p.id, p.label)

  const baseParams: Record<string, number | boolean | string> = {}
  const sliders = (def.params ?? []).filter(p => p.type === 'slider')
  for (const p of def.params ?? []) {
    baseParams[p.id] = p.defaultValue
  }

  const poseConfigs: Array<{ tag: string; params: Record<string, number | boolean | string> }> = [
    { tag: 'default', params: { ...baseParams } },
  ]
  if (sliders.length > 0) {
    const allMin = { ...baseParams }
    const allMax = { ...baseParams }
    for (const s of sliders) {
      allMin[s.id] = s.min
      allMax[s.id] = s.max
    }
    poseConfigs.push({ tag: 'all-min', params: allMin }, { tag: 'all-max', params: allMax })
    if (sliders.length > 1) {
      for (const s of sliders) {
        poseConfigs.push({ tag: `${s.id}=min`, params: { ...baseParams, [s.id]: s.min } })
        poseConfigs.push({ tag: `${s.id}=max`, params: { ...baseParams, [s.id]: s.max } })
      }
    }
  }

  const slotManager = createMaterialSlotManager(def.materialSlots)
  let defaultPartCount = 0
  let defaultDetached: string[] = []
  let maxActuatorCount = 0
  let maxClevisCount = 0

  try {
    for (const pose of poseConfigs) {
      const objectTracker = createResourceTracker()
      const buildCtx = {
        params: pose.params,
        tracker: objectTracker,
        mat: (slotId: string) => slotManager.get(slotId),
        prng: (seed?: number) => createPrng(seed ?? 1),
      }
      const buildResult = def.buildAsync ? await def.buildAsync(buildCtx) : def.build(buildCtx)
      const ctrl = createStudioAssemblyController(buildResult, slotManager, objectTracker)

      try {
        ctrl.root.updateMatrixWorld(true)
        const partRoots = ctrl.getPartRootSet()
        const solidBoxes: Array<{ id: string; box: THREE.Box3; rawMinY: number }> = []
        const meshBox = new THREE.Box3()
        let poseMinY = Infinity

        for (const part of ctrl.parts) {
          if (part.technicalRole === 'exclude') continue
          const pBox = new THREE.Box3()
          traverseOwnMeshes(part.object3D, partRoots, mesh => {
            meshBox.setFromObject(mesh)
            if (!meshBox.isEmpty()) pBox.union(meshBox)
          })
          if (!pBox.isEmpty()) {
            const rawMinY = pBox.min.y
            poseMinY = Math.min(poseMinY, rawMinY)
            // Inflate by 2.5mm tolerance to detect physical contact / fastener mating
            pBox.expandByScalar(0.0025)
            solidBoxes.push({ id: part.id, box: pBox, rawMinY })
          }
        }

        if (Number.isFinite(poseMinY) && Math.abs(poseMinY) > 0.002) {
          throw new Error(
            `Parametric sweep grounding failed at "${pose.tag}": minY = ${poseMinY.toFixed(5)}m (expected 0.0000m ± 0.0020m).`
          )
        }

        const detachedParts: string[] = []
        if (solidBoxes.length > 1) {
          for (let i = 0; i < solidBoxes.length; i++) {
            const cur = solidBoxes[i]
            let connected = Math.abs(cur.rawMinY) <= 0.0025
            for (let j = 0; j < solidBoxes.length; j++) {
              if (i === j) continue
              if (cur.box.intersectsBox(solidBoxes[j].box)) {
                connected = true
                break
              }
            }
            if (!connected) detachedParts.push(cur.id)
          }
        }

        if (detachedParts.length > 0 && pose.tag !== 'default') {
          throw new Error(
            `Parametric sweep connectivity failed for "${objectId}" at "${pose.tag}": detached [${detachedParts.join(', ')}].`
          )
        }

        // Validate registered hydraulic actuator stroke & hub-clearance invariants
        let actuatorCount = 0
        let clevisCount = 0
        if (pose.tag === 'default') {
          for (const part of ctrl.parts) {
            assertCleanMetadataLabel('part', part.id, part.label)
          }
        }
        ctrl.root.traverse(node => {
          const clevisChecks = node.userData.clevisChecks as ClevisInvariantRecord[] | undefined
          if (clevisChecks) {
            for (const rec of clevisChecks) {
              clevisCount++
              const name = rec.label ?? (node.name || 'clevis')
              if (rec.standoff < rec.minStandoff - 1e-5) {
                throw new Error(
                  `Sunken clevis at "${pose.tag}" (${name}): standoff=${rec.standoff.toFixed(4)}m < minStandoff=${rec.minStandoff.toFixed(4)}m.`
                )
              }
            }
          }
          const checks = node.userData.actuatorChecks as ActuatorInvariantRecord[] | undefined
          if (!checks) return
          for (const rec of checks) {
            actuatorCount++
            const name = rec.label ?? (node.name || 'actuator')
            if (rec.span > rec.sleeveLen + rec.rodLen + 0.0005) {
              throw new Error(
                `Actuator separated at "${pose.tag}" (${name}): span=${rec.span.toFixed(4)}m > sleeve+rod=${(rec.sleeveLen + rec.rodLen).toFixed(4)}m.`
              )
            }
            const maxSeg = Math.max(rec.sleeveLen, rec.rodLen)
            if (rec.span < maxSeg - 0.0005) {
              throw new Error(
                `Actuator poked past clevis at "${pose.tag}" (${name}): span=${rec.span.toFixed(4)}m < maxSeg=${maxSeg.toFixed(4)}m.`
              )
            }
            if (rec.hubClearance !== undefined && rec.minHubRadius !== undefined && rec.hubClearance < rec.minHubRadius) {
              throw new Error(
                `Actuator clipped joint hub at "${pose.tag}" (${name}): clearance=${rec.hubClearance.toFixed(4)}m < hubR=${rec.minHubRadius.toFixed(4)}m.`
              )
            }
          }
        })
        maxActuatorCount = Math.max(maxActuatorCount, actuatorCount)
        maxClevisCount = Math.max(maxClevisCount, clevisCount)

        if (pose.tag === 'default') {
          defaultPartCount = ctrl.parts.length
          defaultDetached = detachedParts
        }
      } finally {
        ctrl.dispose()
      }
    }

    return {
      partCount: defaultPartCount,
      detachedParts: defaultDetached,
      sweepCount: poseConfigs.length,
      actuatorCount: maxActuatorCount,
      clevisCount: maxClevisCount,
    }
  } finally {
    slotManager.dispose()
  }
}

async function main() {
  const { glbArg, objectId: explicitObjectId } = parseArgs(process.argv.slice(2))
  if (!glbArg) {
    throw new Error('Usage: verify-glb <path-to.glb> [--object <slug>]')
  }

  const glbPath = path.isAbsolute(glbArg) ? glbArg : path.resolve(studioRoot, glbArg)
  if (!fs.existsSync(glbPath)) {
    throw new Error(`GLB file not found: ${glbPath}`)
  }

  const fileBuf = fs.readFileSync(glbPath)
  const { json, pngCount } = inspectRawGlbChunks(fileBuf)

  const loader = new GLTFLoader()
  const arrayBuf = fileBuf.buffer.slice(fileBuf.byteOffset, fileBuf.byteOffset + fileBuf.byteLength)
  const gltf = await loader.parseAsync(arrayBuf, path.dirname(glbPath) + '/')

  let meshCount = 0
  let lineCount = 0
  let triangleCount = 0
  const materialSet = new Set<THREE.Material>()

  gltf.scene.updateMatrixWorld(true)
  gltf.scene.traverse(node => {
    if ((node as THREE.LineSegments).isLine) {
      lineCount++
      return
    }
    const mesh = node as THREE.Mesh
    if (!mesh.isMesh) return
    meshCount++

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    mats.forEach(m => {
      if (m) materialSet.add(m)
    })

    const pos = mesh.geometry.getAttribute('position')
    const nrm = mesh.geometry.getAttribute('normal')
    if (!pos || pos.count === 0) {
      throw new Error(`Mesh "${mesh.name}" has empty position attribute.`)
    }
    for (let i = 0; i < pos.count; i++) {
      if (!Number.isFinite(pos.getX(i)) || !Number.isFinite(pos.getY(i)) || !Number.isFinite(pos.getZ(i))) {
        throw new Error(`NaN/Infinity position detected in mesh "${mesh.name}" at vertex ${i}.`)
      }
    }
    if (nrm) {
      for (let i = 0; i < nrm.count; i++) {
        if (!Number.isFinite(nrm.getX(i)) || !Number.isFinite(nrm.getY(i)) || !Number.isFinite(nrm.getZ(i))) {
          throw new Error(`NaN/Infinity normal detected in mesh "${mesh.name}" at vertex ${i}.`)
        }
      }
    }

    const idx = mesh.geometry.index
    triangleCount += idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3)
  })

  if (meshCount === 0 || triangleCount === 0) {
    throw new Error(`Parsed GLB contains 0 meshes or 0 triangles.`)
  }
  if (materialSet.size === 0) {
    throw new Error(`Parsed GLB contains 0 materials.`)
  }

  const bounds = new THREE.Box3().setFromObject(gltf.scene)
  const size = new THREE.Vector3()
  bounds.getSize(size)

  if (Math.abs(bounds.min.y) > 0.0015) {
    throw new Error(
      `Grounding check failed: bounds.min.y = ${bounds.min.y.toFixed(5)}m (expected 0.0000m ± 0.0015m).`
    )
  }

  const inferredId = explicitObjectId ?? path.basename(glbPath, '.glb')
  const conn = await verifyDefinitionPoses(inferredId)
  if (conn.detachedParts.length > 0) {
    throw new Error(
      `Assembled connectivity check failed for "${inferredId}": floating/detached parts [${conn.detachedParts.join(', ')}].`
    )
  }

  const dimsMm = [
    Math.round(size.x * 1000),
    Math.round(size.y * 1000),
    Math.round(size.z * 1000),
  ]
  const extensionsUsed = ((json.extensionsUsed as string[]) ?? []).join(',') || 'core-2.0'

  console.log(
    `[verify-glb] PASS file=${path.basename(glbPath)} meshes=${meshCount} tris=${triangleCount} mats=${materialSet.size} pngTextures=${pngCount} lines=${lineCount} minY=${bounds.min.y.toFixed(5)}m envelopeMm=${dimsMm.join('x')} extensions=[${extensionsUsed}] connectivity=${conn.partCount > 0 ? `${conn.partCount}/${conn.partCount}-joined` : 'n/a'} sweeps=${conn.sweepCount} actuators=${conn.actuatorCount} clevises=${conn.clevisCount}`
  )
}

main().catch(err => {
  console.error('[verify-glb] FAIL:', err)
  process.exit(1)
})
