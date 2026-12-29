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

// Stepped isometric diagonal matching reference:
// Desktop (top-right, highest) -> Mobile Hub (center, mid) -> Drone Launch Pad (bottom-left, lowest)
const P_DESKTOP = new THREE.Vector3(0.3, 0, -0.3)
const P_MOBILE = new THREE.Vector3(0.0, 0, 0.0)
const P_DRONE = new THREE.Vector3(-0.3, 0, 0.3)

const DESKTOP_W = 0.31
const DESKTOP_D = 0.24
const DESKTOP_TOP_Y = 0.044

const MOBILE_W = 0.26
const MOBILE_D = 0.26
const MOBILE_BASE_TOP_Y = 0.032

const DRONE_PAD_W = 0.32
const DRONE_PAD_D = 0.32
const DRONE_PAD_TOP_Y = 0.024

const MINI_PRO_SPAN_M = 0.208

function createRoundedFrameGeometry(
  tracker: ResourceTracker,
  outerW: number,
  outerD: number,
  outerR: number,
  innerW: number,
  innerD: number,
  innerR: number,
  height: number,
  bevel = 0.0012
): THREE.BufferGeometry {
  const shape = createRoundedRectShape(outerW, outerD, outerR)
  const holePts = createRoundedRectShape(innerW, innerD, innerR).getPoints(32).reverse()
  shape.holes.push(new THREE.Path(holePts))
  const coreH = Math.max(0.0008, height - bevel * 2)
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: coreH,
    bevelEnabled: bevel > 0.0002,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    curveSegments: 12,
  })
  geom.rotateX(-Math.PI / 2)
  geom.translate(0, -coreH / 2, 0)
  geom.computeVertexNormals()
  return tracker.g(geom)
}

function createRoundedAnnulusGeometry(
  tracker: ResourceTracker,
  outerR: number,
  innerR: number,
  height: number,
  segments = 48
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

/**
 * Generates a smooth orthogonal L-bend path in XZ with a rounded quarter-circle corner
 * and optional gentle vertical ramp so ribbon tracks look crisp, architectural, and kink-free.
 */
function buildOrthogonalBendPoints(
  start: THREE.Vector3,
  corner: THREE.Vector3,
  end: THREE.Vector3,
  cornerRadius: number,
  cornerSteps = 12
): THREE.Vector3[] {
  const d1 = new THREE.Vector3().subVectors(corner, start)
  const d1Len = Math.hypot(d1.x, d1.z)
  const d2 = new THREE.Vector3().subVectors(end, corner)
  const d2Len = Math.hypot(d2.x, d2.z)
  const u1 = new THREE.Vector3(d1.x / d1Len, 0, d1.z / d1Len)
  const u2 = new THREE.Vector3(d2.x / d2Len, 0, d2.z / d2Len)
  const r = Math.min(cornerRadius, d1Len * 0.48, d2Len * 0.48)

  const pEnter = new THREE.Vector3(corner.x - u1.x * r, 0, corner.z - u1.z * r)
  const pExit = new THREE.Vector3(corner.x + u2.x * r, 0, corner.z + u2.z * r)

  const raw: THREE.Vector3[] = []
  // Straight entry run
  for (let i = 0; i <= 6; i++) {
    const t = i / 6
    raw.push(new THREE.Vector3(THREE.MathUtils.lerp(start.x, pEnter.x, t), 0, THREE.MathUtils.lerp(start.z, pEnter.z, t)))
  }
  // Smooth quadratic corner arc
  for (let i = 1; i < cornerSteps; i++) {
    const t = i / cornerSteps
    const inv = 1 - t
    const x = inv * inv * pEnter.x + 2 * inv * t * corner.x + t * t * pExit.x
    const z = inv * inv * pEnter.z + 2 * inv * t * corner.z + t * t * pExit.z
    raw.push(new THREE.Vector3(x, 0, z))
  }
  // Straight exit run
  for (let i = 0; i <= 6; i++) {
    const t = i / 6
    raw.push(new THREE.Vector3(THREE.MathUtils.lerp(pExit.x, end.x, t), 0, THREE.MathUtils.lerp(pExit.z, end.z, t)))
  }

  // Compute cumulative arc length to interpolate Y smoothly from start.y to end.y
  const cumLen: number[] = [0]
  for (let i = 1; i < raw.length; i++) {
    cumLen.push(cumLen[i - 1] + raw[i].distanceTo(raw[i - 1]))
  }
  const totalLen = Math.max(1e-5, cumLen[cumLen.length - 1])
  for (let i = 0; i < raw.length; i++) {
    const s = cumLen[i] / totalLen
    const eased = s * s * (3 - 2 * s)
    raw[i].y = THREE.MathUtils.lerp(start.y, end.y, eased)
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
    const right = new THREE.Vector3().crossVectors(t, up)
    if (right.lengthSq() < 1e-6) {
      right.set(1, 0, 0)
    } else {
      right.normalize()
    }
    const localUp = new THREE.Vector3().crossVectors(right, t).normalize()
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
      const a = base + side
      const b = base + sNext
      const c = next + sNext
      const d = next + side
      indices.push(a, b, c, a, c, d)
    }
  }

  // End caps
  indices.push(0, 2, 1, 0, 3, 2)
  const last = segs * 4
  indices.push(last, last + 1, last + 2, last, last + 2, last + 3)

  const raw = new THREE.BufferGeometry()
  raw.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  raw.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  raw.setIndex(indices)
  // Non-indexed flat normals keep crisp beveled CAD ribbon creases in Outline & Blueprint HLR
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
  // Shape Y maps to -Z after rotateX(-Math.PI/2), so tip at -hl points toward +Z tangent
  shape.moveTo(0, -hl)
  shape.lineTo(hw, hl * 0.7)
  shape.lineTo(hw * 0.54, hl)
  shape.lineTo(0, hl * 0.14)
  shape.lineTo(-hw * 0.54, hl)
  shape.lineTo(-hw, hl * 0.7)
  shape.closePath()

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelSize: 0.0005,
    bevelThickness: 0.0005,
    bevelSegments: 1,
    curveSegments: 8,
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
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]))
  }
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
  const right = new THREE.Vector3().crossVectors(tangent, up).normalize()
  const trueUp = new THREE.Vector3().crossVectors(right, tangent).normalize()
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
  radius: number,
  mat: THREE.Material
): void {
  const h = Math.max(0.006, topY)
  const cyl = new THREE.Mesh(
    tracker.g(new THREE.CylinderGeometry(radius, radius * 1.15, h, 28)),
    mat
  )
  cyl.position.set(x, h * 0.5, z)
  cyl.castShadow = true
  cyl.receiveShadow = true
  parent.add(cyl)

  const foot = new THREE.Mesh(
    tracker.g(new THREE.CylinderGeometry(radius * 1.55, radius * 1.65, 0.004, 28)),
    mat
  )
  foot.position.set(x, 0.002, z)
  foot.receiveShadow = true
  parent.add(foot)
}

