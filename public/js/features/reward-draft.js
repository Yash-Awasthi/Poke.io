// Reward draft client (#8): three-card HUD chips, keys 1-3 pick / R reroll / L lock, and overlay panel.
import { COLORS } from '../tokens.js';

const F = 'reward-draft';
const KINDS = Object.freeze(['EXP', 'HEAL', 'ORB']);
const TIER_COLORS = Object.freeze([COLORS.trim, COLORS.trim, COLORS.info, COLORS.gold]);
const REROLLS_MAX = 2;
const UI = { state: null, el: null, info: null, buttons: null, html: '', open: false };

function rowOf(state) {
  const row = state?.f?.['reward-draft']?.p?.[String(state?.id)];
  return Array.isArray(row) ? row : null;
}

function isOpen(row) {
  return Array.isArray(row) && !!row[0];
}

function canSend(state) {
  return !!state && !!state.inGame && typeof state.send === 'function';
}

function send(state, msg) {
  if (!canSend(state)) return false;
  try {
    state.send(msg);
    return true;
  } catch {
    return false;
  }
}

function pickHandler(ix) {
  return state => {
    if (!canSend(state)) return false;
    const row = rowOf(state);
    if (!isOpen(row)) return false;
    const choices = Array.isArray(row[5]) ? row[5] : [];
    if (ix >= choices.length) return false;
    return send(state, { f: F, op: 'pick', ix });
  };
}

function opHandler(op) {
  return state => {
    if (!canSend(state)) return false;
    const row = rowOf(state);
    if (!isOpen(row)) return false;
    if (op === 'reroll' && !((Number(row[3]) || 0) < REROLLS_MAX)) return false;
    return send(state, { f: F, op });
  };
}

export const keys = {
  Digit1: pickHandler(0),
  Digit2: pickHandler(1),
  Digit3: pickHandler(2),
  KeyR: opHandler('reroll'),
  KeyL: opHandler('lock'),
};

export function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null) return;
  const row = rowOf(state);
  if (!isOpen(row)) return;
  const W = state.W || (ctx.canvas && ctx.canvas.width) || 0;
  const H = state.H || (ctx.canvas && ctx.canvas.height) || 0;
  if (!(W >= 240) || !(H >= 120)) return;
  const choices = Array.isArray(row[5]) ? row[5].slice(0, 3) : [];
  if (!choices.length) return;

  const cw = 108;
  const ch = 62;
  const gap = 10;
  const total = choices.length * cw + Math.max(0, choices.length - 1) * gap;
  const x0 = Math.max(8, (W - total) / 2);
  const y0 = Math.max(8, H - ch - 54);

  ctx.save();
  try {
    ctx.globalAlpha = 1;
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < choices.length; i++) {
      const c = Array.isArray(choices[i]) ? choices[i] : [];
      const tier = Math.max(1, Math.min(3, Number(c[1]) || 1));
      const x = x0 + i * (cw + gap);
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(x, y0, cw, ch);
      ctx.strokeStyle = TIER_COLORS[tier] || COLORS.trim;
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y0 + 1, cw, ch - 2);
      ctx.fillStyle = COLORS.paper;
      ctx.fillText(KINDS[c[0]] || '?', x + cw / 2, y0 + 18);
      ctx.fillStyle = TIER_COLORS[tier] || COLORS.paper;
      ctx.fillText('T' + tier, x + cw / 2, y0 + 36);
      ctx.fillStyle = COLORS.gold;
      ctx.fillText('[' + (i + 1) + ']', x + cw / 2, y0 + 52);
    }
    const lock = Number(row[4]) || 0;
    const rr = Number(row[3]) || 0;
    const hint = 'R reroll ' + rr + '/' + REROLLS_MAX + '  L ' + (lock ? 'unlock T' + lock : 'lock');
    ctx.fillStyle = COLORS.paper;
    ctx.fillText(hint, W / 2, y0 + ch + 14);
    ctx.fillStyle = COLORS.trim;
    ctx.fillText('luck ' + (Number(row[2]) || 0) + '%', W / 2, y0 + ch + 30);
  } finally {
    ctx.restore();
  }
}

