import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { ResourceTracker } from './types.ts'

/**
 * Deterministic Mulberry32 PRNG returning floats in [0, 1).
 */
export function createPrng(seed = 1): () => number {
  let state = (seed >>> 0) || 1
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Creates a centered 2D G2-continuous superellipse (squircle) THREE.Shape: |x/a|^n + |y/b|^n = 1.
 */
export function createSuperellipseShape(
  width: number,
  depth: number,
  exponent = 3.8,
  segments = 64
): THREE.Shape {
  const a = Math.max(1e-5, width / 2)
  const b = Math.max(1e-5, depth / 2)
  const power = 2 / Math.max(0.5, exponent)
  const pts: THREE.Vector2[] = []

  for (let i = 0; i < segments; i++) {
    const theta = (i / segments) * Math.PI * 2
    const ct = Math.cos(theta)
    const st = Math.sin(theta)
    const x = Math.sign(ct) * Math.pow(Math.abs(ct), power) * a
    const y = Math.sign(st) * Math.pow(Math.abs(st), power) * b
    pts.push(new THREE.Vector2(x, y))
  }

  const shape = new THREE.Shape(pts)
  shape.closePath()
  return shape
}

/**
 * Creates a centered 2D rounded rectangle THREE.Shape.
 */
export function createRoundedRectShape(width: number, depth: number, radius: number): THREE.Shape {
  const halfW = Math.max(1e-4, width / 2)
  const halfD = Math.max(1e-4, depth / 2)
  const r = Math.max(0, Math.min(radius, halfW - 1e-5, halfD - 1e-5))

  const shape = new THREE.Shape()
  shape.moveTo(-halfW + r, -halfD)
  shape.lineTo(halfW - r, -halfD)
  if (r > 0) shape.absarc(halfW - r, -halfD + r, r, -Math.PI / 2, 0, false)
  shape.lineTo(halfW, halfD - r)
  if (r > 0) shape.absarc(halfW - r, halfD - r, r, 0, Math.PI / 2, false)
  shape.lineTo(-halfW + r, halfD)
  if (r > 0) shape.absarc(-halfW + r, halfD - r, r, Math.PI / 2, Math.PI, false)
  shape.lineTo(-halfW, -halfD + r)
  if (r > 0) shape.absarc(-halfW + r, -halfD + r, r, Math.PI, Math.PI * 1.5, false)
  shape.closePath()
  return shape
}

/**
 * Creates a Y-centered 3D beveled rounded box oriented as (X = width, Y = height, Z = depth).
 */
export function createRoundedExtrudeBox(
  tracker: ResourceTracker,
  width: number,
  height: number,
  depth: number,
  radius: number,
  bevelSegments = 3,
  curveSegments = 12
): THREE.BufferGeometry {
  const minDim = Math.min(width, height, depth)
  const bevel = Math.min(radius * 0.45, minDim * 0.28)
  const innerW = Math.max(2e-4, width - bevel * 2)
  const innerD = Math.max(2e-4, depth - bevel * 2)
  const cornerR = Math.max(1e-4, Math.min(radius - bevel, innerW / 2 - 1e-5, innerD / 2 - 1e-5))

  const shape = createRoundedRectShape(innerW, innerD, cornerR)
  const coreHeight = Math.max(1e-4, height - bevel * 2)

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: coreHeight,
    bevelEnabled: bevel > 1e-5,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments,
    curveSegments,
  })
  geom.rotateX(-Math.PI / 2)
  geom.translate(0, -coreHeight / 2, 0)
  geom.computeVertexNormals()
  return tracker.g(geom)
}

export interface LoftStation {
  position: [number, number, number]
  rotationEuler?: [number, number, number]
  scale?: [number, number]
  profile: THREE.Shape | Array<[number, number]>
}

export interface LoftOptions {
  radialSegments?: number
  subdivisionsPerSpan?: number
  capped?: boolean
  smoothNormals?: boolean
}

