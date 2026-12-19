import { COLORS } from '../tokens.js';
import { ARENA, arenaSoftMul, ARENA_RULE } from '/shared/rules.js';

const TITLE = 'Arena Grammar — F9 dash, F10 trial';
const SPECTATING = 'Arena Grammar: spectating';
const IDLE = 'Arena Grammar: idle';
const IFRAME_TAG = 'I-FRAME';
const FLASH_MS = 500;
const PIP_RADIUS = 2.5;
const PIP_SPACING = 8;
const PIP_TOP = 14;
const RING_PENDING = 6;
const RING_FLASH = 10;
const STRIP_X = 8;
const STRIP_Y = 8;
const STRIP_H = 22;
const STRIP_GAP = 4;
const STRIP_PAD = 8;
const STRIP_FONT = 'bold 12px sans-serif';
const PANEL_FONT = '12px sans-serif';
let panelDoc = null;

const UI = {
  t: -1,
  id: null,
  p: {},
  my: null,
  flashAt: -1e9,
  lastPend: 0,
  lastChg: 3,
  open: true,
  html: '',
  el: null,
  lastKey: '',
};

function isRecord(value) {
  return value != null && typeof value === 'object';
}

function hasOwn(obj, key) {
  return obj != null && Object.prototype.hasOwnProperty.call(obj, key);
}

