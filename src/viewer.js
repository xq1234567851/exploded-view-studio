import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clamp01, smoothstep, easeOutCubic, easeInOutCubic, damp } from './math.js';
import { groupNodes } from './grouping.js';
import { advanceSpinAngle, applySpin } from './kinematics.js';
import { applySurfaceDetail } from './surface-detail.js';
import { COAXIAL_ASSEMBLY } from './coaxial-assembly.js';

const FOV = 32;
const MAX_DPR = 2;
const LOW_POWER_DPR = 1.5;
const INTRO_DURATION = 1.8;
const FOCUS_DURATION = 0.9;
// A part-only fit fills too much of the frame and amputates the rest of the
// assembly. Back the camera off by this factor so the close-up keeps context.
const FOCUS_DISTANCE_SCALE = 1.6;
const AUTO_RESUME_DELAY = 4000;

/* --------------------------------------------------------------------------
   Enhancement layers
   --------------------------------------------------------------------------

   Three independent visual passes - object-space surface detail, screen-space
   AO and the studio environment map. `?enhance=none` turns all three off, which
   is both the low-end fallback and the way to A/B a single layer against the
   original look from the same camera. `?enhance=detail,ao` enables a subset.
   -------------------------------------------------------------------------- */

const ENHANCE_LAYERS = ['detail', 'ao', 'studio'];

// Section capping (stencil groups + cut-face plane) lives on its own layer so
// the SSAO NormalPass can exclude it while the beauty pass still draws it.
const CAP_LAYER = 1;

// ?cap=0 falls back to the cheap open cut for A/B comparison against the
// CAD-grade solid cap (same convention as ?enhance=).
function readCapEnabled() {
  if (typeof window === 'undefined' || !window.location) return true;
  return new URLSearchParams(window.location.search).get('cap') !== '0';
}
const capEnabled = readCapEnabled();

// Colour-pipeline A/B: ?tone=neutral|agx|aces. Neutral (default) keeps part base
// colours accurate (product/CAD, Khronos PBR Neutral); AgX is the filmic option
// for reels; ACES the filmic S-curve. Chosen by A/B: Neutral reads brass/steel/
// copper distinctly, AgX desaturates metals toward grey.
const TONE_MODES = { neutral: 'NEUTRAL', agx: 'AGX', aces: 'ACES_FILMIC' };
function readToneMode() {
  if (typeof window === 'undefined' || !window.location) return 'neutral';
  const t = new URLSearchParams(window.location.search).get('tone');
  return TONE_MODES[t] ? t : 'neutral';
}
const toneMode = readToneMode();
const threeToneMapping = () =>
  ({ neutral: THREE.NeutralToneMapping, agx: THREE.AgXToneMapping, aces: THREE.ACESFilmicToneMapping })[toneMode];

// ?ssr=0 disables screen-space inter-reflection for A/B against env-only metal.
function readSsrEnabled() {
  if (typeof window === 'undefined' || !window.location) return true;
  return new URLSearchParams(window.location.search).get('ssr') !== '0';
}
const ssrEnabled = readSsrEnabled();

// ?pbr=0 falls back to procedural-only surface (A/B against the CC0 PBR layer).
function readPbrEnabled() {
  if (typeof window === 'undefined' || !window.location) return true;
  return new URLSearchParams(window.location.search).get('pbr') !== '0';
}
const pbrEnabled = readPbrEnabled();
let pbrTexturesPromise = null;
function loadPbrTextures() {
  if (!pbrEnabled) return Promise.resolve(null);
  if (!pbrTexturesPromise) {
    pbrTexturesPromise = new Promise((resolve) => {
      const loader = new THREE.TextureLoader();
      const mk = (url, srgb) => {
        const t = loader.load(url);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        return t;
      };
      resolve({
        diff: mk('./vendor/pbr/metal_plate_diff.jpg', true),
        rough: mk('./vendor/pbr/metal_plate_rough.jpg', false),
        nor: mk('./vendor/pbr/metal_plate_nor.jpg', false),
        mix: 0.5,
        scale: 0.15,
      });
    });
  }
  return pbrTexturesPromise;
}

function readEnhanceLayers() {
  if (typeof window === 'undefined' || !window.location) return new Set(ENHANCE_LAYERS);
  let raw;
  try {
    raw = new URLSearchParams(window.location.search).get('enhance');
  } catch {
    return new Set(ENHANCE_LAYERS);
  }
  if (!raw || raw === 'all') return new Set(ENHANCE_LAYERS);
  if (raw === 'none') return new Set();
  return new Set(
    raw
      .split(',')
      .map((name) => name.trim())
      .filter((name) => ENHANCE_LAYERS.includes(name))
  );
}

const enhanceLayers = readEnhanceLayers();

// Camera-fit multiplier for recordings: `?fit=0.8` brings the framing 20%
// closer without touching the UI. Clamped so a typo cannot put the camera
// inside the model or a mile away.
function readHeroScale() {
  if (typeof window === 'undefined' || !window.location) return 1;
  try {
    const raw = new URLSearchParams(window.location.search).get('fit');
    if (raw === null || raw === '') return 1;
    const value = Number(raw);
    if (!Number.isFinite(value)) return 1;
    return Math.min(1.6, Math.max(0.45, value));
  } catch {
    return 1;
  }
}

const heroScale = readHeroScale();

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Touch devices (phones / tablets) get a cheaper post chain: half-resolution
// normal + AO buffers, fewer AO samples and a lower DPR cap. Desktop keeps the
// full-quality path pixel-identical. `?enhance=` still overrides layer choice.
const isLowPower = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(pointer: coarse)').matches;

const asError = (value, fallback) => {
  if (value instanceof Error) return value;
  return new Error(fallback);
};

/* --------------------------------------------------------------------------
   Local procedural textures (no network)
   -------------------------------------------------------------------------- */

function createBackgroundTexture() {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');

  const radial = context.createRadialGradient(
    size * 0.5,
    size * 0.43,
    size * 0.03,
    size * 0.5,
    size * 0.5,
    size * 0.76
  );
  radial.addColorStop(0, '#171d26');
  radial.addColorStop(0.34, '#10151c');
  radial.addColorStop(0.7, '#0a0d12');
  radial.addColorStop(1, '#07090c');

  context.fillStyle = radial;
  context.fillRect(0, 0, size, size);

  // A very faint warm pool at the lower right keeps the graphite from reading
  // as flat, cold grey. It is deliberately below the visible noise threshold.
  const warmth = context.createRadialGradient(
    size * 0.7,
    size * 0.66,
    0,
    size * 0.7,
    size * 0.66,
    size * 0.46
  );
  warmth.addColorStop(0, 'rgba(86, 45, 27, 0.10)');
  warmth.addColorStop(1, 'rgba(86, 45, 27, 0)');
  context.fillStyle = warmth;
  context.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

function createContactShadowTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');

  const gradient = context.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.02,
    size * 0.5,
    size * 0.5,
    size * 0.5
  );
  gradient.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  gradient.addColorStop(0.28, 'rgba(0, 0, 0, 0.48)');
  gradient.addColorStop(0.58, 'rgba(0, 0, 0, 0.20)');
  gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');

  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/* --------------------------------------------------------------------------
   Studio environment map
   --------------------------------------------------------------------------

   RoomEnvironment is a bright synthetic room: it gives every metal the same
   soft blob reflection and no horizon, which is why chrome reads as satin. The
   replacement is a dark studio with a real horizon line, two softboxes on
   opposite sides (warm key, cool fill) and one thin horizontal line light -
   that strip is what turns a chrome shaft into a long specular streak instead
   of an oval.

   Built from emissive planes so it stays HDR (PMREM renders into a half-float
   target, so colour components above 1 survive), needs no external .hdr file
   and keeps the no-network rule.
   -------------------------------------------------------------------------- */

const linearColor = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);

function createStudioGradientTexture() {
  const width = 8;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');

  // CanvasTexture keeps flipY, so the first stop is the top of the dome.
  // Deliberately neutral: a blue-grey dome tints every metal violet, because a
  // mirror-like surface reflects the environment's own colour straight back.
  const gradient = context.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, '#2b2d31');
  gradient.addColorStop(0.36, '#1b1c1f');
  gradient.addColorStop(0.5, '#121316');
  gradient.addColorStop(0.56, '#0d0e10');
  gradient.addColorStop(0.78, '#07080a');
  gradient.addColorStop(1, '#040405');

  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

function createStudioEnvironment() {
  const studio = new THREE.Scene();

  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(14, 32, 16),
    new THREE.MeshBasicMaterial({ map: createStudioGradientTexture(), side: THREE.BackSide })
  );
  studio.add(shell);

  const panel = (width, height, position, color) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })
    );
    mesh.position.set(...position);
    mesh.lookAt(0, 0, 0);
    studio.add(mesh);
    return mesh;
  };

  panel(7, 3.4, [-6.2, 4.6, 4.2], linearColor(6.2, 5.0, 3.8)); // warm key
  panel(6, 4.6, [7.4, 1.8, -2.6], linearColor(1.7, 1.75, 1.85)); // cool fill
  panel(11, 0.34, [0.4, 6.4, -4.6], linearColor(8.2, 8.0, 7.6)); // line light
  panel(9, 9, [0, -5.2, 0], linearColor(0.3, 0.3, 0.32)); // floor bounce

  return studio;
}

function disposeEnvironmentScene(scene) {
  scene.traverse((node) => {
    if (!node.isMesh) return;
    node.geometry?.dispose();
    const material = node.material;
    if (!material) return;
    if (material.map) material.map.dispose();
    material.dispose();
  });
}

/* --------------------------------------------------------------------------
   Camera fitting
   -------------------------------------------------------------------------- */

function fitDistance(radius, fovDegrees, aspect, margin) {
  const vertical = THREE.MathUtils.degToRad(fovDegrees);
  const horizontal = 2 * Math.atan(Math.tan(vertical * 0.5) * Math.max(aspect, 0.01));
  const halfFov = Math.min(vertical, horizontal) * 0.5;
  return (Math.max(radius, 0.1) / Math.sin(halfFov)) * margin;
}

