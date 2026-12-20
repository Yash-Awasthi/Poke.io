import { COLORS } from '../tokens.js';

const RADIUS = 70;
const NEAR_RANGE = 600;
const POST_H = 34;
const POST_W = 22;
const TITLE = 'Trail Signs — F7 read · PageUp toggle';
const RULE = 'Stand within 70 px of a carved signpost and press F7 for a route hint; the first read maps the sign and pays EXP.';

const UI = { t: -1, id: null, mine: null, n: 0, html: '', el: null, open: true };

function resetUI(state) {
  UI.t = -1;
  UI.id = state?.id ?? null;
  UI.mine = null;
  UI.n = 0;
  UI.html = '';
}

function distToMine(state) {
  const me = state?.me;
  if (!UI.mine || !me) return Infinity;
  if (!Number.isFinite(me.x) || !Number.isFinite(me.y)) return Infinity;
  return Math.hypot(me.x - UI.mine.x, me.y - UI.mine.y);
}

function validRow(row) {
  if (!Array.isArray(row) || row.length !== 7) return false;
  if (!Number.isFinite(row[0]) || !Number.isFinite(row[1]) || !Number.isFinite(row[2])) return false;
  if (typeof row[3] !== 'string' || typeof row[4] !== 'string') return false;
  if (row[5] !== 0 && row[5] !== 1) return false;
  if (!Number.isFinite(row[6])) return false;
  return true;
}

function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  try {
    const snap = state.snap;
    const id = state.id ?? null;
    const t = Number.isFinite(snap?.t) ? snap.t : null;
    if (UI.id !== id || (t != null && UI.t >= 0 && t < UI.t)) resetUI(state);
    UI.id = id;
    if (t != null) UI.t = t;

    const src = f && typeof f === 'object' ? f['trail-signs'] : null;
    UI.n = Math.max(0, src?.n | 0);
    const row = src?.p?.[id];
    UI.mine = validRow(row)
      ? {
          id: row[0] | 0,
          x: row[1],
          y: row[2],
          an: String(row[3]).trim().slice(0, 20),
          bn: String(row[4]).trim().slice(0, 20),
          seen: !!row[5],
          paces: Math.max(1, row[6] | 0),
        }
      : null;
  } catch (e) {
    void e;
    UI.mine = null;
  }
}

function drawPost(ctx, x, y, px, alpha) {
  ctx.fillStyle = COLORS.inkSoft;
  ctx.fillRect(x - 3, y - POST_H, 6, POST_H);
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = px;
  ctx.strokeRect(x - 3, y - POST_H, 6, POST_H);

  ctx.save();
  ctx.globalAlpha = alpha * 0.5;
  ctx.beginPath();
  ctx.ellipse(x, y + 2, 14, 5, 0, 0, Math.PI * 2);
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = px;
  ctx.stroke();
  ctx.restore();
}

function drawBoard(ctx, x, y, px, seen) {
  const dir = seen ? 1 : -1;
  const bx = x + (dir > 0 ? 2 : -POST_W - 2);
  const by = y - POST_H - 12;
  ctx.fillStyle = seen ? COLORS.gold : COLORS.paper;
  ctx.fillRect(bx, by, POST_W, 12);
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = px;
  ctx.strokeRect(bx, by, POST_W, 12);

  ctx.fillStyle = COLORS.ink;
  ctx.beginPath();
  if (dir > 0) {
    ctx.moveTo(bx + POST_W + 5, by + 6);
    ctx.lineTo(bx + POST_W, by + 1);
    ctx.lineTo(bx + POST_W, by + 11);
  } else {
    ctx.moveTo(bx - 5, by + 6);
    ctx.lineTo(bx, by + 1);
    ctx.lineTo(bx, by + 11);
  }
  ctx.closePath();
  ctx.fill();
}

function drawPin(ctx, x, y, px, seen) {
  const ny = y - POST_H - 20;
  ctx.beginPath();
  ctx.arc(x, ny, 4, 0, Math.PI * 2);
  ctx.lineWidth = px;
  if (seen) {
    ctx.fillStyle = COLORS.gold;
    ctx.fill();
    ctx.strokeStyle = COLORS.ink;
    ctx.stroke();
  } else {
    ctx.strokeStyle = COLORS.muted;
    ctx.stroke();
  }
}

function drawPulse(ctx, x, y, px, now) {
  ctx.save();
  ctx.globalAlpha = 0.7;
  ctx.beginPath();
  const pulse = 26 + Math.sin((Number.isFinite(now) ? now : 0) / 240) * 3;
  ctx.arc(x, y - POST_H / 2, pulse, 0, Math.PI * 2);
  ctx.lineWidth = 2 * px;
  ctx.strokeStyle = COLORS.info;
  ctx.stroke();
  ctx.restore();

  const ly = y - POST_H - 30;
  ctx.save();
  ctx.font = 'bold 10px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3 * px;
  ctx.strokeStyle = COLORS.ink;
  ctx.strokeText('F7', x, ly);
  ctx.fillStyle = COLORS.paper;
  ctx.fillText('F7', x, ly);
  ctx.restore();
}

