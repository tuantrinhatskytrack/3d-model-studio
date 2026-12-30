import * as THREE from 'three'
import { createRoundedExtrudeBox, createRoundedRectShape } from '../core/geometry.ts'
import { loadGlbArrayBuffer, parseGlbScene } from '../core/glb-import.ts'
import { createProceduralGraphic, createProceduralTexture } from '../core/materials.ts'
import { droneGcsDefinition } from './drone-gcs.ts'
import type { BuildContext, ObjectDefinition, PartSpec, ResourceTracker } from '../core/types.ts'

const BASE_SPACING_M = 1.05
const DECK_W = 1.58
const DECK_D = 1.58
const DECK_TOP_Y = 0.094
const DECK_BASE_Y = -0.086 // Total height = 0.180m (matches Frosted Ref slab proportion)
const CLIENT_SOCKET_FRONT_LEFT = new THREE.Vector3(0, 0.116, 0.5)
const CLIENT_SOCKET_RIGHT = new THREE.Vector3(0.4330126941204071, 0.116, -0.25)
const GCS_SCALE = 0.66

const GCS_SLOT_MAP: Record<string, string> = {
  'case-polymer': 'drone-shell-white',
  'deck-anodized': 'drone-graphite',
  'hardware-steel': 'internal-metal-silver',
  'pcb-avionics': 'drone-graphite',
  'grip-tpu': 'drone-graphite',
  'keycap-abs': 'drone-graphite',
  'gcs-display': 'screen-dark-navy',
  'sma-brass': 'drone-gimbal-violet',
  'safety-red': 'drone-gimbal-violet',
  'display-glass': 'drone-prop-frosted',
}

const DECK_PARTS = [
  {
    id: 'deck_cloud',
    label: 'Cloud API Layer',
    explodeOffset: [0, 0.55, 0] as [number, number, number],
    calloutAnchor: [0.79, 0.14, 0] as [number, number, number],
    guideAnchors: [
      [-0.79, 0.094, -0.79],
      [0, 0.094, 0],
      [0.79, 0.094, 0.79],
    ] as Array<[number, number, number]>,
    showParam: 'showCloud',
    baseY: BASE_SPACING_M,
    code: '01',
    accent: 'accent-violet' as const,
    ventMode: 'desktop' as const,
  },
  {
    id: 'deck_client',
    label: 'Client Apps Layer',
    explodeOffset: [0, 0, 0] as [number, number, number],
    calloutAnchor: [-0.79, 0.14, 0] as [number, number, number],
    guideAnchors: [
      [-0.79, 0.094, -0.79],
      [0, 0.094, 0],
      [0.79, 0.094, 0.79],
    ] as Array<[number, number, number]>,
    showParam: 'showClient',
    baseY: 0,
    code: '02',
    accent: 'accent-cyan' as const,
    ventMode: 'mobile' as const,
  },
  {
    id: 'deck_fleet',
    label: 'UAV Fleet Layer',
    explodeOffset: [0, -0.55, 0] as [number, number, number],
    calloutAnchor: [0.79, 0.14, 0] as [number, number, number],
    guideAnchors: [
      [-0.79, 0.094, -0.79],
      [0, 0.094, 0],
      [0.79, 0.094, 0.79],
    ] as Array<[number, number, number]>,
    showParam: 'showFleet',
    baseY: -BASE_SPACING_M,
    code: '03',
    accent: 'accent-violet' as const,
    ventMode: 'pad' as const,
  },
] as const

