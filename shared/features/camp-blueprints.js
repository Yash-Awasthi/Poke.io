// Camp blueprints feature: buildable camp structures that spend stored held items
// from the S2 camp chest and alter camp life while the owner stands inside camp.
// Pure simulation code: deterministic, no clocks, RNG, DOM or world mixins.

import { BASE, CAMP, baseRadius } from '../bases.js';

const S = new WeakMap();

export const BLUEPRINTS = Object.freeze([
  Object.freeze({
    id: 'greenhouse',
    n: 'Greenhouse',
    cost: 2,
    desc: 'While inside your camp: regenerate 0.5%/s active and 0.3%/s healthy bench; drops an e orb at camp every 45 s.',
  }),
  Object.freeze({
    id: 'observatory',
    n: 'Observatory',
    cost: 1,
    desc: 'Scan (End) from your camp names the nearest exploration site and compass; 30 s cooldown.',
  }),
  Object.freeze({
    id: 'smithy',
    n: 'Smithy',
    cost: 1,
    desc: 'While inside your camp: camp timers tick 25% faster.',
  }),
  Object.freeze({
    id: 'stage',
    n: 'Stage',
    cost: 1,
    desc: 'While inside your camp: every 30 s a camp concert heals nearby humans 4% and grants +1 bond.',
  }),
]);

export const TXT = Object.freeze({
  notNow: 'You cannot use camp blueprints right now.',
  noCamp: 'Pitch a camp first.',
  far: 'Stand inside your own camp to use that.',
  unknown: 'Unknown blueprint.',
  has: id => `${id} is already built at your camp.`,
  needItems: (kind, n) => `${kind} needs ${n} stored item${n === 1 ? '' : 's'}.`,
  built: name => `${name} built at your camp!`,
  scanCool: s => `Observatory scan is recharging (${Math.ceil(s)} s).`,
  scanResult: (site, dist, dir) => `Nearest site: ${site}, ${dist} px ${dir}.`,
  scanNone: 'No exploration sites found.',
  concert: 'Camp concert! You feel restored and closer to your party.',
  harvest: 'Greenhouse harvest!',
  feedBuilt: (name, who) => `${who} built ${name} at their camp.`,
});

const SCAN_CD = 30;
const BERRY_PERIOD = 45;
const STAGE_PERIOD = 30;
const GREEN_ACTIVE = 0.005;
const GREEN_BENCH = 0.003;
const STAGE_HEAL = 0.04;
const SMITHY_EXTRA = 0.25;
const SNAP_PLAYERS = 8;
const SNAP_BLUEPRINTS = 4;
const SNAP_BYTES = 2048;
const BOND_GAIN = 1;

const DIRS = Object.freeze(['E', 'NE', 'N', 'NW', 'W', 'SW', 'S', 'SE']);
const OWN_TIMERS = Object.freeze([
  ['campPlayCd', CAMP.playCd],
  ['campTravelCd', CAMP.travelCd],
  ['visitCd', CAMP.visitCd],
  ['campDefCd', CAMP.defenseCd],
]);
const CAMP_TIMERS = Object.freeze(['cd', 'moveCd']);

export function blueprint(id) {
  if (typeof id !== 'string') return null;
  for (const row of BLUEPRINTS) {
    if (row.id === id) return row;
  }
  return null;
}

function freshRow() {
  return { scanCd: 0, berryT: 0, stageT: 0, lastScan: null, built: 0 };
}

function stateOf(world) {
  let st = S.get(world);
  if (!st) {
    st = { rows: new Map() };
    S.set(world, st);
  }
  return st;
}

export function init(world) {
  if (!world || typeof world !== 'object') return;
  S.set(world, { rows: new Map() });
}

function rowOf(st, pid) {
  let row = st.rows.get(pid);
  if (!row) {
    row = freshRow();
    st.rows.set(pid, row);
  }
  return row;
}

