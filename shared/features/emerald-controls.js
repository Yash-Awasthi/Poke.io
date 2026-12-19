// Emerald controls: directional dodge rolls and hold-to-aim steady shots.
// Input arrives as `{ f: 'emerald-controls', op: 'dodge', dx, dy }` or
// `{ f: 'emerald-controls', op: 'hold', on, slot }`. Movement itself stays
// owned by movement.js: this module only seeds `p.dodgeDir` / `p.wantDodge`
// and lets the existing dodge tick consume them on the next step.

/** Minimum seconds between two accepted dodge requests from one player. */
export const DODGE_GUARD = 0.25;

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
  cooling: (sec) => `Dodge recharging (${sec}s)`,
  early: () => 'Hold longer to steady aim.',
  steady: () => 'Steady shot!',
  quick: () => 'Quick cast',
  empty: () => 'No move in that slot.',
  bad: () => 'Unknown control.',
});

// Per-world state keyed by the world object. `aim` holds the in-progress
// hold-to-aim record `{ slot, t }`; `guard` holds the last accepted dodge
// request time used to rate-limit duplicate dodges.
const S = new WeakMap();

// Returns the per-world state record, creating it on first use.
function stateOf(world) {
  let st = S.get(world);
  if (!st) {
    st = { aim: new Map(), guard: new Map() };
    S.set(world, st);
  }
  return st;
}

// Humans are real player entities; wilds, NPC trainers and bots never drive
// the emerald controls.
function isHuman(p) {
  return !!p && !p.wild && !p.npc && !p.bot;
}

// Resolves the authoritative player entity from the world map when possible,
// falling back to the passed entity for minimal test worlds.
function actor(world, p) {
  return world?.players?.get?.(p?.id) || p;
}

// Busy mirrors movement.js's stun/status set, extended with the roll and
// dash windows so a dodge or a move cannot start mid-animation.
function isBusy(p) {
  if (!p) return false;
  return (
    p.stun > 0 ||
    p.status === 'sleep' ||
    p.status === 'freeze' ||
    p.roll > 0 ||
    p.dash > 0
  );
}

// Validates a 0..3 move slot index from untrusted input.
function slotOf(value) {
  return Number.isInteger(value) && value >= 0 && value < 4 ? value : -1;
}

function hasCoords(q) {
  return !!q && Number.isFinite(q.x) && Number.isFinite(q.y);
}

// Queues a personal text line on world.fx (push only; never touches the RNG).
function pushTxt(world, id, s) {
  if (!Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id, s });
}

// Iterates players safely even when a partial fake world has no Map yet.
function playerValues(world) {
  const players = world?.players;
  if (!players || typeof players.values !== 'function') return [];
  return players.values();
}

// Rounds to one decimal for cooldown lines and snapshot fields alike.
function round1(value) {
  return Math.round(value * 10) / 10;
}

