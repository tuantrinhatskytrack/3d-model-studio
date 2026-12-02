import * as THREE from 'three'
import { createRoundedExtrudeBox } from '../core/geometry.ts'
import type { ObjectDefinition, PartSpec, ResourceTracker } from '../core/types.ts'

interface PolyLoop {
  pts: Array<[number, number]>
  area: number // signed area in Shape space (+CCW, -CW)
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

/**
 * Evaluates normalized height [0..1] for the monochrome fjord topographic diorama:
 * - Diagonal winding river/fjord valley with central detached island
 * - Layered amphitheater foreground ridges, left cliff headland, back-right peak & forest shelf
 */
function sampleDioramaHeight(x: number, z: number, half: number): number {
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

  // Smooth deterministic contour undulation so terrace rings meander organically
  const wave1 = Math.sin(u * 4.3 + Math.cos(v * 3.1) * 0.9) * 0.045
  const wave2 = Math.cos(v * 5.2 - Math.sin(u * 3.7) * 0.8) * 0.038
  const micro = Math.sin((u + v) * 8.5) * Math.cos((u - v) * 7.2) * 0.016

  // Base terrain elevation masses
  let h = 0.28 + wave1 + wave2 + micro

  // 1. High back-right mountain spine & pine plateau
  h += 0.56 * gauss(0.18, -0.68, 0.56, 0.38, -0.25)
  h += 0.44 * gauss(0.68, -0.34, 0.44, 0.46, 0.2)
  h += 0.34 * gauss(-0.32, -0.78, 0.36, 0.3, 0.3)

  // 2. Stepped left cliff headland overlooking the wide bay
  h += 0.42 * gauss(-0.74, 0.04, 0.42, 0.3, 0.15)
  h += 0.34 * gauss(-0.56, 0.56, 0.48, 0.42, -0.2)

  // 3. Foreground layered bowl / amphitheater ridges wrapping front corner continuously
  h += 0.42 * gauss(-0.04, 0.74, 0.64, 0.38, 0.2)
  h += 0.38 * gauss(0.54, 0.52, 0.52, 0.46, -0.3)
  h += 0.26 * gauss(0.84, 0.22, 0.32, 0.34, -0.15)
  // Foreground sunken meadow pocket near front-right bay
  h -= 0.14 * gauss(0.18, 0.36, 0.24, 0.2, 0.3)

  // 4. Carve the meandering S-curve fjord channel & wide lake basin (enters -X top-left bay, exits +X middle-right)
  const fjordCurveZ = -0.18 + Math.sin((u + 0.15) * 2.05) * 0.12 + u * 0.12
  const distToChannel = Math.abs(v - fjordCurveZ)
  const channelWidth = 0.16 + 0.15 * Math.exp(-Math.pow((u + 0.24) / 0.34, 2))
  const carve = Math.exp(-Math.pow(distToChannel / channelWidth, 2.2))
  h -= 0.54 * carve

  // Extra open bay pocket on upper-left where kayak/boat floats
  h -= 0.38 * gauss(-0.36, -0.22, 0.28, 0.24, -0.35)
  // Narrow eastern outlet canyon
  h -= 0.36 * gauss(0.8, -0.02, 0.34, 0.12, 0.15)

  // 5. Prominent stepped central island rising 3-4 strata above the dark fjord lake
  h += 0.54 * gauss(-0.08, -0.04, 0.22, 0.09, -0.34)

  return THREE.MathUtils.clamp(h, 0.02, 0.98)
}

/**
 * Extracts nested `THREE.Shape[]` polygons via Marching Squares over scalar grid `values[W * W] >= threshold`
 * with exact clipping to `[-halfClip, +halfClip]` so vertical diorama borders stay crisp.
 */
function extractContourShapesFromGrid(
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

  // Convert half-grid vertex index -> Shape 2D space `(x, -z)` so rotateX(-PI/2) yields `(x, y_up, z)`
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

    // In ShapeY = -Z (Y-up), outer contours wind CW (area < 0) and holes wind CCW (area > 0).
    // Reverse both so THREE.Shape receives standard CCW outer contours (+area) and CW holes (-area).
    if (area < 0) {
      outerLoops.push({ pts: [...simplified].reverse(), area: Math.abs(area) })
    } else {
      holeLoops.push({ pts: [...simplified].reverse(), area: -Math.abs(area) })
    }
  }

