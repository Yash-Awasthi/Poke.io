// Field Safari: a calm 60-second photography contest for living humans.
// Start a safari to get a seeded rival target total and 3 shots; each snap scores the
// nearest wild Pokemon within 320 px or hidden exploration site within 240 px, worth
// closeness plus level/shiny/boss (wilds) or a seeded type bonus (sites). Repeating a
// subject scores 1. Beating the rival after 3 shots pays EXP, one upgrade point and a
// Rare Candy orb; losing, timing out, dying, cancelling or changing region pays nothing.
// Every safari sets the shared activity cooldown and feeds a top-8 safari board.
// Registry module: state in a WeakMap, no world RNG, no Math.random, no Date.
import { hash32 } from '../activities.js';

const RANGE_WILD = 320;
const RANGE_SITE = 240;
const TIME = 60;
const SHOTS = 3;
const CALM = 2;
const CD = 60;
const EXP_MUL = 4;
const PTS_REWARD = 1;
const MIN_RIVAL = 8;
const SPREAD_RIVAL = 7;
const MAX_ACTIVE = 6;
const MAX_BOARD = 8;
const LABEL_MAX = 16;

const TXT = Object.freeze({
  notNow: 'Not now.',
  busy: 'Finish the current activity first.',
  cool: s => `Activity cooldown: ${Math.max(0, Math.ceil(s))}s left.`,
  calm: 'Wait a moment before starting a Field Safari.',
  start: (rival, shots = SHOTS, time = TIME) =>
    `Field Safari started! Beat ${rival} points with ${shots} shots in ${time} s - press F2 to snap a subject.`,
  noActive: 'Start a safari first.',
  noSubject: 'No subject in frame.',
  snap: (label, pts, shots, total, rival) =>
    `${label}: +${pts} (${shots}/${SHOTS}, ${total}/${rival}).`,
  repeat: (label, pts, shots, total, rival) =>
    `${label} repeated: +${pts} (${shots}/${SHOTS}, ${total}/${rival}).`,
  win: (pts, rival) => `Field Safari won ${pts}-${rival}!`,
  lose: (pts, rival) => `Field Safari lost ${pts}-${rival}.`,
  timeout: (pts, rival) => `Field Safari timed out ${pts}-${rival}.`,
  cancel: 'Field Safari cancelled.',
  noCancel: 'No safari running.',
});

// Per-world feature state. Never stored on world.featureState.
const S = new WeakMap();

function stateOf(world) {
  if (!world || typeof world !== 'object') return null;
  let st = S.get(world);
  if (!st) {
    st = { seq: 0, row: new Map(), act: new Map() };
    S.set(world, st);
  }
  return st;
}

function ready(world, p) {
  if (typeof world.activityReady === 'function') return !!world.activityReady(p);
  return (
    !!p &&
    !p.dead &&
    !p.wild &&
    !p.npc &&
    !p.bot &&
    world.mode !== 'br' &&
    !world.over &&
    !p.duel
  );
}

function busy(world, p) {
  if (typeof world.activityBusy === 'function') return !!world.activityBusy(p);
  return !!(p && (p.race || p.fish || p.contest || p.bracket));
}

function regionOf(world, p) {
  return typeof world.regionOf === 'function' ? world.regionOf(p.x, p.y) : 0;
}

function pushTxt(world, id, s) {
  if (world && Array.isArray(world.fx)) world.fx.push({ k: 'txt', id, s });
}

function pushFeed(world, ev) {
  if (world && Array.isArray(world.fx)) world.fx.push(ev);
}

function speciesLabel(world, q) {
  const sp = q.sp;
  const name = world.d && world.d.species && sp != null && world.d.species[sp] ? world.d.species[sp].n : null;
  return String(name || sp || 'Pokemon');
}