function resolveFrostedObjectSlot(meshName: string, matName: string): string {
  const n = meshName.toLowerCase()
  const m = matName.toLowerCase()

  // Shared platform top infrastructure — keep sleek gunmetal rail + crisp frosted hex pads
  if (/^socket/.test(n)) return 'drone-prop-frosted'
  if (/^rail_edge-/.test(n) || /^rail_edge-1/.test(n)) return 'rail-led-cyan'
  if (/^rail_edge/.test(n)) return 'drone-gimbal-violet'
  if (/^rail/.test(n)) return 'drone-graphite'
  if (/^packet/.test(n)) return 'drone-gimbal-violet'

  // Soft pastel lavender accents (matching Mini-Pro drone fan / trim / port inserts)
  if (/^(keyhole|chip_die|hub|head$|pcb_chip|sim_marker|rnode|badge|root_cap|leaf_cap|hub_ring|key_enter|action\d|fc_chip$|stick_top|btn\d|lens_ring|frame_strap|frame_cam_tab)/.test(n)) {
    return 'drone-gimbal-violet'
  }
  if (/^(pin1|axis\d|screen_bar|desktop_screen_bar|status|ant_trace|sensor|wp\d)/.test(n)) {
    return 'drone-led-mint'
  }
  if (/^wave\d/.test(n)) return Number(n.slice(4)) % 2 === 0 ? 'drone-gimbal-violet' : 'drone-led-mint'
  if (/^route\d/.test(n)) return 'drone-gimbal-violet'

  // Dark optical glass & HUD screens
  if (/^(lens_glass)$/.test(n)) return 'drone-lens-dark'
  if (/^(screen_face|desktop_screen_face|android_screen|rc_screen_face)$/.test(n)) return 'screen-dark-navy'

  // Dominant matte-white hardware shells (exact Mini-Pro V6 upper shell look!)
  if (/^(lock_body|root$|leaf\d|case_f|case_b|case_l|case_r|case_base|screen_frame|screen_foot|ai_base|base$|desktop_screen$|phone_body|hub_base|rc_body|cam_body|cam_back|mount|sim_body|frame_centre|frame_bottom|frame_top|trackpad|silk)/.test(n)) {
    return 'drone-shell-white'
  }

  // Translucent frosted acrylic trim
  if (/^(phone_bezel|rc_screen|hub_halo|sim_prop)/.test(n)) {
    return 'drone-prop-frosted'
  }

  // Matte charcoal-graphite skeleton, plates, PCBs, arms, stands & dark recesses
  if (/^(stem|bar$|groove_|sata|vent\d|world_base|world_ground|contour|peak|base_edge|hinge|kb_field|grid\d|grip$|pcb$|pcb001|pcb_edge|imu|rc_face|gimbal_boss|hood|joint_|ant0|ant1|sim_arm|frame_arm|frame_post|frame_cam_brace|frame_hole|frame_top_slot)/.test(n)) {
    return 'drone-graphite'
  }

  // Crisp tiny metallic silver hardware (shackle, platter, arms, screws, pins, gimbals, motors, rods)
  if (/^(lock_collar|lock_shackle|hasp|platter|arm|head_arm|screw|cast_|corner_pad|pad\d|pad-|trace|map_grid|speaker|fc_chip_legs|pin_|hole|osc|cap\d|ant$|usb|gimbal\d|stick\d|ant_base|trigger|gimbal_base|arm_yaw|arm_pitch|lens_barrel|mhole|frame_motor|frame_boss|lnode|link\d)/.test(n)) {
    return 'internal-metal-silver'
  }

  if (/^key\d/.test(n)) return 'keycap-light'

  if (m.startsWith('brand')) return 'drone-gimbal-violet'
  if (m.startsWith('ink')) return 'drone-graphite'
  return 'drone-shell-white'
}

function createSkyTrackDarkGcsScreen(ctx: BuildContext): THREE.Material {
  const tex = createProceduralGraphic(ctx.tracker, 1024, 576, g => {
    g.clear('#0c1020')
    const violet = '#9c7ff7'
    const cyan = '#69dafa'
    const dim = '#242f4d'
    g.fillRect(0, 0, 1024, 46, '#141b30')
    g.drawMonoText('SKYTRACK GCS // LIVE', 28, 14, cyan, 2)
    for (let x = 28; x < 716; x += 64) g.drawLine(x, 60, x, 534, dim, 1)
    for (let y = 60; y < 536; y += 64) g.drawLine(28, y, 716, y, dim, 1)
    const pts: Array<[number, number]> = [
      [86, 412],
      [204, 210],
      [360, 294],
      [520, 152],
      [634, 250],
    ]
    for (let i = 0; i < pts.length - 1; i++) {
      g.drawLine(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], i % 2 ? cyan : violet, 6)
    }
    for (const [px, py] of pts) {
      g.drawCircle(px, py, 14, '#0c1020', true)
      g.drawCircle(px, py, 9, violet, true)
    }
    g.drawCircle(360, 294, 26, cyan, false, 3)
    g.fillRect(746, 72, 236, 446, '#12192e')
    g.strokeRect(746, 72, 236, 446, cyan, 2)
    g.drawMonoText('ALT 120M', 772, 118, cyan, 2)
    g.drawMonoText('GS 14.2', 772, 168, '#e2e8f0', 2)
    g.drawMonoText('BAT 98%', 772, 218, violet, 2)
    g.fillRect(772, 276, 175, 14, dim)
    g.fillRect(772, 276, 155, 14, violet)
    g.fillRect(772, 314, 175, 14, dim)
    g.fillRect(772, 314, 168, 14, cyan)
    g.drawMonoText('LINK OK', 772, 372, '#4ade80', 2)
  })
  return ctx.tracker.m(
    new THREE.MeshStandardMaterial({
      name: 'emissive-screen-monitor',
      color: '#0c1020',
      map: tex,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: tex,
      emissiveIntensity: 0.98,
      roughness: 0.26,
      metalness: 0.05,
    })
  )
}

function createSharpFrameGeometry(
  tracker: ResourceTracker,
  outerW: number,
  outerD: number,
  outerR: number,
  innerW: number,
  innerD: number,
  innerR: number,
  height: number,
  bevel = 0.0025
): THREE.BufferGeometry {
  const shape = createRoundedRectShape(outerW, outerD, outerR)
  const holePts = createRoundedRectShape(innerW, innerD, innerR).getPoints(24).reverse()
  shape.holes.push(new THREE.Path(holePts))
  const coreH = Math.max(0.002, height - bevel * 2)
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: coreH,
    bevelEnabled: bevel > 0.0005,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    curveSegments: 10,
  })
  geom.rotateX(-Math.PI / 2)
  geom.translate(0, -coreH / 2, 0)
  geom.computeVertexNormals()
  return tracker.g(geom)
}

