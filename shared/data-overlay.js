// Additive data overlays over loaded game data.
// Pure module: no DOM/Node APIs, no Date/randomness; the input base is never mutated.
// Per-id patch semantics: undefined/absent inherits, null deletes, plain objects merge fields,
// `{ inherit: true, ...fields }` also merges nested object fields that carry `inherit: true`,
// arrays/primitives replace.

export const OVERLAY_VERSION = 1;

const TABLES = ['pokemon', 'species', 'moves', 'types', 'growth', 'abilities'];
const TABLE_SET = new Set(TABLES);
const MAX_PROBLEMS = 64;
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK64 = 0xffffffffffffffffn;

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

function isPlainObject(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false;
  const proto = Object.getPrototypeOf(x);
  return proto === Object.prototype || proto === null;
}

function isValidId(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= 128 && id !== '$patch' && !DANGEROUS_KEYS.has(id) && !/[\s\u0000-\u001f]/.test(id);
}

function hasBadValue(v, depth = 0) {
  const t = typeof v;
  if (t === 'function' || t === 'symbol' || t === 'bigint') return true;
  if (depth >= 12 || !v || t !== 'object') return false;
  if (Array.isArray(v)) return v.some(x => hasBadValue(x, depth + 1));
  return Object.keys(v).some(k => hasBadValue(v[k], depth + 1));
}

function deepClone(value) {
  if (Array.isArray(value)) return value.map(x => deepClone(x));
  if (!isPlainObject(value)) return value;
  const out = {};
  for (const k of Object.keys(value)) {
    if (DANGEROUS_KEYS.has(k)) continue;
    out[k] = deepClone(value[k]);
  }
  return out;
}

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const k of Object.keys(value)) deepFreeze(value[k]);
  return Object.freeze(value);
}

function report(problems, code, path, message) {
  if (problems.length >= MAX_PROBLEMS) return;
  problems.push({ code, path, message });
}

function mergeNested(parent, patch) {
  const out = isPlainObject(parent) ? deepClone(parent) : {};
  for (const k of Object.keys(patch)) {
    if (k === 'inherit' || DANGEROUS_KEYS.has(k)) continue;
    const v = patch[k];
    if (v === undefined) continue;
    if (v === null) delete out[k];
    else out[k] = deepClone(v);
  }
  return out;
}

function mergeRecord(parent, patch, exists) {
  if (!isPlainObject(patch)) return { record: deepClone(patch), op: exists ? 'replace' : 'add' };
  const parentObj = isPlainObject(parent) ? parent : undefined;
  const rec = parentObj ? deepClone(parentObj) : {};
  let any = false;
  for (const k of Object.keys(patch)) {
    if (k === 'inherit' || DANGEROUS_KEYS.has(k)) continue;
    const v = patch[k];
    if (v === undefined) continue;
    any = true;
    if (v === null) {
      delete rec[k];
      continue;
    }
    if (isPlainObject(v) && v.inherit === true) rec[k] = mergeNested(rec[k], v);
    else rec[k] = deepClone(v);
  }
  if (parentObj) return any ? { record: rec, op: 'merge' } : { noop: true };
  return { record: rec, op: exists ? 'replace' : 'add' };
}

function parseSections(overlay, problems, label) {
  const sections = { maps: [], remove: null, init: undefined };
  if (!isPlainObject(overlay)) {
    report(problems, 'OVERLAY_BAD_SHAPE', label, 'overlay must be a plain object');
    return sections;
  }
  const keys = Object.keys(overlay);
  const wrapped =
    hasOwn(overlay, 'tables') ||
    hasOwn(overlay, 'v') ||
    hasOwn(overlay, 'meta') ||
    hasOwn(overlay, 'remove') ||
    hasOwn(overlay, 'init') ||
    (hasOwn(overlay, 'id') && !keys.some(k => TABLE_SET.has(k)));
  if (!wrapped) {
    sections.maps.push(overlay);
    return sections;
  }
  if (hasOwn(overlay, 'v') && overlay.v !== undefined && overlay.v !== OVERLAY_VERSION) report(problems, 'OVERLAY_BAD_SHAPE', `${label}.v`, `unsupported overlay version ${String(overlay.v)}`);
  if (hasOwn(overlay, 'id') && overlay.id !== undefined && typeof overlay.id !== 'string') report(problems, 'OVERLAY_BAD_SHAPE', `${label}.id`, 'overlay id must be a string');
  if (hasOwn(overlay, 'init')) sections.init = overlay.init;
  if (hasOwn(overlay, 'remove')) {
    if (Array.isArray(overlay.remove)) sections.remove = overlay.remove;
    else report(problems, 'OVERLAY_BAD_SHAPE', `${label}.remove`, 'remove must be an array');
  }
  if (hasOwn(overlay, 'tables')) {
    if (isPlainObject(overlay.tables)) sections.maps.push(overlay.tables);
    else report(problems, 'OVERLAY_BAD_SHAPE', `${label}.tables`, 'tables must be a plain object');
  }
  return sections;
}

