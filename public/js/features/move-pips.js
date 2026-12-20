import { COLORS } from '../tokens.js';

const ID = 'move-pips';
const LABEL_MAX = 16;
const HEAT_MAX = 4;
const PIP_MAX = 6;
const FONT = 'bold 12px sans-serif';

const SEGMENT_COLORS = [COLORS.amber, COLORS.green, COLORS.info];

let cache = null;
let root = null;

function isObj(v) {
  return !!v && typeof v === 'object';
}

function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function unit(v) {
  if (!isNum(v)) return 0;
  return clamp(v > 1 ? v / 100 : v, 0, 1);
}

function text16(v) {
  if (typeof v === 'string') return v.slice(0, LABEL_MAX);
  if (isNum(v)) return String(v).slice(0, LABEL_MAX);
  return '';
}

function mapOf(f, key, field) {
  const frag = isObj(f) ? f[key] : null;
  const map = isObj(frag) ? frag[field] : null;
  return isObj(map) ? map : null;
}

function parseProfile(f, id) {
  const map = mapOf(f, 'move-profiles', 'p');
  const r = map ? map[String(id)] : null;
  if (!Array.isArray(r) || r.length < 8) return null;
  if (!isNum(r[0]) && typeof r[0] !== 'string') return null;
  for (let i = 2; i < 8; i++) if (!isNum(r[i])) return null;
  const wind = Math.max(0, r[5]);
  const act = Math.max(0, r[6]);
  const rec = Math.max(0, r[7]);
  return {
    slot: isNum(r[0]) ? r[0] : 0,
    mv: text16(r[1]),
    phase: clamp(Math.trunc(r[2]), 0, 2),
    rem10: Math.max(0, r[3]),
    pct: unit(r[4]),
    weights: [wind, act, rec],
  };
}

function parseChain(f, id) {
  const map = mapOf(f, 'recast-chain', 'p');
  const r = map ? map[String(id)] : null;
  if (!Array.isArray(r) || r.length < 3) return null;
  if (!isNum(r[0]) && typeof r[0] !== 'string') return null;
  if (!isNum(r[1]) || !isNum(r[2])) return null;
  return {
    mv: text16(r[0]),
    chain: Math.max(0, Math.trunc(r[1])),
    mult: Math.max(0, r[2]),
  };
}

function parseTempo(f, id) {
  const map = mapOf(f, 'move-tempo', 'p');
  const r = map ? map[String(id)] : null;
  if (!Array.isArray(r) || r.length < 3) return null;
  if (!isNum(r[0]) || !isNum(r[2])) return null;
  return {
    heat: clamp(Math.round(r[0] > HEAT_MAX ? r[0] / 25 : r[0]), 0, HEAT_MAX),
    token: text16(r[1]),
    swaps: Math.max(0, Math.trunc(r[2])),
  };
}

function parseBoss(state, f) {
  const map = mapOf(f, 'boss-segments', 'b');
  if (!map) return null;
  const me = isObj(state && state.me) ? state.me.id : state && state.me;
  const keys = Object.keys(map);
  const pick = me != null && Array.isArray(map[String(me)]) ? String(me) : keys.find(k => Array.isArray(map[k]));
  const r = pick != null ? map[pick] : null;
  if (!Array.isArray(r) || r.length < 3) return null;
  if (!isNum(r[0]) || !isNum(r[1]) || !isNum(r[2])) return null;
  return {
    seg: clamp(Math.trunc(r[0]), 1, PIP_MAX),
    pct: unit(r[1]),
    breaks: Math.max(0, Math.trunc(r[2])),
  };
}

export function onSnapshot(state, f) {
  try {
    const id = state && state.id != null ? state.id : null;
    if (id == null || !isObj(f)) {
      cache = null;
      return;
    }
    const profile = parseProfile(f, id);
    if (!profile) {
      cache = null;
      return;
    }
    cache = {
      id,
      profile,
      chain: parseChain(f, id),
      tempo: parseTempo(f, id),
      boss: parseBoss(state, f),
    };
  } catch {
    cache = null;
  }
}

function fmtRem(rem10) {
  return (Math.max(0, rem10) / 10).toFixed(1) + 's';
}

function headText(row) {
  const p = row.profile;
  return text16(`${p.mv || 'mv' + p.slot} cd ${fmtRem(p.rem10)}`);
}

function chainText(row) {
  if (!row.chain) return '';
  return text16(`x${row.chain.chain} ${row.chain.mult.toFixed(2)}`);
}

function summary(row) {
  const p = row.profile;
  const parts = [`${p.mv || 'move'} [${['wind', 'act', 'rec'][p.phase]}] ${fmtRem(p.rem10)}`];
  if (row.chain) parts.push(`chain x${row.chain.chain}`);
  if (row.tempo && row.tempo.heat > 0) parts.push(`heat ${row.tempo.heat}`);
  if (row.boss) parts.push(`boss ${row.boss.seg}/${row.boss.breaks}`);
  return text16(parts.join(' ').slice(0, 120));
}

