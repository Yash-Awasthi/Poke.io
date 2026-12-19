// Crew Link client (14-1b): tether, HUD strip and panel for the shared crew-link fragment.
import { COLORS } from '../tokens.js';

const ID = 'crew-link';
const TITLE = 'Crew Link — [ toggles panel';
const RULE = 'Stay within 200 px of another crew member during a co-op expedition to charge a pulse (8 s). Pulse heals 8% active + 5% bench and +1 bond; 30 s cooldown, max 3 per expedition.';
const PULSE = 'CREW LINK PULSE!';
const SPECTATE = 'Crew Link: spectating';
const NO_EXP = 'No active co-op expedition.';
const FLASH_MS = 2000;
const MAX_LINKS = 4;

const UI = {
  t: -1,
  id: null,
  c: 0,
  cd: 0,
  p: 0,
  m: 0,
  l: [],
  open: true,
  flashAt: -1e9,
  lastP: 0,
  html: '',
  el: null,
  lastKey: '',
};

function clamp(value, lo, hi) {
  return Number.isFinite(value) ? Math.max(lo, Math.min(hi, value)) : 0;
}

function resetCache(nextId, nextT) {
  UI.t = Number.isFinite(nextT) ? nextT : -1;
  UI.id = nextId;
  UI.c = 0;
  UI.cd = 0;
  UI.p = 0;
  UI.m = 0;
  UI.l = [];
  UI.open = true;
  UI.flashAt = -1e9;
  UI.lastP = 0;
  UI.html = '';
  UI.lastKey = '';
}

function syncCache(state) {
  const sid = state && state.id != null ? state.id : null;
  const snapT = state?.snap?.t;
  const hasT = Number.isFinite(snapT);
  if (hasT && snapT < UI.t) {
    resetCache(sid, snapT);
    return;
  }
  if (sid !== UI.id) {
    resetCache(sid, hasT ? snapT : -1);
    return;
  }
  if (hasT) UI.t = snapT;
}

function rowOf(state, id) {
  if (id == null) return null;
  const rows = state?.snap?.p;
  if (!Array.isArray(rows)) return null;
  for (const row of rows) {
    if (row && row.id === id) return row;
  }
  return null;
}

function nameOf(state, id) {
  const row = rowOf(state, id);
  if (row && row.n != null && row.n !== '') return String(row.n);
  return 'Trainer ' + id;
}

function hasFrag() {
  return UI.m > 0 || UI.l.length > 0 || UI.c > 0;
}

function copyLinks(raw) {
  const out = [];
  if (!Array.isArray(raw)) return out;
  for (let i = 0; i < raw.length && out.length < MAX_LINKS; i++) {
    const pair = raw[i];
    if (!Array.isArray(pair) || pair.length < 2) continue;
    if (!Number.isInteger(pair[0]) || !Number.isInteger(pair[1])) continue;
    out.push([pair[0], pair[1]]);
  }
  return out;
}

function isDead(row) {
  return Boolean(row && (row.d || row.dead));
}

function onSnapshot(state, f) {
  const s = state || {};
  syncCache(s);
  const frags = f && typeof f === 'object' ? f : (s.f && typeof s.f === 'object' ? s.f : {});
  const cr = frags[ID];
  if (!cr || typeof cr !== 'object') {
    UI.c = 0;
    UI.cd = 0;
    UI.p = 0;
    UI.m = 0;
    UI.l = [];
    UI.lastP = 0;
    return;
  }
  UI.c = clamp(cr.c, 0, 100);
  UI.cd = clamp(cr.cd, 0, 30);
  UI.p = clamp(cr.p, 0, 3);
  UI.m = clamp(cr.m, 0, 16);
  UI.l = copyLinks(cr.l);
  if (UI.p > UI.lastP) UI.flashAt = Number.isFinite(s.now) ? s.now : 0;
  UI.lastP = UI.p;
}

