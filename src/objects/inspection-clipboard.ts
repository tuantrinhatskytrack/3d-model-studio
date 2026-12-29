import * as THREE from 'three'
import { createRoundedRectShape } from '../core/geometry.ts'
import type { ObjectDefinition, PartSpec, ResourceTracker } from '../core/types.ts'

// Nominal dimensions: ~204 x 236 x 46 mm (1.0 = 1m)
const BOARD_W = 0.168
const BOARD_H = 0.220
const BOARD_D = 0.018

const CLIP_W = 0.072
const CLIP_H = 0.046
const CLIP_OVERHANG_TOP = 0.014
const CLIP_FRONT_Z = 0.032

const SHEET_W = 0.138
const SHEET_H = 0.184
const SHEET_BOTTOM_Y = 0.016
const SHEET_D = 0.007
const SHEET_BACK_Z = BOARD_D - 0.001
const SHEET_FRONT_Z = SHEET_BACK_Z + SHEET_D // 0.024 m

const CHECKBOX_OUTER = 0.026
const CHECKBOX_STROKE = 0.0034
const CHECKBOX_D = 0.0038

const LOUPE_X = 0.054
const LOUPE_Y = 0.092
const LOUPE_RING_R_OUTER = 0.052
const LOUPE_RING_R_INNER = 0.038
const LOUPE_RING_D = 0.014

function extrudeCleanPlateZ(
  tracker: ResourceTracker,
  width: number,
  height: number,
  depthZ: number,
  cornerRadius: number,
  curveSegments: number
): THREE.BufferGeometry {
  const shape = createRoundedRectShape(width, height, cornerRadius)
  const geom = tracker.g(
    new THREE.ExtrudeGeometry(shape, {
      depth: depthZ,
      bevelEnabled: false,
      curveSegments: cornerRadius > 0.0001 ? curveSegments : 1,
    })
  )
  geom.computeVertexNormals()
  geom.normalizeNormals()
  return geom
}

function buildCleanFrameGeom(
  tracker: ResourceTracker,
  size: number,
  strokeW: number,
  depthZ: number,
  outerRadius: number,
  curveSegments: number
): THREE.BufferGeometry {
  const innerSize = Math.max(0.002, size - 2 * strokeW)
  const clampedOuterR = Math.max(0, Math.min(outerRadius, size * 0.45))
  const innerR = Math.max(0, clampedOuterR - strokeW * 0.8)

  const outerShape = createRoundedRectShape(size, size, clampedOuterR)
  const innerPts = createRoundedRectShape(innerSize, innerSize, innerR).getPoints(
    innerR > 0.0001 ? curveSegments * 4 : 4
  )
  innerPts.reverse()
  outerShape.holes.push(new THREE.Path(innerPts))

  const geom = tracker.g(
    new THREE.ExtrudeGeometry(outerShape, {
      depth: depthZ,
      bevelEnabled: false,
      curveSegments: clampedOuterR > 0.0001 ? curveSegments : 1,
    })
  )
  geom.computeVertexNormals()
  geom.normalizeNormals()
  return geom
}

/**
 * Clean 2D checkmark contour centered near `(0, 0)` with span `widthM`.
 */
