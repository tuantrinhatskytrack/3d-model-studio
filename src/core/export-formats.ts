import * as THREE from 'three'
import { serializeAssemblyToGlbBuffer } from './export-glb.ts'
import {
  computeContourStrokeWidthPx,
  computeCreaseStrokeWidthPx,
  computeCreaseThresholdDeg,
  isStudioHelper,
  type StudioAssemblyController,
} from './technical-overlays.ts'
import type {
  CameraAngles,
  CameraProjectionMode,
  ExportGlbOptions,
  ProjectedCallout,
  StudioRenderMode,
} from './types.ts'

export interface ExportCaptureContext {
  scene: THREE.Scene
  renderer: THREE.WebGLRenderer
  activeCam: THREE.PerspectiveCamera | THREE.OrthographicCamera
  ground: THREE.Mesh
  grid: THREE.GridHelper
  target: THREE.Vector3
  viewportWidth: number
  viewportHeight: number
  boundRadius: number
  center: THREE.Vector3
  fovDeg: number
  renderMode: StudioRenderMode
  projectionMode: CameraProjectionMode
  cameraAngles: CameraAngles
  cameraPresetLabel: string
  explodePercent: number
  edgeDetailPercent: number
  creasesPercent: number
  dashedGuidesVisible: boolean
  calloutsVisible: boolean
  callouts: ProjectedCallout[]
  dimensionsMm: [number, number, number]
  blueprintCode: string
  objectName: string
  renderTransparentFrame?: () => void
}

function recordLastExport(filename: string, blob: Blob, previewText?: string): void {
  const win = window as unknown as Record<string, unknown>
  win.__lastStudioExport = {
    filename,
    size: blob.size,
    type: blob.type,
    preview: previewText ? previewText.slice(0, 240) : undefined,
    timestamp: Date.now(),
  }
}

function triggerBlobDownload(blob: Blob, filename: string, previewText?: string): void {
  recordLastExport(filename, blob, previewText)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  const chunkSize = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(bytes.length, i + chunkSize))
    binary += String.fromCharCode(...sub)
  }
  return btoa(binary)
}

/**
 * Exports a native binary `.blend` scene matching the user's current geometry parameters,
 * material overrides, visible parts, exploded pose, render mood, and camera projection/pose.
 */
export async function downloadAssemblyForBlender(
  controller: StudioAssemblyController,
  objectId: string,
  options: ExportGlbOptions,
  ctx: Pick<
    ExportCaptureContext,
    | 'activeCam'
    | 'target'
    | 'projectionMode'
    | 'cameraAngles'
    | 'objectName'
    | 'viewportWidth'
    | 'viewportHeight'
    | 'boundRadius'
    | 'center'
    | 'fovDeg'
    | 'renderMode'
    | 'explodePercent'
  >
): Promise<void> {
  const glbBuffer = await serializeAssemblyToGlbBuffer(controller, options)
  const glbBase64 = arrayBufferToBase64(glbBuffer)

  const camPos = ctx.activeCam.position
  const tgt = ctx.target
  const isOrtho = ctx.projectionMode === 'orthographic'
  const orthoCam = isOrtho ? (ctx.activeCam as THREE.OrthographicCamera) : null
  const orthoScale = orthoCam
    ? (orthoCam.top - orthoCam.bottom) / Math.max(0.01, orthoCam.zoom)
    : ctx.boundRadius * 2.4

  const response = await fetch('./api/export-blend', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      objectId,
      objectName: ctx.objectName,
      glbBase64,
      renderMode: ctx.renderMode,
      explodePercent: ctx.explodePercent,
      viewportWidth: ctx.viewportWidth,
      viewportHeight: ctx.viewportHeight,
      boundRadius: ctx.boundRadius,
      center: [ctx.center.x, ctx.center.y, ctx.center.z],
      camera: {
        position: [camPos.x, camPos.y, camPos.z],
        target: [tgt.x, tgt.y, tgt.z],
        projectionMode: ctx.projectionMode,
        fovDeg: ctx.fovDeg,
        orthoScale,
        angles: ctx.cameraAngles,
      },
    }),
  })

  if (!response.ok) {
    let reason = `HTTP ${response.status}`
    try {
      const errJson = (await response.json()) as { error?: string }
      if (errJson.error) reason = errJson.error
    } catch {
      // ignore parse errors on non-JSON failure responses
    }
    throw new Error(`Blender .blend export failed: ${reason}`)
  }

  const blendBuffer = await response.arrayBuffer()
  const magic = new TextDecoder().decode(new Uint8Array(blendBuffer, 0, Math.min(7, blendBuffer.byteLength)))
  const blob = new Blob([blendBuffer], { type: 'application/x-blender' })
  triggerBlobDownload(blob, `${objectId}.blend`, `${magic} (${blendBuffer.byteLength} bytes)`)
}

/**
 * Exports a transparent-background PNG of the active 3D viewport (plus optional callout labels).
 */
