import { COLORS } from '../tokens.js';

const ID = 'world-goals';
const FLASH_MS = 3000;
const HIST_MAX = 4;
const SHAFT_H = 140;
const SHAFT_W = 16;

const KIND_LABELS = Object.freeze({
  kos: 'Knock out wild Pokemon',
  medals: 'Earn activity medals',
  coop: 'Clear co-op expeditions',
});
const KIND_SHORT = Object.freeze({ kos: 'KOs', medals: 'Medals', coop: 'Co-op' });
const KIND_COLORS = Object.freeze({ kos: COLORS.red, medals: COLORS.gold, coop: COLORS.info });

const P = Object.freeze({
  title: 'World Goals — ] toggles panel',
  rule: 'All living trainers share one campaign goal; complete tiers to reward everyone with 2x EXP, +1 bond and an e orb.',
  spectating: 'World Goals: spectating',
  none: 'No active world goal yet.',
  history: 'History:',
  noHistory: 'No completions yet.',
  complete: 'WORLD GOAL COMPLETE!',
  beacon: 'Beacon at',
  goal: 'WORLD GOAL',
  done: 'done',
  cycle: 'Cycle',
  completed: 'completed',
  active: 'Active:',
  tier: 'Tier',
});

const UI = {
  t: -1,
  id: null,
  g: null,
  d: 0,
  c: 0,
  h: [],
  x: null,
  y: null,
  flashAt: -1e9,
  lastKey: '',
  open: true,
  html: '',
  el: null,
};

function resetUI(sid, snapT) {
  UI.t = snapT;
  UI.id = sid;
  UI.g = null;
  UI.d = 0;
  UI.c = 0;
  UI.h = [];
  UI.x = null;
  UI.y = null;
  UI.flashAt = -1e9;
  UI.lastKey = '';
}

function clearGoal() {
  UI.g = null;
  UI.d = 0;
  UI.c = 0;
  UI.h = [];
  UI.x = null;
  UI.y = null;
  UI.lastKey = '';
}

function hasKind(kind) {
  return typeof kind === 'string' && Object.prototype.hasOwnProperty.call(KIND_LABELS, kind);
}

function intOf(v, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  const i = Math.floor(n);
  return i < 0 ? 0 : i;
}

function coordOf(v) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null;
}

function isPrimitive(v) {
  return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
}

function readGoal(wg) {
  const raw = wg.g;
  if (!Array.isArray(raw) || raw.length !== 3) return null;
  const kind = raw[0];
  const need = Number(raw[1]);
  const prog = Number(raw[2]);
  if (!hasKind(kind)) return null;
  if (!Number.isFinite(need) || need <= 0) return null;
  if (!Number.isFinite(prog) || prog < 0) return null;
  return [kind, need, Math.min(need, prog)];
}

function readHistory(raw) {
  if (!Array.isArray(raw)) return [];
  const rows = [];
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 3) continue;
    const tier = row[0],
      kind = row[1],
      need = row[2];
    if (!isPrimitive(tier) || !isPrimitive(kind) || !isPrimitive(need)) continue;
    rows.push([tier, kind, need]);
  }
  return rows.slice(-HIST_MAX);
}

function pct() {
  if (!UI.g) return 0;
  const need = UI.g[1];
  if (!Number.isFinite(need) || need <= 0) return 0;
  return Math.max(0, Math.min(1, UI.g[2] / need));
}

function labelOf() {
  return UI.g ? KIND_SHORT[UI.g[0]] || UI.g[0] : '';
}

function goalColor() {
  return (UI.g && KIND_COLORS[UI.g[0]]) || COLORS.gold;
}

function goalBorder() {
  return (UI.g && KIND_COLORS[UI.g[0]]) || COLORS.trim;
}

