// BR-RESSTOPS (user_requirement.md item 16 GO-like optional): deterministic research stops in towns.
// Pure placement, cooldown ledger and feed helpers: no DOM, no clocks, no RNG, no mutation of inputs.
import { TILE } from './map.js';

export const RESEARCH_STOP = Object.freeze({
  radius: 60, // visit radius in world pixels
  cooldown: 120, // seconds before the same stop pays again
  reward: 'candy', // room/world reward kind: spawns a Rare Candy orb at the player
  dx: 4, // stop offset within the paved town area: dx in -4..4, dy in 2..4 tiles
});

export const RESEARCH_STOP_RULE = 'Every town hosts a deterministic research stop. Walk within 60 px to receive a Rare Candy orb; each stop recharges for 120 s.';

export const RESEARCH_STOP_FEED = Object.freeze({
  claimed: name => `Research stop ${name}: Rare Candy orb received!`,
  cooling: left => `Research stop recharging (${Math.ceil(left)}s)`,
});

function tick(seed, n, salt) {
  let h = ((seed | 0) ^ 0x811c9dc5) >>> 0;
  h = Math.imul(h ^ (salt | 0), 0x01000193);
  h = Math.imul(h ^ ((n | 0) + 0x9e37), 0x85ebca6b);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 13;
  return h >>> 0;
}

/**
 * Deterministic research stop for one town: always inside the paved town square (dx -4..4, dy +2..4 tiles)
 * so it never lands on a building. Pure function of the world seed and town id/coordinates.
 * @param {number} seed
 * @param {{id: number, n?: string, region?: number, x: number, y: number}} town
 */
export function researchStopAtTown(seed, town) {
  if (!town || !Number.isFinite(town.x) || !Number.isFinite(town.y)) return null;
  const id = Number.isFinite(town.id) ? town.id | 0 : 0,
    h = tick(seed, id, 0x51),
    dx = (h % 9) - 4,
    dy = 2 + (((h >>> 8) % 3) | 0);
  return Object.freeze({
    id,
    town: id,
    n: typeof town.n === 'string' && town.n ? town.n : `Town ${id}`,
    region: Number.isFinite(town.region) ? town.region | 0 : 0,
    x: town.x + dx * TILE + TILE / 2,
    y: town.y + dy * TILE + TILE / 2,
  });
}

/**
 * Deterministic list of research stops for a world seed and town list, one per town in town order.
 * @param {number} seed
 * @param {readonly any[]} towns
 */
export function researchStops(seed, towns) {
  if (!Array.isArray(towns)) return [];
  const out = [],
    seen = new Set();
  for (const t of towns) {
    const s = researchStopAtTown(seed, t);
    if (!s || seen.has(s.id)) continue;
    seen.add(s.id);
    out.push(s);
  }
  return out;
}

const isKey = k => typeof k === 'string' && /^(0|[1-9]\d*)$/.test(k) && k.length <= 15;

/** Sanitize a saved stop claim ledger into { last: { [townId]: seconds } }. Accepts {last:{...}} or a bare map. */
export function researchStopDefaults(saved) {
  const last = {};
  const src = saved && typeof saved === 'object' ? (saved.last && typeof saved.last === 'object' && !Array.isArray(saved.last) ? saved.last : saved) : null;
  if (!src || Array.isArray(src)) return { last };
  for (const k of Object.keys(src)) {
    if (!isKey(k) || !Object.hasOwn(src, k)) continue;
    const v = src[k];
    if (Number.isFinite(v) && v >= 0) last[k] = Math.min(1e12, v);
  }
  return { last };
}

const stopKey = id => (Number.isInteger(id) && id >= 0 ? String(id) : null);

/** True when a stop is ready for a claim at nowSec; invalid/unknown/non-finite inputs fail closed. */
export function stopReady(ledger, id, nowSec, cooldown = RESEARCH_STOP.cooldown) {
  const key = stopKey(id);
  if (!key || !Number.isFinite(nowSec) || !Number.isFinite(cooldown) || cooldown < 0) return false;
  const last = ledger && typeof ledger === 'object' && ledger.last && typeof ledger.last === 'object' && Object.hasOwn(ledger.last, key) ? ledger.last[key] : null;
  if (!Number.isFinite(last) || last < 0) return true;
  return nowSec - last >= cooldown;
}

/** Seconds until a stop is ready again (0 when ready or no valid claim exists). */
export function stopCooldownLeft(ledger, id, nowSec, cooldown = RESEARCH_STOP.cooldown) {
  const key = stopKey(id);
  if (!key || !Number.isFinite(nowSec) || !Number.isFinite(cooldown)) return 0;
  const last = ledger && typeof ledger === 'object' && ledger.last && typeof ledger.last === 'object' && Object.hasOwn(ledger.last, key) ? ledger.last[key] : null;
  if (!Number.isFinite(last) || last < 0) return 0;
  return Math.max(0, cooldown - (nowSec - last));
}

/**
 * Claim a stop at nowSec if its cooldown is ready. Mutates ledger.last on success; never mutates on failure.
 * Returns { ok: true, reward } or { ok: false, reason: 'cooldown' | 'invalid', left? }.
 */
export function claimResearchStop(ledger, id, nowSec, cooldown = RESEARCH_STOP.cooldown) {
  const key = stopKey(id);
  if (!ledger || typeof ledger !== 'object' || Array.isArray(ledger) || !key || !Number.isFinite(nowSec) || !Number.isFinite(cooldown) || cooldown < 0) return { ok: false, reason: 'invalid' };
  if (!ledger.last || typeof ledger.last !== 'object' || Array.isArray(ledger.last)) ledger.last = {};
  if (!stopReady(ledger, id, nowSec, cooldown)) return { ok: false, reason: 'cooldown', left: stopCooldownLeft(ledger, id, nowSec, cooldown) };
  ledger.last[key] = Math.min(1e12, nowSec);
  return { ok: true, reward: RESEARCH_STOP.reward };
}
