---
name: skytrack-frosted-ref-style
description: >-
  Create new procedural Three.js 3D models and architecture dioramas in
  3D Object Studio matching the photoreal frosted-polycarbonate material system,
  hybrid anodized-chassis platform anatomy, violet/cyan accent discipline,
  softbox lighting, and Blender 5.2 Cycles rendering pipeline established by
  `SkyTrack Pipeline (Frosted Ref)`. Use when building a new object, platform,
  prop, or diorama in this frosted-glass hardware aesthetic or reproducing its
  WebGL and Cycles materials.
---

# SkyTrack Frosted Ref 3D Style

Package the exact material recipe, hybrid CAD anatomy, lighting rig, and dual WebGL + Blender 5.2 Cycles pipeline proven on `skytrack-pipeline-frosted-ref` (`designs/prototypes/3d-object-studio/src/objects/skytrack-pipeline-frosted-ref.ts`).

Use alongside [threejs-glb-studio](../threejs-glb-studio/SKILL.md) for general plugin registration, metric scaling, explode/blueprint hygiene, and headless GLB checks.

## When to Use

- Building a new 3D hardware object, modular deck, sensor prop, or system diorama that must match the SkyTrack **Frosted Ref** visual language (satin anodized gunmetal + clear frosted polycarbonate caps + exposed machined vents + violet/cyan signal accents + crisp brushed aluminum internals).
- Styling an existing object inside `designs/prototypes/3d-object-studio` for photoreal **Blender 5.2 Cycles** renders while keeping the live **Three.js WebGL** viewport artifact-free.
- Adding Cycles-safe decals, translucent UI overlays, twin-rail LED conduits, or reused brand emblems.

## Style DNA (Non-Negotiable Invariants)

1. **Color Discipline**:
   - Body metals: cool satin anodized gunmetal (`#2d3340` in WebGL, `#525c6c` in Cycles) and brushed silver internals (`#c8d2e2`).
   - Frosted caps/bezels: neutral cool ice (`#8f9bad`–`#dbe3f0`), never tinted opaque grey or milky white.
   - Accents (only two): **Violet** (`#7354d7` / `#7c49e0` / `#9c7ff7`) and **Cyan** (`#38bdf8` / `#69dafa`), plus tiny optional functional LED green (`#4ade80`) strictly for status indicators.
   - Backdrop: clean studio neutral (`#eef0f4` / `#edf0f5` floor).
2. **Hybrid Platform Anatomy (Never Bury Vents Behind Glass)**:
   - Lower ~65–72% of every deck is **exposed satin-gunmetal** with an undercut foot plinth (`minY = 0`), thin dark bottom groove, crisp `4.5mm` rounded corners, unoccluded vent slots/louvers, and flush front accent pill.
   - Upper ~28–35% is a **hollow 5-sided frosted polycarbonate cap** seated over a thin dark gasket seam, revealing recessed inner metal rims, PCB/heatsink bays, and corner socket screws with translucent standoff bosses and silver pins.
3. **WebGL vs Cycles Material Split**:
   - Keep exact slot IDs from [material-tokens.md](./references/material-tokens.md) so `scripts/render-cycles.py` applies exact shader rules (stripping Blender `.001` suffixes) before fuzzy fallbacks.
   - **Thin overlapping CAD shells** (e.g., drone prop guards and propellers) MUST use `transmission: 0.0, opacity: 0.78` in WebGL to avoid single-pass zebra artifacts; Cycles automatically upgrades `drone-prop-frosted` back to `Transmission Weight: 0.42`.
4. **True-RGBA Procedural Decals**:
   - Build transparent top overlays (`deck-decal-plate`, `helipad-decal-plate`) with **pure RGBA `createProceduralTexture(..., THREE.SRGBColorSpace)`** (`buf.fill(0)` background). Never chroma-key with `hexToRgb()` (returns linear RGB, not sRGB).
   - Keep `willReadFrequently: true` on 2D procedural canvases inside `src/core/materials.ts` so Chromium does not evict backing stores during `GLTFExporter`.
