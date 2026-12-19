import { COLORS } from '../tokens.js';

const FLASH_MS = 4000;
const MAX_SHOW = 8;
const PANEL_TITLE = 'Tourney Board — Insert open (Shift fee 2) · Delete join';
const RULE_LINE = 'Host a 30 s registration window; 4+ entrants pay the fee into a bond purse, fewer are refunded.';
const FRAG = 'tourney-board';
const ID = 'tourney-board';
const HIST_MAX = 3;
const WINDOW_SEC = 30;

const UI = {
  t: -1,
  id: null,
  w: null,
  c: 0,
  h: [],
  boardKey: '',
  lastHist: '',
  flashAt: -1e9,
  flashText: '',
  open: true,
  html: '',
  el: null,
};

function resetUI() {
  UI.t = -1;
  UI.id = null;
  UI.w = null;
  UI.c = 0;
  UI.h = [];
  UI.boardKey = '';
  UI.lastHist = '';
  UI.flashAt = -1e9;
  UI.flashText = '';
  UI.open = true;
  UI.html = '';
}

function parseBoard(raw) {
  if (!Array.isArray(raw) || raw.length !== 6) return null;
  const host = raw[0];
  const x = raw[1];
  const y = raw[2];
  const left = raw[3];
  const fee = raw[4];
  const ents = raw[5];
  if (!Number.isInteger(host)) return null;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (!Number.isFinite(left) || left < 0) return null;
  if (fee !== 1 && fee !== 2) return null;
  if (!Array.isArray(ents)) return null;
  const list = [];
  for (let i = 0; i < ents.length && list.length < MAX_SHOW; i++) {
    if (Number.isInteger(ents[i])) list.push(ents[i]);
  }
  return [host, x, y, left, fee, list];
}

function parseHistory(raw) {
  const out = [];
  if (!Array.isArray(raw)) return out;
  for (let i = 0; i < raw.length; i++) {
    const row = raw[i];
    if (!Array.isArray(row) || row.length < 3) continue;
    out.push([Number(row[0]) || 0, Number(row[1]) || 0, Number(row[2]) || 0]);
  }
  if (out.length > HIST_MAX) out.splice(0, out.length - HIST_MAX);
  return out;
}

export function nameOf(state, id) {
  const rows = state?.snap?.p;
  if (Array.isArray(rows) && id != null) {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!row) continue;
      if (row.id !== id && String(row.id) !== String(id)) continue;
      const n = row.n;
      if (n != null && String(n).trim() !== '') return String(n);
      break;
    }
  }
  return 'Trainer ' + id;
}

export function fmtList(state, ids) {
  if (!Array.isArray(ids) || !ids.length) return '';
  const names = [];
  const cap = Math.min(ids.length, 4);
  for (let i = 0; i < cap; i++) names.push(nameOf(state, ids[i]));
  let text = names.join(', ');
  if (ids.length > 4) text += ' +' + (ids.length - 4) + ' more';
  return text;
}

export function onSnapshot(state, f) {
  const s = state || {};
  const snapT = Number(s.snap?.t);
  const t = Number.isFinite(snapT) ? snapT : 0;
  const sid = s.id ?? null;
  if (UI.id !== sid || (UI.t >= 0 && t < UI.t)) resetUI();
  UI.t = t;
  UI.id = sid;
  const now = Number(s.now) || 0;
  const src = f ? f[FRAG] : null;
  const w = parseBoard(src ? src.w : null);
  UI.w = w;
  UI.c = Math.max(0, Number(src ? src.c : 0) || 0);
  const hist = parseHistory(src ? src.h : null);
  UI.h = hist;
  if (hist.length) {
    const row = hist[hist.length - 1];
    const ser = JSON.stringify(row);
    if (UI.lastHist !== '' && ser !== UI.lastHist) {
      UI.flashText = 'TOURNEY CHAMPION: ' + nameOf(s, row[0]) + ' +' + row[1] + ' bond';
      UI.flashAt = now;
    }
    UI.lastHist = ser;
  } else {
    UI.lastHist = '';
  }
  UI.boardKey = w ? [w[0], w[3] > 0 ? 1 : 0, w[4], w[5].length].join('|') : 'idle';
}