export async function downloadViewportAsTransparentPng(
  ctx: ExportCaptureContext,
  objectId: string
): Promise<void> {
  const { renderer, scene, activeCam, ground, grid, callouts, calloutsVisible, renderMode } = ctx
  const prevGroundVis = ground.visible
  const prevGridVis = grid.visible
  const prevClearColor = new THREE.Color()
  renderer.getClearColor(prevClearColor)
  const prevClearAlpha = renderer.getClearAlpha()

  const outCanvas = document.createElement('canvas')
  const pixelW = renderer.domElement.width
  const pixelH = renderer.domElement.height
  outCanvas.width = Math.max(1, pixelW)
  outCanvas.height = Math.max(1, pixelH)

  try {
    ground.visible = false
    grid.visible = false
    renderer.setClearColor(0x000000, 0)
    renderer.clear()
    if (ctx.renderTransparentFrame) {
      ctx.renderTransparentFrame()
    } else {
      renderer.render(scene, activeCam)
    }

    const c2d = outCanvas.getContext('2d')
    if (!c2d) throw new Error('Unable to acquire 2D context for PNG export.')

    c2d.clearRect(0, 0, outCanvas.width, outCanvas.height)
    c2d.drawImage(renderer.domElement, 0, 0)

    if (calloutsVisible && callouts.length > 0) {
      const scaleX = outCanvas.width / Math.max(1, ctx.viewportWidth)
      const scaleY = outCanvas.height / Math.max(1, ctx.viewportHeight)
      c2d.save()
      c2d.scale(scaleX, scaleY)

      const strokeCol = renderMode === 'blueprint' ? '#3b82f6' : '#334155'
      const textCol = renderMode === 'blueprint' ? '#2563eb' : '#0f172a'
      c2d.strokeStyle = strokeCol
      c2d.fillStyle = textCol
      c2d.lineWidth = 1.15
      c2d.font = '600 10px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'

      for (const c of callouts) {
        const outerX = c.side === 'left' ? 12 : Math.max(c.shelfX + 12, ctx.viewportWidth - 12)
        c2d.beginPath()
        c2d.moveTo(outerX, c.labelY)
        c2d.lineTo(c.shelfX, c.labelY)
        c2d.lineTo(c.elbowX, c.elbowY)
        c2d.lineTo(c.anchorX, c.anchorY)
        c2d.stroke()

        // Arrowhead at anchor
        const dx = c.anchorX - c.elbowX
        const dy = c.anchorY - c.elbowY
        const len = Math.hypot(dx, dy)
        if (len > 1e-3) {
          const ux = dx / len
          const uy = dy / len
          const px = -uy
          const py = ux
          c2d.beginPath()
          c2d.moveTo(c.anchorX, c.anchorY)
          c2d.lineTo(c.anchorX - ux * 6.5 + px * 2.6, c.anchorY - uy * 6.5 + py * 2.6)
          c2d.lineTo(c.anchorX - ux * 6.5 - px * 2.6, c.anchorY - uy * 6.5 - py * 2.6)
          c2d.closePath()
          c2d.fillStyle = strokeCol
          c2d.fill()
        }

        c2d.fillStyle = textCol
        c2d.textAlign = c.side === 'left' ? 'left' : 'right'
        c2d.textBaseline = 'alphabetic'
        c2d.fillText(c.label, outerX, c.labelY - 4)
      }
      c2d.restore()
    }
  } finally {
    ground.visible = prevGroundVis
    grid.visible = prevGridVis
    renderer.setClearColor(prevClearColor, prevClearAlpha)
    renderer.render(scene, activeCam)
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    outCanvas.toBlob(b => {
      if (b) resolve(b)
      else reject(new Error('PNG encoding failed.'))
    }, 'image/png')
  })
  triggerBlobDownload(blob, `${objectId}-transparent.png`)
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function unpackRgbaDepth(r: number, g: number, b: number, a: number): number {
  const unpackDownscale = 255 / 256
  return (
    (r / 255) * unpackDownscale +
    (g / 255) * (unpackDownscale / 256) +
    (b / 255) * (unpackDownscale / 65536) +
    (a / 255) * (1 / 16777216)
  )
}

function fragDepthToLinearDist(
  fragZ: number,
  cam: THREE.PerspectiveCamera | THREE.OrthographicCamera
): number {
  const near = cam.near
  const far = cam.far
  if ((cam as THREE.PerspectiveCamera).isPerspectiveCamera) {
    const denom = (far - near) * fragZ - far
    return Math.abs(denom) > 1e-7 ? -(near * far) / denom : far
  }
  return near + fragZ * (far - near)
}

/**
 * Precomputes smooth vertex normals per triangle corner (welding neighboring face normals
 * within `weldDeg` so curved shells & fillets keep continuous tangent planes while sharp
 * creases stay split for `EdgesGeometry`).
 */
interface SmoothSilhouetteCache {
  triCount: number
  positions: Float32Array
  normals: Float32Array
}

export function buildSmoothSilhouetteCache(
  geometry: THREE.BufferGeometry,
  weldDeg: number
): SmoothSilhouetteCache | null {
  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute | undefined
  if (!posAttr || posAttr.count < 3) return null

  const index = geometry.getIndex()
  const triCount = index ? Math.floor(index.count / 3) : Math.floor(posAttr.count / 3)
  if (triCount === 0) return null

  const positions = new Float32Array(triCount * 9)
  const faceNormals = new Float32Array(triCount * 3)
  const keys = new Array<string>(triCount * 3)

  const p0 = new THREE.Vector3()
  const p1 = new THREE.Vector3()
  const p2 = new THREE.Vector3()
  const e1 = new THREE.Vector3()
  const e2 = new THREE.Vector3()
  const fn = new THREE.Vector3()

  const qKey = (v: THREE.Vector3) =>
    `${Math.round(v.x * 1e5)},${Math.round(v.y * 1e5)},${Math.round(v.z * 1e5)}`

  const buckets = new Map<string, number[]>()

  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2

    p0.fromBufferAttribute(posAttr, i0)
    p1.fromBufferAttribute(posAttr, i1)
    p2.fromBufferAttribute(posAttr, i2)

    e1.subVectors(p1, p0)
    e2.subVectors(p2, p0)
    fn.crossVectors(e1, e2)
    if (fn.lengthSq() < 1e-18) continue
    fn.normalize()

    const pb = t * 9
    positions[pb] = p0.x
    positions[pb + 1] = p0.y
    positions[pb + 2] = p0.z
    positions[pb + 3] = p1.x
    positions[pb + 4] = p1.y
    positions[pb + 5] = p1.z
    positions[pb + 6] = p2.x
    positions[pb + 7] = p2.y
    positions[pb + 8] = p2.z

    const fb = t * 3
    faceNormals[fb] = fn.x
    faceNormals[fb + 1] = fn.y
    faceNormals[fb + 2] = fn.z

    const cornerKeys = [qKey(p0), qKey(p1), qKey(p2)]
    for (let c = 0; c < 3; c++) {
      const k = cornerKeys[c]
      keys[t * 3 + c] = k
      const arr = buckets.get(k)
      if (arr) arr.push(t)
      else buckets.set(k, [t])
    }
  }

  const cosWeld = Math.cos(THREE.MathUtils.degToRad(Math.max(weldDeg, 30)))
  const normals = new Float32Array(triCount * 9)

  for (let t = 0; t < triCount; t++) {
    const fb = t * 3
    const fx = faceNormals[fb]
    const fy = faceNormals[fb + 1]
    const fz = faceNormals[fb + 2]
    if (fx === 0 && fy === 0 && fz === 0) continue

    for (let c = 0; c < 3; c++) {
      const key = keys[t * 3 + c]
      const list = key ? buckets.get(key) : undefined
      let ax = fx
      let ay = fy
      let az = fz
      if (list && list.length > 1) {
        ax = 0
        ay = 0
        az = 0
        for (let k = 0; k < list.length; k++) {
          const nt = list[k]
          const nb = nt * 3
          const nx = faceNormals[nb]
          const ny = faceNormals[nb + 1]
          const nz = faceNormals[nb + 2]
          if (fx * nx + fy * ny + fz * nz >= cosWeld) {
            ax += nx
            ay += ny
            az += nz
          }
        }
      }
      const len = Math.hypot(ax, ay, az)
      const outIdx = (t * 3 + c) * 3
      if (len > 1e-8) {
        normals[outIdx] = ax / len
        normals[outIdx + 1] = ay / len
        normals[outIdx + 2] = az / len
      } else {
        normals[outIdx] = fx
        normals[outIdx + 1] = fy
        normals[outIdx + 2] = fz
      }
    }
  }

  return { triCount, positions, normals }
}

