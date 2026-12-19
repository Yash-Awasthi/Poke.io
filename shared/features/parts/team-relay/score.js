// Team Relay scoring and surge logic (part of shared/features/team-relay.js).

import { TEAM_NAMES } from '../../../rules.js';
import { RELAY, MSG, stateOf, sideOf, getPlayer, isScorer, sideHumans, active, pushTxt, pushFeed } from './shared.js';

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
