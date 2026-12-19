import { COLORS } from '../tokens.js';

const ID = 'discovery-keep';
const STORE_KEY = 'pk_discovery_keep_v1';
const CSS_ID = 'feat-discovery-keep-css';
const ROOT_ID = 'feat-discovery-keep';
const MAX_WORLDS = 4;
const MAX_DISC = 50;
const MAX_RELIC = 25;
const MAX_MYST = 25;
const MYST_MAX = 3;
const MAX_NAME = 40;
const FLASH_MS = 1800;
const NOTE = 'Reconnect to the same world and name to restore discovered sites and relics without re-paying rewards.';
const IDLE_TEXT = 'Discovery Keep: no world data yet';

const UI = {
  seed: 0,
  name: '',
  key: '',
  sentFor: null,
  sentKey: '',
  myId: null,
  lastSig: '',
  restoredFlashAt: -1e9,
  applied: false,
  counts: [0, 0, 0],
  entries: {},
  order: [],
  open: true,
  els: null,
  domSig: '',
};

let lastState = null;
let lastCur = null;
let prevApplied = false;
let forgotSig = '';

const CSS = [
  `#${ROOT_ID}{position:fixed;left:8px;bottom:96px;max-width:280px;pointer-events:auto;z-index:45;box-sizing:border-box;padding:var(--pk-sp-3);background:var(--pk-surface);color:var(--pk-ink);border:var(--pk-bw-2) solid var(--pk-trim);border-radius:var(--pk-r-md);box-shadow:var(--pk-shadow-lip);font-size:12px;line-height:1.4}`,
  `#${ROOT_ID} .dk-head{display:flex;align-items:center;justify-content:space-between;gap:var(--pk-sp-2);margin-bottom:var(--pk-sp-2)}`,
  `#${ROOT_ID} .dk-title{font-weight:700}`,
  `#${ROOT_ID} .dk-line{margin:0 0 var(--pk-sp-1)}`,
  `#${ROOT_ID} .dk-status{font-weight:700}`,
  `#${ROOT_ID} .dk-note{margin-top:var(--pk-sp-2);opacity:.85}`,
  `#${ROOT_ID} .dk-actions{margin-top:var(--pk-sp-2)}`,
].join('');

function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function hasOwn(obj, key) {
  return !!obj && Object.prototype.hasOwnProperty.call(obj, key);
}

function isInt(v) {
  return typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v) && v >= 0;
}

function emptyEntry() {
  return { d: [], r: [], m: [] };
}

function emptyStore() {
  return { v: 1, order: [], e: {} };
}

function cleanArr(list, max, valMax) {
  const out = [];
  if (!Array.isArray(list)) return out;
  const seen = valMax > 0 ? null : new Set();
  for (let i = 0; i < list.length && out.length < max; i++) {
    let v = list[i];
    if (!isInt(v)) continue;
    if (valMax > 0) {
      if (v > valMax) v = valMax;
    } else {
      if (seen.has(v)) continue;
      seen.add(v);
    }
    out.push(v);
  }
  return out;
}

