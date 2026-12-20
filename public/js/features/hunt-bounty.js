import { COLORS } from '../tokens.js';

const ID = 'hunt-bounty';
const FLASH_MS = 350;
const HUD_X = 8;
const HUD_Y = 62;
const HUD_W = 168;
const HUD_H = 26;
const PIP_X = HUD_X + 12;
const PIP_Y = HUD_Y + 13;
const PIP_R = 4;
const PIP_STEP = 16;
const HUD_TEXT_X = HUD_X + 104;
const FONT_HUD = 'bold 10px sans-serif';
const FONT_HUD_TOTAL = 'bold 7px sans-serif';
const FONT_PANEL = '11px sans-serif';
const PANEL_ID = 'feat-hunt-bounty';
const TITLE = 'Hunt Bounty';
const RULE = 'Wild KOs within 20s keep the chain; bosses and bots do not count.';
const SPECTATING = 'Hunt bounty: spectating';
const NO_ROW = 'No hunt chain yet - KO a wild Pokemon.';
const BAD_KEYS = Object.freeze(['__proto__', 'constructor', 'prototype']);
const NEXT = Object.freeze({
  two: '2 KO candy',
  four: '4 KO EXP',
  six: '6 KO candy + feed',
  reset: 'reset next KO',
});
const HUNT_UI = Object.freeze([
  Object.freeze({ pts: 2, label: '2 KO: rare candy orb' }),
  Object.freeze({ pts: 4, label: '4 KO: 1.5x EXP + EXP orb' }),
  Object.freeze({ pts: 6, label: '6 KO: rare candy + feed, streak resets' }),
]);
const STYLE_KEYS = Object.freeze([
  ['globalAlpha', 'alpha'],
  ['globalCompositeOperation', 'composite'],
  ['textAlign', 'align'],
  ['textBaseline', 'baseline'],
  ['font', 'font'],
  ['fillStyle', 'fill'],
  ['strokeStyle', 'stroke'],
  ['lineWidth', 'lineWidth'],
]);

const UI = {
  t: -1,
  id: null,
  n: 0,
  p: {},
  my: null,
  prevPts: null,
  flashAt: -1e9,
  dropAt: -1e9,
  dom: null,
  statusEl: null,
  tableEl: null,
  lastSig: '',
  lastState: null,
};

function finite(v) {
  return typeof v === 'number' && Number.isFinite(v);
}
function isRecord(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function clampInt(v, lo, hi, fallback) {
  if (!finite(v)) return fallback;
  return Math.max(lo, Math.min(hi, Math.trunc(v)));
}

function nowOf(state) {
  return state && finite(state.now) ? state.now : 0;
}
function reducedMotion() {
  try {
    const root = typeof document !== 'undefined' && document ? document.documentElement : null;
    return !!(root && root.dataset && root.dataset.motion === 'reduce');
  } catch (e) {
    return false;
  }
}

function ownRow(map, id) {
  if (!isRecord(map) || id == null) return null;
  const key = String(id);
  if (BAD_KEYS.includes(key) || !Object.prototype.hasOwnProperty.call(map, key)) return null;
  return isRecord(map[key]) ? map[key] : null;
}

function normalizeRow(row) {
  return {
    pts: clampInt(row[0], 0, 6, 0),
    total: clampInt(row[1], 0, 99999, 0),
    last: finite(row[2]) ? row[2] : 0,
  };
}
function copyRows(src) {
  const out = {};
  if (!isRecord(src)) return out;
  let keys = [];
  try {
    keys = Object.keys(src);
  } catch (e) {
    return out;
  }
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (!key || BAD_KEYS.includes(key) || !Object.prototype.hasOwnProperty.call(src, key)) continue;
    let row = null;
    try {
      row = src[key];
    } catch (e) {
      row = null;
    }
    if (Array.isArray(row)) out[key] = normalizeRow(row);
  }
  return out;
}