function sampleProfile2D(
  profile: THREE.Shape | Array<[number, number]>,
  count: number
): THREE.Vector2[] {
  if (!Array.isArray(profile)) {
    const pts = profile.getSpacedPoints(count)
    return pts.slice(0, count)
  }
  const vecs = profile.map(p => new THREE.Vector2(p[0], p[1]))
  const curve = new THREE.SplineCurve([...vecs, vecs[0].clone()])
  return curve.getSpacedPoints(count).slice(0, count)
}

/**
 * Skins an ordered sequence of 2D cross-section stations into a manifold 3D lofted mesh.
 */
export function createCrossSectionLoft(
  tracker: ResourceTracker,
  stations: LoftStation[],
  options: LoftOptions = {}
): THREE.BufferGeometry {
  if (stations.length < 2) {
    throw new Error('createCrossSectionLoft requires at least 2 stations.')
  }

  const radialSegments = Math.max(8, options.radialSegments ?? 40)
  const subdiv = Math.max(1, options.subdivisionsPerSpan ?? 4)
  const capped = options.capped !== false

  const baseRings: THREE.Vector3[][] = stations.map(st => {
    const pts2d = sampleProfile2D(st.profile, radialSegments)
    const sx = st.scale?.[0] ?? 1
    const sy = st.scale?.[1] ?? 1
    const quat = new THREE.Quaternion()
    if (st.rotationEuler) {
      quat.setFromEuler(
        new THREE.Euler(st.rotationEuler[0], st.rotationEuler[1], st.rotationEuler[2])
      )
    }
    const offset = new THREE.Vector3(st.position[0], st.position[1], st.position[2])
    return pts2d.map(p => new THREE.Vector3(p.x * sx, p.y * sy, 0).applyQuaternion(quat).add(offset))
  })

  // Interpolate intermediate rings via Catmull-Rom longitudinal splines per vertex column
  const totalRings = subdiv > 1 ? (stations.length - 1) * subdiv + 1 : stations.length
  const rings: THREE.Vector3[][] = Array.from({ length: totalRings }, () => [])

  if (subdiv > 1 && stations.length >= 3) {
    for (let j = 0; j < radialSegments; j++) {
      const colPts = baseRings.map(r => r[j])
      const curve = new THREE.CatmullRomCurve3(colPts, false, 'centripetal')
      for (let i = 0; i < totalRings; i++) {
        rings[i].push(curve.getPoint(i / (totalRings - 1)))
      }
    }
  } else {
    for (let i = 0; i < totalRings; i++) {
      const tGlobal = (i / (totalRings - 1)) * (stations.length - 1)
      const idx0 = Math.min(stations.length - 2, Math.floor(tGlobal))
      const frac = tGlobal - idx0
      for (let j = 0; j < radialSegments; j++) {
        rings[i].push(baseRings[idx0][j].clone().lerp(baseRings[idx0 + 1][j], frac))
      }
    }
  }

  const cols = radialSegments + 1
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  for (let i = 0; i < totalRings; i++) {
    const v = i / (totalRings - 1)
    for (let j = 0; j <= radialSegments; j++) {
      const p = rings[i][j % radialSegments]
      positions.push(p.x, p.y, p.z)
      uvs.push(j / radialSegments, v)
    }
  }

  for (let i = 0; i < totalRings - 1; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * cols + j
      const b = (i + 1) * cols + j
      const c = (i + 1) * cols + (j + 1)
      const d = i * cols + (j + 1)
      indices.push(a, b, d, b, c, d)
    }
  }

  if (capped) {
    const addCap = (ring: THREE.Vector3[], reverseWinding: boolean) => {
      const center = new THREE.Vector3()
      ring.forEach(p => center.add(p))
      center.divideScalar(ring.length)

      const centerIdx = positions.length / 3
      positions.push(center.x, center.y, center.z)
      uvs.push(0.5, 0.5)

      const startIdx = positions.length / 3
      for (let j = 0; j < radialSegments; j++) {
        const p = ring[j]
        positions.push(p.x, p.y, p.z)
        const angle = (j / radialSegments) * Math.PI * 2
        uvs.push(0.5 + 0.5 * Math.cos(angle), 0.5 + 0.5 * Math.sin(angle))
      }
      for (let j = 0; j < radialSegments; j++) {
        const curr = startIdx + j
        const next = startIdx + ((j + 1) % radialSegments)
        if (reverseWinding) {
          indices.push(centerIdx, next, curr)
        } else {
          indices.push(centerIdx, curr, next)
        }
      }
    }

    addCap(rings[0], true)
    addCap(rings[totalRings - 1], false)
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geom.setIndex(indices)
  geom.computeVertexNormals()
  geom.normalizeNormals()
  return tracker.g(geom)
}

