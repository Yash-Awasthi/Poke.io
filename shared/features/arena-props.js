// Typed breakable arena props: deterministic seed-on-approach props, O(1) solid lookup,
// event/roll shattering and short deterministic debris. Pure module: no world RNG, clocks or DOM.
import { hash32 } from '../chunkgen.js';

export const PROPS = Object.freeze({
  cell: 64,
  max: 64,
  maxSnap: 24,
  debrisMax: 8,
  hpByType: Object.freeze({ crate: 2, pod: 1, pillar: 3 }),
  radius: 18,
});

export const TYPES = Object.freeze(['crate', 'pod', 'pillar']);

const FX_KINDS = new Set(['melee', 'aoe', 'quake', 'beam', 'boom', 'strike']);
const TWO_PI = Math.PI * 2;
const SEED_RANGE = 420;
const SEED_PER_HUMAN = 2;
const DEBRIS_TTL = 0.6;
const PASS_KEY = Symbol.for('pokeio.featurePass.handlers');
const PASS_MARK = Symbol.for('pokeio.featurePass.dispatcher');

// Per-world state: { grid: Map<'cx,cy', prop>, debris: [] }.
const S = new WeakMap();

function stateOf(world) {
  return world && typeof world === 'object' ? S.get(world) : undefined;
}

function hpOf(ty) {
  return PROPS.hpByType[ty] ?? 1;
}

function cellKey(cx, cy) {
  return cx + ',' + cy;
}

function isHuman(p) {
  return !!p && !p.dead && !p.bot && !p.wild && !p.npc;
}

// Own cell first; only large entities pay for the 8 neighbouring cells (still O(1)).
function anyCell(x, y, rr, fn) {
  const cell = PROPS.cell;
  const cx = Math.floor(x / cell);
  const cy = Math.floor(y / cell);
  if (fn(cx, cy)) return true;
  if (!(rr > cell / 2)) return false;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      if (fn(cx + dx, cy + dy)) return true;
    }
  }
  return false;
}

function hasPropAt(st, x, y, rr) {
  const r2 = PROPS.radius * PROPS.radius;
  return anyCell(x, y, rr, (cx, cy) => {
    const prop = st.grid.get(cellKey(cx, cy));
    if (!prop) return false;
    const dx = prop.x - x;
    const dy = prop.y - y;
    return dx * dx + dy * dy <= r2;
  });
}

function debrisAngle(world, key, prop) {
  const seed = Number.isFinite(world?.seed) ? world.seed : 0;
  const h = hash32(seed, key, Math.round(prop.x), Math.round(prop.y), 'arena-props-debris');
  return (h / 4294967296) * TWO_PI;
}

function spawnDebris(world, st, key, prop) {
  st.debris.push({ x: prop.x, y: prop.y, a: debrisAngle(world, key, prop), ttl: DEBRIS_TTL });
  while (st.debris.length > PROPS.debrisMax) st.debris.shift();
}

// Removing a broken prop is one Map.delete, so collision lookup stays O(1).
function breakProp(world, st, key, prop) {
  if (!st.grid.has(key)) return;
  st.grid.delete(key);
  spawnDebris(world, st, key, prop);
}

function damageProp(world, st, key, prop, dmg) {
  if (!prop || !st.grid.has(key)) return;
  const hp = Number.isFinite(prop.hp) ? prop.hp : hpOf(prop.ty);
  const next = Math.max(0, hp - dmg);
  if (next <= 0) breakProp(world, st, key, prop);
  else prop.hp = next;
}

function breakAround(world, st, x, y, radius, dmg) {
  const touch = [];
  const r2 = radius * radius;
  anyCell(x, y, PROPS.cell * 2, (cx, cy) => {
    const key = cellKey(cx, cy);
    const prop = st.grid.get(key);
    if (!prop) return false;
    const dx = prop.x - x;
    const dy = prop.y - y;
    if (dx * dx + dy * dy <= r2) touch.push([key, prop]);
    return false;
  });
  for (const [key, prop] of touch) damageProp(world, st, key, prop, dmg);
  return touch.length;
}

function installPass(world) {
  try {
    let reg = world[PASS_KEY];
    if (!(reg instanceof Map)) {
      reg = new Map();
      Object.defineProperty(world, PASS_KEY, { value: reg, enumerable: false, configurable: true });
    }
    const handler = (tag, payload) => pass.call(world, tag, payload);
    reg.set('arena-props', handler);
    const existing = world.featurePass;
    if (typeof existing === 'function' && existing[PASS_MARK]) return;
    const base = typeof existing === 'function' ? existing : null;
    const dispatcher = function featurePass(idOrTag, tagOrPayload, maybePayload) {
      const handlers = this && this[PASS_KEY];
      const three = arguments.length >= 3;
      const id = three ? idOrTag : null;
      const tag = three ? tagOrPayload : idOrTag;
      const payload = three ? maybePayload : tagOrPayload;
      if (handlers instanceof Map) {
        if (id !== null) {
          const fn = handlers.get(id);
          if (typeof fn === 'function') {
            try {
              const out = fn(tag, payload);
              if (out !== undefined) return out;
            } catch {
              // fall through to base
            }
          }
        } else {
          for (const fn of handlers.values()) {
            let out;
            try {
              out = fn(tag, payload);
            } catch {
              out = undefined;
            }
            if (out !== undefined) return out;
          }
        }
      }
      if (base) {
        try {
          return base.apply(this, arguments);
        } catch {
          return undefined;
        }
      }
      return undefined;
    };
    dispatcher[PASS_MARK] = true;
    Object.defineProperty(world, 'featurePass', {
      value: dispatcher,
      enumerable: false,
      writable: true,
      configurable: true,
    });
  } catch {
    // Non-extensible world: no pass seam.
  }
}

