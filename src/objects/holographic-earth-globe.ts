import * as THREE from 'three'
import { createProceduralTexture } from '../core/materials.ts'
import type { BuildContext, ObjectDefinition, PartSpec } from '../core/types.ts'
import { countryBorders, landRings } from './data/earth-borders.ts'

const rad = THREE.MathUtils.degToRad

function earthMap(ctx: BuildContext) {
  const texture = createProceduralTexture(ctx.tracker, 2048, 1024, (pixels, w, h) => {
    const scale = w / 360
    const crossings = Array.from({ length: h }, (): number[] => [])
    const strokes = new Uint8Array(w * h)
    // Scanline parity clips the fine grid to land. Distance coverage keeps joint
    // brightness constant even where several short coastline segments overlap.
    function trace(lines: [number, number][][], coast: boolean) {
      for (const line of lines) {
        for (let i = 1; i < line.length; i++) {
          const [lon, lat] = line[i - 1]
          const [endLon, endLat] = line[i]
          const x = (lon + 180) * scale - 0.5
          const y = (90 - lat) * scale - 0.5
          const dx = (endLon - lon) * scale
          const dy = (lat - endLat) * scale
          if (coast) {
            for (let r = Math.ceil(Math.min(y, y + dy)); r < Math.max(y, y + dy); r++) {
              crossings[r].push(x + dx * (r - y) / dy)
            }
            // Artificial closing edges at the date line and South Pole.
            if ((Math.abs(lon) === 180 && lon === endLon) || (lat === -90 && endLat === -90)) continue
          }
          const len2 = dx * dx + dy * dy
          if (!len2) continue
          const right = Math.min(w - 1, Math.max(x, x + dx) + 4)
          const bottom = Math.min(h - 1, Math.max(y, y + dy) + 4)
          for (let r = Math.max(0, Math.ceil(Math.min(y, y + dy) - 4)); r <= bottom; r++) {
            for (let c = Math.max(0, Math.ceil(Math.min(x, x + dx) - 4)); c <= right; c++) {
              const t = THREE.MathUtils.clamp(((c - x) * dx + (r - y) * dy) / len2, 0, 1)
              const d = Math.hypot(c - x - t * dx, r - y - t * dy)
              const coverage = Math.max(0, Math.min(1, (coast ? 1.65 : 1.3) - d), 0.24 - d * 0.06)
              const index = r * w + c
              strokes[index] = Math.max(strokes[index], Math.round(coverage * (coast ? 255 : 197)))
            }
          }
        }
      }
    }
    trace(landRings, true)
    trace(countryBorders, false)

    function gridDistance(pixel: number, degrees: number) {
      const period = degrees * scale
      return Math.abs(pixel - Math.round(pixel / period) * period)
    }
    for (let y = 0; y < h; y++) {
      const row = crossings[y].sort((a, b) => a - b)
      let edge = 0
      const parallel = gridDistance(y + 0.5, 15)
      const fine = gridDistance(y + 0.5, 3)
      for (let x = 0; x < w; x++) {
        while (edge < row.length && row[edge] <= x) edge++
        const land = edge % 2 === 1
        const major = Math.min(parallel, gridDistance(x + 0.5, 15))
        const minor = land && ctx.params.showCountryGrid ? Math.min(fine, gridDistance(x + 0.5, 3)) : Infinity
        const index = y * w + x
        const line = strokes[index]
        const alpha = Math.max(land ? 48 : 0, line, 148 * (1.4 - major), 118 * (1.25 - minor))
        if (!alpha) continue
        const offset = index * 4
        pixels[offset] = line > 197 ? 124 : 24
        pixels[offset + 1] = line > 197 ? 245 : 198
        pixels[offset + 2] = line > 197 ? 255 : 255
        pixels[offset + 3] = Math.min(255, alpha)
      }
    }
  }, THREE.SRGBColorSpace)
  texture.wrapT = THREE.ClampToEdgeWrapping
  texture.flipY = false
  return texture
}

