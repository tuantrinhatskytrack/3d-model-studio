import * as THREE from 'three'
import { createRoundedExtrudeBox, createRoundedRectShape } from '../core/geometry.ts'
import { createProceduralGraphic, createProceduralTexture } from '../core/materials.ts'
import type {
  BuildContext,
  ObjectDefinition,
  PartSpec,
  ResourceTracker,
} from '../core/types.ts'
import { countryBorders, landRings } from './data/earth-borders.ts'

const rad = THREE.MathUtils.degToRad

// Exact Frosted Ref proportions (meters, 1.0 = 1m)
const BASE_W = 0.252
const BASE_D = 0.252
const BASE_TOP_Y = 0.044

const GLOBE_CENTER_Y = 0.204
const CORE_R = 0.109
const ATLAS_R = 0.112
const CAGE_R = 0.1134
const GLASS_R = 0.116

const ORBIT_OUTER_R = 0.141
const ORBIT_INNER_R = 0.1325
const ORBIT_THICKNESS = 0.0056

function configureCrispTexture(tex: THREE.Texture): THREE.Texture {
  tex.anisotropy = 8
  tex.generateMipmaps = true
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.needsUpdate = true
  return tex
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
  bevel = 0.0005
): THREE.BufferGeometry {
  const shape = createRoundedRectShape(outerW, outerD, outerR)
  const holePts = createRoundedRectShape(innerW, innerD, innerR).getPoints(24).reverse()
  shape.holes.push(new THREE.Path(holePts))
  const coreH = Math.max(0.0008, height - bevel * 2)
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: coreH,
    bevelEnabled: bevel > 0.0002,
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

function createSegmentedAnnulusGeometry(
  tracker: ResourceTracker,
  outerR: number,
  innerR: number,
  height: number,
  bevel = 0.0006,
  segments = 96
): THREE.BufferGeometry {
  const shape = new THREE.Shape()
  shape.absarc(0, 0, outerR, 0, Math.PI * 2, false)
  const hole = new THREE.Path()
  hole.absarc(0, 0, innerR, 0, Math.PI * 2, true)
  shape.holes.push(hole)
  const coreH = Math.max(0.0008, height - bevel * 2)
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: coreH,
    bevelEnabled: bevel > 0.0002,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    curveSegments: segments,
  })
  geom.rotateX(-Math.PI / 2)
  geom.translate(0, -coreH / 2, 0)
  geom.computeVertexNormals()
  return tracker.g(geom)
}

/**
 * Pure RGBA drafting overlay over the hollow frosted cap:
 * subtle grid, precision center crosshair aligned to emitter, violet L-brackets, and GEO//01 stencil.
 */
function buildGlobeDeckGraphic(tracker: ResourceTracker): THREE.Texture {
  return configureCrispTexture(
    createProceduralTexture(
      tracker,
      1024,
      1024,
      (buf, w, h) => {
        buf.fill(0)

        const put = (x: number, y: number, r: number, g: number, b: number, a: number) => {
          if (x < 0 || x >= w || y < 0 || y >= h) return
          const i = (y * w + x) * 4
          buf[i] = r
          buf[i + 1] = g
          buf[i + 2] = b
          buf[i + 3] = a
        }

        const fillRect = (
          rx: number,
          ry: number,
          rw: number,
          rh: number,
          r: number,
          g: number,
          b: number,
          a: number
        ) => {
          for (let y = ry; y < ry + rh; y++) {
            for (let x = rx; x < rx + rw; x++) put(x, y, r, g, b, a)
          }
        }

        const strokeRect = (
          rx: number,
          ry: number,
          rw: number,
          rh: number,
          lw: number,
          r: number,
          g: number,
          b: number,
          a: number
        ) => {
          fillRect(rx, ry, rw, lw, r, g, b, a)
          fillRect(rx, ry + rh - lw, rw, lw, r, g, b, a)
          fillRect(rx, ry, lw, rh, r, g, b, a)
          fillRect(rx + rw - lw, ry, lw, rh, r, g, b, a)
        }

        // Subtle drafting grid
        for (let i = 0; i <= 16; i++) {
          const p = Math.min(w - 1, i * 64)
          fillRect(p, 0, 1, h, 148, 163, 184, 38)
          fillRect(0, p, w, 1, 148, 163, 184, 38)
        }

        // Hairline perimeter frames
        strokeRect(20, 20, 984, 984, 3, 71, 85, 105, 190)
        strokeRect(52, 52, 920, 920, 2, 100, 116, 139, 140)

        // Precision emitter crosshair radiating outward
        fillRect(511, 82, 2, 184, 124, 73, 224, 160)
        fillRect(511, 758, 2, 184, 124, 73, 224, 160)
        fillRect(82, 511, 184, 2, 56, 189, 248, 155)
        fillRect(758, 511, 184, 2, 56, 189, 248, 155)

        // Corner violet L-brackets (tucked clearly inside standoff screws)
        const br = 44
        for (const [cx, cy, dx, dy] of [
          [78, 78, 1, 1],
          [946, 78, -1, 1],
          [78, 946, 1, -1],
          [946, 946, -1, -1],
        ]) {
          fillRect(dx > 0 ? cx : cx - br, cy, br, 5, 124, 73, 224, 235)
          fillRect(cx, dy > 0 ? cy : cy - br, 5, br, 124, 73, 224, 235)
        }

        // Stencil GEO//01 on front-right deck edge (+X/+Z corner)
        const glyphs: Record<string, string[]> = {
          G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
          E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
          O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
          '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
          '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
          '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
        }
        const scale = 5
        let cursorX = 696
        const baseY = 892
        for (const ch of 'GEO//01') {
          const rows = glyphs[ch]
          if (!rows) continue
          rows.forEach((row, ry) => {
            for (let rx = 0; rx < row.length; rx++) {
              if (row[rx] === '1') {
                fillRect(cursorX + rx * scale, baseY + ry * scale, scale, scale, 45, 55, 72, 230)
              }
            }
          })
          cursorX += 6 * scale
        }
      },
      THREE.SRGBColorSpace
    )
  )
}

