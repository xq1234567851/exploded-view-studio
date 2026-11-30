import { createViewer } from './viewer.js';
import { MOTHERBOARD_ASSEMBLY } from './motherboard-assembly.js';
import { WATER_PUMP_ASSEMBLY } from './water-pump-assembly.js';
import { TURBOFAN_ASSEMBLY } from './turbofan-assembly.js';
import { TRICYCLE_ASSEMBLY } from './tricycle-assembly.js';

// Film mode (?film=1): a pure stage for recordings. The UI deck, hero copy
// and index rail hide; the annotation layer (#labels) stays so markers and
// callouts remain part of the frame.
try {
  const film = new URLSearchParams(window.location.search).get('film');
  if (film !== null && film !== '' && film !== '0' && film !== 'false') {
    document.body.classList.add('is-film');
  }
} catch {
  // No window - nothing to decorate.
}

// Optional film caption: ?film=1&caption=line+one|line+two&captionSub=...
// Only the film stage consumes it; the interactive page ignores it.
try {
  if (document.body.classList.contains('is-film')) {
    const params = new URLSearchParams(window.location.search);
    const caption = params.get('caption');
    const captionElement = document.querySelector('#film-caption');
    if (caption && captionElement) {
      captionElement.querySelector('.film-caption__kicker').textContent =
        params.get('captionKicker') || 'MECHANICAL SERIES / EP 01';
      captionElement.querySelector('.film-caption__title').textContent =
        caption.replace(/\|/g, '\n');
      captionElement.querySelector('.film-caption__sub').textContent =
        params.get('captionSub') || '';
      captionElement.classList.add('is-visible');
    }
  }
} catch {
  // Caption is decoration; never block the viewer.
}

/* --------------------------------------------------------------------------
   Elements
   -------------------------------------------------------------------------- */

const app = document.querySelector('#app');
const canvas = document.querySelector('#scene-canvas');
const labelsRoot = document.querySelector('#labels');

const explodeInput = document.querySelector('#explode');
const explodeValue = document.querySelector('#explode-value');
const explodeNumber = explodeValue?.querySelector('[data-explode-number]');
const explodeSlider = document.querySelector('#explode-slider');

const partIndex = document.querySelector('#part-index');
const railCount = document.querySelector('[data-index-count]');

const btnAuto = document.querySelector('#btn-auto');
const btnAutoState = btnAuto?.querySelector('[data-auto-state]');
const btnRun = document.querySelector('#btn-run');
const btnRunState = btnRun?.querySelector('[data-run-state]');
const btnSection = document.querySelector('#btn-section');
const btnSectionState = btnSection?.querySelector('[data-section-state]');
const btnReset = document.querySelector('#btn-reset');

const loading = document.querySelector('#loading');
const loadingBar = document.querySelector('#loading-bar');
const loadingValue = document.querySelector('#loading-value');
const loadingTrack = loading?.querySelector('[role="progressbar"]');

const errorOverlay = document.querySelector('#error');
const errorMessage = document.querySelector('#error-message');
const errorReload = document.querySelector('#error-reload');

/* --------------------------------------------------------------------------
   State
   -------------------------------------------------------------------------- */

const state = {
  viewer: null,
  ready: false,
  activePart: null,
  autoOn: false,
  runOn: false,
  sectionMode: 'solid',
  progress: -1,
  hintArmed: false,
};

/* --------------------------------------------------------------------------
   Utilities
   -------------------------------------------------------------------------- */

const clamp01 = (value) => {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.min(1, Math.max(0, number));
};

const pad = (value, length = 2) => String(value).padStart(length, '0');

