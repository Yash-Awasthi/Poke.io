import { COLORS } from '../tokens.js';

const ID = 'odds-card';
const MAX_SLOTS = 4;
const MAX_NAME = 24;
const MAX_MOVE = 24;
const MAX_CHIP = 72;
const MAX_RAW_FIELDS = 16;
const THROTTLE_MS = 400;
const HUD_X = 12;
const HUD_H = 22;
const HUD_BOTTOM = 74;
const ROOT_ID = 'feat-odds-card';
const KO_WARN = 50;

const UI = {
  row: null,
  targetName: '',
  moveName: '',
  t: null,
  rowSig: '',
  el: null,
  lastSig: '',
  pendingKey: '',
  pendingAt: null,
};

function cleanText(v, max) {
  if (typeof v === 'number' && Number.isFinite(v)) v = String(v);
  if (typeof v !== 'string') return '';
  const s = v.replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max) : s;
}

function fmtNum(v) {
  if (!Number.isFinite(v)) return '0';
  const r = Math.round(v * 10) / 10;
  return String(r);
}

export function parseRow(raw) {
  if (!Array.isArray(raw) || raw.length < 7 || raw.length > MAX_RAW_FIELDS) return null;
  const slot = raw[0];
  const targetId = raw[1];
  if (!Number.isInteger(slot) || slot < 0 || slot >= MAX_SLOTS) return null;
  if (!Number.isInteger(targetId) || targetId <= 0) return null;
  const hitPct = raw[2];
  const critPct = raw[3];
  const min = raw[4];
  const max = raw[5];
  const koPct = raw[6];
  for (const pct of [hitPct, critPct, koPct]) {
    if (typeof pct !== 'number' || !Number.isFinite(pct) || pct < 0 || pct > 100) return null;
  }
  if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) return null;
  if (hitPct === 0 && critPct === 0 && min === 0 && max === 0 && koPct === 0) return null;
  return { slot, targetId, hitPct, critPct, min, max, koPct };
}

function rowSigOf(row) {
  if (!row) return '';
  return [row.slot, row.targetId, row.hitPct, row.critPct, row.min, row.max, row.koPct].join('|');
}

function playerRows(snap) {
  const p = snap && typeof snap === 'object' ? snap.p : null;
  if (Array.isArray(p)) return p;
  if (p && typeof p === 'object') return Object.values(p);
  return [];
}

function rowIdOf(r) {
  if (!r || typeof r !== 'object') return NaN;
  if (typeof r.id === 'number' && Number.isFinite(r.id)) return r.id;
  if (typeof r.i === 'number' && Number.isFinite(r.i)) return r.i;
  return NaN;
}

function targetNameOf(snap, id) {
  for (const r of playerRows(snap)) {
    const rid = rowIdOf(r);
    if (!Number.isFinite(rid) || rid !== id) continue;
    const name = cleanText(r.n != null ? r.n : r.name, MAX_NAME);
    if (name) return name;
  }
  return 'Target ' + id;
}

function moveFromList(list, slot) {
  if (Array.isArray(list)) {
    const m = list[slot];
    if (typeof m === 'string') return cleanText(m, MAX_MOVE);
    if (m && typeof m === 'object') {
      const name = cleanText(m.name != null ? m.name : m.n != null ? m.n : m.id, MAX_MOVE);
      if (name) return name;
    }
  } else if (list && typeof list === 'object') {
    const m = list[String(slot)];
    if (typeof m === 'string') return cleanText(m, MAX_MOVE);
    if (m && typeof m === 'object') {
      const name = cleanText(m.name != null ? m.name : m.n != null ? m.n : m.id, MAX_MOVE);
      if (name) return name;
    }
  }
  return '';
}

function moveNameOf(state, slot) {
  const me = state && state.me;
  if (me && typeof me === 'object') {
    const name = moveFromList(me.moves, slot);
    if (name) return name;
  }
  const snap = state && state.snap;
  const ownId = state ? state.id : null;
  for (const r of playerRows(snap)) {
    const rid = rowIdOf(r);
    if (!Number.isFinite(rid) || ownId == null || String(rid) !== String(ownId)) continue;
    const name = moveFromList(r.mv != null ? r.mv : r.moves, slot);
    if (name) return name;
  }
  return 'Slot ' + (slot + 1);
}

function clearPending() {
  UI.pendingKey = '';
  UI.pendingAt = null;
}

