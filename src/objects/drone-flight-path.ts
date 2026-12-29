import * as THREE from 'three'
import {
  createRoundedExtrudeBox,
  createVariableTubeGeometry,
} from '../core/geometry.ts'
import type { ObjectDefinition, PartSpec, ResourceTracker } from '../core/types.ts'

export type MapMeshStyle = 'wireframe-mesh' | 'stepped-contours' | 'faceted-trimesh'

interface PolyLoop {
  pts: Array<[number, number]>
  area: number
}

function signedArea2D(pts: Array<[number, number]>): number {
  let a = 0
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i]
    const [x2, y2] = pts[(i + 1) % pts.length]
    a += x1 * y2 - x2 * y1
  }
  return a * 0.5
}

function pointInPoly2D(px: number, py: number, pts: Array<[number, number]>): boolean {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]
    const [xj, yj] = pts[j]
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi
    if (intersect) inside = !inside
  }
  return inside
}

function simplifyClosedLoopRdp(pts: Array<[number, number]>, eps: number): Array<[number, number]> {
  if (pts.length <= 6) return pts
  const epsSq = eps * eps
  let maxD2 = -1
  let splitIdx = Math.floor(pts.length / 2)
  const [ax, ay] = pts[0]
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - ax
    const dy = pts[i][1] - ay
    const d2 = dx * dx + dy * dy
    if (d2 > maxD2) {
      maxD2 = d2
      splitIdx = i
    }
  }

  const rdp = (arr: Array<[number, number]>, s: number, e: number, out: Array<[number, number]>) => {
    if (e - s <= 1) return
    const [x1, y1] = arr[s]
    const [x2, y2] = arr[e]
    const vx = x2 - x1
    const vy = y2 - y1
    const len2 = vx * vx + vy * vy

    let bestD2 = -1
    let bestI = -1
    for (let i = s + 1; i < e; i++) {
      const px = arr[i][0] - x1
      const py = arr[i][1] - y1
      let d2: number
      if (len2 < 1e-14) {
        d2 = px * px + py * py
      } else {
        const t = Math.max(0, Math.min(1, (px * vx + py * vy) / len2))
        const rx = px - vx * t
        const ry = py - vy * t
        d2 = rx * rx + ry * ry
      }
      if (d2 > bestD2) {
        bestD2 = d2
        bestI = i
      }
    }
    if (bestD2 > epsSq && bestI > s) {
      rdp(arr, s, bestI, out)
      out.push(arr[bestI])
      rdp(arr, bestI, e, out)
    }
  }

  const first: Array<[number, number]> = [pts[0]]
  rdp(pts, 0, splitIdx, first)
  first.push(pts[splitIdx])

  const tail = pts.slice(splitIdx)
  tail.push(pts[0])
  const second: Array<[number, number]> = []
  rdp(tail, 0, tail.length - 1, second)

  return [...first, ...second]
}

export function extractContourShapesFromGrid(
  values: Float32Array,
  gridSize: number,
  halfExtent: number,
  threshold: number,
  simplifyEps: number
): THREE.Shape[] {
  const W = gridSize
  const inside = (px: number, py: number) =>
    px >= 0 && px < W && py >= 0 && py < W && values[py * W + px] >= threshold

  const stride2 = W * 2 + 4
  const nextMap = new Map<number, number>()
  const keyOf = (vx2: number, vy2: number) => (vy2 + 2) * stride2 + (vx2 + 2)
  const addEdge = (ax2: number, ay2: number, bx2: number, by2: number) => {
    nextMap.set(keyOf(ax2, ay2), keyOf(bx2, by2))
  }

  for (let cy = -1; cy <= W - 1; cy++) {
    for (let cx = -1; cx <= W - 1; cx++) {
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
        case 1: addEdge(wx, wy, sx, sy); break
        case 2: addEdge(sx, sy, ex, ey); break
        case 3: addEdge(wx, wy, ex, ey); break
        case 4: addEdge(ex, ey, nx, ny); break
        case 5: addEdge(wx, wy, sx, sy); addEdge(ex, ey, nx, ny); break
        case 6: addEdge(sx, sy, nx, ny); break
        case 7: addEdge(wx, wy, nx, ny); break
        case 8: addEdge(nx, ny, wx, wy); break
        case 9: addEdge(nx, ny, sx, sy); break
        case 10: addEdge(nx, ny, wx, wy); addEdge(sx, sy, ex, ey); break
        case 11: addEdge(nx, ny, ex, ey); break
        case 12: addEdge(ex, ey, wx, wy); break
        case 13: addEdge(ex, ey, sx, sy); break
        case 14: addEdge(sx, sy, wx, wy); break
      }
    }
  }

  const toWorldX = (vx2: number) => -halfExtent + ((vx2 * 0.5 + 0.5) / W) * (2 * halfExtent)
  const toShapeY = (vy2: number) => -(-halfExtent + ((vy2 * 0.5 + 0.5) / W) * (2 * halfExtent))

  const outerLoops: PolyLoop[] = []
  const holeLoops: PolyLoop[] = []

  while (nextMap.size > 0) {
    const it = nextMap.keys().next()
    if (it.done) break
    const startKey = it.value
    const rawPts: Array<[number, number]> = []
    let curr: number | undefined = startKey

    while (curr !== undefined) {
      const next = nextMap.get(curr)
      nextMap.delete(curr)
      const vy2 = Math.floor(curr / stride2) - 2
      const vx2 = (curr % stride2) - 2
      rawPts.push([toWorldX(vx2), toShapeY(vy2)])
      if (next === startKey) break
      curr = next
    }

    if (rawPts.length < 4) continue
    const simplified = simplifyClosedLoopRdp(rawPts, simplifyEps)
    if (simplified.length < 3) continue
    const area = signedArea2D(simplified)
    if (Math.abs(area) < 1.2e-5) continue

    if (area < 0) {
      outerLoops.push({ pts: [...simplified].reverse(), area: Math.abs(area) })
    } else {
      holeLoops.push({ pts: [...simplified].reverse(), area: -Math.abs(area) })
    }
  }

  outerLoops.sort((a, b) => a.area - b.area)
  const shapes = outerLoops.map(ol => {
    const s = new THREE.Shape()
    s.moveTo(ol.pts[0][0], ol.pts[0][1])
    for (let i = 1; i < ol.pts.length; i++) s.lineTo(ol.pts[i][0], ol.pts[i][1])
    s.closePath()
    return s
  })

  for (const hole of holeLoops) {
    const [hx, hy] = hole.pts[0]
    for (let oi = 0; oi < outerLoops.length; oi++) {
      if (hole.area < 0 && Math.abs(hole.area) < outerLoops[oi].area && pointInPoly2D(hx, hy, outerLoops[oi].pts)) {
        const hp = new THREE.Path()
        hp.moveTo(hole.pts[0][0], hole.pts[0][1])
        for (let i = 1; i < hole.pts.length; i++) hp.lineTo(hole.pts[i][0], hole.pts[i][1])
        hp.closePath()
        shapes[oi].holes.push(hp)
        break
      }
    }
  }

  return shapes
}

