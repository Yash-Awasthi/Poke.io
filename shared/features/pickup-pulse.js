import { TILE } from '../map.js';

const MAX_PLAYERS = 3;
const RADIUS = 420;
const RADIUS2 = RADIUS * RADIUS;
const SCAN_CAP = 120;
const KEEP = 10;
const ST = new WeakMap();

function stateOf(world) {
  let st = ST.get(world);
  if (!st) {
    st = { cache: null, key: '' };
    ST.set(world, st);
  }
  return st;
}

export function init(world) {
  if (world && (typeof world === 'object' || typeof world === 'function')) {
    ST.set(world, { cache: null, key: '' });
  }
}

function tileOf(v) {
  return Number.isFinite(v) ? Math.round(v / TILE) : 0;
}

function kindOf(o) {
  return o.k === 'e' ? 0 : o.k === 'x' ? 1 : 2;
}

function valueOf(v) {
  const n = Number.isFinite(v) ? v : 1;
  return Math.min(9, Math.max(1, Math.round(n)));
}

function idOf(o) {
  return Number.isFinite(o.id) ? o.id % 997 : 0;
}

function nearestOrbs(world, qx, qy) {
  const found = [];
  let scanned = 0;
  if (typeof world.orbsNear !== 'function') return [];
  const gen = world.orbsNear(qx, qy, RADIUS);
  if (!gen || typeof gen[Symbol.iterator] !== 'function') return [];
  for (const o of gen) {
    if (++scanned > SCAN_CAP) break;
    if (!o || !Number.isFinite(o.x) || !Number.isFinite(o.y)) continue;
    const dx = o.x - qx;
    const dy = o.y - qy;
    const d2 = dx * dx + dy * dy;
    if (d2 > RADIUS2) continue;
    if (found.length === KEEP && d2 >= found[KEEP - 1].d2) continue;
    let at = found.length;
    while (at > 0 && found[at - 1].d2 > d2) at--;
    found.splice(at, 0, { d2, o });
    if (found.length > KEEP) found.pop();
  }
  const out = [];
  for (let i = 0; i < found.length; i++) {
    const o = found[i].o;
    out.push([Math.round(o.x), Math.round(o.y), kindOf(o), valueOf(o.v), idOf(o)]);
  }
  return out;
}

function makeKey(humans, total, world) {
  let key = total + ':' + (world.orbs && Number.isFinite(world.orbs.size) ? world.orbs.size : 0);
  for (let i = 0; i < humans.length; i++) {
    const q = humans[i];
    key += '|' + q.id + ',' + tileOf(q.x) + ',' + tileOf(q.y);
  }
  return key;
}

export function snapshot(world, p) {
  if (!world || typeof world !== 'object') return undefined;
  const players = world.players;
  if (!players || typeof players.values !== 'function') return undefined;
  const humans = [];
  let total = 0;
  for (const q of players.values()) {
    if (!q || q.dead || q.wild || q.npc || q.bot) continue;
    total++;
    if (humans.length < MAX_PLAYERS) humans.push(q);
  }
  if (!humans.length) return undefined;

  const st = stateOf(world);
  const key = makeKey(humans, total, world);
  if (st.cache && st.key === key) return st.cache;

  const rows = [];
  for (let i = 0; i < humans.length; i++) {
    const q = humans[i];
    const qx = Number.isFinite(q.x) ? q.x : 0;
    const qy = Number.isFinite(q.y) ? q.y : 0;
    let orbs;
    try {
      orbs = nearestOrbs(world, qx, qy);
    } catch {
      orbs = [];
    }
    rows.push([q.id, orbs]);
  }
  const frag = { v: 1, p: rows };
  st.cache = frag;
  st.key = key;
  return frag;
}

export default { id: 'pickup-pulse', on: true, init, snapshot };
