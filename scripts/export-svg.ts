import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { installNodeGltfPolyfills } from "../src/core/node-gltf-polyfills.ts";
import { createPrng } from "../src/core/geometry.ts";
import { createMaterialSlotManager, createResourceTracker } from "../src/core/materials.ts";
import {
  buildSmoothSilhouetteCache,
  extractSmoothSilhouetteEdges,
} from "../src/core/export-formats.ts";
import {
  computeCreaseThresholdDeg,
  createStudioAssemblyController,
  extractManifoldCreaseArray,
  isStudioHelper,
  type StudioAssemblyController,
} from "../src/core/technical-overlays.ts";
import type { PartSpec, TechnicalRole } from "../src/core/types.ts";
import { getObjectDefinition, OBJECT_REGISTRY } from "../src/objects/registry.ts";

interface ExportOptions {
  input: string;
  objectId: string;
  out: string;
  configPath: string;
  width: number;
  height: number;
  projection: "ortho" | "perspective";
  horizontal: number;
  vertical: number;
  creaseDeg: number;
  creasesPercent?: number;
  edgeDetailPercent: number;
  strokeWidth: number;
  fit: boolean;
  explodePercent: number;
  includeDashedGuides: boolean;
  svgStyle: "blueprint" | "outline";
  strokeColor: string;
  fillColor: string;
  shadeColor: string;
  paramValues: Record<string, number | boolean | string>;
  visibleParts: Record<string, boolean>;
}

interface Segment {
  a: THREE.Vector3;
  b: THREE.Vector3;
  isSilhouette?: boolean;
}

const DEFAULT_STROKE_WIDTH = 1.4;
const DEFAULT_CREASE_DEG = 24;
const MIN_VISIBLE_EDGE_RUN = 0.22;

async function parseArgs(argv: string[]): Promise<ExportOptions> {
  const options: ExportOptions = {
    input: "",
    objectId: "",
    out: "",
    configPath: "",
    width: 600,
    height: 450,
    projection: "ortho",
    horizontal: 45,
    vertical: 35.3,
    creaseDeg: DEFAULT_CREASE_DEG,
    creasesPercent: undefined,
    edgeDetailPercent: 50,
    strokeWidth: DEFAULT_STROKE_WIDTH,
    fit: true,
    explodePercent: 0,
    includeDashedGuides: false,
    svgStyle: "blueprint",
    strokeColor: "currentColor",
    fillColor: "var(--background)",
    shadeColor: "var(--muted)",
    paramValues: {},
    visibleParts: {},
  };

  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === "--fit") {
      options.fit = true;
      continue;
    }
    if (key === "--no-fit") {
      options.fit = false;
      continue;
    }
    if (key === "--dashed-guides") {
      options.includeDashedGuides = true;
      continue;
    }
    const value = argv[i + 1];
    if (!value || value.startsWith("--")) continue;

    if (key === "--config") options.configPath = value;
    else if (key === "--input") options.input = value;
    else if (key === "--object") options.objectId = value;
    else if (key === "--out") options.out = value;
    else if (key === "--width") options.width = Number(value);
    else if (key === "--height") options.height = Number(value);
    else if (key === "--horizontal") options.horizontal = Number(value);
    else if (key === "--vertical") options.vertical = Number(value);
    else if (key === "--explode") options.explodePercent = Number(value);
    else if (key === "--creases") {
      const pct = Number(value);
      options.creasesPercent = pct;
      options.creaseDeg = computeCreaseThresholdDeg(pct);
    } else if (key === "--edge-detail") {
      options.edgeDetailPercent = Number(value);
    } else if (key === "--crease-deg") {
      options.creasesPercent = undefined;
      options.creaseDeg = Number(value);
    } else if (key === "--stroke-width") {
      options.strokeWidth = Number(value);
    } else if (key === "--style") {
      options.svgStyle = value === "outline" ? "outline" : "blueprint";
    } else if (key === "--stroke-color") {
      options.strokeColor = value;
    } else if (key === "--fill-color") {
      options.fillColor = value;
    } else if (key === "--shade-color") {
      options.shadeColor = value;
    } else if (key === "--params-json") {
      options.paramValues = JSON.parse(value) as Record<string, number | boolean | string>;
    } else if (key === "--visible-parts-json") {
      options.visibleParts = JSON.parse(value) as Record<string, boolean>;
    } else if (key === "--projection") {
      if (value !== "ortho" && value !== "perspective") {
        throw new Error(`Unsupported projection: ${value}`);
      }
      options.projection = value;
    } else {
      throw new Error(`Unknown option: ${key}`);
    }
    i++;
  }

  if (options.configPath) {
    const raw = await fs.readFile(options.configPath, "utf8");
    const cfg = JSON.parse(raw) as Partial<ExportOptions> & {
      creasesPercent?: number;
      edgeDetailPercent?: number;
      projectionMode?: "orthographic" | "perspective";
      cameraAngle?: { horizontalDeg?: number; verticalDeg?: number };
    };
    if (cfg.input) options.input = cfg.input;
    if (cfg.objectId) options.objectId = cfg.objectId;
    if (cfg.out) options.out = cfg.out;
    if (typeof cfg.width === "number") options.width = Math.round(cfg.width);
    if (typeof cfg.height === "number") options.height = Math.round(cfg.height);
    if (cfg.projection) options.projection = cfg.projection;
    if (cfg.projectionMode) {
      options.projection = cfg.projectionMode === "orthographic" ? "ortho" : "perspective";
    }
    if (typeof cfg.horizontal === "number") options.horizontal = cfg.horizontal;
    if (typeof cfg.vertical === "number") options.vertical = cfg.vertical;
    if (cfg.cameraAngle) {
      if (typeof cfg.cameraAngle.horizontalDeg === "number") options.horizontal = cfg.cameraAngle.horizontalDeg;
      if (typeof cfg.cameraAngle.verticalDeg === "number") options.vertical = cfg.cameraAngle.verticalDeg;
    }
    if (typeof cfg.creasesPercent === "number") {
      options.creasesPercent = cfg.creasesPercent;
      options.creaseDeg = computeCreaseThresholdDeg(cfg.creasesPercent);
    } else if (typeof cfg.creaseDeg === "number") {
      options.creasesPercent = undefined;
      options.creaseDeg = cfg.creaseDeg;
    }
    if (typeof cfg.edgeDetailPercent === "number") {
      options.edgeDetailPercent = cfg.edgeDetailPercent;
    }
    if (typeof cfg.strokeWidth === "number") options.strokeWidth = cfg.strokeWidth;
    if (typeof cfg.fit === "boolean") options.fit = cfg.fit;
    if (typeof cfg.explodePercent === "number") options.explodePercent = cfg.explodePercent;
    if (typeof cfg.includeDashedGuides === "boolean") options.includeDashedGuides = cfg.includeDashedGuides;
    if (cfg.svgStyle === "outline" || cfg.svgStyle === "blueprint") options.svgStyle = cfg.svgStyle;
    if (typeof cfg.strokeColor === "string" && cfg.strokeColor.trim()) options.strokeColor = cfg.strokeColor.trim();
    if (typeof cfg.fillColor === "string" && cfg.fillColor.trim()) options.fillColor = cfg.fillColor.trim();
    if (typeof cfg.shadeColor === "string" && cfg.shadeColor.trim()) options.shadeColor = cfg.shadeColor.trim();
    if (cfg.paramValues) options.paramValues = cfg.paramValues;
    if (cfg.visibleParts) options.visibleParts = cfg.visibleParts;
  }

  if ((!options.input && !options.objectId) || !options.out) {
    throw new Error(
      "Usage: tsx scripts/export-svg.ts (--input <model.glb> | --object <slug>) --out <image.svg> [--config <file.json> ...]",
    );
  }
  if (
    !Number.isInteger(options.width) ||
    !Number.isInteger(options.height) ||
    options.width <= 0 ||
    options.height <= 0 ||
    options.width > 2400 ||
    options.height > 2400 ||
    !Number.isFinite(options.horizontal) ||
    !Number.isFinite(options.vertical) ||
    !Number.isFinite(options.creaseDeg) ||
    options.creaseDeg <= 0 ||
    !Number.isFinite(options.strokeWidth) ||
    options.strokeWidth <= 0
  ) {
    throw new Error(
      "Dimensions must be positive integers <= 2400; camera angles, crease-deg, and stroke-width must be valid positive numbers.",
    );
  }
  return options;
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function isMeshOpaqueVisible(mesh: THREE.Mesh): boolean {
  if (!mesh.isMesh || !mesh.visible || !mesh.geometry) return false;
  const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
  if (mat && !Array.isArray(mat) && mat.transparent && mat.opacity <= 0.02) {
    return false;
  }
  return true;
}

