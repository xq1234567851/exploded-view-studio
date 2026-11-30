# Coaxial Drive Assembly — Viewer Contract

Single-page, no-build Three.js exploded-view viewer. The aesthetic target is a
precision-engineering product film: dark graphite studio, warm key light, cool
rim, machined-metal specular highlights, restrained orange accent, sharp
typography, thin measurement lines, no clutter.

## Runtime

- Three.js **r187** from `vendor/three.module.js` (already present).
- Addons from `vendor/addons/*` (GLTFLoader, OrbitControls, RoomEnvironment, SkeletonUtils).
- `postprocessing` vendored at `vendor/postprocessing.module.js` (6.39.6).
- `MeshoptDecoder` vendored at `vendor/addons/libs/meshopt_decoder.module.js`.
- No bundler and no external network requests at runtime.
- Fonts are local: `assets/fonts/InterVariable.woff2`, `assets/fonts/JetBrainsMono.woff2`.

Import map:

```html
<script type="importmap">
{
  "imports": {
    "three": "./vendor/three.module.js",
    "three/addons/": "./vendor/addons/",
    "postprocessing": "./vendor/postprocessing.module.js"
  }
}
</script>
```

## File ownership

| Path | Owner | Notes |
| --- | --- | --- |
| `assets/model.web.glb` | asset agent | optimized, preserves `Part_*` nodes |
| `assets/motherboard.web.glb` | asset agent | optimized ATX board, preserves `Part_*` nodes |
| `assets/water-pump.web.glb` | asset agent | optimized household self-priming pump, preserves `Part_*` nodes |
| `assets/turbofan.web.glb` | asset agent | optimized two-spool turbofan, preserves `Part_*` nodes |
| `assets/tricycle.web.glb` | asset agent | optimized cargo electric tricycle, preserves `Part_*` nodes |
| `tools/optimize-model.mjs` | asset agent | reproducible optimization (`coaxial` / `motherboard` / `water-pump` / `turbofan` / `tricycle` presets) |
| `src/viewer.js` | viewer agent | Three.js scene, model, camera, labels, explode |
| `src/coaxial-assembly.js` | viewer agent | coaxial machine config: parts, vectors, kinematics, recipes |
| `src/motherboard-assembly.js` | viewer agent | ATX motherboard config: 20 clusters, layered +Y vectors, fan kinematics |
| `src/water-pump-assembly.js` | viewer agent | self-priming pump config: 23 clusters, axial service order, impeller kinematics |
| `src/turbofan-assembly.js` | viewer agent | turbofan config: 24 clusters, axial station order, two-spool kinematics, three flows |
| `src/tricycle-assembly.js` | viewer agent | tricycle config: 22 clusters, service order, wheel/motor kinematics, one power flow |
| `tools/build-motherboard.mjs` | asset agent | procedural ATX board -> `assets/motherboard.glb` (`npm run model:build:mb`) |
| `tools/build-water-pump.mjs` | asset agent | procedural self-priming pump -> `assets/water-pump.glb` (`npm run model:build:wp`) |
| `tools/build-turbofan.mjs` | asset agent | procedural two-spool turbofan -> `assets/turbofan.glb` (`npm run model:build:tf`) |
| `tools/build-tricycle.mjs` | asset agent | procedural cargo electric tricycle -> `assets/tricycle.glb` (`npm run model:build:et`) |
| `src/math.js` / `src/grouping.js` / `src/kinematics.js` | viewer agent | math.js is dependency-free; grouping/kinematics depend on three |
| `src/surface-detail.js` | viewer agent | object-space shader detail; `applySurfaceDetail(material, recipes, enabled)` |
| `test/*.test.mjs` | viewer agent | unit tests for the pure modules and assembly configs, plus serve.mjs boundary regressions (`node --test`) |
| `src/ui.css` | UI agent | all layout and visual styling |
| `src/ui.js` | UI agent | DOM wiring, slider, index, loading, buttons |
| `index.html` | UI agent | shell, import map, semantic markup |
| `motherboard.html` | UI agent | ATX board shell, layered explode + fan kinematics |
| `water-pump.html` | UI agent | self-priming pump shell, principle/repair copy |
| `turbofan.html` | UI agent | two-spool turbofan shell, thrust/station copy |
| `tricycle.html` | UI agent | cargo electric tricycle shell, drive/differential/repair copy |
| `docs/VIEWER-CONTRACT.md` | shared | this file |

