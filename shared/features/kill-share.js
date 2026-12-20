// Kill-share ledger (P2-A-2b): splits KO credit across damage contributors with a finisher
// bonus, a bench slice for the killer's living party and an item slice for a held item.
// Reads the P1-F1 bus only (`dmg`, `ko`); never relays or vetoes; no RNG, clock or DOM use.
// Existing combat-reward.ko keeps ownership of actual rewards; this module only accounts credit.
import { busOn, PRIORITY } from '../event-bus.js';

const ID = 'kill-share';
const FINISHER = 1.25;
const BENCH = 0.15;
const ITEM = 0.1;
const MAX_HUMANS = 6;
const MAX_LAST_ROWS = 4;
const PRUNE_AFTER = 30;
const MAX_FEED = 120;
const ST = new WeakMap();

function makeState() {
  return { hits: new Map(), ledger: new Map(), last: null, shares: new Map(), done: new Map(), off: [] };
}

function round3(x) {
  return Math.round(x * 1000) / 1000;
}

function entityOf(world, id) {
  const players = world && world.players;
  if (!players) return null;
  if (typeof players.get === 'function') return players.get(id) || null;
  return Object.prototype.hasOwnProperty.call(players, id) ? players[id] || null : null;
}

function isHuman(p) {
  return !!p && typeof p === 'object' && !p.bot && !p.wild && !p.npc;
}

function hasLivingParty(k) {
  if (!k || !Array.isArray(k.party)) return false;
  for (const m of k.party) {
    if (!m || m.fainted) continue;
    if (typeof m.hp === 'number' && m.hp <= 0) continue;
    return true;
  }
  return false;
}

function holdsItem(world, k) {
  if (!k) return false;
  if (k.item != null && k.item !== '') return true;
  if (typeof world.held === 'function') {
    try {
      const h = world.held(k);
      if (h && h.id != null) return true;
    } catch {
      // ignore lookup failures
    }
  }
  return false;
}

function nameOf(world, e, fallback) {
  if (!e) return fallback;
  try {
    if (typeof world.label === 'function') {
      const s = world.label(e);
      if (typeof s === 'string' && s.length) return s;
    }
  } catch {
    // fall through to entity fields
  }
  if (typeof e.name === 'string' && e.name.length) return e.name;
  if (typeof e.sp === 'string' && e.sp.length) return e.sp;
  return fallback;
}

function ledgerOf(st, pid) {
  let row = st.ledger.get(pid);
  if (!row) {
    row = { kos: 0, share: 0, fin: 0, bench: 0, item: 0 };
    st.ledger.set(pid, row);
  }
  return row;
}

function prune(world, st) {
  const players = world.players;
  if (!players) return;
  const now = Number.isFinite(world.time) ? world.time : 0;
  for (const [id, at] of st.done) {
    if (entityOf(world, id)) continue;
    if (now - at >= PRUNE_AFTER) {
      st.done.delete(id);
      st.shares.delete(id);
    }
  }
  for (const id of st.hits.keys()) {
    if (!entityOf(world, id)) st.hits.delete(id);
  }
}

function pushFeed(world, targetId, payload, killer, credits, humanRows) {
  const kc = credits.get(payload.by);
  let who = killer && kc ? killer : null;
  let share = who ? kc.share : 0;
  if (!who) {
    who = entityOf(world, humanRows[0][0]);
    share = humanRows[0][1];
  }
  const pct = Math.round(share * 1000) / 10;
  const sp = typeof payload.sp === 'string' && payload.sp.length ? payload.sp : 'the target';
  const rawKiller = nameOf(world, who, 'Someone');
  const rawTarget = nameOf(world, entityOf(world, targetId), sp);
  const fixed = ` earned ${pct}% of the KO credit on .`.length;
  let killerName = rawKiller;
  let targetName = rawTarget;
  if (killerName.length + targetName.length > MAX_FEED - fixed) {
    const room = MAX_FEED - fixed;
    const kCap = Math.max(8, Math.floor(room / 2));
    killerName = killerName.slice(0, kCap);
    const tCap = Math.max(4, room - killerName.length);
    targetName = targetName.slice(0, tCap);
  }
  const msg = `${killerName} earned ${pct}% of the KO credit on ${targetName}.`.slice(0, MAX_FEED);
  world.fx.push({ k: 'feed', s: msg });
}

