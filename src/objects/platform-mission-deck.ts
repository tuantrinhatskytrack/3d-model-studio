import * as THREE from 'three'
import { createRoundedExtrudeBox } from '../core/geometry.ts'
import { loadGlbArrayBuffer, parseGlbScene } from '../core/glb-import.ts'
import { createProceduralGraphic, createProceduralTexture } from '../core/materials.ts'
import type { BuildContext, ObjectDefinition, PartSpec } from '../core/types.ts'
import { buildSkyTrackWingShapes } from './companion-bot.ts'
import { droneGcsDefinition } from './drone-gcs.ts'

const W = 1.58
const D = 1.58
const DECK_TOP_Y = 0.092
const SPACING = 1.24
const SOCKET_R = 0.195
const SOCKET_TOP_Y = DECK_TOP_Y + 0.024
const TAU = Math.PI * 2

const layerMeta = [
  { id: 'deck_cloud', label: 'Cloud API Layer', param: 'showCloud', sign: 1, explodeY: 0.55, code: '01' },
  { id: 'deck_client', label: 'Client Apps Layer', param: 'showClient', sign: 0, explodeY: 0, code: '02' },
  { id: 'deck_fleet', label: 'UAV Fleet Layer', param: 'showFleet', sign: -1, explodeY: -0.55, code: '03' },
] as const

function box(
  ctx: BuildContext,
  parent: THREE.Object3D,
  name: string,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  mat: string,
  bevel = 0.0015
): THREE.Mesh {
  const geom = createRoundedExtrudeBox(ctx.tracker, w, h, d, bevel, 2, 8)
  const mesh = new THREE.Mesh(geom, ctx.mat(mat))
  mesh.name = name
  mesh.position.set(x, y, z)
  mesh.castShadow = true
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

function cyl(
  ctx: BuildContext,
  parent: THREE.Object3D,
  name: string,
  x: number,
  y: number,
  z: number,
  rTop: number,
  rBot: number,
  h: number,
  mat: string,
  segs = 32
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    ctx.tracker.g(new THREE.CylinderGeometry(rTop, rBot, h, segs)),
    ctx.mat(mat)
  )
  mesh.name = name
  mesh.position.set(x, y, z)
  mesh.castShadow = true
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

function torusFlat(
  ctx: BuildContext,
  parent: THREE.Object3D,
  name: string,
  x: number,
  y: number,
  z: number,
  radius: number,
  tube: number,
  mat: string,
  segs = 64
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    ctx.tracker.g(new THREE.TorusGeometry(radius, tube, 12, segs)),
    ctx.mat(mat)
  )
  mesh.name = name
  mesh.rotation.x = Math.PI / 2
  mesh.position.set(x, y, z)
  mesh.castShadow = false
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

function frame(
  ctx: BuildContext,
  parent: THREE.Object3D,
  name: string,
  w: number,
  d: number,
  wall: number,
  y: number,
  h: number,
  mat: string
): THREE.Group {
  const g = new THREE.Group()
  g.name = name
  const t = Math.max(0.001, wall)
  box(ctx, g, `${name}_front`, 0, y, d / 2 - t / 2, w, h, t, mat, 0.0012)
  box(ctx, g, `${name}_back`, 0, y, -d / 2 + t / 2, w, h, t, mat, 0.0012)
  box(ctx, g, `${name}_left`, -w / 2 + t / 2, y, 0, t, h, d - 2 * t, mat, 0.0012)
  box(ctx, g, `${name}_right`, w / 2 - t / 2, y, 0, t, h, d - 2 * t, mat, 0.0012)
  parent.add(g)
  return g
}

function makeDeckDecal(ctx: BuildContext, code: string): THREE.Material {
  const tex = createProceduralTexture(
    ctx.tracker,
    1024,
    1024,
    (buf, w, h) => {
      buf.fill(0)
      const px = (x: number, y: number, color: [number, number, number], a = 190) => {
        if (x < 0 || x >= w || y < 0 || y >= h) return
        const i = (y * w + x) * 4
        buf[i] = color[0]
        buf[i + 1] = color[1]
        buf[i + 2] = color[2]
        buf[i + 3] = a
      }
      const line = (
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        color: [number, number, number],
        a = 140
      ) => {
        const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0))
        for (let j = 0; j <= n; j++) {
          const t = j / Math.max(1, n)
          px(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t), color, a)
        }
      }
      // Subtle drafting border grid hairlines matching SkyTrack Frosted Ref
      const slate: [number, number, number] = [92, 105, 127]
      for (let k = 0; k < 4; k++) {
        const x = 66 + (k % 2) * (w - 132)
        const y = 66 + Math.floor(k / 2) * (h - 132)
        const sx = k % 2 === 0 ? 48 : -48
        const sy = Math.floor(k / 2) === 0 ? 48 : -48
        line(x, y, x + sx, y, slate, 170)
        line(x, y, x, y + sy, slate, 170)
      }
      // Thin violet technical accent bar on front edge
      for (let dy = 0; dy < 3; dy++) {
        line(92, 944 + dy, 280, 944 + dy, [124, 73, 224], 210)
      }
      // Crisp unit stencil `01`, `02`, `03` in front-right visible corner
      const glyph: Record<string, string[]> = {
        '0': ['111', '101', '101', '101', '111'],
        '1': ['010', '110', '010', '010', '111'],
        '2': ['111', '001', '111', '100', '111'],
        '3': ['111', '001', '111', '001', '111'],
      }
      let gx = 770
      for (const ch of code) {
        const rows = glyph[ch] ?? glyph['0']
        rows.forEach((row, yy) =>
          [...row].forEach((v, xx) => {
            if (v === '1') {
              for (let oy = 0; oy < 14; oy++) {
                for (let ox = 0; ox < 11; ox++) {
                  px(gx + xx * 14 + ox, 868 + yy * 16 + oy, [71, 85, 108], 235)
                }
              }
            }
          })
        )
        gx += 60
      }
    },
    THREE.SRGBColorSpace
  )
  return ctx.tracker.m(
    new THREE.MeshPhysicalMaterial({
      name: 'deck-decal-plate',
      map: tex,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      roughness: 0.4,
      clearcoat: 0.12,
    })
  )
}

