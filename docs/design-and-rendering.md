# The Construct: design and rendering

[Project overview](../README.md) · [Catalogue and media](catalogue-and-media.md)

## Visual language

The reference is the Construct in _The Matrix_ (1999): an apparently infinite,
high-key white void surrounding a materially convincing, aged Radiola television.
This is TVM's archive, not an official Matrix site. The footage supplies the
visual world inside the set; negative space does the rest.

Keep walls, corners, floor edges, grids, visible light sources, green code, neon,
ornamental controls, heavy shadows, and gradients out of the environment.
Do not add invented Matrix logos or source-film footage.
Use a seamless matching floor/background with a soft contact shadow. Watch,
DVD, search, and other routes share the same sparse editorial vocabulary.
Copy stays factual and direct while retaining provenance, uncertain dates,
accessibility labels, and useful form/error feedback.

| Role                    | Color                                              |
| ----------------------- | -------------------------------------------------- |
| Void and seamless floor | `#fafaf9`                                          |
| Soft grey surfaces      | `#f3f3f0`                                          |
| Near-black text         | `#201b17`                                          |
| Muted grey              | `#6e6861`                                          |
| Oxblood accent          | `#762d30`                                          |
| TV materials            | Weathered brown wood and aged brass from the asset |

Use **Times**, not Times New Roman. Four local font-face rules resolve macOS's
exact `Times-*` PostScript names. Other systems use the self-hosted Tinos fallback
loaded through `next/font/google`, with normal/bold/italic variants. Its license is
[`public/fonts/Tinos-OFL.txt`](../public/fonts/Tinos-OFL.txt); proprietary Times
is not redistributed. The header and icon are black text wordmarks; the old TVM
logo remains only as a provenance-recorded source asset.

## Responsive hero and playback

The hero fills the viewport; the collection starts below it. The transparent
header links are Archive, About, and TVM ↗. There is no visible introductory
headline or paragraph, only a screen-reader heading.

