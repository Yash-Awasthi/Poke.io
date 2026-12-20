// Knockout zoom punch: gives the camera one short zoom-in pulse when a KO
// happens near the local player. It runs in onSnapshot before renderer.draw and
// pre-compensates the renderer's 0.05 zoom lerp so the drawn zoom is base + pulse.

const ID = 'ko-zoom-punch';
const LERP = 0.05;
const NEAR_DIST = 620;
const SEEN_MAX = 64;
const WINDOW_MS = 250;
const PULSE_CAP = 12;
const REST_DUR = 0.18;
const PEAK = Object.freeze({ boss: 0.095, wild: 0.055, other: 0.07 });
const DUR = Object.freeze({ boss: 0.22, normal: 0.16 });

const S = {
  prev: 0,
  punch: 0,
  t0: 0,
  dur: REST_DUR,
  peak: 0,
  seen: new Set(),
  lastT: -1,
  lastNow: 0,
  cap: PULSE_CAP,
  lastId: null,
  win: 0,
  winT: 0,
};

function isObject(v) {
  return v !== null && typeof v === 'object';
}

function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function readDocument() {
  try {
    if (globalThis.document) return globalThis.document;
    const win = globalThis.window;
    if (win && win.document) return win.document;
  } catch {
    return null;
  }
  return null;
}

function hasDatasetMotionReduce() {
  const doc = readDocument();
  if (!doc) return false;
  const root = doc.documentElement;
  if (!root) return false;
  const data = root.dataset;
  if (!data) return false;
  return data.motion === 'reduce';
}

function readMatchMedia() {
  try {
    const direct = globalThis.matchMedia;
    if (typeof direct === 'function') return direct;
    const win = globalThis.window;
    if (win && typeof win.matchMedia === 'function') return win.matchMedia;
  } catch {
    return null;
  }
  return null;
}

function mediaMotionReduce() {
  const mm = readMatchMedia();
  if (typeof mm !== 'function') return false;
  try {
    const query = mm('(prefers-reduced-motion: reduce)');
    return !!(query && query.matches);
  } catch {
    return false;
  }
}

function reducedMotion() {
  if (hasDatasetMotionReduce()) return true;
  if (mediaMotionReduce()) return true;
  return false;
}

function getRenderer() {
  try {
    const win = globalThis.window;
    if (!win) return null;
    const api = win.__pokeio;
    if (!api) return null;
    const renderer = api.renderer;
    return isObject(renderer) ? renderer : null;
  } catch {
    return null;
  }
}

function getCamera() {
  const renderer = getRenderer();
  if (!renderer) return null;
  try {
    const cam = renderer.cam;
    return isObject(cam) ? cam : null;
  } catch {
    return null;
  }
}

export { ID, LERP, NEAR_DIST, SEEN_MAX, WINDOW_MS, PULSE_CAP, REST_DUR, PEAK, DUR, S, isObject, isFiniteNumber, reducedMotion, getRenderer, getCamera };
