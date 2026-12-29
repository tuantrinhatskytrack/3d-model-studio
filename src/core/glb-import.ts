import * as THREE from 'three'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { ResourceTracker } from './types.ts'

const glbBufferCache = new Map<string, Promise<ArrayBuffer>>()

/**
 * Loads a GLB binary from `designs/prototypes/3d-object-studio/public/<publicRelPath>`
 * in both browser (`fetch`) and headless Node (`node:fs/promises`), caching the buffer.
 */
export function loadGlbArrayBuffer(publicRelPath: string): Promise<ArrayBuffer> {
  const normalized = publicRelPath.replace(/^\/+/, '')
  const cached = glbBufferCache.get(normalized)
  if (cached) return cached

  const promise = (async () => {
    if (typeof document !== 'undefined') {
      const baseUrl =
        (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
      const url = `${baseUrl}${normalized}`.replace(/\/{2,}/g, '/')
      const res = await fetch(url)
      if (!res.ok) {
        throw new Error(`Failed to fetch GLB asset "${url}" (HTTP ${res.status})`)
      }
      return res.arrayBuffer()
    }

    const fsMod = await import(/* @vite-ignore */ 'node:fs/promises')
    const pathMod = await import(/* @vite-ignore */ 'node:path')
    const urlMod = await import(/* @vite-ignore */ 'node:url')
    const here = pathMod.dirname(urlMod.fileURLToPath(import.meta.url))
    const absPath = pathMod.resolve(here, '..', '..', 'public', normalized)
    const buf = await fsMod.readFile(absPath)
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
  })().catch(err => {
    glbBufferCache.delete(normalized)
    throw err
  })

  glbBufferCache.set(normalized, promise)
  return promise
}

const GLB_TEXTURE_PROPS = [
  'map',
  'normalMap',
  'bumpMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'emissiveMap',
  'clearcoatMap',
  'clearcoatRoughnessMap',
  'clearcoatNormalMap',
  'transmissionMap',
  'thicknessMap',
  'sheenColorMap',
  'sheenRoughnessMap',
  'iridescenceMap',
] as const

/**
 * Parses an ArrayBuffer GLB via `GLTFLoader` and registers all geometries, materials,
 * and embedded textures into `tracker` so Studio cleanup releases GPU resources cleanly.
 */
export async function parseGlbScene(
  buffer: ArrayBuffer,
  tracker: ResourceTracker
): Promise<THREE.Group> {
  await MeshoptDecoder.ready
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  const gltf = await new Promise<THREE.Group>((resolve, reject) => {
    loader.parse(
      buffer,
      '',
      parsed => resolve(parsed.scene),
      err => reject(err instanceof Error ? err : new Error(String(err)))
    )
  })

  gltf.traverse(obj => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    if (mesh.geometry) {
      tracker.g(mesh.geometry)
    }
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const mat of mats) {
      if (!mat) continue
      tracker.m(mat)
      const record = mat as unknown as Record<string, unknown>
      for (const prop of GLB_TEXTURE_PROPS) {
        const tex = record[prop] as THREE.Texture | undefined
        if (tex && tex.isTexture) {
          tracker.t(tex)
        }
      }
    }
  })

  gltf.updateMatrixWorld(true)
  return gltf
}
