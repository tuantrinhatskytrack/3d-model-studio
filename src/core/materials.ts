import * as THREE from 'three'
import { createPrng } from './geometry.ts'
import type {
  MaterialPresetId,
  MaterialSlotOverride,
  MaterialSlotSpec,
  ResourceTracker,
} from './types.ts'

export function createResourceTracker(): ResourceTracker {
  const geoms = new Set<THREE.BufferGeometry>()
  const mats = new Set<THREE.Material>()
  const texs = new Set<THREE.Texture>()

  return {
    g: geom => {
      geoms.add(geom)
      return geom
    },
    m: mat => {
      mats.add(mat)
      return mat
    },
    t: tex => {
      texs.add(tex)
      return tex
    },
    dispose: () => {
      geoms.forEach(g => g.dispose())
      mats.forEach(m => m.dispose())
      texs.forEach(t => t.dispose())
      geoms.clear()
      mats.clear()
      texs.clear()
    },
  }
}

function hexToRgb(hex: string): [number, number, number] {
  const c = new THREE.Color(hex)
  return [
    Math.round(THREE.MathUtils.clamp(c.r, 0, 1) * 255),
    Math.round(THREE.MathUtils.clamp(c.g, 0, 1) * 255),
    Math.round(THREE.MathUtils.clamp(c.b, 0, 1) * 255),
  ]
}

/**
 * Dual-runtime procedural texture builder:
 * - Browser: creates an `HTMLCanvasElement`-backed `CanvasTexture` (valid `CanvasImageSource` for `GLTFExporter`).
 * - Headless Node: creates an `RGBAFormat` `DataTexture` serialized to PNG via `node-gltf-polyfills.ts`.
 */
export function createProceduralTexture(
  tracker: ResourceTracker,
  width: number,
  height: number,
  fillRgba: (data: Uint8ClampedArray, width: number, height: number) => void,
  colorSpace: THREE.ColorSpace = THREE.NoColorSpace,
  repeat = 1
): THREE.Texture {
  const w = Math.max(2, Math.floor(width))
  const h = Math.max(2, Math.floor(height))
  const pixels = new Uint8ClampedArray(w * h * 4)
  fillRgba(pixels, w, h)

  let tex: THREE.Texture
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (ctx) {
      const copy = new Uint8ClampedArray(pixels.byteLength)
      copy.set(pixels)
      ctx.putImageData(new ImageData(copy, w, h), 0, 0)
    }
    tex = new THREE.CanvasTexture(canvas)
  } else {
    const dt = new THREE.DataTexture(new Uint8Array(pixels.buffer), w, h, THREE.RGBAFormat)
    dt.flipY = true
    dt.needsUpdate = true
    tex = dt
  }

  tex.colorSpace = colorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(repeat, repeat)
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tracker.t(tex)
}

// Compact 5x7 ASCII bitmap glyphs (rows stored as 5-bit numbers from top to bottom)
const FONT_5X7: Record<string, number[]> = {
  ' ': [0, 0, 0, 0, 0, 0, 0],
  '0': [14, 17, 19, 21, 25, 17, 14],
  '1': [4, 12, 4, 4, 4, 4, 14],
  '2': [14, 17, 1, 6, 8, 16, 31],
  '3': [30, 1, 1, 14, 1, 1, 30],
  '4': [2, 6, 10, 18, 31, 2, 2],
  '5': [31, 16, 30, 1, 1, 17, 14],
  '6': [6, 8, 16, 30, 17, 17, 14],
  '7': [31, 1, 2, 4, 8, 8, 8],
  '8': [14, 17, 17, 14, 17, 17, 14],
  '9': [14, 17, 17, 15, 1, 2, 12],
  A: [14, 17, 17, 31, 17, 17, 17],
  B: [30, 17, 17, 30, 17, 17, 30],
  C: [14, 17, 16, 16, 16, 17, 14],
  D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31],
  F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 15],
  H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 18, 18, 12],
  K: [17, 18, 20, 24, 20, 18, 17],
  L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17],
  N: [17, 25, 21, 19, 17, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13],
  R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4],
  W: [17, 17, 17, 21, 21, 27, 17],
  X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4],
  Z: [31, 1, 2, 4, 8, 16, 31],
  ':': [0, 4, 4, 0, 4, 4, 0],
  '.': [0, 0, 0, 0, 0, 4, 4],
  '-': [0, 0, 0, 31, 0, 0, 0],
  '_': [0, 0, 0, 0, 0, 0, 31],
  '/': [1, 2, 2, 4, 8, 8, 16],
  '%': [25, 26, 2, 4, 8, 11, 19],
  '+': [0, 4, 4, 31, 4, 4, 0],
  '#': [10, 31, 10, 10, 31, 10, 0],
  '(': [2, 4, 8, 8, 8, 4, 2],
  ')': [8, 4, 2, 2, 2, 4, 8],
  '[': [14, 8, 8, 8, 8, 8, 14],
  ']': [14, 2, 2, 2, 2, 2, 14],
}

