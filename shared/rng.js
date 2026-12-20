// Deterministic PRNG for the simulation. Same seed → same stream → same game.
// The only host randomness in the code base is `randomSeed()`, used when a caller gives no seed.
// Canonical subsystem stream tags. Feature cosmetics stay on hash32, not these streams.
export const streamTags = Object.freeze(['combat', 'award', 'ai', 'spawn', 'world', 'progress', 'visual']);

function checkTag(tag) {
  if (typeof tag !== 'string' || tag.length === 0 || tag.length > 32) {
    throw new TypeError('rng stream tag must be a string of 1-32 characters');
  }
  return tag;
}

export function rng(seed) {
  let s = seed >>> 0;
  const next = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  // State accessors keep the draw sequence identical while letting snapshots save/restore it.
  next.state = () => s >>> 0;
  next.restore = n => {
    if (!Number.isInteger(n)) return false;
    s = n >>> 0;
    return true;
  };
  return next;
}

export const randomSeed = () => (Math.random() * 2 ** 31) | 0;

// FNV-1a 32-bit over the tag characters; stable across runs and clock-free.
export function hashTag(tag) {
  const t = checkTag(tag);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

// Fork an independent LCG stream for a subsystem tag from the world seed.
export function fork(seed, tag) {
  const t = checkTag(tag);
  let derived = ((seed >>> 0) ^ hashTag(t)) >>> 0;
  if (derived === 0) derived = 0x9e3779b9;
  let s = derived;
  return {
    tag: t,
    seed: derived,
    next: () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296,
    state: () => s >>> 0,
    restore(n) {
      if (!Number.isInteger(n)) return false;
      s = n >>> 0;
      return true;
    },
  };
}

// Lazy handle map: streams are created on first use and cached per tag.
export function createStreams(seed) {
  const base = seed >>> 0;
  const made = Object.create(null);
  return {
    stream(tag) {
      const t = checkTag(tag);
      let h = made[t];
      if (!h) h = made[t] = fork(base, t);
      return h;
    },
    tags() {
      return Object.keys(made);
    },
    states() {
      const out = {};
      for (const t of Object.keys(made).sort()) out[t] = made[t].state();
      return out;
    },
  };
}
