// Route graph client: draws the local player's region route legs in world
// space, shows the survey chip in the HUD and a summary panel in the DOM.
import { COLORS } from '../tokens.js';
import { REGIONS } from '/shared/regions.js';

const ID = 'route-graph';
const LINE_W = 2;
const SURV_W = 3;
const MARK_R = 7;
const NEAR_R = 120;
const MAX_ROWS = 5;
const DASH = [8, 8];
const TITLE = 'Route Graph \u2014 town leg survey';
const RULE = 'Travel between linked neighbouring towns to survey each route leg; finishing a region pays a Rare Candy.';

const UI = { t: -1, id: null, row: null, html: '', el: null, open: true };

function num(v, fallback = 0) {
  return Number.isFinite(v) ? v : fallback;
}

function regionName(r) {
  return REGIONS[r]?.n || 'Region';
}

function midpoint(edge) {
  return [(edge[0] + edge[2]) / 2, (edge[1] + edge[3]) / 2];
}

function markerRadius(z) {
  return MARK_R / Math.max(0.7, z);
}

function pulseAlpha(now) {
  return 0.35 + 0.25 * Math.sin(now / (NEAR_R * 2));
}

function resetUI(state) {
  UI.t = Number.isFinite(state?.snap?.t) ? state.snap.t : -1;
  UI.id = state?.id ?? null;
  UI.row = null;
  UI.html = '';
}

function cleanEdge(raw) {
  if (!Array.isArray(raw) || raw.length < 6) return null;
  for (let i = 0; i < 6; i++) {
    if (typeof raw[i] !== 'number' || !Number.isFinite(raw[i])) return null;
  }
  const done = raw[4];
  const paces = raw[5];
  if (done !== 0 && done !== 1) return null;
  if (paces < 0) return null;
  return [raw[0], raw[1], raw[2], raw[3], done, paces];
}

function parseEdges(raw) {
  const rows = [];
  if (!Array.isArray(raw)) return rows;
  for (let i = 0; i < raw.length && rows.length < MAX_ROWS; i++) {
    const row = cleanEdge(raw[i]);
    if (row) rows.push(row);
  }
  return rows;
}

export function onSnapshot(state, f) {
  // Time running backwards or a new local player invalidates cached rows.
  if (!state || typeof state !== 'object') return;
  const t = Number.isFinite(state?.snap?.t) ? state.snap.t : -1;
  const id = state?.id ?? null;
  const backwards = t >= 0 && UI.t >= 0 && t < UI.t;
  if (id !== UI.id || backwards) resetUI(state);
  else {
    UI.t = t;
    UI.id = id;
  }
  const src = f ? f[ID] : null;
  const mine = src && typeof src === 'object' && src.p && typeof src.p === 'object'
    ? src.p[state.id]
    : null;
  if (!mine || typeof mine !== 'object') {
    UI.row = null;
    return;
  }
  UI.row = {
    r: mine.r | 0,
    e: parseEdges(mine.e),
    d: Math.max(0, mine.d | 0),
    n: Math.max(0, mine.n | 0),
  };
}

export function nearest(state) {
  // Pick the edge whose midpoint is closest to the local player.
  const row = UI.row;
  const me = state?.me;
  if (!row || !row.e.length || !me) return null;
  if (!Number.isFinite(me.x) || !Number.isFinite(me.y)) return null;
  let best = null;
  for (let i = 0; i < row.e.length; i++) {
    const [mx, my] = midpoint(row.e[i]);
    const dist = Math.hypot(me.x - mx, me.y - my);
    if (!best || dist < best.dist) best = { row, dist, index: i };
  }
  return best;
}

function hasStroke(ctx) {
  return typeof ctx.beginPath === 'function'
    && typeof ctx.moveTo === 'function'
    && typeof ctx.lineTo === 'function'
    && typeof ctx.stroke === 'function';
}

function setDash(ctx, value) {
  if (typeof ctx.setLineDash === 'function') ctx.setLineDash(value);
}

