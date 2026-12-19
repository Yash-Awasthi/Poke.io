import { COLORS } from '../tokens.js';

const ID = 'night-scout';
const POOL = 160;
const STAR_R = 9;
const MAX_SHOW = 4;
const TITLE = 'Night Scout — F8 lit flare · PageUp toggle';
const RULE = 'Press F8 to drop a starlight flare that lights the dark for 25 s; up to 4 active, 2 s re-arm cooldown.';
const COUNTDOWN_SEC = 8;
const HUD_X = 12;
const HUD_W = 140;
const HUD_H = 22;
const PANEL_ID = 'feat-night-scout';
const HUD_ID = 'hud';

const UI = {
  t: -1,
  id: null,
  b: [],
  r: POOL,
  html: '',
  el: null,
  open: true,
};

function resetUI(state) {
  const snap = state?.snap;
  const t = Number.isFinite(snap?.t) ? snap.t : -1;
  const id = state?.id ?? null;
  if (id !== UI.id || t < UI.t) {
    UI.b = [];
    UI.r = POOL;
    UI.id = id;
    UI.html = '';
  }
  UI.t = t;
}

function finiteNum(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : NaN;
  }
  return NaN;
}

function parseRows(raw) {
  const out = [];
  if (!Array.isArray(raw)) return out;
  for (let i = 0; i < raw.length && out.length < MAX_SHOW; i++) {
    const row = raw[i];
    if (!Array.isArray(row) || row.length !== 4) continue;
    const x = finiteNum(row[0]);
    const y = finiteNum(row[1]);
    const left = finiteNum(row[2]);
    const o = finiteNum(row[3]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (!Number.isFinite(left) || left < 0) continue;
    if (!Number.isFinite(o)) continue;
    out.push({ x, y, left: Math.max(0, left), o });
  }
  return out;
}

function onSnapshot(state, f) {
  resetUI(state);
  const src = f ? f[ID] : null;
  UI.b = parseRows(src?.b);
  UI.r = Number.isFinite(src?.r) ? Math.max(40, Math.min(300, src.r)) : POOL;
}

function distToFlare(state, row) {
  const me = state?.me;
  const mx = Number.isFinite(me?.x) ? me.x : row.x;
  const my = Number.isFinite(me?.y) ? me.y : row.y;
  return Math.hypot(row.x - mx, row.y - my);
}

function lastFlare(state) {
  const id = state?.id;
  if (id == null || !UI.b.length) return null;
  let best = null;
  let bestD = Infinity;
  for (let i = 0; i < UI.b.length; i++) {
    const row = UI.b[i];
    if (row.o !== id) continue;
    const d = distToFlare(state, row);
    if (d < bestD) {
      bestD = d;
      best = row;
    }
  }
  return best;
}

function drawPool(ctx, x, y, r, color, alpha) {
  if (!(r > 0) || !(alpha > 0)) return;
  ctx.save();
  try {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  } finally {
    ctx.restore();
  }
}

function drawStar(ctx, x, y, z) {
  const k = Math.max(0.7, z);
  const half = STAR_R / k;
  const cy = y - 4;
  ctx.save();
  try {
    ctx.strokeStyle = COLORS.goldTint;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - half, cy);
    ctx.lineTo(x + half, cy);
    ctx.moveTo(x, cy - half);
    ctx.lineTo(x, cy + half);
    ctx.stroke();
    ctx.beginPath();
    ctx.fillStyle = COLORS.paper;
    ctx.arc(x, cy, STAR_R * 0.45 / k, 0, Math.PI * 2);
    ctx.fill();
  } finally {
    ctx.restore();
  }
}

function drawCountdown(ctx, x, y, left, z, fade) {
  const k = Math.max(0.7, z);
  const label = `${Math.ceil(left)}s`;
  const ty = y - 28 / k;
  ctx.save();
  try {
    ctx.globalAlpha = fade;
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.ink;
    ctx.strokeText(label, x, ty);
    ctx.fillStyle = COLORS.paper;
    ctx.fillText(label, x, ty);
  } finally {
    ctx.restore();
  }
}

