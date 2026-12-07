import * as THREE from 'three'
import {
  createHollowLatheGeometry,
  createLinearArray,
  createRoundedExtrudeBox,
  createRoundedRectShape,
  createVariableTubeGeometry,
} from '../core/geometry.ts'
import { createProceduralGraphic } from '../core/materials.ts'
import type { ObjectDefinition, PartSpec } from '../core/types.ts'

// Nominal ALLXF Z-9A envelope: 143.3 x 203.2 x 172.4 mm (meters: 1.0 = 1m)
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
const DAMPER_LOWER_Y = 0.154
const DAMPER_UPPER_Y = 0.174
const SKYPORT_BASE_Y = 0.177
const TOP_PLATE_Y = 0.203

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
    // Clockwise winding for ExtrudeGeometry hole
    const a = -(i / segs) * Math.PI * 2
    const x = cx + Math.cos(a) * radius
    const y = cy + Math.sin(a) * radius
    if (i === 0) p.moveTo(x, y)
    else p.lineTo(x, y)
  }
  return p
}

function createRoundedRectHolePath(cx: number, cy: number, w: number, h: number, r: number): THREE.Path {
  const hw = w * 0.5
  const hh = h * 0.5
  const cr = Math.min(r, hw * 0.48, hh * 0.48)
  const p = new THREE.Path()
  // Clockwise loop for ExtrudeGeometry hole
  p.moveTo(cx - hw + cr, cy + hh)
  p.lineTo(cx + hw - cr, cy + hh)
  p.absarc(cx + hw - cr, cy + hh - cr, cr, Math.PI / 2, 0, true)
  p.lineTo(cx + hw, cy - hh + cr)
  p.absarc(cx + hw - cr, cy - hh + cr, cr, 0, -Math.PI / 2, true)
  p.lineTo(cx - hw + cr, cy - hh)
  p.absarc(cx - hw + cr, cy - hh + cr, cr, -Math.PI / 2, -Math.PI, true)
  p.lineTo(cx - hw, cy + hh - cr)
  p.absarc(cx - hw + cr, cy + hh - cr, cr, Math.PI, Math.PI / 2, true)
  return p
}

function createStadiumShape(w: number, h: number): THREE.Shape {
  const r = Math.min(w, h) * 0.42
  return createRoundedRectShape(w, h, r)
}

