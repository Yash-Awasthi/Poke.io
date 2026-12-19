import { COLORS } from '../tokens.js';
const ID = 'social-chronicle';
const MAX_HIST = 24;
const MAX_ROWS = 3;
const FLASH_MS = 500;
const STRIP_X = 8;
const STRIP_Y = 146;
const STRIP_W = 218;
const STRIP_H = 22;
const STRIP_PAD = 8;
const STRIP_BORDER = 2;
const STRIP_FONT = 'bold 10px sans-serif';
const TITLE = 'Social Chronicle';
const SUMMARY_TEXT = 'Summary';
const SPECTATING_TEXT = 'Social chronicle: spectating';
const EMPTY_HISTORY_TEXT = 'No social history yet - trade, duel or win a team challenge.';
const BLOCKED_KEYS = Object.freeze(['__proto__', 'constructor', 'prototype']);
const CODE_LABEL = Object.freeze({
  T: 'Trade',
  W: 'Duel win',
  L: 'Duel loss',
  C: 'Team win',
});
export const MILESTONE_UI = Object.freeze([
  Object.freeze({ bit: 1, label: 'First Trade', need: '1 trade' }),
  Object.freeze({ bit: 2, label: 'Trader x5', need: '5 trades' }),
  Object.freeze({ bit: 4, label: 'Duelist x3', need: '3 duel wins' }),
  Object.freeze({ bit: 8, label: 'Team Spirit', need: '1 team win' }),
]);
export const UI = {
  t: -1, id: null, p: {}, h: [], my: null, prev: null, flashAt: -1e9,
  dom: null, statusEl: null, histEl: null, sumBtn: null, lastSig: '', lastState: null,
};
function isRecord(value) { return !!value && typeof value === 'object' && !Array.isArray(value); }
function isFiniteNumber(value) { return typeof value === 'number' && Number.isFinite(value); }
function isPid(value) { return isFiniteNumber(value) || typeof value === 'string'; }
function nonNegInt(value) { return Number.isInteger(value) && value >= 0 ? value : 0; }
function nowOf(state) { return isRecord(state) && isFiniteNumber(state.now) ? state.now : 0; }
function resetRows() { UI.p = {}; UI.h = []; UI.my = null; UI.prev = null; }
function clipText(value, max) {
  if (typeof value === 'string') return value.slice(0, max);
  if (isFiniteNumber(value)) return String(value).slice(0, max);
  return '';
}
function clipRef(value, max) {
  if (isFiniteNumber(value)) return value;
  return typeof value === 'string' ? value.slice(0, max) : '';
}
function fragmentOf(state, fallbackF) {
  const direct = isRecord(state) && isRecord(state.f) ? state.f : null;
  const fallback = isRecord(fallbackF) ? fallbackF : null;
  if (direct && isRecord(direct[ID])) return direct[ID];
  return fallback && isRecord(fallback[ID]) ? fallback[ID] : null;
}
function copyRows(rawP) {
  const out = {};
  if (!isRecord(rawP)) return out;
  const keys = Object.keys(rawP);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (BLOCKED_KEYS.indexOf(key) >= 0) continue;
    if (!Object.prototype.hasOwnProperty.call(rawP, key)) continue;
    const row = rawP[key];
    if (!Array.isArray(row)) continue;
    out[key] = {
      trades: nonNegInt(row[0]), wins: nonNegInt(row[1]), losses: nonNegInt(row[2]),
      teamWins: nonNegInt(row[3]), mask: nonNegInt(row[4]) & 15,
    };
  }
  return out;
}
function copyHistory(rawH) {
  const out = [];
  if (!Array.isArray(rawH)) return out;
  const start = Math.max(0, rawH.length - MAX_HIST);
  for (let i = start; i < rawH.length; i++) {
    const row = rawH[i];
    if (!Array.isArray(row) || !isPid(row[0])) continue;
    const code = clipText(row[1], 1);
    if (!Object.prototype.hasOwnProperty.call(CODE_LABEL, code)) continue;
    out.push({ pid: row[0], code, other: clipRef(row[2], 12), extra: clipText(row[3], 18) });
  }
  return out;
}
export function parseFragment(state, fallbackF) {
  const st = isRecord(state) ? state : {};
  const fr = fragmentOf(st, fallbackF);
  UI.p = copyRows(fr && isRecord(fr.p) ? fr.p : null);
  UI.h = copyHistory(fr && Array.isArray(fr.h) ? fr.h : null);
  const id = st.id != null ? st.id : null;
  UI.my = id != null && Object.prototype.hasOwnProperty.call(UI.p, id) ? UI.p[id] : null;
  const my = UI.my;
  const prev = UI.prev;
  if (my && prev) {
    const gainedBit = (my.mask & ~prev.mask) !== 0;
    const grew = my.trades > prev.trades || my.wins > prev.wins || my.losses > prev.losses || my.teamWins > prev.teamWins;
    if (gainedBit || grew) UI.flashAt = nowOf(st);
  }
  UI.prev = my ? { trades: my.trades, wins: my.wins, losses: my.losses, teamWins: my.teamWins, mask: my.mask } : null;
}
export function onSnapshot(state, f) {
  const st = isRecord(state) ? state : {};
  const snap = isRecord(st.snap) ? st.snap : null;
  const id = st.id != null ? st.id : null;
  const hasT = !!snap && isFiniteNumber(snap.t);
  const t = hasT ? snap.t : UI.t;
  if (id !== UI.id || t < UI.t) resetRows();
  UI.id = id;
  if (hasT) UI.t = t;
  UI.lastState = st;
  parseFragment(st, f);
}
export function allowed(state) {
  return !!(state && state.id != null && state.me && !state.me.dead && typeof state.send === 'function');
}
export function summary(state) {
  if (!allowed(state)) return false;
  try { state.send({ f: ID, op: 'summary' }); return true; } catch { return false; }
}
export function nameOf(state, id) {
  const snap = isRecord(state) && isRecord(state.snap) ? state.snap : null;
  const rows = snap && Array.isArray(snap.p) ? snap.p : null;
  if (rows) {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!isRecord(row) || row.id !== id) continue;
      const name = typeof row.n === 'string' ? row.n.trim() : '';
      if (name) return name;
      break;
    }
  }
  return 'Trainer ' + id;
}
export function myHistory(state) {
  const st = isRecord(state) ? state : null;
  if (!st || st.id == null) return [];
  const mine = [];
  for (let i = 0; i < UI.h.length; i++) {
    const row = UI.h[i];
    if (row && row.pid === st.id) mine.push(row);
  }
  const recent = mine.slice(-MAX_ROWS);
  const out = [];
  for (let i = 0; i < recent.length; i++) {
    const row = recent[i];
    const label = CODE_LABEL[row.code] || '';
    if (!label) continue;
    out.push({ pid: row.pid, code: row.code, label, other: row.other, extra: row.extra, name: nameOf(st, row.other) });
  }
  return out;
}
function historyLine(row) { return row.code + ' ' + row.label + ' with ' + row.name + ' (' + row.extra + ')'; }
function textWidth(ctx, text) {
  if (typeof ctx.measureText === 'function') {
    try {
      const measured = ctx.measureText(text);
      if (measured && isFiniteNumber(measured.width)) return measured.width;
    } catch { /* use fallback */ }
  }
  return text.length * 6;
}
function prefersReducedMotion() {
  try {
    let query = null;
    if (typeof window !== 'undefined' && window && typeof window.matchMedia === 'function') query = window.matchMedia.bind(window);
    else if (typeof globalThis !== 'undefined' && typeof globalThis.matchMedia === 'function') query = globalThis.matchMedia.bind(globalThis);
    if (!query) return false;
    const mq = query('(prefers-reduced-motion: reduce)');
    return !!(mq && mq.matches);
  } catch { return false; }
}
export function drawHud(ctx, state) {
  try {
    if (!ctx || !state || state.id == null || !state.me || state.me.dead || !UI.my) return;
    const my = UI.my;
    const trades = my.trades || 0;
    const wins = my.wins || 0;
    const losses = my.losses || 0;
    const teamWins = my.teamWins || 0;
    if (!(trades || wins || losses || teamWins)) return;
    const W = state.W || (ctx.canvas && ctx.canvas.width) || 0;
    const H = state.H || (ctx.canvas && ctx.canvas.height) || 0;
    if (W < 260 || H < 180) return;
    const age = nowOf(state) - UI.flashAt;
    const hot = age >= 0 && age < FLASH_MS;
    const border = hot && !prefersReducedMotion() ? COLORS.gold : COLORS.trim;
    const base = 'SOCIAL T' + trades + ' - D' + wins + 'W/' + losses + 'L - C' + teamWins;
    const canSave = typeof ctx.save === 'function' && typeof ctx.restore === 'function';
    if (canSave) ctx.save();
    try {
      if (typeof ctx.fillRect === 'function') {
        ctx.fillStyle = COLORS.scrim;
        ctx.fillRect(STRIP_X, STRIP_Y, STRIP_W, STRIP_H);
      }
      if (typeof ctx.strokeRect === 'function') {
        ctx.strokeStyle = border;
        ctx.lineWidth = STRIP_BORDER;
        ctx.strokeRect(STRIP_X, STRIP_Y, STRIP_W, STRIP_H);
      }
      if (typeof ctx.fillText === 'function') {
        ctx.font = STRIP_FONT;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        const tx = STRIP_X + STRIP_PAD;
        const ty = STRIP_Y + STRIP_H / 2 + 0.5;
        ctx.fillStyle = COLORS.paper;
        ctx.fillText(base, tx, ty);
        if (hot) {
          const advance = textWidth(ctx, base);
          ctx.fillStyle = COLORS.gold;
          ctx.fillText(' *', tx + advance, ty);
        }
      }
    } finally {
      if (canSave) ctx.restore();
    }
  } catch { return; }
}
function isSpectating(state) { return !state || !state.me || !!state.me.dead; }
function statusText() {
  const row = UI.my || null;
  const trades = row ? row.trades || 0 : 0;
  const wins = row ? row.wins || 0 : 0;
  const losses = row ? row.losses || 0 : 0;
  const teamWins = row ? row.teamWins || 0 : 0;
  const mask = row ? row.mask || 0 : 0;
  const lines = ['Trades ' + trades + ' - Duel ' + wins + '/' + losses + ' - Team wins ' + teamWins];
  for (let i = 0; i < MILESTONE_UI.length; i++) {
    const milestone = MILESTONE_UI[i];
    const mark = (mask & milestone.bit) !== 0 ? '[x]' : '[ ]';
    lines.push(mark + ' ' + milestone.label + ' - ' + milestone.need);
  }
  return lines.join('\n');
}
function makeNode(tag, text) {
  try {
    if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return null;
    const el = document.createElement(tag);
    if (!el) return null;
    if (text != null) el.textContent = text;
    return el;
  } catch { return null; }
}
function appendNode(parent, child) {
  if (!parent || !child) return false;
  try {
    if (typeof parent.appendChild !== 'function') return false;
    parent.appendChild(child);
    return true;
  } catch { return false; }
}
function setStyle(el, prop, value) {
  if (!el) return;
  try { if (el.style) el.style[prop] = value; } catch { return; }
}
function setText(el, text) {
  if (!el) return;
  try { el.textContent = text; } catch { return; }
}
function applyStyles(el, styles) {
  if (!el) return;
  const keys = Object.keys(styles);
  for (let i = 0; i < keys.length; i++) setStyle(el, keys[i], styles[keys[i]]);
}
function addChild(parent, tag, text, styles) {
  const el = makeNode(tag, text);
  if (!el) return null;
  if (styles) applyStyles(el, styles);
  if (!appendNode(parent, el)) return null;
  return el;
}
function getPanelRoot() {
  if (typeof document === 'undefined' || !document) return null;
  const hasGet = typeof document.getElementById === 'function';
  if (hasGet) {
    let found = null;
    try { found = document.getElementById('feat-social-chronicle'); } catch { found = null; }
    if (!found || found !== UI.dom) {
      UI.dom = found || null;
      UI.statusEl = null;
      UI.histEl = null;
      UI.sumBtn = null;
    }
  }
  if (UI.dom) return UI.dom;
  const el = makeNode('div', null);
  if (!el) return null;
  try {
    el.id = 'feat-social-chronicle';
    if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
  } catch { return null; }
  let host = null;
  if (hasGet) { try { host = document.getElementById('hud'); } catch { host = null; } }
  if (!host) host = document.body || null;
  if (!host || !appendNode(host, el)) return null;
  UI.dom = el;
  UI.statusEl = null;
  UI.histEl = null;
  UI.sumBtn = null;
  return el;
}
function buildPanel(root) {
  if (!root) return false;
  if (UI.statusEl && UI.histEl && UI.sumBtn) return true;
  applyStyles(root, {
    color: COLORS.ink, background: COLORS.paper, border: '2px solid ' + COLORS.trim,
    padding: '6px 8px', font: '12px sans-serif', borderRadius: '4px',
    maxWidth: '330px', whiteSpace: 'pre-line', boxSizing: 'border-box',
  });
  addChild(root, 'div', TITLE, { fontWeight: 'bold', color: COLORS.ink, marginBottom: '2px' });
  UI.statusEl = addChild(root, 'div', '', { color: COLORS.ink, whiteSpace: 'pre-line' });
  UI.histEl = addChild(root, 'div', '', {
    color: COLORS.ink, background: COLORS.sunken, padding: '3px 5px',
    marginTop: '4px', borderRadius: '3px', whiteSpace: 'pre-line',
  });
  const button = addChild(root, 'button', SUMMARY_TEXT, {
    marginTop: '5px', padding: '3px 8px', font: 'inherit', color: COLORS.ink,
    background: COLORS.info, border: '2px solid ' + COLORS.trim, borderRadius: '3px',
  });
  if (button) {
    try {
      button.id = 'featSocialSummaryBtn';
      if (typeof button.setAttribute === 'function') button.setAttribute('type', 'button');
      button.onclick = function onSummaryClick() { summary(UI.lastState); };
    } catch { /* best effort on minimal DOMs */ }
  }
  UI.sumBtn = button;
  UI.lastSig = '';
  return !!(UI.statusEl && UI.histEl && UI.sumBtn);
}
function panelSignature(state) {
  const row = UI.my || null;
  const trades = row ? row.trades || 0 : 0;
  const wins = row ? row.wins || 0 : 0;
  const losses = row ? row.losses || 0 : 0;
  const teamWins = row ? row.teamWins || 0 : 0;
  const mask = row ? row.mask || 0 : 0;
  const spectating = isSpectating(state) ? 1 : 0;
  const lines = [];
  if (!spectating) {
    const rows = myHistory(state);
    for (let i = 0; i < rows.length; i++) lines.push(historyLine(rows[i]));
  }
  return JSON.stringify([spectating, allowed(state) ? 1 : 0, trades, wins, losses, teamWins, mask, lines]);
}
export function panel(state) {
  UI.lastState = state || null;
  try {
    const root = getPanelRoot();
    if (!root || !buildPanel(root)) return;
    const current = UI.lastState;
    const sig = panelSignature(current);
    if (sig === UI.lastSig) return;
    UI.lastSig = sig;
    if (isSpectating(current)) {
      setText(UI.statusEl, SPECTATING_TEXT);
      setText(UI.histEl, '');
    } else {
      setText(UI.statusEl, statusText());
      const rows = myHistory(current);
      const lines = [];
      for (let i = 0; i < rows.length; i++) lines.push(historyLine(rows[i]));
      setText(UI.histEl, lines.length ? lines.join('\n') : EMPTY_HISTORY_TEXT);
    }
    const can = allowed(current);
    if (UI.sumBtn) {
      try { UI.sumBtn.disabled = !can; } catch { /* ignore */ }
      setStyle(UI.sumBtn, 'opacity', can ? '1' : '0.55');
      setStyle(UI.sumBtn, 'cursor', can ? 'pointer' : 'not-allowed');
    }
  } catch { return; }
}
export const keys = {
  NumpadDecimal(state, ev) {
    if (ev?.repeat) return false;
    return summary(state);
  },
};
export default { id: 'social-chronicle', on: true, onSnapshot, drawHud, keys, panel };
