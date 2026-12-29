import fs from 'node:fs'
import path from 'node:path'

type Json = Record<string, any>
type Vec3 = [number, number, number]
type Mat4 = number[]

const inputPath = path.resolve(process.argv[2] ?? 'public/skytrack-pipeline-frosted-ref.glb')
const componentInfo: Record<number, { bytes: number; read: (v: DataView, o: number) => number }> = {
  5120: { bytes: 1, read: (v, o) => v.getInt8(o) },
  5121: { bytes: 1, read: (v, o) => v.getUint8(o) },
  5122: { bytes: 2, read: (v, o) => v.getInt16(o, true) },
  5123: { bytes: 2, read: (v, o) => v.getUint16(o, true) },
  5125: { bytes: 4, read: (v, o) => v.getUint32(o, true) },
  5126: { bytes: 4, read: (v, o) => v.getFloat32(o, true) },
}
const typeSize: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 }

function identity(): Mat4 { return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }
function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16).fill(0)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    for (let k = 0; k < 4; k++) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]
  }
  return out
}
function localMatrix(node: Json): Mat4 {
  if (Array.isArray(node.matrix)) return node.matrix
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1]
  const [sx, sy, sz] = node.scale ?? [1, 1, 1]
  const [tx, ty, tz] = node.translation ?? [0, 0, 0]
  const x2 = x + x, y2 = y + y, z2 = z + z
  const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2
  const wx = w * x2, wy = w * y2, wz = w * z2
  return [
    (1 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx, 0,
    (xy - wz) * sy, (1 - (xx + zz)) * sy, (yz + wx) * sy, 0,
    (xz + wy) * sz, (yz - wx) * sz, (1 - (xx + yy)) * sz, 0,
    tx, ty, tz, 1,
  ]
}
function transform(m: Mat4, p: Vec3): Vec3 {
  return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]
}
function cross(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const u: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
}
function unit(v: Vec3): Vec3 { const n = Math.hypot(...v); return n ? [v[0] / n, v[1] / n, v[2] / n] : [0, 0, 0] }