function drawMarker(ctx, x, y, done, z) {
  // Endpoint town marker: gold when surveyed, paper when not.
  if (typeof ctx.arc !== 'function' || typeof ctx.fill !== 'function') return;
  const r = markerRadius(z);
  if (typeof ctx.beginPath === 'function') ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  setDash(ctx, []);
  ctx.globalAlpha = 1;
  ctx.fillStyle = done ? COLORS.gold : COLORS.paper;
  ctx.fill();
  if (typeof ctx.stroke === 'function') {
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}

function drawChevron(ctx, ax, ay, bx, by, mx, my) {
  // Small two-line arrow at the midpoint pointing start -> end.
  const ang = Math.atan2(by - ay, bx - ax);
  const len = 6;
  const spread = 0.62;
  if (typeof ctx.beginPath === 'function') ctx.beginPath();
  ctx.moveTo(mx - Math.cos(ang - spread) * len, my - Math.sin(ang - spread) * len);
  ctx.lineTo(mx, my);
  ctx.lineTo(mx - Math.cos(ang + spread) * len, my - Math.sin(ang + spread) * len);
  setDash(ctx, []);
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function drawPaces(ctx, mx, my, paces) {
  if (typeof ctx.fillText !== 'function') return;
  ctx.globalAlpha = 1;
  ctx.fillStyle = COLORS.muted;
  ctx.font = '9px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(paces) + 'p', mx, my);
}

function strokeEdge(ctx, ax, ay, bx, by, done, z) {
  if (typeof ctx.beginPath === 'function') ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  if (done) {
    ctx.strokeStyle = COLORS.gold;
    ctx.lineWidth = SURV_W / Math.max(0.6, z * 0.6 + 0.4);
    setDash(ctx, []);
    ctx.globalAlpha = 0.9;
  } else {
    ctx.strokeStyle = COLORS.muted;
    ctx.lineWidth = LINE_W;
    setDash(ctx, DASH);
    ctx.globalAlpha = 0.45;
  }
  ctx.stroke();
}

function pulseEdge(ctx, ax, ay, bx, by, now) {
  if (typeof ctx.beginPath === 'function') ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  setDash(ctx, []);
  ctx.strokeStyle = COLORS.info;
  ctx.lineWidth = 2;
  ctx.globalAlpha = pulseAlpha(now);
  ctx.stroke();
}

export function drawWorld(ctx, cam, state) {
  // World transform is already active: draw edges directly in world coords.
  if (!ctx || !state || state.id == null || !state.snap) return;
  if (!UI.row || !UI.row.e.length) return;
  if (typeof ctx.save !== 'function' || typeof ctx.restore !== 'function') return;
  if (!hasStroke(ctx)) return;
  const zRaw = num(cam?.z, 1);
  const z = zRaw > 0 ? zRaw : 1;
  const now = num(state.now, 0);
  const near = nearest(state);
  const rows = UI.row.e;
  ctx.save();
  try {
    for (let idx = 0; idx < rows.length; idx++) {
      const edge = rows[idx];
      const [ax, ay, bx, by, done, paces] = edge;
      strokeEdge(ctx, ax, ay, bx, by, done, z);
      drawMarker(ctx, ax, ay, done, z);
      drawMarker(ctx, bx, by, done, z);
      const [mx, my] = midpoint(edge);
      if (done) drawChevron(ctx, ax, ay, bx, by, mx, my);
      else if (z > 0.8) drawPaces(ctx, mx, my, paces);
      if (near && near.index === idx) pulseEdge(ctx, ax, ay, bx, by, now);
    }
  } finally {
    setDash(ctx, []);
    ctx.restore();
  }
}

function hudLabel(row) {
  return 'ROUTE SURVEY ' + regionName(row.r) + ' \u00b7 ' + row.d + ' / ' + row.n + ' legs';
}

export function drawHud(ctx, state) {
  // Top-left route survey chip; green border once the region is complete.
  // Returns early on narrow canvases so the chip never overflows the play band.
  if (!ctx || !state || state.id == null || !state.me || !UI.row) return;
  if (typeof ctx.save !== 'function' || typeof ctx.restore !== 'function') return;
  if (typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;
  const W = state.W || ctx.canvas?.width || 0;
  if (!Number.isFinite(W) || W < 260) return;
  const row = UI.row;
  const x = 12;
  const y = 14;
  const w = Math.min(300, W - 24);
  const h = 24;
  const complete = row.d >= row.n && row.n > 0;
  const label = hudLabel(row);
  ctx.save();
  try {
    ctx.globalAlpha = 1;
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, w, h);
    setDash(ctx, []);
    if (typeof ctx.strokeRect === 'function') {
      ctx.strokeStyle = complete ? COLORS.green : COLORS.trim;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    }
    ctx.fillStyle = COLORS.paper;
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + 8, y + h / 2 + 0.5, W - 48);
  } finally {
    setDash(ctx, []);
    ctx.restore();
  }
}

function ensurePanelEl(doc) {
  // Lazily create the panel under the HUD host, or fall back to body.
  if (!doc) return null;
  let el = UI.el && UI.el.isConnected !== false ? UI.el : null;
  if (!el) el = doc.getElementById('feat-route-graph');
  if (!el) {
    if (typeof doc.createElement !== 'function') return null;
    el = doc.createElement('div');
    el.id = 'feat-route-graph';
    if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
    if (el.style) {
      el.style.color = COLORS.ink;
      el.style.background = COLORS.paper;
      el.style.border = '2px solid ' + COLORS.trim;
      el.style.padding = '6px 8px';
      el.style.font = '12px sans-serif';
      el.style.borderRadius = '4px';
      el.style.maxWidth = '320px';
      el.style.whiteSpace = 'pre-line';
    }
    const host = (typeof doc.getElementById === 'function' && doc.getElementById('hud')) || doc.body;
    if (host && typeof host.appendChild === 'function') host.appendChild(el);
  }
  UI.el = el;
  return el;
}

function panelLines(state) {
  // Spectating and missing-data states replace the survey detail lines.
  const lines = [TITLE, RULE];
  if (!state || !state.me) {
    lines.push('Route Graph: spectating');
    return lines;
  }
  if (!UI.row) {
    lines.push('No route data in this world.');
    return lines;
  }
  const row = UI.row;
  const region = regionName(row.r);
  lines.push('Region: ' + region);
  lines.push('Legs credited: ' + row.d);
  lines.push('Routes in region: ' + row.n);
  const surveyed = row.e.filter((edge) => edge[4]).length;
  lines.push('Edges shown: ' + row.e.length + ' / ' + surveyed + ' surveyed');
  const near = nearest(state);
  if (near) {
    const nearEdge = row.e[near.index];
    const stateWord = nearEdge && nearEdge[4] ? 'surveyed' : 'unsurveyed';
    lines.push('Nearest edge: ' + Math.round(near.dist / 4) + ' paces (' + stateWord + ')');
  }
  return lines;
}

export function panel(state) {
  // Only touch the DOM text when the joined panel content changed.
  const doc = typeof document !== 'undefined' ? document : null;
  const el = ensurePanelEl(doc);
  if (!el) return;
  const text = panelLines(state).join('\n');
  if (text !== UI.html) {
    UI.html = text;
    el.textContent = text;
  }
}

export default { id: ID, on: true, onSnapshot, drawWorld, drawHud, panel };
