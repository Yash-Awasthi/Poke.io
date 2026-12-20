const ID = 'clause-forge';
const FRAG = 'rule-table';
const TITLE = 'Rules';
const DEFAULT_PROFILE = 'standard';
const MAX_LINES = 6;
const MAX_STORED_LINES = 24;

const PRESETS = Object.freeze([
  Object.freeze({ id: 'standard', label: 'Standard' }),
  Object.freeze({ id: 'arena', label: 'Arena' }),
  Object.freeze({ id: 'daily', label: 'Daily' }),
  Object.freeze({ id: 'clause-friendly', label: 'Friendly clauses' }),
  Object.freeze({ id: 'clause-strict', label: 'Strict clauses' }),
]);
const PRESET_IDS = Object.freeze(PRESETS.map(p => p.id));

const COLORS = Object.freeze({
  paper: '#fffdf5',
  ink: '#1c1a17',
  trim: '#c9c0ad',
  muted: '#6b6458',
  amber: '#b7791f',
  green: '#2f7d32',
  scrim: 'rgba(20,18,14,0.72)',
  onDark: '#fffdf5',
});
const FONT = 'sans-serif';

const ST = Object.freeze({
  panel: `background:${COLORS.paper};color:${COLORS.ink};border:1px solid ${COLORS.trim};border-radius:6px;padding:8px;margin:6px 0;font:12px ${FONT};max-width:320px`,
  head: `margin:0 0 4px;font:700 13px ${FONT};color:${COLORS.ink}`,
  profile: `margin:0 0 6px;font:11px/1.35 ${FONT};color:${COLORS.muted}`,
  digest: `margin-left:6px;font:600 10px ${FONT};color:${COLORS.ink};background:${COLORS.paper};border:1px solid ${COLORS.trim};border-radius:3px;padding:1px 4px`,
  line: `margin:2px 0;font:11px/1.35 ${FONT};color:${COLORS.ink}`,
  buttons: 'margin:6px 0 0',
  btn: `margin:0 6px 6px 0;padding:3px 8px;border:1px solid ${COLORS.trim};border-radius:4px;background:${COLORS.paper};color:${COLORS.ink};font:600 11px ${FONT};cursor:pointer`,
  active: `margin:0 6px 6px 0;padding:3px 8px;border:1px solid ${COLORS.green};border-radius:4px;background:${COLORS.green};color:${COLORS.onDark};font:600 11px ${FONT};cursor:pointer`,
});

const CHIP = Object.freeze({ x: 12, y: 194, h: 20, minW: 76, maxW: 220 });

const EMPTY = Object.freeze({
  id: DEFAULT_PROFILE,
  digest: '',
  values: Object.freeze({}),
  ban: Object.freeze([]),
  restrict: Object.freeze([]),
  lines: Object.freeze([]),
});

const UI = {
  seen: false,
  id: EMPTY.id,
  digest: EMPTY.digest,
  values: {},
  ban: [],
  restrict: [],
  lines: [],
  key: '',
  domKey: '',
  el: null,
};
let lastState = null;

function esc(v) {
  return String(v).replace(/[&<>"']/g, ch => {
    if (ch === '&') return '&amp;';
    if (ch === '<') return '&lt;';
    if (ch === '>') return '&gt;';
    if (ch === '"') return '&quot;';
    return '&#39;';
  });
}

function cleanString(v, max) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!s) return null;
  return s.length > max ? s.slice(0, max) : s;
}

function cleanStringList(raw, maxItems, maxLen) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (let i = 0; i < raw.length && out.length < maxItems; i++) {
    const s = cleanString(raw[i], maxLen);
    if (s) out.push(s);
  }
  return out;
}

function cleanValues(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  let keys = [];
  try {
    keys = Object.keys(raw).slice(0, 32);
  } catch (err) {
    return out;
  }
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const v = raw[k];
    if (v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      out[k] = v;
    } else if (Array.isArray(v)) {
      const list = [];
      for (let j = 0; j < v.length && list.length < 16; j++) {
        const item = v[j];
        if (item === null || typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') {
          list.push(item);
        }
      }
      out[k] = list;
    }
  }
  return out;
}