function isMaterialTransparentForHlr(material: THREE.Material | THREE.Material[] | undefined): boolean {
  if (!material) return false;
  const mats = Array.isArray(material) ? material : [material];
  return mats.some((mat) => {
    const std = mat as THREE.MeshPhysicalMaterial;
    if (std.transparent && std.opacity <= 0.95) return true;
    if (typeof std.transmission === "number" && std.transmission > 0.05) return true;
    return false;
  });
}

function walkVisibleNonHelperMeshes(
  root: THREE.Object3D,
  callback: (
    mesh: THREE.Mesh,
    ctx: { role: TechnicalRole; edgeBaseDeg: number; manifoldOnly: boolean; allowHull: boolean },
  ) => void,
  partMap?: ReadonlyMap<THREE.Object3D, PartSpec>,
  skipNonSolidForDepth = false,
): void {
  const visit = (
    node: THREE.Object3D,
    inheritedRole: TechnicalRole,
    inheritedBaseDeg: number,
    inheritedManifoldOnly: boolean,
    inheritedAllowHull: boolean,
  ) => {
    if (!node.visible || isStudioHelper(node)) return;
    const ownPart = partMap?.get(node);
    const role: TechnicalRole = ownPart?.technicalRole ?? inheritedRole;
    if (role === "exclude") return;
    const edgeBaseDeg = ownPart?.edgeThresholdDeg ?? inheritedBaseDeg;
    const manifoldOnly = ownPart
      ? ownPart.manifoldCreasesOnly === true
      : inheritedManifoldOnly;
    const allowHull = ownPart ? ownPart.allowOutlineHull !== false : inheritedAllowHull;

    const mesh = node as THREE.Mesh;
    if (isMeshOpaqueVisible(mesh)) {
      const skipForDepth =
        skipNonSolidForDepth &&
        (role !== "solid" || isMaterialTransparentForHlr(mesh.material));
      if (!skipForDepth) {
        callback(mesh, { role, edgeBaseDeg, manifoldOnly, allowHull });
      }
    }
    for (let i = 0; i < node.children.length; i++) {
      visit(node.children[i], role, edgeBaseDeg, manifoldOnly, allowHull);
    }
  };
  visit(root, "solid", DEFAULT_CREASE_DEG, false, true);
}

