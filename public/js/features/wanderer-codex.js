import { WANDERERS } from '/shared/trainers.js';
import { COLORS, typeColor } from '../tokens.js';

const ID = 'wanderer-codex';
const ROSTER_SIZE = 12;
const LABEL_RANGE = 900;
const SPAR_RANGE = 240;
const PACE_PX = 32;
const FALLBACK = Object.freeze({ n: 'Wanderer', title: 'Traveller', type: 'normal' });
const HUD = Object.freeze({ x: 12, bottom: 124, w: 220, h: 22, gap: 4 });
const PIP = Object.freeze({ w: 14, h: 6, gap: 3 });

const UI = {
  t: -1,
  id: null,
  seen: 0,
  bested: 0,
  html: '',
  el: null,
  sparAt: -1e9,
  lastSpar: null,
};

function safeColor(type) {
  try {
    const color = typeColor(type);
    return typeof color === 'string' ? color : '';
  } catch {
    return '';
  }
}

function toMask(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n >>> 0 : 0;
}

function resetUI() {
  UI.t = -1;
  UI.id = null;
  UI.seen = 0;
  UI.bested = 0;
  UI.html = '';
  UI.el = null;
  UI.sparAt = -1e9;
  UI.lastSpar = null;
}

function syncUI(state) {
  const id = state?.id ?? null;
  const rawT = state?.snap?.t;
  const t = Number.isFinite(rawT) ? rawT : null;
  const worldReset = t !== null && t < UI.t;
  if (worldReset || id !== UI.id) resetUI();
  if (t !== null) UI.t = t;
  UI.id = id;
}

export function countBits(mask) {
  const n = toMask(mask);
  let total = 0;
  for (let i = 0; i < ROSTER_SIZE; i++) {
    total += (n >>> i) & 1;
  }
  return total;
}

function wandererAt(idx) {
  if (Array.isArray(WANDERERS) && Number.isInteger(idx) && idx >= 0 && idx < WANDERERS.length) {
    return WANDERERS[idx] || FALLBACK;
  }
  return FALLBACK;
}

function isWandererRow(row) {
  return !!row && row.w !== 1 && row.bt !== 1 && Array.isArray(row.np) && row.np[0] === 3;
}

export function rowsOf(state) {
  const players = state?.snap?.p;
  if (!Array.isArray(players)) return [];
  return players.filter(isWandererRow);
}

function ownRow(state) {
  const players = state?.snap?.p;
  if (!Array.isArray(players) || state?.id == null) return null;
  return players.find(r => r && r.id === state.id) || null;
}

