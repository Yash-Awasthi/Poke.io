// Idle cadence client cue: draws a small additive motion marker above entities whose status or
// low HP slows or freezes their idle rhythm. Token colours only, no sends, no state mutation.
import { COLORS, rgba as rgbaCss } from '../tokens.js';
import { cadenceFor, phaseFor, statusTintMode } from '../../../shared/features/idle-cadence.js';

const ID = 'idle-cadence';
const PANEL_ID = 'feat-idle-cadence';
const MAX_ENTITIES = 48;
const LEGEND = 'Motion cues: frozen = still, sleep/paralysis/low HP = slow, normal = full rhythm.';
const REDUCED_LINE = 'Reduced motion uses a static pose.';
const TOKEN = Object.freeze({
  burn: 'red',
  poison: 'purple',
  paralysis: 'gold',
  sleep: 'muted',
  freeze: 'info',
});
const UI = { el: null, html: '', hidden: null };

function reducedMotion(state) {
  const m = state && state.settings ? state.settings.motion : undefined;
  if (m === false || m === 0) return true;
  try {
    if (typeof globalThis.matchMedia === 'function') {
      const q = globalThis.matchMedia('(prefers-reduced-motion: reduce)');
      if (q && q.matches === true) return true;
    }
  } catch {
    /* no media query support */
  }
  return false;
}

function hpRatioOf(p) {
  return Number.isFinite(p.hp) && Number.isFinite(p.mh) && p.mh > 0 ? Math.max(0, Math.min(1, p.hp / p.mh)) : 1;
}

function colorOf(status, hpRatio, cad) {
  const st = typeof status === 'string' ? status.trim().toLowerCase() : '';
  const key = TOKEN[st] || (cad === 0.5 && hpRatio <= 0.25 ? 'hpLow' : 'ink');
  return COLORS[key] || COLORS.ink;
}

function strokeLine(ctx, x1, y1, x2, y2, color, width) {
  if (typeof ctx.beginPath !== 'function' || typeof ctx.moveTo !== 'function' || typeof ctx.lineTo !== 'function' || typeof ctx.stroke !== 'function') {
    return;
  }
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = rgbaCss(color, 1);
  ctx.lineWidth = Math.max(1, Math.min(3, width));
  ctx.stroke();
}

function strokeRing(ctx, x, y, r, color, width, alpha) {
  if (typeof ctx.beginPath !== 'function' || typeof ctx.arc !== 'function' || typeof ctx.stroke !== 'function') {
    return;
  }
  ctx.beginPath();
  ctx.arc(x, y, r, -Math.PI * 0.75, -Math.PI * 0.25);
  ctx.strokeStyle = rgbaCss(color, Math.max(0, Math.min(1, alpha)));
  ctx.lineWidth = Math.max(1, Math.min(2, width));
  ctx.stroke();
}

function drawCue(ctx, p, cad, mode, now, hpRatio) {
  const r = Math.max(0, p.r);
  const color = colorOf(p.s, hpRatio, cad);
  const phase = cad > 0 ? phaseFor(cad, now, p.id) : 0;
  const bob = cad > 0 ? phase * r * 0.18 : 0;
  const top = p.y - r - Math.max(4, r * 0.35);
  const baseY = top + bob;
  const tick = Math.max(2, Math.min(5, r * 0.16));
  const gap = Math.max(1.5, Math.min(4, r * 0.12));
  if (mode === 'static') {
    strokeLine(ctx, p.x, baseY, p.x, baseY - tick, color, 1.5);
  } else {
    strokeLine(ctx, p.x - gap, baseY, p.x - gap, baseY - tick, color, 1.5);
    strokeLine(ctx, p.x + gap, baseY, p.x + gap, baseY - tick, color, 1.5);
  }
  if (mode === 'pulse' && cad > 0) {
    const ringR = r + Math.max(3, Math.min(9, r * 0.22));
    strokeRing(ctx, p.x, p.y, ringR, color, r * 0.08, 0.5 + 0.5 * phase);
  }
}

