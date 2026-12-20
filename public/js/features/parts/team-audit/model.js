import { COLORS } from '../../../tokens.js';

export const ID = 'team-audit';
export const PANEL_ID = 'feat-team-audit';
export const TITLE = 'Team Audit';
export const RULE = 'Coverage counts attacking move types; weaknesses list types that hit your team for extra damage.';
export const EMPTY = 'No audit data yet.';
export const SPECTATING = 'Team Audit: spectating';
export const MAX_ROWS = 8;
export const MAX_CHIPS = 10;
export const CHIP_LEN = 12;
export const MAX_PARTY = 6;
export const HUD_X = 12;
export const HUD_Y_MAX = 190;
export const HUD_BOTTOM = 34;
export const HUD_W = 118;
export const HUD_H = 22;
export const HUD_MIN_W = 240;
export const HUD_FONT = 'bold 10px sans-serif';
export const GRADE_TINT = Object.freeze({
  S: 'gold',
  A: 'green',
  B: 'info',
  C: 'amber',
  D: 'muted',
});
export const GRADE_KEYS = Object.freeze(['S', 'A', 'B', 'C', 'D']);
export const TINT_KEYS = Object.freeze({
  gold: 'gold',
  green: 'green',
  info: 'info',
  amber: 'amber',
  muted: 'muted',
});
export const STYLE = Object.freeze({
  padding: '8px',
  fontFamily: 'sans-serif',
  fontSize: '12px',
  borderRadius: '4px',
  maxWidth: '300px',
  whiteSpace: 'pre-line',
});

export const UI = { t: -1, id: null, rows: new Map(), built: false, el: null, html: '' };
let current = null;

export function getCurrent() {
  return current;
}

export function setCurrent(state) {
  current = state;
}

export function resetUI() {
  UI.t = -1;
  UI.id = null;
  UI.rows = new Map();
  UI.html = '';
}

export function syncState(state) {
  const s = state && typeof state === 'object' ? state : {};
  const id = s.id === undefined ? null : s.id;
  const snapT = s.snap && typeof s.snap === 'object' ? s.snap.t : undefined;
  const t = Number.isFinite(snapT) ? snapT : 0;
  if (id !== UI.id || (UI.t >= 0 && t < UI.t)) {
    resetUI();
  }
  UI.id = id;
  UI.t = t;
}

export function tintOf(key) {
  const name = TINT_KEYS[key];
  return (name && COLORS[name]) || COLORS.paper;
}

export function isGrade(value) {
  return typeof value === 'string' && GRADE_KEYS.includes(value);
}

export function chipList(value) {
  if (!Array.isArray(value)) return null;
  const out = [];
  for (let i = 0; i < value.length && out.length < MAX_CHIPS; i++) {
    const item = value[i];
    if (typeof item !== 'string') continue;
    const text = item.trim().slice(0, CHIP_LEN);
    if (text) out.push(text);
  }
  return out;
}

export function normalizeEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  if (!Number.isFinite(entry.id)) return null;
  if (!isGrade(entry.g)) return null;
  if (!Array.isArray(entry.c) || !Array.isArray(entry.w)) return null;
  if (!Number.isFinite(entry.n) || entry.n < 0 || entry.n > 6) return null;
  const c = chipList(entry.c);
  const w = chipList(entry.w);
  if (!c || !w) return null;
  return { id: entry.id, g: entry.g, c, w, n: entry.n };
}

export function parseRows(src) {
  const rows = new Map();
  if (!src || typeof src !== 'object') return rows;
  const list = Array.isArray(src.a) ? src.a : [];
  const limit = Math.min(list.length, MAX_ROWS);
  for (let i = 0; i < limit; i++) {
    const entry = normalizeEntry(list[i]);
    if (!entry) continue;
    rows.set(entry.id, { g: entry.g, c: entry.c, w: entry.w, n: entry.n });
  }
  return rows;
}
