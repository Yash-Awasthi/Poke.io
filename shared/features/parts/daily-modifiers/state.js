import {
  MODS, MOD_HUNTER, MOD_LIGHT, MOD_SCAVENGER, MOD_SCHOLAR, MOD_TRAIL, goalText, planFor,
} from './plan.js';

// Per-world runtime state, keyed by world. Never touches world.featureState.
export const S = new WeakMap();

export function getState(world) {
  let st = S.get(world);
  if (!st) {
    st = { rows: new Map() };
    S.set(world, st);
  }
  return st;
}

function freshRow(day) {
  const plan = planFor(day);
  return {
    day,
    active: false,
    done: false,
    mods: [],
    goalK: plan.goalK,
    need: plan.need,
    have: 0,
    picks: 0,
    lx: null,
    ly: null,
  };
}

/**
 * Return the player's row for the given day, resetting it when missing or rolled over.
 * A reset clears active/done/mods/progress/lx/ly and leaves the row inactive (offer not accepted yet).
 */
export function ensureRow(st, p, day) {
  if (!st || !st.rows || !p) return null;
  let row = st.rows.get(p.id);
  if (!row || row.day !== day) {
    row = freshRow(day);
    st.rows.set(p.id, row);
  }
  return row;
}

export function pushTxt(world, id, s) {
  if (world && world.fx && typeof world.fx.push === 'function') {
    world.fx.push({ k: 'txt', id, s });
  }
}

export function pushFeed(world, s, x, y) {
  if (world && world.fx && typeof world.fx.push === 'function') {
    world.fx.push({ k: 'feed', s, x, y });
  }
}

export function modNames(row) {
  if (!row || !Array.isArray(row.mods) || !row.mods.length) return '';
  const names = [];
  for (const idx of row.mods) {
    const m = MODS[idx];
    if (m && !names.includes(m.name)) names.push(m.name);
  }
  return names.join(', ');
}

export function modMask(row, active) {
  let mask = 0;
  if (!active || !row || !Array.isArray(row.mods)) return mask;
  for (const idx of row.mods) {
    if (Number.isInteger(idx) && idx >= 0 && idx < MODS.length) mask |= 1 << idx;
  }
  return mask;
}

export function statusWord(row) {
  if (row.done) return 'complete';
  if (row.active) return 'active';
  return 'inactive';
}

export function progressLine(row) {
  const need = Number.isFinite(row.need) ? Math.max(0, Math.round(row.need)) : 0;
  const have = Number.isFinite(row.have) ? Math.max(0, Math.min(need, Math.floor(row.have))) : 0;
  return `Goal: ${goalText(row)} (${have}/${need})`;
}

/** Initialise a blank per-world state lazily; no rows exist until input or inspection. */
export function init(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return;
  getState(world);
}

export function gainChunk(world, p, mul) {
  if (typeof world.gain !== 'function' || typeof world.lvlChunk !== 'function') return;
  const chunk = world.lvlChunk(p);
  if (!Number.isFinite(chunk)) return;
  world.gain(p, chunk * mul);
}

export function gainBond(world, p, amt) {
  if (typeof world.gainBond !== 'function') return;
  world.gainBond(p, amt);
}

export function eventOwner(ev) {
  const k = ev.k;
  if (k === 'pick' || k === 'lvl' || k === 'roll') return ev.id;
  if (k === 'ko') return ev.by;
  return null;
}

export function applyMods(world, row, p, ev) {
  const mods = Array.isArray(row.mods) ? row.mods : [];
  const k = ev.k;
  if (k === 'pick') {
    if (mods.includes(MOD_SCAVENGER)) gainChunk(world, p, 0.25);
    if (mods.includes(MOD_TRAIL)) {
      row.picks = (Number.isFinite(row.picks) ? row.picks : 0) + 1;
      if (row.picks % 4 === 0) gainBond(world, p, 1);
    }
  } else if (k === 'ko') {
    if (ev.by === p.id && ev.w === 1 && mods.includes(MOD_HUNTER)) gainChunk(world, p, 0.75);
  } else if (k === 'roll') {
    if (ev.id === p.id && mods.includes(MOD_LIGHT)) {
      const cd = Number.isFinite(p.dodgeCd) ? p.dodgeCd : 0;
      p.dodgeCd = Math.max(0, cd * 0.85);
    }
  } else if (k === 'lvl') {
    if (ev.id === p.id && mods.includes(MOD_SCHOLAR)) gainBond(world, p, 1);
  }
}
