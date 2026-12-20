// WorldCoreInput: player input assignment, mixed into World by sim.js.
import { clamp } from './util.js';

// Input epoch/sequence state lives beside the entity as non-enumerable fields so snapshots and JSON stay unchanged.
function ensureInputState(p) {
  if (!Number.isInteger(p.inputEpoch)) Object.defineProperty(p, 'inputEpoch', { value: 0, writable: true, configurable: true });
  if (!Number.isInteger(p.lastQ)) Object.defineProperty(p, 'lastQ', { value: -1, writable: true, configurable: true });
  return p;
}

// Windup input flags stay non-enumerable so player rows and JSON snapshots keep their existing keys.
function ensureWindupInput(p) {
  if (typeof p.inputRelease !== 'boolean') Object.defineProperty(p, 'inputRelease', { value: false, writable: true, configurable: true });
  if (!Number.isInteger(p.inputHeld)) Object.defineProperty(p, 'inputHeld', { value: -1, writable: true, configurable: true });
  return p;
}

function readHeld(v) {
  return Number.isInteger(v) && v >= 0 && v < 4 ? v : -1;
}

export function inputEpoch(p) {
  return ensureInputState(p).inputEpoch;
}

export function bumpEpoch(p) {
  ensureInputState(p);
  p.inputEpoch += 1;
  p.lastQ = -1;
  return p.inputEpoch;
}

// Returns false when the input belongs to an old epoch or repeats/regresses the client sequence. Legacy inputs pass.
export function acceptInput(p, i) {
  if (!i || typeof i !== 'object') return false;
  if (i.q === undefined && i.e === undefined) return true;
  ensureInputState(p);
  if (Number.isFinite(i.e) && i.e !== p.inputEpoch) return false;
  if (Number.isFinite(i.q) && i.q <= p.lastQ) return false;
  return true;
}

/** @param {new (...args: any[]) => any} Base */
export function WorldCoreInput(Base) {
  return class extends Base {
    setInput(p, i) {
      if (!acceptInput(p, i)) return false;
      if (Number.isFinite(i.q)) {
        ensureInputState(p);
        p.lastQ = i.q;
      }
      const n = (v, lo, hi) => (Number.isFinite(v) ? clamp(v, lo, hi) : 0);
      p.ix = n(i.ix, -1, 1);
      p.iy = n(i.iy, -1, 1);
      const L = Math.hypot(p.ix, p.iy);
      if (L > 1) {
        p.ix /= L;
        p.iy /= L;
      }
      p.aim = n(i.aim, -7, 7);
      p.ad = n(i.ad, 0, 2000) || 250;
      p.use = Number.isInteger(i.use) && i.use >= 0 && i.use < 4 ? i.use : -1;
      ensureWindupInput(p);
      p.inputRelease = i.release === true;
      p.inputHeld = readHeld(i.held);
      p.wantDodge = !!i.dodge;
      p.wantCatch = !!(i.throw || i.catch);
      return true;
    }
  };
}
