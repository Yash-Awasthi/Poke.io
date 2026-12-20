// Ascension ladder: per-world, deterministic points from combat/level/rarity events and one-time
// tier claims paying a fixed boon through existing world methods. No RNG, no persistence writes.
import { rarityFor } from './rarity-tier.js';

export const ASCEND = Object.freeze({
  tiers: Object.freeze([10, 25, 50, 100, 200]),
  cap: 6,
  maxTier: 5,
  perKo: 2,
  perBoss: 6,
  perRare: 4,
  perLevel: 1,
  expBase: 14,
  healFrac: 0.35,
  orb: 'rare-candy',
  rowCap: 6,
});

const S = new WeakMap();

function clampInt(v, lo, hi) {
  const n = Math.round(Number.isFinite(Number(v)) ? Number(v) : 0);
  return n < lo ? lo : n > hi ? hi : n;
}

function stateOf(world) {
  let st = S.get(world);
  if (!st) {
    st = { rows: new Map(), seen: new WeakSet() };
    S.set(world, st);
  }
  return st;
}

function tierFor(pts) {
  let t = 0;
  for (let i = 0; i < ASCEND.tiers.length; i++) {
    if (pts >= ASCEND.tiers[i]) t = i + 1;
  }
  return t;
}

function isHuman(p, world) {
  return !!p && typeof p === 'object' && p !== world && !p.bot && !p.wild && !p.npc && !p.dead && p.id !== undefined && p.id !== null;
}

function getPlayer(world, id) {
  const ps = world && world.players;
  if (!ps || typeof ps.get !== 'function') return null;
  try {
    const found = ps.get(id);
    if (found !== undefined) return found;
    return ps.get(String(id));
  } catch {
    return null;
  }
}

function rowOf(st, id) {
  const key = String(id);
  let row = st.rows.get(key);
  if (!row) {
    row = { pts: 0, tier: 0, claimedMask: 0, kos: 0, rares: 0, levels: 0, lastRares: 0 };
    st.rows.set(key, row);
  }
  return row;
}

function bump(row, pts, field, n) {
  if (pts > 0) row.pts = clampInt(row.pts + pts, 0, 99999);
  if (field) row[field] = clampInt(row[field] + n, 0, 999);
  row.tier = tierFor(row.pts);
}

// Read-only rarity sync: each new rare count since the last seen value adds perRare points once.
function syncRares(world, row, p) {
  let r = null;
  try {
    if (typeof rarityFor === 'function') r = rarityFor(world, p.id);
  } catch {
    r = null;
  }
  if (!r || !Number.isFinite(Number(r.rares))) return;
  const cur = clampInt(r.rares, 0, 999);
  if (cur > row.lastRares) {
    const delta = cur - row.lastRares;
    row.lastRares = cur;
    row.rares = clampInt(row.rares + delta, 0, 999);
    row.pts = clampInt(row.pts + ASCEND.perRare * delta, 0, 99999);
    row.tier = tierFor(row.pts);
  }
}

function pushTxt(world, id, s) {
  try {
    const fx = world && world.fx;
    if (fx && typeof fx.push === 'function') fx.push({ k: 'txt', id, s });
  } catch {
    /* fx push must never break claim or event handling */
  }
}

function claim(world, p, msg) {
  const out = { ok: false, txt: 0 };
  if (!world || typeof world !== 'object' || world.over) return out;
  if (!isHuman(p, world)) return out;
  const st = S.get(world);
  if (!st) return out;
  const tier = msg && msg.tier;
  if (!Number.isInteger(tier) || tier < 1 || tier > ASCEND.maxTier) return out;
  const row = st.rows.get(String(p.id));
  if (!row || row.pts < ASCEND.tiers[tier - 1]) {
    pushTxt(world, p.id, 'Ascension tier ' + tier + ' locked.');
    out.txt = 1;
    return out;
  }
  const bit = 1 << (tier - 1);
  if (row.claimedMask & bit) {
    pushTxt(world, p.id, 'Ascension tier ' + tier + ' already claimed.');
    out.txt = 1;
    return out;
  }
  if (tier % 2 === 1) {
    try {
      if (typeof world.gain === 'function') world.gain(p, ASCEND.expBase * tier);
    } catch {
      /* malformed gain must not block the mask update */
    }
  } else if (Number.isFinite(p.hp) && Number.isFinite(p.mh) && p.mh > 0) {
    const add = p.mh * ASCEND.healFrac * (tier / 2);
    p.hp = Math.min(p.mh, p.hp + add);
    if (tier === 4) {
      try {
        if (typeof world.spawnOrb === 'function' && Number.isFinite(p.x) && Number.isFinite(p.y)) {
          world.spawnOrb(ASCEND.orb, p.x, p.y);
        }
      } catch {
        /* orb failure must not block the claim */
      }
    }
  }
  row.claimedMask = (row.claimedMask | bit) & 31;
  row.tier = tierFor(row.pts);
  pushTxt(world, p.id, 'Ascension tier ' + tier + ' claimed.');
  out.ok = true;
  out.txt = 1;
  return out;
}

