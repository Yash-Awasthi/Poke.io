// Rule-table feature (P1-F3 item #22): resolves one named ruleset profile per world,
// exposes a stable digest, and lets a human player pick a per-player profile for the snapshot.
import { buildRuleTable, RULESET_IDS } from '../rulesets.js';
import { ARENA, STALEMATE } from '../rules-arena.js';
import { CRIT } from '../rules-core.js';

const STATES = new WeakMap();
const META_KEYS = new Set([
  'id',
  'digest',
  'hash',
  'base',
  'extends',
  'inherits',
  'name',
  'description',
  'ban',
  'bans',
  'banlist',
  'restrict',
  'restricts',
  'restrictlist',
  'lines',
  'ruleLines',
  'values',
  'rules',
  'tables',
  'warnings',
  'warning',
]);
/** @type {Record<string, any>} */
const DEFAULT_VALUES = Object.freeze({
  swapCd: ARENA.swapCd,
  dashCharges: ARENA.dashCharges,
  dashRecharge: ARENA.dashRecharge,
  iframe: ARENA.iframe,
  suddenDeath: ARENA.suddenDeath,
  towerStages: ARENA.towerStages,
  tiers: ARENA.tiers,
  stalemateStart: STALEMATE.start,
  stalemateStep: STALEMATE.step,
  stalemateRamp: STALEMATE.ramp,
  healMul: STALEMATE.healMul,
  maxStacks: STALEMATE.maxStacks,
});
/** @type {Array<[string, string[]]>} */
const VALUE_PATHS = [
  ['crit', ['crit', 'damage.crit', 'core.crit', 'clause.crit', 'battle.crit']],
  ['swapCd', ['arena.swapCd']],
  ['dashCharges', ['arena.dashCharges']],
  ['dashRecharge', ['arena.dashRecharge']],
  ['iframe', ['arena.iframe']],
  ['suddenDeath', ['arena.suddenDeath']],
  ['towerStages', ['arena.towerStages']],
  ['tiers', ['arena.tiers']],
  ['levelCap', ['clause.levelCap', 'levelCap']],
  ['spread', ['damage.spread', 'spread', 'core.spread', 'clause.spread']],
  ['stalemateStart', ['stalemate.start']],
  ['stalemateStep', ['stalemate.step']],
  ['stalemateRamp', ['stalemate.ramp']],
  ['healMul', ['stalemate.healMul']],
  ['maxStacks', ['stalemate.maxStacks']],
];

const ALIAS_PATHS = new Map();
for (const [key, paths] of VALUE_PATHS) for (const path of paths) ALIAS_PATHS.set(path, key);

function hasRuleSet(id) {
  if (typeof id !== 'string' || !id) return false;
  if (Array.isArray(RULESET_IDS)) return RULESET_IDS.includes(id);
  if (RULESET_IDS instanceof Set) return RULESET_IDS.has(id);
  return !!RULESET_IDS && typeof RULESET_IDS === 'object' && Object.prototype.hasOwnProperty.call(RULESET_IDS, id);
}

function tableLookup(table, path) {
  if (!table || typeof table !== 'object' || typeof path !== 'string' || !path) return undefined;
  const roots = [table.rules, table.values, table],
    keys = path.split('.');
  for (const r of roots) {
    if (!r || typeof r !== 'object') continue;
    if (Object.prototype.hasOwnProperty.call(r, path)) return r[path];
    if (r instanceof Map && r.has(path)) return r.get(path);
  }
  for (const r of roots) {
    let cur = r;
    for (const k of keys) {
      if (!cur || typeof cur !== 'object') {
        cur = undefined;
        break;
      }
      cur = cur instanceof Map ? cur.get(k) : cur[k];
    }
    if (cur !== undefined) return cur;
  }
  return undefined;
}

function firstValue(table, paths) {
  for (const path of paths) {
    const v = tableLookup(table, path);
    if (v !== undefined) return v;
  }
  return undefined;
}

function digestOf(table) {
  const raw = table?.digest ?? table?.hash ?? table?.checksum;
  if (typeof raw === 'string' && raw) return raw;
  if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw);
  let text;
  try {
    text = JSON.stringify(table);
  } catch {
    text = String(table);
  }
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function normalizeTable(id) {
  let table;
  try {
    table = buildRuleTable(id);
  } catch {
    table = buildRuleTable('standard');
  }
  if (!table || typeof table !== 'object') table = { id, digest: id };
  return Object.isFrozen(table) ? table : Object.freeze(table);
}

