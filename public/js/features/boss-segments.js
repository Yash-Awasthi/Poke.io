// Boss Segments HUD client feature (client half of shared feature `boss-segments`).
// Reads snapshot fragments only: draws a 4-segment boss bar top-center and a small overlay summary.
import { COLORS } from '../tokens.js';

export const ID = 'boss-segments';
const EL_ID = 'feat-boss-segments';
const SEGMENTS = 4;
const MAX_BOSSES = 3;
const NAME_MAX = 16;
const BAR_W = 224;
const CELL_GAP = 4;
const CELL_W = (BAR_W - CELL_GAP * (SEGMENTS - 1)) / SEGMENTS;
const CELL_H = 16;
const HEAD_H = 13;
const ROW_H = 38;
const TOP = 8;
const BAD_KEYS = { __proto__: true, constructor: true, prototype: true };

const cache = { id: null, bosses: [] };
let root = null;

function isObj(v) {
  return !!v && typeof v === 'object';
}

function finite(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function clampInt(v, lo, hi) {
  if (!finite(v)) return null;
  const n = Math.trunc(v);
  return n < lo ? lo : n > hi ? hi : n;
}

function trunc(text, max) {
  const s = typeof text === 'string' ? text : text == null ? '' : String(text);
  return s.length > max ? s.slice(0, max) : s;
}

function mapFrom(rootObj) {
  if (!isObj(rootObj)) return null;
  const frag = rootObj[ID];
  if (!isObj(frag) || !isObj(frag.b) || Array.isArray(frag.b)) return null;
  return frag.b;
}

function fragmentMap(state, f) {
  return (isObj(state) && mapFrom(state.f)) || (isObj(f) && mapFrom(f)) || null;
}

function parseRows(map) {
  const out = [];
  if (!isObj(map)) return out;
  const keys = Object.keys(map);
  for (let i = 0; i < keys.length && out.length < 6; i++) {
    const key = keys[i];
    if (BAD_KEYS[key]) continue;
    const r = map[key];
    if (!Array.isArray(r) || r.length < 3) continue;
    const seg = clampInt(r[0], 0, SEGMENTS);
    const pct = clampInt(r[1], 0, 100);
    const breaks = clampInt(r[2], 0, SEGMENTS);
    if (seg === null || pct === null || breaks === null) continue;
    const n = Number(key);
    out.push({ key, id: finite(n) ? n : key, seg, pct, breaks });
  }
  return out;
}

function stateId(state) {
  return isObj(state) && state.id != null ? state.id : null;
}

function currentBosses(state) {
  if (!isObj(state)) return [];
  const map = mapFrom(state.f);
  if (map) return parseRows(map);
  if (cache.id !== null && cache.id === stateId(state)) return cache.bosses;
  return [];
}

function snapRows(state) {
  const p = isObj(state) && isObj(state.snap) ? state.snap.p : null;
  return Array.isArray(p) ? p : null;
}

function rowPos(state, id) {
  const rows = snapRows(state);
  if (!rows) return null;
  const key = String(id);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.id == null || String(r.id) !== key || r.d === 1) continue;
    if (!finite(r.x) || !finite(r.y)) return null;
    return { x: r.x, y: r.y, name: typeof r.n === 'string' ? r.n : '' };
  }
  return null;
}

function mePos(state) {
  const meId = stateId(state) ?? (isObj(state.me) ? state.me.id : state.me);
  if (meId == null) return null;
  const pos = rowPos(state, meId);
  return pos ? { x: pos.x, y: pos.y } : null;
}

function pickBosses(state) {
  const all = currentBosses(state);
  if (!all.length) return [];
  const rows = snapRows(state);
  const live = [];
  for (let i = 0; i < all.length; i++) {
    const pos = rowPos(state, all[i].key);
    if (rows && !pos) continue;
    live.push({ boss: all[i], pos });
  }
  if (!live.length) return [];
  const me = mePos(state);
  if (me) {
    for (let i = 0; i < live.length; i++) {
      const p = live[i].pos;
      live[i].d = p ? (p.x - me.x) * (p.x - me.x) + (p.y - me.y) * (p.y - me.y) : Infinity;
    }
    live.sort((a, b) => a.d - b.d || a.boss.id - b.boss.id);
  }
  return live.length > MAX_BOSSES ? [live[0]] : live;
}