function touchTable(state, table) {
  let t = state.working.get(table);
  if (!t) {
    const src = isPlainObject(state.dex[table]) ? state.dex[table] : {};
    t = deepClone(src);
    state.working.set(table, t);
    state.dex[table] = t;
  }
  return t;
}

function applyTableMaps(state, map, label) {
  for (const table of TABLES) {
    if (hasOwn(map, table)) applyTablePatchMap(state, table, map[table], `${label}.tables.${table}`);
  }
  for (const key of Object.keys(map)) {
    if (!TABLE_SET.has(key)) report(state.problems, 'OVERLAY_UNKNOWN_TABLE', `${label}.tables.${key}`, `unknown table ${key}`);
  }
}

function applyTablePatchMap(state, table, raw, path) {
  let map = raw;
  if (!isPlainObject(raw)) {
    report(state.problems, 'OVERLAY_BAD_PATCH', path, 'table patch map must be a plain object');
    return;
  }
  if (hasOwn(raw, '$patch')) {
    if (!isPlainObject(raw.$patch)) {
      report(state.problems, 'OVERLAY_BAD_PATCH', `${path}.$patch`, '$patch must be a plain object');
      return;
    }
    map = raw.$patch;
  }
  for (const id of Object.keys(map)) {
    const idPath = `${path}.${id}`;
    if (!isValidId(id)) {
      report(state.problems, 'OVERLAY_BAD_ID', idPath, `invalid record id ${JSON.stringify(id)}`);
      continue;
    }
    const patch = map[id];
    if (patch === undefined) continue;
    const curTable = isPlainObject(state.dex[table]) ? state.dex[table] : undefined;
    const exists = !!curTable && hasOwn(curTable, id);
    if (patch === null) {
      if (!exists) continue;
      const t = touchTable(state, table);
      delete t[id];
      state.changed.push({ table, id, op: 'delete' });
      continue;
    }
    if (hasBadValue(patch)) {
      report(state.problems, 'OVERLAY_BAD_PATCH', idPath, 'patch contains a non-data value');
      continue;
    }
    const merged = mergeRecord(exists ? curTable[id] : undefined, patch, exists);
    if (merged.noop) continue;
    const t = touchTable(state, table);
    t[id] = merged.record;
    state.changed.push({ table, id, op: merged.op });
  }
}

function applyRemoves(state, list, label) {
  for (let i = 0; i < list.length; i++) {
    const raw = list[i];
    const path = `${label}.remove[${i}]`;
    const m = typeof raw === 'string' ? /^([^.:/]+)[.:/](.+)$/.exec(raw) : null;
    if (!m) {
      report(state.problems, 'OVERLAY_BAD_ID', path, 'remove entry must be "table.id"');
      continue;
    }
    const [, table, id] = m;
    if (!TABLE_SET.has(table)) {
      report(state.problems, 'OVERLAY_UNKNOWN_TABLE', path, `unknown table ${table}`);
      continue;
    }
    if (!isValidId(id)) {
      report(state.problems, 'OVERLAY_BAD_ID', path, `invalid record id ${JSON.stringify(id)}`);
      continue;
    }
    const curTable = isPlainObject(state.dex[table]) ? state.dex[table] : undefined;
    if (!curTable || !hasOwn(curTable, id)) continue;
    const t = touchTable(state, table);
    delete t[id];
    state.changed.push({ table, id, op: 'delete' });
  }
}

function collectInit(overlay, init, problems, label) {
  if (init === undefined) return null;
  if (typeof init === 'function') return { fn: init, overlay };
  report(problems, 'OVERLAY_INIT_NOT_FUNCTION', `${label}.init`, 'init must be a function; string names are not evaluated');
  return null;
}

function freezeDex(dex) {
  for (const table of TABLES) {
    if (!hasOwn(dex, table)) continue;
    const copy = deepClone(isPlainObject(dex[table]) ? dex[table] : {});
    dex[table] = deepFreeze(copy);
  }
  return Object.freeze(dex);
}

function fnv1a64(text) {
  let h = FNV_OFFSET;
  for (let i = 0; i < text.length; i++) {
    h ^= BigInt(text.charCodeAt(i));
    h = (h * FNV_PRIME) & MASK64;
  }
  return h.toString(16).padStart(16, '0');
}

