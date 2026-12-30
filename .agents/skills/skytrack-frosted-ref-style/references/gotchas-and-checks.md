# Gotchas & Verification Checklist — SkyTrack Frosted Ref

Every issue below occurred during live builds/renders of `skytrack-pipeline-frosted-ref`. Check them proactively on any new Frosted Ref object.

## Known Pitfalls & Exact Fixes

| Symptom | Root Cause | Permanent Fix |
|---|---|---|
| PCB / heatsink invisible under frosted lid (opaque light-grey sticker) | `hexToRgb()` in `materials.ts` reads `THREE.Color.r/g/b` (linear RGB, not sRGB), breaking chroma-key masks, and browser uses `CanvasTexture` | Author decals with pure RGBA `createProceduralTexture(..., THREE.SRGBColorSpace)` (`buf.fill(0)` background). |
| Drone prop guards / thin shells show black-and-white zebra stripes in WebGL | Three.js single-pass `transmissionRenderTarget` cannot refract overlapping `transmission > 0` meshes | Set `transmission: 0.0, opacity: 0.78, preset: 'matte-polymer'` in WebGL; keep `Transmission Weight: 0.42` only in `render-cycles.py`. |
| Exported 5K Cycles PNG loses all UI screens, grids, and helipad decals | Chromium evicted GPU-backed `<canvas>` backing stores under memory pressure; `GLTFExporter` serialized blank `(0,0,0,0)` PNGs | Keep `{ willReadFrequently: true }` on `canvas.getContext('2d', ...)` in `src/core/materials.ts` and full-res `getImageData` pre-export guard in `src/core/cycles-client.ts` (never downsample thin 1–4px grid lines to `16×16`). |
| `4K` Cycles render still looks soft | Studio camera zoomed out (`orthoScale = 1.53` wastes ~82% of pixels on empty floor) | Keep `Auto-Frame` enabled in Cycles (`~86%` fill using exact 8-corner camera-space projection; horizontal diagonal for turntables). |
| Exported `.MP4` video looks squished/stretched horizontally | `ffmpeg` `color=c=#eef0f4` defaults to `320×240` (`4:3`), and `scale2ref` propagates wrong `SAR/DAR` | Read actual PNG dimensions (`readPngSize`), build `color=c=#eef0f4:s=${W}x${H}:r=${fps}`, and enforce `setsar=1` across `.MP4`, `.WebM`, and `.MOV`. |
| Turntable `Ortho` frames look trapezoidal near `0° / 90° / 180° / 270°` | Orthographic parallel edges defeat human perspective expectations (reverse-perspective illusion) | Use **`Persp`** (`fovDeg: 36`) for `360° Turntable` videos; reserve **`Ortho`** for fixed isometric `Still` hero shots (`43°–45°`). |
| Cycles conduit tops look dark/inside-out | Inverted triangle winding on custom `BufferGeometry` strips (`+localUp` normals pointing downward) | Verify outward CCW winding in `createRibbonStripFromPoints` and run `scripts/check-frosted-ref.ts`. |
| Blender Metal GPU `kIOGPUCommandBufferCallbackErrorOutOfMemory` | Large `>=1600px–5K` render colliding with other active GPU workloads | Close redundant renders/tabs or drop test renders to `1248×832 · 64 spp` (`~25s` on Apple M4). |
| Blender 5.2 compositor error `'Scene' object has no attribute 'node_tree'` | Blender 5.2 replaced `scene.node_tree` / `use_nodes` with `scene.compositing_node_group` | Always probe `hasattr(scene, "compositing_node_group")` first and connect to `NodeGroupOutput`. |
| Exported raw WebGL `.PNG` looks flat/washed vs Cycles | Raw WebGL lacks multi-bounce glass shadows and softbox reflections over `alpha = 0` | Export hero renders via **Cycles** (`Download PNG`, `Export All ZIP`, `.WebM`, `.MOV`, `.WebP`, `.MP4`, or `Scroll HTML`). |
| Imported CAD GLB (like `mini-pro-v6.glb`) puts one material across multiple parts | Combined meshes share one name (e.g. `body_2` holds prop guards + top cover + leg joints) | Split islands via `splitMeshByConnectedComponents` and classify using an exact `Map` (never substring matching). |

## Apple M4 Performance Benchmarks (`skytrack-pipeline-frosted-ref`, `transparentBg: true`)

| Resolution | Samples | Measured Time | Recommended Use |
|---|---|---|---|
| `960×612` | `24 spp` | `~10.5s / frame` | Fast style check, `60f` draft turntable (`~10.5 min`) |
| `1280×818` | `64 spp` | `~42s / frame` | Clean turntable (`36f` ≈ `25 min`, `60f` ≈ `42 min`) |
| `1920×1226` | `64 spp` | `~138s / frame` | Sharp hero still (`Auto-Frame` ON) |
| `2560×1634` | `64 spp` | `~203s / frame` | High-res hero still (`2.5K`) |
| `3840×2452` | `64 spp` | `~337s / frame` | `4K` print/hero still |
| `5120×3268` | `128 spp` | `~1041s / frame` | `5K` hero only (avoid for turntables) |

Always click **`Preview 1 Frame`** before launching a multi-frame turntable.

## Verification Commands

Run from `designs/prototypes/3d-object-studio`:

```bash
# 1. Typecheck
npx tsc --noEmit

# 2. Export headless GLB
npx tsx scripts/generate-glb.ts --object <slug>

# 3. Audit materials, extensions, minY, conduit winding, drone triangles (for frosted-ref clones)
npx tsx scripts/check-frosted-ref.ts

# 4. Fast headless Cycles visual smoke test (Apple M4 Metal GPU)
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
  -P scripts/render-cycles.py -- <cfg.json> public/<slug>.glb <out_dir>
```

## Visual Acceptance Checklist

- [ ] Exposed gunmetal band displays crisp vents/louvers, undercut bottom groove, and flush accent pill — zero cloudy glass over vents.
- [ ] Frosted polycarbonate caps show clear corner bevels, dark gasket seam, visible standoff screw pins, and sharp PCB/heatsink internals underneath.
- [ ] No blank/missing UI screens, drafting grids, or pad markings in exported GLB or rendered Cycles PNG.
- [ ] No black-and-white zebra patches on thin transparent CAD props inside WebGL Studio preview.
- [ ] Violet and cyan LEDs retain saturated color without clipping to flat white under AgX.
- [ ] `Auto-Frame` fills `~80–88%` of the frame with zero clipped corners or prop blades.
- [ ] Exported video passes `ffprobe` with `sample_aspect_ratio=1:1`, exact dimensions, and exact requested duration.
