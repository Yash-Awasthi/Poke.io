import { CLIMATES, CLIMATE_BY_ID, SEASON } from '/shared/climates.js';
import { COLORS } from '../tokens.js';

const ID = 'seasonal-bounty';
const TITLE = 'Seasonal Bounty';
const IDLE = 'Seasonal Bounty: accept the season target and hunt qualifying wild Pokemon in its climate.';
const NONE = 'No bounty data yet';
const ACCEPTED = 'Bounty accepted';
const DONE = 'Bounty complete';
const FLASH_DONE = 'BOUNTY COMPLETE';
const FLASH_ACCEPT = 'BOUNTY ACCEPTED';
const HINT = 'Catch or defeat 3 wild Pokemon in the target climate whose types match its native types.';
const NEED = 3;
const FLASH_MS = 1800;
const STRIP_Y = 246;
const STRIP_H = 30;
const MAX_TYPES = 6;
const CSS = '.sb-root{position:fixed;right:8px;bottom:340px;max-width:300px;pointer-events:auto;z-index:45;box-sizing:border-box;padding:var(--pk-sp-3) var(--pk-sp-4);background:var(--pk-surface);color:var(--pk-ink);border:var(--pk-bw-2) solid var(--pk-trim);border-radius:var(--pk-r-md);box-shadow:var(--pk-shadow-lip);font:inherit;font-size:12px;line-height:1.35}'
  + '.sb-head{display:flex;align-items:center;justify-content:space-between;gap:var(--pk-sp-2);font-weight:700;margin-bottom:var(--pk-sp-2)}'
  + '.sb-row{margin-top:var(--pk-sp-1)}.sb-pips{display:flex;gap:var(--pk-sp-2);margin:var(--pk-sp-2) 0}'
  + '.sb-pip{display:inline-block;width:10px;height:10px;border-radius:50%;border:var(--pk-bw-2) solid var(--pk-trim);background:var(--pk-paper)}'
  + '.sb-pip.on{background:var(--pk-gold)}.sb-pip.done{background:var(--pk-green)}.sb-hint{color:var(--pk-ink)}'
  + '.sb-actions{display:flex;gap:var(--pk-sp-2);margin-top:var(--pk-sp-3);flex-wrap:wrap}';

const UI = {
  has: false, seasonIdx: 0, seasonName: 'Winter',
  target: { idx: 0, n: CLIMATES[0] ? CLIMATES[0].n : '', types: CLIMATES[0] ? CLIMATES[0].types.slice() : [] },
  my: null, open: true, lastId: undefined, lastAccepted: false, lastDone: false, lastSeason: -1,
  flashKind: '', flashAt: -Infinity, lastState: null, lastSig: null,
  syncStateRef: null, syncSnapRef: null, syncIdRef: undefined, syncFRef: undefined,
};
let dom = null;

function clamp(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return n < lo ? lo : n > hi ? hi : n;
}
function sanitizeTypes(value, fallback) {
  const list = Array.isArray(value) ? value : [];
  const out = [];
  for (let i = 0; i < list.length && out.length < MAX_TYPES; i++) {
    if (typeof list[i] === 'string' && list[i].length > 0) out.push(list[i]);
  }
  if (out.length > 0) return out;
  const fb = Array.isArray(fallback) ? fallback : [];
  for (let i = 0; i < fb.length && out.length < MAX_TYPES; i++) {
    if (typeof fb[i] === 'string' && fb[i].length > 0) out.push(fb[i]);
  }
  return out;
}
function findRow(frag, id) {
  if (!frag || id == null || !Array.isArray(frag.r)) return null;
  for (let i = 0; i < frag.r.length; i++) {
    const row = frag.r[i];
    if (!Array.isArray(row) || row.length < 4) continue;
    if (typeof row[0] !== 'number' || typeof row[1] !== 'number') continue;
    if (typeof row[2] !== 'number' || typeof row[3] !== 'number') continue;
    if (!Number.isFinite(row[0]) || !Number.isFinite(row[1])) continue;
    if (!Number.isFinite(row[2]) || !Number.isFinite(row[3])) continue;
    if (row[0] === id) return row;
  }
  return null;
}

