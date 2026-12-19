// Client feature: sky omens (requirement 19). Renders world visuals for the shared
// `sky-omens` feature, a top-centre HUD banner with countdown, a geyser proximity pill,
// the forecast panel and the Backquote forecast request.
import { REGIONS } from '/shared/regions.js';
import { COLORS } from '../tokens.js';

const OMEN_NAMES = Object.freeze(['Aurora', 'Duststorm', 'Geyser']);
const GEYSER_R = 90;
const TWO_PI = Math.PI * 2;

// Module cache shared by the hooks. `t`/`id` track the world, `o`/`n`/`g`/`h` mirror the
// latest shared fragment, `html`/`el` back the DOM panel and `reduced` caches motion policy.
const UI = { t: -1, id: null, o: null, n: 0, g: null, h: [], html: '', el: null, reduced: null };

function resetWorld(id, t) {
  UI.id = id;
  UI.o = null;
  UI.n = 0;
  UI.g = null;
  UI.h = [];
  UI.html = '';
  UI.t = t;
}

function reducedMotion() {
  if (UI.reduced !== null) return UI.reduced;
  try {
    UI.reduced =
      typeof window !== 'undefined' && window.matchMedia
        ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
        : false;
  } catch {
    UI.reduced = false;
  }
  return UI.reduced;
}

function omenIndex(v) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 2 ? n : -1;
}

function copyOmen(raw) {
  if (!Array.isArray(raw) || raw.length < 4) return null;
  const k = omenIndex(raw[0]);
  const r = Number(raw[1]);
  if (k < 0 || !Number.isFinite(r)) return null;
  const ph = Number(raw[2]) === 1 ? 1 : 0;
  const tRaw = Number(raw[3]);
  const t = Number.isFinite(tRaw) ? Math.max(0, Math.round(tRaw)) : 0;
  return [k, Math.max(0, Math.trunc(r)), ph, t];
}

function copyGeyser(raw) {
  if (!Array.isArray(raw) || raw.length < 2) return null;
  const x = Number(raw[0]);
  const y = Number(raw[1]);
  return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
}

function copyHistory(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const v of raw) {
    const k = omenIndex(v);
    if (k >= 0) out.push(k);
  }
  return out.slice(-3);
}

function regionName(r) {
  const row = REGIONS && REGIONS[r];
  return (row && row.n) || 'the wilds';
}

function onSnapshot(state, f) {
  try {
    const s = state || {};
    const snap = s.snap;
    const id = s.id != null ? s.id : null;
    const t = snap && Number.isFinite(snap.t) ? snap.t : null;
    const worldChanged = t !== null && t < UI.t;
    if (id !== UI.id || worldChanged) resetWorld(id, t !== null ? t : -1);
    if (t !== null) UI.t = t;
    const frag = f && typeof f === 'object' ? f['sky-omens'] : null;
    const src =
      frag && typeof frag === 'object' ? frag : s.f && s.f['sky-omens'] && typeof s.f['sky-omens'] === 'object' ? s.f['sky-omens'] : {};
    UI.o = copyOmen(src.o);
    const nRaw = Number(src.n);
    UI.n = Number.isFinite(nRaw) ? Math.max(0, nRaw) : 0;
    UI.g = copyGeyser(src.g);
    UI.h = copyHistory(src.h);
  } catch {
    UI.o = null;
    UI.g = null;
    UI.h = [];
  }
}

