// 28-2a Auto-swap: low-HP pick logic and per-player tick.
import { SWAP, MSG, EPS, PARTNER_FALLBACK, isHuman, canAct, stateOf, rowOf, pushTxt } from './shared.js';
import { typeMul } from '../../../rules-core.js';

// Strictly below the configured threshold (35% max HP).
function low(p) {
  return p.hp / p.mh < SWAP.threshold;
}

function benchUsable(m) {
  if (!m || typeof m !== 'object') return false;
  if (m.fainted) return false;
  if (!(m.hp > 0) || !(m.mh > 0)) return false;
  return true;
}

// Ratio of a bench partner when it is usable and meaningfully healthier.
function benchScore(p, i, active) {
  const party = p.party;
  const m = party[i];
  if (!benchUsable(m)) return -1;
  const r = m.hp / m.mh;
  if (r - active < SWAP.minGain - EPS) return -1;
  return r;
}

// Pick the healthiest usable bench partner, index 1..len-1, or -1.
function bestBench(p) {
  const party = p.party;
  if (!Array.isArray(party) || party.length < 2) return -1;
  const active = p.hp / p.mh;
  let best = -1;
  let bestR = -1;
  for (let i = 1; i < party.length; i++) {
    const r = benchScore(p, i, active);
    if (r < 0) continue;
    // Strictly greater keeps the lowest index on a ratio tie.
    if (r > bestR) {
      bestR = r;
      best = i;
    }
  }
  return best;
}

function monTypes(world, m) {
  const species = world && world.d && world.d.species;
  const entry = species && m ? species[m.sp] : null;
  if (entry && Array.isArray(entry.types)) return entry.types;
  if (m && Array.isArray(m.types)) return m.types;
  return [];
}

// Pick the best usable bench type-counter for a foe's types, or -1 with eff 0.
export function bestCounter(world, p, foeTypes) {
  const party = p && p.party;
  if (!Array.isArray(party) || party.length < 2) return { idx: -1, eff: 0 };
  const foe = Array.isArray(foeTypes) ? foeTypes : [];
  const chart = world && world.d && world.d.types && typeof world.d.types === 'object' ? world.d.types : {};
  let best = -1;
  let bestScore = -Infinity;
  let bestEff = 0;
  for (let i = 1; i < party.length; i++) {
    const m = party[i];
    if (!benchUsable(m)) continue;
    const types = monTypes(world, m);
    let eff = 1;
    for (let k = 0; k < types.length; k++) eff *= typeMul(chart, types[k], foe);
    if (!(eff >= 1)) continue;
    const score = m.hp / m.mh + 0.15 * (eff - 1);
    if (score > bestScore) {
      bestScore = score;
      bestEff = eff;
      best = i;
    }
  }
  return best < 0 ? { idx: -1, eff: 0 } : { idx: best, eff: bestEff };
}

// After swapTo the incoming partner is the active mon at p.sp.
function partnerName(world, p) {
  const species = world && world.d && world.d.species;
  if (!species) return PARTNER_FALLBACK;
  const entry = species[p.sp];
  if (entry && typeof entry.n === 'string' && entry.n) return entry.n;
  return PARTNER_FALLBACK;
}

// Call the existing world.swapTo only when present; never emulate a swap.
function swapViaWorld(world, p, idx) {
  if (typeof world.swapTo !== 'function') return false;
  const ok = world.swapTo(p, idx);
  return ok === true;
}

// ---- Per-player tick ------------------------------------------------------

/**
 * Per-player tick: humans swap only while enabled; bots with a party always
 * follow the same low-HP rule. world.swapTo enforces its own 1.5 s swapCd,
 * so at most one swap happens per cooldown window without extra timers.
 */
export function playerTick(world, p, dt) {
  if (!world || typeof world !== 'object' || !p || typeof p !== 'object') return;
  if (world.over || world.mode === 'br') return;
  if (!canAct(world, p)) return;
  const human = isHuman(p);
  if (!human && !p.bot) return;
  const st = stateOf(world);
  let row = null;
  if (human) {
    row = rowOf(st, p.id);
    if (!row.on) return;
  }
  if (!low(p)) return;
  const idx = bestBench(p);
  if (idx < 0) return;
  if (!swapViaWorld(world, p, idx)) return;
  if (human) {
    row.swaps = (row.swaps | 0) + 1;
    pushTxt(world, p.id, MSG.swap(partnerName(world, p)));
  } else {
    st.botSwaps = (st.botSwaps | 0) + 1;
  }
}
