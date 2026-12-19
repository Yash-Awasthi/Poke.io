import { COLORS } from '../tokens.js';

// Feature id / filename stem shared with shared/features/stop-patrol.js.
const ID = 'stop-patrol';

// Frozen tuning constants and copy.
const RADIUS = 60;
const STOP_R = 120;
const CAP_R = 9;
const COOLDOWN = 120;
const MAX_ROWS = 8;
const NAME_MAX = 20;
const TITLE = 'Stop Patrol — Home claim · PageDown toggle';
const RULE = 'Stand within 60 px of a town research stop to claim a rare candy; each stop recharges for 120 s.';

// Module cache shared by all hooks (populated only by onSnapshot).
const UI = {
  t: -1,
  id: null,
  n: 0,
  r: [],
  mine: null,
  hoverReady: false,
  html: '',
  el: null,
  open: true,
};

function resetUI(state) {
  UI.t = -1;
  UI.id = state && state.id !== undefined ? state.id : null;
  UI.n = 0;
  UI.r = [];
  UI.mine = null;
  UI.hoverReady = false;
  UI.html = '';
}

function clamp01(v) {
  if (!Number.isFinite(v)) return 0;
  if (v < 0) return 0;
  if (v > 1) return 1;
  return v;
}

function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function readRow(row) {
  if (!Array.isArray(row) || row.length !== 6) return null;
  const pid = row[0];
  const stopId = row[1];
  if (!Number.isInteger(pid) || !Number.isInteger(stopId)) return null;
  const x = Number(row[2]);
  const y = Number(row[3]);
  const left = Number(row[4]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (!Number.isFinite(left) || left < 0) return null;
  if (typeof row[5] !== 'string') return null;
  const name = row[5].trim().slice(0, NAME_MAX);
  return [pid, stopId, x, y, left, name];
}

export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  const snap = state.snap || null;
  const sid = state.id ?? null;
  const t = snap && Number.isFinite(snap.t) ? snap.t : -1;
  if (sid !== UI.id || (t >= 0 && UI.t >= 0 && t < UI.t)) resetUI(state);
  UI.id = sid;
  if (t >= 0) UI.t = t;

  const src = f ? f[ID] : null;
  UI.n = Math.max(0, Number(src?.n) | 0);

  const raw = src && Array.isArray(src.r) ? src.r : [];
  const rows = [];
  for (let i = 0; i < raw.length && rows.length < MAX_ROWS; i++) {
    const row = readRow(raw[i]);
    if (row) rows.push(row);
  }
  UI.r = rows;
  UI.mine = rows.find(row => row[0] === state.id) || null;
  UI.hoverReady = ready();
}

export function distToMine(state) {
  const me = state && state.me;
  if (!UI.mine || !me) return Infinity;
  if (!isFiniteNumber(me.x) || !isFiniteNumber(me.y)) return Infinity;
  return Math.hypot(me.x - UI.mine[2], me.y - UI.mine[3]);
}

