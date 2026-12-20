// Shared matchup-sheet feature: deterministic pre-fight scouting for a nearby trainer/boss target.
import { typeMul } from '../rules-core.js';

const ID = 'matchup-sheet';
export const RANGE = 520;
const DUP_PENALTY = 40;
const S = new WeakMap();

function mapOf(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return null;
  let m = S.get(world);
  if (!m) {
    m = new Map();
    S.set(world, m);
  }
  return m;
}

function num(v, d = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

function typesOf(x) {
  if (!x || typeof x !== 'object') return [];
  const raw = x.types ?? x.typeList ?? x.t;
  const arr = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  const out = [];
  for (const t of arr) if (typeof t === 'string' && t && !out.includes(t)) out.push(t);
  return out;
}

function speciesOf(world, ref) {
  if (!ref) return null;
  if (typeof ref === 'string') return world?.d?.species?.[ref] ?? null;
  if (typeof ref !== 'object') return null;
  const sp = ref.sp;
  if (sp && typeof sp === 'object') return sp;
  if (typeof sp === 'string' && world?.d?.species?.[sp]) return world.d.species[sp];
  return ref;
}

function isLegend(x) {
  return !!(x && typeof x === 'object' && (x.leg || x.legendary));
}

function rosterOf(world, q) {
  const raw = Array.isArray(q?.party) && q.party.length ? q.party : Array.isArray(q?.team) && q.team.length ? q.team : q?.sp ? [q.sp] : [];
  const out = [];
  for (const r of raw) {
    const sp = speciesOf(world, r);
    if (sp) out.push(sp);
  }
  return out;
}

function partyOf(p) {
  if (Array.isArray(p?.party) && p.party.length) return p.party;
  if (Array.isArray(p?.team) && p.team.length) return p.team;
  return p?.sp ? [p] : [];
}

function moveTypesOf(world, m) {
  const out = [];
  const arr = Array.isArray(m?.moves) ? m.moves : [];
  for (const ref of arr) {
    let def = ref;
    if (typeof ref === 'string') def = world?.d?.moves?.[ref] ?? null;
    else if (ref && typeof ref === 'object' && ref.type == null && ref.id != null) {
      def = world?.d?.moves?.[ref.id] ?? ref;
    }
    if (!def || typeof def !== 'object') continue;
    const pw = def.power ?? def.pwr ?? def.bp;
    if (pw === 0) continue;
    const ty = def.type ?? def.t ?? (ref && typeof ref === 'object' ? ref.type : null);
    if (typeof ty === 'string' && ty && !out.includes(ty)) out.push(ty);
  }
  return out;
}

function isFoe(q) {
  if (!q || q.dead) return false;
  if (q.boss === true) return true;
  if (q.wild === true) return false;
  if (q.npc === true) return true;
  return (Array.isArray(q.party) && q.party.length > 0) || (Array.isArray(q.team) && q.team.length > 0);
}

function nearestTarget(world, p) {
  const players = world?.players;
  if (!players || typeof players.values !== 'function') return null;
  const px = num(p?.x, NaN);
  const py = num(p?.y, NaN);
  if (!Number.isFinite(px) || !Number.isFinite(py)) return null;
  let best = null;
  let bd = Infinity;
  for (const q of players.values()) {
    if (q === p || !isFoe(q)) continue;
    const qx = num(q.x, NaN);
    const qy = num(q.y, NaN);
    if (!Number.isFinite(qx) || !Number.isFinite(qy)) continue;
    const dx = qx - px;
    const dy = qy - py;
    const d = dx * dx + dy * dy;
    if (d > RANGE * RANGE) continue;
    if (!best || d < bd || (d === bd && String(q.id) < String(best.id))) {
      bd = d;
      best = q;
    }
  }
  return best;
}

function cmpPid(a, b) {
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function normPick(c, foeSet) {
  const arr = Array.isArray(c);
  const pid = arr ? c[0] : (c?.pid ?? c?.id ?? c?.uid);
  const types = Array.isArray(c?.types) ? c.types.filter(t => typeof t === 'string') : Array.isArray(c?.[4]) ? c[4].filter(t => typeof t === 'string') : [];
  let score = arr ? Number(c[1]) : Number(c?.score ?? c?.[1]);
  if (!Number.isFinite(score)) {
    score = 0;
    for (const t of types) if (foeSet.has(t)) score += 10;
  }
  const sp = c?.sp && typeof c.sp === 'object' ? c.sp : c;
  const legend = c?.legend === true || c?.legendary === true || (arr && c[5] === true) || isLegend(sp);
  return { pid, score, types, legend };
}

export function suggestPicks(party, foeTypes, max = 6) {
  const lim = Math.max(0, Math.min(6, Math.floor(Number.isFinite(Number(max)) ? Number(max) : 6)));
  const foeSet = new Set(Array.isArray(foeTypes) ? foeTypes : []);
  const pool = (Array.isArray(party) ? party : []).map(c => normPick(c, foeSet));
  const picked = [];
  const used = new Set();
  let legends = 0;
  while (picked.length < lim && pool.length) {
    let bestI = -1;
    let bestV = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      const c = pool[i];
      if (c.legend && legends >= 1) continue;
      let dup = 0;
      const seen = new Set();
      for (const t of c.types) {
        if (seen.has(t)) continue;
        seen.add(t);
        if (used.has(t)) dup++;
      }
      const val = c.score - dup * DUP_PENALTY;
      const cur = bestI >= 0 ? pool[bestI] : null;
      if (val > bestV || (val === bestV && cur && (c.score > cur.score || (c.score === cur.score && cmpPid(c.pid, cur.pid) < 0)))) {
        bestV = val;
        bestI = i;
      }
    }
    if (bestI < 0) break;
    const c = pool.splice(bestI, 1)[0];
    picked.push(c);
    if (c.legend) legends++;
    for (const t of c.types) used.add(t);
  }
  return picked.map(c => c.pid);
}

export function sheetFor(world, p, targetId) {
  if (!world || !p) return null;
  let q = null;
  if (targetId != null) {
    const got = world.players?.get?.(targetId);
    if (!got || got === p || got.dead) return null;
    q = got;
  } else {
    q = nearestTarget(world, p);
  }
  if (!q) return null;
  const chart = world?.d?.types ?? {};
  const roster = rosterOf(world, q);
  const slots = [];
  const foeTypes = [];
  for (const sp of roster) {
    const ts = typesOf(sp);
    if (ts.length) slots.push(ts);
    for (const t of ts) if (!foeTypes.includes(t)) foeTypes.push(t);
  }
  if (!slots.length && foeTypes.length) slots.push(foeTypes);
  const cands = [];
  const party = partyOf(p);
  for (let i = 0; i < party.length; i++) {
    const m = party[i];
    if (!m) continue;
    const sp = speciesOf(world, m);
    const mtypes = typesOf(sp).length ? typesOf(sp) : typesOf(m);
    const atkTypes = mtypes.slice();
    for (const t of moveTypesOf(world, m)) if (!atkTypes.includes(t)) atkTypes.push(t);
    let best = 0;
    if (foeTypes.length) {
      for (const a of atkTypes) {
        const v = typeMul(chart, a, foeTypes);
        if (v > best) best = v;
      }
    }
    if (!best) best = 1;
    let hits = 0;
    for (const st of slots) {
      for (const a of atkTypes) {
        if (typeMul(chart, a, st) >= 2) {
          hits++;
          break;
        }
      }
    }
    let weak = 0;
    if (mtypes.length) {
      for (const ft of foeTypes) if (typeMul(chart, ft, mtypes) >= 2) weak++;
    }
    const spd = num(sp?.spe ?? sp?.speed ?? sp?.stats?.spe ?? m.spe ?? m.speed, 0);
    const lvl = num(m.lvl ?? p.lvl, 1);
    const score = Math.round((best * 100 + hits * 30 - weak * 25 + spd * 0.5 + lvl * 0.1) * 100) / 100;
    const pid = m.id ?? m.pid ?? m.uid ?? i;
    const legend = isLegend(sp) || isLegend(m);
    cands.push({ pid, score, hits, weak, types: mtypes, legend });
  }
  cands.sort((a, b) => b.score - a.score || cmpPid(a.pid, b.pid));
  const top = cands.slice(0, 6);
  const rows = top.map(c => [c.pid, c.score, c.hits, c.weak]);
  const picks = suggestPicks(top, foeTypes, 6);
  return { qid: q.id, t: foeTypes, rows, picks };
}

function init(world) {
  mapOf(world);
}

function input(world, p, msg) {
  try {
    const me = world?.players?.get(p?.id);
    if (!me || me !== p) return;
    const op = msg?.op;
    if (op === 'close') {
      S.get(world)?.delete(me.id);
      return;
    }
    if (op !== 'open') return;
    const sheet = sheetFor(world, me, msg.id != null ? msg.id : undefined);
    if (!sheet) return;
    mapOf(world).set(me.id, sheet);
    const q = world.players.get(sheet.qid);
    const name = String(q?.name ?? q?.id ?? sheet.qid ?? 'foe');
    const ev = { k: 'txt', id: me.id, s: 'Matchup: ' + name };
    if (world.fx && typeof world.fx.push === 'function') world.fx.push(ev);
  } catch {}
}

function snapshot(world, p) {
  const e = S.get(world)?.get(p?.id);
  if (!e) return undefined;
  return {
    id: e.qid,
    t: e.t.slice(0, 4),
    rows: e.rows.slice(0, 6).map(r => r.slice()),
    picks: e.picks.slice(0, 6),
  };
}

export default { id: ID, on: true, init, input, snapshot };