function applyFragment(state, fArg) {
  const source = state.f && typeof state.f === 'object' ? state.f : fArg;
  const fragRaw = source && typeof source === 'object' ? source[ID] : null;
  const frag = fragRaw && typeof fragRaw === 'object' ? fragRaw : null;
  const rawT = frag ? Number(frag.t) : NaN;
  const rawIdx = Number.isFinite(rawT) ? Math.trunc(rawT) : 0;
  const validTarget = frag && Number.isInteger(rawT) && rawIdx >= 0 && rawIdx < CLIMATES.length ? CLIMATES[rawIdx] : null;
  const targetRow = validTarget || CLIMATES[clamp(rawIdx, 0, CLIMATES.length - 1)] || CLIMATES[0];
  const rawS = frag ? Number(frag.s) : 0;
  const maxSeason = SEASON && Array.isArray(SEASON.names) ? SEASON.names.length - 1 : 3;
  const sIdx = Number.isFinite(rawS) ? clamp(Math.trunc(rawS), 0, maxSeason) : 0;
  const sn = SEASON && SEASON.names && SEASON.names[sIdx] ? SEASON.names[sIdx] : 'Winter';
  const seasonName = frag && typeof frag.sn === 'string' && frag.sn.length > 0 ? frag.sn : sn;
  const climateName = frag && typeof frag.n === 'string' && frag.n.length > 0 ? frag.n : targetRow.n;
  const types = sanitizeTypes(frag ? frag.ty : null, targetRow.types);
  const targetIdx = validTarget ? rawIdx : clamp(rawIdx, 0, CLIMATES.length - 1);

  UI.has = !!validTarget;
  UI.seasonIdx = sIdx;
  UI.seasonName = seasonName;
  UI.target = { idx: targetIdx, n: climateName, types };
  const row = findRow(frag, state.id);
  UI.my = row ? { accepted: row[1] === 1, done: row[2] === 1, have: clamp(row[3], 0, 99) } : null;
  const now = Number.isFinite(state.now) ? state.now : 0;

  if (state.id !== UI.lastId) {
    UI.lastId = state.id; UI.lastAccepted = false; UI.lastDone = false; UI.lastSeason = -1;
    UI.flashKind = ''; UI.flashAt = -Infinity;
  }
  const curAccepted = !!(UI.my && UI.my.accepted);
  const curDone = !!(UI.my && UI.my.done);
  if (UI.lastSeason !== -1 && UI.lastSeason !== UI.seasonIdx) {
    UI.lastAccepted = curAccepted; UI.lastDone = curDone;
    UI.flashKind = ''; UI.flashAt = -Infinity;
  } else {
    if (curDone && !UI.lastDone) { UI.flashKind = 'done'; UI.flashAt = now; }
    else if (curAccepted && !UI.lastAccepted) { UI.flashKind = 'accept'; UI.flashAt = now; }
    UI.lastAccepted = curAccepted; UI.lastDone = curDone;
  }
  UI.lastSeason = UI.seasonIdx;
  UI.syncStateRef = state; UI.syncSnapRef = state.snap; UI.syncIdRef = state.id; UI.syncFRef = state.f;
}

export function onSnapshot(state, f) {
  try {
    if (!state || typeof state !== 'object') return;
    applyFragment(state, f);
  } catch (e) {
    return;
  }
}

function maybeSync(state) {
  if (!state || typeof state !== 'object') return;
  if (state !== UI.syncStateRef || state.snap !== UI.syncSnapRef || state.id !== UI.syncIdRef || state.f !== UI.syncFRef) {
    applyFragment(state, state.f);
  }
}

function reducedMotion() {
  try {
    const ds = typeof document !== 'undefined' && document.documentElement ? document.documentElement.dataset : null;
    if (ds && ds.motion === 'reduce') return true;
    const mm = typeof globalThis !== 'undefined' ? globalThis.matchMedia : null;
    return typeof mm === 'function' && !!mm('(prefers-reduced-motion: reduce)').matches;
  } catch (e) { return false; }
}