function finiteOr(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clampInt(value, lo, hi, fallback) {
  const n = finiteOr(value, fallback);
  const rounded = Math.round(n);
  if (rounded < lo) return lo;
  if (rounded > hi) return hi;
  return rounded;
}

function nowOf(state) {
  return finiteOr(state?.now, 0);
}

function rowsOf(state) {
  const rows = state?.snap?.p;
  if (!rows) return [];
  if (Array.isArray(rows)) return rows;
  if (!isRecord(rows)) return [];
  const out = [];
  for (const key of Object.keys(rows)) {
    if (hasOwn(rows, key)) out.push(rows[key]);
  }
  return out;
}

export function rowOf(state, id) {
  if (id == null) return null;
  const rows = rowsOf(state);
  for (const row of rows) {
    if (row && row.id === id) return row;
  }
  return null;
}

export function nameOf(state, id) {
  const row = rowOf(state, id);
  if (row && typeof row.n === 'string' && row.n.trim()) return row.n.trim();
  if (row && typeof row.n === 'number' && Number.isFinite(row.n)) return String(row.n);
  return id == null ? 'Trainer' : `Trainer ${id}`;
}

export function chgOf(pid) {
  const entry = hasOwn(UI.p, pid) ? UI.p[pid] : null;
  if (!Array.isArray(entry)) return ARENA.dashCharges;
  const n = finiteOr(entry[0], ARENA.dashCharges);
  if (n < 0) return 0;
  if (n > ARENA.dashCharges) return ARENA.dashCharges;
  return n;
}

function normEntry(raw) {
  if (!Array.isArray(raw) || raw.length < 5) return null;
  const chg = clampInt(raw[0], 0, ARENA.dashCharges, ARENA.dashCharges);
  const pend = clampInt(raw[1], 0, 1, 0);
  const trial = clampInt(raw[2], 0, 1, 0);
  const sudden = clampInt(raw[3], 0, 1, 0);
  const trialLeft = clampInt(raw[4], 0, ARENA.suddenDeath, 0);
  return [chg, pend, trial, sudden, trialLeft];
}

function resetCache(state) {
  UI.t = -1;
  UI.id = state && state.id != null ? state.id : null;
  UI.p = {};
  UI.my = null;
  UI.flashAt = -1e9;
  UI.lastPend = 0;
  UI.lastChg = 3;
  UI.open = true;
  UI.html = '';
  UI.lastKey = '';
}

function copyFragment(state, f) {
  const source = f != null ? f : state?.f;
  const frag = isRecord(source) ? source['arena-grammar'] : null;
  const rows = isRecord(frag) ? frag.p : null;
  const next = {};
  if (isRecord(rows)) {
    for (const key of Object.keys(rows)) {
      if (!hasOwn(rows, key)) continue;
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      const entry = normEntry(rows[key]);
      if (entry) next[key] = entry;
    }
  }
  UI.p = next;
}

export function onSnapshot(state, f) {
  const s = isRecord(state) ? state : {};
  const snap = isRecord(s.snap) ? s.snap : null;
  const snapT = snap && typeof snap.t === 'number' && Number.isFinite(snap.t) ? snap.t : null;
  const id = s.id == null ? null : s.id;
  if (id !== UI.id || (snapT != null && snapT < UI.t)) resetCache(s);
  UI.id = id;
  if (snapT != null) UI.t = snapT;
  copyFragment(s, f);
  if (s.id != null) {
    const key = String(s.id);
    UI.my = hasOwn(UI.p, key) ? UI.p[key] : null;
  } else {
    UI.my = null;
  }
  const now = nowOf(s);
  if (UI.my && UI.my[1] > UI.lastPend) UI.flashAt = now;
  UI.lastPend = UI.my ? UI.my[1] : 0;
  UI.lastChg = UI.my ? UI.my[0] : ARENA.dashCharges;
}

function measureText(ctx, text) {
  const str = String(text);
  if (typeof ctx.measureText === 'function') {
    let metrics = null;
    try {
      metrics = ctx.measureText(str);
    } catch (err) {
      metrics = null;
    }
    if (metrics && typeof metrics.width === 'number' && Number.isFinite(metrics.width)) {
      return metrics.width;
    }
  }
  return str.length * 7;
}

function drawCircle(ctx, x, y, radius) {
  if (typeof ctx.beginPath === 'function') ctx.beginPath();
  if (typeof ctx.arc === 'function') ctx.arc(x, y, radius, 0, Math.PI * 2);
}

function drawPip(ctx, x, y, filled) {
  drawCircle(ctx, x, y, PIP_RADIUS);
  if (filled) {
    ctx.fillStyle = COLORS.info;
    if (typeof ctx.fill === 'function') ctx.fill();
    return;
  }
  ctx.strokeStyle = COLORS.muted;
  ctx.lineWidth = 1.5;
  if (typeof ctx.stroke === 'function') ctx.stroke();
}

function drawPendingRing(ctx, x, y, radius, now) {
  const ring = radius + RING_PENDING + Math.sin(now / 90) * 2;
  drawCircle(ctx, x, y, ring);
  ctx.strokeStyle = COLORS.info;
  ctx.lineWidth = 2;
  if (typeof ctx.stroke === 'function') ctx.stroke();
}

function drawFlashRing(ctx, x, y, radius, now) {
  const age = now - UI.flashAt;
  if (!(age >= 0 && age < FLASH_MS)) return;
  const alpha = Math.max(0, 1 - age / FLASH_MS);
  const prevAlpha = typeof ctx.globalAlpha === 'number' ? ctx.globalAlpha : 1;
  ctx.globalAlpha = alpha;
  drawCircle(ctx, x, y, radius + RING_FLASH);
  ctx.strokeStyle = COLORS.paper;
  ctx.lineWidth = 2;
  if (typeof ctx.stroke === 'function') ctx.stroke();
  ctx.globalAlpha = prevAlpha;
}

export function drawWorld(ctx, cam, state) {
  if (!state || state.id == null || !state.snap?.p) return;
  if (!ctx) return;
  const canSave = typeof ctx.save === 'function' && typeof ctx.restore === 'function';
  if (canSave) ctx.save();
  try {
    const now = nowOf(state);
    const rows = rowsOf(state);
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      if (row.d) continue;
      if (row.w || row.bt) continue;
      const entry = hasOwn(UI.p, row.id) ? UI.p[row.id] : null;
      if (!entry) continue;
      const x = finiteOr(row.x, NaN);
      const y = finiteOr(row.y, NaN);
      const radius = finiteOr(row.r, NaN);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(radius)) continue;
      const have = chgOf(row.id);
      const baseX = x - PIP_SPACING;
      const baseY = y - radius - PIP_TOP;
      for (let i = 0; i < ARENA.dashCharges; i++) {
        drawPip(ctx, baseX + i * PIP_SPACING, baseY, i < have);
      }
      if (entry[1] === 1) drawPendingRing(ctx, x, y, radius, now);
      if (row.id === state.id) drawFlashRing(ctx, x, y, radius, now);
    }
  } finally {
    if (canSave) ctx.restore();
  }
}

function drawStrip(ctx, text, color, border, y) {
  const str = String(text);
  ctx.font = STRIP_FONT;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const width = Math.ceil(measureText(ctx, str)) + STRIP_PAD * 2;
  ctx.fillStyle = COLORS.scrim;
  if (typeof ctx.fillRect === 'function') ctx.fillRect(STRIP_X, y, width, STRIP_H);
  ctx.strokeStyle = border;
  ctx.lineWidth = 2;
  if (typeof ctx.strokeRect === 'function') ctx.strokeRect(STRIP_X, y, width, STRIP_H);
  ctx.fillStyle = color;
  if (typeof ctx.fillText === 'function') ctx.fillText(str, STRIP_X + STRIP_PAD, y + STRIP_H / 2 + 0.5);
  return y + STRIP_H + STRIP_GAP;
}