export function ready() {
  return !!(UI.mine && UI.mine[4] <= 0);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function drawGround(ctx, x, y) {
  ctx.save();
  ctx.globalAlpha = 0.7;
  ctx.strokeStyle = COLORS.info;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(x, y + 4, 22, 8, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawPillar(ctx, x, y) {
  roundRect(ctx, x - 5, y - 26, 10, 26, 3);
  ctx.fillStyle = COLORS.info;
  ctx.fill();
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawCap(ctx, x, y) {
  const side = CAP_R + 1;
  ctx.save();
  ctx.translate(x, y - 34);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = COLORS.paper;
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.rect(-side / 2, -side / 2, side, side);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawRing(ctx, x, y, left, now) {
  ctx.save();
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(x, y, STOP_R, 0, Math.PI * 2);
  ctx.globalAlpha = 0.25;
  ctx.strokeStyle = COLORS.muted;
  ctx.stroke();
  ctx.globalAlpha = 1;
  if (left > 0) {
    const sweep = Math.PI * 2 * clamp01(left / COOLDOWN);
    ctx.beginPath();
    ctx.arc(x, y, STOP_R, -Math.PI / 2, -Math.PI / 2 + sweep);
    ctx.strokeStyle = COLORS.amber;
    ctx.stroke();
  } else {
    const pulseR = STOP_R + Math.sin(now / 260) * 3;
    ctx.beginPath();
    ctx.arc(x, y, pulseR, 0, Math.PI * 2);
    ctx.strokeStyle = COLORS.green;
    ctx.stroke();
  }
  ctx.restore();
}

function drawStopLabel(ctx, x, y, left) {
  const label = left > 0 ? `${Math.ceil(left)}s` : 'READY';
  ctx.save();
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 3;
  ctx.strokeStyle = COLORS.ink;
  ctx.strokeText(label, x, y - 52);
  ctx.fillStyle = left > 0 ? COLORS.amber : COLORS.paper;
  ctx.fillText(label, x, y - 52);
  ctx.restore();
}

export function drawWorld(ctx, cam, state) {
  if (!ctx || !state || state.id == null || !state.snap || !UI.mine) return;
  if (typeof ctx.save !== 'function') return;
  ctx.save();
  try {
    const x = UI.mine[2];
    const y = UI.mine[3];
    const left = UI.mine[4];
    if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(left)) return;
    const now = Number.isFinite(state.now) ? state.now : 0;
    drawGround(ctx, x, y);
    drawPillar(ctx, x, y);
    drawCap(ctx, x, y);
    drawRing(ctx, x, y, left, now);
    drawStopLabel(ctx, x, y, left);
  } finally {
    ctx.restore();
  }
}

export function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me || !UI.mine) return;
  const W = Number(state.W || ctx.canvas?.width);
  const H = Number(state.H || ctx.canvas?.height);
  if (!isFiniteNumber(W) || !isFiniteNumber(H) || W < 240) return;
  const d = distToMine(state);
  if (d > RADIUS) return;
  if (typeof ctx.save !== 'function') return;

  const isReady = ready();
  const y = Math.max(10, H - 66);
  const w = Math.min(380, W - 24);
  const h = 26;
  const x = (W - w) / 2;
  const border = isReady ? COLORS.green : COLORS.amber;
  const text = isReady
    ? `RESEARCH STOP ${UI.mine[5]} · Home to claim`
    : `RESEARCH STOP ${UI.mine[5]} · recharging ${Math.ceil(UI.mine[4])}s`;

  ctx.save();
  try {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = border;
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = COLORS.paper;
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, W / 2, y + h / 2, W - 60);
  } finally {
    ctx.restore();
  }
}

function homeKey(state, ev) {
  if (!state?.me || !UI.mine || !ready()) return false;
  if (typeof state.send !== 'function') return false;
  if (distToMine(state) > RADIUS + 4) return false;
  if (ev?.repeat) return true;
  state.send({ f: ID, op: 'claim', id: UI.mine[1] });
  return true;
}

function pageDownKey(state) {
  if (!state?.me) return false;
  UI.open = !UI.open;
  return true;
}

export const keys = {
  Home: homeKey,
  PageDown: pageDownKey,
};

function ensurePanelEl() {
  if (typeof document === 'undefined' || !document) return null;
  if (!UI.el) {
    let el = typeof document.getElementById === 'function'
      ? document.getElementById('feat-stop-patrol')
      : null;
    if (!el) {
      if (typeof document.createElement !== 'function') return null;
      const parent = (typeof document.getElementById === 'function'
        && document.getElementById('hud')) || document.body;
      if (!parent || typeof parent.appendChild !== 'function') return null;
      el = document.createElement('div');
      el.id = 'feat-stop-patrol';
      if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
      parent.appendChild(el);
    }
    if (!el.style) return null;
    el.style.color = COLORS.ink;
    el.style.background = COLORS.paper;
    el.style.border = `2px solid ${COLORS.trim}`;
    el.style.padding = '6px 8px';
    el.style.font = '12px sans-serif';
    el.style.borderRadius = '4px';
    el.style.maxWidth = '320px';
    el.style.whiteSpace = 'pre-line';
    UI.el = el;
  }
  return UI.el;
}

function panelText(state) {
  const st = state || {};
  const lines = [TITLE, RULE];
  if (!st.me) {
    lines.push('Stop Patrol: spectating');
  } else if (!UI.mine) {
    lines.push('No research stop nearby in this world.');
  } else {
    lines.push(`Stops in world: ${UI.n}`);
    lines.push(`Nearest: ${UI.mine[5]} (${UI.mine[2]}, ${UI.mine[3]})`);
    lines.push(`Distance: ${Math.round(distToMine(st) / 4)} paces`);
    lines.push(`State: ${ready() ? 'ready — press Home' : 'recharging ' + Math.ceil(UI.mine[4]) + 's'}`);
  }
  return lines.join('\n');
}

export function panel(state) {
  const el = ensurePanelEl();
  if (!el) return;
  if (!UI.open) {
    el.style.display = 'none';
    return;
  }
  el.style.display = 'block';
  const text = panelText(state);
  if (text !== UI.html) {
    el.textContent = text;
    UI.html = text;
  }
}

// Client hook bundle consumed by public/js/features/registry.js.
export default { id: ID, on: true, onSnapshot, drawWorld, drawHud, keys, panel };