export function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me || !cache || cache.id !== state.id) return;
  try {
    if (typeof ctx.save !== 'function' || typeof ctx.restore !== 'function') return;
    if (typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;
    const W = isNum(state.W) ? state.W : ctx.canvas && isNum(ctx.canvas.width) ? ctx.canvas.width : 0;
    const H = isNum(state.H) ? state.H : ctx.canvas && isNum(ctx.canvas.height) ? ctx.canvas.height : 0;
    if (!(W > 0) || !(H > 0)) return;

    const margin = clamp(Math.round(Math.min(W, H) * 0.03), 8, 24);
    const boxW = clamp(Math.round(W * 0.28), 140, 236);
    const boxH = 46;
    const x = clamp(margin, margin, Math.max(margin, W - boxW - margin));
    const y = clamp(H - boxH - margin, margin, Math.max(margin, H - boxH - margin));
    const pad = 6;
    const innerX = x + pad;
    const innerW = boxW - pad * 2;
    const row = cache;
    const p = row.profile;

    ctx.save();
    try {
      ctx.globalAlpha = 1;
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(x, y, boxW, boxH);
      ctx.strokeStyle = COLORS.trim;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, boxW - 1, boxH - 1);

      ctx.fillStyle = COLORS.onDark;
      ctx.font = FONT;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(headText(row), innerX, y + 11);

      const sum = p.weights[0] + p.weights[1] + p.weights[2];
      const weights = sum > 0 ? p.weights : [1, 1, 1];
      const total = weights[0] + weights[1] + weights[2];
      const gap = 2;
      const avail = Math.max(1, innerW - gap * 2);
      const sy = y + 20;
      const sh = 8;
      let sx = innerX;
      for (let i = 0; i < 3; i++) {
        const sw = Math.max(1, Math.round((avail * weights[i]) / total));
        const ratio = i < p.phase ? 1 : i === p.phase ? p.pct : 0;
        ctx.globalAlpha = 0.3;
        ctx.fillStyle = SEGMENT_COLORS[i];
        ctx.fillRect(sx, sy, sw, sh);
        if (ratio > 0) {
          ctx.globalAlpha = 1;
          ctx.fillRect(sx, sy, Math.max(1, Math.round(sw * ratio)), sh);
        }
        sx += sw + gap;
      }

      const by = y + 36;
      let pipX = innerX;
      let pipTotal = 0;
      const heat = row.tempo ? clamp(row.tempo.heat, 0, HEAT_MAX) : 0;
      for (let i = 0; i < heat && pipTotal < PIP_MAX; i++, pipTotal++) {
        ctx.globalAlpha = 1;
        ctx.fillStyle = COLORS.gold;
        ctx.fillRect(pipX + i * 7, by - 3, 5, 5);
      }
      pipX += heat * 7 + 4;

      const ct = chainText(row);
      if (ct) {
        ctx.globalAlpha = 1;
        ctx.fillStyle = COLORS.onDark;
        ctx.font = FONT;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(ct, Math.min(pipX, x + boxW - pad - 30), by);
      }

      if (row.boss) {
        const room = Math.max(0, PIP_MAX - pipTotal);
        const count = Math.min(row.boss.seg, room);
        const filled = Math.round(count * row.boss.pct);
        const bx = x + boxW - pad - count * 7;
        for (let i = 0; i < count; i++) {
          ctx.globalAlpha = i < filled ? 1 : 0.3;
          ctx.fillStyle = COLORS.red;
          ctx.fillRect(bx + i * 7, by - 3, 5, 5);
        }
      }
    } finally {
      ctx.restore();
    }
  } catch {
    /* drawing must not break the frame */
  }
}

function ensureRoot() {
  if (root && root.parentNode) return root;
  if (typeof document === 'undefined' || !document) return null;
  try {
    const hud = typeof document.getElementById === 'function' ? document.getElementById('hud') : null;
    if (!hud || typeof document.createElement !== 'function' || typeof hud.appendChild !== 'function') return null;
    const el = document.createElement('div');
    el.id = 'feat-move-pips';
    if (typeof el.setAttribute === 'function') el.setAttribute('data-feat-overlay', '1');
    el.style.cssText = [
      'padding: 4px 8px',
      'border-radius: 4px',
      `border: 1px solid ${COLORS.trim}`,
      `background: ${COLORS.scrim}`,
      `color: ${COLORS.onDark}`,
      'font: 11px sans-serif',
      'max-width: 260px',
      'box-sizing: border-box',
    ].join(';');
    hud.appendChild(el);
    root = el;
    return el;
  } catch {
    return null;
  }
}

export function panel(state) {
  try {
    const ok = !!state && state.id != null && !!cache && cache.id === state.id;
    if (!ok) {
      if (root && typeof root.remove === 'function') root.remove();
      root = null;
      return null;
    }
    const el = ensureRoot();
    if (!el) return null;
    el.textContent = summary(cache);
    return el;
  } catch {
    return null;
  }
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