function textWidth(ctx, text) {
  if (ctx && typeof ctx.measureText === 'function') {
    try {
      const m = ctx.measureText(text);
      if (m && Number.isFinite(m.width)) return m.width;
    } catch (e) { return text.length * 7; }
  }
  return text.length * 7;
}
function fitFont(ctx, text, maxW, start, min) {
  let size = start;
  const setSize = () => {
    try { ctx.font = 'bold ' + size + 'px system-ui, -apple-system, sans-serif'; } catch (e) { return; }
  };
  setSize();
  while (size > min && textWidth(ctx, text) > maxW) {
    size -= 1;
    setSize();
  }
  return size;
}
function drawText(ctx, text, x, y, maxW, size, color, align) {
  if (typeof ctx.fillText !== 'function') return;
  fitFont(ctx, text, Math.max(20, maxW), size, 9);
  ctx.fillStyle = color;
  ctx.textAlign = align || 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}
function drawBox(ctx, x, y, w, h, r, fill, stroke, lw) {
  let rounded = false;
  if (typeof ctx.beginPath === 'function' && typeof ctx.roundRect === 'function'
    && typeof ctx.fill === 'function' && typeof ctx.stroke === 'function') {
    try {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = lw;
      ctx.strokeStyle = stroke;
      ctx.stroke();
      rounded = true;
    } catch (e) {
      rounded = false;
    }
  }
  if (!rounded) {
    if (typeof ctx.fillRect === 'function') { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); }
    if (typeof ctx.strokeRect === 'function') {
      ctx.lineWidth = lw; ctx.strokeStyle = stroke; ctx.strokeRect(x, y, w, h);
    }
  }
}

function drawHudInner(ctx, state) {
  if (!ctx || !state) return;
  if (state.id == null || !state.me || !state.snap || !UI.has) return;
  const canvas = ctx.canvas;
  let W = Number(state.W), H = Number(state.H);
  if (!Number.isFinite(W) || W <= 0) {
    W = canvas && Number.isFinite(canvas.clientWidth) && canvas.clientWidth > 0 ? canvas.clientWidth
      : (canvas && Number.isFinite(canvas.width) ? canvas.width : 0);
  }
  if (!Number.isFinite(H) || H <= 0) {
    H = canvas && Number.isFinite(canvas.clientHeight) && canvas.clientHeight > 0 ? canvas.clientHeight
      : (canvas && Number.isFinite(canvas.height) ? canvas.height : 0);
  }
  if (W < 260 || H < 180) return;
  const w = Math.min(450, W - 28), h = STRIP_H, x = (W - w) / 2, y = STRIP_Y;
  const done = !!(UI.my && UI.my.done), accepted = !!(UI.my && UI.my.accepted);
  const have = UI.my ? clamp(UI.my.have, 0, 99) : 0;
  const typeText = UI.target.types.join('/');
  let line, textColor = COLORS.paper;
  if (done) {
    line = 'BOUNTY ' + UI.target.n + ' COMPLETE';
    textColor = COLORS.green;
  } else if (accepted) {
    line = 'BOUNTY ' + UI.seasonName + ' - ' + UI.target.n + ' [' + typeText + '] ' + have + '/' + NEED;
  } else {
    line = 'BOUNTY ' + UI.seasonName + ' - ' + UI.target.n + ' [' + typeText + '] - READY';
  }
  const saved = typeof ctx.save === 'function' && typeof ctx.restore === 'function';
  if (saved) ctx.save();
  try {
    drawBox(ctx, x, y, w, h, 6, COLORS.toastBg, COLORS.trim, 2);
    drawText(ctx, line, x + w / 2, y + 12, w - 20, 13, textColor, 'center');
    let frac = accepted ? clamp(have / NEED, 0, 1) : 0;
    if (done) frac = 1;
    if (typeof ctx.fillRect === 'function') {
      const bx = x + 10, bw = Math.max(0, w - 20), by = y + 21, bh = 4;
      ctx.fillStyle = COLORS.ink;
      ctx.fillRect(bx, by, bw, bh);
      if (frac > 0) {
        ctx.fillStyle = done ? COLORS.green : COLORS.gold;
        ctx.fillRect(bx, by, bw * frac, bh);
      }
    }
    const now = Number.isFinite(state.now) ? state.now : 0;
    const elapsed = now - UI.flashAt;
    if (UI.flashKind && Number.isFinite(UI.flashAt) && elapsed >= 0 && elapsed < FLASH_MS) {
      const alpha = reducedMotion() ? 1 : clamp(1 - elapsed / FLASH_MS, 0, 1);
      const flashText = UI.flashKind === 'done' ? FLASH_DONE : FLASH_ACCEPT;
      const flashColor = UI.flashKind === 'done' ? COLORS.green : COLORS.gold;
      ctx.globalAlpha = alpha;
      drawText(ctx, flashText, W / 2, y + h + 20, w - 20, 14, flashColor, 'center');
      ctx.globalAlpha = 1;
    }
  } finally {
    if (saved) ctx.restore();
  }
}