function createHud(
  ctx: BuildContext,
  kind: 'monitor' | 'equalizer' | 'mobile' | 'chip' | 'gcs'
): THREE.Material {
  const w = kind === 'mobile' ? 512 : 1024
  const h = kind === 'mobile' ? 1024 : 576
  const tex = createProceduralGraphic(ctx.tracker, w, h, g => {
    g.clear('#0c1020')
    const violet = '#9c7ff7'
    const cyan = '#69dafa'
    const dim = '#242f4d'
    g.fillRect(0, 0, w, Math.max(24, h * 0.08), '#141b30')

    if (kind === 'equalizer') {
      g.drawMonoText('LIVE STREAM', 28, 16, violet, 2)
      for (let i = 0; i < 10; i++) {
        const bx = 66 + i * 90
        const barH = [160, 260, 120, 340, 220, 380, 190, 290, 140, 310][i]
        g.fillRect(bx, h - 68 - barH, 52, barH, i % 3 === 0 ? cyan : violet)
      }
      g.fillRect(48, h - 54, w - 96, 8, cyan)
    } else if (kind === 'mobile') {
      g.drawMonoText('SKYTRACK', 32, 22, violet, 2)
      g.drawCircle(w / 2, h * 0.34, 118, dim, true)
      g.drawCircle(w / 2, h * 0.34, 118, cyan, false, 4)
      // Route & drone glyph inside ring
      g.drawLine(w * 0.32, h * 0.42, w * 0.46, h * 0.28, violet, 8)
      g.drawLine(w * 0.46, h * 0.28, w * 0.68, h * 0.36, cyan, 8)
      g.drawCircle(w * 0.32, h * 0.42, 12, violet, true)
      g.drawCircle(w * 0.46, h * 0.28, 12, cyan, true)
      g.drawCircle(w * 0.68, h * 0.36, 12, violet, true)
      g.fillRect(58, h * 0.6, w - 116, 48, dim)
      g.drawMonoText('ALT 120M   98%', 90, h * 0.615, cyan, 2)
      g.fillRect(58, h * 0.72, w - 116, 74, '#7c49e0')
      g.drawMonoText('LAUNCH', 180, h * 0.742, '#f8fafc', 3)
    } else if (kind === 'gcs') {
      g.drawMonoText('SKYTRACK GCS // LIVE', 28, 14, cyan, 2)
      for (let x = 28; x < w * 0.7; x += 64) g.drawLine(x, 60, x, h - 42, dim, 1)
      for (let y = 60; y < h - 40; y += 64) g.drawLine(28, y, w * 0.7, y, dim, 1)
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
      g.fillRect(w * 0.73, 72, w * 0.23, h - 130, '#12192e')
      g.strokeRect(w * 0.73, 72, w * 0.23, h - 130, cyan, 2)
      g.drawMonoText('ALT 120M', w * 0.755, 118, cyan, 2)
      g.drawMonoText('GS 14.2', w * 0.755, 168, '#e2e8f0', 2)
      g.drawMonoText('BAT 98%', w * 0.755, 218, violet, 2)
      g.fillRect(w * 0.755, 276, 175, 14, dim)
      g.fillRect(w * 0.755, 276, 155, 14, violet)
      g.fillRect(w * 0.755, 314, 175, 14, dim)
      g.fillRect(w * 0.755, 314, 168, 14, cyan)
      g.drawMonoText('LINK OK', w * 0.755, 372, '#4ade80', 2)
    } else if (kind === 'chip') {
      g.drawMonoText('RC LINK', 28, 16, violet, 2)
      g.drawLine(90, 380, 340, 220, cyan, 10)
      g.drawLine(340, 220, 620, 310, violet, 10)
      g.drawLine(620, 310, 900, 170, cyan, 10)
      g.fillRect(90, 440, 820, 28, dim)
      g.fillRect(90, 440, 660, 28, violet)
    } else {
      // Monitor / Laptop polygon flight mission HUD matching ref image 1
      g.drawMonoText('MISSION STUDIO', 28, 14, cyan, 2)
      for (let x = 28; x < w - 28; x += 82) g.drawLine(x, 60, x, h - 56, dim, 1)
      for (let y = 60; y < h - 56; y += 72) g.drawLine(28, y, w - 28, y, dim, 1)
      const poly: Array<[number, number]> = [
        [170, 370],
        [240, 160],
        [450, 128],
        [560, 260],
        [470, 415],
        [270, 420],
        [170, 370],
      ]
      for (let i = 0; i < poly.length - 1; i++) {
        g.drawLine(poly[i][0], poly[i][1], poly[i + 1][0], poly[i + 1][1], violet, 6)
      }
      for (const [px, py] of poly.slice(0, -1)) {
        g.drawCircle(px, py, 10, cyan, true)
      }
      g.strokeRect(660, 120, 290, 210, cyan, 2)
      for (let b = 0; b < 6; b++) {
        const bh = 42 + ((b * 37) % 120)
        g.fillRect(690 + b * 40, 300 - bh, 24, bh, b % 2 ? violet : cyan)
      }
      g.fillRect(660, 360, 290, 110, '#141c33')
      g.drawMonoText('WAYPOINTS 06', 690, 392, cyan, 2)
      g.drawMonoText('READY', 690, 430, violet, 2)
    }
  })

  const name =
    kind === 'mobile'
      ? 'emissive-screen-mobile'
      : kind === 'chip'
        ? 'emissive-screen-chip-v'
        : 'emissive-screen-monitor'
  return ctx.tracker.m(
    new THREE.MeshStandardMaterial({
      name,
      color: '#0c1020',
      map: tex,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: tex,
      emissiveIntensity: kind === 'mobile' ? 1.05 : kind === 'chip' ? 0.92 : 0.98,
      roughness: 0.26,
      metalness: 0.05,
    })
  )
}

