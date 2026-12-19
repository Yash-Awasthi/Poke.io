const STATES = new WeakMap();

export const RHYTHM = Object.freeze({
  open: 0.35,
  step: 0.05,
  max: 0.45,
  crit: 0.05,
  stale: 0.35,
  chainWin: 1.5,
  chainAnnounce: 4,
  best: 4,
});

const STREAK_TTL = 2.5;
const ANNOUNCE_COOLDOWN = 6;
const SNAPSHOT_MAX = 8;
const SNAPSHOT_N_CAP = 6;

export function hitCap(prevN, crit, stale) {
  if (stale) return RHYTHM.stale;
  const n = Math.max(0, Math.min(RHYTHM.best, prevN | 0));
  return Math.min(RHYTHM.max, RHYTHM.open + RHYTHM.step * n + (crit ? RHYTHM.crit : 0));
}

function isObject(value) {
  return value !== null && (typeof value === 'object' || typeof value === 'function');
}

function freshState() {
  return { streak: Object.create(null) };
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

function hasValidId(p) {
  return !!p && Number.isFinite(p.id);
}

function isHuman(p) {
  return !!p && !p.bot && !p.wild && !p.boss && !p.npc;
}

function pushFx(world, ev) {
  if (isObject(world) && Array.isArray(world.fx)) world.fx.push(ev);
}

function playerFor(world, id) {
  const players = world.players;
  return players && typeof players.get === 'function' ? players.get(id) : null;
}

function labelFor(world, p) {
  if (typeof world.label === 'function') return world.label(p);
  return p.name;
}

function init(world) {
  if (!isObject(world)) return;
  STATES.set(world, freshState());
}

function playerTick(world, p, dt) {
  const state = stateFor(world);
  if (!state) return;
  const now = world.time;
  if (!Number.isFinite(now)) return;
  const streak = state.streak;
  for (const key of Object.keys(streak)) {
    const entry = streak[key];
    if (!entry || now - entry.t > STREAK_TTL) delete streak[key];
  }
}

function input(world, p, msg) {
  if (msg?.act !== 'reset') return;
  if (!hasValidId(p)) return;
  const state = stateFor(world);
  if (!state) return;
  delete state.streak[p.id];
  pushFx(world, { k: 'txt', id: p.id, s: 'Rhythm reset' });
}

function addSnapshotEntry(v, seen, p, streak) {
  if (!hasValidId(p) || !isHuman(p)) return;
  const key = String(p.id);
  if (seen.has(key)) return;
  const entry = streak[p.id];
  if (!entry) return;
  const n = Math.max(0, Math.min(SNAPSHOT_N_CAP, entry.n | 0));
  if (n < 2) return;
  v[key] = { n, a: 1 };
  seen.add(key);
}

function snapshot(world, p) {
  const v = {};
  const state = stateFor(world);
  if (!state) return { v };
  const seen = new Set();
  const players = world.players;
  if (players && typeof players.values === 'function') {
    for (const player of players.values()) {
      if (Object.keys(v).length >= SNAPSHOT_MAX) break;
      addSnapshotEntry(v, seen, player, state.streak);
    }
  }
  if (Object.keys(v).length < SNAPSHOT_MAX) addSnapshotEntry(v, seen, p, state.streak);
  return { v };
}

function onEvent(world, ev) {
  if (!isObject(world) || !ev) return;
  const state = stateFor(world);
  if (!state) return;
  const streak = state.streak;
  if (ev.k === 'dmg') {
    if (!(ev.by > 0)) return;
    const cb = ev.cb | 0;
    if (cb < 2) return;
    const existing = streak[ev.by];
    const entry = { n: cb, t: world.time, tg: ev.id, said: existing?.said || 0 };
    streak[ev.by] = entry;
    if (cb < RHYTHM.chainAnnounce) return;
    if (!(world.time - entry.said > ANNOUNCE_COOLDOWN)) return;
    entry.said = world.time;
    const a = playerFor(world, ev.by);
    if (!isHuman(a)) return;
    pushFx(world, { k: 'feed', s: labelFor(world, a) + ' found the rhythm! (' + cb + ' hits)' });
    return;
  }
  if (ev.k === 'ko') {
    if (ev.id !== undefined && ev.id !== null) delete streak[ev.id];
    if (ev.by) delete streak[ev.by];
  }
}

export default {
  id: 'fight-rhythm',
  on: true,
  init,
  playerTick,
  input,
  snapshot,
  onEvent,
};
