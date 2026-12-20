// Type fonts client (50-1b): world shrine markers, HUD attune prompt, Numpad6 offer key and status panel.

export const TITLE = 'Type Fonts';
export const RULE =
  'Walk within 120 px of a regional type font and press Numpad6 with a partner of that type to attune it (25 fonts, one per region). Each attuned font adds +1 bond and an EXP orb once.';
export const KEY_LABEL = 'Numpad6';
export const FONT_CAP = 6;
export const ROW_CAP = 4;
export const MARK_R = 10;
export const MINIMAP_MAX_X = 99999;

export const TYPE_MAX = 12;
export const REGION_MAX = 24;
export const DIST_MAX = 120;
export const DOT_R = 3;
export const RING_GAP = 4;
export const PULSE_MS = 320;
export const STRIP_W = 260;
export const STRIP_H = 22;
export const STRIP_BOTTOM = 104;
export const LABEL_GAP = 6;
export const LABEL_H = 11;
export const LABEL_PAD = 3;
export const FONT_9 = 'bold 9px sans-serif';
export const FONT_10 = '10px sans-serif';
export const FONT_10_BOLD = 'bold 10px sans-serif';
export const PANEL_ID = 'feat-type-font';

// Per-session cache: reset on a new world (snapshot time moves backwards) or a new local id.
export const UI = {
  t: -1,
  id: null,
  fonts: [],
  row: null,
  nearType: '',
  html: '',
  el: null,
};

export function resetUI() {
  UI.t = -1;
  UI.id = null;
  UI.fonts = [];
  UI.row = null;
  UI.nearType = '';
  UI.html = '';
  UI.el = null;
}

export function finite(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

export function intIn(v, lo, hi) {
  return Number.isInteger(v) && v >= lo && v <= hi;
}

export function parseFont(row) {
  if (!Array.isArray(row) || row.length < 4) return null;
  const r = row[0];
  if (!intIn(r, 0, REGION_MAX)) return null;
  if (typeof row[1] !== 'string') return null;
  const type = row[1].trim().slice(0, TYPE_MAX);
  if (!type) return null;
  const x = row[2];
  const y = row[3];
  if (!finite(x) || !finite(y)) return null;
  if (Math.abs(x) > MINIMAP_MAX_X || Math.abs(y) > MINIMAP_MAX_X) return null;
  return { r, type, x, y };
}

export function fontsFrom(f) {
  const frag = f && typeof f === 'object' ? f['type-font'] : null;
  const raw = frag && Array.isArray(frag.f) ? frag.f : null;
  if (!raw) return [];
  const out = [];
  for (let i = 0; i < raw.length && out.length < FONT_CAP; i++) {
    const font = parseFont(raw[i]);
    if (font) out.push(font);
  }
  return out;
}

export function parseRow(row, id) {
  if (!Array.isArray(row) || row.length < 5) return null;
  if (row[0] !== id) return null;
  const mask = finite(row[1]) ? row[1] >>> 0 : 0;
  const nearIdx = intIn(row[2], 0, REGION_MAX) ? row[2] : -1;
  let nearDist = 0;
  if (finite(row[3])) nearDist = Math.round(Math.min(DIST_MAX, Math.max(0, row[3])));
  const nearDone = row[4] ? 1 : 0;
  return { mask, nearIdx, nearDist, nearDone };
}

export function rowFrom(f, id) {
  if (id == null) return null;
  const frag = f && typeof f === 'object' ? f['type-font'] : null;
  const raw = frag && Array.isArray(frag.r) ? frag.r : null;
  if (!raw) return null;
  const cap = Math.min(raw.length, ROW_CAP);
  for (let i = 0; i < cap; i++) {
    const row = parseRow(raw[i], id);
    if (row) return row;
  }
  return null;
}

export function countBits(mask) {
  const m = mask >>> 0;
  let n = 0;
  for (let i = 0; i <= REGION_MAX; i++) {
    if ((m & (1 << i)) !== 0) n++;
  }
  return n;
}

export function nearTypeFor(row, fonts) {
  if (!row || row.nearIdx < 0) return '';
  let hit = null;
  for (let i = 0; i < fonts.length; i++) {
    if (fonts[i].r === row.nearIdx) {
      hit = fonts[i];
      break;
    }
  }
  return hit ? hit.type : '';
}

export function nowOf(state) {
  return state && finite(state.now) ? state.now : 0;
}

export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  const snapT = state.snap && finite(state.snap.t) ? state.snap.t : null;
  const id = state.id ?? null;
  if ((snapT != null && snapT < UI.t) || id !== UI.id) resetUI();
  if (snapT != null) UI.t = snapT;
  UI.id = id;
  const frag = f && typeof f === 'object' ? f : state.f;
  UI.fonts = fontsFrom(frag);
  UI.row = rowFrom(frag, id);
  UI.nearType = nearTypeFor(UI.row, UI.fonts);
}
