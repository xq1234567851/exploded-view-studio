#!/usr/bin/env node
/**
 * Frame-time probe for the exploded-view viewer.
 *
 * Drives a Chrome instance over CDP, parks a page at a chosen viewport / DPR /
 * touch emulation, then samples requestAnimationFrame deltas in-page for a few
 * seconds and reports avg / p50 / p95 frame time and fps. This is the on-device
 * mobile measurement hook: point CAPTURE_CDP at a phone's inspected Chrome (or
 * run with --touch --width 390 --height 844 --dpr 3 to emulate a phone on desktop).
 *
 * Usage:
 *   node tools/perf.mjs <url> [--width N] [--height N] [--dpr N] [--touch]
 *                       [--seconds N] [--settle ms]
 *
 * Start the browser first (GPU matters):
 *   google-chrome --headless=new --use-angle=vulkan --no-sandbox \
 *     --user-data-dir=/tmp/chrome-capture --remote-debugging-port=9333 about:blank &
 *
 * Caveat: emulating a phone viewport on a desktop GPU measures the render cost
 * at that resolution, NOT a phone GPU. True mobile fps needs a real device.
 */

const CDP = process.env.CAPTURE_CDP || 'http://127.0.0.1:9333';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const argv = process.argv.slice(2);
const opts = { width: 1600, height: 900, dpr: 1, touch: false, seconds: 4, settle: 3500, section: 0, run: false };
const positional = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--width') opts.width = Number(argv[++i]);
  else if (a === '--height') opts.height = Number(argv[++i]);
  else if (a === '--dpr') opts.dpr = Number(argv[++i]);
  else if (a === '--seconds') opts.seconds = Number(argv[++i]);
  else if (a === '--settle') opts.settle = Number(argv[++i]);
  else if (a === '--section') opts.section = Number(argv[++i]);
  else if (a === '--touch') opts.touch = true;
  else if (a === '--run') opts.run = true;
  else positional.push(a);
}
const url = positional[0];
if (!url) {
  console.error('usage: node tools/perf.mjs <url> [--width N] [--height N] [--dpr N] [--touch] [--seconds N]');
  process.exit(2);
}
// A non-numeric flag silently becomes NaN and would measure a bogus viewport.
for (const key of ['width', 'height', 'dpr', 'seconds', 'settle', 'section']) {
  const allowZero = key === 'settle' || key === 'section';
  if (!Number.isFinite(opts[key]) || opts[key] < 0 || (!allowZero && opts[key] === 0)) {
    console.error(`perf.mjs: --${key} needs a ${allowZero ? 'non-negative' : 'positive'} number, got ${opts[key]}`);
    process.exit(2);
  }
}

const page = await (await fetch(`${CDP}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r, j) => {
  ws.addEventListener('open', r, { once: true });
  ws.addEventListener('error', j, { once: true });
});
let seq = 0;
const pending = new Map();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`${method}: CDP call timed out after 60s`));
    }, 60000);
    timer.unref?.();
    pending.set(id, (m) => {
      clearTimeout(timer);
      if (m.error) reject(new Error(`${method}: ${m.error.message}`));
      else resolve(m.result);
    });
    ws.send(JSON.stringify({ id, method, params }));
  });

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', {
  width: opts.width,
  height: opts.height,
  deviceScaleFactor: opts.dpr,
  mobile: opts.touch,
});
if (opts.touch) {
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
}
await send('Page.navigate', { url });
await send('Page.bringToFront').catch(() => {});
await sleep(opts.settle);

const evaljs = async (expression) => {
  const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (res.exceptionDetails) {
    throw new Error(`page eval failed: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`);
  }
  return res.result?.value;
};

let env;
let deltas;
let info;
try {
  // Park in the requested cut/run state before sampling so the budget reflects
  // the mode under test (e.g. SECTION capping on vs ?cap=0 open cut).
  if (opts.section > 0 || opts.run) {
    await evaljs(`(() => {
      const sec = document.querySelector('#btn-section');
      if (sec) for (let i = 0; i < ${Number(opts.section) || 0}; i++) sec.click();
      const run = document.querySelector('#btn-run');
      if (${opts.run ? 'true' : 'false'} && run && run.getAttribute('aria-pressed') !== 'true') run.click();
    })()`);
    await sleep(1500);
  }
  env = await evaljs(`({
    coarse: matchMedia('(pointer: coarse)').matches,
    devicePixelRatio: window.devicePixelRatio,
    inner: [innerWidth, innerHeight],
  })`);

  const ms = Math.round(opts.seconds * 1000);
  deltas = await evaljs(`new Promise((res) => {
    const d = [];
    let last = performance.now();
    const t0 = last;
    function frame(now) {
      d.push(now - last);
      last = now;
      if (now - t0 < ${ms}) requestAnimationFrame(frame);
      else res(d);
    }
    requestAnimationFrame(frame);
  })`);
  info = await evaljs('window.__expviewInfo ? window.__expviewInfo() : null');
} finally {
  // Close the tab even if the page never paints (rAF promise hangs) or eval
  // throws, so repeated probes do not leak targets.
  ws.close();
  await fetch(`${CDP}/json/close/${page.id}`).catch(() => {});
}

if (!Array.isArray(deltas) || deltas.length < 2) {
  console.error('perf.mjs: no frame samples collected');
  process.exit(1);
}
// Drop the first sample (navigation / settle tail).
const samples = deltas.slice(1).sort((a, b) => a - b);
const sum = samples.reduce((a, b) => a + b, 0);
const avg = sum / samples.length;
const p = (q) => samples[Math.min(samples.length - 1, Math.floor(q * samples.length))];
const fps = (x) => (1000 / x).toFixed(1);

console.log(JSON.stringify({
  url,
  viewport: `${opts.width}x${opts.height}`,
  dprRequested: opts.dpr,
  touchEmulated: opts.touch,
  pointerCoarse: env?.coarse,
  devicePixelRatio: env?.devicePixelRatio,
  sectionClicks: opts.section,
  run: opts.run,
  drawCalls: info?.calls ?? null,
  triangles: info?.triangles ?? null,
  frames: samples.length,
  avgMs: +avg.toFixed(2),
  p50Ms: +p(0.5).toFixed(2),
  p95Ms: +p(0.95).toFixed(2),
  avgFps: +fps(avg),
  p95Fps: +fps(p(0.95)),
}, null, 2));
process.exit(0);