import * as THREE from 'three'
import { createRoundedExtrudeBox } from './geometry.ts'
import type { ResourceTracker } from './types.ts'

export interface ActuatorInvariantRecord {
  label?: string
  span: number
  sleeveLen: number
  rodLen: number
  hubClearance?: number
  minHubRadius?: number
}

export interface ClevisInvariantRecord {
  label?: string
  standoff: number
  minStandoff: number
}

export interface HydraulicStrutOptions {
  label?: string
  hubCenter?: THREE.Vector3
  minHubRadius?: number
}

export interface ClevisPedestalOptions {
  label?: string
  /** Half-thickness (meters) of the parent beam along the clevis standoff direction; enforces surface-proud clevises */
  parentHalfHeight?: number
}

/**
 * Computes shortest Euclidean distance from point `p` to closed line segment `[a, b]`.
 */
export function pointToSegmentDistance(
  p: THREE.Vector3,
  a: THREE.Vector3,
  b: THREE.Vector3
): number {
  const ab = new THREE.Vector3().subVectors(b, a)
  const abLenSq = ab.lengthSq()
  if (abLenSq < 1e-12) return p.distanceTo(a)
  const ap = new THREE.Vector3().subVectors(p, a)
  const t = THREE.MathUtils.clamp(ap.dot(ab) / abLenSq, 0, 1)
  return p.distanceTo(a.clone().addScaledVector(ab, t))
}

/**
 * Builds a clean, seam-free two-tier cylindrical sleeve/socket using high-segment smooth cylinders.
 */
export function addMachinedSocketSleeve(
  parent: THREE.Group,
  tracker: ResourceTracker,
  origin: THREE.Vector3,
  axisDir: THREE.Vector3,
  outerRadius: number,
  length: number,
  sleeveMat: THREE.Material,
  trimMat: THREE.Material,
  radialSegments = 48
): void {
  const dir = axisDir.clone().normalize()
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)

  const bodyGeom = tracker.g(new THREE.CylinderGeometry(outerRadius, outerRadius, length, radialSegments))
  const body = new THREE.Mesh(bodyGeom, sleeveMat)
  body.quaternion.copy(quat)
  body.position.copy(origin).addScaledVector(dir, length * 0.5)
  parent.add(body)

  const rimGeom = tracker.g(
    new THREE.CylinderGeometry(outerRadius * 1.05, outerRadius * 1.05, Math.max(0.004, length * 0.14), radialSegments)
  )
  const rim = new THREE.Mesh(rimGeom, trimMat)
  rim.quaternion.copy(quat)
  rim.position.copy(origin).addScaledVector(dir, length - length * 0.07)
  parent.add(rim)
}

/**
 * Builds a telescoping hydraulic piston actuator spanning strictly between two surface-proud
 * clevis eye bosses (`a` -> `b`) and records stroke + hub-clearance invariants on `parent.userData.actuatorChecks`.
 */
export function addCenteredHydraulicStrut(
  parent: THREE.Group,
  tracker: ResourceTracker,
  a: THREE.Vector3,
  b: THREE.Vector3,
  bodyRadius: number,
  clevisSpanAxis: 'x' | 'z',
  sleeveMat: THREE.Material,
  rodMat: THREE.Material,
  pinMat: THREE.Material,
  fixedSleeveLen?: number,
  fixedRodLen?: number,
  options?: HydraulicStrutOptions
): void {
  const span = a.distanceTo(b)
  if (span < 1e-4) return
  const dir = new THREE.Vector3().subVectors(b, a).normalize()
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)

  // Real rigid telescoping damper: barrel & rod keep fixed length without stretching geometry
  const rawSleeveLen = fixedSleeveLen ?? span * 0.54
  const rawRodLen = fixedRodLen ?? span * 0.55
  const sleeveLen = Math.min(span * 0.92, rawSleeveLen)
  const sleeveGeom = tracker.g(new THREE.CylinderGeometry(bodyRadius, bodyRadius, sleeveLen, 32))
  const sleeveMesh = new THREE.Mesh(sleeveGeom, sleeveMat)
  sleeveMesh.quaternion.copy(quat)
  sleeveMesh.position.copy(a).addScaledVector(dir, sleeveLen * 0.5)
  parent.add(sleeveMesh)

  const rodLen = Math.min(span * 0.94, rawRodLen)
  const rodGeom = tracker.g(new THREE.CylinderGeometry(bodyRadius * 0.54, bodyRadius * 0.54, rodLen, 28))
  const rodMesh = new THREE.Mesh(rodGeom, rodMat)
  rodMesh.quaternion.copy(quat)
  rodMesh.position.copy(b).addScaledVector(dir, -rodLen * 0.5)
  parent.add(rodMesh)

  const lugSpan = bodyRadius * 2.15
  const eyeOuterR = bodyRadius * 1.3
  const eyeBossGeom = tracker.g(new THREE.CylinderGeometry(eyeOuterR, eyeOuterR, lugSpan, 28))
  if (clevisSpanAxis === 'x') eyeBossGeom.rotateZ(Math.PI / 2)
  else eyeBossGeom.rotateX(Math.PI / 2)

  const pinLen = lugSpan * 1.18
  const pinGeom = tracker.g(new THREE.CylinderGeometry(bodyRadius * 0.65, bodyRadius * 0.65, pinLen, 24))
  if (clevisSpanAxis === 'x') pinGeom.rotateZ(Math.PI / 2)
  else pinGeom.rotateX(Math.PI / 2)

  for (const pt of [a, b]) {
    const eyeBoss = new THREE.Mesh(eyeBossGeom, sleeveMat)
    eyeBoss.position.copy(pt)
    parent.add(eyeBoss)

    const pin = new THREE.Mesh(pinGeom, pinMat)
    pin.position.copy(pt)
    parent.add(pin)
  }

  const record: ActuatorInvariantRecord = {
    label: options?.label,
    span,
    sleeveLen: rawSleeveLen,
    rodLen: rawRodLen,
    hubClearance: options?.hubCenter ? pointToSegmentDistance(options.hubCenter, a, b) : undefined,
    minHubRadius: options?.minHubRadius,
  }
  const existing = (parent.userData.actuatorChecks as ActuatorInvariantRecord[] | undefined) ?? []
  existing.push(record)
  parent.userData.actuatorChecks = existing
}