const escapeAttribute = (value) => {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value);
  }
  return String(value).replace(/["\\]/g, '\\$&');
};

const prefersReducedMotion = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/* --------------------------------------------------------------------------
   Loading / error
   -------------------------------------------------------------------------- */

function setProgress(value01) {
  const percent = Math.round(clamp01(value01) * 100);

  // Assembly progress should never tick backwards, even if the loader reports
  // per-stage values.
  if (percent < state.progress) return;
  state.progress = percent;

  if (loadingBar) loadingBar.style.width = `${percent}%`;
  if (loadingValue) loadingValue.textContent = `${pad(percent, 3)}%`;
  loadingTrack?.setAttribute('aria-valuenow', String(percent));
}

function setControlsEnabled(enabled) {
  for (const control of [explodeInput, btnSection, btnAuto, btnRun, btnReset]) {
    if (control) control.disabled = !enabled;
  }
}

function showError(error) {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const detail = raw.trim();
  // Network failures surface as terse browser strings like "Failed to fetch".
  // Give the plate a readable instruction instead of the raw exception.
  const message = /failed to fetch|networkerror|load failed|responded with 404/i.test(detail)
    ? 'The assembly file could not be fetched. Check that the model assets are available.'
    : detail || 'The assembly could not be loaded.';

  if (errorMessage) errorMessage.textContent = message;
  if (errorOverlay) errorOverlay.hidden = false;
  if (loading) {
    loading.classList.add('is-hidden');
    loading.hidden = true;
    loading.setAttribute('aria-busy', 'false');
  }

  setControlsEnabled(false);
  app?.setAttribute('aria-busy', 'false');
  app?.setAttribute('inert', '');
  document.body.classList.add('has-error');

  window.setTimeout(() => errorReload?.focus(), 80);
}

errorReload?.addEventListener('click', () => {
  window.location.reload();
});

/* --------------------------------------------------------------------------
   Explode readout + slider
   -------------------------------------------------------------------------- */

function describeExplode(value) {
  if (value <= 0) return 'Assembled, 0 percent exploded';
  if (value >= 1) return 'Fully exploded, 100 percent exploded';
  return `${formatExplodePercent(value)} percent exploded`;
}

function formatExplodePercent(value) {
  const exact = value * 100;
  if (exact > 0 && exact < 1) return exact.toFixed(1);
  return pad(Math.round(exact), 3);
}

function setExplodeUI(value01, { disarm = false } = {}) {
  const value = clamp01(value01);
  const percentText = formatExplodePercent(value);
  const sliderValue = Math.round(value * 1000);

  document.documentElement.style.setProperty('--explode', value.toFixed(4));

  if (explodeNumber) explodeNumber.textContent = percentText;

  if (explodeInput) {
    if (Number(explodeInput.value) !== sliderValue) {
      explodeInput.value = String(sliderValue);
    }
    explodeInput.setAttribute('aria-valuetext', describeExplode(value));
  }

  if (disarm) disarmHint();
  return value;
}

function armHint() {
  if (!explodeSlider || state.hintArmed) return;
  explodeSlider.classList.add('is-hinting');
  state.hintArmed = true;
}

function disarmHint() {
  if (!state.hintArmed) return;
  state.hintArmed = false;
  explodeSlider?.classList.remove('is-hinting');
}

explodeInput?.addEventListener('input', () => {
  const value = clamp01(Number(explodeInput.value) / 1000);
  setExplodeUI(value, { disarm: true });
  if (state.viewer) state.viewer.setExplode(value);
});

for (const type of ['pointerdown', 'focus', 'keydown']) {
  explodeInput?.addEventListener(type, disarmHint);
}

/* --------------------------------------------------------------------------
   Component index
   -------------------------------------------------------------------------- */

function reflectHover(name) {
  if (partIndex) {
    for (const row of partIndex.children) {
      row.classList.toggle(
        'is-hovered',
        Boolean(name) && row.dataset.part === name
      );
    }
  }

  if (!labelsRoot) return;

  for (const label of labelsRoot.querySelectorAll('.part-label.is-ui-hover')) {
    label.classList.remove('is-ui-hover');
  }

  if (!name) return;
  const label = labelsRoot.querySelector(
    `.part-label[data-part="${escapeAttribute(name)}"]`
  );
  label?.classList.add('is-ui-hover');
}

function setActivePart(name) {
  state.activePart = name || null;
  document.body.classList.toggle('is-inspecting', Boolean(state.activePart));

  if (!partIndex) return;

  for (const row of partIndex.children) {
    const active = Boolean(name) && row.dataset.part === name;
    row.classList.toggle('is-active', active);

    const button = row.querySelector('button');
    if (active) button?.setAttribute('aria-current', 'true');
    else button?.removeAttribute('aria-current');
  }
}

function hoverPart(name) {
  reflectHover(name);
  state.viewer?.highlightPart(name);
}

function selectPart(name) {
  disarmHint();
  if (!state.viewer) return;

  state.viewer.highlightPart(name);
  state.viewer.focusPart(name);
  state.viewer.setExplode(1);

  setExplodeUI(1, { disarm: true });
  setActivePart(name);
}

function buildIndex(parts) {
  if (!partIndex) return;

  const list = [...parts]
    .filter((part) => part && typeof part.name === 'string')
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0));

  const fragment = document.createDocumentFragment();

  list.forEach((part, position) => {
    const displayIndex = Number.isFinite(part.index) ? part.index : position + 1;
    const indexLabel = pad(displayIndex, 2);
    const label = String(part.label || part.name.replace(/^Part_/, '')).toUpperCase();
    const meta = part.meta ? String(part.meta) : '';

    const item = document.createElement('li');
    item.className = 'index-row';
    item.dataset.part = part.name;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'index-row__btn';
    button.dataset.name = part.name;
    button.setAttribute(
      'aria-label',
      `Focus component ${indexLabel}, ${label}${meta ? `, ${meta}` : ''}`
    );

    const number = document.createElement('span');
    number.className = 'index-row__num';
    number.textContent = indexLabel;

    const name = document.createElement('span');
    name.className = 'index-row__name';
    name.textContent = label;

    const spec = document.createElement('span');
    spec.className = 'index-row__meta';
    spec.textContent = meta;

    const mark = document.createElement('span');
    mark.className = 'index-row__mark';
    mark.setAttribute('aria-hidden', 'true');

    button.append(number, name, spec, mark);

    button.addEventListener('pointerenter', () => hoverPart(part.name));
    button.addEventListener('pointerleave', () => {
      if (document.activeElement !== button) hoverPart(null);
    });
    button.addEventListener('focus', () => hoverPart(part.name));
    button.addEventListener('blur', () => hoverPart(null));
    button.addEventListener('click', () => selectPart(part.name));

    item.append(button);
    fragment.append(item);
  });

  partIndex.replaceChildren(fragment);

  if (railCount) {
    railCount.textContent = `${pad(list.length, 2)} / PARTS`;
  }

  if (!list.length) {
    const empty = document.createElement('li');
    empty.className = 'index-empty';
    empty.textContent = 'No components found';
    partIndex.append(empty);
  }
}