/**
 * High-contrast PCB trace map visible right through the hollow frosted polycarbonate cap.
 */
function buildPcbTraceTexture(tracker: ResourceTracker): THREE.Texture {
  return configureCrispTexture(
    createProceduralGraphic(tracker, 1024, 1024, g => {
      g.clear('#202938')
      g.strokeRect(42, 42, 940, 940, '#3a4963', 3)
      g.strokeRect(86, 86, 300, 300, '#303e56', 2)
      g.strokeRect(638, 86, 300, 300, '#303e56', 2)
      g.strokeRect(86, 638, 300, 300, '#303e56', 2)
      g.strokeRect(638, 638, 300, 300, '#303e56', 2)

      // Center emitter power bus ring
      g.drawCircle(512, 512, 210, '#5a6c87', false, 6)
      g.drawCircle(512, 512, 180, '#46b4e6', false, 4)
      g.drawCircle(512, 512, 152, '#825ef0', false, 4)

      for (let i = 0; i < 16; i++) {
        const p = 136 + i * 50
        g.drawLine(64, p, 290, p, '#8a9cb5', i % 4 === 0 ? 5 : 3)
        g.drawLine(734, p, 960, p, '#8a9cb5', i % 4 === 0 ? 5 : 3)
        g.drawCircle(290, p, 5, '#c4cfdf', true)
        g.drawCircle(734, p, 5, '#c4cfdf', true)
      }
      for (let i = 0; i < 16; i++) {
        const p = 136 + i * 50
        g.drawLine(p, 64, p, 280, '#72829a', 3)
        g.drawLine(p, 744, p, 960, '#72829a', 3)
        g.drawCircle(p, 280, 5, '#b2bed0', true)
        g.drawCircle(p, 744, 5, '#b2bed0', true)
      }
      // Signature diagonal buses
      g.drawLine(140, 140, 370, 370, '#825ef0', 6)
      g.drawLine(884, 140, 654, 370, '#46b4e6', 5)
      g.drawLine(140, 884, 370, 654, '#46b4e6', 5)
      g.drawLine(884, 884, 654, 654, '#825ef0', 6)
    })
  )
}

function buildEarthAtlasTexture(ctx: BuildContext): THREE.Texture {
  const showCountryGrid = Boolean(ctx.params.showCountryGrid)
  const texture = createProceduralTexture(
    ctx.tracker,
    2048,
    1024,
    (pixels, w, h) => {
      const scale = w / 360
      const crossings = Array.from({ length: h }, (): number[] => [])
      const strokes = new Uint8Array(w * h)

      function trace(lines: [number, number][][], coast: boolean) {
        for (const line of lines) {
          for (let i = 1; i < line.length; i++) {
            const [lon, lat] = line[i - 1]
            const [endLon, endLat] = line[i]
            const x = (lon + 180) * scale - 0.5
            const y = (90 - lat) * scale - 0.5
            const dx = (endLon - lon) * scale
            const dy = (lat - endLat) * scale
            if (coast) {
              for (let r = Math.ceil(Math.min(y, y + dy)); r < Math.max(y, y + dy); r++) {
                crossings[r].push(x + (dx * (r - y)) / dy)
              }
              if ((Math.abs(lon) === 180 && lon === endLon) || (lat === -90 && endLat === -90)) {
                continue
              }
            }
            const len2 = dx * dx + dy * dy
            if (!len2) continue
            const right = Math.min(w - 1, Math.max(x, x + dx) + 4)
            const bottom = Math.min(h - 1, Math.max(y, y + dy) + 4)
            for (let r = Math.max(0, Math.ceil(Math.min(y, y + dy) - 4)); r <= bottom; r++) {
              for (let c = Math.max(0, Math.ceil(Math.min(x, x + dx) - 4)); c <= right; c++) {
                const t = THREE.MathUtils.clamp(((c - x) * dx + (r - y) * dy) / len2, 0, 1)
                const d = Math.hypot(c - x - t * dx, r - y - t * dy)
                const coverage = Math.max(
                  0,
                  Math.min(1, (coast ? 1.75 : 1.35) - d),
                  0.26 - d * 0.06
                )
                const index = r * w + c
                strokes[index] = Math.max(strokes[index], Math.round(coverage * (coast ? 255 : 204)))
              }
            }
          }
        }
      }

      trace(landRings, true)
      trace(countryBorders, false)

      function gridDistance(pixel: number, degrees: number) {
        const period = degrees * scale
        return Math.abs(pixel - Math.round(pixel / period) * period)
      }

      for (let y = 0; y < h; y++) {
        const row = crossings[y].sort((a, b) => a - b)
        let edge = 0
        const parallel = gridDistance(y + 0.5, 15)
        const fine = gridDistance(y + 0.5, 3)
        for (let x = 0; x < w; x++) {
          while (edge < row.length && row[edge] <= x) edge++
          const land = edge % 2 === 1
          const major = Math.min(parallel, gridDistance(x + 0.5, 15))
          const minor = land && showCountryGrid ? Math.min(fine, gridDistance(x + 0.5, 3)) : Infinity
          const index = y * w + x
          const line = strokes[index]
          const alpha = Math.max(land ? 54 : 0, line, 154 * (1.42 - major), 118 * (1.24 - minor))
          if (!alpha) continue
          const offset = index * 4
          pixels[offset] = line > 204 ? 148 : 42
          pixels[offset + 1] = line > 204 ? 245 : 208
          pixels[offset + 2] = 255
          pixels[offset + 3] = Math.min(255, alpha)
        }
      }
    },
    THREE.SRGBColorSpace
  )
  texture.wrapT = THREE.ClampToEdgeWrapping
  texture.flipY = false
  return configureCrispTexture(texture)
}

