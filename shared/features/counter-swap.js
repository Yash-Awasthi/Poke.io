// 62a Counter-swap: opt-in bench pick against the foe's types via auto-swap parts.
// Reads world state and calls world.swapTo only; no RNG, timers, DOM or network.
import { busOn, PRIORITY } from '../event-bus.js';
import { bestCounter } from './auto-swap.js';

export const ID = 'counter-swap';

export const COUNTER = Object.freeze({
  threshold: 0.35,
  minEff: 1.5,
  window: 2.5,
  max: 2,
  rowCap: 6,
});

export const MSG = Object.freeze({
  on: () => 'Counter-swap ON: low HP or super-effective hits swap to a type counter.',
  off: () => 'Counter-swap OFF.',
  swap: (name, eff) => `Counter swap: ${name} (x${eff})`,
});

// Per-world feature state, reset on init.
const S = new WeakMap();

function isObj(v) {
  return !!v && typeof v === 'object';
}

function isHuman(p) {
  return !p.bot && !p.wild && !p.npc;
}

function clampInt(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, Math.floor(n)));
}

function nowOf(world) {
  return Number.isFinite(world.time) ? world.time : 0;
}

function rowOf(st, pid) {
  let row = st.rows.get(pid);
  if (!row) {
    row = { swaps: 0, block: 0, eff100: 0, at: 0 };
    st.rows.set(pid, row);
  }
  return row;
}

function pushTxt(world, id, s) {
  const fx = world && world.fx;
  if (fx && typeof fx.push === 'function') fx.push({ k: 'txt', id, s });
}

function clip(s, max) {
  return s.length <= max ? s : s.slice(0, max);
}

function idOf(v) {
  if (isObj(v)) return v.id;
  return v;
}

function monTypes(world, m) {
  const species = world && world.d && world.d.species;
  const entry = species && m ? species[m.sp] : null;
  if (entry && Array.isArray(entry.types)) return entry.types;
  if (m && Array.isArray(m.types)) return m.types;
  return [];
}

function partnerName(world, p) {
  const species = world && world.d && world.d.species;
  const entry = species ? species[p.sp] : null;
  if (entry && typeof entry.n === 'string' && entry.n) return entry.n;
  return 'Partner';
}

function inSideActivity(p) {
  return !!(p.duel || p.race || p.fish || p.contest || p.bracket);
}

// Mirrors the auto-swap eligibility gate for a human trainer.
function canAct(world, p) {
  if (!isObj(world) || !isObj(p)) return false;
  if (world.over) return false;
  if (p.dead || p.wild || p.npc) return false;
  if (inSideActivity(p)) return false;
  if ((p.catching | 0) > 0) return false;
  if (p.swapCd > 0) return false;
  if (!Array.isArray(p.party) || p.party.length < 2) return false;
  if (!(p.mh > 0) || !(p.hp > 0)) return false;
  return true;
}

// Observer on the direct dmg bus event: remember the latest hit on a human.
function onDmg(payload, world) {
  if (!isObj(world) || !isObj(payload)) return;
  const st = S.get(world);
  if (!st) return;
  const qid = idOf(payload.q);
  if (qid === undefined || qid === null) return;
  const players = world.players;
  if (!players || typeof players.get !== 'function') return;
  const target = players.get(qid);
  if (!isObj(target) || !isHuman(target)) return;
  const e = Number(payload.e);
  const eff = Number.isFinite(e) ? e : 1;
  st.lastHit.set(qid, { by: idOf(payload.a), eff });
}

export function init(world) {
  if (!isObj(world)) return;
  const prev = S.get(world);
  if (prev && typeof prev.off === 'function') {
    try {
      prev.off();
    } catch {
      // ignore stale unsubscribe failures
    }
  }
  const st = {
    on: !!(world.opts && world.opts.counterSwap === true),
    rows: new Map(),
    lastHit: new Map(),
    off: null,
  };
  st.off = busOn(world, 'dmg', onDmg, { priority: PRIORITY.late });
  S.set(world, st);
}

// Resolve the foe that last hit the player, from the world player map.
function resolveFoe(world, p, hit) {
  const players = world && world.players;
  if (!players || typeof players.get !== 'function') return null;
  const ref = hit && hit.by !== undefined && hit.by !== null ? hit.by : p.lastHit;
  const fid = idOf(ref);
  if (fid === undefined || fid === null) return null;
  const foe = players.get(fid);
  return isObj(foe) ? foe : null;
}