export interface BentSheetOptions {
  thickness: number
  bevel?: number
  bendAxis?: 'x' | 'z'
  /** Total arc angle in radians (positive bends +Y/-Z toward concave side) */
  bendAngleRad: number
  segments?: number
  curveSegments?: number
}

function sliceTrianglesByPlane(
  posArr: number[],
  uvArr: number[] | null,
  axisIdx: 0 | 1,
  splitVal: number
): { pos: number[]; uv: number[] | null } {
  const nextPos: number[] = []
  const nextUv: number[] | null = uvArr ? [] : null
  const eps = 1e-6
  const triCount = posArr.length / 9

  const pushVert = (v: number[], u: number[] | null) => {
    nextPos.push(v[0], v[1], v[2])
    if (nextUv && u) nextUv.push(u[0], u[1])
  }

  for (let t = 0; t < triCount; t++) {
    const pb = t * 9
    const ub = t * 6
    const verts = [
      [posArr[pb], posArr[pb + 1], posArr[pb + 2]],
      [posArr[pb + 3], posArr[pb + 4], posArr[pb + 5]],
      [posArr[pb + 6], posArr[pb + 7], posArr[pb + 8]],
    ]
    const uvs = uvArr
      ? [
          [uvArr[ub], uvArr[ub + 1]],
          [uvArr[ub + 2], uvArr[ub + 3]],
          [uvArr[ub + 4], uvArr[ub + 5]],
        ]
      : null

    const d = verts.map(v => v[axisIdx] - splitVal)
    const side = d.map(val => (val > eps ? 1 : val < -eps ? -1 : 0))
    const posCount = side.filter(s => s > 0).length
    const negCount = side.filter(s => s < 0).length

    if (posCount === 0 || negCount === 0) {
      pushVert(verts[0], uvs ? uvs[0] : null)
      pushVert(verts[1], uvs ? uvs[1] : null)
      pushVert(verts[2], uvs ? uvs[2] : null)
      continue
    }

    const negVerts: number[][] = []
    const posVerts: number[][] = []
    const negUvs: number[][] = []
    const posUvs: number[][] = []

    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3
      const vi = verts[i]
      const vj = verts[j]
      const ui = uvs ? uvs[i] : null
      const uj = uvs ? uvs[j] : null

      if (side[i] <= 0) {
        negVerts.push(vi)
        if (ui) negUvs.push(ui)
      }
      if (side[i] >= 0) {
        posVerts.push(vi)
        if (ui) posUvs.push(ui)
      }

      if ((side[i] < 0 && side[j] > 0) || (side[i] > 0 && side[j] < 0)) {
        const alpha = (splitVal - vi[axisIdx]) / (vj[axisIdx] - vi[axisIdx])
        const midV = [
          vi[0] + (vj[0] - vi[0]) * alpha,
          vi[1] + (vj[1] - vi[1]) * alpha,
          vi[2] + (vj[2] - vi[2]) * alpha,
        ]
        midV[axisIdx] = splitVal
        negVerts.push(midV)
        posVerts.push(midV)
        if (ui && uj) {
          const midU = [ui[0] + (uj[0] - ui[0]) * alpha, ui[1] + (uj[1] - ui[1]) * alpha]
          negUvs.push(midU)
          posUvs.push(midU)
        }
      }
    }

    const emitFan = (poly: number[][], polyUv: number[][]) => {
      for (let k = 1; k < poly.length - 1; k++) {
        pushVert(poly[0], uvArr ? polyUv[0] : null)
        pushVert(poly[k], uvArr ? polyUv[k] : null)
        pushVert(poly[k + 1], uvArr ? polyUv[k + 1] : null)
      }
    }

    if (negVerts.length >= 3) emitFan(negVerts, negUvs)
    if (posVerts.length >= 3) emitFan(posVerts, posUvs)
  }

  return { pos: nextPos, uv: nextUv }
}

