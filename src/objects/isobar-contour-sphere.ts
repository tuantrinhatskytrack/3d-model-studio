import * as THREE from 'three'
import { createProceduralTexture } from '../core/materials.ts'
import type { BuildContext, ObjectDefinition, PartSpec } from '../core/types.ts'

const width = 2048
const height = 1024
const step = Math.PI / height
const clamp = THREE.MathUtils.clamp

// Unit directions, signed amplitude and Gaussian width. The back continues the
// same weather system across the date line, with no longitude-dependent terms.
const systems = [
  [-0.12, 0.48, 0.87, -0.87, 0.29],
  [0.34, -0.36, 0.87, 1.04, 0.22],
  [0.60, 0.09, 0.79, -0.88, 0.18],
  [-0.70, -0.36, 0.62, -0.94, 0.23],
  [0.30, 0.81, 0.49, 1.12, 0.21],
  [-0.15, -0.88, 0.45, -0.97, 0.20],
  [-0.78, 0.49, -0.39, 1.12, 0.37],
  [0.76, -0.46, -0.46, 0.97, 0.34],
  [0.05, 0.25, -0.97, -1.06, 0.41],
].map(([x, y, z, amplitude, sigma]) => ({
  axis: new THREE.Vector3(x, y, z).normalize(), amplitude, scale: 1 / (sigma * sigma),
}))

function pressure(x: number, y: number, z: number) {
  let f = 0.14 * Math.sin(7*x + 4*y - 3*z) * Math.cos(6*y + 5*z)
    + 0.074 * Math.cos(11*y - 4*x + 6*z) + 0.035 * Math.sin(16*x - 9*y + 12*z)
  for (const { axis, amplitude, scale } of systems) {
    f += amplitude * Math.exp((axis.x*x + axis.y*y + axis.z*z - 1) * scale)
  }
  return f
}

// Reuse scalar values and tangent gradients when only the pose or ink changes.
let field: Float32Array | undefined
function pressureField() {
  if (field) return field
  const data = new Float32Array(width * height * 2)
  for (let row = 0; row < height; row++) {
    const theta = (row + 0.5) * step
    const r = Math.sin(theta)
    for (let col = 0; col < width; col++) {
      const lon = (col + 0.5) * step - Math.PI
      const i = (row * width + col) * 2
      data[i] = pressure(r * Math.sin(lon), Math.cos(theta), r * Math.cos(lon))
    }
  }
  for (let row = 0; row < height; row++) {
    const r = Math.sin((row + 0.5) * step)
    for (let col = 0; col < width; col++) {
      const i = (row * width + col) * 2
      // Central differences in orthonormal east/south directions. A step over
      // either pole lands half a revolution away on the same latitude.
      const across = (row * width + (col + width / 2) % width) * 2
      const east = data[col === width - 1 ? i + 2 - width*2 : i + 2]
      const west = data[col === 0 ? i - 2 + width*2 : i - 2]
      const north = data[row === 0 ? across : i - width*2]
      const south = data[row === height - 1 ? across : i + width*2]
      data[i + 1] = 2 / Math.max(1e-7, Math.hypot((east - west) / r, south - north))
    }
  }
  field = data
  return data
}

// Single-stroke lettering on a six-by-ten grid. Separate strokes share a halo.
const glyphs: Record<string, number[][]> = {
  L: [[0,0, 0,10, 6,10]], H: [[0,0, 0,10], [6,0, 6,10], [0,5, 6,5]],
  W: [[0,0, 1,10, 3,4, 5,10, 6,0]],
  B: [[0,0, 0,10, 4,10, 6,9, 6,6, 4,5, 0,5], [0,0, 4,0, 5.5,1, 5.5,4, 4,5]],
  '0': [[2,0, 4,0, 5.5,1.5, 6,4, 6,6, 5.5,8.5, 4,10, 2,10, 0.5,8.5, 0,6, 0,4, 0.5,1.5, 2,0]],
  '1': [[1,2, 3,0, 3,10], [1,10, 5,10]],
  '2': [[0,2, 1,0.5, 3,0, 5,0.5, 6,2, 6,3.5, 5,5, 0,10, 6,10]],
  '3': [[0,1, 2,0, 4,0, 6,1.5, 6,3, 4,5, 2.5,5], [4,5, 6,6.5, 6,8.5, 4,10, 2,10, 0,9]],
  '8': [[2,5, 0.5,3.5, 0.5,1.5, 2,0, 4,0, 5.5,1.5, 5.5,3.5, 4,5, 2,5, 0,6.5, 0,8.5, 2,10, 4,10, 6,8.5, 6,6.5, 4,5]],
  '-': [[0,6, 5,6]], '.': [[0,9.7, 0,10]], ' ': [],
  '°': [[1,0, 2,0, 3,1, 3,2, 2,3, 1,3, 0,2, 0,1, 1,0]],
  C: [[6,1.5, 4,0, 2,0, 0,2, 0,8, 2,10, 4,10, 6,8.5]],
  h: [[0,0, 0,10], [0,5, 2,3.5, 4,3.5, 5.5,5, 5.5,10]],
  P: [[0,10, 0,0, 4,0, 6,1.5, 6,4, 4,5.5, 0,5.5]],
  a: [[0,4, 2,3.5, 4,3.5, 5.5,5, 5.5,10], [5.5,6, 1,6.5, 0,8, 0.5,9.5, 2,10, 4,9.5, 5.5,8]],
}

