// Team Relay: a shared team-battle momentum feature.
//
// While a Team battle is running (world.teamsOn === true) each side, Red and
// Blue, builds relay momentum from the actions of its human members:
//   - every KO credited to a team human    +2 relay points
//   - every orb pickup by a team human     +1 relay point
//   - every site discovery by a team human +2 relay points
// Bots, wilds and NPCs never generate relay points.
//
// When a side reaches RELAY.threshold (12) points the spent points are
// exchanged for a team surge:
//   - every living human teammate on that side heals 12% of max HP (clamped),
//   - gains +1 bond through world.gainBond when available,
//   - receives one 'e' orb at their feet through world.spawnOrb when available,
//   - gets a personal txt line and the feed posts a global surge line.
// The side's surge counter increments and play continues from the leftover
// points. Multiple surges from one event are capped by surgeMaxPerEvent.
//
// State is stored per world in a WeakMap and persists for the whole team
// battle. The feature draws zero world RNG, uses no clocks and no DOM. It only
// reacts to fx events already emitted by the world tick, so it works the same
// in offline and LAN worlds. In any non-team mode (teamsOn false) nothing is
// scored and the snapshot fragment is omitted.
//
// Exports:
//   default { id: 'team-relay', on: true, init, tick, input, onEvent, snapshot }
//   RELAY, MSG, stateOf, isHuman, isParticipant, resolveSurges, applySurge

import { TEAMS, TEAM_NAMES } from '../rules.js';

export const RELAY = Object.freeze({
  threshold: 12,
  ko: 2,
  pick: 1,
  disc: 2,
  healFrac: 0.12,
  bond: 1,
  orb: 'e',
  orbDx: 26,
  rowCap: 8,
  surgeMaxPerEvent: 3,
});

export const MSG = Object.freeze({
  inspect: (red, blue) =>
    `Team relay: Red ${red[0]}/${RELAY.threshold} (${red[1]} surges) | Blue ${blue[0]}/${RELAY.threshold} (${blue[1]} surges)`,
  surge: team => `${team} team surge! +12% HP, +1 bond, EXP orb.`,
  feed: (team, n) => `${team} team surge! (${n} this battle)`,
  off: () => 'Team Relay only runs in Team battle mode.',
  bad: () => 'Not now.',
});

// Per-world relay ledger: { red: { pts, surges }, blue: { pts, surges }, lastEventT }.
const S = new WeakMap();

// ---------------------------------------------------------------------------
// Ledger and world access
// ---------------------------------------------------------------------------

// Fresh blank ledger with both sides at zero and no surge recorded yet.
function blankState() {
  return {
    red: { pts: 0, surges: 0 },
    blue: { pts: 0, surges: 0 },
    lastEventT: 0,
  };
}

// Return the ledger for world, creating it lazily on first use. A missing or
// non-object world gets a detached blank ledger so callers never throw.
export function stateOf(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return blankState();
  let st = S.get(world);
  if (!st) {
    st = blankState();
    S.set(world, st);
  }
  return st;
}

// True when team is one of the known sides (Red or Blue).
function isSide(team) {
  return TEAMS.includes(team);
}

// True when a side's ledger object exists and is readable.
function sideOf(st, team) {
  if (!st || !isSide(team)) return null;
  const side = st[team];
  return side && typeof side === 'object' ? side : null;
}

// Snapshot the world's players into an array without assuming a Map; missing
// or odd player containers yield an empty list instead of throwing.
function playersOf(world) {
  const players = world && world.players;
  if (!players) return [];
  if (Array.isArray(players)) return players;
  if (typeof players.values === 'function') return Array.from(players.values());
  if (typeof players[Symbol.iterator] === 'function') return Array.from(players);
  return [];
}

// Look up a player by id through world.players.get when that method exists.
function getPlayer(world, id) {
  const players = world && world.players;
  if (!players || typeof players.get !== 'function') return undefined;
  return players.get(id);
}

// ---------------------------------------------------------------------------
// Participant rules
// ---------------------------------------------------------------------------

// A human trainer: not a bot, not a wild creature and not an NPC.
export function isHuman(p) {
  return !!p && !p.bot && !p.wild && !p.npc;
}

// A living, non-wild, non-NPC entity assigned to Red or Blue. Bots on a side
// are participants for targeting but are excluded from scoring by isScorer.
export function isParticipant(world, p) {
  return !!p && !p.wild && !p.npc && !p.dead && isSide(p.team);
}

// Only human participants generate relay points; bots and wilds do not.
function isScorer(world, p) {
  return isParticipant(world, p) && isHuman(p);
}

