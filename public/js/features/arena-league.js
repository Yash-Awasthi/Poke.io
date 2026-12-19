// 10-1b Arena league client: world registration ring, seat ticks, HUD strips, hotkeys and the
// leaderboard panel for the shared arena-league feature fragment. Canvas 2D and DOM only.
import { COLORS } from '../tokens.js';

const ID = 'arena-league';
const OPEN_RANGE = 420;
const REG_TIME = 30;
const CROWN_MS = 8000;
const FLASH_MS = 500;
const TAU = Math.PI * 2;

const UI = {
  t: -1,
  id: null,
  e: null,
  b: [],
  r: null,
  h: [],
  html: '',
  el: null,
  lastSeq: -1,
  champAt: -1e9,
  entSeen: 0,
  flashAt: -1e9,
};

function resetUI(state) {
  UI.t = -1;
  UI.id = state ? state.id ?? null : null;
  UI.e = null;
  UI.b = [];
  UI.r = null;
  UI.h = [];
  UI.html = '';
  UI.el = null;
  UI.lastSeq = -1;
  UI.champAt = -1e9;
  UI.entSeen = 0;
  UI.flashAt = -1e9;
}

function syncWorld(state) {
  if (!state) return;
  const id = state.id ?? null;
  const snapT = state.snap?.t;
  const t = Number.isFinite(snapT) ? snapT : null;
  if ((t != null && t < UI.t) || id !== UI.id) resetUI(state);
  UI.id = id;
  if (t != null) UI.t = t;
}

function copyRows(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.filter(Array.isArray).map(row => [row[0], row[1], row[2], row[3]]);
}

function copyFragment(src) {
  const e = src && Array.isArray(src.e) ? src.e : null;
  UI.e = e
    ? [e[0], e[1], e[2], e[3], e[4], Array.isArray(e[5]) ? e[5].slice(0, 8) : [], e[6]]
    : null;
  UI.b = copyRows(src?.b);
  UI.h = copyRows(src?.h);
  const r = src && Array.isArray(src.r) && src.r.length >= 4 ? src.r : null;
  UI.r = r ? [r[0], r[1], r[2], r[3]] : null;
}

function rowOf(state, id) {
  const rows = state?.snap?.p;
  if (!Array.isArray(rows) || id == null) return null;
  for (const row of rows) if (row && row.id === id) return row;
  return null;
}

function nameOf(state, id) {
  const row = rowOf(state, id);
  if (row && row.n != null && row.n !== '') return String(row.n);
  return 'Trainer ' + id;
}

function onSnapshot(state, f) {
  if (!state) return;
  syncWorld(state);
  const frag = f && typeof f === 'object' ? f : state.f || {};
  copyFragment(frag && typeof frag === 'object' ? frag[ID] : null);
  const now = Number.isFinite(state.now) ? state.now : 0;
  if (UI.r && UI.r[0] !== UI.lastSeq) {
    UI.lastSeq = UI.r[0];
    UI.champAt = now;
  }
  const joined = UI.e ? UI.e[5].length : 0;
  if (joined > UI.entSeen) UI.flashAt = now;
  UI.entSeen = joined;
}

function setDash(ctx, pattern) {
  if (typeof ctx.setLineDash === 'function') ctx.setLineDash(pattern);
}

function measure(ctx, text) {
  if (typeof ctx.measureText === 'function') {
    const m = ctx.measureText(String(text));
    if (m && Number.isFinite(m.width)) return m.width;
  }
  return String(text).length * 7;
}

