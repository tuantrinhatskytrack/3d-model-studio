import * as THREE from 'three'
import {
  createRoundedExtrudeBox,
  createRoundedRectShape,
} from '../core/geometry.ts'
import { loadGlbArrayBuffer, parseGlbScene } from '../core/glb-import.ts'
import { createProceduralGraphic } from '../core/materials.ts'
import type {
  BuildContext,
  ObjectDefinition,
  PartSpec,
  ResourceTracker,
} from '../core/types.ts'

// Compact closed-square isometric S-flow:
// 1. Desktop (01, top-right) -> straight +Z -> Mobile Hub (02, mid-left)
// 2. Mobile Hub (02) -> straight +X -> Drone Launch Pad (03, bottom-right)
// 3. Drone Launch Pad (03, back -Z edge) -> tight single-elbow loop (-Z -> -X) -> Desktop (01, right +X edge)
const P_DESKTOP = new THREE.Vector3(-0.02, 0, -0.4)
const P_MOBILE = new THREE.Vector3(-0.02, 0, 0.04)
const P_DRONE = new THREE.Vector3(0.42, 0, 0.04)

const DESKTOP_W = 0.31
const DESKTOP_D = 0.24
const DESKTOP_TOP_Y = 0.046

const MOBILE_W = 0.26
const MOBILE_D = 0.26
const MOBILE_BASE_TOP_Y = 0.034

const DRONE_PAD_W = 0.32
const DRONE_PAD_D = 0.32
const DRONE_PAD_TOP_Y = 0.026

const MINI_PRO_SPAN_M = 0.206

const ACCENT_VIOLET = '#7c49e0'
const ACCENT_VIOLET_SOFT = '#a795ff'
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
  bevel = 0.0006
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
    bevelSegments: 1,
    curveSegments: 8,
  })
  geom.rotateX(-Math.PI / 2)
  geom.translate(0, -coreH / 2, 0)
  geom.computeVertexNormals()
  return tracker.g(geom)
}

function createRadarArcGroup(
  tracker: ResourceTracker,
  radius: number,
  tube: number,
  arcCount: number,
  gapRad: number,
  phaseRad: number,
  mat: THREE.Material
): THREE.Group {
  const g = new THREE.Group()
  const span = (Math.PI * 2) / arcCount - gapRad
  for (let i = 0; i < arcCount; i++) {
    const start = phaseRad + (i * Math.PI * 2) / arcCount
    const seg = new THREE.Mesh(
      tracker.g(new THREE.TorusGeometry(radius, tube, 10, 24, span)),
      mat
    )
    seg.rotation.x = Math.PI / 2
    seg.rotation.z = start
    g.add(seg)
  }
  return g
}

function createSegmentedAnnulusGeometry(
  tracker: ResourceTracker,
  outerR: number,
  innerR: number,
  height: number,
  segments = 56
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
  steps = 16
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
  cornerSubdivs = 6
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
    for (let s = 1; s <= 4; s++) raw.push(new THREE.Vector3().lerpVectors(last, pA, s / 4))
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
  for (let s = 1; s <= 6; s++) {
    raw.push(
      new THREE.Vector3(
        THREE.MathUtils.lerp(last.x, tail.x, s / 6),
        0,
        THREE.MathUtils.lerp(last.z, tail.z, s / 6)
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

function createRibbonStripFromPoints(
  tracker: ResourceTracker,
  pts: THREE.Vector3[],
  width: number,
  height: number
): THREE.BufferGeometry {
  const halfW = width * 0.5
  const halfH = height * 0.5
  const up = new THREE.Vector3(0, 1, 0)

  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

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
    const v = i / (pts.length - 1)

    const corners = [
      p.clone().addScaledVector(right, -halfW).addScaledVector(localUp, -halfH),
      p.clone().addScaledVector(right, -halfW).addScaledVector(localUp, halfH),
      p.clone().addScaledVector(right, halfW).addScaledVector(localUp, halfH),
      p.clone().addScaledVector(right, halfW).addScaledVector(localUp, -halfH),
    ]
    for (let c = 0; c < 4; c++) {
      positions.push(corners[c].x, corners[c].y, corners[c].z)
      uvs.push(c / 4, v)
    }
  }

  const segs = pts.length - 1
  for (let i = 0; i < segs; i++) {
    const base = i * 4
    const next = (i + 1) * 4
    for (let side = 0; side < 4; side++) {
      const sNext = (side + 1) % 4
      indices.push(base + side, base + sNext, next + sNext, base + side, next + sNext, next + side)
    }
  }

  indices.push(0, 2, 1, 0, 3, 2)
  const last = segs * 4
  indices.push(last, last + 1, last + 2, last, last + 2, last + 3)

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
  // Tip at -hl points toward +Z after rotateX(-Math.PI/2)
  shape.moveTo(0, -hl)
  shape.lineTo(hw, hl * 0.65)
  shape.lineTo(hw * 0.56, hl)
  shape.lineTo(0, hl * 0.16)
  shape.lineTo(-hw * 0.56, hl)
  shape.lineTo(-hw, hl * 0.65)
  shape.closePath()

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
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
): { point: THREE.Vector3; tangent: THREE.Vector3 } {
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
  return { point, tangent }
}

function addRibbonArrowAt(
  parent: THREE.Group,
  pts: THREE.Vector3[],
  frac: number,
  arrowGeom: THREE.BufferGeometry,
  arrowMat: THREE.Material,
  yOffset: number
): void {
  const { point, tangent } = samplePolylineAt(pts, frac)
  const arrow = new THREE.Mesh(arrowGeom, arrowMat)
  arrow.position.set(point.x, point.y + yOffset, point.z)
  const up = new THREE.Vector3(0, 1, 0)
  // Right-handed basis (det = +1)
  const right = new THREE.Vector3().crossVectors(up, tangent).normalize()
  const trueUp = new THREE.Vector3().crossVectors(tangent, right).normalize()
  const basis = new THREE.Matrix4().makeBasis(right, trueUp, tangent)
  arrow.quaternion.setFromRotationMatrix(basis)
  arrow.castShadow = true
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
    createRoundedExtrudeBox(tracker, size * 1.45, h, size * 1.45, 0.002, 1, 6),
    mat
  )
  pillar.position.set(x, h * 0.5, z)
  pillar.castShadow = true
  pillar.receiveShadow = true
  parent.add(pillar)

  // Ribbed machined ankle collar ring for futuristic industrial detail
  const collar = new THREE.Mesh(
    createRoundedExtrudeBox(tracker, size * 1.85, 0.0036, size * 1.85, 0.002, 1, 6),
    accentMat
  )
  collar.position.set(x, Math.max(0.0045, h * 0.42), z)
  parent.add(collar)

  const foot = new THREE.Mesh(
    createRoundedExtrudeBox(tracker, size * 2.25, 0.004, size * 2.25, 0.002, 1, 6),
    accentMat
  )
  foot.position.set(x, 0.002, z)
  foot.receiveShadow = true
  parent.add(foot)
}

function addConduitCollarAt(
  parent: THREE.Group,
  tracker: ResourceTracker,
  pos: THREE.Vector3,
  tangent: THREE.Vector3,
  width: number,
  height: number,
  bodyMat: THREE.Material,
  gasketMat: THREE.Material
): void {
  const grp = new THREE.Group()
  grp.position.copy(pos)
  const up = new THREE.Vector3(0, 1, 0)
  const right = new THREE.Vector3().crossVectors(up, tangent).normalize()
  const trueUp = new THREE.Vector3().crossVectors(tangent, right).normalize()
  grp.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, trueUp, tangent))

  const flange = new THREE.Mesh(
    createRoundedExtrudeBox(tracker, width + 0.012, height + 0.008, 0.011, 0.002, 1, 6),
    bodyMat
  )
  flange.castShadow = true
  grp.add(flange)

  const gasket = new THREE.Mesh(
    tracker.g(new THREE.BoxGeometry(width + 0.014, height + 0.01, 0.0028)),
    gasketMat
  )
  gasket.position.z = 0.0025
  grp.add(gasket)

  parent.add(grp)
}

/**
 * Razor-sharp 1024px architectural line-art deck graphic (light drafting plate style from ref):
 * hairline 1-2px borders, subtle chamfered panels, dot-matrix micro-ticks, stencil unit ID,
 * and surgical #7357ff micro-accents.
 */
