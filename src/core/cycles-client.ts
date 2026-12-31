import * as THREE from 'three'
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { isStudioHelper } from './technical-overlays.ts'
import type { CameraProjectionMode } from './types.ts'

export type CyclesQualityId = 'draft' | 'standard' | 'final'
export type CyclesMode = 'still' | 'turntable'

export type CyclesExportFormat = 'zip' | 'webm' | 'mp4' | 'mov' | 'webp' | 'html'

export const CYCLES_DURATION_PRESETS = [
  { sec: 2, label: '2s' },
  { sec: 3, label: '3s' },
  { sec: 5, label: '5s' },
  { sec: 7, label: '7s' },
  { sec: 10, label: '10s' },
] as const

export interface CyclesSmoothnessRating {
  fps: number
  label: string
  status: 'success' | 'secondary' | 'warning' | 'error'
  hint: string
}

export function evaluateVideoSmoothness(
  frameCount: number,
  durationSec: number
): CyclesSmoothnessRating {
  const safeFrames = Math.max(1, frameCount)
  const safeSec = Math.max(0.5, durationSec)
  const fps = safeFrames / safeSec
  if (fps >= 24) {
    return {
      fps,
      label: 'Smooth',
      status: 'success',
      hint: `${fps.toFixed(1)} fps — smooth motion playback`,
    }
  }
  if (fps >= 15) {
    return {
      fps,
      label: 'Fair',
      status: 'secondary',
      hint: `${fps.toFixed(1)} fps — mild stepping; ideal for slow hero loops`,
    }
  }
  const idealSec = Math.max(1, Number((safeFrames / 24).toFixed(1)))
  if (fps >= 8) {
    return {
      fps,
      label: 'Slightly choppy',
      status: 'warning',
      hint: `${fps.toFixed(1)} fps — try ~${idealSec}s duration or more frames (>=${Math.ceil(safeSec * 24)}f)`,
    }
  }
  return {
    fps,
    label: 'Choppy',
    status: 'error',
    hint: `${fps.toFixed(1)} fps — slideshow feel; lower duration to ~${idealSec}s or render more frames`,
  }
}

export interface CyclesStatusResponse {
  available: boolean
  binary?: string
  version?: string
  canExportVideo?: boolean
  canExportWebp?: boolean
  canExportZip?: boolean
  error?: string
}

export const CYCLES_TURNTABLE_PRESETS = [
  { frames: 16, label: '16f', hint: '22.5°/f · fast preview' },
  { frames: 24, label: '24f', hint: '15°/f · standard spin' },
  { frames: 36, label: '36f', hint: '10°/f · smooth UI scrub' },
  { frames: 60, label: '60f', hint: '6°/f · 2.5s @ 24fps' },
  { frames: 72, label: '72f', hint: '5°/f · 3s @ 24fps' },
  { frames: 90, label: '90f', hint: '4°/f · 3.75s @ 24fps' },
  { frames: 120, label: '120f', hint: '3°/f · butter 5s @ 24fps' },
] as const

export interface CyclesJobStatus {
  ok: boolean
  jobId: string
  objectId?: string
  state: 'running' | 'done' | 'error' | 'cancelled'
  completedFrames: number
  totalFrames: number
  frames: string[]
  elapsedMs: number
  etaMs: number | null
  durationMs?: number
  device?: string
  blenderVersion?: string
  transparentBg?: boolean
  error?: string
  cacheDir?: string
}

export interface CyclesQualityPreset {
  label: string
  samples: number
  maxWidth: number
  description: string
}

export const CYCLES_RESOLUTION_PRESETS = [
  { width: 960, label: '960px', hint: 'Fast draft check' },
  { width: 1280, label: '1280px', hint: 'HD preview' },
  { width: 1920, label: '1920px', hint: 'Full HD sharp' },
  { width: 2560, label: '2.5K', hint: '2560px crisp detail' },
  { width: 3840, label: '4K', hint: '3840px ultra crisp (slower)' },
  { width: 5120, label: '5K', hint: '5120px hero print export' },
] as const

