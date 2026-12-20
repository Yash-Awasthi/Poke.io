// Spar circuit client feature: pending spar invites (HUD strip + world ring),
// F9 invite nearest trainer (Shift stakes 2), F10 accept / F11 decline, result flash and panel.
import { COLORS } from '../tokens.js';

const ID = 'spar-circuit';
const RANGE = 240;
const FLASH_MS = 3000;
const KEY_STAKE = 1;
const SHIFT_STAKE = 2;
const MAX_INVITES = 16;
const MAX_RECORDS = 12;
const MAX_HISTORY = 4;
const LBL = {
  title: 'Spar Circuit — F9 invite (Shift stake 2) · F10 accept · F11 decline',
  rule: 'Invite a nearby trainer within 15 s to a spar; winner takes the bond stake and both heal 15% HP.',
  spectating: 'Spar Circuit: spectating',
  none: 'No pending invites.',
  recent: 'Recent results:',
  empty: 'No spars yet.',
};

const UI = {
  t: -1,
  id: null,
  i: [],
  r: [],
  h: [],
  selfRec: [0, 0, 0],
  recKnown: null,
  flashAt: -1e9,
  flashText: '',
  open: true,
  html: '',
  el: null,
};

function resetUI(state) {
  const t = Number(state?.snap?.t);
  UI.t = Number.isFinite(t) ? t : -1;
  UI.id = state?.id ?? null;
  UI.i = [];
  UI.r = [];
  UI.h = [];
  UI.selfRec = [0, 0, 0];
  UI.recKnown = null;
  UI.flashAt = -1e9;
  UI.flashText = '';
  UI.open = true;
  UI.html = '';
  UI.el = null;
}

function isInt(v) {
  return typeof v === 'number' && Number.isFinite(v) && Math.floor(v) === v;
}

function cleanInvites(raw) {
  const out = [];
  if (!Array.isArray(raw)) return out;
  for (const row of raw) {
    if (out.length >= MAX_INVITES) break;
    if (!Array.isArray(row) || row.length < 4) continue;
    const from = row[0],
      to = row[1],
      stake = row[2],
      left = row[3];
    if (!isInt(from) || !isInt(to)) continue;
    if (stake !== 1 && stake !== 2) continue;
    if (typeof left !== 'number' || !Number.isFinite(left) || left < 0) continue;
    out.push([from, to, stake, left]);
  }
  return out;
}

function cleanRecords(raw) {
  const out = [];
  if (!Array.isArray(raw)) return out;
  for (const row of raw) {
    if (out.length >= MAX_RECORDS) break;
    if (!Array.isArray(row) || row.length < 4) continue;
    if (!isInt(row[0]) || !isInt(row[1]) || !isInt(row[2]) || !isInt(row[3])) continue;
    out.push([row[0], row[1], row[2], row[3]]);
  }
  return out;
}

function cleanHistory(raw) {
  const out = [];
  if (!Array.isArray(raw)) return out;
  for (const row of raw) {
    if (out.length >= MAX_HISTORY) break;
    if (!Array.isArray(row) || row.length < 3) continue;
    if (!isInt(row[0]) || !isInt(row[1]) || !isInt(row[2])) continue;
    out.push([row[0], row[1], row[2]]);
  }
  return out;
}

function nameOf(state, id) {
  const rows = state?.snap?.p;
  if (Array.isArray(rows)) {
    for (const row of rows) {
      if (row && row.id === id) {
        if (row.n != null && row.n !== '') return String(row.n);
        break;
      }
    }
  }
  return 'Trainer ' + id;
}

function pending(state) {
  const id = state?.id;
  if (id == null) return [];
  return UI.i.filter(row => Array.isArray(row) && row[1] === id).sort((a, b) => a[3] - b[3]);
}

function nearTarget(state) {
  const me = state?.me;
  const rows = state?.snap?.p;
  const id = state?.id;
  if (!me || !Array.isArray(rows) || id == null) return null;
  if (!Number.isFinite(me.x) || !Number.isFinite(me.y)) return null;
  let best = null,
    bestD = Infinity;
  for (const row of rows) {
    if (!row || row.id === id || row.id === me.id || row.dead) continue;
    if (!Number.isFinite(row.x) || !Number.isFinite(row.y)) continue;
    const d = Math.hypot(row.x - me.x, row.y - me.y);
    if (d <= RANGE && d < bestD) {
      bestD = d;
      best = row;
    }
  }
  return best;
}

export function onSnapshot(state, f) {
  if (!state) return;
  const t = Number(state?.snap?.t);
  const id = state?.id ?? null;
  if ((Number.isFinite(t) && t < UI.t) || id !== UI.id) resetUI(state);
  if (Number.isFinite(t)) UI.t = t;
  const src = f || state.f || {};
  const frag = src[ID] || (state.f && state.f[ID]) || null;
  UI.i = cleanInvites(frag?.i);
  UI.r = cleanRecords(frag?.r);
  UI.h = cleanHistory(frag?.h);
  const row = id == null ? null : UI.r.find(x => x[0] === id) || null;
  UI.selfRec = row ? [row[1], row[2], row[3]] : [0, 0, 0];
  if (UI.recKnown && UI.selfRec[0] + UI.selfRec[1] > UI.recKnown[0] + UI.recKnown[1]) {
    const last = UI.h.length ? UI.h[UI.h.length - 1] : null;
    if (last && last[0] === id) {
      UI.flashText = 'SPAR WON +' + last[2] + ' bond';
      UI.flashAt = Number(state.now) || 0;
    } else if (last && last[1] === id) {
      UI.flashText = 'SPAR LOST -' + last[2] + ' bond';
      UI.flashAt = Number(state.now) || 0;
    }
  }
  if (id != null) UI.recKnown = UI.selfRec.slice();
}

