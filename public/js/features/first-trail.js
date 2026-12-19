import { COLORS } from '../tokens.js';

const ID = 'first-trail';
const PANEL_ID = 'feat-first-trail';
const KINDS = Object.freeze(['ko', 'catch', 'site', 'relic', 'medal']);
const LABELS = Object.freeze(['First KO', 'First Catch', 'First Site', 'First Relic', 'First Medal']);
const FLASH_MS = 3500;
const BITS = 5;
const MAX_MASK = (1 << BITS) - 1;
const TITLE = 'First Trail — F5 toggle';
const RULE = 'Each kind of first pays +1 bond once and stamps a world-time entry; the first trainer in the world for each kind posts a feed line.';

const UI = {
  t: -1,
  id: null,
  tl: [],
  masks: new Map(),
  mine: 0,
  lastKey: '',
  flashAt: -1e9,
  flashText: '',
  active: false,
  open: true,
  html: '',
  el: null,
};

function snapTime(state) {
  if (!state || !state.snap || typeof state.snap !== 'object') return null;
  const t = state.snap.t;
  return Number.isFinite(t) ? t : null;
}

function resetUI(state) {
  const id = state && state.id != null ? state.id : null;
  const t = snapTime(state);
  UI.t = t == null ? -1 : t;
  UI.id = id;
  UI.tl = [];
  UI.masks = new Map();
  UI.mine = 0;
  UI.lastKey = '';
  UI.flashAt = -1e9;
  UI.flashText = '';
  UI.active = false;
  UI.html = '';
}

function ensureWorld(state) {
  const id = state && state.id != null ? state.id : null;
  const t = snapTime(state);
  let restart = id !== UI.id;
  if (!restart && t != null && UI.t > t) restart = true;
  if (restart) {
    resetUI(state);
    return true;
  }
  if (t != null) UI.t = t;
  UI.id = id;
  return false;
}

function readTimeline(src) {
  const rows = src && Array.isArray(src.t) ? src.t : null;
  const out = [];
  if (!rows) return out;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!Array.isArray(row) || row.length !== 3) continue;
    if (!Number.isInteger(row[0])) continue;
    if (!Number.isInteger(row[1]) || row[1] < 0 || row[1] >= KINDS.length) continue;
    if (!Number.isFinite(row[2]) || row[2] < 0) continue;
    out.push([row[0], row[1], Math.floor(row[2])]);
  }
  return out.length > 6 ? out.slice(out.length - 6) : out;
}

function readMasks(src) {
  const rows = src && Array.isArray(src.p) ? src.p : null;
  const out = [];
  if (!rows) return out;
  for (let i = 0; i < rows.length && out.length < 8; i++) {
    const row = rows[i];
    if (!Array.isArray(row) || row.length !== 2) continue;
    if (!Number.isInteger(row[0])) continue;
    if (!Number.isInteger(row[1]) || row[1] < 0 || row[1] > MAX_MASK) continue;
    out.push([row[0], row[1] & MAX_MASK]);
  }
  return out;
}

function timelineKey(tl) {
  if (!tl.length) return '';
  const parts = [];
  for (let i = 0; i < tl.length; i++) parts.push(tl[i].join(':'));
  return parts.join('|');
}

function fmtClock(sec) {
  const n = Number.isFinite(sec) ? Math.max(0, Math.floor(sec)) : 0;
  const m = Math.floor(n / 60);
  const s = n % 60;
  return m + ':' + String(s).padStart(2, '0');
}

function countBits(mask) {
  const v = mask | 0;
  let n = 0;
  for (let i = 0; i < BITS; i++) {
    if ((v & (1 << i)) !== 0) n++;
  }
  return n;
}

function nameOf(state, id) {
  const rows = state && state.snap && Array.isArray(state.snap.p) ? state.snap.p : null;
  if (rows) {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!row || row.id !== id) continue;
      const name = row.n != null ? String(row.n) : '';
      if (name !== '') return name;
      break;
    }
  }
  return 'Trainer ' + id;
}

function flashEntry(state, row) {
  const label = LABELS[row[1]] || 'First';
  const name = nameOf(state, row[0]);
  UI.flashText = 'FIRST: ' + label + ' — ' + name + ' · ' + fmtClock(row[2]);
  UI.flashAt = Number.isFinite(state.now) ? state.now : 0;
}

export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  ensureWorld(state);
  const bag = f && typeof f === 'object' ? f : !f && state.f && typeof state.f === 'object' ? state.f : null;
  const src = bag ? bag[ID] : null;
  UI.active = !!(src && typeof src === 'object');
  const tl = readTimeline(src);
  const pRows = readMasks(src);
  UI.masks = new Map(pRows.map(r => [r[0], r[1] & MAX_MASK]));
  UI.mine = state.id != null ? (UI.masks.get(state.id) | 0) : 0;
  const key = timelineKey(tl);
  if (UI.lastKey && key !== UI.lastKey && tl.length) {
    flashEntry(state, tl[tl.length - 1]);
  }
  UI.lastKey = key;
  UI.tl = tl;
}