function makeClippedLabel(name, index, parts) {
  const library = parts[name];
  if (library) return { ...library };
  const words = name
    .replace(/^Part_/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toUpperCase();
  return { index, label: words || name, cn: '', meta: '' };
}

/* --------------------------------------------------------------------------
   Viewer
   -------------------------------------------------------------------------- */

export async function createViewer({
  canvas,
  labelsRoot = null,
  assembly = null,
  onProgress,
  onReady,
  onError,
  onPartHover,
  onPartSelect,
} = {}) {
  if (!canvas) throw new Error('createViewer requires a canvas element.');

  const spec = { ...COAXIAL_ASSEMBLY, ...assembly };
  const heroDirection = new THREE.Vector3(...spec.heroDirection).normalize();
  const accentColor = new THREE.Color(spec.accent);

  const parent = canvas.parentElement || canvas.parentNode || document.body;
  const progress = (value) => {
    if (typeof onProgress === 'function') onProgress(clamp01(value));
  };

  let renderer = null;
  let scene = null;
  let camera = null;
  let controls = null;
  let composer = null;
  let normalPassRef = null;
  let sectionEdgeEffect = null;
  // Section mode pushes the camera in so the cross-section is the hero; read by
  // recomputeHero (declared early to avoid TDZ at the first fit).
  let sectionHeroPush = 1;
  let backgroundTexture = null;
  let environmentTarget = null;
  let resizeObserver = null;
  let animationFrame = 0;
  let resizeFrame = 0;
  let disposed = false;
  let ready = false;
  let errorNotified = false;

  let viewportWidth = 1;
  let viewportHeight = 1;
  let labelViewportWidth = 1;
  let labelViewportHeight = 1;
  let stageHeroRight = 0;
  let stageRailLeft = 0;

  const parts = [];
  const partByName = new Map();
  const pickTargets = [];
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const tmpVector = new THREE.Vector3();
  const tmpVectorB = new THREE.Vector3();
  const tmpVectorC = new THREE.Vector3();
  const tmpSphere = new THREE.Sphere();

  let explodedBox = new THREE.Box3();
  let heroTarget = new THREE.Vector3();
  let heroPosition = new THREE.Vector3();
  let heroDistance = 24;

  let explodeCurrent = 0;
  let explodeTarget = 0;
  const kinematics = spec.kinematics || null;
  const kinematicAxis = kinematics
    ? new THREE.Vector3(...kinematics.axis).normalize()
    : null;
  // Optional per-part axis overrides: a front-mounted tower fan and a
  // top-down GPU fan share one assembly but not one disc normal.
  const kinematicAxes = new Map(
    Object.entries(kinematics?.partAxes || {}).map(([name, axis]) => [
      name,
      new THREE.Vector3(...axis).normalize(),
    ])
  );
  let runOn = false;
  let kinematicAngle = 0;
  let cameraTween = null;
  let currentView = 'hero';
  let focusedName = null;
  let userInteracted = false;

  let hoveredName = null;
  let highlightName = null;
  let activeName = null;
  // Declared up front: dispose() runs on the load-failure paths, before the
  // flow overlay below is built.
  let flows = [];
  let pointerDirty = false;
  let pointerInside = false;
  let pointerActive = false;
  let autoEnabled = false;
  let autoResumeAt = 0;
  let lastTimestamp = 0;

  const pointerDown = {
    valid: false,
    dragged: false,
    x: 0,
    y: 0,
    time: 0,
  };

  const labels = [];
  let labelsSvg = null;
  let labelLines = [];
  let labelsMeasured = false;

  let lastReportedProgress = -1;
  const reportProgress = (value) => {
    const next = Math.min(1, Math.max(0, value));
    if (next <= lastReportedProgress) return;
    lastReportedProgress = next;
    progress(next);
  };

  const notifyError = (error) => {
    if (errorNotified) return;
    errorNotified = true;
    if (typeof onError === 'function') {
      try {
        onError(error);
      } catch {
        // The error overlay is the UI's responsibility; never mask the original.
      }
    }
  };

  /* ------------------------------------------------------------------------
     Scene / renderer
     ------------------------------------------------------------------------ */

  renderer = new THREE.WebGLRenderer({
    canvas,
    // SMAA in the post stack handles edge quality; hardware MSAA would be a
    // second full-screen cost on top of it.
    antialias: false,
    alpha: false,
    // Section capping marks the cut opening in the stencil buffer.
    stencil: true,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // Accumulate draw stats across all composer passes per frame; reset in
  // renderFrame so getRenderInfo reports a whole-frame budget, not one pass.
  renderer.info.autoReset = false;
  renderer.setClearColor(0x07090c, 1);
  canvas.style.touchAction = 'none';

  scene = new THREE.Scene();
  backgroundTexture = createBackgroundTexture();
  scene.background = backgroundTexture;
  scene.fog = new THREE.FogExp2(0x07090c, 0.0055);

  camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 300);
  camera.layers.enable(CAP_LAYER);
  camera.position.set(9, 6, 13);

  controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.065;
  controls.enablePan = false;
  controls.rotateSpeed = 0.55;
  controls.zoomSpeed = 0.7;
  controls.minDistance = 2.2;
  controls.maxDistance = 80;
  controls.minPolarAngle = 0.22;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.autoRotateSpeed = 0.48;
  controls.autoRotate = false;
  controls.target.set(0, 0, 0);
  controls.update();

  const pmrem = new THREE.PMREMGenerator(renderer);
  const studioEnv = enhanceLayers.has('studio');
  const envScene = studioEnv ? createStudioEnvironment() : new RoomEnvironment();
  environmentTarget = pmrem.fromScene(envScene, studioEnv ? 0.02 : 0.035);
  scene.environment = environmentTarget.texture;
  scene.environmentIntensity = studioEnv ? 1.3 : 0.86;
  if (studioEnv) disposeEnvironmentScene(envScene);
  else envScene.dispose();
  pmrem.dispose();

  function readSize() {
    let width = 0;
    let height = 0;

    if (parent === canvas && typeof window !== 'undefined') {
      width = window.innerWidth || 1;
      height = window.innerHeight || 1;
    } else {
      const rect = parent.getBoundingClientRect();
      width = rect.width || parent.clientWidth || 1;
      height = rect.height || parent.clientHeight || 1;
    }

    return {
      width: Math.max(1, Math.round(width)),
      height: Math.max(1, Math.round(height)),
    };
  }

  function applySize() {
    if (disposed) return;
    const { width, height } = readSize();
    viewportWidth = width;
    viewportHeight = height;

    const dpr = Math.min(
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
      isLowPower() ? LOW_POWER_DPR : MAX_DPR
    );

    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);

    camera.aspect = width / height;
    camera.updateProjectionMatrix();

    if (composer) composer.setSize(width, height, false);
    if (sectionEdgeEffect) {
      sectionEdgeEffect.uniforms.get('uResolution').value.set(width * dpr, height * dpr);
    }

    if (ready) {
      recomputeHero();

      if (currentView === 'hero' && !cameraTween) {
        camera.position.copy(heroPosition);
        controls.target.copy(heroTarget);
        controls.update();
      } else if (cameraTween && cameraTween.kind === 'intro') {
        // The intro destination is evaluated live; nothing else to retarget.
      }
    }

    measureLabels();
  }

  function scheduleResize() {
    if (disposed || resizeFrame) return;
    resizeFrame = window.requestAnimationFrame(() => {
      resizeFrame = 0;
      applySize();
    });
  }

  applySize();

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(scheduleResize);
    resizeObserver.observe(parent);
  }
  window.addEventListener('resize', scheduleResize);

  /* ------------------------------------------------------------------------
     Model loading
     ------------------------------------------------------------------------ */

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  const loadAttempt = (url) =>
    new Promise((resolve, reject) => {
      loader.load(
        url,
        resolve,
        (event) => {
          if (event && event.total > 0) {
            reportProgress((event.loaded / event.total) * 0.9);
          } else {
            reportProgress(0.12);
          }
        },
        (error) => reject(asError(error, 'The assembly could not be loaded.'))
      );
    });

  let gltf = null;
  let loadError = null;

  for (let attempt = 0; attempt < spec.modelUrls.length; attempt += 1) {
    try {
      gltf = await loadAttempt(spec.modelUrls[attempt]);
      break;
    } catch (error) {
      loadError = error;
    }
  }

  if (!gltf) {
    const failure = asError(loadError, 'The assembly could not be loaded.');
    notifyError(failure);
    dispose();
    throw failure;
  }

  reportProgress(0.94);
  scene.add(gltf.scene);
  scene.updateMatrixWorld(true);

  // rootName null means "the GLB scene itself is the assembly"; partPrefix null
  // means "every named child is a part". Together those let a model nobody
  // annotated still open as an exploded view.
  const assemblyRoot = spec.rootName
    ? gltf.scene.getObjectByName(spec.rootName)
    : gltf.scene;
  if (!assemblyRoot) {
    const failure = new Error(`${spec.rootName} was not found in the model.`);
    notifyError(failure);
    dispose();
    throw failure;
  }

  const candidates = [];
  for (const child of assemblyRoot.children) {
    if (!child.name) continue;
    if (spec.partPrefix && !child.name.startsWith(spec.partPrefix)) continue;
    candidates.push(child);
  }

  // A grouping function folds fine-grained nodes into readable clusters. The
  // holder groups sit at the root's identity, so re-parenting preserves every
  // world transform - nothing moves until the slider does.
  const found = spec.groupParts
    ? groupNodes(assemblyRoot, candidates, spec.groupParts)
    : candidates;

  if (!found.length) {
    const failure = new Error(
      `No ${spec.partPrefix ? `${spec.partPrefix}*` : 'named'} components were found in the assembly.`
    );
    notifyError(failure);
    dispose();
    throw failure;
  }

  const orderedObjects = [...found].sort((a, b) => {
    const ai = spec.parts[a.name]?.index ?? 100;
    const bi = spec.parts[b.name]?.index ?? 100;
    if (ai !== bi) return ai - bi;
    return a.name.localeCompare(b.name);
  });

  // Establish world-space base poses and per-part pieces before anything moves.
  const assemblyBox = new THREE.Box3().setFromObject(assemblyRoot);
  const assemblyCenter = assemblyBox.getCenter(new THREE.Vector3());

  const pbrTextures = await loadPbrTextures();
  orderedObjects.forEach((object, order) => {
    const library = makeClippedLabel(object.name, order + 1, spec.parts);
    const basePosition = object.position.clone();
    const baseBox = new THREE.Box3().setFromObject(object);
    const size = baseBox.getSize(new THREE.Vector3());
    const center = baseBox.getCenter(new THREE.Vector3());

    const vector = spec.explodeVectors ? spec.explodeVectors[object.name] : null;
    let direction;
    if (vector) {
      direction = new THREE.Vector3(vector[0], vector[1], vector[2]);
    } else if (spec.explodeMode === 'radial') {
      // Travel is proportional to how far the part already sits from the
      // centroid, so an unlabelled model separates along its own structure
      // without anyone authoring vectors. Core parts barely budge, which is
      // correct: they are what everything else is stacked around.
      direction = center.clone().sub(assemblyCenter).multiplyScalar(spec.explodeSpread);
    } else {
      const side = Math.sign(center.x - assemblyCenter.x) || 1;
      direction = new THREE.Vector3(side * 1.15, 0.2, 0.1);
    }

    object.updateWorldMatrix(true, false);
    const centerLocal = object.worldToLocal(center.clone());

    const part = {
      name: object.name,
      index: library.index,
      label: library.label,
      cn: library.cn,
      meta: library.meta,
      order,
      object,
      basePosition,
      baseQuaternion: object.quaternion.clone(),
      spinRate: kinematics?.parts?.[object.name] ?? 0,
      spinAxis: kinematicAxes.get(object.name) || null,
      baseBox,
      center,
      size,
      direction,
      anchorCenterLocal: centerLocal,
      staggerStart: order * 0.04,
      materialRecords: [],
      active: false,
      labelElement: null,
      markerElement: null,
      markerIndexElement: null,
      lineElement: null,
      labelWidth: 96,
      labelHeight: 26,
      markerSize: 22,
      markerX: 0,
      markerY: 0,
      markerVisible: false,
    };

    object.userData.partName = part.name;
    object.traverse((node) => {
      if (!node.isMesh) return;
      node.castShadow = true;
      node.receiveShadow = true;
      node.userData.partName = part.name;

      const source = Array.isArray(node.material) ? node.material : [node.material];
      const clones = source.map((material) => {
        const treated = applySurfaceDetail(
          material.clone(),
          spec.surfaceRecipes,
          enhanceLayers.has('detail'),
          pbrTextures
        );
        part.materialRecords.push({
          material: treated,
          emissive: treated.emissive ? treated.emissive.clone() : null,
          emissiveIntensity:
            typeof treated.emissiveIntensity === 'number' ? treated.emissiveIntensity : 0,
          baseTransparent: treated.transparent,
          baseOpacity: treated.opacity,
          baseMetalness: treated.metalness,
          baseDepthWrite: treated.depthWrite,
        });
        return treated;
      });

      node.material = Array.isArray(node.material) ? clones : clones[0];
    });

    partByName.set(part.name, part);
    pickTargets.push(object);
    parts.push(part);
  });

  // The hero camera is fitted to the *fully exploded* silhouette, not just the
  // assembled part stack, so the slider never pushes geometry out of frame.
  explodedBox.makeEmpty();
  for (const part of parts) {
    const shifted = part.baseBox.clone().translate(part.direction);
    explodedBox.union(shifted);
  }
  if (explodedBox.isEmpty()) explodedBox.copy(assemblyBox);

  function recomputeHero() {
    const sphere = explodedBox.getBoundingSphere(tmpSphere);
    heroTarget.copy(sphere.center);
    heroDistance = fitDistance(
      Math.max(sphere.radius, 1) * 1.02,
      camera.fov,
      camera.aspect,
      1.14
    );
    // Landscape tablets keep the masthead and the title but lose the rail and
    // the long copy. Bring the camera closer and drop the model below the
    // title so the two never collide.
    const compact = window.innerWidth > 900 && window.innerWidth <= 1439;
    if (compact) {
      heroDistance *= window.innerWidth <= 1180 ? 0.85 : 0.8;
      heroTarget.y += 0.55;
    }

    // Landscape phones use a slim bottom bar; bring the model forward into the
    // short remaining stage.
    if (window.innerHeight <= 520) {
      heroDistance *= 0.75;
    }

    heroDistance *= heroScale;

    // Narrow screens crop the UI to a title + deck; the pump's tall exploded
    // box otherwise leaves it tiny in the middle band. Per-assembly mobile
    // framing keeps it readable without changing the desktop shot.
    if (window.innerWidth <= 900) {
      const mobileScale = Number.isFinite(spec.mobileHeroScale) ? spec.mobileHeroScale : 1;
      heroDistance *= mobileScale;
    }

    // SECTION pushes in so the cross-section reads as the hero subject.
    heroDistance *= sectionHeroPush;

    // The hero fit itself must stay inside the far plane: a large ?fit= or a
    // tall portrait desktop window can otherwise push the nearest geometry
    // past camera.far and clip the whole machine to black. Clamp before use so
    // the invariant holds for every viewport, not just the tested ones.
    const farLimit = camera.far - sphere.radius - 2;
    heroDistance = Math.min(heroDistance, Math.max(farLimit, 1));

    heroPosition.copy(heroTarget).addScaledVector(heroDirection, heroDistance);
    // Zooming out past the far plane clips the whole machine to black. Keep
    // the orbit limit inside it as well.
    controls.maxDistance = Math.max(40, heroDistance, Math.min(heroDistance * 2.2, farLimit));
    controls.minDistance = Math.min(6, Math.max(2.2, heroDistance * 0.12));
  }

  recomputeHero();

  heroTarget = heroTarget.clone();
  heroPosition = heroPosition.clone();

  /* ------------------------------------------------------------------------
     Studio lighting, floor and contact shadow
     ------------------------------------------------------------------------ */

  const explodedSize = explodedBox.getSize(new THREE.Vector3());
  const explodedCenter = explodedBox.getCenter(new THREE.Vector3());
  const span = Math.max(explodedSize.x, 6);
  const floorY = explodedBox.min.y - Math.max(0.35, explodedSize.y * 0.12);

  const lightScale = Number.isFinite(spec.lightScale) ? spec.lightScale : 1;

  const keyLight = new THREE.DirectionalLight(0xffd6b0, 3.1 * lightScale);
  keyLight.position.set(
    explodedCenter.x - span * 0.55,
    explodedCenter.y + span * 0.87,
    explodedCenter.z + span * 0.64
  );
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 0.5;
  keyLight.shadow.camera.far = span * 4;
  const shadowSpan = Math.max(explodedSize.x * 0.68, 5) + 2.5;
  keyLight.shadow.camera.left = -shadowSpan;
  keyLight.shadow.camera.right = shadowSpan;
  keyLight.shadow.camera.top = shadowSpan;
  keyLight.shadow.camera.bottom = -shadowSpan;
  keyLight.shadow.bias = -0.00025;
  keyLight.shadow.normalBias = 0.018;
  keyLight.shadow.radius = 6;
  const keyTarget = new THREE.Object3D();
  keyTarget.position.copy(explodedCenter);
  keyLight.target = keyTarget;
  scene.add(keyTarget, keyLight);

  const rimLight = new THREE.DirectionalLight(0x8fb4ff, 2.5 * lightScale);
  rimLight.position.set(
    explodedCenter.x + span * 0.72,
    explodedCenter.y + span * 0.35,
    explodedCenter.z - span * 0.82
  );
  const rimTarget = new THREE.Object3D();
  rimTarget.position.copy(explodedCenter);
  rimLight.target = rimTarget;
  scene.add(rimTarget, rimLight);

  const fillLight = new THREE.DirectionalLight(0xa9c0df, 0.85 * lightScale);
  fillLight.position.set(
    explodedCenter.x - span * 0.55,
    explodedCenter.y + span * 0.2,
    explodedCenter.z - span * 0.55
  );
  const fillTarget = new THREE.Object3D();
  fillTarget.position.copy(explodedCenter);
  fillLight.target = fillTarget;
  scene.add(fillTarget, fillLight);

  scene.add(new THREE.HemisphereLight(0x8ea7c9, 0x05070a, 0.28 * lightScale));

  const shadowFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(span * 9, span * 9),
    new THREE.ShadowMaterial({ color: 0x000000, opacity: 0.38, transparent: true })
  );
  shadowFloor.rotation.x = -Math.PI * 0.5;
  shadowFloor.position.set(explodedCenter.x, floorY, explodedCenter.z);
  shadowFloor.receiveShadow = true;
  shadowFloor.matrixAutoUpdate = false;
  shadowFloor.updateMatrix();
  scene.add(shadowFloor);

  // Per-part contact pools: a soft ground pool under every component that
  // tracks its exploded x/z and fades/enlarges with height above the floor, so
  // separated parts stay grounded instead of floating over one static blob.
  // Cheap (one transparent quad each, no extra render pass) -> mobile-safe.
  const contactTexture = createContactShadowTexture();
  const poolGeometry = new THREE.PlaneGeometry(1, 1);
  for (const part of parts) {
    const pool = new THREE.Mesh(
      poolGeometry,
      new THREE.MeshBasicMaterial({
        map: contactTexture,
        color: 0x000000,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: false,
      })
    );
    pool.rotation.x = -Math.PI * 0.5;
    pool.position.y = floorY + 0.002;
    pool.renderOrder = -1;
    pool.raycast = () => {};
    scene.add(pool);
    part.contactPool = pool;
  }

  function updateContactPools() {
    for (const part of parts) {
      const pool = part.contactPool;
      if (!pool) continue;
      const dx = part.object.position.x - part.basePosition.x;
      const dy = part.object.position.y - part.basePosition.y;
      const dz = part.object.position.z - part.basePosition.z;
      const height = Math.max(0, part.center.y + dy - floorY);
      const footprint = Math.max(part.size.x, part.size.z);
      const size = footprint * (1.15 + height * 0.05);
      pool.position.x = part.center.x + dx;
      pool.position.z = part.center.z + dz;
      pool.scale.set(size, size, 1);
      pool.material.opacity = 0.55 * Math.exp(-height * 0.045);
      if (part.capMesh) {
        part.capMesh.position.x = part.center.x + dx;
        part.capMesh.position.y = part.center.y + dy;
      }
    }
  }

  /* ------------------------------------------------------------------------
     Optional flow overlay
     ------------------------------------------------------------------------
     A tiny particle stream along a config path. It is depth-tested, so the
     solid casing hides the internal stretch; CUT/GHOST reveals the whole
     route. RUN drives it, and it fades out as the plate explodes. */

  function makeFlowSprite() {
    if (typeof document === 'undefined') return null;
    const size = 64;
    const sprite = document.createElement('canvas');
    sprite.width = size;
    sprite.height = size;
    const context = sprite.getContext('2d');
    if (!context) return null;
    const gradient = context.createRadialGradient(
      size * 0.5, size * 0.5, 0,
      size * 0.5, size * 0.5, size * 0.5
    );
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.35, 'rgba(220,245,255,0.85)');
    gradient.addColorStop(1, 'rgba(120,210,255,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
    const texture = new THREE.CanvasTexture(sprite);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  const flowConfigs = Array.isArray(spec.flows)
    ? spec.flows.filter(
        (config) => config && Array.isArray(config.path) && config.path.length > 1
      )
    : spec.flow && Array.isArray(spec.flow.path) && spec.flow.path.length > 1
      ? [{ ...spec.flow, window: [0, 1] }]
      : [];
  const flowCycle = Number.isFinite(spec.flowCycle) ? spec.flowCycle : 10;
  let flowClock = 0;
  flows = flowConfigs.map((config) => {
    const points = config.path.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.25);
    const count = Math.max(8, config.count || 72);
    const positions = new Float32Array(count * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color: config.color ?? 0x5cc8ff,
      size: config.size ?? 0.55,
      map: makeFlowSprite(),
      transparent: true,
      opacity: config.opacity ?? 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      toneMapped: false,
    });
    const object = new THREE.Points(geometry, material);
    object.frustumCulled = false;
    object.renderOrder = 5;
    scene.add(object);
    const window = Array.isArray(config.window) ? config.window : [0, 1];
    return {
      curve,
      count,
      geometry,
      material,
      object,
      positions,
      point: new THREE.Vector3(),
      phase: config.phase ?? 0,
      speed: config.speed ?? 0.18,
      baseOpacity: material.opacity,
      start: Math.min(window[0], window[1]),
      end: Math.max(window[0], window[1]),
    };
  });

  function updateFlow(delta) {
    if (!flows.length) return;
    const active = runOn && explodeCurrent < 0.35;
    if (!active) {
      for (const stream of flows) stream.object.visible = false;
      return;
    }

    flowClock = (flowClock + delta) % flowCycle;
    const cyclePhase = flowClock / flowCycle;
    const explodeFade = 1 - smoothstep(0.05, 0.3, explodeCurrent);

    for (const stream of flows) {
      const visible =
        cyclePhase >= stream.start &&
        cyclePhase <= stream.end;
      stream.object.visible = visible;
      if (!visible) continue;

      // Section/ghost are teaching views: draw the stream over the cut so the
      // whole route reads even when the far wall is in front of it. Solid
      // keeps depth testing, so only the external stretch shows through.
      stream.material.depthTest = sectionMode === 'solid';
      stream.material.opacity =
        stream.baseOpacity *
        explodeFade *
        smoothstep(stream.start, stream.start + 0.035, cyclePhase) *
        (1 - smoothstep(stream.end - 0.035, stream.end, cyclePhase));

      stream.phase = (stream.phase + delta * stream.speed) % 1;
      for (let i = 0; i < stream.count; i += 1) {
        const t = (i / stream.count + stream.phase) % 1;
        stream.curve.getPointAt(t, stream.point);
        const offset = i * 3;
        stream.positions[offset] = stream.point.x;
        stream.positions[offset + 1] = stream.point.y;
        stream.positions[offset + 2] = stream.point.z;
      }
      stream.geometry.attributes.position.needsUpdate = true;
    }
  }

  /* ------------------------------------------------------------------------
     Labels (SVG leader lines + HTML callouts)
     ------------------------------------------------------------------------ */

  function measureLabels() {
    if (!labels.length) return;
    for (const part of parts) {
      if (part.labelElement) {
        part.labelWidth = Math.max(60, part.labelElement.offsetWidth || 96);
        part.labelHeight = Math.max(18, part.labelElement.offsetHeight || 26);
      }
      if (part.markerElement) {
        part.markerSize = Math.max(12, part.markerElement.offsetWidth || 22);
      }
    }

    // Cache the UI edge bounds so the per-frame label code never forces a
    // layout read. These are read-only probes; the UI still owns the layout.
    const hero = document.querySelector('.hero');
    const rail = document.querySelector('.rail');
    stageHeroRight = hero ? hero.getBoundingClientRect().right : 0;
    stageRailLeft = rail ? rail.getBoundingClientRect().left : 0;

    labelsMeasured = true;
  }

  function createLabels() {
    if (!labelsRoot) return;

    labelsRoot.replaceChildren();
    const svgNs = 'http://www.w3.org/2000/svg';

    labelsSvg = document.createElementNS(svgNs, 'svg');
    labelsSvg.setAttribute('class', 'label-lines');
    labelsSvg.setAttribute('aria-hidden', 'true');
    labelsSvg.setAttribute('width', '100%');
    labelsSvg.setAttribute('height', '100%');
    labelsSvg.style.position = 'absolute';
    labelsSvg.style.inset = '0';
    labelsSvg.style.width = '100%';
    labelsSvg.style.height = '100%';
    labelsSvg.style.overflow = 'visible';
    labelsSvg.style.pointerEvents = 'none';
    labelsRoot.appendChild(labelsSvg);

    // Leader lines are created up front but only the active one is displayed.
    for (const part of parts) {
      const path = document.createElementNS(svgNs, 'path');
      path.setAttribute('class', 'label-line');
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', 'rgba(232, 237, 245, 0.32)');
      path.setAttribute('stroke-width', '1');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('vector-effect', 'non-scaling-stroke');
      path.setAttribute('opacity', '0');
      path.style.display = 'none';
      labelsSvg.appendChild(path);
      labelLines.push(path);
      part.lineElement = path;
    }

    // Markers are the always-on annotation. They sit directly on the part and
    // carry only the numbered chip; the verbose callout is shown on demand.
    for (const part of parts) {
      const marker = document.createElement('div');
      marker.className = 'part-marker is-hidden';
      marker.dataset.part = part.name;
      marker.style.position = 'absolute';
      marker.style.left = '0';
      marker.style.top = '0';
      marker.style.width = 'var(--part-marker-size, 22px)';
      marker.style.height = 'var(--part-marker-size, 22px)';
      marker.style.boxSizing = 'border-box';
      marker.style.display = 'flex';
      marker.style.alignItems = 'center';
      marker.style.justifyContent = 'center';
      marker.style.borderRadius = '50%';
      marker.style.border =
        '1px solid var(--part-marker-border, rgba(232, 237, 245, 0.34))';
      marker.style.background =
        'var(--part-marker-bg, rgba(7, 9, 12, 0.76))';
      marker.style.color = 'var(--part-marker-color, #e8edf5)';
      marker.style.fontFamily =
        'var(--font-mono, "JetBrains Mono", monospace)';
      marker.style.fontSize = 'var(--part-marker-font-size, 7.5px)';
      marker.style.fontWeight = '500';
      marker.style.lineHeight = '1';
      marker.style.letterSpacing = '0.03em';
      marker.style.fontVariantNumeric = 'tabular-nums';
      marker.style.boxShadow = '0 1px 4px rgba(0, 0, 0, 0.24)';
      marker.style.backdropFilter = 'blur(6px)';
      marker.style.webkitBackdropFilter = 'blur(6px)';
      marker.style.pointerEvents = 'auto';
      marker.style.cursor = 'pointer';
      marker.style.willChange = 'transform, opacity';
      marker.style.visibility = 'hidden';
      marker.style.opacity = '0';
      marker.style.transform =
        'translate3d(-100px, -100px, 0) translate(-50%, -50%)';

      marker.addEventListener('pointerenter', () => {
        if (ready && !disposed) setHover(part.name);
      });
      marker.addEventListener('pointerleave', () => {
        if (ready && !disposed) setHover(null);
      });
      marker.addEventListener('click', (event) => {
        if (!ready || disposed) return;
        event.preventDefault();
        event.stopPropagation();
        selectPart(part.name);
      });

      const number = document.createElement('span');
      number.className = 'part-marker__index';
      number.textContent = String(part.index).padStart(2, '0');
      number.style.display = 'block';
      number.style.color = 'inherit';
      number.style.font = 'inherit';
      number.style.lineHeight = '1';
      number.style.letterSpacing = 'inherit';

      marker.appendChild(number);
      labelsRoot.appendChild(marker);

      part.markerElement = marker;
      part.markerIndexElement = number;
    }

    for (const part of parts) {
      const element = document.createElement('div');
      element.className = 'part-label is-hidden';
      element.dataset.part = part.name;

      const index = document.createElement('span');
      index.className = 'part-label__index';
      index.textContent = String(part.index).padStart(2, '0');

      const name = document.createElement('span');
      name.className = 'part-label__name';
      name.textContent = part.label;

      const meta = document.createElement('span');
      meta.className = 'part-label__meta';
      meta.textContent = part.meta;

      element.append(index, name, meta);
      element.style.position = 'absolute';
      element.style.left = '0';
      element.style.top = '0';
      element.style.visibility = 'hidden';
      element.style.willChange = 'transform, opacity';
      element.style.pointerEvents = 'none';

      labelsRoot.appendChild(element);

      part.labelElement = element;
      labels.push(part);
    }

    measureLabels();

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (!disposed) measureLabels();
      });
    }
  }

  createLabels();

  /* ------------------------------------------------------------------------
     Part highlight state
     ------------------------------------------------------------------------ */

  function syncPartStyles() {
    const next = hoveredName || highlightName || focusedName || null;
    if (next === activeName) return;
    activeName = next;

    for (const part of parts) {
      const active = part.name === activeName;
      if (active === part.active) continue;
      part.active = active;

      for (const record of part.materialRecords) {
        const material = record.material;
        if (!material || !record.emissive) continue;
        if (active) {
          // A whisper of self-illumination. The dark metal needs very little
          // emissive energy before it reads as orange, so keep the output low.
          material.emissive.copy(record.emissive).lerp(accentColor, 0.62);
          material.emissiveIntensity = 0.1;
        } else {
          material.emissive.copy(record.emissive);
          material.emissiveIntensity = record.emissiveIntensity;
        }
      }

      part.labelElement?.classList.toggle('is-active', active);
      part.lineElement?.classList.toggle('is-active', active);

      if (part.markerElement) {
        part.markerElement.classList.toggle('is-active', active);
        part.markerElement.style.borderColor = active
          ? 'var(--part-marker-active-border, rgba(226, 90, 32, 0.95))'
          : 'var(--part-marker-border, rgba(232, 237, 245, 0.34))';
        part.markerElement.style.backgroundColor = active
          ? 'var(--part-marker-active-bg, rgba(13, 17, 23, 0.94))'
          : 'var(--part-marker-bg, rgba(7, 9, 12, 0.76))';
        part.markerElement.style.color = active
          ? 'var(--part-marker-active-color, #e25a20)'
          : 'var(--part-marker-color, #e8edf5)';
        part.markerElement.style.boxShadow = active
          ? 'var(--part-marker-active-shadow, 0 0 0 3px rgba(226, 90, 32, 0.14), 0 1px 5px rgba(0, 0, 0, 0.28))'
          : '0 1px 4px rgba(0, 0, 0, 0.24)';
      }
    }
  }

  function setHover(name) {
    if (name && !partByName.has(name)) name = null;
    if (name === hoveredName) return;
    hoveredName = name;
    syncPartStyles();
    canvas.style.cursor = name ? 'pointer' : '';
    if (typeof onPartHover === 'function') onPartHover(name);
  }

  function highlightPart(name) {
    const next = name && partByName.has(name) ? name : null;
    if (next === highlightName) return;
    highlightName = next;
    syncPartStyles();
  }

  function pickAt(clientX, clientY) {
    if (!ready || disposed) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    pointerNdc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(pickTargets, true);
    for (const hit of hits) {
      let node = hit.object;
      while (node && !node.userData.partName) node = node.parent;
      if (node?.userData.partName) return node.userData.partName;
    }
    return null;
  }

  function selectPart(name) {
    const next = name && partByName.has(name) ? name : null;
    highlightName = next;
    syncPartStyles();
    if (typeof onPartSelect === 'function') onPartSelect(next);
    if (next) {
      focusPart(next);
    } else if (currentView === 'part' || focusedName) {
      // Clicking empty space while inspecting returns to the plate view rather
      // than leaving the camera stranded in a close-up with no selection.
      focusPart(null);
    }
  }

  /* ------------------------------------------------------------------------
     Camera tweens / views
     ------------------------------------------------------------------------ */

  function currentOrbitDirection() {
    const direction = tmpVector
      .copy(camera.position)
      .sub(controls.target);
    if (direction.lengthSq() < 0.000001) direction.copy(heroDirection);
    return direction.normalize();
  }

  function beginTween({ kind, partName = null, direction = null, duration, ease }) {
    cameraTween = {
      kind,
      partName,
      direction: (direction || heroDirection).clone(),
      fromPosition: camera.position.clone(),
      fromTarget: controls.target.clone(),
      elapsed: 0,
      duration,
      ease,
    };
    currentView = 'transition';
    if (autoEnabled) {
      controls.autoRotate = false;
      autoResumeAt = performance.now() + AUTO_RESUME_DELAY;
    }
  }

  function focusFraming(sphere) {
    // Narrow screens need more context: pull back and bias the target toward
    // the assembly centre so the selected part does not push the rest of the
    // machine out of frame.
    const narrow = camera.aspect < 0.9;
    const tablet = camera.aspect >= 0.9 && camera.aspect < 1.5;
    const focusScale = Number.isFinite(spec.focusScale) ? spec.focusScale : 1;
    const target = sphere.center
      .clone()
      .lerp(explodedCenter, narrow ? 0.55 : tablet ? 0.5 : 0.4);
    const distance = THREE.MathUtils.clamp(
      fitDistance(
        Math.max(sphere.radius, 0.5) * 1.12,
        camera.fov,
        camera.aspect,
        1.16
      ) * (narrow ? 2.2 : tablet ? 1.85 : FOCUS_DISTANCE_SCALE) * focusScale,
      controls.minDistance,
      controls.maxDistance
    );
    return { target, distance };
  }

  function focusPart(name) {
    if (disposed || !ready) return;

    if (!name || !partByName.has(name)) {
      focusedName = null;
      syncPartStyles();
      if (prefersReducedMotion()) {
        cameraTween = null;
        camera.position.copy(heroPosition);
        controls.target.copy(heroTarget);
        controls.update();
        currentView = 'hero';
        return;
      }
      beginTween({
        kind: 'hero',
        duration: FOCUS_DURATION,
        ease: easeInOutCubic,
      });
      return;
    }

    focusedName = name;
    syncPartStyles();
    if (prefersReducedMotion()) {
      cameraTween = null;
      const part = partByName.get(name);
      const box = new THREE.Box3().setFromObject(part.object);
      const sphere = box.getBoundingSphere(tmpSphere);
      const direction = currentOrbitDirection();
      const { target, distance } = focusFraming(sphere);
      controls.target.copy(target);
      camera.position.copy(target).addScaledVector(direction, distance);
      controls.update();
      currentView = 'part';
      return;
    }

    beginTween({
      kind: 'focus',
      partName: name,
      direction: currentOrbitDirection(),
      duration: FOCUS_DURATION,
      ease: easeInOutCubic,
    });
  }

  function resetCamera() {
    focusPart(null);
  }

  function updateCameraTween(delta) {
    if (!cameraTween) return;

    const tween = cameraTween;
    tween.elapsed += delta;
    const t = clamp01(tween.elapsed / tween.duration);
    const eased = tween.ease(t);

    let destinationPosition;
    let destinationTarget;

    if (tween.kind === 'focus' && tween.partName && partByName.has(tween.partName)) {
      const part = partByName.get(tween.partName);
      const box = new THREE.Box3().setFromObject(part.object);
      const sphere = box.getBoundingSphere(tmpSphere);
      const { target, distance } = focusFraming(sphere);
      destinationTarget = target;
      destinationPosition = tmpVectorB
        .copy(target)
        .addScaledVector(tween.direction, distance);
    } else {
      destinationTarget = heroTarget;
      destinationPosition = heroPosition;
    }

    camera.position.lerpVectors(
      tween.fromPosition,
      destinationPosition,
      eased
    );
    controls.target.lerpVectors(
      tween.fromTarget,
      destinationTarget,
      eased
    );

    if (t >= 1) {
      camera.position.copy(destinationPosition);
      controls.target.copy(destinationTarget);
      const kind = tween.kind;
      const partName = tween.partName;
      cameraTween = null;
      if (kind === 'focus') {
        currentView = 'part';
        focusedName = partName;
      } else {
        currentView = 'hero';
        focusedName = null;
      }
      if (autoEnabled) autoResumeAt = performance.now() + AUTO_RESUME_DELAY;
    }
  }

  function playIntro() {
    if (userInteracted) {
      camera.position.copy(heroPosition);
      controls.target.copy(heroTarget);
      controls.update();
      currentView = 'hero';
      return;
    }

    if (prefersReducedMotion()) {
      camera.position.copy(heroPosition);
      controls.target.copy(heroTarget);
      controls.update();
      currentView = 'hero';
      return;
    }

    const startPosition = heroPosition
      .clone()
      .addScaledVector(heroDirection, heroDistance * 0.16);
    startPosition.y += heroDistance * 0.025;
    camera.position.copy(startPosition);
    controls.target.copy(heroTarget);
    controls.update();

    beginTween({
      kind: 'intro',
      duration: INTRO_DURATION,
      ease: easeOutCubic,
    });
  }

  /* ------------------------------------------------------------------------
     Explode
     ------------------------------------------------------------------------ */

  function updateExplode(delta) {
    if (Math.abs(explodeTarget - explodeCurrent) < 0.00015) {
      explodeCurrent = explodeTarget;
    } else {
      explodeCurrent = damp(explodeCurrent, explodeTarget, 4.6, delta);
      if (Math.abs(explodeTarget - explodeCurrent) < 0.00015) {
        explodeCurrent = explodeTarget;
      }
    }

    for (const part of parts) {
      const start = part.staggerStart;
      const local =
        explodeCurrent <= start
          ? 0
          : explodeCurrent >= 1
            ? 1
            : smoothstep(start, 1, explodeCurrent);
      part.object.position
        .copy(part.basePosition)
        .addScaledVector(part.direction, local);
    }
  }

  function updateKinematics(delta) {
    if (!kinematics) return;
    if (runOn) {
      kinematicAngle = advanceSpinAngle(
        kinematicAngle,
        kinematics.speed,
        delta,
        explodeCurrent
      );
    }
    for (const part of parts) {
      if (!part.spinRate) continue;
      applySpin(
        part.object,
        part.baseQuaternion,
        part.spinAxis || kinematicAxis,
        kinematicAngle * part.spinRate
      );
    }
  }

  /* ------------------------------------------------------------------------
     Labels per frame
     ------------------------------------------------------------------------ */

  function hideMarker(part) {
    if (!part.markerElement) return;
    part.markerVisible = false;
    part.markerElement.classList.add('is-hidden');
    part.markerElement.style.opacity = '0';
    part.markerElement.style.visibility = 'hidden';
  }

  function hideLabel(part) {
    if (!part.labelElement) return;
    part.labelElement.classList.add('is-hidden');
    part.labelElement.classList.remove('is-active');
    part.labelElement.style.opacity = '0';
    part.labelElement.style.visibility = 'hidden';
    if (part.lineElement) {
      part.lineElement.style.display = 'none';
      part.lineElement.setAttribute('opacity', '0');
      part.lineElement.classList.remove('is-active');
    }
  }

  function updateLabels() {
    if (!labelsRoot || !labels.length) return;

    labelViewportWidth = labelsRoot.clientWidth || viewportWidth || 1;
    labelViewportHeight = labelsRoot.clientHeight || viewportHeight || 1;

    if (!labelsMeasured) measureLabels();

    const width = labelViewportWidth;
    const height = labelViewportHeight;
    // While a part is being inspected, the camera is locked to it, so the
    // annotation stays on that part even if the pointer brushes another rail
    // row. Ordinary hover resumes as soon as we return to the plate view.
    const activeNameResolved = focusedName || activeName || null;
    const activePart = activeNameResolved
      ? partByName.get(activeNameResolved)
      : null;
    let calloutAnchor = null;

    // Pass 1: markers. They are the always-on annotation and follow the part
    // centre. Screen-edge clamping keeps them reachable while orbiting.
    for (const part of parts) {
      if (!part.markerElement) continue;

      const fadeStart = 0.12 + part.order * 0.012;
      const fadeEnd = fadeStart + 0.12;
      let markerAlpha = smoothstep(fadeStart, fadeEnd, explodeCurrent);

      if (part.name === activeNameResolved) {
        markerAlpha = Math.max(
          markerAlpha,
          smoothstep(0.12, 0.2, explodeCurrent)
        );
      }

      // In inspection view the focused marker leads; everything else recedes
      // so the close-up does not turn into a field of floating numbers.
      if (
        currentView === 'part' &&
        focusedName &&
        part.name !== focusedName
      ) {
        markerAlpha *= 0.18;
      }

      if (explodeCurrent <= 0.12 || markerAlpha <= 0.002) {
        hideMarker(part);
        continue;
      }

      const world = tmpVector.copy(part.anchorCenterLocal);
      part.object.localToWorld(world);

      const cameraSpace = tmpVectorB
        .copy(world)
        .applyMatrix4(camera.matrixWorldInverse);

      if (cameraSpace.z > -camera.near) {
        hideMarker(part);
        continue;
      }

      const ndc = tmpVectorC.copy(world).project(camera);
      if (ndc.z < -1 || ndc.z > 1) {
        hideMarker(part);
        continue;
      }

      const rawX = (ndc.x * 0.5 + 0.5) * width;
      const rawY = (-ndc.y * 0.5 + 0.5) * height;
      const half = part.markerSize * 0.5;
      const minX = 14 + half;
      const maxX = Math.max(minX, width - 14 - half);
      const minY = 14 + half;
      const maxY = Math.max(minY, height - 14 - half);

      const markerX = THREE.MathUtils.clamp(rawX, minX, maxX);
      const markerY = THREE.MathUtils.clamp(rawY, minY, maxY);

      part.markerX = markerX;
      part.markerY = markerY;
      part.markerVisible = true;

      const marker = part.markerElement;
      marker.classList.remove('is-hidden');
      marker.style.visibility = 'visible';
      marker.style.opacity = markerAlpha.toFixed(3);
      marker.style.transform =
        `translate3d(${markerX.toFixed(2)}px, ${markerY.toFixed(2)}px, 0) translate(-50%, -50%)`;
      marker.classList.toggle(
        'is-active',
        part.name === (activePart?.name || null)
      );

      if (part === activePart) {
        calloutAnchor = {
          x: markerX,
          y: markerY,
          alpha: smoothstep(0.12, 0.2, explodeCurrent),
        };
      }
    }

    // Pass 2: one callout at most. Everything else stays hidden.
    for (const part of parts) {
      if (part !== activePart || !calloutAnchor) {
        hideLabel(part);
      }
    }

    if (!activePart || !calloutAnchor || !activePart.labelElement) return;

    const part = activePart;
    const halfWidth = part.labelWidth * 0.5;
    const halfHeight = part.labelHeight * 0.5;
    const desktop = width >= 901;

    // Safe stage boxes. x/y describe the outer edges of the callout card, so
    // the card cannot drift over the hero copy (left) or index rail (right).
    let minX;
    let maxX;
    let minY;
    let maxY;

    if (desktop) {
      const stageLeft =
        stageHeroRight > 0 && stageHeroRight < width * 0.9
          ? Math.max(width * 0.34, stageHeroRight + 12)
          : width * 0.34;
      const stageRight =
        stageRailLeft > width * 0.5
          ? Math.min(width * 0.76, stageRailLeft - 12)
          : width * 0.76;
      minX = stageLeft + halfWidth + 2;
      maxX = stageRight - halfWidth - 2;
      minY = height * 0.16 + halfHeight + 2;
      maxY = height * 0.78 - halfHeight - 2;
    } else {
      // Mobile (and narrow tablet) keeps the card in the middle band, clear of
      // the hero copy above and the transport deck below.
      minX = 16 + halfWidth + 2;
      maxX = width - 16 - halfWidth - 2;
      minY = height * 0.44 + halfHeight + 2;
      maxY = height * 0.72 - halfHeight - 2;
    }

    const safeX =
      maxX >= minX
        ? THREE.MathUtils.clamp(calloutAnchor.x, minX, maxX)
        : width * 0.5;
    const safeYMin = maxY >= minY ? minY : height * 0.5;
    const safeYMax = maxY >= minY ? maxY : height * 0.5;

    const middleY = (safeYMin + safeYMax) * 0.5;
    const gap = halfHeight + 34;
    const preferredY =
      calloutAnchor.y > middleY
        ? calloutAnchor.y - gap
        : calloutAnchor.y + gap;
    const safeY = THREE.MathUtils.clamp(preferredY, safeYMin, safeYMax);

    part.labelElement.style.transform =
      `translate3d(${safeX.toFixed(2)}px, ${safeY.toFixed(2)}px, 0) translate(-50%, -50%)`;
    part.labelElement.style.opacity = calloutAnchor.alpha.toFixed(3);
    part.labelElement.style.visibility = 'visible';
    part.labelElement.classList.remove('is-hidden');
    part.labelElement.classList.add('is-active');

    if (part.lineElement) {
      const edgeX =
        safeX +
        THREE.MathUtils.clamp(
          calloutAnchor.x - safeX,
          -halfWidth - 2,
          halfWidth + 2
        );
      const edgeY =
        safeY +
        THREE.MathUtils.clamp(
          calloutAnchor.y - safeY,
          -halfHeight - 2,
          halfHeight + 2
        );

      const dx = edgeX - calloutAnchor.x;
      const dy = edgeY - calloutAnchor.y;
      const length = Math.hypot(dx, dy) || 1;
      const startDistance = part.markerSize * 0.5 + 2;
      const startX = calloutAnchor.x + (dx / length) * startDistance;
      const startY = calloutAnchor.y + (dy / length) * startDistance;

      part.lineElement.setAttribute(
        'd',
        `M ${startX.toFixed(2)} ${startY.toFixed(2)} ` +
          `L ${edgeX.toFixed(2)} ${edgeY.toFixed(2)}`
      );
      part.lineElement.setAttribute('opacity', calloutAnchor.alpha.toFixed(3));
      part.lineElement.style.display = '';
      part.lineElement.classList.add('is-active');
    }
  }

  /* ------------------------------------------------------------------------
     Pointer / site interaction
     ------------------------------------------------------------------------ */

  function updatePointerNdc(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    pointerNdc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
  }

  function onPointerDown(event) {
    if (disposed) return;
    if (typeof event.button === 'number' && event.button !== 0) return;

    pointerDown.valid = true;
    pointerDown.dragged = false;
    pointerDown.x = event.clientX;
    pointerDown.y = event.clientY;
    pointerDown.time = performance.now();
    pointerActive = true;

    if (autoEnabled) {
      controls.autoRotate = false;
      autoResumeAt = performance.now() + AUTO_RESUME_DELAY;
    }
  }

  function onPointerMove(event) {
    if (disposed) return;

    if (pointerDown.valid) {
      const dx = event.clientX - pointerDown.x;
      const dy = event.clientY - pointerDown.y;
      if (dx * dx + dy * dy > 36) pointerDown.dragged = true;
    }

    pointerInside = true;
    updatePointerNdc(event.clientX, event.clientY);
    pointerDirty = true;
  }

  function finishPointer(event, cancelled = false) {
    const wasClick =
      pointerDown.valid &&
      !cancelled &&
      !pointerDown.dragged &&
      performance.now() - pointerDown.time < 800;

    pointerDown.valid = false;
    pointerDown.dragged = false;
    pointerActive = false;

    if (autoEnabled) autoResumeAt = performance.now() + AUTO_RESUME_DELAY;

    if (!wasClick) return;

    const rect = canvas.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    ) {
      return;
    }

    selectPart(pickAt(event.clientX, event.clientY));
  }

  function onPointerUp(event) {
    finishPointer(event, false);
  }

  function onPointerCancel(event) {
    finishPointer(event, true);
  }

  function onPointerLeave() {
    if (disposed) return;
    pointerInside = false;
    pointerDirty = false;
    setHover(null);
  }

  function onWindowBlur() {
    pointerDown.valid = false;
    pointerDown.dragged = false;
    pointerActive = false;
    if (autoEnabled) autoResumeAt = performance.now() + AUTO_RESUME_DELAY;
  }

  function onControlsStart() {
    userInteracted = true;
    currentView = 'free';
    if (cameraTween) cameraTween = null;
    if (autoEnabled) {
      controls.autoRotate = false;
      autoResumeAt = performance.now() + AUTO_RESUME_DELAY;
    }
  }

  function onControlsEnd() {
    if (autoEnabled) autoResumeAt = performance.now() + AUTO_RESUME_DELAY;
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerleave', onPointerLeave);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerCancel);
  window.addEventListener('blur', onWindowBlur);
  controls.addEventListener('start', onControlsStart);
  controls.addEventListener('end', onControlsEnd);

  /* ------------------------------------------------------------------------
     Post-processing (optional; always fall back to direct rendering)
     ------------------------------------------------------------------------ */

  async function createComposer() {
    let candidate = null;
    try {
      // Dynamic import keeps the viewer alive even if the postprocessing module
      // itself cannot be resolved. Import map / vendor failures are non-fatal.
      const postprocessing = await import('postprocessing');

      candidate = new postprocessing.EffectComposer(renderer, {
        frameBufferType: THREE.HalfFloatType,
        multisampling: 0,
        // The scene pass must carry a stencil buffer or section capping cannot
        // mark the cut opening inside the composer's input target.
        stencilBuffer: true,
      });

      const renderPass = new postprocessing.RenderPass(scene, camera);

      // Screen-space AO first: it has to darken the crevices before Bloom picks
      // up highlights and before tone mapping compresses them.
      //
      // Two units matter here. `radius` is a fraction of the viewport height, so
      // 0.02 is ~30px at 1500px - about the width of a gear tooth gap; the 0.18
      // default spans half the screen and turns the whole part grey. And
      // `luminanceInfluence` must stay near zero: it fades AO out on bright
      // pixels, and polished metal is bright everywhere, which silently deletes
      // the occlusion this is here to add.
      const effects = [];
      if (enhanceLayers.has('ao')) {
        const lowPower = isLowPower();
        const normalPass = new postprocessing.NormalPass(scene, camera, {
          resolutionScale: lowPower ? 0.5 : 1,
        });
        // Stencil-only capping meshes and the cut-face plane must not pollute
        // the AO normal/depth buffer; hide their layer for this pass only.
        const renderNormals = normalPass.render.bind(normalPass);
        normalPass.render = (r, input, output, dt, stencilTest) => {
          camera.layers.disable(CAP_LAYER);
          renderNormals(r, input, output, dt, stencilTest);
          camera.layers.enable(CAP_LAYER);
        };
        normalPassRef = normalPass;
        const ssao = new postprocessing.SSAOEffect(camera, normalPass.texture, {
          blendFunction: postprocessing.BlendFunction.MULTIPLY,
          samples: lowPower ? 8 : 16,
          rings: lowPower ? 4 : 7,
          resolutionScale: lowPower ? 0.5 : 1,
          radius: 0.02,
          intensity: 1.6,
          bias: 0.03,
          fade: 0.01,
          luminanceInfluence: 0,
          distanceThreshold: 0.97,
          distanceFalloff: 0.03,
          minRadiusScale: 0.1,
          worldDistanceThreshold: 60,
          worldDistanceFalloff: 20,
          worldProximityThreshold: 0.5,
          worldProximityFalloff: 0.1,
        });
        candidate.addPass(renderPass);
        candidate.addPass(normalPass);
        effects.push(ssao);

        // Crisp technical line-work in SECTION: a screen-space normal-
        // discontinuity edge over the AO normal buffer outlines the cut
        // boundary and part edges (HOOPS cut-edges look). Off outside SECTION.
        const edgeEffect = new postprocessing.Effect(
          'SectionEdge',
          `
          uniform sampler2D uNormals;
          uniform vec2 uResolution;
          uniform float uStrength;
          void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
            vec2 texel = 1.5 / uResolution;
            vec3 n = texture2D(uNormals, uv).xyz;
            vec3 nx = texture2D(uNormals, uv + vec2(texel.x, 0.0)).xyz;
            vec3 ny = texture2D(uNormals, uv + vec2(0.0, texel.y)).xyz;
            float e = length(n - nx) + length(n - ny);
            float line = smoothstep(0.12, 0.45, e);
            outputColor = vec4(inputColor.rgb * (1.0 - line * uStrength), inputColor.a);
          }
          `,
          {
            blendFunction: postprocessing.BlendFunction.NORMAL,
            uniforms: new Map([
              ['uNormals', new THREE.Uniform(normalPass.texture)],
              ['uResolution', new THREE.Uniform(new THREE.Vector2(viewportWidth, viewportHeight))],
              ['uStrength', new THREE.Uniform(0.5)],
            ]),
          }
        );
        edgeEffect.blendMode.opacity.value = 0;
        sectionEdgeEffect = edgeEffect;
        effects.push(edgeEffect);
      } else {
        candidate.addPass(renderPass);
      }

      // Screen-space inter-reflection for smooth metal (realism-effects, a
      // pmndrs-ecosystem Effect so it drops into this composer). Missed rays
      // fall back to the studio env so reflections never go black; maxRoughness
      // confines it to polished/metal surfaces. ?ssr=0 for A/B.
      if (ssrEnabled) {
        try {
          const realism = await import('realism-effects');
          const velocityPass = new realism.VelocityDepthNormalPass(scene, camera);
          candidate.addPass(velocityPass);
          ssrRef = new realism.SSREffect(scene, camera, velocityPass, {
            resolutionScale: 0.5,
            steps: 16,
            refineSteps: 4,
            maxRoughness: 0.45,
            blend: 0.5,
            distance: 12,
            thickness: 4,
            missedRays: true,
            envBlur: 0.4,
            denoiseIterations: 1,
            spp: 1,
          });
          effects.push(ssrRef);
        } catch {
          ssrRef = null;
        }
      }

      // Rack focus: shallow DoF locked to the orbit/focus target, enabled only
      // while inspecting a part so hero/explode shots stay fully sharp.
      const dof = new postprocessing.DepthOfFieldEffect(camera, {
        focusDistance: 20,
        focusRange: 2,
        bokehScale: 2,
        resolutionScale: 0.5,
      });
      dof.blendMode.opacity.value = 0;
      dofRef = dof;
      effects.push(dof);

      const bloom = new postprocessing.BloomEffect({
        luminanceThreshold: 0.86,
        luminanceSmoothing: 0.22,
        intensity: 0.24,
        mipmapBlur: true,
        radius: 0.68,
        levels: 6,
      });
      const toneMapping = new postprocessing.ToneMappingEffect({
        mode: postprocessing.ToneMappingMode[TONE_MODES[toneMode]],
      });
      const vignette = new postprocessing.VignetteEffect({
        offset: 0.28,
        darkness: 0.52,
      });
      const smaa = new postprocessing.SMAAEffect();

      effects.push(bloom, toneMapping, vignette, smaa);
      const effectPass = new postprocessing.EffectPass(camera, ...effects);

      candidate.addPass(effectPass);
      candidate.setSize(viewportWidth, viewportHeight, false);

      renderer.toneMapping = THREE.NoToneMapping;
      // EffectComposer disables autoClear for its own pipeline.
      renderer.autoClear = false;
      return candidate;
    } catch {
      if (candidate) {
        try {
          candidate.dispose();
        } catch {
          // Ignore partial-teardown failures and use the direct path.
        }
      }
      renderer.autoClear = true;
      renderer.toneMapping = threeToneMapping();
      renderer.toneMappingExposure = 1;
      return null;
    }
  }

  composer = await createComposer();

  function fallBackFromComposer() {
    if (composer) {
      try {
        composer.dispose();
      } catch {
        // A broken composer should never block the direct renderer path.
      }
      composer = null;
    }
    renderer.autoClear = true;
    renderer.setRenderTarget(null);
    renderer.toneMapping = threeToneMapping();
    renderer.toneMappingExposure = 1;
  }

  function renderFrame(delta) {
    renderer.info.reset();
    if (composer) {
      try {
        composer.render(delta);
        return;
      } catch {
        fallBackFromComposer();
      }
    }
    renderer.render(scene, camera);
  }

  /* ------------------------------------------------------------------------
     Section / cutaway
     ------------------------------------------------------------------------

     Three states, matching the vocabulary the teardown probes use:
     solid (nothing cut), glass (everything translucent so the internals read
     through), section (one plane removes the near half).

     Two things make this more than `renderer.clippingPlanes = plane`:

     1. Shadows. Without `clipShadows` the sliced-away geometry keeps casting
        its old silhouette onto the floor.
     2. The AO normal pass. It renders the scene again with an override
        MeshNormalMaterial that knows nothing about the part materials' planes,
        so the removed half keeps writing normals and depth and ambient
        occlusion goes on darkening geometry that is no longer on screen -
        a ghost half. The override material has to carry the same plane.

     Moving the cut only mutates `plane.constant`, which never recompiles a
     shader. Changing the *number* of active planes does, so that work is
     gated on the mode transition alone.
     ------------------------------------------------------------------------ */

  const sectionPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
  let sectionMode = 'solid';
  let sectionDepth = 0;
  // Section capping: stencil-only back/front pairs per source mesh plus a
  // per-part cut-face plane (material-tinted), all on CAP_LAYER. Built once,
  // toggled with the mode. Per-part caps are drawn in renderOrder sequence with
  // a stencil clear between so each opening gets its own material tint.
  const partStencilMeshes = new Map();
  let cappingBuilt = false;
  let ssrRef = null;
  let dofRef = null;

  function sectionPlanes() {
    return sectionMode === 'section' ? [sectionPlane] : null;
  }

  function applySectionMode() {
    const planes = sectionPlanes();
    const glass = sectionMode === 'glass';
    const section = sectionMode === 'section';
    // Capping is a desktop-grade extra; on low-power devices keep the cheap
    // open cut so the mobile frame budget is untouched.
    const capped = section && capEnabled;
    if (capped && !cappingBuilt) buildSectionCapping();
    const exempt = new Set(spec.sectionExempt || []);
    sectionHeroPush = section ? 0.82 : 1;
    if (sectionEdgeEffect) sectionEdgeEffect.blendMode.opacity.value = section ? 1 : 0;

    renderer.localClippingEnabled = section;

    for (const part of parts) {
      // HOOPS-style local cut visibility: exempt parts (e.g. the spinning
      // shaft line) stay whole while the casings around them are opened.
      const partPlanes = exempt.has(part.name) ? null : planes;
      for (const record of part.materialRecords) {
        const material = record.material;
        if (!material) continue;
        const planesChanged = (material.clippingPlanes?.length ?? 0) !== (partPlanes?.length ?? 0);
        const nextTransparent = glass ? true : record.baseTransparent;
        // three r187 does not detect a runtime `transparent` flip in
        // needsProgramChange, so the OPAQUE define (which forces alpha=1 in
        // opaque_fragment) would survive SOLID->GHOST and ghosting would render
        // solid. Recompiles are required on transparency flips too, not only on
        // clipping-plane count changes.
        const transparentChanged = material.transparent !== nextTransparent;
        material.clippingPlanes = partPlanes;
        material.clipShadows = section;
        material.transparent = nextTransparent;
        material.opacity = glass ? 0.16 : record.baseOpacity;
        // A ghost must not be a mirror. At metalness 1 the part keeps its full
        // environment reflection even at 16% opacity, so GHOST reads as frosted
        // glass rather than as see-through; dropping it makes the internals legible.
        material.metalness = glass ? 0.05 : record.baseMetalness;
        // Ghosted geometry must not occlude what it is standing in for.
        material.depthWrite = glass ? false : record.baseDepthWrite;
        if (planesChanged || transparentChanged) material.needsUpdate = true;
      }
      const showStencil = capped && !exempt.has(part.name);
      for (const mesh of partStencilMeshes.get(part.name) || []) mesh.visible = showStencil;
      if (part.capMesh) part.capMesh.visible = showStencil;
    }

    const override = normalPassRef?.renderPass?.overrideMaterial;
    if (override) {
      override.clippingPlanes = planes;
      override.needsUpdate = true;
    }
  }

  // CAD-grade solid section: mark each part's cut opening in stencil (back
  // faces increment / front faces decrement), then fill it with a cut-face
  // plane tinted from that part's own material + fine section hatch. Per-part
  // caps draw in renderOrder sequence with a stencil clear between so each
  // opening keeps its own material identity (mirrors webgl_clipping_stencil).
  function buildSectionCapping() {
    cappingBuilt = true;
    const base = new THREE.MeshBasicMaterial();
    base.depthWrite = false;
    base.depthTest = false;
    base.colorWrite = false;
    base.stencilWrite = true;
    base.stencilFunc = THREE.AlwaysStencilFunc;

    const addHatch = (material) => {
      material.onBeforeCompile = (shader) => {
        shader.vertexShader = `varying vec2 vCapUv;\n${shader.vertexShader}`.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n\tvCapUv = uv;'
        );
        shader.fragmentShader = `varying vec2 vCapUv;\n${shader.fragmentShader}`.replace(
          '#include <color_fragment>',
          `#include <color_fragment>
	float hatch = smoothstep(0.42, 0.5, fract((vCapUv.x + vCapUv.y) * 160.0));
	diffuseColor.rgb *= mix(1.0, 0.62, hatch);`
        );
      };
    };

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const sources = [];
      part.object.traverse((node) => {
        if (node.isMesh) sources.push(node);
      });
      const list = [];
      for (const node of sources) {
        for (const side of [THREE.BackSide, THREE.FrontSide]) {
          const material = base.clone();
          material.side = side;
          material.clippingPlanes = [sectionPlane];
          const op =
            side === THREE.BackSide
              ? THREE.IncrementWrapStencilOp
              : THREE.DecrementWrapStencilOp;
          material.stencilFail = op;
          material.stencilZFail = op;
          material.stencilZPass = op;
          const mesh = new THREE.Mesh(node.geometry, material);
          mesh.position.copy(node.position);
          mesh.quaternion.copy(node.quaternion);
          mesh.scale.copy(node.scale);
          mesh.renderOrder = 10 + i * 2;
          mesh.layers.set(CAP_LAYER);
          mesh.raycast = () => {};
          mesh.castShadow = false;
          mesh.receiveShadow = false;
          mesh.visible = false;
          node.parent.add(mesh);
          list.push(mesh);
        }
      }
      partStencilMeshes.set(part.name, list);

      // Cut face tinted from the part's own material (lightened toward bone) so
      // brass/steel/green cross-sections stay distinguishable, plus hatch.
      const sourceColor = part.materialRecords[0]?.material?.color;
      const tint = sourceColor ? sourceColor.clone().lerp(new THREE.Color(0xffffff), 0.55) : new THREE.Color(0xcfc6b8);
      const capMaterial = new THREE.MeshStandardMaterial({
        color: tint,
        metalness: 0.3,
        roughness: 0.5,
        side: THREE.DoubleSide,
        stencilWrite: true,
        stencilRef: 0,
        stencilFunc: THREE.NotEqualStencilFunc,
        stencilFail: THREE.ReplaceStencilOp,
        stencilZFail: THREE.ReplaceStencilOp,
        stencilZPass: THREE.ReplaceStencilOp,
      });
      addHatch(capMaterial);
      const cap = new THREE.Mesh(
        new THREE.PlaneGeometry(part.size.x + 0.6, part.size.y + 0.6),
        capMaterial
      );
      cap.position.set(part.center.x, part.center.y, sectionPlane.constant);
      cap.renderOrder = 11 + i * 2;
      cap.layers.set(CAP_LAYER);
      cap.raycast = () => {};
      cap.castShadow = false;
      cap.receiveShadow = false;
      cap.visible = false;
      cap.onAfterRender = (r) => r.clearStencil();
      scene.add(cap);
      part.capMesh = cap;
    }
  }

  function setSectionMode(mode) {
    if (disposed) return sectionMode;
    const next = ['solid', 'glass', 'section'].includes(mode) ? mode : 'solid';
    if (next === sectionMode) return sectionMode;
    sectionMode = next;
    applySectionMode();
    recomputeHero();
    if (currentView === 'hero' && !cameraTween) {
      camera.position.copy(heroPosition);
      controls.target.copy(heroTarget);
      controls.update();
    }
    return sectionMode;
  }

  function setSectionPosition(value) {
    if (disposed) return sectionDepth;
    const number = Number(value);
    sectionDepth = Number.isFinite(number) ? clamp01(number) : 0;
    // 0 leaves the whole part intact; 1 cuts all the way to the far face.
    const span = Math.max(assemblyBox.max.z - assemblyBox.min.z, 0.001);
    sectionPlane.constant = assemblyBox.max.z - sectionDepth * span;
    for (const part of parts) {
      if (part.capMesh) part.capMesh.position.z = sectionPlane.constant;
    }
    return sectionDepth;
  }

  function getSection() {
    return { mode: sectionMode, position: sectionDepth };
  }

  // The default cut is a half-section. Route it through the setter so the
  // plane constant and the reported depth agree; a bare Plane(constant 0)
  // would clip half the model while getSection() still claimed position 0.
  setSectionPosition(0.5);

  /* ------------------------------------------------------------------------
     Auto-rotate
     ------------------------------------------------------------------------ */

  function updateAutoRotate(now) {
    if (!autoEnabled) {
      controls.autoRotate = false;
      autoResumeAt = 0;
      return;
    }

    if (pointerActive || pointerDown.valid || cameraTween) {
      controls.autoRotate = false;
      return;
    }

    if (autoResumeAt && now < autoResumeAt) {
      controls.autoRotate = false;
      return;
    }

    autoResumeAt = 0;
    controls.autoRotate = true;
  }

  function setAutoRotate(enabled) {
    autoEnabled = Boolean(enabled);
    if (disposed) return;
    autoResumeAt = 0;
    if (!autoEnabled) {
      controls.autoRotate = false;
      return;
    }
    if (!pointerActive && !pointerDown.valid && !cameraTween) {
      controls.autoRotate = true;
    }
  }

  /* ------------------------------------------------------------------------
     Frame loop
     ------------------------------------------------------------------------ */

  function tick(now) {
    if (disposed) return;
    animationFrame = window.requestAnimationFrame(tick);

    const rawDelta = (now - lastTimestamp) / 1000;
    const delta = lastTimestamp === 0 ? 0.016 : Math.min(0.05, Math.max(0.001, rawDelta));
    lastTimestamp = now;

    updateExplode(delta);
    updateKinematics(delta);
    updateFlow(delta);
    updateCameraTween(delta);
    updateAutoRotate(now);
    controls.update(delta);

    if (dofRef) {
      dofRef.cocMaterial.focusDistance = camera.position.distanceTo(controls.target);
      dofRef.blendMode.opacity.value = activePart ? 1 : 0;
    }

    // Part positions changed above, and labels/raycasts below need the current
    // world matrices rather than last frame's.
    scene.updateMatrixWorld(true);
    camera.updateMatrixWorld();
    if (pointerDirty && pointerInside) {
      pointerDirty = false;
      setHover(pickAtFromNdc());
    }
    updateContactPools();
    updateLabels();
    renderFrame(delta);
  }

  function pickAtFromNdc() {
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(pickTargets, true);
    for (const hit of hits) {
      let node = hit.object;
      while (node && !node.userData.partName) node = node.parent;
      if (node?.userData.partName) return node.userData.partName;
    }
    return null;
  }

  /* ------------------------------------------------------------------------
     Public viewer API
     ------------------------------------------------------------------------ */

  function getParts() {
    return parts.map((part) => ({
      name: part.name,
      index: part.index,
      label: part.label,
      cn: part.cn,
      meta: part.meta,
    }));
  }

  function dispose() {
    if (disposed) return;
    disposed = true;

    if (animationFrame) window.cancelAnimationFrame(animationFrame);
    if (resizeFrame) window.cancelAnimationFrame(resizeFrame);
    animationFrame = 0;
    resizeFrame = 0;

    resizeObserver?.disconnect();
    resizeObserver = null;

    window.removeEventListener('resize', scheduleResize);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
    window.removeEventListener('blur', onWindowBlur);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerleave', onPointerLeave);

    controls?.removeEventListener('start', onControlsStart);
    controls?.removeEventListener('end', onControlsEnd);
    controls?.dispose();

    if (composer) {
      try {
        composer.dispose();
      } catch {
        // Ignore a partially constructed composer.
      }
      composer = null;
    }

    if (scene) {
      const geometries = new Set();
      const materials = new Set();
      const textures = new Set();

      scene.traverse((object) => {
        // Shadow maps are GPU render targets owned by the light, not by any
        // mesh material; renderer.dispose() does not free them.
        if (object.isLight && object.shadow) object.shadow.dispose();
        if (!object.isMesh) return;
        if (object.geometry) geometries.add(object.geometry);
        const list = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of list) {
          if (!material) continue;
          materials.add(material);
          for (const value of Object.values(material)) {
            if (value && value.isTexture) textures.add(value);
          }
        }
      });

      for (const texture of textures) texture.dispose();
      for (const material of materials) material.dispose();
      for (const geometry of geometries) geometry.dispose();
    }

    for (const stream of flows) {
      stream.material.map?.dispose();
      stream.material.dispose();
      stream.geometry.dispose();
    }
    flows.length = 0;

    for (const path of labelLines) path.remove();
    for (const part of labels) {
      part.labelElement?.remove();
      part.markerElement?.remove();
      part.labelElement = null;
      part.markerElement = null;
      part.markerIndexElement = null;
      part.lineElement = null;
    }
    labelsSvg?.remove();
    labelsSvg = null;
    labelLines = [];
    labels.length = 0;
    labelsRoot?.replaceChildren?.();

    backgroundTexture?.dispose();
    backgroundTexture = null;

    environmentTarget?.dispose();
    environmentTarget = null;

    scene?.clear();
    renderer?.dispose();

    renderer = null;
    scene = null;
    camera = null;
    controls = null;
    parts.length = 0;
    partByName.clear();
    pickTargets.length = 0;
  }

  // Everything is ready: hide the loading overlay, publish metadata, then run
  // the short dolly-in. The intro is skipped for reduced-motion users.
  reportProgress(1);
  ready = true;
  if (typeof onReady === 'function') onReady(getParts());
  playIntro();
  lastTimestamp = 0;
  animationFrame = window.requestAnimationFrame(tick);

  return {
    setExplode(value) {
      if (disposed) return;
      const number = Number(value);
      explodeTarget = Number.isFinite(number) ? clamp01(number) : 0;
    },

    getExplode() {
      return explodeCurrent;
    },

    setAutoRotate,

    setRun(on) {
      if (disposed) return;
      const next = Boolean(on);
      if (next && !runOn) flowClock = 0;
      runOn = next;
    },

    getRun() {
      return runOn;
    },

    hasKinematics: Boolean(kinematics),

    setSectionMode,

    setSectionPosition,

    getSection,

    highlightPart,

    focusPart,

    resetCamera,

    getParts,

    getRenderInfo() {
      return {
        calls: renderer?.info.render.calls ?? 0,
        triangles: renderer?.info.render.triangles ?? 0,
        geometries: renderer?.info.memory.geometries ?? 0,
        textures: renderer?.info.memory.textures ?? 0,
      };
    },

    dispose,
  };
}
