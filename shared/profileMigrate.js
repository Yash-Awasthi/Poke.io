// Pure profile schema migration: normalizes any saved shape to the current schema without side effects.
import { questlineDefaults } from './questline.js';
import { achievementDefaults } from './achievements.js';
import { clubDefaults } from './clubs.js';
import { candyDefaults, candyLevelDefaults } from './candy.js';
import { researchDefaults } from './research.js';
import { researchStopDefaults } from './researchStops.js';
import { eggPouchDefaults } from './eggs.js';
import { medalDefaults } from './activities.js';
import { climateCodexDefaults } from './climates.js';
import { coopMedalDefaults } from './coop.js';

export const PROFILE_SCHEMA_VERSION = Object.freeze(2);
export const RENAMES = Object.freeze({
  candy_lv: 'candyLv',
  stops_legacy: 'stops',
  coopMedals_legacy: 'coopMedals',
});

const MAX_KEYS = 64;
const MAX_DEPTH = 4;
const MAX_INT = Number.MAX_SAFE_INTEGER;
const BAD_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

function clampInt(v, fallback = 0) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.min(MAX_INT, Math.max(0, Math.floor(v)));
}

function counterMap(v) {
  const out = {};
  if (!isObj(v)) return out;
  for (const k of Object.keys(v)) {
    if (BAD_KEYS.has(k)) continue;
    const n = v[k];
    if (typeof n === 'number' && Number.isFinite(n)) out[k] = clampInt(n);
  }
  return out;
}

function badgeMap(v) {
  const out = {};
  if (!isObj(v)) return out;
  for (const k of Object.keys(v)) {
    if (BAD_KEYS.has(k) || !Array.isArray(v[k])) continue;
    out[k] = v[k].filter(n => typeof n === 'number' && Number.isFinite(n)).map(n => clampInt(n));
  }
  return out;
}

function champMap(v) {
  const out = {};
  if (!isObj(v)) return out;
  for (const k of Object.keys(v)) {
    if (BAD_KEYS.has(k)) continue;
    const n = v[k];
    if (typeof n === 'number' && Number.isFinite(n)) out[k] = clampInt(n);
  }
  return out;
}

function jsonClone(v) {
  try {
    return JSON.parse(JSON.stringify(v));
  } catch {
    return {};
  }
}

function fromDefaults(fn) {
  return v => {
    try {
      const out = fn(v);
      return out && typeof out === 'object' ? jsonClone(out) : {};
    } catch {
      return {};
    }
  };
}

export const PROFILE_SANITIZERS = Object.freeze({
  seen: counterMap,
  caught: counterMap,
  lines: counterMap,
  shiny: counterMap,
  best: v => clampInt(v, 0),
  kos: v => clampInt(v, 0),
  wins: v => clampInt(v, 0),
  raids: v => clampInt(v, 0),
  games: v => clampInt(v, 0),
  questlines: fromDefaults(questlineDefaults),
  achievements: fromDefaults(achievementDefaults),
  clubs: fromDefaults(clubDefaults),
  candy: fromDefaults(candyDefaults),
  candyLv: fromDefaults(candyLevelDefaults),
  research: fromDefaults(researchDefaults),
  stops: fromDefaults(researchStopDefaults),
  eggs: fromDefaults(eggPouchDefaults),
  medals: fromDefaults(medalDefaults),
  climateCodex: fromDefaults(climateCodexDefaults),
  coopMedals: fromDefaults(coopMedalDefaults),
  badges: badgeMap,
  champs: champMap,
});

const KNOWN = Object.freeze(Object.keys(PROFILE_SANITIZERS));
const KNOWN_SET = new Set(KNOWN);

function deepEq(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEq(a[i], b[i])) return false;
    return true;
  }
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!own(b, k) || !deepEq(a[k], b[k])) return false;
  return true;
}

