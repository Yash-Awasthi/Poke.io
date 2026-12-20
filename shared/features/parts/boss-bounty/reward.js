import { BOUNTY, MSG, S, FALLBACK_LVL, FALLBACK_CHUNK, ORB_X_STEP, ORB_Y_UP, ORB_Y_DOWN, DEFAULT_BOSS_NAME, DEFAULT_KILLER_NAME } from './table.js';

export function isTrainer(p) {
  return !!p && !p.wild && !p.npc && !p.bot;
}

export function human(p) {
  if (!isTrainer(p)) return false;
  if (p.dead) return false;
  if (!Number.isFinite(p.x)) return false;
  if (!Number.isFinite(p.y)) return false;
  return true;
}

export function coord(primary, secondary, fallback) {
  if (Number.isFinite(primary)) return primary;
  if (Number.isFinite(secondary)) return secondary;
  if (Number.isFinite(fallback)) return fallback;
  return 0;
}

export function stateFor(world) {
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

export function rowOf(st, pid) {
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

export function remember(st, key) {
  if (st.seen.has(key)) return false;
  st.seen.add(key);
  while (st.seen.size > BOUNTY.seenCap) {
    const oldest = st.seen.values().next().value;
    if (oldest === undefined) break;
    st.seen.delete(oldest);
  }
  return true;
}

export function playerOf(world, id) {
  const players = world.players;
  if (!players || typeof players.get !== 'function') return null;
  const p = players.get(id);
  return p || null;
}

export function eventAllowed(world, ev) {
  if (!world || !ev) return false;
  if (ev.k !== 'ko' || ev.b !== 1) return false;
  if (!Number.isInteger(ev.by)) return false;
  if (ev.by <= 0 || ev.by === ev.id) return false;
  if (world.over || world.mode === 'br') return false;
  return true;
}

export function bossLevel(boss) {
  if (boss && Number.isFinite(boss.lvl)) return boss.lvl;
  return FALLBACK_LVL;
}

export function chunkFor(world, killer) {
  if (typeof world.lvlChunk !== 'function') return FALLBACK_CHUNK;
  try {
    const chunk = world.lvlChunk(killer);
    if (Number.isFinite(chunk) && chunk > 0) return chunk;
    return FALLBACK_CHUNK;
  } catch {
    return FALLBACK_CHUNK;
  }
}

export function expFor(chunk, mul) {
  const base = Number.isFinite(chunk) && chunk > 0 ? chunk : FALLBACK_CHUNK;
  const raw = Math.round(base * mul);
  return Math.max(0, raw);
}

export function payExp(world, killer, exp) {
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

export function dropOrbs(world, tier, bx, by) {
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

export function bossNameFor(world, boss, ev) {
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

export function pushRewardFx(world, killer, tier, exp, bossName, bx, by) {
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
