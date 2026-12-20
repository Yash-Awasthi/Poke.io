// Shared feature `world-scripts`: data-driven spatial scripts that run one action per tick.
// Per-world run/flag/cooldown/done state lives in a WeakMap (never on world), draws zero RNG and
// mutates only existing world seams (fx events, spawnOrb) plus its own state.
import { CHOICE_MAX, SCRIPTS, TIMEOUT_S, flagKey, scriptsFor } from '../scripts/scripts.js';

const S = new WeakMap();
const BY_ID = new Map(SCRIPTS.map(s => [s.id, s]));
const ORB_KINDS = new Set(['e', 'rare-candy', 'x']);

function fresh() {
  return { runs: new Map(), flags: new Map(), cool: new Map(), done: new Map() };
}

function ensure(world) {
  let st = S.get(world);
  if (!st) {
    st = fresh();
    S.set(world, st);
  }
  return st;
}

function aliveHuman(p) {
  return !!p && !p.dead && !p.bot && !p.wild && !p.npc;
}

function nowOf(world) {
  const t = Number(world?.time);
  return Number.isFinite(t) ? t : 0;
}

function bucket(map, pid) {
  let m = map.get(pid);
  if (!m) {
    m = new Map();
    map.set(pid, m);
  }
  return m;
}

function doneSet(st, pid) {
  let d = st.done.get(pid);
  if (!d) {
    d = new Set();
    st.done.set(pid, d);
  }
  return d;
}

function setFlag(st, pid, key) {
  bucket(st.flags, pid).set(key, true);
}

function hasItem(world, p, item) {
  if (p.item === item) return true;
  if (Array.isArray(p.balls) && p.balls.includes(item)) return true;
  const cs = world.campStore || p.campStore;
  if (!cs) return false;
  if (cs instanceof Set) return cs.has(item);
  if (Array.isArray(cs) || typeof cs.includes === 'function') return cs.includes(item);
  return false;
}

function condPass(world, st, p, sid, c, time) {
  if (!Array.isArray(c)) return false;
  const kind = c[0];
  const arg = c[1];
  const fmap = st.flags.get(p.id);
  const cmap = st.cool.get(p.id);
  switch (kind) {
    case 'flag':
      return !!fmap && fmap.get(flagKey(sid, arg)) === true;
    case 'notFlag':
      return !fmap || !fmap.has(flagKey(sid, arg));
    case 'has':
      return hasItem(world, p, arg);
    case 'done':
      return !!st.done.get(p.id)?.has(arg);
    case 'cool': {
      const ready = cmap?.get(arg);
      return ready == null || time >= ready;
    }
    default:
      return false;
  }
}

function eligible(world, st, p, town, region, cx, cy, time) {
  const list = scriptsFor(region, town);
  if (!list.length) return null;
  const pid = p.id;
  const fmap = st.flags.get(pid);
  const dset = st.done.get(pid);
  const cmap = st.cool.get(pid);
  for (const s of list) {
    if (s.once && dset?.has(s.id)) continue;
    if (s.cooldown && cmap?.has(s.id) && time < cmap.get(s.id)) continue;
    const dx = p.x - cx;
    const dy = p.y - cy;
    if (dx * dx + dy * dy > s.r * s.r) continue;
    let ok = true;
    for (const c of s.when) {
      if (!condPass(world, st, p, s.id, c, time)) {
        ok = false;
        break;
      }
    }
    if (ok) return s;
  }
  return null;
}

function finish(world, st, pid, run, script) {
  if (script.once) doneSet(st, pid).add(script.id);
  if (script.cooldown) bucket(st.cool, pid).set(script.id, nowOf(world) + script.cooldown);
  st.runs.delete(pid);
}

function pushFx(world, ev) {
  if (Array.isArray(world?.fx)) world.fx.push(ev);
}