function finalize(world, st, targetId, payload, hits) {
  const contribs = [];
  for (const [aid, amount] of hits) {
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const base = Math.round(amount);
    if (base > 0) contribs.push({ id: aid, base, weight: 0 });
  }
  if (!contribs.length) return;
  contribs.sort((x, y) => y.base - x.base || x.id - y.id);
  let pool = 0;
  for (const c of contribs) pool += c.base;
  const by = payload.by;
  const killerId = Number.isFinite(by) && by > 0 ? by : 0;
  const killer = killerId ? entityOf(world, killerId) : null;
  const killerHuman = isHuman(killer);
  const benchOn = killerHuman && hasLivingParty(killer);
  const itemOn = killerHuman && holdsItem(world, killer);
  let sumW = 0;
  for (const c of contribs) {
    c.weight = c.base * (c.id === killerId ? FINISHER : 1);
    sumW += c.weight;
  }
  const damagePool = 1 - (benchOn ? BENCH : 0) - (itemOn ? ITEM : 0);
  const credits = new Map();
  for (const c of contribs) {
    const weighted = (c.weight / sumW) * damagePool;
    const plain = (c.base / sumW) * damagePool;
    const fin = c.id === killerId ? Math.max(0, weighted - plain) : 0;
    credits.set(c.id, { share: round3(weighted), fin: round3(fin), bench: 0, item: 0 });
  }
  if (killerHuman) {
    let kc = credits.get(killerId);
    if (!kc && (benchOn || itemOn)) {
      kc = { share: 0, fin: 0, bench: 0, item: 0 };
      credits.set(killerId, kc);
    }
    if (kc) {
      if (benchOn) {
        kc.bench = round3(BENCH);
        kc.share = round3(kc.share + BENCH);
      }
      if (itemOn) {
        kc.item = round3(ITEM);
        kc.share = round3(kc.share + ITEM);
      }
    }
  }
  const humanRows = [];
  for (const [pid, cr] of credits) {
    if (cr.share <= 0) continue;
    if (!isHuman(entityOf(world, pid))) continue;
    humanRows.push([pid, cr.share]);
    const row = ledgerOf(st, pid);
    row.share = round3(row.share + cr.share);
    row.fin = round3(row.fin + cr.fin);
    row.bench = round3(row.bench + cr.bench);
    row.item = round3(row.item + cr.item);
  }
  if (!humanRows.length) return;
  if (killerHuman) ledgerOf(st, killerId).kos += 1;
  humanRows.sort((x, y) => y[1] - x[1] || x[0] - y[0]);
  st.shares.set(targetId, { total: pool, rows: humanRows.map(r => [r[0], r[1]]) });
  st.last = { q: targetId, total: pool, rows: humanRows.slice(0, MAX_LAST_ROWS).map(r => [r[0], r[1]]) };
  if (Array.isArray(world.fx)) pushFeed(world, targetId, payload, killer, credits, humanRows);
}

function onDmg(payload, world) {
  if (!payload || typeof payload !== 'object' || !world || typeof world !== 'object') return;
  const st = ST.get(world);
  if (!st) return;
  const a = payload.a;
  const q = payload.q;
  const v = payload.v;
  if (!Number.isFinite(a) || !Number.isFinite(q) || !Number.isFinite(v) || v <= 0) return;
  if (a === q || st.done.has(q)) return;
  if (!entityOf(world, a) || !entityOf(world, q)) return;
  let byTarget = st.hits.get(q);
  if (!byTarget) {
    byTarget = new Map();
    st.hits.set(q, byTarget);
  }
  byTarget.set(a, (byTarget.get(a) || 0) + v);
}

function onKo(payload, world) {
  if (!payload || typeof payload !== 'object' || !world || typeof world !== 'object') return;
  const st = ST.get(world);
  if (!st) return;
  const id = payload.id;
  if (!Number.isFinite(id)) return;
  prune(world, st);
  if (st.done.has(id)) return;
  const hits = st.hits.get(id);
  st.hits.delete(id);
  st.done.set(id, Number.isFinite(world.time) ? world.time : 0);
  if (!hits || hits.size === 0) return;
  finalize(world, st, id, payload, hits);
}

export function init(world) {
  if (!world || typeof world !== 'object') return;
  const old = ST.get(world);
  if (old && Array.isArray(old.off)) {
    for (const off of old.off) {
      try {
        if (typeof off === 'function') off();
      } catch {
        // ignore stale unsubscribe errors
      }
    }
  }
  const st = makeState();
  ST.set(world, st);
  st.off.push(
    busOn(
      world,
      'dmg',
      (payload, w) => {
        onDmg(payload, w || world);
      },
      { priority: PRIORITY.normal },
    ),
  );
  st.off.push(
    busOn(
      world,
      'ko',
      (payload, w) => {
        onKo(payload, w || world);
      },
      { priority: PRIORITY.late },
    ),
  );
}

export function snapshot(world, _p = null) {
  if (!world || typeof world !== 'object') return undefined;
  const st = ST.get(world);
  if (!st) return { p: {}, l: null };
  prune(world, st);
  const ids = [...st.ledger.keys()].sort((a, b) => a - b).slice(0, MAX_HUMANS);
  const p = {};
  for (const id of ids) {
    const row = st.ledger.get(id);
    p[id] = [row.kos, round3(row.share), round3(row.fin), round3(row.bench), round3(row.item)];
  }
  const l = st.last ? { q: st.last.q, total: st.last.total, rows: st.last.rows.map(r => [r[0], r[1]]) } : null;
  return { p, l };
}

export function shareOf(world, targetId) {
  if (!world || typeof world !== 'object') return null;
  const st = ST.get(world);
  if (!st) return null;
  prune(world, st);
  const rec = st.shares.get(targetId);
  if (!rec) return null;
  return Object.freeze({
    total: rec.total,
    rows: Object.freeze(rec.rows.map(r => Object.freeze([r[0], r[1]]))),
  });
}

export default { id: ID, on: true, init, snapshot };