export const CYCLES_QUALITY_PRESETS: Record<CyclesQualityId, CyclesQualityPreset> = {
  draft: {
    label: 'Draft',
    samples: 24,
    maxWidth: 960,
    description: '24 spp · fast lighting check',
  },
  standard: {
    label: 'Standard',
    samples: 64,
    maxWidth: 1920,
    description: '64 spp · balanced clean render',
  },
  final: {
    label: 'Final',
    samples: 128,
    maxWidth: 2560,
    description: '128 spp · high detail hero render',
  },
}

export interface CyclesCameraPose {
  position: [number, number, number]
  target: [number, number, number]
  projectionMode: CameraProjectionMode
  fovDeg: number
  orthoScale: number
}

export interface CyclesCaptureResult {
  glbBase64: string
  camera: CyclesCameraPose
  center: [number, number, number]
  boundRadius: number
  viewportWidth: number
  viewportHeight: number
}

export interface CyclesRenderPayload {
  objectId: string
  glbBase64: string
  camera: CyclesCameraPose
  center: [number, number, number]
  boundRadius: number
  viewportWidth: number
  viewportHeight: number
  quality: CyclesQualityId
  samples: number
  maxWidth: number
  mode: CyclesMode
  frameCount: number
  transparent: boolean
  groundShadow?: boolean
  signal?: AbortSignal
}

export interface CyclesRenderResult {
  ok: boolean
  frames: string[]
  device?: string
  blenderVersion?: string
  durationMs?: number
  error?: string
}

interface ViewerRuntime {
  scene: THREE.Scene
  renderer: THREE.WebGLRenderer
  perspCam: THREE.PerspectiveCamera
  orthoCam: THREE.OrthographicCamera
  activeCam: THREE.PerspectiveCamera | THREE.OrthographicCamera
  controls: OrbitControls
  ground: THREE.Mesh
  grid: THREE.GridHelper
}

function getViewerRuntime(): ViewerRuntime {
  const rt = (window as unknown as { __studioViewer?: ViewerRuntime }).__studioViewer
  if (!rt?.scene || !rt.activeCam || !rt.controls || !rt.renderer) {
    throw new Error('3D viewport is not ready yet.')
  }
  return rt
}

function isLightOrCamera(obj: THREE.Object3D): boolean {
  return Boolean((obj as THREE.Light).isLight || (obj as THREE.Camera).isCamera)
}

function isExcludedObject(obj: THREE.Object3D, rt: ViewerRuntime): boolean {
  return obj === rt.ground || obj === rt.grid || isLightOrCamera(obj) || isStudioHelper(obj)
}

/**
 * Converts an ArrayBuffer to base64 in fixed chunks without spreading large
 * typed arrays onto the call stack (safe for >15 MB GLBs).
 */
export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  const chunkSize = 0x8000
  const chunks: string[] = []
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const end = Math.min(bytes.length, i + chunkSize)
    let chunk = ''
    for (let j = i; j < end; j++) {
      chunk += String.fromCharCode(bytes[j])
    }
    chunks.push(chunk)
  }
  return btoa(chunks.join(''))
}

export async function fetchCyclesStatus(signal?: AbortSignal): Promise<CyclesStatusResponse> {
  try {
    const res = await fetch('./api/cycles-status', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    })
    const data = (await res.json().catch(() => ({}))) as Partial<CyclesStatusResponse>
    if (!res.ok) {
      return {
        available: false,
        error: data.error ?? `Status check failed (HTTP ${res.status}).`,
      }
    }
    return {
      available: Boolean(data.available),
      binary: typeof data.binary === 'string' ? data.binary : undefined,
      version: typeof data.version === 'string' ? data.version : undefined,
      canExportVideo: Boolean(data.canExportVideo),
      canExportWebp: Boolean(data.canExportWebp),
      canExportZip: Boolean(data.canExportZip),
      error: typeof data.error === 'string' ? data.error : undefined,
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    return {
      available: false,
      error: err instanceof Error ? err.message : 'Unable to reach Cycles backend.',
    }
  }
}

