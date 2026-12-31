import * as THREE from 'three'
import { createRoundedExtrudeBox } from '../core/geometry.ts'
import { createProceduralTexture } from '../core/materials.ts'
import type { ObjectDefinition, PartSpec } from '../core/types.ts'

function createPixelFaceTexture(tracker: import('../core/types.ts').ResourceTracker): THREE.Texture {
  const width = 512
  const height = 384
  return createProceduralTexture(tracker, width, height, (pixels, w, h) => {
    for (let i = 0; i < pixels.length; i += 4) pixels.set([248, 250, 255, 255], i)
    const dot = (cx: number, cy: number, size = 8, color = '#33312e') => {
      const colorObj = new THREE.Color(color).convertLinearToSRGB()
      const x0 = Math.round(cx - size / 2)
      const y0 = Math.round(cy - size / 2)
      for (let y = y0; y < y0 + size; y++) {
        for (let x = x0; x < x0 + size; x++) {
          if (x < 0 || y < 0 || x >= w || y >= h) continue
          const index = (y * w + x) * 4
          pixels[index] = Math.round(colorObj.r * 255)
          pixels[index + 1] = Math.round(colorObj.g * 255)
          pixels[index + 2] = Math.round(colorObj.b * 255)
          pixels[index + 3] = 255
        }
      }
    }

    const rows = [
      '11000001100011',
      '11000001100011',
      '11000001100011',
      '11000001100011',
      '00000001100000',
      '00000001100000',
      '00000001100000',
      '00000001100000',
      '00000111100000',
      '00000111100000',
      '00000000000000',
      '00000000000000',
      '01100000000110',
      '01100000000110',
      '00011111111000',
      '00011111111000',
    ]
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        if (row[x] === '1') dot(256 + (x - 6.5) * 11, 201 + (y - 7.5) * 11, 8)
      }
    })
  }, THREE.SRGBColorSpace)
}