function createState(world) {
  const opts = world?.opts && typeof world.opts === 'object' ? world.opts : {};
  const raw = opts.ruleset || opts.rules || 'standard';
  const requested = typeof raw === 'string' && raw ? raw : 'standard';
  const valid = hasRuleSet(requested),
    id = valid ? requested : 'standard';
  const table = normalizeTable(id),
    digest = digestOf(table);
  const state = {
    requested,
    id,
    table,
    digest,
    warning: valid ? null : Object.freeze({ code: 'RULE_TABLE_UNKNOWN_PROFILE', profile: requested }),
    choices: new WeakMap(),
    choiceIds: new Map(),
    tables: new Map([[id, { table, digest }]]),
  };
  for (const [key, value] of [
    ['ruleTable', table],
    ['ruleDigest', digest],
  ]) {
    try {
      Object.defineProperty(world, key, { value, enumerable: false, writable: false, configurable: true });
    } catch {
      /* frozen world */
    }
  }
  return state;
}

function ensureState(world) {
  if (!world || typeof world !== 'object') return null;
  let state = STATES.get(world);
  if (!state) {
    state = createState(world);
    STATES.set(world, state);
  }
  return state;
}

function profileRecord(state, id) {
  const rid = hasRuleSet(id) ? id : 'standard';
  let rec = state.tables.get(rid);
  if (!rec) {
    const table = normalizeTable(rid);
    rec = { table, digest: digestOf(table) };
    state.tables.set(rid, rec);
  }
  return rec;
}

function toStringArray(value) {
  const src = Array.isArray(value) ? value : value instanceof Set ? [...value] : [];
  return src
    .map(v => {
      if (typeof v === 'string') return v;
      if (typeof v === 'number' || typeof v === 'boolean') return String(v);
      return v && typeof v === 'object' ? String(v.id ?? v.name ?? '') : '';
    })
    .filter(Boolean);
}

function listFromTable(table, keys) {
  for (const key of keys) {
    const v = tableLookup(table, key);
    if (Array.isArray(v) || v instanceof Set) return toStringArray(v);
  }
  return [];
}

function clipLine(line) {
  const s = String(line ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return s.length > 90 ? `${s.slice(0, 87)}...` : s;
}

function collectLeaves(node, prefix, out, seen) {
  if (!node || typeof node !== 'object' || out.length >= 48) return;
  const entries = node instanceof Map ? [...node.entries()] : Object.entries(node);
  for (const [key, value] of entries) {
    if (META_KEYS.has(key)) continue;
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) collectLeaves(value, path, out, seen);
    else if ((typeof value === 'number' && Number.isFinite(value)) || typeof value === 'string' || typeof value === 'boolean') {
      if (!seen.has(path)) {
        seen.add(path);
        out.push(clipLine(`${path}=${String(value)}`));
      }
    } else if (Array.isArray(value) && value.length && value.every(x => typeof x === 'number' && Number.isFinite(x))) {
      if (!seen.has(path)) {
        seen.add(path);
        out.push(clipLine(`${path}=${value.join('/')}`));
      }
    }
    if (out.length >= 48) return;
  }
}

export function ruleLines(table) {
  if (!table || typeof table !== 'object') return [];
  const explicit = listFromTable(table, ['lines', 'ruleLines']);
  if (explicit.length) return explicit.slice(0, 6).map(clipLine);
  const out = [],
    seen = new Set();
  if (table.values && typeof table.values === 'object') collectLeaves(table.values, '', out, seen);
  if (table.rules && typeof table.rules === 'object') collectLeaves(table.rules, '', out, seen);
  if (!out.length) {
    const shallow = {};
    for (const [k, v] of Object.entries(table)) if (!META_KEYS.has(k)) shallow[k] = v;
    collectLeaves(shallow, '', out, seen);
  }
  if (out.length < 6) {
    const ban = listFromTable(table, ['ban', 'bans', 'banlist']);
    const restrict = listFromTable(table, ['restrict', 'restricts', 'restrictlist']);
    if (ban.length) out.push(clipLine(`ban: ${ban.length} (${ban.slice(0, 2).join(', ')})`));
    if (restrict.length && out.length < 6) out.push(clipLine(`restrict: ${restrict.length} (${restrict.slice(0, 2).join(', ')})`));
  }
  return out.slice(0, 6).map(clipLine);
}