export async function captureStudioGlbAndCamera(options: {
  objectId: string
  maxWidth: number
  autoFrame?: boolean
  mode?: CyclesMode
}): Promise<CyclesCaptureResult> {
  const rt = getViewerRuntime()
  rt.scene.updateMatrixWorld(true)

  const exportTargets: THREE.Object3D[] = []
  for (let i = 0; i < rt.scene.children.length; i++) {
    const child = rt.scene.children[i]
    if (!isExcludedObject(child, rt)) {
      exportTargets.push(child)
    }
  }

  if (exportTargets.length === 0) {
    throw new Error('No visible 3D assembly found in the viewport.')
  }

  // Compute bounding sphere strictly from visible assembly meshes (excluding helpers, ground, grid, lights, cameras)
  const box = new THREE.Box3()
  const meshBox = new THREE.Box3()
  let hasMesh = false

  const visitForBounds = (node: THREE.Object3D) => {
    if (!node.visible || isExcludedObject(node, rt)) return
    if ((node as THREE.Mesh).isMesh) {
      const mesh = node as THREE.Mesh
      if (mesh.geometry) {
        mesh.geometry.computeBoundingBox()
        if (mesh.geometry.boundingBox) {
          meshBox.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld)
          if (!hasMesh) {
            box.copy(meshBox)
            hasMesh = true
          } else {
            box.union(meshBox)
          }
        }
      }
    }
    for (let i = 0; i < node.children.length; i++) {
      visitForBounds(node.children[i])
    }
  }

  for (const target of exportTargets) {
    visitForBounds(target)
  }

  const centerVec = hasMesh ? box.getCenter(new THREE.Vector3()) : new THREE.Vector3(0, 0.1, 0)
  const sphere = hasMesh ? box.getBoundingSphere(new THREE.Sphere()) : null
  const boundRadius = sphere && Number.isFinite(sphere.radius) && sphere.radius > 1e-4 ? sphere.radius : 0.25

  // Scale output dimensions cleanly to requested maxWidth preserving aspect ratio (supports upscaling up to 5K!)
  const dom = rt.renderer.domElement
  const rawW = Math.max(1, dom.clientWidth || dom.width || 1280)
  const rawH = Math.max(1, dom.clientHeight || dom.height || 800)
  const targetW = Math.max(320, Math.min(5120, options.maxWidth))
  const scale = targetW / rawW
  const even = (n: number) => Math.max(240, Math.round(n / 2) * 2)
  let viewportWidth = even(rawW * scale)
  let viewportHeight = even(rawH * scale)
  if (viewportHeight > 3600) {
    const hScale = 3600 / viewportHeight
    viewportWidth = even(viewportWidth * hScale)
    viewportHeight = 3600
  }

  // Read active camera pose & projection directly from the live Studio viewer
  const cam = rt.activeCam
  const tgt = rt.controls.target
  const isPersp = Boolean((cam as THREE.PerspectiveCamera).isPerspectiveCamera)
  const projectionMode: CameraProjectionMode = isPersp ? 'perspective' : 'orthographic'
  const fovDeg = isPersp ? (cam as THREE.PerspectiveCamera).fov : 36
  let orthoScale = isPersp
    ? boundRadius * 2.4
    : ((cam as THREE.OrthographicCamera).top - (cam as THREE.OrthographicCamera).bottom) /
      Math.max(0.01, (cam as THREE.OrthographicCamera).zoom)

  const camPos = cam.position.clone()
  const camTarget = tgt.clone()

  if (options.autoFrame && hasMesh) {
    const viewDir = camPos.clone().sub(camTarget)
    if (viewDir.lengthSq() < 1e-6) viewDir.set(1, 0.75, 1)
    viewDir.normalize()

    const worldUp = new THREE.Vector3(0, 1, 0)
    const right = new THREE.Vector3().crossVectors(worldUp, viewDir)
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0)
    else right.normalize()
    const up = new THREE.Vector3().crossVectors(viewDir, right).normalize()

    const aspect = viewportWidth / Math.max(1, viewportHeight)
    const fill = 0.86

    let spanX = 0
    let spanY = 0
    let spanZ = 0
    if (options.mode === 'turntable') {
      const size = box.getSize(new THREE.Vector3())
      const horizDiag = Math.hypot(size.x, size.z)
      const elevSin = Math.abs(viewDir.y)
      const elevCos = Math.hypot(viewDir.x, viewDir.z)
      spanX = horizDiag
      spanY = size.y * elevCos + horizDiag * elevSin
      spanZ = horizDiag
    } else {
      let minX = Infinity, maxX = -Infinity
      let minY = Infinity, maxY = -Infinity
      let minZ = Infinity, maxZ = -Infinity
      const corner = new THREE.Vector3()
      for (const cx of [box.min.x, box.max.x]) {
        for (const cy of [box.min.y, box.max.y]) {
          for (const cz of [box.min.z, box.max.z]) {
            corner.set(cx, cy, cz).sub(centerVec)
            const px = corner.dot(right)
            const py = corner.dot(up)
            const pz = corner.dot(viewDir)
            if (px < minX) minX = px
            if (px > maxX) maxX = px
            if (py < minY) minY = py
            if (py > maxY) maxY = py
            if (pz < minZ) minZ = pz
            if (pz > maxZ) maxZ = pz
          }
        }
      }
      spanX = Math.max(0.01, maxX - minX)
      spanY = Math.max(0.01, maxY - minY)
      spanZ = Math.max(0.01, maxZ - minZ)
    }

    camTarget.copy(centerVec)
    if (isPersp) {
      const vFov = THREE.MathUtils.degToRad(fovDeg)
      const tanHalfV = Math.tan(vFov * 0.5)
      const tanHalfH = tanHalfV * aspect
      const distV = (spanY * 0.5) / (fill * tanHalfV)
      const distH = (spanX * 0.5) / (fill * tanHalfH)
      const dist = Math.max(distV, distH) + spanZ * 0.5
      camPos.copy(centerVec).addScaledVector(viewDir, dist)
    } else {
      orthoScale = Math.max(spanY, spanX / aspect) / fill
      camPos.copy(centerVec).addScaledVector(viewDir, Math.max(1.2, boundRadius * 3.2))
    }
  }

  const camera: CyclesCameraPose = {
    position: [camPos.x, camPos.y, camPos.z],
    target: [camTarget.x, camTarget.y, camTarget.z],
    projectionMode,
    fovDeg,
    orthoScale,
  }

  // Temporarily hide ground, grid, lights, cameras, and __studioHelper nodes during GLB export
  const savedVisibility: Array<{ obj: THREE.Object3D; visible: boolean }> = []
  const hideTemporarily = (obj: THREE.Object3D) => {
    savedVisibility.push({ obj, visible: obj.visible })
    obj.visible = false
  }

  const walkToHideExcluded = (node: THREE.Object3D) => {
    if (isExcludedObject(node, rt)) {
      if (node.visible) hideTemporarily(node)
      return
    }
    for (let i = 0; i < node.children.length; i++) {
      walkToHideExcluded(node.children[i])
    }
  }

  let glbBuffer: ArrayBuffer
  try {
    if (rt.ground.visible) hideTemporarily(rt.ground)
    if (rt.grid.visible) hideTemporarily(rt.grid)
    for (const target of exportTargets) {
      walkToHideExcluded(target)
    }

    // Guard against Chromium GPU-evicted blank (0,0,0,0) canvases before wasting a long Cycles render.
    // Scan native canvas pixels directly (never downsample — thin 1-4px grid lines disappear at 16x16!).
    const blankTextures: string[] = []
    const checkedTextures = new Set<THREE.Texture>()
    const inspectTexture = (matName: string, tex: THREE.Texture | null | undefined) => {
      if (!tex || checkedTextures.has(tex)) return
      checkedTextures.add(tex)
      const img = tex.image as unknown
      if (!(img instanceof HTMLCanvasElement) || img.width === 0 || img.height === 0) return
      try {
        const srcCtx = img.getContext('2d')
        if (!srcCtx) return
        const data = srcCtx.getImageData(0, 0, img.width, img.height).data
        let nonZero = false
        for (let i = 3; i < data.length; i += 4) {
          if (data[i] !== 0) {
            nonZero = true
            break
          }
        }
        if (!nonZero) blankTextures.push(matName || 'unnamed')
      } catch {
        // ignore unreadable canvas
      }
    }
    for (const target of exportTargets) {
      target.traverse(node => {
        if (!(node as THREE.Mesh).isMesh) return
        const mat = (node as THREE.Mesh).material
        const list = Array.isArray(mat) ? mat : [mat]
        for (const m of list) {
          if (!m) continue
          const std = m as THREE.MeshStandardMaterial
          inspectTexture(m.name, std.map)
          inspectTexture(m.name, std.emissiveMap)
        }
      })
    }
    if (blankTextures.length > 0) {
      throw new Error(
        `Browser canvas texture evicted (${blankTextures.slice(0, 3).join(', ')}). Reload the page before rendering Cycles.`
      )
    }

    const exporter = new GLTFExporter()
    const input = exportTargets.length === 1 ? exportTargets[0] : exportTargets
    const parsed = await exporter.parseAsync(input, {
      binary: true,
      onlyVisible: true,
    })
    if (!(parsed instanceof ArrayBuffer)) {
      throw new Error(`Expected binary GLB buffer for "${options.objectId}".`)
    }
    glbBuffer = parsed
  } finally {
    for (let i = savedVisibility.length - 1; i >= 0; i--) {
      const entry = savedVisibility[i]
      entry.obj.visible = entry.visible
    }
  }

  return {
    glbBase64: arrayBufferToBase64(glbBuffer),
    camera,
    center: [centerVec.x, centerVec.y, centerVec.z],
    boundRadius,
    viewportWidth,
    viewportHeight,
  }
}