function unionArr(a, b, max) {
  const out = [];
  const seen = new Set();
  for (const list of [a, b]) {
    if (!Array.isArray(list)) continue;
    for (const v of list) {
      if (out.length >= max) return out;
      if (!isInt(v) || seen.has(v)) continue;
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

function sanitizeEntry(raw) {
  if (!isObj(raw)) return emptyEntry();
  return {
    d: cleanArr(raw.d, MAX_DISC, 0),
    r: cleanArr(raw.r, MAX_RELIC, 0),
    m: cleanArr(raw.m, MAX_MYST, MYST_MAX),
  };
}

function hasPayload(entry) {
  if (!entry) return false;
  if (entry.d.length || entry.r.length) return true;
  for (const v of entry.m) if (v > 0) return true;
  return false;
}

function entryChanged(saved, current) {
  if (!saved) return false;
  const s = sanitizeEntry(saved);
  const c = sanitizeEntry(current);
  const curD = new Set(c.d);
  for (const v of s.d) if (!curD.has(v)) return true;
  const curR = new Set(c.r);
  for (const v of s.r) if (!curR.has(v)) return true;
  for (let i = 0; i < s.m.length; i++) {
    if ((s.m[i] || 0) > (c.m[i] || 0)) return true;
  }
  return false;
}

function mergeEntry(saved, current) {
  const s = sanitizeEntry(saved);
  const c = sanitizeEntry(current);
  const len = Math.max(s.m.length, c.m.length);
  const m = [];
  for (let i = 0; i < len && m.length < MAX_MYST; i++) {
    m.push(Math.min(MYST_MAX, Math.max(s.m[i] || 0, c.m[i] || 0)));
  }
  while (m.length && m[m.length - 1] === 0) m.pop();
  return {
    d: unionArr(s.d, c.d, MAX_DISC),
    r: unionArr(s.r, c.r, MAX_RELIC),
    m,
  };
}

function arrEq(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function entrySig(entry) {
  return entry.d.join(',') + '|' + entry.r.join(',') + '|' + entry.m.join(',');
}

function sigOf(key, entry, order) {
  return key + '|' + entrySig(entry) + '|' + order.join(';');
}

function readStore() {
  const out = emptyStore();
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return out;
    const raw = localStorage.getItem(STORE_KEY);
    if (typeof raw !== 'string' || !raw) return out;
    const data = JSON.parse(raw);
    if (!isObj(data) || data.v !== 1) return out;
    const srcE = isObj(data.e) ? data.e : {};
    const srcO = Array.isArray(data.order) ? data.order : [];
    for (const k of srcO) {
      if (out.order.length >= MAX_WORLDS) break;
      if (typeof k !== 'string' || !k || out.order.indexOf(k) >= 0) continue;
      if (!hasOwn(srcE, k)) continue;
      out.order.push(k);
      out.e[k] = sanitizeEntry(srcE[k]);
    }
    for (const k of Object.keys(srcE)) {
      if (out.order.length >= MAX_WORLDS) break;
      if (!k || out.order.indexOf(k) >= 0) continue;
      out.order.push(k);
      out.e[k] = sanitizeEntry(srcE[k]);
    }
  } catch {
    return emptyStore();
  }
  return out;
}

function writeStore(store) {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return false;
    localStorage.setItem(STORE_KEY, JSON.stringify({ v: 1, order: store.order, e: store.e }));
    return true;
  } catch {
    return false;
  }
}

function keyFor(seed, name) {
  return `${seed >>> 0}|${String(name || '').slice(0, MAX_NAME)}`;
}

function touchOrder(order, key) {
  const out = [];
  for (const k of order) if (k !== key) out.push(k);
  out.push(key);
  return out;
}

function normalizeStore(disk, key) {
  const src = disk.e;
  const seen = new Set();
  const order = [];
  const add = (k) => {
    if (typeof k !== 'string' || !k || seen.has(k) || !hasOwn(src, k)) return;
    seen.add(k);
    order.push(k);
  };
  for (const k of disk.order) add(k);
  while (order.length > MAX_WORLDS) order.shift();
  if (key && hasOwn(src, key)) {
    const i = order.indexOf(key);
    if (i >= 0) order.splice(i, 1);
    order.push(key);
    while (order.length > MAX_WORLDS) order.shift();
  }
  const e = {};
  for (const k of order) e[k] = sanitizeEntry(src[k]);
  disk.order = order;
  disk.e = e;
  return disk;
}

function reloadStore(key) {
  const disk = readStore();
  for (const k of UI.order) {
    if (!hasOwn(UI.entries, k)) continue;
    if (hasOwn(disk.e, k)) disk.e[k] = mergeEntry(disk.e[k], UI.entries[k]);
    else {
      disk.e[k] = UI.entries[k];
      disk.order.push(k);
    }
  }
  normalizeStore(disk, key);
  UI.entries = disk.e;
  UI.order = disk.order;
}

function curFor(state) {
  const me = state && state.me;
  if (!me) return emptyEntry();
  return {
    d: cleanArr(me.disc, MAX_DISC, 0),
    r: cleanArr(me.relics, MAX_RELIC, 0),
    m: cleanArr(me.myst, MAX_MYST, MYST_MAX),
  };
}

function readFrag(state, f) {
  const src = isObj(f) ? f : isObj(state && state.f) ? state.f : null;
  if (!src) return null;
  const frag = src[ID];
  return isObj(frag) ? frag : null;
}

function countOf(v) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

function nameFor(snap, id) {
  if (id == null) return '';
  if (snap && Array.isArray(snap.p)) {
    for (const row of snap.p) {
      if (row && row.id === id && typeof row.n === 'string' && row.n) {
        return row.n.slice(0, MAX_NAME);
      }
    }
  }
  return ('Trainer' + id).slice(0, MAX_NAME);
}

function writeEntry(key, entry) {
  const clean = sanitizeEntry(entry);
  const existed = hasOwn(UI.entries, key);
  const prev = existed ? UI.entries[key] : null;
  const same = existed && arrEq(prev.d, clean.d) && arrEq(prev.r, clean.r) && arrEq(prev.m, clean.m);
  const isLast = UI.order.length > 0 && UI.order[UI.order.length - 1] === key;
  if (same && isLast) return false;
  UI.entries[key] = clean;
  UI.order = touchOrder(UI.order, key);
  while (UI.order.length > MAX_WORLDS) {
    const old = UI.order.shift();
    if (old !== key) delete UI.entries[old];
  }
  for (const k of Object.keys(UI.entries)) {
    if (UI.order.indexOf(k) < 0) delete UI.entries[k];
  }
  UI.lastSig = sigOf(key, clean, UI.order);
  writeStore({ v: 1, order: UI.order.slice(), e: UI.entries });
  return true;
}

function saveOngoing(key, cur) {
  const base = hasOwn(UI.entries, key) ? UI.entries[key] : null;
  const curSig = key + '#' + entrySig(cur);
  if (forgotSig) {
    if (forgotSig === curSig && !base) return;
    forgotSig = '';
  }
  const merged = mergeEntry(base || emptyEntry(), cur);
  if (!base && !hasPayload(merged)) {
    UI.lastSig = sigOf(key, merged, UI.order);
    return;
  }
  writeEntry(key, merged);
}

export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  lastState = state;
  try {
    const frag = readFrag(state, f);
    const seed = frag && Number.isInteger(frag.sd) ? frag.sd >>> 0 : 0;
    const id = state.id;
    const snap = state.snap;
    const me = state.me;
    const now = typeof state.now === 'number' && Number.isFinite(state.now) ? state.now : 0;
    const name = nameFor(snap, id);

    let applied = false;
    const counts = [0, 0, 0];
    if (frag && Array.isArray(frag.r) && id != null) {
      for (const row of frag.r) {
        if (Array.isArray(row) && row[0] === id) {
          applied = row[1] === 1;
          counts[0] = countOf(row[2]);
          counts[1] = countOf(row[3]);
          counts[2] = countOf(row[4]);
          break;
        }
      }
    }
    UI.seed = seed;
    UI.name = name;
    UI.myId = id == null ? null : id;
    UI.applied = applied;
    UI.counts = counts;
    if (UI.applied && !prevApplied) UI.restoredFlashAt = now;
    prevApplied = UI.applied;

    if (id == null || !me || !snap || me.spec) {
      UI.key = '';
      UI.sentFor = null;
      UI.sentKey = '';
      return;
    }

    const key = keyFor(seed, name);
    if (UI.key !== key) {
      UI.key = key;
      UI.lastSig = '';
      reloadStore(key);
    }

    const cur = curFor(state);
    lastCur = cur;

    const savedRaw = hasOwn(UI.entries, key) ? UI.entries[key] : null;
    const saved = savedRaw ? sanitizeEntry(savedRaw) : emptyEntry();

    if (id !== UI.sentFor) {
      UI.sentFor = id;
      UI.sentKey = key;
      const canSend = typeof state.send === 'function' && me.mode !== 'br' && !me.dead;
      if (savedRaw && hasPayload(saved) && entryChanged(saved, cur) && canSend) {
        try {
          state.send({
            f: ID,
            op: 'restore',
            disc: saved.d.slice(),
            relics: saved.r.slice(),
            myst: saved.m.slice(),
          });
        } catch {}
      } else {
        writeEntry(key, mergeEntry(saved, cur));
      }
    }

    saveOngoing(key, cur);
  } catch {}
}

function measureWidth(ctx, text) {
  try {
    if (typeof ctx.measureText === 'function') {
      const m = ctx.measureText(text);
      if (m && typeof m.width === 'number' && Number.isFinite(m.width)) return m.width;
    }
  } catch {}
  return String(text).length * 6;
}

function reducedMotion() {
  try {
    const doc = typeof document !== 'undefined' ? document : null;
    const ds = doc ? (doc.documentElement && doc.documentElement.dataset) || (doc.body && doc.body.dataset) : null;
    if (ds) {
      if (ds.motion === 'reduce' || ds.pkmotion === 'reduce' || ds.reducedMotion === '1' || ds.reducedMotion === 'true' || ds.reduceMotion === '1') return true;
    }
    if (typeof globalThis !== 'undefined' && typeof globalThis.matchMedia === 'function') {
      return !!globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
  } catch {}
  return false;
}

export function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me || !state.snap || !UI.key) return;
  try {
    const W = typeof state.W === 'number' && Number.isFinite(state.W)
      ? state.W
      : ctx.canvas && Number.isFinite(ctx.canvas.width) ? ctx.canvas.width : 0;
    const H = typeof state.H === 'number' && Number.isFinite(state.H)
      ? state.H
      : ctx.canvas && Number.isFinite(ctx.canvas.height) ? ctx.canvas.height : 0;
    if (!(W >= 260) || !(H >= 160)) return;

    const entry = hasOwn(UI.entries, UI.key) ? sanitizeEntry(UI.entries[UI.key]) : curFor(state);
    const x = 10;
    const y = H - 132;
    const w = 190;
    const h = 24;
    const now = typeof state.now === 'number' && Number.isFinite(state.now) ? state.now : 0;
    const age = now - UI.restoredFlashAt;
    const flash = age >= 0 && age < FLASH_MS;
    const C = COLORS || {};
    const kept = `KEPT ${entry.d.length}s ${entry.r.length}r ${entry.m.length}m`;

    ctx.save();
    try {
      ctx.fillStyle = C.toastBg || 'rgba(43, 35, 56, 0.94)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = C.trim || '#b5810c';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      ctx.font = 'bold 10px system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillStyle = C.paper || '#fffdf6';
      ctx.fillText(kept, x + 8, y + h / 2 + 0.5);
      if (flash) {
        const reduced = reducedMotion();
        ctx.globalAlpha = reduced ? 1 : Math.max(0, 1 - age / FLASH_MS);
        ctx.fillStyle = C.green || '#4fc46a';
        const label = 'KEEP RESTORED';
        const kw = measureWidth(ctx, kept);
        const fw = measureWidth(ctx, label);
        if (kw + 12 + fw <= w - 16) {
          ctx.textAlign = 'right';
          ctx.fillText(label, x + w - 8, y + h / 2 + 0.5);
        } else {
          ctx.textAlign = 'left';
          ctx.fillText(label, x + 8, y - 6);
        }
      }
    } catch {} finally {
      try {
        ctx.restore();
      } catch {}
    }
  } catch {}
}