function drawFirstsStrip(ctx, H) {
  const x = 10;
  const y = Math.max(10, H - 66);
  const w = 132;
  const h = 24;
  const cy = y + h / 2;
  ctx.save();
  ctx.fillStyle = COLORS.scrim;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = COLORS.trim;
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
  ctx.font = 'bold 11px sans-serif';
  ctx.fillStyle = COLORS.paper;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('FIRSTS ' + countBits(UI.mine) + '/5', x + 8, cy);
  for (let i = 0; i < BITS; i++) {
    const px = 84 + i * 9;
    const py = cy - 3;
    if (UI.mine & (1 << i)) {
      ctx.fillStyle = COLORS.gold;
      ctx.fillRect(px, py, 6, 6);
    } else {
      ctx.strokeStyle = COLORS.muted;
      ctx.lineWidth = 1;
      ctx.strokeRect(px, py, 6, 6);
    }
  }
  ctx.restore();
}

function drawFlashStrip(ctx, state, W) {
  const now = Number.isFinite(state.now) ? state.now : 0;
  if (!(now - UI.flashAt < FLASH_MS)) return;
  const w = Math.min(460, W - 24);
  if (!(w > 0)) return;
  const h = 26;
  const x = Math.round((W - w) / 2);
  const y = Math.max(10, 54);
  ctx.save();
  ctx.fillStyle = COLORS.scrim;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
  ctx.font = 'bold 12px sans-serif';
  ctx.fillStyle = COLORS.gold;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(UI.flashText, W / 2, y + h / 2, w - 20);
  ctx.restore();
}

export function drawHud(ctx, state) {
  if (!ctx || typeof ctx !== 'object' || !state || typeof state !== 'object') return;
  if (typeof ctx.save !== 'function' || typeof ctx.restore !== 'function') return;
  if (typeof ctx.fillRect !== 'function' || typeof ctx.strokeRect !== 'function' || typeof ctx.fillText !== 'function') return;
  if (state.id == null || !state.me || !UI.active) return;
  const canvas = ctx.canvas;
  const cw = canvas && Number.isFinite(canvas.width) ? canvas.width : 0;
  const ch = canvas && Number.isFinite(canvas.height) ? canvas.height : 0;
  const W = (Number.isFinite(state.W) && state.W) || cw || 0;
  const H = (Number.isFinite(state.H) && state.H) || ch || 0;
  if (W < 240) return;
  ctx.save();
  drawFirstsStrip(ctx, H);
  drawFlashStrip(ctx, state, W);
  ctx.restore();
}

export const keys = {
  F5(state) {
    if (!state || !state.me) return false;
    UI.open = !UI.open;
    return true;
  },
};

function applyPanelStyle(el) {
  const style = el.style || {};
  style.color = COLORS.ink;
  style.background = COLORS.paper;
  style.border = '2px solid ' + COLORS.trim;
  style.padding = '6px 8px';
  style.font = '12px sans-serif';
  style.borderRadius = '4px';
  style.maxWidth = '330px';
  style.whiteSpace = 'pre-line';
  if (!el.style) el.style = style;
}

function panelEl() {
  if (typeof document === 'undefined' || !document) return null;
  let el = UI.el;
  if (!el) {
    if (typeof document.getElementById === 'function') el = document.getElementById(PANEL_ID);
    if (!el && typeof document.createElement === 'function') {
      el = document.createElement('div');
      if (el) {
        el.id = PANEL_ID;
        if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
        else el.ariaLive = 'polite';
        const host = (typeof document.getElementById === 'function' && document.getElementById('hud')) || document.body;
        if (host && typeof host.appendChild === 'function') host.appendChild(el);
      }
    }
    UI.el = el || null;
  }
  if (el) applyPanelStyle(el);
  return el;
}

function checklistText() {
  const parts = [];
  for (let i = 0; i < BITS; i++) {
    const label = LABELS[i] || 'First';
    parts.push((UI.mine & (1 << i) ? '[x] ' : '[ ] ') + label);
  }
  return 'Your firsts: ' + countBits(UI.mine) + '/5 — ' + parts.join(' · ');
}

function timelineLines(state) {
  const lines = ['Timeline:'];
  if (!UI.tl.length) {
    lines.push('No firsts recorded yet.');
    return lines;
  }
  const n = Math.min(6, UI.tl.length);
  for (let i = 0; i < n; i++) {
    const row = UI.tl[UI.tl.length - 1 - i];
    if (!row) continue;
    const label = LABELS[row[1]] || 'First';
    const name = nameOf(state, row[0]);
    const you = row[0] === state.id ? ' (you)' : '';
    lines.push(fmtClock(row[2]) + ' · ' + label + ' — ' + name + you);
  }
  return lines;
}

export function panel(state) {
  const s = state && typeof state === 'object' ? state : {};
  if (state && typeof state === 'object') ensureWorld(s);
  const el = panelEl();
  if (!el) return;
  const style = el.style || {};
  if (!UI.open) {
    style.display = 'none';
    return;
  }
  style.display = 'block';
  const lines = [TITLE, RULE];
  if (!s.me) lines.push('First Trail: spectating');
  else lines.push(checklistText());
  const tail = timelineLines(s);
  for (let i = 0; i < tail.length; i++) lines.push(tail[i]);
  const text = lines.join('\n');
  if (text !== UI.html) {
    UI.html = text;
    el.textContent = text;
  }
}

export default { id: ID, on: true, onSnapshot, drawHud, keys, panel };
