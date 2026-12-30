# Architecture, Geometry & Lighting — SkyTrack Frosted Ref

## 1. Hybrid Platform Anatomy

Build decks with `buildFrostedRefPlatform(...)` patterns (see `src/objects/skytrack-pipeline-frosted-ref.ts`). Never place vents or badges behind vertical frosted glass.

### Vertical Layer Stack (bottom `y = 0` to `topY`)

| Layer | Purpose | Desktop (`46mm`) | Mobile (`36mm`) | Launch Pad (`28mm`) |
|---|---|---|---|---|
| 1. Undercut foot plinth | Recessed `10mm` narrower on X/Z so bottom edge casts a crisp dark shadow line | `3.8mm` | `3.2mm` | `2.8mm` |
| 2. Bottom dark groove | Recessed `3.5mm` narrower (`internal-pcb-dark`), separates lower lip from outer band | `1.4mm` | `1.2mm` | `1.0mm` |
| 3. Exposed gunmetal band | Full `width × depth`, `cornerR = 4.5mm`, hollow perimeter wall (`3.6mm` thick) + `4mm` floor slab | `~25mm` | `~18.4mm` | `~17mm` |
| 4. Gasket seam lip | Thin dark rim (`internal-pcb-dark`, `0.6mm` smaller) seating the frosted cap | `1.2mm` | `1.0mm` | `0.8mm` |
| 5. Hollow frosted cap | 5-sided `platform-frosted-shell`: vertical hollow skirt (`2.5mm` wall) + thin top sheet (`lidThickness`) | `14.5mm` (`3.2mm` top) | `12.0mm` (`3.0mm` top) | `6.4mm` (`2.5mm` top) |
| 6. Internal rim step | Optional inset gunmetal collar (`12–15mm` inset) inside frosted cap to reveal crisp clear corner pockets | `15mm` inset | `12mm` inset | omitted |
| 7. Corner fasteners | Stainless hex cap (`r=3mm`) + dark socket (`r=1.3mm`) on top; translucent boss (`r=4mm`) + silver pin (`r=1.2mm`) dropping inside clear overhang corner | `10mm` from edge | `10mm` from edge | `10mm` from edge (no boss) |

### Exposed Vent Rules (`vent-slot-dark`, `#06080d`)

- **Desktop / dense compute deck (`mode: 'desktop'`):** `2×10` angled (`16°`) vertical cooling louvers on `±X` outer walls (leaving `≥48mm` center gap clear for conduits) + `4` horizontal slots (`15.5×6mm`, `21mm` pitch) on `±Z`.
- **Secondary hub (`mode: 'mobile'`):** `4` horizontal slots on `±Z` and `±X` exposed outer walls.
- **Launch pad (`mode: 'pad'`):** `4` horizontal slots on `±Z` only (`±X` completely clean).
- Place front accent status pills (`44×6×2.8mm`) flush on the **exposed gunmetal band** (`+Z` face), centered vertically on `metalBandH`.

### Internal Hardware Bay (Desktop / Mobile)

- Keep `≥1–2.5mm` vertical clearance beneath the top frosted lid.
- Use `buildPcbTraceTexture` (`1024px`, 45° routed copper/silver traces + violet/cyan bus strips) on the PCB base slab.
- Desktop bay: `14` brushed aluminum heatsink fins (`2.2mm` wide, `5.5mm` pitch, `11mm` tall), brushed aluminum CPU block, `3×4` secondary IC chips, `3` aluminum busbars.
- Mobile / Pad bay: subtle structural cross-ribs + `4` corner silver blocks so the frosted rim shows authentic depth.

## 2. Twin-Rail Anodized Conduits

- Use `createRibbonStripFromPoints(tracker, pts, width, height, rightOffset, upOffset)` with verified **outward CCW winding** (`+localUp` top normals, never inverted downward normals!).
- Cross-section stack:
  - Solid gunmetal base: `44×15mm` (`conduit-gunmetal`).
  - Glossy dark inner track: `34×2mm` at `upOffset: +7.0mm` (`conduit-frosted-track`).
  - Twin aluminum outer walls: `5×4mm` at `rightOffset: ±19.5mm`, `upOffset: +8.5mm`.
  - Twin continuous LED rails: `2.0×3.3mm` at `rightOffset: ±17.2mm`, `upOffset: +9.15mm` (`rail-led-cyan` / `rail-led-violet`).
  - Raised beveled chevrons (`createChevronArrowGeometry`, `24×26×3.4mm`) oriented on `(right, trueUp, tangent)`.
