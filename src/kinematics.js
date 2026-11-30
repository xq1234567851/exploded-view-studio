/* --------------------------------------------------------------------------
   Drive kinematics

   Pure helpers behind the viewer's RUN mode: a scalar phase accumulator that
   winds down as the assembly explodes, and the quaternion composition that
   spins each part about the assembly axis while keeping its base pose.
   -------------------------------------------------------------------------- */

import * as THREE from 'three';
import { clamp01 } from './math.js';

// The train turns only while the drive is assembled: at explode = 1 the plate
// reads static. This accumulates the shared phase; each part multiplies it by
// its own rate multiplier when the quaternion is applied.
export function advanceSpinAngle(angle, speed, delta, explode01) {
  return angle + speed * delta * (1 - clamp01(explode01));
}

const spinQuat = new THREE.Quaternion();

// object.quaternion = R(axis, angle) * baseQuaternion, matching the viewer
// contract: explode translation and section clipping stay untouched.
export function applySpin(object, baseQuaternion, axis, angle) {
  spinQuat.setFromAxisAngle(axis, angle);
  object.quaternion.copy(spinQuat).multiply(baseQuaternion);
  return object.quaternion;
}