function cloneUnknown(v, depth = 1) {
  if (v === null || typeof v === 'boolean' || typeof v === 'string') return { ok: true, value: v, dropped: 0 };
  if (typeof v === 'number') return Number.isFinite(v) ? { ok: true, value: Object.is(v, -0) ? 0 : v, dropped: 0 } : { ok: false, dropped: 1 };
  if (typeof v !== 'object') return { ok: false, dropped: 1 };
  if (depth > MAX_DEPTH) return { ok: false, dropped: 1 };
  if (Array.isArray(v)) {
    const out = [];
    let dropped = 0;
    const n = Math.min(v.length, MAX_KEYS);
    if (v.length > MAX_KEYS) dropped += v.length - MAX_KEYS;
    for (let i = 0; i < n; i++) {
      const r = cloneUnknown(v[i], depth + 1);
      if (r.ok) {
        out.push(r.value);
        dropped += r.dropped || 0;
      } else {
        out.push(null);
        dropped += r.dropped || 1;
      }
    }
    return { ok: true, value: out, dropped };
  }
  const out = {};
  const keys = Object.keys(v);
  let dropped = keys.length > MAX_KEYS ? keys.length - MAX_KEYS : 0;
  for (const k of keys.slice(0, MAX_KEYS)) {
    if (BAD_KEYS.has(k)) {
      dropped++;
      continue;
    }
    const r = cloneUnknown(v[k], depth + 1);
    if (r.ok) {
      out[k] = r.value;
      dropped += r.dropped || 0;
    } else dropped += r.dropped || 1;
  }
  return { ok: true, value: out, dropped };
}

function emptyProfile() {
  const profile = { schemaVersion: PROFILE_SCHEMA_VERSION };
  for (const k of KNOWN) profile[k] = PROFILE_SANITIZERS[k](undefined);
  return profile;
}

export function migrateProfile(raw) {
  const to = PROFILE_SCHEMA_VERSION;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { profile: emptyProfile(), changed: true, from: 0, to, dropped: 1 };
  }

  let from = 0;
  if (Number.isInteger(raw.schemaVersion)) from = raw.schemaVersion;
  else if (Number.isInteger(raw.v)) from = raw.v;

  const src = {};
  let dropped = 0;
  for (const k of Object.keys(raw)) {
    if (BAD_KEYS.has(k)) {
      dropped++;
      continue;
    }
    src[k] = raw[k];
  }

  let renamed = false;
  for (const [legacy, current] of Object.entries(RENAMES)) {
    if (own(src, legacy) && !own(src, current)) {
      src[current] = src[legacy];
      delete src[legacy];
      renamed = true;
    }
  }

  const profile = { schemaVersion: to };
  let sanitized = false;
  for (const k of KNOWN) {
    const value = PROFILE_SANITIZERS[k](own(src, k) ? src[k] : undefined);
    profile[k] = value;
    if (!own(src, k) || !deepEq(value, src[k])) sanitized = true;
  }

  let unknownChanged = false;
  let unknownCount = 0;
  for (const k of Object.keys(src)) {
    if (k === 'schemaVersion' || KNOWN_SET.has(k)) continue;
    if (unknownCount >= MAX_KEYS) {
      dropped++;
      continue;
    }
    const r = cloneUnknown(src[k], 1);
    if (r.ok) {
      profile[k] = r.value;
      unknownCount++;
      if (!deepEq(r.value, src[k])) unknownChanged = true;
    }
    dropped += r.ok ? r.dropped : r.dropped || 1;
  }

  const changed = from !== to || renamed || sanitized || unknownChanged || dropped > 0;
  return { profile, changed, from, to, dropped };
}

export function profileSchemaOk(p) {
  return isObj(p) && p.schemaVersion === PROFILE_SCHEMA_VERSION && isObj(p.seen) && isObj(p.caught) && isObj(p.lines) && isObj(p.shiny);
}

export function profileRenameMap() {
  return Object.freeze({ ...RENAMES });
}
