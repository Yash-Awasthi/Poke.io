// Boss bounty reward table: deterministic payout when a legendary boss is defeated.
// Hooks the shared `ko` fx event; no RNG draws, no timers other than world.time.

const BOUNTY = Object.freeze({
  tiers: Object.freeze([
    Object.freeze({ tier: 0, maxLvl: 29, expMul: 2, orbs: Object.freeze(['e', 'e']) }),
    Object.freeze({ tier: 1, maxLvl: 59, expMul: 3, orbs: Object.freeze(['rare-candy', 'x']) }),
    Object.freeze({ tier: 2, maxLvl: 100, expMul: 4, orbs: Object.freeze(['rare-candy', 'e', 'e']) }),
  ]),
  rowCap: 8,
  seenCap: 64,
});

const MSG = Object.freeze({
  line: (tier, exp, n) => `Boss bounty tier ${tier + 1}: +${exp} EXP, ${n} orb(s).`,
  feed: (name, boss) => `${name} claimed the ${boss} bounty.`,
  bad: () => 'Not now.',
});

const S = new WeakMap();

const FALLBACK_LVL = 60;
const FALLBACK_CHUNK = 50;
const ORB_X_STEP = 22;
const ORB_Y_UP = -10;
const ORB_Y_DOWN = 12;
const DEFAULT_BOSS_NAME = 'legendary';
const DEFAULT_KILLER_NAME = 'A trainer';

function clampLevel(lvl) {
  if (!Number.isFinite(lvl)) return FALLBACK_LVL;
  const floored = Math.floor(lvl);
  if (floored < 1) return 1;
  if (floored > 100) return 100;
  return floored;
}

function tierForLevel(L) {
  const tiers = BOUNTY.tiers;
  for (let i = 0; i < tiers.length; i++) {
    if (L <= tiers[i].maxLvl) return tiers[i];
  }
  return tiers[tiers.length - 1];
}

export function bountyTier(lvl) {
  const L = clampLevel(lvl);
  return tierForLevel(L);
}

export function bountyFor(lvl) {
  const tier = bountyTier(lvl);
  return {
    tier: tier.tier,
    expMul: tier.expMul,
    orbs: [...tier.orbs],
  };
}

function isTrainer(p) {
  return !!p && !p.wild && !p.npc && !p.bot;
}

function human(p) {
  if (!isTrainer(p)) return false;
  if (p.dead) return false;
  if (!Number.isFinite(p.x)) return false;
  if (!Number.isFinite(p.y)) return false;
  return true;
}

function coord(primary, secondary, fallback) {
  if (Number.isFinite(primary)) return primary;
  if (Number.isFinite(secondary)) return secondary;
  if (Number.isFinite(fallback)) return fallback;
  return 0;
}

function stateFor(world) {
  let st = S.get(world);
  if (!st) {
    st = {
      seen: new Set(),
      rows: new Map(),
      n: 0,
      last: null,
    };
    S.set(world, st);
  }
  return st;
}

function rowOf(st, pid) {
  const key = String(pid);
  let row = st.rows.get(key);
  if (!row) {
    row = {
      count: 0,
      lastTier: -1,
      lastT: 0,
    };
    st.rows.set(key, row);
  }
  return row;
}

function remember(st, key) {
  if (st.seen.has(key)) return false;
  st.seen.add(key);
  while (st.seen.size > BOUNTY.seenCap) {
    const oldest = st.seen.values().next().value;
    if (oldest === undefined) break;
    st.seen.delete(oldest);
  }
  return true;
}

function playerOf(world, id) {
  const players = world.players;
  if (!players || typeof players.get !== 'function') return null;
  const p = players.get(id);
  return p || null;
}

function eventAllowed(world, ev) {
  if (!world || !ev) return false;
  if (ev.k !== 'ko' || ev.b !== 1) return false;
  if (!Number.isInteger(ev.by)) return false;
  if (ev.by <= 0 || ev.by === ev.id) return false;
  if (world.over || world.mode === 'br') return false;
  return true;
}

function bossLevel(boss) {
  if (boss && Number.isFinite(boss.lvl)) return boss.lvl;
  return FALLBACK_LVL;
}

function chunkFor(world, killer) {
  if (typeof world.lvlChunk !== 'function') return FALLBACK_CHUNK;
  try {
    const chunk = world.lvlChunk(killer);
    if (Number.isFinite(chunk) && chunk > 0) return chunk;
    return FALLBACK_CHUNK;
  } catch {
    return FALLBACK_CHUNK;
  }
}

function expFor(chunk, mul) {
  const base = Number.isFinite(chunk) && chunk > 0 ? chunk : FALLBACK_CHUNK;
  const raw = Math.round(base * mul);
  return Math.max(0, raw);
}

function payExp(world, killer, exp) {
  if (exp <= 0) return;
  if (typeof world.gain !== 'function') return;
  try {
    world.gain(killer, exp);
  } catch {
    return;
  }
}

