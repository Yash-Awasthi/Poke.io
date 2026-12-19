// 26-1a Daily Modifiers: one deterministic UTC-day contract rolled from shared/daily.js.
// Pure planning (dayKey/dailySeed) plus per-world runtime state held in a WeakMap keyed by world.
// No DOM, no network, no world.rand(), no Math.random; dayKey() is the only wall-clock read.
import { dayKey, dailySeed } from '../daily.js';

export const DM = Object.freeze({
  count: 3,
  jumpMax: 800,
  expMul: 6,
  bond: 2,
  orb: 'rare-candy',
  orbDx: 28,
  rowCap: 16,
  goalNeed: Object.freeze({ ko: 4, orb: 8, walk: 1200 }),
});

// Bit order 0..5: scavenger, hunter, trail, ration, light, scholar.
export const MODS = Object.freeze([
  Object.freeze({ id: 'scavenger', name: 'Scavenger', desc: 'orb pickups grant +0.25 level-chunk EXP' }),
  Object.freeze({ id: 'hunter', name: 'Hunter', desc: 'wild KOs grant +0.75 level-chunk EXP' }),
  Object.freeze({ id: 'trail', name: 'Trail Bond', desc: 'every 4th pickup grants +1 bond' }),
  Object.freeze({ id: 'ration', name: 'Field Ration', desc: 'regenerate 1% max HP/s after 3 s calm' }),
  Object.freeze({ id: 'light', name: 'Light Step', desc: 'dodge roll cooldown x0.85' }),
  Object.freeze({ id: 'scholar', name: 'Scholar', desc: 'level-up grants +1 bond' }),
]);

const GOAL_KINDS = Object.freeze(['ko', 'orb', 'walk']);
const MOD_SCAVENGER = 0;
const MOD_HUNTER = 1;
const MOD_TRAIL = 2;
const MOD_RATION = 3;
const MOD_LIGHT = 4;
const MOD_SCHOLAR = 5;
const TEXT = Object.freeze({
  notNow: 'Not now.',
  done: 'Daily contract already complete today.',
  none: 'No contract accepted today.',
  complete: 'Daily contract complete! Rare Candy reward.',
  feed: p => (p.name || 'A trainer') + ' completed the daily contract!',
});

// Per-world runtime state, keyed by world. Never touches world.featureState.
const S = new WeakMap();