function sliceGeometryAlongAxis(
  geom: THREE.BufferGeometry,
  axisIdx: 0 | 1,
  minCoord: number,
  maxCoord: number,
  segments: number
): THREE.BufferGeometry {
  const nonIndexed = geom.index ? geom.toNonIndexed() : geom.clone()
  let posArr = Array.from(nonIndexed.attributes.position.array as Float32Array)
  const uvAttr = nonIndexed.attributes.uv
  let uvArr: number[] | null = uvAttr ? Array.from(uvAttr.array as Float32Array) : null

  const span = maxCoord - minCoord
  if (span > 1e-5 && segments > 1) {
    for (let s = 1; s < segments; s++) {
      const splitVal = minCoord + (s / segments) * span
      const sliced = sliceTrianglesByPlane(posArr, uvArr, axisIdx, splitVal)
      posArr = sliced.pos
      uvArr = sliced.uv
    }
  }

  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3))
  if (uvArr) out.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2))
  nonIndexed.dispose()
  return out
}

/**
 * Extrudes a 2D THREE.Shape (preserving holes) and bends it smoothly around a cylindrical arc.
 * Base sheet lies in XY (extruded along Z = thickness), centered before bending.
 */
export function createBentSheetGeometry(
  tracker: ResourceTracker,
  shape2D: THREE.Shape,
  options: BentSheetOptions
): THREE.BufferGeometry {
  const bevel = Math.min(options.bevel ?? options.thickness * 0.2, options.thickness * 0.42)
  const coreDepth = Math.max(1e-4, options.thickness - bevel * 2)
  const raw = new THREE.ExtrudeGeometry(shape2D, {
    depth: coreDepth,
    bevelEnabled: bevel > 1e-5,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    curveSegments: options.curveSegments ?? 16,
  })
  raw.translate(0, 0, -coreDepth / 2)
  raw.computeBoundingBox()
  const bb = raw.boundingBox!
  const alongX = (options.bendAxis ?? 'x') === 'x'
  const minCoord = alongX ? bb.min.x : bb.min.y
  const maxCoord = alongX ? bb.max.x : bb.max.y
  const axisSpan = Math.max(1e-3, maxCoord - minCoord)

  const segments = Math.max(12, options.segments ?? 28)
  const subdiv = sliceGeometryAlongAxis(raw, alongX ? 0 : 1, minCoord, maxCoord, segments)
  raw.dispose()

  const angle = options.bendAngleRad
  if (Math.abs(angle) > 1e-4) {
    const radius = axisSpan / angle
    const pos = subdiv.attributes.position

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const y = pos.getY(i)
      const z = pos.getZ(i)
      if (alongX) {
        const theta = x / radius
        const r = radius - z
        pos.setXYZ(i, Math.sin(theta) * r, y, radius - Math.cos(theta) * r)
      } else {
        const theta = y / radius
        const r = radius - z
        pos.setXYZ(i, x, Math.sin(theta) * r, radius - Math.cos(theta) * r)
      }
    }
    pos.needsUpdate = true
  }

  const welded = mergeVertices(subdiv, 1e-5)
  subdiv.dispose()
  welded.computeVertexNormals()
  welded.normalizeNormals()
  return tracker.g(welded)
}

export interface VariableTubeOptions {
  tubularSegments?: number
  radialSegments?: number
  closed?: boolean
  capped?: boolean
}

/**
 * Sweeps a circular or elliptical [rx, ry] profile along a 3D spline using
 * rotation-minimizing (Bishop) parallel-transport frames (zero Frenet 180° flips).
 */
