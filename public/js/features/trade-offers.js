// Trade offers client feature: links pending escrow trades, prompts incoming offers,
// sends/accepts/declines/cancels through the shared `trade-offers` feature and lists them in a HUD panel.
import { COLORS } from '../tokens.js';

const ID = 'trade-offers';
const RANGE = 240;
const UI = { t: -1, id: null, offers: [], done: 0, html: '', el: null, sentAt: -1e9, selfIds: new Set(), span: null, accept: null, decline: null };
let lastState = null;

function resetUI(id, t) {
  UI.t = Number.isFinite(t) ? t : -1;
  UI.id = id;
  UI.offers = []; UI.done = 0; UI.html = ''; UI.sentAt = -1e9;
  UI.selfIds = new Set();
}

function resetIfNeeded(state) {
  const t = Number(state?.snap?.t);
  const id = state?.id ?? null;
  if ((Number.isFinite(t) && t < UI.t) || id !== UI.id) {
    resetUI(id, Number.isFinite(t) ? t : UI.t);
    return true;
  }
  return false;
}

function isHuman(r) {
  return !!r && typeof r === 'object' && !r.w && !r.bt && !Array.isArray(r.np) && r.d !== 1;
}

function humans(state) {
  const rows = state?.snap?.p;
  return Array.isArray(rows) ? rows.filter(isHuman) : [];
}

function nearestHuman(state, ownRow) {
  const rows = state?.snap?.p;
  if (!Array.isArray(rows) || state?.id == null) return null;
  const own = ownRow && ownRow.id === state.id ? ownRow : rows.find(r => r && r.id === state.id);
  if (!own || !Number.isFinite(own.x) || !Number.isFinite(own.y)) return null;
  const maxD = RANGE * RANGE;
  let best = null, bestD = Infinity;
  for (const r of rows) {
    if (!isHuman(r) || r.dead || r.id === state.id || r.id === own.id) continue;
    if (!Number.isFinite(r.x) || !Number.isFinite(r.y)) continue;
    const dx = r.x - own.x, dy = r.y - own.y, d = dx * dx + dy * dy;
    if (d <= maxD && d < bestD) { bestD = d; best = r; }
  }
  return best;
}

function incoming(state) {
  const id = state?.id;
  return id == null ? [] : UI.offers.filter(o => Array.isArray(o) && o.length >= 6 && o[2] === id);
}

function outgoing(state) {
  const id = state?.id;
  return id == null ? [] : UI.offers.filter(o => Array.isArray(o) && o.length >= 6 && o[1] === id);
}

function newest(list) { return list.length ? list[list.length - 1] : null; }

function rowName(state, id) {
  const rows = state?.snap?.p;
  const row = Array.isArray(rows) ? rows.find(r => r && r.id === id) : null;
  if (row && row.n != null && row.n !== '') return String(row.n);
  return id != null && id === state?.id ? 'You' : 'Trainer';
}

function sendMsg(state, msg) {
  if (state && typeof state.send === 'function') state.send({ f: ID, ...msg });
}

export function onSnapshot(state, f) {
  if (!state) return;
  resetIfNeeded(state);
  const t = Number(state.snap?.t);
  if (Number.isFinite(t)) UI.t = t;
  const src = f || state.f || {};
  const frag = src[ID] || (state.f && state.f[ID]) || null;
  const raw = Array.isArray(frag?.o) ? frag.o : [];
  const offers = [];
  for (const o of raw) if (Array.isArray(o) && o.length >= 6) offers.push(o);
  UI.offers = offers;
  const id = state.id ?? null;
  const seen = UI.selfIds || new Set();
  const selfIds = new Set();
  let fresh = false;
  if (id != null) {
    for (const o of offers) {
      if (o[1] !== id) continue;
      selfIds.add(o[0]);
      if (!seen.has(o[0])) fresh = true;
    }
  }
  UI.selfIds = selfIds;
  if (fresh) UI.sentAt = Number(state.now) || 0;
  let done = 0;
  if (Array.isArray(frag?.d) && id != null) {
    for (const row of frag.d) if (Array.isArray(row) && row[0] === id) { done = Number(row[1]) || 0; break; }
  }
  UI.done = Math.max(0, Math.floor(done));
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function drawBubble(ctx, x, y) {
  const w = 18, h = 14;
  const bx = x - w / 2, by = y - h / 2;
  ctx.save();
  try {
    ctx.globalAlpha = 1;
    ctx.fillStyle = COLORS.gold;
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x - 3, by + h - 0.5);
    ctx.lineTo(x, by + h + 4);
    ctx.lineTo(x + 3, by + h - 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    roundRectPath(ctx, bx, by, w, h, 4);
    ctx.fill();
    ctx.stroke();
  } finally {
    ctx.restore();
  }
}

function drawHourglass(ctx, x, y) {
  ctx.save();
  try {
    ctx.globalAlpha = 1;
    ctx.fillStyle = COLORS.info;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(x - 5, y + s * 7); ctx.lineTo(x + 5, y + s * 7); ctx.lineTo(x, y);
      ctx.closePath();
      ctx.fill();
    }
  } finally {
    ctx.restore();
  }
}

