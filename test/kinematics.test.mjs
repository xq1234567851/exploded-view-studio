import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { advanceSpinAngle, applySpin } from '../src/kinematics.js';

test('advanceSpinAngle accumulates at full speed when assembled', () => {
  assert.equal(advanceSpinAngle(1, 2.4, 0.5, 0), 2.2);
});

test('advanceSpinAngle does not advance on a fully exploded plate', () => {
  assert.equal(advanceSpinAngle(1, 2.4, 0.5, 1), 1);
});

test('advanceSpinAngle scales the step with (1 - explode)', () => {
  assert.ok(Math.abs(advanceSpinAngle(1, 2.4, 0.5, 0.5) - 1.6) < 1e-12);
});

test('advanceSpinAngle clamps the explode factor', () => {
  // Beyond the range behaves like the clamped endpoint.
  assert.equal(advanceSpinAngle(1, 2.4, 0.5, 2), 1);
  assert.equal(advanceSpinAngle(1, 2.4, 0.5, -3), 2.2);
});

test('applySpin with a zero angle keeps the base pose', () => {
  const base = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(0, 1, 0),
    Math.PI / 3
  );
  const object = new THREE.Object3D();
  object.quaternion.copy(base);
  applySpin(object, base, new THREE.Vector3(1, 0, 0), 0);
  assert.ok(object.quaternion.angleTo(base) < 1e-12);
});

test('applySpin composes spin * base and leaves the base untouched', () => {
  const axis = new THREE.Vector3(1, 0, 0);
  const base = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(0, 1, 0),
    Math.PI / 2
  );
  const baseSnapshot = base.clone();
  const object = new THREE.Object3D();

  applySpin(object, base, axis, Math.PI / 2);

  const expected = new THREE.Quaternion()
    .setFromAxisAngle(axis, Math.PI / 2)
    .multiply(baseSnapshot);
  assert.ok(object.quaternion.angleTo(expected) < 1e-12);
  assert.ok(base.angleTo(baseSnapshot) < 1e-12);
});

test('applySpin about +X by a quarter turn sends +Y to +Z', () => {
  const object = new THREE.Object3D();
  applySpin(
    object,
    new THREE.Quaternion(),
    new THREE.Vector3(1, 0, 0),
    Math.PI / 2
  );
  const rotated = new THREE.Vector3(0, 1, 0).applyQuaternion(object.quaternion);
  assert.ok(rotated.distanceTo(new THREE.Vector3(0, 0, 1)) < 1e-12);
});

test('applySpin honours a non-unit axis the same way three does', () => {
  const object = new THREE.Object3D();
  const axis = new THREE.Vector3(2, 0, 0); // setFromAxisAngle normalizes
  const base = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(0, 0, 1),
    0.7
  );
  applySpin(object, base, axis, 0.4);
  const expected = new THREE.Quaternion()
    .setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.4)
    .multiply(base);
  assert.ok(object.quaternion.angleTo(expected) < 1e-12);
});

test('variable-speed (throttle-down) integration converges as frames split', () => {
  // Explode ramps 0 -> 1 over 1s; analytic angle = ∫ 2.4*(1-t) dt = 1.2.
  // Explicit Euler samples explode at step start, so error is O(dt): finer
  // splits must approach the analytic value, not drift.
  const analytic = 1.2;
  const integrate = (steps) => {
    let angle = 0;
    const dt = 1 / steps;
    for (let i = 0; i < steps; i++) {
      angle = advanceSpinAngle(angle, 2.4, dt, i / steps);
    }
    return angle;
  };
  const coarse = Math.abs(integrate(60) - analytic);
  const fine = Math.abs(integrate(600) - analytic);
  assert.ok(fine < coarse, 'finer frames must be closer to analytic');
  assert.ok(fine < 0.01, `fine-split error too large: ${fine}`);
});
