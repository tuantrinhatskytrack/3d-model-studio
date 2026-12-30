# Mission Deck Scroll Animation Plan

**Object:** `platform-mission-deck-classic` — frosted gunmetal base, Mini-Pro matte white / graphite / lavender / mint details, clean `01 / 02 / 03` decals.<br>
**Coordinate contract:** Three.js is Y-up. Blender glTF import maps `(x, y, z)` to `(x, -z, y)`. Layer separation is Three.js `y` and Blender Empty `location.z`.

## Asset inventory and output structure

The raw GLBs are independently grounded (`minY = 0`) and retain named object groups for capability-level inspection. Meshopt compression is a leader pipeline step; keep the raw files as reproducible inputs.

```text
public/exports/platform-mission-deck/
├── raw/
│   ├── deck-01-cloud.glb
│   ├── deck-02-client.glb
│   ├── deck-03-fleet.glb
│   └── deck-manifest.json
├── webgl/
│   ├── deck-01-cloud.meshopt.glb
│   ├── deck-02-client.meshopt.glb
│   ├── deck-03-fleet.meshopt.glb
│   └── webgl-manifest.json
└── cycles/
    ├── stills/{hero-stacked,hero-mid-cloud,hero-exploded,layer-01-cloud,layer-02-client,layer-03-fleet}.png
    ├── sequence/frame_000.png … frame_059.png
    └── cycles-manifest.json
```

Raw export command: `npx tsx scripts/export-deck-layers.ts --out public/exports/platform-mission-deck/raw`. The manifest records measured dimensions, `0.18m` slab height, the `[1.58, 1.58]m` footprint, per-layer anchors and named groups, three stack offsets, and the locked orthographic camera convention (`43° / 27°`). The Cycles script consumes raw GLBs. The web pipeline runs `gltfpack` (or equivalent Meshopt encoder) once for each raw GLB and keeps layer IDs and node names stable.

## Track A — WebGL (Three.js / R3F + 3 Meshopt GLBs)

Load the three GLBs in parallel with `GLTFLoader` and `MeshoptDecoder`; set each scene's parent Empty to the manifest offsets. Show a lightweight poster or shell while loading, then reveal layer groups as each GLB resolves. Keep the three exported layers as the interaction units; capability meshes and groups are already named, so `getObjectByName('android_phone')` can drive hover, highlighting, or a detail animation without exporting one GLB per object.

Use a neutral HDRI through `PMREMGenerator` for broad reflection coverage, then add large low-energy area-like softboxes to reproduce the studio highlights. Set renderer tone mapping consistently (`AgXToneMapping` where supported, otherwise `ACESFilmicToneMapping`) and tune exposure against Cycles output. `EffectComposer` bloom should be subtle and selective: emissive mint/cyan accents can bloom, while broad bloom will wash out white shells, decals, and small technical details.

The page section is `height: 320vh`; a full viewport scene sits inside a `position: sticky; top: 0` frame. Map normalized section scroll to these exact phase intervals. Use the manifest's `stackedSafeY` by default; tight offsets can be an editorial option after clipping review. Apply the same `easeOutCubic` curve to Cloud then Client, and damp the rendered value with `lerp(current, target, 1 - exp(-delta * damping))` to remove scroll-wheel jitter without making the animation feel delayed.

| Progress | Pose |
| --- | --- |
| `0.00–0.12` | Fleet at `0`, Client and Cloud at stack offsets |
| `0.12–0.44` | Cloud lifts to `2.48m`; Client stays stacked |
| `0.44–0.78` | Client lifts to `1.24m`; Cloud holds at `2.48m` |
| `0.78–1.00` | Hold exploded pose; keep camera fixed |

Performance budget: target 3 compressed GLBs under roughly 8 MB combined, initial transfer below 3 MB where practical, and 30–60 FPS on a recent mobile device. Avoid full-screen post effects on mobile; cap DPR at 1.5 (1 on low-power devices), suspend rendering when the tab is hidden, and lazy-load non-visible layers. On Safari/mobile, provide a static hero still or the Cycles video track below when WebGL is unavailable or context creation fails. Under `prefers-reduced-motion`, render a stable exploded hero and keep the capability controls usable.

**Fidelity expectation:** approximately 75–85% of the approved Cycles look after lighting/material tuning. WebGL is interactive and responsive; transmission, frosted-shell depth, and complex soft shadows will vary by GPU and browser.