export function nearest(state) {
  const own = ownRow(state);
  if (!own) return null;
  const ox = Number(own.x);
  const oy = Number(own.y);
  if (!Number.isFinite(ox) || !Number.isFinite(oy)) return null;
  let bestRow = null;
  let bestDist = Infinity;
  for (const row of rowsOf(state)) {
    if (row.d === 1 || row.np[3] === 1) continue;
    const x = Number(row.x);
    const y = Number(row.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const dist = Math.hypot(x - ox, y - oy);
    if (!Number.isFinite(dist) || dist >= bestDist) continue;
    bestDist = dist;
    bestRow = row;
  }
  return bestRow ? { row: bestRow, dist: bestDist } : null;
}

function bodyRadius(row) {
  return Number.isFinite(row.r) ? row.r : 22;
}

function ringRadius(row) {
  return bodyRadius(row) + 10;
}

function drawOutlinedText(ctx, text, x, y) {
  ctx.lineWidth = 3;
  ctx.strokeStyle = COLORS.ink;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = COLORS.paper;
  ctx.fillText(text, x, y);
}

function drawRing(ctx, row) {
  const np = row.np;
  const info = wandererAt(Number(np[2]));
  const body = bodyRadius(row);
  const radius = ringRadius(row);
  ctx.strokeStyle = safeColor(info.type) || COLORS.info;
  ctx.globalAlpha = np[3] ? 0.35 : 0.85;
  ctx.lineWidth = 2;
  ctx.setLineDash(np[4] ? [4, 4] : []);
  ctx.beginPath();
  ctx.arc(row.x, row.y, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  const dotY = row.y - body - 16;
  if (np[5] === 1) {
    ctx.fillStyle = COLORS.green;
    ctx.beginPath();
    ctx.arc(row.x, dotY, 2.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (np[4] === 0 && np[3] === 0) {
    ctx.strokeStyle = COLORS.gold;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(row.x, dotY, 2.5, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawNamePlate(ctx, row, dist) {
  const info = wandererAt(Number(row.np[2]));
  const radius = ringRadius(row);
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  drawOutlinedText(ctx, `Wanderer ${info.n} · ${info.title}`, row.x, row.y - radius - 14);
  drawOutlinedText(ctx, `${Math.round(dist / PACE_PX)} paces`, row.x, row.y + radius + 14);
}

function drawWorld(ctx, cam, state) {
  if (!ctx || state?.id == null || !Array.isArray(state?.snap?.p)) return;
  syncUI(state);
  const rows = rowsOf(state);
  if (!rows.length) return;
  const near = nearest(state);
  for (const row of rows.slice(0, ROSTER_SIZE)) {
    if (row.d === 1) continue;
    if (!Number.isFinite(Number(row.x)) || !Number.isFinite(Number(row.y))) continue;
    try {
      ctx.save();
      try {
        drawRing(ctx, row);
        if (near && near.row === row && near.dist <= LABEL_RANGE && row.np[3] !== 1) {
          drawNamePlate(ctx, row, near.dist);
        }
      } finally {
        ctx.restore();
      }
    } catch {
      continue;
    }
  }
}

function drawHud(ctx, state) {
  if (!ctx || state?.id == null || !state?.me) return;
  syncUI(state);
  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  if (W < 200) return;
  try {
    ctx.save();
    try {
      ctx.globalAlpha = 1;
      ctx.setLineDash([]);
      const x = HUD.x;
      const y = H - HUD.bottom;
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(x, y, HUD.w, HUD.h);
      ctx.fillStyle = COLORS.paper;
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(`Wanderers bested ${countBits(UI.bested)}/12`, x + 8, y + HUD.h / 2);
      const py = y + HUD.h + HUD.gap;
      for (let i = 0; i < ROSTER_SIZE; i++) {
        const px = x + i * (PIP.w + PIP.gap);
        const bested = (UI.bested >>> i) & 1;
        const seen = (UI.seen >>> i) & 1;
        if (bested) {
          ctx.fillStyle = COLORS.green;
          ctx.fillRect(px, py, PIP.w, PIP.h);
        } else if (seen) {
          ctx.fillStyle = COLORS.muted;
          ctx.fillRect(px, py, PIP.w, PIP.h);
        } else {
          ctx.fillStyle = 'transparent';
          ctx.fillRect(px, py, PIP.w, PIP.h);
          ctx.strokeStyle = COLORS.muted;
          ctx.lineWidth = 1;
          ctx.strokeRect(px, py, PIP.w, PIP.h);
        }
      }
    } finally {
      ctx.restore();
    }
  } catch {
    return;
  }
}

const keys = {
  BracketLeft(state, ev) {
    if (typeof state?.send !== 'function' || !state?.me || state.me.dead) return false;
    if (ev?.shiftKey) {
      try {
        state.send({ f: ID, op: 'inspect' });
        return true;
      } catch {
        return false;
      }
    }
    const near = nearest(state);
    if (!near || near.dist > SPAR_RANGE) return false;
    try {
      state.send({ f: ID, op: 'spar', id: near.row.id });
      return true;
    } catch {
      return false;
    }
  },
};

function stylePanel(el) {
  if (!el || !el.style) return;
  const s = el.style;
  s.color = COLORS.ink;
  s.background = COLORS.paper;
  s.border = `2px solid ${COLORS.trim}`;
  s.padding = '4px 8px';
  s.font = '12px sans-serif';
  s.borderRadius = '4px';
  s.pointerEvents = 'none';
  s.maxWidth = '300px';
  s.whiteSpace = 'pre-line';
}

function ensurePanelEl() {
  if (UI.el && UI.el.isConnected !== false) return UI.el;
  if (typeof document === 'undefined' || !document) return null;
  let el = null;
  try {
    const parent = (typeof document.getElementById === 'function' && document.getElementById('hud')) || document.body;
    if (!parent || typeof parent.appendChild !== 'function') return null;
    if (typeof document.getElementById === 'function') el = document.getElementById('feat-wanderer-codex');
    if (!el && typeof document.createElement === 'function') {
      el = document.createElement('div');
      if (!el) return null;
      el.id = 'feat-wanderer-codex';
      parent.appendChild(el);
    }
  } catch {
    return null;
  }
  if (!el) return null;
  if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
  stylePanel(el);
  UI.el = el;
  return el;
}

function panelText(state) {
  if (!state?.me) return 'Wanderer codex: spectating';
  const lines = [`Wanderer codex ${countBits(UI.bested)}/12`];
  for (let i = 0; i < ROSTER_SIZE; i++) {
    const info = wandererAt(i);
    const seen = ((UI.seen >>> i) & 1) === 1;
    const bested = ((UI.bested >>> i) & 1) === 1;
    const mark = bested ? '[x]' : '[ ]';
    const status = bested ? 'bested' : seen ? 'seen' : 'unknown';
    lines.push(`${mark} ${info.n} — ${info.title} (${status})`);
  }
  lines.push('Press [ near a wanderer (240 px) to spar.');
  return lines.join('\n');
}

function panel(state) {
  if (typeof document === 'undefined') return;
  syncUI(state);
  const previous = UI.el;
  const el = ensurePanelEl();
  if (!el) return;
  if (el !== previous) UI.html = '';
  const text = panelText(state);
  if (text !== UI.html) {
    UI.html = text;
    el.textContent = text;
  }
}

function onSnapshot(state, f) {
  try {
    syncUI(state);
    const frag = (f || state?.f)?.[ID];
    const rows = Array.isArray(frag?.d) ? frag.d : [];
    let row = null;
    if (state?.id != null) {
      for (const entry of rows) {
        if (Array.isArray(entry) && entry[0] === state.id) {
          row = entry;
          break;
        }
      }
    }
    UI.seen = row ? toMask(row[1]) : 0;
    UI.bested = row ? toMask(row[2]) : 0;
  } catch {
    UI.seen = 0;
    UI.bested = 0;
  }
}

export default {
  id: ID,
  on: true,
  onSnapshot,
  drawWorld,
  drawHud,
  keys,
  panel,
};