/* --------------------------------------------------------------------------
   Auto orbit / reset
   -------------------------------------------------------------------------- */

function setAutoOrbit(on) {
  state.autoOn = Boolean(on);
  btnAuto?.setAttribute('aria-pressed', String(state.autoOn));
  btnAuto?.setAttribute('aria-label', `Auto orbit, ${state.autoOn ? 'on' : 'off'}`);
  btnAuto?.classList.toggle('is-on', state.autoOn);
  if (btnAutoState) btnAutoState.textContent = state.autoOn ? 'ON' : 'OFF';
}

btnAuto?.addEventListener('click', () => {
  if (!state.viewer) return;
  const next = !state.autoOn;
  setAutoOrbit(next);
  state.viewer.setAutoRotate(next);
});

/* --------------------------------------------------------------------------
   Drive run (kinematics)

   Only assemblies that define a kinematics block expose this; the button is
   hidden otherwise (assemblies without kinematics have no moving train). Spin
   winds down with explode,
   so RUN + assembled shows the drive turning and dragging the slider spins it
   down into the static exploded plate.
   -------------------------------------------------------------------------- */

function setRunUI(on) {
  state.runOn = Boolean(on);
  btnRun?.setAttribute('aria-pressed', String(state.runOn));
  btnRun?.setAttribute('aria-label', `Drive run, ${state.runOn ? 'on' : 'off'}`);
  btnRun?.classList.toggle('is-on', state.runOn);
  if (btnRunState) btnRunState.textContent = state.runOn ? 'ON' : 'OFF';
}

btnRun?.addEventListener('click', () => {
  if (!state.viewer) return;
  const next = !state.runOn;
  setRunUI(next);
  state.viewer.setRun(next);
});

/* --------------------------------------------------------------------------
   Cutaway
   --------------------------------------------------------------------------

   One button cycles the three states rather than a slider row: the deck layout
   has three media queries that would each need a new grid area, and the depth
   is a `?section=0..1` URL parameter instead, which costs no layout at all.
   -------------------------------------------------------------------------- */

const SECTION_ORDER = ['solid', 'glass', 'section'];
const SECTION_LABEL = { solid: 'SOLID', glass: 'GHOST', section: 'SECTION' };

