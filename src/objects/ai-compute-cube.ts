import * as THREE from 'three'
import {
  createHollowLatheGeometry,
  createRoundedExtrudeBox,
} from '../core/geometry.ts'
import { createProceduralTexture } from '../core/materials.ts'
import type { ObjectDefinition, PartSpec, ResourceTracker } from '../core/types.ts'

/**
 * Creates a symmetric 45°-chamfered octagon / clipped rectangle shape centered at (0, 0).
 */
function createChamferRectShape(width: number, height: number, chamfer: number): THREE.Shape {
  const hw = width * 0.5
  const hh = height * 0.5
  const c = Math.min(chamfer, hw * 0.48, hh * 0.48)
  const s = new THREE.Shape()
  s.moveTo(-hw + c, -hh)
  s.lineTo(hw - c, -hh)
  s.lineTo(hw, -hh + c)
  s.lineTo(hw, hh - c)
  s.lineTo(hw - c, hh)
  s.lineTo(-hw + c, hh)
  s.lineTo(-hw, hh - c)
  s.lineTo(-hw, -hh + c)
  s.closePath()
  return s
}

/**
 * Generates an extruded hollow perimeter frame (outer chamfered rectangle minus inner chamfered aperture)
 * so every face bezel steps cleanly into the recessed optical chamber without CSG triangles.
 */
function createChamferFrameBezelGeometry(
  tracker: { g: <T extends THREE.BufferGeometry>(geom: T) => T },
  outerSize: number,
  outerChamfer: number,
  innerSize: number,
  innerChamfer: number,
  depth: number,
  bevelSize: number,
  bevelThickness: number
): THREE.BufferGeometry {
  const shape = createChamferRectShape(outerSize, outerSize, outerChamfer)
  const holePts = createChamferRectShape(innerSize, innerSize, innerChamfer).getPoints(16).reverse()
  shape.holes.push(new THREE.Path(holePts))
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSize,
    bevelThickness,
    bevelSegments: 2,
    curveSegments: 8,
  })
  geom.translate(0, 0, -depth * 0.5)
  geom.computeVertexNormals()
  return tracker.g(geom)
}

/**
 * Smooth pastel holographic rainbow gradient texture generated purely via TypedArray math
 * for identical WebGL browser & headless Node `.glb` export.
 */
function buildIridescentPrismTexture(
  tracker: ResourceTracker,
  hueShiftDeg: number,
  vignetteStrength: number
): THREE.Texture {
  const stops: Array<[number, number, number]> = [
    [68, 214, 248],  // luminous cyan
    [104, 238, 178], // vivid pastel mint
    [254, 220, 92],  // warm sunlit gold
    [248, 132, 176], // holographic coral rose
    [168, 128, 248], // iridescent violet
    [68, 214, 248],  // loop cleanly back to cyan
  ]

  const sampleSpectrum = (t01: number): [number, number, number] => {
    const wrapped = ((t01 % 1) + 1) % 1
    const scaled = wrapped * (stops.length - 1)
    const i0 = Math.floor(scaled)
    const i1 = Math.min(stops.length - 1, i0 + 1)
    const f = scaled - i0
    const smooth = f * f * (3 - 2 * f)
    return [
      stops[i0][0] + (stops[i1][0] - stops[i0][0]) * smooth,
      stops[i0][1] + (stops[i1][1] - stops[i0][1]) * smooth,
      stops[i0][2] + (stops[i1][2] - stops[i0][2]) * smooth,
    ]
  }

  const shift01 = hueShiftDeg / 360

  return createProceduralTexture(
    tracker,
    256,
    256,
    (buf, w, h) => {
      for (let y = 0; y < h; y++) {
        const v = y / (h - 1)
        const dv = (v - 0.5) * 2
        for (let x = 0; x < w; x++) {
          const u = x / (w - 1)
          const du = (u - 0.5) * 2

          // Diagonal iridescent interference wave matching curved prismatic reflection
          const diag = u * 0.62 + (1 - v) * 0.54 + Math.sin((u - v) * Math.PI) * 0.08 + shift01
          let [r, g, b] = sampleSpectrum(diag)

          // Soft specular diagonal gleam + subtle rim Fresnel highlight
          const gleam = Math.exp(-Math.pow((u + v - 0.92) * 3.1, 2)) * 34
          const radial = Math.min(1, Math.hypot(du, dv) * 0.85)
          const shade = 1 - vignetteStrength * radial * radial

          r = Math.min(255, Math.max(0, Math.round(r * shade + gleam)))
          g = Math.min(255, Math.max(0, Math.round(g * shade + gleam)))
          b = Math.min(255, Math.max(0, Math.round(b * shade + gleam)))

          const idx = (y * w + x) * 4
          buf[idx] = r
          buf[idx + 1] = g
          buf[idx + 2] = b
          buf[idx + 3] = 255
        }
      }
    },
    THREE.SRGBColorSpace,
    1
  )
}