export interface ProceduralGraphicCanvas {
  readonly width: number
  readonly height: number
  clear: (hexColor: string) => void
  fillRect: (x: number, y: number, w: number, h: number, hexColor: string, alpha?: number) => void
  strokeRect: (x: number, y: number, w: number, h: number, hexColor: string, lineWidth?: number) => void
  drawLine: (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    hexColor: string,
    lineWidth?: number
  ) => void
  drawCircle: (
    cx: number,
    cy: number,
    radius: number,
    hexColor: string,
    fill?: boolean,
    lineWidth?: number
  ) => void
  drawArc: (
    cx: number,
    cy: number,
    radius: number,
    startRad: number,
    endRad: number,
    hexColor: string,
    lineWidth?: number
  ) => void
  drawTicks: (
    cx: number,
    cy: number,
    innerR: number,
    outerR: number,
    count: number,
    hexColor: string,
    lineWidth?: number
  ) => void
  drawMonoText: (text: string, x: number, y: number, hexColor: string, scale?: number) => void
}

/**
 * Pure `Uint8ClampedArray` software 2D rasterizer for screens, dials, PCB traces, and labels.
 * Renders identically in browsers and headless Node GLB export.
 */
export function createProceduralGraphic(
  tracker: ResourceTracker,
  width: number,
  height: number,
  drawFn: (g: ProceduralGraphicCanvas) => void
): THREE.Texture {
  return createProceduralTexture(
    tracker,
    width,
    height,
    (buf, w, h) => {
      const blendPixel = (px: number, py: number, r: number, gr: number, b: number, alpha = 1) => {
        if (px < 0 || px >= w || py < 0 || py >= h) return
        const idx = (py * w + px) * 4
        if (alpha >= 0.999) {
          buf[idx] = r
          buf[idx + 1] = gr
          buf[idx + 2] = b
          buf[idx + 3] = 255
        } else {
          const inv = 1 - alpha
          buf[idx] = Math.round(buf[idx] * inv + r * alpha)
          buf[idx + 1] = Math.round(buf[idx + 1] * inv + gr * alpha)
          buf[idx + 2] = Math.round(buf[idx + 2] * inv + b * alpha)
          buf[idx + 3] = 255
        }
      }

      const api: ProceduralGraphicCanvas = {
        width: w,
        height: h,
        clear: hex => {
          const [r, gr, b] = hexToRgb(hex)
          for (let i = 0; i < buf.length; i += 4) {
            buf[i] = r
            buf[i + 1] = gr
            buf[i + 2] = b
            buf[i + 3] = 255
          }
        },
        fillRect: (x, y, rw, rh, hex, alpha = 1) => {
          const [r, gr, b] = hexToRgb(hex)
          const x0 = Math.max(0, Math.floor(x))
          const y0 = Math.max(0, Math.floor(y))
          const x1 = Math.min(w, Math.ceil(x + rw))
          const y1 = Math.min(h, Math.ceil(y + rh))
          for (let py = y0; py < y1; py++) {
            for (let px = x0; px < x1; px++) {
              blendPixel(px, py, r, gr, b, alpha)
            }
          }
        },
        strokeRect: (x, y, rw, rh, hex, lw = 1) => {
          api.fillRect(x, y, rw, lw, hex)
          api.fillRect(x, y + rh - lw, rw, lw, hex)
          api.fillRect(x, y, lw, rh, hex)
          api.fillRect(x + rw - lw, y, lw, rh, hex)
        },
        drawLine: (x0, y0, x1, y1, hex, lw = 1) => {
          const [r, gr, b] = hexToRgb(hex)
          const dx = x1 - x0
          const dy = y1 - y0
          const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) * 1.5))
          const half = Math.max(0, (lw - 1) / 2)
          const radCeil = Math.ceil(half)
          for (let s = 0; s <= steps; s++) {
            const cx = x0 + (dx * s) / steps
            const cy = y0 + (dy * s) / steps
            for (let oy = -radCeil; oy <= radCeil; oy++) {
              for (let ox = -radCeil; ox <= radCeil; ox++) {
                if (ox * ox + oy * oy <= (half + 0.65) ** 2) {
                  blendPixel(Math.round(cx + ox), Math.round(cy + oy), r, gr, b)
                }
              }
            }
          }
        },
        drawCircle: (cx, cy, radius, hex, fill = false, lw = 2) => {
          const [r, gr, b] = hexToRgb(hex)
          const outer = radius + (fill ? 0 : lw / 2)
          const inner = fill ? -1 : Math.max(0, radius - lw / 2)
          const x0 = Math.max(0, Math.floor(cx - outer - 1))
          const y0 = Math.max(0, Math.floor(cy - outer - 1))
          const x1 = Math.min(w - 1, Math.ceil(cx + outer + 1))
          const y1 = Math.min(h - 1, Math.ceil(cy + outer + 1))
          for (let py = y0; py <= y1; py++) {
            for (let px = x0; px <= x1; px++) {
              const dist = Math.hypot(px - cx, py - cy)
              if (dist <= outer && dist >= inner) {
                blendPixel(px, py, r, gr, b)
              }
            }
          }
        },
        drawArc: (cx, cy, radius, startRad, endRad, hex, lw = 2) => {
          const span = endRad - startRad
          const segs = Math.max(12, Math.ceil(Math.abs(span) * radius * 0.6))
          for (let i = 0; i < segs; i++) {
            const a0 = startRad + (span * i) / segs
            const a1 = startRad + (span * (i + 1)) / segs
            api.drawLine(
              cx + Math.cos(a0) * radius,
              cy + Math.sin(a0) * radius,
              cx + Math.cos(a1) * radius,
              cy + Math.sin(a1) * radius,
              hex,
              lw
            )
          }
        },
        drawTicks: (cx, cy, innerR, outerR, count, hex, lw = 2) => {
          const n = Math.max(1, Math.floor(count))
          for (let i = 0; i < n; i++) {
            const theta = (i / n) * Math.PI * 2
            api.drawLine(
              cx + Math.cos(theta) * innerR,
              cy + Math.sin(theta) * innerR,
              cx + Math.cos(theta) * outerR,
              cy + Math.sin(theta) * outerR,
              hex,
              lw
            )
          }
        },
        drawMonoText: (text, x, y, hex, scale = 2) => {
          const [r, gr, b] = hexToRgb(hex)
          const sc = Math.max(1, Math.floor(scale))
          const upper = text.toUpperCase()
          let cursorX = Math.round(x)
          const topY = Math.round(y)
          for (let c = 0; c < upper.length; c++) {
            const glyph = FONT_5X7[upper[c]] ?? FONT_5X7[' ']
            for (let row = 0; row < 7; row++) {
              const bits = glyph[row]
              for (let col = 0; col < 5; col++) {
                if ((bits & (1 << (4 - col))) !== 0) {
                  for (let sy = 0; sy < sc; sy++) {
                    for (let sx = 0; sx < sc; sx++) {
                      blendPixel(cursorX + col * sc + sx, topY + row * sc + sy, r, gr, b)
                    }
                  }
                }
              }
            }
            cursorX += 6 * sc
          }
        },
      }

      drawFn(api)
    },
    THREE.SRGBColorSpace,
    1
  )
}

