import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  computeCreaseThresholdDeg,
  isStudioHelper,
  type StudioAssemblyController,
} from './technical-overlays.ts'
import type { ExportGlbOptions } from './types.ts'

function deinstanceMeshToMerged(instMesh: THREE.InstancedMesh): THREE.Mesh {
  const clones: THREE.BufferGeometry[] = []
  const mat4 = new THREE.Matrix4()
  for (let i = 0; i < instMesh.count; i++) {
    instMesh.getMatrixAt(i, mat4)
    const g = instMesh.geometry.clone()
    g.applyMatrix4(mat4)
    clones.push(g)
  }
  const merged = mergeGeometries(clones, false) ?? new THREE.BufferGeometry()
  clones.forEach(c => c.dispose())
  const out = new THREE.Mesh(merged, instMesh.material)
  out.name = instMesh.name
  out.position.copy(instMesh.position)
  out.quaternion.copy(instMesh.quaternion)
  out.scale.copy(instMesh.scale)
  return out
}

const TEXTURE_KEYS = [
  'map',
  'metalnessMap',
  'roughnessMap',
  'normalMap',
  'bumpMap',
  'aoMap',
  'emissiveMap',
  'clearcoatMap',
  'clearcoatRoughnessMap',
  'clearcoatNormalMap',
  'anisotropyMap',
  'sheenColorMap',
  'sheenRoughnessMap',
  'transmissionMap',
  'thicknessMap',
] as const

function stripNullImageMaps(mat: THREE.Material): THREE.Material {
  const m = mat as unknown as Record<string, unknown>
  let cloned: Record<string, unknown> | null = null
  for (const key of TEXTURE_KEYS) {
    const tex = m[key] as THREE.Texture | null | undefined
    if (tex && !tex.image) {
      if (!cloned) cloned = mat.clone() as unknown as Record<string, unknown>
      cloned[key] = null
    }
  }
  return (cloned as unknown as THREE.Material) ?? mat
}

/**
 * Builds a clean, canonical PBR glTF export hierarchy decoupled from active viewport
 * Technical Outline / Blueprint material overrides and helper overlays.
 */