function buildDeck(ctx: BuildContext, code: string): THREE.Group {
  const g = new THREE.Group()
  g.name = `frosted_hybrid_deck_${code}`

  // Layer 1: Undercut foot plinth + dark bottom groove
  box(ctx, g, 'undercut_foot_plinth', 0, 0.004, 0, W - 0.032, 0.008, D - 0.032, 'chassis-gunmetal', 0.012)
  box(ctx, g, 'bottom_dark_groove', 0, 0.0095, 0, W - 0.01, 0.003, D - 0.01, 'internal-pcb-dark', 0.012)

  // Layer 2: Exposed satin gunmetal lower band (floor + hollow perimeter walls)
  box(ctx, g, 'chassis_floor', 0, 0.015, 0, W, 0.008, D, 'chassis-gunmetal', 0.022)
  frame(ctx, g, 'hollow_gunmetal_chassis', W, D, 0.014, 0.039, 0.048, 'chassis-gunmetal')

  // Exposed dark cooling louvers on ±X and ±Z walls (never behind glass!)
  for (const side of [-1, 1]) {
    for (let i = 0; i < 10; i++) {
      const p = -0.62 + i * 0.032
      box(ctx, g, `vent_x_l_${side}_${i}`, side * (W / 2 + 0.0005), 0.039, p, 0.002, 0.024, 0.012, 'vent-slot-dark', 0.0004)
      box(ctx, g, `vent_x_r_${side}_${i}`, side * (W / 2 + 0.0005), 0.039, -p, 0.002, 0.024, 0.012, 'vent-slot-dark', 0.0004)
    }
    for (const q of [-0.52, -0.44, -0.36, 0.36, 0.44, 0.52]) {
      box(ctx, g, `vent_z_${side}_${q}`, q, 0.039, side * (D / 2 + 0.0005), 0.042, 0.018, 0.002, 'vent-slot-dark', 0.0004)
    }
  }

  // Signature flush front status LED pills on +Z gunmetal wall
  box(ctx, g, 'front_status_violet', -0.028, 0.039, D / 2 + 0.001, 0.032, 0.007, 0.0025, 'rail-led-violet', 0.002)
  box(ctx, g, 'front_status_cyan', 0.018, 0.039, D / 2 + 0.001, 0.032, 0.007, 0.0025, 'rail-led-cyan', 0.002)

  // Layer 3: Thin dark gasket seam lip
  frame(ctx, g, 'dark_gasket_seam', W - 0.004, D - 0.004, 0.008, 0.06425, 0.0025, 'internal-pcb-dark')

  // Internal visible PCB bay (rich high-contrast traces + heatsink fins beneath frosted glass!)
  box(ctx, g, 'internal_pcb_floor', 0, 0.068, 0, W - 0.055, 0.004, D - 0.055, 'internal-pcb-dark', 0.012)
  const trace = createProceduralGraphic(ctx.tracker, 1024, 1024, p => {
    p.clear('#1a2438')
    for (let i = 0; i < 20; i++) {
      const y = 70 + i * 46
      p.drawLine(0, y, 220 + (i % 4) * 78, y, '#8fa0ba', 3)
      p.drawLine(250 + (i % 3) * 65, y, 1024, y + (i % 2 ? -55 : 55), '#8fa0ba', 2)
    }
    for (let i = 0; i < 16; i++) {
      const x = 80 + i * 58
      p.drawLine(x, 0, x, 310 + (i % 3) * 90, '#697b96', 2)
      p.drawLine(x, 620 - (i % 4) * 70, x, 1024, '#697b96', 2)
    }
    p.drawLine(0, 502, 1024, 502, '#38bdf8', 5)
    p.drawLine(0, 534, 1024, 534, '#7c49e0', 5)
    for (let i = 0; i < 10; i++) {
      p.drawCircle(90 + i * 94, 502, 7, i % 2 ? '#9c7ff7' : '#69dafa', true)
      p.drawCircle(130 + i * 86, 534, 6, i % 2 ? '#69dafa' : '#9c7ff7', true)
    }
  })
  const pcb = new THREE.Mesh(
    ctx.tracker.g(new THREE.PlaneGeometry(W - 0.09, D - 0.09)),
    ctx.tracker.m(
      new THREE.MeshStandardMaterial({
        name: 'internal-pcb-trace-board',
        map: trace,
        roughness: 0.44,
        metalness: 0.18,
      })
    )
  )
  pcb.rotation.x = -Math.PI / 2
  pcb.position.y = 0.0706
  pcb.receiveShadow = true
  g.add(pcb)

  // Brushed-aluminum heatsink fin arrays peeking subtly through the frosted corners
  for (let i = 0; i < 12; i++) {
    box(ctx, g, `heatsink_fin_l_${i}`, -0.5 + i * 0.024, 0.076, -0.42, 0.006, 0.01, 0.2, 'internal-metal-silver', 0.001)
    box(ctx, g, `heatsink_fin_r_${i}`, 0.24 + i * 0.024, 0.076, 0.42, 0.006, 0.01, 0.2, 'internal-metal-silver', 0.001)
  }

  // Layer 4: Hollow 5-sided clear frosted polycarbonate cap
  frame(ctx, g, 'frosted_cap_skirt', W, D, 0.009, 0.07575, 0.0205, 'platform-frosted-shell')
  box(ctx, g, 'frosted_cap_top', 0, 0.089, 0, W, 0.006, D, 'platform-frosted-shell', 0.022)

  // Top RGBA decal stencil plate (`01`, `02`, `03`)
  const decalMesh = new THREE.Mesh(
    ctx.tracker.g(new THREE.PlaneGeometry(W - 0.04, D - 0.04)),
    makeDeckDecal(ctx, code)
  )
  decalMesh.name = 'deck_decal_overlay'
  decalMesh.rotation.x = -Math.PI / 2
  decalMesh.position.y = DECK_TOP_Y + 0.0004
  decalMesh.renderOrder = 3
  g.add(decalMesh)

  // Stainless corner hex fasteners + translucent standoff bosses
  for (const cx of [-0.725, 0.725]) {
    for (const cz of [-0.725, 0.725]) {
      cyl(ctx, g, 'corner_translucent_boss', cx, 0.078, cz, 0.014, 0.014, 0.014, 'platform-frosted-shell', 24)
      cyl(ctx, g, 'corner_pin', cx, 0.068, cz, 0.004, 0.004, 0.024, 'internal-metal-silver', 16)
      cyl(ctx, g, 'corner_hex_screw', cx, 0.0935, cz, 0.011, 0.011, 0.0035, 'internal-metal-silver', 6)
      cyl(ctx, g, 'corner_hex_socket', cx, 0.0948, cz, 0.0036, 0.0036, 0.0032, 'chassis-gunmetal', 6)
    }
  }

  // Unbroken twin-rail anodized conduit running along X (z = 0) across all 3 decks
  box(ctx, g, 'conduit_gunmetal_base', 0, 0.103, 0, 1.564, 0.022, 0.098, 'conduit-gunmetal', 0.008)
  box(ctx, g, 'conduit_gloss_inner_track', 0, 0.116, 0, 1.564, 0.005, 0.074, 'conduit-frosted-track', 0.006)
  for (const s of [-1, 1]) {
    box(ctx, g, `conduit_silver_rail_${s}`, 0, 0.123, s * 0.044, 1.564, 0.01, 0.008, 'internal-metal-silver', 0.003)
    box(
      ctx,
      g,
      `conduit_led_rail_${s}`,
      0,
      0.124,
      s * 0.036,
      1.564,
      0.007,
      0.0055,
      s === -1 ? 'rail-led-cyan' : 'rail-led-violet',
      0.002
    )
  }

  // Raised beveled glossy violet chevron arrows on the conduit
  for (const x of [-0.57, -0.31, 0.31, 0.57]) {
    const sh = new THREE.Shape()
    sh.moveTo(-0.02, -0.014)
    sh.lineTo(0.018, 0)
    sh.lineTo(-0.02, 0.014)
    sh.lineTo(-0.009, 0)
    sh.closePath()
    const arrow = new THREE.Mesh(
      ctx.tracker.g(
        new THREE.ExtrudeGeometry(sh, {
          depth: 0.004,
          bevelEnabled: true,
          bevelSize: 0.001,
          bevelThickness: 0.001,
          bevelSegments: 2,
        })
      ),
      ctx.mat('stream-violet')
    )
    arrow.name = 'beveled_stream_chevron'
    arrow.rotation.x = -Math.PI / 2
    arrow.position.set(x, 0.1205, 0)
    g.add(arrow)
  }

  // Two glossy glowing violet cube packets seated cleanly on the conduit
  for (const px of [-0.44, 0.44]) {
    box(ctx, g, 'violet_cube_packet', px, 0.146, 0, 0.058, 0.054, 0.058, 'rail-led-violet', 0.007)
  }

  return g
}

function socket(ctx: BuildContext, parent: THREE.Object3D, x: number, z: number, radius = SOCKET_R): THREE.Group {
  const g = new THREE.Group()
  g.name = 'frosted_hex_socket_pad'
  g.position.set(x, DECK_TOP_Y, z)
  parent.add(g)

  const shape = new THREE.Shape()
  for (let i = 0; i < 6; i++) {
    const a = (TAU * i) / 6 - Math.PI / 6
    const px = Math.cos(a) * radius
    const pz = Math.sin(a) * radius
    if (i === 0) shape.moveTo(px, pz)
    else shape.lineTo(px, pz)
  }
  shape.closePath()

  const geo = ctx.tracker.g(
    new THREE.ExtrudeGeometry(shape, {
      depth: 0.018,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.003,
      bevelThickness: 0.003,
    })
  )
  geo.rotateX(-Math.PI / 2)
  geo.computeVertexNormals()
  const pad = new THREE.Mesh(geo, ctx.mat('platform-frosted-shell'))
  pad.position.y = 0.003
  pad.receiveShadow = true
  pad.name = 'frosted_hex_socket'
  g.add(pad)

  const innerRing = new THREE.Mesh(
    ctx.tracker.g(new THREE.CylinderGeometry(radius * 0.78, radius * 0.78, 0.0018, 6)),
    ctx.mat('pad-surface-white')
  )
  innerRing.rotation.y = Math.PI / 6
  innerRing.position.y = 0.024
  innerRing.receiveShadow = true
  g.add(innerRing)
  return g
}