function collectEdges(
  root: THREE.Object3D,
  camera: StudioCamera,
  target: THREE.Vector3,
  creaseDeg: number,
  creasesPercent: number | undefined,
  edgeDetailPercent: number,
  partMap: ReadonlyMap<THREE.Object3D, PartSpec>,
): Segment[] {
  const segments: Segment[] = [];
  const worldMatrix = new THREE.Matrix4();
  const instanceMatrix = new THREE.Matrix4();
  const camWorldPos = camera.position.clone();
  const camForwardWorld = target.clone().sub(camWorldPos).normalize();
  const dt = THREE.MathUtils.clamp(edgeDetailPercent, 0, 100) / 100;
  const silWeldDeg = THREE.MathUtils.lerp(42, 26, dt);

  root.updateMatrixWorld(true);
  walkVisibleNonHelperMeshes(
    root,
    (mesh, { role, edgeBaseDeg, manifoldOnly, allowHull }) => {
      const effectiveCreaseDeg =
        creasesPercent !== undefined
          ? computeCreaseThresholdDeg(creasesPercent, edgeBaseDeg)
          : edgeBaseDeg < DEFAULT_CREASE_DEG
            ? Math.min(creaseDeg, Math.max(12, (edgeBaseDeg / DEFAULT_CREASE_DEG) * creaseDeg))
            : creaseDeg;

      const emitCreases =
        (creasesPercent === undefined || creasesPercent > 0) &&
        effectiveCreaseDeg < 180 &&
        edgeBaseDeg < 180;
      const manifoldArr =
        emitCreases && manifoldOnly
          ? extractManifoldCreaseArray(mesh.geometry, effectiveCreaseDeg)
          : null;
      const edges =
        emitCreases && !manifoldOnly
          ? new THREE.EdgesGeometry(mesh.geometry, effectiveCreaseDeg)
          : null;
      const positions = edges?.getAttribute("position");
      const silCache =
        allowHull && role !== "wireframe-detail"
          ? buildSmoothSilhouetteCache(mesh.geometry, silWeldDeg)
          : null;

      const instanced = mesh as THREE.InstancedMesh;
      const instanceCount = instanced.isInstancedMesh ? instanced.count : 1;
      for (let instance = 0; instance < instanceCount; instance++) {
        if (instanced.isInstancedMesh) {
          instanced.getMatrixAt(instance, instanceMatrix);
          worldMatrix.multiplyMatrices(mesh.matrixWorld, instanceMatrix);
        } else {
          worldMatrix.copy(mesh.matrixWorld);
        }

        if (manifoldArr) {
          for (let i = 0; i + 5 < manifoldArr.length; i += 6) {
            segments.push({
              a: new THREE.Vector3(
                manifoldArr[i],
                manifoldArr[i + 1],
                manifoldArr[i + 2],
              ).applyMatrix4(worldMatrix),
              b: new THREE.Vector3(
                manifoldArr[i + 3],
                manifoldArr[i + 4],
                manifoldArr[i + 5],
              ).applyMatrix4(worldMatrix),
            });
          }
        } else if (positions) {
          for (let i = 0; i < positions.count; i += 2) {
            segments.push({
              a: new THREE.Vector3()
                .fromBufferAttribute(positions, i)
                .applyMatrix4(worldMatrix),
              b: new THREE.Vector3()
                .fromBufferAttribute(positions, i + 1)
                .applyMatrix4(worldMatrix),
            });
          }
        }

        if (silCache) {
          const silArr = extractSmoothSilhouetteEdges(
            silCache,
            worldMatrix,
            camera,
            camWorldPos,
            camForwardWorld,
          );
          for (let i = 0; i + 5 < silArr.length; i += 6) {
            const va = new THREE.Vector3(silArr[i], silArr[i + 1], silArr[i + 2]).applyMatrix4(
              worldMatrix,
            );
            const vb = new THREE.Vector3(
              silArr[i + 3],
              silArr[i + 4],
              silArr[i + 5],
            ).applyMatrix4(worldMatrix);
            segments.push({ a: va, b: vb, isSilhouette: true });
          }
        }
      }
      edges?.dispose();
    },
    partMap,
  );
  return segments;
}

type StudioCamera = THREE.PerspectiveCamera | THREE.OrthographicCamera;

function linearizeDepth(depth01: number, camera: StudioCamera): number {
  const near = camera.near;
  const far = camera.far;
  if ((camera as THREE.OrthographicCamera).isOrthographicCamera) {
    return near + depth01 * (far - near);
  }
  return (near * far) / (far - depth01 * (far - near));
}