function buildValues(table) {
  /** @type {Record<string, any>} */
  const values = {};
  for (const [key, paths] of VALUE_PATHS) {
    const raw = firstValue(table, paths);
    if (key === 'crit') values.crit = Array.isArray(raw) && raw.length && raw.every(Number.isFinite) ? [...raw] : [...CRIT];
    else if (Number.isFinite(raw)) values[key] = raw;
    else if (Object.prototype.hasOwnProperty.call(DEFAULT_VALUES, key)) values[key] = DEFAULT_VALUES[key];
  }
  return values;
}

function utf8Size(text) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).length;
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    bytes += c < 0x80 ? 1 : c < 0x800 ? 2 : 3;
  }
  return bytes;
}

function fitSnapshot(snap) {
  const size = () => utf8Size(JSON.stringify(snap));
  while (size() > 2048) {
    if (snap.restrict.length) snap.restrict.pop();
    else if (snap.ban.length) snap.ban.pop();
    else if (snap.lines.length) snap.lines.pop();
    else break;
  }
  return snap;
}

export function tableOf(world) {
  const state = ensureState(world);
  return state ? state.table : undefined;
}

export function activeRuleset(world, p) {
  const state = ensureState(world);
  if (!state) return 'standard';
  if (p && typeof p === 'object') {
    let chosen = state.choices.get(p);
    if (chosen === undefined && p.id !== undefined) chosen = state.choiceIds.get(p.id);
    if (typeof chosen === 'string' && hasRuleSet(chosen)) return chosen;
  }
  return state.id;
}

export function ruleValue(world, path, fallback) {
  const state = ensureState(world);
  if (!state) return fallback;
  const value = tableLookup(state.table, path);
  if (value !== undefined && value !== null) return value;
  const alias = ALIAS_PATHS.get(path);
  if (alias !== undefined) {
    const viaAlias = buildValues(state.table)[alias];
    if (viaAlias !== undefined && viaAlias !== null) return viaAlias;
  }
  return fallback;
}

function canChoose(world, p) {
  if (!p || typeof p !== 'object' || p.bot || p.wild || p.npc || p.boss || p.dead) return false;
  if (Number.isFinite(p.hp) && Number.isFinite(p.mh) && p.hp <= 0) return false;
  return !(p.hostile === true || p.duel?.hostile === true || world?.hostile === true || world?.opts?.hostile === true);
}

function pushFx(world, p, text) {
  if (!world || typeof world !== 'object') return;
  const row = { k: 'txt', id: p?.id ?? 0, s: text };
  if (Array.isArray(world.fx)) world.fx.push(row);
  else world.fx = [row];
}

export function init(world) {
  const state = ensureState(world);
  return state ? state.table : undefined;
}

export function input(world, p, msg) {
  if (!world || typeof world !== 'object' || !msg || msg.f !== 'rule-table') return;
  const state = ensureState(world);
  if (!state) return;
  if (msg.op === 'profile') {
    const id = msg.id;
    if (typeof id !== 'string' || !hasRuleSet(id)) return pushFx(world, p, 'Rules: unknown profile');
    if (!canChoose(world, p)) return;
    state.choices.set(p, id);
    if (p.id !== undefined) state.choiceIds.set(p.id, id);
    return pushFx(world, p, `Rules: ${id} ${profileRecord(state, id).digest}`);
  }
  if (msg.op === 'clear' && p && typeof p === 'object') {
    state.choices.delete(p);
    if (p.id !== undefined) state.choiceIds.delete(p.id);
  }
}

export function snapshot(world, p) {
  const state = ensureState(world);
  if (!state) return undefined;
  const id = activeRuleset(world, p);
  if (id === 'standard' && world?.opts?.rulesetShown !== true) return undefined;
  const rec = profileRecord(state, id);
  return fitSnapshot({
    id,
    digest: rec.digest,
    values: buildValues(rec.table),
    ban: listFromTable(rec.table, ['ban', 'bans', 'banlist']),
    restrict: listFromTable(rec.table, ['restrict', 'restricts', 'restrictlist']),
    lines: ruleLines(rec.table),
  });
}

export default { id: 'rule-table', on: true, init, input, snapshot };