function buildLineArtDeckTexture(
  tracker: ResourceTracker,
  unitCode: string
): THREE.Texture {
  return configureCrispTexture(
    createProceduralGraphic(tracker, 1024, 1024, g => {
      g.clear('#e4e9f2')

      // Ultra-light precision drafting grid (1px hairlines)
      for (let i = 0; i <= 16; i++) {
        const p = i * 64
        g.drawLine(p, 0, p, 1023, '#cfd6e3', 1)
        g.drawLine(0, p, 1023, p, '#cfd6e3', 1)
      }

      // Outer razor hairline border & chamfered inner bay frame
      g.strokeRect(20, 20, 984, 984, '#475569', 3)
      g.strokeRect(44, 44, 936, 936, '#94a3b8', 2)

      // Corner hairline L-ticks in SkyTrack violet
      const br = 44
      for (const [cx, cy, dx, dy] of [
        [24, 24, 1, 1],
        [1000, 24, -1, 1],
        [24, 1000, 1, -1],
        [1000, 1000, -1, -1],
      ]) {
        g.drawLine(cx, cy, cx + dx * br, cy, ACCENT_VIOLET, 4)
        g.drawLine(cx, cy, cx, cy + dy * br, ACCENT_VIOLET, 4)
      }

      // Chamfered architectural bay divider lines
      g.drawLine(44, 224, 260, 224, '#94a3b8', 2)
      g.drawLine(260, 224, 304, 180, '#94a3b8', 2)
      g.drawLine(304, 180, 980, 180, '#94a3b8', 2)

      g.drawLine(44, 830, 680, 830, '#94a3b8', 2)
      g.drawLine(680, 830, 728, 878, '#94a3b8', 2)
      g.drawLine(728, 878, 980, 878, '#94a3b8', 2)

      // Fine hairline hatch marks (top-left bay)
      for (let s = 0; s < 14; s++) {
        const sx = 64 + s * 16
        g.drawLine(sx, 104, sx + 10, 72, ACCENT_VIOLET, 2)
      }

      // Crisp square micro accent tags & barcode (top-right bay)
      g.fillRect(880, 68, 16, 16, ACCENT_VIOLET)
      g.strokeRect(720, 66, 146, 44, '#64748b', 2)
      for (let b = 0; b < 20; b++) {
        const bw = b % 3 === 0 ? 4 : 2
        g.fillRect(732 + b * 6, 76, bw, 24, '#1e293b')
      }

      // Crisp monospace technical stencils
      g.drawMonoText(unitCode, 804, 898, '#0f172a', 7)
      g.drawMonoText('SYS//LINK', 68, 862, '#475569', 3)
      g.drawMonoText('MODE-01', 68, 906, '#7357ff', 2)

      // Minimalist crosshair registration marks
      g.drawLine(512, 468, 512, 492, '#64748b', 2)
      g.drawLine(512, 532, 512, 556, '#64748b', 2)
      g.drawLine(468, 512, 492, 512, '#64748b', 2)
      g.drawLine(532, 512, 556, 512, '#64748b', 2)
      g.drawCircle(512, 512, 4, ACCENT_VIOLET, true)
    })
  )
}

/**
 * Razor-sharp 1024px architectural line-art Helipad graphic (ultra-thin 2-4px strokes, zero chunky bars!).
 */
function buildLineArtHelipadTexture(tracker: ResourceTracker): THREE.Texture {
  return configureCrispTexture(
    createProceduralGraphic(tracker, 1024, 1024, g => {
      g.clear('#e4e9f2')
      const cx = 512
      const cy = 512

      // Fine drafting grid
      for (let i = 0; i <= 16; i++) {
        const p = i * 64
        g.drawLine(p, 0, p, 1023, '#cfd6e3', 1)
        g.drawLine(0, p, 1023, p, '#cfd6e3', 1)
      }
      g.strokeRect(20, 20, 984, 984, '#475569', 3)
      g.strokeRect(44, 44, 936, 936, '#94a3b8', 2)

      // Ultra-thin concentric orbital line-art rings (ref image 4 style!)
      g.drawCircle(cx, cy, 412, '#94a3b8', false, 2)
      g.drawArc(cx, cy, 412, -Math.PI * 0.85, -Math.PI * 0.15, ACCENT_VIOLET, 5)
      g.drawArc(cx, cy, 412, Math.PI * 0.15, Math.PI * 0.85, ACCENT_VIOLET, 5)

      g.drawCircle(cx, cy, 376, '#cbd5e1', false, 2)
      g.drawTicks(cx, cy, 344, 374, 72, '#475569', 2)
      g.drawTicks(cx, cy, 324, 374, 12, ACCENT_VIOLET, 3)

      g.drawCircle(cx, cy, 312, '#0f172a', false, 3)
      g.drawArc(cx, cy, 286, -Math.PI * 0.42, Math.PI * 0.42, ACCENT_CYAN, 3)
      g.drawArc(cx, cy, 286, Math.PI * 0.58, Math.PI * 1.42, ACCENT_CYAN, 3)

      // Thin crosshair cardinal axes extending cleanly outside rings
      g.drawLine(52, cy, 198, cy, '#64748b', 2)
      g.drawLine(826, cy, 972, cy, '#64748b', 2)
      g.drawLine(cx, 52, cx, 198, '#64748b', 2)
      g.drawLine(cx, 826, cx, 972, '#64748b', 2)

      // Crisp small violet diamond/square markers at cardinal notches
      for (const [mx, my] of [
        [cx - 412, cy],
        [cx + 412, cy],
        [cx, cy - 412],
        [cx, cy + 412],
      ]) {
        g.fillRect(mx - 8, my - 8, 16, 16, ACCENT_VIOLET)
      }

      // Ultra-clean line-art H outline inside pad (hollow geometric precision!)
      g.strokeRect(cx - 144, cy - 168, 56, 336, '#0f172a', 5)
      g.strokeRect(cx + 88, cy - 168, 56, 336, '#0f172a', 5)
      g.fillRect(cx - 88, cy - 28, 176, 56, '#eef1f6')
      g.drawLine(cx - 88, cy - 28, cx + 88, cy - 28, '#0f172a', 5)
      g.drawLine(cx - 88, cy + 28, cx + 88, cy + 28, '#0f172a', 5)
      // Tiny violet center reticle dot
      g.drawCircle(cx, cy, 10, ACCENT_VIOLET, false, 3)

      // Minimal corner drafting annotations (clear of corner beacon blocks at 71..109 / 915..953)
      g.drawMonoText('03', 132, 64, '#0f172a', 7)
      g.drawMonoText('PAD//H', 706, 916, ACCENT_VIOLET, 4)
      g.drawMonoText('000', cx - 22, 62, '#475569', 2)
      g.drawMonoText('180', cx - 22, 944, '#475569', 2)
      for (let s = 0; s < 10; s++) {
        g.drawLine(132 + s * 16, 946, 144 + s * 16, 916, ACCENT_VIOLET, 2)
      }
      g.strokeRect(784, 64, 104, 36, '#64748b', 2)
      g.drawMonoText('LOCK', 804, 75, '#0f172a', 2)
    })
  )
}

function buildRearSpecDecalTexture(tracker: ResourceTracker): THREE.Texture {
  return configureCrispTexture(
    createProceduralGraphic(tracker, 512, 256, g => {
      g.clear('#eef1f6')
      g.strokeRect(10, 10, 492, 236, '#64748b', 3)
      g.fillRect(28, 28, 140, 48, ACCENT_VIOLET)
      g.drawMonoText('01', 64, 38, '#ffffff', 4)
      g.drawMonoText('SKYTRACK', 194, 36, '#0f172a', 4)
      g.drawLine(28, 96, 484, 96, '#94a3b8', 2)
      for (let s = 0; s < 20; s++) g.drawLine(32 + s * 14, 134, 42 + s * 14, 112, ACCENT_VIOLET, 3)
      for (let b = 0; b < 44; b++) {
        const bw = b % 4 === 0 ? 5 : 2
        g.fillRect(32 + b * 10, 160, bw, 58, '#0f172a')
      }
      g.drawMonoText('TX//RX', 410, 116, '#475569', 2)
    })
  )
}

/**
 * Razor-sharp 1024×576 SpyHunter FUI Tactical Mission Design HUD in #7357ff violet + crisp ice-white hairlines!
 */
