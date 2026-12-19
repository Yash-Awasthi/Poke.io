// Lure module: GO-style incense that draws wild Pokemon towards a walking human.
// State per world lives in a WeakMap keyed by the world; nothing touches world.featureState.
// Randomness comes only from hash32 and the fixed draws inside world.addPlayer -> reset.

import { hash32 } from '../worldevents.js';
import { TILE, WORLD } from '../map.js';
import { clamp } from '../world/util.js';

const KINDS = Object.freeze([
  Object.freeze({ id: 'normal', n: 'Incense', types: null }),
  Object.freeze({ id: 'mossy', n: 'Mossy Lure', types: Object.freeze(['grass', 'bug']) }),
  Object.freeze({ id: 'magnetic', n: 'Magnetic Lure', types: Object.freeze(['electric', 'steel']) }),
  Object.freeze({ id: 'frost', n: 'Frost Lure', types: Object.freeze(['ice', 'water']) }),
]);

const MAX_CHARGES = 3;
const CHARGE_DIST = 600;
const LURE_TIME = 90;
const SPAWN_EVERY = 8;
const COOL = 30;
const SPAWN_MIN = 90;
const SPAWN_MAX = 140;
const MAX_SPAWNS = 11;
const JUMP_IGNORE = 300;
const WILD_HEADROOM = 12;
const SNAP_CAP = 16;

const TXT = Object.freeze({
  notNow: 'Not now.',
  already: 'A lure is already burning.',
  noCharge: 'No lure charges. Walk 600 px to earn one.',
  fizzled: 'The lure fizzled out.',
  burned: 'The lure burned out.',
  lit: k => 'Lit ' + KINDS[k].n + '! Wilds will approach for 90s.',
  cool: s => 'Lure cooldown: ' + s + 's.',
  charged: (c, m) => 'Lure charge earned! (' + c + '/' + m + ')',
  drew: (n, w) => 'Your ' + n + ' drew a wild ' + w + '!',
});

const S = new WeakMap();

function isObj(v) {
  return !!v && (typeof v === 'object' || typeof v === 'function');
}

function state(world) {
  if (!isObj(world)) return null;
  let s = S.get(world);
  if (!s) {
    s = { rows: new Map() };
    S.set(world, s);
  }
  return s;
}

function newRow(x, y) {
  return {
    charges: 1,
    dist: 0,
    lx: Number.isFinite(x) ? x : 0,
    ly: Number.isFinite(y) ? y : 0,
    hasPos: Number.isFinite(x) && Number.isFinite(y),
    cd: 0,
    seq: 0,
    spawned: 0,
    lure: null,
  };
}

function getRow(ws, p) {
  if (!ws || !ws.rows) return null;
  let row = ws.rows.get(p.id);
  if (!row) {
    row = newRow(p.x, p.y);
    ws.rows.set(p.id, row);
  }
  return row;
}

function say(world, p, s) {
  if (!world || !p) return;
  if (Array.isArray(world.fx)) {
    world.fx.push({ k: 'txt', id: p.id, s });
  }
}

function realHuman(world, p) {
  if (!isObj(world) || !p) return null;
  const players = world.players;
  if (!players || typeof players.get !== 'function') return null;
  const me = players.get(p.id);
  if (!me || me !== p || me.bot || me.wild || me.npc) return null;
  return me;
}

function inNoLure(world, p) {
  return !!(world.over || world.mode === 'br' || p.duel || p.race);
}

function kindIndex(kind) {
  const idx = KINDS.findIndex(x => x.id === kind);
  return idx < 0 ? 0 : idx;
}

function poolFor(world, kinds, region) {
  const starters = Array.isArray(world.starters) ? world.starters : [];
  const all = starters.slice();
  if (!all.length) return all;
  if (!kinds.types) return all;
  let typed = null;
  try {
    typed = world.typed;
  } catch {
    typed = null;
  }
  if (typeof typed !== 'function') return all;
  let pool = all.filter(b => {
    try {
      return !!typed.call(world, b, kinds.types, region);
    } catch {
      return false;
    }
  });
  if (!pool.length) pool = all;
  return pool;
}

