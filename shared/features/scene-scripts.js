// Staged town scene scripts: a viewer-only vignette that locks a camera, moves a ghost marker and
// prints short lines once per script per day. Frozen literal scripts picked by hash; zero world RNG,
// zero rewards and zero new world keys. Per-world state lives in a WeakMap.
export const SCENE_TIMEOUT_S = 20;

function freezeAll(v) {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v)) freezeAll(v[k]);
  }
  return v;
}

export const SCENES = freezeAll([
  {
    id: 'square-greeting',
    towns: 'any',
    steps: [
      { op: 'lock' },
      { op: 'face', a: 20 },
      { op: 'wait', s: 0.4 },
      { op: 'say', s: 'A neighbour lifts a hand from across the square.' },
      { op: 'walk', dx: 40, dy: 6, s: 1.2 },
      { op: 'camera', dx: 22, dy: 0, s: 0.9 },
      { op: 'say', s: 'Stalls creak awake and a cart rolls past.' },
      { op: 'unlock' },
    ],
  },
  {
    id: 'fountain-pause',
    towns: 'any',
    steps: [
      { op: 'lock' },
      { op: 'face', a: 120 },
      { op: 'walk', dx: -28, dy: 20, s: 1.1 },
      { op: 'wait', s: 0.6 },
      { op: 'say', s: 'Water ticks against the basin while the town breathes.' },
      { op: 'camera', dx: -16, dy: 8, s: 1 },
      { op: 'say', s: 'A stray leaf circles once and settles.' },
      { op: 'unlock' },
    ],
  },
  {
    id: 'lamp-check',
    towns: 'any',
    steps: [
      { op: 'lock' },
      { op: 'face', a: 270 },
      { op: 'wait', s: 0.3 },
      { op: 'walk', dx: 0, dy: -34, s: 1.3 },
      { op: 'say', s: 'Someone on lamp duty climbs a short ladder.' },
      { op: 'camera', dx: 0, dy: -18, s: 0.8 },
      { op: 'wait', s: 0.4 },
      { op: 'say', s: 'The lantern catches, then steadies.' },
      { op: 'unlock' },
    ],
  },
  {
    id: 'trainer-salute',
    towns: 'any',
    region: 0,
    steps: [
      { op: 'lock' },
      { op: 'face', a: 300 },
      { op: 'walk', dx: 18, dy: -18, s: 0.9 },
      { op: 'wait', s: 0.5 },
      { op: 'say', s: 'A passing trainer tips their cap in salute.' },
      { op: 'camera', dx: 12, dy: -12, s: 0.8 },
      { op: 'say', s: 'Passers-by answer with a nod of their own.' },
      { op: 'unlock' },
    ],
  },
]);

const BY_ID = new Map(SCENES.map(s => [s.id, s]));
const S = new WeakMap();

function stateOf(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return null;
  let st = S.get(world);
  if (!st) {
    st = { runs: new Map(), seen: new Map() };
    S.set(world, st);
  }
  return st;
}

function isHuman(p) {
  return !!p && !p.bot && !p.wild && !p.npc && !p.dead && !p.duel;
}

function clampSec(v, lo, hi) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : lo;
}

