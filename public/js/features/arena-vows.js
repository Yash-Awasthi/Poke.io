// Client surface for arena-vows: HUD badge strip and opt-in toggle panel.
// Reads only state.f['arena-vows'].p[String(state.id)]; actions go through state.send
// with f: 'arena-vows' matching the shared feature input op 'pick'.

import { COLORS } from '../tokens.js';

const ROOT_ID = 'feat-arena-vows';
const FEATURE_ID = 'arena-vows';
const TIER_MAX = 3;
const VOW_DEFS = Object.freeze([
  Object.freeze({ key: 'noHeal', bit: 1, label: 'Healing Vow' }),
  Object.freeze({ key: 'noStatus', bit: 2, label: 'Status Vow' }),
  Object.freeze({ key: 'noCrit', bit: 4, label: 'Crit Vow' }),
  Object.freeze({ key: 'fragile', bit: 8, label: 'Fragile Vow' }),
]);

const UI = {
  doc: null,
  root: null,
  buttons: null,
  status: null,
  state: null,
  mask: 0,
  lastRow: null,
};

function isRecord(value) {
  return value != null && typeof value === 'object';
}

function intOf(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : fallback;
}

function clampInt(value, lo, hi, fallback) {
  const n = intOf(value, fallback);
  if (n < lo) return lo;
  if (n > hi) return hi;
  return n;
}

function normRow(raw) {
  if (!Array.isArray(raw) || raw.length < 4) return null;
  return {
    mask: intOf(raw[0], 0) & 15,
    tier: clampInt(raw[1], 0, TIER_MAX, 0),
    pay: clampInt(raw[2], 0, 9999, 0),
    viol: clampInt(raw[3], 0, 999, 0),
  };
}

function rowFromMap(state, f) {
  if (!isRecord(state) || state.id == null) return null;
  const src = f != null ? f : state.f;
  if (!isRecord(src)) return null;
  const table = src[FEATURE_ID];
  if (!isRecord(table) || !isRecord(table.p)) return null;
  return normRow(table.p[String(state.id)]);
}

function rowOf(state) {
  return rowFromMap(state, null);
}

function activeLabels(mask) {
  const out = [];
  for (let i = 0; i < VOW_DEFS.length; i++) {
    if (mask & VOW_DEFS[i].bit) out.push(VOW_DEFS[i].label);
  }
  return out;
}

function canSend(state) {
  return !!(isRecord(state) && state.inGame && typeof state.send === 'function');
}

function sendPick(state, ids) {
  if (!canSend(state)) return;
  try {
    state.send({ f: FEATURE_ID, op: 'pick', ids });
  } catch (_) {}
}

function setAttr(el, name, value) {
  if (!el) return;
  if (typeof el.setAttribute === 'function') el.setAttribute(name, value);
  else el[name] = value;
}

function styleButton(el, active, enabled) {
  if (!el || !el.style) return;
  el.style.background = active ? COLORS.gold : COLORS.surface;
  el.style.color = active ? COLORS.ink : COLORS.inkSoft;
  el.style.border = `2px solid ${active ? COLORS.trim : COLORS.muted}`;
  el.style.opacity = enabled ? '1' : '0.6';
}

function onToggle(key) {
  const state = UI.state;
  if (!canSend(state)) return;
  const def = VOW_DEFS.find(v => v.key === key);
  if (!def) return;
  const nextMask = UI.mask ^ def.bit;
  const ids = [];
  for (let i = 0; i < VOW_DEFS.length; i++) {
    if (nextMask & VOW_DEFS[i].bit) ids.push(VOW_DEFS[i].key);
  }
  sendPick(state, ids);
}

function buildRoot(doc, host) {
  const el = typeof doc.createElement === 'function' ? doc.createElement('div') : null;
  if (!el) return null;
  el.id = ROOT_ID;
  setAttr(el, 'data-feat-overlay', '1');
  if (el.style) {
    el.style.boxSizing = 'border-box';
    el.style.padding = '6px 8px';
    el.style.background = COLORS.paper;
    el.style.color = COLORS.ink;
    el.style.border = `2px solid ${COLORS.trim}`;
    el.style.borderRadius = '6px';
    el.style.font = 'bold 11px sans-serif';
  }
  const title = doc.createElement('div');
  title.textContent = 'Arena Vows';
  if (title.style) title.style.marginBottom = '4px';
  el.appendChild(title);
  const buttons = [];
  for (let i = 0; i < VOW_DEFS.length; i++) {
    const def = VOW_DEFS[i];
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.id = `${ROOT_ID}-${def.key}`;
    btn.textContent = def.label;
    setAttr(btn, 'aria-pressed', 'false');
    if (btn.style) {
      btn.style.margin = '2px';
      btn.style.padding = '3px 6px';
      btn.style.borderRadius = '4px';
      btn.style.font = 'bold 11px sans-serif';
      btn.style.cursor = 'pointer';
    }
    btn.onclick = () => onToggle(def.key);
    el.appendChild(btn);
    buttons.push(btn);
  }
  const status = doc.createElement('div');
  status.id = `${ROOT_ID}-status`;
  status.textContent = 'No active vows.';
  if (status.style) status.style.marginTop = '4px';
  el.appendChild(status);
  if (host && typeof host.appendChild === 'function') host.appendChild(el);
  UI.buttons = buttons;
  UI.status = status;
  return el;
}