function hash32(...parts) {
  let h = 0x811c9dc5;
  for (const part of parts) {
    const s = String(part);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    h ^= 0x1f;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Today's UTC day string, the only date source used by this module. */
export function today() {
  return dayKey();
}

/** Map a goal kind to its snapshot index (0 ko / 1 orb / 2 walk). */
export function goalIndex(k) {
  if (k === 'orb') return 1;
  if (k === 'walk') return 2;
  return 0;
}

/** Short human goal description for a contract row. */
export function goalText(row) {
  if (!row || typeof row !== 'object') return '';
  const need = Number.isFinite(row.need) ? Math.max(0, Math.round(row.need)) : 0;
  if (row.goalK === 'orb') return `Collect ${need} orbs`;
  if (row.goalK === 'walk') return `Walk ${need} px`;
  return `Knock out ${need} wilds`;
}

/**
 * Deterministic contract plan for a UTC day string.
 * Picks DM.count distinct modifier indices in draw order using hash32(day, 'dm', i, attempt) % 6
 * with up to 24 retries per slot, then folds the goal kind from hash32(day, 'dm-goal', 0) % 3.
 * Pure and stable for a day string.
 */
export function planFor(day) {
  const key = typeof day === 'string' && day ? day : today();
  const r = hash32(key, 'dm', 0) >>> 0;
  const mods = [];
  for (let i = 0; i < DM.count; i++) {
    for (let attempt = 0; attempt < 24; attempt++) {
      const idx = hash32(key, 'dm', i, attempt) % MODS.length;
      if (!mods.includes(idx)) {
        mods.push(idx);
        break;
      }
    }
  }
  // Deterministic fallback if the retry budget above ever ran out.
  for (let step = 0; mods.length < DM.count && step < MODS.length; step++) {
    const idx = (r + step) % MODS.length;
    if (!mods.includes(idx)) mods.push(idx);
  }
  const goalK = GOAL_KINDS[hash32(key, 'dm-goal', 0) % GOAL_KINDS.length];
  return { day: key, mods, goalK, need: DM.goalNeed[goalK] };
}

/** A real human player still in the world, alive and not in a BR/over match. */
export function ready(world, p) {
  return (
    !!p &&
    !!world &&
    world.players?.get?.(p.id) === p &&
    !p.dead &&
    !p.wild &&
    !p.npc &&
    !p.bot &&
    !world.over &&
    world.mode !== 'br'
  );
}

function getState(world) {
  let st = S.get(world);
  if (!st) {
    st = { rows: new Map() };
    S.set(world, st);
  }
  return st;
}

function freshRow(day) {
  const plan = planFor(day);
  return {
    day,
    active: false,
    done: false,
    mods: [],
    goalK: plan.goalK,
    need: plan.need,
    have: 0,
    picks: 0,
    lx: null,
    ly: null,
  };
}

/**
 * Return the player's row for the given day, resetting it when missing or rolled over.
 * A reset clears active/done/mods/progress/lx/ly and leaves the row inactive (offer not accepted yet).
 */
export function ensureRow(st, p, day) {
  if (!st || !st.rows || !p) return null;
  let row = st.rows.get(p.id);
  if (!row || row.day !== day) {
    row = freshRow(day);
    st.rows.set(p.id, row);
  }
  return row;
}

function pushTxt(world, id, s) {
  if (world && world.fx && typeof world.fx.push === 'function') {
    world.fx.push({ k: 'txt', id, s });
  }
}

function pushFeed(world, s, x, y) {
  if (world && world.fx && typeof world.fx.push === 'function') {
    world.fx.push({ k: 'feed', s, x, y });
  }
}

function modNames(row) {
  if (!row || !Array.isArray(row.mods) || !row.mods.length) return '';
  const names = [];
  for (const idx of row.mods) {
    const m = MODS[idx];
    if (m && !names.includes(m.name)) names.push(m.name);
  }
  return names.join(', ');
}

function modMask(row, active) {
  let mask = 0;
  if (!active || !row || !Array.isArray(row.mods)) return mask;
  for (const idx of row.mods) {
    if (Number.isInteger(idx) && idx >= 0 && idx < MODS.length) mask |= 1 << idx;
  }
  return mask;
}

function statusWord(row) {
  if (row.done) return 'complete';
  if (row.active) return 'active';
  return 'inactive';
}

function progressLine(row) {
  const need = Number.isFinite(row.need) ? Math.max(0, Math.round(row.need)) : 0;
  const have = Number.isFinite(row.have) ? Math.max(0, Math.min(need, Math.floor(row.have))) : 0;
  return `Goal: ${goalText(row)} (${have}/${need})`;
}

/** Initialise a blank per-world state lazily; no rows exist until input or inspection. */
export function init(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return;
  getState(world);
}

function handleAccept(world, st, me, day) {
  const row = ensureRow(st, me, day);
  if (!row) return;
  if (row.done) {
    pushTxt(world, me.id, TEXT.done);
    return;
  }
  if (row.active) {
    pushTxt(world, me.id, `Daily contract (${day}): ${modNames(row)} | ${progressLine(row)}`);
    return;
  }
  const plan = planFor(day);
  row.active = true;
  row.done = false;
  row.mods = plan.mods.slice();
  row.goalK = plan.goalK;
  row.need = plan.need;
  row.have = 0;
  row.picks = 0;
  row.lx = me.x;
  row.ly = me.y;
  pushTxt(world, me.id, `Daily contract (${day}): ${modNames(row)} | Goal: ${goalText(row)}`);
}

function handleInspect(world, st, me, day) {
  const row = st.rows.get(me.id);
  if (!row || row.day !== day || (!row.active && !row.done)) {
    pushTxt(world, me.id, `Daily ${day}: ${TEXT.none}`);
    return;
  }
  pushTxt(world, me.id, `Daily ${day} [${statusWord(row)}]: ${modNames(row)} | ${progressLine(row)}`);
}

/** Input hook: op 'accept' takes today's contract, op 'inspect' narrates current state. */
export function input(world, p, msg) {
  if (!world || !msg || typeof msg !== 'object') return;
  const op = msg.op;
  if (op !== 'accept' && op !== 'inspect') return;
  const me = world.players?.get?.(p?.id) || null;
  if (!ready(world, me)) {
    if (me) pushTxt(world, me.id, TEXT.notNow);
    return;
  }
  const st = getState(world);
  const day = today();
  if (op === 'accept') handleAccept(world, st, me, day);
  else handleInspect(world, st, me, day);
}

function isHumanRow(world, pid, q) {
  return !!q && world.players.get(pid) === q && !q.wild && !q.npc && !q.bot && !q.dead;
}

function tickRation(q, dt) {
  if (q.calm > 3 && q.hp > 0 && q.hp < q.mh && !q.duel && !q.race) {
    q.hp = Math.min(q.mh, q.hp + q.mh * 0.01 * dt);
  }
}

function tickWalk(world, row, q) {
  if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) return;
  if (!Number.isFinite(row.lx) || !Number.isFinite(row.ly)) {
    row.lx = q.x;
    row.ly = q.y;
    return;
  }
  const d = Math.hypot(q.x - row.lx, q.y - row.ly);
  row.lx = q.x;
  row.ly = q.y;
  if (d > 0 && d <= DM.jumpMax) row.have += d;
  if (row.have >= row.need) complete(world, row, q);
}

/** Per-player tick: Field Ration regen and walk-goal progress for active human rows. */
export function playerTick(world, p, dt) {
  if (!world || !p || typeof p !== 'object') return;
  if (!Number.isFinite(dt) || dt <= 0) return;
  const st = S.get(world);
  if (!st || !st.rows || !st.rows.size) return;
  if (typeof world.players?.get !== 'function') return;
  for (const [pid, row] of st.rows) {
    const q = world.players.get(pid);
    if (q !== p) continue;
    if (!row || !row.active || row.done) continue;
    if (!isHumanRow(world, pid, q)) continue;
    if (Array.isArray(row.mods) && row.mods.includes(MOD_RATION)) tickRation(q, dt);
    if (row.goalK === 'walk') tickWalk(world, row, q);
  }
}

function gainChunk(world, p, mul) {
  if (typeof world.gain !== 'function' || typeof world.lvlChunk !== 'function') return;
  const chunk = world.lvlChunk(p);
  if (!Number.isFinite(chunk)) return;
  world.gain(p, chunk * mul);
}

function gainBond(world, p, amt) {
  if (typeof world.gainBond !== 'function') return;
  world.gainBond(p, amt);
}

function eventOwner(ev) {
  const k = ev.k;
  if (k === 'pick' || k === 'lvl' || k === 'roll') return ev.id;
  if (k === 'ko') return ev.by;
  return null;
}

function applyMods(world, row, p, ev) {
  const mods = Array.isArray(row.mods) ? row.mods : [];
  const k = ev.k;
  if (k === 'pick') {
    if (mods.includes(MOD_SCAVENGER)) gainChunk(world, p, 0.25);
    if (mods.includes(MOD_TRAIL)) {
      row.picks = (Number.isFinite(row.picks) ? row.picks : 0) + 1;
      if (row.picks % 4 === 0) gainBond(world, p, 1);
    }
  } else if (k === 'ko') {
    if (ev.by === p.id && ev.w === 1 && mods.includes(MOD_HUNTER)) gainChunk(world, p, 0.75);
  } else if (k === 'roll') {
    if (ev.id === p.id && mods.includes(MOD_LIGHT)) {
      const cd = Number.isFinite(p.dodgeCd) ? p.dodgeCd : 0;
      p.dodgeCd = Math.max(0, cd * 0.85);
    }
  } else if (k === 'lvl') {
    if (ev.id === p.id && mods.includes(MOD_SCHOLAR)) gainBond(world, p, 1);
  }
}

/**
 * Fx event hook: applies active modifiers for the event owner and advances ko/orb goals.
 * Kills credit the killer (ev.by); pickups, level-ups and rolls credit ev.id.
 */
export function onEvent(world, ev) {
  if (!world || !ev || typeof ev !== 'object') return;
  const st = S.get(world);
  if (!st || !st.rows || !st.rows.size) return;
  if (typeof world.players?.get !== 'function') return;
  const pid = eventOwner(ev);
  if (pid === null || pid === undefined) return;
  const row = st.rows.get(pid);
  if (!row || !row.active || row.done) return;
  const p = world.players.get(pid);
  if (!p || !isHumanRow(world, pid, p)) return;
  applyMods(world, row, p, ev);
  if (row.done) return;
  let step = 0;
  if (row.goalK === 'ko' && ev.k === 'ko' && ev.by === pid && ev.w === 1) step = 1;
  else if (row.goalK === 'orb' && ev.k === 'pick' && ev.id === pid) step = 1;
  if (step > 0) {
    row.have = (Number.isFinite(row.have) ? row.have : 0) + step;
    if (row.have >= row.need) complete(world, row, p);
  }
}

/**
 * Finish a contract exactly once: switch modifiers off, pay 6x level-chunk EXP and +2 bond,
 * drop a rare-candy orb beside the player, and narrate to the player plus the world feed.
 */
export function complete(world, row, p) {
  if (!row || row.done) return;
  row.active = false;
  row.done = true;
  const need = Number.isFinite(row.need) ? row.need : 0;
  row.have = Math.min(Number.isFinite(row.have) ? row.have : need, need);
  if (p && typeof p === 'object') {
    gainChunk(world, p, DM.expMul);
    gainBond(world, p, DM.bond);
    if (typeof world.spawnOrb === 'function') {
      const px = Number.isFinite(p.x) ? Math.round(p.x) : 0;
      const py = Number.isFinite(p.y) ? Math.round(p.y) : 0;
      world.spawnOrb(DM.orb, px + DM.orbDx, py, 1);
    }
    pushTxt(world, p.id, TEXT.complete);
    const fx = Number.isFinite(p.x) ? Math.round(p.x) : 0;
    const fy = Number.isFinite(p.y) ? Math.round(p.y) : 0;
    pushFeed(world, TEXT.feed(p), fx, fy);
  }
}

/**
 * World snapshot fragment: { r: rows } where each row is
 * [pid | 0, day, st (0 none/1 active/2 done), modsMask, k (0..2), need, have].
 * Stale pids are pruned, rows are sorted by pid and capped at DM.rowCap.
 */
export function snapshot(world, p) {
  if (!world) return undefined;
  const st = S.get(world);
  if (!st || !st.rows || !st.rows.size) return undefined;
  const players = world.players;
  if (players && typeof players.has === 'function') {
    for (const pid of Array.from(st.rows.keys())) {
      if (!players.has(pid)) st.rows.delete(pid);
    }
  }
  if (!st.rows.size) return undefined;
  const rows = [];
  for (const [pid, row] of st.rows) {
    if (!row || typeof row !== 'object') continue;
    const stv = row.done ? 2 : row.active ? 1 : 0;
    const day = typeof row.day === 'string' ? row.day : '';
    const mask = modMask(row, stv === 1);
    const k = goalIndex(row.goalK);
    const defNeed = DM.goalNeed[GOAL_KINDS[k]] || DM.goalNeed.ko;
    const need = Number.isFinite(row.need) ? Math.max(1, Math.round(row.need)) : defNeed;
    const have = Number.isFinite(row.have) ? Math.max(0, Math.min(need, Math.floor(row.have))) : 0;
    rows.push([Number(pid) | 0, day, stv, mask, k, need, have]);
  }
  if (!rows.length) return undefined;
  rows.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  if (rows.length > DM.rowCap) rows.length = DM.rowCap;
  return { r: rows };
}

export default { id: 'daily-modifiers', on: true, init, playerTick, input, snapshot, onEvent };