// Pick the best photographable subject for player p: nearest eligible wild within RANGE_WILD
// (ties lowest id) or highest-scoring site within RANGE_SITE; ties prefer the wild.
function targetOf(world, a, p) {
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
  let bestW = null;
  if (world.players && typeof world.players.values === 'function') {
    for (const q of world.players.values()) {
      if (!q || q === p || !q.wild || q.dead) continue;
      if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) continue;
      const dist = Math.hypot(q.x - p.x, q.y - p.y);
      if (!(dist <= RANGE_WILD)) continue;
      if (bestW && (dist > bestW.dist || (dist === bestW.dist && !(q.id < bestW.id)))) continue;
      const lvl = Number.isFinite(q.lvl) ? q.lvl : 5;
      const score =
        2 +
        Math.floor(lvl / 5) +
        (q.shiny ? 3 : 0) +
        (q.boss ? 4 : 0) +
        Math.max(0, Math.floor(((RANGE_WILD - dist) / RANGE_WILD) * 4));
      bestW = {
        dist,
        id: q.id,
        score,
        key: 'w' + q.id,
        label: speciesLabel(world, q),
        x: Math.round(q.x),
        y: Math.round(q.y),
        kind: 'w',
      };
    }
  }
  let bestS = null;
  const reg = regionOf(world, p);
  const sites = Array.isArray(world.sites) ? world.sites : [];
  for (const s of sites) {
    if (!s || typeof s !== 'object') continue;
    if (!Number.isFinite(s.x) || !Number.isFinite(s.y)) continue;
    const dist = Math.hypot(s.x - p.x, s.y - p.y);
    if (!(dist <= RANGE_SITE)) continue;
    const score =
      2 +
      (hash32(world.seed, 'safari-site', s.id, reg) % 3) +
      Math.max(0, Math.floor(((RANGE_SITE - dist) / RANGE_SITE) * 3));
    if (bestS && !(score > bestS.score || (score === bestS.score && dist < bestS.dist))) continue;
    bestS = {
      dist,
      id: s.id,
      score,
      key: 's' + s.id,
      label: String(s.n || s.type || 'Site'),
      x: Math.round(s.x),
      y: Math.round(s.y),
      kind: 's',
    };
  }
  let pick = null;
  if (bestW && bestS) pick = bestS.score > bestW.score ? bestS : bestW;
  else pick = bestW || bestS;
  if (!pick) return null;
  return {
    score: pick.score,
    key: pick.key,
    label: pick.label,
    x: pick.x,
    y: pick.y,
    kind: pick.kind,
  };
}

function dropOldest(st) {
  let oldKey = null;
  let oldA = null;
  for (const [k, v] of st.act) {
    if (!oldA || v.t0 < oldA.t0 || (v.t0 === oldA.t0 && v.seq < oldA.seq)) {
      oldA = v;
      oldKey = k;
    }
  }
  if (oldKey !== null) st.act.delete(oldKey);
}

function finish(world, st, p, a, why = 'done') {
  if (p && p.id != null) st.act.delete(p.id);
  if (!p) return;
  p.actCd = CD;
  const x = Number.isFinite(p.x) ? Math.round(p.x) : 0;
  const y = Number.isFinite(p.y) ? Math.round(p.y) : 0;
  if (why === 'done' && a.pts >= a.rival) {
    if (typeof world.gain === 'function' && typeof world.lvlChunk === 'function') {
      world.gain(p, world.lvlChunk(p) * EXP_MUL);
    }
    p.pts = (p.pts || 0) + PTS_REWARD;
    p.safariWins = (p.safariWins | 0) + 1;
    p.safariBest = Math.max(p.safariBest | 0, a.pts | 0);
    let row = st.row.get(p.id);
    if (!row) {
      row = { wins: 0, best: 0 };
      st.row.set(p.id, row);
    }
    row.wins = (row.wins | 0) + 1;
    row.best = Math.max(row.best | 0, a.pts | 0);
    pushTxt(world, p.id, TXT.win(a.pts, a.rival));
    pushFeed(world, {
      k: 'feed',
      s: (p.name || 'A trainer') + ' won a Field Safari ' + a.pts + '-' + a.rival + '!',
      x,
      y,
    });
    if (typeof world.spawnOrb === 'function') world.spawnOrb('rare-candy', x + 24, y);
    return;
  }
  if (why === 'timeout') pushTxt(world, p.id, TXT.timeout(a.pts, a.rival));
  else pushTxt(world, p.id, TXT.lose(a.pts, a.rival));
}

function startSafari(world, st, me) {
  if (!ready(world, me)) {
    pushTxt(world, me.id, TXT.notNow);
    return;
  }
  if (busy(world, me)) {
    pushTxt(world, me.id, TXT.busy);
    return;
  }
  if ((me.actCd ?? 0) > 0) {
    pushTxt(world, me.id, TXT.cool(me.actCd));
    return;
  }
  if (!(me.calm >= CALM)) {
    pushTxt(world, me.id, TXT.calm);
    return;
  }
  const region = regionOf(world, me);
  const seq = ++st.seq;
  const rival = MIN_RIVAL + (hash32(world.seed, 'safari', region, seq, 'r') % SPREAD_RIVAL);
  while (st.act.size >= MAX_ACTIVE) dropOldest(st);
  const a = {
    region,
    town: null,
    seq,
    t: 0,
    lim: TIME,
    shots: 0,
    pts: 0,
    rival,
    last: null,
    lastPts: 0,
    lastAt: -99,
    tx: null,
    ty: null,
    tk: '',
    subj: new Set(),
    t0: Number.isFinite(world.time) ? world.time : 0,
  };
  st.act.set(me.id, a);
  pushTxt(world, me.id, TXT.start(rival));
}