/**
 * Extracts continuous smooth-surface silhouette contours via zero-crossing isoline marching
 * of `dot(viewDir, smoothVertexNormal) = 0` across every triangle so curved shells (head,
 * torso, cylinders, toruses, fillets) export unbroken vector curves matching WebGL silhouettes.
 */
export function extractSmoothSilhouetteEdges(
  cache: SmoothSilhouetteCache,
  worldTransform: THREE.Matrix4,
  cam: THREE.PerspectiveCamera | THREE.OrthographicCamera,
  camWorldPos: THREE.Vector3,
  camForwardWorld: THREE.Vector3
): Float32Array {
  const invMat = new THREE.Matrix4().copy(worldTransform).invert()
  const isPersp = (cam as THREE.PerspectiveCamera).isPerspectiveCamera
  const localCamPos = camWorldPos.clone().applyMatrix4(invMat)
  const localViewDir = camForwardWorld.clone().transformDirection(invMat).negate()

  const { triCount, positions, normals } = cache
  const segments: number[] = []
  const crossings: number[] = [0, 0, 0, 0, 0, 0]

  for (let t = 0; t < triCount; t++) {
    const pb = t * 9
    const nx0 = normals[pb]
    const ny0 = normals[pb + 1]
    const nz0 = normals[pb + 2]
    if (nx0 === 0 && ny0 === 0 && nz0 === 0) continue

    const p0x = positions[pb]
    const p0y = positions[pb + 1]
    const p0z = positions[pb + 2]
    const p1x = positions[pb + 3]
    const p1y = positions[pb + 4]
    const p1z = positions[pb + 5]
    const p2x = positions[pb + 6]
    const p2y = positions[pb + 7]
    const p2z = positions[pb + 8]

    const s0 = isPersp
      ? (localCamPos.x - p0x) * nx0 + (localCamPos.y - p0y) * ny0 + (localCamPos.z - p0z) * nz0
      : localViewDir.x * nx0 + localViewDir.y * ny0 + localViewDir.z * nz0
    const s1 = isPersp
      ? (localCamPos.x - p1x) * normals[pb + 3] +
        (localCamPos.y - p1y) * normals[pb + 4] +
        (localCamPos.z - p1z) * normals[pb + 5]
      : localViewDir.x * normals[pb + 3] +
        localViewDir.y * normals[pb + 4] +
        localViewDir.z * normals[pb + 5]
    const s2 = isPersp
      ? (localCamPos.x - p2x) * normals[pb + 6] +
        (localCamPos.y - p2y) * normals[pb + 7] +
        (localCamPos.z - p2z) * normals[pb + 8]
      : localViewDir.x * normals[pb + 6] +
        localViewDir.y * normals[pb + 7] +
        localViewDir.z * normals[pb + 8]

    const posCount = (s0 > 0 ? 1 : 0) + (s1 > 0 ? 1 : 0) + (s2 > 0 ? 1 : 0)
    if (posCount === 0 || posCount === 3) continue

    let crossIdx = 0
    const testEdge = (
      ax: number,
      ay: number,
      az: number,
      sa: number,
      bx: number,
      by: number,
      bz: number,
      sb: number
    ) => {
      if ((sa > 0) === (sb > 0)) return
      const denom = sa - sb
      const alpha = Math.abs(denom) > 1e-10 ? Math.max(0, Math.min(1, sa / denom)) : 0.5
      crossings[crossIdx++] = ax + (bx - ax) * alpha
      crossings[crossIdx++] = ay + (by - ay) * alpha
      crossings[crossIdx++] = az + (bz - az) * alpha
    }

    testEdge(p0x, p0y, p0z, s0, p1x, p1y, p1z, s1)
    testEdge(p1x, p1y, p1z, s1, p2x, p2y, p2z, s2)
    testEdge(p2x, p2y, p2z, s2, p0x, p0y, p0z, s0)

    if (crossIdx === 6) {
      const dx = crossings[3] - crossings[0]
      const dy = crossings[4] - crossings[1]
      const dz = crossings[5] - crossings[2]
      if (dx * dx + dy * dy + dz * dz > 1e-13) {
        segments.push(
          crossings[0],
          crossings[1],
          crossings[2],
          crossings[3],
          crossings[4],
          crossings[5]
        )
      }
    }
  }

  return new Float32Array(segments)
}

