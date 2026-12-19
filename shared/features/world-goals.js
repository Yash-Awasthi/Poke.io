// 14-2a World goals: shared campaign milestones for every living human.
// Each world with at least one living human runs a seeded three-tier goal chain.
// Contributions come from human knockouts, activity medals or co-op expedition
// clears. Reaching a threshold rewards every living human, records the tier in
// the history and starts the next seeded goal (wrapping into a new cycle after
// tier two). State lives per world in a WeakMap, never on the world object.

import { hash32 } from '../coop.js';

// Frozen tables: contribution kinds, per-tier thresholds by kind column and
// reward parameters. NEEDS columns follow KINDS: kos, medals, coop.
const KINDS = Object.freeze(['kos', 'medals', 'coop']);
const NEEDS = Object.freeze([
  Object.freeze([15, 3, 1]),
  Object.freeze([30, 6, 2]),
  Object.freeze([50, 10, 3]),
]);
const TIERS = 3;
const HIST_MAX = 4;
const REWARD_EXP_MUL = 2;
const REWARD_BOND = 1;
const REWARD_ORB = 'e';
const MEDAL_KINDS = Object.freeze(['race', 'circuit', 'fish', 'contest', 'bracket']);
const LABELS = Object.freeze({ kos: 'KO', medals: 'Medal', coop: 'Expedition' });

// Frozen feed and announcement strings.
const orbLine = "Every living Trainer gets 2x EXP, +1 bond and an 'e' orb!";

function feedStart(kind, need) {
  return 'World goal: ' + kind + ' x' + need + ' — every living Trainer contributes';
}

function feedDone(kind, who, count, tier) {
  return 'World goal complete: ' + kind + ' (' + count + ') — tier ' + tier + ' cleared by ' + who + '! ' + orbLine;
}

function kindLabel(kind) {
  return LABELS[kind] || kind || '';
}

export { KINDS, NEEDS, TIERS, HIST_MAX, REWARD_EXP_MUL, REWARD_BOND, REWARD_ORB, feedStart, feedDone, kindLabel };

// Per-world campaign state. Keyed by the world object so nothing is written to
// world.featureState or anywhere else on the world.
const S = new WeakMap();

function stateOf(world) {
  let st = S.get(world);
  if (st) return st;
  st = {
    cycle: 0,
    tier: 0,
    kind: '',
    need: 0,
    prog: 0,
    done: 0,
    hist: [],
    base: new Map(),
    inited: false,
    beacon: [0, 0, 0, ''],
    lastStart: '',
  };
  S.set(world, st);
  return st;
}

// A human is any player that is not a wild creature, an NPC or a bot.
function isHuman(p) {
  return !!p && !p.wild && !p.npc && !p.bot;
}

function humans(world) {
  const out = [];
  const ps = world && world.players;
  if (!ps || typeof ps.values !== 'function') return out;
  for (const p of ps.values()) if (isHuman(p)) out.push(p);
  return out;
}

// Sum of every activity medal counter on a player, clamped to non-negative
// integers. Missing or malformed act/medals data counts as zero.
export function medalTotal(p) {
  const medals = p && p.act && p.act.medals;
  if (!medals || typeof medals !== 'object') return 0;
  let total = 0;
  for (let i = 0; i < MEDAL_KINDS.length; i++) {
    total += Math.max(0, Math.floor(medals[MEDAL_KINDS[i]] | 0));
  }
  return total;
}

function safeRound(v, fallback = 0) {
  return Number.isFinite(v) ? Math.round(v) : fallback;
}

function playerBaseline(p) {
  return {
    kills: Math.max(0, Math.floor((p && p.kills) | 0)),
    medals: medalTotal(p),
  };
}

function livingOf(hs) {
  const out = [];
  for (const q of hs) if (q && !q.dead) out.push(q);
  return out;
}

export function goalNeed(kind, tier) {
  const col = KINDS.indexOf(kind);
  if (col < 0) return 0;
  const row = NEEDS[Math.max(0, Math.min(TIERS - 1, tier | 0))];
  return row[col];
}

// Pick the seeded goal kind and threshold for a cycle and tier.
export function goalFor(seed, cycle, tier) {
  const kind = KINDS[hash32(seed, 'world-goals', cycle, tier) % KINDS.length];
  return { kind, need: goalNeed(kind, tier) };
}