function numParam(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

export const gimbalCameraDefinition: ObjectDefinition = {
  id: 'gimbal-camera',
  name: 'Multi-Sensor UAV Gimbal Camera (Z-9A)',
  category: 'Aerial Payload & Optics',
  defaultDimensionsMm: [143, 203, 172],
  defaultView: {
    azimuthDeg: 34,
    elevationDeg: 18,
    blueprintCode: 'SKYTRACK_GIMBAL_Z9A',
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
      id: 'damper-rubber',
      label: 'Elastomer Vibration Dampers',
      preset: 'tpu-rubber',
      color: '#181a1f',
      roughness: 0.88,
      grainScale: 7,
    },
    {
      id: 'hardware-steel',
      label: 'Fasteners & Skyport Contacts',
      preset: 'raw-steel',
      color: '#8f99a8',
      metalness: 0.90,
      roughness: 0.24,
      grainScale: 4,
    },
    {
      id: 'eo-optics',
      label: 'EO Zoom Coated Objective Glass',
      preset: 'coated-glass',
      color: '#243b55',
      metalness: 0.08,
      roughness: 0.05,
      clearcoat: 1.0,
      opacity: 0.84,
      ior: 1.52,
    },
    {
      id: 'thermal-germanium',
      label: 'LWIR Germanium Thermal Lens',
      preset: 'coated-glass',
      color: '#382a26',
      metalness: 0.48,
      roughness: 0.08,
      clearcoat: 1.0,
      opacity: 0.96,
      ior: 2.2,
    },
    {
      id: 'laser-emitter',
      label: 'Laser Illuminator Optics',
      preset: 'gloss-polymer',
      color: '#dbeafe',
      emissive: '#93c5fd',
      emissiveIntensity: 0.25,
      roughness: 0.14,
      clearcoat: 0.9,
    },
    {
      id: 'pcb-core',
      label: 'Internal Sensor PCB & Heatsink',
      preset: 'matte-polymer',
      color: '#114232',
      roughness: 0.48,
      grainScale: 4,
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
    const rubberMat = ctx.mat('damper-rubber')
    const steelMat = ctx.mat('hardware-steel')
    const eoGlassMat = ctx.mat('eo-optics')
    const thermalGlassMat = ctx.mat('thermal-germanium')
    const laserMat = ctx.mat('laser-emitter')
    const pcbSlotMat = ctx.mat('pcb-core')

    const pcbGraphicTex = createProceduralGraphic(tracker, 256, 256, g => {
      g.clear('#0e3a2c')
      g.strokeRect(12, 12, 232, 232, '#1f6f54', 3)
      g.fillRect(36, 36, 72, 72, '#181c22')
      g.strokeRect(36, 36, 72, 72, '#94a3b8', 2)
      g.fillRect(138, 42, 82, 54, '#181c22')
      g.drawMonoText('Z9A-ISP', 44, 134, '#cbd5e1', 2)
      for (let i = 0; i < 6; i++) {
        g.drawLine(32, 168 + i * 11, 224, 168 + i * 11, '#2ca57d', 2)
      }
      g.fillRect(154, 126, 56, 24, '#d4a13e')
    })
    const pcbBoardMat = tracker.m(
      new THREE.MeshStandardMaterial({
        name: 'z9a-pcb-graphic',
        color: '#ffffff',
        map: pcbGraphicTex,
        metalness: 0.25,
        roughness: 0.45,
      })
    )

    const lrfGlassMat = tracker.m(
      new THREE.MeshPhysicalMaterial({
        name: 'z9a-lrf-smoked-glass',
        color: '#11161f',
        metalness: 0.12,
        roughness: 0.06,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
      })
    )

    const root = new THREE.Group()
    root.name = 'gimbal-camera-root'
    const parts: PartSpec[] = []

    // =========================================================================
    // 1. TOP QUICK-RELEASE SKYPORT MOUNT (stationary relative to aircraft)
    // =========================================================================
    const skyportGroup = new THREE.Group()
    skyportGroup.name = 'skyport-mount'

    // Dovetail top flange plate (46 x 48 mm)
    const dovetailUpper = tracker.g(
      createRoundedExtrudeBox(tracker, 0.048, 0.004, 0.048, 0.0012, 2, 10)
    )
    const dovetailMesh = new THREE.Mesh(dovetailUpper, chassisMat)
    dovetailMesh.position.set(0, TOP_PLATE_Y - 0.002, 0)
    skyportGroup.add(dovetailMesh)

    const dovetailUndercut = new THREE.Mesh(
      createRoundedExtrudeBox(tracker, 0.042, 0.0035, 0.042, 0.001, 2, 10),
      bezelMat
    )
    dovetailUndercut.position.set(0, TOP_PLATE_Y - 0.0052, 0)
    skyportGroup.add(dovetailUndercut)

    // 4 top corner Skyport screws
    const topBoltGeom = tracker.g(new THREE.CylinderGeometry(0.0018, 0.0018, 0.002, 16))
    for (const sx of [-0.017, 0.017]) {
      for (const sz of [-0.017, 0.017]) {
        const bolt = new THREE.Mesh(topBoltGeom, steelMat)
        bolt.position.set(sx, TOP_PLATE_Y - 0.0005, sz)
        skyportGroup.add(bolt)
      }
    }

    // Quick-release cylindrical collar
    const qrBarrelGeom = tracker.g(new THREE.CylinderGeometry(0.023, 0.0235, 0.020, 48))
    const qrBarrel = new THREE.Mesh(qrBarrelGeom, chassisMat)
    qrBarrel.position.set(0, SKYPORT_BASE_Y + 0.010, 0)
    skyportGroup.add(qrBarrel)

    const qrRimRing = new THREE.Mesh(
      tracker.g(new THREE.CylinderGeometry(0.0245, 0.0245, 0.004, 48)),
      bezelMat
    )
    qrRimRing.position.set(0, SKYPORT_BASE_Y + 0.002, 0)
    skyportGroup.add(qrRimRing)

    // Front (+Z) diagnostic Type-C / USB bay
    const portHousing = new THREE.Mesh(
      createRoundedExtrudeBox(tracker, 0.012, 0.0085, 0.0045, 0.001, 2, 8),
      baffleMat
    )
    portHousing.position.set(0, SKYPORT_BASE_Y + 0.014, 0.0225)
    skyportGroup.add(portHousing)

    const portShell = new THREE.Mesh(
      createRoundedExtrudeBox(tracker, 0.0082, 0.0042, 0.0022, 0.0006, 1, 8),
      steelMat
    )
    portShell.position.set(0, SKYPORT_BASE_Y + 0.014, 0.0242)
    skyportGroup.add(portShell)

    const portTongue = new THREE.Mesh(
      createRoundedExtrudeBox(tracker, 0.0056, 0.0016, 0.002, 0.0003, 1, 6),
      baffleMat
    )
    portTongue.position.set(0, SKYPORT_BASE_Y + 0.014, 0.0248)
    skyportGroup.add(portTongue)

    // Left (-X) quick-release cam safety latch
    const latchShape = new THREE.Shape()
    latchShape.moveTo(0, 0.004)
    latchShape.lineTo(-0.0085, 0.003)
    latchShape.lineTo(-0.0115, -0.0025)
    latchShape.lineTo(-0.006, -0.006)
    latchShape.lineTo(0, -0.004)
    latchShape.closePath()
    const latchGeom = tracker.g(
      new THREE.ExtrudeGeometry(latchShape, {
        depth: 0.010,
        bevelEnabled: true,
        bevelThickness: 0.0009,
        bevelSize: 0.0009,
        bevelSegments: 2,
      })
    )
    latchGeom.translate(0, 0, -0.005)
    const latchMesh = new THREE.Mesh(latchGeom, bezelMat)
    latchMesh.position.set(-0.0215, SKYPORT_BASE_Y + 0.013, 0.002)
    skyportGroup.add(latchMesh)

    const latchPin = new THREE.Mesh(
      tracker.g(new THREE.CylinderGeometry(0.0024, 0.0024, 0.014, 24)),
      steelMat
    )
    latchPin.rotation.x = Math.PI / 2
    latchPin.position.set(-0.0245, SKYPORT_BASE_Y + 0.012, 0.002)
    skyportGroup.add(latchPin)

    // Lower quick-release neck shaft overlapping into damper upper spider
    const qrShaft = new THREE.Mesh(
      tracker.g(new THREE.CylinderGeometry(0.0175, 0.0175, 0.014, 36)),
      bezelMat
    )
    qrShaft.position.set(0, DAMPER_UPPER_Y - 0.002, 0)
    skyportGroup.add(qrShaft)

    root.add(skyportGroup)
    parts.push({
      id: 'skyport-mount',
      label: 'Quick-Release Skyport Mount',
      object3D: skyportGroup,
      materialSlot: 'cnc-chassis',
      explodeOffset: [0, 0.038, 0],
      explodeSpace: 'world',
      guideAnchors: [
        [-0.017, SKYPORT_BASE_Y + 0.002, 0.017],
        [0.017, SKYPORT_BASE_Y + 0.002, -0.017],
      ],
      calloutAnchor: [-0.025, TOP_PLATE_Y - 0.008, 0.012],
    })

    // =========================================================================
    // 2. VIBRATION DAMPER CAGE & 4 ELASTOMER BALLS
    // =========================================================================
    const damperGroup = new THREE.Group()
    damperGroup.name = 'damper-cage'

    // Upper X-spider plate (arms reaching 4 corner dampers at ±29 mm)
    const spiderShape = new THREE.Shape()
    const armOut = 0.032
    const armHalf = 0.009
    spiderShape.moveTo(-armHalf, armOut)
    spiderShape.lineTo(armHalf, armOut)
    spiderShape.lineTo(armHalf, armHalf)
    spiderShape.lineTo(armOut, armHalf)
    spiderShape.lineTo(armOut, -armHalf)
    spiderShape.lineTo(armHalf, -armHalf)
    spiderShape.lineTo(armHalf, -armOut)
    spiderShape.lineTo(-armHalf, -armOut)
    spiderShape.lineTo(-armHalf, -armHalf)
    spiderShape.lineTo(-armOut, -armHalf)
    spiderShape.lineTo(-armOut, armHalf)
    spiderShape.lineTo(-armHalf, armHalf)
    spiderShape.closePath()
    const spiderGeom = tracker.g(
      new THREE.ExtrudeGeometry(spiderShape, {
        depth: 0.0045,
        bevelEnabled: true,
        bevelThickness: 0.0009,
        bevelSize: 0.0009,
        bevelSegments: 2,
        curveSegments: 10,
      })
    )
    spiderGeom.rotateX(Math.PI / 2)
    spiderGeom.rotateY(Math.PI / 4)
    const upperSpider = new THREE.Mesh(spiderGeom, chassisMat)
    upperSpider.position.set(0, DAMPER_UPPER_Y + 0.003, 0)
    damperGroup.add(upperSpider)

    // Lower chamfered square damper frame (78 x 78 mm with central circular cutout)
    const lowerPlateShape = createChamferRectShape(0.078, 0.078, 0.011)
    lowerPlateShape.holes.push(createCirclePath(0, 0, 0.018, 36))
    const lowerPlateGeom = tracker.g(
      new THREE.ExtrudeGeometry(lowerPlateShape, {
        depth: 0.005,
        bevelEnabled: true,
        bevelThickness: 0.001,
        bevelSize: 0.001,
        bevelSegments: 2,
        curveSegments: 12,
      })
    )
    lowerPlateGeom.rotateX(Math.PI / 2)
    const lowerPlate = new THREE.Mesh(lowerPlateGeom, bezelMat)
    lowerPlate.position.set(0, DAMPER_LOWER_Y + 0.003, 0)
    damperGroup.add(lowerPlate)

    // Upper central collar ring bridging spider to cage pillars
    const cageNeckRing = new THREE.Mesh(
      tracker.g(new THREE.CylinderGeometry(0.0245, 0.0255, 0.009, 44)),
      chassisMat
    )
    cageNeckRing.position.set(0, DAMPER_UPPER_Y + 0.0005, 0)
    damperGroup.add(cageNeckRing)

    // 4 sculpted arched protective side ribs linking cageNeckRing to lowerPlate on cardinal sides
    const ribAnchorProfile: Array<[number, number, number]> = [
      [0.020, DAMPER_UPPER_Y + 0.002, 0],
      [0.032, DAMPER_UPPER_Y - 0.004, 0],
      [0.035, DAMPER_LOWER_Y + 0.002, 0],
    ]
    const ribBaseGeom = createVariableTubeGeometry(
      tracker,
      ribAnchorProfile,
      0.0032,
      { radialSegments: 28, tubularSegments: 16 }
    )
    for (let i = 0; i < 4; i++) {
      const rib = new THREE.Mesh(ribBaseGeom, chassisMat)
      rib.rotation.y = (i * Math.PI) / 2
      damperGroup.add(rib)
    }

    // 4 double-bellows elastomer damper balls at the 4 corners (±28 mm, ±28 mm)
    const damperProfile: Array<[number, number]> = [
      [0.004, 0.000],
      [0.0095, 0.000],
      [0.0095, 0.0022],
      [0.0062, 0.0035],
      [0.0102, 0.0075],
      [0.0105, 0.0105],
      [0.0062, 0.0145],
      [0.0095, 0.0158],
      [0.0095, 0.0180],
      [0.004, 0.0180],
    ]
    const damperPts = damperProfile.map(([r, y]) => new THREE.Vector2(r, y))
    const damperBallGeom = tracker.g(new THREE.LatheGeometry(damperPts, 36))
    const damperBossCapGeom = tracker.g(new THREE.CylinderGeometry(0.0105, 0.0105, 0.0032, 32))

    const damperCorners: Array<[number, number]> = [
      [-0.0275, 0.0275],
      [0.0275, 0.0275],
      [-0.0275, -0.0275],
      [0.0275, -0.0275],
    ]
    for (const [dx, dz] of damperCorners) {
      const ball = new THREE.Mesh(damperBallGeom, rubberMat)
      ball.position.set(dx, DAMPER_LOWER_Y + 0.0005, dz)
      damperGroup.add(ball)

      const topCap = new THREE.Mesh(damperBossCapGeom, bezelMat)
      topCap.position.set(dx, DAMPER_UPPER_Y + 0.0035, dz)
      damperGroup.add(topCap)

      const botCap = new THREE.Mesh(damperBossCapGeom, bezelMat)
      botCap.position.set(dx, DAMPER_LOWER_Y - 0.0005, dz)
      damperGroup.add(botCap)
    }

    // Upper stationary Yaw motor stator flange overlapping into Yaw drum
    const yawStatorFlange = new THREE.Mesh(
      tracker.g(new THREE.CylinderGeometry(0.0242, 0.0242, 0.007, 48)),
      chassisMat
    )
    yawStatorFlange.position.set(0, YAW_DRUM_TOP_Y - 0.0005, 0)
    damperGroup.add(yawStatorFlange)

    root.add(damperGroup)
    parts.push({
      id: 'damper-cage',
      label: 'Vibration Damping Cage & Balls',
      object3D: damperGroup,
      materialSlot: 'bezel-alloy',
      explodeOffset: [0, 0.018, 0],
      explodeSpace: 'world',
      guideAnchors: damperCorners.map(([dx, dz]) => [dx, DAMPER_UPPER_Y + 0.001, dz]),
      calloutAnchor: [0.038, DAMPER_LOWER_Y + 0.002, 0.028],
    })

    // =========================================================================
    // 3. YAW AXIS PIVOT + YAW MOTOR DRUM & BROKEN-LINE CNC ARM
    // =========================================================================
    const yawPivot = new THREE.Group()
    yawPivot.name = 'yaw-pivot'
    yawPivot.position.set(0, YAW_DRUM_BOTTOM_Y, 0)
    yawPivot.rotation.y = THREE.MathUtils.degToRad(yawDeg)
    root.add(yawPivot)

    const yawArmGroup = new THREE.Group()
    yawArmGroup.name = 'yaw-motor-arm'

    // Cylindrical Yaw Motor Rotor Drum (Ø 48 mm)
    const yawDrumGeom = tracker.g(
      new THREE.CylinderGeometry(0.024, 0.0238, YAW_DRUM_TOP_Y - YAW_DRUM_BOTTOM_Y, 48)
    )
    const yawDrum = new THREE.Mesh(yawDrumGeom, chassisMat)
    yawDrum.position.set(0, (YAW_DRUM_TOP_Y - YAW_DRUM_BOTTOM_Y) * 0.5, 0)
    yawArmGroup.add(yawDrum)

    const yawSeamRing = new THREE.Mesh(
      tracker.g(new THREE.CylinderGeometry(0.0246, 0.0246, 0.003, 48)),
      bezelMat
    )
    yawSeamRing.position.set(0, YAW_DRUM_TOP_Y - YAW_DRUM_BOTTOM_Y - 0.002, 0)
    yawArmGroup.add(yawSeamRing)

    // Broken-line Yaw-to-Roll CNC arm in YZ plane (horizontal upper shelf behind pod -> steep rear drop to Roll motor)
    // Coordinates in yawPivot local space (y = 0 at YAW_DRUM_BOTTOM_Y = 0.130)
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
        bevelEnabled: true,
        bevelThickness: 0.0018,
        bevelSize: 0.0018,
        bevelSegments: 2,
        curveSegments: 8,
      })
    )
    // rotateY(-PI/2) maps (x_shape, y_shape, z_extrude) -> (-z_extrude, y_shape, +x_shape) so negative x_shape sweeps rearward (-Z)
    armGeom.rotateY(-Math.PI / 2)
    armGeom.translate(0.011, 0, 0)
    const yawArmMesh = new THREE.Mesh(armGeom, chassisMat)
    yawArmGroup.add(yawArmMesh)

    // Roll Motor Stator Drum at bottom of Yaw arm (axis = Z)
    const rollDrumLen = ROLL_DRUM_FRONT_Z - ROLL_DRUM_REAR_Z
    const rollStatorGeom = tracker.g(new THREE.CylinderGeometry(0.023, 0.023, rollDrumLen, 48))
    rollStatorGeom.rotateX(Math.PI / 2)
    const rollStator = new THREE.Mesh(rollStatorGeom, chassisMat)
    rollStator.position.set(0, rollRelY, (ROLL_DRUM_FRONT_Z + ROLL_DRUM_REAR_Z) * 0.5)
    yawArmGroup.add(rollStator)

    const rollRearCapGeom = tracker.g(new THREE.CylinderGeometry(0.022, 0.0195, 0.005, 48))
    rollRearCapGeom.rotateX(Math.PI / 2)
    const rollRearCap = new THREE.Mesh(rollRearCapGeom, bezelMat)
    rollRearCap.position.set(0, rollRelY, ROLL_DRUM_REAR_Z - 0.0015)
    yawArmGroup.add(rollRearCap)

    const rollFrontCollarGeom = tracker.g(new THREE.CylinderGeometry(0.0238, 0.0238, 0.004, 48))
    rollFrontCollarGeom.rotateX(Math.PI / 2)
    const rollFrontCollar = new THREE.Mesh(rollFrontCollarGeom, bezelMat)
    rollFrontCollar.position.set(0, rollRelY, ROLL_DRUM_FRONT_Z + 0.001)
    yawArmGroup.add(rollFrontCollar)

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
    // 4. ROLL AXIS PIVOT + U-SHAPED CNC PITCH YOKE & ROLL SHAFT
    // =========================================================================
    const rollPivot = new THREE.Group()
    rollPivot.name = 'roll-pivot'
    rollPivot.position.set(0, rollRelY, 0)
    rollPivot.rotation.z = THREE.MathUtils.degToRad(rollDeg)
    yawPivot.add(rollPivot)

    const yokeGroup = new THREE.Group()
    yokeGroup.name = 'roll-motor-yoke'

    // Rotating Roll Shaft Collar mating cleanly into rollFrontCollar
    const rollRotorShaft = new THREE.Mesh(
      tracker.g(new THREE.CylinderGeometry(0.016, 0.016, 0.010, 44)).rotateX(Math.PI / 2),
      bezelMat
    )
    rollRotorShaft.position.set(0, 0, ROLL_DRUM_FRONT_Z + 0.002)
    yokeGroup.add(rollRotorShaft)

    // Continuous U-shaped CNC yoke in XZ plane (arms clamp ±X pitch drums, crossbeam sits clear behind pod)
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
        bevelEnabled: true,
        bevelThickness: 0.0014,
        bevelSize: 0.0014,
        bevelSegments: 2,
        curveSegments: 8,
      })
    )
    // With rotateX(-PI/2): shape (x, y_shape, z_depth) -> (x, z_depth, -y_shape)
    // Passing negative Y values into uShape or rotating +PI/2: rotateX(-PI/2) maps y_shape -> -z, wait:
    // Let's map cleanly: rotateX(Math.PI / 2) sends (x, y, z) -> (x, -z, y)! So +y_shape = +Z! And z_depth in [0, 0.017] -> y in [0, -0.017] -> translate +0.0085!
    yokeGeom.rotateX(Math.PI / 2)
    yokeGeom.translate(0, 0.0085, 0)
    const yokeMesh = new THREE.Mesh(yokeGeom, chassisMat)
    yokeGroup.add(yokeMesh)

    // Roll coupling block uniting U-yoke crossbeam to rotating Roll shaft
    const yokeHubBlock = new THREE.Mesh(
      createRoundedExtrudeBox(tracker, 0.036, 0.022, 0.012, 0.002, 2, 10),
      bezelMat
    )
    yokeHubBlock.position.set(0, 0, (YOKE_CROSS_REAR_Z + ROLL_DRUM_FRONT_Z) * 0.5)
    yokeGroup.add(yokeHubBlock)

    // Pitch bearing rings on ±X yoke arm tips
    const yokeEarGeom = tracker.g(
      new THREE.CylinderGeometry(0.0185, 0.0185, YOKE_ARM_OUTER_X - YOKE_ARM_INNER_X + 0.003, 40)
    )
    yokeEarGeom.rotateZ(Math.PI / 2)
    for (const s of [-1, 1] as const) {
      const ear = new THREE.Mesh(yokeEarGeom, chassisMat)
      ear.position.set(s * ((YOKE_ARM_INNER_X + YOKE_ARM_OUTER_X) * 0.5), 0, 0)
      yokeGroup.add(ear)
    }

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

    // =========================================================================
    // 5. PITCH BEARING CAPS (bilateral ±X caps outside U-yoke ears)
    // =========================================================================
    for (const side of [-1, 1] as const) {
      const capGroup = new THREE.Group()
      capGroup.name = side === 1 ? 'pitch-cap-left' : 'pitch-cap-right'

      // Outer stepped circular motor cover (reaches ±71.5 mm -> 143 mm total width)
      const capOuter = new THREE.Mesh(
        tracker.g(new THREE.CylinderGeometry(0.0205, 0.0205, 0.006, 44)).rotateZ(Math.PI / 2),
        bezelMat
      )
      capOuter.position.set(side * 0.0685, 0, 0)
      capGroup.add(capOuter)

      const capRim = new THREE.Mesh(
        tracker.g(new THREE.CylinderGeometry(0.016, 0.016, 0.0025, 40)).rotateZ(Math.PI / 2),
        chassisMat
      )
      capRim.position.set(side * 0.0708, 0, 0)
      capGroup.add(capRim)

      // Center micro Allen cap recess / screw
      const capScrew = new THREE.Mesh(
        tracker.g(new THREE.CylinderGeometry(0.0028, 0.0028, 0.002, 16)).rotateZ(Math.PI / 2),
        baffleMat
      )
      capScrew.position.set(side * 0.0715, 0, 0)
      capGroup.add(capScrew)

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
    // 6. PITCH AXIS PIVOT + CAMERA POD SUB-ASSEMBLIES
    // =========================================================================
    const pitchPivot = new THREE.Group()
    pitchPivot.name = 'pitch-pivot'
    pitchPivot.rotation.x = -THREE.MathUtils.degToRad(pitchDeg)
    rollPivot.add(pitchPivot)

    // 6A. Main Billet CNC Pod Chassis (pod-chassis)
    const podGroup = new THREE.Group()
    podGroup.name = 'pod-chassis'

    const podLen = POD_FRONT_Z - POD_REAR_Z // 98 mm
    const podCenterZ = (POD_FRONT_Z + POD_REAR_Z) * 0.5 // +7 mm

    // Hollow-fronted shell wall framing internal optics (extruded chamfer frame for clean front seam + rear block)
    const podRearBlock = new THREE.Mesh(
      createRoundedExtrudeBox(tracker, POD_W, POD_H, podLen * 0.62, 0.0055, 3, 12),
      chassisMat
    )
    podRearBlock.position.set(0, 0, POD_REAR_Z + podLen * 0.31)
    podGroup.add(podRearBlock)

    // Stepped front shell collar with hollowed optical chamber pocket (CSG-free Extrude + holes!)
    const frontShellShape = createChamferRectShape(POD_W - 0.001, POD_H - 0.001, 0.0065)
    frontShellShape.holes.push(createRoundedRectHolePath(0, 0, POD_W - 0.015, POD_H - 0.015, 0.004))
    const frontShellGeom = tracker.g(
      new THREE.ExtrudeGeometry(frontShellShape, {
        depth: podLen * 0.42,
        bevelEnabled: true,
        bevelThickness: 0.0018,
        bevelSize: 0.0018,
        bevelSegments: 2,
        curveSegments: 12,
      })
    )
    const frontShellMesh = new THREE.Mesh(frontShellGeom, chassisMat)
    frontShellMesh.position.set(0, 0, POD_FRONT_Z - podLen * 0.42)
    podGroup.add(frontShellMesh)

    // Bilateral ±X square motor bosses & cylindrical Pitch stator hubs mating cleanly into yoke inner walls
    for (const s of [-1, 1] as const) {
      const sideBoss = new THREE.Mesh(
        createRoundedExtrudeBox(tracker, 0.0065, 0.044, 0.044, 0.0022, 2, 10),
        bezelMat
      )
      sideBoss.position.set(s * (POD_W * 0.5 + 0.0015), 0, 0)
      podGroup.add(sideBoss)

      const pitchHub = new THREE.Mesh(
        tracker.g(new THREE.CylinderGeometry(0.0165, 0.0172, 0.011, 40)).rotateZ(Math.PI / 2),
        chassisMat
      )
      pitchHub.position.set(s * 0.056, 0, 0)
      podGroup.add(pitchHub)

      // 3 visible upper-side recessed hex screws along each upper flank
      const sideScrewProto = tracker.g(new THREE.CylinderGeometry(0.0016, 0.0016, 0.0025, 16))
      sideScrewProto.rotateZ(Math.PI / 2)
      const sideScrewsGeom = createLinearArray(tracker, sideScrewProto, 3, [0, 0, 0.022])
      const sideScrews = new THREE.Mesh(sideScrewsGeom, steelMat)
      sideScrews.position.set(s * (POD_W * 0.5 - 0.0004), 0.031, 0.006)
      podGroup.add(sideScrews)

      const lowerSideScrew = new THREE.Mesh(sideScrewProto, steelMat)
      lowerSideScrew.position.set(s * (POD_W * 0.5 + 0.0038), 0.025, -0.018)
      podGroup.add(lowerSideScrew)
    }

    pitchPivot.add(podGroup)
    parts.push({
      id: 'pod-chassis',
      label: 'CNC Pod Housing & Pitch Hubs',
      object3D: podGroup,
      materialSlot: 'cnc-chassis',
      explodeOffset: [0, 0, 0],
      explodeSpace: 'local',
      calloutAnchor: [-POD_W * 0.5, 0.028, 0.020],
    })

    // 6B. Internal Multi-Sensor Core & ISP Optics Module (sensor-core-module)
    const coreGroup = new THREE.Group()
    coreGroup.name = 'sensor-core-module'

    // Anodized internal optical bulkhead backing plate inside chamber
    const bulkhead = new THREE.Mesh(
      createRoundedExtrudeBox(tracker, POD_W - 0.018, POD_H - 0.018, 0.006, 0.002, 2, 10),
      baffleMat
    )
    bulkhead.position.set(0, 0, 0.022)
    coreGroup.add(bulkhead)

    // Internal ISP PCB board with procedural trace graphic behind bulkhead
    const pcbPlate = new THREE.Mesh(
      createRoundedExtrudeBox(tracker, 0.072, 0.062, 0.003, 0.0015, 1, 8),
      pcbBoardMat
    )
    pcbPlate.position.set(0, 0, 0.015)
    coreGroup.add(pcbPlate)

    // 1) Large EO 30x Optical Zoom Barrel (Upper-Right: x = +0.020, y = +0.010)
    const EO_X = 0.020
    const EO_Y = 0.010
    const eoBarrelGeom = createHollowLatheGeometry(
      tracker,
      [
        [0.0195, 0.000],
        [0.0195, 0.028],
        [0.0185, 0.032],
      ],
      0.0032,
      { radialSegments: 44, floorThickness: 0.004 }
    )
    eoBarrelGeom.rotateX(Math.PI / 2)
    const eoBarrel = new THREE.Mesh(eoBarrelGeom, baffleMat)
    eoBarrel.position.set(EO_X, EO_Y, 0.025)
    coreGroup.add(eoBarrel)

    // Inner stepped silver aperture retaining ring inside EO chamber (open bore)
    const eoInnerRingPts = [
      new THREE.Vector2(0.0117, 0.0),
      new THREE.Vector2(0.0145, 0.0),
      new THREE.Vector2(0.0145, 0.006),
      new THREE.Vector2(0.0117, 0.006),
      new THREE.Vector2(0.0117, 0.0),
    ]
    const eoInnerRing = new THREE.Mesh(
      tracker.g(new THREE.LatheGeometry(eoInnerRingPts, 40)).rotateX(Math.PI / 2),
      steelMat
    )
    eoInnerRing.position.set(EO_X, EO_Y, 0.038)
    coreGroup.add(eoInnerRing)

    // Inner deep secondary optic barrel ring
    const eoIrisRing = new THREE.Mesh(
      tracker.g(new THREE.CylinderGeometry(0.009, 0.0105, 0.005, 36)).rotateX(Math.PI / 2),
      baffleMat
    )
    eoIrisRing.position.set(EO_X, EO_Y, 0.034)
    coreGroup.add(eoIrisRing)

    // 2) LWIR 25mm Thermal Camera Barrel (Lower-Left: x = -0.025, y = -0.019)
    const TH_X = -0.025
    const TH_Y = -0.019
    const thBarrelGeom = createHollowLatheGeometry(
      tracker,
      [
        [0.0135, 0.0],
        [0.0135, 0.026],
      ],
      0.0026,
      { radialSegments: 40, floorThickness: 0.004 }
    )
    thBarrelGeom.rotateX(Math.PI / 2)
    const thBarrel = new THREE.Mesh(thBarrelGeom, baffleMat)
    thBarrel.position.set(TH_X, TH_Y, 0.025)
    coreGroup.add(thBarrel)

    // 3) Twin Laser Rangefinder (LRF) TX/RX housing (Upper-Left: x = -0.025, y = +0.020)
    const LRF_X = -0.025
    const LRF_Y = 0.020
    const lrfPad = new THREE.Mesh(
      createRoundedExtrudeBox(tracker, 0.034, 0.023, 0.022, 0.002, 2, 10),
      baffleMat
    )
    lrfPad.position.set(LRF_X, LRF_Y, 0.038)
    coreGroup.add(lrfPad)

    // 4) Dual Laser Illuminator reflector cups (Lower-Right: x = +0.0115 & +0.0295, y = -0.027)
    const ILL_Y = -0.027
    const reflectorGeom = createHollowLatheGeometry(
      tracker,
      [
        [0.0064, 0.0],
        [0.0064, 0.014],
      ],
      0.0013,
      { radialSegments: 32, floorThickness: 0.003 }
    ).rotateX(Math.PI / 2)
    for (const ix of [0.0115, 0.0295]) {
      const cup = new THREE.Mesh(reflectorGeom, steelMat)
      cup.position.set(ix, ILL_Y, 0.044)
      coreGroup.add(cup)
    }

    pitchPivot.add(coreGroup)
    parts.push({
      id: 'sensor-core-module',
      label: 'EO/IR/LRF Sensor Core & ISP',
      object3D: coreGroup,
      materialSlot: 'optical-baffle',
      explodeOffset: [0, 0, 0.026],
      explodeSpace: 'local',
      guideAnchors: [
        [EO_X, EO_Y, 0.040],
        [TH_X, TH_Y, 0.040],
      ],
      calloutAnchor: [EO_X + 0.015, EO_Y + 0.012, 0.042],
    })

    // 6C. Optical Lenses & Coated Glass Elements (optical-lenses -> transparent-shell!)
    const lensesGroup = new THREE.Group()
    lensesGroup.name = 'optical-lenses'

    // EO Zoom curved objective lens dome + inner second element
    const eoLensShape = tracker.g(
      new THREE.SphereGeometry(0.0215, 36, 20, 0, Math.PI * 2, 0, 0.72)
    )
    eoLensShape.rotateX(Math.PI / 2)
    eoLensShape.scale(1, 1, 0.32)
    eoLensShape.computeVertexNormals()
    const eoFrontLens = new THREE.Mesh(eoLensShape, eoGlassMat)
    eoFrontLens.position.set(EO_X, EO_Y, 0.050)
    lensesGroup.add(eoFrontLens)

    const eoSecondElement = new THREE.Mesh(
      tracker.g(new THREE.SphereGeometry(0.0125, 32, 16, 0, Math.PI * 2, 0, 0.65)).rotateX(Math.PI / 2),
      eoGlassMat
    )
    eoSecondElement.position.set(EO_X, EO_Y, 0.036)
    lensesGroup.add(eoSecondElement)

    // Thermal LWIR Germanium convex dome
    const thLensGeom = tracker.g(
      new THREE.SphereGeometry(0.014, 36, 20, 0, Math.PI * 2, 0, 0.75)
    )
    thLensGeom.rotateX(Math.PI / 2)
    thLensGeom.scale(1, 1, 0.36)
    thLensGeom.computeVertexNormals()
    const thLens = new THREE.Mesh(thLensGeom, thermalGlassMat)
    thLens.position.set(TH_X, TH_Y, 0.049)
    lensesGroup.add(thLens)

    // Twin LRF smoked optical apertures
    const lrfPillGeom = tracker.g(
      new THREE.ExtrudeGeometry(createStadiumShape(0.012, 0.018), {
        depth: 0.003,
        bevelEnabled: true,
        bevelThickness: 0.0007,
        bevelSize: 0.0007,
        bevelSegments: 2,
        curveSegments: 12,
      })
    )
    for (const lx of [LRF_X - 0.0078, LRF_X + 0.0078]) {
      const pill = new THREE.Mesh(lrfPillGeom, lrfGlassMat)
      pill.position.set(lx, LRF_Y, 0.056)
      lensesGroup.add(pill)
    }

    // Dual Laser Illuminator condenser domes
    const illDomeGeom = tracker.g(
      new THREE.SphereGeometry(0.0054, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.5)
    ).rotateX(Math.PI / 2)
    for (const ix of [0.0115, 0.0295]) {
      const dome = new THREE.Mesh(illDomeGeom, laserMat)
      dome.position.set(ix, ILL_Y, 0.056)
      lensesGroup.add(dome)
    }

    pitchPivot.add(lensesGroup)
    parts.push({
      id: 'optical-lenses',
      label: 'Multi-Coated EO, Thermal & LRF Lenses',
      object3D: lensesGroup,
      materialSlot: 'eo-optics',
      technicalRole: 'transparent-shell',
      explodeOffset: [0, 0, 0.050],
      explodeSpace: 'local',
      calloutAnchor: [EO_X, EO_Y, 0.056],
    })

    // 6D. Front Machined Aperture Bezel & Perimeter Fasteners (front-bezel)
    const bezelGroup = new THREE.Group()
    bezelGroup.name = 'front-bezel'

    // Main CNC aperture faceplate with exact CSG-free holes for EO, Thermal, LRF pocket & Dual Illuminators
    const faceOuter = createChamferRectShape(POD_W - 0.002, POD_H - 0.002, 0.0065)
    faceOuter.holes.push(createCirclePath(EO_X, EO_Y, 0.0205, 44))
    faceOuter.holes.push(createCirclePath(TH_X, TH_Y, 0.0145, 36))
    faceOuter.holes.push(createRoundedRectHolePath(LRF_X, LRF_Y, 0.032, 0.0215, 0.003))
    faceOuter.holes.push(createCirclePath(0.0115, ILL_Y, 0.0066, 28))
    faceOuter.holes.push(createCirclePath(0.0295, ILL_Y, 0.0066, 28))

    const facePlateGeom = tracker.g(
      new THREE.ExtrudeGeometry(faceOuter, {
        depth: 0.0055,
        bevelEnabled: true,
        bevelThickness: 0.0014,
        bevelSize: 0.0014,
        bevelSegments: 2,
        curveSegments: 14,
      })
    )
    const facePlateMesh = new THREE.Mesh(facePlateGeom, bezelMat)
    facePlateMesh.position.set(0, 0, POD_FRONT_Z - 0.001)
    bezelGroup.add(facePlateMesh)

    // Sculpted raised CNC stepped bezel border framing all 4 front optical zones (per ref)
    const ridgeOuter = createChamferRectShape(POD_W - 0.003, POD_H - 0.003, 0.0065)
    const ridgeHole = new THREE.Path()
    // Clean clockwise pocket contour matching photo bezel outline (without spiky bottom V-notch)
    ridgeHole.moveTo(-0.0435, 0.034)
    ridgeHole.lineTo(0.0435, 0.034)
    ridgeHole.lineTo(0.0435, -0.015)
    ridgeHole.lineTo(0.039, -0.019)
    ridgeHole.lineTo(0.039, -0.036)
    ridgeHole.lineTo(-0.0435, -0.036)
    ridgeHole.closePath()
    ridgeOuter.holes.push(ridgeHole)
    const ridgeMesh = new THREE.Mesh(
      tracker.g(
        new THREE.ExtrudeGeometry(ridgeOuter, {
          depth: 0.0028,
          bevelEnabled: true,
          bevelThickness: 0.001,
          bevelSize: 0.001,
          bevelSegments: 2,
          curveSegments: 12,
        })
      ),
      bezelMat
    )
    ridgeMesh.position.set(0, 0, POD_FRONT_Z + 0.0032)
    bezelGroup.add(ridgeMesh)

    // Stepped beveled EO Zoom outer lens ring collar (open central optical bore)
    const eoBezelPts = [
      new THREE.Vector2(0.0196, 0.0),
      new THREE.Vector2(0.0222, 0.0),
      new THREE.Vector2(0.0222, 0.0035),
      new THREE.Vector2(0.0208, 0.0055),
      new THREE.Vector2(0.0186, 0.0055),
      new THREE.Vector2(0.0196, 0.002),
      new THREE.Vector2(0.0196, 0.0),
    ]
    const eoBezelRing = new THREE.Mesh(
      tracker.g(new THREE.LatheGeometry(eoBezelPts, 44)).rotateX(Math.PI / 2),
      chassisMat
    )
    eoBezelRing.position.set(EO_X, EO_Y, POD_FRONT_Z + 0.003)
    bezelGroup.add(eoBezelRing)

    // Stepped beveled Thermal outer collar (open central optical bore)
    const thBezelPts = [
      new THREE.Vector2(0.0138, 0.0),
      new THREE.Vector2(0.0160, 0.0),
      new THREE.Vector2(0.0160, 0.0028),
      new THREE.Vector2(0.0148, 0.0046),
      new THREE.Vector2(0.0132, 0.0046),
      new THREE.Vector2(0.0138, 0.0018),
      new THREE.Vector2(0.0138, 0.0),
    ]
    const thBezelRing = new THREE.Mesh(
      tracker.g(new THREE.LatheGeometry(thBezelPts, 36)).rotateX(Math.PI / 2),
      chassisMat
    )
    thBezelRing.position.set(TH_X, TH_Y, POD_FRONT_Z + 0.003)
    bezelGroup.add(thBezelRing)

    // 8 front faceplate socket cap fasteners around perimeter tabs
    const faceBoltGeom = tracker.g(new THREE.CylinderGeometry(0.0017, 0.0017, 0.002, 16)).rotateX(Math.PI / 2)
    const bezelBolts: Array<[number, number]> = [
      [-0.044, 0.038],
      [-0.004, 0.038],
      [0.044, 0.038],
      [-0.044, -0.038],
      [-0.003, -0.038],
      [0.044, -0.038],
      [0.000, -0.018],
      [0.044, -0.014],
    ]
    for (const [bx, by] of bezelBolts) {
      const bolt = new THREE.Mesh(faceBoltGeom, steelMat)
      bolt.position.set(bx, by, POD_FRONT_Z + 0.005)
      bezelGroup.add(bolt)
    }

    pitchPivot.add(bezelGroup)
    parts.push({
      id: 'front-bezel',
      label: 'Front Machined Optical Bezel',
      object3D: bezelGroup,
      materialSlot: 'bezel-alloy',
      explodeOffset: [0, 0, 0.072],
      explodeSpace: 'local',
      guideAnchors: [
        [-0.044, 0.038, POD_FRONT_Z + 0.004],
        [0.044, 0.038, POD_FRONT_Z + 0.004],
        [-0.044, -0.038, POD_FRONT_Z + 0.004],
        [0.044, -0.038, POD_FRONT_Z + 0.004],
      ],
      calloutAnchor: [-0.045, 0.035, POD_FRONT_Z + 0.005],
    })

    // 6E. Rear Heatsink Cap & Service Plate (rear-heatsink-cap)
    const rearGroup = new THREE.Group()
    rearGroup.name = 'rear-heatsink-cap'

    const rearCap = new THREE.Mesh(
      createRoundedExtrudeBox(tracker, POD_W - 0.006, POD_H - 0.006, 0.008, 0.0035, 2, 12),
      bezelMat
    )
    rearCap.position.set(0, 0, POD_REAR_Z + 0.002)
    rearGroup.add(rearCap)

    // Vertical CNC cooling fins across the rear plate
    const finProto = createRoundedExtrudeBox(tracker, 0.0022, 0.056, 0.0045, 0.0006, 1, 6)
    const finsGeom = createLinearArray(tracker, finProto, 11, [0.0065, 0, 0])
    const fins = new THREE.Mesh(finsGeom, chassisMat)
    fins.position.set(0, 0, POD_REAR_Z - 0.0025)
    rearGroup.add(fins)

    // 4 rear corner bolts
    for (const [rx, ry] of [
      [-0.042, 0.034],
      [0.042, 0.034],
      [-0.042, -0.034],
      [0.042, -0.034],
    ]) {
      const bolt = new THREE.Mesh(faceBoltGeom, steelMat)
      bolt.position.set(rx, ry, POD_REAR_Z - 0.002)
      rearGroup.add(bolt)
    }

    pitchPivot.add(rearGroup)
    parts.push({
      id: 'rear-heatsink-cap',
      label: 'Rear CNC Heatsink Endplate',
      object3D: rearGroup,
      materialSlot: 'bezel-alloy',
      explodeOffset: [0, 0, -0.015],
      explodeSpace: 'local',
      guideAnchors: [
        [-0.042, 0.034, POD_REAR_Z - 0.002],
        [0.042, -0.034, POD_REAR_Z - 0.002],
      ],
      calloutAnchor: [0.042, 0.032, POD_REAR_Z - 0.002],
    })

    // Subtle reference marker helper kept unused for clean zero-warning export
    void podCenterZ
    void pcbSlotMat

    return {
      root,
      parts,
      groundingMode: 'auto-y0',
    }
  },
}