export function createVariableTubeGeometry(
  tracker: ResourceTracker,
  pointsOrCurve: Array<[number, number, number]> | THREE.Curve<THREE.Vector3>,
  radiusAtT: number | [number, number] | ((t: number) => number | [number, number]),
  options: VariableTubeOptions = {}
): THREE.BufferGeometry {
  const closed = options.closed ?? false
  const curve = Array.isArray(pointsOrCurve)
    ? new THREE.CatmullRomCurve3(
        pointsOrCurve.map(p => new THREE.Vector3(p[0], p[1], p[2])),
        closed,
        'centripetal'
      )
    : pointsOrCurve

  const tubularSegments = Math.max(8, options.tubularSegments ?? 48)
  const radialSegments = Math.max(8, options.radialSegments ?? 32)
  const capped = !closed && options.capped !== false

  const centers: THREE.Vector3[] = []
  const tangents: THREE.Vector3[] = []
  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments
    centers.push(curve.getPointAt(t))
    tangents.push(curve.getTangentAt(t).normalize())
  }

  // Rotation-minimizing Bishop frames
  const normals: THREE.Vector3[] = []
  const binormals: THREE.Vector3[] = []

  const t0 = tangents[0]
  const ref =
    Math.abs(t0.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)
  const n0 = new THREE.Vector3().crossVectors(t0, ref).normalize()
  const b0 = new THREE.Vector3().crossVectors(t0, n0).normalize()
  normals.push(n0)
  binormals.push(b0)

  const rotQuat = new THREE.Quaternion()
  for (let i = 1; i <= tubularSegments; i++) {
    rotQuat.setFromUnitVectors(tangents[i - 1], tangents[i])
    const ni = normals[i - 1].clone().applyQuaternion(rotQuat)
    ni.addScaledVector(tangents[i], -ni.dot(tangents[i])).normalize()
    const bi = new THREE.Vector3().crossVectors(tangents[i], ni).normalize()
    normals.push(ni)
    binormals.push(bi)
  }

  // Distribute residual twist smoothly if closed
  if (closed) {
    const angleDiff = Math.acos(THREE.MathUtils.clamp(normals[0].dot(normals[tubularSegments]), -1, 1))
    const sign =
      new THREE.Vector3().crossVectors(normals[0], normals[tubularSegments]).dot(tangents[0]) >= 0
        ? -1
        : 1
    for (let i = 1; i <= tubularSegments; i++) {
      const twist = (sign * angleDiff * i) / tubularSegments
      rotQuat.setFromAxisAngle(tangents[i], twist)
      normals[i].applyQuaternion(rotQuat).normalize()
      binormals[i].crossVectors(tangents[i], normals[i]).normalize()
    }
  }

  const cols = radialSegments + 1
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const vPos = new THREE.Vector3()

  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments
    const rVal = typeof radiusAtT === 'function' ? radiusAtT(t) : radiusAtT
    const [rx, ry] = Array.isArray(rVal) ? rVal : [rVal, rVal]

    for (let j = 0; j <= radialSegments; j++) {
      const phi = (j / radialSegments) * Math.PI * 2
      const cp = Math.cos(phi)
      const sp = Math.sin(phi)
      vPos
        .copy(centers[i])
        .addScaledVector(normals[i], cp * rx)
        .addScaledVector(binormals[i], sp * ry)
      positions.push(vPos.x, vPos.y, vPos.z)
      uvs.push(j / radialSegments, t)
    }
  }

  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * cols + j
      const b = (i + 1) * cols + j
      const c = (i + 1) * cols + (j + 1)
      const d = i * cols + (j + 1)
      indices.push(a, d, b, b, d, c)
    }
  }

  if (capped) {
    const addEndCap = (ringIdx: number, flip: boolean) => {
      const t = ringIdx / tubularSegments
      const rVal = typeof radiusAtT === 'function' ? radiusAtT(t) : radiusAtT
      const [rx, ry] = Array.isArray(rVal) ? rVal : [rVal, rVal]
      if (rx <= 1e-6 && ry <= 1e-6) return

      const cIdx = positions.length / 3
      const center = centers[ringIdx]
      positions.push(center.x, center.y, center.z)
      uvs.push(0.5, 0.5)

      const ringStart = positions.length / 3
      for (let j = 0; j < radialSegments; j++) {
        const phi = (j / radialSegments) * Math.PI * 2
        vPos
          .copy(center)
          .addScaledVector(normals[ringIdx], Math.cos(phi) * rx)
          .addScaledVector(binormals[ringIdx], Math.sin(phi) * ry)
        positions.push(vPos.x, vPos.y, vPos.z)
        uvs.push(0.5 + 0.5 * Math.cos(phi), 0.5 + 0.5 * Math.sin(phi))
      }

      for (let j = 0; j < radialSegments; j++) {
        const curr = ringStart + j
        const next = ringStart + ((j + 1) % radialSegments)
        if (flip) {
          indices.push(cIdx, curr, next)
        } else {
          indices.push(cIdx, next, curr)
        }
      }
    }

    addEndCap(0, true)
    addEndCap(tubularSegments, false)
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geom.setIndex(indices)
  geom.computeVertexNormals()
  geom.normalizeNormals()
  return tracker.g(geom)
}

