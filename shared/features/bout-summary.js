// Bout summary: accumulates per-player damage/KO/hit/super-effective stats from fx events.
const S = new WeakMap();
const ID = 'bout-summary';
const CAP = 8;
const KO_SCORE = 40;

function isObj(v) {
  return (typeof v === 'object' && v !== null) || typeof v === 'function';
}

function nowOf(world) {
  const t = world?.time;
  return Number.isFinite(t) ? t : 0;
}

function mapOf(world, create) {
  if (!isObj(world)) return null;
  let m = S.get(world);
  if (!m && create) {
    m = new Map();
    S.set(world, m);
  }
  return m || null;
}

function human(world, pid) {
  if (!Number.isFinite(pid) || pid <= 0 || !isObj(world)) return null;
  const ps = world.players;
  if (!ps || typeof ps.get !== 'function') return null;
  const p = ps.get(pid);
  if (!p || typeof p !== 'object' || p.bot || p.wild || p.npc) return null;
  return p;
}

function freshBout(t) {
  return { dmg: 0, kos: 0, hits: 0, se: 0, t0: t, contributors: new Map(), done: false, sig: '', endT: 0 };
}

function touch(b) {
  if (!b) return;
  let s = `${b.dmg}|${b.kos}|${b.hits}|${b.se}|${b.done ? 1 : 0}|${b.t0}|${b.endT}|`;
  for (const [pid, v] of b.contributors) s += `${pid}:${v[0]}:${v[1]},`;
  b.sig = s;
}

function touchAll(m) {
  for (const [, e] of m) if (e.bout && !e.bout.done) touch(e.bout);
}

function playerName(world, pid) {
  const p = world?.players?.get?.(pid);
  const n = p && p.name;
  return typeof n === 'string' && n ? n : `P${pid}`;
}

// Update every live bout's contributor table from the tracked bouts (cap 8 by pid).
function syncContributors(m) {
  for (const [, e] of m) {
    const b = e.bout;
    if (!b || b.done) continue;
    for (const [pid, src] of m) {
      const sb = src.bout;
      if (!sb) continue;
      const cur = b.contributors.get(pid);
      if (cur) {
        cur[0] = sb.dmg;
        cur[1] = sb.kos;
      } else if (b.contributors.size < CAP) {
        b.contributors.set(pid, [sb.dmg, sb.kos]);
      }
    }
  }
}

function ensureLive(world, m, pid, wt) {
  let e = m.get(pid);
  if (!e) {
    e = { bout: freshBout(wt), last: null };
    m.set(pid, e);
    return e;
  }
  if (!e.bout) {
    e.bout = freshBout(wt);
  } else if (e.bout.done) {
    e.last = fragmentOf(world, pid, e.bout, m);
    e.bout = freshBout(wt);
  }
  return e;
}

function finish(e, t) {
  if (!e || !e.bout || e.bout.done) return;
  e.bout.done = true;
  e.bout.endT = t;
  touch(e.bout);
}

function fragmentOf(world, pid, b, m) {
  const rows = [];
  for (const [cpid, cv] of b.contributors) {
    const dmg = Number.isFinite(cv[0]) ? cv[0] : 0;
    const kos = Number.isFinite(cv[1]) ? cv[1] : 0;
    let hits = 0,
      se = 0;
    if (cpid === pid) {
      hits = b.hits;
      se = b.se;
    } else {
      const other = m ? m.get(cpid) : null;
      if (other && other.bout) {
        hits = other.bout.hits;
        se = other.bout.se;
      }
    }
    rows.push([cpid, playerName(world, cpid), dmg, kos, hits, se, dmg + KO_SCORE * kos]);
  }
  rows.sort((a, b2) => b2[6] - a[6] || (Number(a[0]) || 0) - (Number(b2[0]) || 0));
  const out = rows.slice(0, CAP).map(r => [r[0], r[1], r[2], r[3], r[4], r[5], r[6]]);
  const mvp = out.length ? out[0][0] : 0;
  const end = b.done ? b.endT : nowOf(world);
  const t = Math.max(0, Math.round(end - b.t0));
  const frag = { d: b.done ? 1 : 0, t, m: mvp, r: out };
  b.sig = `${frag.d}:${frag.t}:${frag.m}:${JSON.stringify(frag.r)}`;
  return frag;
}