function rasterizeDepth(
  root: THREE.Object3D,
  camera: StudioCamera,
  target: THREE.Vector3,
  width: number,
  height: number,
  scale: number,
  partMap: ReadonlyMap<THREE.Object3D, PartSpec>,
): { depth: Float32Array; shade: Uint8Array } {
  const rasterWidth = width * scale;
  const rasterHeight = height * scale;
  const depth = new Float32Array(rasterWidth * rasterHeight);
  const shade = new Uint8Array(rasterWidth * rasterHeight);
  depth.fill(Number.POSITIVE_INFINITY);

  // Camera-relative upper-left key light so top/front faces stay lit and side planes shade cleanly
  const camView = camera.position.clone().sub(target).normalize();
  const camRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), camView).normalize();
  const keyLight = new THREE.Vector3(0, 0.72, 0)
    .addScaledVector(camRight, -0.45)
    .addScaledVector(camView, 0.52)
    .normalize();

  const worldMatrix = new THREE.Matrix4();
  const instanceMatrix = new THREE.Matrix4();
  const worldPos = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const triNormal = new THREE.Vector3();
  const worldVerts: THREE.Vector3[] = [];
  const projected: THREE.Vector3[] = [];

  const rasterTriangle = (
    p0: THREE.Vector3,
    p1: THREE.Vector3,
    p2: THREE.Vector3,
    triShade: number,
  ) => {
    if (
      (p0.z < -1 && p1.z < -1 && p2.z < -1) ||
      (p0.z > 1 && p1.z > 1 && p2.z > 1)
    )
      return;

    const x0 = ((p0.x + 1) * rasterWidth) / 2;
    const y0 = ((1 - p0.y) * rasterHeight) / 2;
    const x1 = ((p1.x + 1) * rasterWidth) / 2;
    const y1 = ((1 - p1.y) * rasterHeight) / 2;
    const x2 = ((p2.x + 1) * rasterWidth) / 2;
    const y2 = ((1 - p2.y) * rasterHeight) / 2;
    const area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
    if (Math.abs(area) < 1e-5) return;

    const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
    const maxX = Math.min(rasterWidth - 1, Math.ceil(Math.max(x0, x1, x2)));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
    const maxY = Math.min(rasterHeight - 1, Math.ceil(Math.max(y0, y1, y2)));
    const z0 = (p0.z + 1) / 2;
    const z1 = (p1.z + 1) / 2;
    const z2 = (p2.z + 1) / 2;

    for (let y = minY; y <= maxY; y++) {
      const py = y + 0.5;
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5;
        const w0 = ((x1 - px) * (y2 - py) - (y1 - py) * (x2 - px)) / area;
        const w1 = ((x2 - px) * (y0 - py) - (y2 - py) * (x0 - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
        const z = w0 * z0 + w1 * z1 + w2 * z2;
        const index = y * rasterWidth + x;
        if (z < depth[index]) {
          depth[index] = z;
          shade[index] = triShade;
        }
      }
    }
  };

  root.updateMatrixWorld(true);
  walkVisibleNonHelperMeshes(
    root,
    (mesh) => {
      const positions = mesh.geometry.getAttribute("position");
    if (!positions) return;
    const index = mesh.geometry.getIndex();
    const vertexCount = index?.count ?? positions.count;
    const instanced = mesh as THREE.InstancedMesh;
    const instanceCount = instanced.isInstancedMesh ? instanced.count : 1;

    for (let instance = 0; instance < instanceCount; instance++) {
      if (instanced.isInstancedMesh) {
        instanced.getMatrixAt(instance, instanceMatrix);
        worldMatrix.multiplyMatrices(mesh.matrixWorld, instanceMatrix);
      } else {
        worldMatrix.copy(mesh.matrixWorld);
      }

      worldVerts.length = positions.count;
      projected.length = positions.count;
      for (let vertex = 0; vertex < positions.count; vertex++) {
        worldPos.fromBufferAttribute(positions, vertex).applyMatrix4(worldMatrix);
        worldVerts[vertex] = worldPos.clone();
        projected[vertex] = worldPos.clone().project(camera);
      }

      for (let vertex = 0; vertex + 2 < vertexCount; vertex += 3) {
        const i0 = index ? index.getX(vertex) : vertex;
        const i1 = index ? index.getX(vertex + 1) : vertex + 1;
        const i2 = index ? index.getX(vertex + 2) : vertex + 2;
        e1.subVectors(worldVerts[i1], worldVerts[i0]);
        e2.subVectors(worldVerts[i2], worldVerts[i0]);
        triNormal.crossVectors(e1, e2);
        const triShade =
          triNormal.lengthSq() > 1e-18 && triNormal.normalize().dot(keyLight) > 0.14
            ? 1
            : 2;
        rasterTriangle(projected[i0], projected[i1], projected[i2], triShade);
      }
    }
  },
  partMap,
  true,
  );

  return { depth, shade };
}

