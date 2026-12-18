// Hit-feedback switches shared by the renderer, the settings screen and the tests.

// The OS/browser reduced-motion preference, or false when matchMedia is unavailable.
export function prefersReducedMotion(matchMediaFn) {
  return typeof matchMediaFn === 'function' && !!matchMediaFn('(prefers-reduced-motion: reduce)').matches;
}

// The white hit flash shows for the snapshot flash flag or within 80 ms of a damage event.
// Reduced motion suppresses it while gameplay stays identical.
export function hitFlash({ motion = false, fl = false, hurtAge = Infinity } = {}) {
  return !motion && (!!fl || hurtAge < 0.08);
}

// Screen shake and hurt wobble follow the shake toggle and are disabled by reduced motion.
export function shakeAllowed({ motion = false, shake = true } = {}) {
  return !!shake && !motion;
}

// Damage number text: value, super-effective !, CRIT tag, combo multiplier; zero effectiveness says No effect.
export function damageLabel({ v = 0, e = 1, c = 0, cb = 0 } = {}) {
  if (e === 0) return 'No effect';
  return `${v}${e > 1 ? '!' : ''}${c ? ' CRIT' : ''}${cb >= 3 ? ` x${cb}` : ''}`;
}