function buildTacticalMissionHudTexture(tracker: ResourceTracker): THREE.Texture {
  return configureCrispTexture(
    createProceduralGraphic(tracker, 1024, 576, g => {
      g.clear('#090d16')

      // Outer hairline frame + crisp violet corner L-brackets
      g.strokeRect(8, 8, 1008, 560, '#1e2c44', 2)
      const br = 36
      for (const [cx, cy, dx, dy] of [
        [8, 8, 1, 1],
        [1016, 8, -1, 1],
        [8, 568, 1, -1],
        [1016, 568, -1, -1],
      ]) {
        g.drawLine(cx, cy, cx + dx * br, cy, ACCENT_VIOLET, 5)
        g.drawLine(cx, cy, cx, cy + dy * br, ACCENT_VIOLET, 5)
      }

      // Top compass heading ruler tape
      g.fillRect(12, 12, 1000, 60, '#0d1320')
      g.drawLine(12, 72, 1012, 72, '#253552', 2)
      for (let i = 0; i <= 48; i++) {
        const tx = 240 + i * 11
        const major = i % 6 === 0
        g.drawLine(tx, major ? 24 : 38, tx, 56, major ? ACCENT_CYAN : '#2b3e5e', major ? 2 : 1)
      }
      g.drawLine(512, 14, 512, 68, ACCENT_VIOLET, 4)
      g.fillRect(496, 12, 32, 8, ACCENT_VIOLET)
      g.fillRect(22, 22, 196, 38, ACCENT_VIOLET)
      g.drawMonoText('ST // 01', 42, 29, '#ffffff', 3)
      g.strokeRect(808, 22, 186, 38, ACCENT_CYAN, 2)
      g.drawCircle(832, 41, 7, ACCENT_CYAN, true)
      g.drawMonoText('LOCKED', 854, 29, '#e0f2fe', 3)

      // Left vertical altimeter ruler tape
      g.fillRect(12, 76, 72, 444, '#0c121e')
      g.drawLine(84, 76, 84, 520, '#22314d', 2)
      for (let i = 0; i <= 22; i++) {
        const ty = 92 + i * 19
        const major = i % 4 === 0
        g.drawLine(major ? 32 : 52, ty, 76, ty, major ? ACCENT_VIOLET : '#2c4060', major ? 3 : 1)
      }
      g.fillRect(18, 248, 52, 28, ACCENT_VIOLET)
      g.drawMonoText('82', 28, 255, '#ffffff', 2)

      // Dominant central tactical line-art viewport
      const mx = 94
      const my = 80
      const mw = 656
      const mh = 436
      g.fillRect(mx, my, mw, mh, '#0a101b')
      g.strokeRect(mx, my, mw, mh, '#1e2f4a', 2)

      for (let x = mx + 44; x < mx + mw; x += 54) g.drawLine(x, my, x, my + mh, '#111d30', 1)
      for (let y = my + 44; y < my + mh; y += 54) g.drawLine(mx, y, mx + mw, y, '#111d30', 1)

      // Ultra-thin concentric radar sweep arcs
      const rcx = mx + 328
      const rcy = my + 224
      g.drawCircle(rcx, rcy, 178, '#1a2f4b', false, 2)
      g.drawArc(rcx, rcy, 178, -Math.PI * 0.88, -Math.PI * 0.42, ACCENT_CYAN, 3)
      g.drawArc(rcx, rcy, 178, Math.PI * 0.12, Math.PI * 0.56, ACCENT_CYAN, 3)
      g.drawArc(rcx, rcy, 124, -Math.PI * 0.25, Math.PI * 0.45, ACCENT_VIOLET, 4)
      g.drawCircle(rcx, rcy, 72, '#1f3654', false, 2)
      g.drawTicks(rcx, rcy, 182, 196, 48, '#32527a', 2)

      g.drawLine(mx + 16, rcy, mx + mw - 16, rcy, '#14243b', 1)
      g.drawLine(rcx, my + 16, rcx, my + mh - 16, '#14243b', 1)

      // Mission flight circuit (violet active route + cyan closed return leg)
      const wp: Array<[number, number]> = [
        [mx + 124, my + 326],
        [mx + 216, my + 158],
        [mx + 412, my + 120],
        [mx + 534, my + 244],
        [mx + 432, my + 356],
      ]
      g.drawLine(wp[4][0], wp[4][1], wp[0][0], wp[0][1], ACCENT_CYAN, 3)
      for (let i = 0; i < wp.length; i++) {
        g.drawLine(wp[i][0], wp[i][1], wp[i][0], wp[i][1] + 36, '#334e75', 2)
        g.drawCircle(wp[i][0], wp[i][1] + 36, 4, ACCENT_CYAN, true)
      }
      for (let i = 0; i < wp.length - 1; i++) {
        g.drawLine(wp[i][0], wp[i][1], wp[i + 1][0], wp[i + 1][1], ACCENT_VIOLET_SOFT, 5)
      }
      // Target lock crosshair around active WP2
      const ax = wp[2][0]
      const ay = wp[2][1]
      for (const [dx, dy] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ]) {
        g.drawLine(ax + dx * 32, ay + dy * 32, ax + dx * 16, ay + dy * 32, ACCENT_CYAN, 3)
        g.drawLine(ax + dx * 32, ay + dy * 32, ax + dx * 32, ay + dy * 16, ACCENT_CYAN, 3)
      }
      for (let i = 0; i < wp.length; i++) {
        g.drawCircle(wp[i][0], wp[i][1], 12, i === 2 ? ACCENT_CYAN : ACCENT_VIOLET, true)
        g.drawCircle(wp[i][0], wp[i][1], 5, '#090d16', true)
      }
      g.drawMonoText('VEC 03', mx + 22, my + 20, ACCENT_CYAN, 2)
      g.drawMonoText('ALT 82M', mx + 22, my + mh - 34, ACCENT_VIOLET_SOFT, 2)
      g.drawMonoText('LOOP OK', mx + mw - 122, my + mh - 34, ACCENT_CYAN, 2)

      // Right sharp HUD stack
      const rx = 762
      const rw = 250
      g.fillRect(rx, 80, rw, 436, '#0c1320')
      g.strokeRect(rx, 80, rw, 436, '#233452', 2)

      // Attitude dial
      g.drawCircle(rx + 125, 174, 62, '#223552', false, 2)
      g.drawArc(rx + 125, 174, 62, -Math.PI * 0.78, Math.PI * 0.28, ACCENT_CYAN, 4)
      g.drawArc(rx + 125, 174, 44, Math.PI * 0.08, Math.PI * 1.12, ACCENT_VIOLET, 4)
      g.drawLine(rx + 82, 174, rx + 168, 174, '#e2e8f0', 2)
      g.drawMonoText('HDG -90', rx + 82, 248, '#cbd5e1', 2)

      // Signal equalizer bars (crisp thin columns)
      ;[36, 58, 44, 76, 56, 86, 68, 48, 72, 42].forEach((bh, i) => {
        g.fillRect(rx + 24 + i * 20, 384 - bh, 12, bh, i >= 6 ? ACCENT_VIOLET : ACCENT_CYAN)
      })
      g.drawLine(rx + 20, 388, rx + rw - 20, 388, '#2b3e5e', 2)

      // Hairline diagonal hatch + DEPLOY button
      for (let s = 0; s < 14; s++) g.drawLine(rx + 22 + s * 15, 426, rx + 30 + s * 15, 404, ACCENT_VIOLET, 3)
      g.fillRect(rx + 20, 442, rw - 40, 54, ACCENT_VIOLET)
      g.drawMonoText('DEPLOY', rx + 68, 456, '#ffffff', 3)

      // Bottom ticker bar
      g.fillRect(12, 526, 1000, 36, '#0d1320')
      for (let b = 0; b < 32; b++) g.fillRect(28 + b * 10, 536, b % 3 === 0 ? 5 : 2, 16, ACCENT_CYAN)
      g.drawMonoText('SKYTRACK // TAC-OS', 392, 536, '#94a3b8', 2)
      g.fillRect(850, 536, 142, 16, ACCENT_VIOLET)
    })
  )
}

/**
 * Razor-sharp 512×1024 SpyHunter Field Link Mobile HUD in #7357ff violet + crisp line art.
 */
function buildTacticalMobileHudTexture(tracker: ResourceTracker): THREE.Texture {
  return configureCrispTexture(
    createProceduralGraphic(tracker, 512, 1024, g => {
      g.clear('#090d16')
      g.strokeRect(10, 10, 492, 1004, '#22334f', 3)
      const br = 44
      for (const [cx, cy, dx, dy] of [
        [12, 12, 1, 1],
        [500, 12, -1, 1],
        [12, 1012, 1, -1],
        [500, 1012, -1, -1],
      ]) {
        g.drawLine(cx, cy, cx + dx * br, cy, ACCENT_VIOLET, 6)
        g.drawLine(cx, cy, cx, cy + dy * br, ACCENT_VIOLET, 6)
      }

      g.fillRect(176, 32, 160, 26, '#03060b')
      g.fillRect(36, 88, 212, 48, ACCENT_VIOLET)
      g.drawMonoText('LNK//02', 64, 100, '#ffffff', 3)
      g.drawCircle(444, 112, 14, ACCENT_CYAN, true)

      for (let i = 0; i <= 22; i++) {
        const tx = 36 + i * 20
        g.drawLine(tx, i % 5 === 0 ? 160 : 174, tx, 188, i % 5 === 0 ? ACCENT_CYAN : '#2d4163', 3)
      }

      const cx = 256
      const cy = 416
      g.drawCircle(cx, cy, 188, '#1b2c47', false, 3)
      g.drawTicks(cx, cy, 168, 192, 36, '#3b5680', 2)
      g.drawArc(cx, cy, 158, -Math.PI * 0.85, -Math.PI * 0.15, ACCENT_CYAN, 7)
      g.drawArc(cx, cy, 158, Math.PI * 0.12, Math.PI * 0.72, ACCENT_CYAN, 7)
      g.drawArc(cx, cy, 122, -Math.PI * 0.15, Math.PI * 0.92, ACCENT_VIOLET, 7)
      g.drawLine(cx - 204, cy, cx - 88, cy, '#2c466e', 2)
      g.drawLine(cx + 88, cy, cx + 204, cy, '#2c466e', 2)
      g.drawLine(cx, cy - 204, cx, cy - 88, '#2c466e', 2)
      g.drawLine(cx, cy + 88, cx, cy + 204, '#2c466e', 2)

      // Minimal crisp quadcopter lock glyph
      g.drawLine(cx - 56, cy - 56, cx + 56, cy + 56, '#f1f5f9', 6)
      g.drawLine(cx + 56, cy - 56, cx - 56, cy + 56, '#f1f5f9', 6)
      g.fillRect(cx - 28, cy - 36, 56, 72, ACCENT_VIOLET)
      g.drawCircle(cx - 56, cy - 56, 26, ACCENT_CYAN, false, 5)
      g.drawCircle(cx + 56, cy - 56, 26, ACCENT_CYAN, false, 5)
      g.drawCircle(cx - 56, cy + 56, 26, ACCENT_CYAN, false, 5)
      g.drawCircle(cx + 56, cy + 56, 26, ACCENT_CYAN, false, 5)

      // Segmented sync progress meter
      g.fillRect(36, 654, 440, 146, '#0d1422')
      g.strokeRect(36, 654, 440, 146, '#283d60', 2)
      g.drawMonoText('SYNC 84%', 62, 682, '#e2e8f0', 4)
      for (let i = 0; i < 16; i++) {
        g.fillRect(62 + i * 24, 738, 16, 36, i < 13 ? ACCENT_VIOLET : '#1d2b42')
      }

      for (let s = 0; s < 16; s++) g.drawLine(46 + s * 27, 848, 60 + s * 27, 822, ACCENT_VIOLET, 4)

      g.fillRect(36, 870, 440, 108, ACCENT_VIOLET)
      g.drawMonoText('LAUNCH', 138, 906, '#ffffff', 5)
    })
  )
}

