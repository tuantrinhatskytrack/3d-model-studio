import * as THREE from 'three'
import {
  createRoundedExtrudeBox,
  createRoundedRectShape,
} from '../core/geometry.ts'
import { loadGlbArrayBuffer, parseGlbScene } from '../core/glb-import.ts'
import { createProceduralGraphic, createProceduralTexture } from '../core/materials.ts'
import { buildSkyTrackWingShapes } from './companion-bot.ts'
import type {
  BuildContext,
  ObjectDefinition,
  PartSpec,
  ResourceTracker,
} from '../core/types.ts'

// Compact closed-square isometric S-flow matching the photoreal reference:
// 1. Desktop (01, back-right) -> straight +Z -> Mobile Hub (02, mid-left)
// 2. Mobile Hub (02) -> straight +X -> Drone Launch Pad (03, front-right)
// 3. Drone Launch Pad (03, back -Z edge) -> tight single-elbow loop (-Z -> -X) -> Desktop (01, right +X edge)
const P_DESKTOP = new THREE.Vector3(-0.02, 0, -0.4)
const P_MOBILE = new THREE.Vector3(-0.02, 0, 0.04)
const P_DRONE = new THREE.Vector3(0.42, 0, 0.04)

const DESKTOP_W = 0.31
const DESKTOP_D = 0.24
const DESKTOP_TOP_Y = 0.046

const MOBILE_W = 0.26
const MOBILE_D = 0.26
const MOBILE_BASE_TOP_Y = 0.036

const DRONE_PAD_W = 0.32
const DRONE_PAD_D = 0.32
const DRONE_PAD_TOP_Y = 0.028

const MINI_PRO_SPAN_M = 0.206

const ACCENT_VIOLET = '#7c49e0'
const ACCENT_VIOLET_SOFT = '#a78bfa'
const ACCENT_CYAN = '#38bdf8'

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
  bevel = 0.0008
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
  segments = 64
): THREE.BufferGeometry {
  const shape = new THREE.Shape()
  shape.absarc(0, 0, outerR, 0, Math.PI * 2, false)
  const hole = new THREE.Path()
  hole.absarc(0, 0, innerR, 0, Math.PI * 2, true)
  shape.holes.push(hole)
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
    curveSegments: segments,
  })
  geom.rotateX(-Math.PI / 2)
  geom.translate(0, -height / 2, 0)
  geom.computeVertexNormals()
  return tracker.g(geom)
}

function buildStraightBridgePoints(
  start: THREE.Vector3,
  end: THREE.Vector3,
  steps = 18
): THREE.Vector3[] {
  const pts: THREE.Vector3[] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const eased = t * t * (3 - 2 * t)
    pts.push(
      new THREE.Vector3(
        THREE.MathUtils.lerp(start.x, end.x, t),
        THREE.MathUtils.lerp(start.y, end.y, eased),
        THREE.MathUtils.lerp(start.z, end.z, t)
      )
    )
  }
  return pts
}

function buildChamferedLoopPoints(
  waypoints: THREE.Vector3[],
  cornerChamfer: number,
  cornerSubdivs = 24
): THREE.Vector3[] {
  const startY = waypoints[0].y
  const endY = waypoints[waypoints.length - 1].y
  const raw: THREE.Vector3[] = [new THREE.Vector3(waypoints[0].x, 0, waypoints[0].z)]

  for (let i = 1; i < waypoints.length - 1; i++) {
    const prev = waypoints[i - 1]
    const curr = waypoints[i]
    const next = waypoints[i + 1]
    const v1 = new THREE.Vector3(prev.x - curr.x, 0, prev.z - curr.z)
    const v2 = new THREE.Vector3(next.x - curr.x, 0, next.z - curr.z)
    const l1 = v1.length()
    const l2 = v2.length()
    v1.divideScalar(Math.max(1e-5, l1))
    v2.divideScalar(Math.max(1e-5, l2))
    const cut = Math.min(cornerChamfer, l1 * 0.42, l2 * 0.42)
    const pA = new THREE.Vector3(curr.x + v1.x * cut, 0, curr.z + v1.z * cut)
    const pB = new THREE.Vector3(curr.x + v2.x * cut, 0, curr.z + v2.z * cut)

    const last = raw[raw.length - 1]
    for (let s = 1; s <= 6; s++) raw.push(new THREE.Vector3().lerpVectors(last, pA, s / 6))
    for (let c = 1; c <= cornerSubdivs; c++) {
      const t = c / cornerSubdivs
      const inv = 1 - t
      raw.push(
        new THREE.Vector3(
          inv * inv * pA.x + 2 * inv * t * curr.x + t * t * pB.x,
          0,
          inv * inv * pA.z + 2 * inv * t * curr.z + t * t * pB.z
        )
      )
    }
  }

  const tail = waypoints[waypoints.length - 1]
  const last = raw[raw.length - 1]
  for (let s = 1; s <= 8; s++) {
    raw.push(
      new THREE.Vector3(
        THREE.MathUtils.lerp(last.x, tail.x, s / 8),
        0,
        THREE.MathUtils.lerp(last.z, tail.z, s / 8)
      )
    )
  }

  const cum: number[] = [0]
  for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + raw[i].distanceTo(raw[i - 1]))
  const total = Math.max(1e-5, cum[cum.length - 1])
  for (let i = 0; i < raw.length; i++) {
    const s = cum[i] / total
    raw[i].y = THREE.MathUtils.lerp(startY, endY, s * s * (3 - 2 * s))
  }
  return raw
}

/**
 * Generates an outward-wound ribbon strip offset in each polyline frame's (right, localUp)
 * coordinates so twin aluminum walls, twin LED rails, and reflective grooves stay watertight
 * through bends with zero gaps and ALL top-face normals pointing strictly +Y!
 */
function createRibbonStripFromPoints(
  tracker: ResourceTracker,
  pts: THREE.Vector3[],
  width: number,
  height: number,
  rightOffset = 0,
  upOffset = 0
): THREE.BufferGeometry {
  const halfW = width * 0.5
  const halfH = height * 0.5
  const up = new THREE.Vector3(0, 1, 0)

  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  const cum: number[] = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]))

  const tangents = pts.map((_, i) => {
    const prev = pts[Math.max(0, i - 1)]
    const next = pts[Math.min(pts.length - 1, i + 1)]
    return new THREE.Vector3().subVectors(next, prev).normalize()
  })

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const t = tangents[i]
    const right = new THREE.Vector3().crossVectors(up, t)
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0)
    else right.normalize()
    const localUp = new THREE.Vector3().crossVectors(t, right).normalize()
    const center = p
      .clone()
      .addScaledVector(right, rightOffset)
      .addScaledVector(localUp, upOffset)
    const v = cum[i]

    // Ordered clockwise viewed along +t: BL, TL, TR, BR
    const corners = [
      center.clone().addScaledVector(right, -halfW).addScaledVector(localUp, -halfH),
      center.clone().addScaledVector(right, -halfW).addScaledVector(localUp, halfH),
      center.clone().addScaledVector(right, halfW).addScaledVector(localUp, halfH),
      center.clone().addScaledVector(right, halfW).addScaledVector(localUp, -halfH),
    ]
    for (let c = 0; c < 4; c++) {
      positions.push(corners[c].x, corners[c].y, corners[c].z)
      uvs.push(c / 4, v)
    }
  }

  // Outward CCW winding: side 0 = left (-right), side 1 = top (+localUp), side 2 = right (+right), side 3 = bottom (-localUp)
  const segs = pts.length - 1
  for (let i = 0; i < segs; i++) {
    const base = i * 4
    const next = (i + 1) * 4
    for (let side = 0; side < 4; side++) {
      const sNext = (side + 1) % 4
      indices.push(
        base + side,
        next + sNext,
        base + sNext,
        base + side,
        next + side,
        next + sNext
      )
    }
  }

  // Start cap points -tangent (outward), end cap points +tangent (outward)
  indices.push(0, 1, 2, 0, 2, 3)
  const last = segs * 4
  indices.push(last, last + 2, last + 1, last, last + 3, last + 2)

  const raw = new THREE.BufferGeometry()
  raw.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  raw.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  raw.setIndex(indices)
  const flat = raw.toNonIndexed()
  raw.dispose()
  flat.computeVertexNormals()
  return tracker.g(flat)
}

function createChevronArrowGeometry(
  tracker: ResourceTracker,
  width: number,
  length: number,
  thickness: number
): THREE.BufferGeometry {
  const hw = width * 0.5
  const hl = length * 0.5
  const shape = new THREE.Shape()
  shape.moveTo(0, -hl)
  shape.lineTo(hw, hl * 0.65)
  shape.lineTo(hw * 0.56, hl)
  shape.lineTo(0, hl * 0.16)
  shape.lineTo(-hw * 0.56, hl)
  shape.lineTo(-hw, hl * 0.65)
  shape.closePath()

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelSize: 0.0005,
    bevelThickness: 0.0005,
    bevelSegments: 1,
    curveSegments: 4,
  })
  geom.rotateX(-Math.PI / 2)
  geom.translate(0, -thickness * 0.5, 0)
  geom.computeVertexNormals()
  return tracker.g(geom)
}

function samplePolylineAt(
  pts: THREE.Vector3[],
  frac: number
): { point: THREE.Vector3; tangent: THREE.Vector3; right: THREE.Vector3; trueUp: THREE.Vector3 } {
  const clamped = THREE.MathUtils.clamp(frac, 0.01, 0.99)
  const cum: number[] = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]))
  const target = clamped * cum[cum.length - 1]
  let idx = 0
  while (idx < cum.length - 2 && cum[idx + 1] < target) idx++
  const segLen = Math.max(1e-6, cum[idx + 1] - cum[idx])
  const localT = (target - cum[idx]) / segLen
  const point = new THREE.Vector3().lerpVectors(pts[idx], pts[idx + 1], localT)
  const tangent = new THREE.Vector3().subVectors(pts[idx + 1], pts[idx]).normalize()
  const up = new THREE.Vector3(0, 1, 0)
  const right = new THREE.Vector3().crossVectors(up, tangent)
  if (right.lengthSq() < 1e-6) right.set(1, 0, 0)
  else right.normalize()
  const trueUp = new THREE.Vector3().crossVectors(tangent, right).normalize()
  return { point, tangent, right, trueUp }
}

function addRibbonArrowAt(
  parent: THREE.Group,
  pts: THREE.Vector3[],
  frac: number,
  arrowGeom: THREE.BufferGeometry,
  arrowMat: THREE.Material,
  upOffset: number
): void {
  const { point, tangent, right, trueUp } = samplePolylineAt(pts, frac)
  const arrow = new THREE.Mesh(arrowGeom, arrowMat)
  arrow.position.copy(point).addScaledVector(trueUp, upOffset)
  const basis = new THREE.Matrix4().makeBasis(right, trueUp, tangent)
  arrow.quaternion.setFromRotationMatrix(basis)
  arrow.castShadow = true
  arrow.receiveShadow = true
  parent.add(arrow)
}

function addSupportPier(
  parent: THREE.Group,
  tracker: ResourceTracker,
  x: number,
  z: number,
  topY: number,
  size: number,
  mat: THREE.Material,
  accentMat: THREE.Material
): void {
  const h = Math.max(0.006, topY)
  const pillar = new THREE.Mesh(
    createRoundedExtrudeBox(tracker, size * 1.4, h, size * 1.4, 0.002, 1, 6),
    mat
  )
  pillar.position.set(x, h * 0.5, z)
  pillar.castShadow = true
  pillar.receiveShadow = true
  parent.add(pillar)

  const foot = new THREE.Mesh(
    createRoundedExtrudeBox(tracker, size * 2.2, 0.004, size * 2.2, 0.002, 1, 6),
    accentMat
  )
  foot.position.set(x, 0.002, z)
  foot.receiveShadow = true
  parent.add(foot)
}

/**
 * High-contrast transparent top decal graphic with subtle grid (alpha ~24/255)
 * so the dense internal PCB/heatsink bay stays crisp right through the smoky lid!
 */
