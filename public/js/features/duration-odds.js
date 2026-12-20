// P3-CG-2b duration-odds client: compact Duration Odds memo panel docked under the HUD.
// Reads only the shared fragment row for the local player; no keys, sends, or client persistence.
import { COLORS } from '../tokens.js';

const ID = 'duration-odds';
const ROOT_ID = 'feat-duration-odds';
const MAX_ROWS = 4;
const MAX_SLOTS = 4;
const TITLE = 'Duration Odds';

const UI = { rows: [], t: null, el: null, lastSig: '' };

function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function clampInt(v, lo, hi) {
  const n = Math.round(v);
  return n < lo ? lo : n > hi ? hi : n;
}

/** Parse one packed memo row `[slot, hitPct, koPct, durTicks, rollCount]` with clamping. */
export function parseRow(raw, offset = 0) {
  if (!Array.isArray(raw) || raw.length < offset + 5) return null;
  const vals = [];
  for (let i = 0; i < 5; i++) {
    const v = raw[offset + i];
    if (!isNum(v)) return null;
    vals.push(v);
  }
  if (vals[0] === 0 && vals[1] === 0 && vals[2] === 0 && vals[3] === 0 && vals[4] === 0) return null;
  return [clampInt(vals[0], 0, MAX_SLOTS - 1), clampInt(vals[1], 0, 100), clampInt(vals[2], 0, 100), clampInt(vals[3], 1, 99), clampInt(vals[4], 0, 99)];
}

function parseRows(raw) {
  if (!Array.isArray(raw) || raw.length < 5) return [];
  const out = [];
  for (let off = 0; off + 5 <= raw.length && out.length < MAX_ROWS; off += 5) {
    const row = parseRow(raw, off);
    if (!row) {
      if (off === 0) return [];
      break;
    }
    out.push(row);
  }
  return out;
}

/** Read the local player's memo row from the shared snapshot fragment. */
export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') {
    UI.rows = [];
    UI.lastSig = '';
    return;
  }
  const snap = state.snap && typeof state.snap === 'object' ? state.snap : null;
  UI.t = snap && isNum(snap.t) ? snap.t : null;
  const frag = f && typeof f === 'object' ? f[ID] : null;
  const table = frag && typeof frag === 'object' && frag.p && typeof frag.p === 'object' ? frag.p : null;
  const raw = table && state.id != null ? table[String(state.id)] : null;
  const rows = parseRows(raw);
  if (rows.length === 0) {
    UI.rows = [];
    UI.lastSig = '';
    return;
  }
  UI.rows = rows;
}

function hidePanel() {
  if (UI.el) {
    try {
      UI.el.hidden = true;
    } catch {}
  }
  UI.lastSig = '';
}

function styleRoot(el) {
  if (!el.style) return;
  el.style.position = 'absolute';
  el.style.left = '12px';
  el.style.bottom = '104px';
  el.style.maxWidth = '300px';
  el.style.padding = '6px 8px';
  el.style.background = COLORS.paper;
  el.style.color = COLORS.ink;
  el.style.border = `2px solid ${COLORS.trim}`;
  el.style.borderRadius = '4px';
  el.style.font = '11px monospace';
  el.style.pointerEvents = 'none';
  el.style.zIndex = '4';
}

/** Render the memo panel as a direct child of #hud; returns null outside gameplay or without DOM. */
export function panel(state) {
  if (typeof document === 'undefined' || !document || !state || typeof state !== 'object') return null;
  const doc = document;
  if (typeof doc.getElementById !== 'function' || typeof doc.createElement !== 'function') return null;
  if (state.menu === true || state.replay === true || state.id == null || UI.rows.length === 0) {
    hidePanel();
    return null;
  }
  const hud = doc.getElementById('hud');
  if (!hud || typeof hud.appendChild !== 'function') return null;

  let el = UI.el;
  if (!el || typeof el !== 'object') {
    el = doc.getElementById(ROOT_ID);
    if (!el) el = doc.createElement('div');
    if (!el) return null;
    UI.el = el;
  }
  try {
    el.id = ROOT_ID;
  } catch {}
  try {
    if (el.className !== 'feat-duration-odds') el.className = 'feat-duration-odds';
  } catch {}
  if (el.parentNode !== hud) {
    try {
      hud.appendChild(el);
    } catch {}
  }
  if (typeof el.setAttribute === 'function') {
    try {
      const overlay = state.overlay !== false && state.overlay !== 0 && state.overlay !== '0';
      if (overlay) el.setAttribute('data-feat-overlay', '1');
      else if (typeof el.removeAttribute === 'function') el.removeAttribute('data-feat-overlay');
    } catch {}
  }

  const sig = UI.rows.map(r => r.join(',')).join(';');
  if (UI.lastSig === sig && el.parentNode === hud) {
    try {
      el.hidden = false;
    } catch {}
    return el;
  }
  styleRoot(el);
  try {
    el.hidden = false;
  } catch {}
  try {
    el.textContent = '';
  } catch {}
  UI.lastSig = sig;

  const add = (tag, text, cls) => {
    const node = doc.createElement(tag);
    if (!node) return null;
    if (cls) node.className = cls;
    node.textContent = text;
    if (typeof el.appendChild === 'function') el.appendChild(node);
    return node;
  };
  add('div', TITLE, 'duration-odds-title');
  const show = UI.rows.slice(0, MAX_ROWS);
  for (const r of show) {
    add('div', `Slot ${r[0] + 1}: hit ${r[1]}% KO ${r[2]}% ~${r[3]} ticks (rolls ${r[4]})`, 'duration-odds-row');
  }
  return el;
}

export default { id: ID, on: true, onSnapshot, panel };