function buildTacticalChipTexture(tracker: ResourceTracker, violetMode: boolean): THREE.Texture {
  return configureCrispTexture(
    createProceduralGraphic(tracker, 256, 320, g => {
      g.clear('#090d16')
      const col = violetMode ? ACCENT_VIOLET : ACCENT_CYAN
      g.strokeRect(6, 6, 244, 308, col, 4)
      g.fillRect(6, 6, 244, 44, col)
      g.drawMonoText(violetMode ? 'VEC' : 'RF', 26, 17, '#ffffff', 3)
      if (violetMode) {
        g.drawCircle(128, 180, 76, '#223552', false, 3)
        g.drawLine(48, 248, 112, 136, ACCENT_VIOLET_SOFT, 6)
        g.drawLine(112, 136, 188, 184, ACCENT_CYAN, 6)
        g.drawLine(188, 184, 208, 96, ACCENT_CYAN, 6)
        g.drawCircle(112, 136, 12, ACCENT_VIOLET, true)
        g.drawCircle(188, 184, 12, ACCENT_CYAN, true)
      } else {
        ;[64, 132, 96, 172, 120, 148].forEach((h, i) => {
          g.fillRect(32 + i * 32, 276 - h, 20, h, i === 3 ? ACCENT_VIOLET : ACCENT_CYAN)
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
  emissiveIntensity = 0.85
): THREE.MeshPhysicalMaterial {
  const base = ctx.mat(slotId) as THREE.MeshPhysicalMaterial
  const mat = base.clone()
  mat.color.set('#ffffff')
  mat.map = tex
  mat.emissive.set('#ffffff')
  mat.emissiveMap = tex
  mat.emissiveIntensity = emissiveIntensity
  mat.roughness = 0.24
  mat.metalness = 0.04
  mat.needsUpdate = true
  return ctx.tracker.m(mat)
}

function addSideArmorDetails(
  ctx: BuildContext,
  parent: THREE.Group,
  width: number,
  depth: number,
  midY: number,
  accentMat: THREE.Material
): void {
  const ventGeom = ctx.tracker.g(new THREE.BoxGeometry(0.014, 0.004, 0.0025))
  const ventMat = ctx.mat('platform-plinth')

  for (const sideZ of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const vent = new THREE.Mesh(ventGeom, ventMat)
      vent.position.set(-width * 0.28 + i * 0.02, midY, sideZ * (depth * 0.5 + 0.0008))
      parent.add(vent)
    }
  }

  // Crisp violet recessed hatch tab on front-right edge
  const tab = new THREE.Mesh(
    ctx.tracker.g(new THREE.BoxGeometry(0.042, 0.008, 0.0036)),
    accentMat
  )
  tab.position.set(width * 0.24, midY, depth * 0.5 + 0.0012)
  parent.add(tab)
}

/**
 * Builds the signature Cassette-Futurism Frosted Polycarbonate Platform:
 * - Opaque dark graphite internal chassis + twin cooling fin blocks + glowing violet bus bars
 * - Crisp milky translucent outer frosted shell (`opacity: 0.56`, NO downsampled blur!) revealing internals
 * - Top 1024px razor-sharp light drafting line-art deck plate (`PlaneGeometry` exact [0..1] UVs)
 */
function buildFrostedSciFiPlatform(
  ctx: BuildContext,
  name: string,
  width: number,
  depth: number,
  topY: number,
  unitCode: string,
  trimMat: THREE.Material,
  deckTexOverride?: THREE.Texture
): THREE.Group {
  const g = new THREE.Group()
  g.name = name

  const cornerR = 0.0055
  const plinthH = 0.011
  const slabH = Math.max(0.015, topY - plinthH)

  // Grounded dark graphite base plinth (minY = 0)
  const plinth = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, width * 0.92, plinthH, depth * 0.92, cornerR, 1, 8),
    ctx.mat('platform-plinth')
  )
  plinth.position.y = plinthH * 0.5
  plinth.castShadow = true
  plinth.receiveShadow = true
  g.add(plinth)

  // === INTERNAL HARDWARE CORE (visible crisp & sharp through frosted milky shell!) ===
  const coreY = plinthH + slabH * 0.44
  const corePlate = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, width * 0.84, slabH * 0.52, depth * 0.84, cornerR * 0.6, 1, 8),
    ctx.mat('internal-pcb')
  )
  corePlate.position.y = coreY
  g.add(corePlate)

  // Internal brushed steel heatsink ribs & dark capacitor modules
  const ribGeom = ctx.tracker.g(new THREE.BoxGeometry(width * 0.34, slabH * 0.34, 0.008))
  for (let i = -2; i <= 2; i++) {
    const rib = new THREE.Mesh(ribGeom, ctx.mat('metal-steel'))
    rib.position.set(-width * 0.18, coreY + 0.001, i * 0.028)
    g.add(rib)
  }

  // Internal glowing violet power buses radiating softly under the translucent milky casing
  const busLong = ctx.tracker.g(new THREE.BoxGeometry(width * 0.72, 0.0036, 0.006))
  for (const bz of [-depth * 0.32, depth * 0.32]) {
    const bus = new THREE.Mesh(busLong, ctx.mat('internal-glow'))
    bus.position.set(0, plinthH + slabH * 0.62, bz)
    g.add(bus)
  }

  // === FROSTED TRANSLUCENT MILKY POLYCARBONATE OUTER SHELL (crisp, zero downsampled blur!) ===
  const frostedShell = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, width, slabH, depth, cornerR, 2, 10),
    ctx.mat('frosted-polycarbonate')
  )
  frostedShell.position.y = plinthH + slabH * 0.5
  frostedShell.castShadow = true
  frostedShell.receiveShadow = true
  frostedShell.renderOrder = 2
  g.add(frostedShell)

  // Thin dark horizontal chassis seam band around mid-slab
  const seamBand = new THREE.Mesh(
    createSharpFrameGeometry(
      ctx.tracker,
      width + 0.0016,
      depth + 0.0016,
      cornerR + 0.0005,
      width - 0.003,
      depth - 0.003,
      cornerR * 0.5,
      0.0022,
      0.0002
    ),
    ctx.mat('platform-plinth')
  )
  seamBand.position.y = plinthH + slabH * 0.28
  g.add(seamBand)

  // Razor-thin recessed perimeter trim ring (exact SkyTrack #7357ff violet!)
  const trimRing = new THREE.Mesh(
    createSharpFrameGeometry(
      ctx.tracker,
      width - 0.01,
      depth - 0.01,
      Math.max(0.002, cornerR - 0.001),
      width - 0.017,
      depth - 0.017,
      Math.max(0.002, cornerR - 0.002),
      0.0028,
      0.0003
    ),
    trimMat
  )
  trimRing.position.y = topY - 0.0002
  g.add(trimRing)

  // Crisp dark recessed bezel frame carving deck contrast from frosted white shell
  const deckBezel = new THREE.Mesh(
    createSharpFrameGeometry(
      ctx.tracker,
      width - 0.017,
      depth - 0.017,
      Math.max(0.002, cornerR - 0.0018),
      width - 0.025,
      depth - 0.025,
      0.002,
      0.0032,
      0.0003
    ),
    ctx.mat('platform-plinth')
  )
  deckBezel.position.y = topY + 0.0004
  g.add(deckBezel)

  // Backing plate + razor-sharp 1024px PlaneGeometry line-art deck graphic (exact [0..1] UVs)
  const deckTex = deckTexOverride ?? buildLineArtDeckTexture(ctx.tracker, unitCode)
  const baseDeckMat = ctx.mat('platform-deck') as THREE.MeshPhysicalMaterial
  const deckMat = baseDeckMat.clone()
  deckMat.color.set('#ffffff')
  deckMat.map = deckTex
  deckMat.roughness = 0.62
  deckMat.metalness = 0.02
  deckMat.needsUpdate = true
  ctx.tracker.m(deckMat)

  const deck = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, width - 0.02, 0.0022, depth - 0.02, 0.003, 1, 8),
    ctx.mat('platform-deck')
  )
  deck.position.y = topY + 0.0004
  deck.receiveShadow = true
  g.add(deck)

  const deckGraphic = new THREE.Mesh(
    ctx.tracker.g(new THREE.PlaneGeometry(width - 0.024, depth - 0.024)),
    deckMat
  )
  deckGraphic.rotation.x = -Math.PI / 2
  deckGraphic.position.y = topY + 0.0017
  deckGraphic.receiveShadow = true
  g.add(deckGraphic)

  addSideArmorDetails(ctx, g, width, depth, plinthH + slabH * 0.64, trimMat)

  // Four sharp hexagonal machined corner bolts
  const boltGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0036, 0.0038, 0.003, 6))
  const boltMat = ctx.mat('metal-steel')
  const bx = width * 0.5 - 0.017
  const bz = depth * 0.5 - 0.017
  for (const [cx, cz] of [
    [-bx, -bz],
    [bx, -bz],
    [-bx, bz],
    [bx, bz],
  ]) {
    const bolt = new THREE.Mesh(boltGeom, boltMat)
    bolt.position.set(cx, topY + 0.002, cz)
    g.add(bolt)
  }

  return g
}