function buildTranslucentDeckGraphic(
  tracker: ResourceTracker,
  unitCode: string
): THREE.Texture {
  // True RGBA texture (works identically in browser CanvasTexture AND Node DataTexture!)
  // Leaves ~95% of pixels strictly alpha=0 so the internal PCB/heatsink/IC bay shines right through!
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

        // Subtle drafting grid (~16% alpha)
        for (let i = 0; i <= 16; i++) {
          const p = Math.min(w - 1, i * 64)
          fillRect(p, 0, 1, h, 148, 163, 184, 42)
          fillRect(0, p, w, 1, 148, 163, 184, 42)
        }

        // Crisp hairline borders
        strokeRect(18, 18, 988, 988, 4, 71, 85, 105, 220)
        strokeRect(44, 44, 936, 936, 2, 100, 116, 139, 175)

        // Violet corner L-brackets
        const br = 40
        for (const [cx, cy, dx, dy] of [
          [20, 20, 1, 1],
          [1004, 20, -1, 1],
          [20, 1004, 1, -1],
          [1004, 1004, -1, -1],
        ]) {
          fillRect(dx > 0 ? cx : cx - br, cy, br, 6, 124, 73, 224, 255)
          fillRect(cx, dy > 0 ? cy : cy - br, 6, br, 124, 73, 224, 255)
        }

        // Unit stencil (crisp dark slate 01 / 02)
        const digits: Record<string, string[]> = {
          '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
          '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
          '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
          '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
        }
        const scale = 8
        let cursorX = 66
        const baseY = 886
        for (const ch of unitCode) {
          const rows = digits[ch]
          if (!rows) continue
          rows.forEach((row, ry) => {
            for (let rx = 0; rx < row.length; rx++) {
              if (row[rx] === '1') {
                fillRect(cursorX + rx * scale, baseY + ry * scale, scale, scale, 45, 55, 72, 235)
              }
            }
          })
          cursorX += 6 * scale
        }

        fillRect(880, 64, 18, 18, 124, 73, 224, 255)
      },
      THREE.SRGBColorSpace
    )
  )
}

/**
 * Crisp 2048px PCB trace texture with 45-degree circuit routing & copper/silver pads.
 */
function buildPcbTraceTexture(tracker: ResourceTracker): THREE.Texture {
  return configureCrispTexture(
    createProceduralGraphic(tracker, 1024, 1024, g => {
      g.clear('#202938')
      // Subtle silkscreen bays
      g.strokeRect(48, 48, 928, 928, '#38465e', 3)
      g.strokeRect(92, 92, 340, 420, '#303c52', 2)
      g.strokeRect(540, 92, 380, 380, '#303c52', 2)

      // Brighter high-contrast routed 45-degree circuit traces visible through smoky lid
      for (let i = 0; i < 16; i++) {
        const y = 160 + i * 44
        const bendX = 280 + (i % 5) * 42
        g.drawLine(80, y, bendX, y, '#8fa0b8', i % 4 === 0 ? 5 : 3)
        g.drawLine(bendX, y, bendX + 48, y + (i % 2 === 0 ? 32 : -32), '#8fa0b8', 3)
        g.drawLine(bendX + 48, y + (i % 2 === 0 ? 32 : -32), 920, y + (i % 2 === 0 ? 32 : -32), '#75859d', 3)
        g.drawCircle(bendX, y, 6, '#c4cfdf', true)
      }
      for (let i = 0; i < 16; i++) {
        const x = 140 + i * 48
        g.drawLine(x, 80, x, 300, '#72829a', 3)
        g.drawLine(x, 620, x, 920, '#72829a', 3)
        g.drawCircle(x, 300, 5, '#b2bed0', true)
      }
      // Signature violet/cyan bus strips on board
      g.drawLine(140, 740, 860, 740, '#825ef0', 8)
      g.drawLine(180, 768, 620, 768, '#46b4e6', 5)
    })
  )
}

/**
 * Crisp 2048×2048 Launch Pad helipad decal matching Astra WI-10 specs:
 * bold slate H, violet outer arcs, cyan inner arcs, 72/12 ticks + 4 cardinal dots.
 */
function buildHelipadFrostedTexture(tracker: ResourceTracker): THREE.Texture {
  return configureCrispTexture(
    createProceduralGraphic(tracker, 2048, 2048, g => {
      g.clear('#e4e8ef')
      const cx = 1024
      const cy = 1024

      for (let i = 0; i <= 16; i++) {
        const p = i * 128
        g.drawLine(p, 0, p, 2047, '#d5dce8', 2)
        g.drawLine(0, p, 2047, p, '#d5dce8', 2)
      }
      g.strokeRect(40, 40, 1968, 1968, '#7a879c', 6)
      g.strokeRect(92, 92, 1864, 1864, '#b8c3d4', 4)

      // Outer violet arcs + crisp compass rings
      g.drawCircle(cx, cy, 820, '#7c899e', false, 6)
      g.drawArc(cx, cy, 820, -Math.PI * 0.85, -Math.PI * 0.15, '#7651cf', 10)
      g.drawArc(cx, cy, 820, Math.PI * 0.15, Math.PI * 0.85, '#7651cf', 10)

      g.drawCircle(cx, cy, 752, '#b8c3d4', false, 4)
      g.drawTicks(cx, cy, 688, 748, 72, '#647085', 4)
      g.drawTicks(cx, cy, 652, 748, 12, '#485368', 8)

      // Inner cyan arcs
      g.drawCircle(cx, cy, 620, '#485368', false, 6)
      g.drawArc(cx, cy, 572, -Math.PI * 0.42, Math.PI * 0.42, '#55bfe5', 8)
      g.drawArc(cx, cy, 572, Math.PI * 0.58, Math.PI * 1.42, '#55bfe5', 8)

      // 4 cardinal index dots
      for (const [mx, my] of [
        [cx - 820, cy],
        [cx + 820, cy],
        [cx, cy - 820],
        [cx, cy + 820],
      ]) {
        g.drawCircle(mx, my, 18, '#7651cf', true)
      }

      g.drawLine(104, cy, 396, cy, '#7c899e', 4)
      g.drawLine(1652, cy, 1944, cy, '#7c899e', 4)
      g.drawLine(cx, 104, cx, 396, '#7c899e', 4)
      g.drawLine(cx, 1652, cx, 1944, '#7c899e', 4)

      // Clean center crosshair clearance for the embossed SkyTrack logo emblem (replaces hollow H)
      g.drawCircle(cx, cy, 380, '#cbd5e1', false, 4)
      g.drawCircle(cx, cy, 18, '#7651cf', false, 6)

      // Unoccluded markings (crisp subtle 03 tucked neatly at far corner, PAD//H front-left)
      g.drawMonoText('03', 1650, 148, '#475569', 10)
      g.drawMonoText('PAD//H', 1412, 1832, '#7651cf', 8)
      for (let s = 0; s < 10; s++) {
        g.drawLine(264 + s * 32, 1892, 288 + s * 32, 1832, '#647085', 6)
      }
      g.strokeRect(1504, 142, 108, 42, '#94a3b8', 3)
      g.drawLine(1532, 142, 1532, 184, '#94a3b8', 3)
    })
  )
}

function buildTacticalMissionHudTexture(tracker: ResourceTracker): THREE.Texture {
  return configureCrispTexture(
    createProceduralGraphic(tracker, 1024, 576, g => {
      g.clear('#0c1020')
      g.strokeRect(8, 8, 1008, 560, '#2a3758', 3)

      const br = 36
      for (const [cx, cy, dx, dy] of [
        [10, 10, 1, 1],
        [1014, 10, -1, 1],
        [10, 566, 1, -1],
        [1014, 566, -1, -1],
      ]) {
        g.drawLine(cx, cy, cx + dx * br, cy, ACCENT_VIOLET_SOFT, 5)
        g.drawLine(cx, cy, cx, cy + dy * br, ACCENT_VIOLET_SOFT, 5)
      }

      g.fillRect(14, 14, 996, 60, '#131a2e')
      for (let i = 0; i <= 48; i++) {
        const tx = 240 + i * 11
        const major = i % 6 === 0
        g.drawLine(tx, major ? 24 : 38, tx, 56, major ? ACCENT_CYAN : '#384c73', major ? 2 : 1)
      }
      g.fillRect(24, 24, 196, 38, ACCENT_VIOLET)
      g.drawMonoText('ST // 01', 44, 31, '#ffffff', 3)
      g.strokeRect(808, 24, 184, 38, ACCENT_CYAN, 2)
      g.drawCircle(832, 43, 7, ACCENT_CYAN, true)
      g.drawMonoText('LOCKED', 854, 31, '#e0f2fe', 3)

      g.fillRect(14, 80, 72, 440, '#10172a')
      for (let i = 0; i <= 20; i++) {
        const ty = 96 + i * 20
        const major = i % 4 === 0
        g.drawLine(major ? 28 : 50, ty, 74, ty, major ? ACCENT_VIOLET_SOFT : '#304166', major ? 3 : 1)
      }

      const mx = 94
      const my = 80
      const mw = 656
      const mh = 440
      g.fillRect(mx, my, mw, mh, '#0f1629')
      g.strokeRect(mx, my, mw, mh, '#28385c', 2)
      for (let x = mx + 44; x < mx + mw; x += 54) g.drawLine(x, my, x, my + mh, '#1a2540', 1)
      for (let y = my + 44; y < my + mh; y += 54) g.drawLine(mx, y, mx + mw, y, '#1a2540', 1)

      const rcx = mx + 328
      const rcy = my + 224
      g.drawCircle(rcx, rcy, 178, '#23365a', false, 2)
      g.drawArc(rcx, rcy, 178, -Math.PI * 0.88, -Math.PI * 0.35, ACCENT_CYAN, 4)
      g.drawArc(rcx, rcy, 178, Math.PI * 0.14, Math.PI * 0.62, ACCENT_CYAN, 4)
      g.drawArc(rcx, rcy, 128, -Math.PI * 0.2, Math.PI * 0.55, ACCENT_VIOLET_SOFT, 5)
      g.drawTicks(rcx, rcy, 182, 198, 48, '#3b5380', 2)

      const wp: Array<[number, number]> = [
        [mx + 124, my + 328],
        [mx + 220, my + 150],
        [mx + 414, my + 116],
        [mx + 532, my + 244],
        [mx + 432, my + 360],
      ]
      g.drawLine(wp[4][0], wp[4][1], wp[0][0], wp[0][1], ACCENT_CYAN, 4)
      for (let i = 0; i < wp.length - 1; i++) {
        g.drawLine(wp[i][0], wp[i][1], wp[i + 1][0], wp[i + 1][1], ACCENT_VIOLET_SOFT, 6)
      }
      for (let i = 0; i < wp.length; i++) {
        g.drawCircle(wp[i][0], wp[i][1], 13, i === 2 ? ACCENT_CYAN : ACCENT_VIOLET_SOFT, true)
        g.drawCircle(wp[i][0], wp[i][1], 5, '#0c1020', true)
      }

      const rx = 762
      const rw = 248
      g.fillRect(rx, 80, rw, 440, '#10172a')
      g.strokeRect(rx, 80, rw, 440, '#2a3c63', 2)
      g.drawCircle(rx + 124, 174, 62, '#2a3f68', false, 2)
      g.drawArc(rx + 124, 174, 62, -Math.PI * 0.78, Math.PI * 0.28, ACCENT_CYAN, 5)
      g.drawArc(rx + 124, 174, 44, Math.PI * 0.08, Math.PI * 1.12, ACCENT_VIOLET_SOFT, 5)
      g.drawLine(rx + 80, 174, rx + 168, 174, '#f1f5f9', 2)

      ;[40, 62, 48, 82, 58, 92, 74, 52, 78, 44].forEach((bh, i) => {
        g.fillRect(rx + 24 + i * 20, 386 - bh, 12, bh, i >= 6 ? ACCENT_VIOLET_SOFT : ACCENT_CYAN)
      })
      g.fillRect(rx + 20, 440, rw - 40, 56, ACCENT_VIOLET)
      g.drawMonoText('DEPLOY', rx + 68, 455, '#ffffff', 3)

      g.fillRect(14, 528, 996, 34, '#131a2e')
      for (let b = 0; b < 32; b++) g.fillRect(28 + b * 10, 538, b % 3 === 0 ? 5 : 2, 14, ACCENT_CYAN)
      g.fillRect(850, 537, 142, 16, ACCENT_VIOLET)
    })
  )
}

