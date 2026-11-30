#!/usr/bin/env node
/**
 * Deterministic WebGL capture harness for the exploded-view viewer.
 *
 * Drives a Chrome instance over CDP (no puppeteer dependency), parks the scene
 * in a reproducible state (explode slider, auto-orbit off, dwell for the damped
 * interpolation) and writes one PNG per shot spec — or, with --record, one MP4
 * per record spec, where the damped 0 -> 100% reveal itself is the subject.
 *
 * Usage (still frames):
 *   node tools/capture.mjs <outDir> <shots.json>
 *   shots.json: [{ name, url, explode, width, height, settleMs, dwellMs, focus,
 *                  zoom, allowConsoleErrors, ignoreConsolePatterns }]
 *
 * Usage (record the reveal):
 *   node tools/capture.mjs --record <workDir> <records.json> [--out <file.mp4>]
 *   records.json: [{ name, url, width, height, fps, seconds, slowmo, to, slider,
 *                    settleMs, quality, orbit, run, section, cameraZoom,
 *                    cameraFocus, allowLowFramerate, allowConsoleErrors,
 *                    ignoreConsolePatterns }]
 *   orbit: true re-engages auto orbit after parkAtOrigin (which only turns it
 *   off), before the screencast starts.
 *   run / section: click RUN, then CUT 1 (GHOST) or 2 (SECTION) times.
 *   cameraZoom: wheel-in steps after the reset tween (assembled framing).
 *   cameraFocus: 1-based component index to frame after reset (14 = impeller
 *   on the water-pump page); row click is the same path as a user and sets
 *   explode to 1. cameraFocusName: frame a part through the viewer API without
 *   changing explode (use for assembled section/flow shots).
 *   slider: null skips the 0 -> to move (use with cameraFocus for a focused
 *   section clip); the default is '#explode'.
 *
 * Console assertions (both modes): Runtime.consoleAPICalled, Log.entryAdded and
 * Runtime.exceptionThrown are collected per capture; any error fails that
 * capture unless the spec opts out.
 *   --console <levels>      reportable levels, comma list (default: error)
 *   --ignore <pattern>      repeatable regex over "message url"
 *   --allow-console-errors  downgrade every assertion to a printed warning
 *   --keep-cache            skip the HTTP-cache drop before each navigation
 *
 * Start the browser first (GPU matters: without --use-angle=vulkan this falls
 * back to SwiftShader and every capture takes minutes). Use a clean profile
 * and --disable-extensions: extension content scripts (e.g. translate floating
 * buttons) are injected into the page and end up baked into the video.
 *   google-chrome --headless=new --use-angle=vulkan --no-sandbox \
 *     --disable-extensions --user-data-dir=/tmp/chrome-capture-clean \
 *     --remote-debugging-port=9333 about:blank &
 */

import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { recordReveal } from './record.mjs';

const CDP = process.env.CAPTURE_CDP || 'http://127.0.0.1:9333';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// An injected extension leaks its own console noise into the page target; that
// is never a regression of this repo's code.
const DEFAULT_IGNORES = ['chrome-extension://', 'DevTools'];

