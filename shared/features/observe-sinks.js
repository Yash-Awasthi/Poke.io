// Optional observation sinks for simulation diagnostics.
// A null-object seam: NOOP_SINK is bound by default, so trace/roll/tickCount calls cost a
// WeakMap lookup and return without allocating or touching world state or RNG.
// Per-player collectors are registered only when a living human sends
// { f: 'observe-sinks', op: 'on' }; with none enabled the feature stays inert.

export const SINK_NAMES = Object.freeze(['trace', 'roll', 'tick']);
export const SINK_LIMIT = Object.freeze({
  trace: 32,
  roll: 16,
  tick: 1,
  labelMax: 24,
  valueMax: 1000,
  strMax: 32,
});

export const NOOP_SINK = Object.freeze({
  trace() {},
  roll() {},
  tick() {},
  snapshot() {
    return null;
  },
  clear() {},
});

const KIND_LIST = ['dmg', 'ko', 'cast', 'status', 'duel', 'spawn', 'other'];
const OTHER_KIND = KIND_LIST.length - 1;
const KIND_CODES = new Map(KIND_LIST.map((name, i) => [name, i]));
const MAX_LABELS = 16;
const SNAPSHOT_LABELS = 8;
const MAX_TICKS = 1e9;
const MAX_RING = 256;
const ON_CAP = 4;
const FRAGMENT_PLAYERS = 2;
const FRAGMENT_MAX_BYTES = 1800;
const BIND = new WeakMap();

const isObj = v => v !== null && (typeof v === 'object' || typeof v === 'function');

function capOf(v, fallback) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  const n = Math.floor(v);
  if (n < 0) return 0;
  return n > MAX_RING ? MAX_RING : n;
}

function kindCode(kind) {
  if (typeof kind === 'string') {
    const code = KIND_CODES.get(kind);
    if (code !== undefined) return code;
  }
  return OTHER_KIND;
}

function traceArg(v) {
  if (typeof v === 'string') {
    return v.length > SINK_LIMIT.strMax ? v.slice(0, SINK_LIMIT.strMax) : v;
  }
  if (typeof v === 'number' && Number.isFinite(v)) return Math.trunc(v);
  return 0;
}

function rollArg(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0;
  const n = Math.trunc(v);
  if (n < 0) return 0;
  return n > SINK_LIMIT.valueMax ? SINK_LIMIT.valueMax : n;
}

function labelOf(label) {
  let s;
  if (typeof label === 'string') s = label;
  else if (label === null || label === undefined) s = '';
  else {
    try {
      s = String(label);
    } catch {
      s = '';
    }
  }
  if (!s) return 'roll';
  return s.length > SINK_LIMIT.labelMax ? s.slice(0, SINK_LIMIT.labelMax) : s;
}

function pushRing(ring, row, cap) {
  if (cap <= 0) return;
  ring.push(row);
  if (ring.length > cap) ring.splice(0, ring.length - cap);
}

export function createCollector(limit = {}) {
  const lim = isObj(limit) ? limit : {};
  const traceCap = capOf(lim.trace, SINK_LIMIT.trace);
  const rollCap = capOf(lim.roll, SINK_LIMIT.roll);
  const traces = [];
  const rolls = [];
  const counts = new Map();
  let ticks = 0;

  return {
    trace(kind, a, b) {
      pushRing(traces, [kindCode(kind), traceArg(a), traceArg(b)], traceCap);
    },
    roll(label, value) {
      const lab = labelOf(label);
      pushRing(rolls, [lab, rollArg(value)], rollCap);
      const prev = counts.get(lab);
      if (prev !== undefined) counts.set(lab, prev + 1);
      else if (counts.size < MAX_LABELS) counts.set(lab, 1);
    },
    tick(n = 1) {
      const add = typeof n === 'number' && Number.isFinite(n) ? Math.trunc(n) : 0;
      let next = ticks + add;
      if (next > MAX_TICKS) next = MAX_TICKS;
      else if (next < 0) next = 0;
      ticks = next;
    },
    clear() {
      traces.length = 0;
      rolls.length = 0;
      counts.clear();
      ticks = 0;
    },
    snapshot() {
      if (ticks === 0 && traces.length === 0 && rolls.length === 0 && counts.size === 0) return null;
      const labels = Array.from(counts.keys()).sort();
      const r = [];
      for (let i = 0; i < labels.length && i < SNAPSHOT_LABELS; i++) {
        r.push(Object.freeze([labels[i], counts.get(labels[i])]));
      }
      const x = [];
      for (const row of traces) x.push(Object.freeze([row[0], row[1], row[2]]));
      const c = Object.freeze([rolls.length, traces.length, ticks]);
      return Object.freeze({ t: ticks, r: Object.freeze(r), x: Object.freeze(x), c });
    },
  };
}

function entryOf(world) {
  if (!isObj(world)) return undefined;
  return BIND.get(world);
}

function ensureEntry(world) {
  let entry = BIND.get(world);
  if (!entry) {
    entry = { bound: null, on: new Map() };
    BIND.set(world, entry);
  }
  return entry;
}

export function sinksOf(world) {
  const entry = entryOf(world);
  return entry && entry.bound ? entry.bound : NOOP_SINK;
}

