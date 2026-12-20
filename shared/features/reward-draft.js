// Luck-weighted reward draft (#8): three-card level-up draft with doubling rerolls and tier lock.
// Per-world state lives in this module's WeakMap only; draws come from the 'reward-draft' RNG stream.
import { fork } from '../rng.js';

export const DRAFT = Object.freeze({
  size: 3,
  rerollsMax: 2,
  tierMax: 3,
  luckBase: 0.08,
  lockMinTier: 2,
  expBase: 6,
  healFrac: 0.35,
  orb: 'rare-candy',
  rowCap: 4,
});

const F = 'reward-draft';
const KINDS = Object.freeze(['exp', 'heal', 'orb']);
const TXT_MAX = 60;
const WORLD = new WeakMap();

function clamp(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return n < lo ? lo : n > hi ? hi : n;
}

function clampInt(v, lo, hi) {
  return Math.trunc(clamp(v, lo, hi));
}

// FNV-1a string hash, used only when no stream handle can be created.
function hash32(...parts) {
  const s = parts.join('|');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function stateOf(world, create = false) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return null;
  let st = WORLD.get(world);
  if (!st && create) {
    st = { rows: new Map(), stream: null };
    WORLD.set(world, st);
  }
  return st || null;
}

function isHuman(p) {
  return !!p && typeof p === 'object' && !p.bot && !p.wild && !p.npc;
}

function isLiving(p) {
  return isHuman(p) && !p.dead;
}

function playerOf(world, id) {
  if (id == null) return null;
  const ps = world?.players;
  if (!ps) return null;
  if (typeof ps.get === 'function') {
    try {
      return ps.get(id) ?? null;
    } catch {
      return null;
    }
  }
  if (Array.isArray(ps)) return ps.find(q => q && q.id === id) || null;
  return null;
}

// Frozen P1-F2 stream handle for this feature id; forked LCG / hash fallbacks keep it deterministic.
function streamOf(world, st) {
  if (st.stream) return st.stream;
  let h = null;
  if (typeof world?.stream === 'function') {
    try {
      const got = world.stream(F);
      if (got && typeof got.next === 'function') h = got;
    } catch {}
  }
  if (!h) {
    try {
      h = fork((world?.seed ?? 0) >>> 0, F);
    } catch {}
  }
  if (!h) {
    const seed = (world?.seed ?? 0) >>> 0;
    let n = 0;
    h = { next: () => hash32(seed, F, n++) / 4294967296 };
  }
  st.stream = h;
  return h;
}

function baseLuck(p) {
  let luck = DRAFT.luckBase;
  const bd = Number(p?.bd ?? 0);
  if (Number.isFinite(bd) && bd >= 25) luck += 0.04;
  if (p?.item) luck += 0.02;
  return clamp(luck, 0, 0.5);
}

// Reroll luck doubles per reroll count: base * 2**rerolls, capped at 0.5.
function effLuck(row) {
  return clamp((Number(row?.luck) || 0) * 2 ** (Number(row?.rerolls) || 0), 0, 0.5);
}

function maxTier(choices) {
  let t = 0;
  if (!Array.isArray(choices)) return 0;
  for (const c of choices) {
    const v = Number(c?.tier) || 0;
    if (v > t) t = v;
  }
  return clampInt(t, 0, DRAFT.tierMax);
}

function rollTier(rand, luck) {
  const w1 = 1 - luck;
  const w2 = luck * 0.7;
  return rand < w1 ? 1 : rand < w1 + w2 ? 2 : 3;
}

function rollChoices(world, st, row) {
  const h = streamOf(world, st);
  const luck = effLuck(row);
  const out = [];
  for (let i = 0; i < DRAFT.size; i++) {
    const kr = clamp(h.next(), 0, 0.999999);
    const kind = Math.min(KINDS.length - 1, Math.floor(kr * KINDS.length));
    let tier;
    if (i === 0 && row.lock != null) tier = clampInt(row.lock, 1, DRAFT.tierMax);
    else tier = rollTier(clamp(h.next(), 0, 0.999999), luck);
    out.push({ kind, tier });
  }
  return out;
}

function pushTxt(world, p, text) {
  const line = String(text).slice(0, TXT_MAX);
  try {
    if (Array.isArray(world?.fx)) world.fx.push({ k: 'txt', id: p.id, s: line });
  } catch {}
}

function openDraft(world, st, p, prev) {
  const row = prev || { taken: 0 };
  row.open = true;
  row.luck = baseLuck(p);
  row.rerolls = 0;
  row.lock = null;
  row.tier = 0;
  row.choices = [];
  row.choices = rollChoices(world, st, row);
  row.tier = maxTier(row.choices);
  row.taken = Math.max(0, Number(row.taken) || 0);
  st.rows.set(p.id, row);
  return row;
}

function applyPick(world, p, row, choice) {
  const tier = clampInt(choice.tier, 1, DRAFT.tierMax);
  if (choice.kind === 0) {
    const amt = Math.round(DRAFT.expBase * tier * (1 + effLuck(row)));
    try {
      if (typeof world.gain === 'function') world.gain(p, amt);
    } catch {}
    return;
  }
  if (choice.kind === 1) {
    const mh = Number(p.mh);
    const hp = Number(p.hp);
    if (Number.isFinite(mh) && mh > 0 && Number.isFinite(hp)) {
      const frac = Math.min(1, DRAFT.healFrac * tier);
      p.hp = Math.min(mh, hp + mh * frac);
    }
    return;
  }
  if (choice.kind === 2) {
    try {
      if (typeof world.spawnOrb === 'function') world.spawnOrb(DRAFT.orb, p.x, p.y);
    } catch {}
  }
}