/**
 * Convenience mesh builder for smooth constant-radius 3D tubes using Bishop frames.
 */
export function createTubeMesh(
  tracker: ResourceTracker,
  points: Array<[number, number, number]>,
  radius: number,
  material: THREE.Material,
  radialSegments = 28
): THREE.Mesh {
  const geom = createVariableTubeGeometry(tracker, points, radius, {
    radialSegments,
    tubularSegments: Math.max(16, points.length * 10),
  })
  return new THREE.Mesh(geom, material)
}

export interface HollowLatheOptions {
  floorThickness?: number
  innerBoreRadius?: number
  radialSegments?: number
  phiStart?: number
  phiLength?: number
}

/**
 * Builds a closed manifold hollow vessel, cup, carafe, or lens barrel without boolean CSG.
 * `outerWallPoints2D` lists `[radius, y]` from bottom to top lip.
 */
export function createHollowLatheGeometry(
  tracker: ResourceTracker,
  outerWallPoints2D: Array<[number, number]>,
  wallThickness: number,
  options: HollowLatheOptions = {}
): THREE.BufferGeometry {
  if (outerWallPoints2D.length < 2) {
    throw new Error('createHollowLatheGeometry requires at least 2 [radius, y] points.')
  }

  const radialSegments = Math.max(12, options.radialSegments ?? 36)
  const floorThickness = options.floorThickness ?? wallThickness
  const boreR = Math.max(0, options.innerBoreRadius ?? 0)
  const yBase = outerWallPoints2D[0][1]

  const pts: THREE.Vector2[] = []
  pts.push(new THREE.Vector2(boreR, yBase))
  for (const [r, y] of outerWallPoints2D) {
    pts.push(new THREE.Vector2(Math.max(boreR + wallThickness, r), y))
  }

  // Step across lip with slight bevel and descend inner wall
  const [topR, topY] = outerWallPoints2D[outerWallPoints2D.length - 1]
  const innerTopR = Math.max(boreR + 1e-4, topR - wallThickness)
  pts.push(new THREE.Vector2((topR + innerTopR) * 0.5, topY + wallThickness * 0.18))
  pts.push(new THREE.Vector2(innerTopR, topY))

  for (let i = outerWallPoints2D.length - 2; i >= 1; i--) {
    const [r, y] = outerWallPoints2D[i]
    if (y > yBase + floorThickness) {
      pts.push(new THREE.Vector2(Math.max(boreR + 1e-4, r - wallThickness), y))
    }
  }

  const firstOuterR = Math.max(boreR + wallThickness, outerWallPoints2D[0][0])
  pts.push(new THREE.Vector2(Math.max(boreR + 1e-4, firstOuterR - wallThickness), yBase + floorThickness))
  pts.push(new THREE.Vector2(boreR, yBase + floorThickness))
  if (boreR > 0) {
    pts.push(new THREE.Vector2(boreR, yBase))
  }

  const geom = new THREE.LatheGeometry(
    pts,
    radialSegments,
    options.phiStart ?? 0,
    options.phiLength ?? Math.PI * 2
  )
  geom.computeVertexNormals()
  return tracker.g(geom)
}