function buildTacticalMobileHudTexture(tracker: ResourceTracker): THREE.Texture {
  return configureCrispTexture(
    createProceduralGraphic(tracker, 512, 1024, g => {
      g.clear('#0c1020')
      g.strokeRect(10, 10, 492, 1004, '#2a3c63', 3)
      g.fillRect(176, 32, 160, 24, '#050812')
      g.fillRect(36, 86, 212, 48, ACCENT_VIOLET)
      g.drawMonoText('LNK//02', 64, 98, '#ffffff', 3)
      g.drawCircle(444, 110, 14, ACCENT_CYAN, true)

      const cx = 256
      const cy = 416
      g.drawCircle(cx, cy, 188, '#23365a', false, 3)
      g.drawTicks(cx, cy, 168, 192, 36, '#3f5d8f', 2)
      g.drawArc(cx, cy, 158, -Math.PI * 0.85, -Math.PI * 0.15, ACCENT_CYAN, 7)
      g.drawArc(cx, cy, 122, -Math.PI * 0.15, Math.PI * 0.92, ACCENT_VIOLET_SOFT, 7)

      g.drawLine(cx - 56, cy - 56, cx + 56, cy + 56, '#f1f5f9', 6)
      g.drawLine(cx + 56, cy - 56, cx - 56, cy + 56, '#f1f5f9', 6)
      g.fillRect(cx - 28, cy - 36, 56, 72, ACCENT_VIOLET)
      g.drawCircle(cx - 56, cy - 56, 26, ACCENT_CYAN, false, 5)
      g.drawCircle(cx + 56, cy - 56, 26, ACCENT_CYAN, false, 5)
      g.drawCircle(cx - 56, cy + 56, 26, ACCENT_CYAN, false, 5)
      g.drawCircle(cx + 56, cy + 56, 26, ACCENT_CYAN, false, 5)

      g.fillRect(36, 654, 440, 146, '#12192e')
      g.drawMonoText('SYNC 84%', 62, 682, '#f1f5f9', 4)
      for (let i = 0; i < 16; i++) {
        g.fillRect(62 + i * 24, 738, 16, 36, i < 13 ? ACCENT_VIOLET_SOFT : '#1e2c48')
      }
      g.fillRect(36, 870, 440, 108, ACCENT_VIOLET)
      g.drawMonoText('LAUNCH', 138, 906, '#ffffff', 5)
    })
  )
}

function buildTacticalChipTexture(tracker: ResourceTracker, violetMode: boolean): THREE.Texture {
  return configureCrispTexture(
    createProceduralGraphic(tracker, 256, 320, g => {
      g.clear('#0c1020')
      const col = violetMode ? ACCENT_VIOLET_SOFT : ACCENT_CYAN
      g.strokeRect(6, 6, 244, 308, col, 4)
      g.fillRect(6, 6, 244, 44, col)
      g.drawMonoText(violetMode ? 'VEC' : 'RF', 26, 17, '#0c1020', 3)
      if (violetMode) {
        g.drawCircle(128, 180, 76, '#26395c', false, 3)
        g.drawLine(48, 248, 112, 136, ACCENT_VIOLET_SOFT, 6)
        g.drawLine(112, 136, 188, 184, ACCENT_CYAN, 6)
        g.drawLine(188, 184, 208, 96, ACCENT_CYAN, 6)
        g.drawCircle(112, 136, 12, ACCENT_VIOLET, true)
        g.drawCircle(188, 184, 12, ACCENT_CYAN, true)
      } else {
        ;[64, 132, 96, 172, 120, 148].forEach((h, i) => {
          g.fillRect(32 + i * 32, 276 - h, 20, h, i === 3 ? ACCENT_VIOLET_SOFT : ACCENT_CYAN)
        })
      }
      g.drawLine(24, 290, 232, 290, col, 3)
    })
  )
}

function bindScreenTexture(
  ctx: BuildContext,
  slotId: string,
  tex: THREE.Texture,
  emissiveIntensity: number,
  uniqueMatName: string
): THREE.MeshPhysicalMaterial {
  const base = ctx.mat(slotId) as THREE.MeshPhysicalMaterial
  const mat = base.clone()
  mat.name = uniqueMatName
  mat.color.set('#ffffff')
  mat.map = tex
  mat.emissive.set('#ffffff')
  mat.emissiveMap = tex
  mat.emissiveIntensity = emissiveIntensity
  mat.roughness = 0.22
  mat.metalness = 0.04
  mat.needsUpdate = true
  return ctx.tracker.m(mat)
}

/**
 * Dense internal hardware bay (WI-07) recessed inside the hollow platform cavity
 * underneath the thin smoky polycarbonate lid!
 */
function addInternalHardwareBay(
  ctx: BuildContext,
  parent: THREE.Group,
  width: number,
  depth: number,
  floorY: number,
  bayH: number,
  denseCpuLayout: boolean
): void {
  const pcbMat = ctx.mat('internal-pcb-dark')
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

  if (denseCpuLayout) {
    const pcbTex = buildPcbTraceTexture(ctx.tracker)
    const tracedPcbMat = ctx.tracker.m(
      new THREE.MeshStandardMaterial({
        name: 'internal-pcb-traced',
        map: pcbTex,
        color: '#ffffff',
        metalness: 0.2,
        roughness: 0.42,
      })
    )
    const pcb = new THREE.Mesh(
      ctx.tracker.g(new THREE.BoxGeometry(width - 0.036, 0.004, depth - 0.036)),
      tracedPcbMat
    )
    pcb.position.set(0, floorY + 0.002, 0)
    pcb.receiveShadow = true
    parent.add(pcb)

    // 14 aluminum heatsink fins (2.2mm wide, 5.5mm pitch, 11mm tall, 62mm long)
    const finGeom = ctx.tracker.g(new THREE.BoxGeometry(0.0022, Math.min(0.011, bayH * 0.82), 0.062))
    const finH = Math.min(0.011, bayH * 0.82)
    for (let i = 0; i < 14; i++) {
      const fin = new THREE.Mesh(finGeom, finMat)
      fin.position.set(-0.11 + i * 0.0055, floorY + 0.004 + finH * 0.5, -0.044)
      parent.add(fin)
    }

    // Main brushed aluminum CPU block
    const cpuH = Math.min(0.0095, bayH * 0.72)
    const cpu = new THREE.Mesh(
      ctx.tracker.g(new THREE.BoxGeometry(0.066, cpuH, 0.058)),
      metalMat
    )
    cpu.position.set(0.062, floorY + 0.004 + cpuH * 0.5, -0.034)
    parent.add(cpu)

    // 3 clusters × 4 secondary IC chips positioned around monitor stand & right of keyboard
    const icClusters: Array<[number, number]> = [
      [-0.088, 0.036],
      [0.014, 0.018],
      [0.088, 0.052],
    ]
    icClusters.forEach(([cx, cz], ci) => {
      for (let k = 0; k < 4; k++) {
        const iw = 0.009 + ((ci + k) % 3) * 0.003
        const id = 0.007 + ((ci * 2 + k) % 3) * 0.0022
        const ih = Math.min(0.0048, bayH * 0.36)
        const ox = (k % 2 === 0 ? -1 : 1) * 0.011
        const oz = (k < 2 ? -1 : 1) * 0.011
        const ic = new THREE.Mesh(ctx.tracker.g(new THREE.BoxGeometry(iw, ih, id)), icMat)
        ic.position.set(cx + ox, floorY + 0.004 + ih * 0.5, cz + oz)
        parent.add(ic)
      }
    })

    // 3 brushed aluminum busbars (3-5mm wide, 1.2mm tall)
    for (const [bx, bz, bw, bd] of [
      [-0.004, -0.078, 0.148, 0.0036],
      [0.058, 0.016, 0.092, 0.0044],
      [-0.04, 0.072, 0.132, 0.0032],
    ]) {
      const bar = new THREE.Mesh(ctx.tracker.g(new THREE.BoxGeometry(bw, 0.0014, bd)), metalMat)
      bar.position.set(bx, floorY + 0.0047, bz)
      parent.add(bar)
    }
  } else {
    const pcb = new THREE.Mesh(
      ctx.tracker.g(new THREE.BoxGeometry(width - 0.036, 0.004, depth - 0.036)),
      pcbMat
    )
    pcb.position.set(0, floorY + 0.002, 0)
    pcb.receiveShadow = true
    parent.add(pcb)

    // Clean structural cross-ribs & corner blocks under Mobile / Pad smoky lids
    const railH = Math.min(0.006, bayH * 0.55)
    const railX = new THREE.Mesh(
      ctx.tracker.g(new THREE.BoxGeometry(width - 0.056, railH, 0.014)),
      finMat
    )
    railX.position.set(0, floorY + 0.004 + railH * 0.5, 0)
    parent.add(railX)

    const railZ = new THREE.Mesh(
      ctx.tracker.g(new THREE.BoxGeometry(0.014, railH, depth - 0.056)),
      finMat
    )
    railZ.position.set(0, floorY + 0.004 + railH * 0.5, 0)
    parent.add(railZ)

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const block = new THREE.Mesh(
          ctx.tracker.g(new THREE.BoxGeometry(0.028, railH * 0.9, 0.028)),
          metalMat
        )
        block.position.set(sx * (width * 0.5 - 0.054), floorY + 0.004 + railH * 0.45, sz * (depth * 0.5 - 0.054))
        parent.add(block)
      }
    }
  }
}

/**
 * Adds two banks of 10 angled (15 deg) deep vertical side cooling vents on Desktop X walls,
 * leaving a >=48mm center gap for the returning loop conduit!
 */
/**
 * Adds crisp exposed cooling details directly on the outer satin-gunmetal chassis band:
 * - On Desktop 01 (`denseBanks=true`): 2×10 angled (15 deg) vertical louvers on ±X walls
 *   (leaving center gap clear for return loop conduit) AND 4 deep horizontal slots on ±Z walls!
 * - On Mobile 02 & Drone Pad 03 (`denseBanks=false`): 4 deep dark horizontal rectangular slots
 *   on ±Z and ±X outer walls with crisp sharp contrast (never hidden behind frosted glass!).
 */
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

  // Deep horizontal rectangular slots (used on Z faces of all 3 platforms, and X faces of mobile only)
  const slotLen = 0.0155
  const slotH = Math.min(0.006, bandH * 0.36)
  const slotCenterY = baseY + bandH * 0.56
  const pitch = 0.021
  const cavityGeomZ = ctx.tracker.g(new THREE.BoxGeometry(slotLen, slotH, 0.0022))
  const cavityGeomX = ctx.tracker.g(new THREE.BoxGeometry(0.0022, slotH, slotLen))

  const addZBank = (sideZ: number, xs: number[]) => {
    for (const vx of xs) {
      const cav = new THREE.Mesh(cavityGeomZ, cavityMat)
      cav.position.set(vx, slotCenterY, sideZ * (outerD * 0.5 + 0.0002))
      parent.add(cav)
    }
  }
  const addXBank = (sideX: number, zs: number[]) => {
    for (const vz of zs) {
      const cav = new THREE.Mesh(cavityGeomX, cavityMat)
      cav.position.set(sideX * (outerW * 0.5 + 0.0002), slotCenterY, vz)
      parent.add(cav)
    }
  }

  if (mode === 'desktop') {
    // Desktop 01: 4 crisp horizontal slots on front/back left bank
    const xs = [-0.118, -0.118 + pitch, -0.118 + pitch * 2, -0.118 + pitch * 3]
    addZBank(1, xs)
    addZBank(-1, xs)

    // Desktop 01: 2 banks × 10 angled (15 deg) dark vertical cooling louvers on ±X outer walls!
    const louverH = Math.min(0.014, bandH * 0.62)
    const louverGeom = ctx.tracker.g(new THREE.BoxGeometry(0.0022, louverH, 0.0022))
    const louverPitch = 0.0056
    for (const sideX of [-1, 1]) {
      for (const startZ of [-0.094, 0.044]) {
        for (let i = 0; i < 10; i++) {
          const slat = new THREE.Mesh(louverGeom, cavityMat)
          slat.position.set(
            sideX * (outerW * 0.5 + 0.0002),
            baseY + bandH * 0.54,
            startZ + i * louverPitch
          )
          slat.rotation.x = THREE.MathUtils.degToRad(16)
          parent.add(slat)
        }
      }
    }
  } else if (mode === 'mobile') {
    // Mobile 02: crisp 4-slot horizontal vents on ±Z and ±X outer exposed gunmetal band
    const xs = [-outerW * 0.34, -outerW * 0.34 + pitch, -outerW * 0.34 + pitch * 2, -outerW * 0.34 + pitch * 3]
    addZBank(1, xs)
    addZBank(-1, xs)
    const zs = [-outerD * 0.3, -outerD * 0.3 + pitch, outerD * 0.3 - pitch, outerD * 0.3]
    addXBank(-1, zs)
    addXBank(1, zs)
  } else {
    // Drone Pad 03: match ref — ONLY 4 crisp horizontal slots on front-left (+Z) and back (-Z), ±X clean!
    const xs = [-outerW * 0.37, -outerW * 0.37 + pitch, -outerW * 0.37 + pitch * 2, -outerW * 0.37 + pitch * 3]
    addZBank(1, xs)
    addZBank(-1, xs)
  }
}