function lettering(pixels: Uint8ClampedArray) {
  function label(text: string, x: number, y: number, size: number) {
    const advance = (c: string) => c === '.' ? 3 : c === '°' || c === ' ' ? 5 : 9
    const span = [...text].reduce((sum, c) => sum + advance(c), -3)
    const scale = size / 10
    const stroke = Math.max(0.76, size * 0.057)
    // Project onto the front disc to compensate for compression near the rim.
    const top = Math.floor(Math.acos(y + (size/2 + 5)*step) / step)
    const bottom = Math.ceil(Math.acos(y - (size/2 + 5)*step) / step)
    const segments: number[][] = []
    let pen = -span / 2
    for (const c of text) {
      for (const path of glyphs[c]) {
        for (let j = 2; j < path.length; j += 2) {
          const dx = path[j] - path[j-2], dy = path[j+1] - path[j-1]
          segments.push([pen + path[j-2], path[j-1], dx, dy, 1 / (dx*dx + dy*dy)])
        }
      }
      pen += advance(c)
    }
    for (let row = top; row < bottom; row++) {
      const theta = (row + 0.5) * step
      const v = (y - Math.cos(theta)) / (step * scale) + 5
      for (let col = width/4; col < 3*width/4; col++) {
        const u = (Math.sin(theta) * Math.sin((col + 0.5)*step - Math.PI) - x) / (step * scale)
        if (Math.abs(u) > span/2 + 5/scale) continue
        let d2 = Infinity
        for (const [a, b, dx, dy, inv] of segments) {
          const t = clamp(((u-a)*dx + (v-b)*dy)*inv, 0, 1)
          d2 = Math.min(d2, (u-a-t*dx)**2 + (v-b-t*dy)**2)
        }
        const d = Math.sqrt(d2)*scale - stroke
        const margin = Math.hypot(Math.max(0, Math.abs(u) - span/2), Math.max(0, Math.abs(v-5) - 5))*scale
        const alpha = (row*width + col)*4 + 3
        // Clear ink around each stroke to reveal the obsidian underneath.
        pixels[alpha] = Math.max(pixels[alpha]*clamp(margin-stroke-2, 0, 1), 255*clamp(0.5-d, 0, 1))
      }
    }
  }
  label('L', -0.12, 0.49, 25)
  label('H', 0.37, -0.32, 25)
  label('-12.2°C', -0.36, 0.26, 17)
  label('1018 hPa', 0.39, 0.19, 17)
  label('W', 0.72, 0.025, 12)
  label('B', -0.43, -0.46, 12)
  label('0', -0.16, 0.76, 11)
  label('0', 0.11, 0.74, 11)
  label('0', -0.30, 0.58, 11)
  label('2', 0.37, 0.46, 11)
  label('2', -0.58, 0.025, 11)
  label('3', 0.19, 0.06, 11)
  label('10', 0.62, -0.21, 11)
  label('10', 0.10, -0.71, 11)
}

function contourMap(ctx: BuildContext) {
  const data = pressureField()
  const interval = 1.72 / Number(ctx.params.contourLevels)
  const weight = Number(ctx.params.lineWeight)
  const texture = createProceduralTexture(ctx.tracker, width, height, pixels => {
    for (let i = 0; i < data.length; i += 2) {
      const level = Math.round(data[i] / interval)
      const distance = Math.abs(data[i] - level*interval) * data[i+1]
      const major = level % 4 === 0
      const half = (major ? 0.65 : 0.48) * weight
      let coverage = clamp(half + 0.5 - distance, 0, Math.min(1, half*2))
      if (coverage && !major) {
        const theta = (Math.floor(i / (2*width)) + 0.5)*step
        const lon = ((i/2) % width + 0.5)*step - Math.PI
        const phase = 141*Math.sin(theta)*Math.sin(lon + 0.7) + 114*Math.cos(theta)
        coverage *= 0.92 - 0.55*clamp((Math.cos(phase) - 0.89)*12, 0, 1)
      }
      pixels[2*i] = 244
      pixels[2*i+1] = 246
      pixels[2*i+2] = 250
      pixels[2*i+3] = 255*coverage
    }
    if (ctx.params.showTelemetryLabels) lettering(pixels)
  }, THREE.SRGBColorSpace)
  texture.wrapT = THREE.ClampToEdgeWrapping
  texture.flipY = false
  return texture
}