export function withSinks(world, sinks, fn) {
  let sink = NOOP_SINK;
  try {
    if (sinks && typeof sinks.trace === 'function') sink = sinks;
  } catch {
    sink = NOOP_SINK;
  }
  if (!isObj(world)) return typeof fn === 'function' ? fn() : undefined;
  const entry = ensureEntry(world);
  const prev = entry.bound;
  entry.bound = sink;
  try {
    return typeof fn === 'function' ? fn() : undefined;
  } finally {
    entry.bound = prev;
  }
}

export function trace(world, kind, a, b) {
  const entry = entryOf(world);
  const bound = entry && entry.bound ? entry.bound : NOOP_SINK;
  const on = entry ? entry.on : null;
  if (bound === NOOP_SINK && (!on || on.size === 0)) return;
  if (bound !== NOOP_SINK) bound.trace(kind, a, b);
  if (on && on.size > 0) {
    for (const c of on.values()) if (c) c.trace(kind, a, b);
  }
}

export function roll(world, label, value) {
  const entry = entryOf(world);
  const bound = entry && entry.bound ? entry.bound : NOOP_SINK;
  const on = entry ? entry.on : null;
  if (bound === NOOP_SINK && (!on || on.size === 0)) return;
  if (bound !== NOOP_SINK) bound.roll(label, value);
  if (on && on.size > 0) {
    for (const c of on.values()) if (c) c.roll(label, value);
  }
}

export function tickCount(world, n = 1) {
  const entry = entryOf(world);
  const bound = entry && entry.bound ? entry.bound : NOOP_SINK;
  const on = entry ? entry.on : null;
  if (bound === NOOP_SINK && (!on || on.size === 0)) return;
  if (bound !== NOOP_SINK) bound.tick(n);
  if (on && on.size > 0) {
    for (const c of on.values()) if (c) c.tick(n);
  }
}

function isHuman(ent) {
  return !!ent && !ent.dead && !ent.bot && !ent.wild && !ent.npc;
}

function playerOf(world, id) {
  let players;
  try {
    players = world?.players;
  } catch {
    return null;
  }
  if (!players || typeof players.get !== 'function') return null;
  try {
    return players.get(id);
  } catch {
    return null;
  }
}

function init(world) {
  if (!isObj(world)) return;
  ensureEntry(world).on.clear();
}

function tick(world) {
  const entry = entryOf(world);
  if (!entry || entry.on.size === 0) return;
  tickCount(world, 1);
}

function input(world, p, msg) {
  try {
    if (!isObj(world)) return;
    const players = world.players;
    if (!players || typeof players.get !== 'function') return;
    const me = players.get(p?.id);
    if (!me || me !== p) return;
    if (!isHuman(me)) return;
    if (me.id === undefined || me.id === null) return;
    const op = msg?.op;
    if (op === 'on') {
      const entry = ensureEntry(world);
      if (!entry.on.has(me.id) && entry.on.size >= ON_CAP) return;
      entry.on.set(me.id, createCollector());
    } else if (op === 'off') {
      const entry = entryOf(world);
      if (entry) entry.on.delete(me.id);
    } else if (op === 'clear') {
      const entry = entryOf(world);
      const c = entry ? entry.on.get(me.id) : null;
      if (c && typeof c.clear === 'function') c.clear();
    }
  } catch {
    // Malformed input or hostile player objects never break the turn.
  }
}

function cloneSnap(s) {
  return {
    t: s.t,
    r: s.r.map(row => [row[0], row[1]]),
    x: s.x.map(row => [row[0], row[1], row[2]]),
    c: [s.c[0], s.c[1], s.c[2]],
  };
}

function utf8Bytes(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        n += 4;
        i++;
      } else n += 3;
    } else n += 3;
  }
  return n;
}

function fitFragment(out) {
  let guard = 4096;
  while (guard-- > 0 && utf8Bytes(JSON.stringify(out)) > FRAGMENT_MAX_BYTES) {
    let trimmed = false;
    for (const key of Object.keys(out)) {
      const snap = out[key][1];
      if (snap && snap.x.length > 0) {
        snap.x.shift();
        snap.c[1] = snap.x.length;
        trimmed = true;
        break;
      }
    }
    if (trimmed) continue;
    for (const key of Object.keys(out)) {
      const snap = out[key][1];
      if (snap && snap.r.length > 0) {
        snap.r.pop();
        trimmed = true;
        break;
      }
    }
    if (!trimmed) break;
  }
}

function snapshot(world, p) {
  const entry = entryOf(world);
  if (!entry || entry.on.size === 0) return undefined;
  const picked = [];
  for (const [id, collector] of entry.on) {
    if (!collector) continue;
    if (!isHuman(playerOf(world, id))) continue;
    picked.push([String(id), collector]);
  }
  if (picked.length === 0) return undefined;
  picked.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const out = {};
  for (let i = 0; i < picked.length && i < FRAGMENT_PLAYERS; i++) {
    const snap = picked[i][1].snapshot();
    out[picked[i][0]] = [2, snap ? cloneSnap(snap) : null];
  }
  if (Object.keys(out).length === 0) return undefined;
  fitFragment(out);
  return out;
}

const feature = {
  id: 'observe-sinks',
  on: true,
  init,
  tick,
  input,
  snapshot,
};

export default feature;