function orbPos(bx, by, i) {
  const even = i % 2 === 0;
  const dx = (even ? ORB_X_STEP : -ORB_X_STEP) * (i + 1);
  const dy = even ? ORB_Y_UP : ORB_Y_DOWN;
  return { x: bx + dx, y: by + dy };
}

function dropOrbs(world, tier, bx, by) {
  if (typeof world.spawnOrb !== 'function') return;
  const kinds = tier.orbs;
  for (let i = 0; i < kinds.length; i++) {
    const pos = orbPos(bx, by, i);
    if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y)) continue;
    try {
      world.spawnOrb(kinds[i], pos.x, pos.y);
    } catch {
      continue;
    }
  }
}

function speciesName(world, sp) {
  const d = world.d;
  if (!d || !d.species) return '';
  const entry = d.species[sp];
  if (!entry) return '';
  return entry.n || '';
}

function bossNameFor(world, boss, ev) {
  const sp = (boss && boss.sp) || (ev && ev.sp) || '';
  let name = '';
  if (typeof world.spName === 'function' && boss) {
    try {
      name = world.spName(boss) || '';
    } catch {
      name = '';
    }
  }
  if (!name) name = speciesName(world, sp);
  if (!name) name = DEFAULT_BOSS_NAME;
  return String(name);
}

function killerName(killer) {
  const name = killer && killer.name;
  if (typeof name === 'string' && name) return name;
  return DEFAULT_KILLER_NAME;
}

function pushFx(world, fx) {
  if (!Array.isArray(world.fx)) return;
  world.fx.push(fx);
}

function pushRewardFx(world, killer, tier, exp, bossName, bx, by) {
  const line = MSG.line(tier.tier, exp, tier.orbs.length);
  const feed = MSG.feed(killerName(killer), bossName);
  pushFx(world, {
    k: 'txt',
    id: killer.id,
    x: Math.round(killer.x),
    y: Math.round(killer.y),
    s: line,
  });
  pushFx(world, {
    k: 'feed',
    s: feed,
    x: Math.round(bx),
    y: Math.round(by),
    boss: 1,
  });
}

function record(st, killer, tier, exp, time) {
  const row = rowOf(st, killer.id);
  row.count++;
  row.lastTier = tier.tier;
  row.lastT = Number.isFinite(time) ? time : 0;
  st.n++;
  st.last = { tier: tier.tier, exp };
  return row;
}

function compareIds(a, b) {
  if (typeof a.id === 'number' && typeof b.id === 'number') {
    return a.id - b.id;
  }
  const as = String(a.id);
  const bs = String(b.id);
  if (as < bs) return -1;
  if (as > bs) return 1;
  return 0;
}

function livingHumans(world) {
  const out = [];
  const players = world.players;
  if (!players || typeof players.values !== 'function') return out;
  for (const q of players.values()) {
    if (!isTrainer(q) || q.dead) continue;
    if (q.id === undefined || q.id === null) continue;
    out.push(q);
  }
  out.sort(compareIds);
  return out;
}

function rowEntry(row) {
  return [
    row.count | 0,
    row.lastTier,
    Math.round(row.lastT * 10) / 10,
  ];
}

function buildSnapshot(st, world) {
  const players = livingHumans(world);
  const p = {};
  let kept = 0;
  for (let i = 0; i < players.length && kept < BOUNTY.rowCap; i++) {
    const q = players[i];
    const row = st.rows.get(String(q.id));
    if (!row) continue;
    p[String(q.id)] = rowEntry(row);
    kept++;
  }
  return {
    n: st.n | 0,
    p,
  };
}

export function init(world) {
  if (!world || typeof world !== 'object') return;
  try {
    stateFor(world);
  } catch {
    return;
  }
}

export function snapshot(world, _p = null) {
  try {
    if (!world || typeof world !== 'object') return undefined;
    const st = S.get(world);
    if (!st) return undefined;
    if (st.n === 0 && st.rows.size === 0) return undefined;
    return buildSnapshot(st, world);
  } catch {
    return undefined;
  }
}

export function onEvent(world, ev) {
  try {
    if (!eventAllowed(world, ev)) return;
    const boss = playerOf(world, ev.id);
    const killer = playerOf(world, ev.by);
    if (!human(killer)) return;
    const key = String(ev.id) + ':' + String(ev.by);
    const st = stateFor(world);
    if (!remember(st, key)) return;

    const lvl = bossLevel(boss);
    const tier = bountyTier(lvl);
    const chunk = chunkFor(world, killer);
    const exp = expFor(chunk, tier.expMul);
    payExp(world, killer, exp);

    const bossX = boss ? boss.x : undefined;
    const bossY = boss ? boss.y : undefined;
    const bx = coord(ev.x, bossX, killer.x);
    const by = coord(ev.y, bossY, killer.y);
    dropOrbs(world, tier, bx, by);

    record(st, killer, tier, exp, world.time);

    const bossName = bossNameFor(world, boss, ev);
    pushRewardFx(world, killer, tier, exp, bossName, bx, by);
  } catch {
    return;
  }
}

export default { id: 'boss-bounty', on: true, init, snapshot, onEvent };
