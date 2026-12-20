// Boss Momentum client feature: HUD stack pips with a draining window bar and a DOM panel.
// Reads the shared `boss-momentum` fragment only; never sends input or mutates state.
import { COLORS } from '../tokens.js';

export const ID = 'boss-momentum';
const EL_ID = 'feat-boss-momentum';
const TITLE = 'Boss Momentum';
const MAX_STACKS = 6;
const WINDOW = 4;
const BAR_W = 176;
const BAR_H = 24;
const BAR_X = 12;
const BAR_ABOVE = 176;
const PIP = 8;
const PIP_GAP = 2;
const PIP_X = 8;
const PIP_Y = 4;
const TEXT_X = 72;
const TRACK_Y = 16;
const TRACK_H = 4;
const FONT = '8px "Press Start 2P", "Courier New", monospace';

const TIER_COLORS = Object.freeze([COLORS.muted, COLORS.green, COLORS.gold, COLORS.red]);
const TIER_LINES = Object.freeze(['Tier 1 (2 stacks): +1 shield', 'Tier 2 (4 stacks): +10 calm', 'Tier 3 (6 stacks): +2 shield']);
const EMPTY_VIEW = Object.freeze({ has: false, n: 0, tier: 0, max: 0, left: 0 });

const UI = { view: EMPTY_VIEW, lastState: null, dom: null };

function isObj(v) {
  return !!v && typeof v === 'object';
}

function clampInt(v, lo, hi) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return lo;
  const n = Math.trunc(v);
  if (n < lo) return lo;
  if (n > hi) return hi;
  return n;
}

function tierColor(tier) {
  return TIER_COLORS[clampInt(tier, 0, 3)] || COLORS.muted;
}

function fragOf(state, f) {
  if (isObj(state) && isObj(state.f) && isObj(state.f[ID])) return state.f[ID];
  if (isObj(f)) {
    if (isObj(f[ID])) return f[ID];
    if (Array.isArray(f.p)) return f;
  }
  return null;
}

function rowFrom(frag, id) {
  if (!isObj(frag) || !Array.isArray(frag.p) || id == null) return null;
  for (let i = 0; i < frag.p.length; i++) {
    const row = frag.p[i];
    if (!Array.isArray(row) || row[0] !== id) continue;
    return {
      n: clampInt(row[1], 0, MAX_STACKS),
      tier: clampInt(row[2], 0, 3),
      max: clampInt(row[3], 0, MAX_STACKS),
      left: clampInt(row[4], 0, WINDOW),
    };
  }
  return null;
}

function viewOf(state, f) {
  if (!isObj(state) || !isObj(state.me)) return EMPTY_VIEW;
  const id = state.me.id;
  if (id == null) return EMPTY_VIEW;
  const row = rowFrom(fragOf(state, f), id);
  if (!row) return EMPTY_VIEW;
  return { has: true, n: row.n, tier: row.tier, max: row.max, left: row.left };
}

export function onSnapshot(state, f) {
  if (!isObj(state)) {
    UI.view = EMPTY_VIEW;
    UI.lastState = null;
    return;
  }
  UI.view = viewOf(state, f);
  UI.lastState = state;
}

function drawPip(ctx, x, y, filled, color) {
  if (filled) {
    ctx.fillStyle = color;
    if (typeof ctx.fillRect === 'function') ctx.fillRect(x, y, PIP, PIP);
    return;
  }
  if (typeof ctx.strokeRect === 'function') {
    ctx.lineWidth = 1;
    ctx.strokeStyle = COLORS.muted;
    ctx.strokeRect(x + 0.5, y + 0.5, PIP - 1, PIP - 1);
  }
}