export interface PresetDefaults {
  metalness: number
  roughness: number
  clearcoat?: number
  clearcoatRoughness?: number
  anisotropy?: number
  iridescence?: number
  transmission?: number
  ior?: number
  thickness?: number
  sheen?: number
  sheenRoughness?: number
  emissiveIntensity?: number
  grainKind: 'none' | 'brushed' | 'pitted' | 'twill' | 'wood' | 'fabric' | 'pebble'
  bumpScale?: number
}

export const MATERIAL_PRESET_DEFAULTS: Record<MaterialPresetId, PresetDefaults> = {
  'brushed-silver': {
    metalness: 0.9,
    roughness: 0.26,
    anisotropy: 0.58,
    grainKind: 'brushed',
    bumpScale: 0.0012,
  },
  'anodized-aluminum': {
    metalness: 0.84,
    roughness: 0.34,
    anisotropy: 0.24,
    grainKind: 'pitted',
    bumpScale: 0.0008,
  },
  chrome: {
    metalness: 1.0,
    roughness: 0.08,
    clearcoat: 0.3,
    clearcoatRoughness: 0.06,
    grainKind: 'none',
  },
  brass: {
    metalness: 0.95,
    roughness: 0.24,
    anisotropy: 0.35,
    grainKind: 'brushed',
    bumpScale: 0.001,
  },
  'cast-iron': {
    metalness: 0.62,
    roughness: 0.64,
    grainKind: 'pitted',
    bumpScale: 0.0045,
  },
  'raw-steel': {
    metalness: 0.88,
    roughness: 0.32,
    anisotropy: 0.35,
    grainKind: 'brushed',
    bumpScale: 0.0014,
  },
  'carbon-fiber': {
    metalness: 0.18,
    roughness: 0.38,
    clearcoat: 0.75,
    clearcoatRoughness: 0.18,
    grainKind: 'twill',
    bumpScale: 0.002,
  },
  'matte-polymer': {
    metalness: 0.02,
    roughness: 0.68,
    grainKind: 'pitted',
    bumpScale: 0.0007,
  },
  'gloss-polymer': {
    metalness: 0.04,
    roughness: 0.18,
    clearcoat: 0.6,
    clearcoatRoughness: 0.12,
    grainKind: 'none',
  },
  'tpu-rubber': {
    metalness: 0.0,
    roughness: 0.88,
    grainKind: 'pebble',
    bumpScale: 0.0025,
  },
  'coated-glass': {
    metalness: 0.1,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    iridescence: 0.55,
    grainKind: 'none',
  },
  'clear-glass': {
    metalness: 0.0,
    roughness: 0.05,
    transmission: 0.92,
    ior: 1.5,
    thickness: 0.004,
    grainKind: 'none',
  },
  ceramic: {
    metalness: 0.02,
    roughness: 0.16,
    clearcoat: 0.85,
    clearcoatRoughness: 0.08,
    grainKind: 'none',
  },
  'natural-wood': {
    metalness: 0.0,
    roughness: 0.52,
    clearcoat: 0.2,
    clearcoatRoughness: 0.35,
    grainKind: 'wood',
    bumpScale: 0.0018,
  },
  'woven-fabric': {
    metalness: 0.0,
    roughness: 0.82,
    sheen: 0.75,
    sheenRoughness: 0.6,
    grainKind: 'fabric',
    bumpScale: 0.0022,
  },
  leather: {
    metalness: 0.0,
    roughness: 0.56,
    sheen: 0.25,
    sheenRoughness: 0.5,
    grainKind: 'pebble',
    bumpScale: 0.003,
  },
  'emissive-display': {
    metalness: 0.05,
    roughness: 0.22,
    emissiveIntensity: 1.15,
    grainKind: 'none',
  },
  'emissive-led': {
    metalness: 0.0,
    roughness: 0.28,
    emissiveIntensity: 2.2,
    grainKind: 'none',
  },
}

