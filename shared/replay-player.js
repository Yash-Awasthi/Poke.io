// Replay format and player. A replay is seed + spawn list + input log + tick length; that is all the
// simulation needs to reproduce a run, because every random choice in World draws from the seed.
import { World } from './sim.js';

export const REPLAY_VERSION = 1;
export const DEFAULT_DT = 1 / 30;

export function makeReplay({ seed, players, log, bots = 0, mode = 'ffa', dt = DEFAULT_DT, trainers = false, events = true, story = true, mapFeatures = true, actions = [] }) {
  const acts = Array.isArray(actions) ? actions.filter(a => a && typeof a === 'object') : [];
  return {
    v: REPLAY_VERSION,
    seed,
    mode,
    dt,
    bots,
    players,
    log,
    ...(acts.length ? { actions: acts } : {}),
    ...(trainers ? { trainers: true } : {}),
    ...(events === false ? { events: false } : {}),
    ...(story === false ? { story: false } : {}),
    ...(mapFeatures === false ? { mapFeatures: false } : {}),
  };
}

export const encodeReplay = replay => JSON.stringify(replay);

function checkSeqFields(o, where) {
  if (!o || typeof o !== 'object') return;
  for (const k of ['q', 'e']) if (o[k] !== undefined && (!Number.isInteger(o[k]) || o[k] < 0)) throw new Error(`replay ${where} has invalid ${k}`);
}

export function decodeReplay(text) {
  let replay;
  try {
    replay = JSON.parse(text);
  } catch (e) {
    throw new Error(`replay is not valid JSON: ${e.message}`);
  }
  if (replay?.v !== REPLAY_VERSION) throw new Error(`unsupported replay version ${replay?.v} (expected ${REPLAY_VERSION})`);
  if (!Number.isInteger(replay.seed)) throw new Error('replay has no integer seed');
  if (!Array.isArray(replay.players) || !replay.players.length) throw new Error('replay has no players');
  if (!Array.isArray(replay.log)) throw new Error('replay has no input log');
  if (!(replay.dt > 0 && replay.dt < 1)) throw new Error(`replay tick length ${replay.dt} is out of range`);
  for (const f of replay.log) checkSeqFields(f, 'input frame');
  if (replay.actions !== undefined) {
    if (!Array.isArray(replay.actions)) throw new Error('replay actions must be a list');
    for (const a of replay.actions) {
      if (!a || typeof a !== 'object' || !Number.isInteger(a.t) || a.t < 0 || typeof a.n !== 'string' || !a.n || !a.m || typeof a.m !== 'object' || typeof a.m.t !== 'string') {
        throw new Error('replay has a malformed action entry');
      }
      checkSeqFields(a, 'action entry');
      checkSeqFields(a.m, 'action message');
      checkSeqFields(a.m.i, 'action input');
    }
  }
  return replay;
}

/**
 * Apply one recorded room action (BR-ACTIVITIES-S2) to the replay world. Actions are plain room messages
 * ({ t: 'race', op: 'start' | 'circuit' } and the fish/contest/bracket starts); unknown messages are ignored.
 */
export function applyReplayAction(w, p, m) {
  if (!w || !p || !m || typeof m !== 'object') return false;
  switch (m.t) {
    case 'in':
      return m.i && typeof m.i === 'object' && typeof w.setInput === 'function' ? w.setInput(p, m.i) : false;
    case 'race':
      if (typeof w.startCircuit !== 'function' || typeof w.startRace !== 'function') return false;
      return m.op === 'circuit' ? w.startCircuit(p) : m.op === 'start' ? w.startRace(p) : false;
    case 'fish':
      return typeof w.fishAction === 'function' ? w.fishAction(p, m.op) : false;
    case 'contest':
      return m.op === 'start' && typeof w.startContest === 'function' ? w.startContest(p) : false;
    case 'bracket':
      return m.op === 'start' && typeof w.startBracket === 'function' ? w.startBracket(p) : false;
    default:
      return false;
  }
}

// Rebuild the world exactly as it was recorded.
export function playReplay(data, replay) {
  const w = new World(data, {
    seed: replay.seed,
    mode: replay.mode,
    trainers: replay.trainers === true,
    events: replay.events !== false,
    story: replay.story !== false,
    mapFeatures: replay.mapFeatures !== false,
  });
  const byName = new Map();
  for (const pl of replay.players) {
    const p = w.addPlayer(pl.name, pl.sp, pl.opts ? { opts: pl.opts } : undefined);
    // Optional starting spot for scripted/room recordings; applied after addPlayer so the seed draw order is unchanged.
    if (Array.isArray(pl.at) && pl.at.length === 2 && Number.isFinite(pl.at[0]) && Number.isFinite(pl.at[1])) {
      p.x = pl.at[0];
      p.y = pl.at[1];
      p.hx = p.x;
      p.hy = p.y;
    }
    byName.set(pl.name, p);
  }
  if (replay.bots) w.addBots(replay.bots);
  // Recorded actions run in tick order, before the tick of their frame index; later ones run after the last frame.
  const acts = Array.isArray(replay.actions)
    ? replay.actions
        .map((a, i) => ({ a, i }))
        .sort((x, y) => x.a.t - y.a.t || x.i - y.i)
        .map(x => x.a)
    : [];
  let ai = 0;
  const runActions = upTo => {
    while (ai < acts.length && (upTo === Infinity || acts[ai].t <= upTo)) {
      const a = acts[ai++];
      const p = byName.get(a.n);
      if (!p) throw new Error(`replay action names unknown player ${a.n}`);
      applyReplayAction(w, p, a.m);
    }
  };
  for (let frame = 0; frame < replay.log.length; frame++) {
    runActions(frame);
    const f = replay.log[frame];
    const p = byName.get(f.n);
    if (!p) throw new Error(`replay frame names unknown player ${f.n}`);
    const inp = { ix: f.ix, iy: f.iy, aim: f.aim, use: f.use, dodge: f.dodge, throw: f.throw };
    if (f.q !== undefined) inp.q = f.q;
    if (f.e !== undefined) inp.e = f.e;
    w.setInput(p, inp);
    w.tick(replay.dt);
    w.flush();
  }
  runActions(Infinity);
  return w;
}