function drawAurora(ctx, meRow, phase, reduced) {
  ctx.strokeStyle = COLORS.green;
  ctx.lineCap = 'round';
  ctx.lineWidth = 6;
  for (let i = 0; i < 5; i++) {
    const sway = reduced ? 0 : Math.sin(phase * 0.6 + i) * 8;
    const y = meRow.y - 120 - i * 26 + sway;
    ctx.globalAlpha = reduced ? 0.24 : Math.max(0.05, 0.18 + 0.12 * Math.sin(phase + i));
    ctx.beginPath();
    ctx.moveTo(meRow.x - 220, y);
    ctx.lineTo(meRow.x + 220, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.06;
  ctx.fillStyle = COLORS.info;
  ctx.fillRect(meRow.x - 220, meRow.y - 280, 440, 160);
  ctx.globalAlpha = 1;
}

function drawDuststorm(ctx, meRow, phase, reduced) {
  ctx.strokeStyle = COLORS.amber;
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.35;
  for (let i = 0; i < 18; i++) {
    const dx = ((i * 53) % 440) - 220;
    const dy = -100 + ((i * 37) % 140);
    const offset = reduced ? 0 : ((phase * 180 + i * 24) % 440) - 220;
    const x = meRow.x + dx + offset;
    const y = meRow.y + dy;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 16, y + 3);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawGeyser(ctx, g, ph, phase, reduced) {
  const gx = g[0];
  const gy = g[1];
  if (!Number.isFinite(gx) || !Number.isFinite(gy)) return;
  ctx.strokeStyle = COLORS.info;
  ctx.lineWidth = 2;
  for (let j = 0; j < 3; j++) {
    const radius = reduced ? 18 + j * 24 : 18 + ((phase * 30 + j * 24) % 72);
    const fade = Math.max(0, Math.min(1, (radius - 18) / 72));
    ctx.globalAlpha = Math.max(0.08, 0.45 - fade * 0.3);
    ctx.beginPath();
    ctx.arc(gx, gy, radius, 0, TWO_PI);
    ctx.stroke();
  }
  if (ph === 1) {
    const pulse = reduced ? 0 : Math.sin(phase * 5);
    const height = 40 + 6 * pulse;
    ctx.strokeStyle = COLORS.info;
    ctx.lineWidth = 3;
    ctx.globalAlpha = Math.max(0.2, 0.55 + 0.2 * pulse);
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.lineTo(gx, gy - height);
    ctx.stroke();
  }
  ctx.strokeStyle = COLORS.amber;
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.5;
  if (typeof ctx.setLineDash === 'function') ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.arc(gx, gy, GEYSER_R, 0, TWO_PI);
  ctx.stroke();
  if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  ctx.lineWidth = 1;
}

function drawWorld(ctx, cam, state) {
  if (!ctx || !state || !state.snap || !Array.isArray(state.snap.p) || state.id == null || !UI.o) return;
  const rows = state.snap.p;
  const meRow = rows.find(row => row && row.id === state.id) || null;
  const geyser = Array.isArray(UI.g) ? UI.g : null;
  if (!meRow && !geyser) return;
  const [k, r, ph] = UI.o;
  const reduced = reducedMotion();
  const now = Number(state.now);
  const phase = (Number.isFinite(now) ? now % 100000 : 0) / 1000;
  try {
    ctx.save();
    try {
      const skyR = state.snap.sky && Array.isArray(state.snap.sky) ? state.snap.sky[r] : undefined;
      if (meRow && (k === 0 || skyR === 'fog')) drawAurora(ctx, meRow, phase, reduced);
      if (meRow && k === 1) drawDuststorm(ctx, meRow, phase, reduced);
      if (geyser) drawGeyser(ctx, geyser, ph, phase, reduced);
    } finally {
      ctx.restore();
    }
  } catch {
    /* keep the client frame alive */
  }
}

function drawShimmer(ctx, x, y, w, phase, reduced) {
  const steps = 24;
  const step = w / steps;
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const px = x + i * step;
    const py = y + (reduced ? 0 : Math.sin(phase * 2.4 + i * 0.7) * 1.6);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.55;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function drawPill(ctx, W, y) {
  const w = 140;
  const h = 20;
  const x = (W - w) / 2;
  ctx.fillStyle = COLORS.scrim;
  ctx.strokeStyle = COLORS.info;
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = 0.94;
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = COLORS.info;
  ctx.font = 'bold 10px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('GEYSER \u00B7 stand clear or soak up', W / 2, y + h / 2 + 1);
}

function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null) return;
  const W = Number(state.W) || Number(ctx.canvas && ctx.canvas.width) || 0;
  if (W < 240) return;
  const snap = state.snap || {};
  const reduced = reducedMotion();
  const now = Number(state.now);
  const phase = (Number.isFinite(now) ? now % 100000 : 0) / 1000;
  try {
    ctx.save();
    try {
      const o = UI.o;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      if (o) {
        const [k, r, ph, t] = o;
        const bw = Math.min(360, W - 24);
        const bh = 44;
        const bx = (W - bw) / 2;
        const by = 10;
        const dim = snap.ev != null;
        ctx.globalAlpha = dim ? 0.65 : 1;
        ctx.fillStyle = COLORS.scrim;
        ctx.fillRect(bx, by, bw, bh);
        ctx.strokeStyle = COLORS.trim;
        ctx.lineWidth = 2;
        ctx.strokeRect(bx + 1, by + 1, bw - 2, bh - 2);
        ctx.fillStyle = COLORS.paper;
        ctx.font = 'bold 14px sans-serif';
        ctx.fillText(`${OMEN_NAMES[k] || 'Omen'} over ${regionName(r)}`, W / 2, by + 15);
        ctx.fillStyle = COLORS.gold;
        ctx.font = '12px sans-serif';
        ctx.fillText(ph === 0 ? `forming in ${t}s` : `${t}s left`, W / 2, by + 32);
        drawShimmer(ctx, bx + 8, by + bh - 5, bw - 16, phase, reduced);
        ctx.globalAlpha = 1;
      } else if (snap.ev != null) {
        ctx.fillStyle = COLORS.muted;
        ctx.font = '12px sans-serif';
        ctx.fillText('A world event is already running.', W / 2, 22);
      }
      const g = Array.isArray(UI.g) ? UI.g : null;
      const row = Array.isArray(snap.p) ? snap.p.find(x => x && x.id === state.id) : null;
      if (g && row && Number.isFinite(g[0]) && Number.isFinite(g[1])) {
        const dx = row.x - g[0];
        const dy = row.y - g[1];
        if (Math.sqrt(dx * dx + dy * dy) <= GEYSER_R) {
          const pillY = o ? 10 + 44 + 6 : snap.ev != null ? 34 : 10;
          drawPill(ctx, W, pillY);
        }
      }
    } finally {
      ctx.restore();
    }
  } catch {
    /* keep the client frame alive */
  }
}

const keys = {
  Backquote(state, ev) {
    if (!state || !state.send || !state.me) return false;
    state.send({ f: 'sky-omens', op: 'forecast' });
    return true;
  },
};

function panel(state) {
  try {
    if (typeof document === 'undefined') return;
    let el = UI.el;
    if (!el) {
      el = document.createElement('div');
      el.id = 'feat-sky-omens';
      el.setAttribute('aria-live', 'polite');
      el.style.color = COLORS.ink;
      el.style.background = COLORS.paper;
      el.style.border = `2px solid ${COLORS.trim}`;
      el.style.padding = '4px 8px';
      el.style.font = '12px sans-serif';
      el.style.borderRadius = '4px';
      el.style.pointerEvents = 'none';
      el.style.whiteSpace = 'pre-line';
      const host = document.getElementById('hud') || document.body;
      if (!host) return;
      host.appendChild(el);
      UI.el = el;
      UI.html = '';
    } else if (el.isConnected === false) {
      const host = document.getElementById('hud') || document.body;
      if (host) host.appendChild(el);
    }
    const roll = Number.isFinite(UI.n) ? UI.n : 0;
    const lines = [`Next sky omen roll: ${Math.max(0, roll)}s`];
    if (UI.o) {
      const [k, r, , t] = UI.o;
      lines.push(`Live: ${OMEN_NAMES[k] || 'Omen'} in ${regionName(r)} (${t}s)`);
    }
    const recent = UI.h.map(i => OMEN_NAMES[i]).filter(Boolean).join(', ');
    lines.push(`Recent: ${recent || 'none'}`);
    const text = lines.join('\n');
    if (text !== UI.html) {
      el.textContent = text;
      UI.html = text;
    }
  } catch {
    /* keep the client frame alive */
  }
}

export default {
  id: 'sky-omens',
  on: true,
  onSnapshot,
  drawWorld,
  drawHud,
  keys,
  panel,
};
