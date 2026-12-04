# Clarify Rubric, Single-Image Reconstruction & Revision Protocol

Read during **Stage 1–2** when decomposing a 2D reference image, handling an ambiguous text prompt, or iterating after user visual feedback.

---

## 1. The 4-Axis Clarify Rubric

Never ask granular implementation trivia (exact bevel float, polygon count, hex codes) when standard industrial defaults work. Trigger a clarify turn **only** when one or more of these 4 axes would materially change the model:

| Axis | Trigger Condition | Compact Question Pattern (`(Recommended)` first) |
|---|---|---|
| **1. Archetype Identity** | Lexical pun/typo, broad noun, or conflicting style cues | *"Which chair direction should we build? 1. `(Recommended)` Industrial forged/cast-iron workshop chair, 2. Postmodern sculptural 'ironic' accent chair."* |
| **2. Articulation & Internal Depth** | Unclear whether object needs moving joints or internal exploded sub-assemblies | *"Should the assembly include internal sub-parts (PCB/battery/optics) for exploded Blueprint view? 1. `(Recommended)` Full internal + hinged lid assembly, 2. Exterior shell + hinge only."* |
| **3. Scale / Proportion Class** | Category spans `> 2x` physical scale or aspect ratio without context | *"Target form factor? 1. `(Recommended)` 14-inch compact laptop (312×221×15.5 mm), 2. 16-inch workstation."* |
| **4. Primary Material Archetype** | Finish omitted on an object whose identity depends on material family | *"Primary body finish? 1. `(Recommended)` Brushed anodized silver aluminum, 2. Matte space-black alloy, 3. Raw cast iron."* |

### Worked Example: `"Create a irony chair"`
- **Why it triggers Axis 1**: `"irony"` can mean *made of iron* (wrought/cast-iron café or Tolix/bistro chair) or *conceptually ironic* (postmodern silhouette).
- **Correct Action**: Ask **one** consolidated turn covering Axis 1 (iron-material industrial chair vs conceptual ironic chair) + optional cushion/armrest preference, putting `(Recommended) Cast/forged-iron industrial bistro chair with curved sheet backrest and contoured seat` first. Once answered, build immediately without a second question round.

### Channel Rule
- **Interactive User Session**: Use `ask_question` (structured choices) or a short bulleted message (`<= 4` items).
- **Dispatched Orca Worker**: Run `orca orchestration ask --from <session> --question "..."` and **end your turn immediately**; never invoke local interactive UI prompts inside a headless worker dispatch.

---

## 2. 6-Step Single-Image-to-3D Reconstruction Protocol

A single 2D image collapses depth and hides ~50% of surfaces. Follow all 6 steps in order before writing `<slug>.ts`:

### Step 1 — Select One Metric Standard Anchor
Identify one known real-world component visible in the image to lock absolute meter scale:
- **Electronics**: USB-C port (`8.4 × 2.6 mm`), full-size keycap pitch (`19.05 mm`), 3.5 mm jack, SD slot (`24 × 2.1 mm`), 18650 cell (`Ø18 × 65 mm`).
- **Optics / Hardware**: M3/M4/M5 socket head (`Ø5.5 / 7.0 / 8.5 mm`), 58/67/77 mm lens thread, 1/4"-20 tripod boss (`Ø6.35 mm`).
- **Furniture / Lighting / Vessels**: Standard dining/bistro seat height (`440–460 mm`), desk height (`730–750 mm`), E26 bulb base (`Ø26 mm`), 355 ml can (`Ø66 × 122 mm`).
- Compute `mmPerPixel` at the anchor plane and derive overall `W × H × D (mm)`.

### Step 2 — Write a Pre-Code Proportion Table
Measure pixel ratios on the image and write a brief numeric table before coding:
- Overall `[Width, Height, Depth]` in `mm` and primary aspect ratios (`W:H`, `D:W`).
- Major vertical/horizontal mass splits (e.g.,Seat height `53% H`, Backrest rise `47% H`, Seat thickness `2.5% H`, Leg splay `7°`).
- Negative-space ratios (aperture diameter `% W`, under-frame ground clearance `% H`, slot spacing).

### Step 3 — Compensate for `3/4`-View Perspective Foreshortening
Product photos are usually shot at `25°–45°` azimuth and `15°–30°` elevation:
- A receding depth face subtends roughly `apparentWidth ≈ trueDepth * sin(azimuth)` in 2D pixels (`0.50x–0.70x` foreshortening).
- **Never** copy raw 2D pixel width of a foreshortened side face as `Depth`; divide by estimated `sin(azimuth)` and cross-check against category ergonomic norms so objects do not turn out squashed shallow.