function spawnLureWild(world, p, row, l) {
  const players = world && world.players;
  if (!players || typeof players.values !== 'function') return false;
  let wilds = 0;
  for (const q of players.values()) {
    if (q && q.wild) wilds++;
  }
  const target = world.wildTarget || 0;
  if (wilds > target + WILD_HEADROOM) return false;

  const kinds = KINDS[l.k] || KINDS[0];
  const region = typeof world.regionOf === 'function' ? world.regionOf(p.x, p.y) : null;
  const key = salt => hash32(world.seed, 'lure', p.id, row.seq, l.n, salt);

  const pool = poolFor(world, kinds, region);
  if (!pool.length) return false;

  const base = pool[key('sp') % pool.length];
  const sp = base;
  const L = clamp((p.lvl | 0) + 2 + (key('lv') % 3), 5, 100);
  const ang = ((key('an') % 360) * Math.PI) / 180;
  const dist = SPAWN_MIN + (key('di') % (SPAWN_MAX - SPAWN_MIN + 1));
  const x = clamp(Math.round(p.x + Math.cos(ang) * dist), TILE * 4, WORLD - TILE * 4);
  const y = clamp(Math.round(p.y + Math.sin(ang) * dist), TILE * 4, WORLD - TILE * 4);

  const made = world.addPlayer('', base, { wild: true });
  if (!made) return false;
  const w = world.place(made, base, sp, L, x, y);
  if (!w) return false;

  l.n++;
  row.spawned++;
  const name = typeof world.spName === 'function' ? world.spName(w) : base;
  say(world, p, TXT.drew(kinds.n, name));
  return true;
}

function stepCharge(world, p, row, dt) {
  row.cd = Math.max(0, row.cd - dt);
  if (!row.hasPos) {
    row.lx = p.x;
    row.ly = p.y;
    row.hasPos = true;
    return;
  }
  const px = Number.isFinite(p.x) ? p.x : row.lx;
  const py = Number.isFinite(p.y) ? p.y : row.ly;
  const d = Math.hypot(px - row.lx, py - row.ly);
  row.lx = px;
  row.ly = py;
  if (!(d > 0 && d <= JUMP_IGNORE)) return;
  if (inNoLure(world, p)) return;
  if (!(row.charges < MAX_CHARGES) && row.dist >= CHARGE_DIST) {
    row.dist = Math.min(row.dist, CHARGE_DIST);
    return;
  }
  row.dist += d;
  while (row.dist >= CHARGE_DIST) {
    row.dist -= CHARGE_DIST;
    if (row.charges < MAX_CHARGES) {
      row.charges++;
      say(world, p, TXT.charged(row.charges, MAX_CHARGES));
    } else {
      row.dist = Math.min(row.dist, CHARGE_DIST);
      break;
    }
  }
}

function endLure(row, burned) {
  row.lure = null;
  row.cd = COOL;
  if (burned) row.spawned = 0;
}

function stepLure(world, p, row, dt) {
  if (!row.lure) return;
  if (p.dead || inNoLure(world, p)) {
    endLure(row, false);
    say(world, p, TXT.fizzled);
    return;
  }
  const l = row.lure;
  l.t += dt;
  l.next -= dt;
  if (l.t >= LURE_TIME) {
    endLure(row, true);
    say(world, p, TXT.burned);
    return;
  }
  while (l.next <= 0) {
    l.next += SPAWN_EVERY;
    if (l.n >= MAX_SPAWNS) break;
    spawnLureWild(world, p, row, l);
  }
}

