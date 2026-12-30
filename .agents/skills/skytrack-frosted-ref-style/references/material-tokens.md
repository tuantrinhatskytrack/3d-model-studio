# Material Tokens — SkyTrack Frosted Ref

Exact slot definitions taken from `designs/prototypes/3d-object-studio/src/objects/skytrack-pipeline-frosted-ref.ts` and `designs/prototypes/3d-object-studio/scripts/render-cycles.py`.

Reuse these exact `id` values in new `ObjectDefinition.materialSlots` so Blender 5.2 Cycles hits exact rules (after stripping `.001` duplicate suffixes) instead of fuzzy fallbacks.

## 1. Frosted Polycarbonate, Glass & Ceramic Shells

| Slot ID | Preset (WebGL) | WebGL Color | Metal / Rough | Transm. / IOR / Thick | Clearcoat | Opacity | Cycles Override (`EXACT_MATERIAL_VALUES`) |
|---|---|---|---|---|---|---|---|
| `platform-frosted-shell` | `clear-glass` | `#8f9bad` | `0.0 / 0.11` | `0.88 / 1.49 / 0.0032` | `0.35 / 0.08` | `1.0` | `Base #dbe3f0`, `Transm 0.90`, `Rough 0.095`, `IOR 1.32`, `Coat 0.55 / 0.04`, `SpecIOR 0.52` + **ShadowRay:Transparent** |
| `bezel-frosted-glass` | `clear-glass` | `#c2ccdc` | `0.0 / 0.13` | `0.85 / 1.49 / 0.012` | `0.65 / 0.05` | `1.0` | `Transm 0.88`, `Rough 0.11`, `IOR 1.32`, `Coat 0.65 / 0.04` + **ShadowRay:Transparent** |
| `mouse-frosted-shell` | `clear-glass` | `#dfe5f0` | `0.0 / 0.16` | `0.56 / 1.49 / 0.006` | `0.72 / -` | `1.0` | `Transm 0.56`, `Rough 0.16`, `IOR 1.49`, `Coat 0.72` + **ShadowRay:Transparent** |
| `pad-surface-white` | `matte-polymer` | `#e4e8ef` | `0.0 / 0.36` | `0.0 / - / -` | `0.18 / 0.14` | `1.0` | `Transm 0.0`, `Rough 0.36`, `Coat 0.18` |
| `drone-prop-frosted` | `matte-polymer` | `#edf1f6` | `0.0 / 0.31` | **`0.0`** (WebGL safe!) | `0.38 / 0.14` | **`0.78`** | `Transm 0.42`, `Rough 0.31`, `IOR 1.46`, `Coat 0.40` |
| `drone-lens-dark` | `coated-glass` | `#101622` | `0.12 / 0.08` | `0.08 / - / -` | `0.80 / -` | `1.0` | `Transm 0.08`, `Rough 0.08`, `Coat 0.80` |
| `uplink-column-glass` | `clear-glass` | `#cbd5e1` | `0.0 / 0.24` | `0.68 / 1.49 / -` | `-` | `0.32` | `Transm 0.72`, `Rough 0.24`, `IOR 1.49` |

## 2. Anodized Metals, Internals & Hardware

| Slot ID | Preset | WebGL Color | Metal / Rough | Clearcoat | Cycles Override |
|---|---|---|---|---|---|
| `chassis-gunmetal` | `anodized-aluminum` | `#2d3340` | `0.76 / 0.28` | `-` | `Base #525c6c`, `Metal 0.72`, `Rough 0.30`, `Coat 0.14 / 0.18` |
| `conduit-gunmetal` | `anodized-aluminum` | `#1b202c` | `0.84 / 0.22` | `-` | fuzzy metal (`SpecIOR 0.55`, `Coat 0.18 / 0.12`) |
| `conduit-frosted-track` | `gloss-polymer` | `#0b0f1a` | `0.65 / 0.12` | `0.78 / 0.06` | `Transm 0.0`, `Metal 0.65`, `Rough 0.12`, `Coat 0.78 / 0.06` |
| `internal-metal-silver` | `brushed-silver` | `#c8d2e2` | `0.90 / 0.20` | `-` | fuzzy metal |
| `internal-pcb-dark` | `matte-polymer` | `#182030` | `0.18 / 0.44` | `-` | preserved |
| `vent-slot-dark` *(inline)* | standard | `#06080d` | `0.06 / 0.88` | `-` | preserved (matte pitch-dark cavity) |
| `keycap-light` | `matte-polymer` | `#9aa3b2` | `0.02 / 0.34` | `-` | preserved |
| `keycap-dark` | `matte-polymer` | `#12161f` | `0.14 / 0.36` | `-` | preserved |
| `phone-body-dark` | `anodized-aluminum` | `#191d2a` | `0.55 / 0.28` | `-` | preserved |
| `drone-shell-white` | `matte-polymer` | `#e9edf3` | `0.02 / 0.29` | `0.32` | preserved |
| `drone-graphite` | `matte-polymer` | `#242934` | `0.12 / 0.34` | `-` | preserved |

