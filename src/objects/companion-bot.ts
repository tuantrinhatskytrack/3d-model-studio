import * as THREE from 'three'
import {
  createCrossSectionLoft,
  createHollowLatheGeometry,
  createRoundedExtrudeBox,
  createRoundedRectShape,
  createSuperellipseShape,
} from '../core/geometry.ts'
import type { ObjectDefinition, PartSpec } from '../core/types.ts'

/**
 * Welds duplicated vertex normals across a LatheGeometry seam without merging UV coordinates
 * so specular highlights stay continuous without a vertical wrap pinch.
 */
function smoothPeriodicSeamNormals(geom: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = geom.getAttribute('position') as THREE.BufferAttribute | undefined
  const nrm = geom.getAttribute('normal') as THREE.BufferAttribute | undefined
  if (!pos || !nrm) return geom

  const buckets = new Map<string, number[]>()
  const q = (v: number) => Math.round(v * 1e5)
  for (let i = 0; i < pos.count; i++) {
    const key = `${q(pos.getX(i))},${q(pos.getY(i))},${q(pos.getZ(i))}`
    const arr = buckets.get(key)
    if (arr) arr.push(i)
    else buckets.set(key, [i])
  }

  const ni = new THREE.Vector3()
  const nj = new THREE.Vector3()
  const avg = new THREE.Vector3()

  for (const idxs of buckets.values()) {
    if (idxs.length < 2) continue
    for (let a = 0; a < idxs.length; a++) {
      ni.fromBufferAttribute(nrm, idxs[a])
      avg.copy(ni)
      for (let b = 0; b < idxs.length; b++) {
        if (a === b) continue
        nj.fromBufferAttribute(nrm, idxs[b])
        if (ni.dot(nj) > 0.72) avg.add(nj)
      }
      avg.normalize()
      nrm.setXYZ(idxs[a], avg.x, avg.y, avg.z)
    }
  }
  nrm.needsUpdate = true
  return geom
}

/**
 * Ensures all triangles (side walls + top/bottom caps) of a convex lofted shell wind outward.
 */
function ensureOutwardConvexWinding(geom: THREE.BufferGeometry): THREE.BufferGeometry {
  const index = geom.getIndex()
  const pos = geom.getAttribute('position') as THREE.BufferAttribute | undefined
  if (!index || !pos) return geom

  geom.computeBoundingBox()
  const center = new THREE.Vector3()
  geom.boundingBox!.getCenter(center)

  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const ab = new THREE.Vector3()
  const ac = new THREE.Vector3()
  const faceN = new THREE.Vector3()
  const triCenter = new THREE.Vector3()

  for (let i = 0; i < index.count; i += 3) {
    const i0 = index.getX(i)
    const i1 = index.getX(i + 1)
    const i2 = index.getX(i + 2)
    a.fromBufferAttribute(pos, i0)
    b.fromBufferAttribute(pos, i1)
    c.fromBufferAttribute(pos, i2)
    ab.subVectors(b, a)
    ac.subVectors(c, a)
    faceN.crossVectors(ab, ac)
    triCenter.copy(a).add(b).add(c).multiplyScalar(1 / 3).sub(center)
    if (faceN.dot(triCenter) < 0) {
      index.setX(i + 1, i2)
      index.setX(i + 2, i1)
    }
  }
  index.needsUpdate = true
  geom.computeVertexNormals()
  geom.normalizeNormals()
  return geom
}

/**
 * Builds the 4 exact crossed Bezier wing shapes from `skytrack-mission-studio/public/favicon.svg`
 * centered in XY with outer span `tileSize` meters.
 */
export function buildSkyTrackWingShapes(tileSize: number): THREE.Shape[] {
  const sx = (v: number) => ((v - 10) / 20) * tileSize
  const sy = (v: number) => ((10 - v) / 20) * tileSize

  const makeWing = (
    start: [number, number],
    curves: Array<[number, number, number, number, number, number]>
  ): THREE.Shape => {
    const s = new THREE.Shape()
    s.moveTo(sx(start[0]), sy(start[1]))
    for (const c of curves) {
      s.bezierCurveTo(sx(c[0]), sy(c[1]), sx(c[2]), sy(c[3]), sx(c[4]), sy(c[5]))
    }
    s.closePath()
    return s
  }

  // Exact cubic Bezier paths converted from favicon.svg (20x20 viewBox)
  return [
    // Top-left wing
    makeWing([6.26, 10.0], [
      [5.14, 8.7, 2.8, 5.64, 2.8, 4.0],
      [2.8, 3.32, 3.22, 2.9, 3.9, 2.9],
      [5.46, 2.9, 7.88, 4.5, 10.0, 6.26],
      [11.6, 7.6, 13.02, 9.06, 13.74, 10.0],
    ]),
    // Top-right wing
    makeWing([13.74, 10.0], [
      [14.86, 8.7, 17.2, 5.64, 17.2, 4.0],
      [17.2, 3.32, 16.78, 2.9, 16.1, 2.9],
      [14.54, 2.9, 12.12, 4.5, 10.0, 6.26],
      [8.4, 7.6, 6.98, 9.06, 6.26, 10.0],
    ]),
    // Bottom-right wing
    makeWing([13.74, 10.0], [
      [14.86, 11.3, 17.2, 14.36, 17.2, 16.0],
      [17.2, 16.68, 16.78, 17.1, 16.1, 17.1],
      [14.54, 17.1, 12.12, 15.5, 10.0, 13.74],
      [8.4, 12.4, 6.98, 10.94, 6.26, 10.0],
    ]),
    // Bottom-left wing
    makeWing([6.26, 10.0], [
      [5.14, 11.3, 2.8, 14.36, 2.8, 16.0],
      [2.8, 16.68, 3.22, 17.1, 3.9, 17.1],
      [5.46, 17.1, 7.88, 15.5, 10.0, 13.74],
      [11.6, 12.4, 13.02, 10.94, 13.74, 10.0],
    ]),
  ]
}

