import { hash32 } from '../../../worldevents.js';
import { TILE, WORLD } from '../../../map.js';
import { clamp } from '../../../world/util.js';
import {
  KINDS,
  MAX_CHARGES,
  CHARGE_DIST,
  LURE_TIME,
  SPAWN_EVERY,
  COOL,
  SPAWN_MIN,
  SPAWN_MAX,
  MAX_SPAWNS,
  JUMP_IGNORE,
  WILD_HEADROOM,
  SNAP_CAP,
  TXT,
  S,
  state,
  getRow,
  say,
  realHuman,
  inNoLure,
  kindIndex,
} from './shared.js';
import { poolFor } from './pool.js';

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
  say(world, p, 'Lures: ' + row.charges + '/' + MAX_CHARGES + ' charges (next in ' + nextIn + ' px)' + tail + '.');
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

export function init(world) {
  try {
    state(world);
  } catch {
    // never throw from a hook
  }
}

export function tick(world, dt) {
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
}

export function playerTick(world, p, dt) {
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
}

export function input(world, p, msg) {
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
}

export function snapshot(world, p) {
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
}