function resetRun() {
  UI.p = {};
  UI.my = null;
  UI.prevPts = null;
  UI.n = 0;
  UI.flashAt = -1e9;
  UI.dropAt = -1e9;
  UI.lastSig = '';
  UI.lastState = null;
}
function updateClock(state) {
  const st = isRecord(state) ? state : {};
  const snap = isRecord(st.snap) ? st.snap : null;
  const snapT = snap && finite(snap.t) ? snap.t : null;
  const id = st.id == null ? null : st.id;
  if (id !== UI.id || (snapT !== null && snapT < UI.t)) resetRun();
  UI.id = id;
  if (snapT !== null) UI.t = snapT;
}
function parseFragment(state, f) {
  const st = isRecord(state) ? state : {};
  const fragments = isRecord(st.f) ? st.f : isRecord(f) ? f : null;
  let frag = null;
  if (fragments) {
    try {
      frag = fragments[ID];
    } catch (e) {
      frag = null;
    }
  }
  const src = isRecord(frag) ? frag : null;
  UI.n = src && finite(src.n) ? Math.max(0, src.n | 0) : 0;
  UI.p = src ? copyRows(src.p) : {};
  UI.my = st.id != null ? ownRow(UI.p, st.id) : null;
  const now = nowOf(st);
  if (UI.my && UI.prevPts !== null) {
    if (UI.my.pts > UI.prevPts) UI.flashAt = now;
    if (UI.my.pts < UI.prevPts) UI.dropAt = now;
  }
  UI.prevPts = UI.my ? UI.my.pts : null;
}
export function onSnapshot(state, f) {
  try {
    updateClock(state);
    parseFragment(state, f);
  } catch (e) {
    return;
  }
}

function rowName(state, id) {
  try {
    if (!isRecord(state) || id == null) return '';
    const rows = isRecord(state.snap) && Array.isArray(state.snap.p) ? state.snap.p : null;
    if (!rows) return '';
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!isRecord(row)) continue;
      const rid = row.i != null ? row.i : row.id;
      if (rid == null || String(rid) !== String(id)) continue;
      const name = row.n != null ? row.n : row.name;
      if (typeof name === 'string' && name.trim()) return name.trim().slice(0, 24);
    }
  } catch (e) {
    return '';
  }
  return '';
}
function grabStyle(ctx) {
  const prev = {};
  for (let i = 0; i < STYLE_KEYS.length; i++) prev[STYLE_KEYS[i][1]] = ctx[STYLE_KEYS[i][0]];
  return prev;
}
function restoreStyle(ctx, prev) {
  if (!ctx || !prev) return;
  for (let i = 0; i < STYLE_KEYS.length; i++) {
    try {
      ctx[STYLE_KEYS[i][0]] = prev[STYLE_KEYS[i][1]];
    } catch (e) {
      continue;
    }
  }
}
function drawPips(ctx, pts) {
  const canPip = typeof ctx.beginPath === 'function' && typeof ctx.arc === 'function' && typeof ctx.fill === 'function' && typeof ctx.stroke === 'function';
  if (!canPip) return;
  ctx.lineWidth = 1;
  for (let i = 0; i < 6; i++) {
    const x = PIP_X + i * PIP_STEP;
    ctx.beginPath();
    ctx.arc(x, PIP_Y, PIP_R, 0, Math.PI * 2);
    if (i < pts) {
      ctx.fillStyle = COLORS.gold;
      ctx.fill();
    } else {
      ctx.strokeStyle = COLORS.muted;
      ctx.stroke();
    }
  }
  if (typeof ctx.fillRect !== 'function') return;
  ctx.fillStyle = COLORS.info;
  for (let i = 0; i < 3; i++) ctx.fillRect(PIP_X + (i * 2 + 1) * PIP_STEP, HUD_Y + 5, 1, 4);
}
function drawHudText(ctx, my) {
  if (!ctx || !my || typeof ctx.fillText !== 'function') return;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = COLORS.paper;
  ctx.font = FONT_HUD;
  ctx.fillText('HUNT ' + my.pts + '/6', HUD_TEXT_X, HUD_Y + 10);
  ctx.fillStyle = COLORS.info;
  ctx.font = FONT_HUD_TOTAL;
  ctx.fillText('total ' + my.total, HUD_TEXT_X, HUD_Y + 20);
}
function drawMeter(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me || !UI.my || UI.my.pts <= 0) return;
  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  if (!(W >= 260) || !(H >= 180) || typeof ctx.fillRect !== 'function') return;
  const now = nowOf(state);
  const still = reducedMotion();
  const age = now - UI.flashAt;
  const dropAge = now - UI.dropAt;
  const flashing = age >= 0 && age < FLASH_MS;
  const dropped = !flashing && dropAge >= 0 && dropAge < FLASH_MS;
  const border = flashing ? COLORS.gold : dropped ? COLORS.muted : COLORS.trim;
  const prev = grabStyle(ctx);
  const canSave = typeof ctx.save === 'function' && typeof ctx.restore === 'function';
  if (canSave) ctx.save();
  try {
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = flashing && !still ? 0.72 + 0.28 * Math.sin((age / FLASH_MS) * Math.PI) : 1;
    ctx.fillStyle = border;
    ctx.fillRect(HUD_X, HUD_Y, HUD_W, HUD_H);
    ctx.globalAlpha = 1;
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(HUD_X + 2, HUD_Y + 2, HUD_W - 4, HUD_H - 4);
    drawPips(ctx, UI.my.pts);
    drawHudText(ctx, UI.my);
  } finally {
    if (canSave) ctx.restore();
    restoreStyle(ctx, prev);
  }
}
export function drawHud(ctx, state) {
  try {
    drawMeter(ctx, state);
  } catch (e) {
    return;
  }
}

