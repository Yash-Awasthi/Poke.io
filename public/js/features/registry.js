import FEATURES from './index.js';

const list = [];
const seen = new Set();
const off = new Set();

// Panel hooks update DOM readouts. Running all of them every frame dominates boot
// and steady-state main-thread time with 100+ feature modules, so throttle them
// and defer the first cycle only while the DOM is still parsing.
const PANEL_INTERVAL_MS = 100;
const docRef = typeof document !== 'undefined' ? document : null;
const winRef = typeof window !== 'undefined' ? window : null;
let readyBound = false;
let panelPending = false;
let panelState = null;
let lastPanelAt = -Infinity;

function domReady() {
  if (!docRef) return true;
  const rs = docRef.readyState;
  return !rs || rs === 'complete' || rs === 'interactive';
}

function clockMs() {
  try {
    const perf = typeof performance !== 'undefined' ? performance : null;
    if (perf && typeof perf.now === 'function') return perf.now();
  } catch {}
  return Date.now();
}

for (const m of Array.isArray(FEATURES) ? FEATURES : []) {
  if (!m || typeof m !== 'object') continue;
  if (m.on === false) continue;
  if (typeof m.id !== 'string' || !m.id) continue;
  if (seen.has(m.id)) continue;
  seen.add(m.id);
  list.push(m);
}

function disable(mod, e) {
  if (off.has(mod.id)) return;
  off.add(mod.id);
  console.warn('[features] client ' + mod.id + ' disabled: ' + (e?.message || e));
}

function call(mod, hook, args, fallback) {
  if (off.has(mod.id)) return fallback;
  let fn;
  try {
    fn = mod[hook];
  } catch (e) {
    disable(mod, e);
    return fallback;
  }
  if (typeof fn !== 'function') return fallback;
  try {
    return fn.apply(mod, args);
  } catch (e) {
    disable(mod, e);
    return fallback;
  }
}

// Runs each enabled module's onSnapshot hook once per frame, in index order.
export function featureOnSnapshot(state, f) {
  for (const mod of list) call(mod, 'onSnapshot', [state, f]);
}

// Runs each enabled module's drawWorld hook once per frame while the world camera transform is active.
export function featureDrawWorld(ctx, cam, state) {
  for (const mod of list) call(mod, 'drawWorld', [ctx, cam, state]);
}

// Runs each enabled module's drawHud hook once per frame in screen space.
export function featureDrawHud(ctx, state) {
  for (const mod of list) call(mod, 'drawHud', [ctx, state]);
}

// Routes a key event to enabled modules; returns true when handled.
export function featureKey(state, ev) {
  if (!ev) return false;
  for (const mod of list) {
    if (off.has(mod.id)) continue;
    let keys;
    try {
      keys = mod.keys;
    } catch (e) {
      disable(mod, e);
      continue;
    }
    if (!keys) continue;
    if (typeof keys === 'function') {
      let hit = false;
      try {
        hit = keys.call(mod, state, ev) === true;
      } catch (e) {
        disable(mod, e);
        continue;
      }
      if (hit) return true;
      continue;
    }
    if (typeof keys !== 'object') continue;
    try {
      let h;
      if (ev.code != null && ev.code in keys) h = keys[ev.code];
      else if (ev.key != null && ev.key in keys) h = keys[ev.key];
      else continue;
      if (typeof h === 'function' && h.call(mod, state, ev) === true) return true;
      return true;
    } catch (e) {
      disable(mod, e);
    }
  }
  return false;
}

// Runs each enabled module's panel hook (throttled; first run waits for DOM readiness).
function runPanels() {
  lastPanelAt = clockMs();
  const state = panelState;
  for (const mod of list) call(mod, 'panel', [state]);
}

function onDomReady() {
  if (!panelPending || !domReady()) return;
  panelPending = false;
  runPanels();
}

function bindReady() {
  if (readyBound) return;
  readyBound = true;
  if (docRef && typeof docRef.addEventListener === 'function') {
    docRef.addEventListener('DOMContentLoaded', onDomReady, { once: true });
  }
  if (winRef && typeof winRef.addEventListener === 'function') {
    winRef.addEventListener('load', onDomReady, { once: true });
  }
}

export function featurePanel(state) {
  panelState = state;
  if (!domReady()) {
    panelPending = true;
    bindReady();
    return;
  }
  const now = clockMs();
  if (docRef && lastPanelAt !== -Infinity && now - lastPanelAt < PANEL_INTERVAL_MS) return;
  panelPending = false;
  runPanels();
}
