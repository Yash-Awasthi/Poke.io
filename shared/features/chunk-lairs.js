// Chunk lairs (user_requirement.md items 8 and 18): about one 64-tile chunk in eight hosts an
// enterable lair (hidden cave, ancient ruin, underwater grotto or secret cove) derived purely from
// the world seed, chunk coordinates and the chunk's biome. No shared RNG draws: every value is a
// pure hash, so any chunk can be queried alone and in any order.
import { CHUNK, hash32 } from '../chunkgen.js';
import { BIOMES, B } from '../biomes.js';
import { TILE } from '../map.js';

const LAIR = Object.freeze({
  chanceDen: 8,
  minR: 2,
  maxR: 3,
  scanChunks: 8,
  probe: 0.25,
  maxLive: 48,
});

const KINDS = {
  cave: { n: 'Hidden Cave', g: 'cave' },
  ruin: { n: 'Ancient Ruin', g: 'ruin' },
  underwater: { n: 'Underwater Grotto', g: 'water' },
  island: { n: 'Secret Cove', g: 'island' },
};

const BIOME_KIND = {
  [B.SEA]: 'island',
  [B.BEACH]: 'underwater',
  [B.SWAMP]: 'underwater',
  [B.CAVE]: 'cave',
  [B.HILLS]: 'cave',
  [B.VOLCANO]: 'cave',
  [B.DESERT]: 'ruin',
  [B.HAUNTED]: 'ruin',
  [B.CITY]: 'ruin',
  [B.FOREST]: 'ruin',
};

const SPAN = CHUNK * TILE;
const LAVA = 8;

/** Per-world feature state, keyed by the world object. */
const WORLDS = new WeakMap();

/**
 * Pure hash derivation of the lair hosted by chunk (cx, cy), or null when the chunk has none.
 * The lair stays inside the chunk with a two-tile margin around its radius so the whole disc is
 * reachable inside the owning chunk. `id` is stable for up to 1000 chunks per axis.
 */
export function lairForChunk(seed, cx, cy, biomeId) {
  const h = hash32(seed, 'lair', cx, cy);
  if (h % LAIR.chanceDen !== 0) return null;
  const r = LAIR.minR + ((h >>> 5) % (LAIR.maxR - LAIR.minR + 1));
  const span = CHUNK - (r + 2) * 2;
  const lx = r + 2 + ((h >>> 9) % Math.max(1, span));
  const ly = r + 2 + (hash32(seed, 'lair-y', cx, cy) % Math.max(1, span));
  const k = Object.hasOwn(BIOME_KIND, biomeId) ? BIOME_KIND[biomeId] : 'cave';
  return Object.freeze({
    id: cx * 1000 + cy,
    cx,
    cy,
    k,
    n: KINDS[k].n,
    x: (cx * CHUNK + lx) * TILE,
    y: (cy * CHUNK + ly) * TILE,
    r: r * TILE,
  });
}

function worldState(world) {
  let ws = WORLDS.get(world);
  if (!ws) {
    ws = { acc: 0, players: new Map() };
    WORLDS.set(world, ws);
  }
  return ws;
}

function playerState(ws, p) {
  let st = ws.players.get(p);
  if (!st) {
    st = { seen: new Set(), spawned: new Set(), cur: 0, acc: 0 };
    ws.players.set(p, st);
  }
  return st;
}

function isHuman(p) {
  if (!p || p.wild || p.npc || p.bot || p.dead) return false;
  if (p.hp !== undefined && p.hp !== null && !(p.hp > 0)) return false;
  return Number.isFinite(p.x) && Number.isFinite(p.y);
}

function playerList(world) {
  const pl = world?.players;
  if (!pl) return [];
  if (typeof pl.values === 'function') return [...pl.values()];
  if (Array.isArray(pl)) return pl;
  return [];
}

function liveCount(world) {
  const pl = world?.players;
  if (pl && typeof pl.size === 'number') return pl.size;
  return playerList(world).length;
}

function pushFx(world, ev) {
  if (Array.isArray(world?.fx)) world.fx.push(ev);
}

/** Biome at the centre of chunk (cx, cy), or undefined when the world cannot answer. */
function chunkBiome(world, cx, cy) {
  if (typeof world?.biomeAt !== 'function') return undefined;
  return world.biomeAt((cx + 0.5) * SPAN, (cy + 0.5) * SPAN);
}

/** All lairs in the 3x3 chunk neighbourhood of pixel position (x, y) with their distances. */
function nearLairs(world, x, y) {
  if (!world || !Number.isFinite(x) || !Number.isFinite(y)) return [];
  const cx = Math.floor(x / SPAN);
  const cy = Math.floor(y / SPAN);
  const out = [];
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const qx = cx + ox;
      const qy = cy + oy;
      const lair = lairForChunk(world.seed, qx, qy, chunkBiome(world, qx, qy));
      if (!lair) continue;
      out.push({ lair, dist: Math.hypot(x - lair.x, y - lair.y) });
    }
  }
  return out;
}

function speciesTypes(world, sp, p) {
  const form = world.formFor ? world.formFor(sp, p.rf) : sp;
  const t = world.d?.pokemon?.[form]?.t;
  if (Array.isArray(t)) return t;
  return typeof t === 'string' ? [t] : [];
}