export function buildCleanExportScene(
  controller: StudioAssemblyController,
  options: ExportGlbOptions = {}
): { exportRoot: THREE.Group; cleanup: () => void } {
  const tempGeoms: THREE.BufferGeometry[] = []
  const tempMats: THREE.Material[] = []

  const canonicalMats = controller.getCanonicalMaterials()
  const restPositions = controller.getRestLocalPositions()
  const techExcludedMeshes = controller.getTechModeExcludedMeshes()
  const partMapByObj = new Map(controller.parts.map(p => [p.object3D, p]))

  // Unlit material (`isMeshBasicMaterial === true`) triggers `KHR_materials_unlit` in GLTFExporter
  const creasesPercent = controller.getCreases()
  let bakedEdgeMat: THREE.MeshBasicMaterial | null = null
  if (options.bakeEdgeLines && creasesPercent > 0) {
    bakedEdgeMat = new THREE.MeshBasicMaterial({
      name: 'baked-cad-edges',
      color: '#1e293b',
    })
    tempMats.push(bakedEdgeMat)
  }

  const cloneCleanNode = (src: THREE.Object3D, activeThresholdDeg: number): THREE.Object3D | null => {
    if (isStudioHelper(src)) return null

    const ownedPart = partMapByObj.get(src)
    if (ownedPart && !controller.isPartVisible(ownedPart.id)) return null

    const hiddenOnlyByTechMode = (src as THREE.Mesh).isMesh && techExcludedMeshes.has(src as THREE.Mesh)
    if (!src.visible && !hiddenOnlyByTechMode) return null

    const threshold = ownedPart
      ? computeCreaseThresholdDeg(creasesPercent, ownedPart.edgeThresholdDeg ?? 24)
      : activeThresholdDeg

    let dst: THREE.Object3D
    if ((src as THREE.InstancedMesh).isInstancedMesh && !options.preserveGpuInstancing) {
      const mergedMesh = deinstanceMeshToMerged(src as THREE.InstancedMesh)
      tempGeoms.push(mergedMesh.geometry)
      const pbr = canonicalMats.get(src as THREE.Mesh) ?? mergedMesh.material
      mergedMesh.material = Array.isArray(pbr)
        ? pbr.map(stripNullImageMaps)
        : stripNullImageMaps(pbr)
      dst = mergedMesh
    } else if ((src as THREE.Mesh).isMesh) {
      const srcMesh = src as THREE.Mesh
      const pbr = canonicalMats.get(srcMesh) ?? srcMesh.material
      const safeMat = Array.isArray(pbr) ? pbr.map(stripNullImageMaps) : stripNullImageMaps(pbr)

      if ((src as THREE.InstancedMesh).isInstancedMesh) {
        const instSrc = src as THREE.InstancedMesh
        const instClone = new THREE.InstancedMesh(instSrc.geometry, safeMat, instSrc.count)
        instClone.instanceMatrix.copy(instSrc.instanceMatrix)
        dst = instClone
      } else {
        dst = new THREE.Mesh(srcMesh.geometry, safeMat)
      }
      dst.name = src.name
      dst.position.copy(src.position)
      dst.quaternion.copy(src.quaternion)
      dst.scale.copy(src.scale)
    } else {
      dst = new THREE.Group()
      dst.name = src.name
      dst.position.copy(src.position)
      dst.quaternion.copy(src.quaternion)
      dst.scale.copy(src.scale)
    }

    // Preserve user's active Exploded Assembly pose by default; reset only if explicitly false
    if (ownedPart && options.exportExplodedPose === false) {
      const rest = restPositions.get(ownedPart.id)
      if (rest) dst.position.copy(rest)
    }

    // Optional: bake 1px glTF `LINES` (`mode: 1`) with `KHR_materials_unlit`
    if (bakedEdgeMat && (dst as THREE.Mesh).isMesh && !(dst as THREE.InstancedMesh).isInstancedMesh) {
      const edgesGeom = new THREE.EdgesGeometry((dst as THREE.Mesh).geometry, threshold)
      if (edgesGeom.getAttribute('position')?.count > 0) {
        tempGeoms.push(edgesGeom)
        const lineSegs = new THREE.LineSegments(edgesGeom, bakedEdgeMat)
        lineSegs.name = `${dst.name || 'part'}_edges`
        dst.add(lineSegs)
      } else {
        edgesGeom.dispose()
      }
    }

    for (let i = 0; i < src.children.length; i++) {
      const childClone = cloneCleanNode(src.children[i], threshold)
      if (childClone) dst.add(childClone)
    }

    return dst
  }

  const exportRoot = new THREE.Group()
  exportRoot.name = controller.root.name || 'StudioObject'
  exportRoot.position.copy(controller.root.position)
  exportRoot.quaternion.copy(controller.root.quaternion)
  exportRoot.scale.copy(controller.root.scale)

  const rootCreaseThreshold = computeCreaseThresholdDeg(creasesPercent, 24)
  for (let i = 0; i < controller.root.children.length; i++) {
    const child = cloneCleanNode(controller.root.children[i], rootCreaseThreshold)
    if (child) exportRoot.add(child)
  }

  exportRoot.updateMatrixWorld(true)

  return {
    exportRoot,
    cleanup: () => {
      tempGeoms.forEach(g => g.dispose())
      tempMats.forEach(m => m.dispose())
    },
  }
}

export async function serializeAssemblyToGlbBuffer(
  controller: StudioAssemblyController,
  options: ExportGlbOptions = {}
): Promise<ArrayBuffer> {
  const { exportRoot, cleanup } = buildCleanExportScene(controller, options)
  try {
    const exporter = new GLTFExporter()
    const arrayBuffer = await exporter.parseAsync(exportRoot, {
      binary: true,
      onlyVisible: true,
    })
    return arrayBuffer as ArrayBuffer
  } finally {
    cleanup()
  }
}

export async function downloadAssemblyAsGlb(
  controller: StudioAssemblyController,
  filename: string,
  options: ExportGlbOptions = {}
): Promise<void> {
  const glbBuffer = await serializeAssemblyToGlbBuffer(controller, options)
  const blob = new Blob([glbBuffer], { type: 'model/gltf-binary' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename.endsWith('.glb') ? filename : `${filename}.glb`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
