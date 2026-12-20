import { COLORS } from '../../../tokens.js';
import { UI, incoming, outgoing, newest, rowName } from './model.js';

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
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

function drawBubble(ctx, x, y) {
  const w = 18,
    h = 14;
  const bx = x - w / 2,
    by = y - h / 2;
  ctx.save();
  try {
    ctx.globalAlpha = 1;
    ctx.fillStyle = COLORS.gold;
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x - 3, by + h - 0.5);
    ctx.lineTo(x, by + h + 4);
    ctx.lineTo(x + 3, by + h - 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    roundRectPath(ctx, bx, by, w, h, 4);
    ctx.fill();
    ctx.stroke();
  } finally {
    ctx.restore();
  }
}

function drawHourglass(ctx, x, y) {
  ctx.save();
  try {
    ctx.globalAlpha = 1;
    ctx.fillStyle = COLORS.info;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(x - 5, y + s * 7);
      ctx.lineTo(x + 5, y + s * 7);
      ctx.lineTo(x, y);
      ctx.closePath();
      ctx.fill();
    }
  } finally {
    ctx.restore();
  }
}

export function drawWorld(ctx, cam, state) {
  if (!ctx || state?.id == null || !state.snap || !Array.isArray(state.snap.p)) return;
  const byId = new Map();
  for (const r of state.snap.p) if (r && r.id != null) byId.set(r.id, r);
  const now = Number(state.now) || 0;
  ctx.save();
  try {
    for (const o of UI.offers.slice(0, 6)) {
      if (!Array.isArray(o) || o.length < 6) continue;
      const a = byId.get(o[1]);
      const b = byId.get(o[2]);
      if (!a || !b) continue;
      if (!Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(b.x) || !Number.isFinite(b.y)) continue;
      ctx.globalAlpha = 0.5 + 0.2 * Math.sin(now / 250);
      ctx.strokeStyle = COLORS.info;
      ctx.lineWidth = 2;
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      const ar = Number(a.r) || 0;
      const br = Number(b.r) || 0;
      if (o[2] === state.id) {
        ctx.globalAlpha = 0.6 + 0.35 * Math.sin(now / 180);
        ctx.strokeStyle = COLORS.gold;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(a.x, a.y, ar + 14, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
        drawBubble(ctx, a.x, a.y - ar - 26);
      }
      if (o[1] === state.id) drawHourglass(ctx, b.x, b.y - br - 26);
    }
  } finally {
    ctx.restore();
  }
}

function stripBox(ctx, W, fill, stroke) {
  const sw = Math.min(420, W - 24),
    sh = 26;
  const x = Math.round((W - sw) / 2),
    y = 62;
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, sw, sh);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, sw - 1, sh - 1);
  return { x, y, sw, sh };
}

export function drawHud(ctx, state) {
  if (!ctx || state?.id == null || !state.me) return;
  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  if (W < 240) return;
  const now = Number(state.now) || 0;
  const inc = newest(incoming(state));
  const out = newest(outgoing(state));
  ctx.save();
  try {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '12px sans-serif';
    if (inc) {
      const box = stripBox(ctx, W, COLORS.scrim, COLORS.gold);
      ctx.fillStyle = COLORS.paper;
      const label = `${rowName(state, inc[1])} offers ${inc[3] ? 'partner ' : 'item '}${inc[5]} — [ accept / \\ decline  (${inc[4]}s)`;
      ctx.fillText(label, box.x + 10, box.y + box.sh / 2 + 1);
    } else if (out) {
      const box = stripBox(ctx, W, COLORS.scrim, COLORS.info);
      ctx.fillStyle = COLORS.info;
      const label = `Waiting for ${rowName(state, out[2])} · ${out[4]}s · Shift+\\ cancel`;
      ctx.fillText(label, box.x + 10, box.y + box.sh / 2 + 1);
      if (now - UI.sentAt < 900) {
        const tw = typeof ctx.measureText === 'function' ? Number(ctx.measureText(label)?.width) || 0 : 0;
        ctx.fillStyle = COLORS.green;
        ctx.fillText('Sent!', box.x + 16 + tw, box.y + box.sh / 2 + 1);
      }
    }
    if (UI.done > 0 || UI.offers.length > 0) {
      const bx = 12,
        by = H - 202,
        bw = 230,
        bh = 20;
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = COLORS.trim;
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
      ctx.fillStyle = COLORS.paper;
      ctx.fillText(`Trades confirmed: ${UI.done}`, bx + 8, by + bh / 2 + 1);
    }
  } finally {
    ctx.restore();
  }
}