function buildDeckGridTexture(tracker: ResourceTracker): THREE.Texture {
  return createProceduralGraphic(tracker, 256, 256, g => {
    g.clear('#181f2b')
    // Calm low-contrast architectural blueprint grid
    for (let i = 0; i <= 8; i++) {
      const p = i * 32
      g.drawLine(p, 0, p, 255, '#222c3d', 1)
      g.drawLine(0, p, 255, p, '#222c3d', 1)
    }
    g.strokeRect(10, 10, 236, 236, '#364661', 2)
    // Minimal corner registration ticks
    const tick = 18
    g.drawLine(16, 16, 16 + tick, 16, '#5f7496', 2)
    g.drawLine(16, 16, 16, 16 + tick, '#5f7496', 2)
    g.drawLine(240, 16, 240 - tick, 16, '#5f7496', 2)
    g.drawLine(240, 16, 240, 16 + tick, '#5f7496', 2)
    g.drawLine(16, 240, 16 + tick, 240, '#5f7496', 2)
    g.drawLine(16, 240, 16, 240 - tick, '#5f7496', 2)
    g.drawLine(240, 240, 240 - tick, 240, '#5f7496', 2)
    g.drawLine(240, 240, 240, 240 - tick, '#5f7496', 2)
  })
}

/**
 * Abstracted SkyTrack Mission Design screen texture inspired by `mission-workbench.tsx`:
 * topbar with active stage tab, slim left tool rail, dominant 3D map grid with flight path
 * and waypoints, slim right inspector card stack, and compact status bar.
 */
function buildMissionDesignScreenTexture(tracker: ResourceTracker): THREE.Texture {
  return createProceduralGraphic(tracker, 512, 288, g => {
    g.clear('#0e131d')

    // Topbar
    g.fillRect(0, 0, 512, 34, '#161d2b')
    g.fillRect(0, 33, 512, 1, '#263248')
    g.drawCircle(20, 17, 7, '#7c6cff', true)
    g.fillRect(36, 13, 62, 8, '#384660')
    g.fillRect(184, 7, 56, 20, '#6d5cff')
    g.fillRect(195, 14, 34, 6, '#eef2ff')
    g.fillRect(248, 13, 38, 8, '#2b384e')
    g.fillRect(294, 13, 38, 8, '#2b384e')
    g.fillRect(436, 8, 62, 18, '#f97316')
    g.fillRect(448, 14, 38, 6, '#141923')

    // Slim left tool rail
    g.fillRect(0, 34, 34, 232, '#131926')
    g.fillRect(33, 34, 1, 232, '#243045')
    ;[48, 78, 108, 138, 168].forEach((y, idx) => {
      g.fillRect(8, y, 18, 18, idx === 1 ? '#6d5cff' : '#212b3d')
      g.drawCircle(17, y + 9, 4, idx === 1 ? '#ffffff' : '#6f82a3', idx === 1)
    })

    // Dominant central 3D map / mission canvas
    const mx = 34
    const my = 34
    const mw = 350
    const mh = 232
    g.fillRect(mx, my, mw, mh, '#0b1423')

    const horizonY = my + 56
    for (let i = 0; i <= 8; i++) {
      g.drawLine(mx + 60 + i * 29, horizonY, mx - 18 + i * 48, my + mh, '#1a2f4d', 1)
    }
    for (let r = 0; r <= 7; r++) {
      const y = horizonY + Math.pow(r / 7, 1.45) * (mh - 56)
      g.drawLine(mx, y, mx + mw, y, '#192b46', 1)
    }

    // Abstracted terrain contour bands
    g.drawArc(mx + 125, my + 178, 92, -Math.PI * 0.85, -Math.PI * 0.15, '#1e4268', 2)
    g.drawArc(mx + 255, my + 165, 76, -Math.PI * 0.88, -Math.PI * 0.18, '#1e4268', 2)
    g.drawArc(mx + 185, my + 204, 128, -Math.PI * 0.78, -Math.PI * 0.22, '#21527d', 2)

    // Mission flight path (vivid amber-orange + cyan drop stems)
    const wp: Array<[number, number]> = [
      [mx + 68, my + 186],
      [mx + 114, my + 116],
      [mx + 206, my + 92],
      [mx + 286, my + 132],
      [mx + 242, my + 184],
    ]
    for (let i = 0; i < wp.length; i++) {
      g.drawLine(wp[i][0], wp[i][1], wp[i][0], wp[i][1] + 24, '#2b6ea3', 2)
      g.drawCircle(wp[i][0], wp[i][1] + 24, 3, '#38bdf8', true)
    }
    for (let i = 0; i < wp.length - 1; i++) {
      g.drawLine(wp[i][0], wp[i][1], wp[i + 1][0], wp[i + 1][1], '#f97316', 4)
    }
    g.drawCircle(wp[0][0], wp[0][1] + 24, 11, '#38bdf8', false, 2)
    g.drawCircle(wp[0][0], wp[0][1] + 24, 5, '#22c55e', true)
    for (let i = 0; i < wp.length; i++) {
      g.drawCircle(wp[i][0], wp[i][1], 8, i === 2 ? '#38bdf8' : '#f97316', true)
      g.drawCircle(wp[i][0], wp[i][1], 4, '#0f141e', true)
    }

    // Floating compact viewport toolbar pill
    g.fillRect(mx + 104, my + mh - 28, 142, 18, '#172031')
    g.strokeRect(mx + 104, my + mh - 28, 142, 18, '#2d3d57', 1)
    for (let i = 0; i < 4; i++) {
      g.fillRect(mx + 116 + i * 32, my + mh - 23, 18, 8, i === 1 ? '#38bdf8' : '#3a4b66')
    }

    // Slim right inspector panel
    const rx = 384
    const rw = 128
    g.fillRect(rx, 34, rw, 232, '#141a27')
    g.fillRect(rx, 34, 1, 232, '#243045')

    g.fillRect(rx + 10, 46, rw - 20, 62, '#1b2333')
    g.strokeRect(rx + 10, 46, rw - 20, 62, '#29354a', 1)
    g.fillRect(rx + 18, 55, 52, 6, '#5f7292')
    g.fillRect(rx + 18, 70, 92, 5, '#283449')
    g.fillRect(rx + 18, 70, 62, 5, '#7c6cff')
    g.drawCircle(rx + 80, 72, 4, '#e0e7ff', true)
    g.fillRect(rx + 18, 88, 92, 5, '#283449')
    g.fillRect(rx + 18, 88, 44, 5, '#38bdf8')
    g.drawCircle(rx + 62, 90, 4, '#e0f2fe', true)

    g.fillRect(rx + 10, 118, rw - 20, 62, '#1b2333')
    g.strokeRect(rx + 10, 118, rw - 20, 62, '#29354a', 1)
    g.fillRect(rx + 18, 128, 42, 6, '#5f7292')
    g.fillRect(rx + 18, 142, 92, 26, '#121824')
    g.drawLine(rx + 28, 160, rx + 50, 148, '#f97316', 2)
    g.drawLine(rx + 50, 148, rx + 76, 155, '#38bdf8', 2)
    g.drawLine(rx + 76, 155, rx + 100, 145, '#38bdf8', 2)

    g.fillRect(rx + 10, 192, rw - 20, 26, '#2563eb')
    g.fillRect(rx + 32, 202, 64, 6, '#e0f2fe')
    g.fillRect(rx + 10, 226, rw - 20, 26, '#1e283b')
    g.fillRect(rx + 34, 236, 58, 6, '#8498b8')

    // Bottom status bar
    g.fillRect(0, 266, 512, 22, '#121824')
    g.fillRect(0, 266, 512, 1, '#243045')
    g.drawCircle(16, 277, 4, '#22c55e', true)
    g.fillRect(28, 274, 54, 6, '#485a77')
    g.fillRect(102, 274, 40, 6, '#38bdf8')
    g.fillRect(424, 274, 72, 6, '#34445e')
  })
}

