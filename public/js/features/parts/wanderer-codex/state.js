import { WANDERERS } from '/shared/trainers.js';
import { COLORS, typeColor } from '../../../tokens.js';

export { COLORS };

export const ID = 'wanderer-codex';
export const ROSTER_SIZE = 12;
export const LABEL_RANGE = 900;
export const SPAR_RANGE = 240;
export const PACE_PX = 32;
const FALLBACK = Object.freeze({ n: 'Wanderer', title: 'Traveller', type: 'normal' });
export const HUD = Object.freeze({ x: 12, bottom: 124, w: 220, h: 22, gap: 4 });
export const PIP = Object.freeze({ w: 14, h: 6, gap: 3 });

export const UI = {
  t: -1,
  id: null,
  seen: 0,
  bested: 0,
  html: '',
  el: null,
  sparAt: -1e9,
  lastSpar: null,
};

export function safeColor(type) {
  try {
    const color = typeColor(type);
    return typeof color === 'string' ? color : '';
  } catch {
    return '';
  }
}

export function toMask(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n >>> 0 : 0;
}

export function resetUI() {
  UI.t = -1;
  UI.id = null;
  UI.seen = 0;
  UI.bested = 0;
  UI.html = '';
  UI.el = null;
  UI.sparAt = -1e9;
  UI.lastSpar = null;
}

export function syncUI(state) {
  const id = state?.id ?? null;
  const rawT = state?.snap?.t;
  const t = Number.isFinite(rawT) ? rawT : null;
  const worldReset = t !== null && t < UI.t;
  if (worldReset || id !== UI.id) resetUI();
  if (t !== null) UI.t = t;
  UI.id = id;
}

export function countBits(mask) {
  const n = toMask(mask);
  let total = 0;
  for (let i = 0; i < ROSTER_SIZE; i++) {
    total += (n >>> i) & 1;
  }
  return total;
}

export function wandererAt(idx) {
  if (Array.isArray(WANDERERS) && Number.isInteger(idx) && idx >= 0 && idx < WANDERERS.length) {
    return WANDERERS[idx] || FALLBACK;
  }
  return FALLBACK;
}

export function isWandererRow(row) {
  return !!row && row.w !== 1 && row.bt !== 1 && Array.isArray(row.np) && row.np[0] === 3;
}

export function rowsOf(state) {
  const players = state?.snap?.p;
  if (!Array.isArray(players)) return [];
  return players.filter(isWandererRow);
}

export function ownRow(state) {
  const players = state?.snap?.p;
  if (!Array.isArray(players) || state?.id == null) return null;
  return players.find(r => r && r.id === state.id) || null;
}

export function nearest(state) {
  const own = ownRow(state);
  if (!own) return null;
  const ox = Number(own.x);
  const oy = Number(own.y);
  if (!Number.isFinite(ox) || !Number.isFinite(oy)) return null;
  let bestRow = null;
  let bestDist = Infinity;
  for (const row of rowsOf(state)) {
    if (row.d === 1 || row.np[3] === 1) continue;
    const x = Number(row.x);
    const y = Number(row.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const dist = Math.hypot(x - ox, y - oy);
    if (!Number.isFinite(dist) || dist >= bestDist) continue;
    bestDist = dist;
    bestRow = row;
  }
  return bestRow ? { row: bestRow, dist: bestDist } : null;
}

export function onSnapshot(state, f) {
  try {
    syncUI(state);
    const frag = (f || state?.f)?.[ID];
    const rows = Array.isArray(frag?.d) ? frag.d : [];
    let row = null;
    if (state?.id != null) {
      for (const entry of rows) {
        if (Array.isArray(entry) && entry[0] === state.id) {
          row = entry;
          break;
        }
      }
    }
    UI.seen = row ? toMask(row[1]) : 0;
    UI.bested = row ? toMask(row[2]) : 0;
  } catch {
    UI.seen = 0;
    UI.bested = 0;
  }
}