function normalizeFragment(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const id = cleanString(raw.id, 48);
  if (!id) return null;
  if (typeof raw.digest !== 'string') return null;
  if (!Array.isArray(raw.lines)) return null;
  const digest = raw.digest.trim().slice(0, 64);
  const lines = cleanStringList(raw.lines, MAX_STORED_LINES, 160);
  const ban = cleanStringList(raw.ban, 16, 120);
  const restrict = cleanStringList(raw.restrict, 16, 120);
  const values = cleanValues(raw.values);
  return { id, digest, values, ban, restrict, lines };
}

function apply(frag) {
  const f = frag || EMPTY;
  UI.id = f.id;
  UI.digest = f.digest;
  UI.values = f.values;
  UI.ban = f.ban;
  UI.restrict = f.restrict;
  UI.lines = f.lines;
  UI.key = [f.id, f.digest, f.lines.join('\u0001'), f.ban.join('\u0001'), f.restrict.join('\u0001')].join('\u0002');
}

function readFromState(state) {
  if (!state || typeof state !== 'object') return null;
  const src = state.f && typeof state.f === 'object' ? state.f[FRAG] : null;
  return normalizeFragment(src);
}

export function onSnapshot(state, f) {
  try {
    const src = f && typeof f === 'object' ? f[FRAG] : null;
    const frag = normalizeFragment(src);
    UI.seen = true;
    apply(frag);
  } catch (err) {
    UI.seen = true;
    apply(null);
  }
}

export function presetList() {
  return PRESET_IDS.slice();
}

export function choosePreset(state, id) {
  if (typeof id !== 'string' || PRESET_IDS.indexOf(id) < 0) return false;
  if (!state || typeof state.send !== 'function') return false;
  try {
    state.send({ f: FRAG, op: 'profile', id });
    return true;
  } catch (err) {
    return false;
  }
}

export function panelState() {
  return {
    id: UI.id,
    digest: UI.digest,
    values: cleanValues(UI.values),
    ban: UI.ban.slice(),
    restrict: UI.restrict.slice(),
    lines: UI.lines.slice(),
  };
}

function current(state) {
  if (UI.seen) return { id: UI.id, digest: UI.digest, ban: UI.ban, restrict: UI.restrict, lines: UI.lines };
  const frag = readFromState(state);
  if (frag) return frag;
  return EMPTY;
}

function displayLines(frag) {
  const out = [];
  for (let i = 0; i < frag.lines.length && out.length < MAX_LINES; i++) out.push(frag.lines[i]);
  for (let i = 0; i < frag.ban.length && out.length < MAX_LINES; i++) out.push(`Ban: ${frag.ban[i]}`);
  for (let i = 0; i < frag.restrict.length && out.length < MAX_LINES; i++) out.push(`Restrict: ${frag.restrict[i]}`);
  return out;
}

function panelInner(state) {
  const frag = current(state);
  const parts = [];
  parts.push(`<div style="${ST.head}">${TITLE}</div>`);
  const digestHtml = frag.digest ? `<span style="${ST.digest}">${esc(frag.digest)}</span>` : '';
  parts.push(`<div style="${ST.profile}">Profile: <b>${esc(frag.id)}</b>${digestHtml}</div>`);
  const lines = displayLines(frag);
  if (lines.length) {
    for (let i = 0; i < lines.length; i++) {
      parts.push(`<div data-rule-line="${i}" style="${ST.line}">${esc(lines[i])}</div>`);
    }
  } else {
    parts.push(`<div data-rule-line="empty" style="${ST.line}">No rule lines.</div>`);
  }
  const buttons = [];
  for (let i = 0; i < PRESETS.length; i++) {
    const p = PRESETS[i];
    const on = p.id === frag.id;
    const style = on ? ST.active : ST.btn;
    buttons.push(`<button type="button" data-rule-id="${esc(p.id)}" aria-pressed="${on ? 'true' : 'false'}" style="${style}">${esc(p.label)}</button>`);
  }
  parts.push(`<div style="${ST.buttons}">${buttons.join('')}</div>`);
  return parts.join('');
}

export function panelHtml(state) {
  return `<div id="feat-${ID}" aria-live="polite" style="${ST.panel}">${panelInner(state)}</div>`;
}

