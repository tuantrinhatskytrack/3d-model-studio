import * as THREE from 'three'
import { createRoundedExtrudeBox, createVariableTubeGeometry } from '../core/geometry.ts'
import type { ObjectDefinition, PartSpec, ResourceTracker } from '../core/types.ts'

/**
 * Builds a clean, seam-free multi-tiered cylindrical sleeve/socket using 48-segment cylinders.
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
 * two oriented clevis brackets aligned cleanly with `dir` so nothing juts obliquely out of the limb.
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

  // Real physical telescoping damper: barrel & rod keep fixed length and telescope inside one another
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

/**
 * Adds a slim structural mounting pedestal from a beam centerline up into a clevis eye collar.
 */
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
 * NOTE: Both left and right shells use identical `rotateY(Math.PI / 2)` so Z orientation matches 100%!
 */
/**
 * Builds chiseled 3D multi-faceted pauldron shoulder armor matching the reference concept:
 * - Raised flat hexagonal outer cheek plateau framed by crisp bevel slopes
 * - High swept dorsal crown ridge + sharp forward brow prow + undercut bottom keel
 * - Watertight manifold geometry strictly mirror-symmetric (`side = -1 | 1`)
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

  // Outer raised flat hexagonal cheek plateau (`x = +0.022` in +1 right-side local frame)
  const ox = 0.022
  const h: Array<[number, number, number]> = [
    [ox, 0.011, 0.016],   // 0: front-top
    [ox, 0.019, -0.012],  // 1: mid-top
    [ox, 0.014, -0.036],  // 2: rear-top
    [ox, -0.014, -0.038], // 3: rear-bot
    [ox, -0.022, -0.008], // 4: mid-bot
    [ox, -0.012, 0.018],  // 5: front-bot
  ]

  // Chiseled perimeter crest loop (swept upward ridge crown, forward prow, deep bottom keel)
  const r: Array<[number, number, number]> = [
    [0.006, 0.024, 0.036],   // 0: front-upper brow ridge
    [0.002, 0.044, -0.012],  // 1: high dorsal crown peak
    [0.007, 0.030, -0.052],  // 2: rear-top corner
    [0.007, -0.006, -0.060], // 3: rear vertical tail
    [0.004, -0.036, -0.036], // 4: rear undercut corner
    [0.002, -0.045, -0.002], // 5: tapered bottom keel
    [0.005, -0.020, 0.052],  // 6: forward chin corner
    [0.005, 0.012, 0.056],   // 7: pointed forward nose prow
  ]

  // Inner back face rim (`x = -0.005`) sealing the pauldron solidly ahead of the truss recess
  const bx = -0.005
  const bRim: Array<[number, number, number]> = r.map(p => [bx, p[1] * 0.92, p[2] * 0.94])

  // Outer flat hexagon fan (CW in ZY = outward +X normal)
  const hCenter: [number, number, number] = [ox, -0.001, -0.01]
  for (let i = 0; i < 6; i++) {
    pushTri(hCenter, h[(i + 1) % 6], h[i])
  }

  // Bevel facets bridging Outer Hexagon -> Chiseled Rim Loop
  pushQuad(h[0], h[1], r[1], r[0])
  pushQuad(h[1], h[2], r[2], r[1])
  pushTri(h[2], h[3], r[3])
  pushTri(h[2], r[3], r[2])
  pushQuad(h[3], h[4], r[5], r[4])
  pushTri(h[3], r[4], r[3])
  pushQuad(h[4], h[5], r[6], r[5])
  pushQuad(h[5], h[0], r[7], r[6])
  pushTri(h[0], r[0], r[7])

  // Side-wall & undercut bevels Rim -> Back Face
  for (let i = 0; i < r.length; i++) {
    const j = (i + 1) % r.length
    pushQuad(r[i], r[j], bRim[j], bRim[i])
  }

  // Watertight backplate fan (CCW from -X = outward -X normal)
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
    0.024,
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

/**
 * Builds strictly mirror-symmetric articulated mantis manipulator arm (`arm-left` / `arm-right`):
 * - Aligned oriented hydraulic clevises (zero unrotated protruding bracket blocks!)
 * - Flush circular elbow & shoulder pins sized within link envelope
 * - Compact wrist knuckle + palm yoke + dual opposing beveled claws with clean air gap
 */