export function init(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return;
  WORLD.set(world, { rows: new Map(), stream: null });
}

export function onEvent(world, ev) {
  if (!world || !ev || ev.k !== 'lvl' || world.over) return;
  const p = playerOf(world, ev.id);
  if (!isLiving(p) || p.id == null) return;
  const st = stateOf(world, true);
  if (!st) return;
  const row = st.rows.get(p.id);
  if (row && row.open) return;
  openDraft(world, st, p, row);
  pushTxt(world, p, 'Reward draft: pick 1-3');
}

export function input(world, p, msg) {
  if (!world || !p || !msg || typeof msg !== 'object') return;
  if (msg.f !== F || world.over) return;
  if (!isLiving(p) || p.id == null) return;
  const st = stateOf(world, true);
  if (!st) return;
  const row = st.rows.get(p.id) || null;
  const op = msg.op;

  if (op === 'open') {
    if (row && row.open) return;
    openDraft(world, st, p, row);
    pushTxt(world, p, 'Reward draft: pick 1-3');
    return;
  }
  if (!row || !row.open) return;

  if (op === 'reroll') {
    if (row.rerolls >= DRAFT.rerollsMax) return;
    row.rerolls++;
    row.choices = rollChoices(world, st, row);
    row.tier = maxTier(row.choices);
    pushTxt(world, p, `Draft reroll ${row.rerolls}/${DRAFT.rerollsMax} (luck ${Math.round(effLuck(row) * 100)}%)`);
    return;
  }

  if (op === 'lock') {
    if (row.lock != null) {
      row.lock = null;
      pushTxt(world, p, 'Tier lock cleared');
      return;
    }
    const best = maxTier(row.choices);
    if (best < DRAFT.lockMinTier) return;
    row.lock = best;
    pushTxt(world, p, `Locked tier ${best}`);
    return;
  }

  if (op === 'pick') {
    const ix = msg.ix;
    if (!Number.isInteger(ix) || ix < 0 || ix >= DRAFT.size) return;
    const choice = Array.isArray(row.choices) ? row.choices[ix] : null;
    if (!choice) return;
    applyPick(world, p, row, choice);
    row.open = false;
    row.choices = [];
    row.tier = 0;
    row.lock = null;
    row.rerolls = 0;
    row.taken = (Number(row.taken) || 0) + 1;
    pushTxt(world, p, `Picked ${KINDS[choice.kind] || 'reward'} tier ${choice.tier}`);
  }
}

export function snapshot(world) {
  const st = stateOf(world, false);
  if (!st || !st.rows || st.rows.size === 0) return undefined;
  const entries = [...st.rows.entries()].filter(([, row]) => row && typeof row === 'object');
  if (!entries.length) return undefined;
  entries.sort((a, b) => {
    const na = Number(a[0]);
    const nb = Number(b[0]);
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
    const sa = String(a[0]);
    const sb = String(b[0]);
    return sa < sb ? -1 : sa > sb ? 1 : 0;
  });
  const out = {};
  for (const [id, row] of entries.slice(0, DRAFT.rowCap)) {
    const open = row.open ? 1 : 0;
    const choices = open && Array.isArray(row.choices) ? row.choices.slice(0, DRAFT.size).map(c => [clampInt(c?.kind, 0, KINDS.length - 1), clampInt(c?.tier, 1, DRAFT.tierMax)]) : [];
    out[String(id)] = [
      open,
      open ? maxTier(row.choices) : 0,
      clamp(Math.round(effLuck(row) * 100), 0, 100),
      open ? clampInt(row.rerolls, 0, DRAFT.rerollsMax) : 0,
      open ? clampInt(row.lock ?? 0, 0, DRAFT.tierMax) : 0,
      choices,
    ];
  }
  if (!Object.keys(out).length) return undefined;
  return { p: out };
}

export function draftOf(world, id) {
  const st = stateOf(world, false);
  const row = st && st.rows ? st.rows.get(id) : null;
  if (!row || typeof row !== 'object') return null;
  const choices = Array.isArray(row.choices)
    ? row.choices.map(c =>
        Object.freeze({
          kind: KINDS[c.kind] || 'exp',
          kindIdx: clampInt(c.kind, 0, KINDS.length - 1),
          tier: clampInt(c.tier, 1, DRAFT.tierMax),
        }),
      )
    : [];
  return Object.freeze({
    open: !!row.open,
    luck: effLuck(row),
    rerolls: row.open ? clampInt(row.rerolls, 0, DRAFT.rerollsMax) : 0,
    lock: row.open && row.lock != null ? clampInt(row.lock, 1, DRAFT.tierMax) : null,
    tier: row.open ? maxTier(row.choices) : 0,
    taken: Math.max(0, Number(row.taken) || 0),
    choices: Object.freeze(choices),
  });
}

export default { id: F, on: true, init, onEvent, input, snapshot, draftOf };
