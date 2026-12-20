// Core state, helpers and timers for the arena grammar feature.

import { ARENA } from '../../../rules.js';

const S = new WeakMap();

export const MSG = Object.freeze({
  noCharge: 'No dash charge left yet.',
  trialOn: 'Arena Trial started: sudden death in 180 s.',
  trialOff: 'Arena Trial cancelled.',
  sudden: 'Sudden death! The arena sharpens.',
  trialDone: 'Sudden death! The arena sharpens.',
  unknown: 'Unknown arena op.',
});

export function feedTrial(name) {
  return `${name} started an Arena Trial (180 s sudden death).`;
}

function freshRow() {
  return {
    chg: ARENA.dashCharges,
    t: 0,
    pend: 0,
    pendT: 0,
    lastSwap: 0,
    trial: 0,
    trialT: 0,
    sudden: 0,
    used: 0,
  };
}

export function stateOf(world) {
  let st = S.get(world);
  if (!st) {
    st = { rows: new Map() };
    S.set(world, st);
  }
  return st;
}

export function rowOf(st, pid) {
  let row = st.rows.get(pid);
  if (!row) {
    row = freshRow();
    st.rows.set(pid, row);
  }
  return row;
}

export function isHuman(p) {
  return !!p && !p.wild && !p.npc && !p.bot;
}

export function isLivingHuman(p) {
  return isHuman(p) && !p.dead;
}

export function playersOf(world) {
  return world && world.players && typeof world.players.get === 'function' ? world.players : null;
}

function pushFx(world, fx) {
  if (world && Array.isArray(world.fx)) world.fx.push(fx);
}

export function pushTxt(world, id, s) {
  pushFx(world, { k: 'txt', id, s });
}

export function pushFeed(world, s, p) {
  const x = Number.isFinite(p && p.x) ? Math.round(p.x) : 0;
  const y = Number.isFinite(p && p.y) ? Math.round(p.y) : 0;
  pushFx(world, { k: 'feed', s, x, y });
}

export function prune(st, players) {
  if (!players || typeof players.has !== 'function') return;
  for (const pid of st.rows.keys()) {
    if (!players.has(pid)) st.rows.delete(pid);
  }
}

export function resolveMe(world, p) {
  const players = playersOf(world);
  if (!players || !p || p.id === undefined || p.id === null) return null;
  const me = players.get(p.id);
  return me && me === p ? me : null;
}

export function stepCharges(row, dt) {
  if (row.chg < ARENA.dashCharges) {
    row.t += dt;
    while (row.t >= ARENA.dashRecharge && row.chg < ARENA.dashCharges) {
      row.t -= ARENA.dashRecharge;
      row.chg++;
    }
  } else {
    row.t = 0;
  }
}

export function stepPending(p, row, dt) {
  if (row.pend <= 0) return;
  row.pendT += dt;
  if (p.roll > 0 || p.dash > 0) {
    p.prot = Math.max(p.prot || 0, ARENA.iframe);
    row.pend = 0;
    row.pendT = 0;
  } else if (row.pendT >= 0.3) {
    if (p.wantDodge) p.wantDodge = false;
    row.pend = 0;
    row.pendT = 0;
    row.chg = Math.min(ARENA.dashCharges, row.chg + 1);
  }
}

export function stepSwap(p, row) {
  if (p.swapCd > 0 && (row.lastSwap <= 0 || p.swapCd > row.lastSwap + 0.2)) {
    if (p.swapCd < ARENA.swapCd) p.swapCd = ARENA.swapCd;
  }
  row.lastSwap = p.swapCd;
}

export function init(world) {
  // State is created lazily per world in stateOf; nothing to push or seed here.
}

export function snapshot(world) {
  const players = playersOf(world);
  if (!players || typeof players.values !== 'function') return undefined;
  const st = S.get(world);
  const rows = [];
  for (const p of players.values()) {
    if (!isLivingHuman(p)) continue;
    if (p.id === undefined || p.id === null) continue;
    rows.push(p);
  }
  if (!rows.length) return undefined;
  rows.sort((a, b) => Number(a.id) - Number(b.id));
  const out = {};
  const limit = Math.min(rows.length, 8);
  for (let i = 0; i < limit; i++) {
    const p = rows[i];
    const row = st && st.rows.get(p.id);
    const chg = row ? row.chg : ARENA.dashCharges;
    const pend = row ? row.pend : 0;
    const trial = row ? row.trial : 0;
    const sudden = row ? row.sudden : 0;
    const trialT = row ? row.trialT : 0;
    const left = trial ? Math.max(0, Math.ceil(ARENA.suddenDeath - trialT)) : 0;
    out[p.id] = [chg, pend ? 1 : 0, trial ? 1 : 0, sudden ? 1 : 0, left];
  }
  return { p: out };
}