function addCoreChip(ctx: BuildContext, root: THREE.Group): void {
  const g = new THREE.Group()
  g.name = 'cloud_core_chip'
  g.position.set(0, 0.118, 0)
  root.add(g)

  box(ctx, g, 'core_chip_base', 0, 0.022, 0, 0.21, 0.036, 0.21, 'internal-pcb-dark', 0.012)
  box(ctx, g, 'core_chip_bezel', 0, 0.041, 0, 0.195, 0.006, 0.195, 'internal-metal-silver', 0.008)
  box(ctx, g, 'core_chip_violet_die', 0, 0.048, 0, 0.11, 0.014, 0.11, 'rail-led-violet', 0.008)

  // Brushed silver castellations & traces fanning outward on all 4 sides
  for (let i = -3; i <= 3; i++) {
    const off = i * 0.025
    for (const s of [-1, 1]) {
      box(ctx, g, 'chip_pin_z', off, 0.011, s * 0.125, 0.01, 0.007, 0.04, 'internal-metal-silver', 0.0015)
      box(ctx, g, 'chip_pin_x', s * 0.125, 0.011, off, 0.04, 0.007, 0.01, 'internal-metal-silver', 0.0015)
      cyl(ctx, g, 'chip_via_z', off, 0.006, s * 0.16, 0.008, 0.008, 0.008, 'internal-metal-silver', 16)
      cyl(ctx, g, 'chip_via_x', s * 0.16, 0.006, off, 0.008, 0.008, 0.008, 'internal-metal-silver', 16)
    }
  }
}

function addCloud(ctx: BuildContext, root: THREE.Group): void {
  addCoreChip(ctx, root)

  // Exact 6-socket ring matching frosted-concept-v1.jpg
  // 0: IAM Padlock (front-left)
  const iam = socket(ctx, root, 0, 0.5)
  const sy = 0.024
  box(ctx, iam, 'iam_lock_body', 0, sy + 0.056, 0, 0.132, 0.112, 0.072, 'platform-frosted-shell', 0.018)
  // U-shaped brushed silver shackle
  const shackleGeo = ctx.tracker.g(new THREE.TorusGeometry(0.04, 0.011, 16, 36, Math.PI))
  const shackle = new THREE.Mesh(shackleGeo, ctx.mat('internal-metal-silver'))
  shackle.name = 'iam_shackle'
  shackle.position.set(0, sy + 0.112, 0)
  shackle.castShadow = true
  iam.add(shackle)
  // Glowing violet keyhole (circle + slot)
  const khDot = cyl(ctx, iam, 'iam_keyhole_dot', 0, sy + 0.064, 0.036, 0.014, 0.014, 0.008, 'rail-led-violet', 24)
  khDot.rotation.x = Math.PI / 2
  box(ctx, iam, 'iam_keyhole_slot', 0, sy + 0.043, 0.036, 0.012, 0.028, 0.008, 'rail-led-violet', 0.002)

  // 1: Management Org Tree (front-right)
  const mgmt = socket(ctx, root, 0.433, 0.25)
  box(ctx, mgmt, 'mgmt_root', 0, sy + 0.034, -0.052, 0.068, 0.048, 0.056, 'internal-metal-silver', 0.008)
  box(ctx, mgmt, 'mgmt_root_cap', 0, sy + 0.062, -0.052, 0.042, 0.009, 0.034, 'rail-led-violet', 0.003)
  box(ctx, mgmt, 'mgmt_spine', 0, sy + 0.02, 0.0, 0.016, 0.012, 0.1, 'internal-metal-silver', 0.002)
  box(ctx, mgmt, 'mgmt_crossbar', 0, sy + 0.02, 0.025, 0.18, 0.012, 0.016, 'internal-metal-silver', 0.002)
  for (const lx of [-0.088, 0, 0.088]) {
    box(ctx, mgmt, 'mgmt_leaf', lx, sy + 0.026, 0.058, 0.054, 0.036, 0.05, 'internal-metal-silver', 0.006)
    box(ctx, mgmt, 'mgmt_leaf_cap', lx, sy + 0.048, 0.058, 0.032, 0.008, 0.028, 'rail-led-violet', 0.003)
  }

  // 2: Object Storage HDD (right)
  const hdd = socket(ctx, root, 0.433, -0.25)
  box(ctx, hdd, 'hdd_chassis', 0, sy + 0.018, 0, 0.195, 0.034, 0.165, 'internal-metal-silver', 0.01)
  box(ctx, hdd, 'hdd_cavity', 0, sy + 0.026, 0, 0.17, 0.022, 0.14, 'internal-pcb-dark', 0.006)
  cyl(ctx, hdd, 'hdd_platter', -0.018, sy + 0.039, 0, 0.062, 0.062, 0.008, 'internal-metal-silver', 48)
  for (const r of [0.028, 0.042, 0.054]) {
    torusFlat(ctx, hdd, 'hdd_groove', -0.018, sy + 0.044, 0, r, 0.0014, 'chassis-gunmetal', 48)
  }
  cyl(ctx, hdd, 'hdd_spindle_violet', -0.018, sy + 0.047, 0, 0.018, 0.018, 0.009, 'rail-led-violet', 32)
  const arm = box(ctx, hdd, 'hdd_read_arm', 0.034, sy + 0.049, 0.016, 0.095, 0.007, 0.016, 'internal-metal-silver', 0.003)
  arm.rotation.y = 0.55
  box(ctx, hdd, 'hdd_read_head', 0.002, sy + 0.052, -0.008, 0.018, 0.008, 0.014, 'rail-led-violet', 0.002)

  // 3: Cloud Simulation Terrain (back-right)
  const sim = socket(ctx, root, 0, -0.5)
  for (let i = 0; i < 4; i++) {
    const r = 0.145 - i * 0.026
    cyl(ctx, sim, `sim_contour_${i}`, 0, sy + 0.01 + i * 0.013, 0, r * 0.9, r, 0.013, 'chassis-gunmetal', 6)
  }
  cyl(ctx, sim, 'sim_spawn_marker', 0, sy + 0.065, 0, 0.018, 0.018, 0.006, 'rail-led-violet', 24)
  // Tiny micro-drone hovering above terrain
  const micro = new THREE.Group()
  micro.position.set(0.01, sy + 0.115, 0)
  sim.add(micro)
  box(ctx, micro, 'sim_drone_body', 0, 0, 0, 0.042, 0.012, 0.036, 'drone-shell-white', 0.005)
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      torusFlat(ctx, micro, 'sim_drone_prop', sx * 0.034, 0.006, sz * 0.028, 0.018, 0.0022, 'internal-metal-silver', 24)
    }
  }

  // 4: Streaming Telemetry Screen (back-left)
  const stream = socket(ctx, root, -0.433, -0.25)
  box(ctx, stream, 'stream_foot', 0, sy + 0.012, 0, 0.09, 0.018, 0.055, 'chassis-gunmetal', 0.006)
  box(ctx, stream, 'stream_bezel', 0, sy + 0.088, 0, 0.21, 0.135, 0.018, 'platform-frosted-shell', 0.012)
  const eqScreen = new THREE.Mesh(
    ctx.tracker.g(new THREE.PlaneGeometry(0.188, 0.112)),
    createHud(ctx, 'equalizer')
  )
  eqScreen.name = 'stream_equalizer_hud'
  eqScreen.position.set(0, sy + 0.088, 0.01)
  stream.add(eqScreen)

  // 5: AI Cloud Neural Network (left)
  const ai = socket(ctx, root, -0.433, 0.25)
  box(ctx, ai, 'ai_base_plate', 0, sy + 0.01, 0, 0.18, 0.014, 0.14, 'chassis-gunmetal', 0.008)
  const leftNodes: Array<[number, number, number]> = [
    [-0.056, sy + 0.052, -0.04],
    [-0.056, sy + 0.088, 0],
    [-0.056, sy + 0.052, 0.04],
  ]
  const rightNodes: Array<[number, number, number]> = [
    [0.056, sy + 0.072, -0.028],
    [0.056, sy + 0.072, 0.028],
  ]
  for (const [lx, ly, lz] of leftNodes) {
    const s = new THREE.Mesh(
      ctx.tracker.g(new THREE.SphereGeometry(0.019, 24, 16)),
      ctx.mat('internal-metal-silver')
    )
    s.position.set(lx, ly, lz)
    s.castShadow = true
    ai.add(s)
    for (const [rx, ry, rz] of rightNodes) {
      const a = new THREE.Vector3(lx, ly, lz)
      const b = new THREE.Vector3(rx, ry, rz)
      const dir = new THREE.Vector3().subVectors(b, a)
      const len = dir.length()
      const rod = new THREE.Mesh(
        ctx.tracker.g(new THREE.CylinderGeometry(0.0036, 0.0036, len, 12)),
        ctx.mat('internal-metal-silver')
      )
      rod.position.copy(a).add(b).multiplyScalar(0.5)
      rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize())
      ai.add(rod)
    }
  }
  for (const [rx, ry, rz] of rightNodes) {
    const s = new THREE.Mesh(
      ctx.tracker.g(new THREE.SphereGeometry(0.021, 24, 16)),
      ctx.mat('rail-led-violet')
    )
    s.position.set(rx, ry, rz)
    s.castShadow = true
    ai.add(s)
  }
}

