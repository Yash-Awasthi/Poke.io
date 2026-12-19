import { COLORS } from '../tokens.js';

const ID = 'team-objectives';
const MODE_LABEL = Object.freeze({ orbs: 'ORB RUSH', sites: 'SITE HUNT', relics: 'RELIC RUN' });
const MODE_KEY = Object.freeze({ F6: 'orbs', F7: 'sites', F8: 'relics' });
const FLASH_MS = 3000;
const ROSTER_MAX = 24;
const HIST_MAX = 3;
const STRIP_H = 28;
const TUG_H = 4;
const RING_RX = 18;
const RING_RY = 8;
const RING_DY = 14;
const RING_WIDTH = 2.5;
const RING_ALPHA = 0.8;

const UI = {
  t: -1,
  id: null,
  a: null,
  cd: 0,
  r: [],
  h: [],
  team: new Map(),
  flashAt: -1e9,
  flashText: '',
  lastKey: '',
  lastHist: '',
  open: true,
  html: '',
  el: null,
};

function resetUI(state) {
  const rawT = state && state.snap ? Number(state.snap.t) : NaN;
  UI.t = Number.isFinite(rawT) ? rawT : -1;
  UI.id = state && state.id != null ? state.id : null;
  UI.a = null;
  UI.cd = 0;
  UI.r = [];
  UI.h = [];
  UI.team = new Map();
  UI.flashAt = -1e9;
  UI.flashText = '';
  UI.lastKey = '';
  UI.lastHist = '';
  UI.open = true;
  UI.html = '';
}

function syncCache(state) {
  const rawT = state && state.snap ? Number(state.snap.t) : NaN;
  const t = Number.isFinite(rawT) ? rawT : null;
  const id = state && state.id != null ? state.id : null;
  if (id !== UI.id || (t !== null && t < UI.t)) {
    resetUI(state);
    return;
  }
  UI.id = id;
  if (t !== null) UI.t = t;
}

function parseActive(raw) {
  if (!Array.isArray(raw) || raw.length !== 5) return null;
  const mode = raw[0];
  const timeLeft = raw[1];
  const red = raw[2];
  const blue = raw[3];
  const need = raw[4];
  if (typeof mode !== 'string' || !Object.prototype.hasOwnProperty.call(MODE_LABEL, mode)) return null;
  if (!Number.isFinite(timeLeft) || timeLeft < 0) return null;
  if (!Number.isInteger(red) || red < 0) return null;
  if (!Number.isInteger(blue) || blue < 0) return null;
  if (!Number.isFinite(need) || need <= 0) return null;
  return [mode, timeLeft, red, blue, need];
}

function parseRoster(raw) {
  const rows = [];
  if (!Array.isArray(raw)) return rows;
  for (const row of raw) {
    if (rows.length >= ROSTER_MAX) break;
    if (!Array.isArray(row) || row.length !== 2) continue;
    if (!Number.isInteger(row[0]) || !Number.isInteger(row[1])) continue;
    rows.push([row[0], row[1]]);
  }
  return rows;
}

function parseHistory(raw) {
  const rows = [];
  if (!Array.isArray(raw)) return rows;
  for (const row of raw) {
    if (!Array.isArray(row) || row.length !== 4) continue;
    if (typeof row[0] !== 'string') continue;
    if (!Number.isInteger(row[1]) || !Number.isInteger(row[2]) || !Number.isInteger(row[3])) continue;
    rows.push([row[0], row[1], row[2], row[3]]);
  }
  return rows.slice(-HIST_MAX);
}

function modeName(mode) {
  return Object.prototype.hasOwnProperty.call(MODE_LABEL, mode) ? MODE_LABEL[mode] : mode;
}

function winnerWord(win) {
  if (win === 0) return 'Red win';
  if (win === 1) return 'Blue win';
  return 'Draw';
}