function outlinedText(ctx, text, x, y, fill, outline, size = 13) {
  ctx.save();
  ctx.font = `bold ${size}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3;
  ctx.strokeStyle = outline;
  if (typeof ctx.strokeText === 'function') ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
  ctx.restore();
}

function fitBannerFont(ctx, text, maxW, base = 13) {
  let size = base;
  ctx.font = `bold ${size}px sans-serif`;
  const w = measure(ctx, text);
  if (w > maxW && w > 0) {
    size = Math.max(9, Math.floor((base * maxW) / w));
    ctx.font = `bold ${size}px sans-serif`;
  }
  return size;
}

function drawPill(ctx, cx, cy, text, bg, fg, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.font = 'bold 12px sans-serif';
  const h = 22;
  const w = Math.max(36, Math.ceil(measure(ctx, text)) + 18);
  const left = cx - w / 2;
  const top = cy - h / 2;
  const r = h / 2;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(left + r, top);
  ctx.lineTo(left + w - r, top);
  ctx.arc(left + w - r, cy, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(left + r, top + h);
  ctx.arc(left + r, cy, r, Math.PI / 2, (Math.PI * 3) / 2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + 0.5);
  ctx.restore();
}

function drawCrown(ctx, cx, cy, s = 10) {
  const pts = [[-s, s * 0.5], [-s, -s * 0.45], [0, s * 0.05], [s, -s * 0.45], [s, s * 0.5]];
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx + pts[0][0], cy + pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(cx + pts[i][0], cy + pts[i][1]);
  ctx.closePath();
  ctx.fillStyle = COLORS.gold;
  ctx.fill();
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = 2;
  if (typeof ctx.stroke === 'function') ctx.stroke();
  ctx.restore();
}

function drawOpenRegistration(ctx, state, host, e, now) {
  const size = Number.isFinite(e[1]) ? e[1] : 0;
  const fee = e[2];
  const tLeft = e[4];
  const ent = Array.isArray(e[5]) ? e[5] : [];
  const joined = ent.length;

  ctx.save();
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = 3;
  setDash(ctx, [12, 10]);
  ctx.globalAlpha = 0.7;
  ctx.beginPath();
  ctx.arc(host.x, host.y, OPEN_RANGE, 0, TAU);
  ctx.stroke();
  ctx.restore();

  for (let i = 0; i < size; i++) {
    const a = (i / size) * TAU - Math.PI / 2;
    const tx = host.x + Math.cos(a) * OPEN_RANGE;
    const ty = host.y + Math.sin(a) * OPEN_RANGE;
    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate(a);
    ctx.fillStyle = i < joined ? COLORS.green : COLORS.muted;
    ctx.fillRect(-5, -2, 10, 4);
    ctx.restore();
  }

  const hr = Number.isFinite(host.r) ? host.r : 16;
  const label = `Arena ${joined}/${size} · ${fee ? 'item fee' : 'free'} · ${tLeft}s`;
  outlinedText(ctx, label, host.x, host.y - hr - 28, COLORS.paper, COLORS.ink);

  const meRow = rowOf(state, state.id);
  if (meRow && !ent.includes(state.id)) {
    const mr = Number.isFinite(meRow.r) ? meRow.r : 16;
    const y = meRow.y - mr - 34;
    const dist = Math.hypot(meRow.x - host.x, meRow.y - host.y);
    if (dist <= OPEN_RANGE) {
      const hot = now - UI.flashAt < FLASH_MS;
      const pulse = hot ? 1 : 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(now / 160));
      drawPill(ctx, meRow.x, y, 'JOIN · =', COLORS.green, COLORS.ink, pulse);
    } else {
      outlinedText(ctx, 'move within 420 px', meRow.x, y, COLORS.amber, COLORS.ink, 12);
    }
  }
}

function drawWorld(ctx, cam, state) {
  if (!ctx || !state || state.id == null || !state.snap?.p) return;
  const now = Number.isFinite(state.now) ? state.now : 0;
  ctx.save();
  try {
    if (UI.e && UI.e[3] === 1) {
      const host = rowOf(state, UI.e[0]);
      if (host && !host.d) drawOpenRegistration(ctx, state, host, UI.e, now);
    }
    if (UI.r && now - UI.champAt < CROWN_MS) {
      const champ = rowOf(state, UI.r[2]);
      if (champ) {
        const r = Number.isFinite(champ.r) ? champ.r : 16;
        drawCrown(ctx, champ.x, champ.y - r - 30, 10);
      }
    }
  } finally {
    ctx.restore();
  }
}

function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me) return;
  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  if (W < 240) return;
  const open = !!(UI.e && UI.e[3] === 1);
  const now = Number.isFinite(state.now) ? state.now : 0;
  const showResult = !open && !!UI.r && now - UI.champAt < CROWN_MS;
  if (!open && !showResult) return;

  ctx.save();
  try {
    const w = Math.min(440, W - 24);
    const x = (W - w) / 2;
    const y = 10;
    const h = 30;
    if (open) {
      const e = UI.e;
      const joined = e[5].length;
      const label =
        `ARENA ${nameOf(state, e[0])} ${joined}/${e[1]} · ${e[4]}s · ` +
        `${e[2] ? 'fee ' + e[6] + ' item(s)' : 'free'}`;
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = COLORS.gold;
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
      fitBannerFont(ctx, label, w - 12, 13);
      ctx.fillStyle = COLORS.paper;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, W / 2, y + 13);
      const left = Math.max(0, Math.min(REG_TIME, Number(e[4]) || 0));
      const frac = left / REG_TIME;
      ctx.fillStyle = COLORS.green;
      ctx.fillRect(x + 2, y + h - 5, Math.max(0, (w - 4) * frac), 3);
    } else {
      const label =
        `ARENA RESULT: ${nameOf(state, UI.r[2])} won ` +
        `(${nameOf(state, UI.r[3])} runner-up)`;
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = COLORS.gold;
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
      fitBannerFont(ctx, label, w - 12, 13);
      ctx.fillStyle = COLORS.gold;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, W / 2, y + h / 2);
    }
  } finally {
    ctx.restore();
  }
}

const keys = {
  Minus(state, ev) {
    if (!state || typeof state.send !== 'function' || !state.me || state.me.dead) return false;
    state.send({ f: ID, op: 'open', size: ev?.shiftKey ? 8 : 4, fee: ev?.altKey ? 1 : 0 });
    return true;
  },
  Equal(state, ev) {
    if (!state || typeof state.send !== 'function' || !UI.e || UI.e[3] !== 1) return false;
    if (UI.e[5].includes(state.id)) return false;
    state.send({ f: ID, op: 'join' });
    return true;
  },
  Backslash(state, ev) {
    if (!state || typeof state.send !== 'function' || !UI.e || UI.e[3] !== 1) return false;
    if (UI.e[0] !== state.id && !UI.e[5].includes(state.id)) return false;
    state.send({ f: ID, op: 'leave' });
    return true;
  },
};

function panelText(state) {
  const lines = ['Arena League — - open (Shift 8 seats, Alt item fee), = join, \\ leave'];
  if (!state?.me) lines.push('Arena League: spectating');
  if (UI.e) {
    const e = UI.e;
    const joined = Array.isArray(e[5]) ? e[5].length : 0;
    lines.push(
      `Open: ${nameOf(state, e[0])} ${joined}/${e[1]}${e[2] ? ' · item fee' : ''} · ${e[4]}s`
    );
  }
  lines.push('Board:');
  const board = Array.isArray(UI.b) ? UI.b.slice(0, 8) : [];
  if (board.length === 0) lines.push('No arena results yet.');
  else {
    for (let i = 0; i < board.length; i++) {
      const row = board[i];
      lines.push(
        `${i + 1}. ${nameOf(state, row[0])} — ${row[1]} events, ${row[2]} titles, ${row[3]} pts`
      );
    }
  }
  if (UI.r) {
    lines.push(`Last: ${nameOf(state, UI.r[2])} beat ${nameOf(state, UI.r[3])} (${UI.r[1]} seats)`);
  }
  return lines.join('\n');
}

function stylePanel(el) {
  const s = el?.style;
  if (!s) return;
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
  if (UI.el) return UI.el;
  if (typeof document === 'undefined') return null;
  let el = null;
  if (typeof document.getElementById === 'function') el = document.getElementById('feat-arena-league');
  if (!el && typeof document.createElement === 'function') {
    el = document.createElement('div');
    el.id = 'feat-arena-league';
    if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
    else el.ariaLive = 'polite';
    stylePanel(el);
    const hud =
      typeof document.getElementById === 'function' ? document.getElementById('hud') : null;
    const host = hud || document.body;
    if (host && typeof host.appendChild === 'function') host.appendChild(el);
  }
  if (el) UI.el = el;
  return el;
}

function panel(state) {
  const text = panelText(state);
  if (typeof document === 'undefined') return;
  const el = ensurePanel();
  if (!el) return;
  if (text !== UI.html) {
    UI.html = text;
    el.textContent = text;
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
