import * as THREE from 'three'
import {
  createBentSheetGeometry,
  createCrossSectionLoft,
  createHollowLatheGeometry,
  createRoundedRectShape,
  createSuperellipseShape,
  createVariableTubeGeometry,
} from '../core/geometry.ts'
import type { ObjectDefinition, PartSpec } from '../core/types.ts'

export const ironChairDefinition: ObjectDefinition = {
  id: 'iron-chair',
  name: 'Forged & Cast-Iron Bistro Chair',
  category: 'Industrial Furniture',
  defaultDimensionsMm: [460, 830, 490],
  defaultView: {
    azimuthDeg: 36,
    elevationDeg: 24,
    blueprintCode: 'IRON_CHAIR_01',
  },
  materialSlots: [
    {
      id: 'forged-iron',
      label: 'Forged & Cast Iron Frame',
      preset: 'cast-iron',
      color: '#2c313a',
      metalness: 0.64,
      roughness: 0.62,
      grainScale: 5,
    },
    {
      id: 'seat-pan-iron',
      label: 'Pressed Sheet-Iron Pan',
      preset: 'cast-iron',
      color: '#343a45',
      metalness: 0.58,
      roughness: 0.56,
      grainScale: 6,
    },
    {
      id: 'rivet-brass',
      label: 'Domed Fastener Rivets',
      preset: 'brass',
      color: '#c99b49',
      metalness: 0.94,
      roughness: 0.26,
      grainScale: 4,
    },
    {
      id: 'cushion-leather',
      label: 'Saddle Leather Seat Pad',
      preset: 'leather',
      color: '#633d28',
      roughness: 0.54,
      grainScale: 5,
    },
    {
      id: 'glide-rubber',
      label: 'Vulcanized Floor Glides',
      preset: 'tpu-rubber',
      color: '#181b20',
      roughness: 0.88,
      grainScale: 6,
    },
  ],
  params: [
    {
      id: 'backrestTiltDeg',
      label: 'Backrest Rake Angle',
      type: 'slider',
      min: 4,
      max: 18,
      step: 1,
      defaultValue: 10,
      unit: 'deg',
    },
    {
      id: 'seatCushion',
      label: 'Include Saddle Leather Pad',
      type: 'toggle',
      defaultValue: true,
    },
  ],
  build: ctx => {
    const tiltRad = THREE.MathUtils.degToRad(Number(ctx.params.backrestTiltDeg ?? 10))
    const includeCushion = Boolean(ctx.params.seatCushion ?? true)

    const seatY = 0.445
    const glideH = 0.018
    const frontFootX = 0.205
    const frontFootZ = 0.205
    const rearFootX = 0.205
    const rearFootZ = -0.215

    const frontSeatX = 0.178
    const frontSeatZ = 0.172
    const rearSeatX = 0.172
    const rearSeatZ = -0.168

    const backrestTopH = 0.375
    const topStanchionY = seatY + backrestTopH * Math.cos(tiltRad)
    const topStanchionZ = rearSeatZ - backrestTopH * Math.sin(tiltRad)

    const root = new THREE.Group()
    root.name = 'ForgedIronBistroChair'
    const parts: PartSpec[] = []

    // 1. Four Non-Slip Flared Floor Glides (resting at y = 0)
    const glidesGroup = new THREE.Group()
    glidesGroup.name = 'floor-glides'
    const glideGeom = ctx.tracker.g(
      new THREE.LatheGeometry(
        [
          new THREE.Vector2(0, 0),
          new THREE.Vector2(0.0165, 0),
          new THREE.Vector2(0.016, 0.005),
          new THREE.Vector2(0.013, glideH),
          new THREE.Vector2(0, glideH),
        ],
        32
      )
    )
    const footCoords: Array<[number, number]> = [
      [-frontFootX, frontFootZ],
      [frontFootX, frontFootZ],
      [-rearFootX, rearFootZ],
      [rearFootX, rearFootZ],
    ]
    for (const [gx, gz] of footCoords) {
      const m = new THREE.Mesh(glideGeom, ctx.mat('glide-rubber'))
      m.position.set(gx, 0, gz)
      glidesGroup.add(m)
    }
    root.add(glidesGroup)
    parts.push({
      id: 'floor-glides',
      label: 'Non-Slip Floor Glides',
      object3D: glidesGroup,
      explodeOffset: [0, -0.068, 0],
      guideAnchors: footCoords.map(([gx, gz]) => [gx, glideH, gz]),
      calloutAnchor: [-frontFootX, glideH * 0.5, frontFootZ],
    })

    // 2. Continuous Forged Front Leg Arch (Bishop-frame tapered variable tube)
    const frontArchGroup = new THREE.Group()
    frontArchGroup.name = 'front-leg-arch'
    const frontArchGeom = createVariableTubeGeometry(
      ctx.tracker,
      [
        [-frontFootX, glideH - 0.003, frontFootZ],
        [-0.193, 0.23, 0.19],
        [-frontSeatX, seatY - 0.006, frontSeatZ],
        [-0.095, seatY - 0.004, frontSeatZ + 0.012],
        [0, seatY - 0.004, frontSeatZ + 0.015],
        [0.095, seatY - 0.004, frontSeatZ + 0.012],
        [frontSeatX, seatY - 0.006, frontSeatZ],
        [0.193, 0.23, 0.19],
        [frontFootX, glideH - 0.003, frontFootZ],
      ],
      t => {
        const endDist = Math.min(t, 1 - t) * 2
        return 0.0108 + 0.003 * Math.min(1, endDist * 1.4)
      },
      { tubularSegments: 64, radialSegments: 32, capped: true }
    )
    frontArchGroup.add(new THREE.Mesh(frontArchGeom, ctx.mat('forged-iron')))
    root.add(frontArchGroup)
    parts.push({
      id: 'front-leg-arch',
      label: 'Forged Front Leg Arch',
      object3D: frontArchGroup,
      explodeOffset: [0, -0.015, 0.06],
      guideAnchors: [
        [-frontSeatX, seatY - 0.006, frontSeatZ],
        [frontSeatX, seatY - 0.006, frontSeatZ],
      ],
      calloutAnchor: [-0.195, 0.22, 0.192],
    })

    // 3. Continuous Rear Leg & Backrest Stanchions (Bishop-frame swept tubes + forged finials)
    const rearStanchionsGroup = new THREE.Group()
    rearStanchionsGroup.name = 'rear-stanchions'
    const finialGeom = ctx.tracker.g(new THREE.SphereGeometry(0.0135, 28, 20))

    for (const sign of [-1, 1]) {
      const midBackH = backrestTopH * 0.5
      const stanchionGeom = createVariableTubeGeometry(
        ctx.tracker,
        [
          [sign * rearFootX, glideH - 0.003, rearFootZ],
          [sign * 0.19, 0.23, -0.192],
          [sign * rearSeatX, seatY - 0.004, rearSeatZ],
          [
            sign * (rearSeatX + 0.008),
            seatY + midBackH * Math.cos(tiltRad),
            rearSeatZ - midBackH * Math.sin(tiltRad),
          ],
          [sign * (rearSeatX + 0.014), topStanchionY, topStanchionZ],
        ],
        t => 0.011 + 0.0022 * Math.sin(t * Math.PI),
        { tubularSegments: 56, radialSegments: 32, capped: true }
      )
      rearStanchionsGroup.add(new THREE.Mesh(stanchionGeom, ctx.mat('forged-iron')))

      const finial = new THREE.Mesh(finialGeom, ctx.mat('rivet-brass'))
      finial.position.set(sign * (rearSeatX + 0.014), topStanchionY, topStanchionZ)
      rearStanchionsGroup.add(finial)
    }

    root.add(rearStanchionsGroup)
    parts.push({
      id: 'rear-stanchions',
      label: 'Rear Stanchion Uprights',
      object3D: rearStanchionsGroup,
      explodeOffset: [0, 0, -0.075],
      guideAnchors: [
        [-rearSeatX, seatY - 0.004, rearSeatZ],
        [rearSeatX, seatY - 0.004, rearSeatZ],
      ],
      calloutAnchor: [rearSeatX + 0.012, seatY + 0.18, rearSeatZ - 0.03],
    })

    // 4. Cast Under-Seat X-Brace Stretcher & Central Boss Hub
    const braceY = 0.232
    const braceGroup = new THREE.Group()
    braceGroup.name = 'cross-brace-spider'

    const hubGeom = createHollowLatheGeometry(
      ctx.tracker,
      [
        [0.028, braceY - 0.012],
        [0.031, braceY],
        [0.028, braceY + 0.012],
      ],
      0.012,
      { floorThickness: 0.006, innerBoreRadius: 0.008, radialSegments: 36 }
    )
    const hubMesh = new THREE.Mesh(hubGeom, ctx.mat('forged-iron'))
    hubMesh.position.set(0, 0, -0.002)
    braceGroup.add(hubMesh)

    const diag1Geom = createVariableTubeGeometry(
      ctx.tracker,
      [
        [-0.192, braceY, 0.188],
        [0, braceY, -0.002],
        [0.189, braceY, -0.191],
      ],
      0.0075,
      { tubularSegments: 28, radialSegments: 28 }
    )
    const diag2Geom = createVariableTubeGeometry(
      ctx.tracker,
      [
        [0.192, braceY, 0.188],
        [0, braceY, -0.002],
        [-0.189, braceY, -0.191],
      ],
      0.0075,
      { tubularSegments: 28, radialSegments: 28 }
    )
    braceGroup.add(new THREE.Mesh(diag1Geom, ctx.mat('forged-iron')))
    braceGroup.add(new THREE.Mesh(diag2Geom, ctx.mat('forged-iron')))

    root.add(braceGroup)
    parts.push({
      id: 'cross-brace-spider',
      label: 'Cast Under-Seat X-Brace',
      object3D: braceGroup,
      explodeOffset: [0, -0.05, 0],
      guideAnchors: [
        [-0.192, braceY, 0.188],
        [0.192, braceY, 0.188],
        [-0.189, braceY, -0.191],
        [0.189, braceY, -0.191],
      ],
      calloutAnchor: [0.028, braceY, -0.002],
    })

    // 5. Rolled Superellipse Seat Apron Frame
    const apronGroup = new THREE.Group()
    apronGroup.name = 'seat-apron-ring'
    const apronShape = createSuperellipseShape(0.392, 0.382, 3.6, 64)
    const apronHolePts = createSuperellipseShape(0.32, 0.31, 3.4, 52).getPoints(52)
    apronShape.holes.push(new THREE.Path(apronHolePts.reverse()))

    const apronGeom = ctx.tracker.g(
      new THREE.ExtrudeGeometry(apronShape, {
        depth: 0.014,
        bevelEnabled: true,
        bevelSize: 0.002,
        bevelThickness: 0.002,
        bevelSegments: 2,
        curveSegments: 14,
      })
    )
    apronGeom.rotateX(-Math.PI / 2)
    apronGeom.computeVertexNormals()
    const apronMesh = new THREE.Mesh(apronGeom, ctx.mat('forged-iron'))
    apronMesh.position.set(0, seatY - 0.012, 0.002)
    apronGroup.add(apronMesh)

    root.add(apronGroup)
    parts.push({
      id: 'seat-apron-ring',
      label: 'Rolled Seat Apron Ring',
      object3D: apronGroup,
      explodeOffset: [0, 0.036, 0],
      guideAnchors: [
        [-0.165, seatY - 0.004, 0.155],
        [0.165, seatY - 0.004, 0.155],
        [-0.165, seatY - 0.004, -0.155],
        [0.165, seatY - 0.004, -0.155],
      ],
      calloutAnchor: [-0.196, seatY - 0.005, 0.02],
    })

    // 6. Contoured Pressed Sheet-Iron Seat Pan (with CSG-free slotted cutouts)
    const panGroup = new THREE.Group()
    panGroup.name = 'contoured-seat-pan'
    const panShape = createSuperellipseShape(0.396, 0.386, 3.6, 64)
    for (const slotY of [-0.042, 0, 0.042]) {
      const slotPts = createRoundedRectShape(0.145, 0.014, 0.007).getPoints(24)
      panShape.holes.push(
        new THREE.Path(slotPts.map(p => new THREE.Vector2(p.x, p.y + slotY)).reverse())
      )
    }

    const panGeom = createBentSheetGeometry(ctx.tracker, panShape, {
      thickness: 0.0048,
      bevel: 0.001,
      bendAxis: 'x',
      bendAngleRad: -0.15, // Gentle upward side bolsters around ergonomic center scoop
      segments: 28,
      curveSegments: 14,
    })
    panGeom.rotateX(-Math.PI / 2)
    panGeom.computeVertexNormals()
    const panMesh = new THREE.Mesh(panGeom, ctx.mat('seat-pan-iron'))
    panMesh.position.set(0, seatY + 0.004, 0.002)
    panGroup.add(panMesh)

    root.add(panGroup)
    parts.push({
      id: 'contoured-seat-pan',
      label: 'Pressed Iron Seat Pan',
      object3D: panGroup,
      explodeOffset: [0, 0.088, 0],
      guideAnchors: [
        [-0.16, seatY + 0.004, 0.14],
        [0.16, seatY + 0.004, 0.14],
        [-0.16, seatY + 0.004, -0.14],
        [0.16, seatY + 0.004, -0.14],
      ],
      calloutAnchor: [0.196, seatY + 0.006, 0.06],
    })

    // 7. Optional Lofted Saddle-Leather Seat Cushion
    if (includeCushion) {
      const cushionGroup = new THREE.Group()
      cushionGroup.name = 'stitched-seat-pad'
      const cushionGeom = createCrossSectionLoft(
        ctx.tracker,
        [
          {
            position: [0, seatY + 0.01, 0.002],
            rotationEuler: [-Math.PI / 2, 0, 0],
            profile: createSuperellipseShape(0.338, 0.326, 3.6, 48),
          },
          {
            position: [0, seatY + 0.023, 0.002],
            rotationEuler: [-Math.PI / 2, 0, 0],
            profile: createSuperellipseShape(0.35, 0.338, 3.6, 48),
          },
          {
            position: [0, seatY + 0.035, 0.002],
            rotationEuler: [-Math.PI / 2, 0, 0],
            profile: createSuperellipseShape(0.324, 0.312, 3.5, 48),
          },
        ],
        { radialSegments: 48, subdivisionsPerSpan: 4, capped: true }
      )
      cushionGroup.add(new THREE.Mesh(cushionGeom, ctx.mat('cushion-leather')))
      root.add(cushionGroup)
      parts.push({
        id: 'stitched-seat-pad',
        label: 'Saddle Leather Seat Pad',
        object3D: cushionGroup,
        explodeOffset: [0, 0.148, 0],
        guideAnchors: [[0, seatY + 0.015, 0.002]],
        calloutAnchor: [-0.175, seatY + 0.022, 0.05],
      })
    }

    // 8. Multi-Material Curved Lumbar Backrest Slat + 4 Domed Brass Rivets
    const backrestGroup = new THREE.Group()
    backrestGroup.name = 'curved-backrest'
    const backSpanH = backrestTopH * 0.74
    const backCenterY = seatY + backSpanH * Math.cos(tiltRad)
    const backCenterZ = rearSeatZ - backSpanH * Math.sin(tiltRad) + 0.016

    const slatShape = createSuperellipseShape(0.398, 0.132, 3.4, 56)
    const slatBadgeHole = createRoundedRectShape(0.095, 0.018, 0.009).getPoints(24)
    slatShape.holes.push(new THREE.Path(slatBadgeHole.reverse()))

    const bendAngle = 0.56
    const slatGeom = createBentSheetGeometry(ctx.tracker, slatShape, {
      thickness: 0.005,
      bevel: 0.0012,
      bendAxis: 'x',
      bendAngleRad: bendAngle,
      segments: 32,
      curveSegments: 14,
    })

    const backrestPivot = new THREE.Group()
    backrestPivot.position.set(0, backCenterY, backCenterZ)
    backrestPivot.rotation.x = tiltRad
    backrestPivot.add(new THREE.Mesh(slatGeom, ctx.mat('forged-iron')))

    // 4 Domed Brass Rivets placed along the curved arc where slat meets rear stanchions
    const rivetGeom = ctx.tracker.g(new THREE.SphereGeometry(0.0062, 20, 14))
    const arcRadius = 0.398 / bendAngle
    const rivetLocalAnchors: Array<[number, number, number]> = []
    for (const sx of [-1, 1]) {
      for (const ry of [-0.032, 0.032]) {
        const theta = (sx * 0.176) / arcRadius
        const rx = Math.sin(theta) * arcRadius
        const rz = arcRadius - Math.cos(theta) * arcRadius + 0.0028
        const rivet = new THREE.Mesh(rivetGeom, ctx.mat('rivet-brass'))
        rivet.position.set(rx, ry, rz)
        backrestPivot.add(rivet)
      }
    }
    backrestGroup.add(backrestPivot)
    backrestGroup.updateMatrixWorld(true)

    for (const sx of [-1, 1]) {
      for (const ry of [-0.032, 0.032]) {
        const theta = (sx * 0.176) / arcRadius
        const p = new THREE.Vector3(
          Math.sin(theta) * arcRadius,
          ry,
          arcRadius - Math.cos(theta) * arcRadius
        )
        p.applyEuler(backrestPivot.rotation).add(backrestPivot.position)
        rivetLocalAnchors.push([p.x, p.y, p.z])
      }
    }

    root.add(backrestGroup)
    parts.push({
      id: 'curved-backrest',
      label: 'Formed Backrest & Brass Rivets',
      object3D: backrestGroup,
      explodeOffset: [0, 0.048, -0.115],
      guideAnchors: rivetLocalAnchors,
      calloutAnchor: [-0.185, backCenterY + 0.02, backCenterZ + 0.015],
    })

    return {
      root,
      parts,
      groundingMode: 'auto-y0',
    }
  },
}
