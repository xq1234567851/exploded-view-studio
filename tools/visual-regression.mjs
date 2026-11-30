#!/usr/bin/env node
/**
 * Visual-regression gate: deterministic fixed-camera captures vs committed
 * baselines, pixelmatch with a perceptual threshold. This is what makes the
 * look REPRODUCIBLE: any agent (or CI) can prove a change did not silently
 * alter the agreed top-tier look, and can refresh baselines only via --update
 * (a deliberate, reviewed act).
 *
 * Requires a debuggable Chrome (CAPTURE_CDP) because it reuses capture.mjs.
 * Not part of `npm test` (node-only); run `npm run test:visual` when a browser
 * is available, and always before merging look changes.
 *
 *   node tools/visual-regression.mjs [spec.json] [--update]
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_DIR = path.join(ROOT, 'test', 'baselines');
const TMP_DIR = path.join(ROOT, 'test', '.vr-tmp');
const specArg = path.resolve(ROOT, process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : path.join(ROOT, 'test', 'visual-baseline.json'));
const update = process.argv.includes('--update');
const THRESHOLD = 0.1; // per-pixel perceptual tolerance
const MAX_DIFF_RATIO = 0.002; // 0.2% of pixels may differ (AA / driver noise)

const specs = JSON.parse(readFileSync(specArg, 'utf8'));
mkdirSync(TMP_DIR, { recursive: true });

const cap = spawnSync(
  process.execPath,
  [path.join(ROOT, 'tools', 'capture.mjs'), TMP_DIR, specArg, '--ignore', 'favicon\\.ico'],
  { cwd: ROOT, stdio: 'inherit' }
);
if (cap.status !== 0) {
  console.error('visual-regression: capture pass failed (console assertions or CDP).');
  process.exit(1);
}

let failures = 0;
for (const spec of specs) {
  const actualFile = path.join(TMP_DIR, `${spec.name}.png`);
  if (!existsSync(actualFile)) {
    console.error(`${spec.name}: capture produced no frame`);
    failures++;
    continue;
  }
  const actual = PNG.sync.read(readFileSync(actualFile));
  const baselineFile = path.join(BASELINE_DIR, `${spec.name}.png`);
  if (update || !existsSync(baselineFile)) {
    mkdirSync(BASELINE_DIR, { recursive: true });
    writeFileSync(baselineFile, PNG.sync.write(actual));
    console.log(`${spec.name}: baseline written`);
    continue;
  }
  const expected = PNG.sync.read(readFileSync(baselineFile));
  if (expected.width !== actual.width || expected.height !== actual.height) {
    console.error(`${spec.name}: size mismatch vs baseline`);
    failures++;
    continue;
  }
  const diff = new PNG({ width: actual.width, height: actual.height });
  const n = pixelmatch(expected.data, actual.data, diff.data, actual.width, actual.height, {
    threshold: THRESHOLD,
  });
  const ratio = n / (actual.width * actual.height);
  if (ratio > MAX_DIFF_RATIO) {
    console.error(`${spec.name}: VISUAL DIFF ${(ratio * 100).toFixed(3)}% > ${(MAX_DIFF_RATIO * 100).toFixed(3)}%`);
    writeFileSync(path.join(TMP_DIR, `${spec.name}.diff.png`), PNG.sync.write(diff));
    failures++;
  } else {
    console.log(`${spec.name}: OK (diff ${(ratio * 100).toFixed(3)}%)`);
  }
}

if (failures) {
  console.error(`visual-regression: ${failures} frame(s) diverged from baseline. Inspect test/.vr-tmp/*.diff.png; refresh only via --update after review.`);
  process.exit(1);
}
console.log('visual-regression: all frames match baseline.');