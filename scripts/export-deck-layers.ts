import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { installNodeGltfPolyfills } from '../src/core/node-gltf-polyfills.ts'

installNodeGltfPolyfills()

import { serializeAssemblyToGlbBuffer } from '../src/core/export-glb.ts'
import { createPrng } from '../src/core/geometry.ts'
import { createMaterialSlotManager, createResourceTracker } from '../src/core/materials.ts'
import { createStudioAssemblyController } from '../src/core/technical-overlays.ts'
import { platformMissionDeckClassicDefinition as definition } from '../src/objects/platform-mission-deck-classic.ts'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const defaultOutDir = 'public/exports/platform-mission-deck/raw'
const layers = [
  { id: 'deck-01-cloud', code: '01', label: 'Cloud API Layer', showCloud: true, showClient: false, showFleet: false, partId: 'deck_cloud' },
  { id: 'deck-02-client', code: '02', label: 'Client Apps Layer', showCloud: false, showClient: true, showFleet: false, partId: 'deck_client' },
  { id: 'deck-03-fleet', code: '03', label: 'UAV Fleet Layer', showCloud: false, showClient: false, showFleet: true, partId: 'deck_fleet' },
] as const

function outputDir(argv: string[]): string {
  const i = argv.indexOf('--out')
  return path.resolve(rootDir, i >= 0 && argv[i + 1] ? argv[i + 1] : defaultOutDir)
}

function namedGroups(root: THREE.Object3D): string[] {
  const names: string[] = []
  root.traverse(node => { if (node.name) names.push(node.name) })
  return [...new Set(names)].sort()
}

const ANCHOR_NODE_MAP: Record<string, string[]> = {
  // Layer 01 — Cloud API
  core_chip: ['group006', 'chip_body'],
  iam_padlock: ['group', 'lock_body'],
  management: ['group001', 'root'],
  storage_hdd: ['group002', 'platter'],
  simulation: ['group003', 'world_base'],
  streaming: ['group004', 'screen_frame'],
  ai_cloud: ['group005', 'rnode0'],
  // Layer 02 — Client Apps
  pelican_gcs: ['client_rugged_gcs', 'lower-case-tub'],
  laptop: ['group007', 'desktop_screen'],
  android_phone: ['group009', 'phone_body'],
  hub_ring: ['group010', 'hub_ring'],
  // Layer 03 — UAV Fleet
  zmr250: ['group014', 'frame_centre'],
  flight_controller: ['group011', 'fc_chip'],
  radio_controller: ['group012', 'rc_body'],
  gimbal_camera: ['group013', 'cam_body'],
}

function anchorsFor(root: THREE.Object3D, keys: string[]): Record<string, [number, number, number]> {
  root.updateMatrixWorld(true)
  const whole = new THREE.Box3().setFromObject(root)
  const center = new THREE.Vector3()
  whole.getCenter(center)
  const result: Record<string, [number, number, number]> = {}
  for (const key of keys) {
    const candidates = ANCHOR_NODE_MAP[key] ?? [key]
    let target: THREE.Object3D | undefined
    for (const name of candidates) {
      target = root.getObjectByName(name)
      if (target) break
    }
    const p = target ? new THREE.Box3().setFromObject(target).getCenter(new THREE.Vector3()) : center.clone()
    result[key] = [Number(p.x.toFixed(4)), Number(p.y.toFixed(4)), Number(p.z.toFixed(4))]
  }
  return result
}

async function main() {
  const outDir = outputDir(process.argv.slice(2))
  fs.mkdirSync(outDir, { recursive: true })
  const measured = new Map<string, { width: number; height: number; depth: number }>()
  const manifestLayers: Record<string, unknown>[] = []

  for (const layer of layers) {
    const slotManager = createMaterialSlotManager(definition.materialSlots)
    const tracker = createResourceTracker()
    const params = { showCloud: layer.showCloud, showClient: layer.showClient, showFleet: layer.showFleet, layerSpacing: 0 }
    const build = await definition.buildAsync!({ params, tracker, mat: id => slotManager.get(id), prng: seed => createPrng(seed ?? 1) })
    const controller = createStudioAssemblyController(build, slotManager, tracker)
    try {
      const bounds = controller.assembledBounds
      if (Math.abs(bounds.min.y) >= 1e-4) throw new Error(`${layer.id} grounding failed: minY=${bounds.min.y}`)
      const size = bounds.getSize(new THREE.Vector3())
      const dims = { width: size.x, height: size.y, depth: size.z }
      measured.set(layer.id, dims)
      const groups = namedGroups(controller.root)
      console.log(`[deck-export] ${layer.id} width=${dims.width.toFixed(4)} height=${dims.height.toFixed(4)} depth=${dims.depth.toFixed(4)} slabHeight=0.180 contentHeight=${(dims.height - 0.18).toFixed(4)} groups=${groups.join(',')}`)
      const bytes = await serializeAssemblyToGlbBuffer(controller, { bakeEdgeLines: false, exportExplodedPose: false })
      fs.writeFileSync(path.join(outDir, `${layer.id}.glb`), Buffer.from(bytes))

      const anchorKeys = layer.id.endsWith('cloud')
        ? ['core_chip', 'iam_padlock', 'management', 'storage_hdd', 'simulation', 'streaming', 'ai_cloud']
        : layer.id.endsWith('client') ? ['pelican_gcs', 'laptop', 'android_phone', 'hub_ring']
          : ['zmr250', 'flight_controller', 'radio_controller', 'gimbal_camera']
      const calloutAnchors = anchorsFor(controller.root, anchorKeys)
      manifestLayers.push({
        id: layer.id, file: `${layer.id}.glb`, label: layer.label, code: layer.code,
        widthM: dims.width, heightM: dims.height, depthM: dims.depth,
        contentHeightM: dims.height - 0.18,
        stackedTightY: layer.id.endsWith('fleet') ? 0 : layer.id.endsWith('client') ? 0.21 : 0.42,
        stackedSafeY: 0,
        explodedY: layer.id.endsWith('fleet') ? 0 : layer.id.endsWith('client') ? 1.24 : 2.48,
        calloutAnchors, namedGroups: groups,
      })
    } finally {
      controller.dispose()
      slotManager.dispose()
    }
  }

  const fleet = measured.get('deck-03-fleet')!
  const client = measured.get('deck-02-client')!
  const cloud = measured.get('deck-01-cloud')!
  const safeY: Record<string, number> = { 'deck-03-fleet': 0, 'deck-02-client': fleet.height + 0.03, 'deck-01-cloud': fleet.height + 0.03 + client.height + 0.03 }
  for (const layer of manifestLayers) layer.stackedSafeY = safeY[String(layer.id)]
  const manifest = {
    sourceObject: 'platform-mission-deck-classic', slabHeightM: 0.18, footprintM: [1.58, 1.58],
    camera: { projectionMode: 'orthographic', azimuthDeg: 43, elevationDeg: 27 }, layers: manifestLayers,
  }
  fs.writeFileSync(path.join(outDir, 'deck-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  console.log(`[deck-export] wrote ${path.join(outDir, 'deck-manifest.json')}`)
}

main().catch(err => { console.error('[deck-export] FAIL', err); process.exitCode = 1 })