export const isobarContourSphereDefinition: ObjectDefinition = {
  id: 'isobar-contour-sphere',
  name: 'Isobar Contour Sphere',
  category: 'Telemetry',
  defaultDimensionsMm: [320, 320, 320],
  defaultView: { azimuthDeg: 0, elevationDeg: 0, blueprintCode: 'ISOBAR_01' },
  params: [
    { id: 'globeYawDeg', label: 'Globe yaw', type: 'slider', min: -180, max: 180, step: 1, defaultValue: 0, unit: 'deg' },
    { id: 'axialTiltDeg', label: 'Axial tilt', type: 'slider', min: -30, max: 30, step: 1, defaultValue: 0, unit: 'deg' },
    { id: 'contourLevels', label: 'Contour levels', type: 'slider', min: 8, max: 28, step: 1, defaultValue: 16 },
    { id: 'lineWeight', label: 'Line weight', type: 'slider', min: 0.6, max: 2, step: 0.05, defaultValue: 1 },
    { id: 'showTelemetryLabels', label: 'Telemetry labels', type: 'toggle', defaultValue: true },
    { id: 'showReticle', label: 'Crosshair reticle', type: 'toggle', defaultValue: true },
  ],
  materialSlots: [
    { id: 'core', label: 'Obsidian core', preset: 'gloss-polymer', color: '#07090d', opacity: 0.98, roughness: 0.44, clearcoat: 0.14, metalness: 0.06 },
    { id: 'contours', label: 'Isobar contour lines', preset: 'emissive-display', color: '#ffffff', emissiveIntensity: 0.85, opacity: 0.998, roughness: 0.6 },
    { id: 'reticle', label: 'Crosshair reticle', preset: 'emissive-led', color: '#f4f6fa', emissiveIntensity: 0.85 },
    { id: 'glass', label: 'Crystal sheen shell', preset: 'clear-glass', color: '#e2e8f0', transmission: 0, opacity: 0.08, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.03 },
  ],
  build(ctx) {
    const root = new THREE.Group()
    const parts: PartSpec[] = []
    function add(id: string, label: string, object3D: THREE.Object3D, technicalRole: PartSpec['technicalRole'],
      explodeOffset: [number, number, number], calloutAnchor: [number, number, number]) {
      object3D.name = id
      root.add(object3D)
      parts.push({ id, label, object3D, technicalRole, explodeOffset, explodeSpace: 'world',
        calloutAnchor, guideAnchors: [[0, 0, 0]] })
    }
    function sphere(radius: number, slot: string, order: number) {
      const material = ctx.mat(slot) as THREE.MeshPhysicalMaterial
      material.depthWrite = slot === 'core'
      const mesh = new THREE.Mesh(ctx.tracker.g(new THREE.SphereGeometry(radius, 96, 64)), material)
      mesh.renderOrder = order
      return mesh
    }
    add('obsidian-core', 'Obsidian core', sphere(0.153, 'core', 1), 'solid', [0, 0, 0], [-0.12, -0.06, 0.073])

    const atlas = sphere(0.156, 'contours', 2)
    atlas.geometry.rotateY(-Math.PI / 2)
    const uv = atlas.geometry.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
    const rad = THREE.MathUtils.degToRad
    atlas.rotation.set(0, rad(Number(ctx.params.globeYawDeg)), rad(Number(ctx.params.axialTiltDeg)), 'ZYX')
    const texture = contourMap(ctx)
    const intensity = atlas.material.emissiveIntensity
    function bindAtlas() {
      const mat = atlas.material as THREE.MeshPhysicalMaterial
      if (!mat?.isMeshPhysicalMaterial) return
      const changed = mat.map !== texture || mat.emissiveMap !== texture
      mat.map = texture
      mat.emissiveMap = texture
      mat.emissiveIntensity = intensity
      if (changed) mat.needsUpdate = true
    }
    bindAtlas()
    atlas.onBeforeRender = bindAtlas
    add('isobar-surface', 'Isobar surface', atlas, 'transparent-shell', [-0.36, 0, 0], [-0.08, 0.09, 0.099])

    if (ctx.params.showReticle) {
      const frame = new THREE.Group()
      const wire = ctx.mat('reticle')
      const cross = ctx.tracker.g(new THREE.TorusGeometry(0.1585, 0.00038, 16, 192))
      const equator = new THREE.Mesh(cross, wire)
      const meridian = new THREE.Mesh(cross, wire)
      equator.rotation.x = Math.PI / 2
      meridian.rotation.y = Math.PI / 2
      const rim = new THREE.Mesh(ctx.tracker.g(new THREE.TorusGeometry(0.1592, 0.00055, 16, 192)), wire)
      frame.add(equator, meridian, rim)
      const bar = ctx.tracker.g(new THREE.BoxGeometry(0.009, 0.0018, 0.0018))
      for (let i = 0; i < 4; i++) {
        const tick = new THREE.Mesh(bar, wire)
        tick.rotation.z = i * Math.PI / 2
        tick.translateX(0.163)
        frame.add(tick)
      }
      add('reticle-frame', 'Crosshair reticle', frame, 'wireframe-detail', [0, -0.35, 0], [0.1592, 0, 0])
    }
    add('outer-glass-shell', 'Crystal sheen shell', sphere(0.1595, 'glass', 3), 'transparent-shell',
      [0.36, 0, 0], [0.13, 0.09, 0.021])
    return { root, parts, groundingMode: 'auto-y0' }
  },
}
