import { COLORS } from '../../../tokens.js';
import { FLASH_MS, UI, hasOwn, sanitizeEntry } from './model.js';
import { curFor } from './store.js';

export function measureWidth(ctx, text) {
  try {
    if (typeof ctx.measureText === 'function') {
      const m = ctx.measureText(text);
      if (m && typeof m.width === 'number' && Number.isFinite(m.width)) return m.width;
    }
  } catch {}
  return String(text).length * 6;
}

export function reducedMotion() {
  try {
    const doc = typeof document !== 'undefined' ? document : null;
    const ds = doc ? (doc.documentElement && doc.documentElement.dataset) || (doc.body && doc.body.dataset) : null;
    if (ds) {
      if (ds.motion === 'reduce' || ds.pkmotion === 'reduce' || ds.reducedMotion === '1' || ds.reducedMotion === 'true' || ds.reduceMotion === '1') return true;
    }
    if (typeof globalThis !== 'undefined' && typeof globalThis.matchMedia === 'function') {
      return !!globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
  } catch {}
  return false;
}

export function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me || !state.snap || !UI.key) return;
  try {
    const W = typeof state.W === 'number' && Number.isFinite(state.W) ? state.W : ctx.canvas && Number.isFinite(ctx.canvas.width) ? ctx.canvas.width : 0;
    const H = typeof state.H === 'number' && Number.isFinite(state.H) ? state.H : ctx.canvas && Number.isFinite(ctx.canvas.height) ? ctx.canvas.height : 0;
    if (!(W >= 260) || !(H >= 160)) return;

    const entry = hasOwn(UI.entries, UI.key) ? sanitizeEntry(UI.entries[UI.key]) : curFor(state);
    const x = 10;
    const y = H - 132;
    const w = 190;
    const h = 24;
    const now = typeof state.now === 'number' && Number.isFinite(state.now) ? state.now : 0;
    const age = now - UI.restoredFlashAt;
    const flash = age >= 0 && age < FLASH_MS;
    const C = COLORS || {};
    const kept = `KEPT ${entry.d.length}s ${entry.r.length}r ${entry.m.length}m`;

    ctx.save();
    try {
      ctx.fillStyle = C.toastBg || 'rgba(43, 35, 56, 0.94)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = C.trim || '#b5810c';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      ctx.font = 'bold 10px system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillStyle = C.paper || '#fffdf6';
      ctx.fillText(kept, x + 8, y + h / 2 + 0.5);
      if (flash) {
        const reduced = reducedMotion();
        ctx.globalAlpha = reduced ? 1 : Math.max(0, 1 - age / FLASH_MS);
        ctx.fillStyle = C.green || '#4fc46a';
        const label = 'KEEP RESTORED';
        const kw = measureWidth(ctx, kept);
        const fw = measureWidth(ctx, label);
        if (kw + 12 + fw <= w - 16) {
          ctx.textAlign = 'right';
          ctx.fillText(label, x + w - 8, y + h / 2 + 0.5);
        } else {
          ctx.textAlign = 'left';
          ctx.fillText(label, x + 8, y - 6);
        }
      }
    } catch {
    } finally {
      try {
        ctx.restore();
      } catch {}
    }
  } catch {}
}
