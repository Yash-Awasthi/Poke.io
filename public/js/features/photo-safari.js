// Field Safari client: viewfinder ring, shot pips, HUD strip, snap flash, panel and F2 keys.
import { COLORS } from '../tokens.js';

const FRAG = 'photo-safari';
const TIME = 60;
const SHOTS = 3;
const FLASH_MS = 1500;
const MAX_BOARD = 8;
const RING_R = 34;
const TITLE = 'Field Safari - F2 start/snap, Shift+F2 cancel';
const RULES = '3 shots in 60 s; nearest wild (320 px) or site (240 px); repeats score 1';

// Local view cache; wiped on world change (snap.t goes backwards) or local id change.
const UI = {
  t: -1,
  id: null,
  a: {},
  b: [],
  my: null,
  last: '',
  lastPts: 0,
  lastAt: -99,
  flashAt: -1e9,
  html: '',
  el: null,
  lastKey: '',
};

function isFn(v) {
  return typeof v === 'function';
}

function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function resetCache(id, t) {
  UI.t = isNum(t) ? t : -1;
  UI.id = id;
  UI.a = {};
  UI.b = [];
  UI.my = null;
  UI.last = '';
  UI.lastPts = 0;
  UI.lastAt = -99;
  UI.flashAt = -1e9;
  UI.lastKey = '';
}

function syncFrame(state) {
  if (!state) return;
  const t = isNum(state.snap?.t) ? state.snap.t : null;
  const id = state.id ?? null;
  const worldReset = t !== null && UI.t >= 0 && t < UI.t;
  const idChange = id !== UI.id;
  if (worldReset || idChange) {
    resetCache(id, t);
    return;
  }
  UI.id = id;
  if (t !== null) UI.t = t;
}

// Coerce one fragment array cell to a primitive value.
function prim(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'string') return v.length > 24 ? v.slice(0, 24) : v;
  if (typeof v === 'boolean') return v;
  return null;
}

function copyA(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const key of Object.keys(raw)) {
    const row = raw[key];
    if (!Array.isArray(row)) continue;
    const arr = row.slice(0, 13).map(prim);
    while (arr.length < 13) arr.push(null);
    out[key] = arr;
  }
  return out;
}

function copyB(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const row of raw) {
    if (!Array.isArray(row)) continue;
    const arr = row.slice(0, 3).map(prim);
    while (arr.length < 3) arr.push(null);
    out.push(arr);
    if (out.length >= MAX_BOARD) break;
  }
  return out;
}

function rowOf(state, id) {
  const rows = state?.snap?.p;
  if (!Array.isArray(rows)) return null;
  return rows.find(r => r && r.id === id) || null;
}

function nameOf(state, id) {
  const row = rowOf(state, id);
  if (row && typeof row.n === 'string' && row.n) return row.n;
  return 'Trainer ' + id;
}

function myActive() {
  const my = UI.my;
  if (!Array.isArray(my)) return false;
  return isNum(my[0]) && my[0] >= 0 && isNum(my[1]) && isNum(my[2]) && my[1] < my[2] + 0.01;
}

function shotsOf() {
  const n = UI.my && isNum(UI.my[3]) ? Math.floor(UI.my[3]) : 0;
  return Math.max(0, Math.min(SHOTS, n));
}

function ptsOf() {
  return UI.my && isNum(UI.my[4]) ? UI.my[4] : 0;
}

function rivalOf() {
  return UI.my && isNum(UI.my[5]) ? UI.my[5] : 0;
}

function secondsLeft() {
  if (!UI.my) return 0;
  const lim = isNum(UI.my[2]) ? UI.my[2] : TIME;
  const t = isNum(UI.my[1]) ? UI.my[1] : 0;
  return Math.max(0, Math.ceil(lim - t));
}

export function onSnapshot(state, f) {
  if (!state) return;
  syncFrame(state);
  const frag = f && typeof f === 'object' ? f[FRAG] : null;
  UI.a = copyA(frag?.a);
  UI.b = copyB(frag?.b);
  UI.my = state.id != null && UI.a[state.id] ? UI.a[state.id] : null;
  if (UI.my) {
    const lastAt = UI.my[8];
    const lastPts = UI.my[7];
    if (lastAt !== UI.lastAt || lastPts !== UI.lastPts) {
      UI.lastAt = lastAt;
      UI.last = typeof UI.my[6] === 'string' ? UI.my[6] : '';
      UI.lastPts = isNum(lastPts) ? lastPts : 0;
      UI.flashAt = isNum(state.now) ? state.now : 0;
    }
  }
}

