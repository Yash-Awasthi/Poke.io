// Drill Range (P2-E1 #62b): reward-free practice run against a passive dummy.
// Shared feature hooks: init, tick, playerTick, input, onEvent, snapshot. No RNG, no reward writes.
export const STEPS = Object.freeze(['travel', 'hit', 'roll', 'signature', 'swap', 'catch']);
export const STEP_LABELS = Object.freeze(['Travel 250 px', 'Land a hit', 'Roll', 'Use a signature move', 'Swap partner', 'Win a catch duel']);
export const DRILL = Object.freeze({ travelPx: 250, stepDistMax: 800, lim: 90, spawnOffset: 90, maskAll: 63, dummyHp: 9999 });
export const PROMPTS = Object.freeze({
  key: Object.freeze([
    'Walk 250 px to get moving.',
    'Land one hit on the dummy.',
    'Dodge-roll once to slip away.',
    'Unleash your signature move.',
    'Swap in your next partner.',
    'Win a catch duel with the dummy.',
  ]),
  touch: Object.freeze([
    'Drag to walk 250 px.',
    'Tap to land one hit on the dummy.',
    'Tap roll to dodge once.',
    'Tap your signature move.',
    'Tap swap for your next partner.',
    'Win a catch duel vs the dummy.',
  ]),
});

const S = new WeakMap();

/** Pure circle edge distance between two entities (never negative). */
export function edgeDist(a, b) {
  if (!a || !b) return 0;
  const r = (Number(a.r) || 0) + (Number(b.r) || 0);
  return Math.max(0, Math.hypot((Number(a.x) || 0) - (Number(b.x) || 0), (Number(a.y) || 0) - (Number(b.y) || 0)) - r);
}

function state(world) {
  let s = S.get(world);
  if (!s) {
    s = { runs: new Map(), done: new Map() };
    S.set(world, s);
  }
  return s;
}

function firstUnset(mask) {
  for (let i = 0; i < STEPS.length; i++) if (!(mask & (1 << i))) return i;
  return STEPS.length;
}

function mark(run, bit) {
  run.mask = run.mask | 0 | (1 << bit);
  run.step = firstUnset(run.mask);
  return run.mask;
}

function pushTxt(world, id, s) {
  try {
    if (Array.isArray(world?.fx)) world.fx.push({ k: 'txt', id, s });
  } catch {}
}

function isHuman(p) {
  return !!p && !p.dead && !p.wild && !p.npc && !p.bot;
}

function partySig(p) {
  const party = Array.isArray(p?.party) ? p.party : null;
  const forms = party ? party.map(m => (m && (m.form || m.sp || m.species || '')) || '').join(',') : '';
  return `${p?.form || ''}#${forms}`;
}

function pickForm(world, me) {
  const sp = world?.d?.species;
  if (sp && typeof sp === 'object') {
    const keys = Object.keys(sp);
    const legend = e => !!(e && typeof e === 'object' && (e.legendary || e.mythical || e.myth || e.legend || e.isLegendary || e.boss));
    for (const k of keys) {
      const e = sp[k];
      if (legend(e)) continue;
      if (e && typeof e === 'object' && (e.starter || e.isStarter)) return k;
    }
    if (me?.form) return me.form;
    for (const k of keys) if (!legend(sp[k])) return k;
  }
  return me?.form || me?.sp;
}

function removeDummy(world, run) {
  const id = run?.dummyId;
  if (id == null) return;
  const players = world?.players;
  let d;
  try {
    d = players?.get?.(id);
  } catch {
    return;
  }
  if (!d || !d.drillDummy) return;
  try {
    if (players && typeof players.delete === 'function') {
      players.delete(id);
      return;
    }
  } catch {}
  d.dead = true;
  d.hidden = true;
}

function endRun(world, st, pid, run, txt) {
  st.runs.delete(pid);
  removeDummy(world, run);
  if (txt) pushTxt(world, pid, txt);
}

function checkComplete(world, st, pid, run) {
  run.step = firstUnset(run.mask);
  if (run.mask !== DRILL.maskAll) return false;
  run.done = true;
  run.step = STEPS.length;
  st.runs.delete(pid);
  st.done.set(pid, true);
  removeDummy(world, run);
  pushTxt(world, pid, 'Drill complete!');
  return true;
}

