import { COLORS } from '../tokens.js';

const TITLES = Object.freeze([
  Object.freeze({ id: 'relic-seeker', n: 'Relic Seeker', need: 5, renown: 2 }),
  Object.freeze({ id: 'pathfinder', n: 'Pathfinder', need: 5, renown: 2 }),
  Object.freeze({ id: 'medalist', n: 'Medalist', need: 5, renown: 2 }),
  Object.freeze({ id: 'circuit-racer', n: 'Circuit Racer', need: 3, renown: 1 }),
  Object.freeze({ id: 'camp-host', n: 'Camp Host', need: 4, renown: 2 }),
  Object.freeze({ id: 'siege-warden', n: 'Siege Warden', need: 1, renown: 3 }),
  Object.freeze({ id: 'bonded', n: 'Bonded', need: 48, renown: 2 }),
  Object.freeze({ id: 'veteran', n: 'Veteran', need: 50, renown: 3 }),
]);

const DESCS = Object.freeze({
  'relic-seeker': 'Uncover 5 regional relics.',
  pathfinder: 'Discover 5 hidden exploration sites.',
  medalist: 'Earn 5 activity medals across the five activity kinds.',
  'circuit-racer': 'Finish 3 Town Circuit races.',
  'camp-host': 'Have 4 camp decorations (placed or crafted).',
  'siege-warden': 'Clear a camp defense.',
  bonded: 'Raise bond to 48.',
  veteran: 'Reach level 50 with any party member.',
});

const UI = {
  tick: -1,
  id: null,
  t: {},
  b: [],
  c: {},
  flash: '',
  flashAt: -1e9,
  html: '',
  el: null,
  lastKey: '',
};

function resetUI(id, tick) {
  UI.tick = tick;
  UI.id = id;
  UI.t = {};
  UI.b = [];
  UI.c = {};
  UI.flash = '';
  UI.flashAt = -1e9;
  UI.html = '';
  UI.lastKey = '';
}

function nameOfTitle(id) {
  if (typeof id !== 'string') return '';
  const row = TITLES.find(x => x.id === id);
  return row ? row.n : '';
}

function progressOf(progress, row) {
  if (!row) return 0;
  const raw = Math.floor(progress || 0);
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(row.need, raw));
}

function unlocked(pid, i) {
  const row = TITLES[i];
  const prog = UI.c[pid];
  return !!(row && Array.isArray(prog) && prog[i] >= row.need);
}

function rowOf(state, id) {
  const rows = state && state.snap && state.snap.p;
  if (!rows || typeof rows !== 'object') return null;
  const list = Array.isArray(rows) ? rows : Object.values(rows);
  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    if (row.id === id || String(row.id) === String(id)) return row;
  }
  return null;
}

function nameOf(state, pid) {
  const row = rowOf(state, pid);
  if (row && typeof row.n === 'string' && row.n) return row.n;
  return 'Trainer ' + pid;
}

function isPrimitive(v) {
  const t = typeof v;
  return t === 'string' || t === 'number' || t === 'boolean';
}

function copyTitles(src) {
  const out = {};
  if (!src || typeof src !== 'object' || Array.isArray(src)) return out;
  for (const key of Object.keys(src)) {
    if (key === '__proto__') continue;
    const val = src[key];
    if (typeof val === 'string') out[key] = val;
  }
  return out;
}

function copyBoard(src) {
  const out = [];
  if (!Array.isArray(src)) return out;
  for (const row of src) {
    if (!Array.isArray(row) || row.length < 3) continue;
    if (isPrimitive(row[0]) && isPrimitive(row[1]) && isPrimitive(row[2])) {
      out.push([row[0], row[1], row[2]]);
    }
  }
  return out;
}

function copyProgress(src) {
  const out = {};
  if (!src || typeof src !== 'object' || Array.isArray(src)) return out;
  for (const key of Object.keys(src)) {
    if (key === '__proto__') continue;
    const arr = src[key];
    if (!Array.isArray(arr)) continue;
    const vals = [];
    const n = Math.min(arr.length, TITLES.length);
    for (let i = 0; i < n; i++) {
      const v = arr[i];
      vals.push(Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0);
    }
    out[key] = vals;
  }
  return out;
}

function textWidth(ctx, text) {
  const s = String(text);
  if (ctx && typeof ctx.measureText === 'function') {
    const m = ctx.measureText(s);
    if (m && Number.isFinite(m.width)) return m.width;
  }
  return s.length * 7;
}

