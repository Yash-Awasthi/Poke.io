// Activity exchange client: town Medal Exchange stall marker, HUD strip,
// HTML panel and F3/F4 keys for the shared 'activity-exchange' feature.
import { COLORS } from '../tokens.js';

const ID = 'activity-exchange';
const FRAGMENT = 'activity-exchange';
const FLASH_MS = 2000;
const RING_R = 46;
const AWNING_W = 26;
const AWNING_H = 10;
const STRIP_H = 24;

const MEDAL_KINDS = Object.freeze(['race', 'circuit', 'fish', 'contest', 'bracket']);
const OFFER_LABELS = Object.freeze({
  race: 'Town Circuit Medal',
  circuit: 'Grand Circuit Medal',
  fish: 'Fishing Cup Medal',
  contest: 'Appeal Ribbon Medal',
  bracket: 'Bracket Crown Medal',
});

const UI = {
  t: -1,
  id: null,
  me: null,
  shelf: null,
  spent: [0, 0, 0, 0, 0],
  sel: 0,
  bought: '',
  boughtAt: -1e9,
  open: true,
  html: '',
  el: null,
  lastKey: '',
  lastState: null,
};

function asState(state) {
  return state && typeof state === 'object' ? state : {};
}

function snapT(state) {
  const t = state && state.snap ? state.snap.t : undefined;
  return typeof t === 'number' && Number.isFinite(t) ? t : null;
}

function resetUI(state) {
  const t = snapT(state);
  UI.t = t == null ? -1 : t;
  UI.id = state.id == null ? null : state.id;
  UI.me = null;
  UI.shelf = null;
  UI.spent = [0, 0, 0, 0, 0];
  UI.sel = 0;
  UI.bought = '';
  UI.boughtAt = -1e9;
  UI.open = true;
  UI.html = '';
  UI.lastKey = '';
}

function syncUI(state) {
  const st = asState(state);
  const t = snapT(st);
  const id = st.id == null ? null : st.id;
  if ((t != null && t < UI.t) || id !== UI.id) {
    resetUI(st);
  } else {
    if (t != null) UI.t = t;
    UI.id = id;
  }
  const sel = UI.sel | 0;
  UI.sel = sel < 0 ? 0 : sel > 2 ? 2 : sel;
  return st;
}

function finiteNow(state) {
  const now = state ? state.now : undefined;
  return typeof now === 'number' && Number.isFinite(now) ? now : 0;
}

function owned(kind) {
  const st = UI.lastState;
  const act = st && st.me && typeof st.me === 'object' ? st.me.act : null;
  const medals = act && typeof act === 'object' ? act.medals : null;
  const raw = medals && typeof medals === 'object' ? medals[kind] : 0;
  const v = Number(raw);
  return Math.max(0, Math.floor(Number.isFinite(v) ? v : 0));
}

function canBuy(kind, need, idx) {
  const spent = Array.isArray(UI.spent) ? UI.spent[idx] | 0 : 0;
  return owned(kind) - spent >= (need | 0);
}

function readShelfRow(row) {
  if (!Array.isArray(row) || row.length < 3) return null;
  const kind = row[0];
  const need = row[1];
  const reward = row[2];
  if (typeof kind !== 'string' || MEDAL_KINDS.indexOf(kind) < 0) return null;
  if (!Number.isInteger(need) || need < 1 || need > 2) return null;
  if (typeof reward !== 'string') return null;
  return [kind, need, reward.slice(0, 24)];
}

function readShelf(rows) {
  const out = [];
  if (!Array.isArray(rows)) return out;
  for (let i = 0; i < rows.length && out.length < 3; i++) {
    const row = readShelfRow(rows[i]);
    if (row) out.push(row);
  }
  return out;
}

function readSpent(arr) {
  const out = [0, 0, 0, 0, 0];
  if (!Array.isArray(arr)) return out;
  for (let i = 0; i < 5; i++) {
    const v = arr[i];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[i] = Math.floor(v);
  }
  return out;
}

function detectBought(prevMe, prevSpent, townId, shelfRows, spent, now) {
  if (!prevMe || !Array.isArray(prevMe[1]) || townId < 0 || prevMe[0] !== townId) return;
  const oldShelf = prevMe[1];
  const oldSpent = Array.isArray(prevSpent) ? prevSpent : [0, 0, 0, 0, 0];
  for (let i = 0; i < shelfRows.length && i < 3; i++) {
    const row = shelfRows[i];
    const old = oldShelf[i];
    if (!Array.isArray(old) || old.length < 3) continue;
    if (old[0] !== row[0] || old[1] !== row[1] || old[2] !== row[2]) continue;
    const idx = MEDAL_KINDS.indexOf(row[0]);
    if (idx < 0) continue;
    const before = oldSpent[idx] | 0;
    const after = spent[idx] | 0;
    if (after >= before + row[1]) {
      UI.bought = 'Bought ' + row[2];
      UI.boughtAt = Number.isFinite(now) ? now : 0;
    }
  }
}