function simplifyClosedPolylineRdp(pts: number[], epsSq: number): number[] {
  const count = pts.length / 2
  if (count <= 4) return pts

  // Pick two farthest opposite anchor points so closed-loop simplification never creates a pinch artifact
  let maxDistSq = -1
  let splitIdx = Math.floor(count / 2)
  const ax = pts[0]
  const ay = pts[1]
  for (let i = 1; i < count; i++) {
    const dx = pts[i * 2] - ax
    const dy = pts[i * 2 + 1] - ay
    const d2 = dx * dx + dy * dy
    if (d2 > maxDistSq) {
      maxDistSq = d2
      splitIdx = i
    }
  }

  const rdpRange = (arr: number[], start: number, end: number, out: number[]) => {
    if (end - start <= 1) return
    const x1 = arr[start * 2]
    const y1 = arr[start * 2 + 1]
    const x2 = arr[end * 2]
    const y2 = arr[end * 2 + 1]
    const vx = x2 - x1
    const vy = y2 - y1
    const segLenSq = vx * vx + vy * vy

    let bestDistSq = -1
    let bestIdx = -1
    for (let i = start + 1; i < end; i++) {
      const px = arr[i * 2] - x1
      const py = arr[i * 2 + 1] - y1
      let d2: number
      if (segLenSq < 1e-10) {
        d2 = px * px + py * py
      } else {
        const proj = Math.max(0, Math.min(1, (px * vx + py * vy) / segLenSq))
        const rx = px - vx * proj
        const ry = py - vy * proj
        d2 = rx * rx + ry * ry
      }
      if (d2 > bestDistSq) {
        bestDistSq = d2
        bestIdx = i
      }
    }

    if (bestDistSq > epsSq && bestIdx > start) {
      rdpRange(arr, start, bestIdx, out)
      out.push(arr[bestIdx * 2], arr[bestIdx * 2 + 1])
      rdpRange(arr, bestIdx, end, out)
    }
  }

  const firstHalfOut = [pts[0], pts[1]]
  rdpRange(pts, 0, splitIdx, firstHalfOut)
  firstHalfOut.push(pts[splitIdx * 2], pts[splitIdx * 2 + 1])

  const wrapped: number[] = []
  for (let i = splitIdx; i < count; i++) {
    wrapped.push(pts[i * 2], pts[i * 2 + 1])
  }
  wrapped.push(pts[0], pts[1])

  const secondHalfOut: number[] = []
  rdpRange(wrapped, 0, wrapped.length / 2 - 1, secondHalfOut)

  return [...firstHalfOut, ...secondHalfOut]
}

/**
 * Traces closed vector contours (`M... L... Z`) from a quantized band bitmap via Marching Squares
 * + Ramer-Douglas-Peucker simplification so technical cel shading & HLR masks export cleanly to Figma.
 */
function traceBandMaskToSvgPath(
  bands: Uint8Array,
  bw: number,
  bh: number,
  minLevel: number,
  scaleX: number,
  scaleY: number
): string {
  // Find tight bounding box to avoid scanning empty background pixels
  let minX = bw
  let minY = bh
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < bh; y++) {
    const rowOff = y * bw
    for (let x = 0; x < bw; x++) {
      if (bands[rowOff + x] >= minLevel) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < minX || maxY < minY) return ''

  const padMinX = minX - 1
  const padMaxX = maxX
  const padMinY = minY - 1
  const padMaxY = maxY

  const inside = (px: number, py: number) =>
    px >= 0 && px < bw && py >= 0 && py < bh && bands[py * bw + px] >= minLevel

  const stride2 = bw * 2 + 4
  const nextMap = new Map<number, number>()
  const keyOf = (vx2: number, vy2: number) => (vy2 + 2) * stride2 + (vx2 + 2)
  const addEdge = (ax2: number, ay2: number, bx2: number, by2: number) => {
    nextMap.set(keyOf(ax2, ay2), keyOf(bx2, by2))
  }

  for (let cy = padMinY; cy <= padMaxY; cy++) {
    for (let cx = padMinX; cx <= padMaxX; cx++) {
      const tl = inside(cx, cy) ? 1 : 0
      const tr = inside(cx + 1, cy) ? 1 : 0
      const br = inside(cx + 1, cy + 1) ? 1 : 0
      const bl = inside(cx, cy + 1) ? 1 : 0
      const state = (tl << 3) | (tr << 2) | (br << 1) | bl
      if (state === 0 || state === 15) continue

      const nx = 2 * cx + 2
      const ny = 2 * cy + 1
      const ex = 2 * cx + 3
      const ey = 2 * cy + 2
      const sx = 2 * cx + 2
      const sy = 2 * cy + 3
      const wx = 2 * cx + 1
      const wy = 2 * cy + 2

      switch (state) {
        case 1:
          addEdge(wx, wy, sx, sy)
          break
        case 2:
          addEdge(sx, sy, ex, ey)
          break
        case 3:
          addEdge(wx, wy, ex, ey)
          break
        case 4:
          addEdge(ex, ey, nx, ny)
          break
        case 5:
          addEdge(wx, wy, sx, sy)
          addEdge(ex, ey, nx, ny)
          break
        case 6:
          addEdge(sx, sy, nx, ny)
          break
        case 7:
          addEdge(wx, wy, nx, ny)
          break
        case 8:
          addEdge(nx, ny, wx, wy)
          break
        case 9:
          addEdge(nx, ny, sx, sy)
          break
        case 10:
          addEdge(nx, ny, wx, wy)
          addEdge(sx, sy, ex, ey)
          break
        case 11:
          addEdge(nx, ny, ex, ey)
          break
        case 12:
          addEdge(ex, ey, wx, wy)
          break
        case 13:
          addEdge(ex, ey, sx, sy)
          break
        case 14:
          addEdge(sx, sy, wx, wy)
          break
      }
    }
  }

  const parts: string[] = []
  const epsSq = 0.48 * 0.48

  while (nextMap.size > 0) {
    const iter = nextMap.keys().next()
    if (iter.done) break
    const startKey = iter.value
    const poly: number[] = []
    let curr: number | undefined = startKey

    while (curr !== undefined) {
      const next = nextMap.get(curr)
      nextMap.delete(curr)
      const vy2 = Math.floor(curr / stride2) - 2
      const vx2 = (curr % stride2) - 2
      poly.push((vx2 * 0.5) * scaleX, (vy2 * 0.5) * scaleY)
      if (next === startKey) break
      curr = next
    }

    if (poly.length < 6) continue

    // Compute signed screen area to drop single-pixel noise specks
    let area2 = 0
    const vCount = poly.length / 2
    for (let i = 0; i < vCount; i++) {
      const j = (i + 1) % vCount
      area2 += poly[i * 2] * poly[j * 2 + 1] - poly[j * 2] * poly[i * 2 + 1]
    }
    if (Math.abs(area2) * 0.5 < 1.2) continue

    const simplified = simplifyClosedPolylineRdp(poly, epsSq)
    const sCount = simplified.length / 2
    if (sCount < 3) continue

    let d = `M${simplified[0].toFixed(1)},${simplified[1].toFixed(1)}`
    for (let i = 1; i < sCount; i++) {
      d += ` L${simplified[i * 2].toFixed(1)},${simplified[i * 2 + 1].toFixed(1)}`
    }
    d += ' Z'
    parts.push(d)
  }

  return parts.join(' ')
}