function buildDesktopMonitorAssembly(ctx: BuildContext): THREE.Group {
  const g = new THREE.Group()
  g.name = 'desktop_monitor_assembly'

  // Translucent frosted foot with internal graphite plate & violet LED accent strip
  const footCore = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.082, 0.005, 0.05, 0.003, 1, 6),
    ctx.mat('internal-pcb')
  )
  footCore.position.set(0, 0.003, -0.028)
  g.add(footCore)

  const baseFoot = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.104, 0.01, 0.07, 0.004, 1, 8),
    ctx.mat('frosted-polycarbonate')
  )
  baseFoot.position.set(0, 0.003, -0.028)
  baseFoot.castShadow = true
  baseFoot.receiveShadow = true
  baseFoot.renderOrder = 2
  g.add(baseFoot)

  const footStrip = new THREE.Mesh(
    ctx.tracker.g(new THREE.BoxGeometry(0.036, 0.0028, 0.005)),
    ctx.mat('accent-violet')
  )
  footStrip.position.set(0, 0.0082, 0.002)
  g.add(footStrip)

  const neck = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.04, 0.082, 0.016, 0.003, 1, 8),
    ctx.mat('platform-plinth')
  )
  neck.position.set(0, 0.044, -0.044)
  neck.rotation.x = 0.06
  neck.castShadow = true
  g.add(neck)

  const hinge = new THREE.Mesh(
    ctx.tracker.g(new THREE.CylinderGeometry(0.012, 0.012, 0.048, 24)),
    ctx.mat('metal-steel')
  )
  hinge.rotation.z = Math.PI / 2
  hinge.position.set(0, 0.082, -0.038)
  g.add(hinge)

  const head = new THREE.Group()
  head.position.set(0, 0.12, -0.028)
  head.rotation.x = -0.05

  const monW = 0.236
  const monH = 0.142
  const monD = 0.016

  // Internal dark chassis frame visible through frosted monitor housing
  const monCore = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, monW - 0.014, monH - 0.014, monD - 0.005, 0.003, 1, 8),
    ctx.mat('internal-pcb')
  )
  head.add(monCore)

  // Frosted milky polycarbonate monitor outer shell
  const shell = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, monW, monH, monD, 0.004, 2, 10),
    ctx.mat('frosted-polycarbonate')
  )
  shell.castShadow = true
  shell.receiveShadow = true
  shell.renderOrder = 2
  head.add(shell)

  // Bold #7357ff violet side jog dial knob
  const sideDial = new THREE.Mesh(
    ctx.tracker.g(new THREE.CylinderGeometry(0.012, 0.012, 0.008, 24)),
    ctx.mat('accent-violet')
  )
  sideDial.rotation.z = Math.PI / 2
  sideDial.position.set(monW * 0.5 + 0.003, 0.016, 0)
  head.add(sideDial)

  // Rear heatsink box + crisp spec barcode decal
  const rearBox = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, monW * 0.62, monH * 0.56, 0.01, 0.003, 1, 8),
    ctx.mat('platform-plinth')
  )
  rearBox.position.z = -monD * 0.5 - 0.004
  head.add(rearBox)

  const decalTex = buildRearSpecDecalTexture(ctx.tracker)
  const decalMat = ctx.tracker.m(
    (ctx.mat('platform-deck') as THREE.MeshPhysicalMaterial).clone()
  )
  decalMat.color.set('#ffffff')
  decalMat.map = decalTex
  decalMat.needsUpdate = true
  const rearDecal = new THREE.Mesh(ctx.tracker.g(new THREE.PlaneGeometry(0.092, 0.046)), decalMat)
  rearDecal.rotation.y = Math.PI
  rearDecal.position.set(0, 0, -monD * 0.5 - 0.0094)
  head.add(rearDecal)

  // Dark matte bezel frame
  const bezel = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, monW - 0.01, monH - 0.01, 0.004, 0.0025, 1, 8),
    ctx.mat('platform-plinth')
  )
  bezel.position.z = monD * 0.5 - 0.0005
  head.add(bezel)

  // Razor-sharp 1024×576 SpyHunter Tactical HUD screen
  const screenTex = buildTacticalMissionHudTexture(ctx.tracker)
  const screenMat = bindScreenTexture(ctx, 'desktop-screen', screenTex, 0.92)
  const screen = new THREE.Mesh(
    ctx.tracker.g(new THREE.PlaneGeometry(monW - 0.02, monH - 0.02)),
    screenMat
  )
  screen.position.z = monD * 0.5 + 0.0018
  head.add(screen)

  g.add(head)

  // Frosted industrial keyboard with violet accent key
  const kbCore = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.118, 0.004, 0.036, 0.002, 1, 6),
    ctx.mat('internal-pcb')
  )
  kbCore.position.set(-0.008, 0.003, 0.056)
  g.add(kbCore)

  const kb = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.132, 0.009, 0.046, 0.003, 1, 8),
    ctx.mat('frosted-polycarbonate')
  )
  kb.position.set(-0.008, 0.0035, 0.056)
  kb.castShadow = true
  kb.receiveShadow = true
  kb.renderOrder = 2
  g.add(kb)

  const keyBlock = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.118, 0.0035, 0.034, 0.002, 1, 6),
    ctx.mat('platform-plinth')
  )
  keyBlock.position.set(-0.008, 0.0085, 0.056)
  g.add(keyBlock)

  const accentKey = new THREE.Mesh(
    ctx.tracker.g(new THREE.BoxGeometry(0.014, 0.0042, 0.012)),
    ctx.mat('accent-violet')
  )
  accentKey.position.set(0.04, 0.009, 0.062)
  g.add(accentKey)

  // Sharp frosted mouse with violet scroll wheel
  const mouse = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.028, 0.01, 0.044, 0.004, 1, 8),
    ctx.mat('frosted-polycarbonate')
  )
  mouse.position.set(0.086, 0.004, 0.056)
  mouse.castShadow = true
  mouse.renderOrder = 2
  g.add(mouse)

  const wheel = new THREE.Mesh(
    ctx.tracker.g(new THREE.BoxGeometry(0.004, 0.003, 0.012)),
    ctx.mat('accent-violet')
  )
  wheel.position.set(0.086, 0.0092, 0.046)
  g.add(wheel)

  // Rear compact I/O power dock + arched umbilical link cable into monitor neck
  const ioDock = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.068, 0.012, 0.026, 0.003, 1, 8),
    ctx.mat('platform-plinth')
  )
  ioDock.position.set(-0.072, 0.006, -0.056)
  ioDock.castShadow = true
  g.add(ioDock)

  for (const [lx, slot] of [
    [-0.088, 'accent-cyan'],
    [-0.078, 'accent-violet'],
  ] as const) {
    const pip = new THREE.Mesh(
      ctx.tracker.g(new THREE.BoxGeometry(0.005, 0.0026, 0.004)),
      ctx.mat(slot)
    )
    pip.position.set(lx, 0.0128, -0.052)
    g.add(pip)
  }

  const cableCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.042, 0.008, -0.056),
    new THREE.Vector3(-0.028, 0.018, -0.068),
    new THREE.Vector3(-0.012, 0.028, -0.048),
  ])
  const cable = new THREE.Mesh(
    ctx.tracker.g(new THREE.TubeGeometry(cableCurve, 20, 0.0026, 12, false)),
    ctx.mat('metal-steel')
  )
  g.add(cable)

  return g
}