function findLocalRow(state) {
  const p = state.snap ? state.snap.p : null;
  if (!p || typeof p !== 'object') return null;
  if (Array.isArray(p)) {
    for (let i = 0; i < p.length; i++) {
      const row = p[i];
      if (row && typeof row === 'object' && row.id === state.id) return row;
    }
    return null;
  }
  if (p.id === state.id) return p;
  const keys = Object.keys(p);
  for (let i = 0; i < keys.length; i++) {
    const row = p[keys[i]];
    if (row && typeof row === 'object' && row.id === state.id) return row;
  }
  return null;
}

export function onSnapshot(state, f) {
  const st = syncUI(state);
  UI.lastState = st;
  const bag = f && typeof f === 'object' ? f : (st.f && typeof st.f === 'object' ? st.f : null);
  const frag = bag ? bag[FRAGMENT] : null;
  const raw = frag && frag.o && typeof frag.o === 'object' && st.id != null ? frag.o[st.id] : null;
  if (!Array.isArray(raw)) {
    UI.me = null;
    UI.shelf = null;
    UI.spent = [0, 0, 0, 0, 0];
    UI.sel = Math.max(0, Math.min(2, UI.sel | 0));
    return;
  }
  const townId = typeof raw[0] === 'number' && Number.isFinite(raw[0]) ? raw[0] : -1;
  const shelfRows = readShelf(raw[1]);
  const spent = readSpent(raw[2]);
  const prevMe = UI.me;
  const prevSpent = UI.spent;
  detectBought(prevMe, prevSpent, townId, shelfRows, spent, finiteNow(st));
  UI.me = [townId, shelfRows, spent];
  UI.shelf = shelfRows;
  UI.spent = spent;
  UI.sel = Math.max(0, Math.min(2, UI.sel | 0));
}

export function drawWorld(ctx, cam, state) {
  const st = syncUI(state);
  if (!ctx || st.id == null || !st.snap || !st.snap.p || !UI.me || !(UI.me[0] >= 0)) return;
  const row = findLocalRow(st);
  if (!row) return;
  const x = Number(row.x);
  const y = Number(row.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  ctx.save();
  try {
    ctx.strokeStyle = COLORS.trim;
    ctx.lineWidth = 2;
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([6, 5]);
    ctx.beginPath();
    if (typeof ctx.arc === 'function') ctx.arc(x, y, RING_R, 0, Math.PI * 2);
    ctx.stroke();
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);

    const aw = AWNING_W;
    const ah = AWNING_H;
    const ax = x - aw / 2;
    const ay = y - RING_R - ah - 10;
    if (typeof ctx.fillRect === 'function') {
      ctx.fillStyle = COLORS.trim;
      ctx.fillRect(ax + 2, ay + ah, 2, 8);
      ctx.fillRect(ax + aw - 4, ay + ah, 2, 8);
      ctx.fillStyle = COLORS.gold;
      ctx.fillRect(ax, ay, aw, ah);
      ctx.fillStyle = COLORS.red;
      for (let sx = ax + 3; sx < ax + aw - 2; sx += 7) {
        ctx.fillRect(sx, ay, 3, ah);
      }
      ctx.fillStyle = COLORS.gold;
      ctx.fillRect(ax - 2, ay - 2, aw + 4, 2);
    }

    const ly = ay - 6;
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    if (typeof ctx.strokeText === 'function') {
      ctx.strokeStyle = COLORS.ink;
      ctx.strokeText('Medal Exchange', x, ly);
    }
    if (typeof ctx.fillText === 'function') {
      ctx.fillStyle = COLORS.paper;
      ctx.fillText('Medal Exchange', x, ly);
    }
  } finally {
    ctx.restore();
  }
}