function buildCheckmarkShape(
  widthM: number,
  halfStrokeM: number,
  sharpCorners: boolean
): THREE.Shape {
  const p0 = new THREE.Vector2(-widthM * 0.46, -widthM * 0.02)
  const p1 = new THREE.Vector2(-widthM * 0.12, -widthM * 0.36)
  const p2 = new THREE.Vector2(widthM * 0.46, widthM * 0.38)

  const d01 = p1.clone().sub(p0).normalize()
  const d12 = p2.clone().sub(p1).normalize()

  const n01 = new THREE.Vector2(-d01.y, d01.x)
  const n12 = new THREE.Vector2(-d12.y, d12.x)

  const miterIntersect = (
    baseA: THREE.Vector2,
    dirA: THREE.Vector2,
    nA: THREE.Vector2,
    dirB: THREE.Vector2,
    nB: THREE.Vector2,
    sideSign: number
  ): THREE.Vector2 => {
    const aOff = baseA.clone().addScaledVector(nA, sideSign * halfStrokeM)
    const bOff = baseA.clone().addScaledVector(nB, sideSign * halfStrokeM)
    const det = dirA.x * -dirB.y - dirA.y * -dirB.x
    if (Math.abs(det) < 1e-6) return aOff
    const rhs = bOff.clone().sub(aOff)
    const t = (rhs.x * -dirB.y - rhs.y * -dirB.x) / det
    return aOff.addScaledVector(dirA, t)
  }

  const innerCorner = miterIntersect(p1, d01, n01, d12, n12, 1)
  const outerCorner = miterIntersect(p1, d01, n01, d12, n12, -1)

  const p0Top = p0.clone().addScaledVector(n01, halfStrokeM)
  const p0Bot = p0.clone().addScaledVector(n01, -halfStrokeM)
  const p2Bot = p2.clone().addScaledVector(n12, -halfStrokeM)
  const p2Top = p2.clone().addScaledVector(n12, halfStrokeM)

  const shape = new THREE.Shape()
  const rCap = sharpCorners ? 0 : halfStrokeM

  shape.moveTo(p0Top.x, p0Top.y)
  shape.lineTo(innerCorner.x, innerCorner.y)
  shape.lineTo(p2Top.x, p2Top.y)

  if (rCap > 0) {
    const ang2Top = Math.atan2(n12.y, n12.x)
    shape.absarc(p2.x, p2.y, halfStrokeM, ang2Top, ang2Top - Math.PI, true)
  } else {
    shape.lineTo(p2Bot.x, p2Bot.y)
  }

  if (rCap > 0) {
    const preOuter = p1
      .clone()
      .addScaledVector(n12, -halfStrokeM)
      .addScaledVector(d12, halfStrokeM * 0.72)
    const postOuter = p1
      .clone()
      .addScaledVector(n01, -halfStrokeM)
      .addScaledVector(d01, -halfStrokeM * 0.72)
    shape.lineTo(preOuter.x, preOuter.y)
    shape.quadraticCurveTo(outerCorner.x, outerCorner.y, postOuter.x, postOuter.y)
  } else {
    shape.lineTo(outerCorner.x, outerCorner.y)
  }

  shape.lineTo(p0Bot.x, p0Bot.y)

  if (rCap > 0) {
    const ang0Bot = Math.atan2(-n01.y, -n01.x)
    shape.absarc(p0.x, p0.y, halfStrokeM, ang0Bot, ang0Bot - Math.PI, true)
  } else {
    shape.lineTo(p0Top.x, p0Top.y)
  }
  shape.closePath()
  return shape
}

function extrudeCleanCheckmarkGeom(
  tracker: ResourceTracker,
  widthM: number,
  halfStrokeM: number,
  depthZ: number,
  sharpCorners: boolean,
  curveSegments: number
): THREE.BufferGeometry {
  const shape = buildCheckmarkShape(widthM, halfStrokeM, sharpCorners)
  const geom = tracker.g(
    new THREE.ExtrudeGeometry(shape, {
      depth: depthZ,
      bevelEnabled: false,
      curveSegments: sharpCorners ? 1 : curveSegments,
    })
  )
  geom.computeVertexNormals()
  geom.normalizeNormals()
  return geom
}

function buildCleanRingGeom(
  tracker: ResourceTracker,
  outerR: number,
  innerR: number,
  depthZ: number
): THREE.BufferGeometry {
  const outer = new THREE.Shape()
  outer.absarc(0, 0, outerR, 0, Math.PI * 2, false)
  const inner = new THREE.Path()
  inner.absarc(0, 0, innerR, 0, Math.PI * 2, true)
  outer.holes.push(inner)

  const geom = tracker.g(
    new THREE.ExtrudeGeometry(outer, {
      depth: depthZ,
      bevelEnabled: false,
      curveSegments: 48,
    })
  )
  geom.translate(0, 0, -depthZ * 0.5)
  geom.computeVertexNormals()
  geom.normalizeNormals()
  return geom
}