export function drawHud(ctx, state) {
  try {
    drawHudInner(ctx, state);
  } catch (e) {
    return;
  }
}

function mk(doc, tag, cls, text) {
  const el = doc.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}
function btn(doc, id, text) {
  const b = mk(doc, 'button', 'btn small', text);
  b.type = 'button';
  b.id = id;
  return b;
}

function ensureDom() {
  if (dom) return dom;
  if (typeof document === 'undefined') return null;
  const doc = document;
  if (typeof doc.createElement !== 'function') return null;
  const parent = (typeof doc.getElementById === 'function' ? doc.getElementById('hud') : null) || doc.body;
  if (!parent) return null;
  if (typeof doc.getElementById === 'function' && doc.getElementById('feat-seasonal-bounty')) return null;

  if (typeof doc.getElementById !== 'function' || !doc.getElementById('feat-seasonal-bounty-css')) {
    const style = mk(doc, 'style');
    style.id = 'feat-seasonal-bounty-css';
    style.textContent = CSS;
    const head = doc.head || doc.documentElement;
    if (head && typeof head.appendChild === 'function') head.appendChild(style);
  }
  const root = mk(doc, 'div', 'sb-root');
  root.id = 'feat-seasonal-bounty';
  if (typeof root.setAttribute === 'function') root.setAttribute('aria-live', 'polite');
  const head = mk(doc, 'div', 'sb-head');
  head.appendChild(mk(doc, 'span', 'sb-title', TITLE));
  const toggle = btn(doc, 'feat-bounty-toggle', 'Hide');
  head.appendChild(toggle);

  const body = mk(doc, 'div', 'sb-body');
  const season = mk(doc, 'div', 'sb-row'), target = mk(doc, 'div', 'sb-row'), status = mk(doc, 'div', 'sb-row');
  const pips = mk(doc, 'div', 'sb-pips');
  const pipEls = [];
  for (let i = 0; i < NEED; i++) { const pip = mk(doc, 'span', 'sb-pip'); pipEls.push(pip); pips.appendChild(pip); }
  const climate = mk(doc, 'div', 'sb-row'), idle = mk(doc, 'div', 'sb-row sb-hint');
  const rule = mk(doc, 'div', 'sb-row sb-hint'), empty = mk(doc, 'div', 'sb-row');
  const actions = mk(doc, 'div', 'sb-actions');
  const accept = btn(doc, 'feat-bounty-accept', 'Accept bounty');
  const inspect = btn(doc, 'feat-bounty-inspect', 'Inspect');
  actions.appendChild(accept); actions.appendChild(inspect);
  [season, target, status, pips, climate, idle, rule, empty, actions].forEach((el) => body.appendChild(el));
  root.appendChild(head); root.appendChild(body); parent.appendChild(root);

  if (typeof toggle.addEventListener === 'function') {
    toggle.addEventListener('click', () => {
      UI.open = !UI.open;
      UI.lastSig = null;
      updateDom(UI.lastState);
    });
  }
  const bindSend = (button, op) => {
    if (typeof button.addEventListener !== 'function') return;
    button.addEventListener('click', () => {
      if (button.disabled) return;
      const st = UI.lastState;
      if (st && typeof st.send === 'function') st.send({ f: ID, op });
    });
  };
  bindSend(accept, 'accept');
  bindSend(inspect, 'inspect');
  dom = { root, toggle, body, season, target, status, pips, pipEls, climate, idle, rule, empty, accept, inspect };
  return dom;
}

