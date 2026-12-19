// Aurora sky client: translucent ribbon bands sweeping the top of the screen during a
// seeded night aurora, a top-centre HUD banner with a live progress bar, and the
// `#feat-aurora-sky` readout panel for the shared `aurora-sky` feature fragment (card 24-2a).
// Read-only UI module: consumes the snapshot fragment and never sends input.
import { COLORS } from '../tokens.js';
import { REGIONS } from '/shared/regions.js';

const TAU = Math.PI * 2;
const BAND_COUNT = 3;
const BAND_COLORS = Object.freeze([COLORS.info, COLORS.blue, COLORS.gold]);
const TITLE = 'Aurora Sky — night set-piece';
const RULE = 'On seeded night slots an aurora lights one region for 24 s: inside it grants a rare-candy orb once and +1 bond every 8 s.';

// Ribbon geometry and HUD layout. Ribbons are sampled across the full canvas width at 24 steps:
// the top edge follows two stacked sine waves (a slow cross-screen sweep plus a faster shimmer)
// and the bottom edge adds a thinner displaced band so each ribbon tapers and flows. The HUD
// banner is top-centre, 420 px wide at most (leaving 12 px side margins on narrow canvases),
// 28 px tall, with a 3 px progress bar along its bottom edge during the 24 s live window.
const SAMPLES = 24;
const BANNER_W = 420;
const BANNER_H = 28;
const BANNER_PAD = 10;
const PROGRESS_H = 3;
const LIVE_SECS = 24;

// Module cache shared between hooks. `t`/`id` detect a snapshot clock going backwards or a
// local-player change so a stale aurora is never drawn on the next match. `html`/`el` back the
// lazily created DOM panel; `open` stays true because the panel has no collapse toggle.
const UI = {
  t: -1,
  id: null,
  a: null,
  html: '',
  el: null,
  open: true,
};

/**
 * Clear per-match UI cache state. Keeps the mounted panel element untouched; `html` is blanked
 * so the next panel call rewrites the text, and `el` is reacquired lazily when needed.
 */
function resetUI(state) {
  UI.t = -1;
  UI.id = state && state.id != null ? state.id : null;
  UI.a = null;
  UI.html = '';
  UI.el = null;
  UI.open = true;
}

/**
 * Validate the shared fragment value `a: [phase, region, leftSec]`. Anything malformed
 * (wrong length, unknown phase, out-of-range region, negative/NaN countdown) becomes null.
 */
function validA(a) {
  if (!Array.isArray(a) || a.length !== 3) return null;
  const phase = a[0];
  const region = a[1];
  const left = a[2];
  if (phase !== 0 && phase !== 1) return null;
  if (!Number.isInteger(region) || region < 0 || region > 24) return null;
  if (typeof left !== 'number' || !Number.isFinite(left) || left < 0) return null;
  return [phase, region, left];
}

/**
 * Human-readable region name with a safe fallback when region data is missing.
 */
function regionName(r) {
  const n = REGIONS[r] && REGIONS[r].n;
  return typeof n === 'string' && n ? n : 'Region ' + r;
}

/**
 * Whether the local player stands inside the current aurora region. Prefers `me.region` / `me.r`,
 * then the local snapshot row `r`; returns false when no region information is available.
 */
function localInside(state) {
  if (!UI.a) return false;
  const region = UI.a[1];
  const r = state?.me?.region ?? state?.me?.r;
  if (Number.isFinite(r)) return r === region;
  const row = Array.isArray(state?.snap?.p)
    ? state.snap.p.find((p) => p && p.id === state.id)
    : null;
  return !!(row && Number.isFinite(row.r) && row.r === region);
}

/**
 * Top edge of ribbon band `i` at horizontal position `x` for time `t` seconds. `W`/`H` are the
 * screen-space canvas dimensions; each band sits slightly lower than the previous one and
 * oscillates at a slightly different speed and phase so the three ribbons never move in lockstep.
 */
