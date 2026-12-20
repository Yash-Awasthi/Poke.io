// Client half of evo-rites: small HUD rite chip and a panel with an on/off button.
// Reads only state.f['evo-rites'].p[String(state.id)]; sends only { f: 'evo-rites', op }.
import { COLORS } from '../tokens.js';

const ID = 'evo-rites';
const UI = { row: null, state: null, el: null, txt: null, btn: null, html: '' };
const STYLE =
  'color: ' +
  COLORS.ink +
  '; background: ' +
  COLORS.paper +
  '; border: 2px solid ' +
  COLORS.trim +
  '; padding: 6px 8px; font: 12px sans-serif; border-radius: 4px; max-width: 320px; white-space: pre-line;';

function intIn(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  const i = Math.floor(n);
  return i < lo ? lo : i > hi ? hi : i;
}

function rowFrom(f, id) {
  if (id == null || !f || typeof f !== 'object') return null;
  const frag = f[ID];
  const map = frag && typeof frag === 'object' ? frag.p : null;
  if (!map || typeof map !== 'object') return null;
  const raw = map[String(id)];
  if (!Array.isArray(raw) || raw.length < 5) return null;
  return {
    active: raw[0] ? 1 : 0,
    bond: intIn(raw[1], 0, 255),
    party: intIn(raw[2], 0, 99),
    itemOk: raw[3] ? 1 : 0,
    climateOk: raw[4] ? 1 : 0,
  };
}

function rowOf(state) {
  if (!state || typeof state !== 'object') return null;
  if (state.f && typeof state.f === 'object') return rowFrom(state.f, state.id);
  return UI.row;
}

export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') {
    UI.row = null;
    return;
  }
  const frag = f && typeof f === 'object' ? f : state.f;
  UI.row = rowFrom(frag, state.id);
}

function drawPip(ctx, x, y, ok, label) {
  ctx.fillStyle = ok ? COLORS.green : COLORS.muted;
  ctx.fillRect(x, y, 9, 9);
  ctx.fillStyle = COLORS.paper;
  ctx.font = 'bold 10px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + 12, y + 5);
}

export function drawHud(ctx, state) {
  if (!ctx || typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;
  if (typeof ctx.save !== 'function' || typeof ctx.restore !== 'function') return;
  if (!state || typeof state !== 'object' || state.id == null || !state.me) return;
  const row = rowOf(state);
  if (!row) return;
  const W = state.W || (ctx.canvas && ctx.canvas.width) || 0;
  const H = state.H || (ctx.canvas && ctx.canvas.height) || 0;
  if (!(W >= 260) || !(H > 0)) return;
  const w = 196;
  const h = 36;
  const x = 10;
  const y = Math.max(8, H - 52);
  const bondOk = row.bond >= 25;
  const partyOk = row.party >= 2;
  ctx.save();
  try {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = row.active ? COLORS.gold : COLORS.trim;
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = row.active ? COLORS.gold : COLORS.muted;
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(row.active ? 'EVOLUTION RITE' : 'EVOLUTION RITE OFF', x + 8, y + 4);
    drawPip(ctx, x + 8, y + 20, bondOk, 'B' + row.bond);
    drawPip(ctx, x + 54, y + 20, partyOk, 'P' + row.party);
    drawPip(ctx, x + 96, y + 20, row.itemOk === 1, 'ITEM');
    drawPip(ctx, x + 146, y + 20, row.climateOk === 1, 'SKY');
  } finally {
    ctx.restore();
  }
}

function setAttr(el, name, val) {
  if (el && typeof el.setAttribute === 'function') el.setAttribute(name, val);
}

function removeAttr(el, name) {
  if (el && typeof el.removeAttribute === 'function') el.removeAttribute(name);
}

function sendToggle() {
  const s = UI.state;
  if (!s || s.inGame !== true || typeof s.send !== 'function') return;
  const row = rowOf(s);
  s.send({ f: ID, op: row && row.active ? 'off' : 'on' });
}

function ensureEl() {
  if (UI.el && UI.el.parentNode) return UI.el;
  if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return null;
  const hud = typeof document.getElementById === 'function' ? document.getElementById('hud') : null;
  if (!hud || typeof hud.appendChild !== 'function') return null;
  let el = typeof document.getElementById === 'function' ? document.getElementById('feat-evo-rites') : null;
  if (el && el.parentNode !== hud) el = null;
  if (!el) {
    el = document.createElement('div');
    el.id = 'feat-evo-rites';
    setAttr(el, 'aria-live', 'polite');
    if (el.style) el.style.cssText = STYLE;
    hud.appendChild(el);
    UI.html = '';
    UI.txt = null;
    UI.btn = null;
  }
  if (!UI.txt) {
    const txt = document.createElement('div');
    txt.id = 'feat-evo-rites-text';
    el.appendChild(txt);
    UI.txt = txt;
  }
  if (!UI.btn) {
    const btn = document.createElement('button');
    btn.id = 'feat-evo-rites-toggle';
    if (typeof btn.addEventListener === 'function') btn.addEventListener('click', sendToggle);
    else btn.onclick = sendToggle;
    el.appendChild(btn);
    UI.btn = btn;
  }
  UI.el = el;
  return el;
}

function panelText(state, row) {
  if (!state || state.id == null) return 'Evolution Rites: waiting for a run.';
  if (!row) return 'Evolution Rites: no progress yet.';
  const lines = ['Evolution Rites: ' + (row.active ? 'on' : 'off')];
  lines.push('Bond ' + row.bond + ' · Party ' + row.party);
  lines.push('Item ' + (row.itemOk ? 'ready' : 'needed') + ' · Climate ' + (row.climateOk ? 'ready' : 'not matched'));
  return lines.join('\n');
}

export function panel(state) {
  const s = state && typeof state === 'object' ? state : null;
  if (!s) return null;
  UI.state = s;
  const el = ensureEl();
  if (!el) return null;
  if (s.overlay === true) setAttr(el, 'data-feat-overlay', '1');
  else removeAttr(el, 'data-feat-overlay');
  const row = rowOf(s);
  const text = panelText(s, row);
  if (text !== UI.html) {
    UI.html = text;
    if (UI.txt) UI.txt.textContent = text;
  }
  if (UI.btn) {
    const canSend = s.inGame === true && typeof s.send === 'function';
    UI.btn.textContent = row && row.active ? 'Turn evolution rites off' : 'Turn evolution rites on';
    UI.btn.disabled = !canSend;
  }
  return el;
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
