// @source emerald-controls.js 7-138

/** Minimum seconds between two accepted dodge requests from one player. */
export const DODGE_GUARD = 0.25;

/** Windup/landing buffer tuning: commit window, buffer life, landing grace, boundary grace. */
export const WINDUP = Object.freeze({
  commit: 0.14,
  buffer: 0.18,
  landing: 0.22,
  ppGrace: 0.08,
});

/** Steady-aim tuning: charge cap, snap threshold in seconds, snap range in px. */
export const STEADY = Object.freeze({
  max: 1,
  need: 0.5,
  range: 420,
});

/** Maximum number of human rows emitted in one snapshot. */
export const MAX_ROWS = 8;

/** Player-facing text lines, kept together so the client can mirror them. */
export const MSG = Object.freeze({
  busy: () => 'Not now.',
  cooling: sec => `Dodge recharging (${sec}s)`,
  early: () => 'Hold longer to steady aim.',
  steady: () => 'Steady shot!',
  quick: () => 'Quick cast',
  empty: () => 'No move in that slot.',
  bad: () => 'Unknown control.',
  windup: () => 'Wind-up committed.',
  buffered: () => 'Move buffered.',
  landing: () => 'Landing dodge!',
});

// Per-world state keyed by the world object. `aim` holds the in-progress
// hold-to-aim record `{ slot, t }`; `guard` holds the last accepted dodge
// request time used to rate-limit duplicate dodges; `windup` holds pending
// windup/buffer records; `landing` remembers roll end times; `prevUse` tracks
// the previous attack slot for press edge detection.
export const S = new WeakMap();

// Returns the per-world state record, creating it on first use.
export function stateOf(world) {
  let st = S.get(world);
  if (!st) {
    st = { aim: new Map(), guard: new Map(), windup: new Map(), landing: new Map(), prevUse: new Map() };
    S.set(world, st);
  }
  return st;
}

// Humans are real player entities; wilds, NPC trainers and bots never drive
// the emerald controls.
export function isHuman(p) {
  return !!p && !p.wild && !p.npc && !p.bot;
}

// Resolves the authoritative player entity from the world map when possible,
// falling back to the passed entity for minimal test worlds.
export function actor(world, p) {
  return world?.players?.get?.(p?.id) || p;
}

// Busy mirrors movement.js's stun/status set, extended with the roll and
// dash windows so a dodge or a move cannot start mid-animation.
export function isBusy(p) {
  if (!p) return false;
  return p.stun > 0 || p.status === 'sleep' || p.status === 'freeze' || p.roll > 0 || p.dash > 0;
}

// Validates a 0..3 move slot index from untrusted input.
export function slotOf(value) {
  return Number.isInteger(value) && value >= 0 && value < 4 ? value : -1;
}

// Pure slot reader for windup/buffer values; accepts a raw slot, a player's
// use field or a message-like object with a `slot` property.
export function readSlot(v) {
  if (v && typeof v === 'object') v = v.slot;
  return slotOf(v);
}

// Windup behavior is opt-in per world and only applies to living humans.
export function isWindupArmed(world, p) {
  return world?.opts?.windupInput === true && isHuman(p) && !p.dead;
}

export function hasCoords(q) {
  return !!q && Number.isFinite(q.x) && Number.isFinite(q.y);
}

// Queues a personal text line on world.fx (push only; never touches the RNG).
export function pushTxt(world, id, s) {
  if (!Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id, s });
}

// Iterates players safely even when a partial fake world has no Map yet.
export function playerValues(world) {
  const players = world?.players;
  if (!players || typeof players.values !== 'function') return [];
  return players.values();
}

// Rounds to one decimal for cooldown lines and snapshot fields alike.
export function round1(value) {
  return Math.round(value * 10) / 10;
}

// Reads a dodge direction from the message and normalizes it to a unit
// vector. Missing, non-finite or zero-length input yields null so the caller
// can answer with the bad-control line without touching dodge state.
export function readDirection(msg) {
  const rawX = Number(msg.dx);
  const rawY = Number(msg.dy);
  if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) return null;
  if (rawX === 0 && rawY === 0) return null;
  const len = Math.hypot(rawX, rawY);
  if (!(len > 0)) return null;
  return { ix: rawX / len, iy: rawY / len };
}

// True while the per-player guard window from the previous accepted dodge is
// still open. A missing record means the player may dodge immediately.
export function guardOpen(st, id, now) {
  const last = st.guard.get(id);
  if (last == null) return true;
  return now - last >= DODGE_GUARD;
}

// Duel brackets, battle royale and finished worlds keep action controls off;
// players still get the busy line so the client can explain the rejection.
export function isLocked(world, me) {
  return !!(world.over || world.mode === 'br' || me.duel);
}

// Cooldown lines round up to the next tenth so they never show a ready-looking
// zero while the timer still blocks input.
export function coolingText(sec) {
  return MSG.cooling(Math.ceil(sec * 10) / 10);
}

export function pushCooling(world, me, sec) {
  pushTxt(world, me.id, coolingText(sec));
}
