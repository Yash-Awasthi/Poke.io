// Collection gallery client feature (card 13-2b).
// Renders per-player stamp badges above snapshot rows, a local HUD strip and
// the #feat-collection-gallery panel from the shared collection-gallery fragment.
import { COLORS } from '../tokens.js';

const ID = 'collection-gallery';
const FLASH_MS = 2200;
const PIP_R = 3;
const PIP_GAP = 9;
const ROW_CAP = 8;

const SETS = [
  { id: 'relic-set', n: 'Relic Set', need: 5 },
  { id: 'site-set', n: 'Site Set', need: 5 },
  { id: 'medal-set', n: 'Medal Set', need: 5 },
  { id: 'camp-set', n: 'Camp Set', need: 6 },
  { id: 'bond-set', n: 'Bond Set', need: 48 },
];

const TITLE = 'Collection Gallery — F7 panel, F8 claim ready set';
const RULE = 'Claim at a town or your own camp: +3x EXP, +1 bond, +1 stamp; all five gives a Rare Candy.';
const SPECTATING = 'Collection Gallery: spectating';
const FLASH_MSG = 'Gallery stamp earned!';
const HINT = 'F7 panel · F8 claim';
const BOARD_HEAD = 'Gallery board:';
const BOARD_EMPTY = 'No gallery stamps claimed yet.';
const HUD_LABEL = 'GALLERY';
const FONT_HUD = 'bold 12px sans-serif';
const FONT_SMALL = '10px sans-serif';
const FONT_FLASH = 'bold 13px sans-serif';
const FONT_WORLD = 'bold 11px sans-serif';
const FONT_PANEL = '12px sans-serif';

const UI = {
  t: -1,
  id: null,
  q: {},
  p: {},
  b: [],
  flash: '',
  flashAt: -1e9,
  open: true,
  html: '',
  el: null,
  lastMask: -1,
};

function resetUI() {
  UI.t = -1;
  UI.id = null;
  UI.q = {};
  UI.p = {};
  UI.b = [];
  UI.flash = '';
  UI.flashAt = -1e9;
  UI.html = '';
  UI.lastMask = -1;
}

function toNum(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function toInt(v, fallback) {
  return Math.floor(toNum(v, fallback));
}

function popcount(mask) {
  let n = 0;
  for (let i = 0; i < 5; i++) {
    if (mask & (1 << i)) n++;
  }
  return n;
}

function rowOf(state, id) {
  const rows = state?.snap?.p;
  if (!Array.isArray(rows)) return null;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r && r.id === id) return r;
  }
  return null;
}

function nameOf(state, id) {
  const row = rowOf(state, id);
  if (row && typeof row.n === 'string' && row.n) return row.n;
  return 'Trainer ' + id;
}

function maskOf(pid) {
  return (UI.q[pid] | 0) & 31;
}

function progOf(pid, i) {
  const row = SETS[i];
  const arr = UI.p[pid];
  if (!Array.isArray(arr)) return 0;
  const raw = Number(arr[i]);
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(row.need, Math.floor(raw)));
}

function readyIndex(pid) {
  const mask = maskOf(pid);
  for (let i = 0; i < SETS.length; i++) {
    if ((mask & (1 << i)) === 0 && progOf(pid, i) >= SETS[i].need) return i;
  }
  return -1;
}

function copyMasks(frag) {
  const out = {};
  const src = frag && frag.q;
  if (!src || typeof src !== 'object') return out;
  const keys = Object.keys(src);
  for (let k = 0; k < keys.length; k++) {
    const pid = keys[k];
    const v = Number(src[pid]);
    if (!Number.isFinite(v)) continue;
    out[pid] = Math.max(0, Math.min(31, Math.floor(v)));
  }
  return out;
}

function copyProgress(frag) {
  const out = {};
  const src = frag && frag.p;
  if (!src || typeof src !== 'object') return out;
  const keys = Object.keys(src);
  for (let k = 0; k < keys.length; k++) {
    const pid = keys[k];
    const list = Array.isArray(src[pid]) ? src[pid] : [];
    const arr = [0, 0, 0, 0, 0];
    for (let j = 0; j < 5; j++) {
      const v = Number(list[j]);
      arr[j] = Number.isFinite(v) ? v : 0;
    }
    out[pid] = arr;
  }
  return out;
}

