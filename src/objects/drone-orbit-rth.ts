import * as THREE from 'three'
import { createVariableTubeGeometry } from '../core/geometry.ts'
import type { ObjectDefinition, PartSpec } from '../core/types.ts'
import {
  buildDrapedMeshGridGeometry,
  buildTerrainBlockGeometry,
  buildVtolSurveyDroneGroup,
  extractContourShapesFromGrid,
  sampleSurveyTerrainY,
  type MapMeshStyle,
} from './drone-flight-path.ts'

function wrap01(v: number): number {
  const m = v % 1
  return m < 0 ? m + 1 : m
}

function sampleTerrainNormal(
  x: number,
  z: number,
  half: number,
  sampleY: (sx: number, sz: number) => number
): THREE.Vector3 {
  const eps = 0.005
  const hL = sampleY(Math.max(-half, x - eps), z)
  const hR = sampleY(Math.min(half, x + eps), z)
  const hD = sampleY(x, Math.max(-half, z - eps))
  const hU = sampleY(x, Math.min(half, z + eps))
  return new THREE.Vector3(hL - hR, 2 * eps, hD - hU).normalize()
}

/**
 * Closed-loop orbital survey curve sweeping above the rolling survey hills,
 * returning through the foreground Home waypoint (`t = 0`).
 */
function buildOrbitLoopCurve(
  aglMeters: number,
  sampleY: (sx: number, sz: number) => number
): THREE.CatmullRomCurve3 {
  // Perimeter waypoints (CCW viewed from top): foreground -> front-left dashed -> rear ridge -> right lobe -> front
  const planXY: Array<[number, number]> = [
    [0.004, 0.068],
    [-0.056, 0.072],
    [-0.106, 0.044],
    [-0.114, -0.008],
    [-0.088, -0.048],
    [-0.036, -0.072],
    [0.032, -0.074],
    [0.092, -0.046],
    [0.116, -0.002],
    [0.102, 0.046],
    [0.056, 0.066],
  ]

  const pts = planXY.map(([px, pz], idx) => {
    const ty = sampleY(px, pz)
    // Gentle elevation modulation along back ridge & smooth front swoop
    const crestLift = idx >= 4 && idx <= 7 ? 0.004 : 0
    return new THREE.Vector3(px, ty + aglMeters + crestLift, pz)
  })

  return new THREE.CatmullRomCurve3(pts, true, 'centripetal', 0.35)
}

/**
 * Crisp 3D extruded Home / house emblem centered on XY (`outer width ~18mm`).
 */
function createHomeIconShape(): THREE.Shape {
  const outer = new THREE.Shape()
  outer.moveTo(0, 0.0086)
  outer.lineTo(0.0094, 0.0008)
  outer.lineTo(0.0074, 0.0008)
  outer.lineTo(0.0074, -0.0074)
  outer.lineTo(-0.0074, -0.0074)
  outer.lineTo(-0.0074, 0.0008)
  outer.lineTo(-0.0094, 0.0008)
  outer.closePath()

  // Recessed interior cutout leaving uniform roof & wall stroke
  const hole = new THREE.Path()
  hole.moveTo(0, 0.0056)
  hole.lineTo(-0.0048, 0.0014)
  hole.lineTo(-0.0048, -0.005)
  hole.lineTo(-0.0017, -0.005)
  hole.lineTo(-0.0017, -0.0012)
  hole.lineTo(0.0017, -0.0012)
  hole.lineTo(0.0017, -0.005)
  hole.lineTo(0.0048, -0.005)
  hole.lineTo(0.0048, 0.0014)
  hole.closePath()
  outer.holes.push(hole)

  return outer
}