function addClient(ctx: BuildContext, root: THREE.Group): void {
  // Center precision Hub Ring straddling the twin-rail conduit
  const hub = new THREE.Group()
  hub.name = 'client_hub_ring'
  hub.position.set(0, DECK_TOP_Y + 0.012, 0)
  root.add(hub)
  cyl(ctx, hub, 'hub_outer_collar', 0, 0.036, 0, 0.135, 0.145, 0.056, 'internal-metal-silver', 64)
  cyl(ctx, hub, 'hub_inner_well', 0, 0.05, 0, 0.095, 0.095, 0.034, 'internal-pcb-dark', 64)
  torusFlat(ctx, hub, 'hub_frosted_halo', 0, 0.016, 0, 0.175, 0.012, 'platform-frosted-shell', 64)
  torusFlat(ctx, hub, 'hub_cyan_glow', 0, 0.068, 0, 0.098, 0.008, 'rail-led-cyan', 64)
  torusFlat(ctx, hub, 'hub_violet_core_ring', 0, 0.066, 0, 0.068, 0.016, 'rail-led-violet', 64)

  // Front-left socket (0.04, +0.52): Rugged Pelican Drone GCS in Frosted Ref palette
  const gcsSocket = socket(ctx, root, 0.04, 0.52)
  const gcs = droneGcsDefinition.build({
    params: { lidAngleDeg: 105, trolleyExtendPct: 4, showInternals: false },
    tracker: ctx.tracker,
    mat: id => {
      const map: Record<string, string> = {
        'case-polymer': 'chassis-gunmetal',
        'deck-anodized': 'phone-body-dark',
        'hardware-steel': 'internal-metal-silver',
        'grip-tpu': 'keycap-dark',
        'keycap-abs': 'keycap-light',
        'sma-brass': 'accent-violet',
        'safety-red': 'accent-violet',
        'pcb-avionics': 'internal-pcb-dark',
      }
      return ctx.mat(map[id] ?? 'internal-metal-silver')
    },
    prng: ctx.prng,
  })
  const gcsHudMat = createHud(ctx, 'gcs')
  for (const part of gcs.parts) {
    if (part.id === 'display-cover-glass') {
      part.object3D.parent?.remove(part.object3D)
      continue
    }
    if (part.id === 'gcs-lcd-panel') {
      part.object3D.traverse(o => {
        const m = o as THREE.Mesh
        if (m.isMesh) m.material = gcsHudMat
      })
    }
    if (part.id === 'trolley-handle') {
      part.object3D.traverse(o => {
        const m = o as THREE.Mesh
        if (m.isMesh && m.material === ctx.mat('chassis-gunmetal')) {
          m.material = ctx.mat('internal-metal-silver')
        }
      })
    }
  }
  gcs.root.name = 'client_rugged_gcs'
  gcs.root.scale.setScalar(0.66)
  gcs.root.position.set(0, 0.024, 0)
  gcsSocket.add(gcs.root)
  gcsSocket.updateMatrixWorld(true)
  const gcsBox = new THREE.Box3().setFromObject(gcs.root)
  if (Number.isFinite(gcsBox.min.y)) {
    const socketTopWorldY = gcsSocket.getWorldPosition(new THREE.Vector3()).y + 0.024
    gcs.root.position.y += socketTopWorldY - gcsBox.min.y
  }

  // Back-left socket (-0.52, -0.22): Android Field Phone shifted clear of open GCS lid
  const phone = socket(ctx, root, -0.52, -0.22)
  box(ctx, phone, 'phone_dock_base', 0, 0.044, 0, 0.145, 0.04, 0.105, 'chassis-gunmetal', 0.012)
  const phoneTilt = new THREE.Group()
  phoneTilt.position.set(0, 0.056, -0.008)
  phoneTilt.rotation.x = -0.22
  phone.add(phoneTilt)
  box(ctx, phoneTilt, 'android_phone_body', 0, 0.105, 0, 0.118, 0.21, 0.02, 'phone-body-dark', 0.014)
  box(ctx, phoneTilt, 'android_phone_rim', 0, 0.105, 0.004, 0.11, 0.2, 0.014, 'internal-metal-silver', 0.01)
  const mobileScreen = new THREE.Mesh(
    ctx.tracker.g(new THREE.PlaneGeometry(0.1, 0.186)),
    createHud(ctx, 'mobile')
  )
  mobileScreen.name = 'android_mobile_hud'
  mobileScreen.position.set(0, 0.105, 0.0125)
  phoneTilt.add(mobileScreen)

  // Right socket (+0.433, -0.25): Mission Studio Laptop centered behind the rail
  const laptop = socket(ctx, root, 0.433, -0.25)
  box(ctx, laptop, 'mission_laptop_base', 0, 0.036, 0.025, 0.31, 0.018, 0.215, 'internal-metal-silver', 0.012)
  box(ctx, laptop, 'mission_laptop_deck', 0, 0.0455, 0.018, 0.278, 0.004, 0.125, 'chassis-gunmetal', 0.006)
  box(ctx, laptop, 'mission_laptop_trackpad', 0, 0.046, 0.098, 0.072, 0.003, 0.042, 'keycap-light', 0.004)
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 10; col++) {
      box(
        ctx,
        laptop,
        `laptop_key_${row}_${col}`,
        -0.112 + col * 0.025,
        0.049,
        -0.022 + row * 0.026,
        0.019,
        0.005,
        0.019,
        row === 2 && col === 9 ? 'rail-led-violet' : 'keycap-light',
        0.0025
      )
    }
  }
  const hingePivot = new THREE.Group()
  hingePivot.position.set(0, 0.045, -0.078)
  hingePivot.rotation.x = -0.28
  laptop.add(hingePivot)
  box(ctx, hingePivot, 'laptop_screen_shell', 0, 0.1, 0, 0.31, 0.2, 0.014, 'phone-body-dark', 0.012)
  const laptopScreen = new THREE.Mesh(
    ctx.tracker.g(new THREE.PlaneGeometry(0.284, 0.172)),
    createHud(ctx, 'monitor')
  )
  laptopScreen.name = 'laptop_mission_hud'
  laptopScreen.position.set(0, 0.1, 0.0085)
  hingePivot.add(laptopScreen)
}

