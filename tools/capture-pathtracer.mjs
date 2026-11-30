#!/usr/bin/env node
// CDP capture of a converged WebGPU path-traced still (photoreal hero frame).
//   node tools/capture-pathtracer.mjs <out.png> [samples]
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CDP = process.env.CAPTURE_CDP || 'http://127.0.0.1:9333';
const [outArg, samplesArg] = process.argv.slice(2);
if (!outArg) { console.error('usage: node tools/capture-pathtracer.mjs <out.png> [samples]'); process.exit(2); }
const samples = Number(samplesArg || 512);
const page = await (await fetch(`${CDP}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.addEventListener('open', r, { once: true }); ws.addEventListener('error', j, { once: true }); });
let seq = 0; const pending = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; const t = setTimeout(() => rej(new Error(`${method} timeout`)), 120000); pending.set(id, (m) => { clearTimeout(t); m.error ? rej(new Error(m.error.message)) : res(m.result); }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (x) => (await send('Runtime.evaluate', { expression: x, returnByValue: true })).result?.value;
await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: `http://127.0.0.1:4173/pathtracer-still.html?samples=${samples}` });
for (let i = 0; i < 240; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  const err = await ev('window.__error');
  if (err) { console.error('pathtracer error:', err); await fetch(`${CDP}/json/close/${page.id}`).catch(() => {}); ws.close(); process.exit(1); }
  if (await ev('window.__ready')) break;
}
const ready = await ev('window.__ready');
const n = await ev('window.__samples');
if (!ready) { console.error(`not converged (samples=${n})`); await fetch(`${CDP}/json/close/${page.id}`).catch(() => {}); ws.close(); process.exit(1); }
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(path.resolve(ROOT, outArg), Buffer.from(shot.data, 'base64'));
console.log(`pathtracer still: ${outArg} (samples=${n})`);
await fetch(`${CDP}/json/close/${page.id}`).catch(() => {});
ws.close();
