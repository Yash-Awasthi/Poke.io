import { typeMul, sameTeam } from '../rules.js';

export const ID = 'threat-marker';
export const RANGE = 600;
export const SCAN_CD = 1;
export const MAX_ROWS = 8;
export const DEFAULT_TYPE = 'normal';
export const TYPE_MAX = 10;

function fmtEff(v) {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : 1;
  if (Number.isInteger(n)) return String(n);
  return String(+n.toFixed(2));
}

function fmtSec(v) {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : 0;
  const rounded = Math.max(0.1, Math.round(n * 10) / 10);
  return String(rounded);
}

export const MSG = Object.freeze({
  none: () => `No hostile target within ${RANGE} px.`,
  cool: sec => `Threat scan recharging (${sec}s).`,
  scan: (name, lvl, type, eff) =>
    `Threat: ${name} Lv${lvl} ${type} — best multiplier x${fmtEff(eff)}.`,
  busy: () => 'Threat scan is unavailable while busy.',
});

const H = new WeakMap();

function isObject(v) {
  return !!v && (typeof v === 'object' || typeof v === 'function');
}

function stateOf(world) {
  if (!isObject(world)) return null;
  let st = H.get(world);
  if (!st) {
    st = { scan: new Map() };
    H.set(world, st);
  }
  return st;
}