// A player who cannot act on Team Relay input: missing, bot, wild, NPC or dead.
function isBlocked(me) {
  return !me || me.bot || me.wild || me.npc || me.dead;
}

// Human members of a side. With livingOnly the dead are skipped; otherwise
// every human trainer assigned to the side is returned (used for roster counts).
function sideHumans(world, team, livingOnly) {
  const out = [];
  if (!isSide(team)) return out;
  for (const p of playersOf(world)) {
    if (!isHuman(p) || p.team !== team) continue;
    if (livingOnly && p.dead) continue;
    out.push(p);
  }
  return out;
}

// Count the human trainers assigned to a side and how many are still standing.
function tallySide(world, team) {
  let members = 0;
  let alive = 0;
  for (const p of playersOf(world)) {
    if (!isHuman(p) || p.team !== team) continue;
    members += 1;
    if (!p.dead) alive += 1;
  }
  return { members, alive };
}

// Team Relay only runs during an active, non-battle-royale team battle.
function active(world) {
  return !!(world && world.teamsOn && !world.over && world.mode !== 'br');
}

// ---------------------------------------------------------------------------
// Safe fx helpers
// ---------------------------------------------------------------------------

// Safe fx push: tolerate a world or fx list that is missing or malformed.
function pushFx(world, ev) {
  const fx = world && world.fx;
  if (fx && typeof fx.push === 'function') fx.push(ev);
}

// Personal txt line addressed to one player.
function pushTxt(world, id, s) {
  pushFx(world, { k: 'txt', id, s });
}

// Global feed line with no coordinates so every client shows it.
function pushFeed(world, s) {
  pushFx(world, { k: 'feed', s });
}

// ---------------------------------------------------------------------------
// Compact counters
// ---------------------------------------------------------------------------

// Coerce a counter to a non-negative integer capped at 9999 for compact snaps.
function clampInt(v) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n < 0) return 0;
  return n > 9999 ? 9999 : n;
}

// Two-entry snapshot row for one side: [points, surges], both clamped ints.
function sideRow(side) {
  return [clampInt(side.pts), clampInt(side.surges)];
}

// ---------------------------------------------------------------------------
// Lifecycle hooks
// ---------------------------------------------------------------------------

// Lazily create the blank ledger only while Team battle mode is on.
export function init(world) {
  if (!world || !world.teamsOn) return;
  stateOf(world);
}

