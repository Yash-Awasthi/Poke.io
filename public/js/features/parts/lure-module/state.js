// Lure module state: constants, UI cache and snapshot fragment reader.
import { COLORS } from '../../../tokens.js';

export const ID = 'lure-module';
export const TAU = Math.PI * 2;

export const KIND_IDS = Object.freeze(['normal', 'mossy', 'magnetic', 'frost']);
export const KIND_NAMES = Object.freeze(['Incense', 'Mossy Lure', 'Magnetic Lure', 'Frost Lure']);
export const KIND_COLORS = Object.freeze([COLORS.gold, COLORS.green, COLORS.amber, COLORS.info]);

export const RING_RADIUS = 140;
export const RING_FLASH_MS = 1000;
export const COIL_HEIGHT = 28;
export const BURN_SECONDS = 90;
export const HUD_W = 250;
export const HUD_H = 22;
export const HUD_BAR_W = 238;

export const UI = {
  t: -1,
  id: null,
  row: null,
  selected: 0,
  lastSpawned: 0,
  spawnFlashAt: -1e9,
  built: false,
  el: null,
  dom: null,
  lastHtml: '',
  lastState: null,
};

export const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const nowOf = state => (Number.isFinite(state?.now) ? state.now : 0);

export function kindColor(ki) {
  return KIND_COLORS[(Number(ki) | 0) & 3];
}

export function pips(charges) {
  const c = clamp(Math.round(num(charges)), 0, 3);
  return '●'.repeat(c) + '○'.repeat(3 - c);
}

export function rowCharges(row) {
  return clamp(Math.round(num(row?.[3], 1)), 0, 3);
}

export function resetCache(nextId) {
  UI.row = null;
  UI.lastSpawned = 0;
  UI.spawnFlashAt = -1e9;
  if (nextId !== undefined) UI.id = nextId;
}

export function ownRowInSnap(state) {
  const list = state?.snap?.p;
  if (!Array.isArray(list)) return null;
  for (const r of list) {
    if (r && r.id === state.id) return r;
  }
  return null;
}

export function readFragmentRow(f, state) {
  const frag = (f && f[ID]) || (state?.f && state.f[ID]) || (state?.snap?.f && state.snap.f[ID]);
  const rows = frag && Array.isArray(frag.a) ? frag.a : null;
  if (!rows || state?.id == null) return null;
  for (const r of rows) {
    if (Array.isArray(r) && r[0] === state.id) return r;
  }
  return null;
}

export function onSnapshot(state, f) {
  if (!state) return;
  const snap = state.snap;
  if (snap && Number.isFinite(snap.t)) {
    if (snap.t < UI.t) resetCache();
    UI.t = snap.t;
  }
  if (state.id !== UI.id) resetCache(state.id);
  if (state.id == null) {
    UI.row = null;
    UI.lastSpawned = 0;
    return;
  }
  const next = readFragmentRow(f, state);
  UI.row = next || null;
  const burning = next != null && num(next[1], -1) >= 0;
  const spawned = burning ? Math.max(0, Math.round(num(next[4], 0))) : 0;
  if (burning && spawned > UI.lastSpawned) UI.spawnFlashAt = nowOf(state);
  UI.lastSpawned = spawned;
}
