// Seasonal bounty state: constants, CSS, UI cache, DOM ref and snapshot fragment reader.
import { CLIMATES, SEASON } from '/shared/climates.js';

export const ID = 'seasonal-bounty';
export const TITLE = 'Seasonal Bounty';
export const IDLE = 'Seasonal Bounty: accept the season target and hunt qualifying wild Pokemon in its climate.';
export const NONE = 'No bounty data yet';
export const ACCEPTED = 'Bounty accepted';
export const DONE = 'Bounty complete';
export const FLASH_DONE = 'BOUNTY COMPLETE';
export const FLASH_ACCEPT = 'BOUNTY ACCEPTED';
export const HINT = 'Catch or defeat 3 wild Pokemon in the target climate whose types match its native types.';
export const NEED = 3;
export const FLASH_MS = 1800;
export const STRIP_Y = 246;
export const STRIP_H = 30;
export const MAX_TYPES = 6;
export const CSS =
  '.sb-root{position:fixed;right:8px;bottom:340px;max-width:300px;pointer-events:auto;z-index:45;box-sizing:border-box;padding:var(--pk-sp-3) var(--pk-sp-4);background:var(--pk-surface);color:var(--pk-ink);border:var(--pk-bw-2) solid var(--pk-trim);border-radius:var(--pk-r-md);box-shadow:var(--pk-shadow-lip);font:inherit;font-size:12px;line-height:1.35}' +
  '.sb-head{display:flex;align-items:center;justify-content:space-between;gap:var(--pk-sp-2);font-weight:700;margin-bottom:var(--pk-sp-2)}' +
  '.sb-row{margin-top:var(--pk-sp-1)}.sb-pips{display:flex;gap:var(--pk-sp-2);margin:var(--pk-sp-2) 0}' +
  '.sb-pip{display:inline-block;width:10px;height:10px;border-radius:50%;border:var(--pk-bw-2) solid var(--pk-trim);background:var(--pk-paper)}' +
  '.sb-pip.on{background:var(--pk-gold)}.sb-pip.done{background:var(--pk-green)}.sb-hint{color:var(--pk-ink)}' +
  '.sb-actions{display:flex;gap:var(--pk-sp-2);margin-top:var(--pk-sp-3);flex-wrap:wrap}';

export const UI = {
  has: false,
  seasonIdx: 0,
  seasonName: 'Winter',
  target: { idx: 0, n: CLIMATES[0] ? CLIMATES[0].n : '', types: CLIMATES[0] ? CLIMATES[0].types.slice() : [] },
  my: null,
  open: true,
  lastId: undefined,
  lastAccepted: false,
  lastDone: false,
  lastSeason: -1,
  flashKind: '',
  flashAt: -Infinity,
  lastState: null,
  lastSig: null,
  syncStateRef: null,
  syncSnapRef: null,
  syncIdRef: undefined,
  syncFRef: undefined,
};
let dom = null;

export function getDom() {
  return dom;
}
export function setDom(v) {
  dom = v;
}

export function clamp(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return n < lo ? lo : n > hi ? hi : n;
}
export function sanitizeTypes(value, fallback) {
  const list = Array.isArray(value) ? value : [];
  const out = [];
  for (let i = 0; i < list.length && out.length < MAX_TYPES; i++) {
    if (typeof list[i] === 'string' && list[i].length > 0) out.push(list[i]);
  }
  if (out.length > 0) return out;
  const fb = Array.isArray(fallback) ? fallback : [];
  for (let i = 0; i < fb.length && out.length < MAX_TYPES; i++) {
    if (typeof fb[i] === 'string' && fb[i].length > 0) out.push(fb[i]);
  }
  return out;
}
export function findRow(frag, id) {
  if (!frag || id == null || !Array.isArray(frag.r)) return null;
  for (let i = 0; i < frag.r.length; i++) {
    const row = frag.r[i];
    if (!Array.isArray(row) || row.length < 4) continue;
    if (typeof row[0] !== 'number' || typeof row[1] !== 'number') continue;
    if (typeof row[2] !== 'number' || typeof row[3] !== 'number') continue;
    if (!Number.isFinite(row[0]) || !Number.isFinite(row[1])) continue;
    if (!Number.isFinite(row[2]) || !Number.isFinite(row[3])) continue;
    if (row[0] === id) return row;
  }
  return null;
}