function drawRing(ctx, row, stake, now) {
  const radius = 20 + Math.sin(now / 180) * 3;
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(row.x, row.y, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
  const label = 'SPAR ' + stake;
  const ly = row.y - radius - 8;
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.lineWidth = 3;
  ctx.strokeStyle = COLORS.ink;
  ctx.strokeText(label, row.x, ly);
  ctx.fillStyle = COLORS.paper;
  ctx.fillText(label, row.x, ly);
}

export function drawWorld(ctx, cam, state) {
  if (!ctx || state?.id == null || !state.snap || !UI.i.length) return;
  const rows = Array.isArray(state.snap.p) ? state.snap.p : [];
  const id = state.id;
  const now = Number(state.now) || 0;
  ctx.save();
  try {
    for (const inv of UI.i) {
      if (!Array.isArray(inv) || inv.length < 4) continue;
      const from = inv[0],
        to = inv[1],
        stake = inv[2];
      if (to !== id && from !== id) continue;
      const otherId = to === id ? from : to;
      const row = rows.find(r => r && r.id === otherId);
      if (!row || !Number.isFinite(row.x) || !Number.isFinite(row.y)) continue;
      drawRing(ctx, row, stake, now);
    }
  } finally {
    ctx.restore();
  }
}

function drawInviteStrip(ctx, state, W) {
  const pend = pending(state);
  if (!pend.length) return;
  const x = 10,
    y = Math.max(10, 54);
  const w = Math.min(330, W - 20),
    h = 26;
  ctx.fillStyle = COLORS.scrim;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
  const p = pend[0];
  const text = nameOf(state, p[0]) + ' invites you to spar (stake ' + p[2] + ') · ' + p[3] + 's · F10 accept · F11 decline';
  ctx.fillStyle = COLORS.paper;
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 8, y + h / 2, w - 16);
}

function drawFlashStrip(ctx, state, W) {
  const now = Number(state.now) || 0;
  if (!UI.flashText || !(now - UI.flashAt < FLASH_MS)) return;
  ctx.font = 'bold 14px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const tw = Math.min(W - 20, 260);
  const x = (W - tw) / 2,
    y = 10,
    h = 28;
  ctx.fillStyle = COLORS.scrim;
  ctx.fillRect(x, y, tw, h);
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, tw - 2, h - 2);
  ctx.fillStyle = COLORS.gold;
  ctx.fillText(UI.flashText, W / 2, y + h / 2, tw - 16);
}

export function drawHud(ctx, state) {
  if (!ctx || state?.id == null || !state.me) return;
  const W = state.W || ctx.canvas?.width;
  const H = state.H || ctx.canvas?.height;
  if (!(W >= 240) || !(H > 0)) return;
  ctx.save();
  try {
    drawInviteStrip(ctx, state, W);
    drawFlashStrip(ctx, state, W);
  } finally {
    ctx.restore();
  }
}

function canSend(state) {
  return !!state && !!state.me && typeof state.send === 'function';
}

function sendOp(state, msg) {
  state.send({ f: ID, ...msg });
  return true;
}

const keys = {
  F9(state, ev) {
    if (!canSend(state)) return false;
    const target = nearTarget(state);
    if (!target) return false;
    return sendOp(state, { op: 'invite', to: target.id, stake: ev?.shiftKey ? SHIFT_STAKE : KEY_STAKE });
  },
  F10(state) {
    if (!canSend(state)) return false;
    const p = pending(state)[0];
    if (!p) return false;
    return sendOp(state, { op: 'accept', from: p[0] });
  },
  F11(state) {
    if (!canSend(state)) return false;
    const p = pending(state)[0];
    if (!p) return false;
    return sendOp(state, { op: 'decline', from: p[0] });
  },
};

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

function ensurePanel() {
  if (typeof document === 'undefined' || !document) return null;
  if (UI.el && UI.el.parentNode) return UI.el;
  let el = null;
  try {
    el = document.getElementById('feat-spar-circuit');
  } catch {
    el = null;
  }
  if (!el) {
    try {
      el = document.createElement('div');
    } catch {
      return null;
    }
    el.id = 'feat-spar-circuit';
    el.setAttribute('aria-live', 'polite');
    stylePanel(el);
    const host = document.getElementById('hud') || document.body;
    if (host) host.appendChild(el);
  }
  UI.el = el;
  return el;
}

export function panel(state) {
  const el = ensurePanel();
  if (!el) return;
  const lines = [LBL.title, LBL.rule];
  if (!state?.me) {
    lines.push(LBL.spectating);
  } else {
    const rec = UI.selfRec || [0, 0, 0];
    lines.push('Record: ' + rec[0] + 'W ' + rec[1] + 'L (streak ' + rec[2] + ')');
    const pend = pending(state);
    if (pend.length) {
      for (const p of pend) {
        lines.push('Invite from ' + nameOf(state, p[0]) + ' — stake ' + p[2] + ', ' + p[3] + 's left');
      }
    } else {
      lines.push(LBL.none);
    }
    lines.push(LBL.recent);
    if (UI.h.length) {
      for (const row of UI.h) {
        lines.push(nameOf(state, row[0]) + ' beat ' + nameOf(state, row[1]) + ' for ' + row[2] + ' bond');
      }
    } else {
      lines.push(LBL.empty);
    }
  }
  const html = lines.join('\n');
  if (html !== UI.html) {
    UI.html = html;
    el.textContent = html;
  }
}

export default { id: ID, on: true, onSnapshot, drawWorld, drawHud, keys, panel };
