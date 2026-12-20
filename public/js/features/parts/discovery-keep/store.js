import {
  ID,
  STORE_KEY,
  MAX_WORLDS,
  MAX_DISC,
  MAX_RELIC,
  MAX_MYST,
  MYST_MAX,
  MAX_NAME,
  UI,
  ST,
  isObj,
  hasOwn,
  emptyEntry,
  emptyStore,
  cleanArr,
  sanitizeEntry,
  hasPayload,
  mergeEntry,
  arrEq,
  entrySig,
  sigOf,
} from './model.js';

export function readStore() {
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

export function writeStore(store) {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return false;
    localStorage.setItem(STORE_KEY, JSON.stringify({ v: 1, order: store.order, e: store.e }));
    return true;
  } catch {
    return false;
  }
}

export function keyFor(seed, name) {
  return `${seed >>> 0}|${String(name || '').slice(0, MAX_NAME)}`;
}

export function touchOrder(order, key) {
  const out = [];
  for (const k of order) if (k !== key) out.push(k);
  out.push(key);
  return out;
}

export function normalizeStore(disk, key) {
  const src = disk.e;
  const seen = new Set();
  const order = [];
  const add = k => {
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

export function reloadStore(key) {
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

export function curFor(state) {
  const me = state && state.me;
  if (!me) return emptyEntry();
  return {
    d: cleanArr(me.disc, MAX_DISC, 0),
    r: cleanArr(me.relics, MAX_RELIC, 0),
    m: cleanArr(me.myst, MAX_MYST, MYST_MAX),
  };
}

export function readFrag(state, f) {
  const src = isObj(f) ? f : isObj(state && state.f) ? state.f : null;
  if (!src) return null;
  const frag = src[ID];
  return isObj(frag) ? frag : null;
}

export function countOf(v) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

export function nameFor(snap, id) {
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

export function writeEntry(key, entry) {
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

export function saveOngoing(key, cur) {
  const base = hasOwn(UI.entries, key) ? UI.entries[key] : null;
  const curSig = key + '#' + entrySig(cur);
  if (ST.forgotSig) {
    if (ST.forgotSig === curSig && !base) return;
    ST.forgotSig = '';
  }
  const merged = mergeEntry(base || emptyEntry(), cur);
  if (!base && !hasPayload(merged)) {
    UI.lastSig = sigOf(key, merged, UI.order);
    return;
  }
  writeEntry(key, merged);
}
