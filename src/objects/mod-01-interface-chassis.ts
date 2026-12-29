import * as THREE from 'three'
import {
  createGridArray,
  createRoundedExtrudeBox,
  createRoundedRectShape,
} from '../core/geometry.ts'
import type { ObjectDefinition, PartSpec } from '../core/types.ts'

// MOD-01 Interface Chassis nominal dimensions: 240 x 170 x 130 mm (meters: 1.0 = 1m)
const CHASSIS_W = 0.240
const CHASSIS_D = 0.170
const BASEPLATE_H = 0.010

const SPINE_W = 0.220
const SPINE_H = 0.120
const SPINE_THICK = 0.008
const SPINE_CENTER_Z = -0.075 // Rear face -0.079, front face -0.071

const TRAY_W = 0.210
const TRAY_D = 0.145
const TRAY_H = 0.006
const TRAY_GAP = 0.008
const TRAY_PITCH = TRAY_H + TRAY_GAP // 14 mm
const TOP_TRAY_Y = 0.116 // Tray 01 center; Tray 08 bottom sits at 0.018 - 0.003 = 0.015 (5 mm above baseplate)
const TRAY_REST_Z = 0.0005 // Rear edge -0.072 meets spine front -0.071 & ledges; front edge +0.073
const ACTIVE_TRAY_Z_OFFSET = 0.006 // Active tray steps +6 mm forward

const RAIL_THICK = 0.014
const RAIL_LEN = 0.145
const RAIL_H = 0.018

const GLASS_W = 0.220
const GLASS_D = 0.150
const GLASS_H = 0.002
const GLASS_Y = 0.125

const BEZEL_W = 0.240
const BEZEL_D = 0.170
const BEZEL_H = 0.006
const BEZEL_Y = 0.129 // Spans 0.126..0.132; meets spine top (0.128) cleanly even if glass is hidden

interface TraySpecMeta {
  id: string
  code: '01' | '02' | '03' | '04' | '05' | '06' | '07' | '08'
  label: string
}

const TRAY_SPECS: TraySpecMeta[] = [
  { id: 'tray_01_actions', code: '01', label: 'Tray 01: Actions' },
  { id: 'tray_02_forms', code: '02', label: 'Tray 02: Forms' },
  { id: 'tray_03_overlays', code: '03', label: 'Tray 03: Overlays' },
  { id: 'tray_04_menus_navigation', code: '04', label: 'Tray 04: Menus & Navigation' },
  { id: 'tray_05_data_display', code: '05', label: 'Tray 05: Data Display' },
  { id: 'tray_06_layout', code: '06', label: 'Tray 06: Layout' },
  { id: 'tray_07_patterns', code: '07', label: 'Tray 07: Patterns' },
  { id: 'tray_08_ui_shell', code: '08', label: 'Tray 08: UI Shell' },
]

function createRoundedHolePath(w: number, d: number, r: number): THREE.Path {
  const hw = w * 0.5
  const hd = d * 0.5
  const cr = Math.min(r, hw * 0.48, hd * 0.48)
  const p = new THREE.Path()
  // Clockwise loop for ExtrudeGeometry cutout
  p.moveTo(-hw + cr, hd)
  p.lineTo(hw - cr, hd)
  p.absarc(hw - cr, hd - cr, cr, Math.PI / 2, 0, true)
  p.lineTo(hw, -hd + cr)
  p.absarc(hw - cr, -hd + cr, cr, 0, -Math.PI / 2, true)
  p.lineTo(-hw + cr, -hd)
  p.absarc(-hw + cr, -hd + cr, cr, -Math.PI / 2, -Math.PI, true)
  p.lineTo(-hw, hd - cr)
  p.absarc(-hw + cr, hd - cr, cr, Math.PI, Math.PI / 2, true)
  return p
}