/**
 * Clean geometric sans-serif `"AI"` emblem shapes (`A` with crisp triangular cutout + `I` bar)
 * scaled to `emblemHeight` meters and centered at `(0, 0)`.
 */
function buildAiWordmarkShapes(emblemHeight: number): THREE.Shape[] {
  const h = emblemHeight
  const hh = h * 0.5
  const letterGap = h * 0.18
  const aWidth = h * 0.78
  const iWidth = h * 0.21
  const totalW = aWidth + letterGap + iWidth
  const leftX = -totalW * 0.5

  // 'A' geometry: crisp slanted legs with flat apex & horizontal crossbar
  const apexHalf = h * 0.095
  const legW = h * 0.19
  const aLeft = leftX
  const aRight = leftX + aWidth
  const aCenter = (aLeft + aRight) * 0.5

  const barBottom = -hh + h * 0.22
  const barTop = -hh + h * 0.39
  const innerTopY = hh - h * 0.21

  // Outer silhouette of 'A'
  const aShape = new THREE.Shape()
  aShape.moveTo(aLeft, -hh)
  aShape.lineTo(aLeft + legW, -hh)
  // Up inner-left leg to crossbar bottom
  const slopeDx = aCenter - apexHalf - aLeft
  const innerOffsetAtBar = ((barBottom - -hh) / h) * (slopeDx - legW * 0.25)
  aShape.lineTo(aLeft + legW + innerOffsetAtBar, barBottom)
  aShape.lineTo(aRight - legW - innerOffsetAtBar, barBottom)
  aShape.lineTo(aRight - legW, -hh)
  aShape.lineTo(aRight, -hh)
  aShape.lineTo(aCenter + apexHalf, hh)
  aShape.lineTo(aCenter - apexHalf, hh)
  aShape.closePath()

  // Counter-hole triangle inside upper 'A'
  const holeLeftAtBar = aLeft + legW + ((barTop - -hh) / h) * (slopeDx - legW * 0.25)
  const holeRightAtBar = aRight - legW - ((barTop - -hh) / h) * (slopeDx - legW * 0.25)
  const aHole = new THREE.Path()
  aHole.moveTo(holeLeftAtBar, barTop)
  aHole.lineTo(aCenter, innerTopY)
  aHole.lineTo(holeRightAtBar, barTop)
  aHole.closePath()
  aShape.holes.push(aHole)

  // 'I' crisp vertical stem matching cap height & stroke thickness
  const iLeft = aRight + letterGap
  const iShape = new THREE.Shape()
  iShape.moveTo(iLeft, -hh)
  iShape.lineTo(iLeft + iWidth, -hh)
  iShape.lineTo(iLeft + iWidth, hh)
  iShape.lineTo(iLeft, hh)
  iShape.closePath()

  return [aShape, iShape]
}