/**
 * Rich multi-feature survey terrain heightfield (meters) with pronounced peaks, ridges,
 * sunken canyon/fjord basin, saddle knoll, and terraced amphitheater relief (referencing topo-diorama).
 */
export function sampleSurveyTerrainY(x: number, z: number, half: number, reliefScale: number): number {
  const u = x / half // [-1, 1]
  const v = z / half // [-1, 1]

  const gauss = (cx: number, cz: number, rx: number, rz: number, angRad = 0) => {
    const dx = u - cx
    const dz = v - cz
    const ca = Math.cos(angRad)
    const sa = Math.sin(angRad)
    const lu = dx * ca + dz * sa
    const lv = -dx * sa + dz * ca
    return Math.exp(-(lu * lu) / (rx * rx) - (lv * lv) / (rz * rz))
  }

  const base = 0.036

  // Dramatic mountain peaks, ridge spurs & sunken valley basins
  let rel = 0
  // Twin northern/rear peaks
  rel += 0.028 * gauss(-0.48, -0.52, 0.42, 0.36, 0.25)
  rel += 0.025 * gauss(0.46, -0.56, 0.44, 0.38, -0.2)
  // Left rocky headland + front-left ridge spur
  rel += 0.019 * gauss(-0.62, 0.38, 0.46, 0.4, -0.25)
  // Foreground-right knoll
  rel += 0.017 * gauss(0.48, 0.56, 0.42, 0.36, 0.3)

  // Deep meandering central fjord canyon & sunken crater bowls
  const canyonZ = -0.06 + Math.sin(u * 2.4) * 0.14 + u * 0.14
  const distCanyon = Math.abs(v - canyonZ)
  rel -= 0.024 * Math.exp(-Math.pow(distCanyon / 0.21, 2))
  // Sunken crater basin at front-right bay & upper-left valley
  rel -= 0.016 * gauss(0.16, 0.36, 0.28, 0.24, 0.2)
  rel -= 0.014 * gauss(-0.26, -0.18, 0.26, 0.24, -0.3)

  // Mid-canyon raised saddle island ridge
  rel += 0.018 * gauss(-0.04, 0.02, 0.2, 0.1, -0.32)

  // Crisp secondary topographic waves
  rel +=
    Math.sin(u * 4.1 + Math.cos(v * 3.0) * 0.8) * 0.0042 +
    Math.cos(v * 4.8 - Math.sin(u * 3.5) * 0.7) * 0.0036

  return Math.max(0.012, base + rel * reliefScale)
}

/**
 * Watertight rolling terrain block (`seg × seg` top surface, flat-shaded if `faceted` is true,
 * plus 4 solid vertical cutaway side walls down to `y = 0` and bottom floor).
 */
