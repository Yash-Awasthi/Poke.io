import { COLORS } from '../tokens.js';

const ID = 'team-audit';
const PANEL_ID = 'feat-team-audit';
const TITLE = 'Team Audit';
const RULE = 'Coverage counts attacking move types; weaknesses list types that hit your team for extra damage.';
const EMPTY = 'No audit data yet.';
const SPECTATING = 'Team Audit: spectating';
const MAX_ROWS = 8;
const MAX_CHIPS = 10;
const CHIP_LEN = 12;
const MAX_PARTY = 6;
const HUD_X = 12;
const HUD_Y_MAX = 190;
const HUD_BOTTOM = 34;
const HUD_W = 118;
const HUD_H = 22;
const HUD_MIN_W = 240;
const HUD_FONT = 'bold 10px sans-serif';
const GRADE_TINT = Object.freeze({
  S: 'gold',
  A: 'green',
  B: 'info',
  C: 'amber',
  D: 'muted',
});
const GRADE_KEYS = Object.freeze(['S', 'A', 'B', 'C', 'D']);
const TINT_KEYS = Object.freeze({
  gold: 'gold',
  green: 'green',
  info: 'info',
  amber: 'amber',
  muted: 'muted',
});
const STYLE = Object.freeze({
  padding: '8px',
  fontFamily: 'sans-serif',
  fontSize: '12px',
  borderRadius: '4px',
  maxWidth: '300px',
  whiteSpace: 'pre-line',
});

const UI = { t: -1, id: null, rows: new Map(), built: false, el: null, html: '' };
let current = null;

function resetUI() {
  UI.t = -1;
  UI.id = null;
  UI.rows = new Map();
  UI.html = '';
}

function syncState(state) {
  const s = state && typeof state === 'object' ? state : {};
  const id = s.id === undefined ? null : s.id;
  const snapT = s.snap && typeof s.snap === 'object' ? s.snap.t : undefined;
  const t = Number.isFinite(snapT) ? snapT : 0;
  if (id !== UI.id || (UI.t >= 0 && t < UI.t)) {
    resetUI();
  }
  UI.id = id;
  UI.t = t;
}

function tintOf(key) {
  const name = TINT_KEYS[key];
  return (name && COLORS[name]) || COLORS.paper;
}

function isGrade(value) {
  return typeof value === 'string' && GRADE_KEYS.includes(value);
}

function chipList(value) {
  if (!Array.isArray(value)) return null;
  const out = [];
  for (let i = 0; i < value.length && out.length < MAX_CHIPS; i++) {
    const item = value[i];
    if (typeof item !== 'string') continue;
    const text = item.trim().slice(0, CHIP_LEN);
    if (text) out.push(text);
  }
  return out;
}

function normalizeEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  if (!Number.isFinite(entry.id)) return null;
  if (!isGrade(entry.g)) return null;
  if (!Array.isArray(entry.c) || !Array.isArray(entry.w)) return null;
  if (!Number.isFinite(entry.n) || entry.n < 0 || entry.n > 6) return null;
  const c = chipList(entry.c);
  const w = chipList(entry.w);
  if (!c || !w) return null;
  return { id: entry.id, g: entry.g, c, w, n: entry.n };
}

function parseRows(src) {
  const rows = new Map();
  if (!src || typeof src !== 'object') return rows;
  const list = Array.isArray(src.a) ? src.a : [];
  const limit = Math.min(list.length, MAX_ROWS);
  for (let i = 0; i < limit; i++) {
    const entry = normalizeEntry(list[i]);
    if (!entry) continue;
    rows.set(entry.id, { g: entry.g, c: entry.c, w: entry.w, n: entry.n });
  }
  return rows;
}

function onSnapshot(state, f) {
  const s = state && typeof state === 'object' ? state : {};
  syncState(s);
  const source = f && typeof f === 'object' ? f[ID] : null;
  UI.rows = parseRows(source);
}

function canvasSize(ctx, state) {
  const canvas = ctx.canvas || {};
  const W = state.W || canvas.width || 0;
  const H = state.H || canvas.height || 0;
  return { W, H };
}

function drawHud(ctx, state) {
  if (!ctx || !state || typeof state !== 'object') return;
  if (state.id == null || !state.me || UI.rows.size === 0) return;
  const row = UI.rows.get(state.id);
  if (!row) return;
  const { W, H } = canvasSize(ctx, state);
  if (!Number.isFinite(W) || W < HUD_MIN_W) return;
  if (typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;
  const x = HUD_X;
  const y = Math.min(H - HUD_BOTTOM, HUD_Y_MAX);
  const tint = tintOf(GRADE_TINT[row.g]);
  const label = `TEAM ${row.g} · ${row.c.length} types`;
  const saved = typeof ctx.save === 'function';
  if (saved) ctx.save();
  try {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, HUD_W, HUD_H);
    ctx.strokeStyle = tint;
    ctx.lineWidth = 1;
    if (typeof ctx.strokeRect === 'function') {
      ctx.strokeRect(x + 0.5, y + 0.5, HUD_W - 1, HUD_H - 1);
    }
    ctx.fillStyle = COLORS.onDark;
    ctx.font = HUD_FONT;
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + 7, y + HUD_H / 2);
  } finally {
    if (saved && typeof ctx.restore === 'function') ctx.restore();
  }
}