export const aiComputeCubeDefinition: ObjectDefinition = {
  id: 'ai-compute-cube',
  name: 'Axial AI Optical Compute Cube',
  category: 'Edge AI Hardware',
  defaultDimensionsMm: [180, 214, 180],
  defaultView: {
    azimuthDeg: 38,
    elevationDeg: 26,
    blueprintCode: 'AXIAL_AI_CUBE_01',
  },
  materialSlots: [
    {
      id: 'shell-ceramic',
      label: 'Sculpted Matte Ceramic Shell',
      preset: 'ceramic',
      color: '#e2e8f0',
      metalness: 0.03,
      roughness: 0.42,
      clearcoat: 0.12,
      clearcoatRoughness: 0.28,
      grainScale: 3,
    },
    {
      id: 'chassis-anodized',
      label: 'Anodized Dark Alloy Core',
      preset: 'anodized-aluminum',
      color: '#222731',
      metalness: 0.78,
      roughness: 0.34,
      grainScale: 5,
    },
    {
      id: 'machined-titanium',
      label: 'CNC Titanium Corner Pillars',
      preset: 'brushed-silver',
      color: '#9aa4b3',
      metalness: 0.88,
      roughness: 0.24,
      grainScale: 5,
    },
    {
      id: 'cyan-accent-led',
      label: 'Cyan Optical Edge Halo & Vents',
      preset: 'emissive-led',
      color: '#67e8f9',
      emissive: '#22d3ee',
      emissiveIntensity: 3.1,
      roughness: 0.14,
      grainScale: 2,
    },
    {
      id: 'optical-window',
      label: 'Beveled Optical Chamber Glass',
      preset: 'coated-glass',
      color: '#ffffff',
      metalness: 0.02,
      roughness: 0.04,
      transmission: 0.94,
      ior: 1.52,
      thickness: 0.004,
      opacity: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      grainScale: 2,
    },
    {
      id: 'ai-wordmark-ink',
      label: 'AI Faceplate Emblem Finish',
      preset: 'anodized-aluminum',
      color: '#1b2029',
      metalness: 0.52,
      roughness: 0.22,
      clearcoat: 0.6,
      clearcoatRoughness: 0.12,
      grainScale: 3,
    },
  ],
  params: [
    {
      id: 'prismHueShiftDeg',
      label: 'Prismatic Hue Shift',
      type: 'slider',
      min: 0,
      max: 360,
      step: 5,
      defaultValue: 0,
      unit: 'deg',
    },
    {
      id: 'aiWordmarkScale',
      label: '"AI" Wordmark Scale',
      type: 'slider',
      min: 0.7,
      max: 1.4,
      step: 0.05,
      defaultValue: 1.0,
      unit: 'x',
    },
    {
      id: 'bevelDepthMm',
      label: 'Aperture Bevel Depth',
      type: 'slider',
      min: 8,
      max: 16,
      step: 1,
      defaultValue: 11,
      unit: 'mm',
    },
    {
      id: 'showAccentLights',
      label: 'Show Corner & Pedestal Glow Trims',
      type: 'toggle',
      defaultValue: true,
    },
  ],
  build: ctx => {
    const hueShift = Number(ctx.params.prismHueShiftDeg ?? 0)
    const aiScale = Number(ctx.params.aiWordmarkScale ?? 1.0)
    const bevelDepth = Number(ctx.params.bevelDepthMm ?? 11) / 1000
    const showLights = Boolean(ctx.params.showAccentLights ?? true)

    const root = new THREE.Group()
    root.name = 'ai-compute-cube'

    // Key dimensional constants (meters): 168mm cube sitting on 46mm pedestal
    const cubeSize = 0.168
    const cubeHalf = cubeSize * 0.5 // 0.084
    const cubeCenterY = 0.044 + cubeHalf // 0.128
    const cornerChamfer = 0.022
    const frameThick = 0.014

    // =========================================================================
    // 1. BASE PEDESTAL PLINTH, GLOW RING & 4 MACHINED CORNER FEET
    // =========================================================================
    const pedestalGroup = new THREE.Group()
    pedestalGroup.name = 'pedestal-base'

    // Bottom stepped alloy plinth plate
    const plinthGeom = createRoundedExtrudeBox(ctx.tracker, 0.146, 0.006, 0.146, 0.014, 2, 10)
    const plinthMesh = new THREE.Mesh(plinthGeom, ctx.mat('shell-ceramic'))
    plinthMesh.position.set(0, 0.003, 0)
    pedestalGroup.add(plinthMesh)

    // Upper dark recessed dock collar
    const dockCoreGeom = createRoundedExtrudeBox(ctx.tracker, 0.114, 0.042, 0.114, 0.01, 2, 10)
    const dockCoreMesh = new THREE.Mesh(dockCoreGeom, ctx.mat('chassis-anodized'))
    dockCoreMesh.position.set(0, 0.026, 0)
    pedestalGroup.add(dockCoreMesh)

    // Horizontal heat-sink cooling louvers along lower pedestal sides
    const finGeom = createRoundedExtrudeBox(ctx.tracker, 0.12, 0.0022, 0.12, 0.01, 1, 8)
    for (const fy of [0.015, 0.022, 0.029, 0.036]) {
      const fin = new THREE.Mesh(finGeom, ctx.mat('machined-titanium'))
      fin.position.set(0, fy, 0)
      pedestalGroup.add(fin)
    }

    // Perimeter cyan halo rim loop recessed around pedestal deck
    if (showLights) {
      const haloOuter = createChamferRectShape(0.14, 0.14, 0.013)
      const haloInner = createChamferRectShape(0.132, 0.132, 0.011).getPoints(16).reverse()
      haloOuter.holes.push(new THREE.Path(haloInner))
      const haloGeom = ctx.tracker.g(
        new THREE.ExtrudeGeometry(haloOuter, {
          depth: 0.0028,
          bevelEnabled: false,
          curveSegments: 8,
        })
      )
      haloGeom.rotateX(-Math.PI / 2)
      const haloMesh = new THREE.Mesh(haloGeom, ctx.mat('cyan-accent-led'))
      haloMesh.position.set(0, 0.0052, 0)
      pedestalGroup.add(haloMesh)

      // Twin cyan micro diagnostic light bars on +Z & +X pedestal faces
      const diagBarGeom = createRoundedExtrudeBox(ctx.tracker, 0.024, 0.003, 0.004, 0.001, 1, 6)
      for (const bx of [-0.02, 0.018]) {
        const barF = new THREE.Mesh(diagBarGeom, ctx.mat('cyan-accent-led'))
        barF.position.set(bx, 0.021, 0.058)
        pedestalGroup.add(barF)

        const barR = new THREE.Mesh(diagBarGeom, ctx.mat('cyan-accent-led'))
        barR.rotation.y = Math.PI / 2
        barR.position.set(0.058, 0.021, bx)
        pedestalGroup.add(barR)
      }
    }

    root.add(pedestalGroup)

    // 4 Machined Cylindrical Corner Struts & Anchors (join plinth cleanly into cube underside)
    const pillarsGroup = new THREE.Group()
    pillarsGroup.name = 'corner-pillars'

    const footPadGeom = createHollowLatheGeometry(
      ctx.tracker,
      [
        [0.014, 0.0],
        [0.014, 0.005],
        [0.0115, 0.007],
        [0.011, 0.044],
        [0.0135, 0.046],
        [0.0135, 0.052],
      ],
      0.003,
      { radialSegments: 32, innerBoreRadius: 0.004 }
    )
    const collarRingGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.0125, 0.0125, 0.008, 32))

    const legOffset = 0.056
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const pillar = new THREE.Mesh(footPadGeom, ctx.mat('machined-titanium'))
        pillar.position.set(sx * legOffset, 0.001, sz * legOffset)
        pillarsGroup.add(pillar)

        const darkCollar = new THREE.Mesh(collarRingGeom, ctx.mat('chassis-anodized'))
        darkCollar.position.set(sx * legOffset, 0.038, sz * legOffset)
        pillarsGroup.add(darkCollar)
      }
    }
    root.add(pillarsGroup)

    // =========================================================================
    // 2. INTERNAL IRIDESCENT PRISM OPTICAL CHAMBER & COMPUTE CORE
    // =========================================================================
    const prismFlushTex = buildIridescentPrismTexture(ctx.tracker, hueShift, 0.08)
    const prismChamberTex = buildIridescentPrismTexture(ctx.tracker, hueShift + 18, 0.24)

    const prismFlushMat = ctx.tracker.m(
      new THREE.MeshPhysicalMaterial({
        name: 'iridescent-prism-flush',
        color: '#ffffff',
        map: prismFlushTex,
        emissive: '#ffffff',
        emissiveMap: prismFlushTex,
        emissiveIntensity: 0.36,
        metalness: 0.05,
        roughness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        iridescence: 1.0,
        iridescenceIOR: 1.44,
      })
    )

    const prismChamberMat = ctx.tracker.m(
      new THREE.MeshPhysicalMaterial({
        name: 'iridescent-prism-chamber',
        color: '#ffffff',
        map: prismChamberTex,
        emissive: '#ffffff',
        emissiveMap: prismChamberTex,
        emissiveIntensity: 0.46,
        metalness: 0.08,
        roughness: 0.14,
        clearcoat: 0.9,
        clearcoatRoughness: 0.05,
        iridescence: 1.0,
        iridescenceIOR: 1.38,
      })
    )

    const coreGroup = new THREE.Group()
    coreGroup.name = 'optical-core'
    coreGroup.position.set(0, cubeCenterY, 0)

    // Recessed glowing optical prism chamber walls (clean per-face [0,1] UVs via BoxGeometry)
    const chamberWallGeom = ctx.tracker.g(
      new THREE.BoxGeometry(cubeSize - 0.032, cubeSize - 0.032, cubeSize - 0.032)
    )
    const chamberWallMesh = new THREE.Mesh(chamberWallGeom, prismChamberMat)
    coreGroup.add(chamberWallMesh)

    // Dark internal structural chassis skeleton + cooling ribs gripping chamber corners
    const innerRibGeom = createRoundedExtrudeBox(
      ctx.tracker,
      cubeSize - 0.024,
      cubeSize - 0.024,
      cubeSize - 0.024,
      0.01,
      1,
      8
    )
    const innerRibMesh = new THREE.Mesh(innerRibGeom, ctx.mat('chassis-anodized'))
    innerRibMesh.scale.set(0.86, 0.86, 0.86)
    coreGroup.add(innerRibMesh)

    root.add(coreGroup)

    // =========================================================================
    // 3. CHAMFERED WHITE CERAMIC CUBE HOUSING & RECESSED WINDOW BEZELS
    // =========================================================================
    const chassisGroup = new THREE.Group()
    chassisGroup.name = 'cube-chassis'
    chassisGroup.position.set(0, cubeCenterY, 0)

    // Outer 12-edge chamfered frame beams + 8 corner blocks built cleanly from hollow face bezels
    // so +Z (front-left), +Y (top), -X (rear-left), -Z (rear-right) have deep stepped window openings
    const bezelOuter = cubeSize - 0.008 // 0.160m before bevel expansion -> 0.168m total
    const bezelBevel = 0.006
    const faceBezelGeom = createChamferFrameBezelGeometry(
      ctx.tracker,
      bezelOuter,
      cornerChamfer,
      0.098,
      0.015,
      frameThick,
      bezelBevel,
      bevelDepth * 0.55
    )

    // Inner deep stepped chamfer collar lining inside each optical window aperture
    const innerCollarGeom = createChamferFrameBezelGeometry(
      ctx.tracker,
      0.114,
      0.017,
      0.088,
      0.013,
      0.012,
      0.004,
      0.006
    )

    const mountWindowFace = (pos: [number, number, number], rot: [number, number, number]) => {
      const fGroup = new THREE.Group()
      fGroup.position.set(pos[0], pos[1], pos[2])
      fGroup.rotation.set(rot[0], rot[1], rot[2])

      const bezel = new THREE.Mesh(faceBezelGeom, ctx.mat('shell-ceramic'))
      fGroup.add(bezel)

      const collar = new THREE.Mesh(innerCollarGeom, ctx.mat('shell-ceramic'))
      collar.position.z = -0.008
      fGroup.add(collar)

      return fGroup
    }

    const faceDist = cubeHalf - frameThick * 0.5 - bevelDepth * 0.25
    const frontFaceGroup = mountWindowFace([0, 0, faceDist], [0, 0, 0])
    const topFaceGroup = mountWindowFace([0, faceDist, 0], [-Math.PI / 2, 0, 0])
    const leftFaceGroup = mountWindowFace([-faceDist, 0, 0], [0, -Math.PI / 2, 0])
    const rearFaceGroup = mountWindowFace([0, 0, -faceDist], [0, Math.PI, 0])

    // Bottom closed structural base plate joining pedestal corner pillars
    const bottomPlateGeom = createRoundedExtrudeBox(
      ctx.tracker,
      cubeSize - 0.01,
      0.018,
      cubeSize - 0.01,
      cornerChamfer * 0.85,
      2,
      10
    )
    const bottomPlate = new THREE.Mesh(bottomPlateGeom, ctx.mat('shell-ceramic'))
    bottomPlate.position.set(0, -cubeHalf + 0.01, 0)

    // Solid +X outer border surround framing the flush AI prismatic display plate
    const rightFrameGeom = createChamferFrameBezelGeometry(
      ctx.tracker,
      bezelOuter,
      cornerChamfer,
      0.128,
      0.018,
      frameThick,
      bezelBevel,
      bevelDepth * 0.45
    )
    const rightFrameMesh = new THREE.Mesh(rightFrameGeom, ctx.mat('shell-ceramic'))
    rightFrameMesh.rotation.y = Math.PI / 2
    rightFrameMesh.position.set(faceDist, 0, 0)

    // 4 Continuous beveled corner edge columns wrapping the 4 vertical chamfer ribs seamlessly
    const edgeColumnGeom = createRoundedExtrudeBox(
      ctx.tracker,
      0.019,
      cubeSize - 0.036,
      0.019,
      0.005,
      2,
      10
    )
    const cornerPos = cubeHalf - 0.0155
    for (const cx of [-1, 1]) {
      for (const cz of [-1, 1]) {
        const col = new THREE.Mesh(edgeColumnGeom, ctx.mat('shell-ceramic'))
        col.rotation.y = Math.PI / 4
        col.position.set(cx * cornerPos, 0, cz * cornerPos)
        chassisGroup.add(col)
      }
    }

    // 8 Horizontal chamfer edge rails sealing top & bottom bevel perimeter seams cleanly
    const horizRailGeom = createRoundedExtrudeBox(
      ctx.tracker,
      cubeSize - 0.044,
      0.018,
      0.018,
      0.0045,
      2,
      10
    )
    const horizRailXGeom = ctx.tracker.g(horizRailGeom.clone().rotateX(Math.PI / 4))
    const horizRailZGeom = ctx.tracker.g(horizRailGeom.clone().rotateX(Math.PI / 4).rotateY(Math.PI / 2))
    for (const cy of [-1, 1]) {
      for (const cz of [-1, 1]) {
        const railX = new THREE.Mesh(horizRailXGeom, ctx.mat('shell-ceramic'))
        railX.position.set(0, cy * cornerPos, cz * cornerPos)
        chassisGroup.add(railX)
      }
      for (const cx of [-1, 1]) {
        const railZ = new THREE.Mesh(horizRailZGeom, ctx.mat('shell-ceramic'))
        railZ.position.set(cx * cornerPos, cy * cornerPos, 0)
        chassisGroup.add(railZ)
      }
    }

    // Front-top chamfer micro vent slot & lower-left vertical tactile button pill (visible on ref cube)
    const upperVentGeom = createRoundedExtrudeBox(ctx.tracker, 0.034, 0.0034, 0.005, 0.0014, 1, 6)
    const upperVent = new THREE.Mesh(upperVentGeom, ctx.mat('chassis-anodized'))
    upperVent.position.set(0, cubeHalf - 0.01, cubeHalf - 0.01)
    upperVent.rotation.x = -Math.PI / 4
    chassisGroup.add(upperVent)

    // Right-top subtle recessed slot
    const rightTopVent = new THREE.Mesh(upperVentGeom, ctx.mat('chassis-anodized'))
    rightTopVent.rotation.order = 'YXZ'
    rightTopVent.rotation.y = Math.PI / 2
    rightTopVent.rotation.x = -Math.PI / 4
    rightTopVent.position.set(cubeHalf - 0.01, cubeHalf - 0.01, 0)
    chassisGroup.add(rightTopVent)

    // Front-left lower vertical dark pill button flush on front frame
    const sidePillGeom = createRoundedExtrudeBox(ctx.tracker, 0.0038, 0.016, 0.005, 0.0016, 1, 8)
    const sidePill = new THREE.Mesh(sidePillGeom, ctx.mat('chassis-anodized'))
    sidePill.position.set(-cubeHalf + 0.017, -0.038, frameThick * 0.5 + bevelDepth * 0.55 - 0.001)
    frontFaceGroup.add(sidePill)

    // Subtle bottom corner cyan light accent strips matching reference lower chamfers
    if (showLights) {
      const accentStripGeom = createRoundedExtrudeBox(ctx.tracker, 0.004, 0.022, 0.004, 0.0015, 1, 6)
      for (const cx of [-1, 1]) {
        for (const cz of [-1, 1]) {
          const strip = new THREE.Mesh(accentStripGeom, ctx.mat('cyan-accent-led'))
          strip.rotation.y = Math.PI / 4
          strip.position.set(cx * (cornerPos + 0.003), -cubeHalf + 0.022, cz * (cornerPos + 0.003))
          chassisGroup.add(strip)
        }
      }
    }

    chassisGroup.add(frontFaceGroup, topFaceGroup, leftFaceGroup, rearFaceGroup, bottomPlate, rightFrameMesh)
    root.add(chassisGroup)

    // =========================================================================
    // 4. RECESSED BEVELED OPTICAL GLASS WINDOW PANES (+Z, +Y, -X, -Z)
    // =========================================================================
    const glassGroup = new THREE.Group()
    glassGroup.name = 'optical-windows'
    glassGroup.position.set(0, cubeCenterY, 0)

    const paneShape = createChamferRectShape(0.098, 0.098, 0.015)
    const paneGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(paneShape, {
        depth: 0.003,
        bevelEnabled: true,
        bevelSize: 0.0015,
        bevelThickness: 0.0015,
        bevelSegments: 2,
        curveSegments: 8,
      })
    )
    paneGeom.translate(0, 0, -0.0015)
    paneGeom.computeVertexNormals()

    const glassDist = cubeHalf - bevelDepth - 0.002
    const glassTransforms: Array<{ pos: [number, number, number]; rot: [number, number, number] }> = [
      { pos: [0, 0, glassDist], rot: [0, 0, 0] },
      { pos: [0, glassDist, 0], rot: [-Math.PI / 2, 0, 0] },
      { pos: [-glassDist, 0, 0], rot: [0, -Math.PI / 2, 0] },
      { pos: [0, 0, -glassDist], rot: [0, Math.PI, 0] },
    ]
    for (const gt of glassTransforms) {
      const pane = new THREE.Mesh(paneGeom, ctx.mat('optical-window'))
      pane.position.set(gt.pos[0], gt.pos[1], gt.pos[2])
      pane.rotation.set(gt.rot[0], gt.rot[1], gt.rot[2])
      glassGroup.add(pane)
    }
    root.add(glassGroup)

    // =========================================================================
    // 5. RIGHT-FRONT FLUSH IRIDESCENT PRISM PANEL & EMBOSSED "AI" WORDMARK
    // =========================================================================
    const rightPanelGroup = new THREE.Group()
    rightPanelGroup.name = 'right-ai-panel'
    rightPanelGroup.position.set(cubeHalf - 0.0025, cubeCenterY, 0)

    // Flush iridescent plate inset cleanly inside rightFrameMesh opening
    const prismPlateShape = createChamferRectShape(0.128, 0.128, 0.018)
    const prismPlateGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(prismPlateShape, {
        depth: 0.005,
        bevelEnabled: true,
        bevelSize: 0.0018,
        bevelThickness: 0.0018,
        bevelSegments: 2,
        curveSegments: 8,
      })
    )
    prismPlateGeom.rotateY(Math.PI / 2)
    prismPlateGeom.translate(-0.0025, 0, 0)
    // Normalize UVs smoothly across YZ planar projection [0, 1] so rainbow sweeps diagonally across face
    const posAttr = prismPlateGeom.getAttribute('position') as THREE.BufferAttribute
    const uvAttr = prismPlateGeom.getAttribute('uv') as THREE.BufferAttribute | undefined
    if (posAttr && uvAttr) {
      const span = 0.132
      for (let i = 0; i < posAttr.count; i++) {
        const y = posAttr.getY(i)
        const z = posAttr.getZ(i)
        // Map front-right (+X) plane cleanly: u goes rear->front (-Z -> +Z mapped left->right), v goes bottom->top
        uvAttr.setXY(i, (-z / span) + 0.5, y / span + 0.5)
      }
      uvAttr.needsUpdate = true
    }
    prismPlateGeom.computeVertexNormals()
    const prismPlateMesh = new THREE.Mesh(prismPlateGeom, prismFlushMat)
    rightPanelGroup.add(prismPlateMesh)

    // Thin dark precision perimeter gasket around prismatic display panel
    const gasketFrameGeom = createChamferFrameBezelGeometry(
      ctx.tracker,
      0.132,
      0.0185,
      0.127,
      0.0178,
      0.004,
      0.0006,
      0.0006
    )
    gasketFrameGeom.rotateY(Math.PI / 2)
    const gasketMesh = new THREE.Mesh(gasketFrameGeom, ctx.mat('chassis-anodized'))
    gasketMesh.position.x = -0.0005
    rightPanelGroup.add(gasketMesh)

    // Subtle horizontal etched hairline crease across upper & lower third of prismatic panel (per ref)
    const hairlineGeom = ctx.tracker.g(new THREE.BoxGeometry(0.0006, 0.0008, 0.086))
    for (const hy of [-0.044, 0.044]) {
      const hairline = new THREE.Mesh(hairlineGeom, ctx.mat('chassis-anodized'))
      hairline.position.set(0.0046, hy, 0)
      rightPanelGroup.add(hairline)
    }

    root.add(rightPanelGroup)

    // Crisp 3D Extruded "AI" Wordmark centered on the +X Prismatic Display Plate
    const aiEmblemGroup = new THREE.Group()
    aiEmblemGroup.name = 'ai-emblem'
    aiEmblemGroup.position.set(cubeHalf + 0.0014, cubeCenterY, 0)

    const aiShapes = buildAiWordmarkShapes(0.032 * aiScale)
    for (const s of aiShapes) {
      const letterGeom = ctx.tracker.g(
        new THREE.ExtrudeGeometry(s, {
          depth: 0.0014,
          bevelEnabled: true,
          bevelSize: 0.00028,
          bevelThickness: 0.00028,
          bevelSegments: 1,
          curveSegments: 12,
        })
      )
      // Orient upright (+Y up) facing +X (+Z normal rotated +PI/2 around Y -> +X normal; text reads left-to-right!)
      letterGeom.rotateY(Math.PI / 2)
      letterGeom.computeVertexNormals()
      const letterMesh = new THREE.Mesh(letterGeom, ctx.mat('ai-wordmark-ink'))
      aiEmblemGroup.add(letterMesh)
    }
    root.add(aiEmblemGroup)

    // =========================================================================
    // 6. REAR INTERFACE PORT BACKPLATE (-X subtle vertical I/O recess detail)
    // =========================================================================
    const ioPlateGroup = new THREE.Group()
    ioPlateGroup.name = 'rear-io-panel'
    ioPlateGroup.position.set(-cubeHalf + 0.005, cubeCenterY - 0.056, 0)

    const ioHousingGeom = createRoundedExtrudeBox(ctx.tracker, 0.006, 0.018, 0.052, 0.003, 1, 8)
    const ioHousing = new THREE.Mesh(ioHousingGeom, ctx.mat('chassis-anodized'))
    ioPlateGroup.add(ioHousing)

    const usbPortGeom = createRoundedExtrudeBox(ctx.tracker, 0.007, 0.004, 0.012, 0.0012, 1, 6)
    for (const pz of [-0.012, 0.012]) {
      const port = new THREE.Mesh(usbPortGeom, ctx.mat('machined-titanium'))
      port.position.set(-0.001, 0, pz)
      ioPlateGroup.add(port)
    }
    root.add(ioPlateGroup)

    // =========================================================================
    // 7. PART REGISTRY WITH COAXIAL EXPLODE & CALLOUTS
    // =========================================================================
    const parts: PartSpec[] = [
      {
        id: 'pedestal-base',
        label: 'Pedestal Plinth & Cooling Louvers',
        object3D: pedestalGroup,
        explodeOffset: [0, -0.045, 0],
        guideAnchors: [[0, 0.025, 0]],
        calloutAnchor: [0.068, 0.012, 0.068],
        edgeThresholdDeg: 22,
      },
      {
        id: 'corner-pillars',
        label: 'CNC Titanium Corner Pillars',
        object3D: pillarsGroup,
        explodeOffset: [0, -0.024, 0],
        guideAnchors: [
          [-legOffset, 0.024, legOffset],
          [legOffset, 0.024, legOffset],
          [-legOffset, 0.024, -legOffset],
          [legOffset, 0.024, -legOffset],
        ],
        calloutAnchor: [-legOffset - 0.01, 0.025, legOffset + 0.01],
        edgeThresholdDeg: 22,
      },
      {
        id: 'optical-core',
        label: 'Iridescent Optical Compute Core',
        object3D: coreGroup,
        explodeOffset: [0, 0, 0],
        calloutAnchor: [0, 0.055, 0],
        edgeThresholdDeg: 24,
      },
      {
        id: 'cube-chassis',
        label: 'Chamfered Ceramic Cube Frame',
        object3D: chassisGroup,
        explodeOffset: [0, 0.045, 0],
        guideAnchors: [[0, -cubeHalf + 0.01, 0]],
        calloutAnchor: [-cubeHalf + 0.012, cubeHalf - 0.016, cubeHalf - 0.012],
        edgeThresholdDeg: 22,
      },
      {
        id: 'optical-windows',
        label: 'Beveled Optical Chamber Panes',
        object3D: glassGroup,
        technicalRole: 'transparent-shell',
        explodeOffset: [0, 0.088, 0],
        guideAnchors: [[0, glassDist, 0]],
        calloutAnchor: [0, glassDist, 0.028],
        edgeThresholdDeg: 22,
      },
      {
        id: 'right-ai-panel',
        label: 'Prismatic Display Faceplate',
        object3D: rightPanelGroup,
        explodeOffset: [0.068, 0, 0],
        guideAnchors: [[0, 0, 0]],
        calloutAnchor: [0.004, 0.054, 0.054],
        edgeThresholdDeg: 22,
      },
      {
        id: 'ai-emblem',
        label: 'AI Display Wordmark Emblem',
        object3D: aiEmblemGroup,
        explodeOffset: [0.105, 0, 0],
        guideAnchors: [[0, 0, 0]],
        calloutAnchor: [0.002, 0.012, 0.016],
        edgeThresholdDeg: 16,
      },
      {
        id: 'rear-io-panel',
        label: 'Edge Compute I/O Dock Module',
        object3D: ioPlateGroup,
        explodeOffset: [-0.048, 0, 0],
        guideAnchors: [[0, 0, 0]],
        calloutAnchor: [-0.004, 0, 0.015],
        edgeThresholdDeg: 22,
      },
    ]

    return {
      root,
      parts,
      groundingMode: 'auto-y0',
    }
  },
}