function applyFleetDroneMaterials(root: THREE.Object3D, ctx: BuildContext): void {
  const matShell = ctx.mat('drone-shell-white')
  const matGraphite = ctx.mat('drone-graphite')
  const matProp = ctx.mat('drone-prop-frosted')
  const matMetal = ctx.mat('internal-metal-silver')
  const matViolet = ctx.mat('drone-gimbal-violet')
  const matLens = ctx.mat('drone-lens-dark')

  const materialByName: Record<string, THREE.Material> = {
    prop1_mesh: matProp,
    prop2_mesh: matProp,
    prop3_mesh: matProp,
    prop4_mesh: matProp,
    prop1_mesh_1: matMetal,
    prop2_mesh_1: matMetal,
    prop3_mesh_1: matMetal,
    prop4_mesh_1: matMetal,
    prop1_mesh_2: matMetal,
    prop2_mesh_2: matMetal,
    prop3_mesh_2: matMetal,
    prop4_mesh_2: matMetal,
    prop1_mesh_3: matGraphite,
    prop2_mesh_3: matGraphite,
    prop3_mesh_3: matGraphite,
    prop4_mesh_3: matGraphite,
    body_0: matShell,
    body_2: matShell,
    body_4: matShell,
    body_5: matShell,
    body_14: matShell,
    body_19: matShell,
    body_42: matShell,
    body_51: matShell,
    body_6: matViolet,
    body_8: matViolet,
    body_35: matViolet,
    body_44: matMetal,
    body_46: matMetal,
    body_48: matMetal,
    body_18: matLens,
    body_1: matGraphite,
    body_3: matGraphite,
    body_27: matGraphite,
    body_43: matGraphite,
    body_45: matGraphite,
    body_47: matGraphite,
  }
  root.traverse(node => {
    const mesh = node as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.material = materialByName[mesh.name] ?? matGraphite
  })
}

function buildHelipad(ctx: BuildContext, root: THREE.Group, droneScene: THREE.Group): void {
  const x = 0
  const z = 0.43

  // Cool-silver frosted helipad deck seated in front of the unbroken conduit
  box(ctx, root, 'fleet_helipad_skirt', x, DECK_TOP_Y + 0.008, z, 0.56, 0.016, 0.56, 'internal-metal-silver', 0.024)
  box(ctx, root, 'fleet_helipad_surface', x, DECK_TOP_Y + 0.018, z, 0.54, 0.008, 0.54, 'pad-surface-white', 0.022)

  // True-RGBA helipad decal (`PAD//H`, 72/12 ticks, cyan/violet arcs, `03`)
  const tex = createProceduralTexture(
    ctx.tracker,
    2048,
    2048,
    (buf, w, h) => {
      buf.fill(0)
      const set = (px: number, py: number, c: [number, number, number], a = 255) => {
        if (px < 0 || px >= w || py < 0 || py >= h) return
        const i = (py * w + px) * 4
        buf[i] = c[0]
        buf[i + 1] = c[1]
        buf[i + 2] = c[2]
        buf[i + 3] = a
      }
      const circle = (r: number, c: [number, number, number], th = 3, a = 240) => {
        for (let t = 0; t < 3600; t++) {
          const rad = (t * Math.PI) / 1800
          for (let q = -th; q <= th; q++) {
            set(Math.round(w / 2 + Math.cos(rad) * (r + q)), Math.round(h / 2 + Math.sin(rad) * (r + q)), c, a)
          }
        }
      }
      circle(760, [124, 73, 224], 4, 220)
      circle(625, [56, 189, 248], 4, 220)
      circle(430, [124, 73, 224], 3, 180)
      for (let i = 0; i < 72; i++) {
        const a = (TAU * i) / 72
        const rEnd = i % 6 === 0 ? 855 : 820
        for (let r = 785; r < rEnd; r++) {
          for (let d = -2; d <= 2; d++) {
            set(
              Math.round(w / 2 + Math.cos(a) * r - Math.sin(a) * d),
              Math.round(h / 2 + Math.sin(a) * r + Math.cos(a) * d),
              [82, 95, 118],
              220
            )
          }
        }
      }
      for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
        const rr = 825
        for (let q = -12; q <= 12; q++) {
          for (let t = -12; t <= 12; t++) {
            set(Math.round(w / 2 + Math.cos(a) * rr + q), Math.round(h / 2 + Math.sin(a) * rr + t), [124, 73, 224], 255)
          }
        }
      }
      // Clean `03` stencil mark at front-right corner of helipad
      const glyph: Record<string, string[]> = {
        '0': ['111', '101', '101', '101', '111'],
        '3': ['111', '001', '111', '001', '111'],
      }
      let gx = 1600
      for (const ch of '03') {
        glyph[ch].forEach((row, yy) =>
          [...row].forEach((v, xx) => {
            if (v === '1') {
              for (let oy = 0; oy < 22; oy++) {
                for (let ox = 0; ox < 18; ox++) {
                  set(gx + xx * 22 + ox, 1690 + yy * 26 + oy, [71, 85, 108], 235)
                }
              }
            }
          })
        )
        gx += 96
      }
    },
    THREE.SRGBColorSpace
  )
  const decal = new THREE.Mesh(
    ctx.tracker.g(new THREE.PlaneGeometry(0.518, 0.518)),
    ctx.tracker.m(
      new THREE.MeshPhysicalMaterial({
        name: 'helipad-decal-plate',
        map: tex,
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        roughness: 0.4,
        clearcoat: 0.12,
      })
    )
  )
  decal.rotation.x = -Math.PI / 2
  decal.position.set(x, DECK_TOP_Y + 0.0226, z)
  decal.renderOrder = 3
  root.add(decal)

  // Corner violet indicators + silver hex fasteners
  for (const dx of [-0.235, 0.235]) {
    for (const dz of [-0.235, 0.235]) {
      box(ctx, root, 'helipad_corner_dot', x + dx, DECK_TOP_Y + 0.025, z + dz, 0.024, 0.005, 0.024, 'rail-led-violet', 0.004)
    }
  }

  // Reused SkyTrack violet wing emblem laid flat on helipad center
  const logo = new THREE.Group()
  logo.name = 'skytrack_violet_wing_emblem'
  logo.position.set(x, DECK_TOP_Y + 0.024, z)
  logo.rotation.x = -Math.PI / 2
  const tile = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.145, 0.145, 0.006, 0.002, 2, 8),
    ctx.mat('skytrack-logo-violet')
  )
  logo.add(tile)
  for (const shape of buildSkyTrackWingShapes(0.145)) {
    const geo = ctx.tracker.g(
      new THREE.ExtrudeGeometry(shape, {
        depth: 0.0022,
        bevelEnabled: true,
        bevelThickness: 0.0005,
        bevelSize: 0.0005,
        bevelSegments: 2,
      })
    )
    const wing = new THREE.Mesh(geo, ctx.mat('skytrack-logo-pearl'))
    wing.position.z = 0.0034
    logo.add(wing)
  }
  root.add(logo)

  // Hero Mini-Pro V6 drone hovering cleanly above helipad center
  const dronePivot = new THREE.Group()
  dronePivot.name = 'fleet_mini_pro_drone'
  dronePivot.position.set(x, DECK_TOP_Y + 0.215, z)
  dronePivot.rotation.y = THREE.MathUtils.degToRad(-90)
  root.add(dronePivot)

  const bounds = new THREE.Box3().setFromObject(droneScene)
  const size = bounds.getSize(new THREE.Vector3())
  const center = bounds.getCenter(new THREE.Vector3())
  const scale = 0.4 / Math.max(0.01, size.x, size.z)
  const normalized = new THREE.Group()
  normalized.scale.setScalar(scale)
  normalized.position.set(-center.x * scale, -center.y * scale, -center.z * scale)
  normalized.add(droneScene)
  dronePivot.add(normalized)
  applyFleetDroneMaterials(droneScene, ctx)

  const batLed = new THREE.Mesh(
    ctx.tracker.g(new THREE.BoxGeometry(0.024, 0.005, 0.005)),
    ctx.mat('drone-led-green')
  )
  batLed.position.set(0, 0.048, -0.05)
  dronePivot.add(batLed)

  // Laser-slim cyan uplink stem + 3 FLAT horizontal concentric glowing hover rings
  cyl(ctx, root, 'fleet_uplink_stem', x, DECK_TOP_Y + 0.11, z, 0.0024, 0.0032, 0.17, 'rail-led-cyan', 24)
  torusFlat(ctx, root, 'hover_ring_cyan', x, DECK_TOP_Y + 0.068, z, 0.072, 0.0036, 'rail-led-cyan', 64)
  torusFlat(ctx, root, 'hover_ring_violet_mid', x, DECK_TOP_Y + 0.105, z, 0.056, 0.004, 'rail-led-violet', 64)
  torusFlat(ctx, root, 'hover_ring_violet_top', x, DECK_TOP_Y + 0.142, z, 0.046, 0.0042, 'rail-led-violet', 64)
}

