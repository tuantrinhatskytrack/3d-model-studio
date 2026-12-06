# Technical Outline, Blueprint HLR, Explode & Callout Rigging Guide

Read during **Stage 3–4** when configuring `PartSpec` fields (`explodeOffset`, `explodeSpace`, `guideAnchors`, `calloutAnchor`, `technicalRole`, `edgeThresholdDeg`, `allowOutlineHull`) for **Technical Outline** and **Technical Blueprint** modes.

---

## 1. How the 3 Render Modes Work Under the Hood

1. **PBR Studio**:
   - Uses `RoomEnvironment` PMREM (`intensity: 1.15`), `ACESFilmicToneMapping` (`exposure: 1.2`), soft `ShadowMaterial` ground disc + subtle `GridHelper`, and `PerspectiveCamera` by default.
2. **Technical Outline** (CAD Ink Illustration):
   - Auto-engages **Isometric `OrthographicCamera`** (user-toggleable back to Perspective), hides 3D `ground`/`grid`, disables ACES tone-mapping (`NoToneMapping`), and shows a soft off-white radial studio vignette behind the canvas.
   - Solid surfaces render with a 2-band neutral cel/clay shader (`#f8fafc` lit / `#cbd5e1` shaded, `polygonOffset(1.5, 2.5)`), overlaid with `LineSegments2` fine CAD creases (`#111827`, `0.95–1.15px`, driven by **`Creases`** `0..100%` where `0% = Off` and `1..100% = 44°..14°`) and a heavier screen-space Normal+Depth outer/seam contour (`1.35–1.85px`, driven independently by **`Edge detail`** `0..100%`).
3. **Technical Blueprint** (Drafting Hidden-Line Removal):
   - Auto-engages **Isometric `OrthographicCamera`**, hides 3D `ground`/`grid`, and displays a drafting dot-grid sheet + live monospace corner HUD telemetry (`[ ORTHO ISO ]`, `[ SCALE 1:1 ]`, `[ UNITS: MM ]`, `[ EXPLODE: XX% ]`) and `BLUEPRINT / <CODE>`.
   - Solid surfaces use unlit paper-white `MeshBasicMaterial` (`#f8fafc`, `toneMapped: false`, `depthWrite: true`, `polygonOffset(1.5, 2.5)`, `renderOrder: 0`) so front geometry cleanly occludes rear lines and backdrop dots, paired with cobalt blue (`#2563eb`) `LineSegments2` creases (`renderOrder: 1`) and heavier outer silhouettes (`#1d4ed8`).

---

## 2. Controlling Glass, Domes & Fine Details (`technicalRole`)

Set `part.technicalRole` on any non-standard solid part:

| `technicalRole` | Fill Occluder | Crease Lines | Silhouette Hull | When to Use |
|---|---|---|---|---|
| `'solid'` *(default)* | Opaque (`depthWrite: true`) | Yes | Yes (`if allowOutlineHull !== false`) | Standard opaque housings, plates, frames, fasteners |
| `'transparent-shell'` | **None** (see-through!) | Yes | Yes | Display cover glass, watch crystals, carafes, bottles, lens elements—keeps internal mechanisms visible behind glass! |
| `'wireframe-detail'` | **None** | Yes | **No** | Engraved dial ticks, thin filaments, fine meshes where `BackSide` hull inflation would blob |
| `'exclude'` | Hidden | Hidden | Hidden | Pure PBR glow planes or helper geometry not meant for technical drawings |

- Set `allowOutlineHull: false` on open single-sided surfaces (thin fabric canopies, paper sheets) that lack closed manifold volume.
- Override `edgeThresholdDeg` (default `24`) per part when shallow chamfers need creases (`14°–18°`) or low-poly organic meshes need quieter interiors (`32°–40°`); the **`Creases`** slider (`Outline` / `Blueprint` modes) scales interior creases independently of **`Edge detail`** contours and turns interior creases completely `Off` at `0%` (pure silhouette mode).

---

## 3. Authoring Clean Multi-Axis Explodes & Coaxial `guideAnchors`

### Hierarchical Pivots & `explodeSpace`
- Parent sub-parts under their kinematic pivot `THREE.Group` (e.g., `lidPivotGroup.add(lidShell, displayGlass)`).
- `src/core/technical-overlays.ts` uses **part-boundary-aware traversal** (`traverseOwnMeshes`), stopping recursion whenever it reaches another registered `part.object3D`—so parenting `displayGlass` under `lidShell` never overwrites `displayGlass`'s material slot or duplicates its edges!
- `explodeOffset: [dx, dy, dz]` (in **meters**) defaults to `explodeSpace: 'local'` (`part.object3D.parent` coordinates). When `lidPivotGroup` is tilted `110°`, a child `displayGlass` with `explodeOffset: [0, 0.04, 0]` (or normal to the lid plane) automatically explodes perpendicular to the tilted lid at every hinge angle!
- Use multi-axis orthogonal explodes on complex assemblies (e.g., top shell `+Y`, bottom plate `-Y`, front optics `+Z`, side grip `-X`) so parts separate without overlapping in isometric projection.

### Coaxial Fastener & Bore Alignment (`guideAnchors`)
- Procedural builders often keep `part.object3D.position` at `(0, 0, 0)` while offsetting vertices inside `BufferGeometry`. Never rely on `(0, 0, 0)` as a fastener line origin unless the part is actually centered there.
- Specify `guideAnchors: [[x1, y1, z1], [x2, y2, z2], ...]` in **part-local meters** at the exact centers of screws, pins, hinges, or mating bores:
  - A top plate secured by 4 corner M3 screws lists all 4 `[x, y, z]` bore coordinates in `guideAnchors`, producing 4 parallel coaxial dashed alignment lines straight into the mating standoffs below!
  - At runtime, each anchor's assembled (`explode = 0`) and current (`explode = t`) positions are transformed into root space, written in-place to the dashed line `BufferGeometry`, and followed by `line.computeLineDistances()` so dash spacing stays uniform across all explode lengths.

---

## 4. Authoring Clean 2D Blueprint Callouts (`calloutAnchor`)

- Provide `calloutAnchor: [x, y, z]` (in **part-local meters**) on major named sub-assemblies (`8–16` labels ideal); **omit `calloutAnchor`** on minor repeated fastener groups if a single representative group already carries the label.
- Pick a surface point near the outer left or right flank of each part rather than buried at `(0, 0, 0)` so leader arrowheads land visibly on the part contour.
- The Studio overlay automatically:
  1. Hides callouts for hidden parts or behind-camera anchors (`ndc.z < -1` or `ndc.z > 1`).
  2. Splits visible anchors into **Left Rail** and **Right Rail** relative to the projected model centroid.
  3. Runs a 1D vertical minimum-spacing relaxation pass (`>= 24px` row gap) and renders **45°-elbow + horizontal-shelf SVG `<polyline>` leaders** with arrowheads to uppercase monospace labels.
