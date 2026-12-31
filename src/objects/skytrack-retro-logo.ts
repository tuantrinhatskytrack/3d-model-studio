import * as THREE from 'three'
import { createRoundedExtrudeBox } from '../core/geometry.ts'
import { createProceduralTexture } from '../core/materials.ts'
import {
  SKYTRACK_LOGO_HEIGHT,
  SKYTRACK_LOGO_RGBA_BASE64,
  SKYTRACK_LOGO_WIDTH,
} from './skytrack-logo-rgba.ts'
import type { ObjectDefinition, PartSpec } from '../core/types.ts'

export const skytrackRetroLogoDefinition: ObjectDefinition = {
  id: 'skytrack-retro-logo',
  name: 'SkyTrack Retro Material Logo',
  category: 'Brand & Identity',
  defaultDimensionsMm: [300, 17, 104],
  defaultView: { azimuthDeg: 38, elevationDeg: 34, blueprintCode: 'SKYTRACK-RETRO-01' },
  materialSlots: [
    {
      id: 'logo-shell',
      label: 'Aged Beige Polymer',
      preset: 'matte-polymer',
      color: '#c2b69a',
      metalness: 0.02,
      roughness: 0.76,
      grainScale: 4,
    },
    {
      id: 'logo-metal-accent',
      label: 'Brushed Champagne Fasteners',
      preset: 'brushed-silver',
      color: '#aa9872',
      metalness: 0.82,
      roughness: 0.34,
      anisotropy: 0.42,
      grainScale: 5,
    },
  ],
  build: ctx => {
    const root = new THREE.Group()
    const parts: PartSpec[] = []
    const addBox = (
      id: string,
      label: string,
      size: [number, number, number],
      radius: number,
      position: [number, number, number]
    ) => {
      const mesh = new THREE.Mesh(
        createRoundedExtrudeBox(ctx.tracker, size[0], size[1], size[2], radius, 3, 14),
        ctx.mat('logo-shell')
      )
      mesh.position.set(...position)
      mesh.castShadow = true
      mesh.receiveShadow = true
      root.add(mesh)
      parts.push({ id, label, object3D: mesh, materialSlot: 'logo-shell', calloutAnchor: position })
    }

    addBox('logo-base', 'Rounded polymer logo plaque', [0.3, 0.014, 0.104], 0.012, [0, 0.007, 0])
    addBox('logo-face', 'Raised beige face panel', [0.286, 0.003, 0.09], 0.009, [0, 0.015, 0])

    const logoPixels = Uint8Array.from(atob(SKYTRACK_LOGO_RGBA_BASE64), char => char.charCodeAt(0))
    const logoTexture = createProceduralTexture(
      ctx.tracker,
      SKYTRACK_LOGO_WIDTH,
      SKYTRACK_LOGO_HEIGHT,
      pixels => pixels.set(logoPixels),
      THREE.SRGBColorSpace
    )
    logoTexture.anisotropy = 8
    const artworkMaterial = ctx.tracker.m(
      new THREE.MeshBasicMaterial({
        map: logoTexture,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    )
    const artwork = new THREE.Mesh(
      ctx.tracker.g(new THREE.PlaneGeometry(0.2162, 0.047)),
      artworkMaterial
    )
    artwork.rotation.x = -Math.PI / 2
    artwork.position.set(0, 0.0172, 0)
    artwork.name = 'SkyTrack full logo SVG artwork'
    root.add(artwork)
    parts.push({ id: 'logo-artwork', label: 'SkyTrack full logo artwork', object3D: artwork, calloutAnchor: [0, 0.017, 0] })

    const pinGeometry = ctx.tracker.g(new THREE.CylinderGeometry(0.0017, 0.0017, 0.0008, 20))
    const pinMaterial = ctx.mat('logo-metal-accent')
    const fasteners = new THREE.Group()
    fasteners.name = 'Champagne metal corner fasteners'
    for (const x of [-0.132, 0.132]) {
      for (const z of [-0.037, 0.037]) {
        const pin = new THREE.Mesh(pinGeometry, pinMaterial)
        pin.position.set(x, 0.017, z)
        fasteners.add(pin)
      }
    }
    root.add(fasteners)
    parts.push({ id: 'logo-fasteners', label: 'Four champagne metal fasteners', object3D: fasteners, materialSlot: 'logo-metal-accent', technicalRole: 'exclude' })

    return { root, parts }
  },
}
