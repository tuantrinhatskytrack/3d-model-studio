# PBR Material Presets, ORM Packing & Headless Surface Graphics

Read during **Stage 3–4** when configuring `materialSlots` or authoring procedural dial/screen/label textures in `src/objects/<slug>.ts`.

---

## 1. Domain-Agnostic Material Preset Catalog (`MaterialPresetId`)

Bind every mesh in `build(ctx)` via `ctx.mat(slotId)`. Each `MaterialSlotSpec` in `materialSlots` selects one of 18 presets in `src/core/materials.ts` (all customizable live in the Studio sidebar):

| Preset ID | Default PBR & glTF 2.0 Extensions | Procedural Texture / Grain | Typical Use Cases |
|---|---|---|---|
| `brushed-silver` | `metalness: 0.90`, `roughness: 0.26`, `anisotropy: 0.58` (`KHR_materials_anisotropy`) | Directional linear micro-grain ORM + bump | Unibody laptops, CNC aluminum housings, audio gear |
| `anodized-aluminum` | `metalness: 0.84`, `roughness: 0.34`, `anisotropy: 0.25` | Fine bead-blasted isotropic ORM noise | Camera bodies, drone clamps, phone frames, tools |
| `chrome` | `metalness: 1.00`, `roughness: 0.08`, `clearcoat: 0.3` | Smooth mirror finish | Fasteners, pistons, tubular modernist frames, trim |
| `brass` | `metalness: 0.95`, `roughness: 0.24` | Subtle turned radial/linear ORM grain | Vintage instruments, valves, electrical contacts, lamps |
| `cast-iron` | `metalness: 0.62`, `roughness: 0.64` | Micro-pitted isotropic cast grain ORM + bump | Bistro/workshop chairs, machine bases, cookware, vises |
| `raw-steel` | `metalness: 0.88`, `roughness: 0.32`, `anisotropy: 0.35` | Subtle mill-scale directional ORM | Blades, springs, brackets, shafts, industrial hardware |
| `carbon-fiber` | `metalness: 0.18`, `roughness: 0.38`, `clearcoat: 0.75` (`KHR_materials_clearcoat`) | 2×2 twill weave albedo + ORM | Drone frames, tripod tubes, motorsport/sporting shells |
| `matte-polymer` | `metalness: 0.02`, `roughness: 0.68` | Fine injection-molded EDM texture | Keycaps, ABS enclosures, grips, battery packs |
| `gloss-polymer` | `metalness: 0.04`, `roughness: 0.18`, `clearcoat: 0.6` | Smooth glossy finish | Consumer shells, indicator bezels, protective caps |
| `tpu-rubber` | `metalness: 0.00`, `roughness: 0.88` | Matte elastomer micro-pebble ORM | Anti-slip feet, floor glides, tires, strain reliefs, gaskets |
| `coated-glass` | `metalness: 0.10`, `roughness: 0.06`, `clearcoat: 1.0`, `iridescence: 0.55` | Smooth anti-reflective optical tint | Laptop display glass, camera objective lenses, sensors |
| `clear-glass` | `transmission: 0.92`, `ior: 1.50`, `roughness: 0.05`, `thickness: 0.004` | Clean transmissive dielectric (`KHR_materials_transmission`) | Bottles, carafes, watch crystals, bulbs, protective domes |
| `ceramic` | `metalness: 0.02`, `roughness: 0.16`, `clearcoat: 0.85` | Subtle glaze warmth | Mugs, insulators, tableware, sculptural vessels |
| `natural-wood` | `metalness: 0.00`, `roughness: 0.52`, `clearcoat: 0.20` | Procedural growth-ring / fiber grain albedo + ORM | Chair seats, handles, tabletops, speaker cabinets |
| `woven-fabric` | `metalness: 0.00`, `roughness: 0.82`, `sheen: 0.75` (`KHR_materials_sheen`) | Cross-hatch textile weave albedo + ORM | Seat cushions, speaker mesh, straps, soft goods |
| `leather` | `metalness: 0.00`, `roughness: 0.56`, `sheen: 0.25` | Voronoi/cellular pebble grain ORM + bump | Upholstered pads, camera grip wraps, cases |
| `emissive-display` | `roughness: 0.22`, `emissiveIntensity: 1.15` (`KHR_materials_emissive_strength`) | Pairs with `createProceduralGraphic` map | Laptop/instrument screens, OLED status panels, backlit dials |
| `emissive-led` | `roughness: 0.28`, `emissiveIntensity: 2.20` | Solid or radial-glow emissive | Power indicators, status strobes, illuminated rings |

---

## 2. Why Shared ORM + Dual-Runtime Textures Are Mandatory (`three@0.186.1`)

1. **Shared ORM Packing (`metalnessMap === roughnessMap`)**:
   - In `three@0.186.1`, `GLTFExporter.buildMetalRoughTextureAsync` calls `ctx.drawImage(map.image)` whenever `metalnessMap !== roughnessMap`, which crashes in browsers if `.image` is a raw `DataTexture` `{ data, width, height }` object.
   - `src/core/materials.ts` packs Occlusion (`R`), Roughness (`G`), and Metalness (`B`) into **one shared texture instance** assigned to both `material.metalnessMap` and `material.roughnessMap` (`NoColorSpace`), bypassing `buildMetalRoughTextureAsync` completely.
2. **Browser `CanvasTexture` + Headless Node `node:zlib` PNG Polyfill**:
   - `createProceduralTexture` creates an `HTMLCanvasElement`-backed `CanvasTexture` in browsers and uses `src/core/node-gltf-polyfills.ts` (`OffscreenCanvas` + `ImageData` + `node:zlib` PNG `convertToBlob`) in headless Node, embedding identical valid PNG `bufferViews` in `.glb` files with zero native C++ dependencies.

---

## 3. Headless-Safe 2D Surface Graphics (`createProceduralGraphic`)

When an object needs PCB traces, battery labels, gauge dials, watch faces, or screen UI inside `<slug>.ts`, use `createProceduralGraphic(ctx.tracker, width, height, draw)` from `src/core/materials.ts` (never `document.createElement('canvas')`):

```ts
import { createProceduralGraphic } from '../core/materials.ts'

const screenTex = createProceduralGraphic(ctx.tracker, 512, 320, g => {
  g.clear('#0b1220')
  g.strokeRect(16, 16, 480, 288, '#1e3a8a', 2)
  g.drawTicks(256, 160, 92, 104, 24, '#38bdf8', 2)
  g.drawArc(256, 160, 84, -Math.PI * 0.75, Math.PI * 0.35, '#22d3ee', 4)
  g.drawMonoText('SYS READY 100%', 32, 32, '#e2e8f0', 2)
})
```

Available pure-`Uint8ClampedArray` drawing methods on `g`:
- `clear(hexColor)`
- `fillRect(x, y, w, h, hexColor, alpha?)`
- `strokeRect(x, y, w, h, hexColor, lineWidth?)`
- `drawLine(x0, y0, x1, y1, hexColor, lineWidth?)`
- `drawCircle(cx, cy, r, hexColor, fill?, lineWidth?)`
- `drawArc(cx, cy, r, startRad, endRad, hexColor, lineWidth?)`
- `drawTicks(cx, cy, innerR, outerR, count, hexColor, lineWidth?)`
- `drawMonoText(text, x, y, hexColor, scale?)` (built-in 5×7 uppercase/digit/symbol bitmap font)