function buildManipulatorArmAssembly(
  tracker: ResourceTracker,
  id: string,
  side: -1 | 1,
  armExtPct: number,
  whiteMat: THREE.Material,
  metalMat: THREE.Material,
  trussMat: THREE.Material
): THREE.Group {
  const arm = new THREE.Group()
  arm.name = id

  addMachinedSocketSleeve(
    arm,
    tracker,
    new THREE.Vector3(side * 0.002, 0, 0),
    new THREE.Vector3(-side, 0, 0),
    0.0105,
    0.022,
    trussMat,
    metalMat,
    48
  )

  const extT = THREE.MathUtils.clamp(armExtPct / 100, 0, 1)
  // Keep EVERY arm joint coplanar at `armX = side * 0.016`, cleanly in front of the pauldron with ZERO overlap!
  const armX = side * 0.016
  const hipShoulderBridge = new THREE.Mesh(
    tracker.g(new THREE.CylinderGeometry(0.0085, 0.0085, Math.abs(armX) + 0.004, 32)).rotateZ(Math.PI / 2),
    trussMat
  )
  hipShoulderBridge.position.set(armX * 0.5, 0, 0)
  arm.add(hipShoulderBridge)

  const UPPER_ARM_LEN = 0.062
  const FOREARM_LEN = 0.068
  const shoulderPitch = THREE.MathUtils.lerp(0.54, 0.06, extT)
  const forearmPitch = THREE.MathUtils.lerp(-1.26, -0.62, extT)

  const shoulderPt = new THREE.Vector3(armX, 0.0, 0.0)
  const elbowPt = new THREE.Vector3(
    armX,
    shoulderPt.y + Math.sin(shoulderPitch) * UPPER_ARM_LEN,
    shoulderPt.z + Math.cos(shoulderPitch) * UPPER_ARM_LEN
  )
  const wristPt = new THREE.Vector3(
    armX,
    elbowPt.y + Math.sin(forearmPitch) * FOREARM_LEN,
    elbowPt.z + Math.cos(forearmPitch) * FOREARM_LEN
  )

  // Clean flush shoulder hub capping `shoulderPt` (zero clipping sliver!)
  const shoulderCapGeom = tracker.g(new THREE.CylinderGeometry(0.0085, 0.0085, 0.016, 36))
  shoulderCapGeom.rotateZ(Math.PI / 2)
  const shoulderCap = new THREE.Mesh(shoulderCapGeom, whiteMat)
  shoulderCap.position.copy(shoulderPt)
  arm.add(shoulderCap)
  const shoulderPinGeom = tracker.g(new THREE.CylinderGeometry(0.0045, 0.0045, 0.0185, 28))
  shoulderPinGeom.rotateZ(Math.PI / 2)
  const shoulderPin = new THREE.Mesh(shoulderPinGeom, metalMat)
  shoulderPin.position.copy(shoulderPt)
  arm.add(shoulderPin)

  // Clean structural upper arm hull aligned strictly with shoulder & elbow hubs
  addCleanArmorLink(arm, tracker, shoulderPt, elbowPt, 0.015, 0.014, whiteMat, 0.005, 0.0022)

  const upperArmDir = new THREE.Vector3().subVectors(elbowPt, shoulderPt).normalize()
  const upperNormalUnder = new THREE.Vector3(0, -upperArmDir.z, upperArmDir.y).normalize()
  const elbowCylLinkA = new THREE.Vector3().lerpVectors(shoulderPt, elbowPt, 0.22)
  const elbowCylA = elbowCylLinkA.clone().addScaledVector(upperNormalUnder, 0.0115)
  addClevisPedestal(arm, tracker, elbowCylLinkA, elbowCylA, 'x', 0.0032, trussMat)

  // Flush Elbow Hinge Hub (`width = 0.0155` aligned strictly with upper arm and forearm!)
  const elbowHubGeom = tracker.g(new THREE.CylinderGeometry(0.0092, 0.0092, 0.0155, 40))
  elbowHubGeom.rotateZ(Math.PI / 2)
  const elbowHub = new THREE.Mesh(elbowHubGeom, whiteMat)
  elbowHub.position.copy(elbowPt)
  arm.add(elbowHub)

  const elbowRimGeom = tracker.g(new THREE.CylinderGeometry(0.006, 0.006, 0.0172, 32))
  elbowRimGeom.rotateZ(Math.PI / 2)
  const elbowRim = new THREE.Mesh(elbowRimGeom, trussMat)
  elbowRim.position.copy(elbowPt)
  arm.add(elbowRim)

  const elbowPinGeom = tracker.g(new THREE.CylinderGeometry(0.0034, 0.0034, 0.0185, 24))
  elbowPinGeom.rotateZ(Math.PI / 2)
  const elbowPin = new THREE.Mesh(elbowPinGeom, metalMat)
  elbowPin.position.copy(elbowPt)
  arm.add(elbowPin)

  // Forearm fairing matched strictly to `0.015` width (`dead straight` with upper arm)
  addCleanArmorLink(arm, tracker, elbowPt, wristPt, 0.015, 0.017, whiteMat, 0.0055, 0.0025)

  const forearmDir = new THREE.Vector3().subVectors(wristPt, elbowPt).normalize()
  const forearmQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), forearmDir)
  // Single clean Elbow Actuator spanning clear outside upperArm (`11.5mm`) -> rear forearm (`13.0mm`)
  const forearmBackNormal = new THREE.Vector3(0, -forearmDir.z, forearmDir.y).normalize()
  const elbowCylLinkB = new THREE.Vector3().lerpVectors(elbowPt, wristPt, 0.28)
  const elbowCylB = elbowCylLinkB.clone().addScaledVector(forearmBackNormal, 0.013)
  addClevisPedestal(arm, tracker, elbowCylLinkB, elbowCylB, 'x', 0.0032, trussMat)
  addCenteredHydraulicStrut(arm, tracker, elbowCylA, elbowCylB, 0.0032, 'x', trussMat, metalMat, metalMat, 0.0295, 0.03)

  const wristCollarGeom = tracker.g(new THREE.CylinderGeometry(0.006, 0.006, 0.0155, 32))
  wristCollarGeom.rotateZ(Math.PI / 2)
  const wristCollar = new THREE.Mesh(wristCollarGeom, trussMat)
  wristCollar.position.copy(wristPt)
  arm.add(wristCollar)

  const wristPinGeom = tracker.g(new THREE.CylinderGeometry(0.003, 0.003, 0.0175, 24))
  wristPinGeom.rotateZ(Math.PI / 2)
  const wristPin = new THREE.Mesh(wristPinGeom, metalMat)
  wristPin.position.copy(wristPt)
  arm.add(wristPin)

  const palmCenter = wristPt.clone().addScaledVector(forearmDir, 0.0065)
  const palmBlockGeom = createRoundedExtrudeBox(tracker, 0.015, 0.01, 0.013, 0.002, 1, 8)
  const palmBlock = new THREE.Mesh(palmBlockGeom, trussMat)
  palmBlock.position.copy(palmCenter)
  palmBlock.quaternion.copy(forearmQuat)
  arm.add(palmBlock)

  // Twin Forward-Back Opposing Pincer Jaws aligned strictly inline along `armX` (`<= 0.013` width, zero sideways protrusion!)
  const jawShape = new THREE.Shape()
  jawShape.moveTo(-0.0022, 0.0)
  jawShape.lineTo(0.0022, 0.0)
  jawShape.lineTo(0.0034, -0.01)
  jawShape.lineTo(0.0008, -0.022)
  jawShape.lineTo(-0.0014, -0.021)
  jawShape.lineTo(-0.0024, -0.01)
  jawShape.closePath()

  const jawGeom = tracker.g(
    new THREE.ExtrudeGeometry(jawShape, {
      depth: 0.009,
      bevelEnabled: true,
      bevelSize: 0.001,
      bevelThickness: 0.001,
      bevelSegments: 2,
      curveSegments: 6,
    })
  )
  jawGeom.translate(0, 0, -0.0045)
  jawGeom.rotateY(Math.PI / 2)
  jawGeom.computeVertexNormals()

  for (const jawZSign of [-1, 1] as const) {
    const jawLocalOffset = new THREE.Vector3(0, -0.003, jawZSign * 0.0042).applyQuaternion(forearmQuat)
    const jawPivot = new THREE.Group()
    jawPivot.position.copy(palmCenter).add(jawLocalOffset)
    jawPivot.quaternion.copy(forearmQuat)

    const jawMesh = new THREE.Mesh(jawGeom, whiteMat)
    // Opposing front/back jaws pincer cleanly in the YZ sagittal plane, staying dead-inline in Front view!
    jawMesh.rotation.x = jawZSign * -0.26
    jawPivot.add(jawMesh)

    const jawPinGeom = tracker.g(new THREE.CylinderGeometry(0.0018, 0.0018, 0.012, 16))
    jawPinGeom.rotateZ(Math.PI / 2)
    jawPivot.add(new THREE.Mesh(jawPinGeom, metalMat))

    arm.add(jawPivot)
  }

  return arm
}