export const mod01InterfaceChassisDefinition: ObjectDefinition = {
  id: 'mod-01-interface-chassis',
  name: 'MOD-01 Interface Chassis',
  category: 'Interface hardware',
  defaultDimensionsMm: [240, 132, 178],
  defaultView: {
    azimuthDeg: 35,
    elevationDeg: 25,
    blueprintCode: 'MOD-01',
  },
  materialSlots: [
    {
      id: 'chassis',
      label: 'Chassis Anodized Aluminum',
      preset: 'anodized-aluminum',
      color: '#C8C8C4',
    },
    {
      id: 'tray',
      label: 'Inactive Trays & Rails',
      preset: 'brushed-silver',
      color: '#D6D6D2',
    },
    {
      id: 'active',
      label: 'Active Tray Violet Anodized',
      preset: 'anodized-aluminum',
      color: '#AC9CFF',
    },
    {
      id: 'connector',
      label: 'Connector Matte Polymer',
      preset: 'matte-polymer',
      color: '#2A2A28',
    },
    {
      id: 'pin',
      label: 'Connector Brass Pins',
      preset: 'brass',
      color: '#B08D57',
    },
    {
      id: 'glass',
      label: 'Top Translucent Glass Layer',
      preset: 'clear-glass',
      color: '#E8E6F2',
      transmission: 0.9,
      opacity: 0.25,
    },
    {
      id: 'label',
      label: 'Blank Etched Label Plates',
      preset: 'matte-polymer',
      color: '#161616',
    },
    {
      id: 'tactile',
      label: 'Tactile Dot Grid',
      preset: 'matte-polymer',
      color: '#161616',
    },
  ],
  params: [
    {
      id: 'activeTray',
      label: 'Active Tray',
      type: 'select',
      defaultValue: '02',
      options: [
        { value: '01', label: '01 Actions' },
        { value: '02', label: '02 Forms' },
        { value: '03', label: '03 Overlays' },
        { value: '04', label: '04 Menus & Navigation' },
        { value: '05', label: '05 Data Display' },
        { value: '06', label: '06 Layout' },
        { value: '07', label: '07 Patterns' },
        { value: '08', label: '08 UI shell' },
      ],
    },
    {
      id: 'showGlass',
      label: 'Show Glass Layer',
      type: 'toggle',
      defaultValue: true,
    },
  ],
  build(ctx) {
    const tracker = ctx.tracker
    const activeTrayCode = typeof ctx.params.activeTray === 'string' ? ctx.params.activeTray : '02'
    const showGlass = ctx.params.showGlass !== false

    const chassisMat = ctx.mat('chassis')
    const trayMat = ctx.mat('tray')
    const activeMat = ctx.mat('active')
    const connectorMat = ctx.mat('connector')
    const pinMat = ctx.mat('pin')
    const glassMat = ctx.mat('glass')
    const labelMat = ctx.mat('label')
    const tactileMat = ctx.mat('tactile')

    const root = new THREE.Group()
    root.name = 'mod-01-interface-chassis-root'
    const parts: PartSpec[] = []

    // =========================================================================
    // 1. BASEPLATE (240 x 170 x 10 mm)
    // =========================================================================
    const baseGroup = new THREE.Group()
    baseGroup.name = 'baseplate'
    const baseGeom = createRoundedExtrudeBox(tracker, CHASSIS_W, BASEPLATE_H, CHASSIS_D, 0.0022, 2, 10)
    const baseMesh = new THREE.Mesh(baseGeom, chassisMat)
    baseMesh.position.set(0, BASEPLATE_H * 0.5, 0)
    baseGroup.add(baseMesh)
    root.add(baseGroup)
    parts.push({
      id: 'baseplate',
      label: 'Chassis Baseplate',
      object3D: baseGroup,
      materialSlot: 'chassis',
      technicalRole: 'solid',
      explodeOffset: [0, 0, 0],
    })

    // =========================================================================
    // 2. REAR SPINE BACKPLANE WITH 8 SLOT LEDGES (220 x 120 x 8 mm)
    // =========================================================================
    const spineGroup = new THREE.Group()
    spineGroup.name = 'spine'
    const spineWall = new THREE.Mesh(
      createRoundedExtrudeBox(tracker, SPINE_W, SPINE_H, SPINE_THICK, 0.0018, 2, 10),
      chassisMat
    )
    spineWall.position.set(0, BASEPLATE_H + SPINE_H * 0.5 - 0.002, SPINE_CENTER_Z)
    spineGroup.add(spineWall)

    // 8 machined slot ledges on the front of spine engaging every tray back edge
    const ledgeProto = createRoundedExtrudeBox(tracker, TRAY_W + 0.002, 0.0035, 0.010, 0.0008, 1, 8)
    for (let i = 0; i < TRAY_SPECS.length; i++) {
      const trayY = TOP_TRAY_Y - i * TRAY_PITCH
      const ledge = new THREE.Mesh(ledgeProto, chassisMat)
      ledge.position.set(0, trayY - TRAY_H * 0.5 - 0.0012, SPINE_CENTER_Z + SPINE_THICK * 0.5 + 0.004)
      spineGroup.add(ledge)
    }

    root.add(spineGroup)
    parts.push({
      id: 'spine',
      label: 'MOD-01',
      object3D: spineGroup,
      materialSlot: 'chassis',
      technicalRole: 'solid',
      explodeOffset: [0, 0, -0.012],
      guideAnchors: [[0, BASEPLATE_H + SPINE_H * 0.5, SPINE_CENTER_Z]],
      calloutAnchor: [SPINE_W * 0.5 - 0.004, BASEPLATE_H + SPINE_H - 0.012, SPINE_CENTER_Z],
    })

    // =========================================================================
    // 3. EIGHT MODULAR TRAYS + BLANK FRONT LABEL PLATES
    // =========================================================================
    // Shared tray pad 6 x 4 grid geometry & corner fasteners merged cleanly
    const padProto = createRoundedExtrudeBox(tracker, 0.022, 0.0022, 0.020, 0.0007, 1, 8)
    const padGridGeom = createGridArray(tracker, padProto, 6, 4, 0.030, 0.028)
    const boltProto = tracker.g(new THREE.CylinderGeometry(0.0014, 0.0014, 0.0016, 16))
    const labelPlatesGroup = new THREE.Group()
    labelPlatesGroup.name = 'label_plates'
    const labelPlateGeom = createRoundedExtrudeBox(tracker, 0.046, 0.0036, 0.0014, 0.0004, 1, 6)

    for (let i = 0; i < TRAY_SPECS.length; i++) {
      const spec = TRAY_SPECS[i]
      const isActive = spec.code === activeTrayCode
      const slotMat = isActive ? activeMat : trayMat
      const slotName = isActive ? 'active' : 'tray'
      const trayY = TOP_TRAY_Y - i * TRAY_PITCH
      const trayZ = TRAY_REST_Z + (isActive ? ACTIVE_TRAY_Z_OFFSET : 0)

      const trayGroup = new THREE.Group()
      trayGroup.name = spec.id

      const plate = new THREE.Mesh(
        createRoundedExtrudeBox(tracker, TRAY_W, TRAY_H, TRAY_D, 0.0014, 2, 10),
        slotMat
      )
      plate.position.set(0, trayY, trayZ)
      trayGroup.add(plate)

      // 6 x 4 merged density pad array on top face
      const pads = new THREE.Mesh(padGridGeom, slotMat)
      pads.position.set(0, trayY + TRAY_H * 0.5 + 0.0008, trayZ - 0.002)
      trayGroup.add(pads)

      // 4 M2 corner fasteners integrated cleanly on tray surface
      for (const bx of [-TRAY_W * 0.5 + 0.007, TRAY_W * 0.5 - 0.007]) {
        for (const bz of [-TRAY_D * 0.5 + 0.007, TRAY_D * 0.5 - 0.007]) {
          const bolt = new THREE.Mesh(boltProto, chassisMat)
          bolt.position.set(bx, trayY + TRAY_H * 0.5 + 0.0004, trayZ + bz)
          trayGroup.add(bolt)
        }
      }

      // Shallow rear spine-engaging back tongue bridging active +6 mm offset cleanly onto spine ledge
      const rearTongue = new THREE.Mesh(
        createRoundedExtrudeBox(tracker, 0.090, TRAY_H * 0.55, 0.009, 0.0006, 1, 6),
        slotMat
      )
      rearTongue.position.set(0, trayY - 0.0008, trayZ - TRAY_D * 0.5 - 0.003)
      trayGroup.add(rearTongue)

      // Blank etched front label plate grouped cleanly inside label_plates part
      const frontPlate = new THREE.Mesh(labelPlateGeom, labelMat)
      frontPlate.position.set(-TRAY_W * 0.5 + 0.036, trayY, trayZ + TRAY_D * 0.5 + 0.0006)
      labelPlatesGroup.add(frontPlate)

      const stackRank = TRAY_SPECS.length - 1 - i // 0 at bottom (tray_08) -> 7 at top (tray_01)
      const explodeY = 0.002 + stackRank * 0.0038
      const explodeZ = 0.014 + stackRank * 0.0038 + (isActive ? 0.024 : 0)

      root.add(trayGroup)
      parts.push({
        id: spec.id,
        label: isActive ? 'ACTIVE MODULE' : spec.label,
        object3D: trayGroup,
        materialSlot: slotName,
        technicalRole: 'solid',
        explodeOffset: [0, explodeY, explodeZ],
        guideAnchors: [[0, trayY, trayZ - TRAY_D * 0.5]],
        calloutAnchor: isActive ? [TRAY_W * 0.5, trayY, trayZ + 0.042] : undefined,
      })
    }

    root.add(labelPlatesGroup)
    parts.push({
      id: 'label_plates',
      label: 'Blank Etched Label Plates',
      object3D: labelPlatesGroup,
      materialSlot: 'label',
      technicalRole: 'wireframe-detail',
      explodeOffset: [0, 0.016, 0.080],
    })

    // =========================================================================
    // 4. SEVEN RAIL MODULES (4 LEFT + 3 REAR, 14 x 145 x 18 mm)
    // =========================================================================
    const leftRailGeom = createRoundedExtrudeBox(tracker, RAIL_THICK, RAIL_H, RAIL_LEN, 0.0014, 2, 10)
    const leftRailYCenters = [0.104, 0.078, 0.052, 0.026]
    for (let i = 0; i < leftRailYCenters.length; i++) {
      const id = `rail_left_0${i + 1}`
      const g = new THREE.Group()
      g.name = id
      const rail = new THREE.Mesh(leftRailGeom, trayMat)
      // Positioned along -X flank mating cleanly into trays (-0.105) and spine front (-0.071)
      rail.position.set(-0.111, leftRailYCenters[i], -0.002)
      g.add(rail)
      root.add(g)
      parts.push({
        id,
        label: `Left Rail Module 0${i + 1}`,
        object3D: g,
        materialSlot: 'tray',
        technicalRole: 'solid',
        explodeOffset: [-0.036 - (3 - i) * 0.003, (3 - i) * 0.002, 0],
        guideAnchors: [[-0.105, leftRailYCenters[i], -0.002]],
      })
    }

    const rearRailGeom = createRoundedExtrudeBox(tracker, RAIL_LEN, RAIL_H, RAIL_THICK, 0.0014, 2, 10)
    const rearRailYCenters = [0.098, 0.066, 0.034]
    for (let i = 0; i < rearRailYCenters.length; i++) {
      const id = `rail_rear_0${i + 1}`
      const g = new THREE.Group()
      g.name = id
      const rail = new THREE.Mesh(rearRailGeom, trayMat)
      // Mounted to rear of spine (-0.079), shifted left (-0.025) to leave rear-right clear for connector
      rail.position.set(-0.025, rearRailYCenters[i], SPINE_CENTER_Z - SPINE_THICK * 0.5 - RAIL_THICK * 0.5 + 0.001)
      g.add(rail)
      root.add(g)
      parts.push({
        id,
        label: `Rear Rail Module 0${i + 1}`,
        object3D: g,
        materialSlot: 'tray',
        technicalRole: 'solid',
        explodeOffset: [0, (2 - i) * 0.002, -0.032 - (2 - i) * 0.003],
        guideAnchors: [[-0.025, rearRailYCenters[i], SPINE_CENTER_Z - SPINE_THICK * 0.5]],
      })
    }

    // =========================================================================
    // 5. CONNECTOR BLOCK (40 x 30 x 12 mm) + 2 x 8 BRASS PINS
    // =========================================================================
    const CONN_X = 0.082
    const CONN_Y = 0.056
    const CONN_Z = SPINE_CENTER_Z - SPINE_THICK * 0.5 - 0.005 // Overlaps spine rear cleanly

    const connectorGroup = new THREE.Group()
    connectorGroup.name = 'connector'
    const connHousing = new THREE.Mesh(
      createRoundedExtrudeBox(tracker, 0.040, 0.030, 0.012, 0.0014, 2, 10),
      connectorMat
    )
    connHousing.position.set(CONN_X, CONN_Y, CONN_Z)
    connectorGroup.add(connHousing)

    // Machined connector flange collar around rear pin bay
    const connCollarShape = createRoundedRectShape(0.036, 0.024, 0.002)
    connCollarShape.holes.push(createRoundedHolePath(0.030, 0.016, 0.0012))
    const connCollarGeom = tracker.g(
      new THREE.ExtrudeGeometry(connCollarShape, {
        depth: 0.003,
        bevelEnabled: false,
        curveSegments: 8,
      })
    )
    const connCollar = new THREE.Mesh(connCollarGeom, connectorMat)
    connCollar.position.set(CONN_X, CONN_Y, CONN_Z - 0.008)
    connectorGroup.add(connCollar)

    root.add(connectorGroup)
    parts.push({
      id: 'connector',
      label: 'API SURFACE',
      object3D: connectorGroup,
      materialSlot: 'connector',
      technicalRole: 'solid',
      explodeOffset: [0, 0, -0.036],
      guideAnchors: [[CONN_X, CONN_Y, CONN_Z + 0.004]],
      calloutAnchor: [CONN_X + 0.020, CONN_Y + 0.006, CONN_Z - 0.005],
    })

    const pinsGroup = new THREE.Group()
    pinsGroup.name = 'connector_pins'
    const pinProto = createRoundedExtrudeBox(tracker, 0.0016, 0.0085, 0.0016, 0.0003, 1, 6)
    const pinGridGeom = createGridArray(tracker, pinProto, 8, 2, 0.0036, 0.0075)
    pinGridGeom.rotateX(Math.PI / 2)
    const pinsMesh = new THREE.Mesh(pinGridGeom, pinMat)
    pinsMesh.position.set(CONN_X, CONN_Y, CONN_Z - 0.0085)
    pinsGroup.add(pinsMesh)

    root.add(pinsGroup)
    parts.push({
      id: 'connector_pins',
      label: 'Connector Pin Header (2x8)',
      object3D: pinsGroup,
      materialSlot: 'pin',
      technicalRole: 'wireframe-detail',
      explodeOffset: [0, 0, -0.052],
      guideAnchors: [[CONN_X, CONN_Y, CONN_Z - 0.005]],
    })

    // =========================================================================
    // 6. GLASS LAYER (220 x 150 x 2 mm)
    // =========================================================================
    if (showGlass) {
      const glassGroup = new THREE.Group()
      glassGroup.name = 'glass'
      const glassMesh = new THREE.Mesh(
        createRoundedExtrudeBox(tracker, GLASS_W, GLASS_H, GLASS_D, 0.0012, 1, 10),
        glassMat
      )
      glassMesh.position.set(0, GLASS_Y, 0.001)
      glassGroup.add(glassMesh)

      root.add(glassGroup)
      parts.push({
        id: 'glass',
        label: 'UI LAYER',
        object3D: glassGroup,
        materialSlot: 'glass',
        technicalRole: 'transparent-shell',
        explodeOffset: [0, 0.044, 0],
        guideAnchors: [[-0.095, GLASS_Y, 0.065], [0.095, GLASS_Y, -0.065]],
        calloutAnchor: [-GLASS_W * 0.5 + 0.012, GLASS_Y, 0.052],
      })
    }

    // =========================================================================
    // 7. TOP BEZEL FRAME (240 x 170 x 6 mm) + 3x3 TACTILE DOT GRID
    // =========================================================================
    const bezelGroup = new THREE.Group()
    bezelGroup.name = 'bezel'
    const bezelShape = createRoundedRectShape(BEZEL_W, BEZEL_D, 0.003)
    bezelShape.holes.push(createRoundedHolePath(BEZEL_W - 0.036, BEZEL_D - 0.036, 0.002))
    const bezelGeom = tracker.g(
      new THREE.ExtrudeGeometry(bezelShape, {
        depth: BEZEL_H - 0.0014,
        bevelEnabled: true,
        bevelThickness: 0.0007,
        bevelSize: 0.0007,
        bevelSegments: 2,
        curveSegments: 10,
      })
    )
    bezelGeom.rotateX(-Math.PI / 2)
    bezelGeom.translate(0, BEZEL_Y - (BEZEL_H - 0.0014) * 0.5, 0)
    const bezelMesh = new THREE.Mesh(bezelGeom, chassisMat)
    bezelGroup.add(bezelMesh)

    root.add(bezelGroup)
    parts.push({
      id: 'bezel',
      label: 'Top Bezel Frame',
      object3D: bezelGroup,
      materialSlot: 'chassis',
      technicalRole: 'solid',
      explodeOffset: [0, 0.064, 0],
      guideAnchors: [
        [-0.110, BEZEL_Y, 0.075],
        [0.110, BEZEL_Y, 0.075],
      ],
    })

    const tactileGroup = new THREE.Group()
    tactileGroup.name = 'tactile_grid'
    const dotProto = tracker.g(new THREE.CylinderGeometry(0.0015, 0.0017, 0.0016, 16))
    const dotGridGeom = createGridArray(tracker, dotProto, 3, 3, 0.0042, 0.0042)
    const dotMesh = new THREE.Mesh(dotGridGeom, tactileMat)
    // Positioned cleanly on top-front-right bezel border rim
    dotMesh.position.set(0.095, BEZEL_Y + BEZEL_H * 0.5 + 0.0004, 0.076)
    tactileGroup.add(dotMesh)

    root.add(tactileGroup)
    parts.push({
      id: 'tactile_grid',
      label: 'ACCESSIBILITY',
      object3D: tactileGroup,
      materialSlot: 'tactile',
      technicalRole: 'wireframe-detail',
      explodeOffset: [0, 0.073, 0],
      guideAnchors: [[0.095, BEZEL_Y + BEZEL_H * 0.5, 0.076]],
      calloutAnchor: [0.095, BEZEL_Y + BEZEL_H * 0.5 + 0.001, 0.076],
    })

    return {
      root,
      parts,
      groundingMode: 'auto-y0',
    }
  },
}
