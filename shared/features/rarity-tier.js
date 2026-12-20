// Rarity tier for wild spawns: deterministic luck roll on top of world.spawnTiered, with per-human
// miss pity and a rare count. Feature-only: init wraps world.spawnTiered once per world.
import { hash32, hash01 } from '../chunkgen.js';
import { BOND, clampBond } from '../friendship.js';

export const RARITY = Object.freeze({
  luckBase: 0.06,
  luckItem: 0.04,
  luckBond: 0.03,
  pityMax: 8,
  maxDepthUp: 2,
  rowCap: 6,
});

const STATES = new WeakMap();
const WRAPPED = new WeakSet();

function luckOf(p) {
  const bd = clampBond(p.bd ?? 0);
  return RARITY.luckBase + (p.item ? RARITY.luckItem : 0) + (bd >= BOND.friendly ? RARITY.luckBond : 0);
}

function isLivingHuman(q, w) {
  return !!q && typeof q === 'object' && q !== w && !q.bot && !q.wild && !q.dead;
}

function idCompare(a, b) {
  const na = Number(a);
  const nb = Number(b);
  const fa = Number.isFinite(na);
  const fb = Number.isFinite(nb);
  if (fa && fb && na !== nb) return na - nb;
  if (fa !== fb) return fa ? -1 : 1;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

// Resolve the human the roll belongs to: an explicit human anchor argument, else the lowest-id living human.
function pickHuman(world, args, w) {
  const a = args && args[0];
  if (isLivingHuman(a, w)) return a;
  const ps = world && world.players;
  if (!ps || typeof ps.values !== 'function') return null;
  let best = null;
  for (const q of ps.values()) {
    if (!isLivingHuman(q, w)) continue;
    if (q.id === undefined || q.id === null) continue;
    if (!best || idCompare(q.id, best.id) < 0) best = q;
  }
  return best;
}

// Walk `step` evolutions from the current species, filtering by level gate and remaining line depth.
// Branch choice uses hash32 over the same deterministic inputs; never world.rand.
function pickEvolution(world, w, hid, n, step) {
  let cur = w.sp;
  const d = world.d;
  if (typeof world.maxDepth !== 'function' || !(world.maxDepth(cur) >= step)) return null;
  for (let i = 0; i < step; i++) {
    const row = d.species[cur];
    const evo = Array.isArray(row?.evo) ? row.evo : [];
    const need = step - i - 1;
    const ok = evo.filter(e => e && e.to && Object.hasOwn(d.species, e.to) && (e.lvl ?? 0) <= w.lvl && world.maxDepth(e.to) >= need);
    if (!ok.length) return null;
    const k = hash32(world.seed ?? 0, hid, n, cur, i) % ok.length;
    cur = ok[k].to;
  }
  return cur;
}

function rollback(st, key, row, had, prev) {
  if (had && prev) Object.assign(row, prev);
  else st.rows.delete(key);
}

function applyTier(world, st, args, w) {
  if (!w || typeof w !== 'object' || w.wild !== true || w.bot || w.dead) return;
  if (typeof w.sp !== 'string' || !world?.d?.species?.[w.sp]) return;
  const hp = pickHuman(world, args, w);
  if (!hp || hp.id === undefined || hp.id === null) return;
  const key = String(hp.id);
  const had = st.rows.has(key);
  const luck = luckOf(hp);
  let row = st.rows.get(key);
  const prev = had ? { pity: row.pity, luck: row.luck, rares: row.rares, n: row.n } : null;
  if (!had) {
    row = { pity: 0, luck, rares: 0, n: 0 };
    st.rows.set(key, row);
  } else {
    row.luck = luck;
  }
  const n = row.n;
  row.n = n + 1;
  const chance = luck + (row.pity >= RARITY.pityMax ? 1 : 0);
  const hit = hash01(world.seed ?? 0, hp.id, n, w.sp) < chance;
  let upgraded = false;
  if (hit) {
    try {
      const step = Math.min(row.pity > 0 ? 2 : 1, RARITY.maxDepthUp);
      const nextSp = pickEvolution(world, w, hp.id, n, step);
      if (nextSp) {
        const form = world.formFor(nextSp, w.rf);
        const moves = world.startMoves(form, w.lvl);
        const old = { sp: w.sp, form: w.form, moves: w.moves, mh: w.mh };
        try {
          w.sp = nextSp;
          w.form = form;
          w.moves = moves;
          w.mh = 0;
          world.recalc(w);
          upgraded = true;
        } catch {
          w.sp = old.sp;
          w.form = old.form;
          w.moves = old.moves;
          w.mh = old.mh;
          try {
            world.recalc(w);
          } catch {
            // malformed recalc: keep original fields and bail out with state reverted
          }
          rollback(st, key, row, had, prev);
          return;
        }
      }
    } catch {
      rollback(st, key, row, had, prev);
      return;
    }
  }
  if (upgraded) {
    row.pity = 0;
    row.rares = Math.min(999, row.rares + 1);
  } else {
    row.pity = Math.min(RARITY.pityMax, row.pity + 1);
  }
}

export function init(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return;
  STATES.set(world, { rows: new Map() });
  if (WRAPPED.has(world)) return;
  const raw = world.spawnTiered;
  if (typeof raw !== 'function') return;
  WRAPPED.add(world);
  world.spawnTiered = function (...args) {
    const out = raw.apply(this, args);
    try {
      const host = this && typeof this === 'object' ? this : world;
      const st = STATES.get(host) || STATES.get(world);
      if (st) applyTier(host, st, args, out);
    } catch {
      // never break spawning on unexpected data
    }
    return out;
  };
}

export function rarityFor(world, id) {
  const st = STATES.get(world);
  if (!st || !st.rows) return null;
  const row = st.rows.get(String(id));
  if (!row) return null;
  return Object.freeze({ pity: row.pity, luck: row.luck, rares: row.rares, n: row.n });
}

function clampInt(v, lo, hi) {
  const n = Math.round(Number.isFinite(Number(v)) ? Number(v) : 0);
  return n < lo ? lo : n > hi ? hi : n;
}

export function snapshot(world) {
  const st = STATES.get(world);
  if (!st || !st.rows || st.rows.size === 0) return undefined;
  const keys = [...st.rows.keys()].sort(idCompare);
  const p = {};
  let n = 0;
  for (const key of keys) {
    if (n >= RARITY.rowCap) break;
    const row = st.rows.get(key);
    if (!row) continue;
    const pity = clampInt(row.pity, 0, RARITY.pityMax);
    const luck100 = clampInt(Math.round((Number(row.luck) || 0) * 100), 0, 100);
    const rares = clampInt(row.rares, 0, 999);
    p[key] = [pity, luck100, rares];
    n++;
  }
  return n ? { p } : undefined;
}

export default { id: 'rarity-tier', on: true, init, snapshot, rarityFor };