function setSectionUI(mode) {
  state.sectionMode = mode;
  btnSection?.setAttribute('aria-pressed', String(mode !== 'solid'));
  btnSection?.setAttribute('aria-label', `Cutaway mode, ${SECTION_LABEL[mode]}`);
  btnSection?.classList.toggle('is-on', mode !== 'solid');
  if (btnSectionState) btnSectionState.textContent = SECTION_LABEL[mode];
}

btnSection?.addEventListener('click', () => {
  if (!state.viewer) return;
  const next = SECTION_ORDER[(SECTION_ORDER.indexOf(state.sectionMode) + 1) % SECTION_ORDER.length];
  setSectionUI(next);
  state.viewer.setSectionMode(next);
});

btnReset?.addEventListener('click', () => {
  disarmHint();
  if (!state.viewer) return;

  state.viewer.highlightPart(null);
  state.viewer.focusPart(null);
  state.viewer.resetCamera();
  state.viewer.setExplode(0);

  setExplodeUI(0, { disarm: true });
  setActivePart(null);
  reflectHover(null);
});

/* --------------------------------------------------------------------------
   Viewer lifecycle
   -------------------------------------------------------------------------- */

function handleReady(parts) {
  if (state.ready) return;
  state.ready = true;

  const liveParts = state.viewer?.getParts?.();
  const list = Array.isArray(liveParts) && liveParts.length
    ? liveParts
    : Array.isArray(parts)
      ? parts
      : [];

  buildIndex(list);
  setProgress(1);
  setExplodeUI(0);
  setControlsEnabled(true);
  setAutoOrbit(false);
  setRunUI(false);
  setSectionUI('solid');
  armHint();

  // Optional deep link for films/stills: ?focus=Part_Impeller frames one
  // cluster without touching the explode slider. Unknown names are a no-op.
  try {
    const focusName = new URLSearchParams(window.location.search).get('focus');
    if (focusName) {
      window.setTimeout(() => state.viewer?.focusPart?.(focusName), 700);
    }
  } catch {
    // No URL API - nothing to frame.
  }

  app?.removeAttribute('inert');
  app?.setAttribute('aria-busy', 'false');
  loading?.setAttribute('aria-busy', 'false');

  requestAnimationFrame(() => {
    document.body.classList.add('is-ready');
    loading?.classList.add('is-hidden');
  });

  window.setTimeout(() => {
    if (!loading) return;
    loading.hidden = true;
    loading.setAttribute('aria-hidden', 'true');
  }, prefersReducedMotion() ? 40 : 950);
}

/* --------------------------------------------------------------------------
   Assembly selection

   The page picks its machine two ways: a `?assembly=` query parameter, or a
   `data-assembly` attribute on <html> (so a dedicated page can declare its
   model without a query string). `auto` strips the authored part table and
   travel vectors and lets the viewer discover parts and explode them radially.
   With no selection, the default coaxial drive opens. Same renderer for all.
   -------------------------------------------------------------------------- */

function readAssembly() {
  let requested = '';
  try {
    requested =
      new URLSearchParams(window.location.search).get('assembly') ||
      document.documentElement.dataset.assembly ||
      '';
  } catch {
    return null;
  }
  if (requested === 'motherboard') return MOTHERBOARD_ASSEMBLY;
  if (requested === 'water-pump') return WATER_PUMP_ASSEMBLY;
  if (requested === 'turbofan') return TURBOFAN_ASSEMBLY;
  if (requested === 'tricycle') return TRICYCLE_ASSEMBLY;
  if (requested !== 'auto') return null;
  return {
    parts: {},
    explodeVectors: null,
    explodeMode: 'radial',
    explodeSpread: 0.85,
  };
}