export function onSnapshot(state, f) {
  const st = state && typeof state === 'object' ? state : {};
  syncCache(st);
  const src = f ? f['team-objectives'] : null;
  const a = parseActive(src && src.a);
  const cd = Math.max(0, Number(src && src.cd) || 0);
  const r = parseRoster(src && src.r);
  const h = parseHistory(src && src.h);
  UI.a = a;
  UI.cd = cd;
  UI.r = r;
  UI.team = new Map(r);
  UI.h = h;
  const last = h.length ? h[h.length - 1] : null;
  const histKey = last ? last.join('|') : '';
  const key = a ? [a[0], a[4], a[1], a[2], a[3]].join('|') : 'idle';
  if (UI.lastKey && UI.lastKey !== 'idle' && key === 'idle' && last && histKey !== UI.lastHist) {
    const winner = last[3];
    UI.flashText = winner === 0 ? 'RED WINS' : winner === 1 ? 'BLUE WINS' : 'DRAW';
    const now = Number(st.now);
    UI.flashAt = Number.isFinite(now) ? now : 0;
  }
  UI.lastKey = key;
  UI.lastHist = histKey;
}

function strokeRing(ctx, x, y) {
  if (typeof ctx.beginPath === 'function') ctx.beginPath();
  if (typeof ctx.ellipse === 'function') {
    ctx.ellipse(x, y, RING_RX, RING_RY, 0, 0, Math.PI * 2);
  } else if (typeof ctx.arc === 'function') {
    ctx.arc(x, y, RING_RX, 0, Math.PI * 2);
  }
  if (typeof ctx.stroke === 'function') ctx.stroke();
}

export function drawWorld(ctx, cam, state) {
  if (!ctx || (typeof ctx !== 'object' && typeof ctx !== 'function')) return;
  if (!state || typeof state !== 'object') return;
  if (state.id == null || !state.snap || !UI.team.size) return;
  const rows = Array.isArray(state.snap.p) ? state.snap.p : [];
  let saved = false;
  if (typeof ctx.save === 'function') {
    ctx.save();
    saved = true;
  }
  try {
    ctx.lineWidth = RING_WIDTH;
    ctx.globalAlpha = RING_ALPHA;
    for (const row of rows) {
      if (!row || typeof row !== 'object' || row.dead) continue;
      if (!UI.team.has(row.id)) continue;
      if (!Number.isFinite(row.x) || !Number.isFinite(row.y)) continue;
      const bit = UI.team.get(row.id);
      ctx.strokeStyle = bit === 1 ? COLORS.blue : COLORS.red;
      strokeRing(ctx, row.x, row.y + RING_DY);
    }
  } finally {
    if (saved && typeof ctx.restore === 'function') ctx.restore();
  }
}

function drawActiveStrip(ctx, W, H) {
  const a = UI.a;
  if (!a) return;
  const mode = a[0];
  const timeLeft = a[1];
  const red = a[2];
  const blue = a[3];
  const need = a[4];
  const w = Math.min(440, W - 24);
  const x = (W - w) / 2;
  const y = Math.max(10, H - 66);
  ctx.fillStyle = COLORS.scrim;
  if (typeof ctx.fillRect === 'function') ctx.fillRect(x, y, w, STRIP_H);
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = 2;
  if (typeof ctx.strokeRect === 'function') ctx.strokeRect(x, y, w, STRIP_H);
  const text = `${MODE_LABEL[mode]} ${red}/${need} · ${timeLeft}s · Blue ${blue}/${need}`;
  ctx.fillStyle = COLORS.paper;
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (typeof ctx.fillText === 'function') ctx.fillText(text, x + w / 2, y + STRIP_H / 2);
  const ratio = red / (red + blue + 1e-9);
  const leftW = w * ratio;
  ctx.fillStyle = COLORS.red;
  if (typeof ctx.fillRect === 'function') ctx.fillRect(x, y + STRIP_H, leftW, TUG_H);
  ctx.fillStyle = COLORS.blue;
  if (typeof ctx.fillRect === 'function') ctx.fillRect(x + leftW, y + STRIP_H, w - leftW, TUG_H);
}

function drawFlashStrip(ctx, W) {
  const w = Math.min(240, W - 24);
  const h = 26;
  const x = (W - w) / 2;
  const y = 10;
  ctx.fillStyle = COLORS.scrim;
  if (typeof ctx.fillRect === 'function') ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = 2;
  if (typeof ctx.strokeRect === 'function') ctx.strokeRect(x, y, w, h);
  ctx.fillStyle = COLORS.gold;
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (typeof ctx.fillText === 'function') ctx.fillText(UI.flashText, x + w / 2, y + h / 2);
}

function drawCooldown(ctx, H) {
  const text = `Team challenge ready in ${Math.ceil(UI.cd)}s`;
  ctx.fillStyle = COLORS.muted;
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  if (typeof ctx.fillText === 'function') ctx.fillText(text, 12, Math.max(12, H - 10));
}