/**
 * Generates a closed 2D stadium contour in XY for a tracked rover pod:
 * front roller center (+R_shift, 0, rFront), rear roller center (-L_shift, 0, rRear).
 */
function buildTrackProfileShape(
  frontZ: number,
  frontR: number,
  rearZ: number,
  rearR: number,
  frontYOffset = 0,
  rearYOffset = 0
): THREE.Shape {
  const fY = frontYOffset
  const rY = rearYOffset
  const dx = frontZ - rearZ
  const dy = fY - rY
  const dist = Math.hypot(dx, dy)
  const cosB = Math.max(-0.99, Math.min(0.99, (rearR - frontR) / Math.max(1e-4, dist)))
  const baseAngle = Math.atan2(dy, dx)
  const alpha = Math.acos(cosB)

  const aTopFront = baseAngle + alpha
  const aBotFront = baseAngle - alpha
  const aTopRear = baseAngle + alpha
  const aBotRear = baseAngle - alpha

  const shape = new THREE.Shape()
  // Start at top-rear tangent, trace across top to top-front, wrap front arc, flat bottom, wrap rear arc
  const sx = rearZ + Math.cos(aTopRear) * rearR
  const sy = rY + Math.sin(aTopRear) * rearR
  shape.moveTo(sx, sy)
  shape.lineTo(frontZ + Math.cos(aTopFront) * frontR, fY + Math.sin(aTopFront) * frontR)
  shape.absarc(frontZ, fY, frontR, aTopFront, aBotFront, true)
  shape.lineTo(rearZ + Math.cos(aBotRear) * rearR, rY + Math.sin(aBotRear) * rearR)
  shape.absarc(rearZ, rY, rearR, aBotRear, aTopRear + Math.PI * 2, true)
  shape.closePath()
  return shape
}

/**
 * Samples evenly spaced points & outward normals along a 2D closed shape in XY
 * for distributing track tread cleats seamlessly around the pod perimeter.
 */
function sampleClosedLoopPointsAndNormals(
  shape: THREE.Shape,
  count: number
): Array<{ x: number; y: number; nx: number; ny: number; angle: number }> {
  const pts = shape.getSpacedPoints(count * 3)
  const out: Array<{ x: number; y: number; nx: number; ny: number; angle: number }> = []
  for (let i = 0; i < count; i++) {
    const idx = Math.floor((i / count) * (pts.length - 1))
    const pPrev = pts[(idx - 1 + pts.length - 1) % (pts.length - 1)]
    const pCurr = pts[idx]
    const pNext = pts[(idx + 1) % (pts.length - 1)]
    const tx = pNext.x - pPrev.x
    const ty = pNext.y - pPrev.y
    const len = Math.max(1e-6, Math.hypot(tx, ty))
    // Clockwise traversal -> outward normal is (-ty, tx) or (ty, -tx); determine via centroid dot
    let nx = -ty / len
    let ny = tx / len
    if (nx * pCurr.x + ny * pCurr.y < 0) {
      nx = -nx
      ny = -ny
    }
    const angle = Math.atan2(ny, nx)
    out.push({ x: pCurr.x, y: pCurr.y, nx, ny, angle })
  }
  return out
}

