// Hit-feedback switches shared by the renderer, the settings screen and the tests.

// The OS/browser reduced-motion preference, or false when matchMedia is unavailable.
export function prefersReducedMotion(matchMediaFn) {
  return typeof matchMediaFn === 'function' && !!matchMediaFn('(prefers-reduced-motion: reduce)').matches;
}

// Hit-flash timing: 80 ms pulse and at least 340 ms between starts per entity.
export const FLASH = Object.freeze({ ms: 80, rearmMs: 340 });

// The white hit flash shows for the snapshot flash flag or within 80 ms of a damage event.
// Reduced motion suppresses it while gameplay stays identical; rearm is seconds since the last start (Infinity allows).
export function hitFlash({ motion = false, fl = false, hurtAge = Infinity, flashAge = 0, rearm = Infinity } = {}) {
  if (motion) return false;
  if (!(rearm >= FLASH.rearmMs / 1000)) return false;
  return (!!fl && flashAge < FLASH.ms / 1000) || hurtAge < FLASH.ms / 1000;
}

// Screen shake and hurt wobble follow the shake toggle and are disabled by reduced motion.
export function shakeAllowed({ motion = false, shake = true } = {}) {
  return !!shake && !motion;
}

// Motion policy matrix for the renderer: which channels animate and the particle/trail/label budgets per mode.
export function motionPolicy(opts = {}) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const motion = !!o.motion;
  const low = o.particles === 'low';
  const shake = shakeAllowed({ motion, shake: o.shake !== false });
  return {
    flash: !motion,
    shake: shake,
    wobble: shake,
    expand: !motion,
    spin: !motion,
    bob: !motion,
    pulse: !motion,
    hitScale: motion || low ? 1 / 3 : 1,
    decorScale: motion ? 0 : low ? 1 / 3 : 1,
    partsCap: motion || low ? 400 : 1000,
    ambientDrops: motion ? 0 : low ? 50 : 160,
    trailLen: motion ? 3 : 6,
    labelRise: motion ? 0 : 28,
    labelHold: motion ? 0.65 : 0.55,
    labels: true,
  };
}

// Whether motion is allowed: absent/false opts or an object without motion:true allow it; true or motion:true reduce it.
export function motionOK(opts) {
  if (opts === true) return false;
  if (opts && typeof opts === 'object' && opts.motion === true) return false;
  return true;
}

// Value for document.documentElement.dataset.motion: 'reduce' while motion is active, else 'full'.
export function motionMode(opts) {
  return motionOK(opts) ? 'full' : 'reduce';
}

// Resolve the next motion setting from a checkbox toggle, stored settings and the OS preference.
// An explicit toggle wins; stored motionUser:true (or legacy stored motion boolean) beats the OS; otherwise follow the OS.
export function nextMotion({ stored = null, osReduce = false, toggle } = {}) {
  if (toggle !== undefined) return !!toggle;
  if (stored && typeof stored === 'object') {
    if (stored.motionUser === true) return !!stored.motion;
    if (!('motionUser' in stored) && typeof stored.motion === 'boolean') return stored.motion;
  }
  return !!osReduce;
}

// Damage number text: value, super-effective !, resisted ~, CRIT tag, combo multiplier; zero effectiveness says No effect.
export function damageLabel({ v = 0, e = 1, c = 0, cb = 0 } = {}) {
  if (e === 0) return 'No effect';
  return `${v}${e > 1 ? '!' : e > 0 && e < 1 ? '~' : ''}${c ? ' CRIT' : ''}${cb >= 3 ? ` x${cb}` : ''}`;
}