function buildPcbTraceTexture(tracker: ResourceTracker): THREE.Texture {
  return createProceduralGraphic(tracker, 512, 512, g => {
    g.clear('#182030')
    for (let i = 0; i < 14; i++) {
      const y = 32 + i * 34
      g.drawLine(0, y, 120 + (i % 4) * 38, y, '#475569', 2)
      g.drawLine(145 + (i % 3) * 36, y, 512, y + (i % 2 ? -24 : 24), '#64748b', 1.5)
    }
    for (let i = 0; i < 10; i++) {
      const x = 42 + i * 44
      g.drawLine(x, 0, x, 160 + (i % 3) * 44, '#475569', 1.5)
      g.drawLine(x, 320 - (i % 4) * 34, x, 512, '#64748b', 1.5)
    }
    g.drawLine(0, 248, 512, 248, '#38bdf8', 3)
    g.drawLine(0, 266, 512, 266, '#7c49e0', 3)
    for (let i = 0; i < 6; i++) {
      g.drawCircle(54 + i * 78, 248, 4, i % 2 ? '#9c7ff7' : '#69dafa', true)
      g.drawCircle(78 + i * 72, 266, 3.5, i % 2 ? '#69dafa' : '#9c7ff7', true)
    }
  })
}

function buildTranslucentDeckGraphic(tracker: ResourceTracker, unitCode: string): THREE.Texture {
  return createProceduralTexture(
    tracker,
    512,
    512,
    (buf, w, h) => {
      buf.fill(0)
      const px = (x: number, y: number, c: [number, number, number], a: number) => {
        if (x < 0 || x >= w || y < 0 || y >= h) return
        const i = (y * w + x) * 4
        buf[i] = c[0]
        buf[i + 1] = c[1]
        buf[i + 2] = c[2]
        buf[i + 3] = a
      }
      const line = (
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        c: [number, number, number],
        a: number
      ) => {
        const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0))
        for (let j = 0; j <= n; j++) {
          const t = j / Math.max(1, n)
          px(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t), c, a)
        }
      }
      const slate: [number, number, number] = [82, 95, 118]
      // Faint precision drafting border + grid
      for (let i = 1; i < 8; i++) {
        const p = Math.round((w * i) / 8)
        line(p, 20, p, h - 20, slate, 36)
        line(20, p, w - 20, p, slate, 36)
      }
      // Crisp corner L-brackets
      for (const [cx, cy, sx, sy] of [
        [24, 24, 1, 1],
        [w - 24, 24, -1, 1],
        [24, h - 24, 1, -1],
        [w - 24, h - 24, -1, -1],
      ] as const) {
        for (let t = 0; t < 2; t++) {
          line(cx, cy + t * sy, cx + 26 * sx, cy + t * sy, slate, 195)
          line(cx + t * sx, cy, cx + t * sx, cy + 26 * sy, slate, 195)
        }
      }
      // Violet corner accent bar
      for (let dy = 0; dy < 3; dy++) {
        line(40, 474 + dy, 130, 474 + dy, [124, 73, 224], 215)
      }
      // Compact stencil code (`01`, `02`, `03`)
      const glyphs: Record<string, string[]> = {
        '0': ['111', '101', '101', '101', '111'],
        '1': ['010', '110', '010', '010', '111'],
        '2': ['111', '001', '111', '100', '111'],
        '3': ['111', '001', '111', '001', '111'],
      }
      let gx = 408
      for (const ch of unitCode) {
        const rows = glyphs[ch] ?? glyphs['0']
        rows.forEach((row, yy) =>
          [...row].forEach((v, xx) => {
            if (v === '1') {
              for (let oy = 0; oy < 7; oy++) {
                for (let ox = 0; ox < 6; ox++) {
                  px(gx + xx * 7 + ox, 442 + yy * 8 + oy, [71, 85, 108], 220)
                }
              }
            }
          })
        )
        gx += 30
      }
    },
    THREE.SRGBColorSpace
  )
}

