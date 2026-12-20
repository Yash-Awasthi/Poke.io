// Client combat tape panel: lists recent combat frames newest-first with local
// kind filters and a pause toggle. Reads its snapshot fragment only and never sends.

import { COLORS } from '../tokens.js';

const FRAG = 'combat-tape';
const MAX_ROWS = 16;
const MAX_NAME = 12;
const MAX_LBL = 12;
const LABELS = ['DMG', 'KO', 'HEAL', 'STATUS', 'DUELS', 'DUELEND', 'LVL', 'BREAK', 'CATCH', 'TRADE', 'BOND', 'SPAWN', 'SITE'];

let filter = -1;
let paused = false;
let rowsCache = [];
let lastId = null;
let lastSig = '';
let lastState = null;
let root = null;

function docOf() {
  return typeof document !== 'undefined' && document && typeof document.createElement === 'function' ? document : null;
}

function parseRows(frag) {
  const src = frag && typeof frag === 'object' && Array.isArray(frag.t) ? frag.t : null;
  if (!src || src.length === 0) return [];
  const out = [];
  for (let i = Math.max(0, src.length - MAX_ROWS); i < src.length; i++) {
    const r = src[i];
    if (!Array.isArray(r) || r.length < 8) continue;
    let ok = true;
    for (let j = 0; j < 8; j++) if (typeof r[j] !== 'number' || !Number.isFinite(r[j])) ok = false;
    if (!ok) continue;
    const kind = Math.round(r[2]);
    if (kind < 0 || kind >= LABELS.length) continue;
    const row = [];
    for (let j = 0; j < 8; j++) row.push(Math.round(r[j]));
    row[2] = kind;
    if (typeof r[8] === 'string' && r[8]) row.push(r[8].slice(0, MAX_LBL));
    out.push(row);
  }
  return out;
}

function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  const sid = state.id != null ? String(state.id) : '';
  if (sid !== lastId) {
    lastId = sid;
    filter = -1;
    paused = false;
    rowsCache = [];
    lastSig = '';
  }
  if (state.menu === true || state.replay === true || paused) return;
  rowsCache = parseRows(f && typeof f === 'object' ? f[FRAG] : null);
}

function nameOf(state, id) {
  const n = Math.round(Number(id));
  if (!Number.isFinite(n) || n === 0) return '-';
  const list = state && state.snap && Array.isArray(state.snap.p) ? state.snap.p : null;
  if (list) {
    for (const row of list) {
      if (!row || typeof row !== 'object') continue;
      const rid = row.id != null ? row.id : row.i;
      if (rid === n || Number(rid) === n) {
        const nm = typeof row.n === 'string' ? row.n.trim() : typeof row.name === 'string' ? row.name.trim() : '';
        if (nm) return nm.slice(0, MAX_NAME);
      }
    }
  }
  return '#' + n;
}

function valueText(r) {
  const k = r[2];
  const v = r[5];
  const e = r[6];
  let s = '';
  if (k === 0) s = '-' + v + (e ? ' x' + e : '') + (r[7] ? ' crit' : '');
  else if (k === 1) s = v === 2 ? 'boss' : v === 1 ? 'wild' : 'ko';
  else if (k === 2) s = '+' + v;
  else if (k === 3) s = 'st' + e;
  else if (k === 10) s = '+' + v;
  else if (v) s = String(v);
  if (k !== 0 && k !== 1 && k !== 3 && e) s += (s ? ' ' : '') + 'e' + e;
  if (k !== 0 && r[7]) s += (s ? ' ' : '') + '*';
  return s;
}

function colorFor(k) {
  if (k === 0 || k === 1 || k === 7) return COLORS.red;
  if (k === 2 || k === 6) return COLORS.greenInk;
  if (k === 3 || k === 8) return COLORS.amberInk;
  if (k === 4 || k === 5) return COLORS.purpleDeep;
  if (k === 9) return COLORS.blue;
  return COLORS.ink;
}

function signature(state) {
  let s = filter + '|' + (paused ? 1 : 0) + '|' + (state.id != null ? state.id : '') + '|';
  for (const r of rowsCache) s += r.join(',') + ':' + nameOf(state, r[3]) + '>' + nameOf(state, r[4]) + ';';
  return s;
}

