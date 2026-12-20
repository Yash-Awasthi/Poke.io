// Seasonal bounty HUD: top strip with target, progress bar and completion/accept flash.
import { COLORS } from '../../../tokens.js';
import { UI, STRIP_Y, STRIP_H, NEED, FLASH_MS, FLASH_DONE, FLASH_ACCEPT, clamp } from './state.js';

export function reducedMotion() {
  try {
    const ds = typeof document !== 'undefined' && document.documentElement ? document.documentElement.dataset : null;
    if (ds && ds.motion === 'reduce') return true;
    const mm = typeof globalThis !== 'undefined' ? globalThis.matchMedia : null;
    return typeof mm === 'function' && !!mm('(prefers-reduced-motion: reduce)').matches;
  } catch (e) {
    return false;
  }
}

export function textWidth(ctx, text) {
  if (ctx && typeof ctx.measureText === 'function') {
    try {
      const m = ctx.measureText(text);
      if (m && Number.isFinite(m.width)) return m.width;
    } catch (e) {
      return text.length * 7;
    }
  }
  return text.length * 7;
}
export function fitFont(ctx, text, maxW, start, min) {
  let size = start;
  const setSize = () => {
    try {
      ctx.font = 'bold ' + size + 'px system-ui, -apple-system, sans-serif';
    } catch (e) {
      return;
    }
  };
  setSize();
  while (size > min && textWidth(ctx, text) > maxW) {
    size -= 1;
    setSize();
  }
  return size;
}
export function drawText(ctx, text, x, y, maxW, size, color, align) {
  if (typeof ctx.fillText !== 'function') return;
  fitFont(ctx, text, Math.max(20, maxW), size, 9);
  ctx.fillStyle = color;
  ctx.textAlign = align || 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}
export function drawBox(ctx, x, y, w, h, r, fill, stroke, lw) {
  let rounded = false;
  if (typeof ctx.beginPath === 'function' && typeof ctx.roundRect === 'function' && typeof ctx.fill === 'function' && typeof ctx.stroke === 'function') {
    try {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = lw;
      ctx.strokeStyle = stroke;
      ctx.stroke();
      rounded = true;
    } catch (e) {
      rounded = false;
    }
  }
  if (!rounded) {
    if (typeof ctx.fillRect === 'function') {
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, w, h);
    }
    if (typeof ctx.strokeRect === 'function') {
      ctx.lineWidth = lw;
      ctx.strokeStyle = stroke;
      ctx.strokeRect(x, y, w, h);
    }
  }
}

export function drawHudInner(ctx, state) {
  if (!ctx || !state) return;
  if (state.id == null || !state.me || !state.snap || !UI.has) return;
  const canvas = ctx.canvas;
  let W = Number(state.W),
    H = Number(state.H);
  if (!Number.isFinite(W) || W <= 0) {
    W = canvas && Number.isFinite(canvas.clientWidth) && canvas.clientWidth > 0 ? canvas.clientWidth : canvas && Number.isFinite(canvas.width) ? canvas.width : 0;
  }
  if (!Number.isFinite(H) || H <= 0) {
    H = canvas && Number.isFinite(canvas.clientHeight) && canvas.clientHeight > 0 ? canvas.clientHeight : canvas && Number.isFinite(canvas.height) ? canvas.height : 0;
  }
  if (W < 260 || H < 180) return;
  const w = Math.min(450, W - 28),
    h = STRIP_H,
    x = (W - w) / 2,
    y = STRIP_Y;
  const done = !!(UI.my && UI.my.done),
    accepted = !!(UI.my && UI.my.accepted);
  const have = UI.my ? clamp(UI.my.have, 0, 99) : 0;
  const typeText = UI.target.types.join('/');
  let line,
    textColor = COLORS.paper;
  if (done) {
    line = 'BOUNTY ' + UI.target.n + ' COMPLETE';
    textColor = COLORS.green;
  } else if (accepted) {
    line = 'BOUNTY ' + UI.seasonName + ' - ' + UI.target.n + ' [' + typeText + '] ' + have + '/' + NEED;
  } else {
    line = 'BOUNTY ' + UI.seasonName + ' - ' + UI.target.n + ' [' + typeText + '] - READY';
  }
  const saved = typeof ctx.save === 'function' && typeof ctx.restore === 'function';
  if (saved) ctx.save();
  try {
    drawBox(ctx, x, y, w, h, 6, COLORS.toastBg, COLORS.trim, 2);
    drawText(ctx, line, x + w / 2, y + 12, w - 20, 13, textColor, 'center');
    let frac = accepted ? clamp(have / NEED, 0, 1) : 0;
    if (done) frac = 1;
    if (typeof ctx.fillRect === 'function') {
      const bx = x + 10,
        bw = Math.max(0, w - 20),
        by = y + 21,
        bh = 4;
      ctx.fillStyle = COLORS.ink;
      ctx.fillRect(bx, by, bw, bh);
      if (frac > 0) {
        ctx.fillStyle = done ? COLORS.green : COLORS.gold;
        ctx.fillRect(bx, by, bw * frac, bh);
      }
    }
    const now = Number.isFinite(state.now) ? state.now : 0;
    const elapsed = now - UI.flashAt;
    if (UI.flashKind && Number.isFinite(UI.flashAt) && elapsed >= 0 && elapsed < FLASH_MS) {
      const alpha = reducedMotion() ? 1 : clamp(1 - elapsed / FLASH_MS, 0, 1);
      const flashText = UI.flashKind === 'done' ? FLASH_DONE : FLASH_ACCEPT;
      const flashColor = UI.flashKind === 'done' ? COLORS.green : COLORS.gold;
      ctx.globalAlpha = alpha;
      drawText(ctx, flashText, W / 2, y + h + 20, w - 20, 14, flashColor, 'center');
      ctx.globalAlpha = 1;
    }
  } finally {
    if (saved) ctx.restore();
  }
}

export function drawHud(ctx, state) {
  try {
    drawHudInner(ctx, state);
  } catch (e) {
    return;
  }
}
