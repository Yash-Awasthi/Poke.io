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

function pulseAge(nowSec) {
  if (!isFiniteNumber(nowSec)) return 0;
  const age = nowSec - S.t0;
  if (!isFiniteNumber(age)) return 0;
  return age > 0 ? age : 0;
}

function pulseCurve(nowSec) {
  if (!isFiniteNumber(nowSec)) return 0;
  if (!(S.peak > 0) || !(S.dur > 0)) return 0;
  const age = pulseAge(nowSec);
  if (age >= S.dur) return 0;
  const u = age / S.dur;
  const inv = 1 - u;
  const v = inv * inv * (1 + 0.6 * u);
  const value = S.peak * v;
  return isFiniteNumber(value) && value > 0 ? value : 0;
}

function strongerPeak(current, incoming) {
  if (!isFiniteNumber(incoming) || !(incoming > 0)) return current;
  if (!isFiniteNumber(current) || !(current > 0)) return incoming;
  return incoming > current ? incoming : current;
}

function validPulseParams(peak, dur) {
  if (!isFiniteNumber(peak) || !(peak > 0)) return false;
  if (!isFiniteNumber(dur) || !(dur > 0)) return false;
  return true;
}

function findMeRow(rows, id) {
  try {
    return rows.find(p => p && p.id === id) || null;
  } catch {
    return null;
  }
}

function resetWorld() {
  S.seen.clear();
  S.prev = 0;
  S.punch = 0;
  S.peak = 0;
  S.t0 = 0;
  S.dur = REST_DUR;
  S.win = 0;
  S.winT = 0;
}

function readLocalId(state) {
  const id = state.id;
  return id == null ? null : id;
}

function syncWorld(state, snap) {
  let changed = false;
  if (isFiniteNumber(snap.t)) {
    if (snap.t < S.lastT) changed = true;
    S.lastT = snap.t;
  }
  const id = readLocalId(state);
  if (id !== S.lastId) {
    changed = true;
    S.lastId = id;
  }
  if (changed) resetWorld();
  return changed;
}

function readNowMs(state) {
  if (isFiniteNumber(state.now)) {
    S.lastNow = state.now;
    return state.now;
  }
  return isFiniteNumber(S.lastNow) ? S.lastNow : 0;
}

function isKoEvent(ev) {
  if (!isObject(ev)) return false;
  if (ev.k !== 'ko') return false;
  if (!isFiniteNumber(ev.x)) return false;
  if (!isFiniteNumber(ev.y)) return false;
  return true;
}

function koSignature(ev) {
  return `ko:${ev.id}:${ev.by}:${ev.x},${ev.y}:${ev.sp || ''}`;
}

function rememberKo(sig) {
  S.seen.add(sig);
  while (S.seen.size > SEEN_MAX) {
    const oldest = S.seen.values().next();
    if (oldest.done) break;
    S.seen.delete(oldest.value);
  }
}

function isNearKo(state, meRow, ev) {
  if (!meRow) return true;
  if (state.id != null && ev.id === state.id) return true;
  if (!isFiniteNumber(meRow.x) || !isFiniteNumber(meRow.y)) return false;
  const dx = ev.x - meRow.x;
  const dy = ev.y - meRow.y;
  return Math.hypot(dx, dy) <= NEAR_DIST;
}

function koPeak(ev) {
  if (ev.b) return PEAK.boss;
  if (ev.w) return PEAK.wild;
  return PEAK.other;
}

function koDuration(ev) {
  return ev.b ? DUR.boss : DUR.normal;
}

function refreshWindow(nowMs) {
  if (!isFiniteNumber(nowMs)) {
    S.win = 0;
    S.winT = 0;
    return;
  }
  if (S.win <= 0) {
    S.win = 0;
    S.winT = nowMs;
    return;
  }
  if (nowMs < S.winT) {
    S.win = 0;
    S.winT = nowMs;
    return;
  }
  if (nowMs - S.winT > WINDOW_MS) {
    S.win = 0;
    S.winT = nowMs;
  }
}

function setPulse(nowSec, peak, dur) {
  S.t0 = nowSec;
  S.dur = dur;
  S.peak = peak;
}

function acceptKo(state, meRow, ev, nowMs, nowSec) {
  if (!isKoEvent(ev)) return;
  const sig = koSignature(ev);
  if (S.seen.has(sig)) return;
  rememberKo(sig);
  if (!isNearKo(state, meRow, ev)) return;
  const peak = koPeak(ev);
  const dur = koDuration(ev);
  if (!validPulseParams(peak, dur)) return;
  const current = pulseCurve(nowSec);
  const active = S.win > 0 ? S.win : 0;
  if (active >= S.cap && peak <= current) return;
  const selected = strongerPeak(current, peak);
  if (selected > 0 && selected !== current) {
    setPulse(nowSec, selected, dur);
  }
  S.win = active + 1;
}

function scanKoEvents(state, snap, nowMs, nowSec) {
  refreshWindow(nowMs);
  const rows = snap.p;
  const meRow = findMeRow(rows, state.id);
  const fx = snap.fx;
  for (let i = 0; i < fx.length; i++) {
    acceptKo(state, meRow, fx[i], nowMs, nowSec);
  }
}

function checkPulseValue(out) {
  if (!isFiniteNumber(out)) return 0;
  if (out < 0) return 0;
  return out;
}

function evaluatePunch(nowSec) {
  if (reducedMotion()) {
    S.punch = 0;
    return 0;
  }
  const out = checkPulseValue(pulseCurve(nowSec));
  S.punch = out;
  return out;
}

function applyCamera(out) {
  const cam = getCamera();
  if (!cam) {
    S.prev = 0;
    return;
  }
  if (!isFiniteNumber(cam.z) || !isFiniteNumber(out)) {
    S.prev = 0;
    return;
  }
  const delta = out / (1 - LERP) - S.prev;
  if (!isFiniteNumber(delta)) {
    S.prev = 0;
    return;
  }
  cam.z += delta;
  S.prev = out;
}

function hasSnapshotArrays(state) {
  if (!isObject(state)) return false;
  const snap = state.snap;
  if (!isObject(snap)) return false;
  if (!Array.isArray(snap.p)) return false;
  if (!Array.isArray(snap.fx)) return false;
  return true;
}

function clearOnMissingState() {
  S.prev = 0;
  S.punch = 0;
}

function onSnapshot(state, f) {
  if (!hasSnapshotArrays(state)) {
    clearOnMissingState();
    return;
  }
  const snap = state.snap;
  syncWorld(state, snap);
  const nowMs = readNowMs(state);
  const nowSec = nowMs / 1000;
  scanKoEvents(state, snap, nowMs, nowSec);
  const out = evaluatePunch(nowSec);
  applyCamera(out);
}

export { onSnapshot };
export default { id: ID, on: true, onSnapshot };