Do not edit files owned by another agent.

## HTML shell (owned by UI agent)

```html
<body>
  <main id="app">
    <canvas id="scene-canvas"></canvas>
    <div id="labels" aria-hidden="true"></div>
    <div id="ui"><!-- UI agent --></div>
  </main>
  <div id="loading"><!-- progress --></div>
  <div id="error" hidden></div>
  <script type="importmap">...</script>
  <script type="module" src="./src/ui.js"></script>
</body>
```

Required IDs for UI wiring:

- `#scene-canvas`
- `#labels`
- `#explode` — `<input type="range" min="0" max="1000" step="1" value="0">`
- `#explode-value` — percentage readout
- `#part-index` — `<ol>` populated from `viewer.getParts()`
- `#btn-auto` — auto-orbit toggle
- `#btn-section` — cutaway cycle (solid / glass / section)
- `#btn-run` — drive kinematics toggle; optional, hidden unless the assembly
  defines `kinematics` (present in `index.html`)
- `#btn-reset` — reset camera
- `#loading` — loading overlay
- `#loading-bar`, `#loading-value`
- `#error`

## Viewer API (`src/viewer.js`)

```js
export async function createViewer({
  canvas,          // HTMLCanvasElement
  labelsRoot,      // HTMLElement (#labels)
  assembly,        // partial assembly config, merged over COAXIAL_ASSEMBLY
  onProgress,      // (value01: number) => void
  onReady,         // (parts: PartMeta[]) => void
  onError,         // (error: Error) => void
  onPartHover,     // (name: string | null) => void
  onPartSelect,    // (name: string | null) => void
}) => viewer
```

### Assembly config

One object decides which machine is on screen, so a second model is a second
config rather than a second viewer. Every field is optional.

```js
{
  rootName: 'CoaxialDriveAssembly', // null = use the GLB scene itself
  modelUrls: ['./assets/model.web.glb', './assets/model.glb'],
  partPrefix: 'Part_',              // null = every named child is a part
  parts: COAXIAL_PARTS,             // name -> {index,label,cn,meta}; {} = derive
  explodeVectors: COAXIAL_EXPLODE_VECTORS, // null = none authored
  groupParts: null,                 // (name) => group key, folds fine nodes
  explodeMode: 'authored',          // 'authored' | 'radial'
  explodeSpread: 0.62,              // radial travel factor
  heroDirection: [0.9, 0.5, 1.18],
  accent: 0xe25a20,
  lightScale: 1,                    // key/rim/fill intensity multiplier
  focusScale: 1.6,                  // focus-tween framing multiplier
  mobileHeroScale: 1,               // hero distance multiplier at <=900px
  surfaceRecipes: SURFACE_RECIPES,  // material name -> [grain, swing, tilt, tooth]
  kinematics: COAXIAL_KINEMATICS,   // null/absent = no moving train
  flows: [],                        // optional particle streams (see below)
}
```

`?assembly=auto` in `src/ui.js` passes `{parts:{}, explodeVectors:null,
explodeMode:'radial'}`, which is the cheapest proof the path is real: the same
GLB, auto-discovered, radially exploded, labels derived from node names.

`readAssembly()` also honours a `data-assembly` attribute on `<html>`, so a
dedicated page can declare its model without a query string. `motherboard.html`
sets `data-assembly="motherboard"` and loads `MOTHERBOARD_ASSEMBLY` from
`src/motherboard-assembly.js`: an ATX board flat on XZ whose 20 `Part_*`
clusters lift along +Y in authored layers (cooler highest, silicon mid-band,
connectors low, IO shield sliding out the back). The GPU pair spins about
the vertical axis while assembled and counter-rotates; the front-mounted
tower fan overrides to Z via `kinematics.partAxes`.
`?film=1` on any page adds `body.is-film`, which hides the UI deck and rails
but keeps the annotation layer - the recording stage used by shot-list files
such as `tools/capture-shots.json`. `tools/optimize-model.mjs` takes a preset argument
(`coaxial` default, `motherboard`, `water-pump`, `turbofan`, `tricycle`) that selects the input/output assets and
the expected part/material checklists.

