import * as THREE from 'three'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { createResourceTracker, type MaterialSlotManager } from './materials.ts'
import type {
  ObjectBuildResult,
  PartSpec,
  ProjectedCallout,
  ResourceTracker,
  StudioRenderMode,
  TechnicalRole,
} from './types.ts'

export function markStudioHelper<T extends THREE.Object3D>(obj: T): T {
  obj.userData.__studioHelper = true
  return obj
}

/**
 * Maps UI `Creases` slider (`1..100%`) to `EdgesGeometry` crease threshold in degrees (`0%` = Off).
 * Stays cleanly above smooth `radialSegments >= 28` cylinder tessellation (`12.86°`):
 * `1%` -> `44°` (major corners), `50%` -> `22°` (balanced CAD), `100%` -> `14°` (fine chamfers & bevels).
 */
export function computeCreaseThresholdDeg(creasesPercent: number, partBaseDeg = 24): number {
  if (partBaseDeg >= 180) return 180
  if (creasesPercent <= 0) return 90
  const t = THREE.MathUtils.clamp(creasesPercent, 0, 100) / 100
  const globalDeg =
    t <= 0.5
      ? THREE.MathUtils.lerp(44, 22, t / 0.5)
      : THREE.MathUtils.lerp(22, 14, (t - 0.5) / 0.5)
  return partBaseDeg < 24 ? Math.min(globalDeg, Math.max(12, (partBaseDeg / 24) * globalDeg)) : globalDeg
}

export const computeEdgeThresholdDeg = computeCreaseThresholdDeg

/** Fine inner CAD stroke width (`px`) for interior `Creases`. */
export function computeCreaseStrokeWidthPx(creasesPercent: number): number {
  const ct = THREE.MathUtils.clamp(creasesPercent, 0, 100) / 100
  return THREE.MathUtils.lerp(0.95, 1.15, ct)
}

/** Heavier outer CAD stroke width (`px`) for screen-space & SVG silhouettes/contours (`Edge detail`). */
export function computeContourStrokeWidthPx(edgeDetailPercent: number): number {
  const dt = THREE.MathUtils.clamp(edgeDetailPercent, 0, 100) / 100
  return THREE.MathUtils.lerp(1.35, 1.85, dt)
}

export function isStudioHelper(obj: THREE.Object3D): boolean {
  return obj.userData?.__studioHelper === true
}

/**
 * Traverses meshes strictly owned by `partRoot`, skipping any `__studioHelper` nodes
 * and stopping recursion whenever descending into another registered child `PartSpec` root.
 */
export function traverseOwnMeshes(
  partRoot: THREE.Object3D,
  registeredPartRoots: ReadonlySet<THREE.Object3D>,
  callback: (mesh: THREE.Mesh) => void
): void {
  const visit = (node: THREE.Object3D) => {
    if (isStudioHelper(node)) return
    if (node !== partRoot && registeredPartRoots.has(node)) return
    if ((node as THREE.Mesh).isMesh) {
      callback(node as THREE.Mesh)
    }
    for (let i = 0; i < node.children.length; i++) {
      visit(node.children[i])
    }
  }
  visit(partRoot)
}

function buildWeldedSmoothNormalGeometry(
  sourceGeom: THREE.BufferGeometry,
  tracker: ResourceTracker
): THREE.BufferGeometry {
  const posAttr = sourceGeom.getAttribute('position')
  const hullGeom = sourceGeom.clone()
  if (!posAttr || posAttr.count === 0) {
    return tracker.g(hullGeom)
  }

  const posOnly = new THREE.BufferGeometry()
  posOnly.setAttribute('position', posAttr.clone())
  if (sourceGeom.index) {
    posOnly.setIndex(sourceGeom.index.clone())
  }

  const welded = mergeVertices(posOnly, 1e-4)
  posOnly.dispose()
  welded.computeVertexNormals()

  const weldedPos = welded.getAttribute('position')
  const weldedNrm = welded.getAttribute('normal')
  const normalLookup = new Map<string, [number, number, number]>()
  const quantizeKey = (x: number, y: number, z: number) =>
    `${Math.round(x * 10000)},${Math.round(y * 10000)},${Math.round(z * 10000)}`

  for (let i = 0; i < weldedPos.count; i++) {
    normalLookup.set(quantizeKey(weldedPos.getX(i), weldedPos.getY(i), weldedPos.getZ(i)), [
      weldedNrm.getX(i),
      weldedNrm.getY(i),
      weldedNrm.getZ(i),
    ])
  }
  welded.dispose()

  const origNrm = sourceGeom.getAttribute('normal')
  const smoothArr = new Float32Array(posAttr.count * 3)
  for (let i = 0; i < posAttr.count; i++) {
    const key = quantizeKey(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i))
    const found = normalLookup.get(key)
    if (found) {
      smoothArr[i * 3] = found[0]
      smoothArr[i * 3 + 1] = found[1]
      smoothArr[i * 3 + 2] = found[2]
    } else if (origNrm) {
      smoothArr[i * 3] = origNrm.getX(i)
      smoothArr[i * 3 + 1] = origNrm.getY(i)
      smoothArr[i * 3 + 2] = origNrm.getZ(i)
    } else {
      smoothArr[i * 3 + 1] = 1
    }
  }

  hullGeom.setAttribute('aSmoothNormal', new THREE.Float32BufferAttribute(smoothArr, 3))
  return tracker.g(hullGeom)
}