function ribbonTop(x, i, t, W, H) {
  return H * (0.055 + i * 0.045)
    + Math.sin(x / (W / 3.2) + t * (0.6 + i * 0.17) + i * 1.7) * H * 0.018
    + Math.sin(x / (W / 7) - t * 0.4 + i) * H * 0.006;
}

/**
 * Trace the closed ribbon path for band `i` at time `t` seconds: 24 samples along the top edge
 * from left to right, then 24 samples back along the bottom edge from right to left.
 */
function traceBand(ctx, i, t, W, H) {
  ctx.beginPath();
  for (let s = 0; s <= SAMPLES; s++) {
    const x = (W * s) / SAMPLES;
    const top = ribbonTop(x, i, t, W, H);
    if (s === 0) ctx.moveTo(x, top);
    else ctx.lineTo(x, top);
  }
  for (let s = SAMPLES; s >= 0; s--) {
    const x = (W * s) / SAMPLES;
    const top = ribbonTop(x, i, t, W, H);
    const bottom = top + H * (0.012 + i * 0.004)
      + Math.sin(x / (W / 5) + t * 0.5) * H * 0.008;
    ctx.lineTo(x, bottom);
  }
  ctx.closePath();
}

/**
 * Fill one ribbon band with its token colour and phase-dependent translucency.
 */
function drawBand(ctx, i, t, W, H, alpha) {
  traceBand(ctx, i, t, W, H);
  ctx.globalAlpha = alpha * (1 - i * 0.18);
  ctx.fillStyle = BAND_COLORS[i];
  ctx.fill();
}

/**
 * Draw the aurora ribbons in screen space. Faint shimmering bands during the 6 s watch phase
 * (phase 0) and brighter flowing ribbons during the live 24 s window (phase 1).
 */
export function drawWorld(ctx, cam, state) {
  if (!ctx || !state || state.id == null || !UI.a) return;
  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  const dpr = state.dpr || 1;
  if (W < 40 || H < 40) return;
  const now = Number.isFinite(state.now) ? state.now : 0;
  const t = now / 1000;
  const phase = UI.a[0];
  const alpha = phase === 1 ? 0.22 : 0.1;
  ctx.save();
  try {
    for (let i = 0; i < BAND_COUNT; i++) {
      drawBand(ctx, i, t, W, H, alpha);
    }
    ctx.globalAlpha = 1;
  } finally {
    ctx.restore();
  }
}

/**
 * Banner wording: inside the live aurora, live but elsewhere, or the watch telegraph.
 */
function bannerText(live, inside, name, left) {
  const head = live
    ? (inside ? 'IN AURORA — +1 bond every 8s' : `AURORA ${name} — elsewhere`)
    : `AURORA WATCH ${name}`;
  return `${head} · ${left}s`;
}

/**
 * Draw the live-window progress bar along the bottom edge of the banner. The fraction is the
 * remaining seconds over the 24 s live window, clamped to 0..1 so a stale count never overflows.
 */
function drawProgress(ctx, x, y, w, h, inside, left) {
  const frac = Math.max(0, Math.min(1, left / LIVE_SECS));
  ctx.fillStyle = inside ? COLORS.gold : COLORS.info;
  ctx.fillRect(x, y, w * frac, h);
}

/**
 * Draw the top-centre aurora banner: watch/elsewhere/inside wording, countdown seconds,
 * gold highlight when the local player is inside a live aurora, and a live progress bar.
 */