function onSnapshot(state, f) {
  const st = state && typeof state === 'object' ? state : {};
  const snapTick = st.snap && Number.isFinite(st.snap.t) ? st.snap.t : UI.tick;
  if (st.id !== UI.id || snapTick < UI.tick) resetUI(st.id, snapTick);
  UI.id = st.id;
  UI.tick = snapTick;

  const prevId = st.id == null ? undefined : UI.t[st.id];
  const source = f && typeof f === 'object' ? f : (st.f && typeof st.f === 'object' ? st.f : {});
  const frag = source['milestone-titles'];
  const parts = frag && typeof frag === 'object' ? frag : {};

  UI.t = copyTitles(parts.t);
  UI.b = copyBoard(parts.b);
  UI.c = copyProgress(parts.c);

  const nextId = st.id == null ? undefined : UI.t[st.id];
  const oldKey = typeof prevId === 'string' ? prevId : '';
  const newKey = typeof nextId === 'string' ? nextId : '';
  if (oldKey !== newKey) {
    UI.flash = 'Title: ' + (nameOfTitle(newKey) || 'none');
    UI.flashAt = Number.isFinite(st.now) ? st.now : 0;
  }
}

function drawWorld(ctx, cam, state) {
  if (!ctx || !state || state.id == null || !state.snap || !state.snap.p) return;
  if (typeof ctx.save !== 'function' || typeof ctx.restore !== 'function' || typeof ctx.fillText !== 'function') return;
  const list = Array.isArray(state.snap.p)
    ? state.snap.p
    : (state.snap.p && typeof state.snap.p === 'object' ? Object.values(state.snap.p) : []);

  ctx.save();
  try {
    for (const r of list) {
      if (!r || typeof r !== 'object') continue;
      const tid = UI.t[r.id];
      if (!tid) continue;
      const row = TITLES.find(x => x.id === tid);
      if (!row || r.d) continue;
      const x = Number(r.x);
      const y = Number(r.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const rad = Number(r.r) || 0;
      const cy = y - rad - 30;
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tw = textWidth(ctx, row.n);
      const bw = Math.ceil(tw + 12);
      const bh = 16;
      const bx = Math.round(x - bw / 2);
      const by = Math.round(cy - bh / 2);

      if (typeof ctx.fillRect === 'function') {
        ctx.fillStyle = COLORS.scrim;
        ctx.fillRect(bx, by, bw, bh);
      }
      if (typeof ctx.strokeRect === 'function') {
        ctx.strokeStyle = COLORS.gold;
        ctx.lineWidth = 1;
        ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
      }
      if (typeof ctx.strokeText === 'function') {
        ctx.lineJoin = 'round';
        ctx.lineWidth = 3;
        ctx.strokeStyle = COLORS.ink;
        ctx.strokeText(row.n, x, cy);
      }
      ctx.fillStyle = COLORS.gold;
      ctx.fillText(row.n, x, cy);
    }
  } finally {
    ctx.restore();
  }
}

function drawStrip(ctx, text, x, y, width, height, fg, border) {
  const px = Math.round(x);
  const py = Math.round(y);
  if (typeof ctx.fillRect === 'function') {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(px, py, width, height);
  }
  if (border && typeof ctx.strokeRect === 'function') {
    ctx.strokeStyle = border;
    ctx.lineWidth = 2;
    ctx.strokeRect(px, py, width, height);
  }
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = fg;
  ctx.fillText(text, px + 8, py + height / 2 + 0.5);
}

function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me) return;
  if (typeof ctx.save !== 'function' || typeof ctx.restore !== 'function' || typeof ctx.fillText !== 'function') return;
  const W = state.W || (ctx.canvas && ctx.canvas.width) || 0;
  const H = state.H || (ctx.canvas && ctx.canvas.height) || 0;
  if (W < 240) return;

  ctx.save();
  try {
    ctx.font = 'bold 12px sans-serif';
    const tid = UI.t[state.id];
    const title = tid ? nameOfTitle(tid) : '';
    if (title) {
      const text = 'TITLE ' + title;
      const w = Math.ceil(textWidth(ctx, text) + 16);
      const h = 22;
      const cap = H > 0 ? Math.max(0, H - 22) : 0;
      const x = W < 520 ? Math.max(4, W - w - 12) : 12;
      const y = W < 520
        ? (H > 0 ? Math.min(44, cap) : 44)
        : (H > 0 ? Math.min(78, cap) : 78);
      drawStrip(ctx, text, x, y, w, h, COLORS.gold, COLORS.trim);
    }
    const now = Number.isFinite(state.now) ? state.now : 0;
    if (UI.flash && now - UI.flashAt < 2500) {
      const w = Math.ceil(textWidth(ctx, UI.flash) + 16);
      const h = 22;
      const x = Math.max(4, Math.round((W - w) / 2));
      const y = H > 0 ? Math.min(12, Math.max(0, H - 22)) : 12;
      drawStrip(ctx, UI.flash, x, y, w, h, COLORS.paper, null);
    }
  } finally {
    ctx.restore();
  }
}