`water-pump.html` sets `data-assembly="water-pump"` and loads
`WATER_PUMP_ASSEMBLY` from `src/water-pump-assembly.js`: a single-phase
household self-priming pump authored as 23 service-order clusters. The motor
opens rear-to-front (cover, fan, rear cap, housing, stator, rotor, front cap,
bearing), then the wet end pulls off along +X (mechanical seal, impeller,
volute, O-ring, cover, check valve, inlet union). Fan, rotor and impeller spin
about +X together while RUN is on. `?focus=Part_Impeller` frames the impeller
after ready; `?film=1` is the pure stage used by recording shot lists.
The pressure switch, check valve, mechanical seal and capacitor carry their
common failure modes in the `meta` field of the component index.

`turbofan.html` sets `data-assembly="turbofan"` and loads `TURBOFAN_ASSEMBLY`
from `src/turbofan-assembly.js`: a teaching-model two-spool high-bypass
turbofan authored as 24 `Part_*` clusters along the +X axis (intake at +X,
exhaust at -X). The explode opens in station order — spinner / fan / intake
lip slide out front, casings lift +Y, the LP shaft drops front-down, the hot
section and nozzles pull out the back, accessories leave sideways. Two
counter-rotating spools share the +X axis: N1 (`Part_Spinner`, `Part_Fan`,
`Part_Booster`, `Part_LPT`, `Part_LPShaft`) at rate 1 and N2 (`Part_HPC`,
`Part_HPT`) at rate -2.4, so the HP spool visibly turns the opposite way and
faster. Three continuous `flows` (all `window:[0,1]`) trace the cold bypass
duct, the cold core through the compressor, and the hot core out the nozzle;
they read best in SECTION + RUN. `mobileHeroScale:0.5` is required, not
cosmetic — see the camera-fit note below.

The build script (`tools/build-turbofan.mjs`) lofts real NACA-style airfoil
sections into fan / compressor / turbine blades and merges each part's
meshes per material before export (`compactPart`, baking transforms relative
to the cluster so a positioned hub survives compaction exactly once).
Compaction cuts draw calls; the hoisting hazard it used to guard against is
now also closed at the optimizer: `optimize` runs with `--instance false`
(the CLI default is true), because the `instance` pass hoists duplicate
meshes to unnamed scene-root nodes outside every `Part_*` group, which would
break explode / RUN / focus. Verification asserts per-part triangle
conservation and no mesh node outside the assembly subtree, so a regression
cannot pass as a constant global total. Source 14.04 MB → web 1.00 MB
(-92.9%), 194,544 triangles, 24 parts, 15 materials, 47 draw-call meshes.

`tricycle.html` sets `data-assembly="tricycle"` and loads `TRICYCLE_ASSEMBLY`
from `src/tricycle-assembly.js`: a teaching-model household cargo electric
tricycle authored as 22 `Part_*` clusters (front +X, bed -X, rear axle along
Z). The explode opens in service order — electrical layer first (battery
down-out, controller sideways, harness up), bed and seat lift, then the drive
line: wheels out along the axle, brakes and axle shell down, motor slides
off. The differential lifts clear of the frame rails while the shell drops
away: the focus tween biases its target toward the assembly centre, so a
cluster that explodes deep (or stays below the rails) leaves the macro frame
or is occluded — keep macro subjects near the running height and above
near-side structure. One shared +Z axis spins both rear wheels, the front
wheel, the motor (3x, pre-reduction) and the differential ring; a single
continuous yellow `power` flow traces battery -> controller -> motor ->
differential -> rear hub. `focusScale: 1.2` tightens the macros one notch
over the default 1.6 while keeping the 1.6x context back-off;
`mobileHeroScale: 0.8` keeps the portrait fit (~210 units) inside the 300 far
plane with the full explode in frame.

`groupNodes()` (`src/grouping.js`) re-parents into identity groups, so world transforms survive and
nothing moves until the slider does.

`kinematics` is `{axis:[x,y,z], speed: rad/s, parts: {name: rateMultiplier},
partAxes?: {name: [x,y,z]}}`. Each listed part spins about `axis` (or its
`partAxes` override) at `speed * rateMultiplier`, accumulated only
while RUN is on and scaled by `(1 - explodeCurrent)`, so the assembled drive runs
and dragging the slider spins it down into a static exploded plate. Omitted
parts stay stationary (bearing outer races, end caps). The coaxial train turns
as one about +X. The motherboard uses the shared +Y axis for its GPU fans and
overrides the front-mounted tower fan to +Z. The turbofan puts two spools on
the one +X axis with opposite-sign rates (N1 = 1, N2 = -2.4): a negative
`rateMultiplier` is all counter-rotation needs, no second axis or extra state.