function clampSpot(world, d, me) {
  const nx = (Number(me.x) || 0) + DRILL.spawnOffset;
  const ny = Number(me.y) || 0;
  const tries = ['walkable', 'isWalkable', 'canWalk'];
  for (const name of tries) {
    if (typeof world[name] !== 'function') continue;
    try {
      if (world[name](nx, ny)) {
        d.x = nx;
        d.y = ny;
      } else {
        d.x = Number(me.x) || 0;
        d.y = ny;
      }
      return;
    } catch {}
  }
  d.x = nx;
  d.y = ny;
}

function startRun(world, st, me) {
  if (st.runs.has(me.id)) return;
  if (me.dead || me.duel) return;
  if (typeof world.addPlayer !== 'function') {
    pushTxt(world, me.id, 'Drill range is unavailable here.');
    return;
  }
  let d;
  try {
    d = world.addPlayer('Dummy', pickForm(world, me), { bot: true });
  } catch {
    d = null;
  }
  if (!d || typeof d !== 'object') {
    pushTxt(world, me.id, 'Drill range is unavailable here.');
    return;
  }
  try {
    Object.defineProperty(d, 'drillDummy', { value: true, configurable: true });
  } catch {
    d.drillDummy = true;
  }
  d.bot = true;
  d.wild = false;
  d.npc = null;
  d.hp = d.mh = DRILL.dummyHp;
  clampSpot(world, d, me);
  const run = {
    step: 0,
    mask: 0,
    x0: Number(me.x) || 0,
    y0: Number(me.y) || 0,
    dist: 0,
    t: Number.isFinite(world.time) ? world.time : 0,
    lim: DRILL.lim,
    dummyId: d.id,
    done: false,
    choice: 0,
    swapCd0: Number.isFinite(me.swapCd) ? me.swapCd : 0,
    partySig: partySig(me),
  };
  st.runs.set(me.id, run);
  pushTxt(world, me.id, 'Drill started: follow the step card.');
}

export function init(world) {
  if (!world || typeof world !== 'object') return;
  S.set(world, { runs: new Map(), done: new Map() });
}

export function input(world, p, msg) {
  try {
    if (!world || typeof world !== 'object' || !msg || typeof msg !== 'object') return;
    const me = world.players?.get(p?.id);
    if (!me || me !== p) return;
    if (!isHuman(me)) return;
    const op = msg.op;
    if (op !== 'start' && op !== 'skip' && op !== 'stop') return;
    const st = state(world);
    if (op === 'start') {
      startRun(world, st, me);
      return;
    }
    const run = st.runs.get(me.id);
    if (!run) return;
    if (op === 'skip') {
      if (run.step < STEPS.length) mark(run, run.step);
      run.step = Math.min(STEPS.length, firstUnset(run.mask));
      if (!checkComplete(world, st, me.id, run)) st.runs.set(me.id, run);
      return;
    }
    if (op === 'stop') {
      endRun(world, st, me.id, run, 'Drill stopped.');
    }
  } catch {}
}

export function tick(world, dt) {
  try {
    if (!world || typeof world !== 'object') return;
    const st = S.get(world);
    if (!st || !st.runs.size) return;
    const now = Number.isFinite(world.time) ? world.time : 0;
    for (const [pid, run] of [...st.runs]) {
      const p = world.players?.get?.(pid);
      if (!p || p.dead || p.duel) {
        endRun(world, st, pid, run, null);
        continue;
      }
      if (now - run.t > run.lim) {
        endRun(world, st, pid, run, 'Drill timed out.');
        continue;
      }
      const d = world.players?.get?.(run.dummyId);
      if (d) {
        const mh = Number.isFinite(d.mh) ? d.mh : DRILL.dummyHp;
        const hp = d.hp || mh;
        d.hp = Math.max(1, Math.min(mh, hp));
        d.use = -1;
        d.ix = 0;
        d.iy = 0;
        d.aim = 0;
        d.think = 0;
      }
    }
  } catch {}
}