function traceMaskContoursSvg(
  shade: Uint8Array,
  rw: number,
  rh: number,
  outW: number,
  outH: number,
  predicate: (val: number) => boolean,
): string {
  const pw = rw + 2;
  const ph = rh + 2;
  const grid = new Uint8Array(pw * ph);
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      if (predicate(shade[y * rw + x])) {
        grid[(y + 1) * pw + (x + 1)] = 1;
      }
    }
  }

  const nextMap = new Map<number, number>();
  const stride2 = pw * 2 + 2;
  const ptKey = (vx2: number, vy2: number) => vy2 * stride2 + vx2;
  const addEdge = (ax2: number, ay2: number, bx2: number, by2: number) => {
    nextMap.set(ptKey(ax2, ay2), ptKey(bx2, by2));
  };

  for (let y = 0; y < ph - 1; y++) {
    for (let x = 0; x < pw - 1; x++) {
      const tl = grid[y * pw + x];
      const tr = grid[y * pw + (x + 1)];
      const br = grid[(y + 1) * pw + (x + 1)];
      const bl = grid[(y + 1) * pw + x];
      const code = (tl << 3) | (tr << 2) | (br << 1) | bl;
      if (code === 0 || code === 15) continue;

      const x2 = x * 2;
      const y2 = y * 2;
      const nx = x2 + 1;
      const ny = y2;
      const ex = x2 + 2;
      const ey = y2 + 1;
      const sx = x2 + 1;
      const sy = y2 + 2;
      const wx = x2;
      const wy = y2 + 1;

      switch (code) {
        case 1: addEdge(wx, wy, sx, sy); break;
        case 2: addEdge(sx, sy, ex, ey); break;
        case 3: addEdge(wx, wy, ex, ey); break;
        case 4: addEdge(ex, ey, nx, ny); break;
        case 5: addEdge(wx, wy, sx, sy); addEdge(ex, ey, nx, ny); break;
        case 6: addEdge(sx, sy, nx, ny); break;
        case 7: addEdge(wx, wy, nx, ny); break;
        case 8: addEdge(nx, ny, wx, wy); break;
        case 9: addEdge(nx, ny, sx, sy); break;
        case 10: addEdge(nx, ny, wx, wy); addEdge(sx, sy, ex, ey); break;
        case 11: addEdge(nx, ny, ex, ey); break;
        case 12: addEdge(ex, ey, wx, wy); break;
        case 13: addEdge(ex, ey, sx, sy); break;
        case 14: addEdge(sx, sy, wx, wy); break;
      }
    }
  }

  const scaleX = outW / rw;
  const scaleY = outH / rh;
  const offsetX = outW * 0.5;
  const offsetY = outH * 0.5;
  const dParts: string[] = [];

  while (nextMap.size > 0) {
    const first = nextMap.keys().next();
    if (first.done) break;
    const startKey = first.value;
    const poly: number[] = [];
    let curr: number | undefined = startKey;

    while (curr !== undefined) {
      const next = nextMap.get(curr);
      nextMap.delete(curr);
      const vy2 = Math.floor(curr / stride2) - 2;
      const vx2 = (curr % stride2) - 2;
      poly.push(vx2 * 0.5 * scaleX - offsetX, vy2 * 0.5 * scaleY - offsetY);
      if (next === startKey) break;
      curr = next;
    }

    const nPts = poly.length / 2;
    if (nPts < 3) continue;

    let area2 = 0;
    for (let i = 0; i < nPts; i++) {
      const j = (i + 1) % nPts;
      area2 += poly[i * 2] * poly[j * 2 + 1] - poly[j * 2] * poly[i * 2 + 1];
    }
    if (Math.abs(area2) * 0.5 < 1.2) continue;

    const kept: number[] = [poly[0], poly[1]];
    for (let i = 1; i < nPts; i++) {
      const px = poly[i * 2];
      const py = poly[i * 2 + 1];
      if (kept.length >= 4) {
        const ax = kept[kept.length - 4];
        const ay = kept[kept.length - 3];
        const bx = kept[kept.length - 2];
        const by = kept[kept.length - 1];
        const cross = Math.abs((bx - ax) * (py - ay) - (by - ay) * (px - ax));
        if (cross < 0.12) {
          kept[kept.length - 2] = px;
          kept[kept.length - 1] = py;
          continue;
        }
      }
      kept.push(px, py);
    }

    if (kept.length < 6) continue;
    let d = `M${kept[0].toFixed(1)},${kept[1].toFixed(1)}`;
    for (let i = 2; i < kept.length; i += 2) {
      d += ` L${kept[i].toFixed(1)},${kept[i + 1].toFixed(1)}`;
    }
    d += " Z";
    dParts.push(d);
  }

  return dParts.join(" ");
}

function sampleMaxLinearDepth(
  depth: Float32Array,
  x: number,
  y: number,
  width: number,
  height: number,
  scale: number,
  camera: StudioCamera,
): number {
  const rasterWidth = width * scale;
  const rasterHeight = height * scale;
  const cx = Math.round(x * scale);
  const cy = Math.round(y * scale);
  const radius = Math.max(1, Math.round(scale * 0.58));
  const coords: Array<[number, number]> = [
    [cx, cy],
    [cx + radius, cy],
    [cx - radius, cy],
    [cx, cy + radius],
    [cx, cy - radius],
  ];
  let maxDepth = Number.NEGATIVE_INFINITY;
  for (const [sx, sy] of coords) {
    if (sx < 0 || sy < 0 || sx >= rasterWidth || sy >= rasterHeight) continue;
    const depth01 = depth[sy * rasterWidth + sx];
    if (!Number.isFinite(depth01)) return Number.POSITIVE_INFINITY;
    maxDepth = Math.max(maxDepth, linearizeDepth(depth01, camera));
  }
  return maxDepth;
}