function createSilhouetteHullShader(tracker: ResourceTracker): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    name: 'studio-silhouette-hull',
    side: THREE.BackSide,
    depthTest: true,
    depthWrite: true,
    toneMapped: false,
    uniforms: {
      uColor: { value: new THREE.Color('#111827') },
      uStrokePx: { value: 2.1 },
      uResolution: { value: new THREE.Vector2(1280, 800) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aSmoothNormal;
      uniform float uStrokePx;
      uniform vec2 uResolution;

      void main() {
        vec4 localPos = vec4(position, 1.0);
        vec3 nrm = aSmoothNormal;
        #ifdef USE_INSTANCING
          localPos = instanceMatrix * localPos;
          nrm = mat3(instanceMatrix) * nrm;
        #endif
        vec4 mvPos = modelViewMatrix * localPos;
        vec4 clipPos = projectionMatrix * mvPos;

        vec3 viewNrm = normalize(normalMatrix * nrm);
        vec4 clipNrm = projectionMatrix * vec4(viewNrm, 0.0);
        vec2 dir = length(clipNrm.xy) > 1e-5 ? normalize(clipNrm.xy) : vec2(0.0);

        clipPos.xy += dir * (uStrokePx * 2.0 / max(uResolution, vec2(1.0))) * clipPos.w;
        clipPos.z += 0.00025 * clipPos.w;
        gl_Position = clipPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
      }
    `,
  })
  return tracker.m(mat)
}

function createOutlineCelMaterial(tracker: ResourceTracker): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    name: 'studio-outline-cel',
    polygonOffset: true,
    polygonOffsetFactor: 2.5,
    polygonOffsetUnits: 5.0,
    depthTest: true,
    depthWrite: true,
    toneMapped: false,
    uniforms: {
      uLitColor: { value: new THREE.Color('#f8fafc') },
      uMidColor: { value: new THREE.Color('#e2e8f0') },
      uShadeColor: { value: new THREE.Color('#cbd5e1') },
      uLightDir: { value: new THREE.Vector3(0.55, 0.78, 0.42).normalize() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldNormal;
      void main() {
        vec4 localPos = vec4(position, 1.0);
        vec3 nrm = normal;
        #ifdef USE_INSTANCING
          localPos = instanceMatrix * localPos;
          nrm = mat3(instanceMatrix) * nrm;
        #endif
        vWorldNormal = normalize(mat3(modelMatrix) * nrm);
        gl_Position = projectionMatrix * modelViewMatrix * localPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uLitColor;
      uniform vec3 uMidColor;
      uniform vec3 uShadeColor;
      uniform vec3 uLightDir;
      varying vec3 vWorldNormal;

      void main() {
        float ndl = dot(normalize(vWorldNormal), uLightDir);
        vec3 col = ndl > 0.32 ? uLitColor : (ndl > -0.12 ? uMidColor : uShadeColor);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  })
  return tracker.m(mat)
}

interface ManifoldEdgeCache {
  /** Packed [ax,ay,az,bx,by,bz] for every interior 2-face edge with dihedral angle >= 10° */
  coords: Float32Array
  /** Dihedral angle in degrees (using abs(dot) to ignore flipped-winding coplanar duplicates) */
  angles: Float32Array
}

interface ManifoldEdgeEntry {
  ax: number
  ay: number
  az: number
  bx: number
  by: number
  bz: number
  t0: number
  t1: number
  count: number
}

const manifoldEdgeCache = new WeakMap<THREE.BufferGeometry, ManifoldEdgeCache>()
const RAD_TO_DEG = 180 / Math.PI

function getOrBuildManifoldEdgeCache(
  geometry: THREE.BufferGeometry,
  quantScale = 10000
): ManifoldEdgeCache {
  const existing = manifoldEdgeCache.get(geometry)
  if (existing) return existing

  const pos = geometry.getAttribute('position')
  if (!pos || pos.count < 3) {
    const empty: ManifoldEdgeCache = { coords: new Float32Array(0), angles: new Float32Array(0) }
    manifoldEdgeCache.set(geometry, empty)
    return empty
  }

  const idx = geometry.getIndex()
  const triCount = Math.floor((idx ? idx.count : pos.count) / 3)
  const triNormals = new Float32Array(triCount * 3)
  const triValid = new Uint8Array(triCount)
  const edgeMap = new Map<string, ManifoldEdgeEntry>()

  const getVertKey = (vi: number) =>
    `${Math.round(pos.getX(vi) * quantScale)},${Math.round(pos.getY(vi) * quantScale)},${Math.round(pos.getZ(vi) * quantScale)}`

  for (let t = 0; t < triCount; t++) {
    const i0 = idx ? idx.getX(t * 3) : t * 3
    const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1
    const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2

    const x0 = pos.getX(i0), y0 = pos.getY(i0), z0 = pos.getZ(i0)
    const x1 = pos.getX(i1), y1 = pos.getY(i1), z1 = pos.getZ(i1)
    const x2 = pos.getX(i2), y2 = pos.getY(i2), z2 = pos.getZ(i2)

    const e1x = x1 - x0, e1y = y1 - y0, e1z = z1 - z0
    const e2x = x2 - x0, e2y = y2 - y0, e2z = z2 - z0
    const nx = e1y * e2z - e1z * e2y
    const ny = e1z * e2x - e1x * e2z
    const nz = e1x * e2y - e1y * e2x
    const lenSq = nx * nx + ny * ny + nz * nz
    if (lenSq < 1e-12) continue

    const invLen = 1 / Math.sqrt(lenSq)
    triNormals[t * 3] = nx * invLen
    triNormals[t * 3 + 1] = ny * invLen
    triNormals[t * 3 + 2] = nz * invLen
    triValid[t] = 1

    const k0 = getVertKey(i0)
    const k1 = getVertKey(i1)
    const k2 = getVertKey(i2)

    const pairs: Array<[string, string, number, number, number, number, number, number]> = [
      [k0, k1, x0, y0, z0, x1, y1, z1],
      [k1, k2, x1, y1, z1, x2, y2, z2],
      [k2, k0, x2, y2, z2, x0, y0, z0],
    ]
    for (let p = 0; p < 3; p++) {
      const [ka, kb, ax, ay, az, bx, by, bz] = pairs[p]
      if (ka === kb) continue
      const ek = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`
      const rec = edgeMap.get(ek)
      if (!rec) {
        edgeMap.set(ek, { ax, ay, az, bx, by, bz, t0: t, t1: -1, count: 1 })
      } else if (rec.count === 1) {
        rec.t1 = t
        rec.count = 2
      } else {
        rec.count = 3
      }
    }
  }

  const keptCoords: number[] = []
  const keptAngles: number[] = []
  for (const rec of edgeMap.values()) {
    if (rec.count !== 2) continue
    if (!triValid[rec.t0] || !triValid[rec.t1]) continue
    const o0 = rec.t0 * 3
    const o1 = rec.t1 * 3
    const dot =
      triNormals[o0] * triNormals[o1] +
      triNormals[o0 + 1] * triNormals[o1 + 1] +
      triNormals[o0 + 2] * triNormals[o1 + 2]
    const absDot = Math.min(1, Math.abs(dot))
    const angleDeg = Math.acos(absDot) * RAD_TO_DEG
    if (angleDeg < 10) continue
    keptCoords.push(rec.ax, rec.ay, rec.az, rec.bx, rec.by, rec.bz)
    keptAngles.push(angleDeg)
  }

  const built: ManifoldEdgeCache = {
    coords: new Float32Array(keptCoords),
    angles: new Float32Array(keptAngles),
  }
  manifoldEdgeCache.set(geometry, built)
  return built
}