export function buildTerrainBlockGeometry(
  tracker: ResourceTracker,
  size: number,
  seg: number,
  reliefScale: number,
  faceted: boolean,
  sampleY?: (x: number, z: number) => number
): THREE.BufferGeometry {
  const half = size * 0.5
  const sampleHeight = sampleY ?? ((x: number, z: number) => sampleSurveyTerrainY(x, z, half, reliefScale))
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  const cols = seg + 1
  if (!faceted) {
    for (let iz = 0; iz <= seg; iz++) {
      const v = iz / seg
      const z = -half + v * size
      for (let ix = 0; ix <= seg; ix++) {
        const u = ix / seg
        const x = -half + u * size
        const y = sampleHeight(x, z)
        positions.push(x, y, z)
        uvs.push(u, 1 - v)
      }
    }
    for (let iz = 0; iz < seg; iz++) {
      for (let ix = 0; ix < seg; ix++) {
        const a = iz * cols + ix
        const b = (iz + 1) * cols + ix
        const c = (iz + 1) * cols + (ix + 1)
        const d = iz * cols + (ix + 1)
        indices.push(a, b, d, b, c, d)
      }
    }
  } else {
    // Alternating diagonal split triangles per cell for crisp low-poly faceted TIN terrain shading
    const pushVert = (x: number, y: number, z: number, u: number, v: number) => {
      const idx = positions.length / 3
      positions.push(x, y, z)
      uvs.push(u, 1 - v)
      return idx
    }
    for (let iz = 0; iz < seg; iz++) {
      const v0 = iz / seg
      const v1 = (iz + 1) / seg
      const z0 = -half + v0 * size
      const z1 = -half + v1 * size
      for (let ix = 0; ix < seg; ix++) {
        const u0 = ix / seg
        const u1 = (ix + 1) / seg
        const x0 = -half + u0 * size
        const x1 = -half + u1 * size
        const y00 = sampleHeight(x0, z0)
        const y10 = sampleHeight(x1, z0)
        const y01 = sampleHeight(x0, z1)
        const y11 = sampleHeight(x1, z1)

        const flipDiag = (ix + iz) % 2 === 1
        if (!flipDiag) {
          const a = pushVert(x0, y00, z0, u0, v0)
          const b = pushVert(x0, y01, z1, u0, v1)
          const d = pushVert(x1, y10, z0, u1, v0)
          indices.push(a, b, d)
          const b2 = pushVert(x0, y01, z1, u0, v1)
          const c2 = pushVert(x1, y11, z1, u1, v1)
          const d2 = pushVert(x1, y10, z0, u1, v0)
          indices.push(b2, c2, d2)
        } else {
          const a = pushVert(x0, y00, z0, u0, v0)
          const b = pushVert(x0, y01, z1, u0, v1)
          const c = pushVert(x1, y11, z1, u1, v1)
          indices.push(a, b, c)
          const a2 = pushVert(x0, y00, z0, u0, v0)
          const c2 = pushVert(x1, y11, z1, u1, v1)
          const d2 = pushVert(x1, y10, z0, u1, v0)
          indices.push(a2, c2, d2)
        }
      }
    }
  }
  const topIndexCount = indices.length

  // Solid outward-wound vertical cutaway side walls (4 sides) + bottom base floor
  const addWallStrip = (edgeCoords: Array<[number, number]>, flipWinding: boolean) => {
    const baseIdx = positions.length / 3
    for (let i = 0; i < edgeCoords.length; i++) {
      const [x, z] = edgeCoords[i]
      const yTop = sampleHeight(x, z)
      const t = i / (edgeCoords.length - 1)
      positions.push(x, yTop, z)
      uvs.push(t, 1)
      positions.push(x, 0, z)
      uvs.push(t, 0)
    }
    for (let i = 0; i < edgeCoords.length - 1; i++) {
      const t0 = baseIdx + i * 2
      const b0 = t0 + 1
      const t1 = t0 + 2
      const b1 = t0 + 3
      if (flipWinding) {
        indices.push(t0, t1, b0, t1, b1, b0)
      } else {
        indices.push(t0, b0, t1, t1, b0, b1)
      }
    }
  }

  const frontEdge: Array<[number, number]> = []
  const backEdge: Array<[number, number]> = []
  const leftEdge: Array<[number, number]> = []
  const rightEdge: Array<[number, number]> = []
  for (let i = 0; i <= seg; i++) {
    const c = -half + (i / seg) * size
    frontEdge.push([c, half])
    backEdge.push([c, -half])
    leftEdge.push([-half, c])
    rightEdge.push([half, c])
  }
  addWallStrip(frontEdge, false) // +Z front wall
  addWallStrip(backEdge, true)   // -Z rear wall
  addWallStrip(rightEdge, true)  // +X right wall
  addWallStrip(leftEdge, false)  // -X left wall

  const botIdx = positions.length / 3
  positions.push(-half, 0, -half, half, 0, -half, half, 0, half, -half, 0, half)
  uvs.push(0, 0, 1, 0, 1, 1, 0, 1)
  indices.push(botIdx, botIdx + 1, botIdx + 2, botIdx, botIdx + 2, botIdx + 3)

  const sideIndexCount = indices.length - topIndexCount

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geom.setIndex(indices)
  geom.addGroup(0, topIndexCount, 0)
  geom.addGroup(topIndexCount, sideIndexCount, 1)
  geom.computeVertexNormals()
  geom.normalizeNormals()
  return tracker.g(geom)
}

/**
 * Builds a single merged 3D physical wireframe survey grid mesh draped flush along the undulating terrain surface
 * (supports square grid and optional diagonal TIN triangulation ribs so every peak & canyon reads in 3D & CAD).
 */
export function buildDrapedMeshGridGeometry(
  tracker: ResourceTracker,
  size: number,
  gridCells: number,
  subSegsPerCell: number,
  reliefScale: number,
  includeDiagonals: boolean,
  lineHalfWidth = 0.00042,
  sampleY?: (x: number, z: number) => number
): THREE.BufferGeometry {
  const half = size * 0.5
  const sampleHeight = sampleY ?? ((x: number, z: number) => sampleSurveyTerrainY(x, z, half, reliefScale))
  const positions: number[] = []
  const indices: number[] = []
  const halfW = Math.max(0.00004, lineHalfWidth)
  const liftY = Math.min(0.00045, Math.max(0.00018, halfW * 1.05))
  const sinkY = Math.min(0.0004, Math.max(0.00016, halfW * 0.95))

  const addPolylineRibbon = (pts: THREE.Vector3[]) => {
    if (pts.length < 2) return
    const baseV = positions.length / 3
    const dir = new THREE.Vector3()
    const side = new THREE.Vector3()
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]
      if (i < pts.length - 1) {
        dir.subVectors(pts[i + 1], p)
      } else {
        dir.subVectors(p, pts[i - 1])
      }
      dir.y = 0
      if (dir.lengthSq() < 1e-12) dir.set(1, 0, 0)
      dir.normalize()
      side.set(-dir.z, 0, dir.x).multiplyScalar(halfW)

      // 4 vertices per sample ring: bottom-left, top-left, top-right, bottom-right
      positions.push(
        p.x - side.x, p.y - sinkY, p.z - side.z,
        p.x - side.x, p.y + liftY, p.z - side.z,
        p.x + side.x, p.y + liftY, p.z + side.z,
        p.x + side.x, p.y - sinkY, p.z + side.z
      )
    }

    for (let i = 0; i < pts.length - 1; i++) {
      const a = baseV + i * 4
      const b = baseV + (i + 1) * 4
      // Left wall
      indices.push(a + 0, a + 1, b + 1, a + 0, b + 1, b + 0)
      // Top cap
      indices.push(a + 1, a + 2, b + 2, a + 1, b + 2, b + 1)
      // Right wall
      indices.push(a + 2, a + 3, b + 3, a + 2, b + 3, b + 2)
    }
  }

  const totalSamples = gridCells * subSegsPerCell
  // X-parallel survey grid lines
  for (let gz = 0; gz <= gridCells; gz++) {
    const z = -half + (gz / gridCells) * size
    const pts: THREE.Vector3[] = []
    for (let s = 0; s <= totalSamples; s++) {
      const x = -half + (s / totalSamples) * size
      pts.push(new THREE.Vector3(x, sampleHeight(x, z), z))
    }
    addPolylineRibbon(pts)
  }

  // Z-parallel survey grid lines
  for (let gx = 0; gx <= gridCells; gx++) {
    const x = -half + (gx / gridCells) * size
    const pts: THREE.Vector3[] = []
    for (let s = 0; s <= totalSamples; s++) {
      const z = -half + (s / totalSamples) * size
      pts.push(new THREE.Vector3(x, sampleHeight(x, z), z))
    }
    addPolylineRibbon(pts)
  }

  // Optional TIN diagonal edges for faceted triangulated mesh look
  if (includeDiagonals) {
    for (let iz = 0; iz < gridCells; iz++) {
      const z0 = -half + (iz / gridCells) * size
      const z1 = -half + ((iz + 1) / gridCells) * size
      for (let ix = 0; ix < gridCells; ix++) {
        const x0 = -half + (ix / gridCells) * size
        const x1 = -half + ((ix + 1) / gridCells) * size
        const flip = (ix + iz) % 2 === 1
        const pA = flip ? new THREE.Vector3(x0, sampleHeight(x0, z0), z0) : new THREE.Vector3(x0, sampleHeight(x0, z1), z1)
        const pB = flip ? new THREE.Vector3(x1, sampleHeight(x1, z1), z1) : new THREE.Vector3(x1, sampleHeight(x1, z0), z0)
        addPolylineRibbon([pA, pB])
      }
    }
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geom.setIndex(indices)
  geom.computeVertexNormals()
  geom.normalizeNormals()
  return tracker.g(geom)
}

