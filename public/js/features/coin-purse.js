// Coin purse client: HUD coin chip and a small panel with one heal action, both fed by the
// shared `coin-purse` snapshot fragment. Reads only state.f and never mutates state.
import { COLORS } from '../tokens.js';

const FRAG_KEY = 'coin-purse';
const PANEL_ID = 'feat-coin-purse';
const BTN_ID = 'feat-coin-purse-heal';
const CHIP_W = 150;
const CHIP_H = 22;
const HEAL_LABEL = 'Heal 25% (12 coins)';

const UI = {
  id: null,
  el: null,
  label: null,
  btn: null,
  state: null,
  text: '',
  styled: false,
};

function finiteInt(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

function readRow(state, f) {
  if (!state || typeof state !== 'object' || state.id == null) return null;
  let frag = null;
  if (f && typeof f === 'object' && f[FRAG_KEY] !== undefined) frag = f[FRAG_KEY];
  else if (state.f && typeof state.f === 'object') frag = state.f[FRAG_KEY];
  const rows = frag && typeof frag === 'object' ? frag.p : null;
  if (!rows || typeof rows !== 'object') return null;
  const raw = rows[String(state.id)];
  if (!Array.isArray(raw)) return null;
  return [finiteInt(raw[0]), finiteInt(raw[1]), finiteInt(raw[2]), finiteInt(raw[3])];
}

export function onSnapshot(state, f) {
  UI.id = state?.id ?? null;
  UI.row = readRow(state, f);
}

export function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null) return;
  const row = readRow(state);
  if (!row) return;
  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  if (!(W >= 200) || !(H > 0)) return;
  const x = 12;
  const y = Math.max(8, H - 182);
  const coins = row[0];
  const banked = row[1];
  const label = banked > 0 ? `${coins} coins · bank ${banked}` : `${coins} coins`;
  ctx.save();
  try {
    ctx.globalAlpha = 1;
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, CHIP_W, CHIP_H);
    const cx = x + 11;
    const cy = y + CHIP_H / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.gold;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = COLORS.ink;
    ctx.stroke();
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.paper;
    ctx.fillText(label, x + 22, cy);
  } finally {
    ctx.restore();
  }
}

function styleBar(el) {
  el.style.position = 'fixed';
  el.style.left = '12px';
  el.style.bottom = '206px';
  el.style.display = 'flex';
  el.style.alignItems = 'center';
  el.style.gap = '6px';
  el.style.padding = '4px 8px';
  el.style.color = COLORS.ink;
  el.style.background = COLORS.paper;
  el.style.border = `2px solid ${COLORS.trim}`;
  el.style.borderRadius = '4px';
  el.style.font = '12px sans-serif';
  el.style.pointerEvents = 'auto';
}

function styleButton(btn) {
  btn.style.minHeight = '32px';
  btn.style.padding = '4px 8px';
  btn.style.background = COLORS.surface;
  btn.style.color = COLORS.ink;
  btn.style.border = `2px solid ${COLORS.trim}`;
  btn.style.borderRadius = '4px';
  btn.style.font = '12px sans-serif';
  btn.style.cursor = 'pointer';
}

function healFrom(s) {
  if (!s || !s.inGame || typeof s.send !== 'function') return;
  s.send({ f: FRAG_KEY, op: 'heal' });
}

function mount(doc, state) {
  let el = UI.el;
  if (el && el.isConnected !== false) return el;
  if (typeof doc.getElementById === 'function') {
    const existing = doc.getElementById(PANEL_ID);
    if (existing) {
      UI.el = existing;
      return existing;
    }
  }
  if (typeof doc.createElement !== 'function') return null;
  el = doc.createElement('div');
  el.id = PANEL_ID;
  if (typeof el.setAttribute === 'function') {
    const overlay = state?.overlay !== false && state?.overlay !== 0 && state?.overlay !== '0';
    if (overlay) el.setAttribute('data-feat-overlay', '1');
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', 'Coin purse');
  }
  if (!UI.styled) {
    styleBar(el);
    UI.styled = true;
  }
  const label = doc.createElement('span');
  label.id = PANEL_ID + '-label';
  label.textContent = 'Coins 0';
  el.appendChild(label);
  const btn = doc.createElement('button');
  btn.id = BTN_ID;
  btn.type = 'button';
  btn.textContent = HEAL_LABEL;
  btn.addEventListener('click', ev => {
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    healFrom(UI.state);
  });
  styleButton(btn);
  el.appendChild(btn);
  const host = (typeof doc.getElementById === 'function' && doc.getElementById('hud')) || doc.body;
  if (host && typeof host.appendChild === 'function') host.appendChild(el);
  UI.el = el;
  UI.label = label;
  UI.btn = btn;
  return el;
}

export function panel(state) {
  UI.state = state && typeof state === 'object' ? state : null;
  if (typeof document === 'undefined' || !document) return;
  const el = mount(document, UI.state);
  if (!el) return;
  const row = readRow(UI.state);
  const text = row ? `Coins ${row[0]} · bank ${row[1]}` : 'Coins 0';
  if (text !== UI.text && UI.label) {
    UI.text = text;
    UI.label.textContent = text;
  }
  if (UI.btn) {
    const canHeal = !!(UI.state && UI.state.inGame);
    if (UI.btn.disabled !== !canHeal) UI.btn.disabled = !canHeal;
  }
}

export default {
  id: 'coin-purse',
  on: true,
  onSnapshot,
  drawHud,
  panel,
};