`flows` is optional (and `flow` is the single-stream shorthand):
`{path: [[x,y,z], ...], window: [start,end], count, speed, size, color, opacity}`.
The viewer builds a Catmull-Rom curve for each stream and cycles them over
`flowCycle` seconds while RUN is on. Each stream is visible only inside its
`window` (0..1 of the cycle); the water pump uses air + recirculation for the
first half, then normal water for the second half. Solid mode hides the
internal stretch behind the casing; SECTION/GHOST draw the streams through the
cut. Streams fade as the plate explodes. Assemblies without `flows` pay
nothing. The turbofan runs all three streams continuously (`window:[0,1]`)
rather than in alternating halves. Because the sprites are additive, a stream
reads as a flowing ribbon only when `size` is large enough and `count` low
enough that neighbouring dots stay distinct — many tiny overlapping dots
collapse into a faint hairline (the turbofan uses `size` 2.4–2.7, `count`
50–56). Additive streams also wash out against the bright GHOST shell, so
SECTION is the canonical flow teaching view.

`lightScale` is optional and multiplies the key/rim/fill/hemisphere light
intensities (default 1). The water pump uses 1.25 because its deep-green
castings read darker than the coaxial drive's steel. `?fit=0.45..1.6` is a
URL-only camera-fit multiplier for recordings; `?fit=1` is the default.