/**
 * Abstracted SkyTrack Mobile link UI: clean dark phone display showing active drone relay,
 * concentric signal rings, mini quadcopter glyph, sync progress bar, and ready action button.
 */
function buildMobileLinkScreenTexture(tracker: ResourceTracker): THREE.Texture {
  return createProceduralGraphic(tracker, 256, 512, g => {
    g.clear('#0c121f')

    g.fillRect(88, 16, 80, 16, '#05070c')
    g.fillRect(26, 54, 96, 12, '#3a4b68')
    g.drawCircle(222, 60, 7, '#22c55e', true)

    const cx = 128
    const cy = 200
    g.drawCircle(cx, cy, 86, '#1a2f4f', false, 2)
    g.drawCircle(cx, cy, 62, '#215499', false, 3)
    g.drawArc(cx, cy, 86, -Math.PI * 0.72, Math.PI * 0.22, '#38bdf8', 5)
    g.drawArc(cx, cy, 62, Math.PI * 0.15, Math.PI * 1.05, '#f97316', 4)

    // Minimalist quadcopter glyph
    g.drawLine(cx - 26, cy - 26, cx + 26, cy + 26, '#e2e8f0', 4)
    g.drawLine(cx + 26, cy - 26, cx - 26, cy + 26, '#e2e8f0', 4)
    g.fillRect(cx - 12, cy - 16, 24, 32, '#38bdf8')
    g.drawCircle(cx - 26, cy - 26, 12, '#93c5fd', false, 3)
    g.drawCircle(cx + 26, cy - 26, 12, '#93c5fd', false, 3)
    g.drawCircle(cx - 26, cy + 26, 12, '#93c5fd', false, 3)
    g.drawCircle(cx + 26, cy + 26, 12, '#93c5fd', false, 3)

    // Mission sync progress card
    g.fillRect(24, 322, 208, 72, '#162033')
    g.strokeRect(24, 322, 208, 72, '#2a3c59', 2)
    g.fillRect(42, 340, 88, 10, '#62799c')
    g.fillRect(178, 340, 36, 10, '#38bdf8')
    g.fillRect(42, 364, 172, 12, '#25334a')
    g.fillRect(42, 364, 134, 12, '#f97316')

    // Primary launch/fly action pill
    g.fillRect(24, 420, 208, 52, '#2563eb')
    g.fillRect(72, 440, 112, 12, '#f0f9ff')
  })
}

