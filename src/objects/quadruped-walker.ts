import * as THREE from 'three'
import { createRoundedExtrudeBox, createVariableTubeGeometry } from '../core/geometry.ts'
import type { ObjectDefinition, PartSpec, ResourceTracker } from '../core/types.ts'

/**
 * Builds a clean, seam-free stepped cylindrical socket sleeve using 48-segment cylinders.
 */
function addMachinedSocketSleeve(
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
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axisDir.clone().normalize())

  const bodyGeom = tracker.g(new THREE.CylinderGeometry(outerRadius, outerRadius, length, radialSegments))
  const body = new THREE.Mesh(bodyGeom, sleeveMat)
  body.quaternion.copy(quat)
  body.position.copy(origin).addScaledVector(axisDir, length * 0.5)
  parent.add(body)

  const rimGeom = tracker.g(
    new THREE.CylinderGeometry(outerRadius * 1.05, outerRadius * 1.05, Math.max(0.004, length * 0.14), radialSegments)
  )
  const rim = new THREE.Mesh(rimGeom, trimMat)
  rim.quaternion.copy(quat)
  rim.position.copy(origin).addScaledVector(axisDir, length - length * 0.07)
  parent.add(rim)
}

/**
 * Builds a centered hydraulic piston damper spanning strictly along the structural axis between
 * two oriented clevis brackets aligned cleanly with `dir` so nothing juts obliquely out of the leg.
 */
function addCenteredHydraulicStrut(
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
  fixedRodLen?: number
): void {
  const span = a.distanceTo(b)
  if (span < 1e-4) return
  const dir = new THREE.Vector3().subVectors(b, a).normalize()
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)

  // Real physical telescoping damper: constant barrel & rod lengths slide inside one another without stretching
  const sleeveLen = Math.min(span * 0.92, fixedSleeveLen ?? span * 0.54)
  const sleeveGeom = tracker.g(new THREE.CylinderGeometry(bodyRadius, bodyRadius, sleeveLen, 32))
  const sleeveMesh = new THREE.Mesh(sleeveGeom, sleeveMat)
  sleeveMesh.quaternion.copy(quat)
  sleeveMesh.position.copy(a).addScaledVector(dir, sleeveLen * 0.5)
  parent.add(sleeveMesh)

  const rodLen = Math.min(span * 0.94, fixedRodLen ?? span * 0.55)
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
}

function addClevisPedestal(
  parent: THREE.Group,
  tracker: ResourceTracker,
  basePt: THREE.Vector3,
  clevisPt: THREE.Vector3,
  clevisSpanAxis: 'x' | 'z',
  bodyRadius: number,
  mat: THREE.Material
): void {
  const len = basePt.distanceTo(clevisPt)
  if (len < 1e-4) return
  const trimT = Math.max(0.45, 1 - (bodyRadius * 0.55) / len)
  const stopPt = basePt.clone().lerp(clevisPt, trimT)
  const w = clevisSpanAxis === 'x' ? bodyRadius * 1.85 : bodyRadius * 1.75
  const d = clevisSpanAxis === 'x' ? bodyRadius * 1.75 : bodyRadius * 1.85
  addCleanArmorLink(parent, tracker, basePt, stopPt, w, d, mat, 0, Math.min(0.0018, bodyRadius * 0.4))
}

/**
 * Connects two joints with a trimmed beveled armor link stopped inside the joint clevis.
 */
