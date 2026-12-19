// Hunt bounty: deterministic wild-KO streak rewards.
// Consecutive wild knockouts (within HUNT.window seconds of each other) build a
// six-point streak; milestones grant orbs and EXP so active fighting competes
// with passive orb farming. Hooks existing `ko` fx events only; never edits
// combat code, never draws RNG, never reads a clock, and never touches
// world.featureState.

const HUNT = Object.freeze({
  window: 20,
  maxPts: 6,
  milestones: Object.freeze([
    Object.freeze({ pts: 2, kind: 'candy', expMul: 0, orbs: Object.freeze(['rare-candy']) }),
    Object.freeze({ pts: 4, kind: 'exp', expMul: 1.5, orbs: Object.freeze(['e']) }),
    Object.freeze({ pts: 6, kind: 'chain', expMul: 0, orbs: Object.freeze(['rare-candy']) }),
  ]),
  rowCap: 8,
});

const MSG = Object.freeze({
  point: (pts) => `Hunt streak ${pts}/6.`,
  candy: (pts) => `Hunt bounty: rare candy! (${pts}/6)`,
  exp: (amt) => `Hunt bounty: +${amt} EXP! (4/6)`,
  chain: (pts) => `Hunt chain complete: rare candy! (${pts}/6)`,
});

function feed(name) {
  return `${name} is on a hunt streak! (6 KO chain)`;
}

const FALLBACK_CHUNK = 50;
const ORB_GAP = 22;
const ORB_HALF = 11;

// Per-world state lives in a WeakMap keyed by the world object.
const S = new WeakMap();

function stateFor(world) {
  let st = S.get(world);
  if (!st) {
    st = {
      rows: new Map(),
      total: 0,
    };
    S.set(world, st);
  }
  return st;
}

function keyOf(pid) {
  return String(pid);
}

// Create-or-get a player row. Called only when a wild KO is credited.
function rowOf(st, pid) {
  const key = keyOf(pid);
  let row = st.rows.get(key);
  if (!row) {
    row = {
      pts: 0,
      total: 0,
      lastT: -Infinity,
      last: 0,
    };
    st.rows.set(key, row);
  }
  return row;
}

// Non-creating row lookup; safe during snapshot and decay passes.
function peekRow(st, pid) {
  const key = keyOf(pid);
  const row = st.rows.get(key);
  return row || null;
}

function human(p) {
  return (
    !!p &&
    !p.dead &&
    !p.wild &&
    !p.npc &&
    !p.bot &&
    Number.isFinite(p.x) &&
    Number.isFinite(p.y)
  );
}

function nowOf(world) {
  return world && Number.isFinite(world.time) ? world.time : 0;
}

function validKo(ev) {
  if (!ev) return false;
  if (ev.k !== 'ko') return false;
  if (ev.w !== 1) return false;
  if (ev.b === 1) return false;
  if (!Number.isInteger(ev.by)) return false;
  if (ev.by <= 0) return false;
  if (ev.by === ev.id) return false;
  return true;
}

// Pure milestone lookup; non-numbers and unknown point totals yield null.
export function huntMilestone(pts) {
  if (typeof pts !== 'number') return null;
  if (!Number.isFinite(pts)) return null;
  if (pts !== 2 && pts !== 4 && pts !== 6) return null;
  for (let i = 0; i < HUNT.milestones.length; i++) {
    const m = HUNT.milestones[i];
    if (m.pts === pts) return m;
  }
  return null;
}

function pushFx(world, ev) {
  try {
    if (!world) return;
    const fx = world.fx;
    if (!fx) return;
    if (typeof fx.push !== 'function') return;
    fx.push(ev);
  } catch (_e) {
    /* malformed world must never break the tick */
  }
}

function pushTxt(world, id, s) {
  pushFx(world, { k: 'txt', id, s });
}

function pushFeed(world, s, x, y) {
  pushFx(world, { k: 'feed', s, x, y });
}

function spawnOrb(world, k, x, y) {
  try {
    if (!world) return;
    if (typeof world.spawnOrb !== 'function') return;
    world.spawnOrb(k, x, y);
  } catch (_e) {
    /* ignore orb spawn failure from a malformed world */
  }
}

function gainExp(world, p, amt) {
  try {
    if (!world) return;
    if (!(amt > 0)) return;
    if (typeof world.gain !== 'function') return;
    world.gain(p, amt);
  } catch (_e) {
    /* ignore gain failure from a malformed world */
  }
}

function lvlChunkOf(world, p) {
  try {
    if (world && typeof world.lvlChunk === 'function') {
      const v = world.lvlChunk(p);
      if (Number.isFinite(v)) return v;
    }
  } catch (_e) {
    /* fall through to the default chunk */
  }
  return FALLBACK_CHUNK;
}

function computeExpAmt(world, killer, m) {
  const chunk = lvlChunkOf(world, killer);
  const base = Number.isFinite(chunk) && chunk > 0 ? chunk : FALLBACK_CHUNK;
  const mul = Number.isFinite(m.expMul) && m.expMul > 0 ? m.expMul : 1;
  const raw = base * mul;
  const rounded = Math.round(raw);
  if (!Number.isFinite(rounded)) return 0;
  return Math.max(0, rounded);
}