function makeVisibleEdgePaths(
  segments: Segment[],
  depth: Float32Array,
  camera: StudioCamera,
  width: number,
  height: number,
  depthScale: number,
  creaseBias: number,
  silExtraBias: number,
): string[] {
  const paths = new Map<string, string>();
  const projectedA = new THREE.Vector3();
  const projectedB = new THREE.Vector3();
  const midpoint = new THREE.Vector3();
  const projectedMidpoint = new THREE.Vector3();

  const format = (value: number) => (Math.round(value * 10) / 10).toFixed(1);
  for (const { a, b, isSilhouette } of segments) {
    projectedA.copy(a).project(camera);
    projectedB.copy(b).project(camera);
    if (
      (projectedA.z < -1 && projectedB.z < -1) ||
      (projectedA.z > 1 && projectedB.z > 1)
    )
      continue;

    const ax = ((projectedA.x + 1) * width) / 2;
    const ay = ((1 - projectedA.y) * height) / 2;
    const bx = ((projectedB.x + 1) * width) / 2;
    const by = ((1 - projectedB.y) * height) / 2;
    const length = Math.hypot(bx - ax, by - ay);
    if (length < 0.22) continue;

    const samples = Math.max(1, Math.ceil(length / 1.4));
    const effectiveBias = isSilhouette ? creaseBias + silExtraBias : creaseBias;
    const visible: boolean[] = [];
    for (let sample = 0; sample < samples; sample++) {
      midpoint.lerpVectors(a, b, (sample + 0.5) / samples);
      projectedMidpoint.copy(midpoint).project(camera);
      const x = ((projectedMidpoint.x + 1) * width) / 2;
      const y = ((1 - projectedMidpoint.y) * height) / 2;
      if (
        projectedMidpoint.z < -1 ||
        projectedMidpoint.z > 1 ||
        x < 0 ||
        x >= width ||
        y < 0 ||
        y >= height
      ) {
        visible.push(false);
        continue;
      }

      const lineDepth = linearizeDepth((projectedMidpoint.z + 1) / 2, camera);
      const sceneDepth = sampleMaxLinearDepth(
        depth,
        x,
        y,
        width,
        height,
        depthScale,
        camera,
      );
      visible.push(lineDepth <= sceneDepth + effectiveBias);
    }

    let runStart: number | null = null;
    const appendRun = (start: number, end: number) => {
      const startPoint = new THREE.Vector3()
        .lerpVectors(a, b, start / samples)
        .project(camera);
      const endPoint = new THREE.Vector3()
        .lerpVectors(a, b, end / samples)
        .project(camera);
      const x0 = ((startPoint.x + 1) * width) / 2 - width / 2;
      const y0 = ((1 - startPoint.y) * height) / 2 - height / 2;
      const x1 = ((endPoint.x + 1) * width) / 2 - width / 2;
      const y1 = ((1 - endPoint.y) * height) / 2 - height / 2;
      const keyA = `${format(x0)},${format(y0)}`;
      const keyB = `${format(x1)},${format(y1)}`;
      const key = keyA < keyB ? `${keyA}|${keyB}` : `${keyB}|${keyA}`;
      if (Math.hypot(x1 - x0, y1 - y0) >= MIN_VISIBLE_EDGE_RUN) {
        const [start, end] = key.split("|");
        paths.set(key, `<path d="M${start} L${end}" />`);
      }
    };

    for (let i = 0; i <= samples; i++) {
      if (i < samples && visible[i]) {
        if (runStart === null) runStart = i;
        continue;
      }
      if (runStart !== null) {
        appendRun(runStart, i);
        runStart = null;
      }
    }
  }

  // Chain touching 2D segments into continuous polylines to cut SVG path/DOM count sharply
  const adj = new Map<string, string[]>();
  const segSet = new Set<string>(paths.keys());
  for (const key of segSet) {
    const [aKey, bKey] = key.split("|");
    if (!adj.has(aKey)) adj.set(aKey, []);
    if (!adj.has(bKey)) adj.set(bKey, []);
    adj.get(aKey)!.push(bKey);
    adj.get(bKey)!.push(aKey);
  }

  const chained: string[] = [];
  const takeEdge = (u: string, v: string) => {
    const k = u < v ? `${u}|${v}` : `${v}|${u}`;
    if (!segSet.has(k)) return false;
    segSet.delete(k);
    return true;
  };

  for (const startKey of [...segSet]) {
    if (!segSet.has(startKey)) continue;
    const [u0, v0] = startKey.split("|");
    segSet.delete(startKey);
    const pts = [u0, v0];

    // Extend forward from tail
    let tail = v0;
    while (true) {
      const next = (adj.get(tail) ?? []).find((n) => takeEdge(tail, n));
      if (!next) break;
      pts.push(next);
      tail = next;
    }
    // Extend backward from head
    let head = u0;
    while (true) {
      const prev = (adj.get(head) ?? []).find((n) => takeEdge(head, n));
      if (!prev) break;
      pts.unshift(prev);
      head = prev;
    }

    chained.push(`<path d="M${pts[0]} ${pts.slice(1).map((p) => `L${p}`).join(" ")}" />`);
  }

  return chained;
}