export function drawHud(ctx, state) {
  if (!ctx || (typeof ctx !== 'object' && typeof ctx !== 'function')) return;
  if (!state || typeof state !== 'object' || state.id == null || !state.me) return;
  const canvas = ctx.canvas;
  const W = Number(state.W || (canvas && canvas.width)) || 0;
  const H = Number(state.H || (canvas && canvas.height)) || 0;
  if (W < 240) return;
  let saved = false;
  if (typeof ctx.save === 'function') {
    ctx.save();
    saved = true;
  }
  try {
    if (UI.a) drawActiveStrip(ctx, W, H);
    const now = Number(state.now);
    if (UI.flashText && Number.isFinite(now) && now - UI.flashAt < FLASH_MS) drawFlashStrip(ctx, W);
    if (!UI.a && UI.cd > 0 && state.me) drawCooldown(ctx, H);
  } finally {
    if (saved && typeof ctx.restore === 'function') ctx.restore();
  }
}

function sendStart(state, ev, code) {
  if (ev && ev.repeat) return false;
  if (!state || !state.me || typeof state.send !== 'function') return false;
  const mode = MODE_KEY[code];
  if (!mode) return false;
  try {
    state.send({ f: ID, op: 'start', mode });
    return true;
  } catch {
    return false;
  }
}

export const keys = {
  F6(state, ev) {
    return sendStart(state, ev, 'F6');
  },
  F7(state, ev) {
    return sendStart(state, ev, 'F7');
  },
  F8(state, ev) {
    return sendStart(state, ev, 'F8');
  },
};

function applyPanelStyle(el) {
  if (!el || !el.style) return;
  const s = el.style;
  s.color = COLORS.ink;
  s.background = COLORS.paper;
  s.border = `2px solid ${COLORS.trim}`;
  s.padding = '6px 8px';
  s.font = '12px sans-serif';
  s.borderRadius = '4px';
  s.maxWidth = '320px';
  s.whiteSpace = 'pre-line';
}

function ensurePanel() {
  if (UI.el && (UI.el.ownerDocument == null || UI.el.ownerDocument === document) && UI.el.isConnected !== false) {
    return UI.el;
  }
  if (UI.el) {
    UI.el = null;
    UI.html = '';
  }
  const parent = (typeof document.getElementById === 'function' && document.getElementById('hud')) || document.body;
  if (!parent || typeof document.createElement !== 'function') return null;
  const el = document.createElement('div');
  if (!el) return null;
  el.id = 'feat-team-objectives';
  if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
  applyPanelStyle(el);
  if (typeof parent.appendChild === 'function') parent.appendChild(el);
  UI.el = el;
  return el;
}

function panelText(state) {
  const lines = [
    'Team Objectives — F6 orbs · F7 sites · F8 relics',
    'Two teams race to 10 points in 90 s; winners gain 3x EXP and +2 bond.',
  ];
  if (!state || !state.me) {
    lines.push('Team Objectives: spectating');
  } else if (UI.a) {
    const mode = UI.a[0];
    const timeLeft = UI.a[1];
    const red = UI.a[2];
    const blue = UI.a[3];
    const need = UI.a[4];
    lines.push(`Mode: ${MODE_LABEL[mode]}`);
    lines.push(`Time left: ${timeLeft}s`);
    lines.push(`Red ${red}/${need} — Blue ${blue}/${need}`);
    lines.push(`Roster: ${UI.team.size} trainers`);
  } else {
    lines.push('No active challenge.');
    if (UI.cd > 0) lines.push(`Ready in ${Math.ceil(UI.cd)}s.`);
  }
  lines.push('Recent results:');
  if (UI.h.length) {
    for (const row of UI.h.slice(-HIST_MAX)) {
      lines.push(`${modeName(row[0])} — Red ${row[1]} Blue ${row[2]} · ${winnerWord(row[3])}`);
    }
  } else {
    lines.push('None yet.');
  }
  return lines.join('\n');
}

export function panel(state) {
  if (typeof document === 'undefined' || !document) return;
  const el = ensurePanel();
  if (!el) return;
  const text = panelText(state);
  if (UI.html !== text) {
    UI.html = text;
    el.textContent = text;
  }
}

export default { id: ID, on: true, onSnapshot, drawWorld, drawHud, keys, panel };