export function onSnapshot(state, f) {
  const snapT = state && state.snap && typeof state.snap.t === 'number' ? state.snap.t : -1;
  const sid = state && state.id != null ? state.id : null;
  if (snapT < UI.t || sid !== UI.id) resetUI(sid, snapT);
  else {
    UI.t = snapT;
    UI.id = sid;
  }

  const wg = f && f[ID];
  if (!wg || typeof wg !== 'object') {
    clearGoal();
    return;
  }

  const goal = readGoal(wg);
  const done = intOf(wg.d, 0);
  const cycle = intOf(wg.c, 0);
  const hist = readHistory(wg.h);
  const bx = coordOf(wg.x);
  const by = coordOf(wg.y);

  if (!goal) {
    UI.g = null;
    UI.d = done;
    UI.c = cycle;
    UI.h = hist;
    UI.x = bx;
    UI.y = by;
    UI.lastKey = '';
    return;
  }

  const key = cycle + '|' + goal[0] + '|' + goal[1] + '|' + (done | 0);
  if (UI.lastKey && key !== UI.lastKey && done > UI.d) {
    UI.flashAt = state && Number.isFinite(state.now) ? state.now : UI.flashAt;
  }
  UI.lastKey = key;
  UI.g = goal;
  UI.d = done;
  UI.c = cycle;
  UI.h = hist;
  UI.x = bx;
  UI.y = by;
}

function drawShaft(ctx, cx, cy) {
  ctx.save();
  try {
    const grad = ctx.createLinearGradient(cx, cy - SHAFT_H, cx, cy);
    grad.addColorStop(0, COLORS.gold);
    grad.addColorStop(1, 'transparent');
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = grad;
    ctx.fillRect(cx - SHAFT_W / 2, cy - SHAFT_H, SHAFT_W, SHAFT_H);
  } finally {
    ctx.restore();
  }
}

function drawRing(ctx, cx, cy, now) {
  const radius = 76 + Math.sin(now / 260) * 8;
  ctx.globalAlpha = 0.75;
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();
}

function drawDot(ctx, cx, cy) {
  ctx.globalAlpha = 1;
  ctx.fillStyle = goalColor();
  ctx.beginPath();
  ctx.arc(cx, cy, 5, 0, Math.PI * 2);
  ctx.fill();
}

function drawBeaconLabel(ctx, cx, cy) {
  const text = labelOf() + ' ' + UI.g[2] + '/' + UI.g[1];
  ctx.globalAlpha = 1;
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3;
  ctx.strokeStyle = COLORS.ink;
  ctx.strokeText(text, cx, cy - 94);
  ctx.fillStyle = COLORS.paper;
  ctx.fillText(text, cx, cy - 94);
}

export function drawWorld(ctx, cam, state) {
  if (!ctx || !state || state.id == null || !state.snap || !UI.g) return;
  ctx.save();
  try {
    if (!Number.isFinite(UI.x) || !Number.isFinite(UI.y)) return;
    const cx = UI.x;
    const cy = UI.y;
    const now = Number.isFinite(state.now) ? state.now : 0;
    drawShaft(ctx, cx, cy);
    drawRing(ctx, cx, cy, now);
    drawDot(ctx, cx, cy);
    drawBeaconLabel(ctx, cx, cy);
  } finally {
    ctx.restore();
  }
}

function drawGoalStrip(ctx, W, H) {
  const sw = Math.min(460, W - 24);
  const sh = 26;
  const sx = (W - sw) / 2;
  const sy = Math.max(10, H - 66);

  ctx.globalAlpha = 1;
  ctx.fillStyle = COLORS.scrim;
  ctx.fillRect(sx, sy, sw, sh);
  ctx.strokeStyle = goalBorder();
  ctx.lineWidth = 2;
  ctx.strokeRect(sx, sy, sw, sh);

  const text = P.goal + ' ' + labelOf() + ' ' + UI.g[2] + '/' + UI.g[1] + ' · ' + P.done + ' ' + UI.d;
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = COLORS.paper;
  ctx.fillText(text, W / 2, sy + 11);
  ctx.fillStyle = goalColor();
  ctx.fillRect(sx, sy + sh - 3, sw * pct(), 3);
}