/** Species list for the guardian: starters whose types overlap the lair biome's native types. */
function guardianList(world, biome, p) {
  const starters = Array.isArray(world.starters) ? world.starters : [];
  if (!starters.length) return [];
  const native = BIOMES[biome]?.types;
  if (Array.isArray(native) && native.length) {
    const matched = starters.filter(sp => speciesTypes(world, sp, p).some(t => native.includes(t)));
    if (matched.length) return matched;
  }
  return starters;
}

function spawnGuardian(world, p, lair, st) {
  const biome = typeof world.biomeAt === 'function' ? world.biomeAt(lair.x, lair.y) : undefined;
  const list = guardianList(world, biome, p);
  if (!list.length) return;
  const sp = list[hash32(world.seed, 'lair-g', lair.cx, lair.cy) % list.length];
  const lvl = Math.max(4, Math.min(100, (p.lvl || 5) + 1));
  const a = ((hash32(world.seed, 'lair-a', lair.cx, lair.cy) % 360) * Math.PI) / 180;
  const [sx, sy] = [lair.x + Math.cos(a) * (lair.r + 24), lair.y + Math.sin(a) * (lair.r + 24)];
  const w = world.addPlayer('', sp, { wild: true, lvl, at: [sx, sy] });
  if (w) {
    w.aggro = p.id;
    w.aggroT = 20;
  }
  st.spawned.add(lair.id);
}

function enterLair(world, p, st, lair) {
  st.seen.add(lair.id);
  const name = world.label ? world.label(p) : p.name;
  pushFx(world, { k: 'feed', s: name + ' discovered a ' + lair.n + '!' });
  pushFx(world, { k: 'txt', id: p.id, s: lair.n + ' discovered!' });

  const centre = typeof world.tile === 'function' ? world.tile(lair.x, lair.y) : 0;
  const blocked = centre === LAVA;
  if (!blocked && !st.spawned.has(lair.id) && liveCount(world) < LAIR.maxLive && typeof world.addPlayer === 'function') {
    spawnGuardian(world, p, lair, st);
  }

  if (typeof world.spawnOrb === 'function') {
    world.spawnOrb('x', lair.x + 10, lair.y + 10, 1);
    world.spawnOrb('e', lair.x - 10, lair.y, 1);
  }
}

export default {
  id: 'chunk-lairs',
  on: true,

  init(world) {
    if (world) WORLDS.set(world, { acc: 0, players: new Map() });
  },

  playerTick(world, p, dt) {
    if (!world) return false;
    const ws = worldState(world);
    ws.acc += Number.isFinite(dt) ? dt : 0;
    if (ws.acc < LAIR.probe) return false;
    ws.acc = 0;
    if (!isHuman(p)) return false;

    let best = null;
    let bestD = Infinity;
    for (const { lair, dist } of nearLairs(world, p.x, p.y)) {
      if (dist <= lair.r && dist < bestD) {
        best = lair;
        bestD = dist;
      }
    }

    if (!best) {
      const st = ws.players.get(p);
      if (st && st.cur) st.cur = 0;
      return false;
    }

    const st = playerState(ws, p);
    st.cur = best.id;
    if (!st.seen.has(best.id)) enterLair(world, p, st, best);
    return true;
  },

  input(world, p, msg) {
    if (!msg || msg.act !== 'near') return;
    if (!world || !isHuman(p)) return;
    let best = null;
    let bestD = Infinity;
    for (const { lair, dist } of nearLairs(world, p.x, p.y)) {
      if (dist < bestD) {
        best = lair;
        bestD = dist;
      }
    }
    pushFx(world, {
      k: 'txt',
      id: p.id,
      s: best ? best.n + ' ~' + Math.round(bestD / TILE) + ' tiles' : 'No lair nearby',
    });
  },

  snapshot(world, p) {
    const near = [];
    const v = {};
    if (!world) return { near, v };
    const ws = worldState(world);
    const humans = playerList(world).filter(isHuman);

    let fx = null;
    let fy = null;
    for (const h of humans) {
      fx = h.x;
      fy = h.y;
      break;
    }
    if (fx === null) {
      const anchors = typeof world.anchors === 'function' ? world.anchors() : null;
      const a = anchors && anchors.length ? anchors[0] : null;
      if (Array.isArray(a)) {
        fx = a[0];
        fy = a[1];
      } else if (a) {
        fx = a.x;
        fy = a.y;
      }
    }

    if (Number.isFinite(fx) && Number.isFinite(fy)) {
      const range = LAIR.scanChunks * CHUNK * TILE;
      near.push(
        ...nearLairs(world, fx, fy)
          .filter(e => e.dist <= range)
          .sort((a, b) => a.dist - b.dist)
          .slice(0, 2)
          .map(e => ({ i: e.lair.id, k: e.lair.k, x: e.lair.x, y: e.lair.y, r: e.lair.r })),
      );
    }

    let n = 0;
    for (const h of humans) {
      if (n >= 6) break;
      const st = ws.players.get(h);
      v[h.id] = { c: st ? st.cur : 0, n: st ? st.seen.size : 0 };
      n++;
    }

    return { near, v };
  },
};