export function playerTick(world, p, dt) {
  if (!isObj(world) || !isObj(p)) return;
  if (world.over || world.mode === 'br') return;
  const st = S.get(world);
  if (!st || !st.on) return;
  if (!isHuman(p) || !canAct(world, p)) return;
  if (p.swapCd > 0) return;
  const now = nowOf(world);
  const hit = st.lastHit.get(p.id);
  const lowHp = p.hp / p.mh < COUNTER.threshold;
  const hitEff = hit && Number.isFinite(hit.eff) ? hit.eff : 0;
  if (!lowHp && hitEff < COUNTER.minEff) return;
  const row = rowOf(st, p.id);
  if ((row.swaps | 0) >= COUNTER.max) return;
  if (now < row.block) return;
  const foe = resolveFoe(world, p, hit);
  const foeTypes = foe ? monTypes(world, foe) : [];
  const pick = bestCounter(world, p, foeTypes);
  if (!(pick.idx > 0) || !(pick.eff >= COUNTER.minEff)) return;
  if (typeof world.swapTo !== 'function') return;
  let ok = false;
  try {
    ok = world.swapTo(p, pick.idx) === true;
  } catch {
    ok = false;
  }
  if (!ok) return;
  row.swaps = Math.min(COUNTER.max, (row.swaps | 0) + 1);
  row.block = now + COUNTER.window;
  row.at = now;
  row.eff100 = clampInt(Math.round(pick.eff * 100), 0, 400);
  st.lastHit.delete(p.id);
  const mult = Math.round(pick.eff * 100) / 100;
  pushTxt(world, p.id, clip(MSG.swap(partnerName(world, p), mult), 80));
}

function readyHuman(world, p) {
  if (!isObj(world) || !isObj(p)) return false;
  const players = world.players;
  if (!players || typeof players.get !== 'function') return false;
  if (players.get(p.id) !== p) return false;
  if (p.dead || !isHuman(p)) return false;
  if (world.over || world.mode === 'br') return false;
  return true;
}

export function input(world, p, msg) {
  if (!isObj(world) || !isObj(p) || !isObj(msg)) return;
  const op = msg.op;
  if (op !== 'on' && op !== 'off') return;
  const me = readyHuman(world, p) ? p : world.players && typeof world.players.get === 'function' ? world.players.get(p.id) : null;
  if (!readyHuman(world, me)) return;
  const st = S.get(world);
  if (!st) return;
  const next = op === 'on';
  st.on = next;
  if (!next) st.lastHit.clear();
  if (isObj(world.opts)) {
    try {
      world.opts.counterSwap = next;
    } catch {
      // frozen opts: state toggle still applies for this world
    }
  }
  pushTxt(world, me.id, next ? MSG.on() : MSG.off());
}

export function counterOf(world, id) {
  const st = isObj(world) ? S.get(world) : null;
  if (!st) return null;
  const row = st.rows.get(id);
  if (!row) return null;
  const now = nowOf(world);
  return Object.freeze({
    swaps: clampInt(row.swaps, 0, COUNTER.max),
    block: Math.max(0, row.block - now),
    eff: clampInt(row.eff100, 0, 400) / 100,
  });
}

function idSort(a, b) {
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

export function snapshot(world, p) {
  if (!isObj(world)) return undefined;
  const st = S.get(world);
  if (!st) return undefined;
  if (!st.on && st.rows.size === 0) return undefined;
  const now = nowOf(world);
  const ids = Array.from(st.rows.keys()).sort(idSort).slice(0, COUNTER.rowCap);
  const out = {};
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    const row = st.rows.get(id);
    const rem = Math.max(0, row.block - now);
    const block10 = clampInt(Math.round(rem * 10), 0, 25);
    const eff100 = clampInt(row.eff100, 0, 400);
    const swaps = clampInt(row.swaps, 0, COUNTER.max);
    out[String(id)] = [swaps, block10, eff100];
  }
  return { on: st.on ? 1 : 0, p: out };
}

export default { id: ID, on: true, init, playerTick, input, snapshot };