interface GrainBundle {
  orm: THREE.Texture
  bump?: THREE.Texture
  albedoMod?: THREE.Texture
}

function buildGrainBundle(
  tracker: ResourceTracker,
  kind: PresetDefaults['grainKind'],
  baseHex: string,
  repeat: number
): GrainBundle | null {
  if (kind === 'none') return null
  const size = 128
  const prng = createPrng(
    kind.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 17)
  )
  const noiseGrid = new Float32Array(size * size)
  for (let i = 0; i < noiseGrid.length; i++) noiseGrid[i] = prng()

  const sampleBilinear = (fx: number, fy: number): number => {
    const x0 = ((Math.floor(fx) % size) + size) % size
    const y0 = ((Math.floor(fy) % size) + size) % size
    const x1 = (x0 + 1) % size
    const y1 = (y0 + 1) % size
    const tx = fx - Math.floor(fx)
    const ty = fy - Math.floor(fy)
    const a = noiseGrid[y0 * size + x0] * (1 - tx) + noiseGrid[y0 * size + x1] * tx
    const b = noiseGrid[y1 * size + x0] * (1 - tx) + noiseGrid[y1 * size + x1] * tx
    return a * (1 - ty) + b * ty
  }

  const heightField = new Float32Array(size * size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let h = 0.5
      if (kind === 'brushed') {
        // Long horizontal directional micro-scratches
        h =
          sampleBilinear(x * 0.08, y * 1.9) * 0.65 +
          sampleBilinear(x * 0.22, y * 3.8) * 0.35
      } else if (kind === 'pitted') {
        const n1 = sampleBilinear(x * 0.65, y * 0.65)
        const n2 = sampleBilinear(x * 1.4, y * 1.4)
        const pit = n1 < 0.24 ? (0.24 - n1) * 1.8 : 0
        h = THREE.MathUtils.clamp(0.58 + (n2 - 0.5) * 0.36 - pit, 0, 1)
      } else if (kind === 'twill') {
        const cellX = Math.floor(x / 4) % 4
        const cellY = Math.floor(y / 4) % 4
        const warpOver = (cellX + cellY) % 4 < 2
        const uLocal = (x % 4) / 4
        const vLocal = (y % 4) / 4
        const crown = warpOver ? Math.sin(uLocal * Math.PI) : Math.sin(vLocal * Math.PI)
        h = 0.28 + crown * 0.62
      } else if (kind === 'wood') {
        const rings = Math.sin((x * 0.16 + sampleBilinear(x * 0.08, y * 0.03) * 4.5) * Math.PI)
        const fiber = sampleBilinear(x * 1.2, y * 0.12)
        h = 0.5 + rings * 0.28 + (fiber - 0.5) * 0.22
      } else if (kind === 'fabric') {
        const wx = Math.sin((x / 3) * Math.PI) ** 2
        const wy = Math.sin((y / 3) * Math.PI) ** 2
        const over = (Math.floor(x / 3) + Math.floor(y / 3)) % 2 === 0 ? wx : wy
        h = 0.3 + over * 0.55 + (sampleBilinear(x, y) - 0.5) * 0.12
      } else if (kind === 'pebble') {
        const c1 = sampleBilinear(x * 0.42, y * 0.42)
        const c2 = sampleBilinear(x * 0.9, y * 0.9)
        h = THREE.MathUtils.clamp(Math.sin(c1 * Math.PI) * 0.72 + c2 * 0.28, 0, 1)
      }
      heightField[y * size + x] = THREE.MathUtils.clamp(h, 0, 1)
    }
  }

  // Shared ORM packed texture: R = Ambient Occlusion, G = Roughness multiplier, B = Metalness multiplier
  const orm = createProceduralTexture(
    tracker,
    size,
    size,
    buf => {
      for (let i = 0; i < heightField.length; i++) {
        const h = heightField[i]
        const ao = Math.round(THREE.MathUtils.clamp(0.84 + h * 0.16, 0, 1) * 255)
        const roughMod = Math.round(THREE.MathUtils.clamp(1.0 - (h - 0.5) * 0.32, 0.55, 1.0) * 255)
        const metalMod = Math.round(THREE.MathUtils.clamp(0.92 + (h - 0.5) * 0.16, 0.78, 1.0) * 255)
        buf[i * 4] = ao
        buf[i * 4 + 1] = roughMod
        buf[i * 4 + 2] = metalMod
        buf[i * 4 + 3] = 255
      }
    },
    THREE.NoColorSpace,
    repeat
  )

  const bump = createProceduralTexture(
    tracker,
    size,
    size,
    buf => {
      for (let i = 0; i < heightField.length; i++) {
        const v = Math.round(heightField[i] * 255)
        buf[i * 4] = v
        buf[i * 4 + 1] = v
        buf[i * 4 + 2] = v
        buf[i * 4 + 3] = 255
      }
    },
    THREE.NoColorSpace,
    repeat
  )

  let albedoMod: THREE.Texture | undefined
  if (kind === 'twill' || kind === 'wood' || kind === 'fabric') {
    const [br, bg, bb] = hexToRgb(baseHex)
    albedoMod = createProceduralTexture(
      tracker,
      size,
      size,
      buf => {
        for (let i = 0; i < heightField.length; i++) {
          const shade = kind === 'twill' ? 0.68 + heightField[i] * 0.48 : 0.78 + heightField[i] * 0.34
          buf[i * 4] = Math.min(255, Math.round(br * shade))
          buf[i * 4 + 1] = Math.min(255, Math.round(bg * shade))
          buf[i * 4 + 2] = Math.min(255, Math.round(bb * shade))
          buf[i * 4 + 3] = 255
        }
      },
      THREE.SRGBColorSpace,
      repeat
    )
  }

  return { orm, bump, albedoMod }
}