/**
 * Generates ordered boustrophedon (lawnmower) waypoints following undulating terrain at constant AGL.
 */
function buildBoustrophedonFlightSegments(
  size: number,
  passes: number,
  aglMeters: number,
  reliefScale: number
): {
  allPoints: THREE.Vector3[]
  passSegments: Array<{ start: THREE.Vector3; end: THREE.Vector3; dirSign: number }>
  turnArcs: Array<{ points: THREE.Vector3[] }>
} {
  const half = size * 0.5
  const margin = size * 0.13
  const spanX = size - margin * 2
  const spanZ = size - margin * 2

  const sampleFlightPt = (x: number, z: number): THREE.Vector3 => {
    const ty = sampleSurveyTerrainY(x, z, half, reliefScale)
    return new THREE.Vector3(x, ty + aglMeters, z)
  }

  const allPoints: THREE.Vector3[] = []
  const passSegments: Array<{ start: THREE.Vector3; end: THREE.Vector3; dirSign: number }> = []
  const turnArcs: Array<{ points: THREE.Vector3[] }> = []

  for (let p = 0; p < passes; p++) {
    const t = passes > 1 ? p / (passes - 1) : 0.5
    const x = -spanX * 0.5 + t * spanX
    const dirSign = p % 2 === 0 ? 1 : -1
    const zStart = dirSign > 0 ? -spanZ * 0.5 : spanZ * 0.5
    const zEnd = -zStart

    const legSteps = 22
    for (let s = 0; s <= legSteps; s++) {
      const f = s / legSteps
      const z = zStart + (zEnd - zStart) * f
      allPoints.push(sampleFlightPt(x, z))
    }
    passSegments.push({
      start: sampleFlightPt(x, zStart),
      end: sampleFlightPt(x, zEnd),
      dirSign,
    })

    if (p < passes - 1) {
      const nextT = (p + 1) / (passes - 1)
      const xNext = -spanX * 0.5 + nextT * spanX
      const midX = (x + xNext) * 0.5
      const rArc = (xNext - x) * 0.5
      const turnPts: THREE.Vector3[] = []
      const arcSteps = 12
      for (let a = 1; a <= arcSteps; a++) {
        const theta = (a / (arcSteps + 1)) * Math.PI
        const ax = midX - Math.cos(theta) * rArc
        const az = zEnd + dirSign * Math.sin(theta) * (rArc * 0.85)
        const pt = sampleFlightPt(ax, az)
        allPoints.push(pt)
        turnPts.push(pt)
      }
      turnArcs.push({
        points: [sampleFlightPt(x, zEnd), ...turnPts, sampleFlightPt(xNext, zEnd)],
      })
    }
  }

  return { allPoints, passSegments, turnArcs }
}

/**
 * Builds the SkyTrack VTOL survey UAV assembly (`1.0x` ~48mm wingspan).
 */
export function buildVtolSurveyDroneGroup(
  tracker: ResourceTracker,
  shellMat: THREE.Material,
  boomMat: THREE.Material,
  rotorRingMat: THREE.Material,
  scale = 1
): THREE.Group {
  const droneGroup = new THREE.Group()
  if (scale !== 1) droneGroup.scale.setScalar(scale)

  const fuseGeom = createRoundedExtrudeBox(tracker, 0.0075, 0.0052, 0.024, 0.0022, 2, 10)
  droneGroup.add(new THREE.Mesh(fuseGeom, shellMat))

  const noseGeom = tracker.g(new THREE.ConeGeometry(0.0034, 0.008, 16))
  noseGeom.rotateX(Math.PI / 2)
  const noseMesh = new THREE.Mesh(noseGeom, shellMat)
  noseMesh.position.z = 0.015
  droneGroup.add(noseMesh)

  const lidarTurretGeom = tracker.g(new THREE.CylinderGeometry(0.0026, 0.0022, 0.0034, 18))
  const lidarTurret = new THREE.Mesh(lidarTurretGeom, boomMat)
  lidarTurret.position.set(0, -0.0035, 0.002)
  droneGroup.add(lidarTurret)

  const wingShape = new THREE.Shape()
  wingShape.moveTo(0, 0.005)
  wingShape.lineTo(0.024, -0.0035)
  wingShape.lineTo(0.024, -0.0075)
  wingShape.lineTo(0.004, -0.0035)
  wingShape.lineTo(-0.004, -0.0035)
  wingShape.lineTo(-0.024, -0.0075)
  wingShape.lineTo(-0.024, -0.0035)
  wingShape.closePath()
  const wingGeom = tracker.g(
    new THREE.ExtrudeGeometry(wingShape, {
      depth: 0.0014,
      bevelEnabled: true,
      bevelSize: 0.0004,
      bevelThickness: 0.0004,
      bevelSegments: 1,
    })
  )
  wingGeom.rotateX(Math.PI / 2)
  const wingMesh = new THREE.Mesh(wingGeom, shellMat)
  wingMesh.position.set(0, 0.001, 0.001)
  droneGroup.add(wingMesh)

  const boomGeom = tracker.g(new THREE.CylinderGeometry(0.0008, 0.0008, 0.022, 10))
  boomGeom.rotateX(Math.PI / 2)
  const motorHubGeom = tracker.g(new THREE.CylinderGeometry(0.0016, 0.0016, 0.0022, 14))
  const rotorRingGeom = tracker.g(new THREE.TorusGeometry(0.0052, 0.00045, 8, 24))
  rotorRingGeom.rotateX(Math.PI / 2)

  for (const bx of [-0.011, 0.011]) {
    const boom = new THREE.Mesh(boomGeom, boomMat)
    boom.position.set(bx, 0.0005, -0.001)
    droneGroup.add(boom)

    for (const bz of [-0.011, 0.009]) {
      const hub = new THREE.Mesh(motorHubGeom, boomMat)
      hub.position.set(bx, 0.0018, bz)
      droneGroup.add(hub)

      const ring = new THREE.Mesh(rotorRingGeom, rotorRingMat)
      ring.position.set(bx, 0.0024, bz)
      droneGroup.add(ring)
    }
  }

  const finGeom = createRoundedExtrudeBox(tracker, 0.0012, 0.0065, 0.005, 0.0004, 1, 6)
  for (const sx of [-1, 1]) {
    const fin = new THREE.Mesh(finGeom, shellMat)
    fin.position.set(sx * 0.0032, 0.0032, -0.011)
    fin.rotation.z = -sx * 0.48
    droneGroup.add(fin)
  }

  return droneGroup
}