function parseArgs(argv) {
  const flags = {
    record: false,
    out: null,
    levels: ['error'],
    ignores: [],
    allowConsoleErrors: false,
    clearCache: true,
    positional: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--record') flags.record = true;
    else if (a === '--out') {
      flags.out = argv[++i];
      if (flags.out === undefined) {
        console.error('capture.mjs: --out needs a file path');
        process.exit(2);
      }
    } else if (a === '--console') {
      flags.levels = String(argv[++i] || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (!flags.levels.length) {
        console.error('capture.mjs: --console needs at least one level (empty list disables all assertions)');
        process.exit(2);
      }
    } else if (a === '--ignore') {
      const pattern = argv[++i];
      if (pattern === undefined || pattern === '') {
        console.error('capture.mjs: --ignore needs a non-empty pattern (an empty regex matches everything)');
        process.exit(2);
      }
      flags.ignores.push(pattern);
    } else if (a === '--allow-console-errors') flags.allowConsoleErrors = true;
    else if (a === '--keep-cache') flags.clearCache = false;
    else if (a.startsWith('-')) {
      console.error(`capture.mjs: unknown flag ${a}`);
      process.exit(2);
    } else flags.positional.push(a);
  }
  return flags;
}

const flags = parseArgs(process.argv.slice(2));
const [outArg, specArg] = flags.positional;
if (!outArg || !specArg) {
  console.error(
    'usage: node tools/capture.mjs [--record] <outDir> <shots|records.json> ' +
      '[--console error,warning] [--ignore <re>] [--out <file.mp4>]'
  );
  process.exit(2);
}
const outDir = path.resolve(ROOT, outArg);
const specs = JSON.parse(readFileSync(path.resolve(ROOT, specArg), 'utf8'));
if (!Array.isArray(specs) || !specs.length) {
  console.error('capture.mjs: empty shot list');
  process.exit(2);
}
if (flags.out && specs.length > 1) {
  console.error('capture.mjs: --out writes a single file; use it with exactly one spec (multi-spec would overwrite)');
  process.exit(2);
}

mkdirSync(outDir, { recursive: true });

// Idempotent shot cache: re-record only when the look version (src + vendor +
// web GLB content) or the spec changes; sidecar <name>.mp4.key stores the key.
const lookHash = (() => {
  const h = createHash('sha256');
  for (const dir of ['src', 'vendor', 'assets']) {
    const entries = readdirSync(path.join(ROOT, dir), { withFileTypes: true })
      .filter((e) => e.isFile() && /\.(js|mjs|glb)$/.test(e.name))
      .map((e) => e.name)
      .sort();
    for (const name of entries) h.update(readFileSync(path.join(ROOT, dir, name)));
  }
  return h.digest('hex').slice(0, 16);
})();
const shotKey = (spec) =>
  createHash('sha256').update(lookHash + JSON.stringify(spec)).digest('hex').slice(0, 16);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function openPage() {
  // Ask for a target of our own instead of grabbing list[0]: /json/list also
  // returns tabs other tooling drives, and hijacking one resets its emulation.
  let page = null;
  try {
    // Chrome 111+ only creates a target over PUT; GET is kept for older builds.
    for (const method of ['PUT', 'GET']) {
      const res = await fetch(`${CDP}/json/new?about:blank`, { method });
      const body = res.ok ? await res.json().catch(() => null) : null;
      if (body?.webSocketDebuggerUrl) {
        page = body;
        break;
      }
    }
  } catch {
    page = null;
  }
  if (!page) {
    const list = await (await fetch(`${CDP}/json/list`)).json();
    page = list.find((p) => p.type === 'page');
  }
  if (!page) throw new Error(`no debuggable page on ${CDP}`);

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  let seq = 0;
  const pending = new Map();
  const listeners = new Map();
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const settle = pending.get(msg.id);
      pending.delete(msg.id);
      settle(msg);
      return;
    }
    const fns = msg.method && listeners.get(msg.method);
    if (fns) for (const fn of fns) fn(msg.params);
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      // A wedged Chrome must not leave a pending CDP call hanging forever.
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`${method}: CDP call timed out after 60s`));
      }, 60000);
      timer.unref?.();
      pending.set(id, (msg) => {
        clearTimeout(timer);
        if (msg.error) reject(new Error(`${method}: ${msg.error.message}`));
        else resolve(msg.result);
      });
      ws.send(JSON.stringify({ id, method, params }));
    });

  const on = (method, fn) => {
    if (!listeners.has(method)) listeners.set(method, new Set());
    listeners.get(method).add(fn);
    return () => listeners.get(method)?.delete(fn);
  };

  await send('Page.enable');
  await send('Runtime.enable');
  // Log.entryAdded is the only channel that surfaces network-layer failures
  // (404s, CSP blocks, "Failed to load resource"); Runtime.consoleAPICalled
  // never sees those.
  await send('Log.enable').catch(() => {});
  await send('Network.enable').catch(() => {});

  return { ws, send, on, targetId: page.id };
}

async function evaluate(send, expression, awaitPromise = false) {
  const res = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
  if (res.exceptionDetails) {
    throw new Error(`page eval failed: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`);
  }
  return res.result?.value;
}

const objectText = (obj) => {
  if (!obj) return '';
  if (typeof obj.value === 'string') return obj.value;
  if (obj.value !== undefined) return String(obj.value);
  if (obj.unserializableValue) return String(obj.unserializableValue);
  return obj.description || obj.className || obj.type;
};

const frameText = (trace) => {
  const f = trace?.callFrames?.[0];
  return f ? `${f.url}:${f.lineNumber + 1}:${f.columnNumber + 1}` : '';
};

/**
 * Accumulates everything the page — or Chrome on the page's behalf — complains
 * about between reset() calls.
 */