export const inspectionClipboardDefinition: ObjectDefinition = {
  id: 'inspection-clipboard',
  name: 'Checklist Clipboard & Magnifier Loupe',
  category: 'Desk & UI Icon',
  defaultDimensionsMm: [204, 236, 46],
  defaultView: {
    azimuthDeg: 32,
    elevationDeg: 18,
    blueprintCode: 'CHK_LOUPE_01',
  },
  materialSlots: [
    {
      id: 'board_orange',
      label: 'Clipboard Shell & Clip (Orange)',
      preset: 'matte-polymer',
      color: '#D97228',
      metalness: 0.02,
      roughness: 0.48,
      grainScale: 3,
    },
    {
      id: 'sheet_cream',
      label: 'Checklist Paper Sheet (Cream)',
      preset: 'matte-polymer',
      color: '#F2E7DA',
      metalness: 0.0,
      roughness: 0.72,
      grainScale: 2,
    },
    {
      id: 'slate_charcoal',
      label: 'Text Bars, Checkboxes & Loupe Frame',
      preset: 'matte-polymer',
      color: '#3A4550',
      metalness: 0.06,
      roughness: 0.44,
      grainScale: 3,
    },
    {
      id: 'check_blue',
      label: 'Checklist Ticks (Blue)',
      preset: 'gloss-polymer',
      color: '#256FA3',
      metalness: 0.04,
      roughness: 0.3,
      clearcoat: 0.5,
      clearcoatRoughness: 0.18,
      grainScale: 2,
    },
    {
      id: 'check_green',
      label: 'Verified Magnifier Checkmark (Green)',
      preset: 'gloss-polymer',
      color: '#5F9E42',
      metalness: 0.04,
      roughness: 0.3,
      clearcoat: 0.5,
      clearcoatRoughness: 0.18,
      grainScale: 2,
    },
    {
      id: 'loupe_glass',
      label: 'Optical Magnifier Lens Glass',
      preset: 'coated-glass',
      color: '#BEEAE4',
      metalness: 0.02,
      roughness: 0.08,
      transmission: 0.55,
      ior: 1.45,
      thickness: 0.005,
      opacity: 0.42,
      doubleSided: true,
      grainScale: 1,
    },
  ],
  params: [
    {
      id: 'cornerRadiusMm',
      label: 'Corner Radius',
      type: 'slider',
      min: 0,
      max: 18,
      step: 1,
      defaultValue: 12,
      unit: 'mm',
    },
    {
      id: 'loupeScale',
      label: 'Magnifier Scale',
      type: 'slider',
      min: 0.85,
      max: 1.15,
      step: 0.05,
      defaultValue: 1.0,
      unit: 'x',
    },
    {
      id: 'showLoupe',
      label: 'Show Magnifier',
      type: 'toggle',
      defaultValue: true,
    },
  ],
  build(ctx) {
    const cornerRadiusM = Number(ctx.params.cornerRadiusMm ?? 12) * 0.001
    const loupeScale = Number(ctx.params.loupeScale ?? 1.0)
    const showLoupe = ctx.params.showLoupe !== false

    const sharpCorners = cornerRadiusM <= 0.0001
    const curveSegs = sharpCorners ? 1 : 12

    const boardMat = ctx.mat('board_orange')
    const sheetMat = ctx.mat('sheet_cream')
    const slateMat = ctx.mat('slate_charcoal')
    const blueMat = ctx.mat('check_blue')
    const greenMat = ctx.mat('check_green')
    const glassMat = ctx.mat('loupe_glass')

    const root = new THREE.Group()
    root.name = 'inspection_clipboard_root'
    const parts: PartSpec[] = []

    // =========================================================================
    // 1. CLIPBOARD BACKING BOARD (Grounded at y = 0)
    // =========================================================================
    const boardGroup = new THREE.Group()
    boardGroup.name = 'clipboard_board'
    const boardGeom = extrudeCleanPlateZ(
      ctx.tracker,
      BOARD_W,
      BOARD_H,
      BOARD_D,
      cornerRadiusM,
      curveSegs
    )
    const boardMesh = new THREE.Mesh(boardGeom, boardMat)
    boardMesh.position.set(0, BOARD_H * 0.5, 0)
    boardGroup.add(boardMesh)
    root.add(boardGroup)
    parts.push({
      id: 'clipboard_board',
      label: 'Clipboard Backing Board',
      object3D: boardGroup,
      materialSlot: 'board_orange',
      technicalRole: 'solid',
      explodeOffset: [0, 0, -0.028],
      guideAnchors: [
        [0, BOARD_H * 0.5, BOARD_D],
        [0, BOARD_H - 0.02, BOARD_D * 0.5],
      ],
      calloutAnchor: [-BOARD_W * 0.48, BOARD_H * 0.72, BOARD_D * 0.5],
      edgeThresholdDeg: 24,
    })

    // =========================================================================
    // 2. TOP SPRING CLIP CLAMP
    // =========================================================================
    const clipGroup = new THREE.Group()
    clipGroup.name = 'top_clip'
    const clipRadiusM = Math.min(cornerRadiusM * 0.72, CLIP_H * 0.34)
    const clipCenterY = BOARD_H + CLIP_OVERHANG_TOP - CLIP_H * 0.5
    const clipGeom = extrudeCleanPlateZ(
      ctx.tracker,
      CLIP_W,
      CLIP_H,
      CLIP_FRONT_Z,
      clipRadiusM,
      curveSegs
    )
    const clipMesh = new THREE.Mesh(clipGeom, boardMat)
    clipMesh.position.set(0, clipCenterY, 0)
    clipGroup.add(clipMesh)
    root.add(clipGroup)
    parts.push({
      id: 'top_clip',
      label: 'Top Spring Clip',
      object3D: clipGroup,
      materialSlot: 'board_orange',
      technicalRole: 'solid',
      explodeOffset: [0, 0.038, 0.012],
      guideAnchors: [[0, BOARD_H - 0.008, BOARD_D * 0.5]],
      calloutAnchor: [0, clipCenterY + CLIP_H * 0.38, CLIP_FRONT_Z * 0.5],
      edgeThresholdDeg: 22,
    })

    // =========================================================================
    // 3. CREAM DOCUMENT PAPER SHEET
    // =========================================================================
    const sheetGroup = new THREE.Group()
    sheetGroup.name = 'paper_sheet'
    const sheetRadiusM = Math.max(0, cornerRadiusM * 0.65)
    const sheetCenterY = SHEET_BOTTOM_Y + SHEET_H * 0.5
    const sheetGeom = extrudeCleanPlateZ(
      ctx.tracker,
      SHEET_W,
      SHEET_H,
      SHEET_D,
      sheetRadiusM,
      curveSegs
    )
    const sheetMesh = new THREE.Mesh(sheetGeom, sheetMat)
    sheetMesh.position.set(0, sheetCenterY, SHEET_BACK_Z)
    sheetGroup.add(sheetMesh)
    root.add(sheetGroup)
    parts.push({
      id: 'paper_sheet',
      label: 'Checklist Paper Sheet',
      object3D: sheetGroup,
      materialSlot: 'sheet_cream',
      technicalRole: 'solid',
      explodeOffset: [0, 0, 0.014],
      guideAnchors: [[0, sheetCenterY, SHEET_BACK_Z]],
      calloutAnchor: [-SHEET_W * 0.48, SHEET_BOTTOM_Y + 0.024, SHEET_FRONT_Z],
      edgeThresholdDeg: 22,
    })

    // =========================================================================
    // 4. CHECKLIST SQUARE FRAMES, BLUE CHECKMARKS & SLATE TEXT BARS (3 ROWS)
    // =========================================================================
    const rowYValues = [0.156, 0.106, 0.056]
    const boxX = -0.041
    const boxRadiusM = Math.min(0.0048, cornerRadiusM * 0.3)

    const boxesGroup = new THREE.Group()
    boxesGroup.name = 'checklist_boxes'
    const boxGeom = buildCleanFrameGeom(
      ctx.tracker,
      CHECKBOX_OUTER,
      CHECKBOX_STROKE,
      CHECKBOX_D,
      boxRadiusM,
      10
    )
    for (const ry of rowYValues) {
      const boxMesh = new THREE.Mesh(boxGeom, slateMat)
      boxMesh.position.set(boxX, ry, SHEET_FRONT_Z - 0.0006)
      boxesGroup.add(boxMesh)
    }
    root.add(boxesGroup)
    parts.push({
      id: 'checklist_boxes',
      label: 'Checklist Checkbox Frames',
      object3D: boxesGroup,
      materialSlot: 'slate_charcoal',
      technicalRole: 'solid',
      explodeOffset: [0, 0, 0.032],
      guideAnchors: [[boxX, rowYValues[0], SHEET_FRONT_Z]],
      calloutAnchor: [boxX - CHECKBOX_OUTER * 0.5, rowYValues[1], SHEET_FRONT_Z + 0.002],
      edgeThresholdDeg: 20,
    })

    const blueChecksGroup = new THREE.Group()
    blueChecksGroup.name = 'blue_checkmarks'
    const blueCheckGeom = extrudeCleanCheckmarkGeom(
      ctx.tracker,
      0.027,
      0.0028,
      0.0052,
      sharpCorners,
      10
    )
    for (const ry of rowYValues) {
      const ckMesh = new THREE.Mesh(blueCheckGeom, blueMat)
      ckMesh.position.set(boxX + 0.0025, ry + 0.0022, SHEET_FRONT_Z - 0.0002)
      blueChecksGroup.add(ckMesh)
    }
    root.add(blueChecksGroup)
    parts.push({
      id: 'blue_checkmarks',
      label: 'Blue Row Checkmarks',
      object3D: blueChecksGroup,
      materialSlot: 'check_blue',
      technicalRole: 'solid',
      explodeOffset: [0, 0, 0.052],
      guideAnchors: [[boxX + 0.002, rowYValues[0] + 0.002, SHEET_FRONT_Z]],
      calloutAnchor: [boxX - 0.011, rowYValues[0] + 0.006, SHEET_FRONT_Z + 0.004],
      edgeThresholdDeg: 18,
    })

    const textBarsGroup = new THREE.Group()
    textBarsGroup.name = 'text_bars'
    const longBarW = 0.062
    const shortBarW = 0.042
    const barH = 0.0068
    const barD = 0.0038
    const barRadiusM = Math.min(barH * 0.48, cornerRadiusM * 0.28)
    const longBarGeom = extrudeCleanPlateZ(
      ctx.tracker,
      longBarW,
      barH,
      barD,
      barRadiusM,
      10
    )
    const shortBarGeom = extrudeCleanPlateZ(
      ctx.tracker,
      shortBarW,
      barH,
      barD,
      barRadiusM,
      10
    )

    const barLeftX = -0.015
    for (const ry of rowYValues) {
      const topBar = new THREE.Mesh(longBarGeom, slateMat)
      topBar.position.set(barLeftX + longBarW * 0.5, ry + 0.0065, SHEET_FRONT_Z - 0.0005)
      textBarsGroup.add(topBar)

      const botBar = new THREE.Mesh(shortBarGeom, slateMat)
      botBar.position.set(barLeftX + shortBarW * 0.5, ry - 0.0065, SHEET_FRONT_Z - 0.0005)
      textBarsGroup.add(botBar)
    }
    root.add(textBarsGroup)
    parts.push({
      id: 'text_bars',
      label: 'Checklist Item Bars',
      object3D: textBarsGroup,
      materialSlot: 'slate_charcoal',
      technicalRole: 'solid',
      explodeOffset: [0, 0, 0.036],
      guideAnchors: [[barLeftX + longBarW * 0.5, rowYValues[0] + 0.0065, SHEET_FRONT_Z]],
      calloutAnchor: [barLeftX + longBarW * 0.72, rowYValues[0] + 0.0065, SHEET_FRONT_Z + 0.003],
      edgeThresholdDeg: 20,
    })

    // =========================================================================
    // 5. MAGNIFYING LOUPE + CLEAN CYLINDER HANDLE + LENS + GREEN CHECKMARK
    // =========================================================================
    if (showLoupe) {
      const loupeAssemblyPivot = new THREE.Group()
      loupeAssemblyPivot.name = 'loupe_pivot'
      loupeAssemblyPivot.position.set(LOUPE_X, LOUPE_Y, SHEET_FRONT_Z + 0.0032)
      loupeAssemblyPivot.scale.setScalar(loupeScale)

      // 5a. Loupe Smooth Annular Ring & Simple Cylindrical Handle
      const loupeFrameGroup = new THREE.Group()
      loupeFrameGroup.name = 'loupe_frame'

      const rimGeom = buildCleanRingGeom(
        ctx.tracker,
        LOUPE_RING_R_OUTER,
        LOUPE_RING_R_INNER,
        LOUPE_RING_D
      )
      loupeFrameGroup.add(new THREE.Mesh(rimGeom, slateMat))

      const handleAngle = Math.PI * 0.22 // ~ +40 deg pointing down-right
      const handleAnchor = new THREE.Group()
      handleAnchor.rotation.z = handleAngle

      const stemGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0065, 0.0068, 0.016, 48))
      const stemMesh = new THREE.Mesh(stemGeom, slateMat)
      stemMesh.position.set(0, -(LOUPE_RING_R_OUTER + 0.004), 0)
      handleAnchor.add(stemMesh)

      const gripGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0115, 0.0115, 0.042, 48))
      const gripMesh = new THREE.Mesh(gripGeom, slateMat)
      gripMesh.position.set(0, -(LOUPE_RING_R_OUTER + 0.027), 0)
      handleAnchor.add(gripMesh)

      loupeFrameGroup.add(handleAnchor)
      loupeAssemblyPivot.add(loupeFrameGroup)

      parts.push({
        id: 'loupe_frame',
        label: 'Magnifier Frame & Grip',
        object3D: loupeFrameGroup,
        materialSlot: 'slate_charcoal',
        technicalRole: 'solid',
        explodeSpace: 'world',
        explodeOffset: [0.024, -0.012, 0.055],
        guideAnchors: [[0, 0, 0]],
        calloutAnchor: [
          Math.cos(handleAngle - Math.PI / 2) * (LOUPE_RING_R_OUTER + 0.045),
          Math.sin(handleAngle - Math.PI / 2) * (LOUPE_RING_R_OUTER + 0.045),
          0,
        ],
        edgeThresholdDeg: 24,
      })

      // 5b. Optical Translucent Glass Lens (`transparent-shell` so bars behind stay legible in CAD)
      const loupeGlassGroup = new THREE.Group()
      loupeGlassGroup.name = 'loupe_glass'
      const glassShape = new THREE.Shape()
      glassShape.absarc(0, 0, LOUPE_RING_R_INNER + 0.001, 0, Math.PI * 2, false)
      const glassDiscGeom = ctx.tracker.g(
        new THREE.ExtrudeGeometry(glassShape, {
          depth: 0.0036,
          bevelEnabled: false,
          curveSegments: 48,
        })
      )
      glassDiscGeom.translate(0, 0, -0.0018)
      glassDiscGeom.computeVertexNormals()
      glassDiscGeom.normalizeNormals()
      loupeGlassGroup.add(new THREE.Mesh(glassDiscGeom, glassMat))
      loupeAssemblyPivot.add(loupeGlassGroup)

      parts.push({
        id: 'loupe_glass',
        label: 'Optical Magnifier Lens',
        object3D: loupeGlassGroup,
        materialSlot: 'loupe_glass',
        technicalRole: 'transparent-shell',
        explodeSpace: 'world',
        explodeOffset: [0.024, -0.012, 0.072],
        guideAnchors: [[0, 0, 0]],
        calloutAnchor: [0, LOUPE_RING_R_INNER * 0.65, 0.002],
        edgeThresholdDeg: 24,
      })

      // 5c. Large Verified Green 3D Checkmark on Front of Lens
      const greenCheckGroup = new THREE.Group()
      greenCheckGroup.name = 'green_checkmark'
      const greenCheckGeom = extrudeCleanCheckmarkGeom(
        ctx.tracker,
        0.046,
        0.0048,
        0.0072,
        sharpCorners,
        12
      )
      const greenMesh = new THREE.Mesh(greenCheckGeom, greenMat)
      greenMesh.position.set(-0.001, 0.001, 0.0005)
      greenCheckGroup.add(greenMesh)
      loupeAssemblyPivot.add(greenCheckGroup)

      parts.push({
        id: 'green_checkmark',
        label: 'Verified Green Checkmark',
        object3D: greenCheckGroup,
        materialSlot: 'check_green',
        technicalRole: 'solid',
        explodeSpace: 'world',
        explodeOffset: [0.024, -0.012, 0.095],
        guideAnchors: [[0, 0, 0.002]],
        calloutAnchor: [0.018, 0.014, 0.006],
        edgeThresholdDeg: 18,
      })

      root.add(loupeAssemblyPivot)
    }

    return {
      root,
      parts,
      groundingMode: 'auto-y0',
    }
  },
}
