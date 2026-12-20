export const ID = 'discovery-keep';
export const STORE_KEY = 'pk_discovery_keep_v1';
export const CSS_ID = 'feat-discovery-keep-css';
export const ROOT_ID = 'feat-discovery-keep';
export const MAX_WORLDS = 4;
export const MAX_DISC = 50;
export const MAX_RELIC = 25;
export const MAX_MYST = 25;
export const MYST_MAX = 3;
export const MAX_NAME = 40;
export const FLASH_MS = 1800;
export const NOTE = 'Reconnect to the same world and name to restore discovered sites and relics without re-paying rewards.';
export const IDLE_TEXT = 'Discovery Keep: no world data yet';

export const UI = {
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

export const ST = {
  lastState: null,
  lastCur: null,
  prevApplied: false,
  forgotSig: '',
};

export const getLastState = () => ST.lastState;
export const setLastState = v => {
  ST.lastState = v;
};
export const getPrevApplied = () => ST.prevApplied;
export const setPrevApplied = v => {
  ST.prevApplied = v;
};
export const setLastCur = v => {
  ST.lastCur = v;
};
export const setForgotSig = v => {
  ST.forgotSig = v;
};

export const CSS = [
  `#${ROOT_ID}{position:fixed;left:8px;bottom:96px;max-width:280px;pointer-events:auto;z-index:45;box-sizing:border-box;padding:var(--pk-sp-3);background:var(--pk-surface);color:var(--pk-ink);border:var(--pk-bw-2) solid var(--pk-trim);border-radius:var(--pk-r-md);box-shadow:var(--pk-shadow-lip);font-size:12px;line-height:1.4}`,
  `#${ROOT_ID} .dk-head{display:flex;align-items:center;justify-content:space-between;gap:var(--pk-sp-2);margin-bottom:var(--pk-sp-2)}`,
  `#${ROOT_ID} .dk-title{font-weight:700}`,
  `#${ROOT_ID} .dk-line{margin:0 0 var(--pk-sp-1)}`,
  `#${ROOT_ID} .dk-status{font-weight:700}`,
  `#${ROOT_ID} .dk-note{margin-top:var(--pk-sp-2);opacity:.85}`,
  `#${ROOT_ID} .dk-actions{margin-top:var(--pk-sp-2)}`,
].join('');

export function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

export function hasOwn(obj, key) {
  return !!obj && Object.prototype.hasOwnProperty.call(obj, key);
}

export function isInt(v) {
  return typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v) && v >= 0;
}

export function emptyEntry() {
  return { d: [], r: [], m: [] };
}

export function emptyStore() {
  return { v: 1, order: [], e: {} };
}

export function cleanArr(list, max, valMax) {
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

export function unionArr(a, b, max) {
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

export function sanitizeEntry(raw) {
  if (!isObj(raw)) return emptyEntry();
  return {
    d: cleanArr(raw.d, MAX_DISC, 0),
    r: cleanArr(raw.r, MAX_RELIC, 0),
    m: cleanArr(raw.m, MAX_MYST, MYST_MAX),
  };
}

export function hasPayload(entry) {
  if (!entry) return false;
  if (entry.d.length || entry.r.length) return true;
  for (const v of entry.m) if (v > 0) return true;
  return false;
}

export function entryChanged(saved, current) {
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

export function mergeEntry(saved, current) {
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

export function arrEq(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export function entrySig(entry) {
  return entry.d.join(',') + '|' + entry.r.join(',') + '|' + entry.m.join(',');
}

export function sigOf(key, entry, order) {
  return key + '|' + entrySig(entry) + '|' + order.join(';');
}
