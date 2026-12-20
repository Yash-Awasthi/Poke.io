import { ID, FRONT_COOLDOWN, PARTICLE_COUNT, PARTICLE_CAP, HUD_X, HUD_Y, HUD_W, HUD_H, BAR_X, BAR_Y, BAR_W, BAR_H, KINDS, clamp01 } from './state.js';
import { visibleFronts, paintDisc, PAINTERS } from './draw.js';

export function onSnapshot(state, f) {
  if (!state || state.snap == null) {
    this.fr = [];
    this.v = null;
    return;
  }
  const sources = [f, state.f, state.snap?.f];
  let frag = null;
  for (const bag of sources) {
    if (!bag) continue;
    const hit = bag[ID] || (Array.isArray(bag.fr) ? bag : null);
    if (hit) {
      frag = hit;
      break;
    }
  }
  this.fr = frag?.fr || [];
  this.v = frag?.v?.[state.id] || null;
}

export function drawWorld(ctx, cam, state) {
  if (!ctx) return;
  const fronts = visibleFronts(this.fr, cam);
  if (!fronts.length) return;
  const now = Number.isFinite(state?.now) ? state.now : 0;
  const prevAlpha = ctx.globalAlpha;
  ctx.save();
  let remaining = PARTICLE_CAP;
  for (const f of fronts) {
    const kind = KINDS[f.k];
    const paint = PAINTERS[f.k];
    if (!kind || !paint) continue;
    ctx.globalAlpha = 1;
    paintDisc(ctx, f, kind);
    if (remaining <= 0) continue;
    const count = Math.min(PARTICLE_COUNT, remaining);
    paint(ctx, f, kind, now, count);
    remaining -= count;
  }
  ctx.globalAlpha = prevAlpha;
  ctx.restore();
}

export function drawHud(ctx, state) {
  const v = this.v;
  const kind = v && v.k ? KINDS[v.k] : null;
  if (!ctx || !kind) return;
  const raw = Number(v.c);
  const c = Number.isFinite(raw) ? Math.max(0, raw) : 0;
  const ready = 1 - clamp01(c / FRONT_COOLDOWN);
  const prevAlpha = ctx.globalAlpha;
  ctx.save();

  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(18,20,30,0.72)';
  ctx.fillRect(HUD_X, HUD_Y, HUD_W, HUD_H);

  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1;
  ctx.strokeRect(HUD_X + 0.5, HUD_Y + 0.5, HUD_W - 1, HUD_H - 1);

  ctx.fillStyle = kind.hex;
  ctx.fillRect(HUD_X, HUD_Y, 3, HUD_H);

  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillRect(BAR_X, BAR_Y, BAR_W, BAR_H);
  ctx.fillStyle = kind.hex;
  ctx.fillRect(BAR_X, BAR_Y, BAR_W * ready, BAR_H);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = '600 12px sans-serif';
  ctx.fillStyle = '#f4f7fb';
  ctx.fillText(kind.label, HUD_X + 10, HUD_Y + 14);

  if (c > 0) {
    ctx.textAlign = 'right';
    ctx.font = '11px sans-serif';
    ctx.fillStyle = 'rgba(244,247,251,0.82)';
    ctx.fillText(`next in ${Math.ceil(c)}s`, HUD_X + HUD_W - 8, HUD_Y + 14);
  }

  ctx.globalAlpha = prevAlpha;
  ctx.restore();
}

export const keys = {
  Period(state, ev) {
    if (!state || typeof state.send !== 'function') return false;
    state.send({ f: ID, act: 'forecast' });
    return true;
  },
};