export function init(world) {
  try {
    if (!world || typeof world !== 'object') return;
    S.set(world, { rows: new Map(), seen: new WeakSet() });
  } catch {
    /* never throw on init */
  }
}

export function input(world, p, msg) {
  try {
    if (!world || typeof world !== 'object' || !msg || typeof msg !== 'object') return;
    if (msg.f !== undefined && msg.f !== 'ascension') return;
    if (msg.op !== 'claim') return;
    claim(world, p, msg);
  } catch {
    /* malformed input must never throw */
  }
}

export function onEvent(world, ev) {
  try {
    if (!world || typeof world !== 'object' || !ev || typeof ev !== 'object') return;
    if (world.over) return;
    const st = stateOf(world);
    if (st.seen.has(ev)) return;
    st.seen.add(ev);
    if (ev.k === 'ko') {
      const by = Number.isInteger(ev.by) && ev.by > 0 ? ev.by : ev.byId;
      if (by === undefined || by === null) return;
      if (ev.id === by || String(ev.id) === String(by)) return;
      const killer = getPlayer(world, by);
      if (!isHuman(killer, world)) return;
      const row = rowOf(st, killer.id);
      const boss = ev.boss === true || ev.b === 1 || ev.boss === 1;
      bump(row, boss ? ASCEND.perBoss : ASCEND.perKo, 'kos', 1);
      syncRares(world, row, killer);
      return;
    }
    if (ev.k === 'lvl') {
      const p = getPlayer(world, ev.id);
      if (!isHuman(p, world)) return;
      const row = rowOf(st, p.id);
      bump(row, ASCEND.perLevel, 'levels', 1);
      syncRares(world, row, p);
    }
  } catch {
    /* malformed event or world must never throw */
  }
}

function idOrder(a, b) {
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

function rowValues(row) {
  const pts = clampInt(row.pts, 0, 99999);
  return [pts, tierFor(pts), clampInt(row.claimedMask, 0, 31), clampInt(row.kos, 0, 999), clampInt(row.rares, 0, 999), clampInt(row.levels, 0, 999)];
}

export function snapshot(world) {
  try {
    const st = S.get(world);
    if (!st || !st.rows || st.rows.size === 0) return undefined;
    const ps = world && world.players;
    if (!ps || typeof ps.values !== 'function') return undefined;
    const picked = [];
    for (const q of ps.values()) {
      if (!isHuman(q, world)) continue;
      const row = st.rows.get(String(q.id));
      if (!row || !(row.pts > 0)) continue;
      picked.push(q.id);
    }
    if (picked.length === 0) return undefined;
    picked.sort(idOrder);
    const p = {};
    let n = 0;
    for (const id of picked) {
      if (n >= ASCEND.rowCap) break;
      const row = st.rows.get(String(id));
      if (!row) continue;
      p[String(id)] = rowValues(row);
      n++;
    }
    return n ? { p } : undefined;
  } catch {
    return undefined;
  }
}

export function ascensionFor(world, id) {
  try {
    const st = S.get(world);
    if (!st || !st.rows || id === undefined || id === null) return null;
    const row = st.rows.get(String(id));
    if (!row) return null;
    return Object.freeze(rowValues(row));
  } catch {
    return null;
  }
}

export default { id: 'ascension', on: true, init, input, snapshot, onEvent };