function execute(world, st, p, run, script) {
  const pid = p.id;
  const action = script.then[run.pc];
  if (!Array.isArray(action)) {
    run.pc++;
    if (run.pc >= script.then.length) finish(world, st, pid, run, script);
    return;
  }
  const op = action[0];
  if (op === 'say') {
    pushFx(world, { k: 'txt', id: pid, s: String(action[1] ?? '').slice(0, 120) });
  } else if (op === 'feed') {
    pushFx(world, { k: 'feed', s: String(action[1] ?? '').slice(0, 120) });
  } else if (op === 'orb') {
    const kind = action[1];
    if (ORB_KINDS.has(kind) && typeof world.spawnOrb === 'function') {
      world.spawnOrb(kind, Math.round(p.x) + 28, Math.round(p.y));
    }
  } else if (op === 'flag') {
    setFlag(st, pid, flagKey(run.sid, action[1]));
  } else if (op === 'choice') {
    const picks = [];
    if (Array.isArray(action[2])) {
      for (const pair of action[2]) {
        if (!Array.isArray(pair) || picks.length >= CHOICE_MAX) break;
        picks.push([String(pair[0] ?? '').slice(0, 20), String(pair[1] ?? '')]);
      }
    }
    run.choice = { prompt: String(action[1] ?? '').slice(0, 80), pick: picks };
    return;
  }
  run.pc++;
  if (run.pc >= script.then.length) finish(world, st, pid, run, script);
}

function promptOf(choice) {
  const base = String(choice.prompt || '');
  const pairs = choice.pick.map(([label, flagId]) => label + '=' + flagId).join(' ');
  return (base + (pairs ? ' ' + pairs : '')).slice(0, 80);
}

export default {
  id: 'world-scripts',
  on: true,

  init(world) {
    S.set(world, fresh());
  },

  playerTick(world, p, dt) {
    if (!world || !aliveHuman(p)) return;
    if (p.id == null) return;
    const st = ensure(world);
    const pid = p.id;
    const time = nowOf(world);
    const step = Number(dt) > 0 ? Number(dt) : 0;
    let run = st.runs.get(pid);

    if (!run) {
      const near = typeof world.nearTown === 'function' ? world.nearTown(p.x, p.y) : null;
      const town = p.town || near?.n;
      const region = typeof world.regionOf === 'function' ? world.regionOf(p.x, p.y) : p.region;
      const cx = near && Number.isFinite(near.x) ? near.x : p.x;
      const cy = near && Number.isFinite(near.y) ? near.y : p.y;
      const script = eligible(world, st, p, town, region, cx, cy, time);
      if (!script) return;
      run = { sid: script.id, pc: 0, t: time, wait: 0, timeout: TIMEOUT_S, choice: null };
      st.runs.set(pid, run);
      return;
    }

    const script = BY_ID.get(run.sid);
    if (!script) {
      st.runs.delete(pid);
      return;
    }
    if (time - run.t > run.timeout) {
      finish(world, st, pid, run, script);
      return;
    }
    if (run.choice) return;
    if (run.wait > 0) {
      run.wait -= step;
      return;
    }
    execute(world, st, p, run, script);
  },

  input(world, p, msg) {
    try {
      const me = world?.players?.get?.(p?.id);
      if (!me || me !== p) return;
      const st = ensure(world);
      const op = msg?.op;
      if (op === 'choose') {
        const run = st.runs.get(p.id);
        if (!run || !run.choice) return;
        const pick = msg.pick;
        if (!Number.isInteger(pick) || pick < 0 || pick >= CHOICE_MAX || pick >= run.choice.pick.length) return;
        const flagId = run.choice.pick[pick][1];
        setFlag(st, p.id, flagKey(run.sid, flagId));
        run.choice = null;
        run.pc++;
      } else if (op === 'reset') {
        st.runs.delete(p.id);
      }
    } catch {
      // Input hooks never throw; unknown or malformed messages are ignored.
    }
  },

  snapshot(world, p) {
    const st = S.get(world);
    if (!st) return undefined;
    const ids = [...st.runs.keys()].sort((a, b) => {
      const na = Number(a);
      const nb = Number(b);
      if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
      const sa = String(a);
      const sb = String(b);
      return sa < sb ? -1 : sa > sb ? 1 : 0;
    });
    const out = {};
    let n = 0;
    for (const pid of ids) {
      if (n >= 6) break;
      const run = st.runs.get(pid);
      if (!run) continue;
      const pl = world?.players?.get?.(pid);
      if (world?.players && !aliveHuman(pl)) continue;
      out[String(pid)] = [run.sid, run.pc | 0, run.choice ? 1 : 0, run.choice ? promptOf(run.choice) : ''];
      n++;
    }
    const mePid = p?.id;
    const flagCount = mePid == null ? 0 : st.flags.get(mePid)?.size || 0;
    const doneCount = mePid == null ? 0 : st.done.get(mePid)?.size || 0;
    const hasRuns = Object.keys(out).length > 0;
    if (!hasRuns && flagCount === 0 && doneCount === 0) return undefined;
    out.b = [doneCount, flagCount];
    return out;
  },
};