/**
 * Exports a linear-depth-culled, silhouette-aware, Figma-clean CAD vector SVG matching the active
 * user configuration (camera projection/pose, render mode, explode factor, visible parts, guides & callouts).
 */
export function downloadViewportAsSvg(
  ctx: ExportCaptureContext,
  controller: StudioAssemblyController,
  objectId: string
): void {
  const {
    scene,
    renderer,
    activeCam,
    ground,
    grid,
    viewportWidth,
    viewportHeight,
    renderMode,
    projectionMode,
    explodePercent,
    edgeDetailPercent,
    creasesPercent,
    dashedGuidesVisible,
    calloutsVisible,
    callouts,
    dimensionsMm,
    blueprintCode,
  } = ctx

  const w = Math.max(64, Math.round(viewportWidth))
  const h = Math.max(64, Math.round(viewportHeight))

  // Supersample GPU depth & cel-band buffers (~2x) for razor-sharp bevel/silhouette occlusion and smooth cel fills
  const depthScale = Math.min(2, 2200 / Math.max(w, h))
  const dw = Math.max(64, Math.round(w * depthScale))
  const dh = Math.max(64, Math.round(h * depthScale))

  // 1. Render GPU depth occlusion + cel-band shading buffers of visible opaque solid meshes
  const prevGroundVis = ground.visible
  const prevGridVis = grid.visible
  const prevOverride = scene.overrideMaterial
  const prevClearColor = new THREE.Color()
  renderer.getClearColor(prevClearColor)
  const prevClearAlpha = renderer.getClearAlpha()
  const prevRenderTarget = renderer.getRenderTarget()

  const hiddenInDepth: THREE.Object3D[] = []
  const partRoleByObj = new Map(controller.parts.map(p => [p.object3D, p.technicalRole ?? 'solid']))

  const rt = new THREE.WebGLRenderTarget(dw, dh, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    depthBuffer: true,
  })
  const depthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    side: THREE.DoubleSide,
  })
  const celBandMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    toneMapped: false,
    uniforms: {
      uLightDir: { value: new THREE.Vector3(0.55, 0.78, 0.42).normalize() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldNormal;
      void main() {
        vec4 localPos = vec4(position, 1.0);
        vec3 nrm = normal;
        #ifdef USE_INSTANCING
          localPos = instanceMatrix * localPos;
          nrm = mat3(instanceMatrix) * nrm;
        #endif
        vWorldNormal = normalize(mat3(modelMatrix) * nrm);
        gl_Position = projectionMatrix * modelViewMatrix * localPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uLightDir;
      varying vec3 vWorldNormal;
      void main() {
        vec3 n = normalize(vWorldNormal);
        if (!gl_FrontFacing) n = -n;
        float ndl = dot(n, uLightDir);
        if (ndl > 0.32) gl_FragColor = vec4(1.0, 0.0, 0.0, 1.0);
        else if (ndl > -0.12) gl_FragColor = vec4(0.0, 1.0, 0.0, 1.0);
        else gl_FragColor = vec4(0.0, 0.0, 1.0, 1.0);
      }
    `,
  })

  const pixelBuf = new Uint8Array(dw * dh * 4)
  const celBuf = new Uint8Array(dw * dh * 4)

  const dashLines: Array<{ x1: number; y1: number; x2: number; y2: number }> = []
  const partSvgGroups: Array<{ id: string; creasePaths: string[]; silhouettePaths: string[] }> = []

  try {
    ground.visible = false
    grid.visible = false

    const hideNonSolidForDepth = (obj: THREE.Object3D, inheritedRole: string) => {
      const role = partRoleByObj.get(obj) ?? inheritedRole
      if (isStudioHelper(obj) || (obj.visible && role !== 'solid' && (obj as THREE.Mesh).isMesh)) {
        if (obj.visible) {
          obj.visible = false
          hiddenInDepth.push(obj)
        }
        return
      }
      for (const child of obj.children) hideNonSolidForDepth(child, role)
    }
    hideNonSolidForDepth(controller.root, 'solid')

    renderer.setRenderTarget(rt)

    scene.overrideMaterial = depthMat
    renderer.setClearColor(0xffffff, 1)
    renderer.clear()
    renderer.render(scene, activeCam)
    renderer.readRenderTargetPixels(rt, 0, 0, dw, dh, pixelBuf)

    if (renderMode === 'outline' || renderMode === 'blueprint') {
      scene.overrideMaterial = celBandMat
      renderer.setClearColor(0x000000, 0)
      renderer.clear()
      renderer.render(scene, activeCam)
      renderer.readRenderTargetPixels(rt, 0, 0, dw, dh, celBuf)
    }
  } finally {
    scene.overrideMaterial = prevOverride
    renderer.setRenderTarget(prevRenderTarget)
    renderer.setClearColor(prevClearColor, prevClearAlpha)
    for (const o of hiddenInDepth) o.visible = true
    ground.visible = prevGroundVis
    grid.visible = prevGridVis
    depthMat.dispose()
    celBandMat.dispose()
    rt.dispose()
    if (ctx.renderTransparentFrame) {
      ctx.renderTransparentFrame()
    } else {
      renderer.render(scene, activeCam)
    }
  }

  // Convert cel-band RGBA pixels (bottom-up WebGL) to top-down band map (0=bg, 1=lit, 2=mid, 3=shade)
  const celPaths: { lit: string; mid: string; shade: string } = { lit: '', mid: '', shade: '' }
  if (renderMode === 'outline' || renderMode === 'blueprint') {
    const bands = new Uint8Array(dw * dh)
    for (let y = 0; y < dh; y++) {
      const srcRow = (dh - 1 - y) * dw
      const dstRow = y * dw
      for (let x = 0; x < dw; x++) {
        const si = (srcRow + x) * 4
        if (celBuf[si + 3] < 128) {
          bands[dstRow + x] = 0
        } else if (celBuf[si + 2] > 128) {
          bands[dstRow + x] = 3
        } else if (celBuf[si + 1] > 128) {
          bands[dstRow + x] = 2
        } else {
          bands[dstRow + x] = 1
        }
      }
    }
    const sxScale = w / dw
    const syScale = h / dh
    celPaths.lit = traceBandMaskToSvgPath(bands, dw, dh, 1, sxScale, syScale)
    if (renderMode === 'outline') {
      celPaths.mid = traceBandMaskToSvgPath(bands, dw, dh, 2, sxScale, syScale)
      celPaths.shade = traceBandMaskToSvgPath(bands, dw, dh, 3, sxScale, syScale)
    }
  }

  // Tight world-space linear depth tolerance + subpixel cross max-depth test:
  // keeps outer silhouettes & overlapping foreground seams 100% unbroken while culling buried inner seams (ear slats, torso center seam).
  const dt = THREE.MathUtils.clamp(edgeDetailPercent, 0, 100) / 100
  const creaseBias = Math.max(0.0011, controller.boundRadius * 0.0044)
  const silExtraBias = Math.max(0.0006, controller.boundRadius * THREE.MathUtils.lerp(0.0022, 0.005, dt))
  const silWeldDeg = THREE.MathUtils.lerp(42, 26, dt)
  const sampleRadiusPx = Math.max(0.7, 0.58 * depthScale)

  const readDistAt = (px: number, py: number): number => {
    const cx = Math.max(0, Math.min(dw - 1, Math.round(px)))
    const cy = Math.max(0, Math.min(dh - 1, Math.round(py)))
    const idx = (cy * dw + cx) * 4
    const d = unpackRgbaDepth(pixelBuf[idx], pixelBuf[idx + 1], pixelBuf[idx + 2], pixelBuf[idx + 3])
    return fragDepthToLinearDist(d, activeCam)
  }

  const sampleMaxLinearDist = (sx: number, sy: number): number => {
    const fx = sx * depthScale
    const fy = dh - 1 - sy * depthScale
    let maxD = readDistAt(fx, fy)
    const dRight = readDistAt(fx + sampleRadiusPx, fy)
    if (dRight > maxD) maxD = dRight
    const dLeft = readDistAt(fx - sampleRadiusPx, fy)
    if (dLeft > maxD) maxD = dLeft
    const dUp = readDistAt(fx, fy + sampleRadiusPx)
    if (dUp > maxD) maxD = dUp
    const dDown = readDistAt(fx, fy - sampleRadiusPx)
    if (dDown > maxD) maxD = dDown
    return maxD
  }

  controller.root.updateMatrixWorld(true)
  activeCam.updateMatrixWorld(true)

  const camWorldPos = new THREE.Vector3()
  const camForwardWorld = new THREE.Vector3()
  activeCam.getWorldPosition(camWorldPos)
  activeCam.getWorldDirection(camForwardWorld)

  const wA = new THREE.Vector3()
  const wB = new THREE.Vector3()
  const wMid = new THREE.Vector3()
  const pA = new THREE.Vector3()
  const pB = new THREE.Vector3()
  const pMid = new THREE.Vector3()
  const p0 = new THREE.Vector3()
  const p1 = new THREE.Vector3()
  const worldMat = new THREE.Matrix4()
  const instMat = new THREE.Matrix4()

  const emitVisibleEdgeArray = (
    posArr: ArrayLike<number>,
    vertexCount: number,
    transform: THREE.Matrix4,
    outPaths: string[],
    extraBias = 0
  ) => {
    let activePath = ''
    let lastEndX = -9999
    let lastEndY = -9999

    const flush = () => {
      if (activePath) {
        outPaths.push(activePath)
        activePath = ''
      }
    }

    for (let i = 0; i < vertexCount; i += 2) {
      const i0 = i * 3
      const i1 = (i + 1) * 3
      wA.set(posArr[i0], posArr[i0 + 1], posArr[i0 + 2]).applyMatrix4(transform)
      wB.set(posArr[i1], posArr[i1 + 1], posArr[i1 + 2]).applyMatrix4(transform)

      pA.copy(wA).project(activeCam)
      pB.copy(wB).project(activeCam)

      if ((pA.z < -1 && pB.z < -1) || (pA.z > 1 && pB.z > 1)) {
        flush()
        continue
      }

      const ax = (pA.x + 1) * 0.5 * w
      const ay = (-pA.y + 1) * 0.5 * h
      const bx = (pB.x + 1) * 0.5 * w
      const by = (-pB.y + 1) * 0.5 * h
      const lenPx = Math.hypot(bx - ax, by - ay)
      if (lenPx < 0.25) continue

      const steps = Math.max(1, Math.min(48, Math.ceil(lenPx / 3)))
      for (let s = 0; s < steps; s++) {
        const t0 = s / steps
        const t1 = (s + 1) / steps
        const tm = (t0 + t1) * 0.5

        // Perspective-correct world-space midpoint interpolation before projection
        wMid.lerpVectors(wA, wB, tm)
        pMid.copy(wMid).project(activeCam)
        if (pMid.z < -1 || pMid.z > 1) {
          flush()
          continue
        }

        const mx = (pMid.x + 1) * 0.5 * w
        const my = (-pMid.y + 1) * 0.5 * h
        if (mx < -8 || mx > w + 8 || my < -8 || my > h + 8) {
          flush()
          continue
        }

        const edgeLinearDist = fragDepthToLinearDist((pMid.z + 1) * 0.5, activeCam)
        const bufLinearDist = sampleMaxLinearDist(mx, my)

        if (edgeLinearDist <= bufLinearDist + creaseBias + extraBias) {
          p0.lerpVectors(wA, wB, t0).project(activeCam)
          p1.lerpVectors(wA, wB, t1).project(activeCam)
          const sx0 = (p0.x + 1) * 0.5 * w
          const sy0 = (-p0.y + 1) * 0.5 * h
          const sx1 = (p1.x + 1) * 0.5 * w
          const sy1 = (-p1.y + 1) * 0.5 * h

          if (Math.hypot(sx0 - lastEndX, sy0 - lastEndY) < 1.2 && activePath) {
            activePath += ` L${sx1.toFixed(1)},${sy1.toFixed(1)}`
          } else {
            flush()
            activePath = `M${sx0.toFixed(1)},${sy0.toFixed(1)} L${sx1.toFixed(1)},${sy1.toFixed(1)}`
          }
          lastEndX = sx1
          lastEndY = sy1
        } else {
          flush()
        }
      }
    }
    flush()
  }

  // 2. Walk visible parts and emit linear-depth-culled creases + smooth marching silhouettes grouped per part
  const partMapByObj = new Map(controller.parts.map(p => [p.object3D, p]))
  const currentGroup = { id: objectId, creasePaths: [] as string[], silhouettePaths: [] as string[] }

  const walkParts = (
    obj: THREE.Object3D,
    thresholdDeg: number,
    role: string,
    targetGroup: { id: string; creasePaths: string[]; silhouettePaths: string[] },
    allowHull: boolean
  ) => {
    if (!obj.visible) return
    if (isStudioHelper(obj)) {
      if (obj.name === 'dashedGuides' && dashedGuidesVisible && explodePercent > 0) {
        obj.traverse(child => {
          const ln = child as THREE.Line
          if (ln.isLine && ln.visible) {
            const pAttr = ln.geometry.getAttribute('position') as THREE.BufferAttribute
            if (pAttr && pAttr.count >= 2) {
              pA.fromBufferAttribute(pAttr, 0).applyMatrix4(ln.matrixWorld).project(activeCam)
              pB.fromBufferAttribute(pAttr, 1).applyMatrix4(ln.matrixWorld).project(activeCam)
              dashLines.push({
                x1: (pA.x + 1) * 0.5 * w,
                y1: (-pA.y + 1) * 0.5 * h,
                x2: (pB.x + 1) * 0.5 * w,
                y2: (-pB.y + 1) * 0.5 * h,
              })
            }
          }
        })
      }
      return
    }

    const own = partMapByObj.get(obj)
    const nextThresh = own
      ? computeCreaseThresholdDeg(creasesPercent, own.edgeThresholdDeg ?? 24)
      : thresholdDeg
    const nextRole = own?.technicalRole ?? role
    const nextAllowHull = own ? own.allowOutlineHull !== false : allowHull
    if (nextRole === 'exclude') return

    let nextGroup = targetGroup
    if (own) {
      nextGroup = { id: own.id, creasePaths: [], silhouettePaths: [] }
      partSvgGroups.push(nextGroup)
    }

    const mesh = obj as THREE.Mesh
    if (mesh.isMesh && mesh.geometry) {
      const inst = obj as THREE.InstancedMesh
      if (creasesPercent > 0) {
        const edgesGeom = new THREE.EdgesGeometry(mesh.geometry, nextThresh)
        const posAttr = edgesGeom.getAttribute('position') as THREE.BufferAttribute | undefined

        if (posAttr && posAttr.count >= 2) {
          if (inst.isInstancedMesh) {
            for (let k = 0; k < inst.count; k++) {
              inst.getMatrixAt(k, instMat)
              worldMat.multiplyMatrices(inst.matrixWorld, instMat)
              emitVisibleEdgeArray(
                posAttr.array as Float32Array,
                posAttr.count,
                worldMat,
                nextGroup.creasePaths
              )
            }
          } else {
            emitVisibleEdgeArray(
              posAttr.array as Float32Array,
              posAttr.count,
              mesh.matrixWorld,
              nextGroup.creasePaths
            )
          }
        }
        edgesGeom.dispose()
      }

      if (nextAllowHull && nextRole !== 'wireframe-detail') {
        const silCache = buildSmoothSilhouetteCache(mesh.geometry, silWeldDeg)
        if (silCache) {
          if (inst.isInstancedMesh) {
            for (let k = 0; k < inst.count; k++) {
              inst.getMatrixAt(k, instMat)
              worldMat.multiplyMatrices(inst.matrixWorld, instMat)
              const silArr = extractSmoothSilhouetteEdges(
                silCache,
                worldMat,
                activeCam,
                camWorldPos,
                camForwardWorld
              )
              if (silArr.length >= 6) {
                emitVisibleEdgeArray(
                  silArr,
                  silArr.length / 3,
                  worldMat,
                  nextGroup.silhouettePaths,
                  silExtraBias
                )
              }
            }
          } else {
            const silArr = extractSmoothSilhouetteEdges(
              silCache,
              mesh.matrixWorld,
              activeCam,
              camWorldPos,
              camForwardWorld
            )
            if (silArr.length >= 6) {
              emitVisibleEdgeArray(
                silArr,
                silArr.length / 3,
                mesh.matrixWorld,
                nextGroup.silhouettePaths,
                silExtraBias
              )
            }
          }
        }
      }
    }

    for (const child of obj.children) {
      walkParts(child, nextThresh, nextRole, nextGroup, nextAllowHull)
    }
  }
  partSvgGroups.push(currentGroup)
  walkParts(
    controller.root,
    computeCreaseThresholdDeg(creasesPercent, 24),
    'solid',
    currentGroup,
    true
  )

  // 3. Assemble clean, Figma-compatible SVG document matching Studio backdrop, cel shading & CAD stroke hierarchy
  const isBlueprint = renderMode === 'blueprint'
  const isOutline = renderMode === 'outline'
  const strokeColor = isBlueprint ? '#2563eb' : '#111827'
  const silhouetteColor = strokeColor
  const creaseWidthSvg = computeCreaseStrokeWidthPx(creasesPercent).toFixed(2)
  const contourWidthSvg = computeContourStrokeWidthPx(edgeDetailPercent).toFixed(2)
  const guideColor = isBlueprint ? '#3b82f6' : '#475569'

  const defsBlock = isBlueprint
    ? `  <defs>
    <pattern id="bp-dots" width="18" height="18" patternUnits="userSpaceOnUse">
      <circle cx="9" cy="9" r="1.1" fill="#cbd5e1" />
    </pattern>
  </defs>\n`
    : isOutline
      ? `  <defs>
    <radialGradient id="outline-bg" cx="50%" cy="46%" r="65%">
      <stop offset="0%" stop-color="#fcfcfd" />
      <stop offset="58%" stop-color="#eef1f5" />
      <stop offset="100%" stop-color="#dde3ea" />
    </radialGradient>
  </defs>\n`
      : ''

  const bgRect = isBlueprint
    ? `  <g id="background">
    <rect width="${w}" height="${h}" fill="#f8fafc" />
    <rect width="${w}" height="${h}" fill="url(#bp-dots)" />
  </g>`
    : `  <rect id="background" width="${w}" height="${h}" fill="${isOutline ? 'url(#outline-bg)' : '#ffffff'}" />`

  const shadingFillChunks: string[] = []
  if (celPaths.lit) {
    const litHex = isOutline ? '#f0f4f8' : '#f8fafc'
    shadingFillChunks.push(`    <path id="shading-lit" fill="${litHex}" fill-rule="evenodd" d="${celPaths.lit}" />`)
  }
  if (isOutline && celPaths.mid) {
    shadingFillChunks.push(`    <path id="shading-mid" fill="#c4cedc" fill-rule="evenodd" d="${celPaths.mid}" />`)
  }
  if (isOutline && celPaths.shade) {
    shadingFillChunks.push(`    <path id="shading-shade" fill="#9ba9be" fill-rule="evenodd" d="${celPaths.shade}" />`)
  }
  const shadingLayer =
    shadingFillChunks.length > 0 ? `  <g id="shading-fills">\n${shadingFillChunks.join('\n')}\n  </g>` : ''

  const dashLayer =
    dashLines.length > 0
      ? `  <g id="dashed-guides" stroke="${guideColor}" stroke-width="1" stroke-dasharray="5 4" opacity="0.82">
    ${dashLines
      .map(
        l =>
          `<line x1="${l.x1.toFixed(1)}" y1="${l.y1.toFixed(1)}" x2="${l.x2.toFixed(1)}" y2="${l.y2.toFixed(1)}" />`
      )
      .join('\n    ')}
  </g>`
      : ''

  const vectorPartsLayer = partSvgGroups
    .filter(g => g.creasePaths.length > 0 || g.silhouettePaths.length > 0)
    .map(g => {
      const safePartId = escapeXml(g.id.replace(/[^a-zA-Z0-9_-]+/g, '-'))
      const creaseChunk =
        g.creasePaths.length > 0
          ? `<g id="${safePartId}-creases" fill="none" stroke="${strokeColor}" stroke-width="${creaseWidthSvg}" stroke-linecap="round" stroke-linejoin="round">\n      ${g.creasePaths.map(d => `<path d="${d}" />`).join('\n      ')}\n    </g>`
          : ''
      const silChunk =
        g.silhouettePaths.length > 0
          ? `<g id="${safePartId}-contours" fill="none" stroke="${silhouetteColor}" stroke-width="${contourWidthSvg}" stroke-linecap="round" stroke-linejoin="round">\n      ${g.silhouettePaths.map(d => `<path d="${d}" />`).join('\n      ')}\n    </g>`
          : ''
      return `  <g id="${safePartId}">\n    ${[creaseChunk, silChunk].filter(Boolean).join('\n    ')}\n  </g>`
    })
    .join('\n')

  // Draw explicit polygon arrowheads (Figma drops SVG <marker> refs inconsistently)
  const calloutLayer =
    calloutsVisible && callouts.length > 0
      ? `  <g id="callouts">
    ${callouts
      .map(c => {
        const outerX = c.side === 'left' ? 12 : Math.max(c.shelfX + 12, w - 12)
        const dx = c.anchorX - c.elbowX
        const dy = c.anchorY - c.elbowY
        const len = Math.hypot(dx, dy)
        let arrowPoly = ''
        if (len > 1e-3) {
          const ux = dx / len
          const uy = dy / len
          const px = -uy
          const py = ux
          const p1x = (c.anchorX - ux * 6.5 + px * 2.6).toFixed(1)
          const p1y = (c.anchorY - uy * 6.5 + py * 2.6).toFixed(1)
          const p2x = (c.anchorX - ux * 6.5 - px * 2.6).toFixed(1)
          const p2y = (c.anchorY - uy * 6.5 - py * 2.6).toFixed(1)
          arrowPoly = `\n      <polygon points="${c.anchorX.toFixed(1)},${c.anchorY.toFixed(1)} ${p1x},${p1y} ${p2x},${p2y}" fill="${guideColor}" />`
        }
        return `<g id="callout-${escapeXml(c.id)}">
      <polyline points="${outerX.toFixed(1)},${c.labelY.toFixed(1)} ${c.shelfX.toFixed(1)},${c.labelY.toFixed(1)} ${c.elbowX.toFixed(1)},${c.elbowY.toFixed(1)} ${c.anchorX.toFixed(1)},${c.anchorY.toFixed(1)}" fill="none" stroke="${guideColor}" stroke-width="1.15" />${arrowPoly}
      <text x="${outerX.toFixed(1)}" y="${(c.labelY - 4).toFixed(1)}" text-anchor="${c.side === 'left' ? 'start' : 'end'}" fill="${strokeColor}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10" font-weight="600" letter-spacing="0.05em">${escapeXml(c.label)}</text>
    </g>`
      })
      .join('\n    ')}
  </g>`
      : ''

  const hudLayer = isBlueprint
    ? `  <g id="blueprint-hud" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="#334155" font-size="12">
    <text x="24" y="30">[ ${projectionMode === 'orthographic' ? 'ORTHO' : 'PERSP'} · ${escapeXml(ctx.cameraPresetLabel.toUpperCase())} ]</text>
    <text x="${w - 24}" y="30" text-anchor="end">[ ${dimensionsMm[0]} × ${dimensionsMm[1]} × ${dimensionsMm[2]} MM ]</text>
    <text x="24" y="${h - 48}" fill="#3b6ef5" font-size="22" font-weight="700">BLUEPRINT</text>
    <text x="24" y="${h - 24}" fill="#3b6ef5" font-size="22" font-weight="700">${escapeXml(blueprintCode)}</text>
    <text x="${w - 24}" y="${h - 20}" text-anchor="end">[ EXPLODE: ${explodePercent}% · H:${ctx.cameraAngles.horizontalDeg.toFixed(0)}° V:${ctx.cameraAngles.verticalDeg.toFixed(0)}° ]</text>
  </g>`
    : ''

  const svgDoc = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
${defsBlock}${bgRect}
${shadingLayer ? `${shadingLayer}\n` : ''}${dashLayer ? `${dashLayer}\n` : ''}${vectorPartsLayer}
${calloutLayer ? `${calloutLayer}\n` : ''}${hudLayer ? `${hudLayer}\n` : ''}</svg>
`

  const blob = new Blob([svgDoc], { type: 'image/svg+xml;charset=utf-8' })
  triggerBlobDownload(blob, `${objectId}.svg`, svgDoc)
}
