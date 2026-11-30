/* --------------------------------------------------------------------------
   Small math helpers

   Pure scalar math shared by the viewer. No three.js, no DOM: this module
   runs anywhere.
   -------------------------------------------------------------------------- */

export const clamp01 = (value) => Math.min(1, Math.max(0, value));

export const smoothstep = (edge0, edge1, value) => {
  if (edge0 === edge1) return value < edge0 ? 0 : 1;
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};

export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
export const easeInOutCubic = (t) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

// Frame-rate independent exponential approach: the same wall-clock time
// converges to the same place no matter how the frames are split up.
// `delta` is a elapsed-time step and must be >= 0; a negative delta would run
// the exponential backwards and diverge from the target. Callers clamp dt.
export const damp = (current, target, lambda, delta) =>
  current + (target - current) * (1 - Math.exp(-lambda * delta));