export function already(p, id) {
  return !!(p && Array.isArray(p.campBlueprints) && p.campBlueprints.includes(id));
}

function campRadius(camp) {
  const r = baseRadius(camp && camp.decor);
  return Number.isFinite(r) ? r : BASE.radius;
}

export function inCamp(world, p) {
  if (!p || !p.camp) return false;
  if (typeof world.inBase === 'function') return !!world.inBase(p, p.camp);
  return Math.hypot(p.x - p.camp.x, p.y - p.camp.y) <= campRadius(p.camp);
}

export function ready(world, p) {
  return !!(p && !p.dead && !p.wild && !p.npc && !p.bot && world.mode !== 'br' && !world.over && !p.duel);
}

export function compass(dx, dy) {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return DIRS[0];
  const step = Math.PI / 4;
  const turns = Math.round(Math.atan2(-dy, dx) / step);
  const idx = ((turns % DIRS.length) + DIRS.length) % DIRS.length;
  return DIRS[idx];
}

function isLivingHuman(q) {
  return !!(q && !q.dead && !q.wild && !q.npc && !q.bot);
}

function idLess(a, b) {
  if (a === b) return false;
  if (a === undefined || a === null) return false;
  if (b === undefined || b === null) return true;
  if (typeof a === 'number' && typeof b === 'number') return a < b;
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na < nb;
  return String(a) < String(b);
}

function nearestSite(world, me) {
  const sites = Array.isArray(world.sites) ? world.sites : null;
  if (!sites || !Number.isFinite(me.x) || !Number.isFinite(me.y)) return null;
  let best = null;
  let bestD = Infinity;
  for (const s of sites) {
    if (!s || !Number.isFinite(s.x) || !Number.isFinite(s.y)) continue;
    const d = Math.hypot(s.x - me.x, s.y - me.y);
    if (!Number.isFinite(d)) continue;
    if (!best || d < bestD || (d === bestD && idLess(s.id, best.id))) {
      best = s;
      bestD = d;
    }
  }
  return best ? { site: best, dist: bestD } : null;
}

function approachZero(v, delta) {
  if (!(v > 0)) return v;
  const next = v - delta;
  return next > 0 ? next : 0;
}

function pushFx(world, fx) {
  if (!world || !world.fx || typeof world.fx.push !== 'function') return false;
  world.fx.push(fx);
  return true;
}

function say(world, p, s) {
  pushFx(world, { k: 'txt', id: p.id, s });
}

function sayAt(world, p, s) {
  pushFx(world, { k: 'txt', id: p.id, x: Math.round(p.x), y: Math.round(p.y), s });
}

function grantBond(world, q, amt) {
  if (typeof world.gainBond === 'function') {
    world.gainBond(q, amt);
    return;
  }
  const cur = Number.isFinite(q.bd) ? q.bd : 0;
  q.bd = Math.max(0, cur + amt);
}

function announceBuild(world, me, bp, x, y) {
  pushFx(world, { k: 'txt', id: me.id, x, y, s: TXT.built(bp.n) });
  pushFx(world, {
    k: 'feed',
    s: TXT.feedBuilt(bp.n, me.name || 'A trainer'),
    x,
    y,
  });
}

function doBuild(world, me, msg) {
  if (!ready(world, me)) return say(world, me, TXT.notNow);
  if (!me.camp) return say(world, me, TXT.noCamp);
  if (!inCamp(world, me)) return say(world, me, TXT.far);
  const bp = blueprint(msg.id);
  if (!bp) return say(world, me, TXT.unknown);
  if (already(me, bp.id)) return say(world, me, TXT.has(bp.n));
  const store = Array.isArray(me.campStore) ? me.campStore : [];
  if (store.length < bp.cost) return say(world, me, TXT.needItems(bp.n, bp.cost));
  me.campStore = store.slice(bp.cost);
  if (!Array.isArray(me.campBlueprints)) me.campBlueprints = [];
  me.campBlueprints.push(bp.id);
  const row = rowOf(stateOf(world), me.id);
  row.built = (row.built || 0) + 1;
  if (bp.id === 'observatory') row.scanCd = 0;
  const x = Math.round(me.x);
  const y = Math.round(me.y);
  announceBuild(world, me, bp, x, y);
}

