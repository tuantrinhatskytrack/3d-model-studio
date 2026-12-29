import * as THREE from 'three'
import type { ObjectDefinition, PartSpec, ResourceTracker } from '../core/types.ts'

// Nominal dimensions: 220 x 176 x 38 mm (meters: 1.0 = 1m)
const FOLDER_W = 0.220
const SPINE_H = 0.010
const WALL_THICK = 0.010

const BACK_INNER_Z = -0.009
const FRONT_INNER_Z = 0.009
const FRONT_OUTER_Z = FRONT_INNER_Z + WALL_THICK // +0.019

const BACK_TAB_H = 0.176
const BACK_SHOULDER_H = 0.156

const FRONT_LOW_H = 0.120
const FRONT_HIGH_H = 0.134

const SHEET_W = 0.194
const SHEET_THICK = 0.007
const SHEET_BASE_Y = SPINE_H
const SHEET_BASE_H = 0.124 // + default 12 mm peek => top at 0.146 m (between front 0.134 and back 0.156)

const SLOT_W = 0.124
const SLOT_H = 0.010
const SLOT_CENTER_Y = 0.044
const SLOT_DEPTH = 0.003

const STAR_X = 0.077
const STAR_Y = 0.100
const STAR_OUTER_R = 0.022
const STAR_INNER_R = 0.012
const STAR_RIM_THICK = 0.005
const STAR_APEX_Z = 0.011

function tracePolygonContour<T extends THREE.Path>(
  path: T,
  pts: Array<[number, number]>,
  cornerRadius: number
): T {
  const n = pts.length
  if (n < 3) return path

  if (cornerRadius <= 0.0001) {
    path.moveTo(pts[0][0], pts[0][1])
    for (let i = 1; i < n; i++) {
      path.lineTo(pts[i][0], pts[i][1])
    }
    path.closePath()
    return path
  }

  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n]
    const curr = pts[i]
    const next = pts[(i + 1) % n]

    const vPrevX = prev[0] - curr[0]
    const vPrevY = prev[1] - curr[1]
    const vNextX = next[0] - curr[0]
    const vNextY = next[1] - curr[1]

    const lenPrev = Math.hypot(vPrevX, vPrevY)
    const lenNext = Math.hypot(vNextX, vNextY)
    const trim = Math.min(cornerRadius, lenPrev * 0.44, lenNext * 0.44)

    const entryX = curr[0] + (vPrevX / lenPrev) * trim
    const entryY = curr[1] + (vPrevY / lenPrev) * trim
    const exitX = curr[0] + (vNextX / lenNext) * trim
    const exitY = curr[1] + (vNextY / lenNext) * trim

    if (i === 0) {
      path.moveTo(entryX, entryY)
    } else {
      path.lineTo(entryX, entryY)
    }
    path.quadraticCurveTo(curr[0], curr[1], exitX, exitY)
  }
  path.closePath()
  return path
}

function buildPolygonShape(
  pts: Array<[number, number]>,
  cornerRadius: number
): THREE.Shape {
  return tracePolygonContour(new THREE.Shape(), pts, cornerRadius)
}

function buildPolygonPath(
  pts: Array<[number, number]>,
  cornerRadius: number
): THREE.Path {
  return tracePolygonContour(new THREE.Path(), pts, cornerRadius)
}

function extrudePlanarZ(
  tracker: ResourceTracker,
  shape: THREE.Shape,
  depthZ: number,
  edgeBevel: number,
  curveSegments: number
): THREE.BufferGeometry {
  const bevelEnabled = edgeBevel > 0.0001
  const innerDepth = bevelEnabled ? Math.max(0.0005, depthZ - 2 * edgeBevel) : depthZ
  const geom = tracker.g(
    new THREE.ExtrudeGeometry(shape, {
      depth: innerDepth,
      bevelEnabled,
      bevelThickness: edgeBevel,
      bevelSize: edgeBevel,
      bevelSegments: bevelEnabled ? 2 : 1,
      curveSegments,
    })
  )
  // Shift geometry so it starts at z = 0 and reaches z = depthZ cleanly
  if (bevelEnabled) {
    geom.translate(0, 0, edgeBevel)
  }
  return geom
}