/**
 * Builds the exact ref-matched hybrid platform architecture:
 * - Lower tier (EXPOSED full-width satin-gunmetal chassis band with undercut foot + dark horizontal groove):
 *   carries 100% crisp unoccluded angled louvers (01), 4 deep horizontal slots (01/02/03), and violet/cyan badges!
 * - Upper tier (HOLLOW 5-sided Frosted Polycarbonate Cap sitting cleanly on top with dark gasket seam):
 *   shows crisp clear vertical bevel corners, corner standoff screws with pins, recessed inner PCB bay rim,
 *   and transparent top visibility right into the heatsink/IC hardware!
 */
function buildFrostedRefPlatform(
  ctx: BuildContext,
  name: string,
  width: number,
  depth: number,
  topY: number,
  lidThickness: number,
  unitCode: string,
  accentSlot: 'accent-violet' | 'accent-cyan',
  denseInternals: boolean,
  helipadTex?: THREE.Texture
): THREE.Group {
  const g = new THREE.Group()
  g.name = name

  const cornerR = 0.0045
  const footH = helipadTex ? 0.0028 : denseInternals ? 0.0038 : 0.0032
  const grooveH = helipadTex ? 0.001 : denseInternals ? 0.0014 : 0.0012
  const capTotalH = helipadTex ? 0.0064 : denseInternals ? 0.0145 : 0.012
  const gasketH = helipadTex ? 0.0008 : 0.0012
  const metalBaseY = footH + grooveH
  const metalBandH = Math.max(0.01, topY - capTotalH - gasketH - metalBaseY)
  const metalTopY = metalBaseY + metalBandH
  const seamTopY = metalTopY + gasketH
  const capSkirtH = Math.max(0.0024, capTotalH - lidThickness)

  const wallThick = 0.0036
  const hoodWallThick = helipadTex ? 0.0022 : 0.0025

  // 1. Stepped undercut lower foot plinth (minY = 0)
  const foot = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, width - 0.01, footH, depth - 0.01, cornerR, 1, 8),
    ctx.mat('chassis-gunmetal')
  )
  foot.position.y = footH * 0.5
  foot.castShadow = true
  foot.receiveShadow = true
  g.add(foot)

  // Thin recessed dark horizontal groove separating bottom lip from main gunmetal band
  const groove = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, width - 0.0035, grooveH, depth - 0.0035, cornerR, 1, 8),
    ctx.mat('internal-pcb-dark')
  )
  groove.position.y = footH + grooveH * 0.5
  g.add(groove)

  // 2. EXPOSED full-width outer satin-gunmetal chassis floor + hollow perimeter walls
  const metalFloorH = 0.004
  const metalFloor = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, width, metalFloorH, depth, cornerR, 1, 10),
    ctx.mat('chassis-gunmetal')
  )
  metalFloor.position.y = metalBaseY + metalFloorH * 0.5
  metalFloor.castShadow = true
  metalFloor.receiveShadow = true
  g.add(metalFloor)

  const metalWalls = new THREE.Mesh(
    createSharpFrameGeometry(
      ctx.tracker,
      width,
      depth,
      cornerR,
      width - wallThick * 2,
      depth - wallThick * 2,
      Math.max(0.0018, cornerR - wallThick),
      metalBandH - metalFloorH,
      0.0005
    ),
    ctx.mat('chassis-gunmetal')
  )
  metalWalls.position.y = metalBaseY + metalFloorH + (metalBandH - metalFloorH) * 0.5
  metalWalls.castShadow = true
  metalWalls.receiveShadow = true
  g.add(metalWalls)

  // Crisp unoccluded cooling louvers / horizontal vent slots directly on the exposed metal wall!
  addMachinedSideVents(
    ctx,
    g,
    width,
    depth,
    metalBaseY,
    metalBandH,
    helipadTex ? 'pad' : denseInternals ? 'desktop' : 'mobile'
  )

  // Front accent status pill seated cleanly flush on exposed metal wall!
  const pill = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.044, 0.006, 0.0028, 0.001, 1, 6),
    ctx.mat(accentSlot)
  )
  pill.position.set(width * 0.22, metalBaseY + metalBandH * 0.54, depth * 0.5 + 0.0007)
  g.add(pill)

  // Thin dark gasket seam lip immediately beneath the frosted polycarbonate cap
  const gasket = new THREE.Mesh(
    createSharpFrameGeometry(
      ctx.tracker,
      width - 0.0006,
      depth - 0.0006,
      cornerR,
      width - 0.006,
      depth - 0.006,
      Math.max(0.0015, cornerR - 0.002),
      gasketH,
      0.0002
    ),
    ctx.mat('internal-pcb-dark')
  )
  gasket.position.y = metalTopY + gasketH * 0.5
  g.add(gasket)

  // 3. Recessed upper internal rim step inside the frosted cap (creates crisp clear corner pocket!)
  if (!helipadTex) {
    const stepInset = denseInternals ? 0.015 : 0.012
    const innerStepH = Math.max(0.004, capSkirtH * 0.52)
    const innerStep = new THREE.Mesh(
      createSharpFrameGeometry(
        ctx.tracker,
        width - stepInset * 2,
        depth - stepInset * 2,
        0.003,
        width - stepInset * 2 - 0.006,
        depth - stepInset * 2 - 0.006,
        0.0015,
        innerStepH,
        0.0004
      ),
      ctx.mat('chassis-gunmetal')
    )
    innerStep.position.y = seamTopY + innerStepH * 0.5
    g.add(innerStep)
  }

  // 4. Dense internal hardware bay sitting cleanly inside the real cavity
  addInternalHardwareBay(
    ctx,
    g,
    width - wallThick * 2 - 0.006,
    depth - wallThick * 2 - 0.006,
    metalBaseY + metalFloorH,
    Math.max(0.008, topY - lidThickness - (metalBaseY + metalFloorH) - 0.0025),
    denseInternals
  )

  // 5. Hollow 5-sided Frosted Polycarbonate Cap sitting cleanly on top of the exposed metal band
  //    (ALL 3 platforms use translucent frosted acrylic rim so Drone Pad 03 corners refract cleanly like ref!)
  const hoodMat = ctx.mat('platform-frosted-shell')
  const hoodWalls = new THREE.Mesh(
    createSharpFrameGeometry(
      ctx.tracker,
      width,
      depth,
      cornerR,
      width - hoodWallThick * 2,
      depth - hoodWallThick * 2,
      Math.max(0.002, cornerR - hoodWallThick),
      capSkirtH,
      0.0004
    ),
    hoodMat
  )
  hoodWalls.position.y = seamTopY + capSkirtH * 0.5
  hoodWalls.castShadow = true
  hoodWalls.receiveShadow = true
  g.add(hoodWalls)

  const hoodTop = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, width, lidThickness, depth, cornerR, 2, 12),
    hoodMat
  )
  hoodTop.position.y = topY - lidThickness * 0.5
  hoodTop.castShadow = true
  hoodTop.receiveShadow = true
  g.add(hoodTop)

  // 6. Crisp machined top graphic overlay (helipad inset slightly so frosted acrylic border & screws show around edge!)
  const deckTex = helipadTex ?? buildTranslucentDeckGraphic(ctx.tracker, unitCode)
  const deckMat = ctx.tracker.m(
    new THREE.MeshPhysicalMaterial({
      name: helipadTex ? 'helipad-decal-plate' : 'deck-decal-plate',
      map: deckTex,
      color: '#ffffff',
      roughness: helipadTex ? 0.36 : 0.32,
      metalness: 0.02,
      clearcoat: helipadTex ? 0.22 : 0.25,
      clearcoatRoughness: 0.14,
      transparent: true,
      opacity: helipadTex ? 0.92 : 0.92,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  )
  const deckInset = helipadTex ? 0.022 : 0.012
  const deckPlate = new THREE.Mesh(
    ctx.tracker.g(new THREE.PlaneGeometry(width - deckInset, depth - deckInset)),
    deckMat
  )
  deckPlate.rotation.x = -Math.PI / 2
  deckPlate.position.y = topY + 0.0004
  deckPlate.receiveShadow = true
  g.add(deckPlate)

  // 4 stainless corner socket screws seated on top of cap + translucent standoff pins inside clear overhang corners
  const screwCapGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.003, 0.0031, 0.0018, 12))
  const screwSocketGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0013, 0.0013, 0.001, 6))
  const bossGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.004, 0.004, capSkirtH, 16))
  const pinGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0012, 0.0012, capSkirtH, 12))
  const socketMat = ctx.mat('internal-pcb-dark')

  const screwOffX = width * 0.5 - 0.01
  const screwOffZ = depth * 0.5 - 0.01
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const bx = sx * screwOffX
      const bz = sz * screwOffZ
      if (!helipadTex) {
        const boss = new THREE.Mesh(bossGeom, ctx.mat('platform-frosted-shell'))
        boss.position.set(bx, seamTopY + capSkirtH * 0.5, bz)
        g.add(boss)
        const pin = new THREE.Mesh(pinGeom, ctx.mat('internal-metal-silver'))
        pin.position.set(bx, seamTopY + capSkirtH * 0.5, bz)
        g.add(pin)
      }
      const cap = new THREE.Mesh(screwCapGeom, ctx.mat('internal-metal-silver'))
      cap.position.set(bx, topY + 0.0009, bz)
      g.add(cap)
      const sock = new THREE.Mesh(screwSocketGeom, socketMat)
      sock.position.set(bx, topY + 0.0015, bz)
      g.add(sock)
    }
  }

  return g
}

/**
 * Low-profile anodized mechanical keyboard (5.5mm dark tray + silver base plate + dark charcoal keys)
 * and frosted translucent mouse with center seam & violet wheel (WI-08)!
 */