function addDockInternals(
  ctx: BuildContext,
  parent: THREE.Group,
  innerW: number,
  innerD: number,
  floorY: number,
  bayH: number
): void {
  const metalMat = ctx.mat('internal-metal-silver')
  const icMat = ctx.tracker.m(
    new THREE.MeshStandardMaterial({
      name: 'internal-ic-chip',
      color: '#101722',
      metalness: 0.2,
      roughness: 0.44,
    })
  )
  const finMat = ctx.tracker.m(
    new THREE.MeshStandardMaterial({
      name: 'internal-heatsink-fin',
      color: '#8995a5',
      metalness: 0.88,
      roughness: 0.26,
    })
  )

  const pcbTex = buildPcbTraceTexture(ctx.tracker)
  const pcbMat = ctx.tracker.m(
    new THREE.MeshStandardMaterial({
      name: 'internal-pcb-traced',
      map: pcbTex,
      color: '#ffffff',
      metalness: 0.22,
      roughness: 0.42,
    })
  )
  const pcb = new THREE.Mesh(
    ctx.tracker.g(new THREE.BoxGeometry(innerW - 0.014, 0.004, innerD - 0.014)),
    pcbMat
  )
  pcb.position.set(0, floorY + 0.002, 0)
  pcb.receiveShadow = true
  parent.add(pcb)

  // Center brushed-aluminum emitter ring block seated directly below the collar
  const coreH = Math.min(0.011, bayH * 0.78)
  const coreRing = new THREE.Mesh(
    createSegmentedAnnulusGeometry(ctx.tracker, 0.062, 0.036, coreH, 0.0005, 64),
    metalMat
  )
  coreRing.position.set(0, floorY + 0.004 + coreH * 0.5, 0)
  parent.add(coreRing)

  // Two symmetric aluminum heatsink fin banks flanking the emitter core
  const finH = Math.min(0.010, bayH * 0.72)
  const finGeom = ctx.tracker.g(new THREE.BoxGeometry(0.0022, finH, 0.056))
  for (const bankSign of [-1, 1]) {
    for (let i = 0; i < 8; i++) {
      const fin = new THREE.Mesh(finGeom, finMat)
      fin.position.set(bankSign * (0.048 + i * 0.0056), floorY + 0.004 + finH * 0.5, -0.052)
      parent.add(fin)
    }
  }

  // 4 corner IC clusters & metallic capacitors visible straight through frosted acrylic lid
  const icH = Math.min(0.0055, bayH * 0.42)
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx = sx * 0.072
      const cz = sz * 0.066
      const mainIc = new THREE.Mesh(
        ctx.tracker.g(new THREE.BoxGeometry(0.024, icH, 0.022)),
        icMat
      )
      mainIc.position.set(cx, floorY + 0.004 + icH * 0.5, cz)
      parent.add(mainIc)

      const miniCap = new THREE.Mesh(
        ctx.tracker.g(new THREE.BoxGeometry(0.012, icH * 0.85, 0.01)),
        metalMat
      )
      miniCap.position.set(cx - sx * 0.024, floorY + 0.004 + icH * 0.425, cz)
      parent.add(miniCap)
    }
  }

  // Orthogonal brushed silver busbars linking the emitter core to corner regulators
  const barY = floorY + 0.005
  for (const [bx, bz, bw, bd] of [
    [0, -0.088, 0.148, 0.0038],
    [0, 0.088, 0.148, 0.0038],
    [-0.09, 0.022, 0.0038, 0.084],
    [0.09, 0.022, 0.0038, 0.084],
  ]) {
    const bar = new THREE.Mesh(ctx.tracker.g(new THREE.BoxGeometry(bw, 0.0014, bd)), metalMat)
    bar.position.set(bx, barY, bz)
    parent.add(bar)
  }
}