export function drawHud(ctx, state) {
  const st = syncUI(state);
  if (!ctx || st.id == null || !st.me) return;
  const W = st.W || (ctx.canvas && ctx.canvas.width) || 0;
  const H = st.H || (ctx.canvas && ctx.canvas.height) || 0;
  if (!(W >= 240)) return;
  if (!UI.me || !(UI.me[0] >= 0)) return;
  const w = Math.min(300, W - 24);
  if (!(w > 0)) return;
  const x = W - w - 12;
  const y = 10;
  const h = STRIP_H;
  ctx.save();
  try {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = COLORS.trim;
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
    const label = `EXCHANGE F3 offer ${UI.sel + 1}/3 · F4 buy`;
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.paper;
    if (typeof ctx.fillText === 'function') ctx.fillText(label, x + 8, y + h / 2 - 1);
    const age = finiteNow(st) - UI.boughtAt;
    if (UI.bought && age >= 0 && age < FLASH_MS) {
      const k = Math.max(0, Math.min(1, 1 - age / FLASH_MS));
      const bw = (w - 4) * k;
      if (bw > 0) {
        ctx.fillStyle = COLORS.green;
        ctx.fillRect(x + 2, y + h - 4, bw, 2);
      }
    }
  } finally {
    ctx.restore();
  }
}

export const keys = {
  F3(state, ev) {
    const st = syncUI(state);
    if (!UI.me || !(UI.me[0] >= 0) || !st.me || st.me.dead) return false;
    UI.sel = (UI.sel + 1) % 3;
    return true;
  },
  F4(state, ev) {
    const st = syncUI(state);
    if (typeof st.send !== 'function' || !UI.me || !(UI.me[0] >= 0) || !st.me || st.me.dead) return false;
    st.send({ f: 'activity-exchange', op: 'buy', slot: UI.sel });
    return true;
  },
};

function ensurePanel() {
  if (typeof document === 'undefined' || !document) return null;
  if (UI.el) {
    if (!UI.el.parentNode) {
      const hud = typeof document.getElementById === 'function' ? document.getElementById('hud') : null;
      const parent = hud || document.body || null;
      if (parent && typeof parent.appendChild === 'function') parent.appendChild(UI.el);
    }
    return UI.el;
  }
  const hud = typeof document.getElementById === 'function' ? document.getElementById('hud') : null;
  const parent = hud || document.body || null;
  if (!parent || typeof document.createElement !== 'function' || typeof parent.appendChild !== 'function') return null;
  const el = document.createElement('div');
  if (!el) return null;
  el.id = 'feat-activity-exchange';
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
  parent.appendChild(el);
  UI.el = el;
  return el;
}

export function panel(state) {
  const st = syncUI(state);
  UI.lastState = st;
  const el = ensurePanel();
  if (!el) return;
  const lines = [];
  lines.push('Medal Exchange — F3 select, F4 buy');
  if (!st.me) {
    lines.push('Medal Exchange: spectating');
  } else if (!UI.me || !(UI.me[0] >= 0)) {
    lines.push('Stand in a town to see the stall shelf.');
  } else {
    const rows = Array.isArray(UI.me[1]) ? UI.me[1] : [];
    const spent = Array.isArray(UI.spent) ? UI.spent : [0, 0, 0, 0, 0];
    for (let i = 0; i < rows.length && i < 3; i++) {
      const row = rows[i];
      if (!Array.isArray(row) || row.length < 3) continue;
      const kind = row[0];
      const need = row[1];
      const reward = row[2];
      const idx = MEDAL_KINDS.indexOf(kind);
      const used = idx >= 0 ? spent[idx] | 0 : 0;
      const have = Math.max(0, owned(kind) - used);
      const can = canBuy(kind, need, idx);
      const marker = i === UI.sel ? '>' : ' ';
      lines.push(`${marker} ${OFFER_LABELS[kind] || kind} x${need} -> ${reward} — ${have}/${need}${can ? ' READY' : ' need more'}`);
    }
    lines.push(`Owned: race ${owned('race')} · circuit ${owned('circuit')} · fish ${owned('fish')} · contest ${owned('contest')} · bracket ${owned('bracket')}`);
    lines.push(`Spent: race ${spent[0]} · circuit ${spent[1]} · fish ${spent[2]} · contest ${spent[3]} · bracket ${spent[4]}`);
  }
  const age = finiteNow(st) - UI.boughtAt;
  if (UI.bought && age >= 0 && age < FLASH_MS) {
    lines.push(`Last: ${UI.bought}`);
  }
  const text = lines.join('\n');
  if (text !== UI.html) {
    UI.html = text;
    UI.lastKey = text;
    el.textContent = text;
  }
}

export default { id: ID, on: true, onSnapshot, drawWorld, drawHud, keys, panel };