function ensureRoot() {
  if (UI.el) return UI.el;
  if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return null;
  let host = null;
  try {
    host = typeof document.getElementById === 'function' ? document.getElementById('hud') : null;
  } catch {}
  if (!host || typeof host.appendChild !== 'function') return null;
  let el;
  try {
    el = document.createElement('div');
  } catch {
    return null;
  }
  if (!el) return null;
  el.id = 'feat-reward-draft';
  if (typeof el.setAttribute === 'function') {
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', 'Reward draft');
  }
  if (el.style) {
    el.style.cssText =
      'display: flex;' +
      ' align-items: center;' +
      ' gap: 6px;' +
      ' flex-wrap: wrap;' +
      ' color: ' +
      COLORS.ink +
      ';' +
      ' background: ' +
      COLORS.paper +
      ';' +
      ' border: 2px solid ' +
      COLORS.trim +
      ';' +
      ' border-radius: 4px;' +
      ' padding: 6px 8px;' +
      ' font: 12px sans-serif;';
  }
  if ('hidden' in el) el.hidden = true;

  const info = document.createElement('span');
  info.textContent = '';
  el.appendChild(info);
  UI.info = info;

  const mk = (label, run) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    if (b.style) {
      b.style.cssText =
        'color: ' + COLORS.ink + ';' + ' background: ' + COLORS.gold + ';' + ' border: 1px solid ' + COLORS.trim + ';' + ' border-radius: 3px;' + ' padding: 2px 6px;' + ' font: 11px sans-serif;';
    }
    if (typeof b.addEventListener === 'function') {
      b.addEventListener('click', () => {
        if (UI.state) run(UI.state);
      });
    }
    el.appendChild(b);
    return b;
  };
  UI.buttons = {
    p0: mk('1', s => keys.Digit1(s)),
    p1: mk('2', s => keys.Digit2(s)),
    p2: mk('3', s => keys.Digit3(s)),
    reroll: mk('Reroll', s => keys.KeyR(s)),
    lock: mk('Lock', s => keys.KeyL(s)),
  };

  host.appendChild(el);
  UI.el = el;
  UI.html = '';
  return el;
}

function renderPanel(state) {
  const row = rowOf(state);
  const open = isOpen(row);
  const el = ensureRoot();
  if (!el) return;
  UI.open = open;
  if (typeof el.setAttribute === 'function' && typeof el.removeAttribute === 'function') {
    if (open) el.setAttribute('data-feat-overlay', '1');
    else el.removeAttribute('data-feat-overlay');
  }
  if ('hidden' in el) el.hidden = !open;
  else if (el.style) el.style.display = open ? '' : 'none';
  if (!open) {
    if (UI.html !== '') {
      UI.html = '';
      if (UI.info) UI.info.textContent = '';
    }
    return;
  }
  const choices = Array.isArray(row[5]) ? row[5] : [];
  const lock = Number(row[4]) || 0;
  const rr = Number(row[3]) || 0;
  const text = 'Luck ' + (Number(row[2]) || 0) + '% | rerolls ' + rr + '/' + REROLLS_MAX + ' | ' + (lock ? 'locked T' + lock : 'no lock');
  if (text !== UI.html && UI.info) {
    UI.html = text;
    UI.info.textContent = text;
  }
  const b = UI.buttons || {};
  for (let i = 0; i < 3; i++) {
    const btn = b['p' + i];
    if (!btn) continue;
    const c = Array.isArray(choices[i]) ? choices[i] : null;
    const label = c ? i + 1 + ' ' + (KINDS[c[0]] || '?') + ' T' + (Number(c[1]) || 1) : String(i + 1);
    if (btn.textContent !== label) btn.textContent = label;
    btn.disabled = !c;
  }
  if (b.reroll) b.reroll.disabled = !(rr < REROLLS_MAX);
  if (b.lock) {
    const label = lock ? 'Unlock' : 'Lock';
    if (b.lock.textContent !== label) b.lock.textContent = label;
    if (typeof b.lock.setAttribute === 'function') b.lock.setAttribute('aria-pressed', lock ? 'true' : 'false');
  }
}

export function onSnapshot(state) {
  UI.state = state || null;
  if (typeof document === 'undefined') return;
  renderPanel(UI.state);
}

export function panel(state) {
  if (state) UI.state = state;
  renderPanel(UI.state);
}

export default { id: F, on: true, onSnapshot, drawHud, keys, panel };
