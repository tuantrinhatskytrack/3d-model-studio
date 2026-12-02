import * as THREE from 'three'
import {
  createCrossSectionLoft,
  createGridArray,
  createHollowLatheGeometry,
  createLinearArray,
  createRoundedExtrudeBox,
  createRoundedRectShape,
  createSuperellipseShape,
  createVariableTubeGeometry,
} from '../core/geometry.ts'
import { createProceduralGraphic } from '../core/materials.ts'
import type { ObjectDefinition, PartSpec } from '../core/types.ts'

export const droneGcsDefinition: ObjectDefinition = {
  id: 'drone-gcs',
  name: 'Rugged Pelican Drone Ground Control Station',
  category: 'UAV Field Hardware',
  defaultDimensionsMm: [554, 452, 410],
  defaultView: {
    azimuthDeg: 38,
    elevationDeg: 28,
    blueprintCode: 'SKYTRACK_GCS_01',
  },
  materialSlots: [
    {
      id: 'case-polymer',
      label: 'Rugged Polypropylene Shell',
      preset: 'matte-polymer',
      color: '#2b3038',
      metalness: 0.03,
      roughness: 0.66,
      grainScale: 7,
    },
    {
      id: 'deck-anodized',
      label: 'Anodized Control Deck & Bezel',
      preset: 'anodized-aluminum',
      color: '#1b1f26',
      metalness: 0.72,
      roughness: 0.36,
      grainScale: 5,
    },
    {
      id: 'hardware-steel',
      label: 'Latches, Hinge & Hasps',
      preset: 'raw-steel',
      color: '#8f98a6',
      metalness: 0.88,
      roughness: 0.3,
      grainScale: 4,
    },
    {
      id: 'grip-tpu',
      label: 'Stick Grip, Wheels & Conduit',
      preset: 'tpu-rubber',
      color: '#181b20',
      roughness: 0.86,
      grainScale: 6,
    },
    {
      id: 'keycap-abs',
      label: 'Backlit Keycaps & Trackpad',
      preset: 'matte-polymer',
      color: '#14171c',
      roughness: 0.68,
      grainScale: 8,
    },
    {
      id: 'sma-brass',
      label: 'Gold SMA RF Connectors',
      preset: 'brass',
      color: '#d4a13e',
      metalness: 0.95,
      roughness: 0.24,
      grainScale: 4,
    },
    {
      id: 'safety-red',
      label: 'Guarded Switch & Valve Accent',
      preset: 'gloss-polymer',
      color: '#dc2626',
      roughness: 0.22,
      clearcoat: 0.65,
    },
    {
      id: 'pcb-avionics',
      label: 'Internal RF & SBC Module',
      preset: 'matte-polymer',
      color: '#0f3d2e',
      roughness: 0.45,
      grainScale: 4,
    },
    {
      id: 'gcs-display',
      label: 'Daylight Telemetry Display',
      preset: 'emissive-display',
      color: '#ffffff',
      emissive: '#ffffff',
      emissiveIntensity: 0.95,
    },
    {
      id: 'display-glass',
      label: 'Anti-Glare Cover Glass',
      preset: 'coated-glass',
      color: '#cbd5e1',
      opacity: 0.1,
      roughness: 0.05,
    },
  ],
  params: [
    {
      id: 'lidAngleDeg',
      label: 'Case Lid Angle',
      type: 'slider',
      min: 0,
      max: 118,
      step: 1,
      defaultValue: 105,
      unit: 'deg',
    },
    {
      id: 'trolleyExtendPct',
      label: 'Trolley Handle Extension',
      type: 'slider',
      min: 0,
      max: 100,
      step: 5,
      defaultValue: 20,
      unit: '%',
    },
    {
      id: 'showInternals',
      label: 'Include RF & Battery Bay',
      type: 'toggle',
      defaultValue: true,
    },
  ],
  build: ctx => {
    const lidAngleDeg = Number(ctx.params.lidAngleDeg ?? 105)
    const trolleyExtendPct = Number(ctx.params.trolleyExtendPct ?? 20)
    const showInternals = Boolean(ctx.params.showInternals ?? true)

    // Nominal rugged case coordinates in meters (1.0 = 1m)
    const W = 0.546
    const D = 0.376
    const lowerFloorY = 0.006
    const lowerWallH = 0.136
    const rimY = lowerFloorY + lowerWallH // 0.142
    const deckY = rimY - 0.016 // 0.126 recessed aluminum panel

    const root = new THREE.Group()
    root.name = 'RuggedDroneGCS'
    const parts: PartSpec[] = []

    // -------------------------------------------------------------------------
    // 1. Lower Rugged Case Tub + Structural Ribs + Corner Casters + Front/Side Handles + Latches
    // -------------------------------------------------------------------------
    const lowerCaseGroup = new THREE.Group()
    lowerCaseGroup.name = 'lower-case-tub'

    // Base skid pads resting at y = 0
    const skidPadGeom = createRoundedExtrudeBox(ctx.tracker, 0.044, 0.008, 0.044, 0.008, 2, 10)
    for (const [sx, sz] of [
      [-W / 2 + 0.046, -D / 2 + 0.042],
      [W / 2 - 0.046, -D / 2 + 0.042],
      [-W / 2 + 0.046, D / 2 - 0.042],
      [W / 2 - 0.046, D / 2 - 0.042],
    ]) {
      const pad = new THREE.Mesh(skidPadGeom, ctx.mat('case-polymer'))
      pad.position.set(sx, 0.004, sz)
      lowerCaseGroup.add(pad)
    }

    // Lower tub floor slab
    const floorShape = createRoundedRectShape(W - 0.014, D - 0.014, 0.028)
    const floorGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(floorShape, {
        depth: 0.014,
        bevelEnabled: true,
        bevelSize: 0.004,
        bevelThickness: 0.003,
        bevelSegments: 2,
        curveSegments: 14,
      })
    )
    floorGeom.rotateX(-Math.PI / 2)
    floorGeom.computeVertexNormals()
    const floorMesh = new THREE.Mesh(floorGeom, ctx.mat('case-polymer'))
    floorMesh.position.y = lowerFloorY + 0.003
    lowerCaseGroup.add(floorMesh)

    // Hollowed lower tub perimeter walls
    const tubOuterShape = createRoundedRectShape(W, D, 0.03)
    const tubInnerPts = createRoundedRectShape(W - 0.034, D - 0.034, 0.018).getPoints(48)
    tubOuterShape.holes.push(new THREE.Path(tubInnerPts.reverse()))
    const tubWallGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(tubOuterShape, {
        depth: lowerWallH - 0.016,
        bevelEnabled: true,
        bevelSize: 0.003,
        bevelThickness: 0.003,
        bevelSegments: 2,
        curveSegments: 14,
      })
    )
    tubWallGeom.rotateX(-Math.PI / 2)
    tubWallGeom.computeVertexNormals()
    const tubWallMesh = new THREE.Mesh(tubWallGeom, ctx.mat('case-polymer'))
    tubWallMesh.position.y = lowerFloorY + 0.014
    lowerCaseGroup.add(tubWallMesh)

    // Stepped gasket sealing flange along upper perimeter
    const rimShape = createRoundedRectShape(W + 0.012, D + 0.012, 0.032)
    const rimInnerPts = createRoundedRectShape(W - 0.026, D - 0.026, 0.018).getPoints(48)
    rimShape.holes.push(new THREE.Path(rimInnerPts.reverse()))
    const rimGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(rimShape, {
        depth: 0.014,
        bevelEnabled: true,
        bevelSize: 0.002,
        bevelThickness: 0.002,
        bevelSegments: 2,
        curveSegments: 14,
      })
    )
    rimGeom.rotateX(-Math.PI / 2)
    rimGeom.computeVertexNormals()
    const rimMesh = new THREE.Mesh(rimGeom, ctx.mat('case-polymer'))
    rimMesh.position.y = rimY - 0.014
    lowerCaseGroup.add(rimMesh)

    // Vertical structural ribs on front/rear/sides
    const frontRibGeom = createRoundedExtrudeBox(ctx.tracker, 0.016, lowerWallH - 0.026, 0.014, 0.004, 2, 10)
    for (const rx of [-0.195, -0.095, 0.095, 0.195]) {
      const fr = new THREE.Mesh(frontRibGeom, ctx.mat('case-polymer'))
      fr.position.set(rx, lowerFloorY + lowerWallH * 0.48, D / 2 + 0.002)
      lowerCaseGroup.add(fr)
      const rr = new THREE.Mesh(frontRibGeom, ctx.mat('case-polymer'))
      rr.position.set(rx, lowerFloorY + lowerWallH * 0.48, -D / 2 - 0.002)
      lowerCaseGroup.add(rr)
    }

    // Two rear-left corner caster wheel housings & inline-skate wheels (at -X end)
    const wheelGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.026, 0.026, 0.022, 32))
    wheelGeom.rotateX(Math.PI / 2)
    const hubCapGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.011, 0.011, 0.024, 24))
    hubCapGeom.rotateX(Math.PI / 2)
    const wheelPodGeom = createRoundedExtrudeBox(ctx.tracker, 0.056, 0.062, 0.044, 0.01, 2, 10)

    for (const wz of [-D / 2 + 0.046, D / 2 - 0.046]) {
      const pod = new THREE.Mesh(wheelPodGeom, ctx.mat('case-polymer'))
      pod.position.set(-W / 2 - 0.006, 0.035, wz)
      lowerCaseGroup.add(pod)

      const wheel = new THREE.Mesh(wheelGeom, ctx.mat('grip-tpu'))
      wheel.position.set(-W / 2 - 0.014, 0.026, wz)
      lowerCaseGroup.add(wheel)

      const hub = new THREE.Mesh(hubCapGeom, ctx.mat('hardware-steel'))
      hub.position.set(-W / 2 - 0.014, 0.026, wz)
      lowerCaseGroup.add(hub)
    }

    // Front pressure-equalization purge valve with red O-ring
    const valveBodyGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.016, 0.018, 0.016, 32))
    valveBodyGeom.rotateX(Math.PI / 2)
    const valveMesh = new THREE.Mesh(valveBodyGeom, ctx.mat('case-polymer'))
    valveMesh.position.set(0, rimY - 0.036, D / 2 + 0.005)
    lowerCaseGroup.add(valveMesh)

    const valveRingGeom = ctx.tracker.g(new THREE.TorusGeometry(0.013, 0.0025, 14, 32))
    const valveRing = new THREE.Mesh(valveRingGeom, ctx.mat('safety-red'))
    valveRing.position.set(0, rimY - 0.036, D / 2 + 0.01)
    lowerCaseGroup.add(valveRing)

    // Front folding ergonomic carry handle + Right-side folding carry handle
    const buildCarryHandle = (width: number) => {
      const hg = new THREE.Group()
      const mountGeom = createRoundedExtrudeBox(ctx.tracker, 0.024, 0.032, 0.018, 0.005, 2, 10)
      for (const sx of [-width / 2, width / 2]) {
        const m = new THREE.Mesh(mountGeom, ctx.mat('case-polymer'))
        m.position.set(sx, 0, 0.006)
        hg.add(m)
      }
      const barGeom = createVariableTubeGeometry(
        ctx.tracker,
        [
          [-width / 2, 0, 0.012],
          [-width / 2 + 0.012, -0.022, 0.036],
          [0, -0.026, 0.04],
          [width / 2 - 0.012, -0.022, 0.036],
          [width / 2, 0, 0.012],
        ],
        t => {
          const mid = Math.sin(t * Math.PI)
          return 0.0085 + 0.0055 * mid
        },
        { tubularSegments: 36, radialSegments: 28, capped: true }
      )
      hg.add(new THREE.Mesh(barGeom, ctx.mat('grip-tpu')))
      return hg
    }

    const frontHandle = buildCarryHandle(0.145)
    frontHandle.position.set(0, rimY - 0.068, D / 2 + 0.002)
    lowerCaseGroup.add(frontHandle)

    const sideHandle = buildCarryHandle(0.13)
    sideHandle.rotation.y = Math.PI / 2
    sideHandle.position.set(W / 2 + 0.002, rimY - 0.068, 0)
    lowerCaseGroup.add(sideHandle)

    // Stainless padlock hasp protectors on front lip
    const haspGeom = createRoundedExtrudeBox(ctx.tracker, 0.026, 0.014, 0.02, 0.003, 1, 8)
    for (const hx of [-0.15, 0.15]) {
      const hasp = new THREE.Mesh(haspGeom, ctx.mat('hardware-steel'))
      hasp.position.set(hx, rimY - 0.006, D / 2 + 0.004)
      lowerCaseGroup.add(hasp)
    }

    root.add(lowerCaseGroup)
    parts.push({
      id: 'lower-case-tub',
      label: 'Pelican Lower Tub & Wheels',
      object3D: lowerCaseGroup,
      explodeOffset: [0, -0.04, 0],
      guideAnchors: [
        [-0.22, rimY, 0.15],
        [0.22, rimY, 0.15],
        [-0.22, rimY, -0.15],
        [0.22, rimY, -0.15],
      ],
      calloutAnchor: [-W / 2 - 0.014, 0.04, D / 2 - 0.046],
    })

    // -------------------------------------------------------------------------
    // 2. Front Double-Throw Cam Latches
    // -------------------------------------------------------------------------
    const latchesGroup = new THREE.Group()
    latchesGroup.name = 'front-latches'
    const latchBodyGeom = createRoundedExtrudeBox(ctx.tracker, 0.046, 0.072, 0.018, 0.005, 2, 10)
    const latchPinGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0035, 0.0035, 0.052, 24))
    latchPinGeom.rotateZ(Math.PI / 2)

    for (const lx of [-0.115, 0.115]) {
      const lBody = new THREE.Mesh(latchBodyGeom, ctx.mat('case-polymer'))
      lBody.position.set(lx, rimY - 0.046, D / 2 + 0.014)
      lBody.rotation.x = 0.08
      latchesGroup.add(lBody)

      const pin = new THREE.Mesh(latchPinGeom, ctx.mat('hardware-steel'))
      pin.position.set(lx, rimY - 0.022, D / 2 + 0.016)
      latchesGroup.add(pin)
    }

    root.add(latchesGroup)
    parts.push({
      id: 'front-latches',
      label: 'Double-Throw Front Latches',
      object3D: latchesGroup,
      explodeOffset: [0, 0, 0.095],
      guideAnchors: [
        [-0.115, rimY - 0.036, D / 2 + 0.012],
        [0.115, rimY - 0.036, D / 2 + 0.012],
      ],
      calloutAnchor: [0.115, rimY - 0.046, D / 2 + 0.022],
    })

    // -------------------------------------------------------------------------
    // 3. Telescoping Rolling Trolley Handle (extends along +X from underside rails)
    // -------------------------------------------------------------------------
    const trolleyGroup = new THREE.Group()
    trolleyGroup.name = 'trolley-handle'

    // Fixed underside guide rail channels
    const railTrackGeom = createRoundedExtrudeBox(ctx.tracker, 0.36, 0.014, 0.02, 0.004, 1, 8)
    for (const tz of [-0.072, 0.072]) {
      const track = new THREE.Mesh(railTrackGeom, ctx.mat('case-polymer'))
      track.position.set(0.06, lowerFloorY + 0.002, tz)
      trolleyGroup.add(track)
    }

    // Telescoping aluminum bars + contoured grip (shifts outward with trolleyExtendPct)
    const extOffset = (trolleyExtendPct / 100) * 0.34
    const trolleyBarGroup = new THREE.Group()
    const armBarGeom = createRoundedExtrudeBox(ctx.tracker, 0.38, 0.012, 0.014, 0.003, 1, 8)
    for (const tz of [-0.072, 0.072]) {
      const bar = new THREE.Mesh(armBarGeom, ctx.mat('deck-anodized'))
      bar.position.set(0.11 + extOffset, lowerFloorY + 0.003, tz)
      trolleyBarGroup.add(bar)
    }

    const trolleyGripGeom = createVariableTubeGeometry(
      ctx.tracker,
      [
        [0.295 + extOffset, lowerFloorY + 0.003, -0.074],
        [0.322 + extOffset, lowerFloorY + 0.005, -0.068],
        [0.328 + extOffset, lowerFloorY + 0.005, 0],
        [0.322 + extOffset, lowerFloorY + 0.005, 0.068],
        [0.295 + extOffset, lowerFloorY + 0.003, 0.074],
      ],
      t => 0.01 + 0.003 * Math.sin(t * Math.PI),
      { tubularSegments: 32, radialSegments: 28, capped: true }
    )
    trolleyBarGroup.add(new THREE.Mesh(trolleyGripGeom, ctx.mat('grip-tpu')))

    // Release push-button in center of trolley grip
    const releaseBtnGeom = createRoundedExtrudeBox(ctx.tracker, 0.014, 0.01, 0.036, 0.003, 1, 8)
    const releaseBtn = new THREE.Mesh(releaseBtnGeom, ctx.mat('hardware-steel'))
    releaseBtn.position.set(0.333 + extOffset, lowerFloorY + 0.005, 0)
    trolleyBarGroup.add(releaseBtn)

    trolleyGroup.add(trolleyBarGroup)
    root.add(trolleyGroup)
    parts.push({
      id: 'trolley-handle',
      label: 'Telescoping Trolley Handle',
      object3D: trolleyGroup,
      explodeOffset: [0.14, -0.025, 0],
      guideAnchors: [
        [0.24, lowerFloorY + 0.003, -0.072],
        [0.24, lowerFloorY + 0.003, 0.072],
      ],
      calloutAnchor: [0.325 + extOffset, lowerFloorY + 0.005, 0.04],
    })

    // -------------------------------------------------------------------------
    // 4. Internal RF Transceiver, Flight Computer SBC & Li-Ion Battery Bay
    // -------------------------------------------------------------------------
    if (showInternals) {
      const avionicsGroup = new THREE.Group()
      avionicsGroup.name = 'internal-avionics'

      const rfPcbTex = createProceduralGraphic(ctx.tracker, 256, 128, g => {
        g.clear('#0f3d2e')
        g.strokeRect(4, 4, 248, 120, '#d4af37', 2)
        for (let i = 0; i < 8; i++) {
          const y = 18 + i * 12
          g.drawLine(14, y, 104, y, '#1d6f55', 2)
          g.drawLine(152, y, 242, y, '#1d6f55', 2)
        }
        g.fillRect(104, 30, 48, 68, '#1e293b')
        g.strokeRect(104, 30, 48, 68, '#cbd5e1', 2)
        g.drawMonoText('RF LINK', 107, 56, '#f8fafc', 1)
      })
      const rfMat = ctx.tracker.m(
        new THREE.MeshStandardMaterial({
          name: 'rf-board-surface',
          map: rfPcbTex,
          roughness: 0.45,
          metalness: 0.16,
        })
      )
      const rfBoardGeom = createRoundedExtrudeBox(ctx.tracker, 0.24, 0.004, 0.14, 0.006, 1, 10)
      const rfBoard = new THREE.Mesh(rfBoardGeom, rfMat)
      rfBoard.position.set(-0.08, lowerFloorY + 0.024, -0.02)
      avionicsGroup.add(rfBoard)

      // Heatsink fin bank (merged grid array)
      const finProto = ctx.tracker.g(new THREE.BoxGeometry(0.068, 0.014, 0.0025))
      const finArray = createGridArray(ctx.tracker, finProto, 1, 10, 0.07, 0.0065)
      const heatsink = new THREE.Mesh(finArray, ctx.mat('deck-anodized'))
      heatsink.position.set(-0.08, lowerFloorY + 0.032, -0.02)
      avionicsGroup.add(heatsink)

      // Dual field Li-Ion battery bricks
      const batGeom = createRoundedExtrudeBox(ctx.tracker, 0.145, 0.028, 0.088, 0.005, 2, 10)
      for (const bz of [-0.06, 0.056]) {
        const bat = new THREE.Mesh(batGeom, ctx.mat('grip-tpu'))
        bat.position.set(0.135, lowerFloorY + 0.03, bz)
        avionicsGroup.add(bat)
      }

      // Support risers connecting internals to tub floor and deck underside
      const riserGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.007, 0.007, 0.095, 28))
      for (const [rx, rz] of [
        [-0.21, -0.12],
        [0.21, -0.12],
        [-0.21, 0.12],
        [0.21, 0.12],
      ]) {
        const riser = new THREE.Mesh(riserGeom, ctx.mat('sma-brass'))
        riser.position.set(rx, lowerFloorY + 0.06, rz)
        avionicsGroup.add(riser)
      }

      root.add(avionicsGroup)
      parts.push({
        id: 'internal-avionics',
        label: 'RF Transceiver & Battery Bay',
        object3D: avionicsGroup,
        explodeOffset: [0, 0.065, 0],
        guideAnchors: [
          [-0.21, lowerFloorY + 0.02, -0.12],
          [0.21, lowerFloorY + 0.02, -0.12],
          [-0.21, lowerFloorY + 0.02, 0.12],
          [0.21, lowerFloorY + 0.02, 0.12],
        ],
        calloutAnchor: [0.205, lowerFloorY + 0.035, 0.056],
      })
    }

    // -------------------------------------------------------------------------
    // 5. Recessed Anodized Aluminum Control Deck Plate (CSG-free keyboard cutout)
    // -------------------------------------------------------------------------
    const deckGroup = new THREE.Group()
    deckGroup.name = 'control-deck-plate'
    const deckW = W - 0.044
    const deckD = D - 0.044
    const deckShape = createRoundedRectShape(deckW, deckD, 0.014)

    const kbW = 0.256
    const kbD = 0.096
    const kbCenterX = -0.028
    const kbCenterZ = 0.018
    const kbPts = createRoundedRectShape(kbW, kbD, 0.004).getPoints(28)
    deckShape.holes.push(
      new THREE.Path(kbPts.map(p => new THREE.Vector2(p.x + kbCenterX, p.y - kbCenterZ)).reverse())
    )

    const deckGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(deckShape, {
        depth: 0.0045,
        bevelEnabled: true,
        bevelSize: 0.0008,
        bevelThickness: 0.0008,
        bevelSegments: 2,
        curveSegments: 12,
      })
    )
    deckGeom.rotateX(-Math.PI / 2)
    deckGeom.computeVertexNormals()
    const deckMesh = new THREE.Mesh(deckGeom, ctx.mat('deck-anodized'))
    deckMesh.position.y = deckY
    deckGroup.add(deckMesh)

    // Keyboard recess tray floor
    const kbFloorGeom = ctx.tracker.g(new THREE.BoxGeometry(kbW + 0.006, 0.002, kbD + 0.006))
    const kbFloor = new THREE.Mesh(kbFloorGeom, ctx.mat('keycap-abs'))
    kbFloor.position.set(kbCenterX, deckY - 0.001, kbCenterZ)
    deckGroup.add(kbFloor)

    // Perimeter hex mounting screws (merged array around deck flange)
    const screwProto = ctx.tracker.g(new THREE.CylinderGeometry(0.0032, 0.0032, 0.003, 6))
    const frontScrews = createLinearArray(ctx.tracker, screwProto, 6, [0.088, 0, 0])
    const fsMesh = new THREE.Mesh(frontScrews, ctx.mat('hardware-steel'))
    fsMesh.position.set(0, deckY + 0.0055, deckD / 2 - 0.01)
    deckGroup.add(fsMesh)
    const bsMesh = new THREE.Mesh(frontScrews, ctx.mat('hardware-steel'))
    bsMesh.position.set(0, deckY + 0.0055, -deckD / 2 + 0.01)
    deckGroup.add(bsMesh)

    // Power / Charger small telemetry OLED & legend strip (right-rear of deck)
    const stripTex = createProceduralGraphic(ctx.tracker, 256, 64, g => {
      g.clear('#11161f')
      g.strokeRect(4, 4, 248, 56, '#334155', 2)
      g.drawMonoText('WALL PWR   CHARGER', 18, 18, '#e2e8f0', 1)
      g.drawCircle(52, 42, 6, '#22c55e', true)
      g.drawCircle(164, 42, 6, '#f59e0b', true)
    })
    const stripMat = ctx.tracker.m(
      new THREE.MeshStandardMaterial({
        name: 'deck-status-strip',
        map: stripTex,
        roughness: 0.38,
      })
    )
    const stripGeom = ctx.tracker.g(new THREE.BoxGeometry(0.11, 0.0015, 0.028))
    const stripMesh = new THREE.Mesh(stripGeom, stripMat)
    stripMesh.position.set(0.165, deckY + 0.005, -0.075)
    deckGroup.add(stripMesh)

    root.add(deckGroup)
    parts.push({
      id: 'control-deck-plate',
      label: 'CNC Anodized Control Deck',
      object3D: deckGroup,
      explodeOffset: [0, 0.138, 0],
      guideAnchors: [
        [-0.22, deckY, -0.14],
        [0.22, deckY, -0.14],
        [-0.22, deckY, 0.14],
        [0.22, deckY, 0.14],
      ],
      calloutAnchor: [-deckW / 2 + 0.012, deckY + 0.004, 0.11],
    })

    // -------------------------------------------------------------------------
    // 6. Tactile QWERTY Keyboard Matrix & Integrated Touchpad
    // -------------------------------------------------------------------------
    const kbGroup = new THREE.Group()
    kbGroup.name = 'keyboard-touchpad'
    const keyProto = createRoundedExtrudeBox(ctx.tracker, 0.0155, 0.0036, 0.015, 0.002, 2, 8)
    const keysGrid = createGridArray(
      ctx.tracker,
      keyProto,
      13,
      5,
      0.0185,
      0.0182,
      (c, r) => !(r === 4 && c >= 3 && c <= 8)
    )
    const keysMesh = new THREE.Mesh(keysGrid, ctx.mat('keycap-abs'))
    keysMesh.position.set(kbCenterX, deckY + 0.0022, kbCenterZ)
    kbGroup.add(keysMesh)

    const spacebarGeom = createRoundedExtrudeBox(ctx.tracker, 0.108, 0.0036, 0.015, 0.002, 2, 8)
    const spacebar = new THREE.Mesh(spacebarGeom, ctx.mat('keycap-abs'))
    spacebar.position.set(kbCenterX - 0.009, deckY + 0.0022, kbCenterZ + 2 * 0.0182)
    kbGroup.add(spacebar)

    // Centered touchpad below keyboard
    const tpGeom = createRoundedExtrudeBox(ctx.tracker, 0.092, 0.0022, 0.056, 0.004, 2, 10)
    const tpMesh = new THREE.Mesh(tpGeom, ctx.mat('keycap-abs'))
    tpMesh.position.set(kbCenterX, deckY + 0.0048, kbCenterZ + 0.088)
    kbGroup.add(tpMesh)

    root.add(kbGroup)
    parts.push({
      id: 'keyboard-touchpad',
      label: 'Tactile Keyboard & Trackpad',
      object3D: kbGroup,
      explodeOffset: [0, 0.182, 0],
      guideAnchors: [
        [kbCenterX - 0.11, deckY + 0.002, kbCenterZ],
        [kbCenterX + 0.11, deckY + 0.002, kbCenterZ],
      ],
      calloutAnchor: [kbCenterX, deckY + 0.005, kbCenterZ + 0.088],
    })

    // -------------------------------------------------------------------------
    // 7. Left Mission Switch Bank (Guarded Red Safety Switch, Toggles, Knobs, Thumbstick)
    // -------------------------------------------------------------------------
    const switchBank = new THREE.Group()
    switchBank.name = 'left-switch-bank'

    const subPlateGeom = createRoundedExtrudeBox(ctx.tracker, 0.072, 0.003, 0.275, 0.006, 2, 10)
    const subPlate = new THREE.Mesh(subPlateGeom, ctx.mat('deck-anodized'))
    subPlate.position.set(-0.206, deckY + 0.005, 0)
    switchBank.add(subPlate)

    // Red flip-up safety switch guard + toggle stalk
    const guardGeom = createRoundedExtrudeBox(ctx.tracker, 0.018, 0.028, 0.032, 0.003, 1, 8)
    const guard = new THREE.Mesh(guardGeom, ctx.mat('safety-red'))
    guard.position.set(-0.186, deckY + 0.02, -0.072)
    guard.rotation.x = -0.52 // flipped open in armed position matching Image 0!
    switchBank.add(guard)

    // 3 chrome bat-handle toggle switches
    const hexNutGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.006, 0.006, 0.005, 6))
    const batGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0026, 0.0018, 0.022, 20))
    for (const [tx, tz] of [
      [-0.214, -0.076],
      [-0.214, -0.048],
      [-0.188, -0.042],
    ]) {
      const nut = new THREE.Mesh(hexNutGeom, ctx.mat('hardware-steel'))
      nut.position.set(tx, deckY + 0.008, tz)
      switchBank.add(nut)

      const bat = new THREE.Mesh(batGeom, ctx.mat('hardware-steel'))
      bat.position.set(tx, deckY + 0.019, tz)
      bat.rotation.x = 0.22
      switchBank.add(bat)
    }

    // Knurled rotary knobs + left secondary mini-thumbstick
    const knobGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0095, 0.011, 0.016, 28))
    for (const kz of [-0.006, 0.032]) {
      const knob = new THREE.Mesh(knobGeom, ctx.mat('grip-tpu'))
      knob.position.set(-0.188, deckY + 0.014, kz)
      switchBank.add(knob)
    }

    const miniBootGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.005, 0.013, 0.018, 28))
    const miniBoot = new THREE.Mesh(miniBootGeom, ctx.mat('grip-tpu'))
    miniBoot.position.set(-0.216, deckY + 0.015, 0.014)
    switchBank.add(miniBoot)

    const miniCapGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.01, 0.007, 0.012, 28))
    const miniCap = new THREE.Mesh(miniCapGeom, ctx.mat('grip-tpu'))
    miniCap.position.set(-0.216, deckY + 0.028, 0.014)
    switchBank.add(miniCap)

    // Front-left throttle slider fader
    const faderTrackGeom = createRoundedExtrudeBox(ctx.tracker, 0.034, 0.004, 0.012, 0.003, 1, 8)
    const faderTrack = new THREE.Mesh(faderTrackGeom, ctx.mat('keycap-abs'))
    faderTrack.position.set(-0.198, deckY + 0.007, 0.095)
    switchBank.add(faderTrack)
    const faderKnobGeom = createRoundedExtrudeBox(ctx.tracker, 0.012, 0.011, 0.018, 0.002, 1, 8)
    const faderKnob = new THREE.Mesh(faderKnobGeom, ctx.mat('hardware-steel'))
    faderKnob.position.set(-0.194, deckY + 0.012, 0.095)
    switchBank.add(faderKnob)

    root.add(switchBank)
    parts.push({
      id: 'left-switch-bank',
      label: 'Guarded Switch & Gimbal Console',
      object3D: switchBank,
      explodeOffset: [-0.03, 0.196, 0],
      guideAnchors: [
        [-0.206, deckY + 0.005, -0.09],
        [-0.206, deckY + 0.005, 0.09],
      ],
      calloutAnchor: [-0.206, deckY + 0.025, -0.072],
    })

    // -------------------------------------------------------------------------
    // 8. Ergonomic 3-Axis Flight Joystick (Lofted Pistol Grip + Pleated Rubber Boot)
    // -------------------------------------------------------------------------
    const joystickGroup = new THREE.Group()
    joystickGroup.name = 'flight-joystick'
    const joyX = 0.175
    const joyZ = 0.038

    // Square bolted mounting flange
    const joyBaseGeom = createRoundedExtrudeBox(ctx.tracker, 0.094, 0.007, 0.094, 0.01, 2, 12)
    const joyBase = new THREE.Mesh(joyBaseGeom, ctx.mat('deck-anodized'))
    joyBase.position.set(joyX, deckY + 0.0075, joyZ)
    joystickGroup.add(joyBase)

    // Pleated rubber bellows dust boot (LatheGeometry with 4 bellows ribs)
    const bootProfile = [
      new THREE.Vector2(0.036, 0),
      new THREE.Vector2(0.034, 0.008),
      new THREE.Vector2(0.027, 0.012),
      new THREE.Vector2(0.031, 0.017),
      new THREE.Vector2(0.024, 0.021),
      new THREE.Vector2(0.028, 0.026),
      new THREE.Vector2(0.02, 0.03),
      new THREE.Vector2(0.015, 0.038),
      new THREE.Vector2(0, 0.038),
    ]
    const bootGeom = ctx.tracker.g(new THREE.LatheGeometry(bootProfile, 36))
    const bootMesh = new THREE.Mesh(bootGeom, ctx.mat('grip-tpu'))
    bootMesh.position.set(joyX, deckY + 0.01, joyZ)
    joystickGroup.add(bootMesh)

    // Sculpted ergonomic joystick grip via CrossSectionLoft
    const gripGeom = createCrossSectionLoft(
      ctx.tracker,
      [
        {
          position: [joyX, deckY + 0.042, joyZ],
          rotationEuler: [Math.PI / 2, 0, 0],
          profile: createSuperellipseShape(0.026, 0.032, 2.8, 36),
        },
        {
          position: [joyX, deckY + 0.068, joyZ - 0.004],
          rotationEuler: [Math.PI / 2 - 0.16, 0, 0],
          profile: createSuperellipseShape(0.032, 0.042, 3.0, 36),
        },
        {
          position: [joyX, deckY + 0.096, joyZ - 0.014],
          rotationEuler: [Math.PI / 2 - 0.34, 0, 0],
          profile: createSuperellipseShape(0.042, 0.056, 3.2, 36),
        },
        {
          position: [joyX - 0.002, deckY + 0.118, joyZ - 0.026],
          rotationEuler: [Math.PI / 2 - 0.45, 0, 0],
          profile: createSuperellipseShape(0.046, 0.064, 3.2, 36),
        },
        {
          position: [joyX - 0.002, deckY + 0.128, joyZ - 0.032],
          rotationEuler: [Math.PI / 2 - 0.48, 0, 0],
          profile: createSuperellipseShape(0.032, 0.044, 3.0, 36),
        },
      ],
      { radialSegments: 36, subdivisionsPerSpan: 5, capped: true }
    )
    joystickGroup.add(new THREE.Mesh(gripGeom, ctx.mat('grip-tpu')))

    // Thumb hat switch + red trigger button on grip crown
    const hatGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.007, 0.0085, 0.007, 24))
    const hatMesh = new THREE.Mesh(hatGeom, ctx.mat('keycap-abs'))
    hatMesh.position.set(joyX - 0.012, deckY + 0.122, joyZ - 0.014)
    hatMesh.rotation.set(0.45, 0, 0.2)
    joystickGroup.add(hatMesh)

    const trigGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0045, 0.0045, 0.007, 20))
    const trigMesh = new THREE.Mesh(trigGeom, ctx.mat('safety-red'))
    trigMesh.position.set(joyX + 0.008, deckY + 0.12, joyZ - 0.016)
    trigMesh.rotation.set(0.45, 0, 0)
    joystickGroup.add(trigMesh)

    root.add(joystickGroup)
    parts.push({
      id: 'flight-joystick',
      label: '3-Axis Flight Joystick',
      object3D: joystickGroup,
      explodeOffset: [0.025, 0.215, 0.015],
      guideAnchors: [
        [joyX - 0.038, deckY + 0.006, joyZ - 0.038],
        [joyX + 0.038, deckY + 0.006, joyZ - 0.038],
        [joyX - 0.038, deckY + 0.006, joyZ + 0.038],
        [joyX + 0.038, deckY + 0.006, joyZ + 0.038],
      ],
      calloutAnchor: [joyX + 0.026, deckY + 0.1, joyZ - 0.018],
    })

    // -------------------------------------------------------------------------
    // 9. Armored Corrugated Display Umbilical Conduit (rear-left deck -> lid hinge)
    // -------------------------------------------------------------------------
    const conduitGroup = new THREE.Group()
    conduitGroup.name = 'armored-conduit'
    const lidRad = THREE.MathUtils.degToRad(lidAngleDeg)
    const hingeY = rimY + 0.004
    const hingeZ = -D / 2 + 0.008

    // End point follows lid bezel slightly as lid opens
    const conduitEndLocal = new THREE.Vector3(-0.186, -0.004, 0.032)
      .applyAxisAngle(new THREE.Vector3(1, 0, 0), -lidRad)
      .add(new THREE.Vector3(0, hingeY, hingeZ))

    const conduitGeom = createVariableTubeGeometry(
      ctx.tracker,
      [
        [-0.186, deckY + 0.004, -0.132],
        [-0.186, deckY + 0.038, -0.148],
        [-0.186, hingeY + 0.018, hingeZ + 0.012],
        [conduitEndLocal.x, Math.max(hingeY, conduitEndLocal.y), conduitEndLocal.z],
      ],
      t => {
        const rib = 0.5 + 0.5 * Math.sin(t * Math.PI * 26)
        return 0.0095 + rib * 0.0022
      },
      { tubularSegments: 64, radialSegments: 28, capped: true }
    )
    conduitGroup.add(new THREE.Mesh(conduitGeom, ctx.mat('grip-tpu')))

    root.add(conduitGroup)
    parts.push({
      id: 'armored-conduit',
      label: 'Corrugated Display Conduit',
      object3D: conduitGroup,
      explodeOffset: [-0.05, 0.12, -0.04],
      guideAnchors: [[-0.186, deckY + 0.005, -0.132]],
      calloutAnchor: [-0.186, deckY + 0.04, -0.148],
    })

    // -------------------------------------------------------------------------
    // 10. Kinematic Upper Lid Pivot (Lid Shell + Bezel + Display + Cover Glass + Dual Antennas)
    // -------------------------------------------------------------------------
    const lidPivot = new THREE.Group()
    lidPivot.name = 'lid-pivot'
    lidPivot.position.set(0, hingeY, hingeZ)
    lidPivot.rotation.x = -lidRad
    root.add(lidPivot)

    const lidCenterZ = D / 2 - 0.008

    // 10a. Upper Pelican Lid Shell + Rear Hinge Knuckles + Top Latch Strikers
    const lidShellGroup = new THREE.Group()
    lidShellGroup.name = 'upper-lid-shell'

    // Outer deep lid crown
    const lidCrownShape = createRoundedRectShape(W - 0.006, D - 0.006, 0.028)
    const lidCrownGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(lidCrownShape, {
        depth: 0.014,
        bevelEnabled: true,
        bevelSize: 0.004,
        bevelThickness: 0.004,
        bevelSegments: 2,
        curveSegments: 14,
      })
    )
    lidCrownGeom.rotateX(-Math.PI / 2)
    lidCrownGeom.computeVertexNormals()
    const lidCrownMesh = new THREE.Mesh(lidCrownGeom, ctx.mat('case-polymer'))
    lidCrownMesh.position.set(0, 0.048, lidCenterZ)
    lidShellGroup.add(lidCrownMesh)

    // Hollowed lid wall skirt descending to sealing rim
    const lidSkirtShape = createRoundedRectShape(W, D, 0.03)
    const lidSkirtHolePts = createRoundedRectShape(W - 0.034, D - 0.034, 0.018).getPoints(48)
    lidSkirtShape.holes.push(new THREE.Path(lidSkirtHolePts.reverse()))
    const lidSkirtGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(lidSkirtShape, {
        depth: 0.052,
        bevelEnabled: true,
        bevelSize: 0.003,
        bevelThickness: 0.003,
        bevelSegments: 2,
        curveSegments: 14,
      })
    )
    lidSkirtGeom.rotateX(-Math.PI / 2)
    lidSkirtGeom.computeVertexNormals()
    const lidSkirtMesh = new THREE.Mesh(lidSkirtGeom, ctx.mat('case-polymer'))
    lidSkirtMesh.position.set(0, 0.002, lidCenterZ)
    lidShellGroup.add(lidSkirtMesh)

    // Rear piano hinge knuckles along hinge axis
    const hingeBarrelGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0085, 0.0085, 0.052, 28))
    hingeBarrelGeom.rotateZ(Math.PI / 2)
    for (const hx of [-0.18, -0.06, 0.06, 0.18]) {
      const knuck = new THREE.Mesh(hingeBarrelGeom, ctx.mat('case-polymer'))
      knuck.position.set(hx, 0, 0)
      lidShellGroup.add(knuck)
    }

    // Two upper latch striker catches on top/front lid lip
    const strikerGeom = createRoundedExtrudeBox(ctx.tracker, 0.042, 0.034, 0.022, 0.004, 2, 8)
    for (const sx of [-0.115, 0.115]) {
      const striker = new THREE.Mesh(strikerGeom, ctx.mat('case-polymer'))
      striker.position.set(sx, 0.016, D - 0.006)
      lidShellGroup.add(striker)
    }

    lidPivot.add(lidShellGroup)
    parts.push({
      id: 'upper-lid-shell',
      label: 'Pelican Upper Lid Shell',
      object3D: lidShellGroup,
      explodeOffset: [0, 0.052, 0],
      guideAnchors: [
        [-0.22, 0.02, 0.04],
        [0.22, 0.02, 0.04],
      ],
      calloutAnchor: [W / 2 - 0.005, 0.035, D * 0.78],
    })

    // 10b. Rugged Aluminum Display Bezel & Speaker/OSD Side Panels
    const bezelGroup = new THREE.Group()
    bezelGroup.name = 'display-bezel'
    const bezelW = W - 0.044
    const bezelD = D - 0.044
    const screenW = 0.378
    const screenD = 0.236

    const bezelShape = createRoundedRectShape(bezelW, bezelD, 0.014)
    const bezelHolePts = createRoundedRectShape(screenW, screenD, 0.004).getPoints(28)
    bezelShape.holes.push(new THREE.Path(bezelHolePts.reverse()))

    const bezelGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(bezelShape, {
        depth: 0.008,
        bevelEnabled: true,
        bevelSize: 0.001,
        bevelThickness: 0.001,
        bevelSegments: 2,
        curveSegments: 12,
      })
    )
    bezelGeom.rotateX(-Math.PI / 2)
    bezelGeom.computeVertexNormals()
    const bezelMesh = new THREE.Mesh(bezelGeom, ctx.mat('deck-anodized'))
    bezelMesh.position.set(0, 0.004, lidCenterZ)
    bezelGroup.add(bezelMesh)

    // Back monitor housing plate behind OLED panel
    const backPanGeom = ctx.tracker.g(new THREE.BoxGeometry(screenW + 0.018, 0.004, screenD + 0.018))
    const backPan = new THREE.Mesh(backPanGeom, ctx.mat('deck-anodized'))
    backPan.position.set(0, 0.014, lidCenterZ)
    bezelGroup.add(backPan)

    // Right-edge OSD label & button column
    const osdTex = createProceduralGraphic(ctx.tracker, 96, 256, g => {
      g.clear('#1b1f26')
      const labels = ['PWR', '+', '-', 'MENU', 'OPT', 'HDMI']
      for (let i = 0; i < labels.length; i++) {
        const yy = 28 + i * 36
        g.drawCircle(24, yy, 6, '#94a3b8', true)
        g.drawMonoText(labels[i], 38, yy - 4, '#cbd5e1', 1)
      }
    })
    const osdMat = ctx.tracker.m(
      new THREE.MeshStandardMaterial({
        name: 'osd-button-panel',
        map: osdTex,
        roughness: 0.42,
      })
    )
    const osdPanelGeom = ctx.tracker.g(new THREE.BoxGeometry(0.036, 0.002, 0.145))
    const osdPanel = new THREE.Mesh(osdPanelGeom, osdMat)
    osdPanel.position.set(screenW / 2 + 0.028, 0.0032, lidCenterZ - 0.015)
    bezelGroup.add(osdPanel)

    lidPivot.add(bezelGroup)
    parts.push({
      id: 'display-bezel',
      label: 'Machined Monitor Bezel & OSD',
      object3D: bezelGroup,
      explodeOffset: [0, -0.028, 0],
      guideAnchors: [
        [-0.22, 0.008, lidCenterZ - 0.12],
        [0.22, 0.008, lidCenterZ - 0.12],
        [-0.22, 0.008, lidCenterZ + 0.12],
        [0.22, 0.008, lidCenterZ + 0.12],
      ],
      calloutAnchor: [bezelW / 2 - 0.008, 0.006, lidCenterZ - 0.02],
    })

    // 10c. Daylight-Readable UAV Telemetry Display Panel
    const lcdGroup = new THREE.Group()
    lcdGroup.name = 'gcs-lcd-panel'
    const gcsUiTex = createProceduralGraphic(ctx.tracker, 512, 320, g => {
      // Sky & terrain horizon backdrop (matches Image 0 live drone video feed)
      g.clear('#8bb8d8')
      g.fillRect(0, 128, 512, 192, '#6c684f')
      g.fillRect(0, 148, 512, 60, '#7c7656')
      g.fillRect(0, 212, 512, 108, '#535842')

      // Top GCS toolbar bar
      g.fillRect(0, 0, 512, 28, '#1f2937')
      for (let i = 0; i < 8; i++) {
        g.strokeRect(10 + i * 28, 5, 22, 18, '#94a3b8', 1)
      }
      g.fillRect(240, 6, 42, 16, '#22c55e')
      g.drawMonoText('100%', 244, 10, '#0f172a', 1)

      // Left flight tool column
      g.fillRect(6, 36, 26, 152, '#1e293b')
      for (let j = 0; j < 5; j++) {
        g.strokeRect(9, 42 + j * 28, 20, 20, '#cbd5e1', 1)
      }

      // Bottom-left topographic minimap
      g.fillRect(10, 198, 124, 92, '#d9e3c6')
      g.strokeRect(10, 198, 124, 92, '#334155', 2)
      g.drawLine(24, 268, 114, 214, '#2563eb', 2)
      g.drawCircle(72, 240, 6, '#ef4444', true)

      // Right telemetry gauge card (V / W / A + circular dials)
      g.fillRect(326, 34, 176, 208, '#334155')
      g.strokeRect(326, 34, 176, 208, '#94a3b8', 2)
      for (let gx = 0; gx < 3; gx++) {
        const cx = 358 + gx * 56
        g.drawCircle(cx, 66, 18, '#1e293b', true)
        g.drawArc(cx, 66, 17, -Math.PI * 0.85, Math.PI * 0.25, '#38bdf8', 3)
      }
      g.drawMonoText('V  W  A', 344, 98, '#facc15', 2)
      g.fillRect(340, 138, 66, 24, '#dc2626')
      g.fillRect(422, 138, 66, 24, '#dc2626')
      g.drawMonoText('TELEM OK', 344, 176, '#34d399', 2)
      g.drawMonoText('50%  50%', 352, 212, '#f8fafc', 2)

      // Bottom attitude & telemetry bar
      g.fillRect(142, 276, 360, 32, '#1e293b')
      g.drawMonoText('ALT 120M   GS 14.2M/S   BAT 22.4V', 152, 288, '#e2e8f0', 1)
    })

    const gcsMat = ctx.tracker.m(
      new THREE.MeshStandardMaterial({
        name: 'gcs-telemetry-screen',
        map: gcsUiTex,
        emissive: new THREE.Color('#ffffff'),
        emissiveMap: gcsUiTex,
        emissiveIntensity: 0.78,
        roughness: 0.28,
        metalness: 0.05,
      })
    )
    const lcdGeom = ctx.tracker.g(new THREE.BoxGeometry(screenW - 0.004, 0.002, screenD - 0.004))
    const lcdMesh = new THREE.Mesh(lcdGeom, gcsMat)
    lcdMesh.position.set(0, 0.009, lidCenterZ)
    lcdGroup.add(lcdMesh)

    lidPivot.add(lcdGroup)
    parts.push({
      id: 'gcs-lcd-panel',
      label: 'Daylight Telemetry Display',
      object3D: lcdGroup,
      allowOutlineHull: false,
      explodeOffset: [0, -0.068, 0],
      guideAnchors: [
        [-0.17, 0.009, lidCenterZ - 0.1],
        [0.17, 0.009, lidCenterZ - 0.1],
        [-0.17, 0.009, lidCenterZ + 0.1],
        [0.17, 0.009, lidCenterZ + 0.1],
      ],
      calloutAnchor: [-screenW / 2 + 0.02, 0.009, lidCenterZ],
    })

    // 10d. Anti-Glare Coated Cover Glass (`transparent-shell` so Blueprint keeps UI visible!)
    const glassGroup = new THREE.Group()
    glassGroup.name = 'display-cover-glass'
    const glassGeom = createRoundedExtrudeBox(
      ctx.tracker,
      screenW - 0.002,
      0.0012,
      screenD - 0.002,
      0.004,
      1,
      12
    )
    const glassMesh = new THREE.Mesh(glassGeom, ctx.mat('display-glass'))
    glassMesh.position.set(0, 0.0038, lidCenterZ)
    glassGroup.add(glassMesh)

    lidPivot.add(glassGroup)
    parts.push({
      id: 'display-cover-glass',
      label: 'Anti-Glare Cover Glass',
      object3D: glassGroup,
      technicalRole: 'transparent-shell',
      explodeOffset: [0, -0.105, 0],
      guideAnchors: [
        [-0.175, 0.004, lidCenterZ - 0.105],
        [0.175, 0.004, lidCenterZ - 0.105],
      ],
      calloutAnchor: [screenW / 2 - 0.015, 0.004, lidCenterZ + 0.06],
    })

    // 10e. Dual Articulated SMA RF Whip Antennas (upper-left & upper-right bezel corners)
    const antGroup = new THREE.Group()
    antGroup.name = 'dual-whip-antennas'
    const smaNutGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0068, 0.0068, 0.014, 6))
    smaNutGeom.rotateX(Math.PI / 2)
    const knuckleGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0065, 0.0065, 0.018, 28))

    for (const sign of [-1, 1]) {
      const mountX = sign * (screenW / 2 + 0.018)
      const mountZ = lidCenterZ + screenD / 2 - 0.028

      const smaNut = new THREE.Mesh(smaNutGeom, ctx.mat('sma-brass'))
      smaNut.position.set(mountX, -0.002, mountZ)
      antGroup.add(smaNut)

      const knuckle = new THREE.Mesh(knuckleGeom, ctx.mat('grip-tpu'))
      knuckle.position.set(mountX, -0.01, mountZ + 0.008)
      knuckle.rotation.z = -sign * 0.28
      antGroup.add(knuckle)

      const whipGeom = createVariableTubeGeometry(
        ctx.tracker,
        [
          [mountX, -0.012, mountZ + 0.01],
          [mountX + sign * 0.032, -0.014, mountZ + 0.095],
          [mountX + sign * 0.068, -0.016, mountZ + 0.185],
        ],
        t => 0.0062 - 0.003 * t,
        { tubularSegments: 32, radialSegments: 28, capped: true }
      )
      antGroup.add(new THREE.Mesh(whipGeom, ctx.mat('grip-tpu')))
    }

    lidPivot.add(antGroup)
    parts.push({
      id: 'dual-whip-antennas',
      label: 'Dual SMA RF Whip Antennas',
      object3D: antGroup,
      explodeOffset: [0, -0.04, 0.08],
      guideAnchors: [
        [-(screenW / 2 + 0.018), -0.002, lidCenterZ + screenD / 2 - 0.028],
        [screenW / 2 + 0.018, -0.002, lidCenterZ + screenD / 2 - 0.028],
      ],
      calloutAnchor: [screenW / 2 + 0.065, -0.015, lidCenterZ + screenD / 2 + 0.12],
    })

    return {
      root,
      parts,
      groundingMode: 'auto-y0',
    }
  },
}