function ensureRoot(doc) {
  if (!doc) return null;
  if (UI.doc !== doc) {
    UI.doc = doc;
    UI.root = null;
    UI.buttons = null;
    UI.status = null;
    UI.mask = 0;
    UI.state = null;
    UI.lastRow = null;
  }
  let el = typeof doc.getElementById === 'function' ? doc.getElementById(ROOT_ID) : null;
  if (el && UI.root === el && UI.buttons) return el;
  if (!el) {
    const host = typeof doc.getElementById === 'function' ? doc.getElementById('hud') : null;
    if (!host) return null;
    el = buildRoot(doc, host);
    if (!el) return null;
  } else if (!UI.buttons) {
    return null;
  }
  UI.root = el;
  if (typeof el.getAttribute === 'function') {
    const marker = el.getAttribute('data-feat-overlay');
    if (marker !== '1') setAttr(el, 'data-feat-overlay', '1');
  } else {
    setAttr(el, 'data-feat-overlay', '1');
  }
  return el;
}

export function onSnapshot(state, f) {
  UI.lastRow = rowFromMap(state, f);
  UI.state = isRecord(state) ? state : null;
}

export function drawHud(ctx, state) {
  if (!ctx || typeof ctx.fillRect !== 'function') return;
  const row = rowOf(state);
  if (!row || row.mask === 0) return;
  const labels = activeLabels(row.mask);
  if (labels.length === 0) return;
  const viol = row.viol > 0 ? `  x${row.viol}` : '';
  const text = `${labels.join(' + ')}  T${row.tier}${viol}`;
  const x = 8;
  const canvasH = isRecord(ctx.canvas) && typeof ctx.canvas.height === 'number' ? ctx.canvas.height : 0;
  const y = canvasH > 0 ? canvasH - 34 : 8;
  const w = Math.min(280, 26 + text.length * 7);
  const h = 22;
  if (typeof ctx.save === 'function') ctx.save();
  ctx.fillStyle = COLORS.overlayFeed;
  ctx.fillRect(x, y, w, h);
  const pips = Math.max(1, Math.min(TIER_MAX, row.tier));
  ctx.fillStyle = COLORS.gold;
  for (let i = 0; i < pips; i++) ctx.fillRect(x + 6 + i * 5, y + 8, 3, 6);
  if (typeof ctx.fillText === 'function') {
    ctx.font = 'bold 11px sans-serif';
    ctx.fillStyle = COLORS.onDark;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 24, y + h / 2);
  }
  if (typeof ctx.restore === 'function') ctx.restore();
}

export function panel(state) {
  if (typeof document === 'undefined' || !document) return;
  const doc = document;
  const el = ensureRoot(doc);
  if (!el) return;
  const current = isRecord(state) ? state : null;
  UI.state = current;
  const row = rowOf(current);
  const mask = row ? row.mask : 0;
  const tier = row ? row.tier : 0;
  const pay = row ? row.pay : 0;
  const viol = row ? row.viol : 0;
  UI.mask = mask;
  const enabled = canSend(current);
  if (UI.buttons) {
    for (let i = 0; i < VOW_DEFS.length; i++) {
      const def = VOW_DEFS[i];
      const btn = UI.buttons[i];
      if (!btn) continue;
      const active = (mask & def.bit) !== 0;
      setAttr(btn, 'aria-pressed', active ? 'true' : 'false');
      btn.disabled = !enabled;
      styleButton(btn, active, enabled);
    }
  }
  if (UI.status) {
    let text;
    if (mask === 0) {
      text = pay > 0 ? `No active vows. Vow payouts total ${pay} exp.` : 'No active vows.';
    } else {
      const parts = [activeLabels(mask).join(' + '), `Tier ${tier}`];
      if (pay > 0) parts.push(`+${pay} exp`);
      if (viol > 0) parts.push(`${viol} blocked`);
      text = parts.join(' · ');
    }
    UI.status.textContent = text;
  }
}

export default {
  id: FEATURE_ID,
  on: true,
  onSnapshot,
  drawHud,
  panel,
};
