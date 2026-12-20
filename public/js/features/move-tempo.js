import { COLORS } from '../tokens.js';

const ID = 'move-tempo';
const HEAT_MAX = 6; // shared SLOT_HEAT_MAX display cap
const HEAT_CAP = 3; // shared TEMPO.heatCap: warning tint at/above this total or slot heat
const TOKEN_MAX = 9;
const SWAP_MAX = 99;
const SLOT_COUNT = 4;
const PIP = 8;
const PIP_GAP = 3;
const X0 = 14;
const FONT = 'bold 12px sans-serif';
const ROOT_ID = 'feat-move-tempo';

const UI = { row: null, t: null, el: null, lastSig: '' };

function isObj(v) {
  return !!v && typeof v === 'object';
}

function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function parseToken(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? clamp(Math.trunc(v), 0, TOKEN_MAX) : 0;
  return v ? 1 : 0;
}

function parseRow(r) {
  if (!Array.isArray(r) || r.length < 3) return null;
  if (!isNum(r[0]) || !isNum(r[2])) return null;
  const heat = clamp(Math.round(r[0]), 0, HEAT_MAX);
  const token = parseToken(r[1]);
  const swaps = clamp(Math.trunc(r[2]), 0, SWAP_MAX);
  let slots = null;
  if (Array.isArray(r[3]) && r[3].length > 0) {
    slots = [];
    for (let i = 0; i < SLOT_COUNT; i++) {
      const v = r[3][i];
      slots.push(isNum(v) ? clamp(Math.round(v), 0, HEAT_MAX) : 0);
    }
    if (!slots.some(v => v > 0)) slots = null;
  }
  return { heat, token, swaps, slots };
}

function isActive(row) {
  return !!row && (row.heat > 0 || row.token > 0 || row.swaps > 0);
}

function clearRow() {
  UI.row = null;
  UI.lastSig = '';
}

export function onSnapshot(state, f) {
  const id = state == null ? null : state.id;
  const t = state == null || state.snap == null ? null : state.snap.t;
  if (isNum(t)) {
    if (isNum(UI.t) && t < UI.t) clearRow();
    UI.t = t;
  }
  if (id == null) {
    clearRow();
    return;
  }
  const frag = isObj(f) ? f['move-tempo'] : null;
  const map = isObj(frag) ? frag.p : null;
  const r = isObj(map) ? map[String(id)] : null;
  const row = parseRow(r);
  if (!isActive(row)) {
    clearRow();
    return;
  }
  UI.row = row;
}

function setFill(ctx, color) {
  try {
    ctx.fillStyle = color;
  } catch {}
}

function fillRect(ctx, x, y, w, h) {
  if (typeof ctx.fillRect !== 'function') return;
  try {
    ctx.fillRect(x, y, w, h);
  } catch {}
}

function fillText(ctx, text, x, y) {
  if (typeof ctx.fillText !== 'function') return;
  try {
    ctx.fillText(text, x, y);
  } catch {}
}

export function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me || !UI.row || state.replay === true || state.menu === true) return;
  const row = UI.row;
  const W = isNum(state.W) && state.W > 0 ? state.W : 480;
  const H = isNum(state.H) && state.H > 0 ? state.H : 270;
  const margin = 12;
  const left = Math.max(margin, Math.min(X0, W - margin));
  const y = Math.max(margin, Math.min(H - 64, H - margin - PIP));
  let x = left;
  const slots = row.slots;
  // Shared may omit per-slot heat; fall back to one pip per heat point (cap 6).
  const pips = slots ? SLOT_COUNT : row.heat;
  if (pips > 0) {
    const hot = slots ? false : row.heat >= HEAT_CAP;
    for (let i = 0; i < pips; i++) {
      if (slots && slots[i] <= 0) continue;
      const tint = hot || (slots && slots[i] >= HEAT_CAP) ? COLORS.amber : COLORS.info;
      setFill(ctx, tint);
      fillRect(ctx, x + i * (PIP + PIP_GAP), y, PIP, PIP);
    }
    x += pips * (PIP + PIP_GAP) + 6;
  }
  try {
    ctx.font = FONT;
  } catch {}
  if (row.token > 0) {
    setFill(ctx, COLORS.green);
    fillText(ctx, 'TOKEN', x, y + 9);
    x += 44;
  }
  if (row.swaps > 0) {
    setFill(ctx, COLORS.info);
    fillText(ctx, 'x' + row.swaps, x, y + 9);
  }
}

function clearChildren(el) {
  try {
    if (typeof el.replaceChildren === 'function') {
      el.replaceChildren();
      return;
    }
    if (typeof el.removeChild === 'function') {
      while (el.firstChild) el.removeChild(el.firstChild);
      if (Array.isArray(el.children)) {
        while (el.children.length) el.removeChild(el.children[0]);
      }
      return;
    }
    if ('textContent' in el) el.textContent = '';
  } catch {}
}

function detachRoot() {
  const el = UI.el;
  UI.el = null;
  UI.lastSig = '';
  if (!el) return;
  try {
    const parent = el.parentNode;
    if (parent && typeof parent.removeChild === 'function') parent.removeChild(el);
  } catch {}
}

function rowSig(row) {
  const slots = row.slots ? row.slots.join('.') : '-';
  return row.heat + '|' + row.token + '|' + row.swaps + '|' + slots;
}

export function panel(state) {
  try {
    if (!state) return null;
    const doc = typeof document !== 'undefined' ? document : null;
    if (!doc) return null;
    if (state.replay === true || state.menu === true || !isActive(UI.row)) {
      detachRoot();
      return null;
    }
    const hud = typeof doc.getElementById === 'function' ? doc.getElementById('hud') : null;
    if (!hud) return null;
    let el = UI.el;
    if (el && el.ownerDocument && el.ownerDocument !== doc) {
      detachRoot();
      el = null;
    }
    if (!el) {
      if (typeof doc.createElement !== 'function') return null;
      el = doc.createElement('div');
      if (!el) return null;
      el.id = ROOT_ID;
      try {
        el.className = 'feat-panel';
      } catch {}
      UI.el = el;
      UI.lastSig = '';
    }
    if (el.parentNode !== hud) {
      if (typeof hud.appendChild !== 'function') return null;
      hud.appendChild(el);
    }
    const row = UI.row;
    const sig = rowSig(row);
    if (UI.lastSig === sig) return el;
    UI.lastSig = sig;
    const texts = ['Heat ' + row.heat + '/' + HEAT_MAX, 'Shield token: ' + (row.token > 0 ? 'armed' : 'none'), 'Swaps ' + row.swaps];
    const nodes = [];
    for (const text of texts) {
      const node = typeof doc.createElement === 'function' ? doc.createElement('div') : null;
      if (!node) return null;
      try {
        node.className = 'feat-row';
      } catch {}
      try {
        node.textContent = text;
      } catch {}
      nodes.push(node);
    }
    clearChildren(el);
    for (const node of nodes) {
      if (typeof el.appendChild === 'function') el.appendChild(node);
    }
    return el;
  } catch {
    return null;
  }
}

const mod = { id: ID, on: true, onSnapshot, drawHud, panel };

export default mod;