function addMachinedSideVents(
  ctx: BuildContext,
  parent: THREE.Group,
  outerW: number,
  outerD: number,
  baseY: number,
  bandH: number,
  mode: 'desktop' | 'mobile' | 'pad'
): void {
  const cavityMat = ctx.tracker.m(
    new THREE.MeshStandardMaterial({
      name: 'vent-slot-dark',
      color: '#06080d',
      metalness: 0.06,
      roughness: 0.88,
    })
  )

  const slotLen = 0.08
  const slotH = Math.min(0.032, bandH * 0.36)
  const slotCenterY = baseY + bandH * 0.56
  const pitch = 0.106
  const cavityGeomZ = ctx.tracker.g(new THREE.BoxGeometry(slotLen, slotH, 0.01))
  const cavityGeomX = ctx.tracker.g(new THREE.BoxGeometry(0.01, slotH, slotLen))

  const addZBank = (sideZ: number, xs: number[]) => {
    for (const vx of xs) {
      const cav = new THREE.Mesh(cavityGeomZ, cavityMat)
      cav.position.set(vx, slotCenterY, sideZ * (outerD * 0.5 + 0.001))
      parent.add(cav)
    }
  }
  const addXBank = (sideX: number, zs: number[]) => {
    for (const vz of zs) {
      const cav = new THREE.Mesh(cavityGeomX, cavityMat)
      cav.position.set(sideX * (outerW * 0.5 + 0.001), slotCenterY, vz)
      parent.add(cav)
    }
  }

  if (mode === 'desktop') {
    const xs = [-0.6, -0.6 + pitch, -0.6 + pitch * 2, -0.6 + pitch * 3]
    addZBank(1, xs)
    addZBank(-1, xs)

    // 2 banks × 10 angled (16 deg) dark vertical cooling louvers on ±X outer walls
    const louverH = Math.min(0.062, bandH * 0.64)
    const louverGeom = ctx.tracker.g(new THREE.BoxGeometry(0.01, louverH, 0.011))
    const louverPitch = 0.028
    for (const sideX of [-1, 1]) {
      for (const startZ of [-0.52, 0.24]) {
        for (let i = 0; i < 10; i++) {
          const slat = new THREE.Mesh(louverGeom, cavityMat)
          slat.position.set(
            sideX * (outerW * 0.5 + 0.001),
            baseY + bandH * 0.54,
            startZ + i * louverPitch
          )
          slat.rotation.x = THREE.MathUtils.degToRad(16)
          parent.add(slat)
        }
      }
    }
  } else if (mode === 'mobile') {
    const xs = [-0.54, -0.54 + pitch, -0.54 + pitch * 2, -0.54 + pitch * 3]
    addZBank(1, xs)
    addZBank(-1, xs)
    const zs = [-0.48, -0.48 + pitch, 0.48 - pitch, 0.48]
    addXBank(-1, zs)
    addXBank(1, zs)
  } else {
    const xs = [-0.58, -0.58 + pitch, -0.58 + pitch * 2, -0.58 + pitch * 3]
    addZBank(1, xs)
    addZBank(-1, xs)
  }
}

function addInternalHardwareBay(
  ctx: BuildContext,
  parent: THREE.Group,
  innerW: number,
  innerD: number,
  floorY: number,
  bayH: number,
  pcbMat: THREE.Material,
  denseInternals: boolean
): void {
  const metalMat = ctx.mat('internal-metal-silver')
  const finMat = ctx.mat('chassis-gunmetal')

  const pcbBase = new THREE.Mesh(
    ctx.tracker.g(new THREE.BoxGeometry(innerW - 0.04, 0.012, innerD - 0.04)),
    pcbMat
  )
  pcbBase.position.set(0, floorY + 0.006, 0)
  pcbBase.receiveShadow = true
  parent.add(pcbBase)

  if (denseInternals) {
    // 14 brushed-silver heatsink fins + CPU block + IC array + 3 busbars
    const finH = Math.min(0.046, bayH * 0.72)
    const finGeom = ctx.tracker.g(new THREE.BoxGeometry(0.012, finH, 0.42))
    for (let i = 0; i < 14; i++) {
      const fin = new THREE.Mesh(finGeom, metalMat)
      fin.position.set(-0.2 + i * 0.028, floorY + 0.012 + finH * 0.5, -0.18)
      parent.add(fin)
    }

    const cpu = new THREE.Mesh(
      createRoundedExtrudeBox(ctx.tracker, 0.28, finH * 0.85, 0.28, 0.012, 1, 6),
      metalMat
    )
    cpu.position.set(0.36, floorY + 0.012 + finH * 0.425, -0.18)
    parent.add(cpu)

    const icGeom = ctx.tracker.g(new THREE.BoxGeometry(0.085, 0.018, 0.085))
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        const ic = new THREE.Mesh(icGeom, finMat)
        ic.position.set(-0.46 + c * 0.14, floorY + 0.021, 0.18 + r * 0.14)
        parent.add(ic)
      }
    }

    const barGeom = ctx.tracker.g(new THREE.BoxGeometry(innerW - 0.18, 0.014, 0.024))
    for (const bz of [-0.5, 0.04, 0.5]) {
      const bar = new THREE.Mesh(barGeom, metalMat)
      bar.position.set(0, floorY + 0.019, bz)
      parent.add(bar)
    }
  } else {
    // Structural cross-ribs & 4 corner silver blocks visible under smoky frosted lid
    const railH = Math.min(0.032, bayH * 0.55)
    const railX = new THREE.Mesh(
      ctx.tracker.g(new THREE.BoxGeometry(innerW - 0.24, railH, 0.068)),
      finMat
    )
    railX.position.set(0, floorY + 0.012 + railH * 0.5, 0)
    parent.add(railX)

    const railZ = new THREE.Mesh(
      ctx.tracker.g(new THREE.BoxGeometry(0.068, railH, innerD - 0.24)),
      finMat
    )
    railZ.position.set(0, floorY + 0.012 + railH * 0.5, 0)
    parent.add(railZ)

    const blockGeom = ctx.tracker.g(new THREE.BoxGeometry(0.14, railH * 0.9, 0.14))
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const block = new THREE.Mesh(blockGeom, metalMat)
        block.position.set(
          sx * (innerW * 0.5 - 0.24),
          floorY + 0.012 + railH * 0.45,
          sz * (innerD * 0.5 - 0.24)
        )
        parent.add(block)
      }
    }
  }
}

