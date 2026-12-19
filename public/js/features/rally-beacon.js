import { COLORS } from '../tokens.js';

const ID = 'rally-beacon';
const RADIUS = 160;
const FLASH_MS = 3000;
const NEED_FALLBACK = 10;

const UI = {
  t: -1,
  id: null,
  b: null,
  h: [],
  bKey: '',
  lastDoneKey: '',
  flashAt: -1e9,
  open: true,
  html: '',
  el: null,
};

function resetUI(state) {
  UI.t = state && state.snap && Number.isFinite(state.snap.t) ? state.snap.t : -1;
  UI.id = state && state.id !== undefined ? state.id : null;
  UI.b = null;
  UI.h = [];
  UI.bKey = '';
  UI.lastDoneKey = '';
  UI.flashAt = -1e9;
  UI.open = true;
  UI.html = '';
}

function validBeacon(raw) {
  if (!Array.isArray(raw) || raw.length !== 6) return null;
  const phase = raw[0];
  if (phase !== 0 && phase !== 1) return null;
  const x = raw[1];
  const y = raw[2];
  const left = raw[3];
  const charge = raw[4];
  const need = raw[5];
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (!Number.isFinite(left) || !Number.isFinite(charge) || !Number.isFinite(need)) return null;
  if (left < 0 || charge < 0 || need <= 0) return null;
  return [phase, x, y, left, charge, need];
}

function validHistory(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 2) continue;
    if (!Number.isFinite(row[0]) || !Number.isFinite(row[1])) continue;
    out.push([row[0] | 0, row[1] | 0]);
  }
  return out.slice(-4);
}

function siteName(state, siteId) {
  const sites = state && state.snap && Array.isArray(state.snap.sites) ? state.snap.sites : null;
  if (sites) {
    for (const row of sites) {
      if (!row || row.id !== siteId) continue;
      const name = row.n == null ? '' : String(row.n).trim();
      if (name) return name;
    }
  }
  return siteId < 0 ? 'Town beacon' : 'Site ' + siteId;
}

function nearestSiteId(state) {
  const sites = state && state.snap && Array.isArray(state.snap.sites) ? state.snap.sites : null;
  if (!UI.b || !sites) return -1;
  let best = -1;
  let bestD = Infinity;
  for (const row of sites) {
    if (!row || !Number.isFinite(row.x) || !Number.isFinite(row.y)) continue;
    const d = Math.hypot(row.x - UI.b[1], row.y - UI.b[2]);
    if (d <= 4 && d < bestD) {
      bestD = d;
      best = row.id != null && Number.isFinite(row.id) ? row.id : -1;
    }
  }
  return best;
}

function insideCount(state) {
  if (!UI.b) return 0;
  const rows = state && state.snap ? state.snap.p : null;
  if (!Array.isArray(rows)) return 0;
  let n = 0;
  for (const row of rows) {
    if (!row || row.dead) continue;
    if (!Number.isFinite(row.x) || !Number.isFinite(row.y)) continue;
    if (Math.hypot(row.x - UI.b[1], row.y - UI.b[2]) <= RADIUS) {
      n++;
      if (n >= 32) break;
    }
  }
  return n;
}

function clamp01(v) {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  const t = state.snap && Number.isFinite(state.snap.t) ? state.snap.t : null;
  const sid = state.id === undefined ? null : state.id;
  if (sid !== UI.id || (t != null && UI.t >= 0 && t < UI.t)) resetUI(state);
  UI.id = sid;
  if (t != null) UI.t = t;

  const src = f ? f[ID] : null;
  const b = src ? validBeacon(src.b) : null;
  const h = src ? validHistory(src.h) : [];

  const wasLive = !!(UI.b && UI.b[0] === 1);
  const live = !!(b && b[0] === 1);
  const newest = h.length ? h[h.length - 1] : null;
  const newestKey = newest ? JSON.stringify(newest) : '';
  if (wasLive && !live && newestKey !== UI.lastDoneKey) {
    UI.flashAt = Number.isFinite(state.now) ? state.now : 0;
  }
  UI.lastDoneKey = newestKey;

  UI.b = b;
  UI.h = h;
  UI.bKey = b && b[0] === 1 ? 'live|' + b[1] + '|' + b[2] : 'none';
}