interface RadialLegResult {
  group: THREE.Group
  lowestLocalY: number
}

/**
 * Builds one of the 4 symmetric wide-splayed radial digitigrade spider legs (`leg-front-left/right`, `leg-rear-left/right`):
 * - Flush hip joint coupling (no clipping half-rings or socket gaps!)
 * - Flush knee/hock/ankle circular drums strictly bounded within limb dimensions
 * - Thin flat-seated foot blade centered above `groundPlaneY + 0.009` inside upper rubber sole — ZERO heel penetration!
 */
function buildRadialSpiderLeg(
  tracker: ResourceTracker,
  id: string,
  flexPct: number,
  radialReachFactor: number,
  whiteMat: THREE.Material,
  metalMat: THREE.Material,
  trussMat: THREE.Material,
  rubberMat: THREE.Material
): RadialLegResult {
  const leg = new THREE.Group()
  leg.name = id

  // Coaxial inward hip axle & collar cleanly spaced outside pelvis hip socket (zero femur-to-socket overlap 0..100%)
  addMachinedSocketSleeve(
    leg,
    tracker,
    new THREE.Vector3(-0.002, 0, 0),
    new THREE.Vector3(-1, 0, 0),
    0.014,
    0.018,
    trussMat,
    metalMat,
    48
  )

  const innerPinGeom = tracker.g(new THREE.CylinderGeometry(0.01, 0.01, 0.036, 32))
  innerPinGeom.rotateZ(Math.PI / 2)
  const innerPin = new THREE.Mesh(innerPinGeom, metalMat)
  innerPin.position.set(-0.008, 0, 0)
  leg.add(innerPin)

  const extT = THREE.MathUtils.clamp(flexPct / 100, 0, 1)
  // Constant rigid-body bone lengths driven strictly by joint rotation angles (zero bone stretch!)
  const FEMUR_LEN = 0.068 * radialReachFactor
  const TRUSS_LEN = 0.064 * radialReachFactor
  const SHIN_LEN = 0.098

  const thighSlopeRad = THREE.MathUtils.lerp(-0.16, -0.44, extT)
  const trussAngleRad = THREE.MathUtils.lerp(0.54, -0.06, extT)
  const shinAngleRad = THREE.MathUtils.lerp(-1.42, -1.24, extT)

  const femurPodPivot = new THREE.Group()
  femurPodPivot.rotation.z = thighSlopeRad
  const femurPodGeom = createRoundedExtrudeBox(tracker, FEMUR_LEN - 0.006, 0.034, 0.04, 0.007, 2, 10)
  const femurPod = new THREE.Mesh(femurPodGeom, whiteMat)
  femurPod.position.set(FEMUR_LEN * 0.55, 0.0, 0)
  femurPodPivot.add(femurPod)
  leg.add(femurPodPivot)

  const upperPivot = new THREE.Vector3(
    Math.cos(thighSlopeRad) * FEMUR_LEN,
    Math.sin(thighSlopeRad) * FEMUR_LEN,
    0
  )
  const kneePeak = new THREE.Vector3(
    upperPivot.x + Math.cos(trussAngleRad) * TRUSS_LEN,
    upperPivot.y + Math.sin(trussAngleRad) * TRUSS_LEN,
    0
  )
  const ankleJoint = new THREE.Vector3(
    kneePeak.x + Math.cos(shinAngleRad) * SHIN_LEN,
    kneePeak.y + Math.sin(shinAngleRad) * SHIN_LEN,
    0
  )
  const groundPlaneY = ankleJoint.y - 0.015

  // Main diagonal knee truss frame (`upperPivot -> kneePeak`) — NO redundant dangling stub!
  addCleanArmorLink(leg, tracker, upperPivot, kneePeak, 0.018, 0.026, whiteMat, 0.004, 0.003)

  // Actuator 1 (Hip-Knee Truss Joint `upperPivot`): clevises mounted strictly proud of femur (`22.5mm > 17mm`) & truss (`18.5mm > 13mm`)
  const topFemurLinkAnchor = new THREE.Vector3(
    Math.cos(thighSlopeRad) * (FEMUR_LEN * 0.5),
    Math.sin(thighSlopeRad) * (FEMUR_LEN * 0.5),
    0
  )
  const topFemurClevis = new THREE.Vector3(
    topFemurLinkAnchor.x - Math.sin(thighSlopeRad) * 0.0225,
    topFemurLinkAnchor.y + Math.cos(thighSlopeRad) * 0.0225,
    0
  )
  addClevisPedestal(leg, tracker, topFemurLinkAnchor, topFemurClevis, 'z', 0.0046, trussMat)

  const trussTopAnchor = new THREE.Vector3().lerpVectors(upperPivot, kneePeak, 0.56)
  const cyl1TrussClevis = trussTopAnchor.clone().add(
    new THREE.Vector3(-Math.sin(trussAngleRad) * 0.0185, Math.cos(trussAngleRad) * 0.0185, 0)
  )
  addClevisPedestal(leg, tracker, trussTopAnchor, cyl1TrussClevis, 'z', 0.0046, trussMat)
  addCenteredHydraulicStrut(leg, tracker, topFemurClevis, cyl1TrussClevis, 0.0046, 'z', trussMat, metalMat, metalMat, 0.036, 0.036)

  // Protruding Angled Knee Armor Cowl & Dark Bumper Block aligned strictly with shin axis
  const kneeShieldRot = shinAngleRad + Math.PI * 0.35
  const kneeShieldGeom = createRoundedExtrudeBox(tracker, 0.032, 0.042, 0.03, 0.006, 2, 8)
  const kneeShield = new THREE.Mesh(kneeShieldGeom, whiteMat)
  kneeShield.position.copy(kneePeak).add(new THREE.Vector3(0.01, -0.002, 0))
  kneeShield.rotation.z = kneeShieldRot
  leg.add(kneeShield)

  const kneeBumpCapGeom = createRoundedExtrudeBox(tracker, 0.018, 0.018, 0.023, 0.0035, 1, 6)
  const kneeBumpCap = new THREE.Mesh(kneeBumpCapGeom, trussMat)
  kneeBumpCap.position.copy(kneePeak).add(new THREE.Vector3(0.021, 0.009, 0))
  kneeBumpCap.rotation.z = kneeShieldRot
  leg.add(kneeBumpCap)

  // Flush joint hubs cleanly capping femur tip & knee peak (`0` redundant floating hub below!)
  const upperPivotHub = new THREE.Mesh(
    tracker.g(new THREE.CylinderGeometry(0.012, 0.012, 0.042, 36)).rotateX(Math.PI / 2),
    whiteMat
  )
  upperPivotHub.position.copy(upperPivot)
  leg.add(upperPivotHub)
  const upperPivotRing = new THREE.Mesh(
    tracker.g(new THREE.CylinderGeometry(0.0082, 0.0082, 0.0435, 32)).rotateX(Math.PI / 2),
    trussMat
  )
  upperPivotRing.position.copy(upperPivot)
  leg.add(upperPivotRing)
  const upperPivotPin = new THREE.Mesh(
    tracker.g(new THREE.CylinderGeometry(0.0048, 0.0048, 0.045, 24)).rotateX(Math.PI / 2),
    metalMat
  )
  upperPivotPin.position.copy(upperPivot)
  leg.add(upperPivotPin)

  const kneeHub = new THREE.Mesh(
    tracker.g(new THREE.CylinderGeometry(0.01, 0.01, 0.027, 36)).rotateX(Math.PI / 2),
    whiteMat
  )
  kneeHub.position.copy(kneePeak)
  leg.add(kneeHub)
  const kneePin = new THREE.Mesh(
    tracker.g(new THREE.CylinderGeometry(0.0052, 0.0052, 0.03, 28)).rotateX(Math.PI / 2),
    metalMat
  )
  kneePin.position.copy(kneePeak)
  leg.add(kneePin)

  // Swept rigid shin blade (`kneePeak -> ankleJoint`)
  const shinTop = kneePeak.clone().add(new THREE.Vector3(0.008, -0.012, 0))
  addCleanArmorLink(leg, tracker, shinTop, ankleJoint, 0.014, 0.018, whiteMat, 0.004, 0.0025)

  const ankleHub = new THREE.Mesh(
    tracker.g(new THREE.CylinderGeometry(0.0062, 0.0062, 0.016, 32)).rotateX(Math.PI / 2),
    trussMat
  )
  ankleHub.position.copy(ankleJoint)
  leg.add(ankleHub)

  // Actuator 2 (Knee Hinge `kneePeak`): clevises strictly proud of truss underside (`18mm > 13mm`) & shin rear (`14mm > 9mm`)
  const trussDir = new THREE.Vector3().subVectors(kneePeak, upperPivot).normalize()
  const trussUnderNormal = new THREE.Vector3(trussDir.y, -trussDir.x, 0).normalize()
  const trussLinkPt = new THREE.Vector3().lerpVectors(upperPivot, kneePeak, 0.14)
  const cyl2A = trussLinkPt.clone().addScaledVector(trussUnderNormal, 0.018)
  addClevisPedestal(leg, tracker, trussLinkPt, cyl2A, 'z', 0.004, trussMat)

  const shinDir = new THREE.Vector3().subVectors(ankleJoint, kneePeak).normalize()
  const shinBackNormal = new THREE.Vector3(-shinDir.y, shinDir.x, 0).normalize()
  const shinAttachPt = new THREE.Vector3().lerpVectors(shinTop, ankleJoint, 0.22)
  const cyl2EndPt = shinAttachPt.clone().addScaledVector(shinBackNormal, -0.014)
  addClevisPedestal(leg, tracker, shinAttachPt, cyl2EndPt, 'z', 0.004, trussMat)
  addCenteredHydraulicStrut(leg, tracker, cyl2A, cyl2EndPt, 0.004, 'z', trussMat, metalMat, metalMat, 0.032, 0.033)

  // Watertight Seated Heel & Crescent Scimitar Foot (`groundPlaneY`):
  // - Cleats rest flat at `groundPlaneY` (y: `groundPlaneY .. groundPlaneY + 0.0022`)
  // - Rubber sole spans `groundPlaneY + 0.0014 .. groundPlaneY + 0.0070`
  // - White blade spine curve sits strictly >= `groundPlaneY + 0.0092` with `rx = 0.0035` vertical half-height
  //   (`bottom >= groundPlaneY + 0.0057`), seated INSIDE the top rim of the black sole — ZERO penetration!
  const footTipX = ankleJoint.x - 0.05 * radialReachFactor
  const footCenterX = (ankleJoint.x + footTipX) * 0.5
  const footArc = new THREE.CatmullRomCurve3(
    [
      ankleJoint,
      new THREE.Vector3(ankleJoint.x - 0.009, groundPlaneY + 0.0098, 0),
      new THREE.Vector3(footCenterX, groundPlaneY + 0.0092, 0),
      new THREE.Vector3(footTipX, groundPlaneY + 0.0145, 0),
    ],
    false,
    'centripetal',
    0.18
  )
  const arcGeom = createVariableTubeGeometry(
    tracker,
    footArc,
    t => [0.0035 * (1 - t * 0.15), 0.0056],
    { tubularSegments: 22, radialSegments: 16 }
  )
  leg.add(new THREE.Mesh(arcGeom, whiteMat))

  const soleLen = Math.abs(ankleJoint.x - footTipX) * 0.88
  const soleGeom = createRoundedExtrudeBox(tracker, soleLen, 0.0056, 0.02, 0.0022, 1, 8)
  const sole = new THREE.Mesh(soleGeom, rubberMat)
  sole.position.set(footCenterX + 0.002, groundPlaneY + 0.0042, 0)
  leg.add(sole)

  const cleatGeom = createRoundedExtrudeBox(tracker, 0.0042, 0.0022, 0.022, 0.0008, 1, 6)
  for (let c = -2; c <= 2; c++) {
    const cleat = new THREE.Mesh(cleatGeom, trussMat)
    cleat.position.set(footCenterX + 0.002 + c * (soleLen * 0.18), groundPlaneY + 0.0011, 0)
    leg.add(cleat)
  }

  return { group: leg, lowestLocalY: groundPlaneY }
}