function drawPips(ctx, cx, cy, shots) {
  if (!isFn(ctx.beginPath) || !isFn(ctx.arc) || !isFn(ctx.fill)) return;
  const gap = 11;
  const start = cx - ((SHOTS - 1) * gap) / 2;
  for (let i = 0; i < SHOTS; i++) {
    const spent = i < shots;
    ctx.globalAlpha = spent ? 0.35 : 1;
    ctx.beginPath();
    ctx.arc(start + i * gap, cy, 4, 0, Math.PI * 2);
    ctx.fillStyle = spent ? COLORS.muted : COLORS.gold;
    ctx.fill();
    if (isFn(ctx.stroke)) {
      ctx.lineWidth = 1;
      ctx.strokeStyle = COLORS.ink;
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

function drawStyledText(ctx, text, x, y, fill, stroke, lineWidth) {
  if (isFn(ctx.strokeText) && stroke) {
    ctx.lineWidth = lineWidth || 3;
    ctx.strokeStyle = stroke;
    ctx.strokeText(text, x, y);
  }
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

export function drawWorld(ctx, cam, state) {
  if (!ctx || state?.id == null || !state?.snap?.p) return;
  if (!isFn(ctx.save) || !isFn(ctx.restore)) return;
  ctx.save();
  try {
    const now = isNum(state.now) ? state.now : 0;
    const row = rowOf(state, state.id);
    const active = myActive();

    if (active) {
      const tx = UI.my[9];
      const ty = UI.my[10];
      const ringOk = isNum(tx) && isNum(ty) && isFn(ctx.beginPath) && isFn(ctx.arc) && isFn(ctx.stroke);
      if (ringOk) {
        const r = RING_R + Math.sin(now / 180) * 4;
        const tk = typeof UI.my[11] === 'string' ? UI.my[11] : '';
        const outer = tk.charAt(0) === 'w' ? COLORS.red : COLORS.info;
        if (isFn(ctx.setLineDash)) ctx.setLineDash([]);
        ctx.lineWidth = 2;
        ctx.strokeStyle = outer;
        ctx.beginPath();
        ctx.arc(tx, ty, r + 7, 0, Math.PI * 2);
        ctx.stroke();
        if (isFn(ctx.setLineDash)) ctx.setLineDash([10, 6]);
        ctx.lineWidth = 3;
        ctx.strokeStyle = COLORS.gold;
        ctx.beginPath();
        ctx.arc(tx, ty, r, 0, Math.PI * 2);
        ctx.stroke();
        if (isFn(ctx.setLineDash)) ctx.setLineDash([]);
        if (isFn(ctx.moveTo) && isFn(ctx.lineTo)) {
          ctx.lineWidth = 2;
          ctx.strokeStyle = COLORS.paper;
          ctx.beginPath();
          ctx.moveTo(tx - 7, ty);
          ctx.lineTo(tx + 7, ty);
          ctx.moveTo(tx, ty - 7);
          ctx.lineTo(tx, ty + 7);
          ctx.stroke();
        }
      }

      if (row) {
        const rx = isNum(row.x) ? row.x : 0;
        const ry = isNum(row.y) ? row.y : 0;
        const rr = isNum(row.r) ? row.r : 12;
        drawPips(ctx, rx, ry - rr - 14, shotsOf());
        if (isFn(ctx.fillText)) {
          ctx.font = 'bold 12px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'alphabetic';
          drawStyledText(ctx, `SHOTS ${shotsOf()}/${SHOTS}`, rx, ry - rr - 26, COLORS.paper, COLORS.ink, 3);
        }
      }
    }

    const age = now - UI.flashAt;
    if (row && UI.last && age >= 0 && age < FLASH_MS && isFn(ctx.fillText)) {
      const rx = isNum(row.x) ? row.x : 0;
      const ry = isNum(row.y) ? row.y : 0;
      const rr = isNum(row.r) ? row.r : 12;
      const alpha = Math.max(0, Math.min(1, 1 - age / FLASH_MS));
      ctx.globalAlpha = alpha;
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      drawStyledText(ctx, `${UI.last} +${UI.lastPts}`, rx, ry - rr - 46, COLORS.gold, COLORS.ink, 3);
      ctx.globalAlpha = 1;
    }
  } finally {
    ctx.restore();
  }
}

export function drawHud(ctx, state) {
  if (!ctx || state?.id == null || !state?.me) return;
  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  if (!(W >= 240)) return;
  if (!isFn(ctx.save) || !isFn(ctx.restore)) return;
  ctx.save();
  try {
    if (myActive()) {
      const w = Math.min(360, W - 24);
      const x = Math.round((W - w) / 2);
      const y = 10;
      const bar = 24;
      const lim = isNum(UI.my[2]) && UI.my[2] > 0 ? UI.my[2] : TIME;
      const t = isNum(UI.my[1]) ? UI.my[1] : 0;
      const txt = `SAFARI ${shotsOf()}/${SHOTS} · ${ptsOf()}-${rivalOf()} · ${secondsLeft()}s`;
      const frac = Math.max(0, Math.min(1, (lim - t) / lim));

      if (isFn(ctx.fillRect)) {
        ctx.fillStyle = COLORS.scrim;
        ctx.fillRect(x, y, w, bar);
        ctx.fillStyle = COLORS.green;
        ctx.fillRect(x + 2, y + bar - 5, Math.max(0, (w - 4) * frac), 3);
      }
      if (isFn(ctx.strokeRect)) {
        ctx.lineWidth = 2;
        ctx.strokeStyle = COLORS.gold;
        ctx.strokeRect(x + 1, y + 1, w - 2, bar - 2);
      }
      if (isFn(ctx.fillText)) {
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = COLORS.paper;
        ctx.fillText(txt, x + w / 2, y + (bar - 3) / 2 + 0.5);
      }
    } else if (isNum(state.me.actCd) && state.me.actCd > 0) {
      const txt = `Safari cooldown ${Math.ceil(state.me.actCd)}s`;
      if (isFn(ctx.fillText)) {
        ctx.font = '11px sans-serif';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        const tw = isFn(ctx.measureText) ? ctx.measureText(txt).width || 0 : txt.length * 7;
        const right = W - 12;
        if (isFn(ctx.fillRect)) {
          ctx.fillStyle = COLORS.scrim;
          ctx.fillRect(right - tw - 12, 10, tw + 20, 20);
        }
        if (isFn(ctx.strokeRect)) {
          ctx.lineWidth = 1;
          ctx.strokeStyle = COLORS.muted;
          ctx.strokeRect(right - tw - 11, 11, tw + 18, 18);
        }
        ctx.fillStyle = COLORS.paper;
        ctx.fillText(txt, right - 2, 20.5);
      }
    }
  } finally {
    ctx.restore();
  }
}

export const keys = {
  F2(state, ev) {
    if (!state?.send || !state?.me || state.me.dead) return false;
    const my = Array.isArray(UI.my) ? UI.my : null;
    if (my && myActive()) {
      if (ev?.shiftKey) {
        state.send({ f: FRAG, op: 'cancel' });
        return true;
      }
      state.send({ f: FRAG, op: 'snap' });
      return true;
    }
    if (!my && !(state.me.actCd > 0)) {
      state.send({ f: FRAG, op: 'start' });
      return true;
    }
    return false;
  },
};

function ensurePanel() {
  if (UI.el) return UI.el;
  let el = null;
  if (isFn(document.getElementById)) el = document.getElementById('feat-photo-safari');
  if (!el) {
    el = document.createElement('div');
    el.id = 'feat-photo-safari';
    if (isFn(el.setAttribute)) el.setAttribute('aria-live', 'polite');
    const host = document.getElementById('hud') || document.body;
    if (host && isFn(host.appendChild)) host.appendChild(el);
  }
  el.style.color = COLORS.ink;
  el.style.background = COLORS.paper;
  el.style.border = `2px solid ${COLORS.trim}`;
  el.style.padding = '6px 8px';
  el.style.font = '12px sans-serif';
  el.style.borderRadius = '4px';
  el.style.maxWidth = '320px';
  el.style.whiteSpace = 'pre-line';
  UI.el = el;
  return el;
}

export function panel(state) {
  if (typeof document === 'undefined') return;
  let el = null;
  try {
    el = ensurePanel();
  } catch (_) {
    return;
  }
  if (!el) return;

  const lines = [TITLE, RULES];
  if (UI.my) {
    lines.push(`Active: ${ptsOf()} vs ${rivalOf()} · ${shotsOf()}/${SHOTS} shots · ${secondsLeft()}s`);
  }
  if (!state?.me) lines.push('Field Safari: spectating');
  lines.push('Board:');
  if (!UI.b.length) {
    lines.push('No safari wins yet.');
  } else {
    const n = Math.min(UI.b.length, MAX_BOARD);
    for (let i = 0; i < n; i++) {
      const row = UI.b[i];
      const pid = row[0];
      const wins = isNum(row[1]) ? Math.floor(row[1]) : 0;
      const best = isNum(row[2]) ? Math.floor(row[2]) : 0;
      lines.push(`${i + 1}. ${nameOf(state, pid)} — ${wins} wins, best ${best}`);
    }
  }
  const html = lines.join('\n');
  if (UI.html !== html) {
    UI.html = html;
    el.textContent = html;
  }
}

export default { id: FRAG, on: true, onSnapshot, drawWorld, drawHud, keys, panel };