function label(ctx, text, x, y, fill, stroke) {
  ctx.globalAlpha = 1;
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 3;
  ctx.strokeStyle = stroke;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

function drawWorld(ctx, cam, state) {
  if (!ctx || !state || state.id == null || !state.snap || !UI.b) return;
  ctx.save();
  try {
    const cx = UI.b[1];
    const cy = UI.b[2];
    const live = UI.b[0] === 1;
    const now = Number.isFinite(state.now) ? state.now : 0;
    if (!live) {
      const left = Number.isFinite(UI.b[3]) ? UI.b[3] : 0;
      const ring = Math.max(40, Math.min(RADIUS, 40 + (left / 10) * 120));
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 3;
      ctx.strokeStyle = COLORS.amber;
      ctx.beginPath();
      ctx.arc(cx, cy, ring, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = COLORS.amber;
      ctx.beginPath();
      ctx.arc(cx, cy, 6, 0, Math.PI * 2);
      ctx.fill();
      label(ctx, `RALLY ${UI.b[3]}s`, cx, cy - 84, COLORS.paper, COLORS.ink);
    } else {
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 3;
      ctx.strokeStyle = COLORS.info;
      ctx.beginPath();
      ctx.arc(cx, cy, RADIUS, 0, Math.PI * 2);
      ctx.stroke();

      const pulse = 24 + Math.sin(now / 220) * 4;
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 2;
      ctx.strokeStyle = COLORS.gold;
      ctx.beginPath();
      ctx.arc(cx, cy, pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = COLORS.gold;
      ctx.beginPath();
      ctx.arc(cx, cy, 6, 0, Math.PI * 2);
      ctx.fill();

      const need = UI.b[5] > 0 ? UI.b[5] : NEED_FALLBACK;
      const frac = clamp01(UI.b[4] / need);
      ctx.globalAlpha = 1;
      ctx.lineWidth = 5;
      ctx.strokeStyle = COLORS.gold;
      ctx.beginPath();
      ctx.arc(cx, cy, RADIUS + 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      ctx.stroke();

      label(ctx, `${Math.floor(UI.b[4])}/${UI.b[5]}`, cx, cy - 92, COLORS.paper, COLORS.ink);
      label(ctx, `RALLY ${UI.b[3]}s`, cx, cy - 76, COLORS.paper, COLORS.ink);

      const n = insideCount(state);
      if (n >= 2) label(ctx, `inside x${n}`, cx, cy - 60, COLORS.gold, COLORS.ink);
    }
  } finally {
    ctx.restore();
  }
}

function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me) return;
  const W = state.W || (ctx.canvas && ctx.canvas.width) || 0;
  const H = state.H || (ctx.canvas && ctx.canvas.height) || 0;
  if (!(W > 0) || !(H > 0) || W < 240) return;
  ctx.save();
  try {
    const now = Number.isFinite(state.now) ? state.now : 0;
    if (UI.b) {
      const live = UI.b[0] === 1;
      const w = Math.min(420, W - 24);
      const h = 26;
      const x = (W - w) / 2;
      const y = Math.max(10, H - 66);
      ctx.globalAlpha = 1;
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(x, y, w, h);
      ctx.lineWidth = 2;
      ctx.strokeStyle = live ? COLORS.info : COLORS.amber;
      ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);

      const sites = state.snap && Array.isArray(state.snap.sites) ? state.snap.sites : [];
      const match =
        UI.b[1] == null
          ? null
          : sites.find(s => s && s.x === UI.b[1] && s.y === UI.b[2]);
      const siteId = match && match.id != null ? match.id : -1;
      const text = `RALLY ${siteName(state, siteId)} — ${UI.b[3]}s · charge ${Math.floor(UI.b[4])}/${UI.b[5]}`;
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = COLORS.paper;
      ctx.fillText(text, x + 10, y + 11, Math.max(40, W - 60));

      const need = UI.b[5] > 0 ? UI.b[5] : NEED_FALLBACK;
      const frac = live ? clamp01(UI.b[4] / need) : clamp01(UI.b[3] / 10);
      ctx.fillStyle = live ? COLORS.gold : COLORS.amber;
      const bw = Math.max(0, (w - 6) * frac);
      if (bw > 0) ctx.fillRect(x + 3, y + h - 5, bw, 3);
    }
    if (now - UI.flashAt < FLASH_MS) {
      const w = Math.min(420, W - 24);
      const h = 26;
      const x = (W - w) / 2;
      const y = 12;
      ctx.globalAlpha = 1;
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(x, y, w, h);
      ctx.lineWidth = 2;
      ctx.strokeStyle = COLORS.gold;
      ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = COLORS.gold;
      ctx.fillText('RALLY COMPLETE +2x EXP +1 bond', x + w / 2, y + h / 2);
    }
  } finally {
    ctx.restore();
  }
}

function panel(state) {
  if (typeof document === 'undefined' || !document) return;
  try {
    let el = UI.el;
    if (!el || (typeof el.isConnected === 'boolean' && !el.isConnected)) {
      if (typeof document.getElementById === 'function') el = document.getElementById('feat-rally-beacon');
      if (!el) {
        if (typeof document.createElement !== 'function') return;
        el = document.createElement('div');
        el.id = 'feat-rally-beacon';
        if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
        if (el.style) {
          el.style.color = COLORS.ink;
          el.style.background = COLORS.paper;
          el.style.border = '2px solid ' + COLORS.trim;
          el.style.padding = '6px 8px';
          el.style.font = '12px sans-serif';
          el.style.borderRadius = '4px';
          el.style.maxWidth = '320px';
          el.style.whiteSpace = 'pre-line';
        }
        const host =
          (typeof document.getElementById === 'function' && document.getElementById('hud')) ||
          document.body;
        if (!host || typeof host.appendChild !== 'function') return;
        host.appendChild(el);
      }
      UI.el = el;
    }

    const st = state && typeof state === 'object' ? state : {};
    const lines = [
      'Rally Beacon — automatic shared events',
      'Every 180 s a seeded site may call a rally: stand inside the 160 px ring for 10 shared charge to earn 2x EXP, +1 bond and a rare-candy orb.',
    ];
    if (!st.me) {
      lines.push('Rally Beacon: spectating');
    } else if (UI.b) {
      lines.push(`Phase: ${UI.b[0] === 1 ? 'LIVE' : 'Telegraph'} · ${UI.b[3]}s left`);
      lines.push(`Beacon: ${siteName(st, nearestSiteId(st))} (${UI.b[1]}, ${UI.b[2]})`);
      lines.push(`Charge: ${Math.floor(UI.b[4])}/${UI.b[5]} · trainers inside ${insideCount(st)}`);
    } else {
      lines.push('No rally scheduled right now.');
    }
    lines.push('Recent rallies:');
    if (UI.h.length) {
      for (const row of UI.h.slice(-4)) {
        lines.push(`${siteName(st, row[0])} — ${row[1]} contributor${row[1] === 1 ? '' : 's'}`);
      }
    } else {
      lines.push('None yet.');
    }
    const text = lines.join('\n');
    if (UI.html !== text) {
      UI.html = text;
      el.textContent = text;
    }
  } catch {
    /* partial DOM: leave panel untouched */
  }
}

export const keys = {};

export { onSnapshot, drawWorld, drawHud, panel };

export default { id: ID, on: true, onSnapshot, drawWorld, drawHud, keys, panel };