function buildSculptedKeyboardAndMouse(ctx: BuildContext, deckTopY: number): THREE.Group {
  const g = new THREE.Group()
  g.name = 'desktop_peripherals'

  const kbW = 0.118
  const kbD = 0.044
  const kbPlateH = 0.001
  const kbTrayH = 0.0055
  const kbX = -0.022
  const kbZ = 0.058

  // Thin silver base rim
  const silverBase = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, kbW + 0.003, kbPlateH, kbD + 0.003, 0.003, 1, 6),
    ctx.mat('internal-metal-silver')
  )
  silverBase.position.set(kbX, deckTopY + kbPlateH * 0.5, kbZ)
  silverBase.receiveShadow = true
  g.add(silverBase)

  // Slim dark chassis tray
  const kbBase = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, kbW, kbTrayH, kbD, 0.0025, 1, 6),
    ctx.mat('keycap-dark')
  )
  kbBase.position.set(kbX, deckTopY + kbPlateH + kbTrayH * 0.5, kbZ)
  kbBase.castShadow = true
  kbBase.receiveShadow = true
  g.add(kbBase)

  // 5 rows × 13 sculpted dark-charcoal keycaps (no glowing keys!)
  const keyGeom = createRoundedExtrudeBox(ctx.tracker, 0.0066, 0.0038, 0.006, 0.0007, 1, 4)
  const keyY = deckTopY + kbPlateH + kbTrayH + 0.0014
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 13; c++) {
      if (r === 4 && c >= 4 && c <= 8) continue
      const kx = kbX - kbW * 0.5 + 0.0085 + c * 0.0084
      const kz = kbZ - kbD * 0.5 + 0.0062 + r * 0.0079
      const cap = new THREE.Mesh(keyGeom, ctx.mat('keycap-light'))
      cap.position.set(kx, keyY, kz)
      cap.castShadow = true
      g.add(cap)
    }
  }
  const spacebar = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.041, 0.0038, 0.006, 0.0007, 1, 4),
    ctx.mat('keycap-light')
  )
  spacebar.position.set(kbX, keyY, kbZ - kbD * 0.5 + 0.0062 + 4 * 0.0079)
  spacebar.castShadow = true
  g.add(spacebar)

  // Translucent frosted mouse with center seam & violet wheel
  const mouse = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.032, 0.011, 0.052, 0.013, 3, 10),
    ctx.mat('mouse-frosted-shell')
  )
  mouse.position.set(kbX + 0.092, deckTopY + 0.0055, kbZ)
  mouse.castShadow = true
  g.add(mouse)

  const seam = new THREE.Mesh(
    ctx.tracker.g(new THREE.BoxGeometry(0.0005, 0.0014, 0.022)),
    ctx.mat('keycap-dark')
  )
  seam.position.set(kbX + 0.092, deckTopY + 0.0112, kbZ - 0.011)
  g.add(seam)

  const wheel = new THREE.Mesh(
    ctx.tracker.g(new THREE.CylinderGeometry(0.0028, 0.0028, 0.0056, 20)),
    ctx.mat('dial-violet')
  )
  wheel.rotation.z = Math.PI / 2
  wheel.position.set(kbX + 0.092, deckTopY + 0.0108, kbZ - 0.011)
  g.add(wheel)

  return g
}

/**
 * Floating Tactical Monitor with slim silver frame, dark neck core, violet foot stripe,
 * and compact knurled Ø26mm non-emissive violet rotary dial (WI-08)!
 */
function buildFrostedDesktopMonitor(ctx: BuildContext): THREE.Group {
  const g = new THREE.Group()
  g.name = 'desktop_monitor_assembly'

  const foot = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.118, 0.009, 0.072, 0.005, 2, 8),
    ctx.mat('bezel-frosted-glass')
  )
  foot.position.set(0, 0.0045, -0.044)
  foot.castShadow = true
  foot.receiveShadow = true
  g.add(foot)

  // Signature violet accent stripe embedded in pedestal foot
  const footStripe = new THREE.Mesh(
    ctx.tracker.g(new THREE.BoxGeometry(0.038, 0.002, 0.004)),
    ctx.mat('dial-violet')
  )
  footStripe.position.set(0, 0.0025, -0.012)
  g.add(footStripe)

  const neck = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.034, 0.068, 0.018, 0.003, 2, 8),
    ctx.mat('bezel-frosted-glass')
  )
  neck.position.set(0, 0.04, -0.052)
  neck.castShadow = true
  g.add(neck)

  const neckCore = new THREE.Mesh(
    ctx.tracker.g(new THREE.BoxGeometry(0.018, 0.064, 0.009)),
    ctx.mat('chassis-gunmetal')
  )
  neckCore.position.set(0, 0.04, -0.052)
  g.add(neckCore)

  const monW = 0.236
  const monH = 0.148
  const monD = 0.019
  const monGroup = new THREE.Group()
  monGroup.position.set(0, 0.132, -0.036)

  const outerBezel = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, monW, monH, monD, 0.008, 3, 12),
    ctx.mat('bezel-frosted-glass')
  )
  outerBezel.castShadow = true
  outerBezel.receiveShadow = true
  monGroup.add(outerBezel)

  // Slim silver inner rim
  const silverRim = new THREE.Mesh(
    createSharpFrameGeometry(
      ctx.tracker,
      monW - 0.012,
      monH - 0.012,
      0.004,
      monW - 0.018,
      monH - 0.018,
      0.002,
      0.003,
      0.0004
    ),
    ctx.mat('internal-metal-silver')
  )
  silverRim.rotation.x = Math.PI / 2
  silverRim.position.z = monD * 0.5 - 0.0008
  monGroup.add(silverRim)

  const innerCore = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, monW - 0.018, monH - 0.018, monD * 0.45, 0.003, 1, 6),
    ctx.mat('keycap-dark')
  )
  innerCore.position.z = -0.001
  monGroup.add(innerCore)

  const hudTex = buildTacticalMissionHudTexture(ctx.tracker)
  const screenMat = bindScreenTexture(ctx, 'screen-display', hudTex, 0.95, 'emissive-screen-monitor')
  const screen = new THREE.Mesh(
    ctx.tracker.g(new THREE.PlaneGeometry(monW - 0.022, monH - 0.022)),
    screenMat
  )
  screen.position.z = monD * 0.5 + 0.0006
  monGroup.add(screen)

  // Compact Ø26×10mm non-emissive knurled violet rotary dial
  const dialShaft = new THREE.Mesh(
    ctx.tracker.g(new THREE.CylinderGeometry(0.0065, 0.0065, 0.01, 24)),
    ctx.mat('internal-metal-silver')
  )
  dialShaft.rotation.z = Math.PI / 2
  dialShaft.position.set(monW * 0.5 + 0.003, -0.018, 0)
  monGroup.add(dialShaft)

  const dialKnob = new THREE.Mesh(
    ctx.tracker.g(new THREE.CylinderGeometry(0.013, 0.013, 0.01, 32)),
    ctx.mat('dial-violet')
  )
  dialKnob.rotation.z = Math.PI / 2
  dialKnob.position.set(monW * 0.5 + 0.01, -0.018, 0)
  dialKnob.castShadow = true
  monGroup.add(dialKnob)

  g.add(monGroup)
  return g
}

/**
 * Dark-bodied Smartphone Relay Hub on smoky stepped frosted plinth with thin 2.5mm cyan LED loop,
 * flanking graphite-rimmed HUD cards, and tight cyan signal arcs (WI-09)!
 */
function buildFrostedMobileHub(
  ctx: BuildContext,
  showHudChips: boolean
): THREE.Group {
  const g = new THREE.Group()
  g.name = 'mobile_relay_hub'

  const step1 = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.172, 0.014, 0.172, 0.008, 2, 10),
    ctx.mat('bezel-frosted-glass')
  )
  step1.position.y = 0.007
  step1.castShadow = true
  step1.receiveShadow = true
  g.add(step1)

  // Razor-thin 2.5mm cyan perimeter LED halo (outer 156, inner 151)
  const cyanHalo = new THREE.Mesh(
    createSharpFrameGeometry(ctx.tracker, 0.156, 0.156, 0.007, 0.151, 0.151, 0.005, 0.002, 0.0003),
    ctx.mat('rail-led-cyan')
  )
  cyanHalo.position.y = 0.015
  g.add(cyanHalo)

  const step2 = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.088, 0.018, 0.068, 0.006, 2, 8),
    ctx.mat('phone-body-dark')
  )
  step2.position.set(0, 0.023, 0)
  step2.castShadow = true
  g.add(step2)

  // Dark slim cradle under phone seamlessly anchoring into dark pedestal
  const cradle = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.074, 0.008, 0.032, 0.0025, 1, 6),
    ctx.mat('keycap-dark')
  )
  cradle.position.set(0, 0.035, 0)
  g.add(cradle)

  // Dark opaque smartphone body with silver edge rim (strongly separates from plinth!)
  const phoneGroup = new THREE.Group()
  phoneGroup.position.set(0, 0.094, 0)
  phoneGroup.rotation.x = -0.14

  const phW = 0.068
  const phH = 0.132
  const phD = 0.012

  const phBody = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, phW, phH, phD, 0.007, 2, 12),
    ctx.mat('phone-body-dark')
  )
  phBody.castShadow = true
  phoneGroup.add(phBody)

  const phSilverRim = new THREE.Mesh(
    createSharpFrameGeometry(ctx.tracker, phW + 0.0012, phH + 0.0012, 0.007, phW - 0.003, phH - 0.003, 0.005, 0.0024, 0.0003),
    ctx.mat('internal-metal-silver')
  )
  phSilverRim.rotation.x = Math.PI / 2
  phSilverRim.position.z = phD * 0.5 - 0.001
  phoneGroup.add(phSilverRim)

  const mobTex = buildTacticalMobileHudTexture(ctx.tracker)
  const mobScreen = new THREE.Mesh(
    ctx.tracker.g(new THREE.PlaneGeometry(phW - 0.008, phH - 0.01)),
    bindScreenTexture(ctx, 'screen-display', mobTex, 1.05, 'emissive-screen-mobile')
  )
  mobScreen.position.z = phD * 0.5 + 0.0005
  phoneGroup.add(mobScreen)

  // Tight crisp cyan signal arcs floating closely above phone top edge
  for (const radius of [0.026, 0.039]) {
    const arcShape = new THREE.Shape()
    arcShape.absarc(0, 0, radius, Math.PI * 0.25, Math.PI * 0.75, false)
    arcShape.absarc(0, 0, radius - 0.002, Math.PI * 0.75, Math.PI * 0.25, true)
    arcShape.closePath()
    const arcGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(arcShape, { depth: 0.0018, bevelEnabled: false, curveSegments: 28 })
    )
    arcGeom.translate(0, 0, -0.0009)
    const arc = new THREE.Mesh(arcGeom, ctx.mat('rail-led-cyan'))
    arc.position.set(0, phH * 0.5 - 0.008, 0)
    phoneGroup.add(arc)
  }

  g.add(phoneGroup)

  if (showHudChips) {
    for (const [sideX, violetMode, yaw] of [
      [-0.068, true, 0.12],
      [0.068, false, -0.22],
    ] as const) {
      const chipFoot = new THREE.Mesh(
        createRoundedExtrudeBox(ctx.tracker, 0.016, 0.007, 0.016, 0.0025, 1, 6),
        ctx.mat('dial-violet')
      )
      chipFoot.position.set(sideX, 0.0175, 0.034)
      g.add(chipFoot)

      const stalk = new THREE.Mesh(
        ctx.tracker.g(new THREE.BoxGeometry(0.0042, 0.032, 0.0042)),
        ctx.mat('internal-metal-silver')
      )
      stalk.position.set(sideX, 0.036, 0.034)
      g.add(stalk)

      const chipGroup = new THREE.Group()
      chipGroup.position.set(sideX, 0.068, 0.034)
      chipGroup.rotation.y = yaw

      const chipFrame = new THREE.Mesh(
        createRoundedExtrudeBox(ctx.tracker, 0.046, 0.056, 0.006, 0.003, 1, 8),
        ctx.mat('chassis-gunmetal')
      )
      chipFrame.castShadow = true
      chipGroup.add(chipFrame)

      const chipTex = buildTacticalChipTexture(ctx.tracker, violetMode)
      const chipFace = new THREE.Mesh(
        ctx.tracker.g(new THREE.PlaneGeometry(0.038, 0.048)),
        bindScreenTexture(
          ctx,
          'screen-display',
          chipTex,
          0.9,
          violetMode ? 'emissive-screen-chip-v' : 'emissive-screen-chip-c'
        )
      )
      chipFace.position.z = 0.0034
      chipGroup.add(chipFace)

      g.add(chipGroup)
    }
  }

  return g
}

