import * as THREE from 'three'
import { createRoundedExtrudeBox } from '../core/geometry.ts'
import type { ObjectDefinition, PartSpec } from '../core/types.ts'

// Compact Small-Viewport LOD of ALLXF Z-9A (143 x 203 x 172 mm, meters: 1.0 = 1m)
// Designed for crisp Blueprint / Outline readability at ~130-180 px card sizes without sub-pixel aliasing.
const PITCH_AXIS_Y = 0.045
const POD_W = 0.104
const POD_H = 0.090
const POD_REAR_Z = -0.042
const POD_FRONT_Z = 0.056

const YOKE_CROSS_FRONT_Z = -0.062
const YOKE_CROSS_REAR_Z = -0.072
const YOKE_ARM_INNER_X = 0.0575
const YOKE_ARM_OUTER_X = 0.0665

const ROLL_DRUM_FRONT_Z = -0.071
const ROLL_DRUM_REAR_Z = -0.104

const YAW_DRUM_BOTTOM_Y = 0.130
const YAW_DRUM_TOP_Y = 0.152
const TOP_MOUNT_BASE_Y = 0.152
const TOP_MOUNT_TOP_Y = 0.160

function createChamferRectShape(width: number, height: number, chamfer: number): THREE.Shape {
  const hw = width * 0.5
  const hh = height * 0.5
  const c = Math.min(chamfer, hw * 0.46, hh * 0.46)
  const s = new THREE.Shape()
  s.moveTo(-hw + c, -hh)
  s.lineTo(hw - c, -hh)
  s.lineTo(hw, -hh + c)
  s.lineTo(hw, hh - c)
  s.lineTo(hw - c, hh)
  s.lineTo(-hw + c, hh)
  s.lineTo(-hw, hh - c)
  s.lineTo(-hw, -hh + c)
  s.closePath()
  return s
}

function createCirclePath(cx: number, cy: number, radius: number, segs = 32): THREE.Path {
  const p = new THREE.Path()
  for (let i = 0; i <= segs; i++) {
    const a = -(i / segs) * Math.PI * 2
    const x = cx + Math.cos(a) * radius
    const y = cy + Math.sin(a) * radius
    if (i === 0) p.moveTo(x, y)
    else p.lineTo(x, y)
  }
  return p
}

