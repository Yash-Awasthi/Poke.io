import { COLORS } from '../tokens.js';

const ID = 'clause-duel';
const TITLE = 'Duel Clauses';
const RULE = 'When on, friendly duels require unique species, unique held items and level 50 or lower.';
const EMPTY = 'No clause data yet.';
const CLAUSES = Object.freeze([
  Object.freeze({ code: 0, n: 'Species clause', d: 'No duplicate species on the team.', keys: 'sp' }),
  Object.freeze({ code: 2, n: 'Item clause', d: 'No duplicate held items.', keys: 'item' }),
  Object.freeze({ code: 3, n: 'Level cap', d: 'Every partner is level 50 or lower.', keys: 'lvl' }),
]);
const MODES = Object.freeze({ 1: 'Species clause', 2: 'Item clause', 3: 'Level cap' });

const LEVEL_CAP = 50;
const FONT = 'sans-serif';
const CHIP = Object.freeze({ x: 12, w: 132, h: 22, top: 166, bottom: 34 });

const ST = Object.freeze({
  panel: `background:${COLORS.paper};color:${COLORS.ink};border:1px solid ${COLORS.trim};border-radius:6px;padding:8px;margin:6px 0;font:12px ${FONT};max-width:320px`,
  head: `margin:0 0 4px;font:700 13px ${FONT};color:${COLORS.ink}`,
  rule: `margin:0 0 6px;font:11px/1.35 ${FONT};color:${COLORS.muted}`,
  line: `margin:2px 0;font:11px/1.35 ${FONT};color:${COLORS.ink}`,
  buttons: 'margin:0 0 6px',
  btn: `margin:0 6px 0 0;padding:3px 8px;border:1px solid ${COLORS.trim};border-radius:4px;background:${COLORS.paper};color:${COLORS.ink};font:600 11px ${FONT};cursor:pointer`,
  bad: `color:${COLORS.amber};font-weight:700`,
  summary: `margin-top:4px;font:700 11px ${FONT};color:${COLORS.amber}`,
});

const UI = { t: -1, id: null, rows: new Map(), built: false, el: null, html: '' };
let lastState = null;

function snapTime(state) {
  const snap = state ? state.snap : null;
  const t = snap ? snap.t : null;
  return typeof t === 'number' && Number.isFinite(t) ? t : null;
}

function syncCache(state) {
  const id = state && state.id !== undefined ? state.id : null;
  const t = snapTime(state);
  const idChanged = id !== UI.id;
  const rewind = t !== null && UI.t >= 0 && t < UI.t;
  if (idChanged || rewind) {
    UI.rows.clear();
    UI.html = '';
    UI.id = id;
    UI.t = -1;
  }
  if (t !== null) UI.t = t;
}

function validRow(raw) {
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  const pid = raw[0];
  const on = raw[1];
  const ok = raw[2];
  const code = raw[3];
  if (!Number.isFinite(pid) || !Number.isFinite(on) || !Number.isFinite(ok) || !Number.isFinite(code)) return null;
  if (on !== 0 && on !== 1) return null;
  if (ok !== 0 && ok !== 1) return null;
  if (!Number.isInteger(code) || code < 0 || code > 3) return null;
  return { on: on === 1, ok: ok === 1, code: code | 0 };
}

export function onSnapshot(state, f) {
  try {
    syncCache(state);
    UI.rows.clear();
    const src = f ? f[ID] : null;
    const list = src && Array.isArray(src.p) ? src.p : null;
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      const raw = list[i];
      const row = validRow(raw);
      if (!row) continue;
      UI.rows.set(raw[0], row);
    }
  } catch (err) {
    UI.rows.clear();
  }
}

function teamEntries(me) {
  const list = [{ sp: me.sp, lvl: me.lvl, item: me.item }];
  if (Array.isArray(me.party)) {
    for (let i = 0; i < me.party.length; i++) {
      const m = me.party[i];
      if (!m || typeof m !== 'object' || m.sp == null) continue;
      list.push({ sp: m.sp, lvl: m.lvl, item: m.item });
    }
  }
  return list;
}

export function localTeamCheck(state) {
  const result = { 0: true, 2: true, 3: true };
  const me = state ? state.me : null;
  if (!me || typeof me !== 'object') return result;
  let speciesOk = true;
  let itemOk = true;
  let lvlOk = true;
  const seenSp = new Set();
  const seenItem = new Set();
  const entries = teamEntries(me);
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e.sp != null && e.sp !== '') {
      if (seenSp.has(e.sp)) speciesOk = false;
      seenSp.add(e.sp);
    }
    if (e.item != null && e.item !== '') {
      if (seenItem.has(e.item)) itemOk = false;
      seenItem.add(e.item);
    }
    if (e.lvl != null && e.lvl !== '') {
      const lvl = Number(e.lvl);
      if (Number.isFinite(lvl) && lvl > LEVEL_CAP) lvlOk = false;
    }
  }
  result[0] = speciesOk;
  result[2] = itemOk;
  result[3] = lvlOk;
  return result;
}

function chipText(row) {
  return `CLAUSES ${row.on ? 'ON' : 'OFF'}${row.on && !row.ok ? ' !' : ''}`;
}

function chipBorder(row) {
  if (!row.on) return COLORS.trim;
  return row.ok ? COLORS.green : COLORS.amber;
}