export function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me || !UI.a) return;
  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  if (W < 240) return;
  const live = UI.a[0] === 1;
  const inside = live && localInside(state);
  const w = Math.min(BANNER_W, W - 24);
  const h = BANNER_H;
  const x = (W - w) / 2;
  const y = Math.max(10, 54);
  const name = regionName(UI.a[1]);
  const text = bannerText(live, inside, name, UI.a[2]);
  ctx.save();
  try {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, w, h);
    ctx.lineWidth = 2;
    ctx.strokeStyle = inside ? COLORS.gold : live ? COLORS.info : COLORS.trim;
    ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
    ctx.fillStyle = inside ? COLORS.gold : COLORS.paper;
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + BANNER_PAD, y + h / 2, w - BANNER_PAD * 2);
    if (live) {
      drawProgress(ctx, x, y + h - PROGRESS_H, w, PROGRESS_H, inside, UI.a[2]);
    }
  } finally {
    ctx.restore();
  }
}

/**
 * Consume the shared `aurora-sky` snapshot fragment once per frame. Never sends anything.
 */
export function onSnapshot(state, f) {
  if (!state) return;
  const rawT = state.snap && Number.isFinite(state.snap.t) ? state.snap.t : 0;
  const id = state.id != null ? state.id : null;
  if (id !== UI.id || rawT < UI.t) resetUI(state);
  UI.id = id;
  UI.t = rawT;
  const src = f ? f['aurora-sky'] : null;
  const a = src && typeof src === 'object' ? validA(src.a) : null;
  UI.a = a;
}

// Automatic set-piece: no hotkey and no network messages.
export const keys = {};

/**
 * Apply the token-driven inline panel style: ink text on paper with the shared trim border.
 */
function stylePanel(el) {
  if (!el || !el.style) return;
  el.style.color = COLORS.ink;
  el.style.background = COLORS.paper;
  el.style.border = '2px solid ' + COLORS.trim;
  el.style.padding = '6px 8px';
  el.style.font = '12px sans-serif';
  el.style.borderRadius = '4px';
  el.style.maxWidth = '320px';
  el.style.whiteSpace = 'pre-line';
}

/**
 * Ensure the `#feat-aurora-sky` panel element exists and carries the token-driven inline style.
 * Guards a missing `document` so hooks stay safe in non-DOM hosts.
 */
function ensurePanel() {
  if (typeof document === 'undefined' || !document) return null;
  let el = UI.el;
  if (el) return el;
  el = typeof document.getElementById === 'function'
    ? document.getElementById('feat-aurora-sky')
    : null;
  if (!el) {
    el = document.createElement('div');
    el.id = 'feat-aurora-sky';
    if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
    const host = (typeof document.getElementById === 'function'
      && document.getElementById('hud')) || document.body;
    if (!host) return null;
    host.appendChild(el);
  }
  stylePanel(el);
  UI.el = el;
  return el;
}

/**
 * Build the panel text from the current local state and cached aurora fragment.
 */
function panelText(state) {
  const lines = [TITLE, RULE];
  if (!state.me) {
    lines.push('Aurora Sky: spectating');
  } else if (!UI.a) {
    lines.push('No aurora scheduled right now.');
  } else {
    const live = UI.a[0] === 1;
    lines.push(`Phase: ${live ? 'LIVE' : 'Watch (telegraph)'}`);
    lines.push(`Region: ${regionName(UI.a[1])}`);
    lines.push(`Remaining: ${UI.a[2]}s`);
    const where = live
      ? (localInside(state) ? 'inside the aurora' : 'outside its region')
      : 'waiting for ribbons';
    lines.push(`You: ${where}`);
  }
  return lines.join('\n');
}

/**
 * Lazily mount the `#feat-aurora-sky` readout panel and update its text only when it changes.
 */
export function panel(state) {
  const s = state || {};
  const el = ensurePanel();
  if (!el) return;
  const text = panelText(s);
  if (UI.html !== text) {
    UI.html = text;
    el.textContent = text;
  }
}

// Client feature module shape: state is read-only UI input (`state.f['aurora-sky']` supplies the
// aurora fragment), `keys` is an empty map for this automatic set-piece, and no hook ever calls
// `state.send` because the shared feature drives all timing, rewards and feed lines server-side.
export default { id: 'aurora-sky', on: true, onSnapshot, drawWorld, drawHud, keys, panel };
