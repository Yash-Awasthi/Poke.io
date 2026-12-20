import { CULL_DISTANCE, rgba } from './state.js';

export function visibleFronts(fr, cam) {
  const out = [];
  if (!Array.isArray(fr)) return out;
  const cx = Number.isFinite(cam?.x) ? cam.x : 0;
  const cy = Number.isFinite(cam?.y) ? cam.y : 0;
  for (const f of fr) {
    if (!f || !Number.isFinite(f.x) || !Number.isFinite(f.y)) continue;
    if (!Number.isFinite(f.r) || f.r <= 0) continue;
    if (Math.hypot(f.x - cx, f.y - cy) > CULL_DISTANCE) continue;
    out.push(f);
  }
  return out;
}

export function paintDisc(ctx, f, kind) {
  const g = ctx.createRadialGradient(f.x, f.y, f.r * 0.2, f.x, f.y, f.r);
  g.addColorStop(0, rgba(kind, 0.1));
  g.addColorStop(1, rgba(kind, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
  ctx.fill();
}

export function particleAt(f, now, i) {
  const angle = i * 0.785 + now / (700 + i * 37);
  const dist = (i * 53 + (now / 9) * (1 + (i % 3))) % f.r;
  return {
    x: f.x + Math.cos(angle) * dist,
    y: f.y + Math.sin(angle) * dist,
  };
}

export function paintRain(ctx, f, kind, now, count) {
  ctx.strokeStyle = kind.hex;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.78;
  for (let i = 0; i < count; i++) {
    const p = particleAt(f, now, i);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x, p.y + 6);
    ctx.stroke();
  }
}

export function paintSun(ctx, f, kind, now, count) {
  ctx.fillStyle = kind.hex;
  ctx.globalAlpha = 0.86;
  for (let i = 0; i < count; i++) {
    const p = particleAt(f, now, i);
    const rise = (now / 18 + i * 7) % 26;
    ctx.beginPath();
    ctx.arc(p.x, p.y - rise, 2, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function paintSand(ctx, f, kind, now, count) {
  ctx.strokeStyle = kind.hex;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.7;
  for (let i = 0; i < count; i++) {
    const p = particleAt(f, now, i);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + 9, p.y);
    ctx.stroke();
  }
}

export function paintSnow(ctx, f, kind, now, count) {
  ctx.fillStyle = kind.hex;
  ctx.globalAlpha = 0.9;
  for (let i = 0; i < count; i++) {
    const p = particleAt(f, now, i);
    const fall = (now / 25 + i * 9) % 40;
    ctx.beginPath();
    ctx.arc(p.x, p.y + fall, 2, 0, Math.PI * 2);
    ctx.fill();
  }
}

export const PAINTERS = Object.freeze({
  rain: paintRain,
  sun: paintSun,
  sand: paintSand,
  snow: paintSnow,
});