export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  const snap = state.snap && typeof state.snap === 'object' ? state.snap : null;
  const rawT = snap ? snap.t : undefined;
  const t = typeof rawT === 'number' && Number.isFinite(rawT) ? rawT : null;
  if (t != null && UI.t != null && t < UI.t) clearPending();
  if (t != null) UI.t = t;

  const frag = f && typeof f === 'object' ? f[ID] : null;
  const table = frag && typeof frag === 'object' && frag.p && typeof frag.p === 'object' ? frag.p : null;
  const raw = table && state.id != null ? table[String(state.id)] : null;
  const row = parseRow(raw);
  const nextSig = rowSigOf(row);
  if (nextSig !== UI.rowSig) clearPending();
  UI.rowSig = nextSig;

  if (!row) {
    UI.row = null;
    UI.targetName = '';
    UI.moveName = '';
    return;
  }
  UI.row = row;
  UI.targetName = targetNameOf(snap, row.targetId);
  UI.moveName = moveNameOf(state, row.slot);
}

export function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me || !UI.row) return;
  if (state.replay === true || state.menu === true) return;
  if (typeof ctx.fillText !== 'function') return;
  const row = UI.row;
  const move = UI.moveName || 'Slot ' + (row.slot + 1);
  let line = move + ' S' + (row.slot + 1);
  line += ' hit ' + fmtNum(row.hitPct) + '% crit ' + fmtNum(row.critPct) + '%';
  line += ' ' + fmtNum(row.min) + '-' + fmtNum(row.max);
  const warn = row.koPct >= KO_WARN;
  if (line.length > MAX_CHIP) line = line.slice(0, MAX_CHIP);
  const koText = 'KO ' + fmtNum(row.koPct) + '%';

  const W = typeof state.W === 'number' && Number.isFinite(state.W) ? state.W : 0;
  const H = typeof state.H === 'number' && Number.isFinite(state.H) ? state.H : 0;
  const y = Math.max(HUD_H + 4, H - HUD_BOTTOM);
  const chipW = Math.min(Math.max(W - HUD_X * 2, 120), 360);

  let saved = false;
  if (typeof ctx.save === 'function') {
    try {
      ctx.save();
      saved = true;
    } catch {}
  }
  if (typeof ctx.fillRect === 'function') {
    try {
      ctx.fillStyle = COLORS.paper;
      ctx.fillRect(HUD_X - 2, y - 2, chipW, HUD_H);
      ctx.fillStyle = COLORS.surface;
      ctx.fillRect(HUD_X, y, Math.max(chipW - 4, 0), HUD_H - 4);
    } catch {}
  }
  try {
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.ink;
    ctx.fillText(line, HUD_X + 4, y + HUD_H / 2);
    if (warn) {
      let off = line.length * 6.5 + 8;
      if (typeof ctx.measureText === 'function') {
        try {
          const m = ctx.measureText(line);
          if (m && typeof m.width === 'number' && Number.isFinite(m.width)) off = m.width + 8;
        } catch {}
      }
      ctx.fillStyle = COLORS.red;
      const room = Math.max(Math.floor((chipW - 8 - off) / 6.5), 0);
      const token = koText.length > room ? koText.slice(0, Math.max(room, 0)) : koText;
      if (token) ctx.fillText(token, HUD_X + 4 + off, y + HUD_H / 2);
    }
  } catch {}
  if (saved && typeof ctx.restore === 'function') {
    try {
      ctx.restore();
    } catch {}
  }
}

