// Level-scaled enemy aim/reaction curve with a locked wind-up telegraph.
// Pure module state in a per-world WeakMap; no RNG, clocks, DOM or world mutation.
import { profileFor } from '../aiProfiles.js';

export const ID = 'aim-model';
export const MAX_ROWS = 8;
export const AIM = Object.freeze({
  range: 600,
  lockBase: 0.55,
  lockPerLvl: 0.01,
  errBase: 0.12,
  errPerLvl: 0.006,
  windMax: 0.5,
});

const LOCK_TENTHS_MAX = 99;
const ERR_HUNDREDTHS_MAX = 100;
const H = new WeakMap();

function isObj(v) {
  return !!v && (typeof v === 'object' || typeof v === 'function');
}

function num(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function clamp(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : v > hi ? hi : v;
}

function roundCoord(v) {
  return num(v) ? Math.round(v) : 0;
}

function tenths(v) {
  return clamp(Math.round((num(v) ? v : 0) * 10), 0, LOCK_TENTHS_MAX);
}

function err100(v) {
  return clamp(Math.round((num(v) ? v : 0) * 100), 0, ERR_HUNDREDTHS_MAX);
}

function idOrder(v) {
  return num(v) ? v : Number.MAX_SAFE_INTEGER;
}

function finiteCoord(p) {
  return !!p && num(p.x) && num(p.y);
}

function distBetween(a, b) {
  if (!finiteCoord(a) || !finiteCoord(b)) return 0;
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  return Number.isFinite(d) ? d : 0;
}

export function aimFor(world, bot, target) {
  const prof = profileFor(bot?.tier);
  const rawLvl = bot?.lvl;
  const lvl = clamp(num(rawLvl) && rawLvl !== 0 ? rawLvl : 5, 1, 100);
  const d = distBetween(bot, target);
  const profAim = num(prof.aim) ? prof.aim : 0;
  const profLead = num(prof.lead) ? prof.lead : 0;
  const profTele = num(prof.telegraph) ? prof.telegraph : 0;
  const err = clamp(AIM.errBase * profAim + (AIM.errPerLvl * d) / 600, 0, 0.5);
  const lock = clamp(AIM.lockBase + AIM.lockPerLvl * lvl + profTele, 0.1, 2.0);
  const lead = profLead;
  const wind = clamp(lock * 0.6, 0, AIM.windMax);
  return { err, lock, lead, wind };
}

function stateOf(world) {
  if (!isObj(world)) return null;
  let st = H.get(world);
  if (!st) {
    st = { rows: new Map() };
    H.set(world, st);
  }
  return st;
}

function isHuman(p) {
  return !!p && typeof p === 'object' && !p.bot && !p.wild && !p.boss && !p.npc;
}

function livingHuman(p) {
  if (!isHuman(p) || !finiteCoord(p) || p.dead) return false;
  if (num(p.hp)) return p.hp > 0;
  return true;
}

function hostileBot(q) {
  if (!q || typeof q !== 'object') return false;
  if (q.id == null || q.dead) return false;
  if (q.wild) return false;
  if (!q.bot && !q.npc) return false;
  if (num(q.hp) && q.hp <= 0) return false;
  return finiteCoord(q);
}

function pickTarget(bot, humans) {
  let best = null;
  let bestDist = Infinity;
  for (const h of humans) {
    const d = distBetween(bot, h);
    if (!(d <= AIM.range)) continue;
    if (d < bestDist) {
      best = h;
      bestDist = d;
    }
  }
  return best;
}

function recompute(world) {
  const st = stateOf(world);
  if (!st) return;
  st.rows.clear();
  const map = world?.players;
  if (!map || typeof map.values !== 'function') return;
  const humans = [];
  const bots = [];
  for (const q of map.values()) {
    if (livingHuman(q)) humans.push(q);
    else if (hostileBot(q)) bots.push(q);
  }
  if (!humans.length || !bots.length) return;
  humans.sort((a, b) => idOrder(a.id) - idOrder(b.id));
  const now = num(world?.time) ? world.time : 0;
  for (const bot of bots) {
    const target = pickTarget(bot, humans);
    if (!target) continue;
    const a = aimFor(world, bot, target);
    st.rows.set(bot.id, {
      targetId: target.id,
      x: bot.x,
      y: bot.y,
      lock: a.lock,
      wind: a.wind,
      err: a.err,
      at: now,
    });
  }
}

export function init(world) {
  if (!isObj(world)) return;
  H.set(world, { rows: new Map() });
}

// Once per human, not per creature: a full recompute for each of ~190 entities cost half a frame.
export function playerTick(world, p, dt) {
  if (livingHuman(p)) recompute(world);
}

export function tick(world, dt) {
  recompute(world);
}

export function telegraphFor(world, botId) {
  if (!isObj(world) || botId == null) return null;
  const st = H.get(world);
  const row = st?.rows?.get(botId);
  if (!row) return null;
  return Object.freeze({
    bot: botId,
    target: row.targetId,
    x: row.x,
    y: row.y,
    lock: row.lock,
    wind: row.wind,
    at: row.at,
  });
}

export function snapshot(world, p) {
  if (!isObj(world)) return undefined;
  const st = H.get(world);
  if (!st || !st.rows.size) return undefined;
  const ids = [...st.rows.keys()].sort((a, b) => idOrder(a) - idOrder(b));
  const rows = [];
  for (let i = 0; i < ids.length && rows.length < MAX_ROWS; i++) {
    const id = ids[i];
    const row = st.rows.get(id);
    if (!row) continue;
    rows.push([id, row.targetId, roundCoord(row.x), roundCoord(row.y), tenths(row.lock), err100(row.err)]);
  }
  if (!rows.length) return undefined;
  return { t: rows };
}

export default { id: ID, on: true, init, tick, playerTick, snapshot };