function copyBoard(frag) {
  const out = [];
  const src = frag && frag.b;
  if (!Array.isArray(src)) return out;
  for (let i = 0; i < src.length && out.length < ROW_CAP; i++) {
    const row = src[i];
    if (!Array.isArray(row) || row.length < 3) continue;
    const pid = Number(row[0]);
    const count = Number(row[1]);
    const sum = Number(row[2]);
    if (!Number.isFinite(pid) || !Number.isFinite(count) || !Number.isFinite(sum)) continue;
    out.push([pid, count, sum]);
  }
  return out;
}

function onSnapshot(state, f) {
  const st = state || {};
  const snapT = st.snap && Number.isFinite(Number(st.snap.t)) ? Number(st.snap.t) : null;
  const curId = st.id ?? null;
  if (curId !== UI.id || (snapT !== null && snapT < UI.t)) resetUI();
  if (snapT !== null) UI.t = snapT;
  UI.id = curId;

  const frag = f?.[ID] ?? st.f?.[ID];
  UI.q = copyMasks(frag);
  UI.p = copyProgress(frag);
  UI.b = copyBoard(frag);

  const cur = UI.q[curId] | 0;
  if (cur !== UI.lastMask) {
    if (UI.lastMask >= 0) {
      UI.flash = FLASH_MSG;
      UI.flashAt = Number.isFinite(st.now) ? st.now : 0;
    }
    UI.lastMask = cur;
  }
}

function drawWorld(ctx, cam, state) {
  if (!ctx || state?.id == null || !state?.snap?.p) return;
  const rows = state.snap.p;
  if (!Array.isArray(rows)) return;
  ctx.save();
  try {
    for (let k = 0; k < rows.length; k++) {
      const r = rows[k];
      if (!r || r.id == null) continue;
      const mask = maskOf(r.id);
      if (!mask || r.d) continue;
      const x0 = r.x - 18;
      const y0 = r.y - r.r - 18;
      if (!Number.isFinite(x0) || !Number.isFinite(y0)) continue;
      for (let i = 0; i < 5; i++) {
        const px = x0 + i * PIP_GAP;
        const filled = (mask & (1 << i)) !== 0;
        ctx.beginPath();
        ctx.arc(px, y0, PIP_R, 0, Math.PI * 2);
        ctx.fillStyle = filled ? COLORS.gold : COLORS.scrim;
        ctx.fill();
        if (!filled) {
          ctx.lineWidth = 1;
          ctx.strokeStyle = COLORS.muted;
          ctx.stroke();
        }
      }
      if (mask === 31) {
        ctx.beginPath();
        ctx.arc(x0 + 2 * PIP_GAP, y0, 23, 0, Math.PI * 2);
        ctx.lineWidth = 2;
        ctx.strokeStyle = COLORS.green;
        ctx.stroke();
      }
      if (r.id === state.id && state.now - UI.flashAt < FLASH_MS && UI.flash) {
        ctx.font = FONT_WORLD;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 3;
        ctx.strokeStyle = COLORS.ink;
        ctx.strokeText(UI.flash, r.x, r.y - r.r - 34);
        ctx.fillStyle = COLORS.gold;
        ctx.fillText(UI.flash, r.x, r.y - r.r - 34);
      }
    }
  } finally {
    ctx.restore();
  }
}

function drawBox(ctx, text, x, y, padX, h, color, font, borderColor, borderW) {
  ctx.font = font;
  const tw = ctx.measureText(text).width;
  const bw = tw + padX * 2;
  ctx.fillStyle = COLORS.scrim;
  ctx.fillRect(x, y, bw, h);
  if (borderColor && borderW > 0) {
    ctx.lineWidth = borderW;
    ctx.strokeStyle = borderColor;
    ctx.strokeRect(x + borderW / 2, y + borderW / 2, bw - borderW, h - borderW);
  }
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + padX, y + h / 2);
  return bw;
}

