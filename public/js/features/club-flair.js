import { COLORS } from '../tokens.js';

const ID = 'club-flair';
const TITLE = 'Club Flair';
const MAX_SHOW = 8;
const TOKEN_MAX = 10000;

const META = Object.freeze([
  Object.freeze({
    id: 'trailblazers', n: 'Trailblazers', tint: 'green',
    rows: Object.freeze([
      Object.freeze({ n: 'Trail Pennant', need: 3, glyph: '▲' }),
      Object.freeze({ n: 'Summit Banner', need: 8, glyph: '★' }),
    ]),
  }),
  Object.freeze({
    id: 'collectors', n: "Collectors' Circle", tint: 'amber',
    rows: Object.freeze([
      Object.freeze({ n: 'Keepsake Pouch', need: 3, glyph: '◆' }),
      Object.freeze({ n: 'Vault Crest', need: 8, glyph: '✦' }),
    ]),
  }),
  Object.freeze({
    id: 'iron-league', n: 'Iron League', tint: 'info',
    rows: Object.freeze([
      Object.freeze({ n: 'Iron Gauntlet', need: 3, glyph: '✚' }),
      Object.freeze({ n: 'League Crown', need: 8, glyph: '♛' }),
    ]),
  }),
  Object.freeze({
    id: 'horizon', n: 'Horizon Club', tint: 'gold',
    rows: Object.freeze([
      Object.freeze({ n: 'Ridge Flag', need: 3, glyph: '➤' }),
      Object.freeze({ n: 'Horizon Star', need: 8, glyph: '✧' }),
    ]),
  }),
]);

const UI = { t: -1, id: null, rows: new Map(), built: false, el: null, html: '' };
const BOUND = new WeakSet();
let lastState = null;

function isFiniteNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function tintOf(key) {
  const c = COLORS && key ? COLORS[key] : null;
  return c || (COLORS && COLORS.trim);
}

function resetCache(nextId, nextT) {
  UI.id = nextId;
  UI.t = nextT;
  UI.rows = new Map();
  UI.html = '';
}

function syncCache(state) {
  const id = state && state.id != null ? state.id : null;
  const snap = state ? state.snap : null;
  const t = snap && isFiniteNum(snap.t) ? snap.t : null;
  if (id !== UI.id || (t != null && UI.t >= 0 && t < UI.t)) resetCache(id, t != null ? t : -1);
  else if (t != null) UI.t = t;
}

function parseRows(src) {
  const out = new Map();
  if (!src || !Array.isArray(src.f)) return out;
  for (let i = 0; i < src.f.length; i++) {
    if (out.size >= MAX_SHOW) break;
    const row = src.f[i];
    if (!Array.isArray(row) || row.length < 4) continue;
    const pid = row[0];
    const ci = row[1];
    const tokens = row[2];
    const eq = row[3];
    if (!isFiniteNum(pid) || !isFiniteNum(ci) || !isFiniteNum(tokens) || !isFiniteNum(eq)) continue;
    if (ci < 0 || ci > META.length - 1 || ci !== Math.floor(ci)) continue;
    if (eq !== -1 && eq !== 0 && eq !== 1) continue;
    if (out.has(pid)) continue;
    out.set(pid, { ci, tok: Math.max(0, Math.min(TOKEN_MAX, tokens)), eq });
  }
  return out;
}

export function onSnapshot(state, f) {
  if (!state) return;
  syncCache(state);
  const src = f ? f[ID] : null;
  UI.rows = parseRows(src);
}

