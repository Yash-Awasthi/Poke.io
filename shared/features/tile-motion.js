// Shared proximity fragment for animated water/grass tiles and biome tint.
import { TILE, T, MAP } from '../map.js';

const S = new WeakMap();
const MAX_HUMANS = 4;
const MAX_RING = 5;
const MAX_TILES = 8;

function stateOf(world) {
  let st = S.get(world);
  if (!st) {
    st = { cache: null, key: '' };
    S.set(world, st);
  }
  return st;
}

function isGrass(t) {
  return t === T.GRASS || t === T.TALL || t === T.FLOWER;
}

function scan(world, tx, ty) {
  const w = [];
  const g = [];
  const map = world.world;
  if (!map || typeof map.tile !== 'function') return { w, g };
  const wCap = MAX_TILES * 2;
  const gCap = MAX_TILES * 2;
  for (let r = 0; r <= MAX_RING; r++) {
    if (w.length >= wCap && g.length >= gCap) break;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (w.length >= wCap && g.length >= gCap) break;
        const ax = tx + dx;
        const ay = ty + dy;
        if (ax < 0 || ay < 0 || ax >= MAP || ay >= MAP) continue;
        const t = map.tile(ax, ay);
        if (t === T.WATER) {
          if (w.length < wCap) w.push(ax, ay);
        } else if (isGrass(t) && g.length < gCap) {
          g.push(ax, ay);
        }
      }
    }
  }
  return { w, g };
}

export function init(world) {
  if (world) stateOf(world);
}

export function snapshot(world) {
  if (!world || !world.players || typeof world.players.values !== 'function' || !world.world) {
    return undefined;
  }
  const humans = [];
  for (const q of world.players.values()) {
    if (!q || q.dead || q.wild || q.npc || q.bot) continue;
    if (typeof q.x !== 'number' || typeof q.y !== 'number') continue;
    humans.push(q);
    if (humans.length >= MAX_HUMANS) break;
  }
  if (!humans.length) return undefined;

  const st = stateOf(world);
  const rows = [];
  let key = '';
  for (const q of humans) {
    const tx = Math.floor(q.x / TILE);
    const ty = Math.floor(q.y / TILE);
    const b = typeof world.biomeAt === 'function' ? world.biomeAt(q.x, q.y) : world.world.biome(tx, ty);
    rows.push({ q, tx, ty, b });
    key += q.id + ':' + tx + ',' + ty + ',' + b + ';';
  }
  if (st.cache && st.key === key) return st.cache;

  const p = [];
  for (const row of rows) {
    const { w, g } = scan(world, row.tx, row.ty);
    p.push([row.q.id, row.b, w, g]);
  }
  st.cache = { v: 1, p };
  st.key = key;
  return st.cache;
}

export default { id: 'tile-motion', on: true, init, snapshot };
