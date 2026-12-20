// Ranger ranks derived from completed hunt-board bounties.
// Reads p.bountyDone (written by hunt-board), tracks p.huntRank, pays bond and
// drops an orb on each rank-up, answers an inspect request, and exposes a
// compact per-human rank snapshot. Deterministic: no RNG, clock or DOM use.

const RANKS = Object.freeze([
  Object.freeze({ n: 'Novice', need: 0 }),
  Object.freeze({ n: 'Scout', need: 1 }),
  Object.freeze({ n: 'Ranger', need: 3 }),
  Object.freeze({ n: 'Warden', need: 6 }),
  Object.freeze({ n: 'Legend', need: 10 }),
]);
const RANK_MAX = RANKS.length - 1;
const RANK_BOND = 2;
const ORB_DX = 28;
const HUMANS_MAX = 4;

const TXT = Object.freeze({ up: 'Ranger rank up:', bond: 'bond', orbRare: 'rare-candy', orbExp: 'e', candy: 'Rare Candy', exp: 'EXP orb', dropped: 'dropped.', max: ' (max rank)', rank: 'Rank' });

// Per-world state lives in a WeakMap keyed by world: { rows: Map }.
const STATES = new WeakMap();

function isObj(v) {
  return !!v && (typeof v === 'object' || typeof v === 'function');
}

function finite(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

// A living human is any non-wild, non-npc, non-bot player carrying an id.
function human(p) {
  return isObj(p) && !p.wild && !p.npc && !p.bot && p.id != null;
}

function livingHuman(p) {
  return human(p) && !p.dead;
}

// Completed bounty count, tolerant of missing or dirty values.
function doneOf(p) {
  return Math.max(0, Math.floor(finite(p && p.bountyDone)));
}

// Highest rank index whose threshold the done count reaches.
function rankFor(done) {
  const d = Math.max(0, Math.floor(finite(done)));
  for (let i = RANK_MAX; i >= 0; i--) {
    if (d >= RANKS[i].need) return i;
  }
  return 0;
}

function rankSteps(have, want) {
  const steps = [];
  const lo = Math.max(0, Math.floor(finite(have)));
  const hi = Math.max(0, Math.min(RANK_MAX, Math.floor(finite(want))));
  for (let k = lo + 1; k <= hi; k++) steps.push(k);
  return steps;
}

// Bounty count required for the rank after idx; 0 at the top rank.
function nextNeed(idx) {
  const i = Math.max(0, Math.min(RANK_MAX, Math.floor(finite(idx))));
  return i < RANK_MAX ? RANKS[i + 1].need : 0;
}

// Rank saved on the player, clamped to the valid index range.
function storedRank(p) {
  return Math.max(0, Math.min(RANK_MAX, Math.floor(finite(p && p.huntRank))));
}

// Rank shown to clients: the saved rank, never below the earned rank.
function rankIndex(p, done) {
  const have = Math.floor(finite(p && p.huntRank));
  const want = rankFor(done);
  return Math.max(0, Math.min(RANK_MAX, Math.max(have, want)));
}

function rankName(idx) {
  const i = Math.max(0, Math.min(RANK_MAX, Math.floor(finite(idx))));
  return RANKS[i].n;
}

// Remaining bounties to the next rank; 0 once at the top rank.
function rankLeft(done, nn) {
  if (!(nn > 0)) return 0;
  return Math.max(0, nn - Math.max(0, Math.floor(finite(done))));
}

// Summary shared by the inspect text and the snapshot rows.
function rankSummary(p) {
  const done = doneOf(p);
  const idx = rankIndex(p, done);
  const nn = nextNeed(idx);
  return { done, idx, nn, left: rankLeft(done, nn) };
}

function stateFor(world) {
  // rows hold { promoted } narration counters only
  if (!isObj(world)) return null;
  let st = STATES.get(world);
  if (!st) {
    st = { rows: new Map() };
    STATES.set(world, st);
  }
  return st;
}

function stateOf(world) {
  return stateFor(world);
}

function init(world) {
  return stateFor(world);
}

function rowOf(world, p) {
  const st = stateFor(world);
  if (!st || !isObj(p) || p.id == null) return null;
  let row = st.rows.get(p.id);
  if (!row) {
    row = { promoted: 0 };
    st.rows.set(p.id, row);
  }
  return row;
}

// Narration counter for one player: how many rank steps were announced.
function rowPromoted(world, p) {
  const row = rowOf(world, p);
  return row ? row.promoted : 0;
}

function pushTxt(world, p, s) {
  if (!isObj(world) || !Array.isArray(world.fx) || !isObj(p)) return;
  world.fx.push({ k: 'txt', id: p.id, s });
}

function pushFeed(world, s) {
  if (!isObj(world) || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'feed', s });
}