try {
  const bytes = fs.readFileSync(inputPath)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 20 || view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2) throw new Error('Not a valid GLB 2.0 file.')
  const declaredLength = view.getUint32(8, true)
  if (declaredLength > bytes.length) throw new Error('GLB declared length exceeds file length.')
  let offset = 12
  let doc: Json | undefined
  let bin: Buffer | undefined
  while (offset + 8 <= declaredLength) {
    const length = view.getUint32(offset, true), kind = view.getUint32(offset + 4, true)
    const chunk = bytes.subarray(offset + 8, offset + 8 + length)
    if (kind === 0x4e4f534a) doc = JSON.parse(chunk.toString('utf8').trim())
    if (kind === 0x004e4942) bin = chunk
    offset += 8 + length
  }
  if (!doc || !bin) throw new Error('GLB is missing JSON or BIN chunk.')
  if (doc.extensionsUsed?.some((name: string) => name === 'EXT_meshopt_compression')) throw new Error('Meshopt-compressed buffer views are not supported by this audit.')

  const readAccessor = (index: number): number[][] => {
    const accessor = doc.accessors[index]
    const info = componentInfo[accessor.componentType]
    const count = typeSize[accessor.type]
    if (!info || !count || accessor.sparse) throw new Error(`Unsupported accessor ${index}.`)
    const out: number[][] = Array.from({ length: accessor.count }, () => new Array<number>(count).fill(0))
    if (accessor.bufferView === undefined) return out
    const bv = doc.bufferViews[accessor.bufferView]
    const stride = bv.byteStride ?? info.bytes * count
    const start = (bv.byteOffset ?? 0) + (accessor.byteOffset ?? 0)
    const dataView = new DataView(bin.buffer, bin.byteOffset, bin.byteLength)
    for (let i = 0; i < accessor.count; i++) for (let c = 0; c < count; c++) {
      let value = info.read(dataView, start + i * stride + c * info.bytes)
      if (accessor.normalized) {
        if (accessor.componentType === 5120) value = Math.max(value / 127, -1)
        else if (accessor.componentType === 5121) value /= 255
        else if (accessor.componentType === 5122) value = Math.max(value / 32767, -1)
        else if (accessor.componentType === 5123) value /= 65535
      }
      out[i][c] = value
    }
    return out
  }
  const materialName = (index: number | undefined) => index === undefined ? '(default)' : doc.materials?.[index]?.name ?? `material_${index}`
  const materialGroups = new Map<string, Json[]>()
  ;(doc.materials ?? []).forEach((m: Json, i: number) => {
    const name = m.name ?? `material_${i}`
    const variant = {
      alphaMode: m.alphaMode ?? 'OPAQUE',
      baseColorFactor: m.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1],
      metallicFactor: m.pbrMetallicRoughness?.metallicFactor ?? 1,
      roughnessFactor: m.pbrMetallicRoughness?.roughnessFactor ?? 1,
      KHR_materials_transmission: m.extensions?.KHR_materials_transmission ?? null,
      KHR_materials_clearcoat: m.extensions?.KHR_materials_clearcoat ?? null,
      KHR_materials_emissive_strength: m.extensions?.KHR_materials_emissive_strength ?? null,
    }
    const variants = materialGroups.get(name) ?? []
    if (!variants.some(v => JSON.stringify(v) === JSON.stringify(variant))) variants.push(variant)
    materialGroups.set(name, variants)
  })
  const materials = [...materialGroups].map(([name, variants]) => ({ name, variants }))

  const nodes: Json[] = doc.nodes ?? []
  const scene = doc.scenes?.[doc.scene ?? 0]
  const roots: number[] = scene?.nodes ?? nodes.map((_: Json, i: number) => i).filter((i: number) => !nodes.some((n: Json) => n.children?.includes(i)))
  let min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity]
  let totalTriangles = 0, meshInstances = 0
  const conduit = new Map<string, { upward: number; downward: number; other: number }>()
  const droneMeshes: Array<{ mesh: string; material: string; triangles: number }> = []
  const visit = (nodeIndex: number, parent: Mat4, parentNames: string[], inDrone: boolean, inheritedStream: boolean): void => {
    const node = nodes[nodeIndex]
    const world = multiply(parent, localMatrix(node))
    const name = String(node.name ?? '')
    const stream = inheritedStream || /^stream_/i.test(name)
    const drone = inDrone || /drone_mini_pro/i.test(name)
    const names = [...parentNames, name]
    if (node.mesh !== undefined) {
      meshInstances++
      const mesh = doc.meshes[node.mesh]
      const meshLabel = name || mesh.name || `mesh_${node.mesh}`
      const streamParent = [...parentNames].reverse().find(n => /^stream_/i.test(n))
      const meshName = streamParent && !/^stream_/i.test(meshLabel) ? `${streamParent}/${meshLabel}` : meshLabel
      for (const primitive of mesh.primitives ?? []) {
        if (primitive.mode !== undefined && primitive.mode !== 4) continue
        const positions = readAccessor(primitive.attributes.POSITION).map(p => transform(world, p as Vec3))
        const rawIndices = primitive.indices === undefined ? positions.map((_: Vec3, i: number) => i) : readAccessor(primitive.indices).map(a => a[0])
        const triangles = Math.floor(rawIndices.length / 3)
        totalTriangles += triangles
        const matName = materialName(primitive.material)
        if (drone || /^(body_|prop)/i.test(meshName)) droneMeshes.push({ mesh: meshName, material: matName, triangles })
        const isConduit = stream || names.some(n => /^stream_/i.test(n))
        if (isConduit) {
          const stat = conduit.get(meshName) ?? { upward: 0, downward: 0, other: 0 }
          for (let t = 0; t < triangles; t++) {
            const a = positions[rawIndices[t * 3]], b = positions[rawIndices[t * 3 + 1]], c = positions[rawIndices[t * 3 + 2]]
            if (!a || !b || !c) continue
            const normal = unit(cross(a, b, c)), worldY = (a[1] + b[1] + c[1]) / 3
            if (Math.abs(normal[1]) > 0.98 && worldY > 0.015) {
              if (normal[1] > 0.98) stat.upward++
              else if (normal[1] < -0.98) stat.downward++
              else stat.other++
            }
          }
          conduit.set(meshName, stat)
        }
        for (const p of positions) for (let axis = 0; axis < 3; axis++) { min[axis] = Math.min(min[axis], p[axis]); max[axis] = Math.max(max[axis], p[axis]) }
      }
    }
    for (const child of node.children ?? []) visit(child, world, names, drone, stream)
  }
  for (const root of roots) visit(root, identity(), [], false, false)
  const conduitReport = [...conduit].map(([mesh, counts]) => ({ mesh, ...counts, verdict: counts.downward > counts.upward ? 'FAIL' : 'PASS' }))
  const hasBounds = Number.isFinite(min[0])
  const envelopeMm = hasBounds ? [max[0] - min[0], max[1] - min[1], max[2] - min[2]].map(n => Number((n * 1000).toFixed(3))) : null
  const report = {
    file: path.relative(process.cwd(), inputPath),
    meshes: meshInstances,
    triangles: totalTriangles,
    materials,
    grounding: { minY: hasBounds ? Number((min[1] * 1000).toFixed(3)) : null, envelopeMm },
    conduitWinding: { meshes: conduitReport, verdict: conduitReport.some(m => m.verdict === 'FAIL') ? 'FAIL' : 'PASS' },
    drone: { meshes: droneMeshes, triangles: droneMeshes.reduce((sum, m) => sum + m.triangles, 0) },
  }
  console.log(JSON.stringify(report, null, 2))
  if (conduitReport.some(m => m.verdict === 'FAIL')) console.log('WARN: downward conduit top-face normals found.')
  else console.log('INFO: no conduit winding defects found.')
} catch (error) {
  console.error(`WARN: audit could not complete: ${error instanceof Error ? error.message : String(error)}`)
}