export interface HelicalSpringOptions {
  meanRadius: number
  wireRadius: number
  coils: number
  length: number
  radialSegments?: number
}

/**
 * Generates a coiled helical wire spring centered around the Y axis from y = 0 to y = length.
 */
export function createHelicalSpringGeometry(
  tracker: ResourceTracker,
  options: HelicalSpringOptions
): THREE.BufferGeometry {
  const steps = Math.max(32, Math.round(options.coils * 20))
  const pts: Array<[number, number, number]> = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const theta = t * options.coils * Math.PI * 2
    pts.push([
      Math.cos(theta) * options.meanRadius,
      t * options.length,
      Math.sin(theta) * options.meanRadius,
    ])
  }
  return createVariableTubeGeometry(tracker, pts, options.wireRadius, {
    tubularSegments: steps,
    radialSegments: options.radialSegments ?? 20,
    capped: true,
  })
}

function mergeClonedTransforms(
  tracker: ResourceTracker,
  prototype: THREE.BufferGeometry,
  matrices: THREE.Matrix4[]
): THREE.BufferGeometry {
  const clones = matrices.map(m => {
    const c = prototype.clone()
    c.applyMatrix4(m)
    return c
  })
  const merged = mergeGeometries(clones, false)
  clones.forEach(c => c.dispose())
  if (!merged) {
    throw new Error('Failed to merge array geometries — check attribute parity.')
  }
  return tracker.g(merged)
}

/**
 * Duplicates `prototype` along a linear step vector and merges into one core glTF-compatible BufferGeometry.
 */
export function createLinearArray(
  tracker: ResourceTracker,
  prototype: THREE.BufferGeometry,
  count: number,
  stepOffset: [number, number, number],
  centered = true
): THREE.BufferGeometry {
  const n = Math.max(1, Math.floor(count))
  const matrices: THREE.Matrix4[] = []
  const startFactor = centered ? -(n - 1) / 2 : 0
  for (let i = 0; i < n; i++) {
    const k = startFactor + i
    matrices.push(
      new THREE.Matrix4().makeTranslation(stepOffset[0] * k, stepOffset[1] * k, stepOffset[2] * k)
    )
  }
  return mergeClonedTransforms(tracker, prototype, matrices)
}

/**
 * Duplicates `prototype` radially around the Y axis at `radius` and merges into one BufferGeometry.
 */
export function createRadialArray(
  tracker: ResourceTracker,
  prototype: THREE.BufferGeometry,
  count: number,
  radius: number,
  startAngleRad = 0
): THREE.BufferGeometry {
  const n = Math.max(1, Math.floor(count))
  const matrices: THREE.Matrix4[] = []
  for (let i = 0; i < n; i++) {
    const theta = startAngleRad + (i / n) * Math.PI * 2
    const rot = new THREE.Matrix4().makeRotationY(-theta)
    const trans = new THREE.Matrix4().makeTranslation(
      Math.cos(theta) * radius,
      0,
      Math.sin(theta) * radius
    )
    matrices.push(trans.multiply(rot))
  }
  return mergeClonedTransforms(tracker, prototype, matrices)
}

/**
 * Duplicates `prototype` on an XZ grid (`cols` along X, `rows` along Z) and merges into one BufferGeometry.
 */
export function createGridArray(
  tracker: ResourceTracker,
  prototype: THREE.BufferGeometry,
  cols: number,
  rows: number,
  pitchX: number,
  pitchZ: number,
  filterFn?: (col: number, row: number) => boolean
): THREE.BufferGeometry {
  const matrices: THREE.Matrix4[] = []
  const x0 = -((cols - 1) * pitchX) / 2
  const z0 = -((rows - 1) * pitchZ) / 2

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (filterFn && !filterFn(c, r)) continue
      matrices.push(new THREE.Matrix4().makeTranslation(x0 + c * pitchX, 0, z0 + r * pitchZ))
    }
  }
  if (matrices.length === 0) {
    return tracker.g(new THREE.BufferGeometry())
  }
  return mergeClonedTransforms(tracker, prototype, matrices)
}
