# Procedural Geometry Patterns & CSG-Free Cutout Cookbook

Read during **Stage 3** when selecting `src/core/geometry.ts` builders for `src/objects/<slug>.ts`. All units are **meters (`1.0 = 1m`)**; always pass `ctx.tracker` so geometries register for scoped GPU disposal.

---

## 1. Core Geometry Builders (`src/core/geometry.ts`)

### `createSuperellipseShape(width, depth, exponent?, curveSegments?)`
Creates a centered 2D `THREE.Shape` using the G2-continuous squircle equation $|x/a|^n + |y/b|^n = 1$.
- `exponent = 2`: ellipse; `exponent = 3.2..4.5`: Apple/unibody consumer hardware corners; `exponent >= 8`: crisp chamfer-like rect.
- Combine with `.holes.push(path)` before extruding for unibody chassis cavities, keyboard wells, and bezels.

### `createRoundedExtrudeBox(tracker, width, height, depth, radius, bevelSegments?, curveSegments?)`
Creates a Y-centered, 3D-beveled rounded rectangular block oriented in `(X = width, Y = height, Z = depth)`.
- Default `curveSegments = 12`, `bevelSegments = 3` so `EdgesGeometry(24°)` draws clean boundary lines without corner facet chatter.

### `createCrossSectionLoft(tracker, stations, options?)`
Skins an ordered sequence of cross-section `LoftStation`s (`{ position: [x,y,z], rotationEuler?: [rx,ry,rz], profile: [number,number][] | THREE.Shape, scale?: [sx,sy] }`) into a smooth manifold mesh with optional end-caps and continuous UVs.
- **Use for**: ergonomic handgrips, sculpted drone/appliance bodies, tapered chair cushions, contoured headrests, aerofoils, and organic vessels.
- Set `subdivisionsPerSpan: 4..8` for smooth Catmull-Rom longitudinal interpolation between stations, or `1` for crisp Machined/faceted transitions.

### `createBentSheetGeometry(tracker, shape2D, options)`
Extrudes `shape2D` (preserving any `shape2D.holes`!) to `options.thickness` with optional bevel, subdivides along `bendAxis` (`'x' | 'z'`), and wraps it smoothly around a cylindrical arc of `bendAngleRad`.
- **Use for**: curved bistro chair backrests, contoured seat pans, curved ultrawide displays, sheet-metal mounting brackets, and helmet visors.

### `createVariableTubeGeometry(tracker, pointsOrCurve, radiusAtT, options?)`
Sweeps a circular (or elliptical) cross-section along a 3D `CatmullRomCurve3` using **rotation-minimizing (Bishop) parallel-transport frames** instead of Three.js's default Frenet frames.
- **Why Bishop frames**: Standard `THREE.TubeGeometry` flips 180° whenever a curve goes vertical `(0,1,0)` or crosses an inflection point. Bishop frames stay twist-free on vertical chair legs, U-bends, S-hooks, and gooseneck lamp arms.
- `radiusAtT: number | ((t: number) => number)` supports tapered forged-iron legs, spouts, horns, and strain-relieved cables; `radialSegments` defaults to `32` (`< 12°` per step).

### `createHollowLatheGeometry(tracker, outerWallPoints2D, wallThickness, options?)`
Constructs a closed manifold wall profile from `outerWallPoints2D: Array<[radius, y]>` (from base to lip), offsets inward by `wallThickness` down to an interior floor (`floorThickness`), and revolves with `radialSegments = 36` (`phiStart`, `phiLength` optional).
- **Use for**: cups, carafes, perfume bottles, camera lens barrels, recessed bezels, and lampshades—without fake inner cylinders or boolean CSG.

### `createHelicalSpringGeometry(tracker, options)`
Builds a coiled wire spring (`meanRadius`, `wireRadius`, `coils`, `length`, `radialSegments = 20`) along the Y axis using `createVariableTubeGeometry`.

### Merged Array Helpers (`createLinearArray`, `createRadialArray`, `createGridArray`)
Duplicates a prototype `BufferGeometry` across linear steps, polar angles, or 2D `(rows × cols)` grids and merges into **one `BufferGeometry`** via `mergeGeometries`.
- **Why prefer merged arrays over `THREE.InstancedMesh` for `<= 500` items**:
  1. Single draw call with native support for `EdgesGeometry` creases and smooth-normal `BackSide` outlines in Technical modes.
  2. Exports as standard core glTF 2.0 `TRIANGLES` without forcing `EXT_mesh_gpu_instancing` in `extensionsRequired`.
- **Use for**: laptop keycap matrices, heatsink fins, louver grilles, bolt circles, chair rivets, wheel spokes, and gear teeth.

---

## 2. The 4 CSG-Free Cutout Patterns

**Never import or run triangle boolean CSG libraries**: CSG boolean intersections emit narrow sliver triangles whose dihedral angles trigger diagonal noise spikes in `EdgesGeometry` and break welded smooth-normal hulls. Use these 4 clean CAD topology patterns instead:

1. **Planar Through-Holes, Slots & Lightening Cutouts**:
   - Build outer `THREE.Shape`, push closed `THREE.Path` cutouts (`absarc`, `absellipse`, rounded rect) into `shape.holes`, and pass to `ExtrudeGeometry`.
2. **Coaxial Bores, Counterbores & Bosses**:
   - Define the stepped `[r, y]` cross-section starting at `r = boreRadius` (not `r = 0`) and revolve with `LatheGeometry(..., 36)`.
3. **Blind Pockets & Recessed Wells** (e.g., laptop trackpad well, keyboard deck recess, sensor bay):
   - Extrude the surrounding top deck with a `shape.holes` cutout for the pocket perimeter, then place a separate floor plate `Mesh` flush at the pocket bottom depth (`y = topY - pocketDepth`).
4. **Windowed / Cutaway Cylindrical Shells**:
   - Combine top/bottom full `LatheGeometry` rings with partial-arc `LatheGeometry(profile, segments, phiStart, phiLength)` pillars between window openings.

---

## 3. Tessellation & Normal Discipline for Technical Modes

- **Curved surfaces**: Keep `radialSegments >= 28` (`<= 12.8°` per facet) so `EdgesGeometry` (`thresholdAngle = 24°` default) draws **only** true sharp feature creases (caps, steps, grooves) while keeping cylindrical walls clean.
- **Intentional faceted hardware** (hex nuts, Allen sockets, octagonal barrels): Use exact low `radialSegments` (`6` or `8`) so every flat facet crease renders crisply at `24°`.
- **Tangent / UV readiness**: All `src/core/geometry.ts` builders emit valid `position`, `normal`, and `uv` attributes so directional brushed-metal, wood, fabric, and graphic textures map cleanly without `NaN` tangents.
