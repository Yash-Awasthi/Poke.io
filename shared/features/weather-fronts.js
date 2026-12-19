// Weather fronts (user_requirement.md item 7): three slow-moving storms drift across the world along
// pure hash-derived paths (rain, sun, sandstorm, snow). Walking into a front announces it in the feed,
// sets a short shared field weather so the existing field-weather tables apply, and rain fronts drench
// the trainer. A forecast action reports the nearest front and its distance in tiles.
//
// Contract (shared feature module):
//   default export { id, on, init, playerTick, input, snapshot }
//   named export frontsAt(seed, time)
// All geometry is a pure function of (world.seed, world.time); no world.rand() calls are ever made.
// Per-world state lives in a WeakMap keyed by world; world.featureState is never touched.

import { FIELD_WEATHER, weatherKind } from '../fieldWeather.js';
import { WATER } from '../rules.js';
import { hash01, hash32 } from '../chunkgen.js';
import { WORLD, TILE, clamp } from '../world/util.js';

export const FRONT = Object.freeze({
  count: 3,
  speed: 22,
  radiusMin: 720,
  radiusMax: 1080,
  fieldTime: 6,
  cooldown: 24,
  forecastRange: 2600,
});

const KINDS = Object.freeze(['rain', 'sun', 'sand', 'snow']);

// Margin kept clear of the world border when a front wraps around the map.
const EDGE = TILE * 4;
const SPAN = WORLD - EDGE * 2;

// Compass rose for screen-space coordinates (x east, y south): index 0 is east, stepping clockwise.
const COMPASS = Object.freeze(['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE']);
const MAX_SNAPSHOT_PLAYERS = 6;

// Per-world state keyed by the world object: players maps player id -> { inside, cd }, refs maps
// player id -> player object so the snapshot can skip entities that are no longer human.
const worlds = new WeakMap();

/** Wrap a world coordinate along the drift axis into the playable interior, modulo the map span. */
function wrap(v) {
  if (!Number.isFinite(v) || SPAN <= 0) return clamp(Number.isFinite(v) ? v : EDGE, EDGE, WORLD - EDGE);
  const m = ((v - EDGE) % SPAN + SPAN) % SPAN;
  return clamp(EDGE + m, EDGE, WORLD - EDGE);
}

/** 8-way compass name for an atan2(dy, dx) angle in screen space (north is -y). */
function compass(angle) {
  const step = Math.PI / 4;
  const idx = ((Math.round(angle / step) % 8) + 8) % 8;
  return COMPASS[idx];
}

/** Whether an entity is a live human trainer that can interact with weather fronts. */
function isHuman(p) {
  return !!p
    && !p.wild
    && !p.npc
    && !p.bot
    && !p.dead
    && p.hp > 0
    && !p.duel
    && Number.isFinite(p.x)
    && Number.isFinite(p.y);
}

/** Queue a client event on the world's fx channel when one exists (smoke fakes may omit it). */
function emit(world, ev) {
  if (world && Array.isArray(world.fx)) world.fx.push(ev);
}

/**
 * Pure front geometry at a given seed and world time. Each front has a fixed kind, heading, speed,
 * radius and origin derived from the seed; its position is the origin advanced along the heading by
 * speed * time and wrapped into the map. Returns a frozen array of frozen { i, k, x, y, r } records.
 */
export function frontsAt(seed, time) {
  const t = Number.isFinite(time) ? time : 0;
  const out = [];
  for (let i = 0; i < FRONT.count; i++) {
    const kind = KINDS[hash32(seed, 'front-k', i) % KINDS.length];
    const heading = hash01(seed, 'front-h', i) * Math.PI * 2;
    const spd = FRONT.speed * (0.8 + 0.4 * hash01(seed, 'front-s', i));
    const r = FRONT.radiusMin + (FRONT.radiusMax - FRONT.radiusMin) * hash01(seed, 'front-r', i);
    const x0 = hash01(seed, 'front-x', i) * WORLD;
    const y0 = hash01(seed, 'front-y', i) * WORLD;
    const x = wrap(x0 + Math.cos(heading) * spd * t);
    const y = wrap(y0 + Math.sin(heading) * spd * t);
    out.push(Object.freeze({
      i,
      k: kind,
      x: Math.round(x),
      y: Math.round(y),
      r: Math.round(r),
    }));
  }
  return Object.freeze(out);
}

/** Fresh per-world state container. */
function freshState() {
  return { players: new Map(), refs: new Map() };
}

/** Look up or lazily create the per-world state. */
function stateFor(world) {
  let st = worlds.get(world);
  if (!st) {
    st = freshState();
    worlds.set(world, st);
  }
  return st;
}