function updateDom(state) {
  if (!dom) return;
  const st = state && typeof state === 'object' ? state : null;
  const me = st && st.me ? st.me : null;
  const hasSend = !!(st && typeof st.send === 'function');
  const hasMe = !!me;
  const alive = hasMe && !me.dead;
  const hasId = !!(st && st.id != null);
  const br = hasMe && me.mode === 'br';
  const spec = hasMe && (me.mode === 'spec' || me.mode === 'spectate');
  const inspectEnabled = hasSend && hasMe && alive && hasId;
  const myAccepted = !!(UI.my && UI.my.accepted);
  const myDone = !!(UI.my && UI.my.done);
  const acceptDisabled = !UI.has || !hasSend || !hasMe || !alive || !hasId || br || myAccepted || myDone;
  const spectator = !inspectEnabled || br || spec;

  const cid = me && me.climate != null ? String(me.climate) : '';
  const cname = cid && CLIMATE_BY_ID[cid] && CLIMATE_BY_ID[cid].n ? CLIMATE_BY_ID[cid].n : (cid || 'unknown climate');
  const targetId = CLIMATES[UI.target.idx] ? CLIMATES[UI.target.idx].id : '';
  const climateText = 'You are in ' + cname + (cid && cid === targetId ? ' (target climate)' : '');
  const mySig = UI.my ? (UI.my.accepted ? '1' : '0') + (UI.my.done ? '1' : '0') + ':' + UI.my.have : 'none';
  const sig = [
    UI.has ? '1' : '0', UI.seasonName, UI.target.idx, UI.target.n, UI.target.types.join('/'),
    mySig, UI.open ? '1' : '0', acceptDisabled ? '1' : '0', inspectEnabled ? '1' : '0',
    climateText, spectator ? '1' : '0',
  ].join('|');
  if (sig === UI.lastSig) return;
  UI.lastSig = sig;

  dom.toggle.textContent = UI.open ? 'Hide' : 'Show';
  dom.body.hidden = !UI.open;
  if (UI.has) {
    dom.season.hidden = false; dom.target.hidden = false; dom.status.hidden = false;
    dom.pips.hidden = false; dom.climate.hidden = false; dom.rule.hidden = false;
    dom.empty.hidden = true; dom.empty.textContent = '';
    dom.season.textContent = 'Season: ' + UI.seasonName;
    dom.target.textContent = 'Target: ' + UI.target.n + ' [' + UI.target.types.join('/') + ']';
    let statusText = 'Not accepted';
    if (myDone) statusText = 'Bounty complete this season';
    else if (myAccepted) statusText = 'Active - ' + clamp(UI.my ? UI.my.have : 0, 0, 99) + '/' + NEED + ' qualifying Pokemon';
    dom.status.textContent = statusText;
    const filled = myDone ? NEED : (myAccepted ? Math.min(NEED, clamp(UI.my ? UI.my.have : 0, 0, 99)) : 0);
    for (let i = 0; i < dom.pipEls.length; i++) {
      dom.pipEls[i].className = 'sb-pip' + (i < filled ? (myDone ? ' done' : ' on') : '');
    }
    dom.climate.textContent = climateText;
    dom.idle.hidden = !spectator;
    dom.idle.textContent = spectator ? IDLE : '';
    dom.rule.textContent = HINT;
  } else {
    dom.season.hidden = true; dom.target.hidden = true; dom.status.hidden = true;
    dom.pips.hidden = true; dom.climate.hidden = true; dom.rule.hidden = true;
    dom.empty.hidden = false; dom.empty.textContent = NONE;
    dom.idle.hidden = false; dom.idle.textContent = IDLE;
  }
  dom.accept.textContent = myDone ? 'Completed this season' : (myAccepted ? 'Bounty active' : 'Accept bounty');
  dom.accept.disabled = acceptDisabled;
  dom.inspect.textContent = 'Inspect';
  dom.inspect.disabled = !inspectEnabled;
}

export function panel(state) {
  try {
    if (state && typeof state === 'object') {
      UI.lastState = state;
      maybeSync(state);
    }
    if (typeof document === 'undefined') return;
    if (!ensureDom()) return;
    updateDom(UI.lastState);
  } catch (e) {
    return;
  }
}
export default { id: ID, on: true, onSnapshot, drawHud, panel };