function recordScan(world, me, row, found) {
  const s = found.site;
  const dist = Math.round(found.dist);
  const dir = compass(s.x - me.x, s.y - me.y);
  const label = s.n || s.type || 'Site';
  row.lastScan = [Math.round(s.x), Math.round(s.y), dist, dir];
  sayAt(world, me, TXT.scanResult(label, dist, dir));
}

function doScan(world, me) {
  if (!ready(world, me)) return say(world, me, TXT.notNow);
  if (!me.camp) return say(world, me, TXT.noCamp);
  if (!inCamp(world, me)) return say(world, me, TXT.far);
  if (!already(me, 'observatory')) return say(world, me, 'Build an Observatory first.');
  const row = rowOf(stateOf(world), me.id);
  if (row.scanCd > 0) return say(world, me, TXT.scanCool(row.scanCd));
  row.scanCd = SCAN_CD;
  const found = nearestSite(world, me);
  if (!found) {
    row.lastScan = null;
    return say(world, me, TXT.scanNone);
  }
  recordScan(world, me, row, found);
}

export function input(world, p, msg) {
  if (!world) return;
  const me = p && world.players ? world.players.get(p.id) : null;
  if (!me || me !== p) return;
  if (!msg || typeof msg.op !== 'string') return;
  if (msg.op === 'build') return doBuild(world, me, msg);
  if (msg.op === 'scan') return doScan(world, me);
}

function tickGreenhouse(world, p, row, dt) {
  if (p.mh > 0 && p.hp > 0) {
    p.hp = Math.min(p.mh, p.hp + p.mh * GREEN_ACTIVE * dt);
  }
  if (Array.isArray(p.party)) {
    for (const m of p.party) {
      if (!m || m.fainted || !(m.hp > 0) || !(m.mh > 0)) continue;
      m.hp = Math.min(m.mh, m.hp + m.mh * GREEN_BENCH * dt);
    }
  }
  row.berryT += dt;
  if (row.berryT >= BERRY_PERIOD) {
    row.berryT = 0;
    if (typeof world.spawnOrb === 'function') {
      world.spawnOrb('e', Math.round(p.camp.x) + 22, Math.round(p.camp.y));
    }
    sayAt(world, p, TXT.harvest);
  }
}

function easeTimer(obj, key, delta) {
  if (!obj) return;
  const cur = obj[key] ?? 0;
  if (cur > 0) obj[key] = approachZero(cur, delta);
}

function tickSmithy(p, dt) {
  const extra = dt * SMITHY_EXTRA;
  if (!(extra > 0)) return;
  for (const [key, cap] of OWN_TIMERS) {
    if (!(Number(cap) > 0)) continue;
    easeTimer(p, key, extra);
  }
  for (const key of CAMP_TIMERS) easeTimer(p.camp, key, extra);
}

function tickStage(world, p, row, dt) {
  row.stageT += dt;
  if (row.stageT < STAGE_PERIOD) return;
  row.stageT = 0;
  const players = world.players;
  if (!players || typeof players.values !== 'function') return;
  const radius = campRadius(p.camp);
  const cx = p.camp.x;
  const cy = p.camp.y;
  let anyone = false;
  for (const q of players.values()) {
    if (!isLivingHuman(q)) continue;
    const d = Math.hypot(q.x - cx, q.y - cy);
    if (!(d <= radius)) continue;
    anyone = true;
    if (q.mh > 0 && q.hp > 0) q.hp = Math.min(q.mh, q.hp + q.mh * STAGE_HEAL);
    grantBond(world, q, BOND_GAIN);
    sayAt(world, q, TXT.concert);
  }
  if (!anyone) return;
  pushFx(world, {
    k: 'feed',
    s: (p.name || 'A trainer') + "'s camp stage lifts the camp!",
    x: Math.round(cx),
    y: Math.round(cy),
  });
}