function canvasSize(ctx, state) {
  const cw = ctx && ctx.canvas ? ctx.canvas.width : 0;
  const ch = ctx && ctx.canvas ? ctx.canvas.height : 0;
  return {
    W: (state && state.W) || cw || 0,
    H: (state && state.H) || ch || 0,
  };
}

export function drawHud(ctx, state) {
  try {
    if (!ctx || !state) return;
    syncCache(state);
    if (state.id == null || !state.me || !UI.rows.size) return;
    const row = UI.rows.get(state.id);
    if (!row) return;
    const size = canvasSize(ctx, state);
    const x = CHIP.x;
    const y = Math.min(size.H - CHIP.bottom, CHIP.top);
    ctx.save();
    try {
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(x, y, CHIP.w, CHIP.h);
      ctx.strokeStyle = chipBorder(row);
      ctx.lineWidth = 1;
      if (typeof ctx.strokeRect === 'function') ctx.strokeRect(x + 0.5, y + 0.5, CHIP.w - 1, CHIP.h - 1);
      else if (typeof ctx.beginPath === 'function') {
        ctx.beginPath();
        ctx.rect(x + 0.5, y + 0.5, CHIP.w - 1, CHIP.h - 1);
        ctx.stroke();
      }
      ctx.fillStyle = COLORS.onDark;
      ctx.font = `bold 10px ${FONT}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillText(chipText(row), x + 8, y + CHIP.h / 2);
    } finally {
      ctx.restore();
    }
  } catch (err) {
    // drawHud must never throw into the render loop
  }
}

function ensureEl() {
  if (UI.el) return UI.el;
  if (typeof document === 'undefined' || !document) return null;
  let el = null;
  if (typeof document.getElementById === 'function') el = document.getElementById('feat-clause-duel');
  if (!el) {
    if (typeof document.createElement !== 'function') return null;
    el = document.createElement('div');
    if (!el) return null;
    el.id = 'feat-clause-duel';
    if (typeof el.setAttribute === 'function') {
      el.setAttribute('id', 'feat-clause-duel');
      el.setAttribute('aria-live', 'polite');
    }
    const host = (typeof document.getElementById === 'function' && document.getElementById('hud')) || document.body;
    if (!host || typeof host.appendChild !== 'function') return null;
    host.appendChild(el);
  }
  if (el.style && typeof el.style === 'object') el.style.cssText = ST.panel;
  else if (typeof el.setAttribute === 'function') el.setAttribute('style', ST.panel);
  UI.el = el;
  UI.built = true;
  return el;
}

function sendOp(op) {
  if (!lastState || typeof lastState.send !== 'function') return;
  try {
    lastState.send({ f: ID, op });
  } catch (err) {
    // ignore send failures
  }
}

function wireButtons(el) {
  if (!el || typeof el.querySelector !== 'function') return;
  const toggle = el.querySelector('[data-duel-op="toggle"]');
  if (toggle) {
    toggle.onclick = function (ev) {
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
      sendOp('toggle');
    };
  }
  const check = el.querySelector('[data-duel-op="check"]');
  if (check) {
    check.onclick = function (ev) {
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
      sendOp('check');
    };
  }
}

function violationFor(row, clause) {
  if (!row || !row.on || row.ok) return false;
  if (row.code === clause.code) return true;
  return MODES[row.code] === clause.n;
}

function panelParts(state) {
  const parts = [];
  parts.push(`<div style="${ST.head}">${TITLE}</div>`);
  parts.push(`<div style="${ST.rule}">${RULE}</div>`);
  const me = state ? state.me : null;
  if (!me) parts.push(`<div style="${ST.line}">Duel Clauses: spectating</div>`);
  if (!UI.rows.size) {
    parts.push(`<div style="${ST.line}">${EMPTY}</div>`);
    return parts;
  }
  const row = state ? UI.rows.get(state.id) : null;
  const check = localTeamCheck(state);
  const toggleLabel = row && row.on ? 'ON' : 'OFF';
  parts.push(
    `<div style="${ST.buttons}">` +
      `<button type="button" data-duel-op="toggle" style="${ST.btn}">Clauses: ${toggleLabel}</button>` +
      `<button type="button" data-duel-op="check" style="${ST.btn}">Check team</button>` +
      `</div>`
  );
  for (let i = 0; i < CLAUSES.length; i++) {
    const c = CLAUSES[i];
    const ok = check[c.code] !== false;
    const mark = ok ? '\u2713' : '\u2717';
    const markColor = ok ? COLORS.green : COLORS.amber;
    const suffix = violationFor(row, c)
      ? ` <span style="${ST.bad}">current violation</span>`
      : '';
    parts.push(
      `<div data-clause="${c.code}" style="${ST.line}">` +
        `<span style="color:${markColor};font-weight:700">${mark}</span> ` +
        `<b>${c.n}</b> — ${c.d}${suffix}</div>`
    );
  }
  if (row && row.on && !row.ok) {
    parts.push(
      `<div style="${ST.summary}">Blocking friendly duels: ${MODES[row.code] || 'rule'}</div>`
    );
  }
  return parts;
}

function plainText(html) {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function panel(state) {
  try {
    syncCache(state);
    const el = ensureEl();
    if (!el) return;
    lastState = state || null;
    const html = panelParts(state).join('');
    if (html === UI.html) return;
    UI.html = html;
    if (typeof el.querySelector === 'function') {
      el.innerHTML = html;
      wireButtons(el);
    } else {
      el.textContent = plainText(html);
    }
  } catch (err) {
    // panel must never throw into the UI loop
  }
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