function drawWorld(ctx, cam, state) {
  if (!ctx || typeof ctx.save !== 'function' || typeof ctx.restore !== 'function') return;
  if (state?.id == null || !state.snap || !UI.mine) return;
  ctx.save();
  try {
    const z = cam?.z || 1;
    const px = 1 / Math.max(0.01, Math.abs(z));
    const x = UI.mine.x;
    const y = UI.mine.y;
    const near = distToMine(state) <= NEAR_RANGE;
    const alpha = near ? 1 : 0.55;
    ctx.globalAlpha = alpha;

    drawPost(ctx, x, y, px, alpha);
    ctx.globalAlpha = alpha;
    drawBoard(ctx, x, y, px, UI.mine.seen);
    ctx.globalAlpha = alpha;
    drawPin(ctx, x, y, px, UI.mine.seen);
    if (near) {
      ctx.globalAlpha = alpha;
      drawPulse(ctx, x, y, px, state.now);
    }
  } catch (e) {
    void e;
  } finally {
    ctx.restore();
  }
}

function drawHud(ctx, state) {
  if (!ctx || typeof ctx.save !== 'function' || typeof ctx.restore !== 'function') return;
  if (state?.id == null || !state.me || !UI.mine) return;
  ctx.save();
  try {
    const W = Number(state.W ?? ctx.canvas?.width) || 0;
    const H = Number(state.H ?? ctx.canvas?.height) || 0;
    if (!(W >= 240)) return;
    const d = distToMine(state);
    if (!(d <= RADIUS)) return;
    const w = Math.min(400, W - 24);
    const y = Math.max(10, H - 66);
    const x = (W - w) / 2;
    const text = `F7 read signpost · ${UI.mine.an} to ${UI.mine.bn} (${UI.mine.paces} paces)`;

    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, w, 26);
    ctx.strokeStyle = UI.mine.seen ? COLORS.green : COLORS.gold;
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, w - 2, 24);
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.paper;
    ctx.fillText(text, W / 2, y + 13, Math.max(20, W - 60));
  } catch (e) {
    void e;
  } finally {
    ctx.restore();
  }
}

const keys = {
  F7(state, ev) {
    if (!state?.me || !UI.mine || typeof state.send !== 'function') return false;
    if (ev?.repeat) return true;
    if (distToMine(state) > RADIUS) return false;
    state.send({ f: 'trail-signs', op: 'inspect', id: UI.mine.id });
    return true;
  },
  PageUp(state) {
    if (!state?.me) return false;
    UI.open = !UI.open;
    return true;
  },
};

function styleEl(el) {
  el.setAttribute('aria-live', 'polite');
  const st = el.style;
  if (!st) return;
  st.background = COLORS.surface;
  st.color = COLORS.ink;
  st.border = `2px solid ${COLORS.trim}`;
  st.borderRadius = '6px';
  st.padding = '8px 10px';
  st.margin = '6px';
  st.font = '12px sans-serif';
  st.lineHeight = '1.45';
  st.whiteSpace = 'pre-line';
  st.boxSizing = 'border-box';
  st.maxWidth = '460px';
}

function ensureEl() {
  if (typeof document === 'undefined' || !document) return null;
  if (UI.el && UI.el.isConnected) return UI.el;
  const parent = document.getElementById('hud') || document.body;
  if (!parent || typeof document.createElement !== 'function') return null;
  let el = document.getElementById('feat-trail-signs');
  if (!el) {
    el = document.createElement('div');
    el.id = 'feat-trail-signs';
  }
  styleEl(el);
  if (!el.parentNode) parent.appendChild(el);
  UI.el = el;
  return el;
}

function panelLines(state) {
  const lines = [TITLE, RULE];
  if (!state?.me) {
    lines.push('Trail Signs: spectating');
  } else if (!UI.mine) {
    lines.push('No signpost within range in this world.');
  } else {
    lines.push(`Signposts in world: ${UI.n}`);
    lines.push(`Nearest: ${UI.mine.an} <-> ${UI.mine.bn}`);
    lines.push(`Position: (${UI.mine.x}, ${UI.mine.y})`);
    lines.push(`Distance: ${Math.round(distToMine(state) / 4)} paces`);
    lines.push(`State: ${UI.mine.seen ? 'mapped' : 'unmapped — press F7 within 70 px'}`);
  }
  return lines.join('\n');
}

function panel(state) {
  try {
    const el = ensureEl();
    if (!el) return;
    const open = !!UI.open;
    if (el.style) el.style.display = open ? 'block' : 'none';
    if (!open) return;
    const text = panelLines(state);
    if (text !== UI.html) {
      el.textContent = text;
      UI.html = text;
    }
  } catch (e) {
    void e;
  }
}

export default { id: 'trail-signs', on: true, onSnapshot, drawWorld, drawHud, keys, panel };