function buildFacetedStarGeometry(
  tracker: ResourceTracker,
  rOuter: number,
  rInner: number,
  rimDepth: number,
  apexZ: number
): THREE.BufferGeometry {
  const ringPts: Array<[number, number]> = []
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? rOuter : rInner
    const angle = Math.PI * 0.5 - i * (Math.PI / 5)
    ringPts.push([Math.cos(angle) * r, Math.sin(angle) * r])
  }

  const positions: number[] = []
  const uvs: number[] = []
  const invSpan = 1 / (2 * rOuter)

  const pushVert = (x: number, y: number, z: number) => {
    positions.push(x, y, z)
    uvs.push(x * invSpan + 0.5, y * invSpan + 0.5)
  }

  const pushTri = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number
  ) => {
    pushVert(ax, ay, az)
    pushVert(bx, by, bz)
    pushVert(cx, cy, cz)
  }

  for (let i = 0; i < 10; i++) {
    const [x0, y0] = ringPts[i]
    const [x1, y1] = ringPts[(i + 1) % 10]

    // Front faceted pyramid triangle (+Z outward)
    pushTri(0, 0, apexZ, x1, y1, rimDepth, x0, y0, rimDepth)
    // Back sealing cap (-Z outward)
    pushTri(0, 0, 0, x0, y0, 0, x1, y1, 0)
    // Perimeter side wall quad (outward normal along star rim)
    pushTri(x0, y0, rimDepth, x1, y1, rimDepth, x1, y1, 0)
    pushTri(x0, y0, rimDepth, x1, y1, 0, x0, y0, 0)
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geom.computeVertexNormals()
  return tracker.g(geom)
}