export const quadrupedMechV2Definition: ObjectDefinition = {
  id: 'quadruped-mech-v2',
  name: 'Autonomous Tactical Quadruped Mech V2 (Hex-Limb)',
  category: 'Legged Robotics',
  defaultDimensionsMm: [430, 310, 440],
  defaultView: {
    azimuthDeg: 40,
    elevationDeg: 22,
    blueprintCode: 'QUADRUPED_MECH_V2',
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
      defaultValue: 35,
      unit: '%',
    },
    {
      id: 'legSplayDeg',
      label: 'Spider Leg Corner Yaw Angle',
      type: 'slider',
      min: 24,
      max: 52,
      step: 2,
      defaultValue: 38,
      unit: 'deg',
    },
    {
      id: 'armExtPct',
      label: 'Manipulator Arm Extension',
      type: 'slider',
      min: 0,
      max: 100,
      step: 5,
      defaultValue: 30,
      unit: '%',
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
      min: -16,
      max: 22,
      step: 1,
      defaultValue: 5,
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
    const legFlexPct = Number(ctx.params.legFlexPct ?? 35)
    const legYawDeg = Number(ctx.params.legSplayDeg ?? 38)
    const armExtPct = Number(ctx.params.armExtPct ?? 30)
    const waistYaw = THREE.MathUtils.degToRad(Number(ctx.params.waistYawDeg ?? 0))
    const headPitch = THREE.MathUtils.degToRad(Number(ctx.params.headCowlPitchDeg ?? 5))
    const showShields = Boolean(ctx.params.showShoulderShields ?? true)

    const root = new THREE.Group()
    root.name = 'quadruped-mech-v2'

    const armorMat = ctx.mat('armor-white')
    const trussMat = ctx.mat('truss-gunmetal')
    const metalMat = ctx.mat('frame-titanium')
    const rubberMat = ctx.mat('tread-rubber')
    const ledMat = ctx.mat('visor-cyan-led')

    const hipSocketX = 0.062
    const hipFrontZ = 0.056
    const hipRearZ = -0.056
    const yawRad = THREE.MathUtils.degToRad(legYawDeg)

    // Strictly symmetric Left/Right & Front/Rear X-crawler layout
    const hipMountConfigs: Array<{
      id: string
      sx: -1 | 1
      zPos: number
      yaw: number
      reach: number
    }> = [
      { id: 'leg-front-left', sx: -1, zPos: hipFrontZ, yaw: yawRad, reach: 1.0 },
      { id: 'leg-front-right', sx: 1, zPos: hipFrontZ, yaw: -yawRad, reach: 1.0 },
      { id: 'leg-rear-left', sx: -1, zPos: hipRearZ, yaw: -yawRad, reach: 1.0 },
      { id: 'leg-rear-right', sx: 1, zPos: hipRearZ, yaw: yawRad, reach: 1.0 },
    ]

    const builtLegs = hipMountConfigs.map(cfg =>
      buildRadialSpiderLeg(ctx.tracker, cfg.id, legFlexPct, cfg.reach, armorMat, metalMat, trussMat, rubberMat)
    )
    const lowestFootY = Math.min(...builtLegs.map(l => l.lowestLocalY))
    const hipHeight = -lowestFootY + 0.002

    // =========================================================================
    // 1. LOW WIDE CRAWLER PELVIS WITH FLUSH ENCLOSED RADIAL HIP SOCKETS
    // =========================================================================
    const pelvisGroup = new THREE.Group()
    pelvisGroup.name = 'pelvis-chassis'
    pelvisGroup.position.set(0, hipHeight, 0)

    const pelvisDeckGeom = createRoundedExtrudeBox(ctx.tracker, 0.136, 0.04, 0.156, 0.01, 2, 10)
    pelvisGroup.add(new THREE.Mesh(pelvisDeckGeom, armorMat))

    const centerTurretSeatGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.044, 0.047, 0.008, 64))
    const centerTurretSeat = new THREE.Mesh(centerTurretSeatGeom, trussMat)
    centerTurretSeat.position.set(0, 0.022, 0.002)
    pelvisGroup.add(centerTurretSeat)

    const railGeom = createRoundedExtrudeBox(ctx.tracker, 0.009, 0.007, 0.106, 0.0025, 1, 8)
    for (const rx of [-0.046, 0.046]) {
      const rail = new THREE.Mesh(railGeom, armorMat)
      rail.position.set(rx, 0.02, -0.002)
      pelvisGroup.add(rail)
    }

    // Flush enclosed corner hip sockets (radius 0.0185 <= deck halfHeight 0.020 so ZERO clipping!)
    for (const cfg of hipMountConfigs) {
      const legRotY = cfg.sx === 1 ? cfg.yaw : Math.PI + cfg.yaw
      const outDir = new THREE.Vector3(Math.cos(legRotY), 0, -Math.sin(legRotY))
      const socketBase = new THREE.Vector3(cfg.sx * (hipSocketX - 0.014), 0, cfg.zPos)
      addMachinedSocketSleeve(pelvisGroup, ctx.tracker, socketBase, outDir, 0.0185, 0.032, armorMat, trussMat, 48)
    }

    root.add(pelvisGroup)

    // =========================================================================
    // 2. FRONT BEVELED SLOPED BELLY ARMOR SHIELD
    // =========================================================================
    const bellyGroup = new THREE.Group()
    bellyGroup.name = 'belly-plate'
    bellyGroup.position.set(0, hipHeight - 0.004, 0.078)

    const bellyPlateGeom = createRoundedExtrudeBox(ctx.tracker, 0.086, 0.014, 0.058, 0.0035, 2, 8)
    const bellyPlate = new THREE.Mesh(bellyPlateGeom, armorMat)
    bellyPlate.rotation.x = 0.28
    bellyGroup.add(bellyPlate)

    const latchGeom = createRoundedExtrudeBox(ctx.tracker, 0.008, 0.006, 0.004, 0.001, 1, 6)
    for (const lx of [-0.032, 0.032]) {
      const latch = new THREE.Mesh(latchGeom, trussMat)
      latch.position.set(lx, -0.008, 0.027)
      bellyGroup.add(latch)
    }

    const bellyBracketGeom = createRoundedExtrudeBox(ctx.tracker, 0.07, 0.014, 0.034, 0.002, 1, 6)
    const bellyBracket = new THREE.Mesh(bellyBracketGeom, trussMat)
    bellyBracket.position.set(0, -0.002, -0.018)
    bellyGroup.add(bellyBracket)

    root.add(bellyGroup)

    // =========================================================================
    // 3. CENTRAL WAIST GIMBAL SWIVEL PIVOT + UPPER BODY ASSEMBLY
    // =========================================================================
    const waistPivot = new THREE.Group()
    waistPivot.name = 'waist-swivel-pivot'
    const waistY = hipHeight + 0.026
    const waistZ = 0.002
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

    const midWaistGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.033, 0.034, 0.013, 64))
    const midWaist = new THREE.Mesh(midWaistGeom, metalMat)
    midWaist.position.y = 0.016
    neckRingGroup.add(midWaist)

    const topCollarGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.031, 0.033, 0.009, 64))
    const topCollar = new THREE.Mesh(topCollarGeom, trussMat)
    topCollar.position.y = 0.026
    neckRingGroup.add(topCollar)

    const swivelRibGeom = ctx.tracker.g(new THREE.TorusGeometry(0.0385, 0.0018, 16, 64))
    swivelRibGeom.rotateX(Math.PI / 2)
    const swivelRib = new THREE.Mesh(swivelRibGeom, metalMat)
    swivelRib.position.y = 0.012
    neckRingGroup.add(swivelRib)

    waistPivot.add(neckRingGroup)

    // =========================================================================
    // 4. SCULPTED UPPER TORSO CORE + SLOPED SPINE BAY + SIDE CONDUIT + FLANK POCKETS
    // =========================================================================
    const torsoGroup = new THREE.Group()
    torsoGroup.name = 'torso-housing'
    torsoGroup.position.set(0, hipHeight + 0.082 - waistY, 0.008 - waistZ)

    // Authentic sculpted silhouette from exploded draft: flared lower-front chin prow + sloped upward spine crown + chamfered rear
    const torsoSideShape = new THREE.Shape()
    torsoSideShape.moveTo(-0.068, -0.026)  // bottom rear corner
    torsoSideShape.lineTo(0.082, -0.03)    // flared front lower prow tip!
    torsoSideShape.lineTo(0.072, -0.014)   // angled prow step
    torsoSideShape.lineTo(0.056, -0.008)   // neck chin ledge
    torsoSideShape.lineTo(0.048, 0.014)    // front-top brow of dorsal slope
    torsoSideShape.lineTo(-0.026, 0.046)   // top rear crown apex
    torsoSideShape.lineTo(-0.074, 0.042)   // top rear chamfer
    torsoSideShape.lineTo(-0.078, 0.006)   // mid rear wall
    torsoSideShape.closePath()

    const torsoCoreGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(torsoSideShape, {
        depth: 0.09,
        bevelEnabled: true,
        bevelSize: 0.008,
        bevelThickness: 0.008,
        bevelSegments: 3,
        curveSegments: 8,
      })
    )
    torsoCoreGeom.translate(0, 0, -0.045)
    torsoCoreGeom.rotateY(-Math.PI / 2)
    torsoCoreGeom.computeVertexNormals()
    torsoGroup.add(new THREE.Mesh(torsoCoreGeom, armorMat))

    const underTrayGeom = createRoundedExtrudeBox(ctx.tracker, 0.086, 0.012, 0.132, 0.004, 1, 8)
    const underTray = new THREE.Mesh(underTrayGeom, trussMat)
    underTray.position.set(0, -0.032, -0.002)
    torsoGroup.add(underTray)

    // Sloped exposed dark mechanical spine channel + rear louver grille deck matching concept ref
    const spineSlopeAngle = -0.38
    const spineBayGeom = createRoundedExtrudeBox(ctx.tracker, 0.064, 0.01, 0.078, 0.003, 1, 6)
    const spineBay = new THREE.Mesh(spineBayGeom, trussMat)
    spineBay.position.set(0, 0.029, 0.011)
    spineBay.rotation.x = spineSlopeAngle
    torsoGroup.add(spineBay)

    const dorsalVentDeckGeom = createRoundedExtrudeBox(ctx.tracker, 0.06, 0.006, 0.034, 0.002, 1, 6)
    const dorsalVentDeck = new THREE.Mesh(dorsalVentDeckGeom, trussMat)
    dorsalVentDeck.position.set(0, 0.048, -0.038)
    torsoGroup.add(dorsalVentDeck)

    const slatGeom = createRoundedExtrudeBox(ctx.tracker, 0.054, 0.003, 0.0036, 0.001, 1, 6)
    for (let v = -2; v <= 2; v++) {
      const slat = new THREE.Mesh(slatGeom, metalMat)
      slat.position.set(0, 0.051, -0.038 + v * 0.0062)
      torsoGroup.add(slat)
    }

    const shoulderBossGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.014, 0.016, 0.144, 48))
    shoulderBossGeom.rotateZ(Math.PI / 2)
    const shoulderBoss = new THREE.Mesh(shoulderBossGeom, trussMat)
    shoulderBoss.position.set(0, 0.004, -0.028)
    torsoGroup.add(shoulderBoss)

    const armCheekSocketGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.013, 0.0145, 0.128, 48))
    armCheekSocketGeom.rotateZ(Math.PI / 2)
    const armCheekSocket = new THREE.Mesh(armCheekSocketGeom, trussMat)
    armCheekSocket.position.set(0, -0.018, 0.05)
    torsoGroup.add(armCheekSocket)

    waistPivot.add(torsoGroup)

    // =========================================================================
    // 5. REAR POWER PACK & TWIN STACKED CYLINDRICAL DRUMS (`Screenshot 1` right)
    // =========================================================================
    const batteryGroup = new THREE.Group()
    batteryGroup.name = 'rear-battery-pack'
    batteryGroup.position.set(0, hipHeight + 0.088 - waistY, -0.062 - waistZ)

    const packGeom = createRoundedExtrudeBox(ctx.tracker, 0.082, 0.054, 0.036, 0.008, 2, 10)
    batteryGroup.add(new THREE.Mesh(packGeom, armorMat))

    // Upper wide power drum + lower offset turbine cylinder protruding from rear bulkhead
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

    // =========================================================================
    // 6. SCULPTED PROW HEAD COWL WITH PITCH ARTICULATION
    // =========================================================================
    const headCowlGroup = buildSculptedHeadCowlAssembly(ctx.tracker, armorMat, trussMat, metalMat, ledMat)
    headCowlGroup.position.set(0, hipHeight + 0.122 - waistY, 0.066 - waistZ)
    headCowlGroup.rotation.order = 'YXZ'
    headCowlGroup.rotation.x = headPitch
    waistPivot.add(headCowlGroup)

    // =========================================================================
    // 7. STRICTLY MIRROR-SYMMETRIC 3D CHISELED PAULDRON ARMOR SHIELDS
    // =========================================================================
    const leftShield = buildShoulderArmorAssembly(ctx.tracker, -1, armorMat, trussMat)
    leftShield.position.set(-0.084, hipHeight + 0.09 - waistY, -0.014 - waistZ)
    leftShield.rotation.set(0, 0, 0)
    leftShield.visible = showShields
    waistPivot.add(leftShield)

    const rightShield = buildShoulderArmorAssembly(ctx.tracker, 1, armorMat, trussMat)
    rightShield.position.set(0.084, hipHeight + 0.09 - waistY, -0.014 - waistZ)
    rightShield.rotation.set(0, 0, 0)
    rightShield.visible = showShields
    waistPivot.add(rightShield)

    // =========================================================================
    // 8. STRICTLY SYMMETRIC UPPER MANTIS MANIPULATOR ARMS (`arm-left`, `arm-right`)
    // =========================================================================
    const armLeft = buildManipulatorArmAssembly(
      ctx.tracker,
      'arm-left',
      -1,
      armExtPct,
      armorMat,
      metalMat,
      trussMat
    )
    armLeft.position.set(-0.062, hipHeight + 0.064 - waistY, 0.058 - waistZ)

    const armRight = buildManipulatorArmAssembly(
      ctx.tracker,
      'arm-right',
      1,
      armExtPct,
      armorMat,
      metalMat,
      trussMat
    )
    armRight.position.set(0.062, hipHeight + 0.064 - waistY, 0.058 - waistZ)

    waistPivot.add(armLeft, armRight)

    // =========================================================================
    // 9. FOUR SYMMETRIC RADIAL DIGITIGRADE SPIDER LEGS (`y = 0` Grounded)
    // =========================================================================
    const radialLegs: THREE.Group[] = []
    hipMountConfigs.forEach((cfg, idx) => {
      const leg = builtLegs[idx].group
      const legRotY = cfg.sx === 1 ? cfg.yaw : Math.PI + cfg.yaw
      const outDir = new THREE.Vector3(Math.cos(legRotY), 0, -Math.sin(legRotY))
      const socketBase = new THREE.Vector3(cfg.sx * (hipSocketX - 0.014), hipHeight, cfg.zPos)

      leg.position.copy(socketBase).addScaledVector(outDir, 0.044)
      leg.rotation.y = legRotY
      root.add(leg)
      radialLegs.push(leg)
    })
    const [legFL, legFR, legRL, legRR] = radialLegs

    // =========================================================================
    // 10. FULL 14-PART EXPLODABLE HIERARCHY
    // =========================================================================
    const parts: PartSpec[] = [
      {
        id: 'pelvis-chassis',
        label: 'Lower Pelvis Crawler Chassis & 4x Hip Drums',
        object3D: pelvisGroup,
        explodeOffset: [0, 0, 0],
        calloutAnchor: [hipSocketX + 0.02, 0.012, 0],
        edgeThresholdDeg: 22,
      },
      {
        id: 'belly-plate',
        label: 'Front Sloped Belly Armor Shield',
        object3D: bellyGroup,
        explodeOffset: [0, -0.035, 0.085],
        guideAnchors: [[0, 0, -0.02]],
        calloutAnchor: [0, -0.005, 0.024],
        edgeThresholdDeg: 22,
      },
      {
        id: 'neck-swivel-ring',
        label: 'Central Waist Gimbal Swivel Ring',
        object3D: neckRingGroup,
        explodeOffset: [0, 0.048, 0],
        explodeSpace: 'world',
        guideAnchors: [[0, 0.01, 0]],
        calloutAnchor: [0.036, 0.012, 0],
        edgeThresholdDeg: 22,
      },
      {
        id: 'torso-housing',
        label: 'Upper Torso Sensor Core & Dorsal Louvers',
        object3D: torsoGroup,
        explodeOffset: [0, 0.095, 0],
        explodeSpace: 'world',
        guideAnchors: [[0, -0.03, -0.006]],
        calloutAnchor: [0.05, 0.038, -0.01],
        edgeThresholdDeg: 22,
      },
      {
        id: 'rear-battery-pack',
        label: 'Rear Hot-Swap Power Drum & Cooling Pack',
        object3D: batteryGroup,
        explodeOffset: [0, 0.095, -0.085],
        explodeSpace: 'world',
        guideAnchors: [[0, 0, 0.02]],
        calloutAnchor: [0.03, 0.014, -0.024],
        edgeThresholdDeg: 22,
      },
      {
        id: 'head-cowl',
        label: 'Faceted Knight Head Shield & Cyan Optic LED',
        object3D: headCowlGroup,
        explodeOffset: [0, 0.14, 0.05],
        explodeSpace: 'world',
        guideAnchors: [[0, -0.02, -0.02]],
        calloutAnchor: [0, 0.02, 0.024],
        edgeThresholdDeg: 22,
      },
      {
        id: 'shoulder-armor-left',
        label: 'Left Pauldron Armor Shield',
        object3D: leftShield,
        explodeOffset: [-0.12, 0.105, 0.018],
        explodeSpace: 'world',
        guideAnchors: [[0.03, -0.004, -0.006]],
        calloutAnchor: [-0.01, 0.02, 0.02],
        edgeThresholdDeg: 22,
      },
      {
        id: 'shoulder-armor-right',
        label: 'Right Pauldron Armor Shield',
        object3D: rightShield,
        explodeOffset: [0.12, 0.105, 0.018],
        explodeSpace: 'world',
        guideAnchors: [[-0.03, -0.004, -0.006]],
        calloutAnchor: [0.01, 0.02, 0.02],
        edgeThresholdDeg: 22,
      },
      {
        id: 'arm-left',
        label: 'Left Upper Manipulator Arm & Pincer Claw',
        object3D: armLeft,
        explodeOffset: [-0.105, 0.115, 0.065],
        explodeSpace: 'world',
        guideAnchors: [[0.012, 0, 0]],
        calloutAnchor: [-0.036, 0.02, 0.05],
        edgeThresholdDeg: 22,
      },
      {
        id: 'arm-right',
        label: 'Right Upper Manipulator Arm & Pincer Claw',
        object3D: armRight,
        explodeOffset: [0.105, 0.115, 0.065],
        explodeSpace: 'world',
        guideAnchors: [[-0.012, 0, 0]],
        calloutAnchor: [0.036, 0.02, 0.05],
        edgeThresholdDeg: 22,
      },
      {
        id: 'leg-front-left',
        label: 'Front-Left Radial Digitigrade Skid Leg',
        object3D: legFL,
        explodeOffset: [-0.088, 0.028, 0.062],
        guideAnchors: [[-0.015, 0, 0]],
        calloutAnchor: [0.07, -hipHeight * 0.25, 0],
        edgeThresholdDeg: 22,
      },
      {
        id: 'leg-front-right',
        label: 'Front-Right Radial Digitigrade Skid Leg',
        object3D: legFR,
        explodeOffset: [0.088, 0.028, 0.062],
        guideAnchors: [[-0.015, 0, 0]],
        calloutAnchor: [0.07, -hipHeight * 0.25, 0],
        edgeThresholdDeg: 22,
      },
      {
        id: 'leg-rear-left',
        label: 'Rear-Left Radial Digitigrade Skid Leg',
        object3D: legRL,
        explodeOffset: [-0.088, -0.004, -0.068],
        guideAnchors: [[-0.015, 0, 0]],
        calloutAnchor: [0.07, -hipHeight * 0.25, 0],
        edgeThresholdDeg: 22,
      },
      {
        id: 'leg-rear-right',
        label: 'Rear-Right Radial Digitigrade Skid Leg',
        object3D: legRR,
        explodeOffset: [0.088, -0.004, -0.068],
        guideAnchors: [[-0.015, 0, 0]],
        calloutAnchor: [0.07, -hipHeight * 0.25, 0],
        edgeThresholdDeg: 22,
      },
    ]

    return { root, parts }
  },
}