/**
 * Extracts only interior 2-face dihedral creases >= `thresholdDeg` (ignoring open boundary
 * and non-manifold seam edges emitted unconditionally by `THREE.EdgesGeometry`).
 */
export function extractManifoldCreaseArray(
  geometry: THREE.BufferGeometry,
  thresholdDeg: number,
  quantScale = 10000
): Float32Array | null {
  if (thresholdDeg >= 180) return null
  const cache = getOrBuildManifoldEdgeCache(geometry, quantScale)
  const { coords, angles } = cache
  let matchCount = 0
  for (let i = 0; i < angles.length; i++) {
    if (angles[i] >= thresholdDeg) matchCount++
  }
  if (matchCount === 0) return null
  const out = new Float32Array(matchCount * 6)
  let dst = 0
  for (let i = 0; i < angles.length; i++) {
    if (angles[i] >= thresholdDeg) {
      const src = i * 6
      out[dst++] = coords[src]
      out[dst++] = coords[src + 1]
      out[dst++] = coords[src + 2]
      out[dst++] = coords[src + 3]
      out[dst++] = coords[src + 4]
      out[dst++] = coords[src + 5]
    }
  }
  return out
}

function extractEdgePositions(
  mesh: THREE.Mesh,
  thresholdDeg: number,
  manifoldOnly = false
): Float32Array | null {
  if (thresholdDeg >= 180) return null
  let baseArray: Float32Array | null = null
  let edges: THREE.EdgesGeometry | null = null

  if (manifoldOnly) {
    baseArray = extractManifoldCreaseArray(mesh.geometry, thresholdDeg)
    if (!baseArray || baseArray.length < 6) return null
  } else {
    edges = new THREE.EdgesGeometry(mesh.geometry, thresholdDeg)
    const posAttr = edges.getAttribute('position')
    if (!posAttr || posAttr.count === 0) {
      edges.dispose()
      return null
    }
    baseArray = posAttr.array as Float32Array
  }

  const instanced = mesh as unknown as THREE.InstancedMesh
  if (instanced.isInstancedMesh) {
    const count = Math.min(instanced.count, 256)
    const vertCount = baseArray.length / 3
    const out = new Float32Array(baseArray.length * count)
    const mat4 = new THREE.Matrix4()
    const v = new THREE.Vector3()
    let dst = 0
    for (let c = 0; c < count; c++) {
      instanced.getMatrixAt(c, mat4)
      for (let i = 0; i < vertCount; i++) {
        v.set(baseArray[i * 3], baseArray[i * 3 + 1], baseArray[i * 3 + 2]).applyMatrix4(mat4)
        out[dst++] = v.x
        out[dst++] = v.y
        out[dst++] = v.z
      }
    }
    edges?.dispose()
    return out
  }

  if (manifoldOnly) {
    return baseArray
  }
  const copy = new Float32Array(baseArray.length)
  copy.set(baseArray)
  edges?.dispose()
  return copy
}

interface ManagedMeshRecord {
  mesh: THREE.Mesh
  partId: string
  role: TechnicalRole
  baseThresholdDeg: number
  manifoldCreasesOnly: boolean
  pbrMaterial: THREE.Material | THREE.Material[]
  edgeOverlay?: LineSegments2
  hullOverlay?: THREE.Mesh
  techTextureMat?: THREE.ShaderMaterial
  techTextureIsOverlay?: boolean
}

type OpaqueTextureBgKind = 'none' | 'light-bg' | 'dark-bg'

function classifyOpaqueTexture(tex: THREE.Texture): OpaqueTextureBgKind {
  try {
    const canvas = tex.image as HTMLCanvasElement | undefined
    if (!canvas?.width || !canvas.height || typeof canvas.getContext !== 'function') return 'none'
    const ctx = canvas.getContext('2d')
    if (!ctx) return 'none'

    let opaque = 0
    let light = 0
    let dark = 0
    for (let row = 0; row < 5; row++) {
      const y = Math.floor(((row + 0.5) * canvas.height) / 5)
      for (let col = 0; col < 5; col++) {
        const x = Math.floor(((col + 0.5) * canvas.width) / 5)
        const [r, g, b, a] = ctx.getImageData(x, y, 1, 1).data
        if (a >= 245) opaque++
        const luma = 0.299 * r + 0.587 * g + 0.114 * b
        if (luma >= 160) light++
        if (luma <= 95) dark++
      }
    }
    if (opaque !== 25) return 'none'
    if (light >= 15) return 'light-bg'
    if (dark >= 15) return 'dark-bg'
    return 'none'
  } catch {
    // Canvas pixel reads can fail for cross-origin textures.
    return 'none'
  }
}