/**
 * Twin-rail dark anodized U-channel conduit matching Astra WI-04:
 * - Outward-wound solid gunmetal base (44×15mm)
 * - Glossy dark reflective recessed inner track (34mm, top at +8.0mm)
 * - Twin raised aluminum walls (5mm wide at ±19.5mm, top at +10.5mm)
 * - Twin continuous LED rails (2.0mm wide at ±17.8mm, top at +10.8mm)
 * - Beveled raised directional chevron arrows seated on trueUp!
 */
function buildTwinRailConduitPathway(
  ctx: BuildContext,
  name: string,
  pts: THREE.Vector3[],
  arrowFracs: number[],
  pierFracs: number[],
  railLedSlot: 'rail-led-cyan' | 'rail-led-violet',
  arrowSlot: 'stream-violet' | 'stream-cyan'
): THREE.Group {
  const g = new THREE.Group()
  g.name = name

  // Main gunmetal base block (44×15mm, top at +7.5mm)
  const base = new THREE.Mesh(
    createRibbonStripFromPoints(ctx.tracker, pts, 0.044, 0.015, 0, 0),
    ctx.mat('conduit-gunmetal')
  )
  base.castShadow = true
  base.receiveShadow = true
  g.add(base)

  // Glossy dark reflective recessed inner track (34mm wide, top at +8.0mm)
  const track = new THREE.Mesh(
    createRibbonStripFromPoints(ctx.tracker, pts, 0.034, 0.002, 0, 0.007),
    ctx.mat('conduit-frosted-track')
  )
  track.receiveShadow = true
  g.add(track)

  // Twin outer aluminum rail walls (5mm wide at ±19.5mm, top at +10.5mm) + twin LED strips (±17.8mm, top at +10.8mm)
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(
      createRibbonStripFromPoints(ctx.tracker, pts, 0.005, 0.004, side * 0.0195, 0.0085),
      ctx.mat('conduit-gunmetal')
    )
    wall.castShadow = true
    wall.receiveShadow = true
    g.add(wall)

    const led = new THREE.Mesh(
      createRibbonStripFromPoints(ctx.tracker, pts, 0.002, 0.0033, side * 0.0172, 0.00915),
      ctx.mat(railLedSlot)
    )
    g.add(led)
  }

  // Raised beveled chevron arrows seated flush into reflective groove (bottom at +8.0mm, top at +11.4mm)
  const arrowGeom = createChevronArrowGeometry(ctx.tracker, 0.024, 0.026, 0.0034)
  const arrowMat = ctx.mat(arrowSlot)
  for (const frac of arrowFracs) {
    addRibbonArrowAt(g, pts, frac, arrowGeom, arrowMat, 0.0097)
  }

  for (const frac of pierFracs) {
    const { point } = samplePolylineAt(pts, frac)
    addSupportPier(
      g,
      ctx.tracker,
      point.x,
      point.z,
      point.y - 0.0075 + 0.002,
      0.012,
      ctx.mat('conduit-gunmetal'),
      ctx.mat('internal-pcb-dark')
    )
  }

  return g
}

/**
 * Splits a multi-island `THREE.Mesh` into individual `THREE.Mesh` siblings per connected
 * triangle component (welding positions only for adjacency graph; preserving original
 * normals, UVs, and exact triangle count!).
 */
function splitMeshByConnectedComponents(
  source: THREE.Mesh,
  rawCenter: THREE.Vector3,
  droneScale: number,
  tracker: ResourceTracker
): Array<{ mesh: THREE.Mesh; centerMm: THREE.Vector3; sizeMm: THREE.Vector3; triCount: number }> {
  const geom = source.geometry
  const pos = geom.getAttribute('position')
  const nrm = geom.getAttribute('normal')
  const uv = geom.getAttribute('uv')
  const idx = geom.getIndex()
  const triCount = Math.floor((idx ? idx.count : pos.count) / 3)
  if (triCount === 0) return []

  const parent = Array.from({ length: triCount }, (_, i) => i)
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]]
      x = parent[x]
    }
    return x
  }
  const union = (a: number, b: number) => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent[ra] = rb
  }

  const vertOwner = new Map<string, number>()
  const vKey = (vi: number) =>
    `${Math.round(pos.getX(vi) * 100000)},${Math.round(pos.getY(vi) * 100000)},${Math.round(pos.getZ(vi) * 100000)}`

  for (let t = 0; t < triCount; t++) {
    for (let k = 0; k < 3; k++) {
      const vi = idx ? idx.getX(t * 3 + k) : t * 3 + k
      const key = vKey(vi)
      const prev = vertOwner.get(key)
      if (prev === undefined) vertOwner.set(key, t)
      else union(prev, t)
    }
  }

  const compMap = new Map<number, number[]>()
  for (let t = 0; t < triCount; t++) {
    const r = find(t)
    let arr = compMap.get(r)
    if (!arr) {
      arr = []
      compMap.set(r, arr)
    }
    arr.push(t)
  }

  const out: Array<{ mesh: THREE.Mesh; centerMm: THREE.Vector3; sizeMm: THREE.Vector3; triCount: number }> = []
  const tmpV = new THREE.Vector3()
  let compIdx = 0
  const scaleMm = droneScale * 1000

  for (const tris of compMap.values()) {
    const cGeom = new THREE.BufferGeometry()
    const cPos = new Float32Array(tris.length * 9)
    const cNrm = nrm ? new Float32Array(tris.length * 9) : null
    const cUv = uv ? new Float32Array(tris.length * 6) : null
    const box = new THREE.Box3()

    for (let ti = 0; ti < tris.length; ti++) {
      const t = tris[ti]
      for (let k = 0; k < 3; k++) {
        const vi = idx ? idx.getX(t * 3 + k) : t * 3 + k
        const x = pos.getX(vi)
        const y = pos.getY(vi)
        const z = pos.getZ(vi)
        const dst3 = (ti * 3 + k) * 3
        cPos[dst3] = x
        cPos[dst3 + 1] = y
        cPos[dst3 + 2] = z
        if (cNrm && nrm) {
          cNrm[dst3] = nrm.getX(vi)
          cNrm[dst3 + 1] = nrm.getY(vi)
          cNrm[dst3 + 2] = nrm.getZ(vi)
        }
        if (cUv && uv) {
          const dst2 = (ti * 3 + k) * 2
          cUv[dst2] = uv.getX(vi)
          cUv[dst2 + 1] = uv.getY(vi)
        }
        tmpV.set(x, y, z).applyMatrix4(source.matrixWorld).sub(rawCenter).multiplyScalar(scaleMm)
        box.expandByPoint(tmpV)
      }
    }

    cGeom.setAttribute('position', new THREE.BufferAttribute(cPos, 3))
    if (cNrm) cGeom.setAttribute('normal', new THREE.BufferAttribute(cNrm, 3))
    else cGeom.computeVertexNormals()
    if (cUv) cGeom.setAttribute('uv', new THREE.BufferAttribute(cUv, 2))

    const centerMm = new THREE.Vector3()
    const sizeMm = new THREE.Vector3()
    box.getCenter(centerMm)
    box.getSize(sizeMm)

    const cMesh = new THREE.Mesh(tracker.g(cGeom), source.material)
    cMesh.name = `${source.name}_comp_${compIdx++}`
    cMesh.position.copy(source.position)
    cMesh.quaternion.copy(source.quaternion)
    cMesh.scale.copy(source.scale)
    cMesh.castShadow = true
    cMesh.receiveShadow = true
    out.push({ mesh: cMesh, centerMm, sizeMm, triCount: tris.length })
  }

  return out
}

/**
 * Exact, collision-free drone material classifier matching Astra WI-05:
 * - Splits mixed meshes (`body_2`, `body_19`, `body_42`) per connected triangle component
 * - Uses exact `mesh.name` lookup (zero substring collisions!)
 */
function applyFrostedRefDroneMaterials(
  sceneRoot: THREE.Object3D,
  rawCenter: THREE.Vector3,
  droneScale: number,
  ctx: BuildContext
): void {
  sceneRoot.updateMatrixWorld(true)
  const matShellWhite = ctx.mat('drone-shell-white')
  const matGraphite = ctx.mat('drone-graphite')
  const matPropFrosted = ctx.mat('drone-prop-frosted')
  const matViolet = ctx.mat('drone-gimbal-violet')
  const matLensDark = ctx.mat('drone-lens-dark')
  const matMetal = ctx.mat('internal-metal-silver')

  const exactMap = new Map<string, THREE.Material>([
    ['prop1_mesh', matPropFrosted],
    ['prop2_mesh', matPropFrosted],
    ['prop3_mesh', matPropFrosted],
    ['prop4_mesh', matPropFrosted],
    ['prop1_mesh_1', matMetal],
    ['prop2_mesh_1', matMetal],
    ['prop3_mesh_1', matMetal],
    ['prop4_mesh_1', matMetal],
    ['prop1_mesh_2', matMetal],
    ['prop2_mesh_2', matMetal],
    ['prop3_mesh_2', matMetal],
    ['prop4_mesh_2', matMetal],
    ['prop1_mesh_3', matGraphite],
    ['prop2_mesh_3', matGraphite],
    ['prop3_mesh_3', matGraphite],
    ['prop4_mesh_3', matGraphite],
    ['body_0', matShellWhite],
    ['body_4', matShellWhite],
    ['body_5', matShellWhite],
    ['body_14', matShellWhite],
    ['body_35', matViolet],
    ['body_51', matShellWhite],
    ['body_6', matViolet],
    ['body_8', matViolet],
    ['body_44', matMetal],
    ['body_46', matMetal],
    ['body_48', matMetal],
    ['body_18', matLensDark],
    ['body_1', matGraphite],
    ['body_3', matGraphite],
    ['body_27', matGraphite],
    ['body_43', matGraphite],
    ['body_45', matGraphite],
    ['body_47', matGraphite],
  ])

  const mixedTargets: THREE.Mesh[] = []
  sceneRoot.traverse(node => {
    const mesh = node as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.castShadow = true
    mesh.receiveShadow = true
    const name = mesh.name || ''

    if (name === 'body_2' || name === 'body_19' || name === 'body_42') {
      mixedTargets.push(mesh)
      return
    }
    mesh.material = exactMap.get(name) ?? matGraphite
  })

  for (const mesh of mixedTargets) {
    const parent = mesh.parent
    if (!parent) continue
    const comps = splitMeshByConnectedComponents(mesh, rawCenter, droneScale, ctx.tracker)
    if (comps.length <= 1) {
      mesh.material = matGraphite
      continue
    }

    const baseName = mesh.name
    for (const c of comps) {
      const { x, y, z } = c.centerMm
      if (baseName === 'body_2') {
        // 4 outer propeller guards (abs(x)>60, abs(z)>60, y≈20.5) -> frosted white!
        if (Math.abs(x) > 58 && Math.abs(z) > 58 && y > 10 && y < 32) {
          c.mesh.material = matPropFrosted
        } else if (y > 30 || (x > 25 && y > 0 && y < 22)) {
          // Upper avionics cover shell & front nose shell -> white
          c.mesh.material = matShellWhite
        } else if (y < -36 && Math.abs(x) > 25) {
          // 4 lower landing leg joints -> white
          c.mesh.material = matShellWhite
        } else {
          c.mesh.material = matGraphite
        }
      } else if (baseName === 'body_42') {
        // Dual front optical sensor lenses at (58.9, 5.4, ±11.6) -> dark coated lens
        if (x > 50 && Math.abs(z) > 6 && y > 0 && y < 12) {
          c.mesh.material = matLensDark
        } else {
          c.mesh.material = matShellWhite
        }
      } else if (baseName === 'body_19') {
        if (y > 46) {
          c.mesh.material = matShellWhite
        } else if (x > 50) {
          c.mesh.material = matMetal
        } else {
          c.mesh.material = matGraphite
        }
      }
      parent.add(c.mesh)
    }
    parent.remove(mesh)
  }
}