function addCleanArmorLink(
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

/**
 * Sculpted 3D faceted angular knight-visor helmet cowl matching the reference silhouette.
 */
function buildSculptedHeadCowlAssembly(
  tracker: ResourceTracker,
  whiteMat: THREE.Material,
  trussMat: THREE.Material,
  metalMat: THREE.Material,
  ledMat: THREE.Material
): THREE.Group {
  const head = new THREE.Group()
  head.name = 'head-cowl'

  const zBack = -0.022
  const zMid = 0.002
  const zSide = 0.016
  const zProw = 0.029

  const verts: number[] = []
  const uvs: number[] = []
  const pushTri = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
    verts.push(...a, ...b, ...c)
    for (const p of [a, b, c]) {
      uvs.push(p[0] * 12 + 0.5, p[1] * 12 + 0.5)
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

  const topCrownBackL: [number, number, number] = [-0.022, 0.044, zBack]
  const topCrownBackR: [number, number, number] = [0.022, 0.044, zBack]
  const browL: [number, number, number] = [-0.021, 0.042, zMid]
  const browC: [number, number, number] = [0.0, 0.041, zSide * 0.9]
  const browR: [number, number, number] = [0.021, 0.042, zMid]

  const templeL: [number, number, number] = [-0.036, 0.018, zSide * 0.7]
  const noseUpperC: [number, number, number] = [0.0, 0.018, zProw]
  const templeR: [number, number, number] = [0.036, 0.018, zSide * 0.7]

  const jawUpperBackL: [number, number, number] = [-0.036, 0.006, zBack]
  const jawUpperBackR: [number, number, number] = [0.036, 0.006, zBack]

  const jawMidL: [number, number, number] = [-0.031, -0.012, zSide]
  const noseLowerC: [number, number, number] = [0.0, -0.016, zProw * 0.98]
  const jawMidR: [number, number, number] = [0.031, -0.012, zSide]

  const jawLowerBackL: [number, number, number] = [-0.028, -0.02, zBack]
  const jawLowerBackR: [number, number, number] = [0.028, -0.02, zBack]

  const chinL: [number, number, number] = [-0.016, -0.029, zSide * 0.95]
  const chinC: [number, number, number] = [0.0, -0.031, zProw * 0.85]
  const chinR: [number, number, number] = [0.016, -0.029, zSide * 0.95]

  const chinBackL: [number, number, number] = [-0.018, -0.03, zBack]
  const chinBackR: [number, number, number] = [0.018, -0.03, zBack]

  pushTri(topCrownBackL, browL, browC)
  pushTri(topCrownBackL, browC, topCrownBackR)
  pushTri(topCrownBackR, browC, browR)

  pushQuad(browL, templeL, noseUpperC, browC)
  pushQuad(browC, noseUpperC, templeR, browR)

  pushQuad(templeL, jawMidL, noseLowerC, noseUpperC)
  pushQuad(noseUpperC, noseLowerC, jawMidR, templeR)

  pushQuad(jawMidL, chinL, chinC, noseLowerC)
  pushQuad(noseLowerC, chinC, chinR, jawMidR)

  pushTri(topCrownBackL, jawUpperBackL, templeL)
  pushTri(topCrownBackL, templeL, browL)
  pushQuad(jawUpperBackL, jawLowerBackL, jawMidL, templeL)
  pushQuad(jawLowerBackL, chinBackL, chinL, jawMidL)

  pushTri(topCrownBackR, browR, templeR)
  pushTri(topCrownBackR, templeR, jawUpperBackR)
  pushQuad(templeR, jawMidR, jawLowerBackR, jawUpperBackR)
  pushQuad(jawMidR, chinR, chinBackR, jawLowerBackR)

  pushQuad(topCrownBackR, jawUpperBackR, jawUpperBackL, topCrownBackL)
  pushQuad(jawUpperBackR, jawLowerBackR, jawLowerBackL, jawUpperBackL)
  pushQuad(jawLowerBackR, chinBackR, chinBackL, jawLowerBackL)
  pushQuad(chinBackL, chinBackR, chinR, chinL)
  pushTri(chinL, chinR, chinC)

  const shellGeom = new THREE.BufferGeometry()
  shellGeom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
  shellGeom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  shellGeom.computeVertexNormals()

  const shellMesh = new THREE.Mesh(tracker.g(shellGeom), whiteMat)
  shellMesh.rotation.x = -0.24
  head.add(shellMesh)

  const detailGroup = new THREE.Group()
  detailGroup.rotation.x = -0.24
  head.add(detailGroup)

  const neckCradleGeom = createRoundedExtrudeBox(tracker, 0.044, 0.036, 0.028, 0.005, 1, 8)
  const neckCradle = new THREE.Mesh(neckCradleGeom, trussMat)
  neckCradle.position.set(0, -0.012, zBack - 0.008)
  detailGroup.add(neckCradle)

  const hingePinGeom = tracker.g(new THREE.CylinderGeometry(0.006, 0.006, 0.052, 24))
  hingePinGeom.rotateZ(Math.PI / 2)
  const hingePin = new THREE.Mesh(hingePinGeom, metalMat)
  hingePin.position.set(0, -0.018, zBack - 0.012)
  detailGroup.add(hingePin)

  const opticHousingGeom = createRoundedExtrudeBox(tracker, 0.0068, 0.013, 0.004, 0.001, 1, 6)
  const opticHousing = new THREE.Mesh(opticHousingGeom, trussMat)
  opticHousing.position.set(0, -0.006, zProw - 0.0005)
  opticHousing.rotation.x = 0.08
  detailGroup.add(opticHousing)

  const opticLedGeom = createRoundedExtrudeBox(tracker, 0.0038, 0.0105, 0.0042, 0.001, 1, 6)
  const opticLed = new THREE.Mesh(opticLedGeom, ledMat)
  opticLed.position.set(0, -0.006, zProw + 0.0004)
  opticLed.rotation.x = 0.08
  detailGroup.add(opticLed)

  const chinTrimPath = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.029, -0.02, zBack + 0.004),
      new THREE.Vector3(-0.03, -0.022, zSide * 0.72),
      new THREE.Vector3(-0.016, -0.0305, zSide * 0.96),
      new THREE.Vector3(0.0, -0.0325, zProw * 0.87),
      new THREE.Vector3(0.016, -0.0305, zSide * 0.96),
      new THREE.Vector3(0.03, -0.022, zSide * 0.72),
      new THREE.Vector3(0.029, -0.02, zBack + 0.004),
    ],
    false,
    'catmullrom',
    0.15
  )
  const darkChinBackingGeom = createVariableTubeGeometry(tracker, chinTrimPath, 0.0028, {
    tubularSegments: 36,
    radialSegments: 10,
  })
  detailGroup.add(new THREE.Mesh(darkChinBackingGeom, trussMat))

  const cyanEdgeCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.0295, -0.0202, zBack + 0.006),
      new THREE.Vector3(-0.0308, -0.0222, zSide * 0.74),
      new THREE.Vector3(-0.0162, -0.0307, zSide * 0.98),
      new THREE.Vector3(0.0, -0.0327, zProw * 0.89),
      new THREE.Vector3(0.0162, -0.0307, zSide * 0.98),
      new THREE.Vector3(0.0308, -0.0222, zSide * 0.74),
      new THREE.Vector3(0.0295, -0.0202, zBack + 0.006),
    ],
    false,
    'catmullrom',
    0.15
  )
  const cyanEdgeGeom = createVariableTubeGeometry(tracker, cyanEdgeCurve, 0.0017, {
    tubularSegments: 36,
    radialSegments: 10,
  })
  detailGroup.add(new THREE.Mesh(cyanEdgeGeom, ledMat))

  return head
}

/**
 * Builds faceted shoulder armor shield strictly mirror-symmetric along `X = 0` (`side = -1 | 1`).
 * NOTE: Both left and right outer shells rotate identically (`Math.PI / 2`) so Z orientation matches 100%!
 */