function buildHybridDockBase(ctx: BuildContext): THREE.Group {
  const g = new THREE.Group()
  g.name = 'frosted-base-dock'

  const cornerR = 0.008
  const footH = 0.0036
  const grooveH = 0.0012
  const capTotalH = 0.0146
  const lidThickness = 0.003
  const gasketH = 0.001
  const metalBaseY = footH + grooveH
  const metalBandH = BASE_TOP_Y - capTotalH - gasketH - metalBaseY
  const metalTopY = metalBaseY + metalBandH
  const seamTopY = metalTopY + gasketH
  const capSkirtH = capTotalH - lidThickness
  const wallThick = 0.0036
  const hoodWallThick = 0.0025

  // 1. Undercut foot plinth (minY = 0)
  const foot = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, BASE_W - 0.012, footH, BASE_D - 0.012, cornerR, 1, 10),
    ctx.mat('chassis-gunmetal')
  )
  foot.position.y = footH * 0.5
  foot.castShadow = true
  foot.receiveShadow = true
  g.add(foot)

  // Thin dark horizontal groove
  const groove = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, BASE_W - 0.004, grooveH, BASE_D - 0.004, cornerR, 1, 10),
    ctx.mat('internal-pcb-dark')
  )
  groove.position.y = footH + grooveH * 0.5
  g.add(groove)

  // 2. Exposed satin-gunmetal hollow outer chassis band
  const metalFloorH = 0.004
  const metalFloor = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, BASE_W, metalFloorH, BASE_D, cornerR, 1, 12),
    ctx.mat('chassis-gunmetal')
  )
  metalFloor.position.y = metalBaseY + metalFloorH * 0.5
  metalFloor.castShadow = true
  metalFloor.receiveShadow = true
  g.add(metalFloor)

  const metalWalls = new THREE.Mesh(
    createSharpFrameGeometry(
      ctx.tracker,
      BASE_W,
      BASE_D,
      cornerR,
      BASE_W - wallThick * 2,
      BASE_D - wallThick * 2,
      Math.max(0.002, cornerR - wallThick),
      metalBandH - metalFloorH,
      0.0006
    ),
    ctx.mat('chassis-gunmetal')
  )
  metalWalls.position.y = metalBaseY + metalFloorH + (metalBandH - metalFloorH) * 0.5
  metalWalls.castShadow = true
  metalWalls.receiveShadow = true
  g.add(metalWalls)

  // 4 crisp horizontal vent slots on front-left (+Z) and back (-Z) exposed walls
  const cavityMat = ctx.tracker.m(
    new THREE.MeshStandardMaterial({
      name: 'vent-slot-dark',
      color: '#06080d',
      metalness: 0.06,
      roughness: 0.88,
    })
  )
  const slotGeom = ctx.tracker.g(new THREE.BoxGeometry(0.022, 0.0042, 0.0024))
  const slotY = metalBaseY + metalBandH * 0.55
  const slotPitch = 0.032
  for (const sideZ of [1, -1]) {
    for (let i = 0; i < 4; i++) {
      const slot = new THREE.Mesh(slotGeom, cavityMat)
      slot.position.set(-0.078 + i * slotPitch, slotY, sideZ * (BASE_D * 0.5 + 0.0002))
      g.add(slot)
    }
  }

  // Signature flush violet status pill on front-right (+X) clean gunmetal face
  const pill = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.0028, 0.0062, 0.034, 0.0012, 1, 8),
    ctx.mat('accent-violet')
  )
  pill.position.set(BASE_W * 0.5 + 0.0007, slotY, 0.066)
  g.add(pill)

  // Thin dark gasket seam lip immediately under frosted cap
  const gasket = new THREE.Mesh(
    createSharpFrameGeometry(
      ctx.tracker,
      BASE_W - 0.0006,
      BASE_D - 0.0006,
      cornerR,
      BASE_W - 0.006,
      BASE_D - 0.006,
      Math.max(0.002, cornerR - 0.002),
      gasketH,
      0.0002
    ),
    ctx.mat('internal-pcb-dark')
  )
  gasket.position.y = metalTopY + gasketH * 0.5
  g.add(gasket)

  // 3. Recessed upper internal rim step inside the frosted cap (clear corner pocket depth)
  const stepInset = 0.013
  const innerStepH = capSkirtH * 0.52
  const innerStep = new THREE.Mesh(
    createSharpFrameGeometry(
      ctx.tracker,
      BASE_W - stepInset * 2,
      BASE_D - stepInset * 2,
      0.004,
      BASE_W - stepInset * 2 - 0.006,
      BASE_D - stepInset * 2 - 0.006,
      0.002,
      innerStepH,
      0.0004
    ),
    ctx.mat('chassis-gunmetal')
  )
  innerStep.position.y = seamTopY + innerStepH * 0.5
  g.add(innerStep)

  // 4. Internal PCB & heatsink hardware bay
  addDockInternals(
    ctx,
    g,
    BASE_W - wallThick * 2 - 0.006,
    BASE_D - wallThick * 2 - 0.006,
    metalBaseY + metalFloorH,
    BASE_TOP_Y - lidThickness - (metalBaseY + metalFloorH) - 0.0025
  )

  // 5. Hollow 5-sided Frosted Polycarbonate Cap
  const hoodMat = ctx.mat('platform-frosted-shell')
  const hoodWalls = new THREE.Mesh(
    createSharpFrameGeometry(
      ctx.tracker,
      BASE_W,
      BASE_D,
      cornerR,
      BASE_W - hoodWallThick * 2,
      BASE_D - hoodWallThick * 2,
      Math.max(0.0025, cornerR - hoodWallThick),
      capSkirtH,
      0.0005
    ),
    hoodMat
  )
  hoodWalls.position.y = seamTopY + capSkirtH * 0.5
  hoodWalls.castShadow = true
  hoodWalls.receiveShadow = true
  g.add(hoodWalls)

  const hoodTop = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, BASE_W, lidThickness, BASE_D, cornerR, 2, 12),
    hoodMat
  )
  hoodTop.position.y = BASE_TOP_Y - lidThickness * 0.5
  hoodTop.castShadow = true
  hoodTop.receiveShadow = true
  g.add(hoodTop)

  // 6. True-RGBA transparent deck drafting overlay
  const deckTex = buildGlobeDeckGraphic(ctx.tracker)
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
    ctx.tracker.g(new THREE.PlaneGeometry(BASE_W - 0.012, BASE_D - 0.012)),
    deckMat
  )
  deckPlate.rotation.x = -Math.PI / 2
  deckPlate.position.y = BASE_TOP_Y + 0.0004
  deckPlate.receiveShadow = true
  g.add(deckPlate)

  // 7. 4 corner stainless socket screws + translucent standoff bosses & silver pins
  const screwCapGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0034, 0.0035, 0.002, 16))
  const screwSocketGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0014, 0.0014, 0.0012, 6))
  const bossGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0048, 0.0048, capSkirtH, 20))
  const pinGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0014, 0.0014, capSkirtH, 12))
  const socketMat = ctx.mat('internal-pcb-dark')

  const screwOff = BASE_W * 0.5 - 0.013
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
      cap.position.set(bx, BASE_TOP_Y + 0.001, bz)
      g.add(cap)
      const sock = new THREE.Mesh(screwSocketGeom, socketMat)
      sock.position.set(bx, BASE_TOP_Y + 0.0017, bz)
      g.add(sock)
    }
  }

  return g
}