function watchConsole(on, levels) {
  let entries = [];
  let seen = new Set();

  const push = (entry) => {
    const key = `${entry.level}|${entry.message}|${entry.url}`;
    if (seen.has(key)) return;
    seen.add(key);
    entries.push(entry);
  };

  on('Runtime.consoleAPICalled', (p) => {
    if (!levels.includes(p.type)) return;
    push({
      level: p.type,
      kind: 'console',
      message: (p.args || []).map(objectText).join(' ').trim(),
      url: frameText(p.stackTrace),
    });
  });

  on('Runtime.exceptionThrown', (p) => {
    const d = p.exceptionDetails || {};
    push({
      level: 'error',
      kind: 'exception',
      message: (d.exception?.description || d.text || 'uncaught exception').split('\n')[0],
      url: d.url || frameText(d.stackTrace),
    });
  });

  on('Log.entryAdded', (p) => {
    const e = p.entry || {};
    if (!levels.includes(e.level)) return;
    push({
      level: e.level,
      kind: e.source || 'log',
      message: e.text || '',
      url: e.url || frameText(e.stackTrace),
    });
  });

  return {
    reset() {
      entries = [];
      seen = new Set();
    },
    list: () => entries,
  };
}

const toRegex = (source) => {
  // An empty / missing pattern compiles to /(?:)/ which matches every message
  // and would silently excuse all console assertions. Drop it instead.
  if (source === undefined || source === null || String(source).trim() === '') return null;
  try {
    return new RegExp(source, 'i');
  } catch {
    return new RegExp(String(source).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  }
};

/** @returns null when clean or excused, otherwise the offending entries. */
function consoleViolations(consoleWatch, spec, flags) {
  const patterns = [...DEFAULT_IGNORES, ...(spec.ignoreConsolePatterns || []), ...flags.ignores]
    .map(toRegex)
    .filter(Boolean);
  const hits = consoleWatch.list().filter((e) => !patterns.some((re) => re.test(`${e.message} ${e.url}`)));
  if (!hits.length) return null;
  if (spec.allowConsoleErrors || flags.allowConsoleErrors) {
    console.log(`  console: ${hits.length} error(s) excused by spec`);
    for (const h of hits) console.log(`    [${h.level}/${h.kind}] ${h.message}  ${h.url}`);
    return null;
  }
  return hits;
}

function printViolations(label, hits) {
  console.error(`CONSOLE FAIL ${label} - ${hits.length} error(s):`);
  for (const h of hits) console.error(`  [${h.level}/${h.kind}] ${h.message}  ${h.url}`);
}

/** Home the camera — which also zeroes explode — and read the page's health. */
async function parkAtOrigin(send, spec, consoleWatch, flags) {
  const width = spec.width || 1600;
  const height = spec.height || 900;
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: spec.dpr || 1,
    mobile: false,
  });

  consoleWatch.reset();
  // Headless Chrome only drives rAF for the foreground tab, so a backgrounded
  // target would dwell on a half-interpolated scene instead of the parked one.
  await send('Page.bringToFront').catch(() => {});
  if (flags.clearCache) {
    // Without this a cached 200/404 hides a resource regression on reruns. It
    // does NOT re-trigger the favicon 404 though: Chrome keeps favicons in the
    // profile-level favicon DB, so only a fresh --user-data-dir asks again.
    await send('Network.clearBrowserCache').catch(() => {});
  }

  await send('Page.navigate', { url: spec.url });
  await sleep(spec.settleMs || 14000);

  // RESET VIEW homes the camera but also drives explode back to 0, so it has to
  // run before the slider is set, never after.
  const parked = await evaluate(
    send,
    `(() => {
      const reset = document.querySelector('#btn-reset');
      if (reset) reset.click();
      const auto = document.querySelector('#btn-auto');
      if (auto && auto.getAttribute('aria-pressed') === 'true') auto.click();
      if (${Number(spec.section) || 0}) {
        const section = document.querySelector('#btn-section');
        if (section) for (let i = 0; i < ${Number(spec.section) || 0}; i++) section.click();
      }
      if (${spec.run ? 'true' : 'false'}) {
        const run = document.querySelector('#btn-run');
        if (run && run.getAttribute('aria-pressed') !== 'true') run.click();
      }
      const err = document.querySelector('#error');
      return {
        title: document.title,
        error: err && !err.hidden ? (document.querySelector('#error-message') || {}).textContent : null,
        canvas: (() => {
          const c = document.querySelector('#scene-canvas');
          return c ? c.width + 'x' + c.height : 'missing';
        })(),
      };
    })()`
  );
  await sleep(spec.homeMs || 2500);

  // Zoom after the reset tween has settled: the viewer ignores wheel input
  // while a camera tween is running, so dispatching during RESET would be lost.
  // `cameraZoom` is for record specs; still specs keep `zoom` (applied after
  // explode/focus in captureStill).
  if (spec.cameraZoom) {
    const center = await evaluate(
      send,
      `(() => {
        const rect = document.querySelector('#scene-canvas').getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      })()`
    );
    for (let i = 0; i < spec.cameraZoom; i++) {
      await evaluate(
        send,
        `(() => {
          const cv = document.querySelector('#scene-canvas');
          cv.dispatchEvent(new WheelEvent('wheel', {
            deltaY: -120,
            clientX: ${center.x},
            clientY: ${center.y},
            bubbles: true,
            cancelable: true,
          }));
        })()`
      );
      await sleep(150);
    }
    await sleep(1200);
  }

  // Record-only: frame one component after reset/zoom. The row click goes
  // through the same ui.js path as a user, so the viewer focus tween is used.
  if (spec.cameraFocus) {
    await evaluate(
      send,
      `(() => {
        const row = document.querySelectorAll('#part-index button')[${Number(spec.cameraFocus) - 1}];
        if (row) row.click();
      })()`
    );
    await sleep(4500);
  }

  // Frame a part through the viewer API without the row click's explode=1.
  // This is the shot to use when the clip must stay assembled (flow/run).
  if (spec.cameraFocusName) {
    await evaluate(
      send,
      `window.__expviewFocus && window.__expviewFocus(${JSON.stringify(spec.cameraFocusName)})`
    );
    await sleep(4500);
  }
  return parked;
}