function buildHudChipTexture(tracker: ResourceTracker, amberAccent: boolean): THREE.Texture {
  return createProceduralGraphic(tracker, 128, 160, g => {
    g.clear('#0e1728')
    g.strokeRect(4, 4, 120, 152, amberAccent ? '#f97316' : '#38bdf8', 3)
    g.fillRect(18, 22, 68, 8, '#556f96')
    if (amberAccent) {
      g.drawLine(28, 112, 54, 72, '#f97316', 4)
      g.drawLine(54, 72, 92, 92, '#38bdf8', 4)
      g.drawLine(92, 92, 102, 54, '#38bdf8', 4)
      g.drawCircle(28, 112, 7, '#f97316', true)
      g.drawCircle(54, 72, 7, '#f97316', true)
      g.drawCircle(92, 92, 7, '#38bdf8', true)
      g.drawCircle(102, 54, 7, '#22c55e', true)
    } else {
      ;[36, 62, 48, 80, 56].forEach((h, i) => {
        g.fillRect(20 + i * 19, 132 - h, 11, h, i === 3 ? '#f97316' : '#38bdf8')
      })
    }
  })
}

function buildHelipadTexture(tracker: ResourceTracker): THREE.Texture {
  return createProceduralGraphic(tracker, 256, 256, g => {
    g.clear('#141b26')
    const cx = 128
    const cy = 128
    g.drawCircle(cx, cy, 118, '#2563eb', false, 8)
    g.drawCircle(cx, cy, 98, '#38bdf8', false, 3)
    g.drawTicks(cx, cy, 102, 112, 24, '#f97316', 3)
    g.drawCircle(cx, cy, 90, '#101621', true)
    g.drawCircle(cx, cy, 74, '#f97316', false, 6)
    g.fillRect(cx - 38, cy - 42, 16, 84, '#f1f5f9')
    g.fillRect(cx + 22, cy - 42, 16, 84, '#f1f5f9')
    g.fillRect(cx - 24, cy - 9, 48, 18, '#f1f5f9')
  })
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

function buildSteppedPlatform(
  ctx: BuildContext,
  name: string,
  width: number,
  depth: number,
  topY: number,
  cornerR: number,
  trimMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group()
  g.name = name

  const plinthH = 0.011
  const slabH = Math.max(0.012, topY - plinthH)

  // Grounded recessed base plinth (minY = 0)
  const plinth = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, width * 0.9, plinthH, depth * 0.9, cornerR * 0.9, 2, 12),
    ctx.mat('platform-plinth')
  )
  plinth.position.y = plinthH * 0.5
  plinth.castShadow = true
  plinth.receiveShadow = true
  g.add(plinth)

  // Main beveled slate slab
  const slab = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, width, slabH, depth, cornerR, 3, 14),
    ctx.mat('platform-slate')
  )
  slab.position.y = plinthH + slabH * 0.5
  slab.castShadow = true
  slab.receiveShadow = true
  g.add(slab)

  // Luminous perimeter trim inlay ring near top rim
  const trimRing = new THREE.Mesh(
    createRoundedFrameGeometry(
      ctx.tracker,
      width - 0.01,
      depth - 0.01,
      cornerR * 0.85,
      width - 0.02,
      depth - 0.02,
      Math.max(0.004, cornerR * 0.72),
      0.0032,
      0.0006
    ),
    trimMat
  )
  trimRing.position.y = topY - 0.0002
  g.add(trimRing)

  // Calm dark-slate recessed top deck plate
  const deckTex = buildDeckGridTexture(ctx.tracker)
  const baseDeckMat = ctx.mat('platform-deck') as THREE.MeshPhysicalMaterial
  const deckMat = baseDeckMat.clone()
  deckMat.color.set('#ffffff')
  deckMat.map = deckTex
  deckMat.roughness = 0.72
  deckMat.metalness = 0.08
  deckMat.needsUpdate = true
  ctx.tracker.m(deckMat)

  const deck = new THREE.Mesh(
    createRoundedExtrudeBox(
      ctx.tracker,
      width - 0.026,
      0.0024,
      depth - 0.026,
      Math.max(0.004, cornerR * 0.65),
      1,
      12
    ),
    deckMat
  )
  deck.position.y = topY + 0.0004
  deck.receiveShadow = true
  g.add(deck)

  // Four subtle corner fastener studs
  const studGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0032, 0.0036, 0.0022, 20))
  const studMat = ctx.mat('metal-stand')
  const sx = width * 0.5 - 0.024
  const sz = depth * 0.5 - 0.024
  for (const [cx, cz] of [
    [-sx, -sz],
    [sx, -sz],
    [-sx, sz],
    [sx, sz],
  ]) {
    const stud = new THREE.Mesh(studGeom, studMat)
    stud.position.set(cx, topY + 0.0018, cz)
    g.add(stud)
  }

  return g
}