export const retroCrtComputerDefinition: ObjectDefinition = {
  id: 'retro-crt-computer',
  name: 'Retro CRT All-in-One',
  category: 'Consumer Electronics',
  defaultDimensionsMm: [260, 388, 282],
  defaultView: { azimuthDeg: 21, elevationDeg: 0, blueprintCode: 'CRT-AIO-01' },
  materialSlots: [
    {
      id: 'crt-shell',
      label: 'Aged Beige Polymer',
      preset: 'matte-polymer',
      color: '#ded3bc',
      metalness: 0.02,
      roughness: 0.76,
      grainScale: 4,
    },
    {
      id: 'crt-bezel',
      label: 'Charcoal CRT Bezel',
      preset: 'gloss-polymer',
      color: '#292724',
      metalness: 0.03,
      roughness: 0.19,
      clearcoat: 0.48,
      grainScale: 2,
    },
    {
      id: 'crt-details',
      label: 'Warm Graphite Details',
      preset: 'matte-polymer',
      color: '#51483a',
      metalness: 0.01,
      roughness: 0.7,
      grainScale: 5,
    },
    {
      id: 'crt-phosphor',
      label: 'Ivory Phosphor Glass',
      preset: 'coated-glass',
      color: '#f2f0e9',
      metalness: 0.02,
      roughness: 0.18,
      clearcoat: 0.28,
      clearcoatRoughness: 0.16,
    },
    {
      id: 'crt-eject',
      label: 'Muted Red Eject Button',
      preset: 'gloss-polymer',
      color: '#8d3430',
      roughness: 0.3,
      clearcoat: 0.28,
    },
    {
      id: 'crt-fastener',
      label: 'Champagne Metal Fasteners',
      preset: 'brushed-silver',
      color: '#a79570',
      metalness: 0.82,
      roughness: 0.34,
      anisotropy: 0.42,
      grainScale: 4,
    },
  ],
  build: ctx => {
    const root = new THREE.Group()
    const parts: PartSpec[] = []
    const addBox = (
      id: string,
      label: string,
      slot: string,
      size: [number, number, number],
      radius: number,
      position: [number, number, number],
      rotationY = 0
    ) => {
      const mesh = new THREE.Mesh(
        createRoundedExtrudeBox(ctx.tracker, size[0], size[1], size[2], radius, 3, 14),
        ctx.mat(slot)
      )
      mesh.position.set(...position)
      mesh.rotation.y = rotationY
      mesh.castShadow = true
      mesh.receiveShadow = true
      root.add(mesh)
      parts.push({ id, label, object3D: mesh, materialSlot: slot, calloutAnchor: position })
      return mesh
    }

    addBox('computer-housing', 'Rear shell', 'crt-shell', [0.258, 0.38, 0.24], 0.014, [0, 0.198, -0.015])
    addBox('computer-foot', 'Lower stand', 'crt-shell', [0.258, 0.06, 0.239], 0.009, [0, 0.03, -0.02])
    const panel = new THREE.Shape()
    const opening = new THREE.Path()
    function outline(path: THREE.Path, x: number, y: number, r: number) {
      path.moveTo(-x + r, -y)
      path.lineTo(x - r, -y)
      path.quadraticCurveTo(x, -y, x, -y + r)
      path.lineTo(x, y - r)
      path.quadraticCurveTo(x, y, x - r, y)
      path.lineTo(-x + r, y)
      path.quadraticCurveTo(-x, y, -x, y - r)
      path.lineTo(-x, -y + r)
      path.quadraticCurveTo(-x, -y, -x + r, -y)
    }
    outline(panel, 0.124, 0.161, 0.009)
    outline(opening, 0.111, 0.093, 0.007)
    for (const curve of opening.curves) {
      if (curve instanceof THREE.LineCurve) {
        curve.v1.y += 0.044
        curve.v2.y += 0.044
      } else if (curve instanceof THREE.QuadraticBezierCurve) {
        curve.v0.y += 0.044
        curve.v1.y += 0.044
        curve.v2.y += 0.044
      }
    }
    panel.holes.push(opening)
    const drive = new THREE.Path()
    drive.moveTo(0.005, -0.11)
    drive.lineTo(0.11, -0.11)
    drive.lineTo(0.11, -0.087)
    drive.lineTo(0.005, -0.087)
    drive.closePath()
    panel.holes.push(drive)
    const surround = new THREE.Mesh(ctx.tracker.g(new THREE.ExtrudeGeometry(panel, {
      depth: 0.027, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 4, curveSegments: 14,
    })), ctx.mat('crt-shell'))
    surround.position.set(0, 0.221, 0.107)
    root.add(surround)
    parts.push({ id: 'crt-front-lip', label: 'Recessed surround', object3D: surround })
    const glass = addBox('crt-dark-bezel', 'Charcoal bezel', 'crt-bezel', [0.204, 0.018, 0.164], 0.013, [0, 0.265, 0.112])
    glass.rotation.x = Math.PI / 2
    const screen = addBox('crt-screen', 'Phosphor glass', 'crt-phosphor', [0.19, 0.008, 0.144], 0.008, [0, 0.265, 0.121])
    screen.rotation.x = Math.PI / 2
    const faceTexture = createPixelFaceTexture(ctx.tracker)
    const faceMaterial = ctx.tracker.m(new THREE.MeshBasicMaterial({ map: faceTexture, transparent: true, depthWrite: false }))
    const faceOverlay = new THREE.Mesh(ctx.tracker.g(new THREE.PlaneGeometry(0.188, 0.141, 48, 36)), faceMaterial)
    const surface = faceOverlay.geometry.attributes.position
    for (let i = 0; i < surface.count; i++) {
      const x = surface.getX(i) / 0.094
      const y = surface.getY(i) / 0.0705
      surface.setZ(i, 0.004 * (2 - x * x - y * y))
    }
    faceOverlay.geometry.computeVertexNormals()
    faceOverlay.position.set(0, 0.265, 0.1253)
    root.add(faceOverlay)
    parts.push({ id: 'crt-face', label: 'Pixel smile', object3D: faceOverlay })
    addBox('floppy-slot-lip', 'Drive recess', 'crt-shell', [0.107, 0.029, 0.024], 0.003, [0.057, 0.123, 0.121])
    addBox('floppy-slot-opening', 'Disk opening', 'crt-details', [0.098, 0.007, 0.004], 0.001, [0.057, 0.123, 0.134])
    addBox('floppy-eject', 'Eject tab', 'crt-eject', [0.019, 0.005, 0.009], 0.001, [0.076, 0.117, 0.136])
    addBox('drive-hood', 'Eject hood', 'crt-shell', [0.042, 0.008, 0.008], 0.002, [0.083, 0.133, 0.139])

    const brandTexture = createProceduralTexture(ctx.tracker, 320, 84, pixels => {
      const strokes = [
        [[0, 1], [0, 12]], [[0, 1], [6, 1], [8, 3], [8, 5], [6, 7], [0, 7]], [[4, 7], [9, 12]],
        [[17, 5], [13, 5], [11, 7], [11, 10], [13, 12], [17, 10]], [[17, 5], [17, 12]],
        [[20, 5], [23, 12]], [[27, 5], [22, 15], [20, 15]],
        [[39, 3], [37, 1], [33, 1], [30, 4], [30, 9], [33, 12], [37, 12], [39, 10]],
        [[42, 5], [42, 10], [44, 12], [48, 10]], [[48, 5], [48, 12]],
        [[51, 5], [51, 12]], [[51, 1], [51, 2]],
        [[55, 8], [62, 8], [61, 5], [57, 5], [55, 7], [55, 10], [57, 12], [61, 12]],
      ]
      for (const stroke of strokes) {
        for (let i = 1; i < stroke.length; i++) {
          const [x0, y0] = stroke[i - 1]
          const [x1, y1] = stroke[i]
          for (let step = 0; step <= 60; step++) {
            const x = Math.round(5 * (x0 + (x1 - x0) * step / 60) + 4)
            const y = Math.round(5 * (y0 + (y1 - y0) * step / 60) + 2)
            for (let dy = -3; dy <= 3; dy++) {
              for (let dx = -3; dx <= 3; dx++) {
                if (dx * dx + dy * dy <= 10) pixels.set([150, 139, 118, 255], ((y + dy) * 320 + x + dx) * 4)
              }
            }
          }
        }
      }
    }, THREE.SRGBColorSpace)
    const brandMaterial = ctx.tracker.m(new THREE.MeshBasicMaterial({
      map: brandTexture,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
    }))
    const brand = new THREE.Mesh(ctx.tracker.g(new THREE.PlaneGeometry(0.055, 0.01375)), brandMaterial)
    brand.position.set(-0.086, 0.155, 0.1402)
    brand.name = 'RayCue brand logo'
    root.add(brand)
    parts.push({ id: 'raycue-brand', label: 'RayCue front badge', object3D: brand, calloutAnchor: [-0.105, 0.128, 0.12] })

    const ventGroup = new THREE.Group()
    ventGroup.name = 'Right side ventilation slots'
    const ventGeometry = createRoundedExtrudeBox(ctx.tracker, 0.003, 0.004, 0.155, 0.0012, 1, 12)
    const ventMaterial = ctx.mat('crt-details')
    for (let i = 0; i < 5; i++) {
      const vent = new THREE.Mesh(ventGeometry, ventMaterial)
      vent.position.set(0.129, 0.021 + i * 0.007, -0.049)
      ventGroup.add(vent)
    }
    root.add(ventGroup)
    parts.push({ id: 'side-vents', label: 'Right side cooling vents', object3D: ventGroup, materialSlot: 'crt-details', calloutAnchor: [0.129, 0.035, -0.049] })

    addBox('front-io-panel', 'Lower front I/O inset', 'crt-shell', [0.043, 0.023, 0.004], 0.004, [0.084, 0.027, 0.106])
    addBox('front-io-port', 'Square front accessory port', 'crt-fastener', [0.006, 0.009, 0.004], 0.001, [0.097, 0.027, 0.110])
    addBox('port-socket', 'Accessory socket', 'crt-details', [0.013, 0.013, 0.004], 0.001, [0.097, 0.027, 0.108])
    const dial = new THREE.Mesh(ctx.tracker.g(new THREE.CylinderGeometry(0.019, 0.019, 0.012, 48)), ctx.mat('crt-details'))
    dial.rotation.x = Math.PI / 2
    dial.position.set(-0.081, 0.059, 0.111)
    root.add(dial)
    parts.push({ id: 'lower-dial', label: 'Recessed dial', object3D: dial })
    return { root, parts }
  },
}
