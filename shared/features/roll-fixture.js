// Roll fixture codec: portable { seed, rolls, inputs } cases for the seeded scenario corpus.
// Pure helpers only; the default export is a hookless feature so smoke includes it with zero fragment.
import { ledgerOf } from './roll-ledger.js';

export const FIXTURE_VERSION = 1;
export const DEFAULT_DT = 1 / 30;

const MODES = new Set(['ffa', 'br']);
const NON_DETERMINISTIC_SNAPSHOT_KEYS = new Set(['fx']);
const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const FNV_MASK = 0xffffffffffffffffn;

function isObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function cleanDeep(value) {
  if (Array.isArray(value)) return value.map(v => (v === undefined ? null : cleanDeep(v)));
  if (isObject(value)) {
    const out = {};
    for (const k of Object.keys(value)) {
      if (value[k] !== undefined) out[k] = cleanDeep(value[k]);
    }
    return out;
  }
  return value;
}

export function stableStringify(value) {
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'number') return Number.isFinite(value) ? JSON.stringify(Object.is(value, -0) ? 0 : value) : 'null';
  if (t === 'string' || t === 'boolean') return JSON.stringify(value);
  if (t === 'bigint') return JSON.stringify(value.toString());
  if (t === 'undefined' || t === 'function' || t === 'symbol') return undefined;
  if (Array.isArray(value)) {
    const parts = value.map(v => {
      const s = stableStringify(v);
      return s === undefined ? 'null' : s;
    });
    return `[${parts.join(',')}]`;
  }
  if (t === 'object') {
    const keys = Object.keys(value)
      .filter(k => {
        const v = value[k];
        return v !== undefined && typeof v !== 'function' && typeof v !== 'symbol';
      })
      .sort();
    return `{${keys.map(k => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
  }
  return 'null';
}

export function fnv1a64(text) {
  const bytes = new TextEncoder().encode(String(text));
  let h = FNV_OFFSET;
  for (const b of bytes) {
    h ^= BigInt(b);
    h = (h * FNV_PRIME) & FNV_MASK;
  }
  return h.toString(16).padStart(16, '0');
}

export function makeFixture(partial = {}) {
  const src = isObject(partial) ? partial : {};
  const cleaned = cleanDeep(src);
  const v = cleaned.v === undefined ? FIXTURE_VERSION : cleaned.v;
  return { v, ...cleaned };
}

export function encodeFixture(fixture) {
  return stableStringify(makeFixture(fixture));
}

export function fixtureDigest(fixture) {
  return fnv1a64(encodeFixture(fixture));
}

export function validateFixture(fixture) {
  const problems = [];
  const add = (code, path, message) => problems.push({ code, path, message });
  if (!isObject(fixture)) {
    add('FIX_BAD_JSON', '', 'fixture must be an object');
    return problems;
  }
  const f = fixture;
  if (f.v !== FIXTURE_VERSION) add('FIX_BAD_VERSION', 'v', `unsupported fixture version ${f.v} (expected ${FIXTURE_VERSION})`);
  if (typeof f.id !== 'string' || !f.id) add('FIX_BAD_JSON', 'id', 'fixture id must be a non-empty string');
  if (!Number.isInteger(f.seed)) add('FIX_BAD_SEED', 'seed', 'seed must be an integer');
  if (f.mode !== undefined && !MODES.has(f.mode)) add('FIX_BAD_JSON', 'mode', "mode must be 'ffa' or 'br'");

  const names = new Set();
  if (!Array.isArray(f.players) || !f.players.length) {
    add('FIX_BAD_PLAYERS', 'players', 'players must be a non-empty array');
  } else {
    f.players.forEach((pl, i) => {
      const p = `players[${i}]`;
      if (!isObject(pl)) {
        add('FIX_BAD_PLAYERS', p, 'player must be an object');
        return;
      }
      if (typeof pl.name !== 'string' || !pl.name) add('FIX_BAD_PLAYERS', `${p}.name`, 'player name must be a non-empty string');
      else if (names.has(pl.name)) add('FIX_BAD_PLAYERS', `${p}.name`, `duplicate player name ${pl.name}`);
      else names.add(pl.name);
      if (typeof pl.sp !== 'string' || !pl.sp) add('FIX_BAD_PLAYERS', `${p}.sp`, 'player sp must be a non-empty string');
      if (pl.opts !== undefined && !isObject(pl.opts)) add('FIX_BAD_PLAYERS', `${p}.opts`, 'player opts must be an object');
    });
  }

  if (f.rolls !== undefined) {
    if (!Array.isArray(f.rolls)) {
      add('FIX_BAD_ROLLS', 'rolls', 'rolls must be an array of numbers');
    } else {
      f.rolls.forEach((r, i) => {
        if (typeof r !== 'number' || !Number.isFinite(r) || r < 0 || r > 1) {
          add('FIX_BAD_ROLLS', `rolls[${i}]`, 'roll must be a finite number in [0, 1]');
        }
      });
    }
  }

  if (f.inputs !== undefined) {
    if (!Array.isArray(f.inputs)) {
      add('FIX_BAD_INPUTS', 'inputs', 'inputs must be an array');
    } else {
      f.inputs.forEach((inp, i) => {
        const p = `inputs[${i}]`;
        if (!isObject(inp)) {
          add('FIX_BAD_INPUTS', p, 'input must be an object');
          return;
        }
        if (inp.t !== undefined && (!Number.isInteger(inp.t) || inp.t < 0)) add('FIX_BAD_INPUTS', `${p}.t`, 'input frame t must be a non-negative integer');
        if (inp.n !== undefined) {
          if (typeof inp.n !== 'string' || !inp.n) add('FIX_BAD_INPUTS', `${p}.n`, 'input player n must be a non-empty string');
          else if (names.size && !names.has(inp.n)) add('FIX_BAD_INPUTS', `${p}.n`, `input names unknown player ${inp.n}`);
        }
        for (const k of ['ix', 'iy', 'aim']) {
          if (typeof inp[k] !== 'number' || !Number.isFinite(inp[k])) add('FIX_BAD_INPUTS', `${p}.${k}`, `input ${k} must be a finite number`);
        }
        if (inp.use !== undefined && !Number.isInteger(inp.use)) add('FIX_BAD_INPUTS', `${p}.use`, 'input use must be an integer');
        if (inp.dodge !== undefined && typeof inp.dodge !== 'boolean') add('FIX_BAD_INPUTS', `${p}.dodge`, 'input dodge must be a boolean');
        if (inp.throw !== undefined && typeof inp.throw !== 'boolean') add('FIX_BAD_INPUTS', `${p}.throw`, 'input throw must be a boolean');
      });
    }
  }

  if (f.expect !== undefined) {
    if (!isObject(f.expect)) {
      add('FIX_BAD_INPUTS', 'expect', 'expect must be an object');
    } else {
      if (!Number.isInteger(f.expect.ticks) || f.expect.ticks < 0) add('FIX_BAD_INPUTS', 'expect.ticks', 'expect.ticks must be a non-negative integer');
      if (f.expect.digest !== undefined && !/^[0-9a-f]{16}$/.test(String(f.expect.digest))) {
        add('FIX_BAD_INPUTS', 'expect.digest', 'expect.digest must be 16 lowercase hex characters');
      }
    }
  }
  return problems;
}

export function decodeFixture(input) {
  let raw = input;
  if (typeof input === 'string') {
    try {
      raw = JSON.parse(input);
    } catch (e) {
      return { ok: false, fixture: null, problems: [{ code: 'FIX_BAD_JSON', path: '', message: `invalid JSON: ${e.message}` }] };
    }
  } else if (input && typeof input === 'object') {
    raw = cleanDeep(input);
  } else {
    return { ok: false, fixture: null, problems: [{ code: 'FIX_BAD_JSON', path: '', message: 'fixture must be a JSON string or object' }] };
  }
  if (!isObject(raw)) {
    return { ok: false, fixture: null, problems: [{ code: 'FIX_BAD_JSON', path: '', message: 'fixture must be a JSON object' }] };
  }
  const problems = validateFixture(raw);
  return { ok: problems.length === 0, fixture: raw, problems };
}

export function createScriptedRand(values = []) {
  if (!Array.isArray(values)) throw new TypeError('roll-fixture: createScriptedRand expects an array');
  const list = values.slice();
  let i = 0;
  return {
    next() {
      if (i >= list.length) throw new Error('script exhausted');
      return list[i++];
    },
    remaining: () => list.length - i,
    exhausted: () => i >= list.length,
    used: () => i,
  };
}

function stripSnapshot(snapshot) {
  if (!isObject(snapshot)) return snapshot;
  const out = {};
  for (const k of Object.keys(snapshot)) {
    if (!NON_DETERMINISTIC_SNAPSHOT_KEYS.has(k)) out[k] = snapshot[k];
  }
  return out;
}

export function canonicalSnapshot(snapshot) {
  return stripSnapshot(snapshot);
}

export function canonicalSnapshotJson(snapshot) {
  return stableStringify(stripSnapshot(snapshot));
}

export function canonicalDigest(snapshot) {
  return fnv1a64(canonicalSnapshotJson(snapshot));
}

// Run a decoded fixture against a live (or fake) world: install scripted rolls before the first
// tick, apply inputs in frame order, tick expect.ticks times, and report the canonical digest.
export function driveFixture(world, fixture, { dt = DEFAULT_DT, ledger = null } = {}) {
  const decoded = decodeFixture(fixture);
  if (!decoded.ok) {
    throw Object.assign(new Error(decoded.problems.map(p => `${p.code} ${p.path || '$'}: ${p.message}`).join('; ')), { problems: decoded.problems });
  }
  const f = decoded.fixture;
  const ticks = f.expect?.ticks ?? 0;
  const l = ledger || ledgerOf(world);
  if (Array.isArray(f.rolls)) l.setScript(f.rolls);

  const byName = new Map();
  if (world.players && typeof world.players.values === 'function') {
    for (const p of world.players.values()) byName.set(p.name, p);
  }
  const inputs = (f.inputs || [])
    .map((inp, i) => ({ inp, i }))
    .sort((a, b) => (a.inp.t ?? 0) - (b.inp.t ?? 0) || a.i - b.i)
    .map(x => x.inp);
  const defaultName = f.players[0]?.name;
  const apply = inp => {
    const name = inp.n ?? defaultName;
    const p = byName.get(name);
    if (!p) throw new Error(`fixture input names unknown player ${name}`);
    const msg = {
      ix: inp.ix ?? 0,
      iy: inp.iy ?? 0,
      aim: inp.aim ?? 0,
      use: inp.use ?? -1,
      dodge: !!inp.dodge,
      throw: !!inp.throw,
    };
    if (inp.q !== undefined) msg.q = inp.q;
    world.setInput(p, msg);
  };
  let ii = 0;
  for (let frame = 0; frame < ticks; frame++) {
    while (ii < inputs.length && ((inputs[ii].t ?? 0) <= frame || frame === ticks - 1)) apply(inputs[ii++]);
    world.tick(dt);
  }
  while (ii < inputs.length) apply(inputs[ii++]);

  const remaining = typeof l.scriptRemaining === 'function' ? l.scriptRemaining() : 0;
  const snap = typeof world.snapshot === 'function' ? world.snapshot() : world;
  const actualDigest = canonicalDigest(snap);
  return { actualDigest, remaining, ticks };
}

export default { id: 'roll-fixture', on: true };
