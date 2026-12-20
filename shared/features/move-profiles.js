// move-profiles: real-time move action profiles (wind-up -> active -> recovery) driven by `cast` fx.
//
// Each accepted move cast starts a per-player timeline chosen from its archetype. The snapshot exposes
// one row per living human player (numeric id ascending, capped) shaped as
// [slot, mv, phase, rem10, pct, wind, act, rec], where phase is 'wind' | 'act' | 'rec', pct is overall
// progress 0..100 and rem10 is the remaining timeline in tenths of a second.
//
// Timing contract shared with P2-C (#31), read-only: profileFor(kind, m).wind seconds and the `cast` fx
// fields { id, x, y, a, kind, ty }. This module never emits on the bus, never draws from world.rand,
// never pushes fx and never touches the DOM. Per-world timelines live in a module WeakMap reset by init.

const STATES = new WeakMap();
const MAX_ROWS = 6;
const NAME_MAX = 40;
const TAG_MAX = 16;
const SLOT_MAX = 3;
const PCT_MAX = 100;
const REM10_MAX = 600;
const FALLBACK_WIND = 0.12;
const FALLBACK_ACT = 0.18;

// Archetype rows keyed by profile id; existing move KIND values resolve through KIND_ARCH.
export const PROFILES = Object.freeze({
  melee: Object.freeze({ wind: 0.1, act: 0.14, rec: 0.3 }),
  beam: Object.freeze({ wind: 0.3, act: 0.3, rec: 0.55 }),
  aoe: Object.freeze({ wind: 0.35, act: 0.2, rec: 0.6 }),
  quake: Object.freeze({ wind: 0.45, act: 0.25, rec: 0.7 }),
  rush: Object.freeze({ wind: 0.08, act: 0.16, rec: 0.25 }),
  cone: Object.freeze({ wind: 0.22, act: 0.22, rec: 0.45 }),
  strike: Object.freeze({ wind: 0.16, act: 0.16, rec: 0.32 }),
  zone: Object.freeze({ wind: 0.28, act: 0.18, rec: 0.45 }),
  self: Object.freeze({ wind: 0.08, act: 0.12, rec: 0.2 }),
  heal: Object.freeze({ wind: 0.16, act: 0.12, rec: 0.24 }),
  shield: Object.freeze({ wind: 0.1, act: 0.2, rec: 0.22 }),
  weather: Object.freeze({ wind: 0.25, act: 0.2, rec: 0.4 }),
});

const KIND_ARCH = Object.freeze({
  self: 'self',
  heal: 'heal',
  shield: 'shield',
  weather: 'weather',
  zone: 'zone',
  strike: 'strike',
  aoe: 'aoe',
  quake: 'quake',
  proj: 'rush',
  multi: 'cone',
  beam: 'beam',
  melee: 'melee',
});

// Pure profile lookup: known archetypes return fixed frame durations, unknown kinds use the move-power fallback.
export function profileFor(kind, m) {
  const key = typeof kind === 'string' ? KIND_ARCH[kind] || kind : '';
  const row = typeof key === 'string' && Object.prototype.hasOwnProperty.call(PROFILES, key) ? PROFILES[key] : null;
  if (row) return { wind: row.wind, act: row.act, rec: row.rec };
  return { wind: FALLBACK_WIND, act: FALLBACK_ACT, rec: Math.min(1.2, 0.4 + (m?.p || 50) / 220) };
}

function isObject(v) {
  return v !== null && (typeof v === 'object' || typeof v === 'function');
}

function isHuman(p) {
  return !!p && !p.bot && !p.wild && !p.boss && !p.npc && !p.dead && Number.isFinite(p.id);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function round2(v) {
  return Math.round(v * 100) / 100;
}

function short(v, max) {
  return typeof v === 'string' ? v.slice(0, max) : '';
}

function freshState() {
  return { cast: Object.create(null) };
}

function stateFor(world) {
  if (!isObject(world)) return null;
  let state = STATES.get(world);
  if (!state) {
    state = freshState();
    STATES.set(world, state);
  }
  return state;
}

function init(world) {
  if (!isObject(world)) return;
  STATES.set(world, freshState());
}

function onEvent(world, ev) {
  if (!isObject(world) || !isObject(ev) || ev.k !== 'cast') return;
  const state = stateFor(world);
  if (!state) return;
  if (!Number.isFinite(ev.id) || !Number.isInteger(ev.slot) || ev.slot < 0 || ev.slot > SLOT_MAX) return;
  const kind = short(ev.kind, TAG_MAX);
  const prof = profileFor(kind, null);
  state.cast[String(ev.id)] = {
    slot: ev.slot,
    mv: short(ev.mv, NAME_MAX) || '?',
    kind,
    t0: Number.isFinite(world.time) ? world.time : 0,
    wind: prof.wind,
    act: prof.act,
    rec: prof.rec,
  };
}

function tick(world, dt) {
  if (!isObject(world)) return;
  const state = STATES.get(world);
  if (!state) return;
  const now = world.time;
  if (!Number.isFinite(now)) return;
  const cast = state.cast;
  for (const key of Object.keys(cast)) {
    const e = cast[key];
    if (!e || now - e.t0 >= e.wind + e.act + e.rec) delete cast[key];
  }
}

function snapshot(world, p) {
  if (!isObject(world)) return undefined;
  const state = STATES.get(world);
  if (!state) return undefined;
  const now = world.time;
  if (!Number.isFinite(now)) return undefined;
  const ids = new Set();
  const players = world.players;
  if (players && typeof players.values === 'function') {
    for (const q of players.values()) if (isHuman(q)) ids.add(q.id);
  }
  if (isHuman(p)) ids.add(p.id);
  const live = [];
  for (const id of ids) {
    const e = state.cast[String(id)];
    if (!e) continue;
    const total = e.wind + e.act + e.rec;
    const elapsed = now - e.t0;
    if (elapsed < 0 || elapsed >= total) continue;
    live.push({ id, e, total, elapsed });
  }
  if (!live.length) return undefined;
  live.sort((a, b) => a.id - b.id);
  const out = {};
  for (const { id, e, total, elapsed } of live.slice(0, MAX_ROWS)) {
    const phase = elapsed < e.wind ? 'wind' : elapsed < e.wind + e.act ? 'act' : 'rec';
    const rem10 = clamp(Math.round((total - elapsed) * 10), 0, REM10_MAX);
    const pct = clamp(Math.round((elapsed / total) * 100), 0, PCT_MAX);
    out[String(id)] = [e.slot, e.mv, phase, rem10, pct, round2(e.wind), round2(e.act), round2(e.rec)];
  }
  return { p: out };
}

export default {
  id: 'move-profiles',
  on: true,
  init,
  tick,
  snapshot,
  onEvent,
};
