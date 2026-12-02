import * as THREE from 'three'
import {
  createGridArray,
  createHollowLatheGeometry,
  createRadialArray,
  createRoundedExtrudeBox,
  createRoundedRectShape,
  createSuperellipseShape,
  createVariableTubeGeometry,
} from '../core/geometry.ts'
import { createProceduralGraphic } from '../core/materials.ts'
import type { ObjectDefinition, PartSpec } from '../core/types.ts'

export const silverLaptopDefinition: ObjectDefinition = {
  id: 'silver-laptop',
  name: '14" Unibody Pro Laptop',
  category: 'Consumer Electronics',
  defaultDimensionsMm: [312, 16, 221],
  defaultView: {
    azimuthDeg: 38,
    elevationDeg: 28,
    blueprintCode: 'LAPTOP_PRO_14',
  },
  materialSlots: [
    {
      id: 'chassis-silver',
      label: 'Unibody Brushed Silver',
      preset: 'brushed-silver',
      color: '#d6dbe2',
      metalness: 0.9,
      roughness: 0.25,
      anisotropy: 0.6,
      grainScale: 6,
    },
    {
      id: 'keycap-obsidian',
      label: 'Keycap Matte Polymer',
      preset: 'matte-polymer',
      color: '#181c23',
      roughness: 0.7,
      grainScale: 8,
    },
    {
      id: 'trackpad-glass',
      label: 'Haptic Trackpad Surface',
      preset: 'anodized-aluminum',
      color: '#cbd2dc',
      metalness: 0.68,
      roughness: 0.28,
      grainScale: 4,
    },
    {
      id: 'pcb-substrate',
      label: 'Logic Board Solder Mask',
      preset: 'matte-polymer',
      color: '#114232',
      roughness: 0.48,
      grainScale: 4,
    },
    {
      id: 'copper-thermal',
      label: 'Heatpipe Copper',
      preset: 'brass',
      color: '#c97a4b',
      metalness: 0.92,
      roughness: 0.26,
      grainScale: 5,
    },
    {
      id: 'battery-enclosure',
      label: 'Lithium Pack Foil',
      preset: 'matte-polymer',
      color: '#1e293b',
      roughness: 0.56,
      grainScale: 4,
    },
    {
      id: 'hinge-steel',
      label: 'Clutch Barrel & Shafts',
      preset: 'matte-polymer',
      color: '#14181f',
      roughness: 0.52,
      grainScale: 4,
    },
    {
      id: 'display-glass',
      label: 'Anti-Reflective Cover Glass',
      preset: 'coated-glass',
      color: '#cbd5e1',
      opacity: 0.12,
      roughness: 0.05,
    },
    {
      id: 'display-screen',
      label: 'Retina OLED Active Matrix',
      preset: 'emissive-display',
      color: '#ffffff',
      emissive: '#ffffff',
      emissiveIntensity: 0.9,
    },
    {
      id: 'feet-rubber',
      label: 'Elastomer Anti-Slip Feet',
      preset: 'tpu-rubber',
      color: '#1e2229',
      roughness: 0.9,
      grainScale: 6,
    },
  ],
  params: [
    {
      id: 'lidAngleDeg',
      label: 'Display Hinge Angle',
      type: 'slider',
      min: 0,
      max: 135,
      step: 1,
      defaultValue: 108,
      unit: 'deg',
    },
    {
      id: 'showInternals',
      label: 'Include Internal Architecture',
      type: 'toggle',
      defaultValue: true,
    },
  ],
  build: ctx => {
    const lidAngleDeg = Number(ctx.params.lidAngleDeg ?? 108)
    const showInternals = Boolean(ctx.params.showInternals ?? true)

    const W = 0.312
    const D = 0.221
    const footH = 0.0018
    const baseFloorY = footH
    const baseTopY = 0.0108

    const root = new THREE.Group()
    root.name = 'SilverLaptop14'
    const parts: PartSpec[] = []

    // 1. Four Corner Anti-Slip Elastomer Feet (grounded at y = 0)
    const feetGroup = new THREE.Group()
    feetGroup.name = 'rubber-feet'
    const footGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0085, 0.009, footH + 0.0004, 32))
    const footOffsets: Array<[number, number, number]> = [
      [-0.124, (footH + 0.0004) / 2, -0.082],
      [0.124, (footH + 0.0004) / 2, -0.082],
      [-0.124, (footH + 0.0004) / 2, 0.082],
      [0.124, (footH + 0.0004) / 2, 0.082],
    ]
    for (const [fx, fy, fz] of footOffsets) {
      const m = new THREE.Mesh(footGeom, ctx.mat('feet-rubber'))
      m.position.set(fx, fy, fz)
      feetGroup.add(m)
    }
    root.add(feetGroup)
    parts.push({
      id: 'rubber-feet',
      label: 'Anti-Slip Feet',
      object3D: feetGroup,
      explodeOffset: [0, -0.048, 0],
      guideAnchors: [
        [-0.124, footH, -0.082],
        [0.124, footH, -0.082],
        [-0.124, footH, 0.082],
        [0.124, footH, 0.082],
      ],
      calloutAnchor: [-0.124, footH * 0.5, 0.082],
    })

    // 2. CNC Unibody Lower Case Tub (floor slab + hollowed perimeter rim + side port recesses)
    const lowerGroup = new THREE.Group()
    lowerGroup.name = 'bottom-unibody'

    const outerChassisShape = createRoundedRectShape(W, D, 0.012)
    const floorGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(outerChassisShape, {
        depth: 0.0024,
        bevelEnabled: true,
        bevelSize: 0.0008,
        bevelThickness: 0.0006,
        bevelSegments: 2,
        curveSegments: 14,
      })
    )
    floorGeom.rotateX(-Math.PI / 2)
    floorGeom.computeVertexNormals()
    const floorMesh = new THREE.Mesh(floorGeom, ctx.mat('chassis-silver'))
    floorMesh.position.y = baseFloorY + 0.0006
    lowerGroup.add(floorMesh)

    const tubWallShape = createRoundedRectShape(W, D, 0.012)
    const tubCavityPts = createRoundedRectShape(W - 0.014, D - 0.014, 0.008).getPoints(56)
    const tubHole = new THREE.Path(tubCavityPts.reverse())
    tubWallShape.holes.push(tubHole)

    const wallHeight = baseTopY - (baseFloorY + 0.0026)
    const tubWallGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(tubWallShape, {
        depth: wallHeight,
        bevelEnabled: true,
        bevelSize: 0.0004,
        bevelThickness: 0.0004,
        bevelSegments: 2,
        curveSegments: 14,
      })
    )
    tubWallGeom.rotateX(-Math.PI / 2)
    tubWallGeom.computeVertexNormals()
    const wallMesh = new THREE.Mesh(tubWallGeom, ctx.mat('chassis-silver'))
    wallMesh.position.y = baseFloorY + 0.0026
    lowerGroup.add(wallMesh)

    // Left/Right USB-C port bezels
    const usbPortGeom = createRoundedExtrudeBox(ctx.tracker, 0.0022, 0.0032, 0.0088, 0.0012, 2, 10)
    for (const zOff of [-0.058, -0.042]) {
      const leftPort = new THREE.Mesh(usbPortGeom, ctx.mat('hinge-steel'))
      leftPort.position.set(-W / 2 + 0.0004, baseFloorY + 0.0058, zOff)
      lowerGroup.add(leftPort)
    }
    const rightPort = new THREE.Mesh(usbPortGeom, ctx.mat('hinge-steel'))
    rightPort.position.set(W / 2 - 0.0004, baseFloorY + 0.0058, -0.052)
    lowerGroup.add(rightPort)

    root.add(lowerGroup)
    parts.push({
      id: 'bottom-unibody',
      label: 'Unibody Lower Case',
      object3D: lowerGroup,
      explodeOffset: [0, -0.022, 0],
      guideAnchors: [
        [-0.142, baseTopY, -0.095],
        [0.142, baseTopY, -0.095],
        [-0.142, baseTopY, 0.095],
        [0.142, baseTopY, 0.095],
      ],
      calloutAnchor: [-W / 2, baseFloorY + 0.005, 0.035],
    })

    if (showInternals) {
      // 3. Multi-Cell Lithium Battery Pack (front internal bay)
      const batteryGroup = new THREE.Group()
      batteryGroup.name = 'battery-pack'
      const cellGeom = createRoundedExtrudeBox(ctx.tracker, 0.066, 0.0054, 0.076, 0.0025, 2, 10)
      for (let i = 0; i < 4; i++) {
        const cell = new THREE.Mesh(cellGeom, ctx.mat('battery-enclosure'))
        cell.position.set(-0.105 + i * 0.07, baseFloorY + 0.0055, 0.054)
        batteryGroup.add(cell)
      }

      const batLabelTex = createProceduralGraphic(ctx.tracker, 256, 96, g => {
        g.clear('#1e293b')
        g.strokeRect(6, 6, 244, 84, '#475569', 2)
        g.drawMonoText('72.4 WH LI-ION', 18, 22, '#f8fafc', 2)
        g.drawMonoText('11.4V  6350MAH', 18, 52, '#94a3b8', 2)
      })
      const batLabelMat = ctx.tracker.m(
        new THREE.MeshStandardMaterial({
          name: 'battery-rating-plate',
          map: batLabelTex,
          roughness: 0.45,
          metalness: 0.1,
        })
      )
      const batPlateGeom = ctx.tracker.g(new THREE.BoxGeometry(0.14, 0.0004, 0.048))
      const batPlate = new THREE.Mesh(batPlateGeom, batLabelMat)
      batPlate.position.set(0, baseFloorY + 0.0084, 0.054)
      batteryGroup.add(batPlate)

      root.add(batteryGroup)
      parts.push({
        id: 'battery-pack',
        label: 'Lithium Battery Pack',
        object3D: batteryGroup,
        explodeOffset: [0, 0.032, 0.032],
        guideAnchors: [
          [-0.12, baseFloorY + 0.005, 0.054],
          [0.12, baseFloorY + 0.005, 0.054],
        ],
        calloutAnchor: [0.135, baseFloorY + 0.006, 0.062],
      })

      // 4. Main Logic Board + Central SoC Package
      const pcbGroup = new THREE.Group()
      pcbGroup.name = 'logic-board'
      const pcbTraceTex = createProceduralGraphic(ctx.tracker, 256, 128, g => {
        g.clear('#0f3d2e')
        g.strokeRect(4, 4, 248, 120, '#d4af37', 2)
        for (let i = 0; i < 9; i++) {
          const y = 18 + i * 11
          g.drawLine(16, y, 108, y, '#1f6f54', 2)
          g.drawLine(148, y, 240, y, '#1f6f54', 2)
        }
        g.fillRect(108, 34, 40, 60, '#1e293b')
        g.strokeRect(108, 34, 40, 60, '#cbd5e1', 2)
        g.drawMonoText('M-SOC', 113, 58, '#f8fafc', 1)
      })
      const pcbMat = ctx.tracker.m(
        new THREE.MeshStandardMaterial({
          name: 'logic-pcb-surface',
          map: pcbTraceTex,
          roughness: 0.42,
          metalness: 0.18,
        })
      )
      const pcbBoardGeom = createRoundedExtrudeBox(ctx.tracker, 0.21, 0.0018, 0.082, 0.003, 1, 10)
      const pcbMesh = new THREE.Mesh(pcbBoardGeom, pcbMat)
      pcbMesh.position.set(0, baseFloorY + 0.0046, -0.044)
      pcbGroup.add(pcbMesh)

      const socDieGeom = createRoundedExtrudeBox(ctx.tracker, 0.034, 0.0022, 0.03, 0.002, 2, 10)
      const socDie = new THREE.Mesh(socDieGeom, ctx.mat('chassis-silver'))
      socDie.position.set(0, baseFloorY + 0.0064, -0.044)
      pcbGroup.add(socDie)

      root.add(pcbGroup)
      parts.push({
        id: 'logic-board',
        label: 'Main Logic Board',
        object3D: pcbGroup,
        explodeOffset: [0, 0.056, -0.015],
        guideAnchors: [
          [-0.095, baseFloorY + 0.0046, -0.075],
          [0.095, baseFloorY + 0.0046, -0.075],
          [-0.095, baseFloorY + 0.0046, -0.015],
          [0.095, baseFloorY + 0.0046, -0.015],
        ],
        calloutAnchor: [-0.105, baseFloorY + 0.005, -0.044],
      })

      // 5. Dual Blower Fans & Copper Heatpipe Thermal Assembly
      const thermalGroup = new THREE.Group()
      thermalGroup.name = 'cooling-assembly'
      const shroudGeom = createHollowLatheGeometry(
        ctx.tracker,
        [
          [0.024, 0],
          [0.024, 0.0046],
        ],
        0.0022,
        { floorThickness: 0.0008, innerBoreRadius: 0.005, radialSegments: 36 }
      )
      const bladeProto = ctx.tracker.g(new THREE.BoxGeometry(0.009, 0.0032, 0.001))
      bladeProto.translate(0.012, 0.0024, 0)
      const impellerGeom = createRadialArray(ctx.tracker, bladeProto, 16, 0.001)

      for (const sideX of [-0.088, 0.088]) {
        const shroud = new THREE.Mesh(shroudGeom, ctx.mat('hinge-steel'))
        shroud.position.set(sideX, baseFloorY + 0.0044, -0.056)
        thermalGroup.add(shroud)

        const impeller = new THREE.Mesh(impellerGeom, ctx.mat('keycap-obsidian'))
        impeller.position.set(sideX, baseFloorY + 0.0046, -0.056)
        thermalGroup.add(impeller)
      }

      const heatpipeGeom = createVariableTubeGeometry(
        ctx.tracker,
        [
          [-0.088, baseFloorY + 0.0082, -0.058],
          [-0.038, baseFloorY + 0.0082, -0.044],
          [0, baseFloorY + 0.0082, -0.044],
          [0.038, baseFloorY + 0.0082, -0.044],
          [0.088, baseFloorY + 0.0082, -0.058],
        ],
        [0.0042, 0.0014],
        { tubularSegments: 40, radialSegments: 28 }
      )
      const heatpipe = new THREE.Mesh(heatpipeGeom, ctx.mat('copper-thermal'))
      thermalGroup.add(heatpipe)

      root.add(thermalGroup)
      parts.push({
        id: 'cooling-assembly',
        label: 'Dual Blower Thermal Module',
        object3D: thermalGroup,
        explodeOffset: [0, 0.084, -0.028],
        guideAnchors: [
          [-0.088, baseFloorY + 0.006, -0.056],
          [0.088, baseFloorY + 0.006, -0.056],
        ],
        calloutAnchor: [0.112, baseFloorY + 0.007, -0.056],
      })
    }

    // 6. CNC Top Palmrest Deck (with CSG-free keyboard well & trackpad cutout)
    const deckGroup = new THREE.Group()
    deckGroup.name = 'top-deck'
    const deckShape = createRoundedRectShape(W, D, 0.012)

    const kbWellW = 0.272
    const kbWellD = 0.102
    const kbCenterZ = -0.026
    const kbHolePts = createRoundedRectShape(kbWellW, kbWellD, 0.004).getPoints(32)
    const kbHole = new THREE.Path(
      kbHolePts.map(p => new THREE.Vector2(p.x, p.y - kbCenterZ)).reverse()
    )
    deckShape.holes.push(kbHole)

    const tpW = 0.13
    const tpD = 0.08
    const tpCenterZ = 0.062
    const tpHolePts = createRoundedRectShape(tpW, tpD, 0.0045).getPoints(32)
    const tpHole = new THREE.Path(
      tpHolePts.map(p => new THREE.Vector2(p.x, p.y - tpCenterZ)).reverse()
    )
    deckShape.holes.push(tpHole)

    const deckGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(deckShape, {
        depth: 0.002,
        bevelEnabled: true,
        bevelSize: 0.0004,
        bevelThickness: 0.0003,
        bevelSegments: 2,
        curveSegments: 14,
      })
    )
    deckGeom.rotateX(-Math.PI / 2)
    deckGeom.computeVertexNormals()
    const deckMesh = new THREE.Mesh(deckGeom, ctx.mat('chassis-silver'))
    deckMesh.position.y = baseTopY - 0.0004
    deckGroup.add(deckMesh)

    // Recessed keyboard well floor plate
    const kbTrayGeom = ctx.tracker.g(new THREE.BoxGeometry(kbWellW + 0.004, 0.0008, kbWellD + 0.004))
    const kbTray = new THREE.Mesh(kbTrayGeom, ctx.mat('hinge-steel'))
    kbTray.position.set(0, baseTopY - 0.0006, kbCenterZ)
    deckGroup.add(kbTray)

    root.add(deckGroup)
    parts.push({
      id: 'top-deck',
      label: 'CNC Palmrest Top Deck',
      object3D: deckGroup,
      explodeOffset: [0, 0.114, 0],
      guideAnchors: [
        [-0.142, baseTopY + 0.001, -0.095],
        [0.142, baseTopY + 0.001, -0.095],
        [-0.142, baseTopY + 0.001, 0.095],
        [0.142, baseTopY + 0.001, 0.095],
      ],
      calloutAnchor: [-W / 2 + 0.006, baseTopY + 0.001, 0.055],
    })

    // 7. Backlit Scissor Keycap Matrix (merged 14x5 array + wide spacebar)
    const kbGroup = new THREE.Group()
    kbGroup.name = 'keycap-matrix'
    const keyProto = createRoundedExtrudeBox(ctx.tracker, 0.0165, 0.0016, 0.0162, 0.0022, 2, 8)
    const keysGridGeom = createGridArray(
      ctx.tracker,
      keyProto,
      14,
      5,
      0.019,
      0.019,
      (col, row) => !(row === 4 && col >= 4 && col <= 9)
    )
    const keysMesh = new THREE.Mesh(keysGridGeom, ctx.mat('keycap-obsidian'))
    keysMesh.position.set(0, baseTopY + 0.0008, kbCenterZ)
    kbGroup.add(keysMesh)

    const spacebarGeom = createRoundedExtrudeBox(ctx.tracker, 0.11, 0.0016, 0.0162, 0.0022, 2, 8)
    const spacebar = new THREE.Mesh(spacebarGeom, ctx.mat('keycap-obsidian'))
    spacebar.position.set(0, baseTopY + 0.0008, kbCenterZ + 2 * 0.019)
    kbGroup.add(spacebar)

    root.add(kbGroup)
    parts.push({
      id: 'keycap-matrix',
      label: 'Backlit Keyboard Matrix',
      object3D: kbGroup,
      explodeOffset: [0, 0.148, -0.01],
      guideAnchors: [
        [-0.12, baseTopY + 0.001, kbCenterZ],
        [0.12, baseTopY + 0.001, kbCenterZ],
      ],
      calloutAnchor: [0.13, baseTopY + 0.0015, kbCenterZ],
    })

    // 8. Haptic Glass Force-Touch Trackpad
    const tpGroup = new THREE.Group()
    tpGroup.name = 'glass-trackpad'
    const tpPadGeom = createRoundedExtrudeBox(ctx.tracker, tpW - 0.0016, 0.0015, tpD - 0.0016, 0.004, 2, 10)
    const tpMesh = new THREE.Mesh(tpPadGeom, ctx.mat('trackpad-glass'))
    tpMesh.position.set(0, baseTopY + 0.0008, tpCenterZ)
    tpGroup.add(tpMesh)

    root.add(tpGroup)
    parts.push({
      id: 'glass-trackpad',
      label: 'Force Touch Trackpad',
      object3D: tpGroup,
      explodeOffset: [0, 0.14, 0.045],
      guideAnchors: [[0, baseTopY + 0.0008, tpCenterZ]],
      calloutAnchor: [0.064, baseTopY + 0.0012, tpCenterZ + 0.02],
    })

    // 9. Torque Hinge Clutch Barrel
    const hingeY = baseTopY + 0.0016
    const hingeZ = -D / 2 + 0.009
    const hingeGroup = new THREE.Group()
    hingeGroup.name = 'hinge-clutch'
    const clutchGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0042, 0.0042, 0.21, 32))
    clutchGeom.rotateZ(Math.PI / 2)
    const clutchMesh = new THREE.Mesh(clutchGeom, ctx.mat('hinge-steel'))
    clutchMesh.position.set(0, hingeY, hingeZ)
    hingeGroup.add(clutchMesh)

    root.add(hingeGroup)
    parts.push({
      id: 'hinge-clutch',
      label: 'Torque Hinge Clutch',
      object3D: hingeGroup,
      explodeOffset: [0, 0.118, -0.048],
      guideAnchors: [
        [-0.095, hingeY, hingeZ],
        [0.095, hingeY, hingeZ],
      ],
      calloutAnchor: [-0.105, hingeY, hingeZ],
    })

    // 10. Nested Hinged Display Lid Pivot (rotates lid shell, OLED panel & cover glass together!)
    const lidPivot = new THREE.Group()
    lidPivot.name = 'lid-pivot'
    lidPivot.position.set(0, hingeY, hingeZ)
    lidPivot.rotation.x = -THREE.MathUtils.degToRad(lidAngleDeg)
    root.add(lidPivot)

    const lidD = D - 0.003
    const lidCenterZ = lidD / 2

    // 10a. CNC Display Lid Shell
    const lidShellGroup = new THREE.Group()
    lidShellGroup.name = 'display-lid'
    const lidBackShape = createRoundedRectShape(W, lidD, 0.012)
    const lidBackGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(lidBackShape, {
        depth: 0.0026,
        bevelEnabled: true,
        bevelSize: 0.0007,
        bevelThickness: 0.0006,
        bevelSegments: 2,
        curveSegments: 14,
      })
    )
    lidBackGeom.rotateX(-Math.PI / 2)
    lidBackGeom.computeVertexNormals()
    const lidBackMesh = new THREE.Mesh(lidBackGeom, ctx.mat('chassis-silver'))
    lidBackMesh.position.set(0, 0.0014, lidCenterZ)
    lidShellGroup.add(lidBackMesh)

    // Bezel perimeter lip around display cavity
    const bezelRimShape = createRoundedRectShape(W - 0.002, lidD - 0.002, 0.011)
    const bezelCavityPts = createRoundedRectShape(W - 0.014, lidD - 0.016, 0.006).getPoints(36)
    bezelRimShape.holes.push(new THREE.Path(bezelCavityPts.reverse()))
    const bezelRimGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(bezelRimShape, {
        depth: 0.0016,
        bevelEnabled: false,
        curveSegments: 14,
      })
    )
    bezelRimGeom.rotateX(-Math.PI / 2)
    bezelRimGeom.computeVertexNormals()
    const bezelRimMesh = new THREE.Mesh(bezelRimGeom, ctx.mat('hinge-steel'))
    bezelRimMesh.position.set(0, -0.0002, lidCenterZ)
    lidShellGroup.add(bezelRimMesh)

    lidPivot.add(lidShellGroup)
    parts.push({
      id: 'display-lid',
      label: 'CNC Display Lid Shell',
      object3D: lidShellGroup,
      explodeOffset: [0, 0.032, -0.025],
      guideAnchors: [
        [-0.095, 0.001, 0.004],
        [0.095, 0.001, 0.004],
      ],
      calloutAnchor: [W / 2 - 0.005, 0.002, lidD * 0.72],
    })

    // 10b. Retina OLED Active Panel (child of lidShellGroup so it inherits lid explode + hinge angle)
    const lcdGroup = new THREE.Group()
    lcdGroup.name = 'lcd-panel'
    const screenTex = createProceduralGraphic(ctx.tracker, 512, 320, g => {
      g.clear('#0b1220')
      g.fillRect(0, 0, 512, 26, '#111827')
      g.drawMonoText('SKYTRACK 3D STUDIO  //  CAD TELEMETRY', 18, 9, '#93c5fd', 1)
      g.strokeRect(18, 40, 290, 256, '#1d4ed8', 2)
      g.drawCircle(163, 168, 76, '#2563eb', false, 2)
      g.drawTicks(163, 168, 82, 92, 24, '#38bdf8', 2)
      g.drawArc(163, 168, 62, -Math.PI * 0.7, Math.PI * 0.45, '#22d3ee', 3)
      g.drawLine(115, 168, 211, 168, '#3b82f6', 1)
      g.drawLine(163, 120, 163, 216, '#3b82f6', 1)

      g.strokeRect(324, 40, 170, 120, '#334155', 2)
      g.drawMonoText('MESH OK', 340, 58, '#34d399', 2)
      g.drawMonoText('GLTF 2.0', 340, 86, '#e2e8f0', 2)
      g.drawMonoText('Y0 LOCK', 340, 114, '#60a5fa', 2)

      g.strokeRect(324, 174, 170, 122, '#334155', 2)
      for (let b = 0; b < 5; b++) {
        const bh = 28 + b * 14
        g.fillRect(342 + b * 28, 278 - bh, 18, bh, '#3b82f6')
      }
    })
    const screenMat = ctx.tracker.m(
      new THREE.MeshStandardMaterial({
        name: 'oled-active-matrix',
        map: screenTex,
        emissive: new THREE.Color('#ffffff'),
        emissiveMap: screenTex,
        emissiveIntensity: 0.75,
        roughness: 0.25,
        metalness: 0.05,
      })
    )
    const lcdGeom = ctx.tracker.g(new THREE.BoxGeometry(W - 0.018, 0.0008, lidD - 0.022))
    const lcdMesh = new THREE.Mesh(lcdGeom, screenMat)
    lcdMesh.position.set(0, 0.0004, lidCenterZ)
    lcdGroup.add(lcdMesh)

    lidShellGroup.add(lcdGroup)
    parts.push({
      id: 'lcd-panel',
      label: 'Retina OLED Panel',
      object3D: lcdGroup,
      explodeOffset: [0, -0.032, 0],
      guideAnchors: [
        [-0.135, 0.0004, lidCenterZ - 0.08],
        [0.135, 0.0004, lidCenterZ - 0.08],
        [-0.135, 0.0004, lidCenterZ + 0.08],
        [0.135, 0.0004, lidCenterZ + 0.08],
      ],
      calloutAnchor: [-W / 2 + 0.012, 0.0004, lidD * 0.52],
    })

    // 10c. Anti-Reflective Coated Cover Glass (`transparent-shell` so Blueprint keeps OLED visible!)
    const glassGroup = new THREE.Group()
    glassGroup.name = 'display-cover-glass'
    const glassGeom = createRoundedExtrudeBox(
      ctx.tracker,
      W - 0.006,
      0.0006,
      lidD - 0.008,
      0.009,
      1,
      12
    )
    const glassMesh = new THREE.Mesh(glassGeom, ctx.mat('display-glass'))
    glassMesh.position.set(0, -0.0002, lidCenterZ)
    glassGroup.add(glassMesh)

    lidShellGroup.add(glassGroup)
    parts.push({
      id: 'display-cover-glass',
      label: 'Coated Cover Glass',
      object3D: glassGroup,
      technicalRole: 'transparent-shell',
      explodeOffset: [0, -0.066, 0],
      guideAnchors: [
        [-0.14, -0.0002, lidCenterZ - 0.085],
        [0.14, -0.0002, lidCenterZ - 0.085],
        [-0.14, -0.0002, lidCenterZ + 0.085],
        [0.14, -0.0002, lidCenterZ + 0.085],
      ],
      calloutAnchor: [W / 2 - 0.012, -0.0002, lidD * 0.34],
    })

    return {
      root,
      parts,
      groundingMode: 'auto-y0',
    }
  },
}