function finite(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function finiteCoord(p) {
  return !!p && finite(p.x) && finite(p.y);
}

function roundCoord(v) {
  return finite(v) ? Math.round(v) : 0;
}

function idOrder(v) {
  return finite(v) ? v : Number.MAX_SAFE_INTEGER;
}

function idLess(a, b) {
  return idOrder(a) < idOrder(b);
}

export function isHuman(p) {
  if (!p || typeof p !== 'object') return false;
  return !p.bot && !p.wild && !p.boss && !p.npc;
}

export function alive(p) {
  if (!p || typeof p !== 'object') return false;
  if (!finite(p.x) || !finite(p.y)) return false;
  if (p.dead) return false;
  return p.hp > 0;
}

export function actor(world, p) {
  if (!p || typeof p !== 'object') return null;
  if (p.id == null) return p;
  const map = world?.players;
  if (!map || typeof map.get !== 'function') return p;
  const found = map.get(p.id);
  return found || p;
}

export function distanceBetween(a, b) {
  if (!finiteCoord(a) || !finiteCoord(b)) return Infinity;
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  return Number.isFinite(d) ? d : Infinity;
}

function sameTeamSafe(p, q) {
  if (typeof sameTeam !== 'function') return false;
  try {
    return !!sameTeam(p, q);
  } catch {
    return false;
  }
}

function hostileKind(q) {
  return !!(q && (q.wild || q.boss || q.npc));
}

function enemyTeam(p, q) {
  if (!q) return false;
  if (q.team == null) return false;
  return q.team !== p?.team;
}

export function hostile(world, p, q) {
  if (!q || q === p) return false;
  if (!finiteCoord(p)) return false;
  if (!alive(q)) return false;
  const d = distanceBetween(p, q);
  if (!(d <= RANGE)) return false;
  if (!hostileKind(q) && !enemyTeam(p, q)) return false;
  if (sameTeamSafe(p, q)) return false;
  return true;
}

function mapPlayers(world) {
  const map = world?.players;
  if (!map || typeof map.values !== 'function') return null;
  return map;
}

export function nearest(world, p) {
  const map = mapPlayers(world);
  if (!map) return null;
  let best = null;
  let bestDist = Infinity;
  for (const q of map.values()) {
    if (!hostile(world, p, q)) continue;
    const d = distanceBetween(p, q);
    if (!(d <= RANGE)) continue;
    if (d < bestDist) {
      best = q;
      bestDist = d;
      continue;
    }
    if (d === bestDist && best && idLess(q.id, best.id)) {
      best = q;
    }
  }
  return best;
}

export function typesOf(world, q) {
  if (!q) return [];
  const mons = world?.d?.pokemon;
  if (!mons) return [];
  const key = q.form || q.sp;
  const pk = mons[key] || mons[q.sp];
  return Array.isArray(pk?.t) ? pk.t : [];
}

export function primaryType(world, q) {
  const list = typesOf(world, q);
  const first = list.length ? list[0] : null;
  const raw = first || DEFAULT_TYPE;
  return String(raw).slice(0, TYPE_MAX);
}

function moveEffect(chart, move, def) {
  if (!move || move.c === 'status') return null;
  const atkType = move.t || DEFAULT_TYPE;
  let e;
  try {
    e = typeMul(chart, atkType, def);
  } catch {
    return null;
  }
  return Number.isFinite(e) ? e : null;
}

export function bestEff(world, p, q) {
  const chart = world?.d?.types || {};
  const def = typesOf(world, q);
  if (!def.length) return 1;
  const moves = Array.isArray(p?.moves) ? p.moves : [];
  const table = world?.d?.moves;
  if (!table) return 1;
  let best = null;
  for (const mv of moves) {
    if (mv == null) continue;
    const move = table[mv];
    const e = moveEffect(chart, move, def);
    if (e === null) continue;
    if (best === null || e > best) best = e;
  }
  return best === null ? 1 : +best.toFixed(2);
}

function targetName(q) {
  const n = q?.name;
  if (n == null || n === '') return 'Target';
  return String(n);
}

function targetLevel(q) {
  return (q?.lvl) | 0;
}

function say(world, p, text) {
  if (!world || !world.fx || typeof world.fx.push !== 'function') return;
  if (!p || p.id == null) return;
  world.fx.push({ k: 'txt', id: p.id, s: String(text) });
}

function clockOf(world) {
  const t = world?.time;
  return finite(t) ? t : 0;
}

function waitLeft(st, pid, now) {
  if (!st || !st.scan.has(pid)) return 0;
  const last = st.scan.get(pid);
  if (!finite(last)) return 0;
  const elapsed = now - last;
  if (!finite(elapsed) || elapsed < 0) return 0;
  if (elapsed >= SCAN_CD) return 0;
  return SCAN_CD - elapsed;
}

export function cooldownLeft(world, pid) {
  if (!isObject(world) || pid == null) return 0;
  const st = H.get(world);
  if (!st) return 0;
  return waitLeft(st, pid, clockOf(world));
}

function busy(world, me) {
  if (world?.over) return true;
  if (world?.mode === 'br') return true;
  return !!me?.duel;
}

function scanBlocked(world, me) {
  if (!isHuman(me)) return true;
  if (!alive(me)) return true;
  if (me.id == null) return true;
  if (!world || !world.fx || typeof world.fx.push !== 'function') return true;
  return false;
}

function threatText(world, me, q) {
  return MSG.scan(
    targetName(q),
    targetLevel(q),
    primaryType(world, q),
    bestEff(world, me, q)
  );
}

export function input(world, p, msg) {
  if (!msg || msg.op !== 'scan') return;
  const me = actor(world, p);
  if (scanBlocked(world, me)) return;
  if (busy(world, me)) {
    say(world, me, MSG.busy());
    return;
  }
  const st = stateOf(world);
  if (!st) return;
  const now = clockOf(world);
  const wait = waitLeft(st, me.id, now);
  if (wait > 0) {
    say(world, me, MSG.cool(fmtSec(wait)));
    return;
  }
  st.scan.set(me.id, now);
  const q = nearest(world, me);
  if (!q) {
    say(world, me, MSG.none());
    return;
  }
  say(world, me, threatText(world, me, q));
}

export function tick(world, dt) {
  if (!isObject(world)) return;
  const st = H.get(world);
  if (!st) return;
  const map = world.players;
  const hasPlayer = map && typeof map.has === 'function';
  for (const id of st.scan.keys()) {
    if (!hasPlayer || !map.has(id)) st.scan.delete(id);
  }
}

function livingHumans(world) {
  const map = mapPlayers(world);
  if (!map) return [];
  const list = [];
  for (const p of map.values()) {
    if (isHuman(p) && alive(p)) list.push(p);
  }
  list.sort((a, b) => {
    const ai = idOrder(a?.id);
    const bi = idOrder(b?.id);
    if (ai < bi) return -1;
    if (ai > bi) return 1;
    return 0;
  });
  return list;
}

export function threatRow(world, p, q) {
  return [
    p.id,
    q.id,
    roundCoord(q.x),
    roundCoord(q.y),
    (q.lvl) | 0,
    roundCoord(q.hp),
    roundCoord(q.mh),
    q.boss ? 1 : 0,
    bestEff(world, p, q),
    primaryType(world, q),
  ];
}

export function snapshot(world) {
  const humans = livingHumans(world);
  const rows = [];
  const cap = Math.min(humans.length, MAX_ROWS);
  for (let i = 0; i < cap; i++) {
    const p = humans[i];
    const q = nearest(world, p);
    if (!q) continue;
    rows.push(threatRow(world, p, q));
  }
  return { t: rows };
}

export function init(world) {
  stateOf(world);
}

export default { id: ID, on: true, init, tick, input, snapshot };