export const droneOrbitRthDefinition: ObjectDefinition = {
  id: 'drone-orbit-rth',
  name: 'Autonomous Orbit Fleet & RTH Terrain',
  category: 'Autonomous Aerial Survey',
  defaultDimensionsMm: [282, 118, 282],
  defaultView: {
    azimuthDeg: 28,
    elevationDeg: 24,
    blueprintCode: 'ORBIT_RTH_01',
  },
  materialSlots: [
    {
      id: 'terrain-surface',
      label: 'Survey Terrain Surface',
      preset: 'anodized-aluminum',
      color: '#11284a',
      metalness: 0.2,
      roughness: 0.58,
      grainScale: 6,
    },
    {
      id: 'terrain-wall-navy',
      label: 'Terrain Cutaway Walls',
      preset: 'matte-polymer',
      color: '#0b1933',
      metalness: 0.08,
      roughness: 0.68,
      grainScale: 4,
    },
    {
      id: 'terrain-wire-grid',
      label: 'Terrain Wireframe Lattice',
      preset: 'emissive-led',
      color: '#64a8e8',
      emissive: '#2563eb',
      emissiveIntensity: 0.48,
      roughness: 0.24,
      grainScale: 2,
    },
    {
      id: 'border-ice-cyan',
      label: 'Terrain Perimeter Frame',
      preset: 'emissive-led',
      color: '#93c5fd',
      emissive: '#38bdf8',
      emissiveIntensity: 0.65,
      roughness: 0.25,
      grainScale: 2,
    },
    {
      id: 'orbit-path-amber',
      label: 'Orbit Path & Home Emblem (Amber)',
      preset: 'emissive-led',
      color: '#f59e0b',
      emissive: '#b45309',
      emissiveIntensity: 0.45,
      roughness: 0.24,
      grainScale: 2,
    },
    {
      id: 'home-pad-fill',
      label: 'Home Zone Pad Translucent Disc',
      preset: 'coated-glass',
      color: '#d97706',
      emissive: '#92400e',
      emissiveIntensity: 0.35,
      metalness: 0.04,
      roughness: 0.16,
      transmission: 0.42,
      ior: 1.33,
      thickness: 0.004,
      opacity: 0.48,
      doubleSided: true,
      grainScale: 2,
    },
    {
      id: 'rth-arrow-green',
      label: 'Vertical Takeoff & RTH Arrows (Green)',
      preset: 'emissive-led',
      color: '#16a34a',
      emissive: '#15803d',
      emissiveIntensity: 0.52,
      roughness: 0.24,
      grainScale: 2,
    },
    {
      id: 'uav-shell-white',
      label: 'VTOL Survey Drone Shell',
      preset: 'ceramic',
      color: '#cbd5e1',
      metalness: 0.08,
      roughness: 0.3,
      clearcoat: 0.55,
      clearcoatRoughness: 0.16,
      grainScale: 3,
    },
    {
      id: 'uav-carbon-booms',
      label: 'Carbon Booms & LiDAR Gimbal',
      preset: 'carbon-fiber',
      color: '#1e293b',
      metalness: 0.22,
      roughness: 0.38,
      grainScale: 6,
    },
    {
      id: 'uav-rotor-cyan',
      label: 'Rotor Thrust Rings (Cyan)',
      preset: 'emissive-led',
      color: '#38bdf8',
      emissive: '#0284c7',
      emissiveIntensity: 0.7,
      roughness: 0.2,
      grainScale: 2,
    },
  ],
  params: [
    {
      id: 'mapMeshStyle',
      label: 'Terrain Map Mesh Style',
      type: 'select',
      defaultValue: 'wireframe-mesh',
      options: [
        { value: 'wireframe-mesh', label: '3D Wireframe Grid Hills' },
        { value: 'faceted-trimesh', label: 'Faceted Triangulated TIN Mesh' },
        { value: 'stepped-contours', label: 'Stepped Topographic Contours' },
      ],
    },
    {
      id: 'terrainRelief',
      label: 'Terrain Relief Contrast',
      type: 'slider',
      min: 0.6,
      max: 1.6,
      step: 0.05,
      defaultValue: 1.15,
      unit: 'x',
    },
    {
      id: 'gridLineWidthMm',
      label: 'Grid Line Width',
      type: 'slider',
      min: 0.1,
      max: 1.0,
      step: 0.05,
      defaultValue: 0.3,
      unit: 'mm',
    },
    {
      id: 'terrainThicknessMm',
      label: 'Map Base Thickness',
      type: 'slider',
      min: 14,
      max: 44,
      step: 2,
      defaultValue: 26,
      unit: 'mm',
    },
    {
      id: 'aglAltitudeMm',
      label: 'Orbit Loop Altitude',
      type: 'slider',
      min: 28,
      max: 56,
      step: 2,
      defaultValue: 40,
      unit: 'mm',
    },
    {
      id: 'wingmanOffsetPct',
      label: 'Fleet Wingman Phase',
      type: 'slider',
      min: -12,
      max: 12,
      step: 1,
      defaultValue: 0,
      unit: '%',
    },
  ],
  build: ctx => {
    const mapStyle = (ctx.params.mapMeshStyle as MapMeshStyle) ?? 'wireframe-mesh'
    const reliefScale = Number(ctx.params.terrainRelief ?? 1.15)
    const gridHalfW = Math.max(0.00005, (Number(ctx.params.gridLineWidthMm ?? 0.3) * 0.001) * 0.5)
    const terrainBaseOffsetM = (Number(ctx.params.terrainThicknessMm ?? 26) - 36) / 1000
    const aglMeters = Number(ctx.params.aglAltitudeMm ?? 40) / 1000
    const wingmanShift = Number(ctx.params.wingmanOffsetPct ?? 0) / 100

    const root = new THREE.Group()
    root.name = 'drone-orbit-rth'

    const slabSize = 0.28
    const half = slabSize * 0.5 // 0.14m
    const sampleMapY = (x: number, z: number) =>
      Math.max(0.004, sampleSurveyTerrainY(x, z, half, reliefScale) + terrainBaseOffsetM)

    // =========================================================================
    // 1. ROLLING TOPOGRAPHIC WIREFRAME TERRAIN BASE
    // =========================================================================
    const terrainGroup = new THREE.Group()
    terrainGroup.name = 'terrain-block'

    if (mapStyle === 'stepped-contours') {
      const strataCount = 9
      const gridN = 144
      const gridRaw = new Float32Array(gridN * gridN)
      const gridInset = new Float32Array(gridN * gridN)
      const cellWorld = slabSize / gridN
      const insetDistWorld = 0.00085

      let minYVal = 999
      let maxYVal = -999
      for (let gy = 0; gy < gridN; gy++) {
        const z = -half + ((gy + 0.5) / gridN) * slabSize
        for (let gx = 0; gx < gridN; gx++) {
          const x = -half + ((gx + 0.5) / gridN) * slabSize
          const yv = sampleMapY(x, z)
          gridRaw[gy * gridN + gx] = yv
          if (yv < minYVal) minYVal = yv
          if (yv > maxYVal) maxYVal = yv
        }
      }
      for (let gy = 0; gy < gridN; gy++) {
        for (let gx = 0; gx < gridN; gx++) {
          const x0 = Math.max(0, gx - 1)
          const x1 = Math.min(gridN - 1, gx + 1)
          const y0 = Math.max(0, gy - 1)
          const y1 = Math.min(gridN - 1, gy + 1)
          const dhdx =
            (gridRaw[gy * gridN + x1] - gridRaw[gy * gridN + x0]) /
            (Math.max(1, x1 - x0) * cellWorld)
          const dhdz =
            (gridRaw[y1 * gridN + gx] - gridRaw[y0 * gridN + gx]) /
            (Math.max(1, y1 - y0) * cellWorld)
          gridInset[gy * gridN + gx] =
            gridRaw[gy * gridN + gx] - insetDistWorld * Math.max(0.5, Math.hypot(dhdx, dhdz))
        }
      }

      const baseH = Math.max(0.004, minYVal)
      const plinthMesh = new THREE.Mesh(
        ctx.tracker.g(new THREE.BoxGeometry(slabSize, baseH, slabSize)),
        ctx.mat('terrain-wall-navy')
      )
      plinthMesh.position.set(0, baseH * 0.5, 0)
      terrainGroup.add(plinthMesh)

      const floorCap = new THREE.Mesh(
        ctx.tracker.g(new THREE.BoxGeometry(slabSize - 0.001, 0.0005, slabSize - 0.001)),
        ctx.mat('terrain-surface')
      )
      floorCap.position.set(0, baseH, 0)
      terrainGroup.add(floorCap)

      const layerStep = Math.max(0.0032, (maxYVal - minYVal) / strataCount)
      const rimThickness = 0.00055

      for (let k = 0; k < strataCount; k++) {
        const thresh = minYVal + ((k + 0.45) / strataCount) * (maxYVal - minYVal) * 0.92
        const yBot = baseH + k * layerStep - 0.0003
        const layerH = layerStep + 0.0003
        const darkH = Math.max(0.0008, layerH - rimThickness)

        const outerShapes = extractContourShapesFromGrid(gridRaw, gridN, half, thresh, 0.0009)
        for (const sh of outerShapes) {
          const darkGeom = ctx.tracker.g(
            new THREE.ExtrudeGeometry(sh, { depth: darkH, bevelEnabled: false, curveSegments: 4 })
          )
          darkGeom.rotateX(-Math.PI / 2)
          darkGeom.computeVertexNormals()
          const darkM = new THREE.Mesh(darkGeom, ctx.mat('terrain-wall-navy'))
          darkM.position.y = yBot
          terrainGroup.add(darkM)

          const rimGeom = ctx.tracker.g(
            new THREE.ExtrudeGeometry(sh, {
              depth: rimThickness,
              bevelEnabled: false,
              curveSegments: 4,
            })
          )
          rimGeom.rotateX(-Math.PI / 2)
          rimGeom.computeVertexNormals()
          const rimM = new THREE.Mesh(rimGeom, ctx.mat('terrain-wire-grid'))
          rimM.position.y = yBot + darkH
          terrainGroup.add(rimM)
        }

        const insetShapes = extractContourShapesFromGrid(
          gridInset,
          gridN,
          half - 0.00085,
          thresh,
          0.0009
        )
        for (const ish of insetShapes) {
          const capGeom = ctx.tracker.g(
            new THREE.ExtrudeGeometry(ish, { depth: 0.0003, bevelEnabled: false, curveSegments: 4 })
          )
          capGeom.rotateX(-Math.PI / 2)
          capGeom.computeVertexNormals()
          const capM = new THREE.Mesh(capGeom, ctx.mat('terrain-surface'))
          capM.position.y = yBot + layerH - 0.00004
          terrainGroup.add(capM)
        }
      }
    } else {
      const isFaceted = mapStyle === 'faceted-trimesh'
      const surfSegs = isFaceted ? 18 : 56
      const terrainGeom = buildTerrainBlockGeometry(
        ctx.tracker,
        slabSize,
        surfSegs,
        reliefScale,
        isFaceted,
        sampleMapY
      )
      terrainGroup.add(
        new THREE.Mesh(terrainGeom, [ctx.mat('terrain-surface'), ctx.mat('terrain-wall-navy')])
      )

      const wireLatticeGeom = buildDrapedMeshGridGeometry(
        ctx.tracker,
        slabSize,
        isFaceted ? 18 : 20,
        isFaceted ? 1 : 3,
        reliefScale,
        isFaceted,
        gridHalfW,
        sampleMapY
      )
      terrainGroup.add(new THREE.Mesh(wireLatticeGeom, ctx.mat('terrain-wire-grid')))
    }

    const rimRadius = Math.max(0.00028, gridHalfW * 1.45)
    if (mapStyle !== 'stepped-contours') {
      const addEdgeTube = (pts: THREE.Vector3[]) => {
        const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1)
        const g = createVariableTubeGeometry(ctx.tracker, curve, rimRadius, {
          tubularSegments: Math.max(8, pts.length * 2),
          radialSegments: 10,
          closed: false,
        })
        terrainGroup.add(new THREE.Mesh(g, ctx.mat('border-ice-cyan')))
      }
      const sampleBorderLine = (x0: number, z0: number, x1: number, z1: number, steps = 28) => {
        const pts: THREE.Vector3[] = []
        for (let i = 0; i <= steps; i++) {
          const t = i / steps
          const x = THREE.MathUtils.lerp(x0, x1, t)
          const z = THREE.MathUtils.lerp(z0, z1, t)
          pts.push(new THREE.Vector3(x, sampleMapY(x, z), z))
        }
        return pts
      }
      addEdgeTube(sampleBorderLine(-half, half, half, half))
      addEdgeTube(sampleBorderLine(-half, -half, half, -half))
      addEdgeTube(sampleBorderLine(-half, -half, -half, half))
      addEdgeTube(sampleBorderLine(half, -half, half, half))

      const cornerPinGeom = ctx.tracker.g(new THREE.CylinderGeometry(rimRadius, rimRadius, 1, 10))
      for (const cx of [-half, half]) {
        for (const cz of [-half, half]) {
          const yTop = sampleMapY(cx, cz)
          const post = new THREE.Mesh(cornerPinGeom, ctx.mat('border-ice-cyan'))
          post.scale.set(1, yTop, 1)
          post.position.set(cx, yTop * 0.5, cz)
          terrainGroup.add(post)
        }
      }
    }

    const baseRailGeom = ctx.tracker.g(
      new THREE.BoxGeometry(slabSize + rimRadius * 2, rimRadius * 1.8, rimRadius * 1.8)
    )
    for (const edgeZ of [-half, half]) {
      const rail = new THREE.Mesh(baseRailGeom, ctx.mat('border-ice-cyan'))
      rail.position.set(0, rimRadius, edgeZ)
      terrainGroup.add(rail)
    }
    for (const edgeX of [-half, half]) {
      const rail = new THREE.Mesh(baseRailGeom, ctx.mat('border-ice-cyan'))
      rail.rotation.y = Math.PI / 2
      rail.position.set(edgeX, rimRadius, 0)
      terrainGroup.add(rail)
    }
    root.add(terrainGroup)

    // =========================================================================
    // 2. FOREGROUND HOME POINT LANDING PAD ON TERRAIN SURFACE
    // =========================================================================
    const homeX = 0.004
    const homeZ = 0.068
    const homeGroundY =
      mapStyle === 'stepped-contours'
        ? Math.max(0.012, 0.024 + terrainBaseOffsetM)
        : sampleMapY(homeX, homeZ)
    const homeNormal =
      mapStyle === 'stepped-contours'
        ? new THREE.Vector3(0, 1, 0)
        : sampleTerrainNormal(homeX, homeZ, half, sampleMapY)

    const homePadGroup = new THREE.Group()
    homePadGroup.name = 'home-pad'
    homePadGroup.position.set(homeX, homeGroundY - 0.0002, homeZ)
    homePadGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), homeNormal)

    const padDiscGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.021, 0.022, 0.0024, 36))
    const padDisc = new THREE.Mesh(padDiscGeom, ctx.mat('home-pad-fill'))
    padDisc.position.y = 0.0006
    homePadGroup.add(padDisc)

    const padRingGeom = ctx.tracker.g(new THREE.TorusGeometry(0.0212, 0.00125, 12, 42))
    padRingGeom.rotateX(Math.PI / 2)
    const padRing = new THREE.Mesh(padRingGeom, ctx.mat('orbit-path-amber'))
    padRing.position.y = 0.0016
    homePadGroup.add(padRing)

    const houseGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(createHomeIconShape(), {
        depth: 0.0018,
        bevelEnabled: true,
        bevelSize: 0.0003,
        bevelThickness: 0.0003,
        bevelSegments: 1,
      })
    )
    houseGeom.rotateX(-Math.PI / 2)
    const houseMesh = new THREE.Mesh(houseGeom, ctx.mat('orbit-path-amber'))
    houseMesh.position.y = 0.0014
    homePadGroup.add(houseMesh)
    root.add(homePadGroup)

    // =========================================================================
    // 3. CLOSED-LOOP AMBER ORBIT PATH (SOLID TUBE + DASHED ARC + DIRECTION ARROWS)
    // =========================================================================
    const orbitGroup = new THREE.Group()
    orbitGroup.name = 'orbit-path'

    const orbitCurve = buildOrbitLoopCurve(aglMeters, sampleMapY)

    // Solid segment sweeps t in [0.25 .. 0.975] (left flank -> rear ridge -> right lobe -> arrowhead right of green RTH arrows)
    const solidSamples = 84
    const solidStartT = 0.25
    const solidEndT = 0.975
    const solidPts: THREE.Vector3[] = []
    for (let i = 0; i <= solidSamples; i++) {
      const t = wrap01(solidStartT + (i / solidSamples) * (solidEndT - solidStartT))
      solidPts.push(orbitCurve.getPointAt(t))
    }
    const solidArcCurve = new THREE.CatmullRomCurve3(solidPts, false, 'centripetal', 0.25)
    const solidTubeGeom = createVariableTubeGeometry(ctx.tracker, solidArcCurve, 0.00145, {
      tubularSegments: 108,
      radialSegments: 12,
      closed: false,
    })
    orbitGroup.add(new THREE.Mesh(solidTubeGeom, ctx.mat('orbit-path-amber')))

    // Dashed return arc on front-left side: t in [0.025 .. 0.23]
    const dashCount = 16
    const dashGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.00125, 0.00125, 0.0056, 10))
    dashGeom.rotateX(Math.PI / 2)
    const dashInst = new THREE.InstancedMesh(dashGeom, ctx.mat('orbit-path-amber'), dashCount)
    const dummy = new THREE.Object3D()
    for (let i = 0; i < dashCount; i++) {
      const t = 0.025 + ((i + 0.5) / dashCount) * (0.23 - 0.025)
      const pt = orbitCurve.getPointAt(t)
      const tan = orbitCurve.getTangentAt(t)
      dummy.position.copy(pt)
      dummy.lookAt(pt.clone().add(tan))
      dummy.updateMatrix()
      dashInst.setMatrixAt(i, dummy.matrix)
    }
    dashInst.instanceMatrix.needsUpdate = true
    orbitGroup.add(dashInst)

    // 3 directional amber arrowheads along trajectory (front-right, front-left, rear crest)
    const arrowConeGeom = ctx.tracker.g(new THREE.ConeGeometry(0.0038, 0.009, 14))
    arrowConeGeom.rotateX(Math.PI / 2)
    for (const arrowT of [0.97, 0.25, 0.56]) {
      const pt = orbitCurve.getPointAt(arrowT)
      const dir = orbitCurve.getTangentAt(arrowT)
      const head = new THREE.Mesh(arrowConeGeom, ctx.mat('orbit-path-amber'))
      head.position.copy(pt)
      head.lookAt(pt.clone().add(dir))
      orbitGroup.add(head)
    }
    root.add(orbitGroup)

    // =========================================================================
    // 4. HERO VTOL SURVEY DRONE HOVERING OVER HOME PAD
    // =========================================================================
    const orbitFrontPt = orbitCurve.getPointAt(0)
    const heroY = Math.max(orbitFrontPt.y + 0.01, homeGroundY + aglMeters + 0.01)
    const heroPos = new THREE.Vector3(homeX, heroY, homeZ)

    const heroGroup = buildVtolSurveyDroneGroup(
      ctx.tracker,
      ctx.mat('uav-shell-white'),
      ctx.mat('uav-carbon-booms'),
      ctx.mat('uav-rotor-cyan'),
      1.42
    )
    heroGroup.name = 'drone-hero'
    heroGroup.position.copy(heroPos)
    heroGroup.lookAt(heroPos.clone().add(new THREE.Vector3(-0.85, 0.04, 0.52).normalize()))
    root.add(heroGroup)

    // =========================================================================
    // 5. DUAL VERTICAL GREEN RTH / TAKEOFF ARROWS CONNECTING HOME PAD TO HERO DRONE
    // =========================================================================
    const rthArrowsGroup = new THREE.Group()
    rthArrowsGroup.name = 'rth-arrows'

    const arrowBotY = homeGroundY + 0.0018
    const arrowTopY = heroPos.y - 0.0036
    const totalSpan = Math.max(0.014, arrowTopY - arrowBotY)
    const headH = 0.0068
    const shaftH = Math.max(0.006, totalSpan - headH)
    const shaftGeom = ctx.tracker.g(new THREE.CylinderGeometry(0.00115, 0.00115, 1, 14))
    const rthConeGeom = ctx.tracker.g(new THREE.ConeGeometry(0.003, headH, 14))

    // Left vertical arrow pointing UP (Takeoff)
    const upShaft = new THREE.Mesh(shaftGeom, ctx.mat('rth-arrow-green'))
    upShaft.scale.set(1, shaftH, 1)
    upShaft.position.set(homeX - 0.0046, arrowBotY + shaftH * 0.5, homeZ)
    rthArrowsGroup.add(upShaft)

    const upHead = new THREE.Mesh(rthConeGeom, ctx.mat('rth-arrow-green'))
    upHead.position.set(homeX - 0.0046, arrowBotY + shaftH + headH * 0.5, homeZ)
    rthArrowsGroup.add(upHead)

    // Right vertical arrow pointing DOWN (Return to Home)
    const downShaft = new THREE.Mesh(shaftGeom, ctx.mat('rth-arrow-green'))
    downShaft.scale.set(1, shaftH, 1)
    downShaft.position.set(homeX + 0.0046, arrowTopY - shaftH * 0.5, homeZ)
    rthArrowsGroup.add(downShaft)

    const downHead = new THREE.Mesh(rthConeGeom, ctx.mat('rth-arrow-green'))
    downHead.rotation.x = Math.PI
    downHead.position.set(homeX + 0.0046, arrowBotY + headH * 0.5, homeZ)
    rthArrowsGroup.add(downHead)

    root.add(rthArrowsGroup)

    // =========================================================================
    // 6. SECONDARY FLEET VTOL DRONES ALONG BACK-LEFT & BACK-RIGHT ORBIT ARCS
    // =========================================================================
    const wingmenGroup = new THREE.Group()
    wingmenGroup.name = 'drone-wingmen'

    const wingmanSpecs = [
      { t: wrap01(0.39 + wingmanShift), scale: 1.0 },
      { t: wrap01(0.71 + wingmanShift), scale: 0.96 },
    ]
    for (const spec of wingmanSpecs) {
      const pos = orbitCurve.getPointAt(spec.t)
      const dir = orbitCurve.getTangentAt(spec.t).normalize()
      const wingman = buildVtolSurveyDroneGroup(
        ctx.tracker,
        ctx.mat('uav-shell-white'),
        ctx.mat('uav-carbon-booms'),
        ctx.mat('uav-rotor-cyan'),
        spec.scale
      )
      wingman.position.copy(pos)
      const flatDir = new THREE.Vector3(dir.x, dir.y * 0.35, dir.z).normalize()
      wingman.lookAt(pos.clone().add(flatDir))
      wingmenGroup.add(wingman)
    }
    root.add(wingmenGroup)

    // =========================================================================
    // 7. PART REGISTRY FOR EXPLODE, GUIDES & BLUEPRINT CALLOUTS
    // =========================================================================
    const leftWingmanPos = orbitCurve.getPointAt(wingmanSpecs[0].t)
    const rightRidgePt = orbitCurve.getPointAt(0.88)

    const parts: PartSpec[] = [
      {
        id: 'terrain-block',
        label: 'Rolling Survey Terrain & Mesh Grid',
        object3D: terrainGroup,
        explodeOffset: [0, -0.026, 0],
        guideAnchors: [
          [-half, 0.02, half],
          [half, 0.02, -half],
        ],
        calloutAnchor: [half, sampleMapY(half, 0), 0],
        edgeThresholdDeg: 24,
      },
      {
        id: 'home-pad',
        label: 'Home Point Landing Beacon',
        object3D: homePadGroup,
        explodeOffset: [0, 0.008, 0.018],
        guideAnchors: [[0, 0.001, 0]],
        calloutAnchor: [0.018, 0.002, 0.012],
        edgeThresholdDeg: 20,
      },
      {
        id: 'rth-arrows',
        label: 'Vertical Takeoff & RTH Vector Arrows',
        object3D: rthArrowsGroup,
        explodeOffset: [0, 0.038, 0.012],
        guideAnchors: [
          [homeX - 0.0046, arrowBotY, homeZ],
          [homeX + 0.0046, arrowTopY, homeZ],
        ],
        calloutAnchor: [homeX + 0.008, (arrowBotY + arrowTopY) * 0.5, homeZ],
        edgeThresholdDeg: 22,
      },
      {
        id: 'orbit-path',
        label: 'Closed-Loop Autonomous Orbit Trajectory',
        object3D: orbitGroup,
        explodeOffset: [0, 0.055, 0],
        guideAnchors: [
          [orbitFrontPt.x, orbitFrontPt.y, orbitFrontPt.z],
          [rightRidgePt.x, rightRidgePt.y, rightRidgePt.z],
        ],
        calloutAnchor: [rightRidgePt.x, rightRidgePt.y, rightRidgePt.z],
        edgeThresholdDeg: 22,
      },
      {
        id: 'drone-hero',
        label: 'Primary Survey Drone (Home Overflight)',
        object3D: heroGroup,
        explodeOffset: [0, 0.095, 0.015],
        guideAnchors: [[0, -0.004, 0]],
        calloutAnchor: [0.018, 0.008, 0.01],
        edgeThresholdDeg: 20,
      },
      {
        id: 'drone-wingmen',
        label: 'Fleet Perimeter Survey Drones',
        object3D: wingmenGroup,
        explodeOffset: [0, 0.088, -0.014],
        guideAnchors: [[leftWingmanPos.x, leftWingmanPos.y, leftWingmanPos.z]],
        calloutAnchor: [leftWingmanPos.x - 0.012, leftWingmanPos.y + 0.006, leftWingmanPos.z],
        edgeThresholdDeg: 20,
      },
    ]

    return {
      root,
      parts,
      groundingMode: 'auto-y0',
    }
  },
}