export function drawHud(ctx, state) {
  if (!state || state.id == null || !state.me) return;
  if (!ctx) return;
  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  if (W < 240) return;
  const canSave = typeof ctx.save === 'function' && typeof ctx.restore === 'function';
  if (canSave) ctx.save();
  try {
    const now = nowOf(state);
    let y = STRIP_Y;
    if (UI.my) {
      const dash = `ARENA ${UI.my[0]}/${ARENA.dashCharges} · F9 dash`;
      y = drawStrip(ctx, dash, COLORS.paper, COLORS.info, y);
      if (UI.my[2] === 1) {
        const trialValue = UI.my[3] ? 'SUDDEN DEATH' : UI.my[4] + 's';
        const trialText = `ARENA TRIAL ${trialValue}`;
        const trialColor = UI.my[3] ? COLORS.red : COLORS.gold;
        y = drawStrip(ctx, trialText, trialColor, trialColor, y);
      }
    }
    const age = now - UI.flashAt;
    if (age >= 0 && age < FLASH_MS) {
      drawStrip(ctx, IFRAME_TAG, COLORS.info, COLORS.info, y);
    }
  } finally {
    if (canSave) ctx.restore();
  }
}

function keyAllowed(state) {
  if (!state || typeof state.send !== 'function') return false;
  if (!state.me || state.me.dead) return false;
  if (state.me.bot || state.me.wild || state.me.npc) return false;
  if (state.id == null) return false;
  if (!isRecord(state.f)) return false;
  return !!state.f['arena-grammar'];
}

export const keys = {
  F9(state, ev) {
    if (!keyAllowed(state)) return false;
    state.send({ f: 'arena-grammar', op: 'dash' });
    return true;
  },
  F10(state, ev) {
    if (!keyAllowed(state)) return false;
    const on = UI.my && UI.my[2] === 1 ? 0 : 1;
    state.send({ f: 'arena-grammar', op: 'trial', on });
    return true;
  },
};

function applyPanelStyle(el) {
  if (!el || !el.style) return;
  el.style.color = COLORS.ink;
  el.style.background = COLORS.paper;
  el.style.border = `2px solid ${COLORS.trim}`;
  el.style.padding = '6px 8px';
  el.style.font = PANEL_FONT;
  el.style.borderRadius = '4px';
  el.style.maxWidth = '340px';
  el.style.whiteSpace = 'pre-line';
}

function panelText(state) {
  const lines = [TITLE, ARENA_RULE];
  if (UI.my) {
    const pending = UI.my[1] ? ' (dash pending)' : '';
    const trial = UI.my[2] ? (UI.my[3] ? 'SUDDEN DEATH' : UI.my[4] + 's left') : 'off';
    lines.push(`Charges ${UI.my[0]}/${ARENA.dashCharges}${pending} · Trial ${trial}`);
  }
  if (!state || !state.me) {
    lines.push(SPECTATING);
  } else if (!UI.my) {
    lines.push(IDLE);
  }
  const cmp = ARENA.compared || {};
  lines.push(`pokeio: swap ${cmp.pokeioSwapCd} s, dash ${cmp.pokeioDash} charge, stalemate ${cmp.pokeioStalemateStart} s`);
  const soft = ARENA.soft || {};
  lines.push(`Softened: immune ${soft.immune} · double resist ${soft.resist2} · super ${soft.super} · STAB ${soft.stab} · arenaSoftMul(2, 1) = ${arenaSoftMul(2, 1)}`);
  lines.push(`Tower structure: ${ARENA.towerStages} stages · AI tiers ${ARENA.tiers}`);
  return lines.join('\n');
}

function ensurePanel() {
  if (typeof document === 'undefined' || !document) return null;
  if (panelDoc !== document) {
    panelDoc = document;
    UI.el = null;
    UI.html = '';
    UI.lastKey = '';
  }
  let el = null;
  if (typeof document.getElementById === 'function') {
    el = document.getElementById('feat-arena-grammar');
  }
  if (!el && UI.el && (!UI.el.ownerDocument || UI.el.ownerDocument === document)) {
    el = UI.el;
  }
  if (!el) {
    if (typeof document.createElement !== 'function') return null;
    el = document.createElement('div');
    el.id = 'feat-arena-grammar';
    if (typeof el.setAttribute === 'function') {
      el.setAttribute('aria-live', 'polite');
    } else {
      el['aria-live'] = 'polite';
    }
    const host = (typeof document.getElementById === 'function' ? document.getElementById('hud') : null) || document.body;
    if (host && typeof host.appendChild === 'function') host.appendChild(el);
  }
  if (UI.el !== el) {
    applyPanelStyle(el);
    UI.el = el;
    UI.html = '';
    UI.lastKey = '';
  }
  return el;
}

export function panel(state) {
  if (typeof document === 'undefined' || !document) return;
  const el = ensurePanel();
  if (!el) return;
  const text = panelText(state);
  UI.open = true;
  if (text !== UI.lastKey) {
    UI.lastKey = text;
    UI.html = text;
    el.textContent = text;
  }
}

export default {
  id: 'arena-grammar',
  on: true,
  onSnapshot,
  drawWorld,
  drawHud,
  keys,
  panel,
};
