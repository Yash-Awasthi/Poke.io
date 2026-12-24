import FEATURES from './index.js';
import { HELD_BACK, HUD_DRAW, HUD_OVERLAYS, NO_WORLD, OVER_WORLD, allFeatures } from '/shared/core-features.js';

const everything = allFeatures();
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
  if (!everything && HELD_BACK.has(m.id)) continue;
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

// Client feature registry. Hooks run in generated index order; a throwing hook disables only that
// module for the rest of the session.
//
// Hook signatures and contracts:
//   onSnapshot(state, f)             per frame, before fx dispatch and rendering
//   onEvent(state, ev)               once per world fx event in snap/loop order; `ev` is READ-ONLY
//   drawUnderWorld(ctx, cam, state)  world transform active, after decals and before orbs/entities
//   drawWorld(ctx, cam, state)       world transform active, after world FX and particles
//   drawHud(ctx, state)              screen space, after overlays
//   entityTint(state, p)             optional per-entity sprite tint/appearance override, first non-null wins
//   keys / keys(state, ev)           key dispatch; return true only when the event is consumed
//   panel(state)                     throttled DOM panel refresh (see featurePanel)
//
// Features MUST NOT mutate `state` (`snap`, `f`, `me`, `life`, `settings`, `audio`, event payloads,
// etc.). Treat all of them as read-only and send actions with `state.send({ f: '<shared-id>', ... })`.
// Attract mode and replay playback do not dispatch onSnapshot/onEvent; draw hooks receive a context
// with `menu: true` or `replay: true` instead.
//
// Panel roots: direct child of `#hud` with id `feat-<feature-id>` (see zz-panel-dock.js). Always-visible
// overlays opt out of the dock with `data-feat-overlay="1"`.

// Runs each enabled module's onSnapshot hook once per frame, in index order.
export function featureOnSnapshot(state, f) {
  for (const mod of list) call(mod, 'onSnapshot', [state, f]);
}

// Dispatches each enabled module's onEvent(state, ev) hook in index order. `ev` is the live fx event
// and must be treated as read-only by modules.
export function featureOnEvent(state, ev) {
  for (const mod of list) call(mod, 'onEvent', [state, ev]);
}

// Runs each enabled module's drawUnderWorld hook once per frame in the world camera transform,
// after ground decals and before orbs/entities.
export function featureDrawUnderWorld(ctx, cam, state) {
  for (const mod of list) call(mod, 'drawUnderWorld', [ctx, cam, state]);
  if (everything) return;
  for (const mod of list) if (!OVER_WORLD.has(mod.id) && !NO_WORLD.has(mod.id)) call(mod, 'drawWorld', [ctx, cam, state]);
}

// Runs each enabled module's drawWorld hook once per frame while the world camera transform is active.
export function featureDrawWorld(ctx, cam, state) {
  for (const mod of list) if (everything || OVER_WORLD.has(mod.id)) call(mod, 'drawWorld', [ctx, cam, state]);
}

// Runs each enabled module's drawHud hook once per frame in screen space.
export function featureDrawHud(ctx, state) {
  for (const mod of list) if (everything || HUD_DRAW.has(mod.id)) call(mod, 'drawHud', [ctx, state]);
}

// Optional per-entity appearance hook: returns the first non-null result of entityTint(state, p)
// in index order; null/undefined means no override.
export function featureEntityTint(state, p) {
  for (const mod of list) {
    if (off.has(mod.id)) continue;
    const out = call(mod, 'entityTint', [state, p], null);
    if (out != null) return out;
  }
  return null;
}

function isEditable(el) {
  if (!el || typeof el !== 'object') return false;
  try {
    const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (el.isContentEditable === true) return true;
    if (typeof el.getAttribute === 'function') {
      const ce = el.getAttribute('contenteditable');
      if (ce != null && ce !== 'false') return true;
    }
    if (typeof el.closest === 'function' && el.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return true;
  } catch {}
  return false;
}

// Feature keys never fire while typing in an editable field, when focus is inside a visible dialog,
// or while the settings/settings-like modal or the panel drawer is open.
function keyBlocked(ev) {
  if (isEditable(ev?.target)) return true;
  if (!docRef) return false;
  try {
    const active = docRef.activeElement;
    if (active && active !== ev?.target && isEditable(active)) return true;
  } catch {}
  try {
    if (typeof docRef.querySelector === 'function' && docRef.querySelector('[role="dialog"]:not([hidden])')) return true;
  } catch {}
  try {
    if (typeof docRef.getElementById === 'function') {
      const settings = docRef.getElementById('settings');
      if (settings && !settings.hidden) return true;
      const drawer = docRef.getElementById('feat-panel-dock-drawer');
      if (drawer && !drawer.hidden) return true;
    }
  } catch {}
  return false;
}

// Routes a key event to enabled modules; returns true when handled. Handler results are respected:
// a matching key handler (function or object-map entry) consumes the event only when it returns true,
// so returning false lets later modules and the main keydown handler run.
export function featureKey(state, ev) {
  if (!ev || keyBlocked(ev)) return false;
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
    let h;
    try {
      if (ev.code != null && ev.code in keys) h = keys[ev.code];
      else if (ev.key != null && ev.key in keys) h = keys[ev.key];
      else continue;
    } catch (e) {
      disable(mod, e);
      continue;
    }
    if (typeof h !== 'function') continue;
    try {
      if (h.call(mod, state, ev) === true) return true;
    } catch (e) {
      disable(mod, e);
    }
  }
  return false;
}

// A panel waiting in #hud for the MORE drawer is display:none; it refreshes once the drawer takes it out.
function parked(id) {
  const root = docRef?.getElementById?.('feat-' + id);
  return !!root && root.parentNode?.id === 'hud' && !HUD_OVERLAYS.has(root.id);
}

// Runs each enabled module's panel hook (throttled; first run waits for DOM readiness).
function runPanels() {
  lastPanelAt = clockMs();
  const state = panelState;
  for (const mod of list) if (everything || !parked(mod.id)) call(mod, 'panel', [state]);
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