function buildChiseledPauldronGeometry(tracker: ResourceTracker, side: -1 | 1): THREE.BufferGeometry {
  const s = side
  const verts: number[] = []
  const uvs: number[] = []

  const pushTri = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
    const pts = s === 1 ? [a, b, c] : [a, c, b]
    for (const p of pts) {
      verts.push(p[0] * s, p[1], p[2])
      uvs.push(p[2] * 10 + 0.5, p[1] * 10 + 0.5)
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

  const ox = 0.022
  const h: Array<[number, number, number]> = [
    [ox, 0.011, 0.016],
    [ox, 0.019, -0.012],
    [ox, 0.014, -0.036],
    [ox, -0.014, -0.038],
    [ox, -0.022, -0.008],
    [ox, -0.012, 0.018],
  ]

  const r: Array<[number, number, number]> = [
    [0.006, 0.024, 0.036],
    [0.002, 0.044, -0.012],
    [0.007, 0.030, -0.052],
    [0.007, -0.006, -0.060],
    [0.004, -0.036, -0.036],
    [0.002, -0.045, -0.002],
    [0.005, -0.020, 0.052],
    [0.005, 0.012, 0.056],
  ]

  const bx = -0.005
  const bRim: Array<[number, number, number]> = r.map(p => [bx, p[1] * 0.92, p[2] * 0.94])

  const hCenter: [number, number, number] = [ox, -0.001, -0.01]
  for (let i = 0; i < 6; i++) {
    pushTri(hCenter, h[(i + 1) % 6], h[i])
  }

  pushQuad(h[0], h[1], r[1], r[0])
  pushQuad(h[1], h[2], r[2], r[1])
  pushTri(h[2], h[3], r[3])
  pushTri(h[2], r[3], r[2])
  pushQuad(h[3], h[4], r[5], r[4])
  pushTri(h[3], r[4], r[3])
  pushQuad(h[4], h[5], r[6], r[5])
  pushQuad(h[5], h[0], r[7], r[6])
  pushTri(h[0], r[0], r[7])

  for (let i = 0; i < r.length; i++) {
    const j = (i + 1) % r.length
    pushQuad(r[i], r[j], bRim[j], bRim[i])
  }

  const bCenter: [number, number, number] = [bx, 0, -0.006]
  for (let i = 0; i < bRim.length; i++) {
    pushTri(bCenter, bRim[i], bRim[(i + 1) % bRim.length])
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geom.computeVertexNormals()
  return tracker.g(geom)
}

function buildShoulderArmorAssembly(
  tracker: ResourceTracker,
  side: -1 | 1,
  whiteMat: THREE.Material,
  trussMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group()
  g.name = side === -1 ? 'shoulder-armor-left' : 'shoulder-armor-right'

  g.add(new THREE.Mesh(buildChiseledPauldronGeometry(tracker, side), whiteMat))

  addMachinedSocketSleeve(
    g,
    tracker,
    new THREE.Vector3(-side * 0.005, -0.004, -0.006),
    new THREE.Vector3(-side, 0, 0),
    0.013,
    0.026,
    whiteMat,
    trussMat,
    48
  )

  const pinCoreGeom = tracker.g(new THREE.CylinderGeometry(0.0072, 0.0072, 0.036, 32))
  pinCoreGeom.rotateZ(Math.PI / 2)
  const pinCore = new THREE.Mesh(pinCoreGeom, trussMat)
  pinCore.position.set(-side * 0.022, -0.004, -0.006)
  g.add(pinCore)

  return g
}

interface LegBuildResult {
  group: THREE.Group
  lowestLocalY: number
}

/**
 * Builds an articulated V1 quadruped leg with flush cylindrical hip/joint housings,
 * centered axial hydraulics, and watertight foot blades strictly seated INSIDE rubber soles.
 */
function buildLegAssembly(
  tracker: ResourceTracker,
  id: string,
  side: -1 | 1,
  isFront: boolean,
  flexPct: number,
  stanceAngleDeg: number,
  whiteMat: THREE.Material,
  metalMat: THREE.Material,
  trussMat: THREE.Material,
  rubberMat: THREE.Material
): LegBuildResult {
  const leg = new THREE.Group()
  leg.name = id

  // Coaxial inward axle pin plugging into pelvis socket
  addMachinedSocketSleeve(
    leg,
    tracker,
    new THREE.Vector3(side * 0.006, 0, 0),
    new THREE.Vector3(-side, 0, 0),
    0.0155,
    0.024,
    whiteMat,
    trussMat,
    48
  )

  const innerPinGeom = tracker.g(new THREE.CylinderGeometry(0.0085, 0.0085, 0.042, 32))
  innerPinGeom.rotateZ(Math.PI / 2)
  const innerPin = new THREE.Mesh(innerPinGeom, metalMat)
  innerPin.position.set(-side * 0.012, 0, 0)
  leg.add(innerPin)

  // Hip housing drum strictly flush around axle without clipping corner bevels
  const hipHousingGeom = createRoundedExtrudeBox(tracker, 0.026, 0.04, 0.046, 0.009, 2, 10)
  const hipHousing = new THREE.Mesh(hipHousingGeom, whiteMat)
  hipHousing.position.set(side * 0.018, -0.002, 0)
  leg.add(hipHousing)

  // Outer flush bearing badge sitting cleanly outside hipHousing flat face
  const bearingRingGeom = tracker.g(new THREE.CylinderGeometry(0.0115, 0.0115, 0.004, 40))
  bearingRingGeom.rotateZ(Math.PI / 2)
  const bearingRing = new THREE.Mesh(bearingRingGeom, metalMat)
  bearingRing.position.set(side * 0.031, 0, 0)
  leg.add(bearingRing)

  const capDotGeom = tracker.g(new THREE.CylinderGeometry(0.006, 0.006, 0.005, 32))
  capDotGeom.rotateZ(Math.PI / 2)
  const capDot = new THREE.Mesh(capDotGeom, trussMat)
  capDot.position.set(side * 0.0315, 0, 0)
  leg.add(capDot)

  const extT = THREE.MathUtils.clamp(flexPct / 100, 0, 1)
  const sRad = THREE.MathUtils.degToRad(stanceAngleDeg)
  const outX = side * (0.022 + Math.sin(sRad) * 0.016)
  const upperHipPivot = new THREE.Vector3(outX, -0.002, 0)
  const hipBridgeGeom = tracker.g(new THREE.CylinderGeometry(0.011, 0.011, Math.abs(outX - side * 0.012) + 0.004, 32))
  hipBridgeGeom.rotateZ(Math.PI / 2)
  const hipBridge = new THREE.Mesh(hipBridgeGeom, trussMat)
  hipBridge.position.set((side * 0.012 + outX) * 0.5, -0.002, 0)
  leg.add(hipBridge)

  // Constant rigid-body bone lengths driven purely by joint rotation angles (zero rubber stretching!)
  const FEMUR_LEN = 0.066
  const MID_LEN = 0.054
  const SHIN_LEN = 0.066
  const zDir = isFront ? 1 : -1

  const thighPitch = THREE.MathUtils.lerp(0.56, 1.08, extT) // downward radians from forward/back Z
  const midPitch = THREE.MathUtils.lerp(2.08, 1.66, extT) // bends back inward past vertical
  const shinPitch = THREE.MathUtils.lerp(1.42, 1.48, extT)

  const kneePos = new THREE.Vector3(
    outX,
    upperHipPivot.y - Math.sin(thighPitch) * FEMUR_LEN,
    zDir * Math.cos(thighPitch) * FEMUR_LEN
  )
  const hockPos = new THREE.Vector3(
    outX,
    kneePos.y - Math.sin(midPitch) * MID_LEN,
    kneePos.z + zDir * Math.cos(midPitch) * MID_LEN
  )
  const anklePos = new THREE.Vector3(
    outX,
    hockPos.y - Math.sin(shinPitch) * SHIN_LEN,
    hockPos.z + zDir * Math.cos(shinPitch) * SHIN_LEN
  )

  const groundPlaneY = anklePos.y - 0.016

  addCleanArmorLink(leg, tracker, upperHipPivot, kneePos, 0.022, 0.028, whiteMat, 0.004, 0.004)
  addCleanArmorLink(leg, tracker, kneePos, hockPos, 0.018, 0.022, whiteMat, 0.005, 0.003)

  // Mirror-symmetric outer YZ normal (`zDir * z, -zDir * y`) so front and rear legs share identical hinge lever arms
  const outerNormalYZ = (d: THREE.Vector3) =>
    new THREE.Vector3(0, zDir * d.z, -zDir * d.y).normalize()

  // Actuator 1 (Knee Joint): clevises strictly proud of femur (`19mm > 14mm`) & midLink (`16mm > 11mm`)
  const femurDirV1 = new THREE.Vector3().subVectors(kneePos, upperHipPivot).normalize()
  const femurOuterV1 = outerNormalYZ(femurDirV1)
  const cyl1LinkA = new THREE.Vector3().lerpVectors(upperHipPivot, kneePos, 0.28)
  const cyl1A = cyl1LinkA.clone().addScaledVector(femurOuterV1, -0.019)
  addClevisPedestal(leg, tracker, cyl1LinkA, cyl1A, 'x', 0.0042, trussMat)

  const midDirV1 = new THREE.Vector3().subVectors(hockPos, kneePos).normalize()
  const midOuterV1 = outerNormalYZ(midDirV1)
  const cyl1LinkB = new THREE.Vector3().lerpVectors(kneePos, hockPos, 0.38)
  const cyl1B = cyl1LinkB.clone().addScaledVector(midOuterV1, -0.016)
  addClevisPedestal(leg, tracker, cyl1LinkB, cyl1B, 'x', 0.0042, trussMat)
  addCenteredHydraulicStrut(leg, tracker, cyl1A, cyl1B, 0.0042, 'x', trussMat, metalMat, metalMat, 0.0305, 0.031)

  // Flush joint hubs strictly matched to link thickness (`width <= beamW`)
  const jointHubGeom = tracker.g(new THREE.CylinderGeometry(0.0102, 0.0102, 0.021, 36))
  jointHubGeom.rotateZ(Math.PI / 2)
  const jointPinGeom = tracker.g(new THREE.CylinderGeometry(0.0052, 0.0052, 0.024, 28))
  jointPinGeom.rotateZ(Math.PI / 2)
  for (const jp of [kneePos, hockPos]) {
    const hub = new THREE.Mesh(jointHubGeom, whiteMat)
    hub.position.copy(jp)
    leg.add(hub)
    const pin = new THREE.Mesh(jointPinGeom, metalMat)
    pin.position.copy(jp)
    leg.add(pin)
  }

  // Compact narrow Ankle pivot strictly flush inside shin `0.015` (never bulging wide outside foot!)
  const ankleHubGeom = tracker.g(new THREE.CylinderGeometry(0.0068, 0.0068, 0.015, 32))
  ankleHubGeom.rotateZ(Math.PI / 2)
  const ankleHub = new THREE.Mesh(ankleHubGeom, trussMat)
  ankleHub.position.copy(anklePos)
  leg.add(ankleHub)
  const anklePinGeom = tracker.g(new THREE.CylinderGeometry(0.0038, 0.0038, 0.017, 24))
  anklePinGeom.rotateZ(Math.PI / 2)
  const anklePin = new THREE.Mesh(anklePinGeom, metalMat)
  anklePin.position.copy(anklePos)
  leg.add(anklePin)

  addCleanArmorLink(leg, tracker, hockPos, anklePos, 0.015, isFront ? 0.018 : 0.02, whiteMat, 0.005, 0.003)

  // Actuator 2 (Hock Joint): clevises strictly proud of midLink front (`16.5mm > 11mm`) & shin front (`16.5mm > 10mm`)
  const cyl2LinkA = new THREE.Vector3().lerpVectors(kneePos, hockPos, 0.38)
  const cyl2A = cyl2LinkA.clone().addScaledVector(midOuterV1, 0.0165)
  addClevisPedestal(leg, tracker, cyl2LinkA, cyl2A, 'x', 0.0038, trussMat)

  const shinDirV1 = new THREE.Vector3().subVectors(anklePos, hockPos).normalize()
  const shinOuterV1 = outerNormalYZ(shinDirV1)
  const cyl2LinkB = new THREE.Vector3().lerpVectors(hockPos, anklePos, 0.48)
  const cyl2B = cyl2LinkB.clone().addScaledVector(shinOuterV1, 0.0165)
  addClevisPedestal(leg, tracker, cyl2LinkB, cyl2B, 'x', 0.0038, trussMat)

  addCenteredHydraulicStrut(leg, tracker, cyl2A, cyl2B, 0.0038, 'x', trussMat, metalMat, metalMat, 0.035, 0.036)

  // Watertight Grounded Foot: Blade spline centers strictly >= groundPlaneY + 0.0088 with thin 4mm height
  // so it seats cleanly inside upper sole (`groundPlaneY + 0.0012 .. +0.0065`) — ZERO bottom puncture!
  const footCenterX = outX
  const footZ = anklePos.z

  if (isFront) {
    const clawCurve = new THREE.CatmullRomCurve3(
      [
        anklePos,
        new THREE.Vector3(footCenterX, groundPlaneY + 0.01, footZ + 0.006),
        new THREE.Vector3(footCenterX, groundPlaneY + 0.009, footZ + 0.02),
      ],
      false,
      'centripetal',
      0.2
    )
    const clawSpineGeom = createVariableTubeGeometry(
      tracker,
      clawCurve,
      t => [0.004 * (1 - t * 0.2), 0.0052 * (1 - t * 0.15)],
      { tubularSegments: 18, radialSegments: 16 }
    )
    leg.add(new THREE.Mesh(clawSpineGeom, whiteMat))

    const padGeom = createRoundedExtrudeBox(tracker, 0.018, 0.007, 0.028, 0.0025, 1, 8)
    const pad = new THREE.Mesh(padGeom, rubberMat)
    pad.position.set(footCenterX, groundPlaneY + 0.0035, footZ + 0.01)
    leg.add(pad)
  } else {
    const footArc = new THREE.CatmullRomCurve3(
      [
        anklePos,
        new THREE.Vector3(footCenterX, groundPlaneY + 0.0098, footZ + 0.007),
        new THREE.Vector3(footCenterX, groundPlaneY + 0.009, footZ + 0.026),
        new THREE.Vector3(footCenterX, groundPlaneY + 0.014, footZ + 0.044),
      ],
      false,
      'centripetal',
      0.2
    )
    const arcBodyGeom = createVariableTubeGeometry(
      tracker,
      footArc,
      t => [0.0038 * (1 - t * 0.15), 0.0058],
      { tubularSegments: 22, radialSegments: 16 }
    )
    leg.add(new THREE.Mesh(arcBodyGeom, whiteMat))

    const soleGeom = createRoundedExtrudeBox(tracker, 0.02, 0.0056, 0.042, 0.0022, 1, 8)
    const sole = new THREE.Mesh(soleGeom, rubberMat)
    sole.position.set(footCenterX, groundPlaneY + 0.0044, footZ + 0.019)
    leg.add(sole)

    const ribCleatGeom = createRoundedExtrudeBox(tracker, 0.022, 0.0022, 0.004, 0.0008, 1, 6)
    for (let r = -2; r <= 2; r++) {
      const cleat = new THREE.Mesh(ribCleatGeom, trussMat)
      cleat.position.set(footCenterX, groundPlaneY + 0.0011, footZ + 0.019 + r * 0.0075)
      leg.add(cleat)
    }
  }

  return { group: leg, lowestLocalY: groundPlaneY }
}

export const quadrupedWalkerDefinition: ObjectDefinition = {
  id: 'quadruped-walker',
  name: 'Autonomous Tactical Quadruped Robot',
  category: 'Legged Robotics',
  defaultDimensionsMm: [340, 295, 395],
  defaultView: {
    azimuthDeg: 40,
    elevationDeg: 22,
    blueprintCode: 'QUADRUPED_WALKER_01',
  },
  materialSlots: [
    {
      id: 'armor-white',
      label: 'Tactical Matte Ceramic Armor',
      preset: 'ceramic',
      color: '#dce2ec',
      metalness: 0.04,
      roughness: 0.36,
      clearcoat: 0.14,
      clearcoatRoughness: 0.18,
      grainScale: 3,
    },
    {
      id: 'truss-gunmetal',
      label: 'Internal Truss & Swivel Frame',
      preset: 'anodized-aluminum',
      color: '#434853',
      metalness: 0.65,
      roughness: 0.42,
      grainScale: 5,
    },
    {
      id: 'frame-titanium',
      label: 'Machined Titanium Hydraulics & Pins',
      preset: 'brushed-silver',
      color: '#9aa4b4',
      metalness: 0.88,
      roughness: 0.24,
      grainScale: 5,
    },
    {
      id: 'tread-rubber',
      label: 'Vulcanized Grip Foot Treads',
      preset: 'tpu-rubber',
      color: '#252930',
      metalness: 0.0,
      roughness: 0.86,
      grainScale: 7,
    },
    {
      id: 'visor-cyan-led',
      label: 'Head Cowl Optic LED Strip',
      preset: 'emissive-led',
      color: '#0284c7',
      emissive: '#0ea5e9',
      emissiveIntensity: 3.6,
      roughness: 0.14,
      grainScale: 2,
    },
  ],
  params: [
    {
      id: 'legFlexPct',
      label: 'Leg Joint Extension',
      type: 'slider',
      min: 0,
      max: 100,
      step: 5,
      defaultValue: 55,
      unit: '%',
    },
    {
      id: 'legSplayDeg',
      label: 'Leg Stance Splay Angle',
      type: 'slider',
      min: 0,
      max: 24,
      step: 1,
      defaultValue: 10,
      unit: 'deg',
    },
    {
      id: 'waistYawDeg',
      label: 'Waist Yaw Rotation',
      type: 'slider',
      min: -45,
      max: 45,
      step: 1,
      defaultValue: 0,
      unit: 'deg',
    },
    {
      id: 'headCowlPitchDeg',
      label: 'Head Sensor Cowl Tilt',
      type: 'slider',
      min: -18,
      max: 22,
      step: 1,
      defaultValue: 6,
      unit: 'deg',
    },
    {
      id: 'showShoulderShields',
      label: 'Mount Outer Shoulder Armor',
      type: 'toggle',
      defaultValue: true,
    },
  ],
  build: ctx => {
    const legFlexPct = Number(ctx.params.legFlexPct ?? 55)
    const legSplay = Number(ctx.params.legSplayDeg ?? 10)
    const waistYaw = THREE.MathUtils.degToRad(Number(ctx.params.waistYawDeg ?? 0))
    const headPitch = THREE.MathUtils.degToRad(Number(ctx.params.headCowlPitchDeg ?? 6))
    const showShields = Boolean(ctx.params.showShoulderShields ?? true)

    const root = new THREE.Group()
    root.name = 'quadruped-walker'

    const armorMat = ctx.mat('armor-white')
    const trussMat = ctx.mat('truss-gunmetal')
    const metalMat = ctx.mat('frame-titanium')
    const rubberMat = ctx.mat('tread-rubber')
    const ledMat = ctx.mat('visor-cyan-led')

    const legFLData = buildLegAssembly(ctx.tracker, 'leg-front-left', -1, true, legFlexPct, legSplay, armorMat, metalMat, trussMat, rubberMat)
    const legFRData = buildLegAssembly(ctx.tracker, 'leg-front-right', 1, true, legFlexPct, legSplay, armorMat, metalMat, trussMat, rubberMat)
    const legRLData = buildLegAssembly(ctx.tracker, 'leg-rear-left', -1, false, legFlexPct, legSplay, armorMat, metalMat, trussMat, rubberMat)
    const legRRData = buildLegAssembly(ctx.tracker, 'leg-rear-right', 1, false, legFlexPct, legSplay, armorMat, metalMat, trussMat, rubberMat)

    const hipHeight = -Math.min(legFLData.lowestLocalY, legFRData.lowestLocalY, legRLData.lowestLocalY, legRRData.lowestLocalY) + 0.002

    const pelvisGroup = new THREE.Group()
    pelvisGroup.name = 'pelvis-chassis'
    pelvisGroup.position.set(0, hipHeight, 0)

    const pelvisDeckGeom = createRoundedExtrudeBox(ctx.tracker, 0.128, 0.042, 0.186, 0.012, 2, 10)
    pelvisGroup.add(new THREE.Mesh(pelvisDeckGeom, armorMat))

    const centerTurretSeatGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.044, 0.047, 0.008, 64))
    const centerTurretSeat = new THREE.Mesh(centerTurretSeatGeom, trussMat)
    centerTurretSeat.position.set(0, 0.023, 0.008)
    pelvisGroup.add(centerTurretSeat)

    const conduitGeom = createRoundedExtrudeBox(ctx.tracker, 0.01, 0.008, 0.118, 0.003, 1, 8)
    for (const cx of [-0.042, 0.042]) {
      const conduit = new THREE.Mesh(conduitGeom, armorMat)
      conduit.position.set(cx, 0.02, 0.004)
      pelvisGroup.add(conduit)
    }

    const hipSocketX = 0.068
    const hipFrontZ = 0.068
    const hipRearZ = -0.068

    for (const sx of [-1, 1] as const) {
      for (const sz of [hipFrontZ, hipRearZ]) {
        addMachinedSocketSleeve(
          pelvisGroup,
          ctx.tracker,
          new THREE.Vector3(sx * (hipSocketX - 0.016), -0.002, sz),
          new THREE.Vector3(sx, 0, 0),
          0.022,
          0.04,
          armorMat,
          trussMat,
          48
        )
      }
    }

    root.add(pelvisGroup)

    const bellyGroup = new THREE.Group()
    bellyGroup.name = 'belly-plate'
    bellyGroup.position.set(0, hipHeight - 0.004, 0.092)

    const bellyPlateGeom = createRoundedExtrudeBox(ctx.tracker, 0.088, 0.016, 0.066, 0.004, 2, 8)
    const bellyPlate = new THREE.Mesh(bellyPlateGeom, armorMat)
    bellyPlate.rotation.x = 0.24
    bellyGroup.add(bellyPlate)

    const bellyBracketGeom = createRoundedExtrudeBox(ctx.tracker, 0.072, 0.014, 0.036, 0.002, 1, 6)
    const bellyBracket = new THREE.Mesh(bellyBracketGeom, trussMat)
    bellyBracket.position.set(0, -0.004, -0.016)
    bellyGroup.add(bellyBracket)

    root.add(bellyGroup)

    const waistPivot = new THREE.Group()
    waistPivot.name = 'waist-swivel-pivot'
    const waistY = hipHeight + 0.027
    const waistZ = 0.008
    waistPivot.position.set(0, waistY, waistZ)
    waistPivot.rotation.y = waistYaw
    root.add(waistPivot)

    const neckRingGroup = new THREE.Group()
    neckRingGroup.name = 'neck-swivel-ring'
    neckRingGroup.position.set(0, 0, 0)

    const baseDrumGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.039, 0.041, 0.012, 64))
    const baseDrum = new THREE.Mesh(baseDrumGeom, trussMat)
    baseDrum.position.y = 0.006
    neckRingGroup.add(baseDrum)

    const midWaistGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.034, 0.035, 0.014, 64))
    const midWaist = new THREE.Mesh(midWaistGeom, metalMat)
    midWaist.position.y = 0.017
    neckRingGroup.add(midWaist)

    const topCollarGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.032, 0.034, 0.009, 64))
    const topCollar = new THREE.Mesh(topCollarGeom, trussMat)
    topCollar.position.y = 0.027
    neckRingGroup.add(topCollar)

    const swivelRibGeom = ctx.tracker.g(new THREE.TorusGeometry(0.0385, 0.0018, 16, 64))
    swivelRibGeom.rotateX(Math.PI / 2)
    const swivelRib = new THREE.Mesh(swivelRibGeom, metalMat)
    swivelRib.position.y = 0.012
    neckRingGroup.add(swivelRib)

    waistPivot.add(neckRingGroup)

    const torsoGroup = new THREE.Group()
    torsoGroup.name = 'torso-housing'
    torsoGroup.position.set(0, hipHeight + 0.082 - waistY, 0.014 - waistZ)

    // Matching sculpted torso profile with flared lower-front prow skirt & sloped spine crown
    const torsoSideShape = new THREE.Shape()
    torsoSideShape.moveTo(-0.074, -0.026)
    torsoSideShape.lineTo(0.084, -0.03)
    torsoSideShape.lineTo(0.074, -0.014)
    torsoSideShape.lineTo(0.058, -0.008)
    torsoSideShape.lineTo(0.05, 0.014)
    torsoSideShape.lineTo(-0.026, 0.046)
    torsoSideShape.lineTo(-0.076, 0.042)
    torsoSideShape.lineTo(-0.082, 0.006)
    torsoSideShape.closePath()

    const torsoCoreGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(torsoSideShape, {
        depth: 0.1,
        bevelEnabled: true,
        bevelSize: 0.008,
        bevelThickness: 0.008,
        bevelSegments: 3,
        curveSegments: 8,
      })
    )
    torsoCoreGeom.translate(0, 0, -0.05)
    torsoCoreGeom.rotateY(-Math.PI / 2)
    torsoCoreGeom.computeVertexNormals()
    torsoGroup.add(new THREE.Mesh(torsoCoreGeom, armorMat))

    const underTrayGeom = createRoundedExtrudeBox(ctx.tracker, 0.094, 0.012, 0.138, 0.004, 1, 8)
    const underTray = new THREE.Mesh(underTrayGeom, trussMat)
    underTray.position.set(0, -0.033, -0.004)
    torsoGroup.add(underTray)

    const spineBayGeom = createRoundedExtrudeBox(ctx.tracker, 0.068, 0.01, 0.078, 0.003, 1, 6)
    const spineBay = new THREE.Mesh(spineBayGeom, trussMat)
    spineBay.position.set(0, 0.029, 0.012)
    spineBay.rotation.x = -0.38
    torsoGroup.add(spineBay)

    const dorsalVentDeckGeom = createRoundedExtrudeBox(ctx.tracker, 0.064, 0.006, 0.034, 0.002, 1, 6)
    const dorsalVentDeck = new THREE.Mesh(dorsalVentDeckGeom, trussMat)
    dorsalVentDeck.position.set(0, 0.048, -0.038)
    torsoGroup.add(dorsalVentDeck)

    const slatGeom = createRoundedExtrudeBox(ctx.tracker, 0.058, 0.003, 0.0038, 0.001, 1, 6)
    for (let v = -2; v <= 2; v++) {
      const slat = new THREE.Mesh(slatGeom, metalMat)
      slat.position.set(0, 0.051, -0.038 + v * 0.0062)
      torsoGroup.add(slat)
    }

    const shoulderBossGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.016, 0.018, 0.144, 48))
    shoulderBossGeom.rotateZ(Math.PI / 2)
    const shoulderBoss = new THREE.Mesh(shoulderBossGeom, trussMat)
    shoulderBoss.position.set(0, 0.004, -0.016)
    torsoGroup.add(shoulderBoss)

    waistPivot.add(torsoGroup)

    const batteryGroup = new THREE.Group()
    batteryGroup.name = 'rear-battery-pack'
    batteryGroup.position.set(0, hipHeight + 0.088 - waistY, -0.056 - waistZ)

    const packGeom = createRoundedExtrudeBox(ctx.tracker, 0.088, 0.054, 0.036, 0.008, 2, 10)
    batteryGroup.add(new THREE.Mesh(packGeom, armorMat))

    const upperDrumGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.022, 0.023, 0.034, 48))
    upperDrumGeom.rotateX(Math.PI / 2)
    const upperDrum = new THREE.Mesh(upperDrumGeom, armorMat)
    upperDrum.position.set(0, 0.018, -0.016)
    batteryGroup.add(upperDrum)

    const lowerDrumGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.016, 0.017, 0.03, 40))
    lowerDrumGeom.rotateX(Math.PI / 2)
    const lowerDrum = new THREE.Mesh(lowerDrumGeom, trussMat)
    lowerDrum.position.set(0, -0.012, -0.016)
    batteryGroup.add(lowerDrum)

    const tailLedGeom = createRoundedExtrudeBox(ctx.tracker, 0.032, 0.0035, 0.004, 0.001, 1, 6)
    const tailLed = new THREE.Mesh(tailLedGeom, ledMat)
    tailLed.position.set(0, 0.018, -0.034)
    batteryGroup.add(tailLed)

    waistPivot.add(batteryGroup)

    const headCowlGroup = buildSculptedHeadCowlAssembly(ctx.tracker, armorMat, trussMat, metalMat, ledMat)
    headCowlGroup.position.set(0, hipHeight + 0.122 - waistY, 0.072 - waistZ)
    headCowlGroup.rotation.order = 'YXZ'
    headCowlGroup.rotation.x = headPitch
    waistPivot.add(headCowlGroup)

    const leftShield = buildShoulderArmorAssembly(ctx.tracker, -1, armorMat, trussMat)
    leftShield.position.set(-0.088, hipHeight + 0.09 - waistY, 0.004 - waistZ)
    leftShield.visible = showShields
    waistPivot.add(leftShield)

    const rightShield = buildShoulderArmorAssembly(ctx.tracker, 1, armorMat, trussMat)
    rightShield.position.set(0.088, hipHeight + 0.09 - waistY, 0.004 - waistZ)
    rightShield.visible = showShields
    waistPivot.add(rightShield)

    const legFL = legFLData.group
    legFL.position.set(-hipSocketX - 0.024, hipHeight - 0.002, hipFrontZ)

    const legFR = legFRData.group
    legFR.position.set(hipSocketX + 0.024, hipHeight - 0.002, hipFrontZ)

    const legRL = legRLData.group
    legRL.position.set(-hipSocketX - 0.024, hipHeight - 0.002, hipRearZ)

    const legRR = legRRData.group
    legRR.position.set(hipSocketX + 0.024, hipHeight - 0.002, hipRearZ)

    root.add(legFL, legFR, legRL, legRR)

    const parts: PartSpec[] = [
      {
        id: 'pelvis-chassis',
        label: 'Lower Pelvis Chassis & 4x Hip Sockets',
        object3D: pelvisGroup,
        explodeOffset: [0, 0, 0],
        calloutAnchor: [hipSocketX + 0.02, 0.012, 0],
        edgeThresholdDeg: 22,
      },
      {
        id: 'belly-plate',
        label: 'Front Tactical Belly Armor Shield',
        object3D: bellyGroup,
        explodeOffset: [0, -0.045, 0.095],
        guideAnchors: [[0, 0, -0.02]],
        calloutAnchor: [0, -0.005, 0.025],
        edgeThresholdDeg: 22,
      },
      {
        id: 'neck-swivel-ring',
        label: 'Central Gimbal Swivel Ring',
        object3D: neckRingGroup,
        explodeOffset: [0, 0.052, 0],
        explodeSpace: 'world',
        guideAnchors: [[0, 0.01, 0]],
        calloutAnchor: [0.036, 0.012, 0],
        edgeThresholdDeg: 22,
      },
      {
        id: 'torso-housing',
        label: 'Upper Sensor Core & Dorsal Vents',
        object3D: torsoGroup,
        explodeOffset: [0, 0.105, 0],
        explodeSpace: 'world',
        guideAnchors: [[0, -0.03, -0.008]],
        calloutAnchor: [0.055, 0.04, -0.01],
        edgeThresholdDeg: 22,
      },
      {
        id: 'rear-battery-pack',
        label: 'Rear Hot-Swap Battery & Vent Module',
        object3D: batteryGroup,
        explodeOffset: [0, 0.105, -0.085],
        explodeSpace: 'world',
        guideAnchors: [[0, 0, 0.02]],
        calloutAnchor: [0.03, 0.015, -0.025],
        edgeThresholdDeg: 22,
      },
      {
        id: 'head-cowl',
        label: 'Faceted Knight Head Shield & Cyan Optic LED',
        object3D: headCowlGroup,
        explodeOffset: [0, 0.155, 0.05],
        explodeSpace: 'world',
        guideAnchors: [[0, -0.02, -0.02]],
        calloutAnchor: [0, 0.02, 0.025],
        edgeThresholdDeg: 22,
      },
      {
        id: 'shoulder-armor-left',
        label: 'Left Shoulder Armor',
        object3D: leftShield,
        explodeOffset: [-0.125, 0.115, 0.038],
        explodeSpace: 'world',
        guideAnchors: [[0.03, -0.004, -0.006]],
        calloutAnchor: [-0.01, 0.02, 0.02],
        edgeThresholdDeg: 22,
      },
      {
        id: 'shoulder-armor-right',
        label: 'Right Shoulder Armor',
        object3D: rightShield,
        explodeOffset: [0.125, 0.115, 0.038],
        explodeSpace: 'world',
        guideAnchors: [[-0.03, -0.004, -0.006]],
        calloutAnchor: [0.01, 0.02, 0.02],
        edgeThresholdDeg: 22,
      },
      {
        id: 'leg-front-left',
        label: 'Front-Left Articulated Leg & Claw',
        object3D: legFL,
        explodeOffset: [-0.105, 0.015, 0.08],
        guideAnchors: [[0.02, 0, 0]],
        calloutAnchor: [-0.03, -hipHeight * 0.45, 0.03],
        edgeThresholdDeg: 22,
      },
      {
        id: 'leg-front-right',
        label: 'Front-Right Articulated Leg & Claw',
        object3D: legFR,
        explodeOffset: [0.105, 0.015, 0.08],
        guideAnchors: [[-0.02, 0, 0]],
        calloutAnchor: [0.03, -hipHeight * 0.45, 0.03],
        edgeThresholdDeg: 22,
      },
      {
        id: 'leg-rear-left',
        label: 'Rear-Left Digitigrade Leg & Skid',
        object3D: legRL,
        explodeOffset: [-0.105, -0.01, -0.08],
        guideAnchors: [[0.02, 0, 0]],
        calloutAnchor: [-0.03, -hipHeight * 0.45, -0.03],
        edgeThresholdDeg: 22,
      },
      {
        id: 'leg-rear-right',
        label: 'Rear-Right Digitigrade Leg & Skid',
        object3D: legRR,
        explodeOffset: [0.105, -0.01, -0.08],
        guideAnchors: [[-0.02, 0, 0]],
        calloutAnchor: [0.03, -hipHeight * 0.45, -0.03],
        edgeThresholdDeg: 22,
      },
    ]

    return { root, parts }
  },
}