function copyFragment(f) {
  if (!f) return undefined;
  return { d: f.d, t: f.t, m: f.m, r: Array.isArray(f.r) ? f.r.map(r => r.slice()) : [] };
}

export function init(world) {
  if (!isObj(world)) return;
  S.set(world, new Map());
}

export function onEvent(world, ev) {
  try {
    if (!isObj(world) || !isObj(ev)) return;
    const k = ev.k;
    if (k === 'dmg') {
      const by = ev.by,
        v = ev.v;
      if (!human(world, by) || !Number.isFinite(v) || v < 0) return;
      const m = mapOf(world, true);
      if (!m) return;
      const wt = nowOf(world);
      const e = ensureLive(world, m, by, wt);
      const b = e.bout;
      b.dmg += v;
      b.hits += 1;
      if (Number.isFinite(ev.e) && ev.e > 1) b.se += 1;
      syncContributors(m);
      touchAll(m);
      return;
    }
    if (k === 'ko') {
      const by = ev.by,
        id = ev.id;
      const m = mapOf(world, true);
      if (!m) return;
      const wt = nowOf(world);
      const atk = human(world, by);
      if (atk) {
        const ea = ensureLive(world, m, by, wt);
        ea.bout.kos += 1;
      }
      const victim = human(world, id);
      if (victim) {
        let evEntry = m.get(id);
        if (!evEntry) {
          evEntry = { bout: freshBout(wt), last: null };
          m.set(id, evEntry);
        } else if (!evEntry.bout) {
          evEntry.bout = freshBout(wt);
        } else if (evEntry.bout.done) {
          evEntry.last = fragmentOf(world, id, evEntry.bout, m);
          evEntry.bout = freshBout(wt);
        }
      }
      syncContributors(m);
      touchAll(m);
      if (victim) finish(m.get(id), wt);
      if (atk && id === by) finish(m.get(by), wt);
      return;
    }
    if (k === 'duelEnd') {
      const m = mapOf(world, false);
      if (!m) return;
      const wt = nowOf(world);
      for (const pid of [ev.id, ev.by]) {
        if (!human(world, pid)) continue;
        let e = m.get(pid);
        if (!e) {
          e = { bout: freshBout(wt), last: null };
          m.set(pid, e);
        }
        finish(e, wt);
      }
      syncContributors(m);
      touchAll(m);
      return;
    }
    if (k === 'win') {
      const m = mapOf(world, false);
      if (!m) return;
      if (!human(world, ev.id)) return;
      const wt = nowOf(world);
      let e = m.get(ev.id);
      if (!e) {
        e = { bout: freshBout(wt), last: null };
        m.set(ev.id, e);
      }
      finish(e, wt);
      syncContributors(m);
      touchAll(m);
    }
  } catch {}
}

export function input(world, p, msg) {
  try {
    if (!isObj(world) || !isObj(p) || !isObj(msg) || msg.op !== 'dismiss') return;
    const real = world.players?.get?.(p.id);
    if (real !== p) return;
    const m = mapOf(world, false);
    if (!m) return;
    const e = m.get(p.id);
    if (!e) return;
    e.last = null;
    if (e.bout && e.bout.done) e.bout = null;
    if (!e.bout && !e.last) m.delete(p.id);
  } catch {}
}

export function summaryOf(world, pid) {
  try {
    if (!isObj(world) || !Number.isFinite(pid)) return undefined;
    const m = mapOf(world, false);
    if (!m) return undefined;
    const e = m.get(pid);
    if (!e) return undefined;
    if (e.bout && e.bout.done) return fragmentOf(world, pid, e.bout, m);
    if (e.last) return copyFragment(e.last);
    if (e.bout) return fragmentOf(world, pid, e.bout, m);
    return undefined;
  } catch {
    return undefined;
  }
}

export function resetBout(world, pid) {
  try {
    const m = mapOf(world, false);
    if (!m) return false;
    if (pid == null) {
      m.clear();
      return true;
    }
    return m.delete(pid);
  } catch {
    return false;
  }
}

export function snapshot(world, p) {
  if (!isObj(p)) return undefined;
  return summaryOf(world, p.id);
}

export default { id: ID, on: true, init, onEvent, input, snapshot };
