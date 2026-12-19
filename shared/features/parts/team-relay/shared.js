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

import { TEAMS } from '../../../rules.js';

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
  inspect: (red, blue) => `Team relay: Red ${red[0]}/${RELAY.threshold} (${red[1]} surges) | Blue ${blue[0]}/${RELAY.threshold} (${blue[1]} surges)`,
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
export function sideOf(st, team) {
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
export function getPlayer(world, id) {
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
export function isScorer(world, p) {
  return isParticipant(world, p) && isHuman(p);
}

// A player who cannot act on Team Relay input: missing, bot, wild, NPC or dead.
export function isBlocked(me) {
  return !me || me.bot || me.wild || me.npc || me.dead;
}

// Human members of a side. With livingOnly the dead are skipped; otherwise
// every human trainer assigned to the side is returned (used for roster counts).
export function sideHumans(world, team, livingOnly) {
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
export function tallySide(world, team) {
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
export function active(world) {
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
export function pushTxt(world, id, s) {
  pushFx(world, { k: 'txt', id, s });
}

// Global feed line with no coordinates so every client shows it.
export function pushFeed(world, s) {
  pushFx(world, { k: 'feed', s });
}

// ---------------------------------------------------------------------------
// Compact counters
// ---------------------------------------------------------------------------

// Coerce a counter to a non-negative integer capped at 9999 for compact snaps.
export function clampInt(v) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n < 0) return 0;
  return n > 9999 ? 9999 : n;
}

// Two-entry snapshot row for one side: [points, surges], both clamped ints.
export function sideRow(side) {
  return [clampInt(side.pts), clampInt(side.surges)];
}

// ---------------------------------------------------------------------------
// Lifecycle hooks
// ---------------------------------------------------------------------------