function buildEmitterPedestal(ctx: BuildContext): THREE.Group {
  const g = new THREE.Group()
  g.name = 'emitter-pedestal'

  // Tapered machined frosted collar cradling the uplink beam (Lathe profile)
  const profile = [
    new THREE.Vector2(0.028, 0),
    new THREE.Vector2(0.058, 0),
    new THREE.Vector2(0.058, 0.003),
    new THREE.Vector2(0.052, 0.009),
    new THREE.Vector2(0.044, 0.0115),
    new THREE.Vector2(0.036, 0.0115),
    new THREE.Vector2(0.033, 0.004),
    new THREE.Vector2(0.028, 0.004),
    new THREE.Vector2(0.028, 0),
  ]
  const collarGeom = ctx.tracker.g(new THREE.LatheGeometry(profile, 72))
  collarGeom.computeVertexNormals()
  const collar = new THREE.Mesh(collarGeom, ctx.mat('bezel-frosted-glass'))
  collar.position.y = BASE_TOP_Y
  collar.castShadow = true
  collar.receiveShadow = true
  g.add(collar)

  // Thin dark recessed aperture ring inside the collar
  const seat = new THREE.Mesh(
    createSegmentedAnnulusGeometry(ctx.tracker, 0.036, 0.024, 0.0038, 0.0003, 72),
    ctx.mat('internal-pcb-dark')
  )
  seat.position.y = BASE_TOP_Y + 0.0022
  g.add(seat)

  // Glowing cyan projector ring around aperture base
  const cyanMat = ctx.mat('rail-led-cyan') as THREE.MeshPhysicalMaterial
  const apertureRing = new THREE.Mesh(
    ctx.tracker.g(new THREE.TorusGeometry(0.0355, 0.0014, 14, 96)),
    cyanMat
  )
  apertureRing.rotation.x = Math.PI / 2
  apertureRing.position.y = BASE_TOP_Y + 0.0052
  g.add(apertureRing)

  // Glowing central cyan core lens disc
  const lensCore = new THREE.Mesh(
    ctx.tracker.g(new THREE.CylinderGeometry(0.022, 0.024, 0.0034, 48)),
    cyanMat
  )
  lensCore.position.y = BASE_TOP_Y + 0.0018
  g.add(lensCore)

  // Brushed metallic outer locating ring seated flush on the frosted deck
  const outerTrim = new THREE.Mesh(
    createSegmentedAnnulusGeometry(ctx.tracker, 0.0605, 0.058, 0.0018, 0.0002, 72),
    ctx.mat('internal-metal-silver')
  )
  outerTrim.position.y = BASE_TOP_Y + 0.0009
  g.add(outerTrim)

  return g
}

function buildHoverUplink(ctx: BuildContext): THREE.Group {
  const g = new THREE.Group()
  g.name = 'hover-uplink'

  const startY = BASE_TOP_Y + 0.003
  const endY = GLOBE_CENTER_Y - CORE_R + 0.002
  const span = endY - startY

  const cyanMat = ctx.mat('rail-led-cyan') as THREE.MeshPhysicalMaterial
  const violetMat = ctx.mat('rail-led-violet') as THREE.MeshPhysicalMaterial

  // Slim laser cyan uplink core anchored straight from emitter center into globe bottom hub
  const beam = new THREE.Mesh(
    ctx.tracker.g(new THREE.CylinderGeometry(0.0016, 0.0024, span, 24)),
    cyanMat
  )
  beam.position.y = startY + span * 0.5
  g.add(beam)

  // Subtle translucent glass glow sheath surrounding the beam
  const sheathMat = ctx.mat('uplink-column-glass') as THREE.MeshPhysicalMaterial
  const sheath = new THREE.Mesh(
    ctx.tracker.g(new THREE.CylinderGeometry(0.0068, 0.011, span, 32, 1, true)),
    sheathMat
  )
  sheath.position.y = startY + span * 0.5
  g.add(sheath)

  // Asymmetric dual hover rings matching Frosted Ref + concept render v2
  const lowerCyanRing = new THREE.Mesh(
    createSegmentedAnnulusGeometry(ctx.tracker, 0.0295, 0.0273, 0.0018, 0.0003, 72),
    cyanMat
  )
  lowerCyanRing.position.y = startY + span * 0.32
  g.add(lowerCyanRing)

  const upperVioletRing = new THREE.Mesh(
    createSegmentedAnnulusGeometry(ctx.tracker, 0.039, 0.0355, 0.0026, 0.0004, 72),
    violetMat
  )
  upperVioletRing.position.y = startY + span * 0.62
  g.add(upperVioletRing)

  return g
}