function addFleet(ctx: BuildContext, root: THREE.Group, droneScene: THREE.Group): void {
  buildHelipad(ctx, root, droneScene)
  const sy = 0.024

  // Back-left (-0.45, -0.35): Gimbal Camera Payload
  const cam = socket(ctx, root, -0.45, -0.35)
  box(ctx, cam, 'gimbal_mount_plate', 0, sy + 0.01, 0, 0.145, 0.016, 0.145, 'internal-metal-silver', 0.008)
  cyl(ctx, cam, 'gimbal_yaw_boss', 0, sy + 0.036, 0, 0.044, 0.052, 0.038, 'chassis-gunmetal', 32)
  box(ctx, cam, 'gimbal_yoke_arm', 0, sy + 0.088, -0.048, 0.135, 0.085, 0.024, 'internal-metal-silver', 0.006)
  box(ctx, cam, 'gimbal_cam_body', 0, sy + 0.105, 0.005, 0.118, 0.104, 0.098, 'chassis-gunmetal', 0.016)
  const barrel = cyl(ctx, cam, 'gimbal_lens_barrel', 0, sy + 0.105, 0.06, 0.04, 0.042, 0.026, 'internal-metal-silver', 36)
  barrel.rotation.x = Math.PI / 2
  const lens = cyl(ctx, cam, 'gimbal_lens_glass', 0, sy + 0.105, 0.073, 0.032, 0.032, 0.008, 'drone-lens-dark', 36)
  lens.rotation.x = Math.PI / 2
  const lensRing = torusFlat(ctx, cam, 'gimbal_lens_violet_ring', 0, sy + 0.105, 0.075, 0.035, 0.0038, 'rail-led-violet', 48)
  lensRing.rotation.x = 0

  // Front-left (-0.50, +0.34): Custom Flight Controller PCB with clean margin beside helipad
  const fc = socket(ctx, root, -0.5, 0.34)
  box(ctx, fc, 'fc_pcb_board', 0, sy + 0.012, 0, 0.21, 0.018, 0.19, 'internal-pcb-dark', 0.008)
  box(ctx, fc, 'fc_proc_collar', 0, sy + 0.026, 0, 0.105, 0.009, 0.105, 'internal-metal-silver', 0.006)
  box(ctx, fc, 'fc_proc_violet_die', 0, sy + 0.033, 0, 0.08, 0.009, 0.08, 'rail-led-violet', 0.005)
  for (let i = -3; i <= 3; i++) {
    box(ctx, fc, 'fc_pin_f', i * 0.022, sy + 0.024, 0.088, 0.01, 0.018, 0.016, 'internal-metal-silver', 0.0015)
    box(ctx, fc, 'fc_pin_b', i * 0.022, sy + 0.024, -0.088, 0.01, 0.018, 0.016, 'internal-metal-silver', 0.0015)
  }
  for (const [cx, cz] of [
    [-0.08, -0.06],
    [-0.08, 0.05],
    [0.08, 0.05],
  ]) {
    cyl(ctx, fc, 'fc_capacitor', cx, sy + 0.03, cz, 0.012, 0.012, 0.026, 'internal-metal-silver', 20)
  }
  cyl(ctx, fc, 'fc_antenna_whip', 0.082, sy + 0.068, -0.072, 0.005, 0.006, 0.11, 'internal-metal-silver', 16)

  // Back-right (+0.45, -0.35): Radio Controller (DJI / Bridge)
  const rc = socket(ctx, root, 0.45, -0.35)
  box(ctx, rc, 'rc_body', 0, sy + 0.034, 0, 0.22, 0.06, 0.145, 'chassis-gunmetal', 0.02)
  box(ctx, rc, 'rc_face_plate', 0, sy + 0.065, 0, 0.202, 0.006, 0.128, 'phone-body-dark', 0.012)
  const rcScr = new THREE.Mesh(
    ctx.tracker.g(new THREE.PlaneGeometry(0.088, 0.052)),
    createHud(ctx, 'chip')
  )
  rcScr.rotation.x = -Math.PI / 2
  rcScr.position.set(0, sy + 0.07, -0.028)
  rc.add(rcScr)
  for (const sx of [-1, 1]) {
    torusFlat(ctx, rc, 'rc_gimbal_ring', sx * 0.064, sy + 0.07, 0.016, 0.028, 0.004, 'internal-metal-silver', 32)
    cyl(ctx, rc, 'rc_stick_shaft', sx * 0.064, sy + 0.082, 0.016, 0.007, 0.007, 0.028, 'internal-metal-silver', 20)
    cyl(ctx, rc, 'rc_stick_cap_violet', sx * 0.064, sy + 0.098, 0.016, 0.02, 0.018, 0.012, 'rail-led-violet', 24)
    cyl(ctx, rc, 'rc_button_violet', sx * 0.025, sy + 0.072, 0.044, 0.009, 0.009, 0.008, 'accent-violet', 20)
    cyl(ctx, rc, 'rc_antenna', sx * 0.082, sy + 0.135, -0.064, 0.0055, 0.0075, 0.15, 'drone-graphite', 16)
  }
}