export function hash32(...parts) {
  let h = 0x811c9dc5;
  for (const part of parts) {
    const s = String(part);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    h ^= 0x9e3779b9;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  return h >>> 0;
}

function matches(scene, region, town) {
  if (scene.region !== undefined && scene.region !== region) return false;
  if (scene.towns === 'any') return true;
  return Array.isArray(scene.towns) && scene.towns.includes(town);
}

export function sceneFor(seed, region, town, day) {
  const list = SCENES.filter(s => matches(s, region, town));
  if (list.length === 0) return null;
  const idx = hash32(seed ?? 0, region ?? '', town ?? '', day ?? 0) % list.length;
  return list[idx] || null;
}

export function init(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return;
  S.set(world, { runs: new Map(), seen: new Map() });
}

function dayOf(world) {
  return Number.isInteger(world.day) ? world.day : Math.floor((world.time || 0) / 600);
}

function whereOf(world, me) {
  const region = world.regionOf?.(me.x, me.y) ?? me.region;
  const town = me.town || world.nearTown?.(me.x, me.y)?.n;
  return { region, town };
}

export function input(world, p, msg) {
  try {
    const me = world?.players?.get(p?.id);
    if (!me || me !== p) return;
    if (!isHuman(me)) return;
    const st = stateOf(world);
    if (!st) return;
    const op = msg?.op;
    if (op === 'stop') {
      st.runs.delete(me.id);
      return;
    }
    if (op !== 'start') return;
    if (st.runs.has(me.id)) return;
    const { region, town } = whereOf(world, me);
    const day = dayOf(world);
    let script;
    if (msg.id) script = BY_ID.get(msg.id) || null;
    else script = sceneFor(world.seed ?? 0, region, town, day);
    if (!script) return;
    if (st.seen.get(me.id)?.get(script.id) === day) return;
    st.runs.set(me.id, {
      sid: script.id,
      pc: 0,
      t: world.time || 0,
      wait: 0,
      locked: false,
      pan: null,
      ghost: { x: me.x, y: me.y, dx: 0, dy: 0, walking: false },
      day,
    });
  } catch {}
}

function finish(st, pid, run) {
  let sm = st.seen.get(pid);
  if (!sm) {
    sm = new Map();
    st.seen.set(pid, sm);
  }
  sm.set(run.sid, run.day);
  st.runs.delete(pid);
}

function pushFx(world, ev) {
  if (Array.isArray(world.fx)) world.fx.push(ev);
}

export function tick(world, dt) {
  const st = S.get(world);
  if (!st || st.runs.size === 0) return;
  const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
  for (const [pid, run] of [...st.runs]) {
    const me = world.players?.get(pid);
    if (!isHuman(me)) {
      st.runs.delete(pid);
      continue;
    }
    if ((world.time || 0) - run.t > SCENE_TIMEOUT_S) {
      st.runs.delete(pid);
      continue;
    }
    if (run.wait > 0) {
      run.wait = Math.max(0, run.wait - step);
      continue;
    }
    const script = BY_ID.get(run.sid);
    if (!script) {
      st.runs.delete(pid);
      continue;
    }
    const cur = script.steps[run.pc];
    if (!cur) {
      finish(st, pid, run);
      continue;
    }
    if (cur.op === 'lock') {
      run.locked = true;
      run.pc++;
    } else if (cur.op === 'face') {
      const rad = ((Number(cur.a) || 0) * Math.PI) / 180;
      run.ghost.dx = Math.cos(rad) * 6;
      run.ghost.dy = Math.sin(rad) * 6;
      run.pc++;
    } else if (cur.op === 'walk') {
      run.ghost.walking = true;
      run.wait = clampSec(cur.s, 0.05, 2);
      run.ghost.x += Number(cur.dx) || 0;
      run.ghost.y += Number(cur.dy) || 0;
      run.pc++;
    } else if (cur.op === 'wait') {
      run.wait = clampSec(cur.s, 0.05, 2);
      run.pc++;
    } else if (cur.op === 'say') {
      const line = String(cur.s ?? '').slice(0, 120);
      pushFx(world, { k: 'txt', id: pid, s: line });
      pushFx(world, { k: 'feature-cue', cue: 'self', ty: 'scene', id: pid });
      run.pc++;
    } else if (cur.op === 'camera') {
      run.pan = {
        x: Number(cur.dx) || 0,
        y: Number(cur.dy) || 0,
        t: Math.max(0.05, Number(cur.s) || 0.05),
      };
      run.pc++;
    } else if (cur.op === 'unlock') {
      finish(st, pid, run);
    } else {
      run.pc++;
    }
  }
}

export function playerTick(world, p, dt) {
  const st = S.get(world);
  if (!st) return;
  const players = world.players;
  if (players && typeof players.has === 'function') {
    for (const pid of [...st.seen.keys()]) {
      if (!players.has(pid)) st.seen.delete(pid);
    }
  }
  while (st.seen.size > 8) {
    const first = st.seen.keys().next().value;
    st.seen.delete(first);
  }
  if (!isHuman(p)) return;
  const run = st.runs.get(p.id);
  if (run && run.wait > 0) return;
}

export function snapshot(world, p) {
  const st = S.get(world);
  if (!st || st.runs.size === 0 || !p || typeof p !== 'object') return undefined;
  const ids = [...st.runs.keys()].sort((a, b) => {
    const sa = String(a);
    const sb = String(b);
    return sa < sb ? -1 : sa > sb ? 1 : 0;
  });
  let n = 0;
  for (const pid of ids) {
    if (n >= 2) break;
    const run = st.runs.get(pid);
    const me = world.players?.get(pid);
    if (!run || !isHuman(me)) continue;
    const pan = run.pan;
    const g = run.ghost;
    p[String(pid)] = [
      run.sid,
      run.pc | 0,
      run.locked ? 1 : 0,
      pan ? Math.round(pan.x) : 0,
      pan ? Math.round(pan.y) : 0,
      pan ? Math.round((Number(pan.t) || 0) * 10) : 0,
      Math.round(g.x),
      Math.round(g.y),
      g.walking ? 1 : 0,
    ];
    n++;
  }
  return n > 0 ? p : undefined;
}

export default { id: 'scene-scripts', on: true, init, tick, playerTick, input, snapshot };