```tsx
function DeckWebGL({ manifest }: { manifest: DeckManifest }) {
  const groups = useDeckGlbs(manifest.layers, { decoder: MeshoptDecoder });
  const progress = useSectionProgress(); // normalized 0..1 over the 320vh section
  const smooth = useDampedValue(progress, 8);
  const pose = deckPose(smooth, manifest, 'safe');
  return <Canvas dpr={[1, 1.5]} onCreated={({ gl }) => {
    gl.toneMapping = THREE.AgXToneMapping;
  }}>
    <DeckStudioLighting hdri="/studio-neutral.hdr" />
    {groups.map(g => <primitive key={g.id} object={g.scene} position-y={pose[g.id]} />)}
    <DeckHoverTargets onHover={name => groups[0]?.scene.getObjectByName(name)} />
  </Canvas>;
}
```

## Track B — Blender Cycles + scroll video / frame sequence

Blender imports the three raw GLBs under origin-based Empties, upgrades shared materials once, computes a bounding sphere and camera framing across the exploded pose, and keeps the orthographic camera locked for the whole sequence. It outputs hero stills, isolated layer cutouts, RGBA sequence frames, and normalized anchor projections.

**WebP frame sequence (`<canvas>`):** convert RGBA PNG frames to lossless/near-lossless WebP when alpha is required. Draw only the active frame to a canvas and keep a small preloaded window around the current scroll index (for example current ± 4), with a poster frame until the first window is ready. This supports true alpha overlays and exact scrubbing, at the cost of per-frame decode and memory management. Revoke/evict old decoded bitmaps and cap device pixel ratio.

**All-Intra H.264 MP4 (`-g 1`):** encode a studio-composited version for the smallest transfer (expected around 3–5 MB after tuning) and smooth iOS/Safari playback. All-Intra allows responsive seeking without long GOP dependencies. Use a muted, inline video and seek by scroll progress; retain a poster and reduced-motion mode. This path has no alpha, so composite on the chosen page background before encoding. Validate actual seek latency and byte size on target Safari devices.

For interactive labels on either render path, position HTML/SVG callouts from `cycles-manifest.json` normalized `(u,v)` values: `left = u * width`, `top = v * height` (manifest `v` is top-to-bottom). Use a viewBox matching the render aspect ratio, attach `pointer-events` to callout hit targets, and wire hover/click to capability content. If a projection is `null` or outside the viewport, hide it or clamp it with a leader line. Recompute CSS pixel placement on resize; the normalized coordinates remain unchanged.

**Recommended hybrid:** use the Cycles scroll hero for the landing page's first impression and broad device coverage. Put an “Inspect 3D” action beside the callouts; open a lazy-loaded WebGL modal for orbit, object hover, and detailed exploration. This keeps the hero crisp while reserving interactive 3D cost for users who ask for it.

```tsx
function CyclesDeck({ manifest }: { manifest: CyclesManifest }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { frame, preloadWindow } = useScrollFrame(manifest.frameCount, 4);
  useEffect(() => { preloadWindow(frame); }, [frame, preloadWindow]);
  useEffect(() => { drawWebpFrame(canvasRef.current, frame); }, [frame]);
  const anchors = manifest.anchors[`sequence_t_${phaseKey(frame)}`] ?? {};
  return <div className="deck-sticky">
    <canvas ref={canvasRef} aria-label="Mission deck layers separating" />
    <svg className="callouts" viewBox="0 0 1 1" preserveAspectRatio="none">
      {Object.entries(anchors).map(([id, point]) => point &&
        <circle key={id} cx={point[0]} cy={point[1]} r="0.012" tabIndex={0} />)}
    </svg>
    <button onClick={() => setInspectOpen(true)}>Inspect 3D</button>
  </div>;
}
```

For MP4, keep the same component API and map normalized progress to `video.currentTime = progress * video.duration`; use `requestVideoFrameCallback` when available and avoid repeatedly seeking while the previous seek is still pending.

## Handoff / acceptance

Check raw layer dimensions and names in `deck-manifest.json`, ensure safe stack offsets include measured layer heights plus `0.03m`, compare all hero poses for clipping, confirm each projected anchor aligns with its rendered capability, and review mobile fallback and reduced-motion behavior. The rendering and encoding are release-stage work; this plan does not require a Vite build.