function buildMobileRelayHub(ctx: BuildContext, showHudChips: boolean): {
  group: THREE.Group
  glassNodes: THREE.Object3D[]
} {
  const g = new THREE.Group()
  g.name = 'mobile_relay_hub'
  const glassNodes: THREE.Object3D[] = []

  // Internal graphite core under frosted dock plinth
  const dockCore = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.148, 0.008, 0.138, 0.003, 1, 8),
    ctx.mat('internal-pcb')
  )
  dockCore.position.y = 0.0065
  g.add(dockCore)

  const dockPlinth = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.184, 0.015, 0.172, 0.005, 1, 8),
    ctx.mat('frosted-polycarbonate')
  )
  dockPlinth.position.y = 0.0075
  dockPlinth.castShadow = true
  dockPlinth.receiveShadow = true
  dockPlinth.renderOrder = 2
  g.add(dockPlinth)

  // Razor-thin cyan perimeter collar ring
  const dockRing = new THREE.Mesh(
    createSharpFrameGeometry(ctx.tracker, 0.172, 0.16, 0.004, 0.162, 0.15, 0.003, 0.0026, 0.0003),
    ctx.mat('accent-cyan')
  )
  dockRing.position.y = 0.0152
  g.add(dockRing)

  const cradleBase = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.088, 0.017, 0.07, 0.004, 1, 8),
    ctx.mat('platform-plinth')
  )
  cradleBase.position.set(0, 0.021, 0.006)
  cradleBase.castShadow = true
  g.add(cradleBase)

  const phonePivot = new THREE.Group()
  phonePivot.position.set(0, 0.09, 0.0)
  phonePivot.rotation.x = -0.2

  const pW = 0.076
  const pH = 0.14
  const pD = 0.012

  const phoneCore = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, pW - 0.01, pH - 0.01, pD - 0.004, 0.003, 1, 8),
    ctx.mat('internal-pcb')
  )
  phonePivot.add(phoneCore)

  const phoneBody = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, pW, pH, pD, 0.0045, 2, 10),
    ctx.mat('frosted-polycarbonate')
  )
  phoneBody.castShadow = true
  phoneBody.receiveShadow = true
  phoneBody.renderOrder = 2
  phonePivot.add(phoneBody)

  const phoneEdge = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, pW + 0.0022, pH + 0.0022, pD * 0.56, 0.0048, 1, 8),
    ctx.mat('platform-plinth')
  )
  phonePivot.add(phoneEdge)

  const sideBtn = new THREE.Mesh(
    ctx.tracker.g(new THREE.BoxGeometry(0.004, 0.024, 0.006)),
    ctx.mat('accent-violet')
  )
  sideBtn.position.set(pW * 0.5 + 0.002, 0.018, 0)
  phonePivot.add(sideBtn)

  const camIsland = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.028, 0.034, 0.006, 0.003, 1, 8),
    ctx.mat('platform-plinth')
  )
  camIsland.position.set(-0.016, 0.042, -pD * 0.5 - 0.0025)
  phonePivot.add(camIsland)

  const mobileTex = buildTacticalMobileHudTexture(ctx.tracker)
  const mobileMat = bindScreenTexture(ctx, 'mobile-screen', mobileTex, 0.94)
  const mobileScreen = new THREE.Mesh(
    ctx.tracker.g(new THREE.PlaneGeometry(pW - 0.01, pH - 0.012)),
    mobileMat
  )
  mobileScreen.position.z = pD * 0.5 + 0.0008
  phonePivot.add(mobileScreen)

  const phoneGlass = new THREE.Mesh(
    ctx.tracker.g(new THREE.PlaneGeometry(pW - 0.006, pH - 0.008)),
    ctx.mat('glass-shell')
  )
  phoneGlass.position.z = pD * 0.5 + 0.0018
  glassNodes.push(phoneGlass)
  phonePivot.add(phoneGlass)

  g.add(phonePivot)

  const antX = 0.056
  const antZ = -0.054
  const mastBase = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.022, 0.018, 0.022, 0.003, 1, 8),
    ctx.mat('platform-plinth')
  )
  mastBase.position.set(antX, 0.022, antZ)
  g.add(mastBase)

  const mast = new THREE.Mesh(
    ctx.tracker.g(new THREE.CylinderGeometry(0.0038, 0.0056, 0.096, 20)),
    ctx.mat('metal-steel')
  )
  mast.position.set(antX, 0.068, antZ)
  mast.castShadow = true
  g.add(mast)

  const beaconTip = new THREE.Mesh(
    ctx.tracker.g(new THREE.OctahedronGeometry(0.009, 0)),
    ctx.mat('accent-violet')
  )
  beaconTip.position.set(antX, 0.12, antZ)
  g.add(beaconTip)

  for (const arcR of [0.022, 0.036]) {
    const arc = new THREE.Mesh(
      ctx.tracker.g(new THREE.TorusGeometry(arcR, 0.0018, 8, 28, Math.PI * 0.68)),
      ctx.mat('accent-cyan')
    )
    arc.position.set(antX, 0.12, antZ)
    arc.rotation.z = Math.PI * 0.16
    arc.rotation.y = -0.35
    g.add(arc)
  }

  // Sleek outer concentric halo arc framing terminal + antenna for elevated silhouette
  const haloArc = new THREE.Mesh(
    ctx.tracker.g(new THREE.TorusGeometry(0.078, 0.0016, 10, 48, Math.PI * 0.92)),
    ctx.mat('accent-violet')
  )
  haloArc.position.set(0, 0.086, -0.042)
  haloArc.rotation.z = Math.PI * 0.04
  g.add(haloArc)

  if (showHudChips) {
    const chipSpecs: Array<{ x: number; z: number; rotY: number; violet: boolean }> = [
      { x: -0.074, z: 0.028, rotY: 0.24, violet: true },
      { x: 0.076, z: 0.028, rotY: -0.24, violet: false },
    ]
    for (const spec of chipSpecs) {
      const sign = Math.sign(spec.x)
      const collar = new THREE.Mesh(
        createRoundedExtrudeBox(ctx.tracker, 0.016, 0.007, 0.016, 0.002, 1, 6),
        ctx.mat('accent-violet')
      )
      collar.position.set(spec.x - sign * 0.014, 0.018, spec.z)
      g.add(collar)

      // Angled cantilevered brushed-steel support arm
      const armCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(spec.x - sign * 0.014, 0.02, spec.z),
        new THREE.Vector3(spec.x - sign * 0.01, 0.046, spec.z),
        new THREE.Vector3(spec.x, 0.056, spec.z),
      ])
      const arm = new THREE.Mesh(
        ctx.tracker.g(new THREE.TubeGeometry(armCurve, 12, 0.0028, 12, false)),
        ctx.mat('metal-steel')
      )
      g.add(arm)

      const chipPivot = new THREE.Group()
      chipPivot.position.set(spec.x, 0.08, spec.z)
      chipPivot.rotation.y = spec.rotY

      const chipFrame = new THREE.Mesh(
        createRoundedExtrudeBox(ctx.tracker, 0.042, 0.054, 0.0045, 0.002, 1, 6),
        ctx.mat('platform-plinth')
      )
      chipPivot.add(chipFrame)

      const chipTex = buildTacticalChipTexture(ctx.tracker, spec.violet)
      const chipMat = bindScreenTexture(
        ctx,
        spec.violet ? 'desktop-screen' : 'mobile-screen',
        chipTex,
        0.92
      )
      const chipFace = new THREE.Mesh(
        ctx.tracker.g(new THREE.PlaneGeometry(0.036, 0.048)),
        chipMat
      )
      chipFace.position.z = 0.0026
      chipPivot.add(chipFace)

      g.add(chipPivot)
    }
  }

  return { group: g, glassNodes }
}

function buildStreamPathway(
  ctx: BuildContext,
  name: string,
  pts: THREE.Vector3[],
  arrowFracs: number[],
  pierFracs: number[],
  coreSlot: 'accent-violet' | 'accent-cyan',
  railSlot: 'accent-cyan' | 'accent-violet'
): THREE.Group {
  const g = new THREE.Group()
  g.name = name

  const ribbonW = 0.044
  const ribbonH = 0.014

  // Dark graphite armored conduit channel
  const channel = new THREE.Mesh(
    createRibbonStripFromPoints(ctx.tracker, pts, ribbonW, ribbonH),
    ctx.mat('conduit-dark')
  )
  channel.castShadow = true
  channel.receiveShadow = true
  g.add(channel)

  // Razor-thin luminous side guide rails
  const railOffset = ribbonW * 0.43
  const up = new THREE.Vector3(0, 1, 0)
  for (const side of [-1, 1]) {
    const railPts = pts.map((p, i) => {
      const prev = pts[Math.max(0, i - 1)]
      const next = pts[Math.min(pts.length - 1, i + 1)]
      const t = new THREE.Vector3().subVectors(next, prev).normalize()
      const right = new THREE.Vector3().crossVectors(up, t).normalize()
      return p
        .clone()
        .addScaledVector(right, side * railOffset)
        .add(new THREE.Vector3(0, ribbonH * 0.5 + 0.0012, 0))
    })
    const rail = new THREE.Mesh(
      createRibbonStripFromPoints(ctx.tracker, railPts, 0.0036, 0.0028),
      ctx.mat(railSlot)
    )
    g.add(rail)
  }

  // Segmented pulse dash bars running atop center instead of flat single bar
  const pulseGeom = ctx.tracker.g(new THREE.BoxGeometry(0.0072, 0.0026, 0.016))
  const pulseMat = ctx.mat(coreSlot)
  const pulseCount = Math.max(4, Math.round(pts.length * 0.42))
  for (let i = 1; i < pulseCount; i++) {
    const f = i / pulseCount
    if (arrowFracs.some(af => Math.abs(af - f) < 0.085)) continue
    const { point, tangent } = samplePolylineAt(pts, f)
    const seg = new THREE.Mesh(pulseGeom, pulseMat)
    seg.position.set(point.x, point.y + ribbonH * 0.5 + 0.0014, point.z)
    const r = new THREE.Vector3().crossVectors(up, tangent).normalize()
    const u = new THREE.Vector3().crossVectors(tangent, r).normalize()
    seg.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(r, u, tangent))
    g.add(seg)
  }

  // Armored flange collars where conduit enters/exits platform walls
  const startInfo = samplePolylineAt(pts, 0.025)
  const endInfo = samplePolylineAt(pts, 0.975)
  addConduitCollarAt(g, ctx.tracker, startInfo.point, startInfo.tangent, ribbonW, ribbonH, ctx.mat('platform-plinth'), ctx.mat(railSlot))
  addConduitCollarAt(g, ctx.tracker, endInfo.point, endInfo.tangent, ribbonW, ribbonH, ctx.mat('platform-plinth'), ctx.mat(railSlot))

  // Sharp extruded directional chevron arrows seated flush into conduit top surface
  const arrowGeom = createChevronArrowGeometry(ctx.tracker, 0.026, 0.028, 0.0046)
  const arrowMat = ctx.mat(coreSlot)
  for (const frac of arrowFracs) {
    addRibbonArrowAt(g, pts, frac, arrowGeom, arrowMat, ribbonH * 0.5 + 0.0018)
  }

  // Grounded chamfered industrial support piers
  const pierMat = ctx.mat('platform-deck')
  const footMat = ctx.mat('platform-plinth')
  for (const frac of pierFracs) {
    const { point } = samplePolylineAt(pts, frac)
    addSupportPier(g, ctx.tracker, point.x, point.z, point.y - ribbonH * 0.45, 0.0085, pierMat, footMat)
  }

  return g
}