function ensureEl() {
  if (UI.el) return UI.el;
  if (typeof document === 'undefined' || !document) return null;
  let el = null;
  try {
    if (typeof document.getElementById === 'function') el = document.getElementById(`feat-${ID}`);
  } catch (err) {
    el = null;
  }
  if (!el) {
    try {
      if (typeof document.createElement !== 'function') return null;
      el = document.createElement('div');
      if (!el) return null;
      el.id = `feat-${ID}`;
      if (typeof el.setAttribute === 'function') {
        el.setAttribute('id', `feat-${ID}`);
        el.setAttribute('aria-live', 'polite');
      }
      const host = (typeof document.getElementById === 'function' && document.getElementById('hud')) || document.body;
      if (!host || typeof host.appendChild !== 'function') return null;
      host.appendChild(el);
    } catch (err) {
      return null;
    }
  }
  try {
    if (el.style && typeof el.style === 'object') el.style.cssText = ST.panel;
    else if (typeof el.setAttribute === 'function') el.setAttribute('style', ST.panel);
  } catch (err) {}
  UI.el = el;
  return el;
}

function wireButtons(el, state) {
  if (!el || typeof el.querySelector !== 'function') return;
  for (let i = 0; i < PRESETS.length; i++) {
    const id = PRESETS[i].id;
    let btn = null;
    try {
      btn = el.querySelector(`[data-rule-id="${id}"]`);
    } catch (err) {
      btn = null;
    }
    if (!btn) continue;
    btn.onclick = function (ev) {
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
      choosePreset(lastState || state, id);
    };
  }
}

export function panel(state) {
  const html = panelHtml(state);
  try {
    lastState = state || null;
    const el = ensureEl();
    if (!el) return html;
    const frag = current(state);
    const key = UI.seen ? UI.key : [frag.id, frag.digest, frag.lines.join('\u0001'), frag.ban.join('\u0001'), frag.restrict.join('\u0001')].join('\u0002');
    if (key === UI.domKey && UI.el === el && typeof el.querySelector === 'function') return html;
    UI.domKey = key;
    if (typeof el.querySelector === 'function') {
      el.innerHTML = panelInner(state);
      wireButtons(el, state);
    } else if ('textContent' in el) {
      el.textContent = `${TITLE}: ${frag.id}${frag.digest ? ' ' + frag.digest : ''}`;
    }
  } catch (err) {
    // panel must never throw into the UI loop
  }
  return html;
}

export function drawHud(ctx, state) {
  try {
    if (!ctx || !ctx.canvas) return;
    const frag = current(state);
    if (!frag || !frag.id || frag.id === DEFAULT_PROFILE) return;
    if (typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;
    const digest = frag.digest ? ` ${frag.digest.slice(0, 8)}` : '';
    const label = `RULES ${frag.id}${digest}`;
    let w = CHIP.minW;
    if (typeof ctx.measureText === 'function') {
      const m = ctx.measureText(label);
      if (m && Number.isFinite(m.width)) w = Math.max(CHIP.minW, Math.min(CHIP.maxW, Math.ceil(m.width) + 16));
    }
    const x = CHIP.x;
    const y = CHIP.y;
    if (typeof ctx.save === 'function') ctx.save();
    try {
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(x, y, w, CHIP.h);
      if (typeof ctx.strokeRect === 'function') {
        ctx.strokeStyle = COLORS.amber;
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, w - 1, CHIP.h - 1);
      } else if (typeof ctx.beginPath === 'function' && typeof ctx.rect === 'function' && typeof ctx.stroke === 'function') {
        ctx.strokeStyle = COLORS.amber;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.rect(x + 0.5, y + 0.5, w - 1, CHIP.h - 1);
        ctx.stroke();
      }
      ctx.fillStyle = COLORS.onDark;
      ctx.font = `bold 10px ${FONT}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      const clipped = label.length > 34 ? label.slice(0, 33) + '\u2026' : label;
      ctx.fillText(clipped, x + 8, y + CHIP.h / 2);
    } finally {
      if (typeof ctx.restore === 'function') ctx.restore();
    }
  } catch (err) {
    // drawHud must never throw into the render loop
  }
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