5. **Camera & Render Defaults**:
   - **Still hero (isometric technical):** `Ortho`, `azimuthDeg: 43`, `elevationDeg: 29`, `Auto-Frame: true` (`~86%` fill).
   - **360° Turntable / video:** `Persp` (`fovDeg: 36`) so rotating edges converge naturally without reverse-perspective trapezoid illusion.
   - **Cycles:** `exposure: 0.0`, `AgX - Medium High Contrast`, OpenImageDenoise, `ShadowRay:Transparent` on frosted lids/bezels/mouse, optional Blender 5.2 `Fog Glow` compositor.
6. **Workspace Gates**:
   - Follow `UI-QC-LIGHT`: typecheck (`tsc --noEmit`), headless GLB export, `check-frosted-ref.ts` (or object audit), and live Vite dev preview. Do not run `vite build` / `npm run build` unless explicitly requested.
   - Never overwrite existing diorama variants when creating a new design iteration.
   - Keep all `ObjectDefinition` metadata (`name`, `label`, `param.label`, `materialSlot.label`) in English.

## Workflow

1. **Plan & Decompose**: Choose dimensions in meters (`1.0 = 1m`), identify exposed metal bands vs frosted polycarbonate caps vs brushed-silver internal bays vs accent LEDs.
2. **Copy/Bind Exact Material Slots**: Paste the required slot IDs from [material-tokens.md](./references/material-tokens.md) into `src/objects/<slug>.ts`. If adding a brand-new frosted/emissive slot name, add its exact rule in `scripts/render-cycles.py` (`EXACT_MATERIAL_VALUES` or `EXACT_EMISSIVE_RULES`).
3. **Construct Geometry**: Follow the exact ratios, hollow `createSharpFrameGeometry` walls, exposed vent patterns, twin-rail CCW conduit helper, and logo reuse in [architecture-and-lighting.md](./references/architecture-and-lighting.md).
4. **Register & Match Lighting**: Register in `src/objects/registry.ts`. If the object should use the Frosted Ref WebGL softbox rig (`dirLight` at `(-2.4r, 3.4r, 1.5r)`, `normalBias: 0.0004`, `#f1f5f8 -> #d9dbe1` backdrop, hidden grid), mirror the object-scoped preset in `src/core/StudioViewer.tsx`.
5. **Verify WebGL + Cycles**:
   - Run `npx --prefix designs/prototypes/3d-object-studio tsc --noEmit`.
   - Export GLB: `npx --prefix designs/prototypes/3d-object-studio tsx scripts/generate-glb.ts --object <slug>`.
   - Audit geometry/materials (reference: `scripts/check-frosted-ref.ts`).
   - Run a fast Cycles check (`1248×832` or `1280×800`, `64 spp`, Metal GPU) before committing to `1920px–2.5K` stills or `60f–72f` turntables. Inspect close-ups of corners, vents, decals, and UI screens per [gotchas-and-checks.md](./references/gotchas-and-checks.md).

## Reference Files

| When you need... | Read |
|---|---|
| Exact WebGL `materialSlots` + Blender 5.2 Cycles exact rules & shadow-ray trick | [material-tokens.md](./references/material-tokens.md) |
| Hybrid platform ratios, vents/louvers, twin-rail conduits, RGBA decals, logo reuse, softbox & Fog Glow rig | [architecture-and-lighting.md](./references/architecture-and-lighting.md) |
| Known bugs (canvas eviction, WebGL transmission zebra, chroma-key linear bug, ffmpeg SAR squish, Ortho illusion, Metal OOM) & verify commands | [gotchas-and-checks.md](./references/gotchas-and-checks.md) |

## Source-of-Truth Files

- Object plugin: `designs/prototypes/3d-object-studio/src/objects/skytrack-pipeline-frosted-ref.ts`
- Shared SkyTrack emblem helper: `buildSkyTrackWingShapes` in `designs/prototypes/3d-object-studio/src/objects/companion-bot.ts`
- Cycles renderer: `designs/prototypes/3d-object-studio/scripts/render-cycles.py`
- Cycles middleware & exports: `designs/prototypes/3d-object-studio/scripts/cycles-middleware.ts`
- Cycles client & Auto-Frame: `designs/prototypes/3d-object-studio/src/core/cycles-client.ts`
- Procedural canvas builder: `designs/prototypes/3d-object-studio/src/core/materials.ts`
- Audit script: `designs/prototypes/3d-object-studio/scripts/check-frosted-ref.ts`