### Step 4 — Infer Occluded Back, Underside & Joinery Cleanly
- **Symmetry Default**: Enforce bilateral (`±X`) or radial symmetry unless asymmetric ports, grips, or controls are visible or domain-standard (e.g., camera grip on right side).
- **Structural Closure**: Close all back panels, underside cavities, hinge barrels, and mounting bosses. Never leave open single-sided back faces.
- **Ground Contact (`y = 0`)**: Add realistic floor glides, rubber feet, cleats, base rings, or tires so the resting assembly contacts `y = 0` cleanly.
- **Kinematic & Clearance Ledger (for articulated/mecha objects)**: Before coding limbs or pistons, write a brief numeric table covering: `(1)` constant bone lengths and joint angle ranges (`0%..100%`), `(2)` hip/shoulder/pauldron socket Z/X clearances against neighboring limbs, `(3)` per-actuator `[minSpan, maxSpan]`, `fixedSleeveLen/fixedRodLen`, and `standoff >= halfH + bodyRadius * 1.25`.
- **English-Only Studio UI Metadata**: Keep all `param.label`, `part.label`, and `materialSlot.label` strings strictly in clean technical English (no bilingual parenthetical translations).
- **Explicit Inference Note**: Label inferred rear/internal details briefly in your handoff summary rather than claiming unseen photo facts.

### Step 5 — Map Every Form to a Proper Generator (No "Primitive Soup")
Assign each part in `ObjectBlueprint` to the matching `src/core/geometry.ts` builder:
- Sculpted / compound-curved shell or ergonomic grip -> `createCrossSectionLoft`
- Curved sheet backrest, contoured pan, or visor -> `createBentSheetGeometry`
- Curved/splayed tubular leg, gooseneck, or cable -> `createVariableTubeGeometry` (Bishop frames)
- Turned vessel, lens barrel, knob, or cup -> `createHollowLatheGeometry` / `LatheGeometry`
- Machined plate or housing with cutouts -> `createRoundedExtrudeBox` / `ExtrudeGeometry` + `shape.holes`
- Repeated keys, fins, rivets, or louvers -> `createGridArray` / `createLinearArray` / `createRadialArray`

### Step 6 — Camera-Matched Extreme-Pose Multi-View Self-Audit (Stage 4)
In `3d-object-studio`, inspect your render across **both default and extreme slider poses (`0%`, default, `100%`)**:
1. **Reference-Matched Angle** (`PBR Studio`) -> check outer silhouette, finish response, and negative spaces.
2. **Technical Outline & Technical Blueprint Ortho Views (`Iso`, `Front`, `Side` in-plane with limbs/actuators, `Top`)**:
   - Check in-plane `Side` / limb-axis views at `0%` and `100%` extension: verify zero floating/detached pistons, zero rods poking past clevises, zero buried clevis eyes, zero rubber limb stretching, and zero foot heel puncture below `y = 0`.
   - Check `Top` / `Front` views: verify mirror symmetry (`±X`) and armor-to-limb clearance (e.g., pauldrons behind front manipulators, rotated waist clearances).
3. **Multi-Variant Parity**: When maintaining multiple versions of an assembly (e.g., `V1` and `V2`), propagate structural, kinematic, and UI parameter fixes identically across every active variant unless scoped otherwise.

---

## 3. Post-Preview Visual Revision Tiers

When the user reviews the Studio preview and asks for changes:

1. **Tier 1 — Live Studio Slot / Param Adjustments (No Code Rewrite)**:
   - Finish presets, hex colors, metalness/roughness, grain scale, and declared `params` sliders update live in `3d-object-studio` and persist in `sessionStorage` keyed by `objectId + slotId/paramId`.
   - Only edit `<slug>.ts` if the user asks to bake new defaults permanently.
2. **Tier 2 — Dimensional / Profile Tuning**:
   - Edit dimensional constants, station profiles, or spline control points in `<slug>.ts`.
   - **Keep all existing `part.id` and `materialSlot.id` strings unchanged** so Vite HMR reloads geometry without wiping the user's live `sessionStorage` material customizations.
3. **Tier 3 — Silhouette / Archetype Mismatch (`"doesn't look like it"`)**:
   - Stop tweaking minor numbers. Re-run Step 2 (Proportion Table) and Step 5 (Generator Mapping) against the user's feedback, replacing primitive approximations with `createCrossSectionLoft` / `createBentSheetGeometry` / `createHollowLatheGeometry` as needed.
