// Boss Bounty client feature (client half of shared feature `boss-bounty`).
// Reads snapshots only: shows the bounty reward table, the local trainer's
// bounty count and last tier, and flashes a HUD strip when a bounty lands.
import { COLORS } from '../tokens.js';

export const ID = 'boss-bounty';
const EL_ID = 'feat-boss-bounty';
const TITLE = 'Boss Bounty';
const STRIP_W = 178;
const STRIP_H = 24;
const STRIP_Y = 8;
const FLASH_MS = 2500;
const FADE_MS = 500;

export const TIERS = Object.freeze([
  { max: 29, label: 'Lv 1-29', exp: '2x EXP + 2 EXP orbs' },
  { max: 59, label: 'Lv 30-59', exp: '3x EXP + candy + EXP orb' },
  { max: 100, label: 'Lv 60-100', exp: '4x EXP + candy + 2 EXP orbs' },
]);

const STR = Object.freeze({
  spectating: 'Boss bounty: spectating',
  none: 'No boss bounty yet - defeat a legendary boss.',
  fallbackName: 'Trainer',
});

export const UI = {
  t: -1,
  id: null,
  n: 0,
  p: {},
  my: null,
  prevCount: null,
  flashAt: -1e9,
  flashTier: -1,
  dom: null,
  statusEl: null,
  tableEl: null,
  lastSig: '',
  lastState: null,
};

function finite(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function isRecord(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function hasOwn(obj, key) {
  return !!obj && Object.prototype.hasOwnProperty.call(obj, key);
}

function clampInt(v, lo, hi, fallback) {
  if (!finite(v)) return fallback;
  const n = Math.trunc(v);
  if (n < lo) return lo;
  if (n > hi) return hi;
  return n;
}

function normId(v) {
  return v == null ? null : v;
}

function snapOf(state) {
  return state && isRecord(state.snap) ? state.snap : null;
}

function nowOf(state) {
  return state && finite(state.now) ? state.now : 0;
}

function resetLocal() {
  UI.p = {};
  UI.my = null;
  UI.prevCount = null;
  UI.n = 0;
  UI.flashAt = -1e9;
  UI.flashTier = -1;
  UI.lastSig = '';
}

function syncScope(state) {
  const id = state ? normId(state.id) : null;
  const snap = snapOf(state);
  const t = snap && finite(snap.t) ? snap.t : null;
  const idChanged = id !== UI.id;
  const rewound = t != null && t < UI.t;
  if (idChanged || rewound) resetLocal();
  UI.id = id;
  if (t != null) UI.t = t;
  else if (idChanged) UI.t = -1;
}

export function parseFragment(state) {
  const frag = state && isRecord(state.f) ? state.f[ID] : null;
  const rec = isRecord(frag) ? frag : null;
  UI.n = rec && finite(rec.n) ? Math.max(0, rec.n | 0) : 0;

  const p = {};
  const rows = rec && isRecord(rec.p) ? rec.p : null;
  if (rows) {
    const keys = Object.keys(rows);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      const r = rows[k];
      if (!Array.isArray(r)) {
        p[k] = { count: 0, tier: -1, at: 0 };
        continue;
      }
      p[k] = {
        count: clampInt(r[0], 0, 9999, 0),
        tier: clampInt(r[1], -1, 2, -1),
        at: finite(r[2]) ? r[2] : 0,
      };
    }
  }
  UI.p = p;

  const id = state ? normId(state.id) : null;
  UI.my = id != null && hasOwn(p, id) ? p[id] : null;

  const now = nowOf(state);
  if (UI.my && UI.prevCount !== null && UI.my.count > UI.prevCount) {
    UI.flashAt = now;
    UI.flashTier = UI.my.tier;
  }
  UI.prevCount = UI.my ? UI.my.count : null;
  return UI.my;
}

export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') {
    UI.lastState = null;
    return;
  }
  syncScope(state);
  parseFragment(state);
  UI.lastState = state;
}

export function rowName(state, id) {
  if (state == null || id == null) return STR.fallbackName;
  const snap = snapOf(state);
  const list = snap && Array.isArray(snap.p) ? snap.p : null;
  if (!list) return STR.fallbackName;
  for (let i = 0; i < list.length; i++) {
    const row = list[i];
    if (!row || row.id !== id) continue;
    const n = row.n;
    return n ? String(n) : STR.fallbackName;
  }
  return STR.fallbackName;
}

function hasNameRow(state, id) {
  if (state == null || id == null) return false;
  const snap = snapOf(state);
  const list = snap && Array.isArray(snap.p) ? snap.p : null;
  if (!list) return false;
  for (let i = 0; i < list.length; i++) {
    const row = list[i];
    if (row && row.id === id && row.n) return true;
  }
  return false;
}

function reducedMotion() {
  try {
    if (typeof document === 'undefined' || !document) return false;
    const root = document.documentElement;
    return !!(root && root.dataset && root.dataset.motion === 'reduce');
  } catch (e) {
    return false;
  }
}

function fadeAlpha(age, reduce) {
  if (reduce) return 1;
  const solid = FLASH_MS - FADE_MS;
  if (age <= solid) return 1;
  const a = 1 - (age - solid) / FADE_MS;
  if (a <= 0) return 0;
  if (a >= 1) return 1;
  return a;
}

function drawDiamond(ctx, cx, cy, r) {
  if (typeof ctx.beginPath !== 'function') return;
  ctx.fillStyle = COLORS.gold;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r, cy);
  ctx.closePath();
  if (typeof ctx.fill === 'function') ctx.fill();
  else if (typeof ctx.fillRect === 'function') ctx.fillRect(cx - 2, cy - 2, 4, 4);
}

