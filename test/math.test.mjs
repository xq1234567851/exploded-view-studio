import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  clamp01,
  smoothstep,
  easeOutCubic,
  easeInOutCubic,
  damp,
} from '../src/math.js';

test('clamp01 clamps to [0, 1] and keeps in-range values', () => {
  assert.equal(clamp01(-1), 0);
  assert.equal(clamp01(0), 0);
  assert.equal(clamp01(0.42), 0.42);
  assert.equal(clamp01(1), 1);
  assert.equal(clamp01(2), 1);
});

test('smoothstep hits 0/0.5/1 at the expected points', () => {
  assert.equal(smoothstep(0, 1, 0), 0);
  assert.equal(smoothstep(0, 1, 0.5), 0.5);
  assert.equal(smoothstep(0, 1, 1), 1);
});

test('smoothstep clamps outside the edge range', () => {
  assert.equal(smoothstep(0, 1, -0.5), 0);
  assert.equal(smoothstep(0, 1, 1.5), 1);
});

test('smoothstep is monotonic between the edges', () => {
  let previous = -1;
  for (let i = 0; i <= 20; i += 1) {
    const value = smoothstep(0.2, 0.8, i / 20);
    assert.ok(value >= previous, `not monotonic at ${i / 20}`);
    previous = value;
  }
});

test('smoothstep with equal edges is a step at the edge', () => {
  assert.equal(smoothstep(0.5, 0.5, 0.2), 0);
  assert.equal(smoothstep(0.5, 0.5, 0.5), 1);
  assert.equal(smoothstep(0.5, 0.5, 0.9), 1);
});

test('eases keep the endpoints and stay monotonic', () => {
  for (const ease of [easeOutCubic, easeInOutCubic]) {
    assert.equal(ease(0), 0);
    assert.equal(ease(1), 1);
    let previous = -1;
    for (let i = 0; i <= 20; i += 1) {
      const value = ease(i / 20);
      assert.ok(value >= previous, `not monotonic at ${i / 20}`);
      previous = value;
    }
  }
});

test('easeOutCubic is fast early, easeInOutCubic is symmetric', () => {
  assert.equal(easeOutCubic(0.5), 0.875);
  assert.equal(easeInOutCubic(0.5), 0.5);
  assert.ok(easeOutCubic(0.25) > 0.25);
  // Point symmetry about (0.5, 0.5).
  assert.ok(
    Math.abs(easeInOutCubic(0.25) + easeInOutCubic(0.75) - 1) < 1e-12
  );
});

test('damp with lambda 0 or delta 0 does not move', () => {
  assert.equal(damp(2, 9, 0, 0.5), 2);
  assert.equal(damp(2, 9, 4.6, 0), 2);
});

test('damp approaches the target without overshoot', () => {
  const stepped = damp(2, 9, 4.6, 1);
  assert.ok(stepped > 2 && stepped < 9, `landed outside the span: ${stepped}`);
  const settled = damp(2, 9, 4.6, 60);
  assert.ok(Math.abs(settled - 9) < 1e-6);
});

test('damp is frame-rate independent for the same wall-clock time', () => {
  const h = 1 / 60;
  const oneShot = damp(2, 9, 4.6, 2 * h);
  const twoStep = damp(damp(2, 9, 4.6, h), 9, 4.6, h);
  assert.ok(Math.abs(oneShot - twoStep) < 1e-12);
});
