// Client feature: courier parcel board, target marker, direction guide and HUD badge.
// Shared feature id: 'courier-tales'. Reads the state.f['courier-tales'] fragment (card 8-2a).
import { compassDir } from '/shared/story.js';
import { COLORS } from '../tokens.js';

const FID = 'courier-tales';
const LEGS = 3,
  LEG_SECS = 150,
  LOW_SECS = 30;
const RING_RADIUS = 120,
  RING_LINE = 3,
  RING_DASH = [10, 8];
const FLAG_OFFSET = 40,
  POLE_HEIGHT = 26,
  FLAG_WIDTH = 18,
  FLAG_DROP = 12;
const ARROW_MIN = 130,
  ARROW_RADIUS = 7,
  ARROW_PAD = 34,
  PACE = 32;
const HUD_X = 12,
  HUD_BOTTOM = 176,
  BADGE_W = 300,
  BADGE_H = 22;
const HINT_W = 260,
  HINT_H = 20,
  PROGRESS_W = 288,
  PROGRESS_H = 4;
const PANEL_MAX = 300,
  NAME_MAX = 24,
  TAU = Math.PI * 2;

const UI = { t: -1, id: null, row: null, html: '', el: null };
let stateRef = null;
let dom = null;

function clamp01(v) {
  if (!Number.isFinite(v)) return 0;
  if (v <= 0) return 0;
  if (v >= 1) return 1;
  return v;
}

function numOr(v, fallback) {
  return Number.isFinite(v) ? v : fallback;
}

function clipName(v) {
  const s = String(v ?? '');
  return s.length > NAME_MAX ? s.slice(0, NAME_MAX) : s;
}

function syncWorld(state) {
  const id = state?.id ?? null;
  const snap = state?.snap;
  const t = Number.isFinite(snap?.t) ? snap.t : null;
  const newWorld = t != null && t < UI.t;
  const newPlayer = id !== UI.id;
  if (newWorld || newPlayer) {
    UI.t = t ?? -1;
    UI.id = id;
    UI.row = null;
    UI.html = '';
    return;
  }
  if (t != null && t > UI.t) UI.t = t;
}

function parseRow(f, id) {
  if (id == null) return null;
  const list = f?.[FID]?.r;
  if (!Array.isArray(list)) return null;
  for (const r of list) {
    if (!Array.isArray(r) || r[0] !== id) continue;
    return {
      step: numOr(r[1], -1),
      chains: numOr(r[2], 0),
      tLeft: numOr(r[3], 0),
      tx: numOr(r[4], 0),
      ty: numOr(r[5], 0),
      targetName: clipName(r[6]),
      fromName: clipName(r[7]),
    };
  }
  return null;
}

function ownP(state) {
  if (!state || state.id == null) return null;
  const list = state.snap?.p;
  if (!Array.isArray(list)) return null;
  for (const p of list) {
    if (p && p.id === state.id) return p;
  }
  return null;
}

function activeRow(row) {
  return !!row && Number.isFinite(row.step) && row.step >= 0;
}

function targetValid(row) {
  return activeRow(row) && Number.isFinite(row.tx) && Number.isFinite(row.ty);
}

function onSnapshot(state, f) {
  try {
    if (!state || typeof state !== 'object') return;
    syncWorld(state);
    const bag = f && typeof f === 'object' ? f : state.f;
    UI.row = parseRow(bag, state.id ?? null);
  } catch {
    UI.row = null;
  }
}