## 3. Accents, Emissives & Brand Emblem

| Slot / Material Name | Preset | Color | Emissive | WebGL Intensity | Cycles `Emission Strength` | Notes |
|---|---|---|---|---|---|---|
| `dial-violet` | `gloss-polymer` | `#583bb8` | none | `0.0` | `0.0` (`Rough 0.23`, `Coat 0.38`) | Non-emissive knurled control |
| `drone-gimbal-violet` | `gloss-polymer` | `#8b72d6` | none | `0.0` | preserved | Trim |
| `skytrack-logo-violet` *(inline)* | physical | `#9c7ff7` | none | `0.0` | preserved (`Rough 0.26`, `Coat 0.42`) | Rounded emblem tile |
| `skytrack-logo-pearl` *(inline)* | physical | `#f5f7fc` | none | `0.0` | preserved (`Rough 0.22`, `Coat 0.35`) | Crossed 4 bevel wings |
| `accent-violet` | `gloss-polymer` | `#7354d7` | `#6d39d6` | `0.12` | `0.35` (`Coat 0.58`, `Rough 0.18`) | Corner beacons / front pills |
| `accent-cyan` | `gloss-polymer` | `#38bdf8` | `#0ea5e9` | `0.28` | `0.35` (`Coat 0.58`, `Rough 0.18`) | Mobile front pill |
| `rail-led-cyan` | `emissive-led` | `#69dafa` | `#38bdf8` | `0.72` | `1.35` | Avoid >1.8 or AgX clips to white |
| `rail-led-violet` | `emissive-led` | `#8865ef` | `#7c49e0` | `0.72` | `1.65` | Upper hover ring & loop rails |
| `drone-led-green` *(inline)* | standard | `#4ade80` | `#22c55e` | `1.40` | `1.30` | Battery status bar only |
| `stream-violet` | `emissive-led` | `#7c49e0` | `#6d28d9` | `0.34` | `1.15` (`Coat 0.72`, `Rough 0.12`) | Raised conduit chevrons |
| `stream-cyan` | `emissive-led` | `#38bdf8` | `#0ea5e9` | `0.34` | `1.15` (`Coat 0.72`, `Rough 0.12`) | Return loop chevrons |
| `emissive-screen-monitor` | bound from `screen-display` | `#0c1020` | `#ffffff` | `0.95` | `1.25` (linked from Base Color) | 1024×576 HUD |
| `emissive-screen-mobile` | bound from `screen-display` | `#0c1020` | `#ffffff` | `1.05` | `1.35` (linked from Base Color) | 512×1024 HUD |
| `emissive-screen-chip-v` / `-c` | bound from `screen-display` | `#0c1020` | `#ffffff` | `0.90` | `1.15` (linked from Base Color) | Telemetry chips |

## 4. Decal Plates (`EXACT_DECAL_RULES`)

| Material Name | WebGL Setup | Cycles Override |
|---|---|---|
| `deck-decal-plate` | `MeshPhysicalMaterial`, `map: RGBA createProceduralTexture(SRGB)`, `transparent: true`, `opacity: 0.92`, `depthWrite: false`, `polygonOffset: -1/-1` | `Coat Weight: 0.12`, `Roughness: 0.40`, preserves linked `Base Color` + `Alpha` |
| `helipad-decal-plate` | Same, inset `22mm` (`width - 0.022`) so frosted acrylic rim & corner screws sit exposed outside graphic | `Coat Weight: 0.12`, `Roughness: 0.40`, preserves linked `Base Color` + `Alpha` |

## 5. Shadow-Ray Transparent Glass Trick (Cycles Only)

Without this shader node setup, frosted lids cast opaque dark shadows into the hollow cavity and hide the PCB/heatsink bay completely:

```
Light Path [Is Shadow Ray] ──► Mix Shader [Fac]
Principled BSDF [BSDF]     ──► Mix Shader [1]
Transparent BSDF (#f0f5fc) ──► Mix Shader [2]
Mix Shader [Shader]        ──► Material Output [Surface]
```

Applied in `scripts/render-cycles.py` (`attach_transparent_shadow_ray`) on `platform-frosted-shell`, `bezel-frosted-glass`, and `mouse-frosted-shell`.