function drawStrip(ctx, W, my) {
  const x = Math.round((W - STRIP_W) / 2);
  const y = STRIP_Y;
  if (typeof ctx.fillRect === 'function') {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, STRIP_W, STRIP_H);
  }
  if (typeof ctx.strokeRect === 'function') {
    ctx.strokeStyle = COLORS.gold;
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, STRIP_W - 2, STRIP_H - 2);
  }
  drawDiamond(ctx, x + 14, y + STRIP_H / 2, 5);
  if (typeof ctx.fillText === 'function') {
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.gold;
    const tier = my.tier + 1;
    const text = `BOSS BOUNTY x${my.count} - T${tier}`;
    ctx.fillText(text, x + (STRIP_W + 14) / 2, y + STRIP_H / 2 + 0.5);
  }
}

export function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me) return;
  const W = state.W || (ctx.canvas && ctx.canvas.width) || 0;
  const H = state.H || (ctx.canvas && ctx.canvas.height) || 0;
  if (W < 260 || H < 160) return;
  if (UI.id !== normId(state.id) || !UI.my) return;
  const age = nowOf(state) - UI.flashAt;
  if (!(age >= 0) || age >= FLASH_MS) return;
  const reduce = reducedMotion();
  const alpha = fadeAlpha(age, reduce);
  if (alpha <= 0) return;

  const canSave = typeof ctx.save === 'function' && typeof ctx.restore === 'function';
  if (canSave) ctx.save();
  try {
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = 'source-over';
    drawStrip(ctx, W, UI.my);
  } finally {
    if (canSave) ctx.restore();
    else {
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.textAlign = 'start';
    }
  }
}

function mk(doc, tag, text) {
  const el = doc.createElement(tag);
  if (text != null) el.textContent = text;
  return el;
}

function styleText(el, color, extra) {
  if (!el || !el.style) return;
  el.style.color = color;
  if (extra === 'head') {
    el.style.fontWeight = 'bold';
    el.style.marginBottom = '2px';
  } else if (extra === 'name') {
    el.style.marginBottom = '2px';
  } else if (extra === 'row') {
    el.style.lineHeight = '1.35';
  } else if (extra === 'status') {
    el.style.marginTop = '3px';
    el.style.paddingTop = '3px';
    el.style.borderTop = '1px solid ' + COLORS.sunken;
  }
}

function ensureDom() {
  if (UI.dom) return UI.dom;
  if (typeof document === 'undefined' || !document) return null;
  const doc = document;
  if (typeof doc.createElement !== 'function') return null;
  const parent =
    (typeof doc.getElementById === 'function' ? doc.getElementById('hud') : null) || doc.body;
  if (!parent || typeof parent.appendChild !== 'function') return null;
  if (typeof doc.getElementById === 'function' && doc.getElementById(EL_ID)) return null;

  const root = mk(doc, 'div');
  root.id = EL_ID;
  if (typeof root.setAttribute === 'function') root.setAttribute('aria-live', 'polite');
  if (root.style) {
    root.style.boxSizing = 'border-box';
    root.style.color = COLORS.ink;
    root.style.background = COLORS.paper;
    root.style.border = '2px solid ' + COLORS.trim;
    root.style.padding = '6px 8px';
    root.style.borderRadius = '6px';
    root.style.font = '12px sans-serif';
    root.style.maxWidth = '320px';
  }

  const head = mk(doc, 'div', TITLE);
  styleText(head, COLORS.ink, 'head');

  const nameEl = mk(doc, 'div', '');
  styleText(nameEl, COLORS.muted, 'name');
  if (nameEl.style) nameEl.style.display = 'none';

  const tableEl = mk(doc, 'div');
  if (tableEl.style) tableEl.style.color = COLORS.ink;
  for (let i = 0; i < TIERS.length; i++) {
    const tier = TIERS[i];
    const line = mk(doc, 'div', `${tier.label}: ${tier.exp}`);
    styleText(line, COLORS.ink, 'row');
    tableEl.appendChild(line);
  }

  const statusEl = mk(doc, 'div', STR.spectating);
  styleText(statusEl, COLORS.muted, 'status');

  root.appendChild(head);
  root.appendChild(nameEl);
  root.appendChild(tableEl);
  root.appendChild(statusEl);
  parent.appendChild(root);

  const dom = { root, nameEl, tableEl, statusEl };
  UI.dom = dom;
  UI.statusEl = statusEl;
  UI.tableEl = tableEl;
  return dom;
}

function statusLine(state, hasMe) {
  if (!hasMe) return STR.spectating;
  const id = state ? normId(state.id) : null;
  const my = UI.my && id != null && UI.id === id ? UI.my : null;
  if (!my) return STR.none;
  const tier = my.tier < 0 ? 'none' : 'tier ' + (my.tier + 1);
  return `Bounty x${my.count} - last ${tier} - world total ${UI.n}`;
}

function nameLine(state, hasMe) {
  if (!hasMe || !UI.my || !state) return '';
  const id = normId(state.id);
  if (id == null || UI.id !== id) return '';
  if (!hasNameRow(state, id)) return '';
  return 'Trainer: ' + rowName(state, id);
}

export function panel(state) {
  const dom = ensureDom();
  if (!dom) return;
  const st = state && typeof state === 'object' ? state : null;
  const hasMe = !!(st && st.me);

  const status = statusLine(st, hasMe);
  if (dom.statusEl && dom.statusEl.textContent !== status) dom.statusEl.textContent = status;

  const who = nameLine(st, hasMe);
  if (dom.nameEl) {
    if (dom.nameEl.textContent !== who) dom.nameEl.textContent = who;
    if (dom.nameEl.style) dom.nameEl.style.display = who ? 'block' : 'none';
  }
  UI.lastState = st;
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