`mobileHeroScale` (default 1) multiplies the hero distance only at
`innerWidth <= 900`. The hero camera is fitted to the *fully exploded*
bounding sphere, and the camera far plane is a fixed **300**. A long machine
with a wide exploded spread (the turbofan's sphere radius is ~52) fits at
~460 units in a 390×844 portrait viewport — past the far plane, so the whole
model would clip to black on phones even though desktop is fine. Two guards
keep it inside: `recomputeHero` clamps the hero distance to
`camera.far - radius - 2` for *every* viewport (so a large `?fit=` or a tall
portrait desktop window cannot push the nearest geometry past the far plane
either), and `mobileHeroScale` tunes the portrait framing back toward the
desktop distance (turbofan uses 0.5 → ~229 units). When adding a large
assembly, check the portrait fit distance against 300 and tune
`mobileHeroScale` so the phone view neither clips nor fades.
The trade-off is a tight portrait crop: at 0.5 the exploded turbofan's front
clusters (spinner / fan / intake lip) can leave the frame at full explode on
a phone; markers stay clamped on-screen and orbit/zoom still reach them.
Fog is `FogExp2` with a fixed density, so its blend grows with the square of
view depth: at large-assembly hero distances the model sits deep in fog and
reads lower-contrast against the background (it is NOT "mild" there). This is
a deliberate global look; removing the crop or the fade would need a
per-assembly far plane and fog density, which this contract deliberately does
not carry (and which would invalidate the pixel-reference captures).

`controls.maxDistance` is capped at `camera.far - explodedRadius - 2` (and
never below the hero distance itself). Without the cap, wheel-zooming out on
a large assembly passed the fixed far plane and clipped the whole machine to
a black stage while the UI stayed up.

`?focus=Part_*` frames a cluster after ready without touching the explode
slider; `?section=0..1` sets the cut depth in SECTION mode.
Rotation is applied by `applySpin()` (`src/kinematics.js`) as `R(axis, angle) * baseQuaternion`, leaving explode translation
and section clipping untouched. Assemblies can pin `kinematics: null` (an
assembly with no moving train), so its RUN button never appears even though the viewer
merge starts from the coaxial config.

`viewer`:

```js
{
  setExplode(value01),      // 0..1 target, damped internally
  getExplode(),             // current damped value 0..1
  setAutoRotate(on),        // boolean
  setRun(on),               // boolean; drive kinematics (no-op without kinematics)
  getRun(),                 // current run flag
  hasKinematics,            // boolean property; gates the RUN button
  setSectionMode(mode),     // 'solid' | 'glass' | 'section'
  setSectionPosition(v01),  // 0 = no cut, 1 = cut to the far face
  getSection(),             // {mode, position}
  highlightPart(name),      // name | null (hover isolation)
  focusPart(name),          // name | null (null = hero view)
  resetCamera(),            // camera + target back to hero
  getParts(),               // PartMeta[]
  dispose(),
}
```

`PartMeta`:

```js
{
  name: 'Part_GearA',
  index: 3,                 // 1-based display order
  label: 'GEAR A',
  cn: '主齿轮',
  meta: '26 TEETH',
}
```

### Viewer behaviour

- Loads `./assets/model.web.glb`; if it fails, falls back to `./assets/model.glb`.
- Uses `MeshoptDecoder` when available.
- Finds `CoaxialDriveAssembly`; its `Part_*` children are the movable parts.
- Preserves base position per part. Explode moves each part along its own
  direction with a staggered, eased `explode` value. The shaft may remain near
  its base pose as the visual spine.
- Camera: perspective, fov ~32, fitted to the fully exploded assembly with a
  small margin. OrbitControls with damping, min/max distance and polar limits.
- Lighting: procedural studio environment (gradient dome + warm key softbox,
  cool fill, thin horizontal line light, floor bounce) through PMREM at
  `environmentIntensity 1.3`; `RoomEnvironment` is used only when the `studio`
  layer is disabled. Plus a warm directional key with shadows, cool rim/fill,
  `ShadowMaterial` floor plus per-part contact pools (`updateContactPools`) that
  track each component's exploded x/z and fade/enlarge with height above floor.
- Tone mapping: **Khronos PBR Neutral** by default (product colour accuracy;
  brass/steel/copper stay distinguishable) through `ToneMappingEffect`;
  `?tone=agx|aces` switches to filmic. Renderer `toneMapping = NoToneMapping`
  with the composer; fall back to the matching `threeToneMapping()` constant if
  the composer is unavailable. Changing the default tone changes the whole look
  and requires re-recording visual baselines (`npm run test:visual -- --update`)
  after review.
- Post: SSAO (NormalPass + `SSAOEffect`, multiply) + SMAA + restrained Bloom +
  Vignette. No chromatic aberration, no heavy DOF, no grain.
- Cutaway: `setSectionMode('solid' | 'glass' | 'section')` and
  `setSectionPosition(0..1)`. `section` removes the near half with one plane;
  `glass` makes every part translucent with `depthWrite: false` so internals
  read through. Two requirements the upstream teardown kit also had to solve:
  1. `clipShadows` has to follow, or the sliced-away geometry keeps casting
     its old silhouette onto the floor.
  2. `normalPass.renderPass.overrideMaterial` has to carry the same planes, or
     the removed half keeps writing normals and depth and ambient occlusion
     goes on darkening a **ghost half** that is no longer on screen.

  Solid capping (CAD-grade cross-section): `section` additionally marks the cut
  opening in the stencil buffer (per-mesh BackSide increment / FrontSide
  decrement pairs, `colorWrite:false`) and fills it with a distinct cut-face
  plane (`NotEqualStencilFunc` ref 0), mirroring three's
  `webgl_clipping_stencil`. The cap is a machined bone tint with a fine diagonal
  hatch (onBeforeCompile over `uv`), not a flat highlighter fill. A screen-space
  normal-discontinuity `SectionEdge` effect over the AO normal buffer adds crisp
  cut-boundary / part line-work, enabled only in SECTION. This needs
  `renderer stencil:true` AND `EffectComposer({ stencilBuffer:true })` or the
  composer input target has no stencil. Capping meshes + cap plane live on
  `CAP_LAYER`(1); the beauty camera enables it while a wrapped `NormalPass.render`
  disables it so AO normals stay clean. `spec.sectionExempt` (part names) keeps
  those parts whole (local cut visibility, HOOPS-style) while casings open —
  turbofan exempts both spools so intact blade rows read against the cut casing.
  SECTION also pushes the hero camera in (`sectionHeroPush`) so the cross-section
  is the subject. `?cap=0` falls back to the open cut for A/B; low-power devices
  automatically use the open cut to protect the mobile frame budget.
  Measured (RTX 5060 Ti, 1600×900 DPR1, SECTION+RUN): capped 242 draw calls /
  788K tris / p95 16.8ms vs open 169 / 583K / 16.7ms — both 60fps, capping within
  the desktop budget. `renderer.info.autoReset=false` + per-frame reset expose
  whole-frame stats via `getRenderInfo()` / `window.__expviewInfo` for perf gates.
  A/B reference: `docs/captures/section-capped.png` vs `section-open.png`.

  Moving the cut only mutates `plane.constant`, which never recompiles;
  changing the *number* of active planes does, so that work is gated on the
  mode transition alone. Cut faces are left open - there is no stencil capping.
- GTAO was evaluated and rejected on cost, not quality: three r187 does ship
  `GTAOPass` (6 addon files, ~58 KB, no patch, no network), but three's
  `Pass.render(renderer, writeBuffer, readBuffer)` does not fit pmndrs'
  `EffectComposer.render(deltaTime, inputBuffer)`, so it needs a ~60-line
  adapter or a second composer, and it turns 1 full-screen pass into 4. The
  current SSAO shows no visible speckle at these settings, so that adapter is
  not paid for yet.
- Surface detail: `applySurfaceDetail()` (`src/surface-detail.js`) patches each named
  `MeshStandardMaterial` via `onBeforeCompile`, adding object-space fbm
  roughness breakup and a high-frequency normal tilt. The `detail` layer flag
  is passed in by the caller (`enabled` argument), so the module owns no URL
  state. No textures, no UVs:
  `model.web.glb` ships without `TEXCOORD_0` (gltf-transform prunes it; keeping
  it costs +0.9 MB) and ExtrudeGeometry UVs are not coherent between caps and
   walls. Frequencies live in `SURFACE_RECIPES` (`src/coaxial-assembly.js`, the
   `surfaceRecipes` config field), in assembly units.
  - `radius` for SSAO is a *fraction of viewport height* (0.02 ≈ 30 px); the
    library default 0.1825 spans a fifth of the screen.
  - `luminanceInfluence` must stay at 0 — it fades AO on bright pixels, and
    polished metal is bright everywhere.
  - The floor planes are the only objects that rotate at rest. With kinematics
    enabled the drive group also rotates about its axis; the object-space noise
    turns with each part (machining marks stay attached), so the detail shader's
    `viewMatrix` shortcut remains an acceptable approximation for micro-normal
    tilt even while running.
- Enhancement layers: `?enhance=` selects a subset of `detail,ao,studio`;
  `none` disables all three and must reproduce the pre-enhancement render
  exactly (verified pixel-for-pixel). Use it for A/B captures and low-end
  fallbacks.
- Low-power profile: `(pointer: coarse)` caps DPR at 1.5 and runs NormalPass +
  SSAO at half resolution with 8 samples / 4 rings. Desktop keeps the full path
  (pixel-identical). `tools/perf.mjs` samples rAF frame times over CDP at a given
  viewport / DPR / touch emulation; use it on a real device (`CAPTURE_CDP`
  pointed at the phone) to verify mobile fps — emulation on a desktop GPU is not
  representative.
- Background: dark graphite radial gradient generated locally (CanvasTexture).
- On ready: call `onReady(viewer.getParts())`, fade out via `onProgress(1)`, and
  run a short camera dolly-in (respect `prefers-reduced-motion`).
- Auto-rotate: off by default. If enabled, pause on pointer down and resume
  after ~4s idle.
- Hover: raycast part groups, emissive tint + label highlight, `pointer` cursor.
  UI receives `onPartHover(name)`.
- Click (without drag): `onPartSelect(name)` and a smooth camera focus.
- Labels: viewer creates the label DOM and SVG leader lines inside `labelsRoot`.
  When `explode > 0.12`, every part gets a compact numbered `.part-marker`.
  Only the active part (hovered, highlighted from the UI rail, or focused) gets
  a full `.part-label` callout and leader line. This keeps the exploded plate
  readable instead of covering the model with nine cards. Hover/active state
  adds `.is-active`; inactive labels get `.is-hidden`.
- Resize: ResizeObserver on the canvas parent; update camera aspect, composer,
  renderer size and pixel ratio (cap 2).
- Dispose: stop loop, remove listeners, dispose geometries, materials,
  textures, composer, renderer.

### Label markup created by viewer

```html
<svg class="label-lines"></svg>
<div class="part-marker" data-part="Part_GearA">
  <span class="part-marker__index">03</span>
</div>
<div class="part-label" data-part="Part_GearA">
  <span class="part-label__index">03</span>
  <span class="part-label__name">GEAR A</span>
  <span class="part-label__meta">26 TEETH</span>
</div>
```

Classes available for UI styling: `.part-marker`, `.part-marker__index`,
`.part-label`, `.part-label__index`, `.part-label__name`, `.part-label__meta`,
`.label-lines`, `.label-line`, `.is-active`, `.is-hidden`.

## Part metadata (source of truth)

| index | name | label | cn | meta |
| --- | --- | --- | --- | --- |
| 1 | Part_EndCapA | END CAP A | 左端盖 | 6× M8 BOLTS |
| 2 | Part_BearingA | BEARING A | 轴承 A | 10× BALL |
| 3 | Part_GearA | GEAR A | 主齿轮 | 26 TEETH |
| 4 | Part_Spacer | SPACER | 隔套 | COPPER ALLOY |
| 5 | Part_GearB | GEAR B | 副齿轮 | 18 TEETH |
| 6 | Part_BearingB | BEARING B | 轴承 B | 10× BALL |
| 7 | Part_EndCapB | END CAP B | 右端盖 | 6× M8 BOLTS |
| 8 | Part_BrakeDisc | ROTOR | 制动盘 | 30 VANES |
| 9 | Part_Shaft | SHAFT | 主轴 | Ø 3.2 |

## UI direction (owned by UI agent)

- Full-bleed canvas; UI floats on top with `pointer-events: none` on the shell
  and `pointer-events: auto` on controls.
- Palette: `#07090c` base, `#0f1319` panel, `#e8edf5` text, `#8a94a6` muted,
  `#e25a20` accent (matches the anodized orange part).
- Type: Inter for UI, JetBrains Mono for numbers/specs. Uppercase labels with
  wide tracking. No external font loading.
- Header top-left: mark + `COAXIAL` wordmark + `DRIVE ASSEMBLY / 001`.
- Hero copy: short, technical, no marketing fluff. Include a spec block with
  `26T / 18T`, `Ø 3.2 SHAFT`, `9 MATERIALS`, `167K TRIS` (167,156 rendered
  triangles incl. instancing; 96,936 in mesh primitives).
- Right rail: 9-row component index, 01–09, hover/click wired to viewer.
- Bottom: custom range slider, large percentage, `ASSEMBLED` / `EXPLODED`
  labels, auto-orbit and reset buttons, drag/zoom hint.
- Loading: minimal dark overlay, `ASSEMBLING` + progress bar + percentage.
- Entrance: staggered CSS reveal; respect `prefers-reduced-motion`.
- Responsive: below 900px hide the right rail and compress the hero; below
  600px simplify specs and labels.
- Accessibility: range input keyboard operable, buttons with aria labels,
  focus-visible styles, labels are real text.

## QA checklist

1. `npm run dev` → `http://127.0.0.1:4173/`.
2. No console errors, no 404s, no external requests.
3. Model visible; 9 parts present; slider 0→1000 moves parts smoothly.
4. Labels appear when exploded, stay attached while orbiting.
5. Hover highlights part + index row; click focuses smoothly.
6. Reset returns to hero view; auto-orbit pauses on drag.
7. Desktop 1440×900 and mobile 390×844 screenshots look composed.
8. `renderer.info` triangles reasonable; DPR capped; no obvious jank.
9. `?enhance=none` renders identically to `?enhance=all` minus the three
   enhancement layers, with no console errors — the fallback path must stay
   clean.
10. `node tools/capture.mjs <dir> tools/capture-shots.json` reproduces the
    layered comparison shots from a fixed camera (needs a Chrome on
    `--remote-debugging-port=9333 --use-angle=vulkan`).
11. That same command is the **page-load smoke test**: it fails on any console
    error or uncaught exception. `npm run check` only parses each file — it is
    green even when the module graph is broken at runtime, so a green check is
    not evidence the page works. Run 10/11 after editing `src/`.
    (Known always-fires-anyway noise: `/favicon.ico` 404 on a cold Chrome
    profile; pass `--ignore 'favicon\.ico'`.)
12. RUN appears only when the assembly defines `kinematics` (coaxial yes,
    assemblies without moving parts pin null) and is hidden until the viewer resolves. Turning it on spins the
    coaxial train; dragging explode to 100% winds it down to a static plate; no
    console errors. Turning it off holds the current phase.
13. `node tools/perf.mjs <url> --width 390 --height 844 --dpr 3 --touch` reports
    frame stats and `pointerCoarse:true`; the deck's four buttons (RUN / CUT /
    ORBIT / RESET) wrap 2×2 within a 390px viewport and the actions row fits its
    column at 1600, 1280, 901 and 700px with no horizontal overflow.
14. Wheel-zoom out to the orbit limit on the largest assembly: the machine
    stays inside the far plane (no black stage). Pointing `modelUrls` at a
    missing file shows the fetch-error overlay with the readable message, not
    an internal exception (`dispose()` must survive the pre-flow load path).