function stylePanel(el) {
  if (!el || !el.style) return;
  el.style.color = COLORS.ink;
  el.style.background = COLORS.paper;
  el.style.border = `1px solid ${COLORS.trim}`;
  el.style.padding = STYLE.padding;
  el.style.fontFamily = STYLE.fontFamily;
  el.style.fontSize = STYLE.fontSize;
  el.style.borderRadius = STYLE.borderRadius;
  el.style.maxWidth = STYLE.maxWidth;
  el.style.whiteSpace = STYLE.whiteSpace;
}

function hostNode() {
  if (typeof document === 'undefined' || !document) return null;
  const hud = typeof document.getElementById === 'function' ? document.getElementById('hud') : null;
  return hud || document.body || null;
}

function ensureEl() {
  if (typeof document === 'undefined' || !document) return null;
  if (UI.el && (UI.el.isConnected === false || (UI.el.ownerDocument && UI.el.ownerDocument !== document))) {
    UI.el = null;
    UI.html = '';
  }
  if (!UI.el) {
    let el = typeof document.getElementById === 'function' ? document.getElementById(PANEL_ID) : null;
    if (!el && typeof document.createElement === 'function') {
      el = document.createElement('div');
      if (el) {
        el.id = PANEL_ID;
        const host = hostNode();
        if (host && typeof host.appendChild === 'function') host.appendChild(el);
      }
    }
    if (el) {
      UI.el = el;
      UI.html = '';
      if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
      stylePanel(el);
    }
  }
  UI.built = !!UI.el;
  return UI.el || null;
}

function appendNode(el, node) {
  if (!node || !el || typeof el.appendChild !== 'function') return;
  el.appendChild(node);
}

function appendSpan(el, text, color) {
  if (!text) return;
  if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return;
  const span = document.createElement('span');
  if (!span) return;
  span.textContent = text;
  if (color && span.style) {
    span.style.color = color;
    span.style.fontWeight = 'bold';
  }
  appendNode(el, span);
}

function onAudit() {
  const state = current;
  if (!state || typeof state.send !== 'function') return;
  state.send({ f: ID, op: 'audit' });
}

function appendButton(el) {
  if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return;
  const button = document.createElement('button');
  if (!button) return;
  button.type = 'button';
  button.textContent = 'Audit';
  if (typeof button.addEventListener === 'function') button.addEventListener('click', onAudit);
  appendNode(el, button);
}

function lvlOf(value) {
  return Number.isFinite(value) ? value : 0;
}

function teamLines(me) {
  if (!me || typeof me !== 'object') return [];
  const lines = [];
  const active = `Lv${lvlOf(me.lvl)} ${me.sp || ''}`.trim();
  lines.push(active);
  const party = Array.isArray(me.party) ? me.party : [];
  const limit = Math.min(party.length, MAX_PARTY);
  for (let i = 0; i < limit; i++) {
    const mon = party[i];
    if (!mon || typeof mon !== 'object') continue;
    const fainted = mon.fainted ? ' (fainted)' : '';
    const line = `Lv${lvlOf(mon.lvl)} ${mon.sp || ''}${fainted}`.trim();
    lines.push(line);
  }
  return lines;
}

function panelModel(state) {
  const me = state.me || null;
  const row = UI.rows.get(state.id) || null;
  const head = [TITLE, RULE];
  if (!me) head.push(SPECTATING);
  const headText = `${head.join('\n')}\n`;
  let gradeText = '';
  let gradeColor = '';
  const tail = [];
  if (!row) {
    tail.push(EMPTY);
  } else {
    gradeText = `Grade ${row.g}`;
    gradeColor = tintOf(GRADE_TINT[row.g]);
    tail.push(`Partners: ${row.n}`);
    tail.push(`Coverage: ${row.c.join(', ') || 'none'}`);
    tail.push(`Weak to: ${row.w.join(', ') || 'none'}`);
    if (me) {
      const local = teamLines(me);
      for (let i = 0; i < local.length; i++) tail.push(local[i]);
    }
  }
  const tailText = tail.join('\n');
  const joined = `${headText}${me ? 'Audit\n' : ''}${gradeText ? `${gradeText}\n` : ''}${tailText}`;
  return { me, row, headText, gradeText, gradeColor, tailText, joined };
}

function panel(state) {
  const s = state && typeof state === 'object' ? state : {};
  syncState(s);
  current = s;
  const el = ensureEl();
  if (!el) return;
  const model = panelModel(s);
  if (UI.html === model.joined) return;
  UI.html = model.joined;
  el.textContent = model.headText;
  if (model.me) {
    appendButton(el);
    appendSpan(el, '\n');
  }
  if (model.gradeText) {
    appendSpan(el, model.gradeText, model.gradeColor);
    appendSpan(el, `\n${model.tailText}`);
  } else {
    appendSpan(el, model.tailText);
  }
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