function createMaterialSlots(): ObjectDefinition['materialSlots'] {
  return [
    {
      id: 'platform-frosted-shell',
      label: 'Frosted Polycarbonate Shell',
      preset: 'clear-glass',
      color: '#8f9bad',
      metalness: 0.0,
      roughness: 0.11,
      transmission: 0.88,
      ior: 1.49,
      thickness: 0.0032,
      clearcoat: 0.35,
      clearcoatRoughness: 0.08,
      opacity: 1.0,
    },
    {
      id: 'pad-surface-white',
      label: 'Pad Surface White',
      preset: 'matte-polymer',
      color: '#e4e8ef',
      metalness: 0.0,
      roughness: 0.36,
      clearcoat: 0.18,
      clearcoatRoughness: 0.14,
    },
    {
      id: 'drone-prop-frosted',
      label: 'Frosted Drone Props',
      preset: 'matte-polymer',
      color: '#edf1f6',
      metalness: 0.0,
      roughness: 0.31,
      transmission: 0.0,
      clearcoat: 0.38,
      clearcoatRoughness: 0.14,
      opacity: 0.78,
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
      id: 'chassis-gunmetal',
      label: 'Satin Gunmetal Chassis',
      preset: 'anodized-aluminum',
      color: '#2d3340',
      metalness: 0.76,
      roughness: 0.28,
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
      id: 'conduit-frosted-track',
      label: 'Glossy Conduit Track',
      preset: 'gloss-polymer',
      color: '#0b0f1a',
      metalness: 0.65,
      roughness: 0.12,
      clearcoat: 0.78,
      clearcoatRoughness: 0.06,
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
      id: 'internal-pcb-dark',
      label: 'Dark PCB',
      preset: 'matte-polymer',
      color: '#182030',
      metalness: 0.18,
      roughness: 0.44,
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
      id: 'phone-body-dark',
      label: 'Phone Anodized Body',
      preset: 'anodized-aluminum',
      color: '#191d2a',
      metalness: 0.55,
      roughness: 0.28,
    },
    {
      id: 'drone-shell-white',
      label: 'Drone Shell White',
      preset: 'matte-polymer',
      color: '#e9edf3',
      metalness: 0.02,
      roughness: 0.29,
      clearcoat: 0.32,
    },
    {
      id: 'drone-graphite',
      label: 'Drone Graphite',
      preset: 'matte-polymer',
      color: '#242934',
      metalness: 0.12,
      roughness: 0.34,
    },
    {
      id: 'drone-gimbal-violet',
      label: 'Drone Gimbal Violet',
      preset: 'gloss-polymer',
      color: '#8b72d6',
      metalness: 0.08,
      roughness: 0.18,
      clearcoat: 0.56,
    },
    {
      id: 'skytrack-logo-violet',
      label: 'SkyTrack Logo Violet',
      preset: 'gloss-polymer',
      color: '#9c7ff7',
      metalness: 0.0,
      roughness: 0.26,
      clearcoat: 0.42,
    },
    {
      id: 'skytrack-logo-pearl',
      label: 'SkyTrack Logo Pearl',
      preset: 'ceramic',
      color: '#f5f7fc',
      metalness: 0.0,
      roughness: 0.22,
      clearcoat: 0.35,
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
      emissiveIntensity: 0.35,
      roughness: 0.16,
      clearcoat: 0.62,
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
      id: 'stream-violet',
      label: 'Violet Stream Chevron',
      preset: 'emissive-led',
      color: '#7c49e0',
      emissive: '#6d28d9',
      emissiveIntensity: 0.42,
      roughness: 0.14,
      clearcoat: 0.72,
    },
    {
      id: 'stream-cyan',
      label: 'Cyan Stream Chevron',
      preset: 'emissive-led',
      color: '#38bdf8',
      emissive: '#0ea5e9',
      emissiveIntensity: 0.42,
      roughness: 0.14,
      clearcoat: 0.72,
    },
    {
      id: 'drone-led-green',
      label: 'Drone Battery Status LED',
      preset: 'emissive-led',
      color: '#4ade80',
      emissive: '#22c55e',
      emissiveIntensity: 1.4,
      roughness: 0.18,
    },
  ]
}

export const platformMissionDeckDefinition: ObjectDefinition = {
  id: 'platform-mission-deck',
  name: 'Platform Layers — Mission Deck',
  category: 'Architecture Diorama',
  defaultDimensionsMm: [1582, 2820, 1582],
  defaultView: { azimuthDeg: 43, elevationDeg: 27, blueprintCode: 'DECK-03' },
  materialSlots: createMaterialSlots(),
  params: [
    { id: 'showCloud', label: 'Show Cloud Layer', type: 'toggle', defaultValue: true },
    { id: 'showClient', label: 'Show Client Layer', type: 'toggle', defaultValue: true },
    { id: 'showFleet', label: 'Show Fleet Layer', type: 'toggle', defaultValue: true },
    {
      id: 'layerSpacing',
      label: 'Layer Spacing',
      type: 'slider',
      min: 0.8,
      max: 1.85,
      step: 0.05,
      defaultValue: SPACING,
      unit: 'm',
    },
  ],
  build() {
    return { root: new THREE.Group(), parts: [], groundingMode: 'auto-y0' }
  },
  async buildAsync(ctx: BuildContext) {
    const root = new THREE.Group()
    root.name = 'platform_mission_deck_root'
    const spacing = Number(ctx.params.layerSpacing ?? SPACING)
    const parts: PartSpec[] = []

    for (const meta of layerMeta) {
      if (ctx.params[meta.param] === false) continue
      const layer = new THREE.Group()
      layer.name = meta.id
      layer.position.y = meta.sign * spacing
      layer.add(buildDeck(ctx, meta.code))

      if (meta.id === 'deck_cloud') {
        addCloud(ctx, layer)
      } else if (meta.id === 'deck_client') {
        addClient(ctx, layer)
      } else if (meta.id === 'deck_fleet') {
        const droneScene = await parseGlbScene(
          await loadGlbArrayBuffer('imports/mini-pro-v6.glb'),
          ctx.tracker
        )
        addFleet(ctx, layer, droneScene)
      }

      root.add(layer)
      parts.push({
        id: meta.id,
        label: meta.label,
        object3D: layer,
        explodeOffset: [0, meta.explodeY, 0],
        explodeSpace: 'world',
        calloutAnchor: [meta.id === 'deck_client' ? -0.79 : 0.79, 0.12, 0],
        guideAnchors: [
          [-0.72, 0.08, -0.72],
          [0, 0.08, 0],
          [0.72, 0.08, 0.72],
        ],
        technicalRole: 'solid',
        edgeThresholdDeg: 28,
      })
    }

    return { root, parts, groundingMode: 'auto-y0' }
  },
}