/**
 * Adds a slim structural mounting pedestal from a beam centerline up into a clevis eye collar,
 * trimmed cleanly short of the pin so the circular eye boss remains proud and visible.
 */
export function addClevisPedestal(
  parent: THREE.Group,
  tracker: ResourceTracker,
  basePt: THREE.Vector3,
  clevisPt: THREE.Vector3,
  clevisSpanAxis: 'x' | 'z',
  bodyRadius: number,
  mat: THREE.Material,
  options?: ClevisPedestalOptions
): void {
  const len = basePt.distanceTo(clevisPt)
  if (len < 1e-4) return
  const trimT = Math.max(0.45, 1 - (bodyRadius * 0.55) / len)
  const stopPt = basePt.clone().lerp(clevisPt, trimT)
  const w = clevisSpanAxis === 'x' ? bodyRadius * 1.85 : bodyRadius * 1.75
  const d = clevisSpanAxis === 'x' ? bodyRadius * 1.75 : bodyRadius * 1.85
  addCleanArmorLink(parent, tracker, basePt, stopPt, w, d, mat, 0, Math.min(0.0018, bodyRadius * 0.4))

  if (options?.parentHalfHeight !== undefined) {
    const rec: ClevisInvariantRecord = {
      label: options.label,
      standoff: len,
      minStandoff: options.parentHalfHeight + bodyRadius * 1.15,
    }
    const existing = (parent.userData.clevisChecks as ClevisInvariantRecord[] | undefined) ?? []
    existing.push(rec)
    parent.userData.clevisChecks = existing
  }
}

/**
 * Helper for bilaterally mirrored (`±X`) faceted armor shells (pauldrons, cheek cowls, grippers)
 * that automatically flips `x * side` and reverses triangle winding when `side === -1` so normals never invert.
 */
export function createMirroredTriangleCollector(
  tracker: ResourceTracker,
  side: -1 | 1,
  uvScale = 10
): {
  pushTri: (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => void
  pushQuad: (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number]
  ) => void
  build: () => THREE.BufferGeometry
} {
  const verts: number[] = []
  const uvs: number[] = []
  const pushTri = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
    const pts = side === 1 ? [a, b, c] : [a, c, b]
    for (const p of pts) {
      verts.push(p[0] * side, p[1], p[2])
      uvs.push(p[2] * uvScale + 0.5, p[1] * uvScale + 0.5)
    }
  }
  const pushQuad = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number]
  ) => {
    pushTri(a, b, c)
    pushTri(a, c, d)
  }
  const build = () => {
    const geom = new THREE.BufferGeometry()
    geom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geom.computeVertexNormals()
    return tracker.g(geom)
  }
  return { pushTri, pushQuad, build }
}

/**
 * Connects two joints with a trimmed beveled armor link stopped inside the joint clevis
 * so chamfered end caps never notch or protrude through rotary joint hubs.
 */
export function addCleanArmorLink(
  parent: THREE.Group,
  tracker: ResourceTracker,
  pA: THREE.Vector3,
  pB: THREE.Vector3,
  wX: number,
  dZ: number,
  mat: THREE.Material,
  trimEnds = 0.004,
  bevelR = 0.0025
): void {
  const fullDist = pA.distanceTo(pB)
  const netDist = Math.max(0.004, fullDist - trimEnds * 2)
  const dir = new THREE.Vector3().subVectors(pB, pA).normalize()
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)
  const box = createRoundedExtrudeBox(tracker, wX, netDist, dZ, bevelR, 2, 10)
  const mesh = new THREE.Mesh(box, mat)
  mesh.quaternion.copy(quat)
  mesh.position.copy(pA).addScaledVector(dir, fullDist * 0.5)
  parent.add(mesh)
}