  // Assign each hole to the smallest enclosing outer contour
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
 * Builds a single stepped contour stratum mesh pair (dark slate body + crisp white top rim band)
 * using gradient-normalized inset contouring so white lines stay uniform across cliffs and slopes.
 */
function buildStratumMeshes(
  tracker: ResourceTracker,
  gridRaw: Float32Array,
  gridInset: Float32Array,
  gridSize: number,
  halfExtent: number,
  threshold: number,
  yBottom: number,
  layerHeight: number,
  rimThickness: number,
  showWhiteRims: boolean,
  slateMat: THREE.Material,
  rimMat: THREE.Material,
  targetGroup: THREE.Group
): void {
  const outerShapes = extractContourShapesFromGrid(gridRaw, gridSize, halfExtent, threshold, 0.0008)
  if (outerShapes.length === 0) return

  const extrudeFromShapes = (shapes: THREE.Shape[], depth: number, yStart: number, mat: THREE.Material) => {
    for (const shape of shapes) {
      const geom = tracker.g(
        new THREE.ExtrudeGeometry(shape, {
          depth,
          bevelEnabled: false,
          curveSegments: 4,
        })
      )
      geom.rotateX(-Math.PI / 2)
      geom.computeVertexNormals()
      const mesh = new THREE.Mesh(geom, mat)
      mesh.position.y = yStart
      targetGroup.add(mesh)
    }
  }

  if (!showWhiteRims) {
    extrudeFromShapes(outerShapes, layerHeight, yBottom, slateMat)
    return
  }

  // Dark vertical cliff & stratum body up to right underneath the white contour lip
  const darkBodyH = Math.max(0.001, layerHeight - rimThickness)
  extrudeFromShapes(outerShapes, darkBodyH, yBottom, slateMat)

  // Thin crisp white horizontal rim slice along the full outer perimeter
  extrudeFromShapes(outerShapes, rimThickness, yBottom + darkBodyH, rimMat)

  // Inner top dark plateau inset cleanly ~0.85mm inside perimeter so ONLY the 0.85mm rim reads bright white
  const insetHalf = halfExtent - 0.00085
  const insetShapes = extractContourShapesFromGrid(gridInset, gridSize, insetHalf, threshold, 0.0008)
  if (insetShapes.length > 0) {
    extrudeFromShapes(insetShapes, 0.00032, yBottom + layerHeight - 0.00005, slateMat)
  }
}

export const topoDioramaDefinition: ObjectDefinition = {
  id: 'topo-diorama',
  name: 'Stepped Topographic Fjord Diorama',
  category: 'Architectural Scale Model',
  defaultDimensionsMm: [281, 102, 281],
  defaultView: {
    azimuthDeg: 45,
    elevationDeg: 35.3,
    blueprintCode: 'TOPO_DIORAMA_01',
  },
  materialSlots: [
    {
      id: 'slate-terrace',
      label: 'Charcoal Architectural Strata',
      preset: 'matte-polymer',
      color: '#1e2127',
      metalness: 0.04,
      roughness: 0.86,
      grainScale: 5,
    },
    {
      id: 'contour-rim',
      label: 'Etched White Contour Rims',
      preset: 'ceramic',
      color: '#e6ecf5',
      emissive: '#dbe4f0',
      emissiveIntensity: 0.18,
      metalness: 0.04,
      roughness: 0.34,
      grainScale: 2,
    },
    {
      id: 'fjord-water',
      label: 'Dark Mirror Fjord Water',
      preset: 'matte-polymer',
      color: '#121419',
      metalness: 0.06,
      roughness: 0.42,
      clearcoat: 0.14,
      clearcoatRoughness: 0.32,
      grainScale: 2,
    },
    {
      id: 'flora-white',
      label: 'Miniature Pines, Cabins & Boat',
      preset: 'ceramic',
      color: '#f4f7fb',
      emissive: '#cbd5e1',
      emissiveIntensity: 0.1,
      metalness: 0.02,
      roughness: 0.42,
      grainScale: 2,
    },
  ],
  params: [
    {
      id: 'terraceCount',
      label: 'Topographic Strata Count',
      type: 'slider',
      min: 8,
      max: 14,
      step: 1,
      defaultValue: 11,
      unit: 'layers',
    },
    {
      id: 'reliefScale',
      label: 'Vertical Relief Exaggeration',
      type: 'slider',
      min: 0.7,
      max: 1.5,
      step: 0.05,
      defaultValue: 1.0,
      unit: 'x',
    },
    {
      id: 'showWhiteRims',
      label: 'Show White Etched Contour Lines',
      type: 'toggle',
      defaultValue: true,
    },
    {
      id: 'showFloraAndProps',
      label: 'Show Pines, Cabins & Lake Boat',
      type: 'toggle',
      defaultValue: true,
    },
  ],
  build: ctx => {
    const strataCount = Math.round(Number(ctx.params.terraceCount ?? 11))
    const reliefScale = Number(ctx.params.reliefScale ?? 1.0)
    const showWhiteRims = Boolean(ctx.params.showWhiteRims ?? true)
    const showProps = Boolean(ctx.params.showFloraAndProps ?? true)
    const rng = ctx.prng(4021)

    const root = new THREE.Group()
    root.name = 'topo-diorama'

    const slabSize = 0.28
    const half = slabSize * 0.5 // 0.14m
    const baseThick = 0.012
    const stepHeight = 0.0068 * reliefScale
    const rimThick = 0.0005

    // Precompute scalar terrain grid + gradient-normalized inset grid for crisp 0.85mm white contour rims
    const gridN = 192
    const gridRaw = new Float32Array(gridN * gridN)
    const gridInset = new Float32Array(gridN * gridN)
    const cellWorld = slabSize / gridN
    const insetDistWorld = 0.0009

    for (let gy = 0; gy < gridN; gy++) {
      const z = -half + ((gy + 0.5) / gridN) * slabSize
      for (let gx = 0; gx < gridN; gx++) {
        const x = -half + ((gx + 0.5) / gridN) * slabSize
        gridRaw[gy * gridN + gx] = sampleDioramaHeight(x, z, half)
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
        const grad = Math.hypot(dhdx, dhdz)
        gridInset[gy * gridN + gx] = gridRaw[gy * gridN + gx] - insetDistWorld * Math.max(0.6, grad)
      }
    }

    // Helper mapping (x, z) -> exact quantized stepped surface elevation Y so props never float
    const thresholds: number[] = []
    for (let k = 0; k < strataCount; k++) {
      thresholds.push(0.24 + (k / (strataCount - 1)) * 0.62)
    }

    const sampleQuantizedSurfaceY = (x: number, z: number): number => {
      const hVal = sampleDioramaHeight(x, z, half)
      let topLayer = -1
      for (let k = 0; k < thresholds.length; k++) {
        if (hVal >= thresholds[k]) topLayer = k
      }
      if (topLayer < 0) return baseThick + 0.0025
      return baseThick + (topLayer + 1) * stepHeight + 0.0001
    }

    // =========================================================================
    // 1. BASE FOUNDATION SLAB & MIRROR FJORD LAKE PLANE
    // =========================================================================
    const baseGroup = new THREE.Group()
    baseGroup.name = 'base-and-water'

    const baseGeom = ctx.tracker.g(new THREE.BoxGeometry(slabSize, baseThick, slabSize))
    const baseMesh = new THREE.Mesh(baseGeom, ctx.mat('slate-terrace'))
    baseMesh.position.set(0, baseThick * 0.5, 0)
    baseGroup.add(baseMesh)

    if (showWhiteRims) {
      // Crisp white bottom-edge baseline border around the foundation
      const baseRimGeom = ctx.tracker.g(new THREE.BoxGeometry(slabSize + 0.0004, 0.0007, slabSize + 0.0004))
      const baseRim = new THREE.Mesh(baseRimGeom, ctx.mat('contour-rim'))
      baseRim.position.set(0, baseThick - 0.0003, 0)
      baseGroup.add(baseRim)
    }

    // Smooth dark mirror fjord lake surface slightly above foundation floor
    const waterGeom = ctx.tracker.g(new THREE.BoxGeometry(slabSize - 0.001, 0.003, slabSize - 0.001))
    const waterMesh = new THREE.Mesh(waterGeom, ctx.mat('fjord-water'))
    const waterY = baseThick + 0.0025
    waterMesh.position.set(0, waterY - 0.0015, 0)
    baseGroup.add(waterMesh)

    root.add(baseGroup)

    // =========================================================================
    // 2. TIERED STEPPED CONTOUR STRATA (Lower Foothills, Mid Terraces, Upper Ridges)
    // =========================================================================
    const lowerGroup = new THREE.Group()
    lowerGroup.name = 'lower-foothills'
    const midGroup = new THREE.Group()
    midGroup.name = 'mid-terraces'
    const upperGroup = new THREE.Group()
    upperGroup.name = 'upper-ridges'

    const tLowerEnd = Math.max(2, Math.floor(strataCount * 0.34))
    const tMidEnd = Math.max(tLowerEnd + 2, Math.floor(strataCount * 0.68))

    for (let k = 0; k < strataCount; k++) {
      const target = k < tLowerEnd ? lowerGroup : k < tMidEnd ? midGroup : upperGroup
      const yBottom = baseThick + k * stepHeight - 0.0004 // 0.4mm overlap guarantees solid connectivity
      buildStratumMeshes(
        ctx.tracker,
        gridRaw,
        gridInset,
        gridN,
        half,
        thresholds[k],
        yBottom,
        stepHeight + 0.0004,
        rimThick,
        showWhiteRims,
        ctx.mat('slate-terrace'),
        ctx.mat('contour-rim'),
        target
      )
    }

    root.add(lowerGroup, midGroup, upperGroup)

    // =========================================================================
    // 3. MINIATURE WHITE PINES, ARCHITECTURAL CABINS & FJORD BOAT
    // =========================================================================
    const propsGroup = new THREE.Group()
    propsGroup.name = 'architecture-and-flora'

    if (showProps) {
      // Reusable 3-tier miniature pine tree geometry (white architectural foliage + tiny trunk)
      const trunkGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0005, 0.0007, 0.004, 10))
      const coneBotGeom = ctx.tracker.g(new THREE.ConeGeometry(0.0038, 0.007, 12))
      const coneMidGeom = ctx.tracker.g(new THREE.ConeGeometry(0.003, 0.0065, 12))
      const coneTopGeom = ctx.tracker.g(new THREE.ConeGeometry(0.0021, 0.0055, 12))

      const placePine = (x: number, z: number, scale = 1.0) => {
        const y = sampleQuantizedSurfaceY(x, z) - 0.0005
        const tree = new THREE.Group()
        tree.position.set(x, y, z)
        tree.scale.setScalar(scale)

        const trunk = new THREE.Mesh(trunkGeom, ctx.mat('flora-white'))
        trunk.position.y = 0.002
        tree.add(trunk)

        const c1 = new THREE.Mesh(coneBotGeom, ctx.mat('flora-white'))
        c1.position.y = 0.0065
        tree.add(c1)

        const c2 = new THREE.Mesh(coneMidGeom, ctx.mat('flora-white'))
        c2.position.y = 0.011
        tree.add(c2)

        const c3 = new THREE.Mesh(coneTopGeom, ctx.mat('flora-white'))
        c3.position.y = 0.0152
        tree.add(c3)

        propsGroup.add(tree)
      }

      // Pine clusters matching reference peaks & camps
      const pineSpots: Array<[number, number, number]> = [
        // Top-back summit grove
        [-0.025, -0.112, 1.15],
        [-0.014, -0.105, 0.95],
        [-0.036, -0.104, 1.0],
        [0.004, -0.114, 1.05],
        [-0.045, -0.095, 0.85],
        [-0.068, -0.082, 0.95],
        // Mid-right forest stand (matching dense right grove in reference)
        [0.072, -0.048, 1.1],
        [0.082, -0.042, 0.92],
        [0.092, -0.052, 1.05],
        [0.086, -0.062, 0.88],
        [0.066, -0.058, 0.96],
        [0.098, -0.04, 1.0],
        [0.078, -0.034, 0.86],
        // Upper mid-right cove ridge
        [0.018, -0.066, 0.9],
        [0.028, -0.058, 1.08],
        [0.036, -0.068, 0.85],
        // Front-left camp headland trees
        [-0.078, 0.046, 1.05],
        [-0.068, 0.058, 0.92],
        [-0.056, 0.048, 0.88],
        [-0.086, 0.062, 1.0],
        [-0.052, 0.068, 0.95],
        [-0.062, 0.08, 0.86],
        // Lone sentinel pine on left cliff promontory
        [-0.096, 0.008, 1.08],
      ]
      for (const [px, pz, sc] of pineSpots) {
        const jx = px + (rng() - 0.5) * 0.003
        const jz = pz + (rng() - 0.5) * 0.003
        placePine(jx, jz, sc)
      }

      // Reusable tiny white architectural cabin / pavilion blocks
      const cabinGeom = createRoundedExtrudeBox(ctx.tracker, 0.0055, 0.0036, 0.004, 0.0005, 1, 6)
      const roofGeom = ctx.tracker.g(new THREE.ConeGeometry(0.0042, 0.0028, 4))
      roofGeom.rotateY(Math.PI / 4)

      const placeCabin = (x: number, z: number, yaw = 0, scale = 1.0, gabled = true) => {
        const y = sampleQuantizedSurfaceY(x, z) - 0.0005
        const cabin = new THREE.Group()
        cabin.position.set(x, y, z)
        cabin.rotation.y = yaw
        cabin.scale.setScalar(scale)

        const body = new THREE.Mesh(cabinGeom, ctx.mat('flora-white'))
        body.position.y = 0.0018
        cabin.add(body)

        if (gabled) {
          const roof = new THREE.Mesh(roofGeom, ctx.mat('flora-white'))
          roof.position.y = 0.0048
          cabin.add(roof)
        }
        propsGroup.add(cabin)
      }

      const cabinSpots: Array<[number, number, number, number, boolean]> = [
        // Front-right lower bay cluster
        [0.022, 0.058, 0.2, 1.05, true],
        [0.032, 0.056, -0.15, 0.95, false],
        [0.028, 0.068, 0.5, 0.9, true],
        // Front-left camp plaza
        [-0.066, 0.05, 0.4, 1.1, true],
        [-0.074, 0.066, -0.3, 0.95, false],
        // Central detached island outpost
        [-0.008, 0.002, -0.3, 1.0, false],
        [0.004, -0.003, 0.25, 0.85, true],
        // Mid-right terraced village overlook
        [0.026, -0.034, 0.1, 1.15, true],
        [0.035, -0.038, -0.4, 0.95, false],
        [0.018, -0.028, 0.6, 0.9, false],
        // Left cliff outpost & upper ridge station
        [-0.094, -0.024, 0.2, 0.95, false],
        [-0.022, -0.088, -0.25, 1.0, true],
      ]
      for (const [cx, cz, yaw, sc, gabled] of cabinSpots) {
        placeCabin(cx, cz, yaw, sc, gabled)
      }

      // Sleek miniature white architectural lake boat floating in the wide upper-left bay
      const boatGroup = new THREE.Group()
      boatGroup.name = 'fjord-boat'
      const boatShape = new THREE.Shape()
      boatShape.moveTo(-0.0055, 0)
      boatShape.quadraticCurveTo(0, 0.0022, 0.0055, 0)
      boatShape.quadraticCurveTo(0, -0.0022, -0.0055, 0)
      const boatGeom = ctx.tracker.g(
        new THREE.ExtrudeGeometry(boatShape, {
          depth: 0.002,
          bevelEnabled: true,
          bevelSize: 0.0003,
          bevelThickness: 0.0003,
          bevelSegments: 1,
          curveSegments: 8,
        })
      )
      boatGeom.rotateX(-Math.PI / 2)
      const boatMesh = new THREE.Mesh(boatGeom, ctx.mat('flora-white'))
      boatGroup.add(boatMesh)
      // Seat boat cleanly on water plane (0.3mm overlap into waterMesh for connectivity)
      boatGroup.position.set(-0.044, waterY - 0.0003, -0.026)
      boatGroup.rotation.y = 0.55
      propsGroup.add(boatGroup)
    }