export function drawWorld(ctx, cam, state) {
  if (!ctx || state?.id == null || !state.snap || !Array.isArray(state.snap.p)) return;
  const byId = new Map();
  for (const r of state.snap.p) if (r && r.id != null) byId.set(r.id, r);
  const now = Number(state.now) || 0;
  ctx.save();
  try {
    for (const o of UI.offers.slice(0, 6)) {
      if (!Array.isArray(o) || o.length < 6) continue;
      const a = byId.get(o[1]);
      const b = byId.get(o[2]);
      if (!a || !b) continue;
      if (!Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(b.x) || !Number.isFinite(b.y)) continue;
      ctx.globalAlpha = 0.5 + 0.2 * Math.sin(now / 250);
      ctx.strokeStyle = COLORS.info;
      ctx.lineWidth = 2;
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      const ar = Number(a.r) || 0;
      const br = Number(b.r) || 0;
      if (o[2] === state.id) {
        ctx.globalAlpha = 0.6 + 0.35 * Math.sin(now / 180);
        ctx.strokeStyle = COLORS.gold;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(a.x, a.y, ar + 14, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
        drawBubble(ctx, a.x, a.y - ar - 26);
      }
      if (o[1] === state.id) drawHourglass(ctx, b.x, b.y - br - 26);
    }
  } finally {
    ctx.restore();
  }
}

function stripBox(ctx, W, fill, stroke) {
  const sw = Math.min(420, W - 24), sh = 26;
  const x = Math.round((W - sw) / 2), y = 62;
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, sw, sh);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, sw - 1, sh - 1);
  return { x, y, sw, sh };
}

export function drawHud(ctx, state) {
  if (!ctx || state?.id == null || !state.me) return;
  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  if (W < 240) return;
  const now = Number(state.now) || 0;
  const inc = newest(incoming(state));
  const out = newest(outgoing(state));
  ctx.save();
  try {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '12px sans-serif';
    if (inc) {
      const box = stripBox(ctx, W, COLORS.scrim, COLORS.gold);
      ctx.fillStyle = COLORS.paper;
      const label = `${rowName(state, inc[1])} offers ${inc[3] ? 'partner ' : 'item '}${inc[5]} — [ accept / \\ decline  (${inc[4]}s)`;
      ctx.fillText(label, box.x + 10, box.y + box.sh / 2 + 1);
    } else if (out) {
      const box = stripBox(ctx, W, COLORS.scrim, COLORS.info);
      ctx.fillStyle = COLORS.info;
      const label = `Waiting for ${rowName(state, out[2])} · ${out[4]}s · Shift+\\ cancel`;
      ctx.fillText(label, box.x + 10, box.y + box.sh / 2 + 1);
      if (now - UI.sentAt < 900) {
        const tw = typeof ctx.measureText === 'function' ? Number(ctx.measureText(label)?.width) || 0 : 0;
        ctx.fillStyle = COLORS.green;
        ctx.fillText('Sent!', box.x + 16 + tw, box.y + box.sh / 2 + 1);
      }
    }
    if (UI.done > 0 || UI.offers.length > 0) {
      const bx = 12, by = H - 202, bw = 230, bh = 20;
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = COLORS.trim;
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
      ctx.fillStyle = COLORS.paper;
      ctx.fillText(`Trades confirmed: ${UI.done}`, bx + 8, by + bh / 2 + 1);
    }
  } finally {
    ctx.restore();
  }
}

