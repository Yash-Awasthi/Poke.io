// P2-A-2a hit-explain client: compact Why-This-Hit modifier stack drawn directly under
// the damage-preview chip. Reads only state.f['hit-explain'].p[String(state.id)].
import { COLORS } from '../tokens.js';

const FEATURE = 'hit-explain';
const MAX_ROWS = 6;
const MAX_LABEL = 12;
const PANEL_W = 210;
const TITLE_H = 14;
const ROW_H = 13;
const PAD = 5;

const UI = { state: null, row: null };

function isObj(v) {
  return !!v && typeof v === 'object';
}

function own(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function fmtNum(n) {
  const r = Math.round(n * 1e4) / 1e4;
  const a = Math.abs(r);
  if (a >= 100) return String(Math.round(r));
  if (a >= 1) return String(Math.round(r * 100) / 100);
  return String(Math.round(r * 1000) / 1000);
}

function fragmentOf(map) {
  if (!isObj(map)) return null;
  if (own(map, FEATURE)) return isObj(map[FEATURE]) ? map[FEATURE] : null;
  if (isObj(map.p)) return map;
  return null;
}

function parseOwn(map, id) {
  if (id == null) return null;
  const frag = fragmentOf(map);
  if (!frag || !isObj(frag.p)) return null;
  const key = String(id);
  if (!own(frag.p, key)) return null;
  const raw = frag.p[key];
  if (!Array.isArray(raw) || raw.length < 4) return null;
  const v = raw[0];
  const e = raw[1];
  const c = raw[2];
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  if (typeof e !== 'number' || !Number.isFinite(e)) return null;
  if (c !== 0 && c !== 1) return null;
  const list = raw[3];
  if (!Array.isArray(list) || list.length === 0) return null;
  const rows = [];
  for (let i = 0; i < list.length && rows.length < MAX_ROWS; i++) {
    const item = list[i];
    if (!Array.isArray(item) || item.length < 2) continue;
    const label = item[0];
    const val = item[1];
    if (typeof label !== 'string' || label.length === 0) continue;
    if (typeof val !== 'number' || !Number.isFinite(val)) continue;
    rows.push({ label: label.slice(0, MAX_LABEL), value: val });
  }
  if (rows.length === 0) return null;
  return { v, e, c, rows };
}

function readOwn(state, map) {
  if (!isObj(state) || state.id == null) return null;
  const src = isObj(map) ? map : state.f;
  return parseOwn(src, state.id);
}

/** Cache the parsed own row for the latest frame; never throws on null/empty state. */
export function onSnapshot(state, f) {
  if (!isObj(state)) {
    UI.state = null;
    UI.row = null;
    return null;
  }
  const row = readOwn(state, f);
  UI.state = state;
  UI.row = row;
  return row;
}

/** Draw the ordered modifier stack under the preview chip; at most 6 rows. */
export function drawHud(ctx, state) {
  if (!ctx || typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;
  if (!isObj(state) || state.id == null) return;
  let row = UI.state === state ? UI.row : readOwn(state);
  if (!row) {
    if (UI.state === state) row = readOwn(state);
    if (!row) return;
  }
  const W = state.W || (ctx.canvas && ctx.canvas.width) || 0;
  const H = state.H || (ctx.canvas && ctx.canvas.height) || 0;
  if (!(W >= 280) || !(H >= 160)) return;
  const n = Math.min(row.rows.length, MAX_ROWS);
  if (n === 0) return;
  const x = 12;
  const y = Math.min(H - 34, 118) + 28;
  const h = TITLE_H + n * ROW_H + PAD;
  let saved = false;
  try {
    if (typeof ctx.save === 'function') {
      ctx.save();
      saved = true;
    }
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, PANEL_W, h);
    if (typeof ctx.strokeRect === 'function') {
      ctx.strokeStyle = COLORS.trim;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, PANEL_W - 1, h - 1);
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = COLORS.onDark;
    ctx.font = 'bold 10px sans-serif';
    ctx.fillText(`HIT ${fmtNum(row.v)} x${fmtNum(row.e)}${row.c ? ' CRIT' : ''}`, x + PAD, y + 3);
    ctx.font = '10px sans-serif';
    for (let i = 0; i < n; i++) {
      const r = row.rows[i];
      ctx.fillStyle = r.value > 1 ? COLORS.green : r.value < 1 ? COLORS.amber : COLORS.paper;
      ctx.fillText(`${r.label} x${fmtNum(r.value)}`, x + PAD, y + TITLE_H + i * ROW_H + 1);
    }
  } catch {
    /* never throw from HUD drawing */
  } finally {
    if (saved && typeof ctx.restore === 'function') {
      try {
        ctx.restore();
      } catch {
        /* ignore restore failure */
      }
    }
  }
}

const panel = null;

export default { id: 'hit-explain', on: true, onSnapshot, drawHud, panel };
