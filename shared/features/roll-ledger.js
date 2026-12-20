// Named Roll Ledger: labels each world.roll draw, keeps a bounded audit tail,
// and can substitute scripted values for deterministic tests.
// Passive by default: snapshot() is undefined unless world.opts.rollLedger === true.

const STATES = new WeakMap();
const MAX_LABEL = 32;
const MAX_CONSUMER = 64;
const MAX_SNAPSHOT_BYTES = 2048;
const EVENT_KEYS = ['t', 'k', 'type', 'e', 'name', 'event', 'kind', 'n', 'ev'];

export const LEDGER_CAP = 64;
export const ROLL_LABELS = Object.freeze(['accuracy', 'crit', 'damage-roll', 'status', 'secondary', 'multi-hit', 'spawn', 'zone', 'drop', 'award', 'assist', 'shiny', 'iv', 'nature', 'loot']);

function labelOf(label) {
  const s = typeof label === 'string' ? label : label == null ? '' : String(label);
  return !s ? 'roll' : s.length > MAX_LABEL ? s.slice(0, MAX_LABEL) : s;
}
function consumerOf(consumer) {
  if (consumer == null) return null;
  const s = typeof consumer === 'string' ? consumer : String(consumer);
  return s.length > MAX_CONSUMER ? s.slice(0, MAX_CONSUMER) : s;
}
function setOwn(obj, key, value) {
  Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
}
function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}
function addCount(counts, label, inc) {
  setOwn(counts, label, (hasOwn(counts, label) ? counts[label] : 0) + inc);
}
function copyCounts(counts) {
  const out = {};
  for (const key of Object.keys(counts)) setOwn(out, key, counts[key]);
  return out;
}
function numOf(value, fallback = 0) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}
function intOf(value, fallback = 0) {
  const n = numOf(value, NaN);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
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
function freshState() {
  return { seq: 0, n: 0, ring: [], counts: {}, script: null, original: null, wrapper: null, api: null };
}
export function rollState(world) {
  if (world === null || (typeof world !== 'object' && typeof world !== 'function')) {
    throw new TypeError('roll-ledger: world must be an object');
  }
  let st = STATES.get(world);
  if (!st) {
    st = freshState();
    STATES.set(world, st);
  }
  return st;
}
function cloneEntry(e) {
  return { seq: e.seq, label: e.label, value: e.value, range: [e.range[0], e.range[1]], consumer: e.consumer, tick: e.tick };
}
function tailOf(st, limit = LEDGER_CAP) {
  const n = limit == null ? LEDGER_CAP : Number(limit);
  const k = Number.isFinite(n) ? Math.max(0, Math.min(LEDGER_CAP, Math.floor(n))) : LEDGER_CAP;
  if (k === 0 || st.ring.length === 0) return [];
  return st.ring.slice(Math.max(0, st.ring.length - k)).map(cloneEntry);
}
function clearInto(st) {
  st.seq = 0;
  st.n = 0;
  st.ring.length = 0;
  st.counts = {};
}
function recordInto(world, st, label, value, consumer) {
  const entry = {
    seq: st.seq + 1,
    label: labelOf(label),
    value,
    range: [0, 1],
    consumer: consumerOf(consumer),
    tick: world.time,
  };
  st.seq = entry.seq;
  st.n += 1;
  st.ring.push(entry);
  if (st.ring.length > LEDGER_CAP) st.ring.splice(0, st.ring.length - LEDGER_CAP);
  addCount(st.counts, entry.label, 1);
  return entry;
}
export function recordRoll(world, label, value, consumer) {
  return recordInto(world, rollState(world), label, value, consumer);
}
function restoreEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  return {
    seq: intOf(entry.seq, 0),
    label: labelOf(entry.label),
    value: numOf(entry.value, 0),
    range: [0, 1],
    consumer: consumerOf(entry.consumer),
    tick: numOf(entry.tick, 0),
  };
}
function restoreInto(st, source) {
  const src = source && typeof source === 'object' ? source : {};
  clearInto(st);
  const ring = Array.isArray(src.ring) ? src.ring : Array.isArray(src.entries) ? src.entries : [];
  st.ring = ring.slice(-LEDGER_CAP).map(restoreEntry).filter(Boolean);
  if (src.counts && typeof src.counts === 'object' && !Array.isArray(src.counts)) {
    for (const key of Object.keys(src.counts)) {
      const count = intOf(src.counts[key], 0);
      if (count > 0) addCount(st.counts, labelOf(key), count);
    }
  } else {
    for (const entry of st.ring) addCount(st.counts, entry.label, 1);
  }
  let maxSeq = 0;
  for (const entry of st.ring) if (entry.seq > maxSeq) maxSeq = entry.seq;
  st.n = intOf(src.n, st.ring.length);
  st.seq = Math.max(intOf(src.seq, Math.max(st.n, maxSeq)), maxSeq);
}
export function createScript(values = []) {
  if (!Array.isArray(values)) throw new TypeError('roll-ledger: createScript expects an array');
  const list = values.slice();
  let i = 0;
  function take(label) {
    if (i >= list.length) {
      const at = label ? ` for ${labelOf(label)}` : '';
      throw new Error(`roll-ledger: script exhausted after ${list.length} value(s)${at}`);
    }
    return list[i++];
  }
  take.take = take;
  take.next = take;
  take.remaining = () => list.length - i;
  take.reset = () => {
    i = 0;
  };
  take.exhausted = () => i >= list.length;
  take.used = () => i;
  take.peek = () => list[i];
  Object.defineProperties(take, {
    index: { get: () => i, enumerable: true },
    size: { get: () => list.length, enumerable: true },
    values: { get: () => list.slice(), enumerable: true },
  });
  return take;
}
function toScript(values) {
  if (typeof values === 'function' && typeof values.take === 'function' && typeof values.remaining === 'function') return values;
  if (!Array.isArray(values)) throw new TypeError('roll-ledger: setScript expects an array or createScript result');
  return createScript(values);
}
function makeLedger(st) {
  return {
    get n() {
      return st.n;
    },
    get counts() {
      return copyCounts(st.counts);
    },
    tail(limit = LEDGER_CAP) {
      return tailOf(st, limit);
    },
    clear() {
      clearInto(st);
    },
    state() {
      return { seq: st.seq, n: st.n, ring: st.ring.map(cloneEntry), counts: copyCounts(st.counts) };
    },
    restore(state) {
      restoreInto(st, state);
    },
    setScript(values) {
      if (values == null) {
        st.script = null;
        return;
      }
      st.script = toScript(values);
    },
    scriptRemaining() {
      return st.script ? st.script.remaining() : 0;
    },
    resetScript() {
      st.script = null;
    },
  };
}
export function ledgerOf(world) {
  const st = rollState(world);
  if (!st.api) st.api = makeLedger(st);
  return st.api;
}
function install(world) {
  const st = rollState(world);
  if (st.wrapper && world.roll === st.wrapper) return st;
  const fallback = function defaultRoll(label, source) {
    if (typeof source === 'function') return source.call(world);
    if (source && typeof source.next === 'function') return source.next();
    if (typeof world.rand === 'function') return world.rand();
    throw new Error('roll-ledger: no roll source available');
  };
  const original = typeof world.roll === 'function' ? world.roll : fallback;
  st.original = original;
  const wrapper = function roll(label, source, consumer) {
    const state = rollState(world);
    const clean = labelOf(label);
    const value = state.script ? state.script(clean) : original.call(world, label, source, consumer);
    recordInto(world, state, clean, value, consumer);
    return value;
  };
  st.wrapper = wrapper;
  world.roll = wrapper;
  return st;
}
export function init(world) {
  install(world);
}
function isEvent(ev, name) {
  if (ev === name) return true;
  if (!ev || typeof ev !== 'object') return false;
  for (const key of EVENT_KEYS) if (ev[key] === name) return true;
  return false;
}
export function onEvent(world, ev) {
  // Duel start resets ring and counts together; duelEnd leaves the tail intact.
  if (isEvent(ev, 'duelStart')) clearInto(rollState(world));
}
function snapshotCounts(st) {
  // Counts are per-fight (duelStart resets them with the ring); values and tail are never exposed.
  const entries = Object.keys(st.counts).map(label => [label, st.counts[label]]);
  entries.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const accepted = [];
  const counts = {};
  for (const [label, count] of entries) {
    const next = {};
    for (const [key, value] of accepted) setOwn(next, key, value);
    setOwn(next, label, count);
    if (utf8Bytes(JSON.stringify({ n: st.n, counts: next })) > MAX_SNAPSHOT_BYTES) break;
    accepted.push([label, count]);
    setOwn(counts, label, count);
  }
  return { n: st.n, counts };
}
export function snapshot(world, _p = null) {
  if (!world || !world.opts || world.opts.rollLedger !== true) return undefined;
  return snapshotCounts(rollState(world));
}
function pushText(world, p, text) {
  if (!Array.isArray(world.fx)) world.fx = [];
  const pid = p && p.id != null ? p.id : null;
  world.fx.push({ k: 'txt', t: 'txt', pid, p: pid, s: text, consumer: 'roll-ledger' });
}
export function input(world, p, msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.op === 'reset') {
    ledgerOf(world).clear();
    return;
  }
  if (msg.op !== 'tail') return;
  const rows = ledgerOf(world).tail(4);
  const text = rows.length === 0 ? 'Rolls: none' : `Rolls: ${rows.map(r => `${r.label}=${r.value}`).join(' ')}`;
  pushText(world, p, text);
}
export default { id: 'roll-ledger', on: true, init, input, snapshot, onEvent };