function renderStatus(state) {
  const st = isRecord(state) ? state : {};
  if (!st.me) return SPECTATING;
  if (!UI.my) return NO_ROW;
  const pts = UI.my.pts;
  const total = UI.my.total;
  let next = NEXT.reset;
  if (pts < 2) next = NEXT.two;
  else if (pts < 4) next = NEXT.four;
  else if (pts < 6) next = NEXT.six;
  return 'Chain ' + pts + '/6 - total ' + total + ' wild KOs - next: ' + next;
}
function renderMeta(state) {
  const st = isRecord(state) ? state : {};
  const world = 'world total ' + UI.n;
  if (!UI.my) return st.me ? 'No chain - ' + world : 'World wild KOs: ' + UI.n;
  if (UI.my.pts <= 0) return 'Streak stale - ' + world;
  const name = rowName(st, st.id);
  return 'Streak fresh - ' + world + (name ? ' - latest ' + name : '');
}
function panelSignature(state) {
  const st = isRecord(state) ? state : {};
  const my = UI.my;
  const rowKey = my ? [my.pts, my.total, my.last].join(',') : '-';
  const fresh = my && my.pts > 0 ? '1' : '0';
  const name = my && my.pts > 0 ? rowName(st, st.id) : '';
  return [st.me ? '1' : '0', st.id == null ? '-' : String(st.id), UI.n, rowKey, fresh, name].join('|');
}

function setText(el, text) {
  if (!el) return;
  try {
    el.textContent = text;
  } catch (e) {
    return;
  }
}
function setStyle(el, key, value) {
  if (!el || !el.style) return;
  try {
    el.style[key] = value;
  } catch (e) {
    return;
  }
}
function byId(id) {
  try {
    if (typeof document === 'undefined' || !document || typeof document.getElementById !== 'function') return null;
    return document.getElementById(id);
  } catch (e) {
    return null;
  }
}
function addChild(parent, child) {
  if (!parent || !child || typeof parent.appendChild !== 'function') return;
  try {
    parent.appendChild(child);
  } catch (e) {
    return;
  }
}
function makeDiv(doc) {
  try {
    return doc && typeof doc.createElement === 'function' ? doc.createElement('div') : null;
  } catch (e) {
    return null;
  }
}
function stylePanel(el) {
  setStyle(el, 'color', COLORS.ink);
  setStyle(el, 'background', COLORS.paper);
  setStyle(el, 'border', '2px solid ' + COLORS.trim);
  setStyle(el, 'padding', '6px 8px');
  setStyle(el, 'font', FONT_PANEL);
  setStyle(el, 'borderRadius', '4px');
  setStyle(el, 'maxWidth', '330px');
  setStyle(el, 'whiteSpace', 'pre-line');
  setStyle(el, 'textAlign', 'left');
}

