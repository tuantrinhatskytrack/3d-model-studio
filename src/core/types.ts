import type * as THREE from 'three'

export type MaterialPresetId =
  | 'brushed-silver'
  | 'anodized-aluminum'
  | 'chrome'
  | 'brass'
  | 'cast-iron'
  | 'raw-steel'
  | 'carbon-fiber'
  | 'matte-polymer'
  | 'gloss-polymer'
  | 'tpu-rubber'
  | 'coated-glass'
  | 'clear-glass'
  | 'ceramic'
  | 'natural-wood'
  | 'woven-fabric'
  | 'leather'
  | 'emissive-display'
  | 'emissive-led'

export interface MaterialSlotSpec {
  id: string
  label: string
  preset: MaterialPresetId
  color: string
  metalness?: number
  roughness?: number
  grainScale?: number
  // Extended glTF 2.0 PBR channels (glass, fabric, brushed metal, thin shells)
  transmission?: number
  ior?: number
  thickness?: number
  opacity?: number
  clearcoat?: number
  clearcoatRoughness?: number
  anisotropy?: number
  anisotropyRotation?: number
  sheen?: number
  sheenRoughness?: number
  sheenColor?: string
  emissive?: string
  emissiveIntensity?: number
  doubleSided?: boolean
}

export type MaterialSlotOverride = Partial<Omit<MaterialSlotSpec, 'id' | 'label'>>

export type ObjectParamSpec =
  | {
      id: string
      label: string
      type: 'slider'
      min: number
      max: number
      step: number
      defaultValue: number
      unit?: string
    }
  | {
      id: string
      label: string
      type: 'toggle'
      defaultValue: boolean
    }
  | {
      id: string
      label: string
      type: 'select'
      defaultValue: string
      options: Array<{ value: string; label: string }>
    }

export type TechnicalRole =
  | 'solid' // Opaque HLR occluder + crease edges + smooth-normal BackSide silhouette hull
  | 'transparent-shell' // Crease + silhouette edges ONLY in Outline/Blueprint so interiors remain visible
  | 'wireframe-detail' // Crease edges ONLY (no BackSide hull inflation; for fine ticks/knurls/filaments)
  | 'exclude' // Hidden in Technical Outline / Blueprint modes

export type StudioRenderMode = 'pbr' | 'outline' | 'blueprint'
export type CameraProjectionMode = 'perspective' | 'orthographic'
export type CameraPreset = 'iso' | 'top' | 'front' | 'side'

export interface ResourceTracker {
  g: <T extends THREE.BufferGeometry>(geom: T) => T
  m: <T extends THREE.Material>(mat: T) => T
  t: <T extends THREE.Texture>(tex: T) => T
  dispose: () => void
}

export interface BuildContext {
  params: Readonly<Record<string, number | boolean | string>>
  tracker: ResourceTracker
  /** Returns managed live PBR material for `slotId` (enables multi-material parts & zero-rebuild edits) */
  mat: (slotId: string) => THREE.Material
  /** Deterministic seeded PRNG [0, 1) */
  prng: (seed?: number) => () => number
}

export interface PartSpec {
  id: string
  label: string
  object3D: THREE.Object3D
  /** Optional fallback slot if meshes inside `object3D` did not bind via `ctx.mat(slotId)` */
  materialSlot?: string
  /** Offset in meters at 100% explode; applied in `explodeSpace` (default `'local'` = parent pivot space) */
  explodeOffset?: [number, number, number]
  explodeSpace?: 'local' | 'world'
  /** Part-local anchor points [x, y, z] in meters for coaxial dashed assembly guides (supports multiple screws/pins) */
  guideAnchors?: Array<[number, number, number]>
  /** Part-local 3D point [x, y, z] in meters for 2D Blueprint leader callout; omit to suppress callout for minor hardware */
  calloutAnchor?: [number, number, number]
  edgeThresholdDeg?: number
  /** Emit only interior 2-face dihedral creases (skip open boundary & non-manifold edges); ideal for CAD-exploded imported GLBs */
  manifoldCreasesOnly?: boolean
  allowOutlineHull?: boolean
  technicalRole?: TechnicalRole
}

export interface ObjectBuildResult {
  root: THREE.Group
  parts: PartSpec[]
  /** Default `'auto-y0'`: snaps assembled (`explode = 0`) solid bounds `min.y` to `0` before applying explode offsets */
  groundingMode?: 'auto-y0' | 'manual'
}

export interface ObjectDefinition {
  id: string
  name: string
  category: string
  /** Nominal assembled [width, height, depth] in millimeters for HUD / UI display (scene geometry uses meters!) */
  defaultDimensionsMm: [number, number, number]
  defaultView?: {
    azimuthDeg?: number
    elevationDeg?: number
    blueprintCode?: string
  }
  materialSlots: MaterialSlotSpec[]
  params?: ObjectParamSpec[]
  build: (ctx: BuildContext) => ObjectBuildResult
  /** Optional async loader builder for pre-exported GLB assets */
  buildAsync?: (ctx: BuildContext) => Promise<ObjectBuildResult>
}

export interface ProjectedCallout {
  id: string
  label: string
  side: 'left' | 'right'
  anchorX: number
  anchorY: number
  elbowX: number
  elbowY: number
  shelfX: number
  labelY: number
}

export interface ExportGlbOptions {
  bakeEdgeLines?: boolean
  exportExplodedPose?: boolean
  preserveGpuInstancing?: boolean
}

export type ExportFormat = 'glb' | 'blender' | 'svg' | 'png'

export interface CameraAngles {
  horizontalDeg: number
  verticalDeg: number
}

export interface ExportRequest extends ExportGlbOptions {
  format: ExportFormat
}