export function applyFragment(state, fArg) {
  const source = state.f && typeof state.f === 'object' ? state.f : fArg;
  const fragRaw = source && typeof source === 'object' ? source[ID] : null;
  const frag = fragRaw && typeof fragRaw === 'object' ? fragRaw : null;
  const rawT = frag ? Number(frag.t) : NaN;
  const rawIdx = Number.isFinite(rawT) ? Math.trunc(rawT) : 0;
  const validTarget = frag && Number.isInteger(rawT) && rawIdx >= 0 && rawIdx < CLIMATES.length ? CLIMATES[rawIdx] : null;
  const targetRow = validTarget || CLIMATES[clamp(rawIdx, 0, CLIMATES.length - 1)] || CLIMATES[0];
  const rawS = frag ? Number(frag.s) : 0;
  const maxSeason = SEASON && Array.isArray(SEASON.names) ? SEASON.names.length - 1 : 3;
  const sIdx = Number.isFinite(rawS) ? clamp(Math.trunc(rawS), 0, maxSeason) : 0;
  const sn = SEASON && SEASON.names && SEASON.names[sIdx] ? SEASON.names[sIdx] : 'Winter';
  const seasonName = frag && typeof frag.sn === 'string' && frag.sn.length > 0 ? frag.sn : sn;
  const climateName = frag && typeof frag.n === 'string' && frag.n.length > 0 ? frag.n : targetRow.n;
  const types = sanitizeTypes(frag ? frag.ty : null, targetRow.types);
  const targetIdx = validTarget ? rawIdx : clamp(rawIdx, 0, CLIMATES.length - 1);

  UI.has = !!validTarget;
  UI.seasonIdx = sIdx;
  UI.seasonName = seasonName;
  UI.target = { idx: targetIdx, n: climateName, types };
  const row = findRow(frag, state.id);
  UI.my = row ? { accepted: row[1] === 1, done: row[2] === 1, have: clamp(row[3], 0, 99) } : null;
  const now = Number.isFinite(state.now) ? state.now : 0;

  if (state.id !== UI.lastId) {
    UI.lastId = state.id;
    UI.lastAccepted = false;
    UI.lastDone = false;
    UI.lastSeason = -1;
    UI.flashKind = '';
    UI.flashAt = -Infinity;
  }
  const curAccepted = !!(UI.my && UI.my.accepted);
  const curDone = !!(UI.my && UI.my.done);
  if (UI.lastSeason !== -1 && UI.lastSeason !== UI.seasonIdx) {
    UI.lastAccepted = curAccepted;
    UI.lastDone = curDone;
    UI.flashKind = '';
    UI.flashAt = -Infinity;
  } else {
    if (curDone && !UI.lastDone) {
      UI.flashKind = 'done';
      UI.flashAt = now;
    } else if (curAccepted && !UI.lastAccepted) {
      UI.flashKind = 'accept';
      UI.flashAt = now;
    }
    UI.lastAccepted = curAccepted;
    UI.lastDone = curDone;
  }
  UI.lastSeason = UI.seasonIdx;
  UI.syncStateRef = state;
  UI.syncSnapRef = state.snap;
  UI.syncIdRef = state.id;
  UI.syncFRef = state.f;
}

export function onSnapshot(state, f) {
  try {
    if (!state || typeof state !== 'object') return;
    applyFragment(state, f);
  } catch (e) {
    return;
  }
}

export function maybeSync(state) {
  if (!state || typeof state !== 'object') return;
  if (state !== UI.syncStateRef || state.snap !== UI.syncSnapRef || state.id !== UI.syncIdRef || state.f !== UI.syncFRef) {
    applyFragment(state, state.f);
  }
}