function buildFrostedRefDeckBase(
  ctx: BuildContext,
  code: string,
  accentSlot: 'accent-violet' | 'accent-cyan',
  ventMode: 'desktop' | 'mobile' | 'pad',
  pcbMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group()
  g.name = `frosted_ref_base_${code}`
  const denseInternals = ventMode === 'desktop'
  const cornerR = 0.024
  const footH = 0.015
  const grooveH = 0.006
  const gasketH = 0.006
  const capTotalH = ventMode === 'pad' ? 0.044 : 0.06
  const lidThickness = 0.016
  const totalH = DECK_TOP_Y - DECK_BASE_Y // 0.180m
  const metalBaseY = DECK_BASE_Y + footH + grooveH
  const metalBandH = totalH - footH - grooveH - gasketH - capTotalH
  const metalTopY = metalBaseY + metalBandH
  const seamTopY = metalTopY + gasketH
  const capSkirtH = capTotalH - lidThickness
  const wallThick = 0.018
  const hoodWallThick = 0.012

  // 1. Undercut lower foot plinth
  const foot = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, DECK_W - 0.05, footH, DECK_D - 0.05, cornerR, 1, 8),
    ctx.mat('chassis-gunmetal')
  )
  foot.position.y = DECK_BASE_Y + footH * 0.5
  foot.castShadow = true
  foot.receiveShadow = true
  g.add(foot)

  // Thin dark horizontal groove
  const groove = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, DECK_W - 0.018, grooveH, DECK_D - 0.018, cornerR, 1, 8),
    ctx.mat('internal-pcb-dark')
  )
  groove.position.y = DECK_BASE_Y + footH + grooveH * 0.5
  g.add(groove)

  // 2. Exposed full-width satin-gunmetal chassis floor + hollow perimeter walls
  const metalFloorH = 0.018
  const metalFloor = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, DECK_W, metalFloorH, DECK_D, cornerR, 1, 10),
    ctx.mat('chassis-gunmetal')
  )
  metalFloor.position.y = metalBaseY + metalFloorH * 0.5
  metalFloor.castShadow = true
  metalFloor.receiveShadow = true
  g.add(metalFloor)

  const metalWalls = new THREE.Mesh(
    createSharpFrameGeometry(
      ctx.tracker,
      DECK_W,
      DECK_D,
      cornerR,
      DECK_W - wallThick * 2,
      DECK_D - wallThick * 2,
      Math.max(0.008, cornerR - wallThick),
      metalBandH - metalFloorH,
      0.002
    ),
    ctx.mat('chassis-gunmetal')
  )
  metalWalls.position.y = metalBaseY + metalFloorH + (metalBandH - metalFloorH) * 0.5
  metalWalls.castShadow = true
  metalWalls.receiveShadow = true
  g.add(metalWalls)

  // Crisp unoccluded cooling louvers & horizontal vents on exposed gunmetal band
  addMachinedSideVents(ctx, g, DECK_W, DECK_D, metalBaseY, metalBandH, ventMode)

  // Wide flush rounded accent status pill on +Z gunmetal face
  const pill = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.22, 0.028, 0.014, 0.005, 1, 6),
    ctx.mat(accentSlot)
  )
  pill.position.set(DECK_W * 0.22, metalBaseY + metalBandH * 0.54, DECK_D * 0.5 + 0.003)
  g.add(pill)

  // Thin dark gasket seam lip immediately beneath frosted polycarbonate cap
  const gasket = new THREE.Mesh(
    createSharpFrameGeometry(
      ctx.tracker,
      DECK_W - 0.004,
      DECK_D - 0.004,
      cornerR,
      DECK_W - 0.03,
      DECK_D - 0.03,
      Math.max(0.008, cornerR - 0.01),
      gasketH,
      0.001
    ),
    ctx.mat('internal-pcb-dark')
  )
  gasket.position.y = metalTopY + gasketH * 0.5
  g.add(gasket)

  // 3. Recessed upper internal rim step inside frosted cap (creates crystal-clear corner overhang pockets)
  if (ventMode !== 'pad') {
    const stepInset = denseInternals ? 0.072 : 0.058
    const innerStepH = Math.max(0.016, capSkirtH * 0.52)
    const innerStep = new THREE.Mesh(
      createSharpFrameGeometry(
        ctx.tracker,
        DECK_W - stepInset * 2,
        DECK_D - stepInset * 2,
        0.016,
        DECK_W - stepInset * 2 - 0.03,
        DECK_D - stepInset * 2 - 0.03,
        0.008,
        innerStepH,
        0.002
      ),
      ctx.mat('chassis-gunmetal')
    )
    innerStep.position.y = seamTopY + innerStepH * 0.5
    g.add(innerStep)
  }

  // 4. Dense internal PCB & heatsink bay visible right through frosted glass (same clean layout as Layer 01 so corner decals 01/02/03 stay legible)
  addInternalHardwareBay(
    ctx,
    g,
    DECK_W - wallThick * 2 - 0.03,
    DECK_D - wallThick * 2 - 0.03,
    metalBaseY + metalFloorH,
    Math.max(0.036, DECK_TOP_Y - lidThickness - (metalBaseY + metalFloorH) - 0.012),
    pcbMat,
    true
  )

  // 5. Hollow 5-sided Clear Frosted Polycarbonate Cap
  const hoodMat = ctx.mat('platform-frosted-shell')
  const hoodWalls = new THREE.Mesh(
    createSharpFrameGeometry(
      ctx.tracker,
      DECK_W,
      DECK_D,
      cornerR,
      DECK_W - hoodWallThick * 2,
      DECK_D - hoodWallThick * 2,
      Math.max(0.008, cornerR - hoodWallThick),
      capSkirtH,
      0.002
    ),
    hoodMat
  )
  hoodWalls.position.y = seamTopY + capSkirtH * 0.5
  hoodWalls.castShadow = false
  hoodWalls.receiveShadow = true
  g.add(hoodWalls)

  const hoodTop = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, DECK_W, lidThickness, DECK_D, cornerR, 2, 12),
    hoodMat
  )
  hoodTop.position.y = DECK_TOP_Y - lidThickness * 0.5
  hoodTop.castShadow = false
  hoodTop.receiveShadow = true
  g.add(hoodTop)

  // 6. Top transparent RGBA decal plate (`01`, `02`, `03` + drafting border)
  const deckTex = buildTranslucentDeckGraphic(ctx.tracker, code)
  const deckMat = ctx.tracker.m(
    new THREE.MeshPhysicalMaterial({
      name: 'deck-decal-plate',
      map: deckTex,
      color: '#ffffff',
      roughness: 0.34,
      metalness: 0.02,
      clearcoat: 0.24,
      clearcoatRoughness: 0.14,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  )
  const deckPlate = new THREE.Mesh(
    ctx.tracker.g(new THREE.PlaneGeometry(DECK_W - 0.06, DECK_D - 0.06)),
    deckMat
  )
  deckPlate.rotation.x = -Math.PI / 2
  deckPlate.position.y = DECK_TOP_Y + 0.0004
  deckPlate.receiveShadow = true
  g.add(deckPlate)

  // 4 stainless corner hex socket screws + translucent standoff bosses + silver pins
  const screwCapGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.015, 0.0155, 0.008, 12))
  const screwSocketGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0065, 0.0065, 0.005, 6))
  const bossGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.02, 0.02, capSkirtH, 16))
  const pinGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.006, 0.006, capSkirtH, 12))
  const screwOff = DECK_W * 0.5 - 0.05
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const bx = sx * screwOff
      const bz = sz * screwOff
      const boss = new THREE.Mesh(bossGeom, hoodMat)
      boss.position.set(bx, seamTopY + capSkirtH * 0.5, bz)
      g.add(boss)
      const pin = new THREE.Mesh(pinGeom, ctx.mat('internal-metal-silver'))
      pin.position.set(bx, seamTopY + capSkirtH * 0.5, bz)
      g.add(pin)
      const cap = new THREE.Mesh(screwCapGeom, ctx.mat('internal-metal-silver'))
      cap.position.set(bx, DECK_TOP_Y + 0.004, bz)
      g.add(cap)
      const sock = new THREE.Mesh(screwSocketGeom, ctx.mat('internal-pcb-dark'))
      sock.position.set(bx, DECK_TOP_Y + 0.007, bz)
      g.add(sock)
    }
  }

  return g
}