async function main(): Promise<void> {
  const options = await parseArgs(process.argv.slice(2));
  installNodeGltfPolyfills();

  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const studioRoot = path.resolve(scriptDir, "..");
  const outputPath = path.isAbsolute(options.out)
    ? options.out
    : path.resolve(studioRoot, options.out);

  let root: THREE.Object3D;
  let displayObjectName = "Object";
  let cleanup: (() => void) | null = null;
  let partMap = new Map<THREE.Object3D, PartSpec>();

  if (options.objectId) {
    const def = getObjectDefinition(options.objectId);
    if (!def) {
      const available = OBJECT_REGISTRY.map((d) => d.id).join(", ");
      throw new Error(`Unknown object "${options.objectId}". Available: ${available}`);
    }
    displayObjectName = def.name;
    const mergedParams: Record<string, number | boolean | string> = {};
    for (const p of def.params ?? []) {
      mergedParams[p.id] = p.defaultValue;
    }
    Object.assign(mergedParams, options.paramValues);

    const slotManager = createMaterialSlotManager(def.materialSlots);
    const tracker = createResourceTracker();
    const buildCtx = {
      params: mergedParams,
      tracker,
      mat: (slotId: string) => slotManager.get(slotId),
      prng: (seed?: number) => createPrng(seed ?? 1),
    };
    const buildResult = def.buildAsync
      ? await def.buildAsync(buildCtx)
      : def.build(buildCtx);

    const ctrl: StudioAssemblyController = createStudioAssemblyController(
      buildResult,
      slotManager,
      tracker,
    );
    if (Object.keys(options.visibleParts).length > 0) {
      ctrl.setPartVisibility(options.visibleParts);
    }
    if (options.explodePercent > 0) {
      ctrl.setExplodeFactor(options.explodePercent / 100);
    }
    root = ctrl.root;
    partMap = new Map(ctrl.parts.map((p) => [p.object3D, p]));
    cleanup = () => {
      ctrl.dispose();
      slotManager.dispose();
    };
  } else {
    const inputPath = path.isAbsolute(options.input)
      ? options.input
      : path.resolve(studioRoot, options.input);
    const bytes = await fs.readFile(inputPath);
    const arrayBuffer = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    );
    const gltf = await new GLTFLoader().parseAsync(
      arrayBuffer,
      `${path.dirname(inputPath)}${path.sep}`,
    );
    root = gltf.scene;
    displayObjectName = path
      .basename(inputPath, path.extname(inputPath))
      .split(/[-_\s]+/u)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
  }

  try {
    root.updateMatrixWorld(true);

    const bounds = new THREE.Box3();
    const meshBox = new THREE.Box3();
    walkVisibleNonHelperMeshes(root, (mesh) => {
      meshBox.setFromObject(mesh);
      if (!meshBox.isEmpty()) bounds.union(meshBox);
    });
    if (bounds.isEmpty()) {
      throw new Error("No visible geometry to export to SVG.");
    }

    const sphere = bounds.getBoundingSphere(new THREE.Sphere());
    const center = bounds.getCenter(new THREE.Vector3());
    const aspect = options.width / options.height;
    const distance =
      (sphere.radius * 3.15) /
      Math.min(1, Math.pow(Math.max(0.45, aspect), 0.72));
    const azimuth = THREE.MathUtils.degToRad(options.horizontal);
    const elevation = THREE.MathUtils.degToRad(options.vertical);
    const cameraPosition = new THREE.Vector3(
      center.x + Math.sin(azimuth) * Math.cos(elevation) * distance,
      center.y + Math.sin(elevation) * distance,
      center.z + Math.cos(azimuth) * Math.cos(elevation) * distance,
    );
    const camera: StudioCamera =
      options.projection === "ortho"
        ? (() => {
            const halfHeight = Math.max(
              sphere.radius * 1.42,
              (sphere.radius * 1.62) / Math.max(0.45, aspect),
              distance * Math.tan(THREE.MathUtils.degToRad(36 * 0.5)) * 1.15,
            );
            const ortho = new THREE.OrthographicCamera(
              -halfHeight * aspect,
              halfHeight * aspect,
              halfHeight,
              -halfHeight,
              Math.max(0.002, sphere.radius * 0.015),
              Math.max(10, sphere.radius * 35),
            );
            ortho.position.copy(cameraPosition);
            return ortho;
          })()
        : (() => {
            const perspective = new THREE.PerspectiveCamera(
              36,
              aspect,
              0.005,
              30,
            );
            perspective.position.copy(cameraPosition);
            return perspective;
          })();
    camera.lookAt(center);
    camera.updateMatrixWorld(true);

    if (options.fit) {
      const projBox = new THREE.Box3();
      const vTmp = new THREE.Vector3();
      walkVisibleNonHelperMeshes(root, (mesh) => {
        const posAttr = mesh.geometry.getAttribute("position");
        if (!posAttr) return;
        const instanced = mesh as THREE.InstancedMesh;
        const count = instanced.isInstancedMesh ? instanced.count : 1;
        const wMat = new THREE.Matrix4();
        const iMat = new THREE.Matrix4();
        for (let inst = 0; inst < count; inst++) {
          if (instanced.isInstancedMesh) {
            instanced.getMatrixAt(inst, iMat);
            wMat.multiplyMatrices(mesh.matrixWorld, iMat);
          } else {
            wMat.copy(mesh.matrixWorld);
          }
          for (let vi = 0; vi < posAttr.count; vi++) {
            vTmp.fromBufferAttribute(posAttr, vi).applyMatrix4(wMat).project(camera);
            projBox.expandByPoint(vTmp);
          }
        }
      });
      if (!projBox.isEmpty()) {
        const ndcW = projBox.max.x - projBox.min.x;
        const ndcH = projBox.max.y - projBox.min.y;
        const scaleFactor = Math.max(ndcW, ndcH) / 1.72; // Fill ~86% of frame cleanly
        if (scaleFactor > 0.05 && Number.isFinite(scaleFactor)) {
          const cxNdc = (projBox.min.x + projBox.max.x) * 0.5;
          const cyNdc = (projBox.min.y + projBox.max.y) * 0.5;
          if ((camera as THREE.OrthographicCamera).isOrthographicCamera) {
            const ortho = camera as THREE.OrthographicCamera;
            const viewW = ortho.right - ortho.left;
            const viewH = ortho.top - ortho.bottom;
            const dx = cxNdc * (viewW * 0.5);
            const dy = cyNdc * (viewH * 0.5);
            const halfW = viewW * 0.5 * scaleFactor;
            const halfH = viewH * 0.5 * scaleFactor;
            ortho.left = dx - halfW;
            ortho.right = dx + halfW;
            ortho.top = dy + halfH;
            ortho.bottom = dy - halfH;
            ortho.updateProjectionMatrix();
          } else {
            const persp = camera as THREE.PerspectiveCamera;
            const uCenter = (1 + cxNdc) * 0.5;
            const vCenter = (1 - cyNdc) * 0.5;
            const subW = options.width * scaleFactor;
            const subH = options.height * scaleFactor;
            persp.setViewOffset(
              options.width,
              options.height,
              uCenter * options.width - subW * 0.5,
              vCenter * options.height - subH * 0.5,
              subW,
              subH,
            );
            persp.updateProjectionMatrix();
          }
        }
      }
    }

    const depthScale = Math.min(
      4,
      Math.max(2, Math.floor(2400 / Math.max(options.width, options.height))),
    );
    const { depth, shade } = rasterizeDepth(
      root,
      camera,
      center,
      options.width,
      options.height,
      depthScale,
      partMap,
    );
    const segments = collectEdges(
      root,
      camera,
      center,
      options.creaseDeg,
      options.creasesPercent,
      options.edgeDetailPercent,
      partMap,
    );
    const dt = THREE.MathUtils.clamp(options.edgeDetailPercent, 0, 100) / 100;
    const creaseBias = Math.max(0.0008, sphere.radius * 0.0032);
    const silExtraBias = Math.max(
      0.0004,
      sphere.radius * THREE.MathUtils.lerp(0.0016, 0.0036, dt),
    );
    const paths = makeVisibleEdgePaths(
      segments,
      depth,
      camera,
      options.width,
      options.height,
      depthScale,
      creaseBias,
      silExtraBias,
    );

    const fillChunks: string[] = [];
    if (options.svgStyle === "outline") {
      const rw = options.width * depthScale;
      const rh = options.height * depthScale;
      const baseMaskD = traceMaskContoursSvg(
        shade,
        rw,
        rh,
        options.width,
        options.height,
        (v) => v >= 1,
      );
      if (baseMaskD && options.fillColor !== "none") {
        fillChunks.push(
          `<path fill="${escapeXml(options.fillColor)}" fill-rule="evenodd" d="${baseMaskD}" />`,
        );
      }
      if (options.shadeColor && options.shadeColor !== "none") {
        const shadeMaskD = traceMaskContoursSvg(
          shade,
          rw,
          rh,
          options.width,
          options.height,
          (v) => v === 2,
        );
        if (shadeMaskD) {
          fillChunks.push(
            `<path fill="${escapeXml(options.shadeColor)}" fill-rule="evenodd" d="${shadeMaskD}" />`,
          );
        }
      }
    }
    const fillLayer =
      fillChunks.length > 0 ? `\n  <g id="outline-fills">\n  ${fillChunks.join("\n  ")}\n  </g>` : "";

    const guideLinesMarkup: string[] = [];
    if (options.includeDashedGuides && options.explodePercent > 0) {
      const va = new THREE.Vector3();
      const vb = new THREE.Vector3();
      root.traverse((node) => {
        if (node.name !== "dashedGuides") return;
        for (const child of node.children) {
          const line = child as THREE.Line;
          if (!line.visible || !line.isLine) continue;
          const attr = line.geometry.getAttribute("position");
          if (!attr || attr.count < 2) continue;
          va.fromBufferAttribute(attr, 0).applyMatrix4(line.matrixWorld).project(camera);
          vb.fromBufferAttribute(attr, 1).applyMatrix4(line.matrixWorld).project(camera);
          const x0 = ((va.x + 1) * options.width) / 2 - options.width / 2;
          const y0 = ((1 - va.y) * options.height) / 2 - options.height / 2;
          const x1 = ((vb.x + 1) * options.width) / 2 - options.width / 2;
          const y1 = ((1 - vb.y) * options.height) / 2 - options.height / 2;
          guideLinesMarkup.push(
            `<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" />`,
          );
        }
      });
    }

    const strokeCol =
      options.svgStyle === "outline" ? options.strokeColor : options.strokeColor || "currentColor";
    const angleLabel =
      options.horizontal === 45 && options.vertical === 35.3
        ? "True Iso Front Right"
        : `H ${options.horizontal}°, V ${options.vertical}°`;
    const pathMarkup = paths.join("\n  ");
    const guideLayer =
      guideLinesMarkup.length > 0
        ? `\n  <g fill="none" stroke="${escapeXml(strokeCol)}" stroke-width="1" stroke-dasharray="5 4" opacity="0.65">\n  ${guideLinesMarkup.join("\n  ")}\n  </g>`
        : "";
    const safeName = escapeXml(displayObjectName);
    const safeAngleLabel = escapeXml(angleLabel);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${options.width}" height="${options.height}" viewBox="-${options.width / 2} -${options.height / 2} ${options.width} ${options.height}" role="img" aria-label="${safeName}, ${options.projection}, ${safeAngleLabel}">\n  <title>${safeName} · ${options.projection} ${safeAngleLabel}</title>\n  <!-- Headless depth-tested export (${options.svgStyle}); camera H:${options.horizontal}° V:${options.vertical}° -->${fillLayer}${guideLayer}\n  <g fill="none" stroke="${escapeXml(strokeCol)}" stroke-width="${options.strokeWidth}" stroke-linecap="round" stroke-linejoin="round">\n  ${pathMarkup}\n  </g>\n</svg>\n`;

    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    await fs.writeFile(outputPath, svg, "utf8");
    console.log(
      `[export-svg] PASS file=${path.relative(studioRoot, outputPath)} size=${options.width}x${options.height} projection=${options.projection} camera=H:${options.horizontal} V:${options.vertical} visiblePaths=${paths.length}`,
    );
  } finally {
    cleanup?.();
  }
}

main().catch((error) => {
  console.error(
    `[export-svg] FAIL ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
});