function stableString(value, depth = 0) {
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'undefined') return 'u';
  if (t === 'number') return Number.isFinite(value) ? `n${Object.is(value, -0) ? '-0' : String(value)}` : `n${String(value)}`;
  if (t === 'string') return `s${value.length}:${value}`;
  if (t === 'boolean') return value ? 'T' : 'F';
  if (t !== 'object') return t;
  if (depth >= 24) return '~';
  if (Array.isArray(value)) return `[${value.map(x => stableString(x, depth + 1)).join('|')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map(k => `${k.length}:${k}=${stableString(value[k], depth + 1)}`).join(',')}}`;
}

function composeOverlays(base, list, opts, problems) {
  const dex = { ...base };
  for (const table of TABLES) if (!isPlainObject(dex[table])) dex[table] = {};
  const state = { dex, problems, changed: [], working: new Map() };
  const inits = [];
  list.forEach((overlay, index) => {
    const label = list.length > 1 ? `overlays[${index}]` : 'overlay';
    const sections = parseSections(overlay, problems, label);
    for (const map of sections.maps) applyTableMaps(state, map, label);
    if (sections.remove) applyRemoves(state, sections.remove, label);
    const entry = collectInit(overlay, sections.init, problems, label);
    if (entry) inits.push(entry);
  });
  const optInit = opts && opts.init;
  if (optInit !== undefined && typeof optInit !== 'function') report(problems, 'OVERLAY_INIT_NOT_FUNCTION', 'opts.init', 'opts.init must be a function');
  for (const entry of inits) entry.fn(dex, entry.overlay);
  if (typeof optInit === 'function' && !inits.some(entry => entry.fn === optInit)) optInit(dex, list.length === 1 ? list[0] : list);
  if (opts && opts.freeze === true) freezeDex(dex);
  return { dex, problems, changed: state.changed, digest: overlayDigest(dex) };
}

export function applyOverlay(base, overlay, opts = {}) {
  const safeBase = isPlainObject(base) ? base : {};
  const problems = [];
  if (Array.isArray(overlay)) {
    report(problems, 'OVERLAY_BAD_SHAPE', 'overlay', 'applyOverlay expects a single overlay object');
    const dex = opts && opts.freeze === true ? freezeDex({ ...safeBase }) : { ...safeBase };
    return { dex, problems, changed: [], digest: overlayDigest(dex) };
  }
  return composeOverlays(safeBase, [overlay], opts || {}, problems);
}

export function applyDataPatch(base, patch, opts = {}) {
  const safeBase = isPlainObject(base) ? base : {};
  const problems = [];
  if (patch === undefined || patch === null || (Array.isArray(patch) && patch.length === 0)) {
    const dex = { ...safeBase };
    if (opts && opts.freeze === true) freezeDex(dex);
    return { dex, problems, changed: [], digest: overlayDigest(dex) };
  }
  const list = Array.isArray(patch) ? patch : [patch];
  return composeOverlays(safeBase, list, opts || {}, problems);
}

export function createDex(base, overlays = [], opts = {}) {
  const list = overlays == null ? [] : Array.isArray(overlays) ? overlays : [overlays];
  return applyDataPatch(base, list, opts).dex;
}

export function overlayProblems(input) {
  const out = [];
  const add = p => {
    if (out.length >= MAX_PROBLEMS || !p || typeof p !== 'object' || typeof p.code !== 'string') return;
    out.push({ code: p.code, path: typeof p.path === 'string' ? p.path : '', message: typeof p.message === 'string' ? p.message : '' });
  };
  const visit = x => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) {
      for (const item of x) visit(item);
      return;
    }
    if (typeof x.code === 'string') {
      add(x);
      return;
    }
    if (Array.isArray(x.problems)) {
      for (const p of x.problems) add(p);
      return;
    }
    const keys = Object.keys(x);
    const overlayLike = keys.some(k => TABLE_SET.has(k) || k === 'tables' || k === 'remove' || k === 'init' || k === 'meta' || k === 'v');
    if (overlayLike) {
      for (const p of applyOverlay({}, x).problems) add(p);
    }
  };
  visit(input);
  return out;
}

export function overlayDigest(dex) {
  const target = dex && typeof dex === 'object' && isPlainObject(dex.dex) && (Array.isArray(dex.problems) || Array.isArray(dex.changed)) ? dex.dex : dex;
  const root = isPlainObject(target) ? target : {};
  let text = '';
  for (const table of [...TABLES].sort()) {
    const t = root[table];
    if (!isPlainObject(t)) continue;
    const ids = Object.keys(t).sort();
    text += `${table}:${ids.length}{`;
    for (const id of ids) text += `${id.length}:${id}=${stableString(t[id])};`;
    text += '}';
  }
  return fnv1a64(text);
}