    root.add(propsGroup)

    // =========================================================================
    // 4. PART REGISTRY WITH TIERED VERTICAL EXPLODE & CALLOUTS
    // =========================================================================
    const topY = baseThick + strataCount * stepHeight
    const parts: PartSpec[] = [
      {
        id: 'base-and-water',
        label: 'Diorama Plinth & Mirror Fjord Lake',
        object3D: baseGroup,
        explodeOffset: [0, -0.036, 0],
        guideAnchors: [[0, baseThick, 0]],
        calloutAnchor: [half - 0.015, waterY, half - 0.015],
        edgeThresholdDeg: 24,
      },
      {
        id: 'lower-foothills',
        label: 'Lower Coastal & Valley Strata',
        object3D: lowerGroup,
        explodeOffset: [0, 0, 0],
        calloutAnchor: [-half + 0.02, baseThick + stepHeight * 2, half - 0.02],
        edgeThresholdDeg: 26,
      },
      {
        id: 'mid-terraces',
        label: 'Mid-Elevation Fjord Terraces & Island',
        object3D: midGroup,
        explodeOffset: [0, 0.032, 0],
        guideAnchors: [
          [-0.08, baseThick + stepHeight * 4, 0.05],
          [0.06, baseThick + stepHeight * 4, -0.04],
        ],
        calloutAnchor: [half - 0.025, baseThick + stepHeight * 5, 0.02],
        edgeThresholdDeg: 26,
      },
      {
        id: 'upper-ridges',
        label: 'Upper Mountain Ridge Contours',
        object3D: upperGroup,
        explodeOffset: [0, 0.068, 0],
        guideAnchors: [
          [0.02, baseThick + stepHeight * 8, -0.06],
          [0.07, baseThick + stepHeight * 8, -0.04],
        ],
        calloutAnchor: [0.02, topY - stepHeight, -0.07],
        edgeThresholdDeg: 26,
      },
      {
        id: 'architecture-and-flora',
        label: 'Miniature Pines, Cabins & Fjord Boat',
        object3D: propsGroup,
        explodeOffset: [0, 0.11, 0],
        guideAnchors: [
          [-0.044, waterY, -0.026],
          [0.082, topY - stepHeight * 2, -0.045],
        ],
        calloutAnchor: [0.082, topY, -0.045],
        edgeThresholdDeg: 22,
      },
    ]

    return {
      root,
      parts,
      groundingMode: 'auto-y0',
    }
  },
}