function buildDesktopMonitorAssembly(ctx: BuildContext): THREE.Group {
  const g = new THREE.Group()
  g.name = 'desktop_monitor_assembly'

  const baseFoot = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.098, 0.009, 0.068, 0.01, 2, 12),
    ctx.mat('metal-stand')
  )
  baseFoot.position.set(0, 0.0025, -0.028)
  baseFoot.castShadow = true
  baseFoot.receiveShadow = true
  g.add(baseFoot)

  // Slightly taller neck for cleaner separation above keyboard
  const neck = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.036, 0.078, 0.014, 0.005, 2, 10),
    ctx.mat('metal-stand')
  )
  neck.position.set(0, 0.042, -0.044)
  neck.rotation.x = 0.08
  neck.castShadow = true
  g.add(neck)

  const hinge = new THREE.Mesh(
    ctx.tracker.g(new THREE.CylinderGeometry(0.011, 0.011, 0.044, 28)),
    ctx.mat('device-body')
  )
  hinge.rotation.z = Math.PI / 2
  hinge.position.set(0, 0.078, -0.038)
  g.add(hinge)

  const head = new THREE.Group()
  head.position.set(0, 0.116, -0.028)
  head.rotation.x = -0.06

  const monW = 0.232
  const monH = 0.14
  const monD = 0.012

  const shell = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, monW, monH, monD, 0.01, 2, 12),
    ctx.mat('metal-stand')
  )
  shell.castShadow = true
  shell.receiveShadow = true
  head.add(shell)

  const rearBox = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, monW * 0.56, monH * 0.5, 0.008, 0.008, 2, 10),
    ctx.mat('device-body')
  )
  rearBox.position.z = -monD * 0.5 - 0.003
  head.add(rearBox)

  const bezel = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, monW - 0.008, monH - 0.008, 0.003, 0.007, 1, 12),
    ctx.mat('device-body')
  )
  bezel.position.z = monD * 0.5 - 0.0005
  head.add(bezel)

  const screenTex = buildMissionDesignScreenTexture(ctx.tracker)
  const screenMat = bindScreenTexture(ctx, 'desktop-screen', screenTex, 0.94)
  const screen = new THREE.Mesh(
    ctx.tracker.g(new THREE.PlaneGeometry(monW - 0.02, monH - 0.02)),
    screenMat
  )
  screen.position.z = monD * 0.5 + 0.0014
  head.add(screen)

  const chinLed = new THREE.Mesh(
    ctx.tracker.g(new THREE.BoxGeometry(0.03, 0.0024, 0.0018)),
    ctx.mat('stream-amber')
  )
  chinLed.position.set(0, -monH * 0.5 + 0.0048, monD * 0.5 + 0.0015)
  head.add(chinLed)

  g.add(head)

  // Compact slim wireless keyboard + mouse resting on deck
  const kb = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.128, 0.007, 0.044, 0.006, 2, 12),
    ctx.mat('device-body')
  )
  kb.position.set(-0.008, 0.0025, 0.056)
  kb.castShadow = true
  kb.receiveShadow = true
  g.add(kb)

  const keyRows = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.114, 0.0028, 0.032, 0.003, 1, 8),
    ctx.mat('platform-slate')
  )
  keyRows.position.set(-0.008, 0.0062, 0.056)
  g.add(keyRows)

  const mouse = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.026, 0.009, 0.042, 0.011, 2, 12),
    ctx.mat('device-body')
  )
  mouse.position.set(0.084, 0.003, 0.056)
  mouse.castShadow = true
  g.add(mouse)

  return g
}