function numParam(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

export const gimbalCameraCompactDefinition: ObjectDefinition = {
  id: 'gimbal-camera-compact',
  name: 'Multi-Sensor UAV Gimbal Camera (Z-9A Compact LOD)',
  category: 'Aerial Payload & Optics',
  defaultDimensionsMm: [143, 160, 172],
  defaultView: {
    azimuthDeg: 34,
    elevationDeg: 18,
    blueprintCode: 'SKYTRACK_GIMBAL_Z9A_COMPACT',
  },
  materialSlots: [
    {
      id: 'cnc-chassis',
      label: 'Anodized CNC Aluminum Frame',
      preset: 'anodized-aluminum',
      color: '#2a2e34',
      metalness: 0.78,
      roughness: 0.34,
      grainScale: 5,
    },
    {
      id: 'bezel-alloy',
      label: 'Front Faceplate & Motor Housings',
      preset: 'anodized-aluminum',
      color: '#373c44',
      metalness: 0.70,
      roughness: 0.39,
      grainScale: 6,
    },
    {
      id: 'optical-baffle',
      label: 'Matte Optical Chamber Baffle',
      preset: 'matte-polymer',
      color: '#14171c',
      metalness: 0.05,
      roughness: 0.76,
      grainScale: 8,
    },
    {
      id: 'eo-optics',
      label: 'EO Zoom Coated Objective Glass',
      preset: 'coated-glass',
      color: '#243b55',
      metalness: 0.12,
      roughness: 0.06,
      clearcoat: 1.0,
      opacity: 1.0,
      ior: 1.52,
    },
  ],
  params: [
    {
      id: 'pitchDeg',
      label: 'Pitch Angle',
      type: 'slider',
      min: -90,
      max: 45,
      step: 1,
      defaultValue: 0,
      unit: 'deg',
    },
    {
      id: 'rollDeg',
      label: 'Roll Angle',
      type: 'slider',
      min: -45,
      max: 45,
      step: 1,
      defaultValue: 0,
      unit: 'deg',
    },
    {
      id: 'yawDeg',
      label: 'Yaw Angle',
      type: 'slider',
      min: -180,
      max: 180,
      step: 1,
      defaultValue: 0,
      unit: 'deg',
    },
  ],
  build(ctx) {
    const tracker = ctx.tracker
    const pitchDeg = numParam(ctx.params.pitchDeg, 0)
    const rollDeg = numParam(ctx.params.rollDeg, 0)
    const yawDeg = numParam(ctx.params.yawDeg, 0)

    const chassisMat = ctx.mat('cnc-chassis')
    const bezelMat = ctx.mat('bezel-alloy')
    const baffleMat = ctx.mat('optical-baffle')
    const eoGlassMat = ctx.mat('eo-optics')

    const root = new THREE.Group()
    root.name = 'gimbal-camera-compact-root'
    const parts: PartSpec[] = []

    // =========================================================================
    // 1. FLAT TOP MOUNTING BASE PLATE (no dampers or Skyport cage above)
    // =========================================================================
    const topMountGroup = new THREE.Group()
    topMountGroup.name = 'top-mount-plate'

    const mountPlateShape = createChamferRectShape(0.076, 0.076, 0.011)
    const mountPlateGeom = tracker.g(
      new THREE.ExtrudeGeometry(mountPlateShape, {
        depth: 0.0055,
        bevelEnabled: false,
        curveSegments: 10,
      })
    )
    mountPlateGeom.rotateX(Math.PI / 2)
    const mountPlate = new THREE.Mesh(mountPlateGeom, bezelMat)
    mountPlate.position.set(0, TOP_MOUNT_TOP_Y - 0.001, 0)
    topMountGroup.add(mountPlate)

    const yawStatorFlange = new THREE.Mesh(
      tracker.g(new THREE.CylinderGeometry(0.024, 0.024, 0.007, 36)),
      chassisMat
    )
    yawStatorFlange.position.set(0, TOP_MOUNT_BASE_Y + 0.0005, 0)
    topMountGroup.add(yawStatorFlange)

    root.add(topMountGroup)
    parts.push({
      id: 'top-mount-plate',
      label: 'Top Mounting Base Plate',
      object3D: topMountGroup,
      materialSlot: 'bezel-alloy',
      explodeOffset: [0, 0.024, 0],
      explodeSpace: 'world',
      guideAnchors: [[0, TOP_MOUNT_BASE_Y, 0]],
      calloutAnchor: [0.036, TOP_MOUNT_TOP_Y - 0.002, 0.028],
    })

    // =========================================================================
    // 3. YAW AXIS PIVOT + CLEAN BEVEL-FREE BROKEN-LINE SUPPORT ARM
    // =========================================================================
    const yawPivot = new THREE.Group()
    yawPivot.name = 'yaw-pivot'
    yawPivot.position.set(0, YAW_DRUM_BOTTOM_Y, 0)
    yawPivot.rotation.y = THREE.MathUtils.degToRad(yawDeg)
    root.add(yawPivot)

    const yawArmGroup = new THREE.Group()
    yawArmGroup.name = 'yaw-motor-arm'

    const yawDrum = new THREE.Mesh(
      tracker.g(
        new THREE.CylinderGeometry(0.0238, 0.0238, YAW_DRUM_TOP_Y - YAW_DRUM_BOTTOM_Y, 36)
      ),
      chassisMat
    )
    yawDrum.position.set(0, (YAW_DRUM_TOP_Y - YAW_DRUM_BOTTOM_Y) * 0.5, 0)
    yawArmGroup.add(yawDrum)

    const rollRelY = PITCH_AXIS_Y - YAW_DRUM_BOTTOM_Y // -0.085 m
    const armShape = new THREE.Shape()
    armShape.moveTo(0.006, 0.015)
    armShape.lineTo(-0.052, 0.015)
    armShape.lineTo(-0.097, rollRelY + 0.016)
    armShape.lineTo(-0.097, rollRelY - 0.012)
    armShape.lineTo(-0.081, rollRelY - 0.012)
    armShape.lineTo(-0.049, 0.001)
    armShape.lineTo(0.006, 0.001)
    armShape.closePath()

    const armGeom = tracker.g(
      new THREE.ExtrudeGeometry(armShape, {
        depth: 0.022,
        bevelEnabled: false,
      })
    )
    armGeom.rotateY(-Math.PI / 2)
    armGeom.translate(0.011, 0, 0)
    const yawArmMesh = new THREE.Mesh(armGeom, chassisMat)
    yawArmGroup.add(yawArmMesh)

    const rollDrumLen = ROLL_DRUM_FRONT_Z - ROLL_DRUM_REAR_Z
    const rollStator = new THREE.Mesh(
      tracker.g(new THREE.CylinderGeometry(0.023, 0.023, rollDrumLen, 36)).rotateX(Math.PI / 2),
      chassisMat
    )
    rollStator.position.set(0, rollRelY, (ROLL_DRUM_FRONT_Z + ROLL_DRUM_REAR_Z) * 0.5)
    yawArmGroup.add(rollStator)

    yawPivot.add(yawArmGroup)
    parts.push({
      id: 'yaw-motor-arm',
      label: 'Yaw Motor & Swept Support Arm',
      object3D: yawArmGroup,
      materialSlot: 'cnc-chassis',
      explodeOffset: [0, -0.008, -0.052],
      explodeSpace: 'local',
      guideAnchors: [[0, YAW_DRUM_TOP_Y - YAW_DRUM_BOTTOM_Y, 0]],
      calloutAnchor: [0.013, -0.032, -0.072],
    })

    // =========================================================================
    // 4. ROLL AXIS PIVOT + CLEAN BEVEL-FREE U-YOKE & PITCH CAPS
    // =========================================================================
    const rollPivot = new THREE.Group()
    rollPivot.name = 'roll-pivot'
    rollPivot.position.set(0, rollRelY, 0)
    rollPivot.rotation.z = THREE.MathUtils.degToRad(rollDeg)
    yawPivot.add(rollPivot)

    const yokeGroup = new THREE.Group()
    yokeGroup.name = 'roll-motor-yoke'

    const rollRotorShaft = new THREE.Mesh(
      tracker.g(new THREE.CylinderGeometry(0.016, 0.016, 0.010, 32)).rotateX(Math.PI / 2),
      bezelMat
    )
    rollRotorShaft.position.set(0, 0, ROLL_DRUM_FRONT_Z + 0.002)
    yokeGroup.add(rollRotorShaft)

    const uShape = new THREE.Shape()
    uShape.moveTo(-YOKE_ARM_OUTER_X, 0.004)
    uShape.lineTo(-YOKE_ARM_INNER_X, 0.004)
    uShape.lineTo(-YOKE_ARM_INNER_X, YOKE_CROSS_FRONT_Z + 0.007)
    uShape.lineTo(-YOKE_ARM_INNER_X + 0.007, YOKE_CROSS_FRONT_Z)
    uShape.lineTo(YOKE_ARM_INNER_X - 0.007, YOKE_CROSS_FRONT_Z)
    uShape.lineTo(YOKE_ARM_INNER_X, YOKE_CROSS_FRONT_Z + 0.007)
    uShape.lineTo(YOKE_ARM_INNER_X, 0.004)
    uShape.lineTo(YOKE_ARM_OUTER_X, 0.004)
    uShape.lineTo(YOKE_ARM_OUTER_X, YOKE_CROSS_REAR_Z + 0.009)
    uShape.lineTo(YOKE_ARM_OUTER_X - 0.009, YOKE_CROSS_REAR_Z)
    uShape.lineTo(-YOKE_ARM_OUTER_X + 0.009, YOKE_CROSS_REAR_Z)
    uShape.lineTo(-YOKE_ARM_OUTER_X, YOKE_CROSS_REAR_Z + 0.009)
    uShape.closePath()

    const yokeGeom = tracker.g(
      new THREE.ExtrudeGeometry(uShape, {
        depth: 0.017,
        bevelEnabled: false,
      })
    )
    yokeGeom.rotateX(Math.PI / 2)
    yokeGeom.translate(0, 0.0085, 0)
    const yokeMesh = new THREE.Mesh(yokeGeom, chassisMat)
    yokeGroup.add(yokeMesh)

    const yokeHubBlock = new THREE.Mesh(
      createRoundedExtrudeBox(tracker, 0.036, 0.022, 0.012, 0.0015, 1, 8),
      bezelMat
    )
    yokeHubBlock.position.set(0, 0, (YOKE_CROSS_REAR_Z + ROLL_DRUM_FRONT_Z) * 0.5)
    yokeGroup.add(yokeHubBlock)

    rollPivot.add(yokeGroup)
    parts.push({
      id: 'roll-motor-yoke',
      label: 'Roll Shaft & U-Yoke Bracket',
      object3D: yokeGroup,
      materialSlot: 'cnc-chassis',
      explodeOffset: [0, 0, -0.028],
      explodeSpace: 'local',
      guideAnchors: [[0, 0, YOKE_CROSS_REAR_Z]],
      calloutAnchor: [YOKE_ARM_OUTER_X, 0.004, -0.044],
    })

    for (const side of [-1, 1] as const) {
      const capGroup = new THREE.Group()
      capGroup.name = side === 1 ? 'pitch-cap-left' : 'pitch-cap-right'

      // Single clean stepped pitch motor drum (±57.5 -> ±71.5 mm)
      const capOuter = new THREE.Mesh(
        tracker.g(new THREE.CylinderGeometry(0.0205, 0.0205, 0.008, 36)).rotateZ(Math.PI / 2),
        bezelMat
      )
      capOuter.position.set(side * 0.0675, 0, 0)
      capGroup.add(capOuter)

      const capCenter = new THREE.Mesh(
        tracker.g(new THREE.CylinderGeometry(0.004, 0.004, 0.002, 20)).rotateZ(Math.PI / 2),
        baffleMat
      )
      capCenter.position.set(side * 0.0715, 0, 0)
      capGroup.add(capCenter)

      rollPivot.add(capGroup)
      parts.push({
        id: side === 1 ? 'pitch-cap-left' : 'pitch-cap-right',
        label: side === 1 ? 'Left Pitch Motor Cap' : 'Right Pitch Motor Cap',
        object3D: capGroup,
        materialSlot: 'bezel-alloy',
        explodeOffset: [side * 0.026, 0, -0.028],
        explodeSpace: 'local',
        guideAnchors: [[side * 0.066, 0, 0]],
        calloutAnchor: side === 1 ? [0.0715, 0, 0] : undefined,
      })
    }

    // =========================================================================
    // 5. PITCH AXIS PIVOT + MONOLITHIC POD BODY & SIMPLIFIED FRONT OPTICS
    // =========================================================================
    const pitchPivot = new THREE.Group()
    pitchPivot.name = 'pitch-pivot'
    pitchPivot.rotation.x = -THREE.MathUtils.degToRad(pitchDeg)
    rollPivot.add(pitchPivot)

    // 5A. Monolithic Chamfered Pod Housing (single closed hull — zero split seam or hollow bottom bleed)
    const podGroup = new THREE.Group()
    podGroup.name = 'pod-chassis'

    const podLen = POD_FRONT_Z - POD_REAR_Z // 98 mm
    const podBody = new THREE.Mesh(
      createRoundedExtrudeBox(tracker, POD_W, POD_H, podLen, 0.0055, 1, 10),
      chassisMat
    )
    podBody.position.set(0, 0, (POD_FRONT_Z + POD_REAR_Z) * 0.5)
    podGroup.add(podBody)

    for (const s of [-1, 1] as const) {
      const sideBoss = new THREE.Mesh(
        createRoundedExtrudeBox(tracker, 0.006, 0.044, 0.044, 0.002, 1, 8),
        bezelMat
      )
      sideBoss.position.set(s * (POD_W * 0.5 + 0.0015), 0, 0)
      podGroup.add(sideBoss)

      const pitchHub = new THREE.Mesh(
        tracker.g(new THREE.CylinderGeometry(0.017, 0.017, 0.012, 32)).rotateZ(Math.PI / 2),
        chassisMat
      )
      pitchHub.position.set(s * 0.056, 0, 0)
      podGroup.add(pitchHub)
    }

    pitchPivot.add(podGroup)
    parts.push({
      id: 'pod-chassis',
      label: 'CNC Pod Housing & Pitch Hubs',
      object3D: podGroup,
      materialSlot: 'cnc-chassis',
      explodeOffset: [0, 0, 0],
      explodeSpace: 'local',
      calloutAnchor: [-POD_W * 0.5, 0.028, 0.02],
    })

    // 5B. Single Centered Optical Camera Lens (EO_X = 0, EO_Y = 0)
    const opticsGroup = new THREE.Group()
    opticsGroup.name = 'optical-lenses'

    const LENS_R_OUTER = 0.029
    const LENS_R_INNER = 0.0205

    const lensBarrel = new THREE.Mesh(
      tracker.g(new THREE.CylinderGeometry(LENS_R_OUTER, LENS_R_OUTER, 0.0045, 40)).rotateX(Math.PI / 2),
      baffleMat
    )
    lensBarrel.position.set(0, 0, POD_FRONT_Z + 0.0015)
    opticsGroup.add(lensBarrel)

    const innerApertureRing = new THREE.Mesh(
      tracker.g(new THREE.CylinderGeometry(LENS_R_INNER, LENS_R_INNER, 0.0055, 36)).rotateX(Math.PI / 2),
      bezelMat
    )
    innerApertureRing.position.set(0, 0, POD_FRONT_Z + 0.003)
    opticsGroup.add(innerApertureRing)

    const eoLensShape = tracker.g(
      new THREE.SphereGeometry(0.0185, 32, 18, 0, Math.PI * 2, 0, 0.65)
    )
    eoLensShape.rotateX(Math.PI / 2)
    eoLensShape.scale(1, 1, 0.34)
    eoLensShape.computeVertexNormals()
    const eoFrontLens = new THREE.Mesh(eoLensShape, eoGlassMat)
    eoFrontLens.position.set(0, 0, POD_FRONT_Z + 0.0042)
    opticsGroup.add(eoFrontLens)

    pitchPivot.add(opticsGroup)
    parts.push({
      id: 'optical-lenses',
      label: 'Primary Camera Lens Assembly',
      object3D: opticsGroup,
      materialSlot: 'eo-optics',
      explodeOffset: [0, 0, 0.032],
      explodeSpace: 'local',
      calloutAnchor: [0, 0, POD_FRONT_Z + 0.006],
    })

    // 5C. Clean Single-Aperture Front Faceplate
    const bezelGroup = new THREE.Group()
    bezelGroup.name = 'front-bezel'

    const faceOuter = createChamferRectShape(POD_W - 0.002, POD_H - 0.002, 0.006)
    faceOuter.holes.push(createCirclePath(0, 0, LENS_R_OUTER, 40))

    const facePlateGeom = tracker.g(
      new THREE.ExtrudeGeometry(faceOuter, {
        depth: 0.006,
        bevelEnabled: false,
        curveSegments: 12,
      })
    )
    const facePlateMesh = new THREE.Mesh(facePlateGeom, bezelMat)
    facePlateMesh.position.set(0, 0, POD_FRONT_Z - 0.0005)
    bezelGroup.add(facePlateMesh)

    // Raised single centered lens collar bezel
    const eoCollar = new THREE.Mesh(
      tracker.g(
        new THREE.LatheGeometry(
          [
            new THREE.Vector2(LENS_R_OUTER - 0.001, 0),
            new THREE.Vector2(LENS_R_OUTER + 0.003, 0),
            new THREE.Vector2(LENS_R_OUTER + 0.003, 0.005),
            new THREE.Vector2(LENS_R_OUTER - 0.001, 0.005),
            new THREE.Vector2(LENS_R_OUTER - 0.001, 0),
          ],
          40
        )
      ).rotateX(Math.PI / 2),
      chassisMat
    )
    eoCollar.position.set(0, 0, POD_FRONT_Z + 0.0045)
    bezelGroup.add(eoCollar)

    pitchPivot.add(bezelGroup)
    parts.push({
      id: 'front-bezel',
      label: 'Front Machined Optical Bezel',
      object3D: bezelGroup,
      materialSlot: 'bezel-alloy',
      explodeOffset: [0, 0, 0.064],
      explodeSpace: 'local',
      guideAnchors: [
        [-0.042, 0.036, POD_FRONT_Z + 0.004],
        [0.042, -0.036, POD_FRONT_Z + 0.004],
      ],
      calloutAnchor: [-0.044, 0.034, POD_FRONT_Z + 0.004],
    })

    // 5D. Clean Rear Service Endplate (no dense zebra cooling fins)
    const rearGroup = new THREE.Group()
    rearGroup.name = 'rear-heatsink-cap'

    const rearCap = new THREE.Mesh(
      createRoundedExtrudeBox(tracker, POD_W - 0.008, POD_H - 0.008, 0.006, 0.003, 1, 10),
      bezelMat
    )
    rearCap.position.set(0, 0, POD_REAR_Z + 0.001)
    rearGroup.add(rearCap)

    pitchPivot.add(rearGroup)
    parts.push({
      id: 'rear-heatsink-cap',
      label: 'Rear Service Endplate',
      object3D: rearGroup,
      materialSlot: 'bezel-alloy',
      explodeOffset: [0, 0, -0.015],
      explodeSpace: 'local',
      guideAnchors: [[0, 0, POD_REAR_Z - 0.002]],
      calloutAnchor: [0.04, 0.03, POD_REAR_Z - 0.002],
    })

    return {
      root,
      parts,
      groundingMode: 'auto-y0',
    }
  },
}