export async function requestCyclesRender(payload: CyclesRenderPayload): Promise<CyclesRenderResult> {
  const { signal, ...body } = payload
  try {
    const res = await fetch('./api/cycles-render', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    })
    const data = (await res.json().catch(() => ({}))) as Partial<CyclesRenderResult>
    if (!res.ok || data.ok === false) {
      return {
        ok: false,
        frames: [],
        error: data.error ?? `Cycles render failed (HTTP ${res.status}).`,
      }
    }
    const frames = Array.isArray(data.frames)
      ? data.frames.filter((f): f is string => typeof f === 'string' && f.length > 0)
      : []
    if (frames.length === 0) {
      return {
        ok: false,
        frames: [],
        error: data.error ?? 'Cycles returned no rendered frames.',
      }
    }
    return {
      ok: true,
      frames,
      device: typeof data.device === 'string' ? data.device : undefined,
      blenderVersion: typeof data.blenderVersion === 'string' ? data.blenderVersion : undefined,
      durationMs: typeof data.durationMs === 'number' ? data.durationMs : undefined,
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    return {
      ok: false,
      frames: [],
      error: err instanceof Error ? err.message : 'Network error calling Cycles renderer.',
    }
  }
}

export async function startCyclesJob(
  payload: CyclesRenderPayload
): Promise<{ ok: boolean; jobId?: string; totalFrames?: number; cacheDir?: string; error?: string }> {
  const { signal, ...body } = payload
  try {
    const res = await fetch('./api/cycles-render-start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    })
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean
      jobId?: string
      totalFrames?: number
      cacheDir?: string
      error?: string
    }
    if (!res.ok || !data.ok || !data.jobId) {
      return { ok: false, error: data.error ?? `Failed to start job (HTTP ${res.status}).` }
    }
    return { ok: true, jobId: data.jobId, totalFrames: data.totalFrames, cacheDir: data.cacheDir }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    return { ok: false, error: err instanceof Error ? err.message : 'Network error starting Cycles.' }
  }
}

