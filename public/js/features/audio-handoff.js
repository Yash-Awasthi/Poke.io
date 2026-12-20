import { CSS_VARS } from '../tokens.js';

// Client bridge for feature cue handoff: forwards feature-cue fx events to the existing synth
// through state.audio.handoff (read-only) and shows the most recent cues in a dock panel.
const ROOT_ID = 'feat-audio-handoff';
const MAX_ROWS = 6;
const MAX_TY = 16;

const cache = { rows: [] };
let rootRef = null;
let lastSig = '';

function activeState(state) {
  return !!state && typeof state === 'object' && state.menu !== true && state.replay !== true && state.attract !== true;
}

function audioOf(state) {
  const a = state && typeof state === 'object' ? state.audio : null;
  return a && typeof a === 'object' ? a : null;
}

function readRows(a) {
  const rows = [];
  if (!a || typeof a.cueLog !== 'function') return rows;
  let raw;
  try {
    raw = a.cueLog();
  } catch {
    return rows;
  }
  if (!Array.isArray(raw)) return rows;
  for (const row of raw) {
    if (!row || typeof row !== 'object') continue;
    if (typeof row.cue !== 'string' || !row.cue) continue;
    const ty = typeof row.ty === 'string' ? row.ty.slice(0, MAX_TY) : '';
    const atMs = typeof row.atMs === 'number' && Number.isFinite(row.atMs) ? row.atMs : 0;
    rows.push({ cue: row.cue, ty, atMs });
  }
  return rows.slice(-MAX_ROWS);
}

function hintOf(a) {
  if (!a) return 'not started';
  if (a.on === false) return 'muted';
  if (!a.ctx) return 'not started';
  return '';
}

export function onSnapshot(state) {
  if (!activeState(state)) return;
  const a = audioOf(state);
  cache.rows = readRows(a);
}

export function onEvent(state, ev) {
  if (!ev || typeof ev !== 'object' || ev.k !== 'feature-cue') return false;
  if (!state || typeof state !== 'object' || state.inGame !== true) return false;
  if (state.replay === true || state.menu === true) return false;
  const a = audioOf(state);
  if (!a || typeof a.handoff !== 'function') return false;
  try {
    return a.handoff(ev) === true;
  } catch {
    return false;
  }
}

function el(doc, tag, text) {
  const node = doc.createElement(tag);
  if (text) node.textContent = text;
  return node;
}

function applyStyle(node) {
  if (!node || !node.style) return;
  node.style.color = CSS_VARS['--pk-ink'];
  node.style.background = CSS_VARS['--pk-surface'];
  node.style.border = `1px solid ${CSS_VARS['--pk-muted']}`;
}

function ensureRoot(doc) {
  let root = null;
  try {
    root = doc.getElementById(ROOT_ID);
  } catch {}
  if (root) return root;
  let hud = null;
  try {
    hud = doc.getElementById('hud');
  } catch {}
  if (!hud || typeof hud.appendChild !== 'function') return null;
  root = el(doc, 'div');
  root.id = ROOT_ID;
  rootRef = root;
  lastSig = '';
  applyStyle(root);
  hud.appendChild(root);
  return root;
}

export function panel(state) {
  if (!activeState(state)) return null;
  if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return null;
  const doc = document;
  const a = audioOf(state);
  const rows = cache.rows.length ? cache.rows : readRows(a);
  const hint = hintOf(a);
  const overlay = state.overlay === true || state.featOverlay === true;
  const sig = `${overlay ? '1' : '0'}|${hint}|` + rows.map(r => `${r.cue}|${r.ty}|${r.atMs}`).join(',');
  const root = ensureRoot(doc);
  if (!root) return null;
  if (overlay) {
    if (typeof root.setAttribute === 'function') root.setAttribute('data-feat-overlay', '1');
  } else if (typeof root.removeAttribute === 'function') root.removeAttribute('data-feat-overlay');
  if (rootRef === root && lastSig === sig) return root;
  rootRef = root;
  lastSig = sig;
  root.textContent = '';
  root.appendChild(el(doc, 'div', 'Audio Handoff'));
  for (const r of rows.slice(-MAX_ROWS)) root.appendChild(el(doc, 'div', r.ty ? `${r.cue} ${r.ty}` : r.cue));
  if (hint) root.appendChild(el(doc, 'div', hint));
  return root;
}

export default { id: 'audio-handoff', on: true, onSnapshot, onEvent, panel };