function buildOrbitalRing(ctx: BuildContext): THREE.Group {
  const g = new THREE.Group()
  g.name = 'orbital-ring'

  // Main frosted polycarbonate orbital halo
  const body = new THREE.Mesh(
    createSegmentedAnnulusGeometry(
      ctx.tracker,
      ORBIT_OUTER_R,
      ORBIT_INNER_R,
      ORBIT_THICKNESS,
      0.0009,
      128
    ),
    ctx.mat('bezel-frosted-glass')
  )
  body.castShadow = false
  body.receiveShadow = false
  g.add(body)

  // Inner brushed aluminum core spine for subtle crisp metallic edge read
  const spine = new THREE.Mesh(
    createSegmentedAnnulusGeometry(
      ctx.tracker,
      ORBIT_OUTER_R - 0.0024,
      ORBIT_INNER_R + 0.0024,
      0.0014,
      0.0002,
      128
    ),
    ctx.mat('internal-metal-silver')
  )
  g.add(spine)

  // Twin luminous edge rails: violet top ridge + subtle cyan inner underside ring
  const violetRail = new THREE.Mesh(
    ctx.tracker.g(new THREE.TorusGeometry((ORBIT_OUTER_R + ORBIT_INNER_R) * 0.5, 0.00072, 14, 128)),
    ctx.mat('rail-led-violet')
  )
  violetRail.rotation.x = Math.PI / 2
  violetRail.position.y = ORBIT_THICKNESS * 0.5 - 0.0002
  g.add(violetRail)

  const cyanRail = new THREE.Mesh(
    ctx.tracker.g(new THREE.TorusGeometry(ORBIT_INNER_R + 0.0005, 0.0005, 12, 128)),
    ctx.mat('rail-led-cyan')
  )
  cyanRail.rotation.x = Math.PI / 2
  cyanRail.position.y = -ORBIT_THICKNESS * 0.5 + 0.0002
  g.add(cyanRail)

  return g
}