/**
 * Remaps `mini-pro-v6.glb` meshes onto live managed Studio PBR slots matching the
 * matte charcoal-slate + ice-white motors/props + SkyTrack violet (#7357ff) gimbal finish.
 */
function applyMiniProRefMaterials(gltfScene: THREE.Group, ctx: BuildContext): void {
  const propWhite = ctx.mat('drone-prop-white')
  const graphite = ctx.mat('drone-graphite')
  const gimbalViolet = ctx.mat('drone-gimbal-violet')
  const lensDark = ctx.mat('drone-lens-dark')

  const GIMBAL_MESHES = new Set(['body_18', 'body_15', 'body_17', 'body_25'])
  const LENS_MESHES = new Set(['body_21', 'body_23', 'body_50', 'body_40', 'body_41', 'body_31'])

  gltfScene.traverse(obj => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    const name = mesh.name || ''
    const parentName = mesh.parent?.name || ''
    const isPropGroup = parentName.startsWith('prop') || name.startsWith('prop')

    if (isPropGroup) {
      mesh.material = propWhite
    } else if (GIMBAL_MESHES.has(name)) {
      mesh.material = gimbalViolet
    } else if (LENS_MESHES.has(name)) {
      mesh.material = lensDark
    } else {
      mesh.material = graphite
    }
    mesh.castShadow = true
    mesh.receiveShadow = true
  })
}