function keyBracketLeft(state, ev) {
  if (!state || state.id == null || !state.snap) return false;
  const rows = Array.isArray(state.snap.p) ? state.snap.p : [];
  const own = rows.find(r => r && r.id === state.id) || null;
  const near = nearestHuman(state, own);
  if (!near) return false;
  sendMsg(state, { op: 'offer', to: near.id, kind: ev?.shiftKey ? 'mon' : 'item' });
  return true;
}

function keyBracketRight(state) {
  const o = newest(incoming(state));
  if (!o) return false;
  sendMsg(state, { op: 'accept', from: o[1] });
  return true;
}

function keyBackslash(state, ev) {
  if (!state || state.id == null) return false;
  if (ev?.shiftKey) {
    const o = newest(outgoing(state));
    if (!o) return false;
    sendMsg(state, { op: 'cancel' });
    return true;
  }
  const o = newest(incoming(state));
  if (!o) return false;
  sendMsg(state, { op: 'decline', from: o[1] });
  return true;
}

export const keys = { BracketLeft: keyBracketLeft, BracketRight: keyBracketRight, Backslash: keyBackslash };

function stylePanel(el) {
  const s = el.style;
  s.color = COLORS.ink;
  s.background = COLORS.paper;
  s.border = `2px solid ${COLORS.trim}`;
  s.padding = '4px 8px';
  s.font = '12px sans-serif';
  s.borderRadius = '4px';
  s.maxWidth = '280px';
  s.whiteSpace = 'pre-line';
}

function styleButton(btn) {
  const s = btn.style;
  s.color = COLORS.ink;
  s.background = COLORS.paper;
  s.border = `1px solid ${COLORS.trim}`;
  s.borderRadius = '3px';
  s.font = '11px sans-serif';
  s.marginLeft = '6px';
  s.cursor = 'pointer';
}

function makeButton(text, onWire) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = text;
  btn.disabled = true;
  styleButton(btn);
  if (typeof btn.addEventListener === 'function') btn.addEventListener('click', onWire);
  return btn;
}

function ensurePanel() {
  if (typeof document === 'undefined') return false;
  let el = UI.el;
  if (!el || el.isConnected === false) {
    const found = typeof document.getElementById === 'function' ? document.getElementById('feat-trade-offers') : null;
    el = found || el || null;
  }
  if (!el) {
    el = document.createElement('div');
    el.id = 'feat-trade-offers';
    if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
    stylePanel(el);
  }
  UI.el = el;
  if (!UI.span || UI.span.parentNode !== el) {
    const accept = makeButton('Accept', () => {
      const o = newest(incoming(lastState));
      if (o) sendMsg(lastState, { op: 'accept', from: o[1] });
    });
    const decline = makeButton('Decline', () => {
      const o = newest(incoming(lastState));
      if (o) sendMsg(lastState, { op: 'decline', from: o[1] });
    });
    const span = document.createElement('span');
    el.appendChild(span);
    el.appendChild(accept);
    el.appendChild(decline);
    UI.span = span;
    UI.accept = accept;
    UI.decline = decline;
  }
  const host = (typeof document.getElementById === 'function' && document.getElementById('hud')) || document.body || null;
  if (host && el.parentNode !== host) host.appendChild(el);
  return true;
}

export function panel(state) {
  lastState = state || null;
  if (typeof document === 'undefined') return;
  resetIfNeeded(state);
  if (!ensurePanel()) return;
  const s = state || {};
  const inc = incoming(s);
  const out = outgoing(s);
  let text;
  if (!s.me) {
    text = 'Trade offers: spectating';
  } else {
    const lines = [`Trade history: ${UI.done} confirmed.`];
    for (const o of inc) lines.push(`Incoming: ${rowName(s, o[1])} → ${o[5]} (${o[4]}s)`);
    for (const o of out) lines.push(`Outgoing: ${o[5]} → ${rowName(s, o[2])} (${o[4]}s)`);
    if (!inc.length && !out.length) lines.push('No trade offers. Stand near a trainer: [ item, Shift+[ partner.');
    text = lines.join('\n');
  }
  if (UI.html !== text) {
    if (UI.span) UI.span.textContent = text;
    UI.html = text;
  }
  const dis = !s.me || inc.length === 0;
  if (UI.accept && UI.accept.disabled !== dis) UI.accept.disabled = dis;
  if (UI.decline && UI.decline.disabled !== dis) UI.decline.disabled = dis;
}

export default { id: ID, on: true, onSnapshot, drawWorld, drawHud, keys, panel };
