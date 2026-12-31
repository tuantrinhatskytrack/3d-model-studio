---
name: threejs-glb-studio
description: >-
  Build procedural 3D objects in Three.js from text prompts or 2D reference images,
  preview and customize PBR materials/textures live in the browser alongside CAD
  Technical Outline and Technical Blueprint exploded views, and export verified
  glTF 2.0 (.glb) assets. Use whenever the user asks to create, model, reconstruct,
  preview, style, explode, or export a 3D object, product, furniture piece, hardware
  assembly, or prop in Three.js or GLB.
---

# Three.js Procedural 3D & GLB Studio

Create any procedural 3D object as a self-contained `ObjectDefinition` plugin inside `src/objects/<slug>.ts`, preview it in **PBR Studio**, **Technical Outline**, and **Technical Blueprint** modes, and export validated `.glb` files.

## Stage 0 — Route Selection

Pick the smallest valid execution slice before acting:

| Request Type | Stages to Run | Scope |
|---|---|---|
| **New 3D Object** (from text, 2D image, or hybrid) | `1 -> 2 -> 3 -> 4 -> 5` | Full decomposition, clarify check, plugin build, live preview, headless GLB verify |
| **Geometry / Proportion Revision** (post-preview tweak) | `3 -> 4 -> 5` | Update `<slug>.ts` keeping `part.id` and `materialSlot.id` stable so `sessionStorage` overrides survive HMR |
| **Material / View / Export Only** | `4 -> 5` | Adjust Studio slot controls or run headless CLI export + verification without rewriting geometry |

## Non-Negotiable Core Invariants

1. **Metric glTF Scale**: Author all 3D coordinates in **meters (`1.0 = 1m`)**. Display nominal dimensions in `mm` via `defaultDimensionsMm`.
2. **Plugin Isolation**: Author object definitions inside `src/objects/<slug>.ts` and register in `src/objects/registry.ts`. Never modify `src/core/` unless extracting shared reusable geometry/kinematic primitives (`src/core/geometry.ts` or `src/core/kinematics.ts`) — never duplicate `addCenteredHydraulicStrut` / `addClevisPedestal` / `addCleanArmorLink` across object plugins.
3. **Managed GPU Tracking & Slot Binding**: Wrap every `BufferGeometry` with `ctx.tracker.g(...)` and obtain every `Material` via `ctx.mat(slotId)` so live Studio edits update finishes without rebuilding geometry.
4. **Headless Node Parity**: Never reference `document`, `window`, or `HTMLCanvasElement` inside `<slug>.ts`. Use `createProceduralGraphic` / `materialSlots` from `src/core/materials.ts` so browser and headless Node `.glb` exports match byte-for-byte.
5. **Clean Edge Topology**: Use `radialSegments >= 28` on smooth cylinders/tubes/lathes and `curveSegments >= 10` on rounded extrusions so `EdgesGeometry(24°)` renders clean CAD creases without facet cobwebs. Never use runtime boolean CSG libraries (sliver triangles break outlines).
6. **Assembled Grounding & Connectivity**: At `explode = 0`, the object rests cleanly at `y = 0` (`groundingMode: 'auto-y0'` default) with all sub-parts physically joined (no unintended floating islands).
7. **Workspace Gates (`AGENTS.md`)**:
   - Default to **`UI-QC-LIGHT`**: run `npx tsc --noEmit`, headless export/verify scripts, and Vite HMR dev preview. **Never run `vite build` or `npm run build`** unless the Owner explicitly requests a build/release check.
   - **Browser Preflight**: Record the chosen browser surface, matching tool (e.g., `orca-cli`), and single target observation in the task record *before* calling any browser tool (`<= 30s` timeout, max 1 same-surface recovery).
   - **Clean UI Copy**: Never add `"Generic model"`, `"Demo"`, `"Sample"`, or approximation disclaimers, and never copy external reference watermarks.
8. **Fresh Model Thumbnails**: After exporting the current GLB for every new or modified model and each affected variant, run `npm run generate:thumbnails -- --object <slug> --force` from the `designs/prototypes/3d-object-studio` directory. Confirm each requested model has an `OK` render log and a fresh 384×288 PNG under `public/thumbnails/<slug>.png`; treat any `SKIP`, `FAIL`, or missing output as incomplete. Inspect the PNG and record visual evidence before marking the model work `COMPLETE`. See [DR-058](../../../../../../decisions/DR-058-studio-thumbnails.md).
9. **Material Preset Previews**: For every new or modified preset in `src/core/materials.ts`, run `npm run generate:material-previews` from the Studio package directory. When adding a preset, add its stable representative color keyed by preset ID in `scripts/material-preview-renderer.html`. Confirm the generated IDs exactly match `MATERIAL_PRESET_DEFAULTS`, and each PNG under `public/material-previews/<preset-id>.png` is transparent RGBA at 128×128. Visually inspect changed/new previews and record evidence before marking the preset work `COMPLETE`. See [DR-059](../../../../../../decisions/DR-059-material-previews.md).

## Stage 1 — Intake & Decomposition (`ObjectBlueprint`)