function detach() {
  if (root && root.parentNode && typeof root.parentNode.removeChild === 'function') {
    try {
      root.parentNode.removeChild(root);
    } catch {}
  }
  lastSig = '';
}

function styleRoot(el) {
  if (el && el.style) {
    Object.assign(el.style, {
      background: COLORS.paper,
      color: COLORS.ink,
      border: '2px solid ' + COLORS.ink,
      padding: '4px',
      fontFamily: "'Press Start 2P', 'Courier New', monospace",
      fontSize: '8px',
      lineHeight: '1.5',
      maxWidth: '220px',
    });
  }
}

function add(parent, child) {
  if (parent && child && typeof parent.appendChild === 'function') parent.appendChild(child);
  return child;
}

function makeButton(doc, label, active, onClick) {
  const b = doc.createElement('button');
  b.type = 'button';
  b.textContent = label;
  if (b.style) {
    Object.assign(b.style, {
      background: active ? COLORS.gold : COLORS.surface,
      color: active ? COLORS.ink : COLORS.inkSoft,
      border: '1px solid ' + COLORS.ink,
      fontFamily: 'inherit',
      fontSize: '8px',
      padding: '1px 3px',
      marginRight: '2px',
      cursor: 'pointer',
    });
  }
  if (typeof b.addEventListener === 'function') {
    b.addEventListener('click', ev => {
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
      onClick();
    });
  }
  return b;
}

function ensureRoot(doc) {
  if (!root || typeof root.appendChild !== 'function') {
    root = doc.createElement('div');
    root.id = 'feat-' + FRAG;
    styleRoot(root);
  }
  const hud = typeof doc.getElementById === 'function' ? doc.getElementById('hud') : null;
  if (!hud || typeof hud.appendChild !== 'function') return null;
  if (root.parentNode !== hud) add(hud, root);
  return root;
}

function buildRow(doc, state, r) {
  const d = doc.createElement('div');
  const tick = (r[1] / 10).toFixed(1);
  let line = tick + ' ' + (LABELS[r[2]] || 'EVT') + ' ' + nameOf(state, r[3]);
  if (Math.round(Number(r[4])) !== 0) line += '>' + nameOf(state, r[4]);
  const vt = valueText(r);
  if (vt) line += ' ' + vt;
  if (typeof r[8] === 'string' && r[8]) line += ' [' + r[8].slice(0, MAX_LBL) + ']';
  d.textContent = line;
  if (d.style) d.style.color = colorFor(r[2]);
  return d;
}

function rebuild(doc, el, state) {
  el.textContent = '';
  const head = doc.createElement('div');
  head.textContent = 'Combat Tape';
  if (head.style) Object.assign(head.style, { color: COLORS.ink, marginBottom: '2px' });
  add(el, head);

  const bar = doc.createElement('div');
  if (bar.style) bar.style.marginBottom = '2px';
  const setFilter = k => {
    filter = k;
    if (lastState) panel(lastState);
  };
  add(
    bar,
    makeButton(doc, paused ? 'Resume' : 'Pause', paused, () => {
      paused = !paused;
      if (lastState) panel(lastState);
    }),
  );
  add(
    bar,
    makeButton(doc, 'All', filter < 0, () => setFilter(-1)),
  );
  const present = [];
  for (const r of rowsCache) if (!present.includes(r[2])) present.push(r[2]);
  present.sort((a, b) => a - b);
  for (const k of present)
    add(
      bar,
      makeButton(doc, LABELS[k] || 'EVT', filter === k, () => setFilter(k)),
    );
  add(el, bar);

  for (let i = rowsCache.length - 1; i >= 0; i--) {
    const r = rowsCache[i];
    if (filter < 0 || r[2] === filter) add(el, buildRow(doc, state, r));
  }
}

function panel(state) {
  lastState = state && typeof state === 'object' ? state : null;
  if (!state || typeof state !== 'object' || state.menu === true || state.replay === true || !state.me) {
    detach();
    return null;
  }
  const doc = docOf();
  if (!doc || rowsCache.length === 0) {
    detach();
    return null;
  }
  const sig = signature(state);
  if (root && root.parentNode && sig === lastSig) return root;
  const el = ensureRoot(doc);
  if (!el) return null;
  rebuild(doc, el, state);
  lastSig = sig;
  return el;
}

export default { id: FRAG, on: true, onSnapshot, panel };