function createTechnicalTextureMaterial(
  srcMat: THREE.MeshStandardMaterial,
  tex: THREE.Texture,
  isOverlay: boolean,
  invertDarkBg: boolean,
  tracker: ResourceTracker
): THREE.ShaderMaterial {
  tex.updateMatrix()
  const matName = (srcMat.name || '').toLowerCase()
  const isFlatDecal = matName.includes('decal') || matName.includes('plate')
  const isEmissiveScreen =
    invertDarkBg ||
    matName.includes('screen') ||
    matName.includes('display') ||
    matName.includes('chip')
  const mat = new THREE.ShaderMaterial({
    name: isOverlay ? 'studio-tech-texture-overlay' : 'studio-tech-texture-duotone',
    transparent: isOverlay,
    depthTest: true,
    depthWrite: !isOverlay,
    side: isFlatDecal ? srcMat.side : THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: isOverlay ? -1.5 : 2.5,
    polygonOffsetUnits: isOverlay ? -2.0 : 5.0,
    toneMapped: false,
    uniforms: {
      uMap: { value: tex },
      uUvTransform: { value: tex.matrix.clone() },
      uInkColor: { value: new THREE.Color('#111827') },
      uPaperColor: { value: new THREE.Color('#f8fafc') },
      uIsOverlay: { value: isOverlay ? 1.0 : 0.0 },
      uBgVisible: { value: 1.0 },
      uBgOpacity: { value: 1.0 },
      uInvertLuma: { value: isEmissiveScreen ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      uniform mat3 uUvTransform;
      varying vec2 vUv;
      void main() {
        vUv = (uUvTransform * vec3(uv, 1.0)).xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uInkColor;
      uniform vec3 uPaperColor;
      uniform float uIsOverlay;
      uniform float uBgVisible;
      uniform float uBgOpacity;
      uniform float uInvertLuma;
      varying vec2 vUv;

      void main() {
        vec4 texel = texture2D(uMap, vUv);
        float luma = dot(texel.rgb, vec3(0.299, 0.587, 0.114));
        if (uIsOverlay > 0.5) {
          float inkAlpha = texel.a * 0.94;
          if (inkAlpha < 0.03) discard;
          gl_FragColor = vec4(uInkColor, inkAlpha);
        } else {
          float t = smoothstep(0.18, 0.68, luma);
          if (uInvertLuma > 0.5) {
            t = 1.0 - t;
          }
          float inkStrength = 1.0 - t;
          float bgAlpha = uBgVisible > 0.5 ? uBgOpacity : 0.0;
          float finalAlpha = max(inkStrength, bgAlpha);
          if (finalAlpha < 0.03) discard;
          vec3 col = mix(uPaperColor, uInkColor, inkStrength / max(finalAlpha, 1e-4));
          gl_FragColor = vec4(col, finalAlpha);
        }
      }
    `,
  })
  return tracker.m(mat)
}

interface GuideLineRecord {
  part: PartSpec
  localAnchor: THREE.Vector3
  assembledRootPos: THREE.Vector3
  line: THREE.Line
}

export interface StudioAssemblyController {
  readonly root: THREE.Group
  readonly parts: PartSpec[]
  readonly assembledBounds: THREE.Box3
  readonly boundRadius: number
  setRenderMode: (mode: StudioRenderMode) => void
  setEdgeDetail: (percent: number) => void
  getEdgeDetail: () => number
  setCreases: (percent: number) => void
  getCreases: () => number
  setTextureDetailsVisible: (visible: boolean) => void
  getTextureDetailsVisible: () => boolean
  setTextureBgVisible: (visible: boolean) => void
  getTextureBgVisible: () => boolean
  setTextureBgOpacity: (percent: number) => void
  getTextureBgOpacity: () => number
  setExplodeFactor: (factor01: number) => void
  setDashedGuidesVisible: (visible: boolean) => void
  setPartVisibility: (visibleMap: Record<string, boolean>) => void
  setViewportSize: (width: number, height: number) => void
  computeCallouts: (
    camera: THREE.Camera,
    viewportWidth: number,
    viewportHeight: number
  ) => ProjectedCallout[]
  getRestLocalPositions: () => ReadonlyMap<string, THREE.Vector3>
  getCanonicalMaterials: () => ReadonlyMap<THREE.Mesh, THREE.Material | THREE.Material[]>
  getPartRootSet: () => ReadonlySet<THREE.Object3D>
  isPartVisible: (partId: string) => boolean
  getTechModeExcludedMeshes: () => ReadonlySet<THREE.Mesh>
  withSolidDepthMask: (fn: () => void) => void
  dispose: () => void
}

/**
 * Wraps an `ObjectBuildResult` with:
 * - Pre-explode `y = 0` grounding
 * - Part-boundary-isolated material & visibility management
 * - HiDPI `LineSegments2` creases + welded smooth-normal `BackSide` silhouettes
 * - Dynamic coaxial `guideAnchors` (`LineDashedMaterial` + `computeLineDistances()`)
 * - 2D Left/Right rail 45°-elbow callout projection
 */
export function createStudioAssemblyController(
  buildResult: ObjectBuildResult,
  slotManager: MaterialSlotManager,
  objectTracker: ResourceTracker
): StudioAssemblyController {
  const overlayTracker = createResourceTracker()
  const { root, parts } = buildResult
  const partRootSet = new Set<THREE.Object3D>(parts.map(p => p.object3D))
  const restLocalPositions = new Map<string, THREE.Vector3>()
  const canonicalMaterials = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>()
  const managedMeshes: ManagedMeshRecord[] = []

  // Shared technical materials
  const celMat = createOutlineCelMaterial(overlayTracker)
  const blueprintHlrMat = overlayTracker.m(
    new THREE.MeshBasicMaterial({
      name: 'studio-blueprint-hlr',
      color: '#f8fafc',
      polygonOffset: true,
      polygonOffsetFactor: 2.5,
      polygonOffsetUnits: 5.0,
      depthTest: true,
      depthWrite: true,
      toneMapped: false,
    })
  )
  const transparentPassMat = overlayTracker.m(
    new THREE.MeshBasicMaterial({
      name: 'studio-transparent-shell-pass',
      colorWrite: false,
      depthWrite: false,
      transparent: true,
      opacity: 0,
      toneMapped: false,
    })
  )
  const creaseLineMat = overlayTracker.m(
    new LineMaterial({
      color: 0x111827,
      linewidth: 1.3,
      worldUnits: false,
      resolution: new THREE.Vector2(1280, 800),
      toneMapped: false,
    })
  )
  const hullMat = createSilhouetteHullShader(overlayTracker)

  // 1. Bind fallback materialSlots, tag partId for raycasting, and compute assembled Box3 at explode = 0
  for (const part of parts) {
    part.object3D.userData.partId = part.id
    part.object3D.userData.partLabel = part.label
    traverseOwnMeshes(part.object3D, partRootSet, mesh => {
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.userData.partId = part.id
      if (part.materialSlot) {
        const currentMat = mesh.material
        if (
          !Array.isArray(currentMat) &&
          currentMat &&
          !currentMat.userData?.materialSlotId &&
          !(currentMat as THREE.MeshStandardMaterial).map
        ) {
          mesh.material = slotManager.get(part.materialSlot)
        }
      }
      canonicalMaterials.set(mesh, mesh.material)
    })
  }

  root.updateMatrixWorld(true)

  const assembledBounds = new THREE.Box3()
  const tmpMeshBox = new THREE.Box3()
  for (const part of parts) {
    if (part.technicalRole === 'exclude') continue
    traverseOwnMeshes(part.object3D, partRootSet, mesh => {
      tmpMeshBox.setFromObject(mesh)
      if (!tmpMeshBox.isEmpty()) assembledBounds.union(tmpMeshBox)
    })
  }

  if ((buildResult.groundingMode ?? 'auto-y0') === 'auto-y0' && !assembledBounds.isEmpty()) {
    const yShift = -assembledBounds.min.y
    if (Math.abs(yShift) > 1e-6) {
      root.position.y += yShift
      root.updateMatrixWorld(true)
      assembledBounds.translate(new THREE.Vector3(0, yShift, 0))
    }
  }

  const sphere = new THREE.Sphere()
  assembledBounds.getBoundingSphere(sphere)
  const boundRadius = Math.max(0.05, sphere.radius || 0.25)

  // Record rest positions after grounding
  for (const part of parts) {
    restLocalPositions.set(part.id, part.object3D.position.clone())
  }

  let currentEdgeDetail = 50
  let currentCreases = 50

  // 2. Attach EdgesGeometry (LineSegments2) per mesh; screen-space Normal+Depth pass handles crisp silhouettes without blobbing small parts
  for (const part of parts) {
    const role: TechnicalRole = part.technicalRole ?? 'solid'
    const baseThresholdDeg = part.edgeThresholdDeg ?? 24
    const manifoldCreasesOnly = part.manifoldCreasesOnly === true
    const thresholdDeg = computeCreaseThresholdDeg(currentCreases, baseThresholdDeg)
    const wantHull = false

    traverseOwnMeshes(part.object3D, partRootSet, mesh => {
      let edgeOverlay: LineSegments2 | undefined
      let hullOverlay: THREE.Mesh | undefined

      if (role !== 'exclude') {
        const edgePositions = extractEdgePositions(mesh, thresholdDeg, manifoldCreasesOnly)
        const segGeom = new LineSegmentsGeometry()
        if (edgePositions && edgePositions.length >= 6) {
          segGeom.setPositions(edgePositions)
        } else {
          segGeom.setPositions(new Float32Array(6))
        }
        edgeOverlay = markStudioHelper(new LineSegments2(segGeom, creaseLineMat))
        edgeOverlay.renderOrder = 1
        edgeOverlay.visible = false
        edgeOverlay.frustumCulled = false
        if (!edgePositions || edgePositions.length < 6) {
          edgeOverlay.userData.__emptyEdges = true
        }
        mesh.add(edgeOverlay)

        if (wantHull) {
          const hullGeom = buildWeldedSmoothNormalGeometry(mesh.geometry, overlayTracker)
          const instanced = mesh as unknown as THREE.InstancedMesh
          if (instanced.isInstancedMesh) {
            const instHull = new THREE.InstancedMesh(hullGeom, hullMat, instanced.count)
            instHull.instanceMatrix.copy(instanced.instanceMatrix)
            hullOverlay = markStudioHelper(instHull)
          } else {
            hullOverlay = markStudioHelper(new THREE.Mesh(hullGeom, hullMat))
          }
          hullOverlay.renderOrder = 0
          hullOverlay.visible = false
          hullOverlay.castShadow = false
          hullOverlay.receiveShadow = false
          mesh.add(hullOverlay)
        }
      }

      managedMeshes.push({
        mesh,
        partId: part.id,
        role,
        baseThresholdDeg,
        manifoldCreasesOnly,
        pbrMaterial: canonicalMaterials.get(mesh)!,
        edgeOverlay,
        hullOverlay,
      })
    })
  }

  // 3. Build coaxial dashed assembly guides in root space
  const dashedGuidesGroup = markStudioHelper(new THREE.Group())
  dashedGuidesGroup.name = 'dashedGuides'
  root.add(dashedGuidesGroup)

  const dashMat = overlayTracker.m(
    new THREE.LineDashedMaterial({
      color: 0x475569,
      dashSize: boundRadius * 0.032,
      gapSize: boundRadius * 0.022,
      transparent: true,
      opacity: 0.78,
      depthTest: true,
      toneMapped: false,
    })
  )

  const guideRecords: GuideLineRecord[] = []
  for (const part of parts) {
    if (!part.explodeOffset) continue
    const anchors =
      part.guideAnchors && part.guideAnchors.length > 0
        ? part.guideAnchors
        : part.calloutAnchor
          ? [part.calloutAnchor]
          : undefined
    if (!anchors) continue

    for (const [ax, ay, az] of anchors) {
      const localAnchor = new THREE.Vector3(ax, ay, az)
      const worldStart = localAnchor.clone()
      part.object3D.localToWorld(worldStart)
      const assembledRootPos = root.worldToLocal(worldStart)

      const lineGeom = overlayTracker.g(new THREE.BufferGeometry())
      const pts = new Float32Array([
        assembledRootPos.x,
        assembledRootPos.y,
        assembledRootPos.z,
        assembledRootPos.x,
        assembledRootPos.y,
        assembledRootPos.z,
      ])
      lineGeom.setAttribute('position', new THREE.BufferAttribute(pts, 3))
      const line = markStudioHelper(new THREE.Line(lineGeom, dashMat))
      line.renderOrder = 2
      line.frustumCulled = false
      line.visible = false
      line.computeLineDistances()
      dashedGuidesGroup.add(line)

      guideRecords.push({ part, localAnchor, assembledRootPos, line })
    }
  }

  // Runtime state
  let currentMode: StudioRenderMode = 'pbr'
  let currentExplode = 0
  let guidesToggle = true
  let textureDetailsVisible = true
  let textureBgVisible = true
  let textureBgOpacityPercent = 100
  let partVisMap: Record<string, boolean> = {}
  parts.forEach(p => {
    partVisMap[p.id] = true
  })

  const refreshGuides = () => {
    root.updateMatrixWorld(true)
    const showAny = guidesToggle && currentExplode > 0.005
    const endWorld = new THREE.Vector3()

    for (const rec of guideRecords) {
      const partShown = partVisMap[rec.part.id] !== false
      if (!showAny || !partShown) {
        rec.line.visible = false
        continue
      }
      endWorld.copy(rec.localAnchor)
      rec.part.object3D.localToWorld(endWorld)
      const endRoot = root.worldToLocal(endWorld)
      const dist = rec.assembledRootPos.distanceTo(endRoot)
      if (dist < 1e-4) {
        rec.line.visible = false
        continue
      }

      const posAttr = rec.line.geometry.getAttribute('position') as THREE.BufferAttribute
      posAttr.setXYZ(0, rec.assembledRootPos.x, rec.assembledRootPos.y, rec.assembledRootPos.z)
      posAttr.setXYZ(1, endRoot.x, endRoot.y, endRoot.z)
      posAttr.needsUpdate = true
      rec.line.computeLineDistances()
      rec.line.visible = true
    }
  }

  const techExcludedMeshes = new Set<THREE.Mesh>()

  const applyModeMaterials = () => {
    techExcludedMeshes.clear()
    const creaseWidth = computeCreaseStrokeWidthPx(currentCreases)

    if (currentMode === 'outline') {
      creaseLineMat.color.set('#111827')
      creaseLineMat.linewidth = creaseWidth
      dashMat.color.set('#334155')
    } else if (currentMode === 'blueprint') {
      creaseLineMat.color.set('#2563eb')
      creaseLineMat.linewidth = creaseWidth
      dashMat.color.set('#3b82f6')
    } else {
      dashMat.color.set('#64748b')
    }

    for (const item of managedMeshes) {
      const partShown = partVisMap[item.partId] !== false
      if (!partShown) {
        item.mesh.visible = false
        if (item.edgeOverlay) item.edgeOverlay.visible = false
        if (item.hullOverlay) item.hullOverlay.visible = false
        continue
      }

      if (currentMode === 'pbr') {
        item.mesh.visible = true
        item.mesh.material = item.pbrMaterial
        item.mesh.renderOrder = 0
        if (item.edgeOverlay) item.edgeOverlay.visible = false
        if (item.hullOverlay) item.hullOverlay.visible = false
      } else {
        if (item.role === 'exclude') {
          item.mesh.visible = false
          techExcludedMeshes.add(item.mesh)
          if (item.edgeOverlay) item.edgeOverlay.visible = false
          if (item.hullOverlay) item.hullOverlay.visible = false
          continue
        }

        item.mesh.visible = true
        const srcMat = !Array.isArray(item.pbrMaterial)
          ? (item.pbrMaterial as THREE.MeshStandardMaterial)
          : undefined
        const srcTex = srcMat ? (srcMat.map ?? srcMat.emissiveMap ?? null) : null
        const useTechTex = textureDetailsVisible && srcMat !== undefined && srcTex !== null

        if (useTechTex && srcMat && srcTex) {
          let isOverlay = item.techTextureIsOverlay
          let invertDarkBg = false
          if (isOverlay === undefined || item.techTextureMat?.uniforms.uMap.value !== srcTex) {
            const matName = (srcMat.name || '').toLowerCase()
            const bgKind = classifyOpaqueTexture(srcTex)
            invertDarkBg = bgKind === 'dark-bg'
            const isOpaqueGraphic = matName.includes('helipad') || bgKind !== 'none'
            isOverlay =
              !isOpaqueGraphic &&
              (srcMat.transparent ||
                item.role === 'transparent-shell' ||
                item.role === 'wireframe-detail')
          }
          if (!item.techTextureMat || item.techTextureIsOverlay !== isOverlay) {
            item.techTextureMat = createTechnicalTextureMaterial(
              srcMat,
              srcTex,
              isOverlay,
              invertDarkBg,
              overlayTracker
            )
            item.techTextureIsOverlay = isOverlay
          } else {
            srcTex.updateMatrix()
            item.techTextureMat.uniforms.uMap.value = srcTex
            item.techTextureMat.uniforms.uUvTransform.value.copy(srcTex.matrix)
          }
          const isBp = currentMode === 'blueprint'
          const mat = item.techTextureMat
          mat.uniforms.uInkColor.value.set(isBp ? '#2563eb' : '#111827')
          mat.uniforms.uPaperColor.value.set(isBp ? '#f8fafc' : '#f1f5f9')
          mat.uniforms.uBgVisible.value = textureBgVisible ? 1.0 : 0.0
          mat.uniforms.uBgOpacity.value = THREE.MathUtils.clamp(textureBgOpacityPercent, 0, 100) / 100
          if (!isOverlay) {
            const wantTransparent = !textureBgVisible || textureBgOpacityPercent < 100
            if (mat.transparent !== wantTransparent) {
              mat.transparent = wantTransparent
              mat.depthWrite = !wantTransparent
              mat.needsUpdate = true
            }
          }
          item.mesh.material = mat
          item.mesh.renderOrder = mat.transparent ? 1 : 0
        } else {
          item.mesh.renderOrder = 0
          if (item.role === 'transparent-shell' || item.role === 'wireframe-detail') {
            item.mesh.material = transparentPassMat
          } else {
            item.mesh.material = currentMode === 'outline' ? celMat : blueprintHlrMat
          }
        }
        if (item.edgeOverlay) {
          item.edgeOverlay.visible = currentCreases > 0 && !item.edgeOverlay.userData.__emptyEdges
        }
        if (item.hullOverlay) item.hullOverlay.visible = true
      }
    }

    refreshGuides()
  }

  return {
    root,
    parts,
    assembledBounds,
    boundRadius,
    setRenderMode: mode => {
      currentMode = mode
      applyModeMaterials()
    },
    setEdgeDetail: percent => {
      currentEdgeDetail = THREE.MathUtils.clamp(Math.round(percent), 0, 100)
    },
    getEdgeDetail: () => currentEdgeDetail,
    setCreases: percent => {
      const clamped = THREE.MathUtils.clamp(Math.round(percent), 0, 100)
      if (clamped === currentCreases) return
      const prevCreases = currentCreases
      currentCreases = clamped
      if (currentCreases > 0) {
        for (const item of managedMeshes) {
          if (!item.edgeOverlay) continue
          const effDeg = computeCreaseThresholdDeg(currentCreases, item.baseThresholdDeg)
          const edgePositions = extractEdgePositions(item.mesh, effDeg, item.manifoldCreasesOnly)
          const prevGeom = item.edgeOverlay.geometry
          const nextGeom = new LineSegmentsGeometry()
          if (edgePositions && edgePositions.length >= 6) {
            nextGeom.setPositions(edgePositions)
            item.edgeOverlay.userData.__emptyEdges = false
          } else {
            nextGeom.setPositions(new Float32Array(6))
            item.edgeOverlay.userData.__emptyEdges = true
          }
          item.edgeOverlay.geometry = nextGeom
          prevGeom.dispose()
        }
      } else if (prevCreases > 0) {
        // Pure O(1) toggle when switching Creases to 0% (Off)
      }
      applyModeMaterials()
    },
    getCreases: () => currentCreases,
    setTextureDetailsVisible: visible => {
      const next = Boolean(visible)
      if (next === textureDetailsVisible) return
      textureDetailsVisible = next
      if (currentMode !== 'pbr') applyModeMaterials()
    },
    getTextureDetailsVisible: () => textureDetailsVisible,
    setTextureBgVisible: visible => {
      const next = Boolean(visible)
      if (next === textureBgVisible) return
      textureBgVisible = next
      if (currentMode !== 'pbr') applyModeMaterials()
    },
    getTextureBgVisible: () => textureBgVisible,
    setTextureBgOpacity: percent => {
      const next = THREE.MathUtils.clamp(percent, 0, 100)
      if (next === textureBgOpacityPercent) return
      textureBgOpacityPercent = next
      if (currentMode !== 'pbr') applyModeMaterials()
    },
    getTextureBgOpacity: () => textureBgOpacityPercent,
    setExplodeFactor: factor01 => {
      currentExplode = THREE.MathUtils.clamp(factor01, 0, 1)
      // Reset to rest positions first so world-space conversions stay deterministic
      for (const part of parts) {
        const rest = restLocalPositions.get(part.id)
        if (rest) part.object3D.position.copy(rest)
      }
      root.updateMatrixWorld(true)

      if (currentExplode > 0) {
        const offsetVec = new THREE.Vector3()
        const parentWorld = new THREE.Vector3()
        const parentTarget = new THREE.Vector3()

        for (const part of parts) {
          if (!part.explodeOffset) continue
          const rest = restLocalPositions.get(part.id)!
          offsetVec.set(
            part.explodeOffset[0] * currentExplode,
            part.explodeOffset[1] * currentExplode,
            part.explodeOffset[2] * currentExplode
          )

          if (part.explodeSpace === 'world' && part.object3D.parent) {
            part.object3D.getWorldPosition(parentWorld)
            parentTarget.copy(parentWorld).add(offsetVec)
            part.object3D.parent.worldToLocal(parentTarget)
            part.object3D.position.copy(parentTarget)
          } else {
            part.object3D.position.copy(rest).add(offsetVec)
          }
        }
      }

      refreshGuides()
    },
    setDashedGuidesVisible: visible => {
      guidesToggle = visible
      refreshGuides()
    },
    setPartVisibility: visibleMap => {
      partVisMap = { ...visibleMap }
      for (const part of parts) {
        if (visibleMap[part.id] === false) {
          part.object3D.visible = false
        } else {
          part.object3D.visible = true
        }
      }
      applyModeMaterials()
    },
    setViewportSize: (width, height) => {
      const w = Math.max(1, width)
      const h = Math.max(1, height)
      creaseLineMat.resolution.set(w, h)
      hullMat.uniforms.uResolution.value.set(w, h)
    },
    computeCallouts: (camera, viewportWidth, viewportHeight) => {
      if (viewportWidth < 80 || viewportHeight < 80) return []
      root.updateMatrixWorld(true)

      // Project model center for Left/Right rail split
      const centerWorld = new THREE.Vector3()
      assembledBounds.getCenter(centerWorld)
      const centerNdc = centerWorld.clone().project(camera)
      const centerScreenX = ((centerNdc.x + 1) * 0.5) * viewportWidth

      interface RawCandidate {
        id: string
        label: string
        anchorX: number
        anchorY: number
      }

      const raw: RawCandidate[] = []
      const anchorVec = new THREE.Vector3()

      for (const part of parts) {
        if (!part.calloutAnchor || partVisMap[part.id] === false || !part.object3D.visible) {
          continue
        }
        anchorVec.set(part.calloutAnchor[0], part.calloutAnchor[1], part.calloutAnchor[2])
        part.object3D.localToWorld(anchorVec)
        anchorVec.project(camera)

        // Frustum depth & margin culling
        if (anchorVec.z < -1 || anchorVec.z > 1) continue
        const sx = ((anchorVec.x + 1) * 0.5) * viewportWidth
        const sy = ((-anchorVec.y + 1) * 0.5) * viewportHeight
        if (sx < 12 || sx > viewportWidth - 12 || sy < 12 || sy > viewportHeight - 12) continue

        raw.push({
          id: part.id,
          label: part.label.toUpperCase(),
          anchorX: sx,
          anchorY: sy,
        })
      }

      if (raw.length === 0) return []

      const leftGroup = raw.filter(c => c.anchorX < centerScreenX).sort((a, b) => a.anchorY - b.anchorY)
      const rightGroup = raw.filter(c => c.anchorX >= centerScreenX).sort((a, b) => a.anchorY - b.anchorY)

      const relaxRail = (items: RawCandidate[], side: 'left' | 'right'): ProjectedCallout[] => {
        if (items.length === 0) return []
        const minGap = 26
        const topPad = 56
        const botPad = Math.max(topPad + 20, viewportHeight - 92)
        const ys = items.map(it => THREE.MathUtils.clamp(it.anchorY, topPad, botPad))

        // Forward sweep (push down)
        for (let i = 1; i < ys.length; i++) {
          if (ys[i] < ys[i - 1] + minGap) {
            ys[i] = ys[i - 1] + minGap
          }
        }
        // Backward sweep (pull up if overflowed bottom)
        if (ys[ys.length - 1] > botPad) {
          ys[ys.length - 1] = botPad
          for (let i = ys.length - 2; i >= 0; i--) {
            if (ys[i] > ys[i + 1] - minGap) {
              ys[i] = Math.max(topPad, ys[i + 1] - minGap)
            }
          }
        }

        const minAx = Math.min(...items.map(it => it.anchorX))
        const maxAx = Math.max(...items.map(it => it.anchorX))
        const leftLow = Math.min(viewportWidth * 0.24, 96)
        const leftHigh = Math.max(leftLow, viewportWidth * 0.34)
        const rightLow = Math.min(viewportWidth * 0.66, viewportWidth - 96)
        const rightHigh = Math.max(rightLow, viewportWidth - Math.min(96, viewportWidth * 0.24))
        const shelfX =
          side === 'left'
            ? THREE.MathUtils.clamp(minAx - 32, leftLow, leftHigh)
            : THREE.MathUtils.clamp(maxAx + 32, rightLow, rightHigh)

        return items.map((it, idx) => {
          const labelY = ys[idx]
          const dy = labelY - it.anchorY
          const sign = side === 'right' ? 1 : -1
          const maxDiag = Math.max(8, Math.abs(shelfX - it.anchorX) - 10)
          const diag = Math.min(Math.abs(dy), maxDiag)
          const elbowX = it.anchorX + sign * diag
          const elbowY = it.anchorY + Math.sign(dy) * diag

          return {
            id: it.id,
            label: it.label,
            side,
            anchorX: it.anchorX,
            anchorY: it.anchorY,
            elbowX,
            elbowY,
            shelfX,
            labelY,
          }
        })
      }

      return [...relaxRail(leftGroup, 'left'), ...relaxRail(rightGroup, 'right')]
    },
    getRestLocalPositions: () => restLocalPositions,
    getCanonicalMaterials: () => canonicalMaterials,
    getPartRootSet: () => partRootSet,
    isPartVisible: partId => partVisMap[partId] !== false,
    getTechModeExcludedMeshes: () => techExcludedMeshes,
    withSolidDepthMask: fn => {
      const temporarilyHidden: THREE.Object3D[] = []
      const visit = (node: THREE.Object3D) => {
        if (isStudioHelper(node)) {
          if (node.visible) {
            node.visible = false
            temporarilyHidden.push(node)
          }
          return
        }
        for (let i = 0; i < node.children.length; i++) visit(node.children[i])
      }
      visit(root)
      for (const item of managedMeshes) {
        if (item.role !== 'solid' && item.mesh.visible) {
          item.mesh.visible = false
          temporarilyHidden.push(item.mesh)
        }
      }
      try {
        fn()
      } finally {
        for (const obj of temporarilyHidden) obj.visible = true
      }
    },
    dispose: () => {
      for (const item of managedMeshes) {
        item.edgeOverlay?.geometry.dispose()
      }
      overlayTracker.dispose()
      objectTracker.dispose()
    },
  }
}