export const holographicEarthGlobeDefinition: ObjectDefinition = {
  id: 'holographic-earth-globe',
  name: 'Holographic Earth Globe',
  category: 'Hologram',
  defaultDimensionsMm: [320, 320, 320],
  defaultView: { azimuthDeg: 18, elevationDeg: 12, blueprintCode: 'EARTH_HOLO_01' },
  params: [
    { id: 'globeYawDeg', label: 'Globe yaw', type: 'slider', min: -180, max: 180, step: 1, defaultValue: 0, unit: 'deg' },
    { id: 'axialTiltDeg', label: 'Axial tilt', type: 'slider', min: -30, max: 30, step: 1, defaultValue: 0, unit: 'deg' },
    { id: 'glowIntensity', label: 'Glow intensity', type: 'slider', min: 0.4, max: 2, step: 0.05, defaultValue: 1.2 },
    { id: 'showGraticuleCage', label: 'Graticule cage', type: 'toggle', defaultValue: true },
    { id: 'showCountryGrid', label: 'Country grid', type: 'toggle', defaultValue: true },
    { id: 'showPolarGlow', label: 'Polar glow', type: 'toggle', defaultValue: true },
  ],
  materialSlots: [
    { id: 'core', label: 'Midnight core', preset: 'clear-glass', color: '#021633', transmission: 0, opacity: 0.78, roughness: 0.14, clearcoat: 0.65, clearcoatRoughness: 0.12, doubleSided: true },
    { id: 'atlas', label: 'Luminous atlas', preset: 'emissive-display', color: '#45dbff', emissive: '#6ce8ff', roughness: 0.25, opacity: 0.998, doubleSided: true },
    { id: 'cage', label: 'Meridian wire', preset: 'emissive-led', color: '#22c8ff', emissive: '#0ea5e9' },
    { id: 'poles', label: 'Polar light', preset: 'emissive-led', color: '#8af2ff', emissive: '#38dcff' },
    { id: 'glass', label: 'Crystal shell', preset: 'clear-glass', color: '#7dd3fc', metalness: 0, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.03, transmission: 0, opacity: 0.12 },
  ],
  build(ctx) {
    const root = new THREE.Group()
    const pivot = new THREE.Group()
    pivot.rotation.set(0, rad(Number(ctx.params.globeYawDeg)), rad(Number(ctx.params.axialTiltDeg)), 'ZYX')
    root.add(pivot)
    const parts: PartSpec[] = []
    function add(id: string, label: string, object3D: THREE.Object3D, role: PartSpec['technicalRole'],
      offset: [number, number, number], anchor: [number, number, number]) {
      object3D.name = id
      pivot.add(object3D)
      parts.push({ id, label, object3D, technicalRole: role, explodeOffset: offset,
        explodeSpace: 'world', calloutAnchor: anchor, guideAnchors: [[0, 0, 0]] })
    }
    const glow = Number(ctx.params.glowIntensity)
    function material(id: string) {
      return ctx.mat(id) as THREE.MeshPhysicalMaterial
    }
    function sphere(radius: number, slot: string, order: number) {
      const mat = material(slot)
      mat.depthWrite = false
      const mesh = new THREE.Mesh(ctx.tracker.g(new THREE.SphereGeometry(radius, 96, 64)), mat)
      mesh.renderOrder = order
      return mesh
    }
    add('deep-core-sphere', 'Deep core', sphere(0.153, 'core', 1), 'transparent-shell', [0, 0, 0], [-0.12, -0.06, 0.073])

    const atlas = sphere(0.157, 'atlas', 2)
    // Greenwich faces +Z. Store north first in both the PNG and GPU texture.
    atlas.geometry.rotateY(-Math.PI / 2)
    const uv = atlas.geometry.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
    const texture = earthMap(ctx)
    // Studio reapplies slot presets after mount and on finish edits.
    function bindAtlas() {
      const mat = atlas.material as THREE.MeshPhysicalMaterial
      if (!mat?.isMeshPhysicalMaterial) return
      const changed = mat.map !== texture || mat.emissiveMap !== texture
      mat.map = texture
      mat.emissiveMap = texture
      mat.emissiveIntensity = glow
      if (changed) mat.needsUpdate = true
    }
    bindAtlas()
    atlas.onBeforeRender = bindAtlas
    add('globe-holo-surface', 'Earth atlas', atlas, 'transparent-shell', [-0.36, 0, 0], [-0.08, 0.09, 0.101])

    const radius = 0.1586
    function ring(r: number, tube: number, mat: THREE.Material) {
      return new THREE.Mesh(ctx.tracker.g(new THREE.TorusGeometry(r, tube, 12, 128)), mat)
    }
    if (ctx.params.showGraticuleCage) {
      const cage = new THREE.Group()
      const wire = material('cage')
      wire.emissiveIntensity = glow * 0.92
      const meridian = ring(radius, 0.00045, wire)
      for (let angle = 0; angle < 180; angle += 30) {
        const arc = meridian.clone()
        arc.rotation.y = rad(angle)
        cage.add(arc)
      }
      for (let angle = -60; angle <= 60; angle += 30) {
        const parallel = ring(radius * Math.cos(rad(angle)), 0.00045, wire)
        parallel.rotation.x = Math.PI / 2
        parallel.position.y = radius * Math.sin(rad(angle))
        cage.add(parallel)
      }
      add('graticule-cage', 'Graticule cage', cage, 'wireframe-detail', [0, -0.35, 0], [radius, 0, 0])
    }
    if (ctx.params.showPolarGlow) {
      const hubs = new THREE.Group()
      const light = material('poles')
      light.emissiveIntensity = glow * 1.6
      const hub = new THREE.Group()
      hub.add(new THREE.Mesh(ctx.tracker.g(new THREE.CylinderGeometry(0.005, 0.005, 0.001, 48)), light))
      for (const r of [0.009, 0.015]) {
        const halo = ring(r, 0.00055, light)
        halo.rotation.x = Math.PI / 2
        halo.position.y = Math.sqrt(radius ** 2 - r ** 2) - radius
        hub.add(halo)
      }
      hub.position.y = radius
      const south = hub.clone()
      south.position.y = -radius
      south.rotation.x = Math.PI
      hubs.add(hub, south)
      add('polar-hubs', 'Polar hubs', hubs, 'solid', [0, 0.35, 0], [0, radius, 0])
    }
    add('outer-crystal-glass', 'Crystal shell', sphere(0.16, 'glass', 3), 'transparent-shell', [0.36, 0, 0], [0.13, 0.09, 0.024])
    return { root, parts, groundingMode: 'auto-y0' }
  },
}