function onKey(state) {
  if (!state || typeof state.send !== 'function' || !state.me || state.id == null) return false;
  if (state.me.dead) return false;
  const frag = state.f && typeof state.f === 'object' ? state.f['milestone-titles'] : null;
  if (!frag || typeof frag !== 'object') return false;

  const cycle = [''];
  for (let i = 0; i < TITLES.length; i++) {
    if (unlocked(state.id, i)) cycle.push(TITLES[i].id);
  }
  const current = UI.t[state.id] || '';
  const next = cycle[(cycle.indexOf(current) + 1) % cycle.length];
  const msg = next === ''
    ? { f: 'milestone-titles', op: 'unequip' }
    : { f: 'milestone-titles', op: 'title', id: next };
  try {
    state.send(msg);
  } catch {
    return false;
  }
  return true;
}

const keys = { F6: onKey };

function ensurePanel() {
  if (typeof document === 'undefined' || !document) return null;
  if (UI.el) return UI.el;
  if (typeof document.createElement !== 'function') return null;
  const el = document.createElement('div');
  if (!el) return null;
  el.id = 'feat-milestone-titles';
  if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
  if (el.style) {
    el.style.color = COLORS.ink;
    el.style.background = COLORS.paper;
    el.style.border = '2px solid ' + COLORS.trim;
    el.style.padding = '6px 8px';
    el.style.font = '12px sans-serif';
    el.style.borderRadius = '4px';
    el.style.maxWidth = '340px';
    el.style.whiteSpace = 'pre-line';
  }
  const host = (typeof document.getElementById === 'function' ? document.getElementById('hud') : null) || document.body;
  if (!host || typeof host.appendChild !== 'function') return null;
  host.appendChild(el);
  UI.el = el;
  UI.html = '';
  UI.lastKey = '';
  return el;
}

function panel(state) {
  const el = ensurePanel();
  if (!el) return;
  const st = state && typeof state === 'object' ? state : {};
  const now = Number.isFinite(st.now) ? st.now : 0;
  const lines = ['Milestone Titles — F6 cycle unlocked title'];

  if (!st.me) {
    lines.push('Milestone Titles: spectating');
  } else {
    const pid = st.id;
    const prog = UI.c[pid] || [];
    const eq = UI.t[pid] || '';
    const boardRow = UI.b.find(x => Array.isArray(x) && x[0] === pid) || [0, 0, 0];
    const renown = boardRow[1];
    const count = TITLES.filter((_, i) => unlocked(pid, i)).length;
    lines.push(`Equipped: ${nameOfTitle(eq) || 'none'} · Renown ${renown} · Unlocked ${count}/${TITLES.length}`);

    for (let i = 0; i < TITLES.length; i++) {
      const row = TITLES[i];
      const ok = unlocked(pid, i);
      const have = progressOf(Array.isArray(prog) ? prog[i] : 0, row);
      const desc = DESCS[row.id] || '';
      lines.push(`${eq === row.id ? '*' : ' '} ${row.n} [${ok ? 'UNLOCKED' : have + '/' + row.need}] +${row.renown} renown — ${desc}`);
    }

    lines.push('Renown board:');
    if (UI.b.length) {
      const top = UI.b.slice(0, 8);
      for (let i = 0; i < top.length; i++) {
        const entry = top[i];
        lines.push(`${i + 1}. ${nameOf(st, entry[0])} — ${entry[1]} renown, ${entry[2]} titles`);
      }
    } else {
      lines.push('No titles equipped yet.');
    }
  }

  if (UI.flash && now - UI.flashAt < 2500) lines.push(UI.flash);
  const text = lines.join('\n');
  if (text !== UI.html) {
    UI.html = text;
    UI.lastKey = text;
    el.textContent = text;
  }
}

export default { id: 'milestone-titles', on: true, onSnapshot, drawWorld, drawHud, keys, panel };