[Figma node 1:21](https://www.figma.com/design/1GWBaljpWFkVZJUUW2l5b5/TVM-Archive?node-id=1-21)
is a responsive canvas reference, not an image to ship. The live renderer spans
`100vw` with a `100dvh` hero on desktop/mobile; its placeholder dimensions do not
impose a fixed pixel size, aspect ratio, or extra clipping window.

The browser selects a random recording on fresh load. “Pick another” avoids an
immediate repeat; completed playback advances through the catalogue and wraps.
The hero exposes seeking, play/pause, mute, and fullscreen; narrow layouts place
the full-width control row below recording details. Labels/icons follow the
actual video state, including native fullscreen changes. Unmuting at zero volume
restores audible volume.

Explicit mute/volume choices persist across recordings and navigation using
browser storage with an in-memory fallback. Autoplay tries sound first unless a
saved preference says otherwise, then muted playback; automatic muting never
overwrites that preference. If all autoplay is blocked, native controls appear.
YouTube playback uses the official iframe API with the same audio preferences.
Watch pages use native playback/captions, autoplay, and advance on completion.

The GLB's `PlaybackScreen` carries the video texture. Footage fills the screen's
height without stretching: wide recordings center-crop horizontally and narrow
ones have black pillars. CRT and light samplers share that fit.

Click/tap the model to toggle camera zoom; click again or press Escape to return.
A focusable “Zoom into TV” / “Zoom out from TV” action provides keyboard access.
The close-up derives from real TV bounds, magnifies twofold at the playback
screen plane, and centers that screen; cabinet cropping is intentional.
Flat white backplates keep surrounding navigation, metadata, and controls legible.
Only the model has a pointer cursor.

Fine-pointer parallax is subtle and eased from a head-on resting view; zoomed
parallax uses 15% of normal travel, anchored on the screen. Touch/coarse-pointer
and reduced-motion views remain steady; reduced motion makes zoom instantaneous.
Zoom does not change lighting, restart video, or enter fullscreen. A new recording
starts in the resting view.

Fullscreen reuses the existing video, preserving position/audio/captions and
showing the complete, unfiltered recording. The scene pauses and returns to the
same zoom state on exit. Native fullscreen Escape takes precedence over zoom-out;
iPhone Safari uses its native video API. Rejected/unavailable requests leave
playback untouched and show feedback. WebGL/model failure falls back to the
native player; YouTube entries bypass the texture scene entirely.

## Adaptive scene quality

[`components/tv-scene.tsx`](../components/tv-scene.tsx) loads only in the browser.
It uses direct rendering, hardware antialiasing, baked model AO, fixed studio
lighting from the first frame, and a contact-area shadow receiver. Static shadows
render once; idle, hidden, off-screen, and fullscreen scenes pause work.
Do not add global bloom, color grading, or screen-space AO.

Desktop-sized fine-pointer views load the original 2048px cabinet color atlas and
up to 4× anisotropy before the first TV render. Mobile/touch views start with the
1024px GLB textures and may trial enhanced detail after smooth visible playback.
Data-saver overrides the desktop default. Low memory/core hints and oversized
canvases rule out mobile trials; unknown hints do not. Playback timing determines
upgrades/downgrades, and ineligible resizes restore baseline detail. Desktop
rejection persists for the tab, including shuffles. No GPU-model fingerprint is
collected. The archival video and white background do not change quality tiers.

### Material light response

[`lib/material-light-processing.ts`](../lib/material-light-processing.ts) draws
on [P_Malin's Meta CRT](https://www.shadertoy.com/view/4dlyWX), via its
[source port](https://github.com/libretro/glsl-shaders/tree/master/crt/shaders/metacrt).
The rational highlight-rolloff curve runs before a single sRGB output conversion;
ambient irradiance follows the world-space normal while retaining floor fill.
Three's GGX/Fresnel response, normal/roughness maps, textures, and baked AO remain.

This is not a complete shader port. It adds no render targets/textures and does
not change geometry, resting camera, lights, room, environment, footage, or void.
Motion blur, DOF, temporal accumulation/ghosting, grain, and vignette are excluded.

### CRT screen

[`lib/crt-screen.ts`](../lib/crt-screen.ts) adapts Timothy Lottes' public-domain
[CRT shader](https://www.shadertoy.com/view/XsjSzR), with attribution in source.
Gaussian reconstruction, restrained scanlines, a UV-anchored RGB mask, and slight
curvature affect only the TV screen. A proportional raster uses at most 240 rows;
derivatives fade scanline/mask detail before it becomes subpixel. Filtering happens
in linear light with one display encoding. There is no bloom, flicker, noise,
or temporal afterglow.

Data-saver, constrained hardware, or oversized canvases disable CRT. After warmup,
a 90-frame playback window with p90 over 24 ms rejects it for the tab, independently
of cabinet detail. Screen illumination is removed first, giving CRT a fresh
performance window. No extra render targets/GPU textures are needed. Native,
fullscreen, watch-page, and fallback playback remain unfiltered; files are unchanged.

### Screen illumination

[`lib/screen-lighting.ts`](../lib/screen-lighting.ts) uses four video-reactive
rectangular area lights, restricted to the recessed `Screen_LowB` inner bezel.
A private 24×24 canvas samples the visible height-fitted picture, including black
pillars, at up to 10 Hz; regional linear-light colors smooth over 180 ms.
Paused seeks update and settle before rendering stops.

The bezel retains its texture, normals, roughness, and PBR response. Cabinet and
white room exclude these lights. This is a regional emitter approximation, not
ray-traced global illumination, shadowed multi-bounce transport, or a glow outline.
Optional area-light code/LTC tables load only on eligible devices. Hardware
constraints or 90 active frames with p90 over 24 ms disable emission for the tab.
CORS/readback failures disable emission, never playback; hidden/off-screen scenes
do not sample frames. Downgrade/unmount restores materials and releases sampling
canvases, cloned materials, and optional shared LTC textures after their last user.

The rejected per-fragment ray prototype remains **opt-in only**, not the default
realism path. `lib/bezel-ray-*.ts` traces a nearby-triangle BVH against a smoothed
32×32 linear-light screen image. It is direct illumination, not full-scene path
tracing or multi-bounce GI. Sparse samples can create uneven highlights; keep this
path limited to explicit performance comparisons. Slow playback halves sample count to
16 before disabling emission, retaining the reduced ceiling across shuffles.
Both ray textures, the sampling canvas, and cloned materials are released.

### Local inspection

Query switches are read when the scene mounts; reload for a clean comparison.

| Switch                                 | Purpose                                              |
| -------------------------------------- | ---------------------------------------------------- |
| `/?lightProcessing=original`           | Compare the prior TV material response               |
| `/?screenLight=off`                    | Disable screen illumination                          |
| `/?screenLight=raytrace`               | Opt into the costly rejected ray prototype           |
| `/?screenLight=raytrace&raySamples=16` | Request 16 rays; 32 is default, 64 is also supported |

Scene attributes expose `data-zoom` (`in`/`out`), `data-light-processing`
(`meta-crt`/`original`), `data-crt` (`lottes`/`off`), `data-screen-light`
(`regional`/`raytraced`/`off`), `data-screen-rays`, and `data-graphics`
(`basic`/`loading`/`trial`/`enhanced`/`rejected`).

## Radiola asset pipeline

The shipped [`construct-tv.glb`](../public/models/construct-tv.glb) is about
2.8 MB: the Radiola cabinet, 1024px textures, deduplicated normal map, and one clean
playback surface. The optional
[`construct-tv-color-2k.jpg`](../public/models/construct-tv-color-2k.jpg) supplies
the original 2048px color atlas for enhanced detail.

The original `the-matrix-white-room.zip` is **not in this clone** and is not needed
to run the app. For an approved model change, obtain that source and Blender 4.5+:

```sh
blender --background --python scripts/export-construct-tv.py -- \
  --source the-matrix-white-room.zip --output public/models/construct-tv.glb
```

The script regenerates both shipped assets, excluding chairs, other furniture,
and roughly 200 baked screen-frame meshes. It never changes the source ZIP.
Do not copy the full scene into `public/`; verify redistribution rights and
required attribution before release.

## Code ownership and optional tools

- [`lib/model-resources.ts`](../lib/model-resources.ts) captures/deduplicates GLTF
  resources before replacement, including rejected and late loads.
- [`lib/adaptive-scene-quality.ts`](../lib/adaptive-scene-quality.ts) owns playback
  timing windows and tab rejection decisions, using pure math from
  [`lib/scene-quality.ts`](../lib/scene-quality.ts).
- The scene owns GPU actions, optional atlas/light resources, and render scheduling.
- Both MP4 players share `bindPlaybackPreferences` from
  [`lib/playback.ts`](../lib/playback.ts); native subscriptions/fullscreen/rendering
  remain local. Unit tests cover these seams without WebGL, but visual/shader
  acceptance still requires browser/GPU checks.

[`opencode.json`](../opencode.json) configures optional Three.js devtools via
`threejs-devtools-mcp@0.5.0` with automatic browser launch disabled. With that MCP
running and the app started, its proxy is `http://localhost:9222/`; use its
`set_dev_port` tool if the app uses a different port.

The same config includes Figma's official remote MCP at `https://mcp.figma.com/mcp`.
In OpenCode, `/mcps` → `figma` connects through Figma sign-in; `opencode mcp list`
checks connection status. OAuth credentials stay outside this repo; no committed
API key or Figma desktop server is needed. Neither MCP is required to run the site.