async function boot() {
  setProgress(0);
  setExplodeUI(0);

  try {
    const viewer = await createViewer({
      canvas,
      labelsRoot,
      assembly: readAssembly(),
      onProgress: setProgress,
      onReady: handleReady,
      onError: showError,
      onPartHover: reflectHover,
      onPartSelect: setActivePart,
    });

    if (!viewer || typeof viewer.setExplode !== 'function') {
      throw new Error('The viewer did not initialize correctly.');
    }

    state.viewer = viewer;

    // Automation hook for capture/record specs: frame a part without going
    // through selectPart (which intentionally sets explode to 1). The page
    // itself never reads this; the viewer's public focusPart stays the API.
    window.__expviewFocus = (name) => state.viewer?.focusPart?.(name);
    window.__expviewInfo = () => ({
      ...state.viewer?.getRenderInfo?.(),
      explode: state.viewer?.getExplode?.(),
      section: state.viewer?.getSection?.(),
    });

    // handleReady can fire before the promise resolves (state.viewer still
    // null), so the kinematics-gated button is revealed here where the live
    // viewer is guaranteed.
    if (btnRun) btnRun.hidden = !viewer.hasKinematics;
    if (storyApply) storyApply();

    // Cut depth is a URL parameter rather than a slider: `?section=0.6`.
    let depth = null;
    try {
      depth = new URLSearchParams(window.location.search).get('section');
    } catch {
      depth = null;
    }
    if (depth !== null && Number.isFinite(Number(depth))) {
      viewer.setSectionPosition(Number(depth));
    }

    // onReady may have fired just before the promise resolved.
    if (state.ready) {
      const liveParts = viewer.getParts?.();
      if (Array.isArray(liveParts) && liveParts.length) buildIndex(liveParts);
    }
  } catch (error) {
    showError(error);
  }
}

boot();

/* --------------------------------------------------------------------------
   Scroll-driven story mode (?story=1): a sticky 3D stage with a scroll column
   of narrative beats. Scroll progress drives explode continuously; each beat
   enter switches cut/focus (entrance/hold/exit). Uses vendored scrollama
   (IntersectionObserver, mobile-safe). A WebAudio whoosh marks transitions,
   unlocked on first gesture and toggleable (WCAG 1.4.2).
   -------------------------------------------------------------------------- */
let storyApply = null;

function initStory() {
  const params = new URLSearchParams(window.location.search);
  if (!params.has('story')) return;
  if (typeof window.scrollama !== 'function') return;
  document.body.classList.add('is-story');

  const bar = document.createElement('div');
  bar.id = 'story-bar';
  const soundBtn = document.createElement('button');
  soundBtn.type = 'button';
  soundBtn.textContent = '声音 开';
  const exitBtn = document.createElement('button');
  exitBtn.type = 'button';
  exitBtn.textContent = '退出叙事';
  exitBtn.addEventListener('click', () => {
    params.delete('story');
    window.location.search = params.toString();
  });
  bar.append(soundBtn, exitBtn);
  document.body.appendChild(bar);

  const wrap = document.createElement('div');
  wrap.id = 'story';
  document.body.appendChild(wrap);

  let audioCtx = null;
  let soundOn = true;
  const unlock = () => {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
  soundBtn.addEventListener('click', () => {
    soundOn = !soundOn;
    soundBtn.textContent = soundOn ? '声音 开' : '声音 关';
    if (soundOn) unlock();
  });
  const whoosh = () => {
    if (!soundOn || !audioCtx || audioCtx.state !== 'running') return;
    const t = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.exponentialRampToValueAtTime(80, t + 0.25);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.12, t + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + 0.32);
  };

  fetch('./tools/tf-story.json')
    .then((r) => r.json())
    .then((steps) => {
      steps.forEach((s, i) => {
        const sec = document.createElement('section');
        sec.className = 'story-step';
        const card = document.createElement('div');
        card.className = 'story-card';
        const kicker = document.createElement('div');
        kicker.className = 'story-card__kicker';
        kicker.textContent = s.kicker;
        const title = document.createElement('h2');
        title.textContent = s.title;
        const body = document.createElement('p');
        body.textContent = s.body;
        card.append(kicker, title, body);
        sec.appendChild(card);
        wrap.appendChild(sec);
      });

      let current = 0;
      const setStep = (i) => {
        const v = state.viewer;
        if (!v) return;
        const s = steps[i];
        v.setSectionMode(s.section ? 'section' : 'solid');
        if (s.focus) v.focusPart(s.focus);
        else v.resetCamera();
        current = i;
      };
      const setProgress = (i, p) => {
        const v = state.viewer;
        if (!v) return;
        const a = steps[Math.max(0, i - 1)].explode;
        const b = steps[i].explode;
        v.setExplode(a + (b - a) * p);
      };
      storyApply = () => {
        setStep(current);
        setProgress(current, 1);
      };

      window
        .scrollama()
        .setup({ step: '.story-step', offset: 0.55, progress: true, order: true })
        .onStepEnter(({ index }) => {
          whoosh();
          setStep(index);
          setProgress(index, 0);
        })
        .onStepProgress(({ index, progress }) => setProgress(index, progress));

      storyApply();
    })
    .catch(() => {
      document.body.classList.remove('is-story');
    });
}

initStory();
