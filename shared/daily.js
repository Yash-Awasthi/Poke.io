// The daily challenge: one seed per UTC day, a small fixed starter set derived from that seed, and the table the room
// prints into the game log. Everything here is a pure function of the date, so two machines agree without talking.
export const DAILY_SIZE = 3;

export function dayKey(date = new Date()) {
  return date.toISOString().slice(0, 10); // YYYY-MM-DD, UTC: the day rolls over at the same moment everywhere
}

// FNV-1a over the day string: small, stable, and needs no dependency.
export function dailySeed(date = new Date()) {
  let h = 0x811c9dc5;
  for (const ch of `pokeio:${dayKey(date)}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

// The same LCG the simulation uses, so the starter set is reproducible from the day alone.
function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// A fixed starter set: the same three species for everyone on the same day, chosen from the regional starters.
export function dailyStarters(list, date = new Date(), n = DAILY_SIZE) {
  const pool = [...(list || [])].sort();
  if (pool.length <= n) return pool;
  const rand = lcg(dailySeed(date)),
    out = [];
  while (out.length < n) {
    const pick = pool.splice(Math.floor(rand() * pool.length), 1)[0];
    if (!out.includes(pick)) out.push(pick);
  }
  return out;
}

// One line for the game log: the day, then the top of the table.
export function tableLine(rows, date = new Date(), limit = 3) {
  const top = [...(rows || [])]
    .filter(r => r && r.name)
    .sort((a, b) => (b.l || 0) - (a.l || 0) || (b.e || 0) - (a.e || 0) || (a.id || 0) - (b.id || 0))
    .slice(0, limit);
  const body = top.length ? top.map((r, i) => `${i + 1}. ${r.name} Lv${r.l || 1}`).join(' · ') : 'nobody has scored yet';
  return `Daily ${dayKey(date)}: ${body}`;
}

// Daily contract overlay: a validated, deterministic contract for the current UTC day.
export const CONTRACT = {
  maxRules: 6,
  titleMax: 60,
  ruleKinds: ['ban-type', 'boost-type', 'level-cap', 'item-only', 'move-ban', 'goal-mult'],
  dayRe: /^\d{4}-\d{2}-\d{2}$/,
  maxRawBytes: 4096,
};

const BAD_KEYS = ['__proto__', 'constructor', 'prototype'];
const SAFE_ID = /^[a-z0-9-]{1,24}$/;
const SAFE_SPECIES = /^[a-z0-9-]{1,40}$/;
const STRING_KINDS = new Set(['ban-type', 'boost-type', 'item-only', 'move-ban']);
const NUM_MIN = -10,
  NUM_MAX = 10;

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const hasBadKey = o => BAD_KEYS.some(k => own(o, k));
const byteLen = s => {
  try {
    return typeof TextEncoder === 'function' ? new TextEncoder().encode(s).length : s.length;
  } catch {
    return s.length;
  }
};
const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

function isRealDay(s) {
  if (typeof s !== 'string' || !CONTRACT.dayRe.test(s)) return false;
  const y = +s.slice(0, 4),
    m = +s.slice(5, 7),
    d = +s.slice(8, 10);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const t = new Date(Date.UTC(2000, m - 1, d));
  t.setUTCFullYear(y);
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

function cleanTitle(v) {
  if (typeof v !== 'string') return null;
  let out = '';
  for (const ch of v) {
    const c = ch.codePointAt(0);
    out += c < 0x20 || (c >= 0x7f && c <= 0x9f) ? ' ' : ch;
  }
  out = out.replace(/\s+/g, ' ').trim();
  const chars = [...out];
  if (chars.length > CONTRACT.titleMax) out = chars.slice(0, CONTRACT.titleMax).join('').trim();
  return out || null;
}

function seedFor(day) {
  const d = new Date(day + 'T00:00:00Z');
  return Number.isNaN(d.getTime()) ? null : dailySeed(d);
}

function cleanValue(kind, v) {
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return undefined;
    const lo = kind === 'level-cap' ? 1 : NUM_MIN,
      hi = kind === 'level-cap' ? 100 : NUM_MAX;
    return v >= lo && v <= hi ? v : undefined;
  }
  if (typeof v === 'string' && STRING_KINDS.has(kind) && SAFE_ID.test(v)) return v;
  return undefined;
}

function parseRule(r, seen) {
  if (!isPlainObject(r) || hasBadKey(r)) return null;
  if (!own(r, 'id') || !own(r, 'kind') || !own(r, 'value')) return null;
  const id = r.id,
    kind = r.kind;
  if (typeof id !== 'string' || !SAFE_ID.test(id) || seen.has(id)) return null;
  if (typeof kind !== 'string' || !CONTRACT.ruleKinds.includes(kind)) return null;
  const value = cleanValue(kind, r.value);
  if (value === undefined) return null;
  seen.add(id);
  return { id, kind, value };
}

// Strictly validates a contract from a JSON string or an object; any flaw yields null, never a partial result.
export function parseContract(raw) {
  try {
    let obj = raw;
    if (typeof raw === 'string') {
      if (byteLen(raw) > CONTRACT.maxRawBytes) return null;
      obj = JSON.parse(raw);
    } else if (isPlainObject(raw)) {
      const json = JSON.stringify(raw);
      if (typeof json !== 'string' || byteLen(json) > CONTRACT.maxRawBytes) return null;
    } else return null;
    if (!isPlainObject(obj) || hasBadKey(obj)) return null;
    if (!own(obj, 'day') || !isRealDay(obj.day)) return null;
    const day = obj.day;
    let seed;
    if (own(obj, 'seed')) {
      seed = obj.seed;
      if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) return null;
    } else {
      seed = seedFor(day);
      if (seed === null) return null;
    }
    if (!own(obj, 'title')) return null;
    const title = cleanTitle(obj.title);
    if (!title) return null;
    if (!own(obj, 'rules') || !Array.isArray(obj.rules) || obj.rules.length < 1 || obj.rules.length > CONTRACT.maxRules) return null;
    const seen = new Set(),
      rules = [];
    for (const r of obj.rules) {
      const rule = parseRule(r, seen);
      if (!rule) return null;
      rules.push(rule);
    }
    const out = { day, seed, title, rules };
    if (own(obj, 'starters')) {
      const s = obj.starters;
      if (!Array.isArray(s) || s.length > DAILY_SIZE) return null;
      const starters = [];
      for (const id of s) {
        if (typeof id !== 'string' || !SAFE_SPECIES.test(id)) return null;
        starters.push(id);
      }
      out.starters = starters;
    }
    return out;
  } catch {
    return null;
  }
}

const DEFAULT_VALUES = {
  'ban-type': ['fire', 'water', 'grass', 'electric', 'rock', 'ghost'],
  'boost-type': ['fire', 'water', 'grass', 'electric', 'rock', 'ghost'],
  'level-cap': [5, 10, 20, 30],
  'item-only': ['potion', 'orb', 'revive'],
  'move-ban': ['tackle', 'quick-attack', 'ember', 'vine-whip'],
  'goal-mult': [2, 3],
};

// Deterministic offline fallback: same UTC day gives the same contract on every machine.
export function defaultContract(date = new Date()) {
  const day = dayKey(date),
    seed = dailySeed(date),
    rand = lcg(seed),
    pool = [...CONTRACT.ruleKinds],
    count = 2 + Math.floor(rand() * 2),
    rules = [];
  for (let i = 0; i < count && pool.length; i++) {
    const kind = pool.splice(Math.floor(rand() * pool.length), 1)[0],
      values = DEFAULT_VALUES[kind],
      value = values[Math.floor(rand() * values.length)];
    rules.push({ id: `r${i + 1}`, kind, value });
  }
  return { day, seed, title: `Daily ${day}`, rules };
}

export function contractFor(date = new Date(), raw = null) {
  return parseContract(raw) ?? defaultContract(date);
}

export function contractAt(nowMs, raw = null) {
  return contractFor(new Date(nowMs), raw);
}