export const sharpFolderDefinition: ObjectDefinition = {
  id: 'sharp-folder',
  name: 'Sharp Folder',
  category: 'Desk & UI Icon',
  defaultDimensionsMm: [220, 176, 44],
  defaultView: {
    azimuthDeg: 35,
    elevationDeg: 22,
    blueprintCode: 'FLD-01',
  },
  materialSlots: [
    {
      id: 'folder_shell',
      label: 'Folder Shell',
      preset: 'matte-polymer',
      color: '#F59E0B',
      metalness: 0.02,
      roughness: 0.46,
      grainScale: 3,
    },
    {
      id: 'inner_sheet',
      label: 'Inner Document Sheet',
      preset: 'matte-polymer',
      color: '#F8CFA0',
      metalness: 0.0,
      roughness: 0.72,
      grainScale: 2,
    },
    {
      id: 'corner_star',
      label: 'Corner Star Badge',
      preset: 'gloss-polymer',
      color: '#FFC024',
      metalness: 0.06,
      roughness: 0.24,
      clearcoat: 0.65,
    },
  ],
  params: [
    {
      id: 'cornerRadiusMm',
      label: 'Corner Radius',
      type: 'slider',
      min: 0,
      max: 16,
      step: 1,
      defaultValue: 0,
      unit: 'mm',
    },
    {
      id: 'openTiltDeg',
      label: 'Pocket Open Angle',
      type: 'slider',
      min: 0,
      max: 10,
      step: 0.5,
      defaultValue: 3,
      unit: 'deg',
    },
    {
      id: 'sheetPeekMm',
      label: 'Document Peek',
      type: 'slider',
      min: 0,
      max: 24,
      step: 1,
      defaultValue: 12,
      unit: 'mm',
    },
    {
      id: 'showStar',
      label: 'Show Corner Star',
      type: 'toggle',
      defaultValue: true,
    },
  ],
  build(ctx) {
    const cornerRadiusM = Number(ctx.params.cornerRadiusMm ?? 0) * 0.001
    const openTiltRad = THREE.MathUtils.degToRad(Number(ctx.params.openTiltDeg ?? 3))
    const sheetPeekM = Number(ctx.params.sheetPeekMm ?? 12) * 0.001
    const showStar = ctx.params.showStar !== false

    // When cornerRadius is 0, keep edge bevel at 0 too so all corners stay crisp 90 deg
    const edgeBevel = cornerRadiusM > 0.0001 ? Math.min(0.0014, cornerRadiusM * 0.25) : 0
    const curveSegments = cornerRadiusM > 0.0001 ? 12 : 1

    const shellMat = ctx.mat('folder_shell')
    const sheetMat = ctx.mat('inner_sheet')
    const starMat = ctx.mat('corner_star')

    const root = new THREE.Group()
    root.name = 'sharp_folder_root'
    const parts: PartSpec[] = []

    const halfW = FOLDER_W * 0.5

    // =========================================================================
    // 1. BASE SPINE (Flat bottom channel connecting back and front walls at y = 0)
    // =========================================================================
    const spineGroup = new THREE.Group()
    spineGroup.name = 'spine'
    const spineDepth = FRONT_INNER_Z - BACK_INNER_Z // 18 mm clear bridge
    const spineBridge = new THREE.Mesh(
      trackerG(ctx.tracker, FOLDER_W, SPINE_H, spineDepth),
      shellMat
    )
    spineBridge.position.set(0, SPINE_H * 0.5, (BACK_INNER_Z + FRONT_INNER_Z) * 0.5)
    spineGroup.add(spineBridge)

    // Hidden internal bridge tongue securing tilted front flap bottom when openTiltDeg > 0
    const spineTongue = new THREE.Mesh(
      trackerG(ctx.tracker, FOLDER_W - 0.004, SPINE_H - 0.001, 0.008),
      shellMat
    )
    spineTongue.position.set(0, (SPINE_H - 0.001) * 0.5 + 0.0002, FRONT_INNER_Z + 0.003)
    spineGroup.add(spineTongue)

    root.add(spineGroup)
    parts.push({
      id: 'spine',
      label: 'BASE SPINE',
      object3D: spineGroup,
      materialSlot: 'folder_shell',
      technicalRole: 'solid',
      explodeOffset: [0, -0.018, 0],
      guideAnchors: [
        [-0.08, SPINE_H * 0.5, 0],
        [0.08, SPINE_H * 0.5, 0],
      ],
      calloutAnchor: [0, SPINE_H * 0.5, FRONT_INNER_Z * 0.4],
    })

    // =========================================================================
    // 2. BACK COVER WITH TOP-LEFT STEPPED TAB
    // =========================================================================
    const backGroup = new THREE.Group()
    backGroup.name = 'back_cover'
    const backOutline: Array<[number, number]> = [
      [-halfW, 0],
      [halfW, 0],
      [halfW, BACK_SHOULDER_H],
      [-0.008, BACK_SHOULDER_H],
      [-0.030, BACK_TAB_H],
      [-halfW, BACK_TAB_H],
    ]
    const backShape = buildPolygonShape(backOutline, cornerRadiusM)
    const backGeom = extrudePlanarZ(
      ctx.tracker,
      backShape,
      WALL_THICK,
      edgeBevel,
      curveSegments
    )
    const backMesh = new THREE.Mesh(backGeom, shellMat)
    backMesh.position.set(0, 0, BACK_INNER_Z - WALL_THICK)
    backGroup.add(backMesh)

    root.add(backGroup)
    parts.push({
      id: 'back_cover',
      label: 'BACK COVER TAB',
      object3D: backGroup,
      materialSlot: 'folder_shell',
      technicalRole: 'solid',
      explodeOffset: [0, 0, -0.045],
      guideAnchors: [
        [-0.08, SPINE_H * 0.5, BACK_INNER_Z],
        [0.08, SPINE_H * 0.5, BACK_INNER_Z],
        [-0.07, BACK_TAB_H * 0.72, BACK_INNER_Z],
      ],
      calloutAnchor: [-0.070, BACK_TAB_H - 0.008, BACK_INNER_Z - WALL_THICK * 0.5],
    })

    // =========================================================================
    // 3. INNER DOCUMENT SHEET (Flat rectangular insert seated on base spine)
    // =========================================================================
    const sheetGroup = new THREE.Group()
    sheetGroup.name = 'inner_sheet'
    // Pivot slightly above spine base so document nests cleanly inside open pocket
    sheetGroup.position.set(0, SHEET_BASE_Y, 0)
    sheetGroup.rotation.x = openTiltRad * 0.45

    const sheetH = SHEET_BASE_H + sheetPeekM
    const sheetHalfW = SHEET_W * 0.5
    const sheetOutline: Array<[number, number]> = [
      [-sheetHalfW, 0],
      [sheetHalfW, 0],
      [sheetHalfW, sheetH],
      [-sheetHalfW, sheetH],
    ]
    const sheetShape = buildPolygonShape(sheetOutline, cornerRadiusM * 0.75)
    const sheetGeom = extrudePlanarZ(
      ctx.tracker,
      sheetShape,
      SHEET_THICK,
      edgeBevel * 0.6,
      curveSegments
    )
    const sheetMesh = new THREE.Mesh(sheetGeom, sheetMat)
    sheetMesh.position.set(0, -0.001, -SHEET_THICK * 0.5)
    sheetGroup.add(sheetMesh)

    root.add(sheetGroup)
    parts.push({
      id: 'inner_sheet',
      label: 'DOCUMENT SHEET',
      object3D: sheetGroup,
      materialSlot: 'inner_sheet',
      technicalRole: 'solid',
      explodeOffset: [0, 0.052, 0],
      explodeSpace: 'world',
      guideAnchors: [
        [-0.06, 0.02, 0],
        [0.06, 0.02, 0],
      ],
      calloutAnchor: [0.045, sheetH - 0.008, 0],
    })

    // =========================================================================
    // 4. FRONT FLAP WITH TOP-RIGHT STEP & CRISP HORIZONTAL RECESSED GROOVE
    // =========================================================================
    const frontGroup = new THREE.Group()
    frontGroup.name = 'front_cover'
    // Pivot along bottom-front outer line so opening forward (+X rotation) keeps minY >= 0
    frontGroup.position.set(0, 0, FRONT_OUTER_Z)
    frontGroup.rotation.x = openTiltRad

    const frontOutline: Array<[number, number]> = [
      [-halfW, 0],
      [halfW, 0],
      [halfW, FRONT_HIGH_H],
      [0.018, FRONT_HIGH_H],
      [-0.004, FRONT_LOW_H],
      [-halfW, FRONT_LOW_H],
    ]
    const frontRearDepth = WALL_THICK - SLOT_DEPTH
    const frontRearShape = buildPolygonShape(frontOutline, cornerRadiusM)
    const frontRearGeom = extrudePlanarZ(
      ctx.tracker,
      frontRearShape,
      frontRearDepth,
      edgeBevel,
      curveSegments
    )
    const frontRearMesh = new THREE.Mesh(frontRearGeom, shellMat)
    frontRearMesh.position.set(0, 0, -WALL_THICK)
    frontGroup.add(frontRearMesh)

    // Front outer bezel skin with CSG-free rectangular slot cutout
    const frontFaceShape = buildPolygonShape(frontOutline, cornerRadiusM)
    const slotHalfW = SLOT_W * 0.5
    const slotHalfH = SLOT_H * 0.5
    const slotHole = buildPolygonPath(
      [
        [-slotHalfW, SLOT_CENTER_Y - slotHalfH],
        [-slotHalfW, SLOT_CENTER_Y + slotHalfH],
        [slotHalfW, SLOT_CENTER_Y + slotHalfH],
        [slotHalfW, SLOT_CENTER_Y - slotHalfH],
      ],
      cornerRadiusM * 0.35
    )
    frontFaceShape.holes.push(slotHole)

    const frontFaceGeom = extrudePlanarZ(
      ctx.tracker,
      frontFaceShape,
      SLOT_DEPTH,
      edgeBevel,
      curveSegments
    )
    const frontFaceMesh = new THREE.Mesh(frontFaceGeom, shellMat)
    frontFaceMesh.position.set(0, 0, -SLOT_DEPTH)
    frontGroup.add(frontFaceMesh)

    root.add(frontGroup)
    parts.push({
      id: 'front_cover',
      label: 'FRONT POCKET FLAP',
      object3D: frontGroup,
      materialSlot: 'folder_shell',
      technicalRole: 'solid',
      explodeOffset: [0, 0, 0.045],
      explodeSpace: 'world',
      guideAnchors: [
        [-0.08, SPINE_H * 0.5, -WALL_THICK],
        [0.08, SPINE_H * 0.5, -WALL_THICK],
      ],
      calloutAnchor: [0.042, FRONT_HIGH_H - 0.012, -SLOT_DEPTH * 0.5],
    })

    // =========================================================================
    // 5. TOGGLEABLE CORNER STAR BADGE (Faceted 5-pointed star on top-right corner)
    // =========================================================================
    if (showStar) {
      const starGroup = new THREE.Group()
      starGroup.name = 'corner_star'
      // Match front flap hinge so badge stays flush against front-right corner at all tilt angles
      starGroup.position.set(0, 0, FRONT_OUTER_Z)
      starGroup.rotation.x = openTiltRad

      const starGeom = buildFacetedStarGeometry(
        ctx.tracker,
        STAR_OUTER_R,
        STAR_INNER_R,
        STAR_RIM_THICK,
        STAR_APEX_Z
      )
      const starMesh = new THREE.Mesh(starGeom, starMat)
      starMesh.position.set(STAR_X, STAR_Y, -0.0005)
      starGroup.add(starMesh)

      root.add(starGroup)
      parts.push({
        id: 'corner_star',
        label: 'STAR BADGE',
        object3D: starGroup,
        materialSlot: 'corner_star',
        technicalRole: 'solid',
        explodeOffset: [0, 0, 0.078],
        explodeSpace: 'world',
        guideAnchors: [[STAR_X, STAR_Y, -0.0005]],
        calloutAnchor: [STAR_X, STAR_Y, STAR_APEX_Z],
      })
    }

    return {
      root,
      parts,
      groundingMode: 'auto-y0',
    }
  },
}

function trackerG(
  tracker: ResourceTracker,
  w: number,
  h: number,
  d: number
): THREE.BoxGeometry {
  return tracker.g(new THREE.BoxGeometry(w, h, d))
}