function resolveKiller(world, ev) {
  try {
    const players = world.players;
    if (!players) return null;
    if (typeof players.get !== 'function') return null;
    const found = players.get(ev.by);
    return found || null;
  } catch (_e) {
    return null;
  }
}

// Credit one point to the killer, rolling stale streaks back to zero first.
function creditPoint(st, row, t) {
  if (row.pts > 0 && t - row.lastT > HUNT.window) {
    row.pts = 0;
  }
  row.pts = Math.min(HUNT.maxPts, row.pts + 1);
  row.total++;
  row.lastT = t;
  row.last = Math.round(t * 10) / 10;
  st.total++;
}

function victimSpot(ev, killer) {
  const vx = Number.isFinite(ev.x) ? ev.x : killer.x;
  const vy = Number.isFinite(ev.y) ? ev.y : killer.y;
  return { vx, vy };
}

function awardCandy(world, killer, row, m, vx, vy) {
  const pts = row.pts;
  const orbs = Array.isArray(m.orbs) ? m.orbs : [];
  const orbKind = orbs.length > 0 ? orbs[0] : 'rare-candy';
  spawnOrb(world, orbKind, vx + 18, vy - 8);
  if (m.kind === 'chain') {
    pushTxt(world, killer.id, MSG.chain(pts));
    const who = killer.name || 'A trainer';
    pushFeed(world, feed(who), Math.round(vx), Math.round(vy));
    row.pts = 0;
    row.lastT = -Infinity;
    return;
  }
  pushTxt(world, killer.id, MSG.candy(pts));
}

function awardExp(world, killer, row, m, vx, vy) {
  const amt = computeExpAmt(world, killer, m);
  if (amt > 0) {
    gainExp(world, killer, amt);
  }
  const orbs = Array.isArray(m.orbs) ? m.orbs : [];
  for (let i = 0; i < orbs.length; i++) {
    const ox = vx + (i * ORB_GAP - ORB_HALF);
    const oy = vy + 10;
    spawnOrb(world, orbs[i], ox, oy);
  }
  pushTxt(world, killer.id, MSG.exp(amt));
}

export function init(world) {
  try {
    if (!world || typeof world !== 'object') return;
    stateFor(world);
  } catch (_e) {
    /* never throw on init */
  }
}

export function onEvent(world, ev) {
  try {
    if (!world) return;
    if (!validKo(ev)) return;
    if (world.over) return;
    if (world.mode === 'br') return;
    const killer = resolveKiller(world, ev);
    if (!human(killer)) return;
    const st = stateFor(world);
    const row = rowOf(st, killer.id);
    const t = nowOf(world);
    creditPoint(st, row, t);
    const m = huntMilestone(row.pts);
    if (!m) {
      pushTxt(world, killer.id, MSG.point(row.pts));
      return;
    }
    const spot = victimSpot(ev, killer);
    if (m.kind === 'candy' || m.kind === 'chain') {
      awardCandy(world, killer, row, m, spot.vx, spot.vy);
      return;
    }
    if (m.kind === 'exp') {
      awardExp(world, killer, row, m, spot.vx, spot.vy);
    }
  } catch (_e) {
    /* malformed event or world must never throw */
  }
}

export function playerTick(world, p, dt) {
  try {
    if (!world) return;
    if (!human(p)) return;
    if (!Number.isFinite(dt)) return;
    const st = S.get(world);
    if (!st) return;
    const row = peekRow(st, p.id);
    if (!row) return;
    if (!(row.pts > 0)) return;
    if (!Number.isFinite(world.time)) return;
    if (world.time - row.lastT > HUNT.window) {
      row.pts = 0;
    }
  } catch (_e) {
    /* decay pass must never throw */
  }
}

function compareId(a, b) {
  const na = Number.isFinite(a.id);
  const nb = Number.isFinite(b.id);
  if (na && nb) return a.id - b.id;
  const sa = String(a.id);
  const sb = String(b.id);
  if (sa < sb) return -1;
  if (sa > sb) return 1;
  return 0;
}

function collectHumans(world) {
  const list = [];
  try {
    const players = world && world.players;
    if (!players || typeof players.values !== 'function') return list;
    for (const p of players.values()) {
      if (human(p)) list.push(p);
    }
  } catch (_e) {
    return list;
  }
  return list;
}

function buildRows(st, list) {
  const out = {};
  let any = false;
  let count = 0;
  for (let i = 0; i < list.length; i++) {
    if (count >= HUNT.rowCap) break;
    const p = list[i];
    const row = peekRow(st, p.id);
    if (!row) continue;
    if (!(row.total > 0 || row.pts > 0)) continue;
    const entry = [
      row.pts | 0,
      row.total | 0,
      Number.isFinite(row.last) ? row.last : 0,
    ];
    out[keyOf(p.id)] = entry;
    any = true;
    count++;
  }
  return { out, any };
}

export function snapshot(world, _p = null) {
  try {
    if (!world) return undefined;
    const st = S.get(world);
    if (!st) return undefined;
    const list = collectHumans(world);
    list.sort(compareId);
    const built = buildRows(st, list);
    const total = st.total | 0;
    if (!built.any && !(total > 0)) return undefined;
    return { n: total, p: built.out };
  } catch (_e) {
    return undefined;
  }
}

export default {
  id: 'hunt-bounty',
  on: true,
  init,
  playerTick,
  snapshot,
  onEvent,
};