function targetIds(state, current) {
  const out = [];
  const seen = new Set();
  const ownId = state ? state.id : null;
  const ownTeam = state && state.me && typeof state.me === 'object' ? state.me.team : undefined;
  for (const r of playerRows(state && state.snap)) {
    const id = rowIdOf(r);
    if (!Number.isFinite(id) || id <= 0) continue;
    if (ownId != null && String(id) === String(ownId)) continue;
    if (r.dead === true) continue;
    if (typeof r.hp === 'number' && r.hp <= 0) continue;
    if (ownTeam != null && r.team != null && r.team === ownTeam) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  if (!out.length && Number.isInteger(current) && current > 0) out.push(current);
  out.sort((a, b) => a - b);
  return out;
}

function nextTarget(state, current, step) {
  const ids = targetIds(state, current);
  if (!ids.length) return current;
  const idx = ids.indexOf(current);
  if (idx < 0) return step > 0 ? ids[0] : ids[ids.length - 1];
  return ids[(idx + step + ids.length) % ids.length];
}

function nextSlot(slot, step) {
  return (slot + step + MAX_SLOTS) % MAX_SLOTS;
}

function sendPin(state, target, slot) {
  if (!state || state.inGame !== true || typeof state.send !== 'function') return;
  if (state.replay || state.menu) return;
  if (!Number.isInteger(target) || target <= 0) return;
  if (!Number.isInteger(slot) || slot < 0 || slot >= MAX_SLOTS) return;
  const now = typeof state.now === 'number' && Number.isFinite(state.now) ? state.now : null;
  const key = target + ':' + slot;
  if (UI.pendingKey === key) {
    if (now == null || UI.pendingAt == null) return;
    if (now >= UI.pendingAt && now - UI.pendingAt < THROTTLE_MS) return;
  }
  UI.pendingKey = key;
  UI.pendingAt = now;
  UI.lastSig = '';
  try {
    state.send({ f: ID, op: 'pin', target, slot });
  } catch {}
}

function bindClick(el, fn) {
  if (!el) return;
  if (typeof el.addEventListener === 'function') {
    try {
      el.addEventListener('click', fn);
      return;
    } catch {}
  }
  el.onclick = fn;
}

function hidePanel() {
  if (UI.el && typeof UI.el === 'object') {
    try {
      UI.el.hidden = true;
    } catch {}
  }
  UI.lastSig = '';
}

export function panel(state) {
  if (typeof document === 'undefined' || !document || !state || typeof state !== 'object') return null;
  const doc = document;
  if (typeof doc.getElementById !== 'function' || typeof doc.createElement !== 'function') return null;
  if (!UI.row || state.menu === true || state.replay === true || state.id == null) {
    hidePanel();
    return null;
  }
  const hud = doc.getElementById('hud');
  if (!hud || typeof hud.appendChild !== 'function') return null;

  const row = UI.row;
  const targetName = UI.targetName || 'Target ' + row.targetId;
  const moveName = UI.moveName || 'Slot ' + (row.slot + 1);
  const sig = UI.rowSig + '|' + targetName + '|' + moveName + '|' + UI.pendingKey;
  if (UI.el && UI.lastSig === sig) {
    try {
      UI.el.hidden = false;
    } catch {}
    return UI.el;
  }

  let el = UI.el;
  if (!el || typeof el !== 'object') {
    el = doc.getElementById(ROOT_ID);
    if (!el) el = doc.createElement('div');
    if (!el) return null;
    el.id = ROOT_ID;
    el.className = 'feat-odds-panel';
    UI.el = el;
  }
  if (el.parentNode !== hud) {
    try {
      hud.appendChild(el);
    } catch {}
  }
  try {
    el.hidden = false;
    el.textContent = '';
  } catch {}
  UI.el = el;
  UI.lastSig = sig;

  const add = (tag, text, cls) => {
    const node = doc.createElement(tag);
    if (!node) return null;
    if (cls) node.className = cls;
    node.textContent = text;
    if (typeof el.appendChild === 'function') el.appendChild(node);
    return node;
  };

  const head = moveName + ' / ' + targetName + ' / Slot ' + (row.slot + 1);
  add('div', head.length > 64 ? head.slice(0, 64) : head, 'odds-head');
  add('div', 'Hit ' + fmtNum(row.hitPct) + '%', 'odds-row');
  add('div', 'Crit ' + fmtNum(row.critPct) + '%', 'odds-row');
  add('div', 'Damage ' + fmtNum(row.min) + '-' + fmtNum(row.max), 'odds-row');
  add('div', 'KO ' + fmtNum(row.koPct) + '%', row.koPct >= KO_WARN ? 'odds-row odds-warn' : 'odds-row');

  const addBtn = (label, fn) => {
    const b = add('button', label, 'odds-btn');
    if (!b) return;
    try {
      b.type = 'button';
    } catch {}
    bindClick(b, fn);
  };
  addBtn('Prev target', () => sendPin(state, nextTarget(state, row.targetId, -1), row.slot));
  addBtn('Next target', () => sendPin(state, nextTarget(state, row.targetId, 1), row.slot));
  addBtn('Slot -', () => sendPin(state, row.targetId, nextSlot(row.slot, -1)));
  addBtn('Slot +', () => sendPin(state, row.targetId, nextSlot(row.slot, 1)));
  return el;
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