export function resolveEffectiveSlot(
  spec: MaterialSlotSpec,
  override?: MaterialSlotOverride
): Required<Pick<MaterialSlotSpec, 'id' | 'label' | 'preset' | 'color' | 'metalness' | 'roughness' | 'grainScale'>> &
  MaterialSlotSpec {
  const merged = { ...spec, ...override }
  const presetDef = MATERIAL_PRESET_DEFAULTS[merged.preset]
  return {
    ...merged,
    metalness: merged.metalness ?? presetDef.metalness,
    roughness: merged.roughness ?? presetDef.roughness,
    grainScale: merged.grainScale ?? 4,
    clearcoat: merged.clearcoat ?? presetDef.clearcoat ?? 0,
    clearcoatRoughness: merged.clearcoatRoughness ?? presetDef.clearcoatRoughness ?? 0.1,
    anisotropy: merged.anisotropy ?? presetDef.anisotropy ?? 0,
    transmission: merged.transmission ?? presetDef.transmission ?? 0,
    ior: merged.ior ?? presetDef.ior ?? 1.5,
    thickness: merged.thickness ?? presetDef.thickness ?? 0,
    sheen: merged.sheen ?? presetDef.sheen ?? 0,
    sheenRoughness: merged.sheenRoughness ?? presetDef.sheenRoughness ?? 0.5,
    emissiveIntensity: merged.emissiveIntensity ?? presetDef.emissiveIntensity ?? 0,
  }
}