export function drawHud(ctx, state) {
  if (!ctx || !isObj(state) || !isObj(state.me)) return;
  if (typeof ctx.fillRect !== 'function' || typeof ctx.strokeRect !== 'function') return;
  if (typeof ctx.fillText !== 'function') return;
  const view = viewOf(state, null);
  if (!view.has) return;
  const canvas = ctx.canvas;
  const W = Number.isFinite(state.W) ? state.W : canvas && Number.isFinite(canvas.width) ? canvas.width : 0;
  const H = Number.isFinite(state.H) ? state.H : canvas && Number.isFinite(canvas.height) ? canvas.height : 0;
  if (W < 260 || H < 200) return;
  const x = BAR_X;
  const y = Math.round(H - BAR_ABOVE);
  const color = tierColor(view.tier);
  const canSave = typeof ctx.save === 'function' && typeof ctx.restore === 'function';
  if (canSave) ctx.save();
  try {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, BAR_W, BAR_H);
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.trim;
    ctx.strokeRect(x + 1, y + 1, BAR_W - 2, BAR_H - 2);
    for (let i = 0; i < MAX_STACKS; i++) {
      drawPip(ctx, x + PIP_X + i * (PIP + PIP_GAP), y + PIP_Y, i < view.n, color);
    }
    ctx.font = FONT;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = COLORS.paper;
    ctx.fillText(`T${view.tier} ${view.n}/${MAX_STACKS} ${view.left}s`, x + TEXT_X, y + PIP_Y);
    const tx = x + PIP_X;
    const tw = BAR_W - PIP_X * 2;
    const ty = y + TRACK_Y;
    ctx.fillStyle = COLORS.track;
    ctx.fillRect(tx, ty, tw, TRACK_H);
    const ratio = view.left <= 0 ? 0 : view.left >= WINDOW ? 1 : view.left / WINDOW;
    if (ratio > 0) {
      ctx.fillStyle = color;
      ctx.fillRect(tx, ty, Math.round(tw * ratio), TRACK_H);
    }
  } finally {
    if (canSave) ctx.restore();
  }
}

function mk(doc, tag, cls, text) {
  const node = doc.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function ensureDom() {
  if (UI.dom && UI.dom.root && UI.dom.root.parentNode) return UI.dom;
  if (typeof document === 'undefined' || !document) return null;
  const doc = document;
  if (typeof doc.createElement !== 'function') return null;
  const host = (typeof doc.getElementById === 'function' && doc.getElementById('hud')) || doc.body;
  if (!host || typeof host.appendChild !== 'function') return null;
  const root = mk(doc, 'div');
  root.id = EL_ID;
  if (typeof root.setAttribute === 'function') root.setAttribute('aria-live', 'polite');
  if (root.style) {
    root.style.boxSizing = 'border-box';
    root.style.color = COLORS.ink;
    root.style.background = COLORS.paper;
    root.style.border = '2px solid ' + COLORS.trim;
    root.style.padding = '6px 8px';
    root.style.borderRadius = '4px';
    root.style.font = '12px sans-serif';
    root.style.maxWidth = '320px';
  }
  const head = mk(doc, 'div', 'bm-head', TITLE);
  if (head.style) {
    head.style.color = COLORS.ink;
    head.style.fontWeight = 'bold';
    head.style.marginBottom = '2px';
  }
  const statusEl = mk(doc, 'div', 'bm-status', 'No boss momentum.');
  if (statusEl.style) statusEl.style.color = COLORS.muted;
  root.appendChild(head);
  root.appendChild(statusEl);
  const tierEls = [];
  for (let i = 0; i < TIER_LINES.length; i++) {
    const line = mk(doc, 'div', 'bm-tier', TIER_LINES[i]);
    if (line.style) {
      line.style.color = COLORS.ink;
      line.style.lineHeight = '1.35';
    }
    root.appendChild(line);
    tierEls.push(line);
  }
  host.appendChild(root);
  UI.dom = { root, statusEl, tierEls, sig: '' };
  return UI.dom;
}

export function panel(state) {
  const dom = ensureDom();
  if (!dom) return;
  if (isObj(state)) {
    UI.view = viewOf(state, null);
    UI.lastState = state;
  }
  const view = UI.view;
  const sig = [view.has ? 1 : 0, view.n, view.tier, view.max, view.left].join('|');
  if (sig === dom.sig) return;
  dom.sig = sig;
  const hide = !view.has;
  if (dom.root.hidden !== hide) dom.root.hidden = hide;
  for (let i = 0; i < dom.tierEls.length; i++) {
    const active = view.has && view.tier === i + 1;
    const text = TIER_LINES[i] + (active ? ' (active)' : '');
    if (dom.tierEls[i].textContent !== text) dom.tierEls[i].textContent = text;
  }
  const status = view.has ? `Stacks: ${view.n}/${MAX_STACKS} - Tier ${view.tier} - Time left: ${view.left}s - Best: ${view.max}` : 'No boss momentum.';
  if (dom.statusEl.textContent !== status) dom.statusEl.textContent = status;
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