// Pick the seeded town beacon for a cycle. Falls back to the rounded centroid
// of world players when no town table exists, then to the origin.
export function beaconFor(world, cycle) {
  if (!world || typeof world !== 'object') return [0, 0, 0, ''];
  const towns = Array.isArray(world.towns) ? world.towns : null;
  if (towns && towns.length) {
    const idx = hash32(world.seed, 'world-goals-town', cycle) % towns.length;
    const t = towns[idx];
    if (t && typeof t === 'object') {
      const tx = safeRound(t.x);
      const ty = safeRound(t.y);
      const tid = safeRound(t.id);
      return [tx, ty, tid, typeof t.n === 'string' ? t.n : t.n ? String(t.n) : ''];
    }
  }
  let count = 0;
  let sx = 0;
  let sy = 0;
  const ps = world.players;
  if (ps && typeof ps.values === 'function') {
    for (const p of ps.values()) {
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      sx += p.x;
      sy += p.y;
      count += 1;
    }
  }
  if (count > 0) {
    const cx = safeRound(sx / count);
    const cy = safeRound(sy / count);
    return [cx, cy, 0, ''];
  }
  return [0, 0, 0, ''];
}

// Push one fx event through the world's fx queue when available.
function pushFx(world, fx) {
  if (world && world.fx && typeof world.fx.push === 'function') world.fx.push(fx);
}

function pushFeed(world, s, x, y) {
  const fx = { k: 'feed', s };
  if (Number.isFinite(x) && Number.isFinite(y)) {
    fx.x = x;
    fx.y = y;
  }
  pushFx(world, fx);
}

// Snapshot per-human kill and medal counters so only deltas earned after this
// point count toward the active goal. Drops rows for players no longer human.
function rebase(world, st) {
  const present = new Set();
  const hs = humans(world);
  for (const p of hs) {
    present.add(p.id);
    st.base.set(p.id, playerBaseline(p));
  }
  for (const id of st.base.keys()) {
    if (!present.has(id)) st.base.delete(id);
  }
  return hs;
}

// Announce the active goal once per cycle and tier.
function announceStart(world, st) {
  const key = (st.cycle | 0) + ':' + (st.tier | 0);
  if (st.lastStart === key) return false;
  st.lastStart = key;
  pushFeed(world, feedStart(kindLabel(st.kind), st.need));
  return true;
}

// Activate the campaign for a world that has at least one human. Computes the
// cycle 0 tier 0 goal, snapshots baselines and announces the goal.
function initWorld(world) {
  const st = stateOf(world);
  const g = goalFor(world.seed, 0, 0);
  st.cycle = 0;
  st.tier = 0;
  st.kind = g.kind;
  st.need = g.need;
  st.prog = 0;
  st.done = 0;
  st.hist.length = 0;
  st.beacon = beaconFor(world, 0);
  st.base.clear();
  st.lastStart = '';
  st.inited = true;
  rebase(world, st);
  announceStart(world, st);
  return st;
}

// Pay one living human: 2x level-chunk EXP, +1 bond, one orb and a text cue.
function rewardLiving(world, q, label) {
  const qx = safeRound(q.x);
  const qy = safeRound(q.y);
  if (typeof world.gain === 'function') {
    const chunk = typeof world.lvlChunk === 'function' ? world.lvlChunk(q) : 0;
    world.gain(q, chunk * REWARD_EXP_MUL);
  }
  if (typeof world.gainBond === 'function') world.gainBond(q, REWARD_BOND);
  if (typeof world.spawnOrb === 'function') world.spawnOrb(REWARD_ORB, qx + 20, qy);
  pushFx(world, {
    k: 'txt',
    id: q.id,
    x: qx,
    y: qy,
    s: label + ' goal complete! +' + REWARD_EXP_MUL + 'x EXP, +1 bond',
  });
}

// Move to the next goal, wrapping into a new cycle after the final tier.
// Re-baselines human counters and announces the new goal exactly once.
function nextGoal(world, st) {
  if (st.tier + 1 >= TIERS) {
    st.cycle += 1;
    st.tier = 0;
  } else {
    st.tier += 1;
  }
  const g = goalFor(world.seed, st.cycle, st.tier);
  st.kind = g.kind;
  st.need = g.need;
  st.prog = 0;
  st.beacon = beaconFor(world, st.cycle);
  rebase(world, st);
  announceStart(world, st);
}