function viewport(ctx) {
  const canvas = ctx && ctx.canvas ? ctx.canvas : null;
  const bw = canvas && finite(canvas.width) ? canvas.width : 0;
  const bh = canvas && finite(canvas.height) ? canvas.height : 0;
  let sx = 1;
  let sy = 1;
  if (ctx && typeof ctx.getTransform === 'function') {
    try {
      const m = ctx.getTransform();
      if (m && finite(m.a) && m.a > 0) sx = m.a;
      if (m && finite(m.d) && m.d > 0) sy = m.d;
    } catch {
      sx = 1;
      sy = 1;
    }
  }
  return { w: bw / sx, h: bh / sy };
}

function drawBar(ctx, entry, left, top) {
  const b = entry.boss;
  const name = entry.pos && entry.pos.name ? entry.pos.name : `boss ${b.key}`;
  if (typeof ctx.fillText === 'function') {
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.gold;
    ctx.fillText(trunc(`${name} ${b.pct}%`, NAME_MAX + 5), left, top + HEAD_H / 2);
  }
  const barTop = top + HEAD_H;
  for (let i = 0; i < SEGMENTS; i++) {
    const x = left + i * (CELL_W + CELL_GAP);
    const on = i < b.seg;
    if (typeof ctx.fillRect === 'function') {
      ctx.fillStyle = on ? COLORS.red : COLORS.track;
      ctx.fillRect(x, barTop, CELL_W, CELL_H);
    }
    if (typeof ctx.strokeRect === 'function') {
      ctx.strokeStyle = COLORS.trim;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, barTop + 0.5, CELL_W - 1, CELL_H - 1);
    }
    if (typeof ctx.fillText === 'function') {
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = on ? COLORS.onDark : COLORS.stampMid;
      ctx.fillText(`SEG ${i + 1}`, x + CELL_W / 2, barTop + CELL_H / 2);
    }
  }
}

export function onSnapshot(state, f) {
  try {
    if (!isObj(state)) {
      cache.id = null;
      cache.bosses = [];
      return;
    }
    const map = fragmentMap(state, f);
    cache.id = stateId(state);
    cache.bosses = map ? parseRows(map) : [];
  } catch {
    cache.id = null;
    cache.bosses = [];
  }
}

export function drawHud(ctx, state) {
  if (!ctx || !isObj(state)) return;
  let live;
  try {
    live = pickBosses(state);
  } catch {
    return;
  }
  if (!live.length) return;
  const view = viewport(ctx);
  const left = Math.round((view.w - BAR_W) / 2);
  if (!(view.w > 0 && view.h > 0) || left < 0) return;
  const canSave = typeof ctx.save === 'function' && typeof ctx.restore === 'function';
  if (canSave) ctx.save();
  try {
    ctx.globalAlpha = 1;
    for (let i = 0; i < live.length; i++) drawBar(ctx, live[i], left, TOP + i * ROW_H);
  } catch {
    // drawing must never break the frame
  } finally {
    if (canSave) ctx.restore();
  }
}

function ensureRoot() {
  if (root && root.parentNode) return root;
  root = null;
  if (typeof document === 'undefined' || !document) return null;
  try {
    const hud = typeof document.getElementById === 'function' ? document.getElementById('hud') : null;
    if (!hud || typeof hud.appendChild !== 'function' || typeof document.createElement !== 'function') return null;
    if (typeof document.getElementById === 'function' && document.getElementById(EL_ID)) return null;
    const el = document.createElement('div');
    el.id = EL_ID;
    if (typeof el.setAttribute === 'function') el.setAttribute('data-feat-overlay', '1');
    if (el.style) {
      el.style.cssText = [
        'padding: 4px 8px',
        'border-radius: 4px',
        `border: 1px solid ${COLORS.trim}`,
        `background: ${COLORS.scrim}`,
        `color: ${COLORS.onDark}`,
        'font: 11px monospace',
        'max-width: 300px',
        'box-sizing: border-box',
      ].join(';');
    }
    hud.appendChild(el);
    root = el;
    return el;
  } catch {
    root = null;
    return null;
  }
}

export function panel(state) {
  try {
    const bosses = isObj(state) ? currentBosses(state) : [];
    if (!bosses.length) {
      if (root && typeof root.remove === 'function') root.remove();
      root = null;
      return null;
    }
    const el = ensureRoot();
    if (!el) return null;
    const parts = [];
    for (let i = 0; i < bosses.length && i < MAX_BOSSES; i++) {
      const b = bosses[i];
      const pos = rowPos(state, b.key);
      const name = pos && pos.name ? pos.name : `boss ${b.key}`;
      parts.push(`${trunc(name, NAME_MAX)} ${b.seg}/${SEGMENTS} ${b.pct}%`);
    }
    const text = trunc(parts.join(' | '), 120);
    if (el.textContent !== text) el.textContent = text;
    return el;
  } catch {
    return null;
  }
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