function drawCompleteFlash(ctx, W) {
  const fw = Math.min(340, W - 24);
  const fh = 28;
  const fx = (W - fw) / 2;
  const fy = 10;

  ctx.globalAlpha = 1;
  ctx.fillStyle = COLORS.scrim;
  ctx.fillRect(fx, fy, fw, fh);
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = 2;
  ctx.strokeRect(fx, fy, fw, fh);
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = COLORS.gold;
  ctx.fillText(P.complete, W / 2, fy + fh / 2 + 1);
}

export function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me) return;
  const W = state.W || (ctx.canvas && ctx.canvas.width) || 0;
  const H = state.H || (ctx.canvas && ctx.canvas.height) || 0;
  if (W < 240) return;

  const now = Number.isFinite(state.now) ? state.now : 0;
  ctx.save();
  try {
    if (UI.g) drawGoalStrip(ctx, W, H);
    if (now - UI.flashAt < FLASH_MS) drawCompleteFlash(ctx, W);
  } finally {
    ctx.restore();
  }
}

export const keys = {
  BracketRight(state) {
    if (!state || !state.me) return false;
    UI.open = !UI.open;
    return true;
  },
};

function ensurePanel() {
  if (typeof document === 'undefined') return null;
  if (UI.el) return UI.el;

  const el = document.createElement('div');
  el.id = 'feat-world-goals';
  el.setAttribute('aria-live', 'polite');
  el.style.cssText =
    'color: ' +
    COLORS.ink +
    ';' +
    ' background: ' +
    COLORS.paper +
    ';' +
    ' border: 2px solid ' +
    COLORS.trim +
    ';' +
    ' padding: 6px 8px;' +
    ' font: 12px sans-serif;' +
    ' border-radius: 4px;' +
    ' max-width: 330px;' +
    ' white-space: pre-line;';

  const host = document.getElementById('hud') || document.body;
  if (host && typeof host.appendChild === 'function') host.appendChild(el);
  UI.el = el;
  UI.html = '';
  return el;
}

function panelText(state) {
  const lines = [P.title, P.rule];
  if (!state || !state.me) {
    lines.push(P.spectating);
    return lines.join('\n');
  }
  if (!UI.g) {
    lines.push(P.none);
    return lines.join('\n');
  }

  lines.push(P.active + ' ' + (KIND_LABELS[UI.g[0]] || UI.g[0]) + ' — ' + UI.g[2] + '/' + UI.g[1]);
  lines.push(P.cycle + ' ' + (UI.c + 1) + ' · ' + P.completed + ' ' + UI.d);
  lines.push(P.history);

  const rows = UI.h.slice().reverse();
  if (!rows.length) {
    lines.push(P.noHistory);
  } else {
    for (let i = 0; i < rows.length && i < HIST_MAX; i++) {
      const row = rows[i];
      const tier = Number(row[0]) || 0;
      const kind = row[1];
      const need = row[2];
      lines.push(i + 1 + '. ' + P.tier + ' ' + (tier + 1) + ': ' + (KIND_SHORT[kind] || kind) + ' x' + need);
    }
  }

  if (Number.isFinite(UI.x) && Number.isFinite(UI.y)) {
    lines.push(P.beacon + ' ' + UI.x + ', ' + UI.y);
  }
  return lines.join('\n');
}

export function panel(state) {
  if (typeof document === 'undefined') return;
  const el = ensurePanel();
  if (!el) return;

  if (!UI.open) {
    if (el.style.display !== 'none') el.style.display = 'none';
    return;
  }
  if (el.style.display !== 'block') el.style.display = 'block';

  const text = panelText(state);
  if (text !== UI.html) {
    UI.html = text;
    el.textContent = text;
  }
}

export default { id: ID, on: true, onSnapshot, drawWorld, drawHud, keys, panel };