function drawRing(ctx, tx, ty) {
  ctx.setLineDash(RING_DASH);
  ctx.lineWidth = RING_LINE;
  ctx.strokeStyle = COLORS.gold;
  ctx.beginPath();
  ctx.arc(tx, ty, RING_RADIUS, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawFlag(ctx, x, topY) {
  ctx.setLineDash([]);
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = RING_LINE;
  ctx.beginPath();
  ctx.moveTo(x, topY);
  ctx.lineTo(x, topY + POLE_HEIGHT);
  ctx.stroke();
  ctx.fillStyle = COLORS.gold;
  ctx.beginPath();
  ctx.moveTo(x, topY);
  ctx.lineTo(x + FLAG_WIDTH, topY + FLAG_DROP / 2);
  ctx.lineTo(x, topY + FLAG_DROP);
  ctx.closePath();
  ctx.fill();
}

function drawFlagLabel(ctx, name, x, topY) {
  const label = clipName(name);
  if (!label) return;
  ctx.setLineDash([]);
  ctx.font = '11px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.lineWidth = 3;
  ctx.strokeStyle = COLORS.ink;
  ctx.strokeText(label, x, topY - 4);
  ctx.fillStyle = COLORS.paper;
  ctx.fillText(label, x, topY - 4);
}

function drawArrow(ctx, meRow, tx, ty) {
  const dx = tx - meRow.x;
  const dy = ty - meRow.y;
  const dist = Math.hypot(dx, dy);
  if (!(dist > ARROW_MIN)) return;
  const ang = Math.atan2(dy, dx);
  const cos = Math.cos(ang),
    sin = Math.sin(ang);
  const radius = numOr(meRow.r, 0) + ARROW_PAD;
  const ax = meRow.x + cos * radius;
  const ay = meRow.y + sin * radius;
  const bx = ax - cos * ARROW_RADIUS;
  const by = ay - sin * ARROW_RADIUS;
  const px = -sin * ARROW_RADIUS * 0.75;
  const py = cos * ARROW_RADIUS * 0.75;
  ctx.setLineDash([]);
  ctx.fillStyle = COLORS.gold;
  ctx.beginPath();
  ctx.moveTo(ax + cos * ARROW_RADIUS, ay + sin * ARROW_RADIUS);
  ctx.lineTo(bx + px, by + py);
  ctx.lineTo(bx - px, by - py);
  ctx.closePath();
  ctx.fill();
}

function drawWorld(ctx, cam, state) {
  if (!ctx || !state) return;
  if (state.id == null || !state.snap?.p) return;
  const meRow = ownP(state);
  if (!meRow || meRow.d === 1) return;
  try {
    ctx.save();
    const row = UI.row;
    if (targetValid(row)) {
      const tx = row.tx;
      const ty = row.ty;
      drawRing(ctx, tx, ty);
      drawFlag(ctx, tx, ty - FLAG_OFFSET);
      drawFlagLabel(ctx, row.targetName, tx, ty - FLAG_OFFSET);
      if (Number.isFinite(meRow.x) && Number.isFinite(meRow.y)) {
        drawArrow(ctx, meRow, tx, ty);
      }
    }
  } catch {
    /* drawing is best-effort; never break the frame */
  } finally {
    try {
      ctx.restore();
    } catch {
      /* ignore stub contexts */
    }
  }
}

function parcelGuide(state, row) {
  const p = ownP(state);
  let dx = NaN;
  let dy = NaN;
  if (p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(row.tx) && Number.isFinite(row.ty)) {
    dx = row.tx - p.x;
    dy = row.ty - p.y;
  }
  const dist = Number.isFinite(dx) && Number.isFinite(dy) ? Math.hypot(dx, dy) : NaN;
  return {
    dir: compassDir(dx, dy),
    paces: Number.isFinite(dist) ? Math.round(dist / PACE) : 0,
  };
}

function drawBadge(ctx, state, row, H) {
  const guide = parcelGuide(state, row);
  const x = HUD_X;
  const y = H - HUD_BOTTOM;
  const label = `PARCEL ${row.targetName} · leg ${row.step + 1}/${LEGS} · ${row.tLeft}s · ${guide.dir} ${guide.paces}`;
  ctx.setLineDash([]);
  ctx.fillStyle = COLORS.scrim;
  ctx.fillRect(x, y, BADGE_W, BADGE_H);
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = COLORS.paper;
  ctx.fillText(label, x + 8, y + BADGE_H / 2);
  const k = clamp01((LEG_SECS - row.tLeft) / LEG_SECS);
  const barY = y + BADGE_H + 2;
  ctx.fillStyle = COLORS.muted;
  ctx.fillRect(x, barY, PROGRESS_W, PROGRESS_H);
  ctx.fillStyle = row.tLeft <= LOW_SECS ? COLORS.red : COLORS.gold;
  ctx.fillRect(x, barY, PROGRESS_W * k, PROGRESS_H);
}

function drawHint(ctx, town, H) {
  const x = HUD_X;
  const y = H - HUD_BOTTOM;
  const label = `PARCEL? press . to accept (${town})`;
  ctx.setLineDash([]);
  ctx.fillStyle = COLORS.scrim;
  ctx.fillRect(x, y, HINT_W, HINT_H);
  ctx.fillStyle = COLORS.green;
  ctx.fillRect(x, y, 4, HINT_H);
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = COLORS.paper;
  ctx.fillText(label, x + 10, y + HINT_H / 2);
}

function drawHud(ctx, state) {
  if (!ctx || !state) return;
  if (state.id == null || !state.me) return;
  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  if (W < 200) return;
  try {
    ctx.save();
    const row = UI.row;
    if (activeRow(row)) {
      drawBadge(ctx, state, row, H);
    } else if (state.me.town && !state.me.dead) {
      drawHint(ctx, state.me.town, H);
    }
  } catch {
    /* drawing is best-effort; never break the frame */
  } finally {
    try {
      ctx.restore();
    } catch {
      /* ignore stub contexts */
    }
  }
}

const keys = {
  Period(state, ev) {
    if (!state?.send || !state?.me || state.me.dead) return false;
    state.send({ f: FID, op: ev?.shiftKey ? 'abandon' : 'accept' });
    return true;
  },
};

function panelText(state) {
  const me = state?.me ?? null;
  if (!me) return 'Courier tales: spectating';
  const row = UI.row;
  if (activeRow(row)) {
    return `Parcel to ${row.targetName} (from ${row.fromName}) — leg ${row.step + 1}/${LEGS}, ${row.tLeft}s left`;
  }
  if (me.town) return `Courier board in ${me.town}: press . or Accept.`;
  const chains = Number.isFinite(row?.chains) ? row.chains : 0;
  return `Courier board: ${chains} chains delivered. More boards are in town.`;
}

function sendPanel(op) {
  const s = stateRef;
  if (!s?.send || !s?.me) return;
  try {
    s.send({ f: FID, op });
  } catch {
    /* ignore send failures */
  }
}

function styleButton(btn) {
  Object.assign(btn.style, {
    background: COLORS.surface || COLORS.paper,
    color: COLORS.ink,
    border: `1px solid ${COLORS.trim}`,
    padding: '2px 6px',
    marginRight: '4px',
    cursor: 'pointer',
  });
}

function makeButton(doc, label, aria, op) {
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.textContent = label;
  btn.setAttribute('aria-label', aria);
  styleButton(btn);
  btn.addEventListener('mousedown', ev => {
    if (typeof ev?.preventDefault === 'function') ev.preventDefault();
  });
  btn.addEventListener('click', () => sendPanel(op));
  return btn;
}

function makePanel() {
  if (typeof document === 'undefined') return null;
  const host = document.getElementById('hud') || document.body;
  if (!host) return null;
  const doc = document;
  const el = doc.createElement('div');
  el.id = 'feat-courier-tales';
  el.setAttribute('aria-live', 'polite');
  Object.assign(el.style, {
    color: COLORS.ink,
    background: COLORS.paper,
    border: `2px solid ${COLORS.trim}`,
    padding: '4px 8px',
    font: '12px sans-serif',
    borderRadius: '4px',
    maxWidth: PANEL_MAX + 'px',
  });
  const text = doc.createElement('div');
  text.className = 'ct-text';
  text.style.whiteSpace = 'pre-line';
  text.style.marginBottom = '4px';
  const accept = makeButton(doc, 'Accept', 'Accept courier parcel', 'accept');
  const check = makeButton(doc, 'Check', 'Inspect courier parcel or town board', 'inspect');
  el.appendChild(text);
  el.appendChild(accept);
  el.appendChild(check);
  host.appendChild(el);
  UI.el = el;
  dom = { text, accept, check, disabled: null };
  return el;
}

function panel(state) {
  const s = state && typeof state === 'object' ? state : null;
  stateRef = s;
  if (typeof document === 'undefined') return;
  try {
    if (!UI.el && !makePanel()) return;
    if (!dom) return;
    const text = panelText(s);
    if (text !== UI.html) {
      UI.html = text;
      dom.text.textContent = text;
    }
    const disabled = !s?.me;
    if (disabled !== dom.disabled) {
      dom.disabled = disabled;
      dom.accept.disabled = disabled;
      dom.check.disabled = disabled;
    }
  } catch {
    /* DOM-less smoke or stub document */
  }
}

export default {
  id: FID,
  on: true,
  onSnapshot,
  drawWorld,
  drawHud,
  keys,
  panel,
};