function buildPanel(el) {
  const doc = typeof document !== 'undefined' && document ? document : null;
  if (!el || !doc) return;
  setText(el, '');
  const head = makeDiv(doc);
  setText(head, TITLE);
  setStyle(head, 'fontWeight', 'bold');
  setStyle(head, 'color', COLORS.ink);
  setStyle(head, 'borderBottom', '1px solid ' + COLORS.trim);
  setStyle(head, 'marginBottom', '3px');
  addChild(el, head);
  const table = makeDiv(doc);
  const lines = [];
  for (let i = 0; i < HUNT_UI.length; i++) lines.push(HUNT_UI[i].label);
  setText(table, lines.join('\n'));
  setStyle(table, 'whiteSpace', 'pre-line');
  setStyle(table, 'color', COLORS.ink);
  setStyle(table, 'marginBottom', '3px');
  addChild(el, table);
  const rule = makeDiv(doc);
  setText(rule, RULE);
  setStyle(rule, 'color', COLORS.muted);
  setStyle(rule, 'marginBottom', '3px');
  addChild(el, rule);
  const status = makeDiv(doc);
  setStyle(status, 'fontWeight', 'bold');
  setStyle(status, 'marginBottom', '2px');
  addChild(el, status);
  const fresh = makeDiv(doc);
  setStyle(fresh, 'color', COLORS.muted);
  if (fresh && typeof fresh.setAttribute === 'function') fresh.setAttribute('data-hunt-fresh', '1');
  addChild(el, fresh);
  UI.dom = el;
  UI.tableEl = table;
  UI.statusEl = status;
  UI.lastSig = '';
  UI.lastState = null;
}

function ensurePanel() {
  if (typeof document === 'undefined' || !document) return null;
  let el = byId(PANEL_ID);
  if (!el) {
    el = makeDiv(document);
    if (!el) return null;
    el.id = PANEL_ID;
    if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
    addChild(byId('hud') || document.body || null, el);
  }
  if (el !== UI.dom || !UI.tableEl || !UI.statusEl) {
    UI.dom = el;
    stylePanel(el);
    buildPanel(el);
  }
  return el;
}

function findFreshEl() {
  const el = UI.dom;
  if (!el) return null;
  if (typeof el.querySelector === 'function') {
    try {
      const hit = el.querySelector('[data-hunt-fresh]');
      if (hit) return hit;
    } catch (e) {
      /* fall through */
    }
  }
  const last = el.lastElementChild || null;
  return last && last !== UI.statusEl ? last : null;
}
function renderPanel(state) {
  const fresh = !!(UI.my && UI.my.pts > 0);
  const status = renderStatus(state);
  if (UI.statusEl) {
    setText(UI.statusEl, status);
    setStyle(UI.statusEl, 'color', UI.my && fresh ? COLORS.ink : COLORS.muted);
    setStyle(UI.statusEl, 'fontWeight', UI.my ? 'bold' : 'normal');
  }
  const meta = renderMeta(state);
  const freshEl = findFreshEl();
  if (freshEl) {
    setText(freshEl, meta);
    setStyle(freshEl, 'color', fresh ? COLORS.info : COLORS.muted);
  }
  return { status, meta, fresh };
}

export function panel(state) {
  try {
    const el = ensurePanel();
    if (!el) return;
    const sig = panelSignature(state);
    if (sig === UI.lastSig) return;
    UI.lastState = renderPanel(state);
    UI.lastSig = sig;
  } catch (e) {
    return;
  }
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