export function playerTick(world, p, dt) {
  if (!world || !p || !(dt > 0)) return;
  const row = rowOf(stateOf(world), p.id);
  row.scanCd = Math.max(0, row.scanCd - dt);
  if (p.dead || p.wild || p.npc || p.bot || !p.camp || !inCamp(world, p)) return;
  const built = Array.isArray(p.campBlueprints) ? p.campBlueprints : [];
  if (!built.length) return;
  if (built.includes('greenhouse')) tickGreenhouse(world, p, row, dt);
  if (built.includes('smithy')) tickSmithy(p, dt);
  if (built.includes('stage')) tickStage(world, p, row, dt);
}

export function tick(world, dt) {
  if (!world || dt < 0) return;
  const st = stateOf(world);
  const players = world.players;
  if (!players || typeof players.has !== 'function') return;
  for (const pid of st.rows.keys()) {
    if (!players.has(pid)) st.rows.delete(pid);
  }
}

function validScan(v) {
  return Array.isArray(v) && v.length >= 4 && Number.isFinite(v[0]) && Number.isFinite(v[1]) && Number.isFinite(v[2]) && typeof v[3] === 'string';
}

function jsonBytes(text) {
  if (typeof TextEncoder === 'function') return new TextEncoder().encode(text).length;
  return text.length;
}

function snapshotIds(list) {
  const ids = [];
  if (!Array.isArray(list)) return ids;
  for (const id of list) {
    if (blueprint(id) === null) continue;
    ids.push(id);
    if (ids.length >= SNAP_BLUEPRINTS) break;
  }
  return ids;
}

function collectBuilt(world) {
  const rows = {};
  const players = world.players;
  if (!players || typeof players.values !== 'function') return rows;
  let count = 0;
  for (const q of players.values()) {
    if (!isLivingHuman(q) || !q.camp) continue;
    const ids = snapshotIds(q.campBlueprints);
    if (!ids.length) continue;
    rows[String(q.id)] = ids;
    count++;
    if (count >= SNAP_PLAYERS) break;
  }
  return rows;
}

function collectScans(world) {
  const rows = {};
  const st = S.get(world);
  if (!st || !st.rows || typeof st.rows.entries !== 'function') return rows;
  for (const [pid, row] of st.rows.entries()) {
    if (!row || !validScan(row.lastScan)) continue;
    rows[String(pid)] = row.lastScan.slice(0, 4);
  }
  return rows;
}

function fitSnapshot(out) {
  let bytes = jsonBytes(JSON.stringify(out));
  while (bytes >= SNAP_BYTES) {
    const sKeys = out.s ? Object.keys(out.s) : [];
    if (sKeys.length) {
      delete out.s[sKeys[sKeys.length - 1]];
      if (!Object.keys(out.s).length) delete out.s;
    } else {
      const bKeys = out.b ? Object.keys(out.b) : [];
      if (!bKeys.length) return undefined;
      delete out.b[bKeys[bKeys.length - 1]];
      if (!Object.keys(out.b).length) delete out.b;
    }
    if (!out.s && !out.b) return undefined;
    bytes = jsonBytes(JSON.stringify(out));
  }
  return out;
}

export function snapshot(world) {
  if (!world) return undefined;
  const out = {};
  const b = collectBuilt(world);
  const s = collectScans(world);
  if (Object.keys(b).length) out.b = b;
  if (Object.keys(s).length) out.s = s;
  if (!out.b && !out.s) return undefined;
  return fitSnapshot(out);
}

export default { id: 'camp-blueprints', on: true, init, tick, playerTick, input, snapshot };