export function playerTick(world, p, dt) {
  try {
    if (!world || typeof world !== 'object' || !p || typeof p !== 'object') return;
    const me = world.players?.get(p.id);
    if (!me || me !== p) return;
    if (!isHuman(me)) return;
    const st = S.get(world);
    if (!st) return;
    const run = st.runs.get(me.id);
    if (!run) return;
    const dx = (Number(me.x) || 0) - run.x0;
    const dy = (Number(me.y) || 0) - run.y0;
    const d = Math.hypot(dx, dy);
    if (d <= DRILL.stepDistMax && d > run.dist) run.dist = d;
    if (run.dist >= DRILL.travelPx) mark(run, 0);
    if ((Number(me.roll) || 0) > 0) mark(run, 2);
    if (Number.isFinite(me.swapCd)) {
      if (me.swapCd > run.swapCd0 + 1e-9) mark(run, 4);
      run.swapCd0 = me.swapCd;
    }
    const sig = partySig(me);
    if (sig !== run.partySig) {
      run.partySig = sig;
      mark(run, 4);
    }
    run.step = firstUnset(run.mask);
    checkComplete(world, st, me.id, run);
  } catch {}
}

function sigMoveId(world, p) {
  try {
    let out = null;
    if (typeof world.signatureMoveId === 'function') out = world.signatureMoveId(p);
    else if (typeof world.sigMove === 'function') out = world.sigMove(p);
    if (typeof out === 'string') return out;
    if (out && typeof out === 'object') return out.id || out.move?.id || null;
  } catch {}
  return null;
}

export function onEvent(world, ev) {
  try {
    if (!world || typeof world !== 'object' || !ev || typeof ev !== 'object') return;
    const st = S.get(world);
    if (!st || !st.runs.size) return;
    const k = ev.k;
    const moveId = ev.move ?? ev.m ?? ev.mv ?? ev.moveId;
    for (const [pid, run] of [...st.runs]) {
      if (!st.runs.has(pid)) continue;
      const p = world.players?.get?.(pid);
      if (!p) continue;
      if (k === 'dmg') {
        if (ev.by === pid || ev.killer === pid || ev.id === pid) mark(run, 1);
      } else if (k === 'cast') {
        if (ev.id === pid) {
          const sig = sigMoveId(world, p);
          if (sig ? moveId === sig : ev.sig === true) mark(run, 3);
        }
      } else if (k === 'catch' || k === 'duelEnd') {
        const actor = ev.id === pid || ev.by === pid || ev.player === pid || ev.winner === pid;
        const win = ev.win === true || ev.won === true || ev.ok === true || ev.success === true || ev.result === 'win' || ev.v === 1 || ev.winner === pid;
        const targetDummy = ev.target === run.dummyId || ev.targetId === run.dummyId;
        const catchDuel = k === 'catch' || ev.catch === true || ev.duel === 'catch' || ev.wild === true || ev.target === 'wild' || ev.type === 'catch' || targetDummy;
        if (actor && win && catchDuel) mark(run, 5);
      }
      checkComplete(world, st, pid, run);
    }
  } catch {}
}

export function snapshot(world, p) {
  try {
    if (!world || typeof world !== 'object') return undefined;
    const st = S.get(world);
    if (!st) return undefined;
    const ids = [...new Set([...st.runs.keys(), ...st.done.keys()])];
    ids.sort((a, b) => {
      const d = Number(a) - Number(b);
      return Number.isFinite(d) && d !== 0 ? d : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
    });
    const out = {};
    let n = 0;
    for (const pid of ids) {
      if (n >= 2) break;
      const pl = world.players?.get?.(pid);
      if (!pl || !isHuman(pl)) continue;
      const run = st.runs.get(pid);
      const doneFlag = st.done.has(pid) ? 1 : 0;
      let row;
      if (run) {
        const d = world.players?.get?.(run.dummyId);
        const dx = d && Number.isFinite(d.x) ? Math.round(d.x) : 0;
        const dy = d && Number.isFinite(d.y) ? Math.round(d.y) : 0;
        row = [Math.round(run.step) | 0, Math.round(run.mask) | 0, doneFlag, dx, dy];
      } else {
        row = [STEPS.length, DRILL.maskAll, doneFlag, 0, 0];
      }
      out[String(pid)] = row;
      n++;
    }
    return n ? { p: out } : undefined;
  } catch {
    return undefined;
  }
}

export default { id: 'drill-range', on: true, init, tick, playerTick, input, onEvent, snapshot };