export async function fetchActiveCyclesJobs(signal?: AbortSignal): Promise<CyclesJobStatus[]> {
  try {
    const res = await fetch('./api/cycles-active', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    })
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean
      jobs?: CyclesJobStatus[]
    }
    if (!res.ok || !data.ok || !Array.isArray(data.jobs)) return []
    return data.jobs
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    return []
  }
}

export async function pollCyclesJob(jobId: string, signal?: AbortSignal): Promise<CyclesJobStatus> {
  const res = await fetch(`./api/cycles-job?id=${encodeURIComponent(jobId)}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  })
  const data = (await res.json().catch(() => ({}))) as Partial<CyclesJobStatus>
  if (!res.ok || !data.ok) {
    throw new Error(data.error ?? `Job status check failed (HTTP ${res.status}).`)
  }
  return {
    ok: true,
    jobId: data.jobId ?? jobId,
    objectId: data.objectId,
    state: data.state ?? 'running',
    completedFrames: data.completedFrames ?? 0,
    totalFrames: data.totalFrames ?? 0,
    frames: Array.isArray(data.frames) ? data.frames : [],
    elapsedMs: data.elapsedMs ?? 0,
    etaMs: data.etaMs ?? null,
    durationMs: data.durationMs,
    device: data.device,
    blenderVersion: data.blenderVersion,
    transparentBg: data.transparentBg,
    error: data.error,
    cacheDir: data.cacheDir,
  }
}

export async function cancelCyclesJob(jobId: string): Promise<CyclesJobStatus | null> {
  try {
    const res = await fetch(`./api/cycles-cancel?id=${encodeURIComponent(jobId)}`, {
      method: 'POST',
    })
    const data = (await res.json().catch(() => ({}))) as Partial<CyclesJobStatus>
    if (!res.ok || !data.ok) return null
    return {
      ok: true,
      jobId: data.jobId ?? jobId,
      state: 'cancelled',
      completedFrames: data.completedFrames ?? 0,
      totalFrames: data.totalFrames ?? data.completedFrames ?? 0,
      frames: Array.isArray(data.frames) ? data.frames : [],
      elapsedMs: data.elapsedMs ?? 0,
      etaMs: null,
      cacheDir: data.cacheDir,
    }
  } catch {
    return null
  }
}

export function getCyclesExportUrl(
  jobId: string,
  format: CyclesExportFormat,
  fps = 24,
  durationSec?: number
): string {
  const qs = new URLSearchParams({
    id: jobId,
    format,
    fps: String(fps),
  })
  if (typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0) {
    qs.set('durationSec', String(durationSec))
  }
  return `./api/cycles-export?${qs.toString()}`
}

export function triggerFileDownload(url: string, filename: string): void {
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}

export interface CyclesHistoryItem {
  jobId: string
  objectId: string
  mode: CyclesMode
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
}

export async function fetchCyclesHistory(objectId?: string): Promise<CyclesHistoryItem[]> {
  try {
    const qs = objectId ? `?objectId=${encodeURIComponent(objectId)}` : ''
    const res = await fetch(`./api/cycles-history${qs}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    })
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean
      items?: CyclesHistoryItem[]
    }
    if (!res.ok || !data.ok || !Array.isArray(data.items)) return []
    return data.items
  } catch {
    return []
  }
}

export async function deleteCyclesHistoryItem(jobId: string): Promise<boolean> {
  try {
    const res = await fetch(`./api/cycles-history?id=${encodeURIComponent(jobId)}`, {
      method: 'DELETE',
    })
    return res.ok
  } catch {
    return false
  }
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  const link = document.createElement('a')
  link.href = dataUrl
  link.download = filename.toLowerCase().endsWith('.png') ? filename : `${filename}.png`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}
