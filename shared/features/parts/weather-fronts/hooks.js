// Stateful weather-front hooks; pure geometry lives in ./path.js.

import { FIELD_WEATHER, weatherKind } from '../../../fieldWeather.js';
import { WATER } from '../../../rules.js';
import { TILE } from '../../../world/util.js';
import { FRONT, MAX_SNAPSHOT_PLAYERS, frontsAt, frontAt, compass } from './path.js';

// Per-world state keyed by the world object: players maps player id -> { inside, cd }, refs maps
// player id -> player object so the snapshot can skip entities that are no longer human.
const worlds = new WeakMap();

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

/** Create per-world state; never touches world.featureState. */
export function init(world) {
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
export function playerTick(world, p, dt) {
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
export function input(world, p, msg) {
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
export function snapshot(world, p) {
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