export function drawWorld(ctx, cam, state) {
  try {
    if (!ctx || !state || state.id == null || !state.snap || !UI.rows.size) return;
    const mine = UI.rows.get(state.id);
    if (!mine || mine.eq < 0 || mine.ci < 0) return;
    const meta = META[mine.ci];
    const row = meta ? meta.rows[mine.eq] : null;
    if (!meta || !row) return;
    const list = Array.isArray(state.snap.p) ? state.snap.p : [];
    let pr = null;
    for (let i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === state.id) {
        pr = list[i];
        break;
      }
    }
    if (!pr || !isFiniteNum(pr.x) || !isFiniteNum(pr.y)) return;
    const z = Math.max(0.6, (cam && cam.z) || 1);
    const radius = isFiniteNum(pr.r) && pr.r > 0 ? pr.r : 16;
    const now = isFiniteNum(state.now) ? state.now : 0;
    const tint = tintOf(meta.tint);
    const ax = pr.x + radius * 0.55;
    const ay = pr.y - radius - 18 / z;
    const bob = Math.sin(now / 260 + state.id) * 1.2 / z;
    const topY = ay - 20 / z + bob;
    const w = 14 / z;
    const h = 9 / z;
    ctx.save();
    try {
      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = 1.5 / z;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax, topY);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ax, topY);
      ctx.lineTo(ax + w, topY + h / 2);
      ctx.lineTo(ax, topY + h);
      ctx.closePath();
      ctx.fillStyle = tint;
      ctx.fill();
      ctx.lineWidth = 1 / z;
      ctx.strokeStyle = COLORS.paper;
      ctx.stroke();
      ctx.fillStyle = COLORS.onDark;
      ctx.font = `bold ${10 / z}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(row.glyph, ax + w * 0.36, topY + h / 2);
    } finally {
      ctx.restore();
    }
  } catch (err) {
    return;
  }
}

export function drawHud(ctx, state) {
  try {
    if (!ctx || !state || state.id == null || !state.me || !UI.rows.size) return;
    const mine = UI.rows.get(state.id);
    if (!mine || mine.eq < 0 || mine.ci < 0) return;
    const meta = META[mine.ci];
    const row = meta ? meta.rows[mine.eq] : null;
    if (!meta || !row) return;
    const W = state.W || (ctx.canvas && ctx.canvas.width) || 0;
    const H = state.H || (ctx.canvas && ctx.canvas.height) || 0;
    if (!isFiniteNum(W) || !isFiniteNum(H)) return;
    const tint = tintOf(meta.tint);
    const x = 12;
    const y = Math.min(H - 78, 50);
    const w = 168;
    const h = 22;
    ctx.save();
    try {
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = tint;
      ctx.fillRect(x, y, 4, h);
      ctx.strokeStyle = COLORS.trim;
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, w, h);
      ctx.fillStyle = COLORS.onDark;
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('FLAIR ' + row.n, x + 10, y + h / 2 + 0.5);
    } finally {
      ctx.restore();
    }
  } catch (err) {
    return;
  }
}

function panelStyle() {
  return `padding:8px;font:12px sans-serif;background:${COLORS.paper};color:${COLORS.ink};border:1px solid ${COLORS.trim};border-radius:4px;max-width:300px;`;
}

function buttonStyle(disabled) {
  return `margin:2px;padding:2px 6px;font:11px sans-serif;border:1px solid ${COLORS.trim};border-radius:3px;background:${COLORS.goldTint};color:${COLORS.ink};cursor:pointer;` + (disabled ? 'opacity:0.45;' : '');
}

function bindEl(el) {
  if (!el || (typeof el !== 'object' && typeof el !== 'function')) return;
  if (BOUND.has(el) || typeof el.addEventListener !== 'function') return;
  try {
    el.addEventListener('click', onPanelClick);
    BOUND.add(el);
    UI.built = true;
  } catch (err) {
    return;
  }
}

function ensureEl() {
  if (typeof document === 'undefined' || !document) return null;
  if (UI.el && UI.el.isConnected !== false) {
    bindEl(UI.el);
    return UI.el;
  }
  let el = null;
  if (typeof document.getElementById === 'function') {
    try { el = document.getElementById('feat-club-flair'); } catch (err) { el = null; }
  }
  if (!el) {
    try {
      if (typeof document.createElement !== 'function') return null;
      el = document.createElement('div');
      el.id = 'feat-club-flair';
      if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
      if (el.style) el.style.cssText = panelStyle();
      let host = typeof document.getElementById === 'function' ? document.getElementById('hud') : null;
      if (!host) host = document.body;
      if (!host || typeof host.appendChild !== 'function') return null;
      host.appendChild(el);
    } catch (err) {
      return null;
    }
  }
  UI.el = el;
  UI.html = '';
  bindEl(el);
  return el;
}

function onPanelClick(ev) {
  try {
    const target = ev && ev.target;
    if (!target) return;
    let btn = null;
    if (typeof target.closest === 'function') btn = target.closest('button[data-op]');
    else if (typeof target.getAttribute === 'function' && target.getAttribute('data-op')) btn = target;
    if (!btn || typeof btn.getAttribute !== 'function') return;
    const state = lastState;
    if (!state || !state.me || typeof state.send !== 'function') return;
    const op = btn.getAttribute('data-op');
    if (op === 'pick') {
      const club = btn.getAttribute('data-club');
      if (club) state.send({ f: ID, op: 'pick', club });
    } else if (op === 'equip') {
      const index = Number(btn.getAttribute('data-index'));
      if (index === -1 || index === 0 || index === 1) state.send({ f: ID, op: 'equip', index });
    }
  } catch (err) {
    return;
  }
}

function buttonHtml(op, attr, value, label, disabled) {
  return '<button type="button" data-op="' + op + '" data-' + attr + '="' + value + '"' +
    (disabled ? ' disabled' : '') + ' style="' + buttonStyle(disabled) + '">' + label + '</button>';
}

function buildHtml(state) {
  const me = state && state.me;
  const parts = [];
  parts.push('<div style="font-weight:700;margin-bottom:4px;">' + TITLE + '</div>');
  parts.push('<div style="margin-bottom:6px;line-height:1.35;">Pick a club, then earn tokens from discoveries, relics, pickups and knockouts. 3 tokens unlock the first flair, 8 tokens unlock the second.</div>');
  if (!me) parts.push('<div style="margin-bottom:6px;font-weight:700;">Club Flair: spectating</div>');
  const clubButtons = [];
  for (let i = 0; i < META.length; i++) {
    clubButtons.push(buttonHtml('pick', 'club', META[i].id, META[i].n, !me));
  }
  parts.push('<div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px;">' + clubButtons.join('') + '</div>');
  const local = me && state && state.id != null ? UI.rows.get(state.id) : null;
  const meta = local && local.ci >= 0 ? META[local.ci] : null;
  if (!meta) {
    parts.push('<div>Pick a club to start earning flair tokens.</div>');
    return parts.join('');
  }
  parts.push('<div style="margin-bottom:4px;">Tokens: ' + local.tok + '</div>');
  for (let i = 0; i < meta.rows.length; i++) {
    const row = meta.rows[i];
    const unlocked = local.tok >= row.need;
    const cells = [];
    cells.push('<span style="font-weight:700;">' + row.glyph + ' ' + row.n + '</span>');
    cells.push('<span style="margin-left:2px;">' + (unlocked ? 'unlocked' : 'needs ' + row.need + ' tokens') + '</span>');
    cells.push(buttonHtml('equip', 'index', String(i), 'Equip', !unlocked));
    if (local.eq === i) cells.push(buttonHtml('equip', 'index', '-1', 'Clear', false));
    parts.push('<div style="display:flex;align-items:center;gap:4px;margin:2px 0;flex-wrap:wrap;">' + cells.join('') + '</div>');
  }
  return parts.join('');
}

export function panel(state) {
  try {
    const el = ensureEl();
    if (!el) return;
    const safe = state && typeof state === 'object' ? state : {};
    lastState = safe;
    const html = buildHtml(safe);
    if (html === UI.html) return;
    try {
      el.innerHTML = html;
      UI.html = html;
    } catch (err) {
      return;
    }
  } catch (err) {
    return;
  }
}

export default { id: ID, on: true, onSnapshot, drawWorld, drawHud, panel };
