// P3-CG-2b duration-odds: deterministic Duration Odds memo shared with the client panel.
// Read-only over odds-card, roll-ledger and move-profiles; per-world memo state lives in a WeakMap.
// No RNG, wall-clock, DOM, world mutation or world own keys. Dur ticks fallback: 12 ticks when no profile resolves.
import { oddsFor } from './odds-card.js';
import { ledgerOf } from './roll-ledger.js';
import { profileFor } from './move-profiles.js';
import { isHuman, alive, nearestTarget, moveOf } from './parts/damage-preview/model.js';

const ID = 'duration-odds';
export const MEMO = Object.freeze({ rows: 4, cap: 6, tickMs: 33 });
const ROLL_LABELS = Object.freeze(['accuracy', 'damage-roll', 'crit']);
const FALLBACK_TICKS = 12;
const S = new WeakMap();

function isObj(v) {
  return !!v && typeof v === 'object';
}

function clampInt(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  const n = Math.round(v);
  return n < lo ? lo : n > hi ? hi : n;
}

function playersOf(world) {
  const ps = world && world.players;
  return ps && typeof ps.get === 'function' ? ps : null;
}

function recOf(world) {
  let rec = S.get(world);
  if (!rec) {
    rec = { rows: new Map() };
    S.set(world, rec);
  }
  return rec;
}

function ticksFor(world, p, slot) {
  try {
    const mv = p && p.moves ? p.moves[slot] : null;
    if (mv == null || mv === '') return FALLBACK_TICKS;
    const m = moveOf(world, mv);
    if (!m) return FALLBACK_TICKS;
    const kind = typeof m.k === 'string' ? m.k : typeof m.kind === 'string' ? m.kind : typeof m.archetype === 'string' ? m.archetype : '';
    const prof = profileFor(kind, m);
    const sec = (Number.isFinite(prof.wind) ? prof.wind : 0) + (Number.isFinite(prof.act) ? prof.act : 0) + (Number.isFinite(prof.rec) ? prof.rec : 0);
    if (!(sec > 0)) return FALLBACK_TICKS;
    return clampInt(Math.ceil((sec * 1000) / MEMO.tickMs), 1, 99);
  } catch {
    return FALLBACK_TICKS;
  }
}

function rollsFor(world) {
  try {
    const api = ledgerOf(world);
    const counts = api && api.counts;
    if (!isObj(counts)) return 0;
    let n = 0;
    for (const label of ROLL_LABELS) {
      const c = counts[label];
      if (typeof c === 'number' && Number.isFinite(c) && c > 0) n += c;
    }
    return clampInt(n, 0, 99);
  } catch {
    return 0;
  }
}

function buildRows(world, p) {
  if (!isHuman(p) || !alive(p) || p.id == null) return null;
  let q = null;
  try {
    q = nearestTarget(world, p);
  } catch {
    q = null;
  }
  if (!q || q.id == null) return null;
  const rolls = rollsFor(world);
  const rows = [];
  for (let slot = 0; slot < MEMO.rows; slot++) {
    let o = null;
    try {
      o = oddsFor(world, p.id, q.id, slot);
    } catch {
      o = null;
    }
    if (!o) continue;
    const hitPct = clampInt(o.hit, 0, 100);
    const koPct = clampInt(o.ko, 0, 100);
    const durTicks = ticksFor(world, p, slot);
    rows.push([slot, hitPct, koPct, durTicks, rolls]);
  }
  if (rows.length === 0) return null;
  let best = rows[0];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (r[2] > best[2] || (r[2] === best[2] && (r[1] > best[1] || (r[1] === best[1] && r[0] < best[0])))) best = r;
  }
  return { best: best.slice(), rows: rows.map(r => r.slice()), qid: q.id };
}

function refresh(world, p) {
  const ps = playersOf(world);
  if (!ps || !isObj(p) || p.id == null) return;
  const rec = recOf(world);
  if (!isHuman(p) || !alive(p)) {
    rec.rows.delete(p.id);
    return;
  }
  const item = buildRows(world, p);
  if (!item) {
    rec.rows.delete(p.id);
    return;
  }
  rec.rows.set(p.id, item);
}

/** Reset the per-world memo store. */
export function init(world) {
  if (!isObj(world)) return;
  S.set(world, { rows: new Map() });
}

/** Cache memo rows for a living human with a hostile target. */
export function playerTick(world, p, _dt) {
  if (!isObj(world) || !isObj(p) || p.id == null) return;
  if (!playersOf(world)) return;
  refresh(world, p);
}

/** Manual recompute request: `{ op: 'refresh' }` for a living human only. */
export function input(world, p, msg) {
  if (!isObj(world) || !isObj(p) || !isObj(msg) || p.id == null) return;
  if (msg.f != null && msg.f !== ID) return;
  if (msg.op !== 'refresh') return;
  if (!isHuman(p) || !alive(p)) return;
  if (!playersOf(world)) return;
  refresh(world, p);
}

function cmpId(a, b) {
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

/** Compact snapshot fragment: best row per living human, sorted id asc, capped at MEMO.cap. */
export function snapshot(world, _p) {
  if (!isObj(world)) return undefined;
  const ps = playersOf(world);
  const rec = S.get(world);
  if (!ps || !rec || rec.rows.size === 0) return undefined;
  const entries = [];
  for (const [id, item] of rec.rows) {
    if (!item || !Array.isArray(item.best)) continue;
    const owner = ps.get(id);
    if (!owner || !isHuman(owner) || !alive(owner)) continue;
    entries.push([id, item.best]);
  }
  if (entries.length === 0) return undefined;
  entries.sort((a, b) => cmpId(a[0], b[0]));
  const out = {};
  const lim = Math.min(entries.length, MEMO.cap);
  for (let i = 0; i < lim; i++) out[String(entries[i][0])] = entries[i][1].slice();
  return { p: out };
}

/** Frozen copy of a player's memo rows, or null when none are cached. */
export function memoFor(world, id) {
  if (!isObj(world) || id == null) return null;
  const rec = S.get(world);
  if (!rec) return null;
  let item = rec.rows.get(id);
  if (!item && typeof id !== 'number') {
    const n = Number(id);
    if (Number.isFinite(n)) item = rec.rows.get(n);
  }
  if (!item || !Array.isArray(item.rows)) return null;
  return Object.freeze(item.rows.map(r => Object.freeze(r.slice())));
}

export default { id: ID, on: true, init, playerTick, input, snapshot };