// Reads a dodge direction from the message and normalizes it to a unit
// vector. Missing, non-finite or zero-length input yields null so the caller
// can answer with the bad-control line without touching dodge state.
function readDirection(msg) {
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
function guardOpen(st, id, now) {
  const last = st.guard.get(id);
  if (last == null) return true;
  return now - last >= DODGE_GUARD;
}

// Duel brackets, battle royale and finished worlds keep action controls off;
// players still get the busy line so the client can explain the rejection.
function isLocked(world, me) {
  return !!(world.over || world.mode === 'br' || me.duel);
}

// Cooldown lines round up to the next tenth so they never show a ready-looking
// zero while the timer still blocks input.
function coolingText(sec) {
  return MSG.cooling(Math.ceil(sec * 10) / 10);
}

function pushCooling(world, me, sec) {
  pushTxt(world, me.id, coolingText(sec));
}

// Nearest living non-self player within steady range, including the target's
// body radius. Distances are exact ties broken by the smaller player id so the
// choice stays deterministic across hosts.
// Range check from the caster, including the target's body radius. Returns
// the raw distance or -1 when the target is out of reach.
function withinSteadyRange(me, q) {
  if (!hasCoords(q)) return false;
  const d = Math.hypot(q.x - me.x, q.y - me.y);
  return d <= STEADY.range + (q.r || 0) ? d : -1;
}

function tieBreak(q, best) {
  if (!best) return true;
  return Number(q.id) < Number(best.id);
}

// Scans the world for the nearest living non-self player, ties going to the
// smaller id. Targets outside STEADY.range (plus their radius) are skipped.
function nearestTarget(world, me) {
  if (!hasCoords(me)) return null;
  let best = null;
  let bestD = Infinity;
  for (const q of playerValues(world)) {
    if (!q || q === me || q.dead) continue;
    const d = withinSteadyRange(me, q);
    if (d < 0) continue;
    if (d < bestD || (d === bestD && tieBreak(q, best))) {
      bestD = d;
      best = q;
    }
  }
  if (!best) return null;
  return { x: best.x, y: best.y, d: bestD };
}

// Points the caster at the snapped target and pulls the aim distance into
// the same 60..460 band the regular aim controls use.
function applySnap(me, target) {
  me.aim = Math.atan2(target.y - me.y, target.x - me.x);
  me.ad = Math.min(460, Math.max(60, target.d));
}

// Handles `op: 'dodge'`: normalizes the requested roll direction, enforces the
// guard window and the player's roll cooldown, then arms the movement tick.
function doDodge(world, me, msg, st) {
  const dir = readDirection(msg);
  if (!dir) {
    pushTxt(world, me.id, MSG.bad());
    return;
  }

  const now = Number.isFinite(world.time) ? world.time : 0;
  if (!guardOpen(st, me.id, now)) return;

  // A roll that is still recharging does not arm the pending dodge; the
  // movement tick would otherwise swallow the request silently.
  if (me.dodgeCd > 0) {
    pushCooling(world, me, me.dodgeCd);
    return;
  }

  st.guard.set(me.id, now);
  me.dodgeDir = { ix: dir.ix, iy: dir.iy };
  me.wantDodge = true;
}

// Handles the press half of `op: 'hold'`: remembers the slot and zeroes the
// charge accumulator for that player.
function holdStart(world, me, msg, st) {
  const slot = slotOf(msg.slot);
  if (slot < 0) {
    pushTxt(world, me.id, MSG.empty());
    return;
  }
  // A fresh hold always restarts the charge, even if a previous record was
  // left behind by a dropped release message.
  st.aim.set(me.id, { slot, t: 0 });
}

// Resolves which move slot a release refers to: an explicit valid slot on the
// release message wins, otherwise the slot remembered from the press.
function releaseSlot(msg, rec) {
  const asked = slotOf(msg.slot);
  if (asked >= 0) return asked;
  return rec ? rec.slot : -1;
}

// True when the move slot holds a real move id on a player with a move list.
function slotReady(me, slot) {
  if (slot < 0) return false;
  if (!Array.isArray(me.moves)) return false;
  return !!me.moves[slot];
}

// Handles the release half of `op: 'hold'`: validates the slot, honors busy
// and cooldown gates, snaps aim only on a full steady charge, then casts the
// move through world.useMove and reports steady vs quick in the fx text.
function holdRelease(world, me, msg, st) {
  const rec = st.aim.get(me.id);
  st.aim.delete(me.id);

  const slot = releaseSlot(msg, rec);
  if (!slotReady(me, slot)) {
    pushTxt(world, me.id, MSG.empty());
    return;
  }

  if (isBusy(me)) {
    pushTxt(world, me.id, MSG.busy());
    return;
  }

  const cd = me.cd?.[slot] ?? 0;
  if (cd > 0) {
    pushCooling(world, me, me.cd[slot] || 0);
    return;
  }

  const charge = rec ? rec.t : 0;
  const charged = charge >= STEADY.need;
  if (charged) {
    const target = nearestTarget(world, me);
    if (target) applySnap(me, target);
  }

  if (typeof world.useMove === 'function') world.useMove(me, slot);
  pushTxt(world, me.id, charged ? MSG.steady() : MSG.quick());
}

function readHoldOn(msg) {
  return msg.on === 1 || msg.on === true || msg.on === 'on';
}

function doHold(world, me, msg, st) {
  if (readHoldOn(msg)) holdStart(world, me, msg, st);
  else holdRelease(world, me, msg, st);
}

// Entry point for `{ f: 'emerald-controls', ... }` messages. Malformed
// envelopes, non-human senders and dead players are ignored without throwing;
// every other rejection answers the sender with a text line in world.fx.
export function input(world, p, msg) {
  if (!world || !msg || typeof msg !== 'object') return;
  const me = actor(world, p);
  if (!isHuman(me) || me.dead || me.id == null) return;

  if (isLocked(world, me)) {
    pushTxt(world, me.id, MSG.busy());
    return;
  }

  const st = stateOf(world);
  if (msg.op === 'dodge') doDodge(world, me, msg, st);
  else if (msg.op === 'hold') doHold(world, me, msg, st);
  else pushTxt(world, me.id, MSG.bad());
}

// Advances hold-to-aim charge up to one second while the holder can act.
export function playerTick(world, p, dt) {
  if (!world || !p || p.id == null) return;
  if (!(dt > 0)) return;
  const st = S.get(world);
  if (!st) return;
  const rec = st.aim.get(p.id);
  if (!rec) return;
  // Charge only advances while the holder is alive, human and free to act;
  // dying or getting stunned freezes the charge without decaying it.
  if (!isHuman(p) || p.dead || isBusy(p)) return;
  rec.t = Math.min(STEADY.max, rec.t + dt);
}

function pruneKeys(map, players) {
  for (const key of map.keys()) {
    if (!players.has(key)) map.delete(key);
  }
}

// Drops records for players that have left the world so the maps stay bounded.
export function tick(world, dt) {
  if (!world || !(world.players instanceof Map)) return;
  const st = S.get(world);
  if (!st) return;
  pruneKeys(st.aim, world.players);
  pruneKeys(st.guard, world.players);
}

// One snapshot row: [dodge ready, charge seconds, holding flag, cooldown].
function rowFor(st, q) {
  const rec = st ? st.aim.get(q.id) : null;
  const cd = q.dodgeCd || 0;
  const dodgeReady = q.dodgeCd <= 0 ? 1 : 0;
  const charge = round1(rec?.t || 0);
  const holding = st && st.aim.has(q.id) ? 1 : 0;
  const cooldown = round1(Math.max(0, cd));
  return [dodgeReady, charge, holding, cooldown];
}

// Collects living humans from the world map in deterministic id order so the
// MAX_ROWS cap always keeps the same players.
function collectHumans(world) {
  const rows = [];
  for (const q of playerValues(world)) {
    if (!isHuman(q) || q.dead || q.id == null) continue;
    rows.push(q);
  }
  rows.sort((a, b) => Number(a.id) - Number(b.id));
  return rows;
}

// Emits per-human control rows keyed by player id, sorted by id and capped at
// MAX_ROWS: [dodge ready, charge seconds, holding flag, cooldown seconds].
export function snapshot(world, p) {
  const out = {};
  const players = world?.players;
  if (!players || typeof players.values !== 'function') return { p: out };

  const st = S.get(world);
  const rows = collectHumans(world);
  const cap = Math.min(rows.length, MAX_ROWS);
  for (let i = 0; i < cap; i++) {
    const q = rows[i];
    out[q.id] = rowFor(st, q);
  }
  return { p: out };
}

export default { id: 'emerald-controls', on: true, input, playerTick, tick, snapshot };