function append(parent, child) {
  try {
    parent.appendChild(child);
  } catch {}
}

function ensureDom() {
  if (UI.els) return true;
  try {
    if (typeof document === 'undefined' || !document) return false;
    const parent = (typeof document.getElementById === 'function' && document.getElementById('hud')) || document.body;
    if (!parent) return false;
    if (!document.getElementById || !document.getElementById(CSS_ID)) {
      const style = document.createElement('style');
      style.id = CSS_ID;
      style.textContent = CSS;
      append(document.head || document.documentElement, style);
    }
    const root = document.createElement('div');
    root.id = ROOT_ID;
    root.setAttribute('aria-live', 'polite');

    const head = document.createElement('div');
    head.className = 'dk-head';
    const title = document.createElement('strong');
    title.className = 'dk-title';
    title.textContent = 'Discovery Keep';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'btn small';
    toggle.setAttribute('aria-expanded', 'true');
    toggle.textContent = UI.open ? 'Hide' : 'Show';
    append(head, title);
    append(head, toggle);

    const body = document.createElement('div');
    body.className = 'dk-body';
    const line = (cls) => {
      const el = document.createElement('div');
      el.className = cls;
      return el;
    };
    const idle = line('dk-line dk-idle');
    idle.textContent = IDLE_TEXT;
    const seedLine = line('dk-line dk-seed');
    const savedLine = line('dk-line dk-saved');
    const liveLine = line('dk-line dk-live');
    const statusLine = line('dk-line dk-status');
    const noteLine = line('dk-line dk-note');
    noteLine.textContent = NOTE;
    const actions = document.createElement('div');
    actions.className = 'dk-actions';
    const forget = document.createElement('button');
    forget.type = 'button';
    forget.id = 'feat-keep-forget';
    forget.className = 'btn small';
    forget.textContent = 'Forget saved ledger';
    forget.disabled = true;
    append(actions, forget);
    for (const el of [idle, seedLine, savedLine, liveLine, statusLine, noteLine, actions]) append(body, el);

    append(root, head);
    append(root, body);
    append(parent, root);

    const els = { root, toggle, body, idle, seed: seedLine, saved: savedLine, live: liveLine, status: statusLine, note: noteLine, forget };
    UI.els = els;

    toggle.addEventListener('click', () => {
      try {
        UI.open = !UI.open;
        UI.domSig = '';
        renderPanel(lastState);
      } catch {}
    });

    forget.addEventListener('click', () => {
      try {
        const key = UI.key;
        if (!key) return;
        if (hasOwn(UI.entries, key)) delete UI.entries[key];
        const idx = UI.order.indexOf(key);
        if (idx >= 0) UI.order.splice(idx, 1);
        writeStore({ v: 1, order: UI.order.slice(), e: UI.entries });
        UI.lastSig = '';
        UI.domSig = '';
        forgotSig = key + '#' + entrySig(curFor(lastState));
        renderPanel(lastState);
      } catch {}
    });

    return true;
  } catch {
    UI.els = null;
    return false;
  }
}