export interface MaterialSlotManager {
  get: (slotId: string) => THREE.MeshPhysicalMaterial
  applyOverrides: (overrides: Record<string, MaterialSlotOverride>) => void
  dispose: () => void
}

/**
 * Manages live `MeshPhysicalMaterial` instances per `MaterialSlotSpec` in a dedicated scope
 * so UI material/texture edits mutate materials in-place without rebuilding scene geometry.
 */
export function createMaterialSlotManager(slots: MaterialSlotSpec[]): MaterialSlotManager {
  const matMap = new Map<string, THREE.MeshPhysicalMaterial>()
  const specMap = new Map<string, MaterialSlotSpec>()
  let textureTracker = createResourceTracker()

  for (const s of slots) {
    specMap.set(s.id, s)
    const m = new THREE.MeshPhysicalMaterial({ name: s.id })
    m.userData.materialSlotId = s.id
    matMap.set(s.id, m)
  }

  const configureAll = (overrides: Record<string, MaterialSlotOverride>) => {
    const prevTracker = textureTracker
    textureTracker = createResourceTracker()

    for (const [id, spec] of specMap.entries()) {
      const mat = matMap.get(id)!
      const eff = resolveEffectiveSlot(spec, overrides[id])
      const presetDef = MATERIAL_PRESET_DEFAULTS[eff.preset]
      const grain = buildGrainBundle(
        textureTracker,
        presetDef.grainKind,
        eff.color,
        Math.max(1, eff.grainScale)
      )

      mat.color.set(grain?.albedoMod ? '#ffffff' : eff.color)
      mat.map = grain?.albedoMod ?? null
      // CRITICAL: Assign identical ORM Texture object to both metalnessMap & roughnessMap (GLTFExporter.js:946)
      mat.metalnessMap = grain?.orm ?? null
      mat.roughnessMap = grain?.orm ?? null
      mat.aoMap = grain?.orm ?? null
      mat.aoMapIntensity = grain ? 0.45 : 0
      mat.bumpMap = grain?.bump ?? null
      mat.bumpScale = presetDef.bumpScale ?? 0.001

      mat.metalness = eff.metalness
      mat.roughness = eff.roughness
      mat.clearcoat = eff.clearcoat ?? 0
      mat.clearcoatRoughness = eff.clearcoatRoughness ?? 0.1
      mat.anisotropy = eff.anisotropy ?? 0
      mat.anisotropyRotation = eff.anisotropyRotation ?? 0
      mat.iridescence = presetDef.iridescence ?? 0
      mat.iridescenceIOR = 1.5
      mat.transmission = eff.transmission ?? 0
      mat.ior = eff.ior ?? 1.5
      mat.thickness = eff.thickness ?? 0
      mat.sheen = eff.sheen ?? 0
      mat.sheenRoughness = eff.sheenRoughness ?? 0.5
      mat.sheenColor.set(eff.sheenColor ?? eff.color)

      const opacity = eff.opacity ?? 1
      mat.opacity = opacity
      mat.transparent = opacity < 0.999
      mat.side = eff.doubleSided ? THREE.DoubleSide : THREE.FrontSide

      const isEmissivePreset = eff.preset === 'emissive-display' || eff.preset === 'emissive-led'
      if (eff.emissive || isEmissivePreset) {
        mat.emissive.set(eff.emissive ?? eff.color)
        mat.emissiveIntensity = eff.emissiveIntensity ?? 1.2
      } else {
        mat.emissive.set('#000000')
        mat.emissiveIntensity = 1.0
      }

      mat.needsUpdate = true
    }

    prevTracker.dispose()
  }

  configureAll({})

  return {
    get: slotId => {
      let m = matMap.get(slotId)
      if (!m) {
        m = new THREE.MeshPhysicalMaterial({ color: '#94a3b8', metalness: 0.2, roughness: 0.5 })
        m.name = slotId
        matMap.set(slotId, m)
      }
      return m
    },
    applyOverrides: overrides => {
      configureAll(overrides)
    },
    dispose: () => {
      textureTracker.dispose()
      matMap.forEach(m => m.dispose())
      matMap.clear()
    },
  }
}