function drawHud(ctx, state) {
  if (!ctx || state?.id == null || !state?.me) return;
  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  if (W < 240) return;
  const mask = maskOf(state.id);
  const count = popcount(mask);
  const ready = readyIndex(state.id);
  ctx.save();
  try {
    const showStrip = count > 0 || !!state.me.camp;
    if (showStrip) {
      const label = HUD_LABEL + ' ' + count + '/5';
      ctx.font = FONT_HUD;
      const bw = ctx.measureText(label).width + 16;
      drawBox(ctx, label, W - bw - 8, 8, 8, 22, COLORS.paper, FONT_HUD, COLORS.gold, 2);
    }
    if (ready >= 0) {
      ctx.font = FONT_SMALL;
      const hw = ctx.measureText(HINT).width + 12;
      const hy = showStrip ? 34 : 8;
      drawBox(ctx, HINT, W - hw - 8, hy, 6, 16, COLORS.amber, FONT_SMALL, COLORS.trim, 1);
    }
    if (state.now - UI.flashAt < FLASH_MS && UI.flash) {
      ctx.font = FONT_FLASH;
      const fw = ctx.measureText(UI.flash).width + 20;
      const fx = Math.max(4, (W - fw) / 2);
      drawBox(ctx, UI.flash, fx, 8, 10, 24, COLORS.gold, FONT_FLASH, COLORS.gold, 1);
    }
  } finally {
    ctx.restore();
  }
}

const keys = {
  F7(state, ev) {
    if (!state?.me) return false;
    UI.open = !UI.open;
    return true;
  },
  F8(state, ev) {
    if (!state?.send || !state?.me || state.me.dead || state.id == null) return false;
    if (!state.f?.[ID]) return false;
    const i = readyIndex(state.id);
    if (i < 0) return false;
    state.send({ f: ID, op: 'claim', id: SETS[i].id });
    return true;
  },
};

function createPanel() {
  let el = document.getElementById('feat-collection-gallery');
  if (!el) {
    el = document.createElement('div');
    el.id = 'feat-collection-gallery';
    el.setAttribute('aria-live', 'polite');
    const host = document.getElementById('hud') || document.body;
    if (host) host.appendChild(el);
  }
  el.style.color = COLORS.ink;
  el.style.background = COLORS.paper;
  el.style.border = '2px solid ' + COLORS.trim;
  el.style.padding = '6px 8px';
  el.style.font = FONT_PANEL;
  el.style.borderRadius = '4px';
  el.style.maxWidth = '330px';
  el.style.whiteSpace = 'pre-line';
  return el;
}

function panelLines(state) {
  const st = state || {};
  const lines = [TITLE, RULE];
  if (!st.me) {
    lines.push(SPECTATING);
  } else {
    const mask = maskOf(st.id);
    for (let i = 0; i < SETS.length; i++) {
      const row = SETS[i];
      const stamped = (mask & (1 << i)) !== 0;
      const prog = progOf(st.id, i);
      const ready = !stamped && prog >= row.need;
      const mark = stamped ? '[STAMP]' : '[ ]';
      lines.push(mark + ' ' + row.n + ' ' + prog + '/' + row.need + (ready ? ' READY' : ''));
    }
    lines.push('Stamps: ' + popcount(mask) + '/' + SETS.length);
  }
  lines.push(BOARD_HEAD);
  if (UI.b.length === 0) {
    lines.push(BOARD_EMPTY);
  } else {
    const n = Math.min(ROW_CAP, UI.b.length);
    for (let i = 0; i < n; i++) {
      const row = UI.b[i];
      lines.push((i + 1) + '. ' + nameOf(st, row[0]) + ' — ' + row[1] + '/5 stamps, progress ' + row[2]);
    }
  }
  if (st.now - UI.flashAt < FLASH_MS && UI.flash) lines.push(UI.flash);
  return lines;
}

function panel(state) {
  if (typeof document === 'undefined') return;
  if (!UI.el || UI.el.isConnected === false) UI.el = createPanel();
  const el = UI.el;
  if (!el) return;
  if (!UI.open) {
    el.style.display = 'none';
    return;
  }
  el.style.display = 'block';
  const html = panelLines(state).join('\n');
  if (html !== UI.html) {
    UI.html = html;
    el.textContent = html;
  }
}

export default { id: ID, on: true, onSnapshot, drawWorld, drawHud, keys, panel };