function outlineText(ctx, text, x, y, fill) {
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = COLORS.ink;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

export function drawWorld(ctx, cam, state) {
  if (!ctx || state?.id == null || !state.snap || !UI.w) return;
  const now = Number(state.now) || 0;
  const cx = UI.w[1];
  const cy = UI.w[2];
  ctx.save();
  try {
    const pulse = 70 + Math.sin(now / 240) * 6;
    ctx.globalAlpha = 0.8;
    ctx.strokeStyle = COLORS.gold;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, 64, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    outlineText(
      ctx,
      `TOURNEY ${UI.w[3]}s · ${UI.w[5].length}/${MAX_SHOW}`,
      cx,
      cy - 84,
      COLORS.paper
    );
    outlineText(ctx, `fee ${UI.w[4]} bond`, cx, cy - 68, COLORS.gold);
  } finally {
    ctx.restore();
  }
}

export function drawHud(ctx, state) {
  if (!ctx || state?.id == null || !state.me) return;
  const W = Number(state.W || ctx.canvas?.width) || 0;
  const H = Number(state.H || ctx.canvas?.height) || 0;
  if (W < 240 || H <= 0) return;
  const now = Number(state.now) || 0;
  ctx.save();
  try {
    if (UI.w) {
      const bw = Math.min(360, W - 24);
      const bx = (W - bw) / 2;
      const by = Math.max(10, H - 66);
      const bh = 26;
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(bx, by, bw, bh);
      const frac = Math.max(0, Math.min(1, UI.w[3] / WINDOW_SEC));
      if (frac > 0) {
        ctx.fillStyle = COLORS.gold;
        ctx.fillRect(bx + 1, by + bh - 3, Math.max(0, bw - 2) * frac, 3);
      }
      ctx.lineWidth = 2;
      ctx.strokeStyle = COLORS.gold;
      ctx.strokeRect(bx + 1, by + 1, bw - 2, bh - 2);
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = COLORS.paper;
      ctx.fillText(
        `TOURNEY ${UI.w[3]}s · ${UI.w[5].length}/${MAX_SHOW} · fee ${UI.w[4]}`,
        bx + bw / 2,
        by + 12
      );
    } else if (UI.c > 0) {
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = COLORS.muted;
      ctx.fillText(`Tourney board ready in ${Math.ceil(UI.c)}s`, 12, H - 10);
    }
    if (now - UI.flashAt < FLASH_MS) {
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      let tw = 200;
      if (typeof ctx.measureText === 'function') {
        const m = ctx.measureText(UI.flashText);
        if (m && Number.isFinite(m.width)) tw = m.width;
      }
      const fw = Math.min(W - 24, Math.max(160, tw + 28));
      const fx = (W - fw) / 2;
      const fy = 10;
      const fh = 30;
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(fx, fy, fw, fh);
      ctx.lineWidth = 2;
      ctx.strokeStyle = COLORS.gold;
      ctx.strokeRect(fx + 1, fy + 1, fw - 2, fh - 2);
      ctx.fillStyle = COLORS.gold;
      ctx.fillText(UI.flashText, W / 2, fy + fh / 2);
    }
  } finally {
    ctx.restore();
  }
}

function canSend(state) {
  return !!(state && state.me && typeof state.send === 'function');
}

function sendOp(state, msg) {
  try {
    state.send(msg);
    return true;
  } catch (e) {
    return false;
  }
}

const keys = {
  Insert(state, ev) {
    if (ev?.repeat) return false;
    if (!canSend(state)) return false;
    const fee = ev?.shiftKey ? 2 : 1;
    return sendOp(state, { f: FRAG, op: 'open', fee });
  },
  Delete(state, ev) {
    if (ev?.repeat) return false;
    if (!canSend(state)) return false;
    return sendOp(state, { f: FRAG, op: 'join' });
  },
};

function ensurePanel() {
  if (typeof document === 'undefined') return null;
  let el = UI.el;
  if (!el) {
    el = document.getElementById('feat-tourney-board');
    if (!el) {
      el = document.createElement('div');
      el.id = 'feat-tourney-board';
      el.setAttribute('aria-live', 'polite');
      const host = document.getElementById('hud') || document.body;
      if (host) host.appendChild(el);
    }
    UI.el = el;
  }
  const st = el.style;
  if (st) {
    st.color = COLORS.ink;
    st.background = COLORS.paper;
    st.border = '2px solid ' + COLORS.trim;
    st.padding = '6px 8px';
    st.font = '12px sans-serif';
    st.borderRadius = '4px';
    st.maxWidth = '330px';
    st.whiteSpace = 'pre-line';
  }
  return el;
}

export function panel(state) {
  const el = ensurePanel();
  if (!el) return;
  const s = state || {};
  const lines = [PANEL_TITLE, RULE_LINE];
  if (!s.me) {
    lines.push('Tourney Board: spectating');
  } else if (UI.w) {
    lines.push('Host: ' + nameOf(s, UI.w[0]));
    lines.push(
      `Fee: ${UI.w[4]} bond · entrants ${UI.w[5].length}/${MAX_SHOW} · ${UI.w[3]}s left`
    );
    lines.push('Entrants: ' + fmtList(s, UI.w[5]));
  } else {
    lines.push('No open board.');
    if (UI.c > 0) lines.push(`Next board in ${Math.ceil(UI.c)}s.`);
  }
  lines.push('Recent champions:');
  if (UI.h.length) {
    for (let i = 0; i < UI.h.length; i++) {
      const row = UI.h[i];
      lines.push(
        `${nameOf(s, row[0])} — purse ${row[1]} bond · ${row[2]} entrants`
      );
    }
  } else {
    lines.push('None yet.');
  }
  const text = lines.join('\n');
  if (UI.html !== text) {
    UI.html = text;
    el.textContent = text;
  }
}

export default { id: ID, on: true, onSnapshot, drawWorld, drawHud, keys, panel };