async function captureStill(send, spec, outDir) {
  const report = await evaluate(
    send,
    `(async () => {
      const fire = (el, type) => el && el.dispatchEvent(new Event(type, { bubbles: true }));
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

      const input = document.querySelector('#explode');
      if (input) {
        // #explode is a 0..1000 range input, not 0..100.
        input.value = String(Math.round(${Number(spec.explode ?? 1)} * 1000));
        fire(input, 'input');
        fire(input, 'change');
      }
      await sleep(${Number(spec.dwellMs) || 6000});

      ${
        spec.focus
          ? `const row = document.querySelectorAll('#part-index button')[${Number(spec.focus)} - 1];
             if (row) row.click();
             await sleep(4500);`
          : ''
      }
      ${
        spec.zoom
          ? `const cv = document.querySelector('#scene-canvas');
             const rect = cv.getBoundingClientRect();
             for (let i = 0; i < ${Number(spec.zoom)}; i++) {
               cv.dispatchEvent(new WheelEvent('wheel', {
                 deltaY: -120, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2,
                 bubbles: true, cancelable: true,
               }));
               await sleep(120);
             }
             await sleep(2500);`
          : ''
      }
      const err = document.querySelector('#error');
      return {
        title: document.title,
        explode: input ? input.value : 'no-slider',
        error: err && !err.hidden ? (document.querySelector('#error-message') || {}).textContent : null,
        canvas: (() => {
          const c = document.querySelector('#scene-canvas');
          return c ? c.width + 'x' + c.height : 'missing';
        })(),
      };
    })()`,
    true
  );

  const shot = await send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  const file = path.join(outDir, `${path.basename(String(spec.name ?? 'shot'))}.png`);
  writeFileSync(file, Buffer.from(shot.data, 'base64'));
  return { report, file };
}

const { ws, send, on, targetId } = await openPage();
const consoleWatch = watchConsole(on, flags.levels);
const failures = [];

try {
  for (const spec of specs) {
    const keyFile = path.join(outDir, `${spec.name}.mp4.key`);
    const cached =
      flags.record &&
      existsSync(path.join(outDir, `${spec.name}.mp4`)) &&
      existsSync(keyFile) &&
      readFileSync(keyFile, 'utf8').trim() === shotKey(spec);
    if (cached) {
      console.log(`cached ${spec.name} (look unchanged)`);
      continue;
    }
    const parked = await parkAtOrigin(send, spec, consoleWatch, flags);
    if (parked.error) throw new Error(`${spec.name}: page reported error: ${parked.error}`);

    const result = flags.record
      ? await recordReveal({
          send,
          on,
          spec,
          outDir,
          evaluate,
          sleep,
          outFile: flags.out ? path.resolve(ROOT, flags.out) : null,
        })
      : await captureStill(send, spec, outDir);

    if (result.report?.error) throw new Error(`${spec.name}: page reported error: ${result.report.error}`);
    if (flags.record) writeFileSync(keyFile, shotKey(spec));
    console.log(`wrote ${path.relative(ROOT, result.file)}  [canvas ${parked.canvas}]`);

    const violations = consoleViolations(consoleWatch, spec, flags);
    if (violations) {
      printViolations(path.basename(result.file), violations);
      failures.push(path.basename(result.file));
    }
  }
} finally {
  // Close our tab even when a shot throws, so repeated failures do not pile up
  // navigated targets in the shared Chrome instance.
  await fetch(`${CDP}/json/close/${targetId}`).catch(() => {});
  ws.close();
}

if (failures.length) {
  console.error(`capture.mjs: ${failures.length} capture(s) failed the console assertion: ${failures.join(', ')}`);
  process.exit(1);
}