function renderPanel(state) {
  const els = UI.els;
  if (!els) return;
  const st = state || lastState || null;
  const key = UI.key;
  const hasKey = !!key;
  const hasEntry = hasKey && hasOwn(UI.entries, key);
  const saved = hasEntry ? sanitizeEntry(UI.entries[key]) : emptyEntry();
  const cur = curFor(st);
  const alive = !!(st && st.me && !st.me.dead);
  const canForget = hasEntry && alive;
  const status = UI.applied
    ? 'Restored this session'
    : hasEntry
      ? 'Auto-restoring on reconnect'
      : 'Saved locally (localStorage)';
  const seedText = `Seed ${UI.seed} - ${UI.name || '-'}`;
  const savedText = `Saved: ${saved.d.length} sites, ${saved.r.length} relics, ${saved.m.length} mystery steps`;
  const liveText = `Live: ${cur.d.length} sites, ${cur.r.length} relics, ${cur.m.length} mystery steps`;
  const sig = [UI.open ? 1 : 0, key, seedText, savedText, liveText, status, canForget ? 1 : 0].join('|');
  if (sig === UI.domSig) return;
  UI.domSig = sig;

  els.body.style.display = UI.open ? '' : 'none';
  els.toggle.textContent = UI.open ? 'Hide' : 'Show';
  els.toggle.setAttribute('aria-expanded', UI.open ? 'true' : 'false');

  const infoDisplay = hasKey ? '' : 'none';
  els.idle.style.display = hasKey ? 'none' : '';
  els.seed.style.display = infoDisplay;
  els.saved.style.display = infoDisplay;
  els.live.style.display = infoDisplay;
  els.status.style.display = infoDisplay;
  els.note.style.display = infoDisplay;
  els.seed.textContent = seedText;
  els.saved.textContent = savedText;
  els.live.textContent = liveText;
  els.status.textContent = status;
  els.note.textContent = NOTE;
  if (els.forget.disabled !== !canForget) els.forget.disabled = !canForget;
}

export function panel(state) {
  if (state) lastState = state;
  try {
    if (!ensureDom()) return;
    renderPanel(lastState);
  } catch {}
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