export function init(world) {
  if (!world || typeof world !== 'object') return;
  S.set(world, { grid: new Map(), debris: [] });
  installPass(world);
}

export function pass(tag, payload) {
  const world = this;
  const st = stateOf(world);
  if (!st) return undefined;
  if (tag === 'blocked') {
    const x = payload?.x;
    const y = payload?.y;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
    const p = payload?.p;
    const rr = p && Number.isFinite(p.r) ? Math.max(0, p.r) : 0;
    return hasPropAt(st, x, y, rr) ? true : undefined;
  }
  if (tag === 'moved') {
    const p = payload?.p;
    const x = Number.isFinite(payload?.x) ? payload.x : p?.x;
    const y = Number.isFinite(payload?.y) ? payload.y : p?.y;
    if (!p || !(p.roll > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return undefined;
    const rr = Number.isFinite(p.r) ? Math.max(0, p.r) : 0;
    breakAround(world, st, x, y, rr + PROPS.radius, 1);
    return undefined;
  }
  return undefined;
}

export function playerTick(world, p, dt) {
  if (!isHuman(p) || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
  if (world?.opts && world.opts.arenaProps === false) return;
  const st = stateOf(world);
  if (!st || st.grid.size >= PROPS.max) return;
  const cell = PROPS.cell;
  const range = SEED_RANGE;
  const minX = Math.floor((p.x - range) / cell);
  const maxX = Math.floor((p.x + range) / cell);
  const minY = Math.floor((p.y - range) / cell);
  const maxY = Math.floor((p.y + range) / cell);
  const seed = Number.isFinite(world.seed) ? world.seed : 0;
  let placed = 0;
  for (let cy = minY; cy <= maxY && placed < SEED_PER_HUMAN && st.grid.size < PROPS.max; cy++) {
    for (let cx = minX; cx <= maxX && placed < SEED_PER_HUMAN && st.grid.size < PROPS.max; cx++) {
      const key = cellKey(cx, cy);
      if (st.grid.has(key)) continue;
      const h = hash32(seed, cx, cy, 'arena-props');
      if (h % PROPS.max !== 0) continue;
      const x = cx * cell + 8 + ((h >>> 8) % (cell - 16));
      const y = cy * cell + 8 + ((h >>> 16) % (cell - 16));
      if (Math.hypot(x - p.x, y - p.y) > range) continue;
      if (typeof world.solid === 'function' && world.solid(p, x, y)) continue;
      const ty = TYPES[(h >>> 24) % TYPES.length];
      st.grid.set(key, { x, y, ty, hp: hpOf(ty), cx, cy });
      placed++;
    }
  }
}

export function tick(world, dt) {
  const st = stateOf(world);
  if (!st || !st.debris.length) return;
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  let w = 0;
  for (let i = 0; i < st.debris.length; i++) {
    const d = st.debris[i];
    if (!d) continue;
    d.ttl -= step;
    if (d.ttl > 0) st.debris[w++] = d;
  }
  st.debris.length = w;
}

export function onEvent(world, ev) {
  if (!world || !ev || !FX_KINDS.has(ev.k)) return;
  const x = ev.x;
  const y = ev.y;
  const r = ev.r;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(r) || r < 0) return;
  const st = stateOf(world);
  if (!st) return;
  breakAround(world, st, x, y, r + PROPS.radius, r > 70 ? 2 : 1);
}

export function snapshot(world) {
  const st = stateOf(world);
  if (!st) return undefined;
  const c = [];
  for (const prop of st.grid.values()) {
    const ty = TYPES.indexOf(prop.ty);
    if (ty < 0) continue;
    c.push([Math.round(prop.x), Math.round(prop.y), ty, Math.max(0, Math.round(prop.hp))]);
  }
  c.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  const cs = c.slice(0, PROPS.maxSnap);
  const d = [];
  for (const db of st.debris) {
    if (!db) continue;
    const a = ((db.a % TWO_PI) + TWO_PI) % TWO_PI;
    d.push([Math.round(db.x), Math.round(db.y), Math.round(a * 1000) / 1000]);
  }
  const ds = d.slice(-PROPS.debrisMax);
  if (!cs.length && !ds.length) return undefined;
  return { c: cs, d: ds };
}

export default { id: 'arena-props', on: true, init, tick, playerTick, onEvent, snapshot, pass };