export const droneFlightPathDefinition: ObjectDefinition = {
  id: 'drone-flight-path',
  name: 'UAV Photogrammetry Flight Path & LiDAR Scan',
  category: 'Autonomous Aerial Survey',
  defaultDimensionsMm: [282, 118, 282],
  defaultView: {
    azimuthDeg: 45,
    elevationDeg: 35.3,
    blueprintCode: 'UAV_FLIGHT_PATH_01',
  },
  materialSlots: [
    {
      id: 'terrain-surface',
      label: 'Survey Map Top Surface',
      preset: 'anodized-aluminum',
      color: '#173461',
      metalness: 0.22,
      roughness: 0.56,
      grainScale: 6,
    },
    {
      id: 'terrain-wall-navy',
      label: 'Blueprint Terrain Cutaway Sides',
      preset: 'matte-polymer',
      color: '#102242',
      metalness: 0.08,
      roughness: 0.68,
      grainScale: 4,
    },
    {
      id: 'terrain-wire-grid',
      label: '3D Terrain Mesh Lattice & Contour Rims',
      preset: 'emissive-led',
      color: '#7dd3fc',
      emissive: '#38bdf8',
      emissiveIntensity: 0.65,
      roughness: 0.24,
      grainScale: 2,
    },
    {
      id: 'border-ice-cyan',
      label: 'Blueprint Perimeter Frame Lines',
      preset: 'emissive-led',
      color: '#bae6fd',
      emissive: '#7dd3fc',
      emissiveIntensity: 0.85,
      roughness: 0.25,
      grainScale: 2,
    },
    {
      id: 'flight-dash-yellow',
      label: 'Survey Pass Dashed Path (Yellow)',
      preset: 'emissive-led',
      color: '#eab308',
      emissive: '#ca8a04',
      emissiveIntensity: 0.62,
      roughness: 0.24,
      grainScale: 2,
    },
    {
      id: 'turn-arrow-cyan',
      label: 'Turnaround Vector Arrows (Cyan)',
      preset: 'emissive-led',
      color: '#06b6d4',
      emissive: '#0891b2',
      emissiveIntensity: 0.72,
      roughness: 0.2,
      grainScale: 2,
    },
    {
      id: 'scan-beam-cyan',
      label: 'LiDAR Conical Scan Beam',
      preset: 'coated-glass',
      color: '#0ea5e9',
      emissive: '#0284c7',
      emissiveIntensity: 0.55,
      metalness: 0.02,
      roughness: 0.08,
      transmission: 0.68,
      ior: 1.33,
      thickness: 0.005,
      opacity: 0.32,
      doubleSided: true,
      grainScale: 2,
    },
    {
      id: 'uav-shell-white',
      label: 'VTOL Survey Drone Shell',
      preset: 'ceramic',
      color: '#cbd5e1',
      metalness: 0.08,
      roughness: 0.3,
      clearcoat: 0.55,
      clearcoatRoughness: 0.16,
      grainScale: 3,
    },
    {
      id: 'uav-carbon-booms',
      label: 'Carbon Booms & LiDAR Gimbal',
      preset: 'carbon-fiber',
      color: '#1e293b',
      metalness: 0.22,
      roughness: 0.38,
      grainScale: 6,
    },
  ],
  params: [
    {
      id: 'mapMeshStyle',
      label: 'Terrain Map Mesh Style',
      type: 'select',
      defaultValue: 'wireframe-mesh',
      options: [
        { value: 'wireframe-mesh', label: '3D Wireframe Grid Hills' },
        { value: 'stepped-contours', label: 'Stepped Topographic Contours' },
        { value: 'faceted-trimesh', label: 'Faceted Triangulated TIN Mesh' },
      ],
    },
    {
      id: 'terrainRelief',
      label: 'Terrain Relief Contrast',
      type: 'slider',
      min: 0.5,
      max: 1.7,
      step: 0.05,
      defaultValue: 1.15,
      unit: 'x',
    },
    {
      id: 'surveyPasses',
      label: 'Survey Flight Passes',
      type: 'slider',
      min: 4,
      max: 8,
      step: 1,
      defaultValue: 6,
      unit: 'legs',
    },
    {
      id: 'aglAltitudeMm',
      label: 'Terrain-Following AGL Height',
      type: 'slider',
      min: 24,
      max: 58,
      step: 2,
      defaultValue: 38,
      unit: 'mm',
    },
    {
      id: 'droneProgress',
      label: 'Drone Survey Progress',
      type: 'slider',
      min: 2,
      max: 98,
      step: 1,
      defaultValue: 41,
      unit: '%',
    },
  ],
  build: ctx => {
    const mapStyle = (ctx.params.mapMeshStyle as MapMeshStyle) ?? 'wireframe-mesh'
    const passes = Math.round(Number(ctx.params.surveyPasses ?? 6))
    const aglMeters = Number(ctx.params.aglAltitudeMm ?? 38) / 1000
    const droneProgress01 = THREE.MathUtils.clamp(Number(ctx.params.droneProgress ?? 41) / 100, 0.02, 0.98)
    const reliefScale = Number(ctx.params.terrainRelief ?? 1.15)

    const root = new THREE.Group()
    root.name = 'drone-flight-path'

    const slabSize = 0.28
    const half = slabSize * 0.5 // 0.14m

    // =========================================================================
    // 1. MULTI-STYLE UNDULATING SURVEY TERRAIN BLOCK (Wireframe Grid / Stepped Strata / Faceted TIN)
    // =========================================================================
    const terrainGroup = new THREE.Group()
    terrainGroup.name = 'terrain-block'

    if (mapStyle === 'stepped-contours') {
      // Stepped architectural strata modeled after Stepped Topographic Fjord Diorama
      const strataCount = 9
      const gridN = 144
      const gridRaw = new Float32Array(gridN * gridN)
      const gridInset = new Float32Array(gridN * gridN)
      const cellWorld = slabSize / gridN
      const insetDistWorld = 0.00085

      let minYVal = 999
      let maxYVal = -999
      for (let gy = 0; gy < gridN; gy++) {
        const z = -half + ((gy + 0.5) / gridN) * slabSize
        for (let gx = 0; gx < gridN; gx++) {
          const x = -half + ((gx + 0.5) / gridN) * slabSize
          const yv = sampleSurveyTerrainY(x, z, half, reliefScale)
          gridRaw[gy * gridN + gx] = yv
          if (yv < minYVal) minYVal = yv
          if (yv > maxYVal) maxYVal = yv
        }
      }
      for (let gy = 0; gy < gridN; gy++) {
        for (let gx = 0; gx < gridN; gx++) {
          const x0 = Math.max(0, gx - 1)
          const x1 = Math.min(gridN - 1, gx + 1)
          const y0 = Math.max(0, gy - 1)
          const y1 = Math.min(gridN - 1, gy + 1)
          const dhdx = (gridRaw[gy * gridN + x1] - gridRaw[gy * gridN + x0]) / (Math.max(1, x1 - x0) * cellWorld)
          const dhdz = (gridRaw[y1 * gridN + gx] - gridRaw[y0 * gridN + gx]) / (Math.max(1, y1 - y0) * cellWorld)
          gridInset[gy * gridN + gx] = gridRaw[gy * gridN + gx] - insetDistWorld * Math.max(0.5, Math.hypot(dhdx, dhdz))
        }
      }

      // Base cutaway canyon floor plinth aligned cleanly to `minYVal` so stepped strata match flight AGL elevation
      const baseH = Math.max(0.008, minYVal)
      const plinthGeom = ctx.tracker.g(new THREE.BoxGeometry(slabSize, baseH, slabSize))
      const plinthMesh = new THREE.Mesh(plinthGeom, ctx.mat('terrain-wall-navy'))
      plinthMesh.position.set(0, baseH * 0.5, 0)
      terrainGroup.add(plinthMesh)

      const floorCapGeom = ctx.tracker.g(new THREE.BoxGeometry(slabSize - 0.001, 0.0005, slabSize - 0.001))
      const floorCap = new THREE.Mesh(floorCapGeom, ctx.mat('terrain-surface'))
      floorCap.position.set(0, baseH, 0)
      terrainGroup.add(floorCap)

      const layerStep = Math.max(0.0032, (maxYVal - minYVal) / strataCount)
      const rimThickness = 0.00055

      for (let k = 0; k < strataCount; k++) {
        const thresh = minYVal + ((k + 0.45) / strataCount) * (maxYVal - minYVal) * 0.92
        const yBot = baseH + k * layerStep - 0.0003
        const layerH = layerStep + 0.0003
        const darkH = Math.max(0.0008, layerH - rimThickness)

        const outerShapes = extractContourShapesFromGrid(gridRaw, gridN, half, thresh, 0.0009)
        for (const sh of outerShapes) {
          const darkGeom = ctx.tracker.g(new THREE.ExtrudeGeometry(sh, { depth: darkH, bevelEnabled: false, curveSegments: 4 }))
          darkGeom.rotateX(-Math.PI / 2)
          darkGeom.computeVertexNormals()
          const darkM = new THREE.Mesh(darkGeom, ctx.mat('terrain-wall-navy'))
          darkM.position.y = yBot
          terrainGroup.add(darkM)

          const rimGeom = ctx.tracker.g(new THREE.ExtrudeGeometry(sh, { depth: rimThickness, bevelEnabled: false, curveSegments: 4 }))
          rimGeom.rotateX(-Math.PI / 2)
          rimGeom.computeVertexNormals()
          const rimM = new THREE.Mesh(rimGeom, ctx.mat('terrain-wire-grid'))
          rimM.position.y = yBot + darkH
          terrainGroup.add(rimM)
        }

        const insetShapes = extractContourShapesFromGrid(gridInset, gridN, half - 0.00085, thresh, 0.0009)
        for (const ish of insetShapes) {
          const capGeom = ctx.tracker.g(new THREE.ExtrudeGeometry(ish, { depth: 0.0003, bevelEnabled: false, curveSegments: 4 }))
          capGeom.rotateX(-Math.PI / 2)
          capGeom.computeVertexNormals()
          const capM = new THREE.Mesh(capGeom, ctx.mat('terrain-surface'))
          capM.position.y = yBot + layerH - 0.00004
          terrainGroup.add(capM)
        }
      }
    } else {
      const isFaceted = mapStyle === 'faceted-trimesh'
      const surfSegs = isFaceted ? 18 : 56
      const terrainGeom = buildTerrainBlockGeometry(ctx.tracker, slabSize, surfSegs, reliefScale, isFaceted)
      const terrainMesh = new THREE.Mesh(terrainGeom, [ctx.mat('terrain-surface'), ctx.mat('terrain-wall-navy')])
      terrainGroup.add(terrainMesh)

      // Raised 3D draped survey mesh grid (`18x18` for faceted TIN, `16x16` smooth for wireframe-mesh)
      const wireLatticeGeom = buildDrapedMeshGridGeometry(
        ctx.tracker,
        slabSize,
        isFaceted ? 18 : 16,
        isFaceted ? 1 : 3,
        reliefScale,
        isFaceted
      )
      terrainGroup.add(new THREE.Mesh(wireLatticeGeom, ctx.mat('terrain-wire-grid')))
    }

    // Crisp undulating perimeter border frame on top edges (smooth modes) + corner ribs + bottom base rails
    const rimRadius = 0.00075
    if (mapStyle !== 'stepped-contours') {
      const addEdgeTube = (pts: THREE.Vector3[]) => {
        const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1)
        const g = createVariableTubeGeometry(ctx.tracker, curve, rimRadius, {
          tubularSegments: Math.max(8, pts.length * 2),
          radialSegments: 10,
          closed: false,
        })
        terrainGroup.add(new THREE.Mesh(g, ctx.mat('border-ice-cyan')))
      }
      const sampleBorderLine = (x0: number, z0: number, x1: number, z1: number, steps = 28) => {
        const pts: THREE.Vector3[] = []
        for (let i = 0; i <= steps; i++) {
          const t = i / steps
          const x = THREE.MathUtils.lerp(x0, x1, t)
          const z = THREE.MathUtils.lerp(z0, z1, t)
          pts.push(new THREE.Vector3(x, sampleSurveyTerrainY(x, z, half, reliefScale), z))
        }
        return pts
      }
      addEdgeTube(sampleBorderLine(-half, half, half, half))
      addEdgeTube(sampleBorderLine(-half, -half, half, -half))
      addEdgeTube(sampleBorderLine(-half, -half, -half, half))
      addEdgeTube(sampleBorderLine(half, -half, half, half))

      const cornerPinGeom = ctx.tracker.g(new THREE.CylinderGeometry(rimRadius, rimRadius, 1, 10))
      for (const cx of [-half, half]) {
        for (const cz of [-half, half]) {
          const yTop = sampleSurveyTerrainY(cx, cz, half, reliefScale)
          const post = new THREE.Mesh(cornerPinGeom, ctx.mat('border-ice-cyan'))
          post.scale.set(1, yTop, 1)
          post.position.set(cx, yTop * 0.5, cz)
          terrainGroup.add(post)
        }
      }
    }

    const baseRailGeom = ctx.tracker.g(new THREE.BoxGeometry(slabSize + rimRadius * 2, rimRadius * 1.8, rimRadius * 1.8))
    for (const edgeZ of [-half, half]) {
      const r = new THREE.Mesh(baseRailGeom, ctx.mat('border-ice-cyan'))
      r.position.set(0, rimRadius, edgeZ)
      terrainGroup.add(r)
    }
    for (const edgeX of [-half, half]) {
      const r = new THREE.Mesh(baseRailGeom, ctx.mat('border-ice-cyan'))
      r.rotation.y = Math.PI / 2
      r.position.set(edgeX, rimRadius, 0)
      terrainGroup.add(r)
    }

    root.add(terrainGroup)

    // =========================================================================
    // 2. TERRAIN-FOLLOWING BOUSTROPHEDON FLIGHT PATH + DIRECTION ARROWS
    // =========================================================================
    const flightGroup = new THREE.Group()
    flightGroup.name = 'flight-path'

    const { allPoints, passSegments, turnArcs } = buildBoustrophedonFlightSegments(
      slabSize,
      passes,
      aglMeters,
      reliefScale
    )
    const flightCurve = new THREE.CatmullRomCurve3(allPoints, false, 'centripetal', 0.25)

    const dashesPerLeg = 22
    const dashCount = passSegments.length * dashesPerLeg
    const dashLen = 0.0052
    const dashGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.00115, 0.00115, dashLen, 10))
    dashGeom.rotateX(Math.PI / 2)
    const dashInst = new THREE.InstancedMesh(dashGeom, ctx.mat('flight-dash-yellow'), dashCount)
    const dummy = new THREE.Object3D()
    const pt = new THREE.Vector3()
    const nextPt = new THREE.Vector3()
    let instIdx = 0

    for (const seg of passSegments) {
      for (let d = 0; d < dashesPerLeg; d++) {
        const u = (d + 0.5) / dashesPerLeg
        const uNext = Math.min(1, u + 0.02)
        const x = THREE.MathUtils.lerp(seg.start.x, seg.end.x, u)
        const z = THREE.MathUtils.lerp(seg.start.z, seg.end.z, u)
        const y = sampleSurveyTerrainY(x, z, half, reliefScale) + aglMeters
        const nx = THREE.MathUtils.lerp(seg.start.x, seg.end.x, uNext)
        const nz = THREE.MathUtils.lerp(seg.start.z, seg.end.z, uNext)
        const ny = sampleSurveyTerrainY(nx, nz, half, reliefScale) + aglMeters

        pt.set(x, y, z)
        nextPt.set(nx, ny, nz)
        dummy.position.copy(pt)
        dummy.lookAt(nextPt)
        dummy.updateMatrix()
        dashInst.setMatrixAt(instIdx++, dummy.matrix)
      }
    }
    dashInst.instanceMatrix.needsUpdate = true
    flightGroup.add(dashInst)

    const arrowConeGeom = ctx.tracker.g(new THREE.ConeGeometry(0.0033, 0.0076, 12))
    arrowConeGeom.rotateX(Math.PI / 2)
    for (let tIdx = 0; tIdx < turnArcs.length; tIdx++) {
      const arc = turnArcs[tIdx]
      const arcCurve = new THREE.CatmullRomCurve3(arc.points, false, 'centripetal', 0.2)
      const tailTubeGeom = createVariableTubeGeometry(ctx.tracker, arcCurve, 0.0014, {
        tubularSegments: 18,
        radialSegments: 10,
        closed: false,
      })
      const matSlot = tIdx % 2 === 0 ? 'turn-arrow-cyan' : 'flight-dash-yellow'
      flightGroup.add(new THREE.Mesh(tailTubeGeom, ctx.mat(matSlot)))

      const headPt = arcCurve.getPointAt(0.86)
      const headDir = arcCurve.getTangentAt(0.86)
      const headMesh = new THREE.Mesh(arrowConeGeom, ctx.mat(matSlot))
      headMesh.position.copy(headPt)
      headMesh.lookAt(headPt.clone().add(headDir))
      flightGroup.add(headMesh)
    }

    // Start & end telemetry drop anchors seating into terrain surface (`connectivity` guaranteed even in stepped mode)
    const beaconPinGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.00055, 0.00055, 1, 10))
    const beaconPadGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0032, 0.0038, 0.002, 16))
    for (const [endPt, matId] of [
      [allPoints[0], 'turn-arrow-cyan'],
      [allPoints[allPoints.length - 1], 'flight-dash-yellow'],
    ] as const) {
      const gndY = mapStyle === 'stepped-contours' ? 0.01 : sampleSurveyTerrainY(endPt.x, endPt.z, half, reliefScale)
      const hSpan = Math.max(0.005, endPt.y - gndY)
      const stem = new THREE.Mesh(beaconPinGeom, ctx.mat(matId))
      stem.scale.set(1, hSpan, 1)
      stem.position.set(endPt.x, gndY + hSpan * 0.5, endPt.z)
      flightGroup.add(stem)

      if (mapStyle !== 'stepped-contours') {
        const pad = new THREE.Mesh(beaconPadGeom, ctx.mat(matId))
        pad.position.set(endPt.x, gndY + 0.0005, endPt.z)
        flightGroup.add(pad)
      }
    }

    root.add(flightGroup)

    // =========================================================================
    // 3. VTOL SURVEY UAV DRONE POSITIONED ON FLIGHT PATH
    // =========================================================================
    const dronePos = flightCurve.getPointAt(droneProgress01)
    const droneDir = flightCurve.getTangentAt(droneProgress01).normalize()
    const groundUnderDroneY = sampleSurveyTerrainY(dronePos.x, dronePos.z, half, reliefScale)

    const droneGroup = buildVtolSurveyDroneGroup(
      ctx.tracker,
      ctx.mat('uav-shell-white'),
      ctx.mat('uav-carbon-booms'),
      ctx.mat('turn-arrow-cyan')
    )
    droneGroup.name = 'drone-uav'
    droneGroup.position.copy(dronePos)
    const flatFwd = new THREE.Vector3(droneDir.x, droneDir.y * 0.45, droneDir.z).normalize()
    droneGroup.lookAt(dronePos.clone().add(flatFwd))

    root.add(droneGroup)

    // =========================================================================
    // 4. TRANSLUCENT CYAN LIDAR SCAN BEAM CONE & GROUND SWATH FOOTPRINT RING
    // =========================================================================
    const scanGroup = new THREE.Group()
    scanGroup.name = 'lidar-scan-cone'

    const topApexY = dronePos.y - 0.0035
    const botFootY = mapStyle === 'stepped-contours' ? 0.01 : groundUnderDroneY - 0.0005
    const beamH = Math.max(0.012, topApexY - botFootY)
    const footprintR = Math.max(0.016, (dronePos.y - groundUnderDroneY) * 0.56)

    const coneGeom = ctx.tracker.g(
      new THREE.CylinderGeometry(0.0024, footprintR, beamH, 36, 1, false)
    )
    const coneMesh = new THREE.Mesh(coneGeom, ctx.mat('scan-beam-cyan'))
    coneMesh.position.set(dronePos.x, botFootY + beamH * 0.5, dronePos.z)
    scanGroup.add(coneMesh)

    const ringPts: THREE.Vector3[] = []
    const ringSteps = 36
    for (let i = 0; i <= ringSteps; i++) {
      const theta = (i / ringSteps) * Math.PI * 2
      const rx = THREE.MathUtils.clamp(dronePos.x + Math.cos(theta) * footprintR, -half + 0.002, half - 0.002)
      const rz = THREE.MathUtils.clamp(dronePos.z + Math.sin(theta) * footprintR, -half + 0.002, half - 0.002)
      ringPts.push(new THREE.Vector3(rx, sampleSurveyTerrainY(rx, rz, half, reliefScale) + 0.0006, rz))
    }
    const footprintCurve = new THREE.CatmullRomCurve3(ringPts, true, 'catmullrom', 0.25)
    const footprintGeom = createVariableTubeGeometry(ctx.tracker, footprintCurve, 0.001, {
      tubularSegments: 48,
      radialSegments: 10,
      closed: true,
    })
    scanGroup.add(new THREE.Mesh(footprintGeom, ctx.mat('turn-arrow-cyan')))

    root.add(scanGroup)

    // =========================================================================
    // 5. PART REGISTRY WITH VERTICAL EXPLODE & BLUEPRINT CALLOUTS
    // =========================================================================
    const parts: PartSpec[] = [
      {
        id: 'terrain-block',
        label: 'Rolling Survey Terrain & Mesh Grid',
        object3D: terrainGroup,
        explodeOffset: [0, -0.028, 0],
        guideAnchors: [
          [-half, 0.02, half],
          [half, 0.02, -half],
        ],
        calloutAnchor: [half, sampleSurveyTerrainY(half, 0, half, reliefScale), 0],
        edgeThresholdDeg: 24,
      },
      {
        id: 'flight-path',
        label: 'Terrain-Following Lawnmower Path',
        object3D: flightGroup,
        explodeOffset: [0, 0.024, 0],
        guideAnchors: [
          [allPoints[0].x, allPoints[0].y, allPoints[0].z],
          [allPoints[allPoints.length - 1].x, allPoints[allPoints.length - 1].y, allPoints[allPoints.length - 1].z],
        ],
        calloutAnchor: [allPoints[allPoints.length - 1].x, allPoints[allPoints.length - 1].y, allPoints[allPoints.length - 1].z],
        edgeThresholdDeg: 22,
      },
      {
        id: 'lidar-scan-cone',
        label: 'LiDAR Swath Scan Cone & Footprint',
        object3D: scanGroup,
        technicalRole: 'transparent-shell',
        explodeOffset: [0, 0.056, 0],
        guideAnchors: [[dronePos.x, botFootY, dronePos.z]],
        calloutAnchor: [dronePos.x + footprintR * 0.7, groundUnderDroneY + 0.015, dronePos.z + footprintR * 0.5],
        edgeThresholdDeg: 22,
      },
      {
        id: 'drone-uav',
        label: 'VTOL Survey Drone & Sensor Gimbal',
        object3D: droneGroup,
        explodeOffset: [0, 0.095, 0],
        guideAnchors: [[0, -0.0035, 0]],
        calloutAnchor: [0, 0.006, 0.012],
        edgeThresholdDeg: 20,
      },
    ]

    return {
      root,
      parts,
      groundingMode: 'auto-y0',
    }
  },
}