// Team Relay is event driven. The tick hook only keeps the feature warm and
// never rolls RNG; scoring happens in onEvent as the world emits fx events.
export function tick(world, dt) {
  if (!active(world)) return;
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

// Credit relay points to the actor's side and remember when the last scoring
// event landed. Returns the team name so the caller can resolve surges, or
// null when the actor is not on a valid side.
function addPoints(world, st, actor, amount) {
  const team = actor.team;
  const side = sideOf(st, team);
  if (!side) return null;
  side.pts += amount;
  if (typeof world.time === 'number' && Number.isFinite(world.time)) st.lastEventT = world.time;
  return team;
}

// Score a KO event: ev.by names the killer. Any target counts, wild or player,
// and the killer must be a living human participant on a side.
function scoreKo(world, st, ev) {
  if (!Number.isFinite(ev.by) || ev.by <= 0) return null;
  const actor = getPlayer(world, ev.by);
  if (!isScorer(world, actor)) return null;
  return addPoints(world, st, actor, RELAY.ko);
}

// Score a pickup or discovery event: ev.id names the acting player, who must
// be a living human participant on a side.
function scoreActor(world, st, ev, amount) {
  if (!Number.isFinite(ev.id) || ev.id <= 0) return null;
  const actor = getPlayer(world, ev.id);
  if (!isScorer(world, actor)) return null;
  return addPoints(world, st, actor, amount);
}

// Convert fx events into relay points. Only three kinds score:
//   ko   -> ev.by is the killer's player id
//   pick -> ev.id is the player who picked up an orb
//   disc -> ev.id is the player who discovered a site
// Anything else, including fake or partial events, is ignored without throwing.
export function onEvent(world, ev) {
  if (!active(world) || !ev || typeof ev !== 'object') return;
  const st = stateOf(world);
  let team = null;
  if (ev.k === 'ko') team = scoreKo(world, st, ev);
  else if (ev.k === 'pick') team = scoreActor(world, st, ev, RELAY.pick);
  else if (ev.k === 'disc') team = scoreActor(world, st, ev, RELAY.disc);
  else return;
  if (team) resolveSurges(world, st, team);
}

// ---------------------------------------------------------------------------
// Surges
// ---------------------------------------------------------------------------

// Spend banked points on team surges. Runs at most RELAY.surgeMaxPerEvent times
// per event; each iteration subtracts the threshold, increments the side's
// surge counter and applies one surge to the living human teammates.
export function resolveSurges(world, st, team) {
  const side = sideOf(st, team);
  if (!side) return 0;
  let spent = 0;
  while (spent < RELAY.surgeMaxPerEvent && side.pts >= RELAY.threshold) {
    side.pts -= RELAY.threshold;
    side.surges += 1;
    spent += 1;
    applySurge(world, st, team);
  }
  return spent;
}

// Heal one living human teammate by 12% of max HP, clamped to current max HP.
// Players without a positive max HP are left untouched.
function healPlayer(q) {
  if (!(q.mh > 0)) return;
  q.hp = Math.min(q.mh, q.hp + q.mh * RELAY.healFrac);
}

// Grant one bond through world.gainBond when the world exposes that helper.
function boostBond(world, q) {
  if (typeof world.gainBond === 'function') world.gainBond(q, RELAY.bond);
}

// Place one 'e' orb at the player's feet (slightly to the right) through
// world.spawnOrb when the world exposes that helper.
function dropOrb(world, q) {
  if (typeof world.spawnOrb !== 'function') return;
  const x = Math.round(q.x) + RELAY.orbDx;
  const y = Math.round(q.y);
  world.spawnOrb(RELAY.orb, x, y, 1);
}

// Apply one team surge to a side: heal every living human on that side by 12%
// of max HP, grant +1 bond and one 'e' orb at their feet, and send a personal
// txt to each. The feed then announces the surge with the side's cumulative
// surge count. An empty side keeps the spent points and surge counter but gets
// no per-player rewards, so an empty side cannot be farmed for orbs or heals.
export function applySurge(world, st, team) {
  const side = sideOf(st, team);
  if (!side) return;
  const name = TEAM_NAMES[team] || team;
  const targets = sideHumans(world, team, true);
  for (const q of targets) {
    healPlayer(q);
    boostBond(world, q);
    dropOrb(world, q);
    pushTxt(world, q.id, MSG.surge(name));
  }
  pushFeed(world, MSG.feed(name, side.surges));
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

// Resolve the txt recipient id for the "Not now." reply when the acting player
// is blocked or missing. Falls back to the message sender id, then zero.
function fallbackId(me, p) {
  if (me && me.id != null) return me.id;
  if (p && p.id != null) return p.id;
  return 0;
}

// Handle 'team-relay' input messages. The only op is 'inspect', which sends a
// personal txt narrating both sides' current points and surge counts. A dead,
// missing or non-human player gets the "Not now." line; in non-team modes a
// valid human is told Team Relay only runs in Team battle mode. Malformed
// messages and unknown ops are ignored silently.
export function input(world, p, msg) {
  if (!world || !msg || typeof msg !== 'object') return;
  if (msg.op !== 'inspect') return;

  const me = getPlayer(world, p?.id) || null;
  if (isBlocked(me)) {
    pushTxt(world, fallbackId(me, p), MSG.bad());
    return;
  }

  if (!world.teamsOn) {
    pushTxt(world, me.id, MSG.off());
    return;
  }

  const st = stateOf(world);
  const red = [st.red.pts, st.red.surges];
  const blue = [st.blue.pts, st.blue.surges];
  pushTxt(world, me.id, MSG.inspect(red, blue));
}

// ---------------------------------------------------------------------------
// Snapshot
// ---------------------------------------------------------------------------

// Snapshot fragment for clients: { r: [redPts, redSurges, bluePts, blueSurges],
// n: [redMembers, redAlive, blueMembers, blueAlive], th }. Members count every
// human trainer assigned to a side; alive counts those still standing. Returns
// undefined in non-team modes and whenever there are no human side members and
// no points or surges recorded, so legacy snapshots stay untouched.
export function snapshot(world) {
  if (!world || !world.teamsOn) return undefined;
  const st = stateOf(world);

  const red = tallySide(world, 'red');
  const blue = tallySide(world, 'blue');
  const r = [...sideRow(st.red), ...sideRow(st.blue)];
  const n = [clampInt(red.members), clampInt(red.alive), clampInt(blue.members), clampInt(blue.alive)];

  const hasMembers = n[0] + n[2] > 0;
  const hasLedger = r[0] + r[1] + r[2] + r[3] > 0;
  if (!hasMembers && !hasLedger) return undefined;

  return { r, n, th: RELAY.threshold };
}

export default { id: 'team-relay', on: true, init, tick, input, onEvent, snapshot };