- Seat conduit endpoints cleanly into the **exposed gunmetal chassis band** (`4mm` inset inside outer edge), never floating against the frosted cap.

## 3. True-RGBA Transparent Decals & Brand Emblem

- **Top overlays (`deck-decal-plate`):** author via `createProceduralTexture(tracker, 1024, 1024, (buf, w, h) => { buf.fill(0); ... }, THREE.SRGBColorSpace)`. Draw subtle drafting grid (`alpha ≈ 42/255`), crisp slate hairlines (`alpha ≈ 175–220/255`), violet L-brackets, and stencil unit codes (`01`, `02`). Leave ~95% of pixels strictly `alpha = 0` so the internal bay shines straight through.
- **Launch pad overlay (`helipad-decal-plate`):** `2048×2048`, cool light grey `#e4e8ef`, outer violet arcs, inner cyan arcs, `72/12` ticks, `4` cardinal dots, `PAD//H`, compact `03` (`scale 10`). Inset the decal plane `22mm` (`width - 0.022`) so the translucent frosted rim and corner screws stay exposed around the entire perimeter.
- **SkyTrack emblem reuse:** import and call `buildSkyTrackWingShapes(tileSize)` directly from `src/objects/companion-bot.ts`. Lay flat (`rotation.x = -Math.PI / 2`) at `(0, padTopY + 0.0005, 0)` with rounded `#9c7ff7` tile (`0.9mm` + bevel) and `4` pearl-white `#f5f7fc` wings (`0.55mm` + `0.16mm` stagger).

## 4. Hover Link & Telemetry Rings

- Laser-slim cyan uplink thread (`top 0.9mm`, `bottom 1.5mm`, `rail-led-cyan`) anchored dead-center at `(0, 0)`.
- Asymmetric dual rings (`createSegmentedAnnulusGeometry`, `64` segments):
  - Lower cyan ring: thinner (`39.0 / 37.2mm`, `1.6mm` tall) at `28%` hover height.
  - Upper violet ring: bolder (`29.0 / 24.6mm`, `3.0mm` tall) at `62%` hover height.

## 5. Studio Lighting Rig (Cycles & WebGL Parity)

Scale all light offsets & energies by object bounding radius `r` (`e_scale = max(0.02, r * r * 2.5)`):

| Light | Three.js Offset | Energy (Cycles) | Size (X × Y) | Color | Spread |
|---|---|---|---|---|---|
| `Key_Softbox` | `(-2.4r, 3.4r, 1.5r)` | `17.0 × e_scale` | `2.4r × 1.8r` | `(1.0, 0.99, 0.98)` | `74°` |
| `Fill_Softbox` | `(2.3r, 1.8r, 1.1r)` | `4.5 × e_scale` | `2.8r × 2.0r` | `(0.92, 0.96, 1.0)` | `115°` |
| `Rim_Back_Left` | `(-2.2r, 2.2r, -2.5r)` | `3.0 × e_scale` | `2.0r × 1.4r` | `(0.86, 0.90, 1.0)` | `92°` |
| `Rim_Back_Right` | `(2.3r, 2.1r, -2.4r)` | `3.5 × e_scale` | `2.0r × 1.4r` | `(0.90, 0.86, 1.0)` | `92°` |

- **World ambient:** `#e8edf5`, strength `0.50`.
- **Floor:** `#edf0f5`, `Roughness 0.68`, `Specular IOR Level 0.24` (`is_shadow_catcher = True` when `transparentBg: true`).
- **Color management:** `AgX` + `AgX - Medium High Contrast`, `exposure: 0.0`, `gamma: 1.0`, `adaptive_threshold: 0.015`, `OpenImageDenoise`.
- **Blender 5.2 Fog Glow Compositor:** check `scene.compositing_node_group` *before* deprecated `scene.use_nodes`. Use `CompositorNodeGlare` (`Type='Fog Glow'`, `Quality='High'`, `Threshold=0.9`, `Size=0.32`, `Strength=0.16`, `Saturation=1.15`) linked to `NodeGroupOutput`.
- **WebGL parity (`StudioViewer.tsx`):** hide grid, `dirLight` at `(-2.4r, 3.4r, 1.5r)`, `fillLight` at `(2.3r, 1.8r, 1.1r)`, shadow frustum `±1.35r`, `normalBias: 0.0004`.