function handleInspect(world, p, row) {
  const nextIn = Math.ceil(CHARGE_DIST - row.dist);
  let tail;
  if (row.lure) {
    const l = row.lure;
    const left = Math.ceil(LURE_TIME - l.t);
    tail = ', ' + KINDS[l.k].n + ' burning ' + left + 's left, ' + l.n + ' drawn';
  } else if (row.cd > 0) {
    tail = ', cooldown ' + Math.ceil(row.cd) + 's';
  } else {
    tail = ', none burning';
  }
  say(
    world,
    p,
    'Lures: ' + row.charges + '/' + MAX_CHARGES + ' charges (next in ' + nextIn + ' px)' + tail + '.',
  );
  return true;
}

function handleLight(world, p, me, row, msg) {
  if (inNoLure(world, me)) {
    say(world, p, TXT.notNow);
    return true;
  }
  const k = kindIndex(msg.kind);
  if (row.lure) {
    say(world, p, TXT.already);
    return true;
  }
  if (row.cd > 0) {
    say(world, p, TXT.cool(Math.ceil(row.cd)));
    return true;
  }
  if (row.charges < 1) {
    say(world, p, TXT.noCharge);
    return true;
  }
  row.charges--;
  row.seq++;
  row.spawned = 0;
  row.lure = { k, t: 0, next: SPAWN_EVERY, n: 0 };
  say(world, p, TXT.lit(k));
  return true;
}

function snapshotRow(row) {
  const lure = row ? row.lure : null;
  const spawned = lure ? lure.n : 0;
  const tLeft = lure ? Math.ceil(Math.max(0, LURE_TIME - lure.t)) : 0;
  const kind = lure ? lure.k : -1;
  return { lure, spawned, tLeft, kind, charges: row ? row.charges : 1 };
}

function wantsRow(row) {
  const info = snapshotRow(row);
  if (info.lure) return true;
  if (info.charges !== 1) return true;
  if (info.spawned > 0) return true;
  return false;
}

export default {
  id: 'lure-module',
  on: true,

  init(world) {
    try {
      state(world);
    } catch {
      // never throw from a hook
    }
  },

  tick(world, dt) {
    try {
      const ws = S.get(world);
      if (!ws || !ws.rows) return;
      const players = world && world.players;
      if (!players || typeof players.has !== 'function') return;
      for (const pid of ws.rows.keys()) {
        if (!players.has(pid)) ws.rows.delete(pid);
      }
    } catch {
      // never throw from a hook
    }
  },

  playerTick(world, p, dt) {
    try {
      const me = realHuman(world, p);
      if (!me) return;
      if (!Number.isFinite(dt) || dt <= 0) return;
      const ws = state(world);
      if (!ws) return;
      const row = getRow(ws, p);
      if (!row) return;
      if (me.dead) {
        row.cd = Math.max(0, row.cd - dt);
        if (row.lure) {
          endLure(row, false);
          say(world, p, TXT.fizzled);
        }
        return;
      }
      stepCharge(world, p, row, dt);
      stepLure(world, p, row, dt);
    } catch {
      // never throw from a hook
    }
  },

  input(world, p, msg) {
    try {
      if (!msg || msg.f !== 'lure-module') return;
      const op = msg.op;
      if (op !== 'light' && op !== 'inspect') return;
      const me = realHuman(world, p);
      if (!me || me.dead) return;
      const ws = state(world);
      if (!ws) return;
      const row = getRow(ws, p);
      if (!row) return;
      if (op === 'inspect') {
        handleInspect(world, p, row);
        return;
      }
      handleLight(world, p, me, row, msg);
    } catch {
      // never throw from a hook
    }
  },

  snapshot(world, p) {
    try {
      const ws = S.get(world);
      if (!ws || !ws.rows) return undefined;
      const players = world && world.players;
      if (!players || typeof players.has !== 'function') return undefined;
      const out = [];
      for (const entry of ws.rows) {
        const pid = entry[0];
        const row = entry[1];
        if (!players.has(pid)) continue;
        if (!wantsRow(row)) continue;
        const info = snapshotRow(row);
        out.push([pid, info.kind, info.tLeft, info.charges, info.spawned]);
        if (out.length >= SNAP_CAP) break;
      }
      return out.length ? { a: out } : undefined;
    } catch {
      return undefined;
    }
  },
};