export const holographicEarthGlobeFrostedDefinition: ObjectDefinition = {
  id: 'holographic-earth-globe-frosted',
  name: 'Holographic Earth Globe (Frosted Ref)',
  category: 'Hologram',
  defaultDimensionsMm: [326, 320, 326],
  defaultView: {
    azimuthDeg: 43,
    elevationDeg: 29,
    blueprintCode: 'EARTH_FRST_01',
  },
  params: [
    {
      id: 'globeYawDeg',
      label: 'Globe yaw',
      type: 'slider',
      min: -180,
      max: 180,
      step: 1,
      defaultValue: 38,
      unit: 'deg',
    },
    {
      id: 'axialTiltDeg',
      label: 'Axial tilt',
      type: 'slider',
      min: -30,
      max: 30,
      step: 1,
      defaultValue: 0,
      unit: 'deg',
    },
    {
      id: 'glowIntensity',
      label: 'Glow intensity',
      type: 'slider',
      min: 0.4,
      max: 2.0,
      step: 0.05,
      defaultValue: 1.25,
    },
    { id: 'showOrbitalRing', label: 'Orbital ring', type: 'toggle', defaultValue: true },
    { id: 'showGraticuleCage', label: 'Graticule cage', type: 'toggle', defaultValue: true },
    { id: 'showCountryGrid', label: 'Country grid', type: 'toggle', defaultValue: true },
    { id: 'showPolarGlow', label: 'Polar glow', type: 'toggle', defaultValue: true },
  ],
  materialSlots: [
    {
      id: 'platform-frosted-shell',
      label: 'Frosted Polycarbonate Cap',
      preset: 'clear-glass',
      color: '#8f9bad',
      metalness: 0.0,
      roughness: 0.11,
      transmission: 0.88,
      ior: 1.49,
      thickness: 0.0032,
      clearcoat: 0.35,
      clearcoatRoughness: 0.08,
    },
    {
      id: 'bezel-frosted-glass',
      label: 'Frosted Collar & Orbital Ring',
      preset: 'clear-glass',
      color: '#c2ccdc',
      metalness: 0.0,
      roughness: 0.13,
      transmission: 0.85,
      ior: 1.49,
      thickness: 0.012,
      clearcoat: 0.65,
      clearcoatRoughness: 0.05,
    },
    {
      id: 'chassis-gunmetal',
      label: 'Anodized Gunmetal Band',
      preset: 'anodized-aluminum',
      color: '#2d3340',
      metalness: 0.76,
      roughness: 0.28,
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
      label: 'PCB & Gasket Core',
      preset: 'matte-polymer',
      color: '#182030',
      metalness: 0.18,
      roughness: 0.44,
    },
    {
      id: 'accent-violet',
      label: 'Violet Status Pill',
      preset: 'gloss-polymer',
      color: '#7354d7',
      emissive: '#6d39d6',
      emissiveIntensity: 0.24,
      roughness: 0.18,
      clearcoat: 0.58,
    },
    {
      id: 'rail-led-cyan',
      label: 'Cyan Uplink LED',
      preset: 'emissive-led',
      color: '#69dafa',
      emissive: '#38bdf8',
      emissiveIntensity: 0.85,
    },
    {
      id: 'rail-led-violet',
      label: 'Violet Ring LED',
      preset: 'emissive-led',
      color: '#8865ef',
      emissive: '#7c49e0',
      emissiveIntensity: 0.85,
    },
    {
      id: 'uplink-column-glass',
      label: 'Uplink Beam Sheath',
      preset: 'clear-glass',
      color: '#bae6fd',
      metalness: 0.0,
      roughness: 0.24,
      transmission: 0.0,
      opacity: 0.24,
      doubleSided: true,
    },
    {
      id: 'globe-core',
      label: 'Deep Sapphire Core',
      preset: 'clear-glass',
      color: '#041a3d',
      metalness: 0.0,
      roughness: 0.12,
      transmission: 0,
      opacity: 0.82,
      clearcoat: 0.72,
      clearcoatRoughness: 0.08,
      doubleSided: true,
    },
    {
      id: 'globe-atlas',
      label: 'Luminous Earth Atlas',
      preset: 'emissive-display',
      color: '#45dbff',
      emissive: '#6ce8ff',
      roughness: 0.24,
      opacity: 0.998,
      doubleSided: true,
    },
    {
      id: 'globe-cage',
      label: 'Graticule Wire',
      preset: 'emissive-led',
      color: '#34d2ff',
      emissive: '#0ea5e9',
    },
    {
      id: 'globe-glass',
      label: 'Crystal Outer Shell',
      preset: 'clear-glass',
      color: '#9ad8ff',
      metalness: 0,
      roughness: 0.035,
      transmission: 0,
      opacity: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.025,
    },
  ],
  build(ctx) {
    const root = new THREE.Group()
    const parts: PartSpec[] = []
    const glow = Number(ctx.params.glowIntensity)

    const register = (
      id: string,
      label: string,
      object3D: THREE.Object3D,
      technicalRole: PartSpec['technicalRole'],
      explodeOffset: [number, number, number],
      calloutAnchor: [number, number, number],
      guideAnchors: [number, number, number][] = []
    ) => {
      object3D.name = id
      parts.push({
        id,
        label,
        object3D,
        technicalRole,
        explodeOffset,
        explodeSpace: 'world',
        calloutAnchor,
        guideAnchors,
      })
    }

    // 1. Hybrid Frosted Ref Dock Base (y = 0 .. 0.044m)
    const dock = buildHybridDockBase(ctx)
    root.add(dock)
    register(
      'frosted-base-dock',
      'Frosted dock base',
      dock,
      'transparent-shell',
      [0, -0.09, 0],
      [-BASE_W * 0.44, 0.022, BASE_D * 0.44],
      [[0, 0, 0]]
    )

    // 2. Concentric Emitter Pedestal Collar
    const pedestal = buildEmitterPedestal(ctx)
    root.add(pedestal)
    register(
      'emitter-pedestal',
      'Emitter collar',
      pedestal,
      'transparent-shell',
      [0, -0.02, 0],
      [0.055, BASE_TOP_Y + 0.008, 0.02],
      [[0, BASE_TOP_Y, 0]]
    )

    // 3. Asymmetric Cyan/Violet Hover Uplink Beam + Dual Rings
    const uplink = buildHoverUplink(ctx)
    root.add(uplink)
    register(
      'hover-uplink',
      'Hover uplink beam',
      uplink,
      'solid',
      [0, 0.04, 0],
      [0.038, BASE_TOP_Y + 0.032, 0],
      [[0, BASE_TOP_Y + 0.004, 0]]
    )

    // 4. Floating Globe Pivot Group centered at GLOBE_CENTER_Y
    const globePivot = new THREE.Group()
    globePivot.position.set(0, GLOBE_CENTER_Y, 0)
    globePivot.rotation.set(
      0,
      rad(Number(ctx.params.globeYawDeg)),
      rad(Number(ctx.params.axialTiltDeg)),
      'ZYX'
    )
    root.add(globePivot)

    const sphereMesh = (radius: number, slot: string, order: number) => {
      const mat = ctx.mat(slot) as THREE.MeshPhysicalMaterial
      mat.depthWrite = false
      const mesh = new THREE.Mesh(ctx.tracker.g(new THREE.SphereGeometry(radius, 96, 64)), mat)
      mesh.renderOrder = order
      return mesh
    }

    const core = sphereMesh(CORE_R, 'globe-core', 1)
    globePivot.add(core)
    register(
      'deep-core-sphere',
      'Deep sapphire core',
      core,
      'transparent-shell',
      [0, 0.09, 0],
      [-0.088, -0.04, 0.056],
      [[0, 0, 0]]
    )

    const atlas = sphereMesh(ATLAS_R, 'globe-atlas', 2)
    atlas.geometry.rotateY(-Math.PI / 2)
    const uv = atlas.geometry.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
    const atlasTex = buildEarthAtlasTexture(ctx)
    const bindAtlas = () => {
      const mat = atlas.material as THREE.MeshPhysicalMaterial
      if (!mat?.isMeshPhysicalMaterial) return
      const changed = mat.map !== atlasTex || mat.emissiveMap !== atlasTex
      mat.map = atlasTex
      mat.emissiveMap = atlasTex
      mat.emissiveIntensity = glow
      if (changed) mat.needsUpdate = true
    }
    bindAtlas()
    atlas.onBeforeRender = bindAtlas
    globePivot.add(atlas)
    register(
      'globe-holo-surface',
      'Earth atlas',
      atlas,
      'transparent-shell',
      [-0.2, 0.09, 0],
      [-0.06, 0.062, 0.072],
      [[0, 0, 0]]
    )

    if (ctx.params.showGraticuleCage) {
      const cage = new THREE.Group()
      const wireMat = ctx.mat('globe-cage') as THREE.MeshPhysicalMaterial
      wireMat.emissiveIntensity = glow * 0.9
      const meridian = new THREE.Mesh(
        ctx.tracker.g(new THREE.TorusGeometry(CAGE_R, 0.00038, 12, 128)),
        wireMat
      )
      for (let angle = 0; angle < 180; angle += 30) {
        const arc = meridian.clone()
        arc.rotation.y = rad(angle)
        cage.add(arc)
      }
      for (let angle = -60; angle <= 60; angle += 30) {
        const parallelMat = angle === 0 ? ctx.mat('rail-led-violet') : wireMat
        const parallel = new THREE.Mesh(
          ctx.tracker.g(
            new THREE.TorusGeometry(
              CAGE_R * Math.cos(rad(angle)),
              angle === 0 ? 0.0005 : 0.00038,
              12,
              128
            )
          ),
          parallelMat
        )
        parallel.rotation.x = Math.PI / 2
        parallel.position.y = CAGE_R * Math.sin(rad(angle))
        cage.add(parallel)
      }
      globePivot.add(cage)
      register(
        'graticule-cage',
        'Graticule cage',
        cage,
        'wireframe-detail',
        [0, 0.16, 0],
        [CAGE_R, 0, 0],
        [[0, 0, 0]]
      )
    }

    if (ctx.params.showPolarGlow) {
      const hubs = new THREE.Group()
      const cyanLight = ctx.mat('rail-led-cyan') as THREE.MeshPhysicalMaterial
      const violetLight = ctx.mat('rail-led-violet') as THREE.MeshPhysicalMaterial

      const makeHub = () => {
        const h = new THREE.Group()
        h.add(
          new THREE.Mesh(
            ctx.tracker.g(new THREE.CylinderGeometry(0.0045, 0.0045, 0.0012, 48)),
            cyanLight
          )
        )
        const innerHalo = new THREE.Mesh(
          ctx.tracker.g(new THREE.TorusGeometry(0.0085, 0.00055, 12, 64)),
          cyanLight
        )
        innerHalo.rotation.x = Math.PI / 2
        innerHalo.position.y = Math.sqrt(CAGE_R ** 2 - 0.0085 ** 2) - CAGE_R
        h.add(innerHalo)

        const outerHalo = new THREE.Mesh(
          ctx.tracker.g(new THREE.TorusGeometry(0.0155, 0.00065, 12, 64)),
          violetLight
        )
        outerHalo.rotation.x = Math.PI / 2
        outerHalo.position.y = Math.sqrt(CAGE_R ** 2 - 0.0155 ** 2) - CAGE_R
        h.add(outerHalo)
        return h
      }

      const north = makeHub()
      north.position.y = CAGE_R
      const south = makeHub()
      south.position.y = -CAGE_R
      south.rotation.x = Math.PI
      hubs.add(north, south)
      globePivot.add(hubs)
      register(
        'polar-hubs',
        'Polar hubs',
        hubs,
        'solid',
        [0, 0.24, 0],
        [0, CAGE_R, 0],
        [[0, 0, 0]]
      )
    }

    const glass = sphereMesh(GLASS_R, 'globe-glass', 3)
    globePivot.add(glass)
    register(
      'outer-crystal-glass',
      'Crystal shell',
      glass,
      'transparent-shell',
      [0.2, 0.09, 0],
      [0.094, 0.068, 0.02],
      [[0, 0, 0]]
    )

    // 5. Tilted Frosted Polycarbonate Orbital Halo around globe center
    if (ctx.params.showOrbitalRing) {
      const orbitMount = new THREE.Group()
      orbitMount.position.set(0, GLOBE_CENTER_Y, 0)
      // Align yaw to hero Iso camera (43 deg), tilt front edge down (+10 deg) and right edge up (+18 deg)
      orbitMount.rotation.set(rad(10), rad(43), rad(18), 'YXZ')
      const orbit = buildOrbitalRing(ctx)
      orbitMount.add(orbit)
      root.add(orbitMount)
      register(
        'orbital-ring',
        'Orbital halo ring',
        orbit,
        'transparent-shell',
        [0.18, 0.14, 0],
        [ORBIT_OUTER_R * 0.96, 0, 0],
        [[0, 0, 0]]
      )
    }

    return { root, parts, groundingMode: 'auto-y0' }
  },
}
