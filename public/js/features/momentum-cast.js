import { COLORS } from '../tokens.js';

const ID = 'momentum-cast';
const NAME_MAX = 24;
const RAMP_MAX = 3;
const MUL_MIN = 100;
const MUL_MAX = 120;
const TTL_MAX = 45;
const FONT = 'bold 12px sans-serif';

let cache = null;
let root = null;
let rootDoc = null;
let panelKey = '';

function isObj(v) {
  return !!v && typeof v === 'object';
}

function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function isInt(v) {
  return typeof v === 'number' && Number.isInteger(v);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function localId(state) {
  if (!isObj(state)) return null;
  if (state.id != null) return state.id;
  const me = state.me;
  if (isObj(me)) return me.id != null ? me.id : null;
  return me != null ? me : null;
}

function parseRow(r) {
  if (!Array.isArray(r) || r.length < 4) return null;
  const rawMv = r[0];
  const mv = (typeof rawMv === 'string' ? rawMv : isNum(rawMv) ? String(rawMv) : '').slice(0, NAME_MAX);
  const ramp = r[1];
  const mul100 = r[2];
  const ttl10 = r[3];
  if (!isInt(ramp) || ramp < 0 || ramp > RAMP_MAX) return null;
  if (!isInt(mul100) || mul100 < MUL_MIN || mul100 > MUL_MAX) return null;
  if (!isInt(ttl10) || ttl10 < 0 || ttl10 > TTL_MAX) return null;
  return { mv, ramp, mul100, ttl10 };
}

function clearCache() {
  cache = null;
  panelKey = '';
}

export function onSnapshot(state, f) {
  try {
    const id = localId(state);
    if (id == null) {
      clearCache();
      return;
    }
    const src = isObj(f) ? f : f === undefined && isObj(state) && isObj(state.f) ? state.f : null;
    if (!isObj(src)) {
      clearCache();
      return;
    }
    const frag = src[ID];
    if (!isObj(frag)) {
      clearCache();
      return;
    }
    const on = frag.on;
    if (!isInt(on) || on !== 1) {
      clearCache();
      return;
    }
    const map = frag.p;
    if (!isObj(map) || Array.isArray(map)) {
      clearCache();
      return;
    }
    const row = parseRow(map[String(id)]);
    if (!row || row.ramp <= 0) {
      clearCache();
      return;
    }
    const joined = [row.mv, row.ramp, row.mul100, row.ttl10].join('|');
    const key = String(id) + '|' + joined;
    if (cache && cache.key === key) return;
    cache = { id, mv: row.mv, ramp: row.ramp, mul100: row.mul100, ttl10: row.ttl10, key };
  } catch {
    clearCache();
  }
}

function multText(mul100) {
  return 'x' + (mul100 / 100).toFixed(2);
}

function timeLeft(ttl10) {
  return (Math.max(0, ttl10) / 10).toFixed(1) + 's';
}

function summary(row) {
  return [`Momentum: ${row.mv || 'move'}`, `ramp ${row.ramp}/${RAMP_MAX}`, `power ${multText(row.mul100)}`, `${timeLeft(row.ttl10)} left`].join('\n');
}

export function drawHud(ctx, state) {
  if (!ctx || !isObj(state)) return;
  if (state.id == null || !state.me) return;
  if (!cache || String(cache.id) !== String(state.id)) return;
  if (typeof ctx.save !== 'function') return;
  try {
    if (typeof ctx.restore !== 'function') return;
    if (typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;
    const W = isNum(state.W) ? state.W : ctx.canvas && isNum(ctx.canvas.width) ? ctx.canvas.width : 0;
    const H = isNum(state.H) ? state.H : ctx.canvas && isNum(ctx.canvas.height) ? ctx.canvas.height : 0;
    if (!(W > 0) || !(H > 0)) return;

    const margin = clamp(Math.round(Math.min(W, H) * 0.03), 8, 24);
    const boxW = clamp(Math.round(W * 0.24), 132, 210);
    const boxH = 44;
    const x = clamp(margin, margin, Math.max(margin, W - boxW - margin));
    const y = clamp(H - boxH - margin, margin, Math.max(margin, H - boxH - margin));
    const pad = 6;
    const innerX = x + pad;
    const innerW = boxW - pad * 2;
    const row = cache;

    ctx.save();
    try {
      ctx.globalAlpha = 1;
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(x, y, boxW, boxH);
      ctx.strokeStyle = COLORS.trim;
      ctx.lineWidth = 1;
      if (typeof ctx.strokeRect === 'function') ctx.strokeRect(x + 0.5, y + 0.5, boxW - 1, boxH - 1);

      const pipSize = 8;
      const pipGap = 4;
      const py = y + 14;
      for (let i = 0; i < RAMP_MAX; i++) {
        const lit = i < row.ramp;
        ctx.globalAlpha = lit ? 1 : 0.25;
        ctx.fillStyle = lit ? COLORS.gold : COLORS.trim;
        ctx.fillRect(innerX + i * (pipSize + pipGap), py, pipSize, pipSize);
      }

      ctx.globalAlpha = 1;
      ctx.fillStyle = COLORS.onDark;
      ctx.font = FONT;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(multText(row.mul100), x + boxW - pad, py + pipSize / 2);

      const by = y + 30;
      const bh = 6;
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = COLORS.trim;
      ctx.fillRect(innerX, by, innerW, bh);
      const ratio = clamp(row.ttl10 / TTL_MAX, 0, 1);
      const bw = Math.round(innerW * ratio);
      if (bw > 0) {
        ctx.globalAlpha = 1;
        ctx.fillStyle = COLORS.amber;
        ctx.fillRect(innerX, by, bw, bh);
      }
    } finally {
      ctx.restore();
    }
  } catch {
    /* drawing must not break the frame */
  }
}

function ensureRoot() {
  if (typeof document === 'undefined' || !document) return null;
  if (root && root.parentNode && rootDoc === document) return root;
  root = null;
  rootDoc = null;
  try {
    const hud = typeof document.getElementById === 'function' ? document.getElementById('hud') : null;
    if (!hud || typeof document.createElement !== 'function' || typeof hud.appendChild !== 'function') return null;
    const el = document.createElement('div');
    el.id = 'feat-momentum-cast';
    if (typeof el.setAttribute === 'function') el.setAttribute('data-feat-overlay', '1');
    el.style.cssText = [
      'padding: 4px 8px',
      'border-radius: 4px',
      `border: 1px solid ${COLORS.trim}`,
      `background: ${COLORS.scrim}`,
      `color: ${COLORS.onDark}`,
      'font: 11px sans-serif',
      'white-space: pre-line',
      'max-width: 260px',
      'box-sizing: border-box',
    ].join(';');
    hud.appendChild(el);
    root = el;
    rootDoc = document;
    return el;
  } catch {
    return null;
  }
}

export function panel(state) {
  try {
    const id = localId(state);
    const hasDoc = typeof document !== 'undefined' && !!document;
    if (!cache || id == null || String(cache.id) !== String(id) || !hasDoc) {
      if (root && typeof root.remove === 'function') root.remove();
      root = null;
      rootDoc = null;
      panelKey = '';
      return null;
    }
    const el = ensureRoot();
    if (!el) return null;
    if (panelKey === cache.key && el.parentNode) return el;
    el.textContent = summary(cache);
    panelKey = cache.key;
    return el;
  } catch {
    return null;
  }
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