// Odd ranks drop a Rare Candy, even ranks drop an EXP orb.
function orbKind(k) {
  return k % 2 === 1 ? TXT.orbRare : TXT.orbExp;
}

function orbLabel(kind) {
  return kind === TXT.orbRare ? TXT.candy : TXT.exp;
}

// Rounded drop spot beside the player's live coordinates.
function orbSpot(p) {
  return {
    x: Math.round(finite(p && p.x)) + ORB_DX,
    y: Math.round(finite(p && p.y)),
  };
}

function rankUpText(k, kind) {
  return `${TXT.up} ${RANKS[k].n}! +${RANK_BOND} ${TXT.bond}, ${orbLabel(kind)} ${TXT.dropped}`;
}

function legendLine(p) {
  const name = String((p && p.name) || 'Trainer').slice(0, 14);
  return `${name} reached Legend rank on the hunt board!`;
}

function inspectLine(sum) {
  const rank = RANKS[sum.idx];
  if (sum.left > 0) {
    return `${TXT.rank} ${rank.n} — ${sum.done} bounties, ${sum.left} to ${RANKS[sum.idx + 1].n}.`;
  }
  return `${TXT.rank} ${rank.n} — ${sum.done} bounties${TXT.max}.`;
}

function safeGainBond(world, p, amt) {
  if (typeof world.gainBond !== 'function') return false;
  try {
    world.gainBond(p, amt);
    return true;
  } catch {
    return false;
  }
}

function safeSpawnOrb(world, kind, x, y) {
  if (typeof world.spawnOrb !== 'function') return null;
  try {
    const out = world.spawnOrb(kind, x, y);
    return out === undefined ? null : out;
  } catch {
    return null;
  }
}

function grantBond(world, p) {
  return safeGainBond(world, p, RANK_BOND);
}

function dropRankOrb(world, p, k) {
  const kind = orbKind(k);
  const spot = orbSpot(p);
  safeSpawnOrb(world, kind, spot.x, spot.y);
  return kind;
}

function announceRank(world, p, k, kind) {
  pushTxt(world, p, rankUpText(k, kind));
  const row = rowOf(world, p);
  if (row) row.promoted++;
  if (k === RANK_MAX) pushFeed(world, legendLine(p));
}

// Rewards and announcements for one rank step; updates p.huntRank first.
function promote(world, p, k) {
  const rank = RANKS[k];
  if (!rank) return;
  p.huntRank = k;
  grantBond(world, p);
  const kind = dropRankOrb(world, p, k);
  announceRank(world, p, k, kind);
}

// Rank-ups only apply to living humans outside a finished or BR world.
function canRank(world, p) {
  if (!livingHuman(p) || !isObj(world)) return false;
  return !(world.over || world.mode === 'br');
}

function playerTick(world, p, dt) {
  if (!canRank(world, p)) return;
  const done = doneOf(p);
  const want = rankFor(done);
  const have = storedRank(p);
  if (want <= have) return;
  const steps = rankSteps(have, want);
  for (let i = 0; i < steps.length; i++) promote(world, p, steps[i]);
}

function isInspect(msg) {
  return !!msg && msg.op === 'inspect';
}

function input(world, p, msg) {
  if (!isObj(world) || !isInspect(msg)) return;
  if (!human(p)) return;
  pushTxt(world, p, inspectLine(rankSummary(p)));
}

function compareIds(a, b) {
  if (typeof a === 'number' && typeof b === 'number') {
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  }
  const sa = String(a);
  const sb = String(b);
  if (sa < sb) return -1;
  if (sa > sb) return 1;
  return 0;
}

function collectLiving(world) {
  const out = [];
  const players = isObj(world) ? world.players : null;
  if (!players || typeof players.values !== 'function') return out;
  for (const q of players.values()) {
    if (!livingHuman(q)) continue;
    out.push(q);
  }
  return out;
}

function snapshotRow(q) {
  const sum = rankSummary(q);
  return [q.id, sum.idx, sum.done, sum.nn];
}

function snapshot(world) {
  const living = collectLiving(world);
  if (!living.length) return undefined;
  living.sort((a, b) => compareIds(a.id, b.id));
  const rows = [];
  const cap = Math.min(living.length, HUMANS_MAX);
  for (let i = 0; i < cap; i++) rows.push(snapshotRow(living[i]));
  return rows.length ? { r: rows } : undefined;
}

export { RANKS, RANK_MAX, RANK_BOND, ORB_DX, HUMANS_MAX, TXT };
export { human, finite, doneOf, rankFor, nextNeed };
export { stateOf, rankIndex, rankName, rankSummary, rowPromoted };
export { init, playerTick, input, snapshot };
export default { id: 'hunt-rank', on: true, init, playerTick, input, snapshot };