Before writing Three.js code, produce a concise `ObjectBlueprint` covering:
- **Overall Dimensions (`W × H × D` in `mm`)** anchored to a real-world standard feature or ergonomic norm, plus major mass/negative-space ratios. (For 2D image inputs, apply the 6-step protocol in [clarify-checklist.md](./references/clarify-checklist.md).)
- **Sub-Assembly Hierarchy & Pivots**: Parent-child pivot tree (so hinged lids, arms, or rotating waists/turrets carry child parts), `explodeOffset` vectors (use `explodeSpace: 'world'` inside yaw/tilt pivots so explodes expand globally cleanly), coaxial fastener `guideAnchors`, and `calloutAnchor`s. For articulated assemblies, include a Kinematic & Clearance Ledger per [mechanical-kinematics-rig.md](./references/mechanical-kinematics-rig.md).
- **Generator Mapping**: Assign each part to a `src/core/geometry.ts` primitive (`Extrude`, `HollowLathe`, `CrossSectionLoft`, `BentSheet`, `VariableTube`, or merged array)—never approximate sculpted shells with unblended box/sphere stacks.
- **Material Slots & `technicalRole`**: Map finishes to `materialSlots` and mark outer glass/domes/crystals with `technicalRole: 'transparent-shell'` so Blueprint HLR fill does not hide interior parts.

## Stage 2 — 4-Axis Clarify Gate

Evaluate ambiguity strictly across **4 High-Impact Axes**:
1. **Archetype Identity** (e.g., `"irony chair"` -> industrial cast/forged-iron chair vs conceptual/sculptural chair).
2. **Articulation & Internal Depth** (static exterior shell vs hinged/movable joints and explodable internal sub-assemblies).
3. **Scale / Proportion Class** (only when category spans `> 2x` size/aspect difference).
4. **Primary Material Archetype** (when omitted and category spans distinct finishes like glass vs metal vs wood).

**Question Budget**:
- **0 questions**: When all 4 axes have a clear standard interpretation, state your 3–5 reversible defaults in two lines and proceed directly to Stage 3.
- **1 consolidated turn (`<= 4` items, `(Recommended)` option first)**: When `>= 1` axis has materially distinct outcomes. Use `ask_question` / plain text in user chat, or `orca orchestration ask` (then end turn) when running as a dispatched Orca worker.

## Stage 3 — Plugin Code Generation

1. Consult `src/core/types.ts` for the exact `ObjectDefinition` contract.
2. Author `src/objects/<slug>.ts` using helpers from `../core/geometry.ts`, `../core/kinematics.ts` (for articulated links, sockets, clevises, hydraulic struts, and mirrored shells), and `../core/materials.ts`.
3. Register the exported `ObjectDefinition` in `src/objects/registry.ts`.

## Stage 4 — Live Studio Preview & Customization

Start or reuse the Studio dev server (`npm run dev`) after recording Browser Preflight. Inspect an **Extreme-Pose & Ortho Visual Matrix**:
- **PBR Studio**, **Technical Outline**, and **Technical Blueprint** modes (Orthographic isometric auto-engages in Technical modes; `Finishes` stays hidden outside PBR Studio).
- Inspect `Iso`, `Side` (in-plane with limbs/actuators), `Front`, and `Top` across `min (0%)`, default, and `max (100%)` parameter poses to catch sunken clevises, piston separation, armor/limb collisions, symmetry errors, or floor punctures before finalizing.
- Live per-slot finish/color/roughness/metalness/grain controls, English-only parametric sliders, global `Reset Defaults`, **Explode (`0%–100%`)** with coaxial dashed guides, and **Callouts** (45°-elbow left/right rails).

## Stage 5 — Headless Verification & GLB Export

Run all three deterministic checks before reporting completion (including across all modified variants):
1. Typecheck: `npx tsc --noEmit`
2. Headless GLB export: `node .agents/skills/threejs-glb-studio/scripts/export-glb.mjs --object <slug> --out public/<slug>.glb`
3. Parametric Sweep & GLB verification: `node .agents/skills/threejs-glb-studio/scripts/verify-glb.mjs public/<slug>.glb --object <slug>` (verifies `minY = 0`, `connectivity`, GLB/PNG headers, English-only metadata hygiene, parametric `min/default/max` slider sweeps, `actuatorChecks` stroke/hub rules, and `clevisChecks` surface-proud standoff rules).

## Selective Reference Routing

Load **only** the reference file needed for your active stage:

| When you need... | Read |
|---|---|
| 2D-image reconstruction heuristics, `"irony chair"` clarify rubric, or revision tiering | [clarify-checklist.md](./references/clarify-checklist.md) |
| Rigid-body polar FK, 1-joint actuators, surface-proud clevises, bilateral symmetry & waist pivots | [mechanical-kinematics-rig.md](./references/mechanical-kinematics-rig.md) |
| Lofting, bent sheets, Bishop-frame tapered tubes, hollow lathes, arrays, or CSG-free cutouts | [geometry-patterns.md](./references/geometry-patterns.md) |
| 18 PBR material presets, ORM texture rules, glass/fabric channels, or 2D dial/screen graphics | [material-presets.md](./references/material-presets.md) |
| Explode spaces, coaxial `guideAnchors`, `technicalRole` glass HLR, smooth-normal hulls, or callouts | [blueprint-outline-rig.md](./references/blueprint-outline-rig.md) |
| CLI headless `.glb` generation & verification wrappers | [export-glb.mjs](./scripts/export-glb.mjs), [verify-glb.mjs](./scripts/verify-glb.mjs) |