/** Per-player front state record: { inside, cd }. */
function playerState(st, pid) {
  let ps = st.players.get(pid);
  if (!ps) {
    ps = { inside: null, cd: 0 };
    st.players.set(pid, ps);
  }
  return ps;
}

/** The front containing a point, or null. Overlapping fronts resolve to the nearest centre. */
function frontAt(fronts, x, y) {
  let hit = null;
  let best = Infinity;
  for (const f of fronts) {
    const d = Math.hypot(x - f.x, y - f.y);
    if (d <= f.r && d < best) {
      best = d;
      hit = f;
    }
  }
  return hit;
}

/** Create per-world state; never touches world.featureState. */
function init(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return null;
  const st = freshState();
  worlds.set(world, st);
  return st;
}

/**
 * Advance one player against the fronts: detect the front they stand in (or none), announce entry
 * with a text line, trigger the 6 s shared field weather on entry when off cooldown and not already
 * that kind, announce it in the feed, and keep rain fronts drenching unprotected trainers.
 */
function playerTick(world, p, dt) {
  if (!isHuman(p)) return;
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return;
  const st = stateFor(world);
  const pid = p.id;
  st.refs.set(pid, p);
  const ps = playerState(st, pid);
  const time = Number.isFinite(world.time) ? world.time : 0;
  const fronts = frontsAt(world.seed, time);
  const f = frontAt(fronts, p.x, p.y);

  if (!f) {
    ps.inside = null;
    return;
  }

  if (ps.inside !== f.k) {
    ps.inside = f.k;
    const info = FIELD_WEATHER.kinds[f.k];
    const label = info ? info.label : f.k;
    emit(world, { k: 'txt', id: p.id, s: label + ' front' });
    if (time >= ps.cd && typeof world.setWeather === 'function' && world.fieldKind?.() !== f.k) {
      world.setWeather(f.k, FRONT.fieldTime, p);
      ps.cd = time + FRONT.cooldown;
      const who = world.label ? world.label(p) : p.name;
      emit(world, { k: 'feed', s: 'A ' + String(label).toLowerCase() + ' front rolls over ' + who + '!' });
    }
  }

  // Rain fronts drench the trainer so the existing water-logged / Conducted rules can fire.
  if (ps.inside === 'rain' && !p.A?.magicGuard && (p.wet || 0) < WATER.wet) {
    p.wet = WATER.wet;
  }
}

/**
 * Player action hook. `forecast` reports the nearest front and its distance in tiles with an 8-way
 * compass bearing. Other acts, non-human entities and null players are ignored.
 */
function input(world, p, msg) {
  if (!msg || msg.act !== 'forecast') return;
  if (!isHuman(p)) return;
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return;
  const time = Number.isFinite(world.time) ? world.time : 0;
  const fronts = frontsAt(world.seed, time);
  if (!fronts.length) return;

  let nearest = fronts[0];
  let dist = Math.hypot(nearest.x - p.x, nearest.y - p.y);
  for (let i = 1; i < fronts.length; i++) {
    const f = fronts[i];
    const d = Math.hypot(f.x - p.x, f.y - p.y);
    if (d < dist) {
      nearest = f;
      dist = d;
    }
  }
  const kind = weatherKind(nearest.k) || nearest.k;
  const info = FIELD_WEATHER.kinds[kind];
  const label = info ? info.label : kind;
  const angle = Math.atan2(nearest.y - p.y, nearest.x - p.x);
  emit(world, {
    k: 'txt',
    id: p.id,
    s: 'Nearest front: ' + label + ', ' + Math.round(dist / TILE) + ' tiles ' + compass(angle),
  });
}

/**
 * Snapshot fragment for the client: front geometry (without indices) plus the humans currently
 * inside a front or cooling down from one, capped so the JSON stays comfortably under 2 KB.
 */
function snapshot(world, p) {
  const time = world && Number.isFinite(world.time) ? world.time : 0;
  const seed = world ? world.seed : 0;
  const fr = frontsAt(seed, time).map(f => ({ k: f.k, x: f.x, y: f.y, r: f.r }));
  const v = {};
  const st = world ? worlds.get(world) : null;
  if (st) {
    let n = 0;
    for (const [pid, ps] of st.players) {
      if (n >= MAX_SNAPSHOT_PLAYERS) break;
      const ref = st.refs.get(pid);
      if (!isHuman(ref)) continue;
      if (!ps.inside && !(ps.cd > time)) continue;
      v[pid] = {
        k: ps.inside || '',
        c: Math.ceil(Math.max(0, ps.cd - time)),
      };
      n++;
    }
  }
  return { fr, v };
}

export default {
  id: 'weather-fronts',
  on: true,
  init,
  playerTick,
  input,
  snapshot,
};