export const skytrackPipelineFrostedRefDefinition: ObjectDefinition = {
  id: 'skytrack-pipeline-frosted-ref',
  name: 'SkyTrack Pipeline (Frosted Ref)',
  category: 'Architecture Diorama',
  defaultDimensionsMm: [757, 254, 722],
  defaultView: {
    azimuthDeg: 43,
    elevationDeg: 29,
    blueprintCode: 'SKYTRACK_REF_08',
  },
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
      thickness: 0.0032,
      clearcoat: 0.35,
      clearcoatRoughness: 0.08,
      opacity: 1.0,
    },
    {
      id: 'pad-surface-white',
      label: 'Launch Pad Ceramic Top',
      preset: 'matte-polymer',
      color: '#e4e8ef',
      metalness: 0.0,
      roughness: 0.36,
      clearcoat: 0.18,
      clearcoatRoughness: 0.14,
    },
    {
      id: 'bezel-frosted-glass',
      label: 'Frosted Glass Bezel',
      preset: 'clear-glass',
      color: '#c2ccdc',
      metalness: 0.0,
      roughness: 0.13,
      transmission: 0.85,
      ior: 1.49,
      thickness: 0.012,
      clearcoat: 0.65,
      clearcoatRoughness: 0.05,
      opacity: 1.0,
    },
    {
      id: 'mouse-frosted-shell',
      label: 'Mouse Frosted Shell',
      preset: 'clear-glass',
      color: '#dfe5f0',
      metalness: 0.0,
      roughness: 0.16,
      transmission: 0.56,
      ior: 1.49,
      thickness: 0.006,
      clearcoat: 0.72,
      opacity: 1.0,
    },
    {
      id: 'chassis-gunmetal',
      label: 'Anodized Gunmetal Chassis',
      preset: 'anodized-aluminum',
      color: '#2d3340',
      metalness: 0.76,
      roughness: 0.28,
    },
    {
      id: 'internal-pcb-dark',
      label: 'Internal PCB Dark',
      preset: 'matte-polymer',
      color: '#182030',
      metalness: 0.18,
      roughness: 0.44,
    },
    {
      id: 'internal-metal-silver',
      label: 'Brushed Aluminum Internals',
      preset: 'brushed-silver',
      color: '#c8d2e2',
      metalness: 0.9,
      roughness: 0.2,
    },
    {
      id: 'conduit-gunmetal',
      label: 'Conduit Gunmetal Rail',
      preset: 'anodized-aluminum',
      color: '#1b202c',
      metalness: 0.84,
      roughness: 0.22,
    },
    {
      id: 'conduit-frosted-track',
      label: 'Conduit Dark Track',
      preset: 'gloss-polymer',
      color: '#0b0f1a',
      metalness: 0.65,
      roughness: 0.12,
      clearcoat: 0.78,
      clearcoatRoughness: 0.06,
    },
    {
      id: 'keycap-light',
      label: 'Keycap Light Slate',
      preset: 'matte-polymer',
      color: '#9aa3b2',
      metalness: 0.02,
      roughness: 0.34,
    },
    {
      id: 'keycap-dark',
      label: 'Keyboard Frame Slate',
      preset: 'matte-polymer',
      color: '#12161f',
      metalness: 0.14,
      roughness: 0.36,
    },
    {
      id: 'phone-body-dark',
      label: 'Mobile Chassis Dark',
      preset: 'anodized-aluminum',
      color: '#191d2a',
      metalness: 0.55,
      roughness: 0.28,
    },
    {
      id: 'screen-display',
      label: 'Tactical Display Screen',
      preset: 'emissive-display',
      color: '#0c1020',
      emissive: '#ffffff',
      emissiveIntensity: 0.95,
    },
    {
      id: 'dial-violet',
      label: 'Rotary Dial Violet',
      preset: 'gloss-polymer',
      color: '#583bb8',
      metalness: 0.08,
      roughness: 0.23,
      clearcoat: 0.38,
    },
    {
      id: 'accent-violet',
      label: 'Accent Violet Beacon',
      preset: 'gloss-polymer',
      color: '#7354d7',
      emissive: '#6d39d6',
      emissiveIntensity: 0.12,
      roughness: 0.18,
      clearcoat: 0.58,
    },
    {
      id: 'accent-cyan',
      label: 'Accent Cyan Beacon',
      preset: 'gloss-polymer',
      color: '#38bdf8',
      emissive: '#0ea5e9',
      emissiveIntensity: 0.28,
      roughness: 0.16,
      clearcoat: 0.62,
    },
    {
      id: 'rail-led-cyan',
      label: 'Rail LED Cyan',
      preset: 'emissive-led',
      color: '#69dafa',
      emissive: '#38bdf8',
      emissiveIntensity: 0.72,
      roughness: 0.12,
    },
    {
      id: 'rail-led-violet',
      label: 'Rail LED Violet',
      preset: 'emissive-led',
      color: '#8865ef',
      emissive: '#7c49e0',
      emissiveIntensity: 0.72,
      roughness: 0.12,
    },
    {
      id: 'stream-violet',
      label: 'Stream Violet Arrow',
      preset: 'emissive-led',
      color: '#7c49e0',
      emissive: '#6d28d9',
      emissiveIntensity: 0.34,
      roughness: 0.14,
      clearcoat: 0.72,
    },
    {
      id: 'stream-cyan',
      label: 'Stream Cyan Arrow',
      preset: 'emissive-led',
      color: '#38bdf8',
      emissive: '#0ea5e9',
      emissiveIntensity: 0.34,
      roughness: 0.14,
      clearcoat: 0.72,
    },
    {
      id: 'drone-shell-white',
      label: 'Drone Upper Shell White',
      preset: 'matte-polymer',
      color: '#e9edf3',
      metalness: 0.02,
      roughness: 0.29,
      clearcoat: 0.32,
    },
    {
      id: 'drone-graphite',
      label: 'Drone Graphite Carbon',
      preset: 'matte-polymer',
      color: '#242934',
      metalness: 0.12,
      roughness: 0.34,
    },
    {
      id: 'drone-prop-frosted',
      label: 'Drone Frosted Props & Guards',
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
      id: 'drone-gimbal-violet',
      label: 'Drone Violet Trim',
      preset: 'gloss-polymer',
      color: '#8b72d6',
      metalness: 0.08,
      roughness: 0.18,
      clearcoat: 0.56,
    },
    {
      id: 'drone-lens-dark',
      label: 'Drone Optical Lens Dark',
      preset: 'coated-glass',
      color: '#101622',
      metalness: 0.12,
      roughness: 0.08,
      transmission: 0.08,
      clearcoat: 0.8,
    },
    {
      id: 'uplink-column-glass',
      label: 'Uplink Column Glass',
      preset: 'clear-glass',
      color: '#cbd5e1',
      metalness: 0.0,
      roughness: 0.24,
      transmission: 0.68,
      ior: 1.49,
      opacity: 0.32,
    },
  ],
  params: [
    {
      id: 'droneHoverMm',
      label: 'Drone Hover Height',
      type: 'slider',
      min: 45,
      max: 140,
      step: 1,
      defaultValue: 56,
      unit: 'mm',
    },
    {
      id: 'droneYawDeg',
      label: 'Drone Yaw Angle',
      type: 'slider',
      min: -180,
      max: 180,
      step: 1,
      defaultValue: -90,
      unit: 'deg',
    },
    {
      id: 'showSignalRings',
      label: 'Show Flight Link Rings',
      type: 'toggle',
      defaultValue: true,
    },
    {
      id: 'showHudChips',
      label: 'Show Relay Telemetry Chips',
      type: 'toggle',
      defaultValue: true,
    },
  ],
  build: () => {
    throw new Error('SkyTrack Pipeline (Frosted Ref) requires async GLB loading via buildAsync.')
  },
  buildAsync: async ctx => {
    const hoverM = Number(ctx.params.droneHoverMm ?? 56) / 1000
    const droneYawRad = THREE.MathUtils.degToRad(Number(ctx.params.droneYawDeg ?? -90))
    const showSignalRings = Boolean(ctx.params.showSignalRings ?? true)
    const showHudChips = Boolean(ctx.params.showHudChips ?? true)

    const root = new THREE.Group()
    root.name = 'skytrack_pipeline_frosted_ref'
    const parts: PartSpec[] = []

    // 1. Desktop Platform 01 (hollow cavity, dense traced PCB, 14 fins, 2×10 angled side vents, 3.2mm smoky lid)
    const desktopPlatform = buildFrostedRefPlatform(
      ctx,
      'desktop_platform',
      DESKTOP_W,
      DESKTOP_D,
      DESKTOP_TOP_Y,
      0.0032,
      '01',
      'accent-violet',
      true
    )
    desktopPlatform.position.copy(P_DESKTOP)
    desktopPlatform.add(buildSculptedKeyboardAndMouse(ctx, DESKTOP_TOP_Y))
    root.add(desktopPlatform)
    parts.push({
      id: 'desktop-platform',
      label: 'DESKTOP PLATFORM 01',
      object3D: desktopPlatform,
      technicalRole: 'solid',
      explodeOffset: [0, -0.02, -0.028],
      explodeSpace: 'world',
      calloutAnchor: [0.15, 0.028, -0.02],
    })

    // 2. Frosted Bezel Monitor with silver inner rim & compact violet rotary dial
    const monitorAssembly = buildFrostedDesktopMonitor(ctx)
    monitorAssembly.position.set(P_DESKTOP.x, DESKTOP_TOP_Y, P_DESKTOP.z)
    root.add(monitorAssembly)
    parts.push({
      id: 'desktop-monitor',
      label: 'TACTICAL CONSOLE',
      object3D: monitorAssembly,
      technicalRole: 'solid',
      explodeOffset: [0, 0.06, -0.025],
      explodeSpace: 'world',
      guideAnchors: [[0, 0, -0.04]],
      calloutAnchor: [0.115, 0.14, 0],
    })

    // 3. Mobile Relay Platform 02 (3.0mm smoky lid)
    const mobilePlatform = buildFrostedRefPlatform(
      ctx,
      'mobile_platform',
      MOBILE_W,
      MOBILE_D,
      MOBILE_BASE_TOP_Y,
      0.003,
      '02',
      'accent-cyan',
      false
    )
    mobilePlatform.position.copy(P_MOBILE)
    root.add(mobilePlatform)
    parts.push({
      id: 'mobile-platform',
      label: 'MOBILE RELAY DECK 02',
      object3D: mobilePlatform,
      technicalRole: 'solid',
      explodeOffset: [-0.022, -0.02, 0],
      explodeSpace: 'world',
    })

    // 4. Dark Smartphone Hub + Smoky Stepped Plinth + Thin Cyan Halo + Graphite HUD Chips
    const mobileHub = buildFrostedMobileHub(ctx, showHudChips)
    mobileHub.position.set(P_MOBILE.x, MOBILE_BASE_TOP_Y, P_MOBILE.z)
    mobileHub.rotation.y = Math.PI / 2
    root.add(mobileHub)
    parts.push({
      id: 'mobile-hub-device',
      label: 'FIELD RELAY TERMINAL',
      object3D: mobileHub,
      technicalRole: 'solid',
      explodeOffset: [-0.022, 0.065, 0],
      explodeSpace: 'world',
      guideAnchors: [[0, 0, 0]],
      calloutAnchor: [-0.06, 0.12, 0],
    })

    // 5. Drone Launch Pad 03 (2048px helipad graphic, grounded violet corner beacons)
    const helipadTex = buildHelipadFrostedTexture(ctx.tracker)
    const dronePad = buildFrostedRefPlatform(
      ctx,
      'drone_pad',
      DRONE_PAD_W,
      DRONE_PAD_D,
      DRONE_PAD_TOP_Y,
      0.0025,
      '03',
      'accent-violet',
      false,
      helipadTex
    )
    dronePad.position.copy(P_DRONE)

    // Low flush violet corner beacons seated directly on the pad surface (no thick dark riser!)
    const beaconCapGeom = createRoundedExtrudeBox(ctx.tracker, 0.014, 0.0038, 0.014, 0.0022, 1, 6)
    for (const [bx, bz] of [
      [-0.122, -0.122],
      [0.122, -0.122],
      [-0.122, 0.122],
      [0.122, 0.122],
    ]) {
      const cap = new THREE.Mesh(beaconCapGeom, ctx.mat('accent-violet'))
      cap.position.set(bx, DRONE_PAD_TOP_Y + 0.0019, bz)
      cap.castShadow = true
      dronePad.add(cap)
    }

    // Reused SkyTrack crossed-wing logo emblem from `companion-bot.ts` replacing the hollow H on Drone Pad 03
    const padLogoGroup = new THREE.Group()
    padLogoGroup.name = 'skytrack_pad_logo'
    padLogoGroup.position.set(0, DRONE_PAD_TOP_Y + 0.0005, 0)
    padLogoGroup.rotation.x = -Math.PI / 2

    const padLogoSize = 0.088
    const padTileShape = createRoundedRectShape(padLogoSize, padLogoSize, padLogoSize * 0.25)
    const padTileGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(padTileShape, {
        depth: 0.0009,
        bevelEnabled: true,
        bevelSize: 0.0003,
        bevelThickness: 0.00025,
        bevelSegments: 2,
        curveSegments: 20,
      })
    )
    const padTileMat = ctx.tracker.m(
      new THREE.MeshPhysicalMaterial({
        name: 'skytrack-logo-violet',
        color: '#9c7ff7',
        metalness: 0.04,
        roughness: 0.26,
        clearcoat: 0.42,
        clearcoatRoughness: 0.14,
      })
    )
    const padTileMesh = new THREE.Mesh(padTileGeom, padTileMat)
    padTileMesh.receiveShadow = true
    padLogoGroup.add(padTileMesh)

    const padWingMat = ctx.tracker.m(
      new THREE.MeshPhysicalMaterial({
        name: 'skytrack-logo-pearl',
        color: '#f5f7fc',
        metalness: 0.02,
        roughness: 0.22,
        clearcoat: 0.35,
        clearcoatRoughness: 0.14,
      })
    )
    const wingShapes = buildSkyTrackWingShapes(padLogoSize)
    wingShapes.forEach((wingShape, idx) => {
      const wingGeom = ctx.tracker.g(
        new THREE.ExtrudeGeometry(wingShape, {
          depth: 0.00055,
          bevelEnabled: true,
          bevelSize: 0.00014,
          bevelThickness: 0.00014,
          bevelSegments: 1,
          curveSegments: 24,
        })
      )
      const wingMesh = new THREE.Mesh(wingGeom, padWingMat)
      wingMesh.position.z = 0.00115 + (idx % 2) * 0.00016
      wingMesh.receiveShadow = true
      padLogoGroup.add(wingMesh)
    })

    dronePad.add(padLogoGroup)
    root.add(dronePad)
    parts.push({
      id: 'drone-pad',
      label: 'LAUNCH PAD DECK 03',
      object3D: dronePad,
      technicalRole: 'solid',
      explodeOffset: [0.028, -0.025, 0.018],
      explodeSpace: 'world',
      calloutAnchor: [0.155, 0.018, 0.08],
    })

    // 6. Twin-Rail Anodized Stream Conduits (seated cleanly into the exposed gunmetal chassis band!)
    const stream1Pts = buildStraightBridgePoints(
      new THREE.Vector3(P_DESKTOP.x, DESKTOP_TOP_Y - 0.026, P_DESKTOP.z + DESKTOP_D * 0.5 - 0.004),
      new THREE.Vector3(P_MOBILE.x, MOBILE_BASE_TOP_Y - 0.02, P_MOBILE.z - MOBILE_D * 0.5 + 0.004),
      18
    )
    const stream1 = buildTwinRailConduitPathway(
      ctx,
      'stream_desktop_to_mobile',
      stream1Pts,
      [0.32, 0.72],
      [0.5],
      'rail-led-cyan',
      'stream-violet'
    )
    root.add(stream1)
    parts.push({
      id: 'stream-desktop-to-mobile',
      label: 'MISSION SYNC CONDUIT',
      object3D: stream1,
      technicalRole: 'solid',
      explodeOffset: [0, 0.022, -0.015],
      explodeSpace: 'world',
      calloutAnchor: [0.025, 0.036, -0.18],
    })

    const stream2Pts = buildStraightBridgePoints(
      new THREE.Vector3(P_MOBILE.x + MOBILE_W * 0.5 - 0.004, MOBILE_BASE_TOP_Y - 0.02, P_MOBILE.z),
      new THREE.Vector3(P_DRONE.x - DRONE_PAD_W * 0.5 + 0.004, DRONE_PAD_TOP_Y - 0.015, P_DRONE.z),
      18
    )
    const stream2 = buildTwinRailConduitPathway(
      ctx,
      'stream_mobile_to_drone',
      stream2Pts,
      [0.32, 0.72],
      [0.5],
      'rail-led-cyan',
      'stream-violet'
    )
    root.add(stream2)
    parts.push({
      id: 'stream-mobile-to-drone',
      label: 'FLIGHT LINK CONDUIT',
      object3D: stream2,
      technicalRole: 'solid',
      explodeOffset: [0.015, 0.022, 0.01],
      explodeSpace: 'world',
      calloutAnchor: [0.19, 0.03, 0.02],
    })

    const loopPts = buildChamferedLoopPoints(
      [
        new THREE.Vector3(P_DRONE.x, DRONE_PAD_TOP_Y - 0.015, P_DRONE.z - DRONE_PAD_D * 0.5 + 0.004),
        new THREE.Vector3(P_DRONE.x, 0, P_DESKTOP.z),
        new THREE.Vector3(P_DESKTOP.x + DESKTOP_W * 0.5 - 0.004, DESKTOP_TOP_Y - 0.026, P_DESKTOP.z),
      ],
      0.068,
      24
    )
    const streamLoop = buildTwinRailConduitPathway(
      ctx,
      'stream_drone_to_desktop_loop',
      loopPts,
      [0.24, 0.52, 0.78],
      [0.26, 0.76],
      'rail-led-violet',
      'stream-cyan'
    )
    root.add(streamLoop)
    parts.push({
      id: 'stream-drone-to-desktop-loop',
      label: 'TELEMETRY RETURN LOOP',
      object3D: streamLoop,
      technicalRole: 'solid',
      explodeOffset: [0.025, 0.022, -0.02],
      explodeSpace: 'world',
      calloutAnchor: [P_DRONE.x, 0.034, -0.28],
    })

    // 7. Mini-Pro Drone (`mini-pro-v6.glb` with connected-component split + exact name map!)
    const glbBuffer = await loadGlbArrayBuffer('imports/mini-pro-v6.glb')
    const gltfScene = await parseGlbScene(glbBuffer, ctx.tracker)
    const rawBox = new THREE.Box3().setFromObject(gltfScene)
    const rawSize = new THREE.Vector3()
    const rawCenter = new THREE.Vector3()
    rawBox.getSize(rawSize)
    rawBox.getCenter(rawCenter)

    const maxHoriz = Math.max(0.01, rawSize.x, rawSize.z)
    const droneScale = MINI_PRO_SPAN_M / maxHoriz
    const droneBottomOffset = (rawCenter.y - rawBox.min.y) * droneScale

    const dronePivot = new THREE.Group()
    dronePivot.name = 'drone_mini_pro'
    dronePivot.position.set(P_DRONE.x, DRONE_PAD_TOP_Y + hoverM + droneBottomOffset, P_DRONE.z)
    dronePivot.rotation.y = droneYawRad

    const scaledDrone = new THREE.Group()
    scaledDrone.scale.setScalar(droneScale)
    scaledDrone.position.set(-rawCenter.x * droneScale, -rawCenter.y * droneScale, -rawCenter.z * droneScale)
    scaledDrone.add(gltfScene)
    dronePivot.add(scaledDrone)

    applyFrostedRefDroneMaterials(gltfScene, rawCenter, droneScale, ctx)

    // Subtle green battery status LED strip perched clearly along the camera-facing upper edge of the white top battery pack
    const topLedMat = ctx.tracker.m(
      new THREE.MeshStandardMaterial({
        name: 'drone-led-green',
        color: '#4ade80',
        emissive: '#22c55e',
        emissiveIntensity: 1.4,
        roughness: 0.18,
        metalness: 0.04,
      })
    )
    const topPackBox = new THREE.Box3()
    dronePivot.updateMatrixWorld(true)
    gltfScene.traverse(node => {
      const m = node as THREE.Mesh
      if (!m.isMesh) return
      if (m.name === 'body_2_comp_4' || m.name === 'body_19_comp_1') {
        topPackBox.expandByObject(m)
      }
    })
    if (!topPackBox.isEmpty()) {
      const minW = topPackBox.min.clone()
      const maxW = topPackBox.max.clone()
      dronePivot.worldToLocal(minW)
      dronePivot.worldToLocal(maxW)
      const pMin = new THREE.Vector3(Math.min(minW.x, maxW.x), Math.min(minW.y, maxW.y), Math.min(minW.z, maxW.z))
      const pMax = new THREE.Vector3(Math.max(minW.x, maxW.x), Math.max(minW.y, maxW.y), Math.max(minW.z, maxW.z))
      const midX = (pMin.x + pMax.x) * 0.5
      // With droneYawDeg=-90, local -Z faces world +X (front-right visible side in Iso camera!)
      const ledBar = new THREE.Mesh(
        createRoundedExtrudeBox(ctx.tracker, 0.022, 0.0024, 0.0028, 0.0008, 1, 4),
        topLedMat
      )
      ledBar.position.set(midX + 0.003, pMax.y - 0.004, pMin.z - 0.0012)
      dronePivot.add(ledBar)
    }

    root.add(dronePivot)
    parts.push({
      id: 'drone-mini-pro',
      label: 'MINI-PRO DRONE',
      object3D: dronePivot,
      technicalRole: 'solid',
      edgeThresholdDeg: 24,
      manifoldCreasesOnly: true,
      explodeOffset: [0.028, 0.085, 0.018],
      explodeSpace: 'world',
      guideAnchors: [[0, -droneBottomOffset, 0]],
      calloutAnchor: [0.095, 0.018, 0.02],
    })

    // 8. Laser-slim hover uplink thread & asymmetric ref-matched telemetry rings (thin cyan lower + rich violet upper!)
    const columnGroup = new THREE.Group()
    columnGroup.name = 'drone_flight_column'
    const beamH = hoverM + 0.01
    const beam = new THREE.Mesh(
      ctx.tracker.g(new THREE.CylinderGeometry(0.0009, 0.0015, beamH, 36)),
      ctx.mat('rail-led-cyan')
    )
    beam.position.set(P_DRONE.x, DRONE_PAD_TOP_Y + beamH * 0.5 - 0.001, P_DRONE.z)
    columnGroup.add(beam)

    if (showSignalRings) {
      for (const [frac, outerR, innerR, height, slot] of [
        [0.28, 0.039, 0.0372, 0.0016, 'rail-led-cyan'],
        [0.62, 0.029, 0.0246, 0.003, 'rail-led-violet'],
      ] as const) {
        const ring = new THREE.Mesh(
          createSegmentedAnnulusGeometry(ctx.tracker, outerR, innerR, height, 64),
          ctx.mat(slot)
        )
        ring.position.set(P_DRONE.x, DRONE_PAD_TOP_Y + hoverM * frac, P_DRONE.z)
        columnGroup.add(ring)
      }
    }

    root.add(columnGroup)
    parts.push({
      id: 'drone-flight-column',
      label: 'Uplink Column',
      object3D: columnGroup,
      technicalRole: 'wireframe-detail',
      explodeOffset: [0.015, 0.035, 0.01],
      explodeSpace: 'world',
    })

    return {
      root,
      parts,
      groundingMode: 'auto-y0',
    }
  },
}