export const companionBotDefinition: ObjectDefinition = {
  id: 'companion-bot',
  name: 'Tracked Desktop AI Companion Robot',
  category: 'Autonomous Robotics',
  defaultDimensionsMm: [203, 369, 182],
  defaultView: {
    azimuthDeg: 34,
    elevationDeg: 14,
    blueprintCode: 'COMPANION_BOT_01',
  },
  materialSlots: [
    {
      id: 'shell-pearl',
      label: 'Sculpted Pearl Ceramic Shell',
      preset: 'gloss-polymer',
      color: '#eef2f6',
      metalness: 0.04,
      roughness: 0.16,
      clearcoat: 0.92,
      clearcoatRoughness: 0.08,
      grainScale: 3,
    },
    {
      id: 'chassis-gunmetal',
      label: 'Anodized Dark Alloy Frame',
      preset: 'anodized-aluminum',
      color: '#20242c',
      metalness: 0.72,
      roughness: 0.34,
      grainScale: 5,
    },
    {
      id: 'pod-satin',
      label: 'Satin Side Pod & Visor Core',
      preset: 'matte-polymer',
      color: '#14171d',
      metalness: 0.08,
      roughness: 0.42,
      grainScale: 6,
    },
    {
      id: 'tpu-tread',
      label: 'Vulcanized Rubber Track Treads',
      preset: 'tpu-rubber',
      color: '#16191f',
      metalness: 0.0,
      roughness: 0.86,
      grainScale: 8,
    },
    {
      id: 'machined-silver',
      label: 'CNC Chrome & Steel Pivots',
      preset: 'brushed-silver',
      color: '#b6c0cc',
      metalness: 0.9,
      roughness: 0.24,
      grainScale: 5,
    },
    {
      id: 'led-amber',
      label: 'Emissive Amber Halo Eyes',
      preset: 'emissive-led',
      color: '#ff6a00',
      emissive: '#ff4500',
      emissiveIntensity: 4.4,
      roughness: 0.14,
      grainScale: 2,
    },
    {
      id: 'logo-violet',
      label: 'SkyTrack Chest Logo Tile',
      preset: 'gloss-polymer',
      color: '#7357ff',
      metalness: 0.04,
      roughness: 0.22,
      clearcoat: 0.8,
      clearcoatRoughness: 0.08,
      grainScale: 2,
    },
    {
      id: 'visor-lens',
      label: 'Smoked Optical Visor Glass',
      preset: 'coated-glass',
      color: '#ffffff',
      metalness: 0.02,
      roughness: 0.04,
      transmission: 0.92,
      ior: 1.52,
      thickness: 0.004,
      opacity: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      grainScale: 2,
    },
  ],
  params: [
    {
      id: 'headYawDeg',
      label: 'Head Pan (Yaw)',
      type: 'slider',
      min: -35,
      max: 35,
      step: 1,
      defaultValue: 0,
      unit: 'deg',
    },
    {
      id: 'headTiltDeg',
      label: 'Head Tilt (Pitch)',
      type: 'slider',
      min: -18,
      max: 18,
      step: 1,
      defaultValue: 0,
      unit: 'deg',
    },
    {
      id: 'armPitchDeg',
      label: 'Arm Articulation Angle',
      type: 'slider',
      min: -45,
      max: 65,
      step: 1,
      defaultValue: 6,
      unit: 'deg',
    },
    {
      id: 'eyeScale',
      label: 'OLED Eye Ring Scale',
      type: 'slider',
      min: 0.75,
      max: 1.25,
      step: 0.05,
      defaultValue: 1.0,
      unit: 'x',
    },
    {
      id: 'includeClawTips',
      label: 'Show Articulated Gripper Claws',
      type: 'toggle',
      defaultValue: true,
    },
  ],
  build: ctx => {
    const headYaw = THREE.MathUtils.degToRad(Number(ctx.params.headYawDeg ?? 0))
    const headTilt = THREE.MathUtils.degToRad(Number(ctx.params.headTiltDeg ?? 0))
    const armPitch = THREE.MathUtils.degToRad(Number(ctx.params.armPitchDeg ?? 6))
    const eyeScale = Number(ctx.params.eyeScale ?? 1.0)
    const showClaws = Boolean(ctx.params.includeClawTips ?? true)

    const root = new THREE.Group()
    root.name = 'companion-bot'

    // Key proportions (meters) anchored to 360mm desktop stature
    const trackCenterX = 0.071
    const trackPodW = 0.048
    const frontRollerZ = 0.036
    const frontRollerR = 0.045
    const rearRollerZ = -0.042
    const rearRollerR = 0.039
    const frontRollerY = 0.048
    const rearRollerY = 0.042

    const torsoBaseY = 0.11
    const torsoTopY = 0.228
    const torsoW = 0.142
    const torsoD = 0.132

    const neckBaseY = 0.224
    const headPivotY = 0.244
    const headW = 0.178
    const headH = 0.122
    const headD = 0.156

    // =========================================================================
    // 1. TWIN CATERPILLAR TRACK PODS (Left & Right)
    // =========================================================================
    const trackOuterShape = buildTrackProfileShape(
      frontRollerZ,
      frontRollerR,
      rearRollerZ,
      rearRollerR,
      frontRollerY,
      rearRollerY
    )
    const trackCoreShape = buildTrackProfileShape(
      frontRollerZ,
      frontRollerR - 0.004,
      rearRollerZ,
      rearRollerR - 0.004,
      frontRollerY,
      rearRollerY
    )
    const beltOuterPts = trackOuterShape.getSpacedPoints(120)
    const beltShape = new THREE.Shape(beltOuterPts)
    const beltHolePts = buildTrackProfileShape(
      frontRollerZ,
      frontRollerR - 0.0055,
      rearRollerZ,
      rearRollerR - 0.0055,
      frontRollerY,
      rearRollerY
    )
      .getSpacedPoints(120)
      .reverse()
    beltShape.holes.push(new THREE.Path(beltHolePts))

    const beltGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(beltShape, {
        depth: trackPodW - 0.006,
        bevelEnabled: true,
        bevelSize: 0.0012,
        bevelThickness: 0.0012,
        bevelSegments: 2,
        curveSegments: 24,
      })
    )
    // Rotate extrusion depth (Z) onto X width, keeping profile X->Z (front=+Z), profile Y->Y
    beltGeom.translate(0, 0, -(trackPodW - 0.006) / 2)
    beltGeom.rotateY(-Math.PI / 2)
    beltGeom.computeVertexNormals()

    const podShellGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(trackCoreShape, {
        depth: trackPodW - 0.011,
        bevelEnabled: true,
        bevelSize: 0.0035,
        bevelThickness: 0.004,
        bevelSegments: 3,
        curveSegments: 24,
      })
    )
    podShellGeom.translate(0, 0, -(trackPodW - 0.011) / 2)
    podShellGeom.rotateY(-Math.PI / 2)
    podShellGeom.computeVertexNormals()

    // Track rubber cleat (instanced around stadium perimeter)
    const cleatGeom = createRoundedExtrudeBox(ctx.tracker, trackPodW + 0.002, 0.0026, 0.0062, 0.001, 2, 8)
    const loopSamples = sampleClosedLoopPointsAndNormals(trackOuterShape, 44)

    const wheelCoreGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.031, 0.031, trackPodW - 0.008, 32))
    wheelCoreGeom.rotateZ(Math.PI / 2)

    const buildTrackPod = (side: -1 | 1): THREE.Group => {
      const pod = new THREE.Group()
      pod.name = side === -1 ? 'track-pod-left' : 'track-pod-right'
      pod.position.set(side * trackCenterX, 0, 0)

      const beltMesh = new THREE.Mesh(beltGeom, ctx.mat('tpu-tread'))
      pod.add(beltMesh)

      const coreMesh = new THREE.Mesh(podShellGeom, ctx.mat('pod-satin'))
      pod.add(coreMesh)

      // Drive + Idler inner roller cores
      const frontWheel = new THREE.Mesh(wheelCoreGeom, ctx.mat('chassis-gunmetal'))
      frontWheel.position.set(0, frontRollerY, frontRollerZ)
      pod.add(frontWheel)

      const rearWheel = new THREE.Mesh(wheelCoreGeom, ctx.mat('chassis-gunmetal'))
      rearWheel.position.set(0, rearRollerY, rearRollerZ)
      pod.add(rearWheel)

      // 44 evenly spaced rubber cleats wrapped cleanly along track loop
      const cleatInst = new THREE.InstancedMesh(cleatGeom, ctx.mat('tpu-tread'), loopSamples.length)
      const dummy = new THREE.Object3D()
      loopSamples.forEach((s, idx) => {
        // rotateY(-PI/2) mapped shape X (+frontZ) -> +Z
        dummy.position.set(0, s.y + s.ny * 0.001, s.x + s.nx * 0.001)
        // Orient local +Y (cleat height) along outward normal (ny along Y, nx along Z)
        dummy.rotation.set(Math.atan2(s.nx, s.ny), 0, 0)
        dummy.updateMatrix()
        cleatInst.setMatrixAt(idx, dummy.matrix)
      })
      // Note: beltGeom had rotateY(-PI/2) which maps shape X (+frontZ) -> +Z cleanly!
      cleatInst.instanceMatrix.needsUpdate = true
      pod.add(cleatInst)

      return pod
    }

    const leftTrackPod = buildTrackPod(-1)
    const rightTrackPod = buildTrackPod(1)
    root.add(leftTrackPod, rightTrackPod)

    // =========================================================================
    // 2. LOWER AXLE YOKE & CHASSIS BRIDGE
    // =========================================================================
    const chassisGroup = new THREE.Group()
    chassisGroup.name = 'drive-chassis'

    const axleBarGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.016, 0.016, 0.132, 32))
    axleBarGeom.rotateZ(Math.PI / 2)
    const axleBar = new THREE.Mesh(axleBarGeom, ctx.mat('chassis-gunmetal'))
    axleBar.position.set(0, 0.056, 0.004)
    chassisGroup.add(axleBar)

    const yokeBlockGeom = createRoundedExtrudeBox(ctx.tracker, 0.098, 0.068, 0.088, 0.012, 3, 12)
    const yokeBlock = new THREE.Mesh(yokeBlockGeom, ctx.mat('chassis-gunmetal'))
    yokeBlock.position.set(0, 0.086, -0.002)
    chassisGroup.add(yokeBlock)

    // Machined cooling rib fins under armpits
    const ribPlateGeom = createRoundedExtrudeBox(ctx.tracker, 0.118, 0.0032, 0.064, 0.002, 1, 8)
    for (let r = 0; r < 4; r++) {
      const fin = new THREE.Mesh(ribPlateGeom, ctx.mat('machined-silver'))
      fin.position.set(0, 0.104 + r * 0.006, -0.004)
      chassisGroup.add(fin)
    }

    root.add(chassisGroup)

    // =========================================================================
    // 3. SCULPTED PEARL-WHITE TORSO SHELL + CHEST BADGE
    // =========================================================================
    const torsoGroup = new THREE.Group()
    torsoGroup.name = 'torso-shell'

    // rotationEuler: [+Math.PI/2, 0, 0] ensures bottom-to-top loft rings wind OUTWARD; zero Z skew for top-view symmetry
    const torsoLoftGeom = createCrossSectionLoft(
      ctx.tracker,
      [
        {
          position: [0, torsoBaseY, 0],
          rotationEuler: [Math.PI / 2, 0, 0],
          profile: createSuperellipseShape(torsoW * 0.68, torsoD * 0.68, 4.0, 56),
        },
        {
          position: [0, torsoBaseY + 0.022, 0],
          rotationEuler: [Math.PI / 2, 0, 0],
          profile: createSuperellipseShape(torsoW * 0.96, torsoD * 0.94, 4.3, 56),
        },
        {
          position: [0, torsoBaseY + 0.068, 0],
          rotationEuler: [Math.PI / 2, 0, 0],
          profile: createSuperellipseShape(torsoW, torsoD, 4.4, 56),
        },
        {
          position: [0, torsoTopY - 0.014, 0],
          rotationEuler: [Math.PI / 2, 0, 0],
          profile: createSuperellipseShape(torsoW * 0.96, torsoD * 0.95, 4.3, 56),
        },
        {
          position: [0, torsoTopY, 0],
          rotationEuler: [Math.PI / 2, 0, 0],
          profile: createSuperellipseShape(torsoW * 0.8, torsoD * 0.8, 4.0, 56),
        },
      ],
      { radialSegments: 56, subdivisionsPerSpan: 4 }
    )
    ensureOutwardConvexWinding(torsoLoftGeom)
    const torsoMesh = new THREE.Mesh(torsoLoftGeom, ctx.mat('shell-pearl'))
    torsoGroup.add(torsoMesh)

    // Upper neck collar recessed dark anodized basin (seam rotated rearwards & welded cleanly)
    const collarRimGeom = createHollowLatheGeometry(
      ctx.tracker,
      [
        [0.036, 0.0],
        [0.056, 0.0],
        [0.058, 0.01],
        [0.048, 0.012],
      ],
      0.008,
      { radialSegments: 48, innerBoreRadius: 0.026 }
    )
    collarRimGeom.rotateY(Math.PI)
    smoothPeriodicSeamNormals(collarRimGeom)
    const collarRim = new THREE.Mesh(collarRimGeom, ctx.mat('chassis-gunmetal'))
    collarRim.position.set(0, torsoTopY - 0.008, 0)
    torsoGroup.add(collarRim)

    // Horizontal chest panel seam ring (centered & flush around torso circumference)
    const seamBandGeom = createRoundedExtrudeBox(
      ctx.tracker,
      torsoW * 0.962,
      0.0012,
      torsoD * 0.962,
      0.024,
      1,
      14
    )
    const seamBand = new THREE.Mesh(seamBandGeom, ctx.mat('pod-satin'))
    seamBand.position.set(0, torsoTopY - 0.032, 0)
    torsoGroup.add(seamBand)

    // Shoulder chamfer silver sensor pins
    const shoulderPinGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0045, 0.0045, 0.005, 28))
    shoulderPinGeom.rotateX(Math.PI * 0.32)
    for (const sx of [-1, 1]) {
      const sPin = new THREE.Mesh(shoulderPinGeom, ctx.mat('machined-silver'))
      sPin.position.set(sx * 0.046, torsoTopY - 0.012, torsoD * 0.44)
      torsoGroup.add(sPin)
    }

    // Centered 3D Embossed SkyTrack Chest Emblem (from favicon.svg: rounded #7357FF tile + 4 crisp beveled wing ribbons)
    const chestLogoGroup = new THREE.Group()
    chestLogoGroup.name = 'chest-logo'
    chestLogoGroup.position.set(0, torsoBaseY + 0.062, torsoD * 0.5 - 0.0004)

    const logoSize = 0.028
    const logoTileShape = createRoundedRectShape(logoSize, logoSize, logoSize * 0.25)
    const logoTileGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(logoTileShape, {
        depth: 0.0024,
        bevelEnabled: true,
        bevelSize: 0.0006,
        bevelThickness: 0.0006,
        bevelSegments: 2,
        curveSegments: 16,
      })
    )
    const logoTileMesh = new THREE.Mesh(logoTileGeom, ctx.mat('logo-violet'))
    chestLogoGroup.add(logoTileMesh)

    const wingShapes = buildSkyTrackWingShapes(logoSize)
    wingShapes.forEach((wingShape, idx) => {
      const wingGeom = ctx.tracker.g(
        new THREE.ExtrudeGeometry(wingShape, {
          depth: 0.0009,
          bevelEnabled: true,
          bevelSize: 0.00018,
          bevelThickness: 0.0002,
          bevelSegments: 1,
          curveSegments: 20,
        })
      )
      const wingMesh = new THREE.Mesh(wingGeom, ctx.mat('shell-pearl'))
      // Subtle 0.25mm stagger between crossed diagonals keeps all 4 wing contours distinct in CAD Outline/Blueprint
      wingMesh.position.z = 0.0029 + (idx % 2) * 0.00025
      chestLogoGroup.add(wingMesh)
    })

    torsoGroup.add(chestLogoGroup)

    // Side recessed shoulder pockets bridging torso walls to arms
    const pocketRingGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.029, 0.029, 0.014, 36))
    pocketRingGeom.rotateZ(Math.PI / 2)
    for (const sx of [-1, 1]) {
      const pocket = new THREE.Mesh(pocketRingGeom, ctx.mat('pod-satin'))
      pocket.position.set(sx * (torsoW * 0.5 - 0.002), torsoTopY - 0.044, -0.004)
      torsoGroup.add(pocket)
    }

    root.add(torsoGroup)

    // =========================================================================
    // 4. ARTICULATED MECHANICAL ARMS & CLAWS (Left & Right)
    // =========================================================================
    const shoulderDrumGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.024, 0.024, 0.018, 36))
    shoulderDrumGeom.rotateZ(Math.PI / 2)
    const drumBevelRingGeom = ctx.tracker.g(new THREE.TorusGeometry(0.0185, 0.0022, 16, 36))
    drumBevelRingGeom.rotateY(Math.PI / 2)
    const drumCapGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.011, 0.011, 0.021, 32))
    drumCapGeom.rotateZ(Math.PI / 2)

    const upperLinkGeom = createRoundedExtrudeBox(ctx.tracker, 0.018, 0.048, 0.02, 0.004, 2, 10)
    const elbowPinGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.007, 0.007, 0.022, 28))
    elbowPinGeom.rotateZ(Math.PI / 2)
    const forearmStrutGeom = createRoundedExtrudeBox(ctx.tracker, 0.006, 0.044, 0.015, 0.002, 2, 8)
    const wristBlockGeom = createRoundedExtrudeBox(ctx.tracker, 0.017, 0.016, 0.018, 0.003, 2, 8)
    const fingerGeom = createRoundedExtrudeBox(ctx.tracker, 0.0055, 0.024, 0.0065, 0.0018, 2, 8)

    const buildArm = (side: -1 | 1): THREE.Group => {
      const armPivot = new THREE.Group()
      armPivot.name = side === -1 ? 'arm-left' : 'arm-right'
      armPivot.position.set(side * (torsoW * 0.5 + 0.006), torsoTopY - 0.044, -0.004)
      armPivot.rotation.x = armPitch

      const drum = new THREE.Mesh(shoulderDrumGeom, ctx.mat('chassis-gunmetal'))
      armPivot.add(drum)

      const trimRing = new THREE.Mesh(drumBevelRingGeom, ctx.mat('machined-silver'))
      trimRing.position.x = side * 0.0085
      armPivot.add(trimRing)

      const cap = new THREE.Mesh(drumCapGeom, ctx.mat('pod-satin'))
      armPivot.add(cap)

      // Upper arm angled backward-down smoothly
      const upperArm = new THREE.Mesh(upperLinkGeom, ctx.mat('chassis-gunmetal'))
      upperArm.position.set(side * 0.004, -0.026, -0.004)
      upperArm.rotation.x = 0.22
      armPivot.add(upperArm)

      // Elbow joint
      const elbow = new THREE.Mesh(elbowPinGeom, ctx.mat('machined-silver'))
      elbow.position.set(side * 0.004, -0.048, -0.01)
      armPivot.add(elbow)

      // Twin machined forearm struts angling slightly forward
      for (const offset of [-0.005, 0.005]) {
        const strut = new THREE.Mesh(forearmStrutGeom, ctx.mat('chassis-gunmetal'))
        strut.position.set(side * 0.004 + offset, -0.072, -0.004)
        strut.rotation.x = -0.24
        armPivot.add(strut)
      }

      if (showClaws) {
        const wrist = new THREE.Mesh(wristBlockGeom, ctx.mat('pod-satin'))
        wrist.position.set(side * 0.004, -0.095, 0.002)
        armPivot.add(wrist)

        // Three articulated gripper fingers curving lightly inward toward track
        const fingerOffsets: Array<[number, number, number]> = [
          [0, 0.005, 0.2],
          [-0.0055, -0.004, -0.18],
          [0.0055, -0.004, -0.18],
        ]
        for (const [fx, fz, fAngleX] of fingerOffsets) {
          const finger = new THREE.Mesh(fingerGeom, ctx.mat('machined-silver'))
          finger.position.set(side * 0.004 + fx, -0.112, 0.002 + fz)
          finger.rotation.x = fAngleX
          armPivot.add(finger)
        }
      }

      return armPivot
    }

    const leftArm = buildArm(-1)
    const rightArm = buildArm(1)
    root.add(leftArm, rightArm)

    // =========================================================================
    // 5. RIBBED GIMBAL NECK COLLAR
    // =========================================================================
    const neckGroup = new THREE.Group()
    neckGroup.name = 'neck-gimbal'

    const neckGeom = createHollowLatheGeometry(
      ctx.tracker,
      [
        [0.046, 0.0],
        [0.049, 0.004],
        [0.044, 0.008],
        [0.049, 0.012],
        [0.044, 0.016],
        [0.049, 0.02],
        [0.045, 0.024],
      ],
      0.008,
      { radialSegments: 56, innerBoreRadius: 0.024 }
    )
    neckGeom.rotateY(Math.PI)
    smoothPeriodicSeamNormals(neckGeom)
    const neckMesh = new THREE.Mesh(neckGeom, ctx.mat('chassis-gunmetal'))
    neckMesh.position.set(0, neckBaseY, 0)
    neckGroup.add(neckMesh)

    const neckPistonGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.024, 0.024, 0.032, 32))
    const neckPiston = new THREE.Mesh(neckPistonGeom, ctx.mat('machined-silver'))
    neckPiston.position.set(0, neckBaseY + 0.015, 0)
    neckGroup.add(neckPiston)

    root.add(neckGroup)

    // =========================================================================
    // 6. EXPRESSIVE SQUIRCLE HEAD + VISOR + HALO EYES + EAR CUPS
    // =========================================================================
    const headPivot = new THREE.Group()
    headPivot.name = 'head-assembly'
    headPivot.position.set(0, headPivotY, 0)
    headPivot.rotation.order = 'YXZ'
    headPivot.rotation.y = headYaw
    headPivot.rotation.x = headTilt

    // 6a. Pearl-white rounded squircle head shell
    const headShellGroup = new THREE.Group()
    headShellGroup.name = 'head-shell'

    // rotationEuler: [+Math.PI/2, 0, 0] ensures bottom-to-top loft rings wind OUTWARD; centered at z=0 for top-view symmetry
    const headLoftGeom = createCrossSectionLoft(
      ctx.tracker,
      [
        {
          position: [0, 0.002, 0],
          rotationEuler: [Math.PI / 2, 0, 0],
          profile: createSuperellipseShape(headW * 0.62, headD * 0.62, 4.0, 64),
        },
        {
          position: [0, 0.018, 0],
          rotationEuler: [Math.PI / 2, 0, 0],
          profile: createSuperellipseShape(headW * 0.94, headD * 0.93, 4.4, 64),
        },
        {
          position: [0, headH * 0.5, 0],
          rotationEuler: [Math.PI / 2, 0, 0],
          profile: createSuperellipseShape(headW, headD, 4.6, 64),
        },
        {
          position: [0, headH - 0.018, 0],
          rotationEuler: [Math.PI / 2, 0, 0],
          profile: createSuperellipseShape(headW * 0.94, headD * 0.93, 4.4, 64),
        },
        {
          position: [0, headH, 0],
          rotationEuler: [Math.PI / 2, 0, 0],
          profile: createSuperellipseShape(headW * 0.62, headD * 0.62, 4.0, 64),
        },
      ],
      { radialSegments: 64, subdivisionsPerSpan: 5 }
    )
    ensureOutwardConvexWinding(headLoftGeom)
    const headShellMesh = new THREE.Mesh(headLoftGeom, ctx.mat('shell-pearl'))
    headShellGroup.add(headShellMesh)

    // Subtle wrap-around lower cheek & upper crown panel seam rings (centered z=0 to align symmetrically)
    const cheekSeamGeom = createRoundedExtrudeBox(
      ctx.tracker,
      headW * 0.9,
      0.0012,
      headD * 0.87,
      0.036,
      1,
      14
    )
    const lowerCheekSeam = new THREE.Mesh(cheekSeamGeom, ctx.mat('pod-satin'))
    lowerCheekSeam.position.set(0, 0.022, 0)
    headShellGroup.add(lowerCheekSeam)

    // Hollow upper crown perimeter seam loop (keeps top pearl cap pure white instead of solid black fill)
    const crownOuterPts = createSuperellipseShape(headW * 0.87, headD * 0.85, 4.2, 48).getPoints(48)
    const crownRingShape = new THREE.Shape(crownOuterPts)
    const crownInnerHole = createSuperellipseShape(headW * 0.845, headD * 0.825, 4.2, 48)
      .getPoints(48)
      .reverse()
    crownRingShape.holes.push(new THREE.Path(crownInnerHole))
    const crownSeamGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(crownRingShape, {
        depth: 0.0014,
        bevelEnabled: false,
        curveSegments: 24,
      })
    )
    crownSeamGeom.rotateX(-Math.PI / 2)
    const upperCrownSeam = new THREE.Mesh(crownSeamGeom, ctx.mat('pod-satin'))
    upperCrownSeam.position.set(0, headH - 0.014, 0)
    headShellGroup.add(upperCrownSeam)

    headPivot.add(headShellGroup)

    // 6b. Recessed OLED Face Backing & Luminous Amber Halo Ring Eyes
    const visorDisplayGroup = new THREE.Group()
    visorDisplayGroup.name = 'visor-display'

    const visorShape = createSuperellipseShape(0.122, 0.078, 3.6, 56)
    const visorBackingGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(visorShape, {
        depth: 0.012,
        bevelEnabled: true,
        bevelSize: 0.0022,
        bevelThickness: 0.0022,
        bevelSegments: 2,
        curveSegments: 28,
      })
    )
    visorBackingGeom.translate(0, 0, -0.006)
    visorBackingGeom.computeVertexNormals()
    const visorBacking = new THREE.Mesh(visorBackingGeom, ctx.mat('pod-satin'))
    visorBacking.position.set(0, headH * 0.5, headD * 0.478)
    visorDisplayGroup.add(visorBacking)

    // Outer Halo & Inner Core Amber Ring Eyes
    const outerHaloGeom = ctx.tracker.g(new THREE.TorusGeometry(0.019 * eyeScale, 0.003, 20, 48))
    const innerCoreGeom = ctx.tracker.g(new THREE.TorusGeometry(0.019 * eyeScale, 0.0013, 16, 48))
    const eyeIrisWellGeom = ctx.tracker.g(new THREE.CircleGeometry(0.017 * eyeScale, 36))

    for (const ex of [-0.030, 0.030]) {
      const eyeGroup = new THREE.Group()
      eyeGroup.position.set(ex, headH * 0.522, headD * 0.5 + 0.0056)

      const well = new THREE.Mesh(eyeIrisWellGeom, ctx.mat('pod-satin'))
      well.position.z = -0.0005
      eyeGroup.add(well)

      const halo = new THREE.Mesh(outerHaloGeom, ctx.mat('led-amber'))
      eyeGroup.add(halo)

      const core = new THREE.Mesh(innerCoreGeom, ctx.mat('led-amber'))
      core.position.z = 0.0008
      eyeGroup.add(core)

      visorDisplayGroup.add(eyeGroup)
    }

    // Tiny glowing amber chin status LED dot
    const chinLedGeom = ctx.tracker.g(new THREE.SphereGeometry(0.0025, 18, 14))
    const chinLed = new THREE.Mesh(chinLedGeom, ctx.mat('led-amber'))
    chinLed.position.set(0, headH * 0.258, headD * 0.5 + 0.0056)
    visorDisplayGroup.add(chinLed)

    headPivot.add(visorDisplayGroup)

    // 6c. Smoked Anti-Glare Optical Glass Faceplate (transparent-shell for Blueprint/Outline HLR)
    const visorGlassGroup = new THREE.Group()
    visorGlassGroup.name = 'visor-glass'
    const visorGlassGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(visorShape, {
        depth: 0.002,
        bevelEnabled: true,
        bevelSize: 0.001,
        bevelThickness: 0.001,
        bevelSegments: 2,
        curveSegments: 28,
      })
    )
    const visorGlassMesh = new THREE.Mesh(visorGlassGeom, ctx.mat('visor-lens'))
    visorGlassMesh.position.set(0, headH * 0.5, headD * 0.5 + 0.0075)
    visorGlassGroup.add(visorGlassMesh)
    headPivot.add(visorGlassGroup)

    // 6d. Dual Side Acoustic Ear Sensor Cups
    const earPodsGroup = new THREE.Group()
    earPodsGroup.name = 'ear-pods'

    const earCupRingGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.036, 0.038, 0.012, 40))
    earCupRingGeom.rotateZ(Math.PI / 2)
    const earInnerDomeGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.025, 0.027, 0.014, 36))
    earInnerDomeGeom.rotateZ(Math.PI / 2)
    const earBridgeGeom = createRoundedExtrudeBox(ctx.tracker, 0.017, 0.0055, 0.054, 0.002, 2, 10)
    const earSlitGeom = createRoundedExtrudeBox(ctx.tracker, 0.015, 0.014, 0.0025, 0.001, 1, 6)

    for (const sx of [-1, 1]) {
      const ear = new THREE.Group()
      ear.position.set(sx * (headW * 0.5 - 0.001), headH * 0.5, 0.0)

      const ring = new THREE.Mesh(earCupRingGeom, ctx.mat('pod-satin'))
      ear.add(ring)

      const inner = new THREE.Mesh(earInnerDomeGeom, ctx.mat('chassis-gunmetal'))
      inner.position.x = sx * 0.0025
      ear.add(inner)

      const bridge = new THREE.Mesh(earBridgeGeom, ctx.mat('pod-satin'))
      bridge.position.x = sx * 0.0035
      ear.add(bridge)

      // Upper & lower vertical grille vents
      for (const vz of [-0.01, -0.003, 0.004, 0.011]) {
        const slit = new THREE.Mesh(earSlitGeom, ctx.mat('machined-silver'))
        slit.position.set(sx * 0.0035, 0.011, vz)
        ear.add(slit)
      }

      earPodsGroup.add(ear)
    }

    headPivot.add(earPodsGroup)
    root.add(headPivot)

    // =========================================================================
    // 7. PART REGISTRY WITH HIERARCHY-AWARE EXPLODE OFFSETS & CALLOUTS
    // =========================================================================
    const parts: PartSpec[] = [
      {
        id: 'track-pod-left',
        label: 'Left Caterpillar Track Pod',
        object3D: leftTrackPod,
        explodeOffset: [-0.048, -0.015, 0],
        guideAnchors: [[0.02, frontRollerY, frontRollerZ]],
        calloutAnchor: [-trackPodW / 2 - 0.002, frontRollerY, frontRollerZ + 0.015],
        edgeThresholdDeg: 22,
      },
      {
        id: 'track-pod-right',
        label: 'Right Caterpillar Track Pod',
        object3D: rightTrackPod,
        explodeOffset: [0.048, -0.015, 0],
        guideAnchors: [[-0.02, frontRollerY, frontRollerZ]],
        calloutAnchor: [trackPodW / 2 + 0.002, frontRollerY, frontRollerZ + 0.015],
        edgeThresholdDeg: 22,
      },
      {
        id: 'drive-chassis',
        label: 'Drive Axle & Cooling Chassis',
        object3D: chassisGroup,
        explodeOffset: [0, -0.04, 0],
        guideAnchors: [[0, 0.095, 0]],
        calloutAnchor: [0.055, 0.108, 0.025],
        edgeThresholdDeg: 22,
      },
      {
        id: 'torso-shell',
        label: 'Sculpted Pearl Torso Shell',
        object3D: torsoGroup,
        explodeOffset: [0, 0, 0],
        calloutAnchor: [torsoW * 0.45, torsoTopY - 0.028, torsoD * 0.46],
        edgeThresholdDeg: 24,
      },
      {
        id: 'chest-logo',
        label: 'SkyTrack Chest Emblem',
        object3D: chestLogoGroup,
        explodeOffset: [0, 0, 0.032],
        guideAnchors: [[0, 0, 0]],
        calloutAnchor: [0, 0, 0.004],
        edgeThresholdDeg: 16,
      },
      {
        id: 'arm-left',
        label: 'Left Servo Arm & Gripper',
        object3D: leftArm,
        explodeOffset: [-0.068, 0, 0],
        guideAnchors: [[0.01, 0, 0]],
        calloutAnchor: [-0.014, -0.06, 0],
        edgeThresholdDeg: 22,
      },
      {
        id: 'arm-right',
        label: 'Right Servo Arm & Gripper',
        object3D: rightArm,
        explodeOffset: [0.068, 0, 0],
        guideAnchors: [[-0.01, 0, 0]],
        calloutAnchor: [0.014, -0.06, 0],
        edgeThresholdDeg: 22,
      },
      {
        id: 'neck-gimbal',
        label: 'Multi-Ring Gimbal Neck',
        object3D: neckGroup,
        explodeOffset: [0, 0.042, 0],
        guideAnchors: [[0, neckBaseY + 0.012, 0]],
        calloutAnchor: [0.048, neckBaseY + 0.012, 0],
        edgeThresholdDeg: 22,
      },
      {
        id: 'head-shell',
        label: 'Squircle Helmet Shell',
        object3D: headShellGroup,
        explodeOffset: [0, 0.09, 0],
        explodeSpace: 'local',
        guideAnchors: [[0, 0.005, 0]],
        calloutAnchor: [-headW * 0.44, headH * 0.78, headD * 0.35],
        edgeThresholdDeg: 24,
      },
      {
        id: 'visor-display',
        label: 'Dual Amber Halo Eye OLED',
        object3D: visorDisplayGroup,
        explodeOffset: [0, 0.09, 0.052],
        explodeSpace: 'local',
        guideAnchors: [[0, headH * 0.5, headD * 0.48]],
        calloutAnchor: [0.031, headH * 0.52, headD * 0.5 + 0.008],
        edgeThresholdDeg: 22,
      },
      {
        id: 'visor-glass',
        label: 'Smoked Optical Visor Lens',
        object3D: visorGlassGroup,
        technicalRole: 'transparent-shell',
        explodeOffset: [0, 0.09, 0.11],
        explodeSpace: 'local',
        guideAnchors: [[0, headH * 0.5, headD * 0.5 + 0.01]],
        calloutAnchor: [-0.045, headH * 0.45, headD * 0.5 + 0.012],
        edgeThresholdDeg: 22,
      },
      {
        id: 'ear-pods',
        label: 'Acoustic Side Sensor Cups',
        object3D: earPodsGroup,
        explodeOffset: [0, 0.09, 0],
        explodeSpace: 'local',
        calloutAnchor: [headW * 0.5 + 0.012, headH * 0.5, 0],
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