export const skytrackPipelineProDefinition: ObjectDefinition = {
  id: 'skytrack-pipeline-pro',
  name: 'SkyTrack Pipeline Diorama (Pro Edition)',
  category: 'Architecture Diorama',
  defaultDimensionsMm: [765, 237, 725],
  defaultView: {
    azimuthDeg: 42,
    elevationDeg: 29,
    blueprintCode: 'SKYTRACK_PRO_04',
  },
  materialSlots: [
    {
      id: 'drone-graphite',
      label: 'Drone Carbon Slate Body',
      preset: 'matte-polymer',
      color: '#2a303a',
      metalness: 0.0,
      roughness: 0.22,
      grainScale: 3,
    },
    {
      id: 'drone-prop-white',
      label: 'Drone Motors & Propellers',
      preset: 'matte-polymer',
      color: '#7c49e0',
      metalness: 0.04,
      roughness: 0.02,
      grainScale: 6,
    },
    {
      id: 'drone-gimbal-violet',
      label: 'Drone Gimbal Camera Pod',
      preset: 'gloss-polymer',
      color: '#7357ff',
      metalness: 0.08,
      roughness: 0.14,
      clearcoat: 0.65,
      clearcoatRoughness: 0.08,
    },
    {
      id: 'drone-lens-dark',
      label: 'Drone Optical Lenses',
      preset: 'coated-glass',
      color: '#11161f',
      metalness: 0.12,
      roughness: 0.06,
      clearcoat: 0.9,
    },
    {
      id: 'frosted-polycarbonate',
      label: 'Frosted Polycarbonate Shell',
      preset: 'matte-polymer',
      color: '#edf1f7',
      metalness: 0.02,
      roughness: 0.2,
      opacity: 0.56,
      clearcoat: 0.55,
      clearcoatRoughness: 0.14,
      grainScale: 1,
    },
    {
      id: 'internal-pcb',
      label: 'Internal Hardware Core',
      preset: 'anodized-aluminum',
      color: '#161b24',
      metalness: 0.48,
      roughness: 0.36,
      grainScale: 4,
    },
    {
      id: 'internal-glow',
      label: 'Internal Violet Bus Glow',
      preset: 'emissive-led',
      color: '#7c49e0',
      emissive: '#7c49e0',
      emissiveIntensity: 0.95,
    },
    {
      id: 'platform-plinth',
      label: 'Anodized Graphite Chassis',
      preset: 'anodized-aluminum',
      color: '#161b24',
      metalness: 0.42,
      roughness: 0.34,
      grainScale: 5,
    },
    {
      id: 'platform-deck',
      label: 'Drafting Line-Art Deck',
      preset: 'matte-polymer',
      color: '#e4e9f2',
      metalness: 0.02,
      roughness: 0.48,
      grainScale: 1,
    },
    {
      id: 'conduit-dark',
      label: 'Armored Conduit Channel',
      preset: 'anodized-aluminum',
      color: '#1c222d',
      metalness: 0.46,
      roughness: 0.3,
      grainScale: 5,
    },
    {
      id: 'accent-violet',
      label: 'SkyTrack Violet Accent',
      preset: 'gloss-polymer',
      color: '#7c49e0',
      roughness: 0.18,
      metalness: 0.06,
      clearcoat: 0.6,
      emissive: '#6436cc',
      emissiveIntensity: 0.2,
    },
    {
      id: 'accent-cyan',
      label: 'Tactical HUD Cyan Accent',
      preset: 'gloss-polymer',
      color: '#38bdf8',
      roughness: 0.18,
      metalness: 0.06,
      clearcoat: 0.55,
      emissive: '#0ea5e9',
      emissiveIntensity: 0.24,
    },
    {
      id: 'metal-steel',
      label: 'Brushed Steel Hardware',
      preset: 'brushed-silver',
      color: '#9aa4b4',
      metalness: 0.88,
      roughness: 0.26,
      grainScale: 5,
    },
    {
      id: 'glass-shell',
      label: 'Optical Cover Glass',
      preset: 'clear-glass',
      color: '#d4f1ff',
      opacity: 0.14,
      roughness: 0.06,
      transmission: 0.0,
      ior: 1.48,
      thickness: 0.002,
    },
    {
      id: 'desktop-screen',
      label: 'Desktop Tactical HUD Display',
      preset: 'emissive-display',
      color: '#ffffff',
      emissive: '#ffffff',
      emissiveIntensity: 0.92,
    },
    {
      id: 'mobile-screen',
      label: 'Mobile Relay HUD Display',
      preset: 'emissive-display',
      color: '#ffffff',
      emissive: '#ffffff',
      emissiveIntensity: 0.94,
    },
  ],
  params: [
    {
      id: 'droneHoverMm',
      label: 'Drone Hover Height',
      type: 'slider',
      min: 45,
      max: 130,
      step: 5,
      defaultValue: 82,
      unit: 'mm',
    },
    {
      id: 'droneYawDeg',
      label: 'Drone Yaw Angle',
      type: 'slider',
      min: -180,
      max: 180,
      step: 5,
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
  build() {
    return {
      root: new THREE.Group(),
      parts: [],
      groundingMode: 'auto-y0',
    }
  },
  async buildAsync(ctx) {
    const hoverM = Number(ctx.params.droneHoverMm ?? 82) * 0.001
    const droneYawRad = THREE.MathUtils.degToRad(Number(ctx.params.droneYawDeg ?? -90))
    const showSignalRings = ctx.params.showSignalRings !== false
    const showHudChips = ctx.params.showHudChips !== false

    const root = new THREE.Group()
    root.name = 'skytrack_pipeline_pro_root'
    const parts: PartSpec[] = []

    // 1. Desktop Platform (Unit 01, top-right)
    const desktopPlatform = buildFrostedSciFiPlatform(
      ctx,
      'desktop_platform',
      DESKTOP_W,
      DESKTOP_D,
      DESKTOP_TOP_Y,
      '01',
      ctx.mat('accent-violet')
    )
    desktopPlatform.position.copy(P_DESKTOP)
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

    // 2. Desktop Monitor & Keyboard (aligned straight along +Z flow)
    const monitorAssembly = buildDesktopMonitorAssembly(ctx)
    monitorAssembly.position.set(P_DESKTOP.x, DESKTOP_TOP_Y, P_DESKTOP.z)
    monitorAssembly.rotation.y = 0
    root.add(monitorAssembly)
    parts.push({
      id: 'desktop-monitor',
      label: 'TACTICAL CONSOLE',
      object3D: monitorAssembly,
      technicalRole: 'solid',
      explodeOffset: [0, 0.06, -0.025],
      explodeSpace: 'world',
      guideAnchors: [[0, 0.0, -0.028]],
      calloutAnchor: [0.115, 0.14, 0.0],
    })

    // 3. Mobile Hub Platform (Unit 02, mid-left)
    const mobilePlatform = buildFrostedSciFiPlatform(
      ctx,
      'mobile_platform',
      MOBILE_W,
      MOBILE_D,
      MOBILE_BASE_TOP_Y,
      '02',
      ctx.mat('accent-cyan')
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

    // 4. Mobile Hub Device (aligned straight along +X flow toward Drone)
    const { group: mobileHub, glassNodes } = buildMobileRelayHub(ctx, showHudChips)
    mobileHub.position.set(P_MOBILE.x, MOBILE_BASE_TOP_Y, P_MOBILE.z)
    mobileHub.rotation.y = Math.PI / 2
    root.add(mobileHub)
    root.updateMatrixWorld(true)
    parts.push({
      id: 'mobile-hub-device',
      label: 'FIELD RELAY TERMINAL',
      object3D: mobileHub,
      technicalRole: 'solid',
      explodeOffset: [-0.022, 0.065, 0],
      explodeSpace: 'world',
      guideAnchors: [[0, 0.0, 0]],
      calloutAnchor: [-0.06, 0.12, 0.0],
    })

    if (glassNodes.length > 0) {
      const glassGroup = new THREE.Group()
      glassGroup.name = 'mobile_cover_glass'
      const worldMat = new THREE.Matrix4()
      for (const node of glassNodes) {
        node.updateWorldMatrix(true, false)
        worldMat.copy(node.matrixWorld)
        node.parent?.remove(node)
        node.applyMatrix4(worldMat)
        glassGroup.add(node)
      }
      root.add(glassGroup)
      parts.push({
        id: 'mobile-cover-glass',
        label: 'Mobile Cover Glass',
        object3D: glassGroup,
        technicalRole: 'transparent-shell',
        explodeOffset: [-0.022, 0.095, 0.025],
        explodeSpace: 'world',
      })
    }

    // 5. Drone Launch Pad (Unit 03, bottom-right)
    const helipadTex = buildLineArtHelipadTexture(ctx.tracker)
    const dronePad = buildFrostedSciFiPlatform(
      ctx,
      'drone_pad',
      DRONE_PAD_W,
      DRONE_PAD_D,
      DRONE_PAD_TOP_Y,
      '03',
      ctx.mat('accent-violet'),
      helipadTex
    )
    dronePad.position.copy(P_DRONE)

    // Small sharp violet rectangular corner beacons
    const beaconGeom = ctx.tracker.g(new THREE.BoxGeometry(0.011, 0.006, 0.011))
    for (const [bx, bz] of [
      [-0.122, -0.122],
      [0.122, -0.122],
      [-0.122, 0.122],
      [0.122, 0.122],
    ]) {
      const led = new THREE.Mesh(beaconGeom, ctx.mat('accent-violet'))
      led.position.set(bx, DRONE_PAD_TOP_Y + 0.004, bz)
      dronePad.add(led)
    }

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

    // 6. Stream 1: straight +Z from Desktop (01) front wall -> Mobile (02) back wall
    const stream1Pts = buildStraightBridgePoints(
      new THREE.Vector3(P_DESKTOP.x, DESKTOP_TOP_Y - 0.014, P_DESKTOP.z + DESKTOP_D * 0.5 - 0.004),
      new THREE.Vector3(P_MOBILE.x, MOBILE_BASE_TOP_Y - 0.012, P_MOBILE.z - MOBILE_D * 0.5 + 0.004),
      18
    )
    const stream1 = buildStreamPathway(
      ctx,
      'stream_desktop_to_mobile',
      stream1Pts,
      [0.32, 0.72],
      [0.5],
      'accent-violet',
      'accent-cyan'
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

    // 7. Stream 2: straight +X from Mobile (02) right wall -> Drone Pad (03) left wall
    const stream2Pts = buildStraightBridgePoints(
      new THREE.Vector3(P_MOBILE.x + MOBILE_W * 0.5 - 0.004, MOBILE_BASE_TOP_Y - 0.012, P_MOBILE.z),
      new THREE.Vector3(P_DRONE.x - DRONE_PAD_W * 0.5 + 0.004, DRONE_PAD_TOP_Y - 0.01, P_DRONE.z),
      18
    )
    const stream2 = buildStreamPathway(
      ctx,
      'stream_mobile_to_drone',
      stream2Pts,
      [0.32, 0.72],
      [0.5],
      'accent-violet',
      'accent-cyan'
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

    // 8. Tight Inner Return Loop (per user red sketch!):
    // Exits Drone Pad (03) BACK wall (-Z) -> straight back -> single 90° chamfered elbow -> enters Desktop (01) RIGHT wall (+X)
    const loopPts = buildChamferedLoopPoints(
      [
        new THREE.Vector3(P_DRONE.x, DRONE_PAD_TOP_Y - 0.01, P_DRONE.z - DRONE_PAD_D * 0.5 + 0.004),
        new THREE.Vector3(P_DRONE.x, 0, P_DESKTOP.z),
        new THREE.Vector3(P_DESKTOP.x + DESKTOP_W * 0.5 - 0.004, DESKTOP_TOP_Y - 0.014, P_DESKTOP.z),
      ],
      0.064,
      8
    )
    const streamLoop = buildStreamPathway(
      ctx,
      'stream_drone_to_desktop_loop',
      loopPts,
      [0.24, 0.52, 0.78],
      [0.26, 0.76],
      'accent-cyan',
      'accent-violet'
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

    // 9. Imported Drone Mini-Pro GLB (dead-level, centered, yaw -90°)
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

    applyMiniProRefMaterials(gltfScene, ctx)

    // Micro-LED status pips on top avionics stack deck
    for (const [lx, slot] of [
      [-0.012, 'accent-cyan'],
      [0.012, 'accent-violet'],
    ] as const) {
      const pip = new THREE.Mesh(
        ctx.tracker.g(new THREE.BoxGeometry(0.0045, 0.0028, 0.0045)),
        ctx.mat(slot)
      )
      pip.position.set(lx, 0.056, 0.014)
      dronePivot.add(pip)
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

    // 10. Takeoff Uplink Column & Thin Line-Art Signal Rings
    const columnGroup = new THREE.Group()
    columnGroup.name = 'drone_flight_column'
    const beamH = hoverM + 0.012
    const beam = new THREE.Mesh(
      ctx.tracker.g(new THREE.CylinderGeometry(0.009, 0.015, beamH, 36)),
      ctx.mat('glass-shell')
    )
    beam.position.set(P_DRONE.x, DRONE_PAD_TOP_Y + beamH * 0.5 - 0.002, P_DRONE.z)
    columnGroup.add(beam)

    const spine = new THREE.Mesh(
      ctx.tracker.g(new THREE.CylinderGeometry(0.002, 0.002, beamH, 36)),
      ctx.mat('accent-cyan')
    )
    spine.position.set(P_DRONE.x, DRONE_PAD_TOP_Y + beamH * 0.5 - 0.002, P_DRONE.z)
    columnGroup.add(spine)

    if (showSignalRings) {
      // Broken radar-arc rings offset by 120°/60° for dynamic sci-fi telemetry motion feel
      const lowerArcs = createRadarArcGroup(ctx.tracker, 0.05, 0.0018, 3, 0.42, 0.2, ctx.mat('accent-cyan'))
      lowerArcs.position.set(P_DRONE.x, DRONE_PAD_TOP_Y + hoverM * 0.34, P_DRONE.z)
      columnGroup.add(lowerArcs)

      const upperArcs = createRadarArcGroup(ctx.tracker, 0.036, 0.002, 3, 0.5, 1.25, ctx.mat('accent-violet'))
      upperArcs.position.set(P_DRONE.x, DRONE_PAD_TOP_Y + hoverM * 0.68, P_DRONE.z)
      columnGroup.add(upperArcs)

      // Four slender diagonal scan-cone struts rising from pad reticle up to drone underside
      const coneTopY = DRONE_PAD_TOP_Y + hoverM + 0.004
      const coneBotY = DRONE_PAD_TOP_Y + 0.002
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4
        const bot = new THREE.Vector3(P_DRONE.x + Math.cos(a) * 0.056, coneBotY, P_DRONE.z + Math.sin(a) * 0.056)
        const top = new THREE.Vector3(P_DRONE.x + Math.cos(a) * 0.018, coneTopY, P_DRONE.z + Math.sin(a) * 0.018)
        const dir = new THREE.Vector3().subVectors(top, bot)
        const len = dir.length()
        const strut = new THREE.Mesh(
          ctx.tracker.g(new THREE.CylinderGeometry(0.0008, 0.0012, len, 8)),
          ctx.mat('accent-cyan')
        )
        strut.position.copy(bot).addScaledVector(dir, 0.5)
        strut.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize())
        columnGroup.add(strut)
      }
    }

    // Keep helper referenced cleanly
    void createSegmentedAnnulusGeometry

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