export const platformMissionDeckClassicDefinition: ObjectDefinition = {
  id: 'platform-mission-deck-classic',
  name: 'Platform Layers — Mission Deck (Classic + Frosted Base)',
  category: 'Imported GLB Asset',
  defaultDimensionsMm: [1580, 2520, 1580],
  defaultView: { azimuthDeg: 45, elevationDeg: 35.264, blueprintCode: 'DECK-03C' },
  materialSlots: [
    {
      id: 'platform-frosted-shell',
      label: 'Frosted Polycarbonate Shell',
      preset: 'clear-glass',
      color: '#8f9bad',
      metalness: 0.0,
      roughness: 0.11,
      transmission: 0.88,
      ior: 1.49,
      thickness: 0.016,
      clearcoat: 0.35,
      clearcoatRoughness: 0.08,
      opacity: 1.0,
    },
    {
      id: 'chassis-gunmetal',
      label: 'Satin Gunmetal Chassis',
      preset: 'anodized-aluminum',
      color: '#2d3340',
      metalness: 0.76,
      roughness: 0.28,
    },
    {
      id: 'internal-pcb-dark',
      label: 'Dark PCB & Gasket',
      preset: 'matte-polymer',
      color: '#182030',
      metalness: 0.18,
      roughness: 0.44,
    },
    {
      id: 'internal-metal-silver',
      label: 'Brushed Silver Internals',
      preset: 'brushed-silver',
      color: '#c8d2e2',
      metalness: 0.9,
      roughness: 0.2,
    },
    {
      id: 'conduit-gunmetal',
      label: 'Conduit Gunmetal',
      preset: 'anodized-aluminum',
      color: '#1b202c',
      metalness: 0.84,
      roughness: 0.22,
    },
    {
      id: 'vent-slot-dark',
      label: 'Cooling Vent Slots',
      preset: 'matte-polymer',
      color: '#06080d',
      metalness: 0.06,
      roughness: 0.88,
    },
    {
      id: 'screen-dark-navy',
      label: 'Dark Navy Display Glass',
      preset: 'gloss-polymer',
      color: '#0c1020',
      metalness: 0.15,
      roughness: 0.14,
      clearcoat: 0.72,
    },
    {
      id: 'phone-body-dark',
      label: 'Phone Anodized Body',
      preset: 'anodized-aluminum',
      color: '#191d2a',
      metalness: 0.55,
      roughness: 0.28,
    },
    {
      id: 'keycap-light',
      label: 'Light Keyboard Keys',
      preset: 'matte-polymer',
      color: '#9aa3b2',
      metalness: 0.02,
      roughness: 0.34,
    },
    {
      id: 'keycap-dark',
      label: 'Dark Grip Polymer',
      preset: 'matte-polymer',
      color: '#12161f',
      metalness: 0.14,
      roughness: 0.36,
    },
    {
      id: 'pad-surface-white',
      label: 'Pad Surface White',
      preset: 'matte-polymer',
      color: '#e4e8ef',
      metalness: 0.0,
      roughness: 0.36,
      clearcoat: 0.18,
    },
    {
      id: 'drone-shell-white',
      label: 'Drone Shell White',
      preset: 'matte-polymer',
      color: '#f2f5fa',
      metalness: 0.02,
      roughness: 0.28,
      clearcoat: 0.3,
    },
    {
      id: 'drone-graphite',
      label: 'Drone Graphite',
      preset: 'matte-polymer',
      color: '#343c4a',
      metalness: 0.14,
      roughness: 0.38,
    },
    {
      id: 'drone-prop-frosted',
      label: 'Frosted Drone Props',
      preset: 'matte-polymer',
      color: '#edf1f6',
      metalness: 0.0,
      roughness: 0.28,
      transmission: 0.0,
      opacity: 0.72,
      clearcoat: 0.42,
    },
    {
      id: 'drone-gimbal-violet',
      label: 'Pastel Lavender Trim',
      preset: 'matte-polymer',
      color: '#b4a2f0',
      metalness: 0.02,
      roughness: 0.26,
      clearcoat: 0.36,
    },
    {
      id: 'drone-led-mint',
      label: 'Pastel Mint Status',
      preset: 'emissive-led',
      color: '#a7f3c8',
      emissive: '#86efac',
      emissiveIntensity: 0.42,
      roughness: 0.22,
    },
    {
      id: 'drone-lens-dark',
      label: 'Coated Drone Lens',
      preset: 'coated-glass',
      color: '#101622',
      metalness: 0.12,
      roughness: 0.08,
      transmission: 0.08,
      clearcoat: 0.8,
    },
    {
      id: 'rail-led-cyan',
      label: 'Cyan LED Rail',
      preset: 'emissive-led',
      color: '#69dafa',
      emissive: '#38bdf8',
      emissiveIntensity: 0.72,
      roughness: 0.12,
    },
    {
      id: 'rail-led-violet',
      label: 'Violet LED Rail',
      preset: 'emissive-led',
      color: '#8865ef',
      emissive: '#7c49e0',
      emissiveIntensity: 0.72,
      roughness: 0.12,
    },
    {
      id: 'accent-violet',
      label: 'Accent Violet',
      preset: 'gloss-polymer',
      color: '#7354d7',
      emissive: '#6d39d6',
      emissiveIntensity: 0.28,
      roughness: 0.18,
      clearcoat: 0.58,
    },
    {
      id: 'accent-cyan',
      label: 'Accent Cyan',
      preset: 'gloss-polymer',
      color: '#38bdf8',
      emissive: '#0ea5e9',
      emissiveIntensity: 0.32,
      roughness: 0.18,
      clearcoat: 0.58,
    },
  ],
  params: [
    { id: 'showCloud', label: 'Show Cloud Layer', type: 'toggle', defaultValue: true },
    { id: 'showClient', label: 'Show Client Layer', type: 'toggle', defaultValue: true },
    { id: 'showFleet', label: 'Show Fleet Layer', type: 'toggle', defaultValue: true },
    {
      id: 'layerSpacing',
      label: 'Layer Spacing',
      type: 'slider',
      min: 0.55,
      max: 1.8,
      step: 0.05,
      defaultValue: BASE_SPACING_M,
      unit: 'm',
    },
  ],
  build() {
    return { root: new THREE.Group(), parts: [], groundingMode: 'auto-y0' }
  },
  async buildAsync(ctx) {
    const buffer = await loadGlbArrayBuffer('imports/platform-mission-deck.glb')
    const scene = await parseGlbScene(buffer, ctx.tracker)
    const root = new THREE.Group()
    root.name = 'platform_mission_deck_classic_root'
    const spacing = Number(ctx.params.layerSpacing ?? BASE_SPACING_M)
    const parts: PartSpec[] = []
    const sceneRoot = scene.children.length === 1 && !scene.children[0].name ? scene.children[0] : scene

    // Share one PCB trace texture across all 3 frosted deck bases to keep GLB compact.
    const pcbTex = buildPcbTraceTexture(ctx.tracker)
    const pcbMat = ctx.tracker.m(
      new THREE.MeshStandardMaterial({
        name: 'internal-pcb-trace-board',
        map: pcbTex,
        roughness: 0.48,
        metalness: 0.16,
      })
    )

    for (const meta of DECK_PARTS) {
      if (ctx.params[meta.showParam] === false) continue
      const deck = sceneRoot.getObjectByName(meta.id)
      if (!deck) throw new Error(`Mission Deck GLB is missing required group "${meta.id}".`)
      const wrapper = new THREE.Group()
      wrapper.name = meta.id
      wrapper.position.y = meta.baseY === 0 ? 0 : Math.sign(meta.baseY) * spacing
      wrapper.add(deck)
      deck.position.y -= meta.baseY

      // Strip old flat white slab, field, and recessed centre_well so Frosted Ref base replaces them cleanly.
      const toRemove: THREE.Object3D[] = []
      deck.traverse(node => {
        const mesh = node as THREE.Mesh
        if (!mesh.isMesh) return
        if (/^(deck|field|centre_well)(\d*)$/i.test(mesh.name)) {
          toRemove.push(mesh)
          return
        }
        const replace = (material: THREE.Material) =>
          ctx.mat(resolveFrostedObjectSlot(mesh.name, material.name || ''))
        mesh.material = Array.isArray(mesh.material)
          ? mesh.material.map(replace)
          : replace(mesh.material)
        mesh.castShadow = true
        mesh.receiveShadow = true
      })
      for (const obj of toRemove) {
        obj.parent?.remove(obj)
      }

      // Mount exact Frosted Ref hybrid base with top locked flush at DECK_TOP_Y = 0.094m
      deck.add(buildFrostedRefDeckBase(ctx, meta.code, meta.accent, meta.ventMode, pcbMat))

      if (meta.id === 'deck_client') {
        const webGroup = deck.getObjectByName('web_screen')?.parent
        if (webGroup && webGroup.parent === deck) {
          deck.remove(webGroup)
        }
        const laptopGroup = deck.getObjectByName('desktop_screen')?.parent
        if (laptopGroup && laptopGroup.parent === deck) {
          laptopGroup.position.copy(CLIENT_SOCKET_RIGHT)
          laptopGroup.updateMatrixWorld(true)
          const laptopBounds = new THREE.Box3().setFromObject(laptopGroup)
          const laptopCenter = new THREE.Vector3()
          laptopBounds.getCenter(laptopCenter)
          laptopGroup.position.x += CLIENT_SOCKET_RIGHT.x - laptopCenter.x
          laptopGroup.position.z += CLIENT_SOCKET_RIGHT.z - laptopCenter.z
        }
        const gcsBuild = droneGcsDefinition.build({
          params: {
            lidAngleDeg: 105,
            trolleyExtendPct: 6,
            showInternals: false,
          },
          tracker: ctx.tracker,
          mat: slotId => ctx.mat(GCS_SLOT_MAP[slotId] ?? 'internal-metal-silver'),
          prng: ctx.prng,
        })
        const gcsScreenMat = createSkyTrackDarkGcsScreen(ctx)
        for (const gcsPart of gcsBuild.parts) {
          if (gcsPart.id === 'display-cover-glass') {
            gcsPart.object3D.parent?.remove(gcsPart.object3D)
            continue
          }
          if (gcsPart.id === 'gcs-lcd-panel') {
            gcsPart.object3D.traverse(obj => {
              const m = obj as THREE.Mesh
              if (m.isMesh) m.material = gcsScreenMat
            })
          }
          if (gcsPart.id === 'trolley-handle') {
            gcsPart.object3D.traverse(obj => {
              const m = obj as THREE.Mesh
              if (m.isMesh && m.material === ctx.mat('drone-shell-white')) {
                m.material = ctx.mat('internal-metal-silver')
              }
            })
          }
        }
        gcsBuild.root.name = 'client_rugged_gcs'
        gcsBuild.root.scale.setScalar(GCS_SCALE)
        gcsBuild.root.position.copy(CLIENT_SOCKET_FRONT_LEFT)
        deck.add(gcsBuild.root)
        wrapper.updateMatrixWorld(true)
        const gcsBounds = new THREE.Box3().setFromObject(gcsBuild.root)
        if (Number.isFinite(gcsBounds.min.y)) {
          const targetWorldY = wrapper.position.y + CLIENT_SOCKET_FRONT_LEFT.y
          gcsBuild.root.position.y += targetWorldY - gcsBounds.min.y
        }
      }

      root.add(wrapper)
      parts.push({
        id: meta.id,
        label: meta.label,
        object3D: wrapper,
        explodeOffset: [...meta.explodeOffset],
        explodeSpace: 'world',
        technicalRole: 'solid',
        edgeThresholdDeg: 28,
        calloutAnchor: [...meta.calloutAnchor],
        guideAnchors: meta.guideAnchors.map(anchor => [...anchor]),
      })
    }

    return { root, parts, groundingMode: 'auto-y0' }
  },
}
