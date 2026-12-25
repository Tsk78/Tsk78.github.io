// Smoothing that gives the same result at any frame rate.

// share of the way to go this frame, for x += (goal - x) * damp(rate, dt)
export const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

// One step of a critically damped spring towards something `err` away (goal
// minus now), moving at s.v, never faster than cap (both per second): starts
// and stops gently, doesn't overshoot. Returns how far to move; updates s.v.
export function springStep(s, err, w, dt, cap = Infinity) {
  if (dt <= 0) return 0;
  const e = Math.exp(-w * dt), j = (s.v - w * err) * dt;
  let step = err + (j - err) * e;
  s.v = (s.v - w * j) * e;
  if (Math.abs(step) > cap * dt) { step = Math.sign(step) * cap * dt; s.v = Math.sign(step) * cap; }
  return step;
}