function buildMobileRelayHub(ctx: BuildContext, showHudChips: boolean): {
  group: THREE.Group
  glassNodes: THREE.Object3D[]
} {
  const g = new THREE.Group()
  g.name = 'mobile_relay_hub'
  const glassNodes: THREE.Object3D[] = []

  // Stepped glowing upper docking plinth
  const dockPlinth = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.184, 0.014, 0.172, 0.02, 2, 12),
    ctx.mat('platform-slate')
  )
  dockPlinth.position.y = 0.007
  dockPlinth.castShadow = true
  dockPlinth.receiveShadow = true
  g.add(dockPlinth)

  // Luminous cobalt collar ring around cradle plinth
  const dockRing = new THREE.Mesh(
    createRoundedFrameGeometry(ctx.tracker, 0.172, 0.16, 0.018, 0.156, 0.144, 0.013, 0.0032, 0.0006),
    ctx.mat('stream-blue')
  )
  dockRing.position.y = 0.0142
  g.add(dockRing)

  const cradleBase = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.086, 0.016, 0.068, 0.01, 2, 12),
    ctx.mat('metal-stand')
  )
  cradleBase.position.set(0, 0.02, 0.006)
  cradleBase.castShadow = true
  g.add(cradleBase)

  const phonePivot = new THREE.Group()
  phonePivot.position.set(0, 0.088, 0.0)
  phonePivot.rotation.x = -0.22

  const pW = 0.074
  const pH = 0.138
  const pD = 0.01

  const phoneBody = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, pW, pH, pD, 0.012, 2, 12),
    ctx.mat('device-body')
  )
  phoneBody.castShadow = true
  phoneBody.receiveShadow = true
  phonePivot.add(phoneBody)

  const phoneEdge = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, pW + 0.0024, pH + 0.0024, pD * 0.62, 0.0125, 1, 12),
    ctx.mat('metal-stand')
  )
  phonePivot.add(phoneEdge)

  const camIsland = new THREE.Mesh(
    createRoundedExtrudeBox(ctx.tracker, 0.026, 0.032, 0.005, 0.006, 1, 10),
    ctx.mat('platform-plinth')
  )
  camIsland.position.set(-0.015, 0.042, -pD * 0.5 - 0.002)
  phonePivot.add(camIsland)

  const mobileTex = buildMobileLinkScreenTexture(ctx.tracker)
  const mobileMat = bindScreenTexture(ctx, 'mobile-screen', mobileTex, 0.96)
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

  // Rear relay wireless tower antenna offset cleanly clear of right HUD chip
  const antX = 0.056
  const antZ = -0.054
  const mast = new THREE.Mesh(
    ctx.tracker.g(new THREE.CylinderGeometry(0.0042, 0.0065, 0.1, 28)),
    ctx.mat('metal-stand')
  )
  mast.position.set(antX, 0.062, antZ)
  mast.castShadow = true
  g.add(mast)

  const beaconTip = new THREE.Mesh(
    ctx.tracker.g(new THREE.SphereGeometry(0.008, 28, 18)),
    ctx.mat('accent-cyan')
  )
  beaconTip.position.set(antX, 0.114, antZ)
  g.add(beaconTip)

  for (const arcR of [0.02, 0.033]) {
    const arc = new THREE.Mesh(
      ctx.tracker.g(new THREE.TorusGeometry(arcR, 0.0022, 12, 36, Math.PI * 0.72)),
      ctx.mat('accent-cyan')
    )
    arc.position.set(antX, 0.114, antZ)
    arc.rotation.z = Math.PI * 0.14
    arc.rotation.y = -0.35
    g.add(arc)
  }

  // Optional flanking floating HUD telemetry chips with vertical grounded risers into dock plinth
  if (showHudChips) {
    const chipSpecs: Array<{ x: number; z: number; rotY: number; amber: boolean }> = [
      { x: -0.072, z: 0.028, rotY: 0.24, amber: true },
      { x: 0.074, z: 0.028, rotY: -0.24, amber: false },
    ]
    for (const spec of chipSpecs) {
      const postH = 0.044
      const post = new THREE.Mesh(
        ctx.tracker.g(new THREE.CylinderGeometry(0.0032, 0.0042, postH, 20)),
        ctx.mat('metal-stand')
      )
      post.position.set(spec.x, 0.014 + postH * 0.5, spec.z)
      g.add(post)

      const chipPivot = new THREE.Group()
      chipPivot.position.set(spec.x, 0.076, spec.z)
      chipPivot.rotation.y = spec.rotY

      const chipFrame = new THREE.Mesh(
        createRoundedExtrudeBox(ctx.tracker, 0.04, 0.052, 0.004, 0.005, 1, 10),
        ctx.mat('device-body')
      )
      chipPivot.add(chipFrame)

      const chipTex = buildHudChipTexture(ctx.tracker, spec.amber)
      const chipMat = bindScreenTexture(
        ctx,
        spec.amber ? 'stream-amber' : 'accent-cyan',
        chipTex,
        0.92
      )
      const chipFace = new THREE.Mesh(
        ctx.tracker.g(new THREE.PlaneGeometry(0.034, 0.046)),
        chipMat
      )
      chipFace.position.z = 0.0024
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
  pierFracs: number[]
): THREE.Group {
  const g = new THREE.Group()
  g.name = name

  const ribbonW = 0.048
  const ribbonH = 0.016

  // Main deep cobalt blue stream channel
  const channel = new THREE.Mesh(
    createRibbonStripFromPoints(ctx.tracker, pts, ribbonW, ribbonH),
    ctx.mat('stream-blue')
  )
  channel.castShadow = true
  channel.receiveShadow = true
  g.add(channel)

  // Raised side curb rails for razor-clean CAD linework
  const railOffset = ribbonW * 0.43
  const up = new THREE.Vector3(0, 1, 0)
  for (const side of [-1, 1]) {
    const railPts = pts.map((p, i) => {
      const prev = pts[Math.max(0, i - 1)]
      const next = pts[Math.min(pts.length - 1, i + 1)]
      const t = new THREE.Vector3().subVectors(next, prev).normalize()
      const right = new THREE.Vector3().crossVectors(t, up).normalize()
      return p
        .clone()
        .addScaledVector(right, side * railOffset)
        .add(new THREE.Vector3(0, ribbonH * 0.5 + 0.0014, 0))
    })
    const rail = new THREE.Mesh(
      createRibbonStripFromPoints(ctx.tracker, railPts, 0.0052, 0.0034),
      ctx.mat('accent-cyan')
    )
    g.add(rail)
  }

  // Vivid amber-orange core data pulse track recessed atop center
  const corePts = pts.map(p => p.clone().add(new THREE.Vector3(0, ribbonH * 0.5 + 0.0012, 0)))
  const core = new THREE.Mesh(
    createRibbonStripFromPoints(ctx.tracker, corePts, 0.012, 0.003),
    ctx.mat('stream-amber')
  )
  g.add(core)

  // Bold 3D directional chevron arrows seated flush into conduit top surface
  const arrowGeom = createChevronArrowGeometry(ctx.tracker, 0.029, 0.032, 0.0052)
  const arrowMat = ctx.mat('stream-amber')
  for (const frac of arrowFracs) {
    addRibbonArrowAt(g, pts, frac, arrowGeom, arrowMat, ribbonH * 0.5 + 0.0021)
  }

  // Cylindrical support piers grounding the elevated ribbon track flush at y = 0
  const pierMat = ctx.mat('platform-plinth')
  for (const frac of pierFracs) {
    const { point } = samplePolylineAt(pts, frac)
    addSupportPier(g, ctx.tracker, point.x, point.z, point.y - ribbonH * 0.45, 0.0085, pierMat)
  }

  return g
}

export const skytrackPipelineDioramaDefinition: ObjectDefinition = {
  id: 'skytrack-pipeline-diorama',
  name: 'SkyTrack Mission-to-Flight Pipeline Diorama',
  category: 'Architecture Diorama',
  defaultDimensionsMm: [915, 230, 880],
  defaultView: {
    azimuthDeg: 34,
    elevationDeg: 28,
    blueprintCode: 'SKYTRACK_FLOW_01',
  },
  materialSlots: [
    {
      id: 'platform-slate',
      label: 'Platform Dark Slate Housing',
      preset: 'anodized-aluminum',
      color: '#202633',
      metalness: 0.28,
      roughness: 0.54,
      grainScale: 5,
    },
    {
      id: 'platform-plinth',
      label: 'Base Plinth & Support Piers',
      preset: 'matte-polymer',
      color: '#141923',
      metalness: 0.12,
      roughness: 0.68,
      grainScale: 6,
    },
    {
      id: 'platform-deck',
      label: 'Platform Grid Deck',
      preset: 'matte-polymer',
      color: '#181f2b',
      metalness: 0.08,
      roughness: 0.72,
      grainScale: 4,
    },
    {
      id: 'stream-blue',
      label: 'Data Stream Cobalt Channel',
      preset: 'gloss-polymer',
      color: '#1742b0',
      roughness: 0.28,
      clearcoat: 0.45,
      emissive: '#0f3396',
      emissiveIntensity: 0.18,
    },
    {
      id: 'stream-amber',
      label: 'Telemetry Flow Amber Core',
      preset: 'emissive-led',
      color: '#f97316',
      emissive: '#f97316',
      emissiveIntensity: 1.15,
    },
    {
      id: 'accent-cyan',
      label: 'Relay Signal Cyan Accent',
      preset: 'emissive-led',
      color: '#22a6f2',
      emissive: '#22a6f2',
      emissiveIntensity: 0.95,
    },
    {
      id: 'metal-stand',
      label: 'Brushed Hardware Aluminum',
      preset: 'brushed-silver',
      color: '#8896ab',
      metalness: 0.84,
      roughness: 0.3,
      grainScale: 5,
    },
    {
      id: 'device-body',
      label: 'Device Anodized Frame',
      preset: 'anodized-aluminum',
      color: '#181e29',
      metalness: 0.62,
      roughness: 0.38,
      grainScale: 5,
    },
    {
      id: 'glass-shell',
      label: 'Optical Cover Glass',
      preset: 'clear-glass',
      color: '#cfe8ff',
      opacity: 0.14,
      roughness: 0.06,
      transmission: 0.82,
      ior: 1.48,
      thickness: 0.003,
    },
    {
      id: 'desktop-screen',
      label: 'Desktop Mission Display',
      preset: 'emissive-display',
      color: '#ffffff',
      emissive: '#ffffff',
      emissiveIntensity: 0.94,
    },
    {
      id: 'mobile-screen',
      label: 'Mobile Relay Display',
      preset: 'emissive-display',
      color: '#ffffff',
      emissive: '#ffffff',
      emissiveIntensity: 0.96,
    },
    {
      id: 'helipad-graphic',
      label: 'Launch Pad Surface Marking',
      preset: 'matte-polymer',
      color: '#ffffff',
      roughness: 0.72,
      metalness: 0.04,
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
      defaultValue: -30,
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
    const droneYawRad = THREE.MathUtils.degToRad(Number(ctx.params.droneYawDeg ?? -30))
    const showSignalRings = ctx.params.showSignalRings !== false
    const showHudChips = ctx.params.showHudChips !== false

    const root = new THREE.Group()
    root.name = 'skytrack_pipeline_diorama_root'
    const parts: PartSpec[] = []

    // 1. Desktop Platform (top-right, highest tier)
    const desktopPlatform = buildSteppedPlatform(
      ctx,
      'desktop_platform',
      DESKTOP_W,
      DESKTOP_D,
      DESKTOP_TOP_Y,
      0.022,
      ctx.mat('stream-amber')
    )
    desktopPlatform.position.copy(P_DESKTOP)
    root.add(desktopPlatform)
    parts.push({
      id: 'desktop-platform',
      label: 'DESKTOP PLATFORM',
      object3D: desktopPlatform,
      technicalRole: 'solid',
      explodeOffset: [0.025, -0.02, -0.025],
      explodeSpace: 'world',
      calloutAnchor: [0.15, 0.026, 0.06],
    })

    // 2. Desktop Monitor & Keyboard
    const monitorAssembly = buildDesktopMonitorAssembly(ctx)
    monitorAssembly.position.set(P_DESKTOP.x, DESKTOP_TOP_Y, P_DESKTOP.z)
    monitorAssembly.rotation.y = THREE.MathUtils.degToRad(-12)
    root.add(monitorAssembly)
    parts.push({
      id: 'desktop-monitor',
      label: 'MISSION DESIGN CONSOLE',
      object3D: monitorAssembly,
      technicalRole: 'solid',
      explodeOffset: [0.025, 0.06, -0.025],
      explodeSpace: 'world',
      guideAnchors: [[0, 0.0, -0.028]],
      calloutAnchor: [0.115, 0.14, 0.0],
    })

    // 3. Mobile Hub Platform (center, mid tier)
    const mobilePlatform = buildSteppedPlatform(
      ctx,
      'mobile_platform',
      MOBILE_W,
      MOBILE_D,
      MOBILE_BASE_TOP_Y,
      0.026,
      ctx.mat('stream-blue')
    )
    mobilePlatform.position.copy(P_MOBILE)
    root.add(mobilePlatform)
    parts.push({
      id: 'mobile-platform',
      label: 'MOBILE RELAY DECK',
      object3D: mobilePlatform,
      technicalRole: 'solid',
      explodeOffset: [0, -0.02, 0],
      explodeSpace: 'world',
    })

    // 4. Mobile Hub Device
    const { group: mobileHub, glassNodes } = buildMobileRelayHub(ctx, showHudChips)
    mobileHub.position.set(P_MOBILE.x, MOBILE_BASE_TOP_Y, P_MOBILE.z)
    mobileHub.rotation.y = THREE.MathUtils.degToRad(-8)
    root.add(mobileHub)
    root.updateMatrixWorld(true)
    parts.push({
      id: 'mobile-hub-device',
      label: 'MOBILE DEVICE HUB',
      object3D: mobileHub,
      technicalRole: 'solid',
      explodeOffset: [0, 0.065, 0],
      explodeSpace: 'world',
      guideAnchors: [[0, 0.0, 0]],
      calloutAnchor: [0.015, 0.145, 0.0],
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
        explodeOffset: [0, 0.095, 0.025],
        explodeSpace: 'world',
      })
    }

    // 5. Drone Launch Pad (bottom-left, lowest tier)
    const dronePad = buildSteppedPlatform(
      ctx,
      'drone_pad',
      DRONE_PAD_W,
      DRONE_PAD_D,
      DRONE_PAD_TOP_Y,
      0.028,
      ctx.mat('accent-cyan')
    )
    dronePad.position.copy(P_DRONE)

    const helipadTex = buildHelipadTexture(ctx.tracker)
    const heliBaseMat = ctx.mat('helipad-graphic') as THREE.MeshPhysicalMaterial
    const heliMat = heliBaseMat.clone()
    heliMat.color.set('#ffffff')
    heliMat.map = helipadTex
    heliMat.roughness = 0.78
    heliMat.metalness = 0.02
    heliMat.needsUpdate = true
    ctx.tracker.m(heliMat)

    const padDisc = new THREE.Mesh(
      ctx.tracker.g(new THREE.CylinderGeometry(0.112, 0.115, 0.0036, 48)),
      heliMat
    )
    padDisc.position.y = DRONE_PAD_TOP_Y + 0.0018
    padDisc.receiveShadow = true
    dronePad.add(padDisc)

    // Corner landing beacon LEDs
    const beaconGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0052, 0.0062, 0.006, 20))
    for (const [bx, bz] of [
      [-0.12, -0.12],
      [0.12, -0.12],
      [-0.12, 0.12],
      [0.12, 0.12],
    ]) {
      const led = new THREE.Mesh(beaconGeom, ctx.mat('stream-amber'))
      led.position.set(bx, DRONE_PAD_TOP_Y + 0.004, bz)
      dronePad.add(led)
    }

    root.add(dronePad)
    parts.push({
      id: 'drone-pad',
      label: 'LAUNCH PAD DECK',
      object3D: dronePad,
      technicalRole: 'solid',
      explodeOffset: [-0.025, -0.025, 0.025],
      explodeSpace: 'world',
      calloutAnchor: [-0.155, 0.018, 0.08],
    })

    // 6. Ribbon Stream 1: exits Desktop left side wall (-X) -> crisp rounded 90° elbow -> enters Mobile back wall (-Z)
    // Edge coordinates embed 4mm into each slab outer wall so joints are watertight without intruding onto deck surfaces.
    const stream1Pts = buildOrthogonalBendPoints(
      new THREE.Vector3(P_DESKTOP.x - DESKTOP_W * 0.5 + 0.004, DESKTOP_TOP_Y - 0.014, P_DESKTOP.z),
      new THREE.Vector3(P_MOBILE.x, 0, P_DESKTOP.z),
      new THREE.Vector3(P_MOBILE.x, MOBILE_BASE_TOP_Y - 0.012, P_MOBILE.z - MOBILE_D * 0.5 + 0.004),
      0.068,
      14
    )
    const stream1 = buildStreamPathway(ctx, 'stream_desktop_to_mobile', stream1Pts, [0.3, 0.72], [0.5])
    root.add(stream1)
    parts.push({
      id: 'stream-desktop-to-mobile',
      label: 'MISSION SYNC STREAM',
      object3D: stream1,
      technicalRole: 'solid',
      explodeOffset: [0.015, 0.022, -0.015],
      explodeSpace: 'world',
      calloutAnchor: [0.02, 0.046, -0.28],
    })

    // 7. Ribbon Stream 2: exits Mobile front wall (+Z) -> crisp rounded 90° elbow -> enters Drone Pad right wall (+X)
    const stream2Pts = buildOrthogonalBendPoints(
      new THREE.Vector3(P_MOBILE.x, MOBILE_BASE_TOP_Y - 0.012, P_MOBILE.z + MOBILE_D * 0.5 - 0.004),
      new THREE.Vector3(P_MOBILE.x, 0, P_DRONE.z),
      new THREE.Vector3(P_DRONE.x + DRONE_PAD_W * 0.5 - 0.004, DRONE_PAD_TOP_Y - 0.01, P_DRONE.z),
      0.068,
      14
    )
    const stream2 = buildStreamPathway(ctx, 'stream_mobile_to_drone', stream2Pts, [0.28, 0.72], [0.5])
    root.add(stream2)
    parts.push({
      id: 'stream-mobile-to-drone',
      label: 'FLIGHT LINK STREAM',
      object3D: stream2,
      technicalRole: 'solid',
      explodeOffset: [-0.015, 0.022, 0.015],
      explodeSpace: 'world',
      calloutAnchor: [0.02, 0.032, 0.28],
    })

    // 8. Imported Drone Mini-Pro GLB (`mini-pro-v6.glb` via MeshoptDecoder)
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
    dronePivot.rotation.x = THREE.MathUtils.degToRad(-5)

    const scaledDrone = new THREE.Group()
    scaledDrone.scale.setScalar(droneScale)
    scaledDrone.position.set(-rawCenter.x * droneScale, -rawCenter.y * droneScale, -rawCenter.z * droneScale)
    scaledDrone.add(gltfScene)
    dronePivot.add(scaledDrone)

    gltfScene.traverse(obj => {
      const m = obj as THREE.Mesh
      if (m.isMesh) {
        m.castShadow = true
        m.receiveShadow = true
      }
    })

    root.add(dronePivot)
    parts.push({
      id: 'drone-mini-pro',
      label: 'MINI-PRO DRONE',
      object3D: dronePivot,
      technicalRole: 'solid',
      edgeThresholdDeg: 24,
      manifoldCreasesOnly: true,
      explodeOffset: [-0.03, 0.085, 0.03],
      explodeSpace: 'world',
      guideAnchors: [[0, -droneBottomOffset, 0]],
      calloutAnchor: [-0.085, 0.018, 0.02],
    })

    // 9. Takeoff Uplink Column & Signal Rings (physically joins Drone Pad <-> Drone underside)
    const columnGroup = new THREE.Group()
    columnGroup.name = 'drone_flight_column'
    const beamH = hoverM + 0.012
    const beam = new THREE.Mesh(
      ctx.tracker.g(new THREE.CylinderGeometry(0.011, 0.018, beamH, 36)),
      ctx.mat('glass-shell')
    )
    beam.position.set(P_DRONE.x, DRONE_PAD_TOP_Y + beamH * 0.5 - 0.002, P_DRONE.z)
    columnGroup.add(beam)

    const spine = new THREE.Mesh(
      ctx.tracker.g(new THREE.CylinderGeometry(0.0024, 0.0024, beamH, 36)),
      ctx.mat('accent-cyan')
    )
    spine.position.set(P_DRONE.x, DRONE_PAD_TOP_Y + beamH * 0.5 - 0.002, P_DRONE.z)
    columnGroup.add(spine)

    if (showSignalRings) {
      for (const [frac, outerR, innerR, slot] of [
        [0.34, 0.048, 0.042, 'accent-cyan'],
        [0.68, 0.034, 0.028, 'stream-amber'],
      ] as const) {
        const ring = new THREE.Mesh(
          createRoundedAnnulusGeometry(ctx.tracker, outerR, innerR, 0.0028, 48),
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
      explodeOffset: [-0.015, 0.035, 0.015],
      explodeSpace: 'world',
    })

    return {
      root,
      parts,
      groundingMode: 'auto-y0',
    }
  },
}