function snap(me, world, st) {
  const a = st.act.get(me.id);
  if (!a) {
    pushTxt(world, me.id, TXT.noActive);
    return;
  }
  if (a.shots >= SHOTS) return;
  const t = targetOf(world, a, me);
  if (!t) {
    pushTxt(world, me.id, TXT.noSubject);
    return;
  }
  const repeat = a.subj.has(t.key);
  const pts = repeat ? 1 : t.score;
  a.subj.add(t.key);
  a.shots++;
  a.pts += pts;
  a.last = t.label;
  a.lastPts = pts;
  a.lastAt = a.t;
  const line = repeat
    ? TXT.repeat(t.label, pts, a.shots, a.pts, a.rival)
    : TXT.snap(t.label, pts, a.shots, a.pts, a.rival);
  pushTxt(world, me.id, line);
  if (a.shots >= SHOTS) finish(world, st, me, a);
}

function cancelSafari(world, st, me) {
  if (st.act.has(me.id)) {
    st.act.delete(me.id);
    pushTxt(world, me.id, TXT.cancel);
    me.actCd = CD;
  } else {
    pushTxt(world, me.id, TXT.noCancel);
  }
}

function init(world) {
  stateOf(world);
}

// Timers advance only in tick: dt-only, never on playerTick; both hooks are idempotent per frame.
function tick(world, dt) {
  if (!world || typeof world !== 'object') return;
  if (!(dt > 0)) return;
  const st = S.get(world);
  if (!st || st.act.size === 0) return;
  for (const [pid, a] of st.act) {
    const q = world.players && typeof world.players.get === 'function' ? world.players.get(pid) : null;
    if (!q) {
      st.act.delete(pid);
      continue;
    }
    if (
      q.dead ||
      q.wild ||
      q.npc ||
      q.bot ||
      world.over ||
      world.mode === 'br' ||
      q.duel ||
      q.race ||
      q.fish ||
      q.contest ||
      q.bracket
    ) {
      finish(world, st, q, a, 'cancel');
      continue;
    }
    if (regionOf(world, q) !== a.region) {
      finish(world, st, q, a, 'left');
      continue;
    }
    a.t += dt;
    const t = targetOf(world, a, q);
    if (t) {
      a.tx = t.x;
      a.ty = t.y;
      a.tk = t.kind;
    } else {
      a.tx = null;
      a.ty = null;
      a.tk = '';
    }
    if (a.t >= a.lim) {
      a.t = a.lim;
      finish(world, st, q, a, 'timeout');
    }
  }
}

function playerTick() {
  // Safari timers are world-level and advance in tick so they never double-step per player.
}

function input(world, p, msg) {
  if (!world || typeof world !== 'object') return;
  if (!msg || msg.f !== 'photo-safari') return;
  const me = p && world.players ? world.players.get(p.id) : null;
  if (!me || me !== p) return;
  const op = msg.op;
  if (op !== 'start' && op !== 'snap' && op !== 'cancel') return;
  const st = stateOf(world);
  if (!st) return;
  if (op === 'start') startSafari(world, st, me);
  else if (op === 'snap') snap(me, world, st);
  else cancelSafari(world, st, me);
}

function snapshot(world) {
  if (!world || typeof world !== 'object') return undefined;
  const st = S.get(world);
  if (!st) return undefined;
  if (st.act.size === 0 && st.row.size === 0) return undefined;
  const a = {};
  let n = 0;
  for (const [pid, cur] of st.act) {
    if (n >= MAX_ACTIVE) break;
    n++;
    a[pid] = [
      cur.region,
      Math.round(cur.t * 10) / 10,
      cur.lim,
      cur.shots,
      cur.pts,
      cur.rival,
      String(cur.last || '').slice(0, LABEL_MAX),
      cur.lastPts,
      cur.lastAt,
      cur.tx == null ? null : cur.tx,
      cur.ty == null ? null : cur.ty,
      cur.tk || '',
    ];
  }
  const rows = [];
  for (const [pid, r] of st.row) {
    if (!r) continue;
    rows.push([pid, r.wins | 0, r.best | 0]);
  }
  rows.sort((x, y) => y[2] - x[2] || y[1] - x[1] || x[0] - y[0]);
  const b = rows.slice(0, MAX_BOARD);
  return { a, b };
}

export default { id: 'photo-safari', on: true, init, tick, playerTick, input, snapshot };