function candidates(rows, state) {
  const me = state.me && typeof state.me === 'object' ? state.me : null;
  const hasMe = !!me && Number.isFinite(me.x) && Number.isFinite(me.y);
  const list = [];
  for (let i = 0; i < rows.length; i++) {
    const p = rows[i];
    if (!p || typeof p !== 'object' || p.d) continue;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.r)) continue;
    const dist = hasMe ? Math.hypot(p.x - me.x, p.y - me.y) : i;
    list.push({ p, dist, i });
  }
  if (hasMe) list.sort((a, b) => a.dist - b.dist || a.i - b.i);
  return list.slice(0, MAX_ENTITIES);
}

export function drawWorld(ctx, cam, state) {
  if (!ctx || typeof ctx.arc !== 'function' || typeof ctx.fill !== 'function') return;
  if (!state || state.menu || state.replay || !state.inGame) return;
  const rows = state.snap && Array.isArray(state.snap.p) ? state.snap.p : null;
  if (!rows) return;
  const reduced = reducedMotion(state);
  const now = Number.isFinite(state.now) ? state.now : 0;
  const list = candidates(rows, state);
  const canSave = typeof ctx.save === 'function' && typeof ctx.restore === 'function';
  if (canSave) ctx.save();
  try {
    for (const item of list) {
      const p = item.p;
      try {
        const hpRatio = hpRatioOf(p);
        const cad = cadenceFor(p.s, hpRatio, reduced);
        const mode = statusTintMode(p.s);
        if (cad === 1 && mode === 'none') continue;
        drawCue(ctx, p, cad, mode, now, hpRatio);
      } catch {
        /* a malformed row never breaks the frame */
      }
    }
  } finally {
    if (canSave) ctx.restore();
  }
}

function ensurePanel() {
  if (typeof document === 'undefined' || !document) return null;
  if (UI.el && UI.el.parentNode) return UI.el;
  let el = null;
  try {
    if (typeof document.getElementById === 'function') el = document.getElementById(PANEL_ID);
    if (!el && typeof document.createElement === 'function') el = document.createElement('div');
  } catch {
    return null;
  }
  if (!el) return null;
  el.id = PANEL_ID;
  if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
  if (el.style) {
    el.style.cssText = `color: ${COLORS.ink}; background: ${COLORS.paper}; border: 2px solid ${COLORS.trim}; ` + 'padding: 4px 8px; font: 11px sans-serif; border-radius: 4px; pointer-events: none;';
  }
  if (!el.parentNode) {
    let host = null;
    try {
      host = typeof document.getElementById === 'function' ? document.getElementById('hud') : null;
    } catch {
      host = null;
    }
    host = host || document.body || null;
    if (!host || typeof host.appendChild !== 'function') return null;
    host.appendChild(el);
  }
  UI.el = el;
  return el;
}

function visibleRows(state) {
  const rows = state && state.snap && Array.isArray(state.snap.p) ? state.snap.p : null;
  if (!rows) return [];
  const out = [];
  for (const p of rows) {
    if (!p || typeof p !== 'object' || p.d) continue;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    out.push(p);
  }
  return out;
}

export function panel(state) {
  if (typeof document === 'undefined' || !document) return;
  const el = ensurePanel();
  if (!el) return;
  const rows = visibleRows(state);
  const hidden = !state || !!state.menu || !!state.replay || !state.inGame || rows.length === 0;
  if (UI.hidden !== hidden) {
    UI.hidden = hidden;
    el.hidden = hidden;
    if (typeof el.setAttribute === 'function') el.setAttribute('aria-hidden', hidden ? 'true' : 'false');
  }
  let next = '';
  if (!hidden) {
    const reduced = reducedMotion(state);
    let frozen = 0;
    let slow = 0;
    for (const p of rows) {
      const cad = cadenceFor(p.s, hpRatioOf(p), reduced);
      if (cad === 0) frozen++;
      else if (cad === 0.5) slow++;
    }
    next = `Idle Cadence\n${LEGEND}\n${REDUCED_LINE}\nVisible: ${frozen} frozen, ${slow} slow`;
  }
  if (UI.html !== next) {
    UI.html = next;
    if (el.textContent !== next) el.textContent = next;
  }
}

const idleCadence = { id: ID, on: true, drawWorld, panel };

export default idleCadence;