function drawTether(ctx, state, a, b) {
  const ra = rowOf(state, a);
  const rb = rowOf(state, b);
  if (!ra || !rb || isDead(ra) || isDead(rb)) return;
  if (![ra.x, ra.y, rb.x, rb.y].every(Number.isFinite)) return;
  const now = Number.isFinite(state.now) ? state.now : 0;
  const alpha = 0.35 + 0.25 * UI.c / 100;
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = COLORS.info;
  ctx.lineWidth = 2;
  ctx.setLineDash([8 + (now / 80) % 8, 8]);
  ctx.beginPath();
  ctx.moveTo(ra.x, ra.y);
  ctx.lineTo(rb.x, rb.y);
  ctx.stroke();
  ctx.setLineDash([]);
  const mx = (ra.x + rb.x) / 2;
  const my = (ra.y + rb.y) / 2;
  ctx.globalAlpha = 0.5 + 0.5 * UI.c / 100;
  ctx.fillStyle = COLORS.gold;
  ctx.beginPath();
  ctx.arc(mx, my, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = COLORS.info;
  ctx.lineWidth = 1.5;
  for (const row of [ra, rb]) {
    ctx.beginPath();
    ctx.arc(row.x, row.y, 10, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawPulseLabel(ctx, state) {
  const now = Number.isFinite(state.now) ? state.now : NaN;
  const age = now - UI.flashAt;
  if (!(age >= 0 && age < FLASH_MS)) return;
  const row = rowOf(state, state.id);
  if (!row || !Number.isFinite(row.x) || !Number.isFinite(row.y)) return;
  const radius = Number.isFinite(row.r) ? row.r : 16;
  const y = row.y - radius - 16;
  ctx.globalAlpha = Math.max(0, 1 - age / FLASH_MS);
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 3;
  ctx.strokeStyle = COLORS.ink;
  ctx.strokeText(PULSE, row.x, y);
  ctx.fillStyle = COLORS.gold;
  ctx.fillText(PULSE, row.x, y);
}

function drawWorld(ctx, cam, state) {
  if (!ctx || !state || state.id == null || !state.snap?.p) return;
  syncCache(state);
  ctx.save();
  try {
    if (hasFrag()) {
      for (const pair of UI.l) {
        if (!Array.isArray(pair) || pair.length < 2) continue;
        drawTether(ctx, state, pair[0], pair[1]);
      }
      drawPulseLabel(ctx, state);
    }
  } finally {
    ctx.restore();
  }
}

function hudText() {
  const tail = UI.cd > 0
    ? 'pulse in ' + UI.cd + 's'
    : UI.p >= 3
      ? 'pulses spent'
      : 'ready at 100%';
  return `CREW LINK ${UI.c}% · ${tail} · ${UI.p}/3`;
}

function drawFlashStrip(ctx, W, y) {
  const w = Math.min(240, W - 24);
  const x = (W - w) / 2;
  const h = 26;
  ctx.fillStyle = COLORS.scrim;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);
  ctx.fillStyle = COLORS.gold;
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(PULSE, W / 2, y + h / 2);
}

function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me) return;
  syncCache(state);
  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  if (W < 240) return;
  ctx.save();
  try {
    if (!hasFrag()) return;
    const w = Math.min(420, W - 24);
    const x = (W - w) / 2;
    const y = 10;
    const h = 30;
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = COLORS.info;
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = COLORS.paper;
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(hudText(), W / 2, y + 12);
    const fill = Math.max(0, Math.min(1, UI.c / 100));
    ctx.fillStyle = COLORS.gold;
    ctx.fillRect(x + 8, y + h - 7, Math.max(0, (w - 16) * fill), 3);
    const age = state.now - UI.flashAt;
    if (age >= 0 && age < FLASH_MS) drawFlashStrip(ctx, W, y + h + 6);
  } finally {
    ctx.restore();
  }
}

const keys = {
  BracketLeft(state, ev) {
    if (!state?.me) return false;
    UI.open = !UI.open;
    return true;
  },
};

function ensurePanel() {
  if (typeof document === 'undefined') return null;
  if (UI.el && UI.el.isConnected !== false) return UI.el;
  let el = document.getElementById('feat-crew-link');
  if (!el) {
    el = document.createElement('div');
    el.id = 'feat-crew-link';
    el.setAttribute('aria-live', 'polite');
    const host = document.getElementById('hud') || document.body;
    if (!host) return null;
    host.appendChild(el);
  }
  el.style.color = COLORS.ink;
  el.style.background = COLORS.paper;
  el.style.border = '2px solid ' + COLORS.trim;
  el.style.padding = '6px 8px';
  el.style.font = '12px sans-serif';
  el.style.borderRadius = '4px';
  el.style.maxWidth = '320px';
  el.style.whiteSpace = 'pre-line';
  UI.el = el;
  return el;
}

function panelText(state) {
  const lines = [TITLE, RULE];
  if (!state.me) {
    lines.push(SPECTATE);
    return lines.join('\n');
  }
  if (!hasFrag() && !state.snap?.ex) {
    lines.push(NO_EXP);
    return lines.join('\n');
  }
  lines.push(`Charge: ${UI.c}%`);
  const pulse = UI.cd > 0 ? 'cooldown ' + UI.cd + 's' : 'ready';
  lines.push(`Pulse: ${pulse} · used ${UI.p}/3`);
  lines.push(`Crew: ${UI.m} linked member(s)`);
  const links = UI.l.map(([a, b]) => nameOf(state, a) + ' - ' + nameOf(state, b)).join(', ');
  lines.push(`Links: ${links || 'none in range'}`);
  if (state.snap?.ex) {
    const ex = state.snap.ex;
    lines.push(`Expedition: ${ex.theme || 'dungeon'} wave ${ex.wave}/${ex.waves}`);
  }
  return lines.join('\n');
}

function panel(state) {
  if (typeof document === 'undefined') return;
  const s = state || {};
  syncCache(s);
  const el = ensurePanel();
  if (!el) return;
  if (!UI.open) {
    el.style.display = 'none';
    return;
  }
  el.style.display = 'block';
  const text = panelText(s);
  if (text !== UI.html) {
    UI.html = text;
    el.textContent = text;
  }
}

export default {
  id: 'crew-link',
  on: true,
  onSnapshot,
  drawWorld,
  drawHud,
  keys,
  panel,
};