// Pay rewards to every living human, record the completed tier and advance to
// the next goal. Called with the human list already collected.
function completeTier(world, st, hs) {
  const kind = st.kind;
  const need = st.need;
  const tier = st.tier;
  const label = kindLabel(kind);

  st.prog = 0;
  st.done += 1;
  st.hist.push([tier, kind, need]);
  while (st.hist.length > HIST_MAX) st.hist.shift();

  const living = livingOf(hs);
  const repName = living.length && living[0].name ? living[0].name : 'Trainers';

  for (const q of living) rewardLiving(world, q, label);

  pushFeed(world, feedDone(label, repName, need, tier + 1), st.beacon[0], st.beacon[1]);
  nextGoal(world, st);
}

// Add shared progress and complete the tier when it reaches the threshold.
// Completion resets progress to zero (no carry over) and the loop is bounded
// so a large delta can never spin forever.
function advance(world, st, amount) {
  const n = Math.floor(Number(amount) || 0);
  if (!(n > 0) || !(st.need > 0) || !st.inited) return;
  st.prog += n;
  let guard = 0;
  while (st.prog >= st.need && guard < HIST_MAX) {
    guard += 1;
    completeTier(world, st, humans(world));
  }
}

// Count KO increments for humans while the active kind is 'kos'. New humans
// are baselined at their current counter so past kills never count.
function tickKos(world, st, hs) {
  let pending = 0;
  for (const h of hs) {
    const kills = Math.max(0, Math.floor(h.kills | 0));
    const row = st.base.get(h.id);
    if (!row) {
      st.base.set(h.id, playerBaseline(h));
      continue;
    }
    const delta = kills - row.kills;
    if (delta > 0) {
      row.kills = kills;
      pending += delta;
    } else if (delta < 0) {
      row.kills = kills;
    }
  }
  if (pending > 0) advance(world, st, pending);
}

// Count activity medal increments for humans while the active kind is
// 'medals'. New humans are baselined at their current medal total.
function tickMedals(world, st, hs) {
  let pending = 0;
  for (const h of hs) {
    const total = medalTotal(h);
    const row = st.base.get(h.id);
    if (!row) {
      st.base.set(h.id, playerBaseline(h));
      continue;
    }
    const delta = total - row.medals;
    if (delta > 0) {
      row.medals = total;
      pending += delta;
    } else if (delta < 0) {
      row.medals = total;
    }
  }
  if (pending > 0) advance(world, st, pending);
}

// Registry init hook: prepare the per-world state and start early if a human
// is already present. Otherwise the first tick with a human activates it.
function init(world) {
  if (!world || typeof world !== 'object') return;
  const st = stateOf(world);
  if (!st.inited && humans(world).length) initWorld(world);
}

// Registry tick hook: runs after stepHosted. Battle Royale and finished rounds
// are skipped. Activates the campaign on the first tick with a human.
function tick(world, dt) {
  if (!world || world.over || world.mode === 'br') return;
  const hs = humans(world);
  if (!hs.length) return;
  const st = stateOf(world);
  if (!st.inited) {
    initWorld(world);
    return;
  }
  if (st.kind === 'kos') tickKos(world, st, hs);
  else if (st.kind === 'medals') tickMedals(world, st, hs);
}

// Per-player hook is intentionally a no-op: progression is computed from
// shared world state in tick so KOs use the player's authoritative counter.
function playerTick(world, p, dt) {}

// Co-op expedition clears advance the goal when the active kind is 'coop'.
// Each clear fx event counts once; other fx events are ignored.
function onEvent(world, ev) {
  if (!ev || ev.k !== 'coop' || ev.ev !== 'clear') return;
  if (!world || typeof world !== 'object') return;
  const st = stateOf(world);
  if (!st.inited) return;
  if (st.kind !== 'coop') return;
  advance(world, st, 1);
}

// Snapshot fragment merged at snap.f['world-goals']. Absent when inactive or
// when no human remains in the world. Read-only on state, ignores p.
function snapshot(world, p) {
  if (!world || typeof world !== 'object') return undefined;
  const st = S.get(world);
  if (!st || !st.inited) return undefined;
  if (!humans(world).length) return undefined;
  const prog = Math.max(0, Math.floor(st.prog));
  const capped = Math.min(st.need, prog);
  return {
    g: [st.kind, st.need, capped],
    d: st.done | 0,
    c: st.cycle | 0,
    h: st.hist.slice(-HIST_MAX).map(x => [x[0] | 0, x[1], x[2] | 0]),
    x: st.beacon[0],
    y: st.beacon[1],
  };
}

export default { id: 'world-goals', on: true, init, tick, playerTick, onEvent, snapshot };