function drawWorld(ctx, cam, state) {
  if (!state || state.id == null || !state.snap || !UI.b.length) return;
  if (!ctx || typeof ctx.save !== 'function' || typeof ctx.restore !== 'function') return;
  const z = cam?.z || 1;
  const now = Number.isFinite(state.now) ? state.now : 0;
  ctx.save();
  try {
    for (let i = 0; i < UI.b.length; i++) {
      const b = UI.b[i];
      if (!b) continue;
      const x = b.x;
      const y = b.y;
      const left = b.left;
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(left)) continue;
      const radius = Number.isFinite(UI.r) ? UI.r : POOL;
      const fade = Math.min(1, Math.max(0.25, left / 3));
      const flicker = 0.9 + 0.1 * Math.sin(now / 180 + x * 0.02);
      const R = (radius / Math.max(0.6, z)) * flicker;
      drawPool(ctx, x, y, R, COLORS.info, 0.08 * fade);
      drawPool(ctx, x, y, R * 0.62, COLORS.info, 0.13 * fade);
      drawPool(ctx, x, y, R * 0.34, COLORS.gold, 0.2 * fade);
      drawStar(ctx, x, y, z);
      if (left <= COUNTDOWN_SEC) drawCountdown(ctx, x, y, left, z, fade);
    }
  } catch {
  } finally {
    try {
      ctx.restore();
    } catch {
    }
  }
}

function drawHud(ctx, state) {
  if (!state || state.id == null || !state.me || !UI.b.length) return;
  if (!ctx || typeof ctx.save !== 'function' || typeof ctx.restore !== 'function') return;
  const W = state.W || ctx.canvas?.width;
  const H = state.H || ctx.canvas?.height;
  if (!Number.isFinite(W) || !Number.isFinite(H) || W < 220) return;
  const x = HUD_X;
  const y = Math.min(H - 34, 74);
  const border = UI.b.length >= MAX_SHOW ? COLORS.gold : COLORS.trim;
  const label = `NIGHT SCOUT ${UI.b.length}/${MAX_SHOW}`;
  ctx.save();
  try {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, HUD_W, HUD_H);
    ctx.lineWidth = 1;
    ctx.strokeStyle = border;
    ctx.strokeRect(x + 0.5, y + 0.5, HUD_W - 1, HUD_H - 1);
    ctx.fillStyle = COLORS.onDark;
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + HUD_W / 2, y + HUD_H / 2 + 0.5);
  } catch {
  } finally {
    try {
      ctx.restore();
    } catch {
    }
  }
}

const keys = {
  F8(state, ev) {
    if (!state?.me || state.me.d || state.me.id == null) return false;
    if (typeof state.send !== 'function') return false;
    if (ev?.repeat) return true;
    state.send({ f: ID, op: 'flare' });
    return true;
  },
  PageUp(state) {
    if (!state?.me) return false;
    UI.open = !UI.open;
    return true;
  },
};

function stylePanel(el) {
  if (!el || !el.style) return;
  el.style.cssText = [
    `color:${COLORS.ink}`,
    `background:${COLORS.paper}`,
    `border:1px solid ${COLORS.trim}`,
    'padding:8px',
    'border-radius:4px',
    'font:12px sans-serif',
    'max-width:300px',
    'white-space:pre-line',
  ].join(';');
}

function ensurePanel() {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const stale = UI.el && typeof UI.el.isConnected === 'boolean' && !UI.el.isConnected;
  if (UI.el && !stale) return UI.el;
  let el = typeof document.getElementById === 'function' ? document.getElementById(PANEL_ID) : null;
  if (!el) {
    const hud = typeof document.getElementById === 'function' ? document.getElementById(HUD_ID) : null;
    const host = hud || document.body;
    if (!host || typeof host.appendChild !== 'function') return null;
    el = document.createElement('div');
    if (!el) return null;
    el.id = PANEL_ID;
    if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
    else el['aria-live'] = 'polite';
    stylePanel(el);
    host.appendChild(el);
  } else {
    stylePanel(el);
  }
  UI.el = el;
  UI.html = '';
  return el;
}

function panel(state) {
  const el = ensurePanel();
  if (!el) return;
  if (!UI.open) {
    if (el.style) el.style.display = 'none';
    return;
  }
  if (el.style) el.style.display = '';
  const lines = [TITLE, RULE];
  if (!state?.me) {
    lines.push('Night Scout: spectating');
  } else {
    lines.push(`Active flares: ${UI.b.length} / ${MAX_SHOW}`);
    const nearest = lastFlare(state);
    if (nearest) {
      const dist = distToFlare(state, nearest);
      lines.push(`Nearest: ${Math.round(dist) / 4} paces (${Math.ceil(nearest.left)} s left)`);
    } else {
      lines.push('No active flares.');
    }
    lines.push('Key: F8');
  }
  const text = lines.join('\n');
  if (text !== UI.html) {
    UI.html = text;
    el.textContent = text;
  }
}

export default {
  id: ID,
  on: true,
  onSnapshot,
  drawWorld,
  drawHud,
  keys,
  panel,
};
