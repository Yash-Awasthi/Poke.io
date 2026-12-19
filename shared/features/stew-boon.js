// Stew boons: eat stew cups at camp for healing, bond, timed boons and sharing.

export const EAT_CD = 4;
export const HEAL_SELF = 0.35;
export const HEAL_NEAR = 0.15;
export const SHARE_R = 130;
export const SHARE_BOND = 1;
export const SELF_BOND = 5;
export const BOON_TIME = 30;
export const REGEN = 0.02;
export const ORB_DX = 24;
export const HUMANS_MAX = 4;
export const BOON_INDEX = Object.freeze({ hearty: 1, lucky: 2 });
export const TXT = Object.freeze({
  pitch: 'Pitch a camp to eat stew.', outside: 'Eat stew inside your camp.',
  noCups: 'No stew cups — cook 3 berries at camp first (NumpadAdd).',
  cd: 'Still finishing the last cup.', cannot: 'You cannot eat right now.',
  faded: 'The stew boon faded.', lucky: 'Lucky stew: bonus EXP orb!',
});

const STATE = new WeakMap();

function isObj(v) {
  return !!v && typeof v === 'object';
}

export function human(p) {
  return isObj(p) && !p.wild && !p.npc && !p.bot && p.id != null;
}

export function inCamp(world, p) {
  if (!p || !p.camp) return false;
  if (world && typeof world.inBase === 'function') return !!world.inBase(p, p.camp);
  return Math.hypot(p.x - p.camp.x, p.y - p.camp.y) <= 140;
}

function stateOf(world) {
  if (!isObj(world)) return null;
  let st = STATE.get(world);
  if (!st || !(st.rows instanceof Map)) {
    st = { rows: new Map() };
    STATE.set(world, st);
  }
  return st;
}

export function rowOf(world, p) {
  const st = stateOf(world);
  if (!st || !isObj(p) || p.id == null) return null;
  return ensureRow(st, p.id);
}

function ensureRow(st, pid) {
  let row = st.rows.get(pid);
  if (!row || typeof row !== 'object') {
    row = { eaten: 0, cdUntil: 0, shared: 0 };
    st.rows.set(pid, row);
  }
  return row;
}

export function cupsOf(p) {
  if (!isObj(p)) return 0;
  return Number.isFinite(p.stewCups) ? Math.floor(p.stewCups) : 0;
}

export function finiteTime(v) {
  return Number.isFinite(v) ? v : 0;
}

export function hash32(...parts) {
  let h = 0x811c9dc5;
  for (let i = 0; i < parts.length; i++) {
    const s = String(parts[i]);
    for (let j = 0; j < s.length; j++) {
      h ^= s.charCodeAt(j);
      h = Math.imul(h, 0x01000193);
    }
    h ^= 0x1f;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function chooseBoon(world, p, row) {
  const seed = world && world.seed;
  const eaten = row && Number.isFinite(row.eaten) ? row.eaten : 0;
  const h = hash32(seed, 'stew-boon', p && p.id, eaten);
  return h % 2 === 0 ? 'hearty' : 'lucky';
}

export function pushTxt(world, id, s) {
  if (!isObj(world) || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id, s });
}

function addBond(world, p, amt) {
  if (!isObj(world) || typeof world.gainBond !== 'function') return;
  world.gainBond(p, amt);
}

function playersList(world) {
  const out = [];
  const map = world && world.players;
  if (!map || typeof map.values !== 'function') return out;
  for (const q of map.values()) {
    if (human(q) && !q.dead) out.push(q);
  }
  return out;
}

function sortById(list) {
  list.sort((a, b) => {
    const ai = Number.isFinite(Number(a.id)) ? Number(a.id) : 0;
    const bi = Number.isFinite(Number(b.id)) ? Number(b.id) : 0;
    return ai - bi;
  });
  return list;
}

function livingHumans(world) {
  const list = playersList(world);
  sortById(list);
  if (list.length > HUMANS_MAX) list.length = HUMANS_MAX;
  return list;
}

function boonLabel(kind) {
  return kind === 'hearty' ? 'Hearty' : 'Lucky';
}

function mealLine(kind) {
  const label = boonLabel(kind);
  const heal = Math.round(HEAL_SELF * 100);
  return `Hot stew! +${heal}% HP, +${SELF_BOND} bond, ${label} boon ${BOON_TIME}s.`;
}

function warmLine(from) {
  const name = from && from.name ? from.name : 'a trainer';
  return `Warm stew from ${name}: +15% HP, +1 bond.`;
}

function healNear(q) {
  if (!isObj(q)) return;
  if (q.mh > 0 && q.hp > 0) {
    q.hp = Math.min(q.mh, q.hp + q.mh * HEAL_NEAR);
  }
}

function withinShare(p, q) {
  return Math.hypot(q.x - p.x, q.y - p.y) <= SHARE_R;
}

function shareWarmth(world, p, row) {
  if (!isObj(world) || !isObj(world.players) || typeof world.players.values !== 'function') return;
  for (const q of world.players.values()) {
    if (q === p) continue;
    if (!human(q) || q.dead) continue;
    if (!withinShare(p, q)) continue;
    healNear(q);
    addBond(world, q, SHARE_BOND);
    pushTxt(world, q.id, warmLine(p));
    row.shared++;
  }
}

function worldOver(world) {
  return isObj(world) && (!!world.over || world.mode === 'br');
}

function refusal(world, p, line) {
  pushTxt(world, p.id, line);
}

function tryEat(world, p, msg) {
  if (!isObj(world)) return;
  if (!human(p)) return;
  if (!msg || msg.op !== 'eat') return;
  if (worldOver(world)) return;
  const st = stateOf(world);
  if (!st) return;
  if (!p.camp) {
    refusal(world, p, TXT.pitch);
    return;
  }
  if (!inCamp(world, p)) {
    refusal(world, p, TXT.outside);
    return;
  }
  const row = ensureRow(st, p.id);
  const cups = cupsOf(p);
  if (cups <= 0) {
    refusal(world, p, TXT.noCups);
    return;
  }
  const now = finiteTime(world.time);
  if (now < row.cdUntil) {
    refusal(world, p, TXT.cd);
    return;
  }
  if (!(p.hp > 0) || !(p.mh > 0)) {
    refusal(world, p, TXT.cannot);
    return;
  }
  const kind = chooseBoon(world, p, row);
  p.stewCups = cups - 1;
  p.hp = Math.min(p.mh, p.hp + p.mh * HEAL_SELF);
  addBond(world, p, SELF_BOND);
  p.stewBoon = { k: kind, t: BOON_TIME };
  row.eaten++;
  row.cdUntil = now + EAT_CD;
  pushTxt(world, p.id, mealLine(kind));
  shareWarmth(world, p, row);
}

export function init(world) {
  if (!isObj(world)) return;
  stateOf(world);
}

export function input(world, p, msg) {
  if (!msg || msg.op !== 'eat') return;
  tryEat(world, p, msg);
}

function boonActive(b) {
  return isObj(b) && typeof b.k === 'string';
}

function clearBoon(p, world, announce) {
  p.stewBoon = null;
  if (announce) pushTxt(world, p.id, TXT.faded);
}

function regenHearty(p, dt) {
  if (p.hp > 0 && p.mh > 0 && p.hp < p.mh) {
    p.hp = Math.min(p.mh, p.hp + p.mh * REGEN * dt);
  }
}

export function playerTick(world, p, dt) {
  if (!human(p)) return;
  const b = p.stewBoon;
  if (!b) return;
  if (p.dead || worldOver(world)) {
    clearBoon(p, world, false);
    return;
  }
  if (!Number.isFinite(dt) || dt <= 0) return;
  if (!boonActive(b)) {
    clearBoon(p, world, false);
    return;
  }
  b.t -= dt;
  if (b.k === 'hearty') regenHearty(p, dt);
  if (!(b.t > 0)) clearBoon(p, world, true);
}

function creditedPid(ev) {
  if (!isObj(ev)) return 0;
  if (ev.k === 'ko') {
    if (ev.w !== 1 || !(ev.by > 0)) return 0;
    return ev.by;
  }
  if (ev.k === 'catch') {
    if (!(ev.id > 0)) return 0;
    return ev.id;
  }
  return 0;
}

function luckspawn(world, p) {
  if (!isObj(world) || typeof world.spawnOrb !== 'function') return;
  const x = Math.round(Number.isFinite(p.x) ? p.x : 0) + ORB_DX;
  const y = Math.round(Number.isFinite(p.y) ? p.y : 0);
  world.spawnOrb('e', x, y);
}

export function onEvent(world, ev) {
  if (!isObj(world) || !isObj(ev)) return;
  const pid = creditedPid(ev);
  if (!pid) return;
  const p = world.players && typeof world.players.get === 'function'
    ? world.players.get(pid)
    : null;
  if (!human(p)) return;
  const b = p.stewBoon;
  if (!b || b.k !== 'lucky') return;
  p.stewBoon = null;
  luckspawn(world, p);
  const row = rowOf(world, p);
  if (row) row.procced = (row.procced | 0) + 1;
  pushTxt(world, p.id, TXT.lucky);
}

function boonIndex(b) {
  return b && BOON_INDEX[b.k] ? BOON_INDEX[b.k] : 0;
}

function boonLeft(b) {
  return b && Number.isFinite(b.t) ? Math.max(0, Math.ceil(b.t)) : 0;
}

function boonBits(q) {
  const b = q.stewBoon;
  return { bi: boonIndex(b), left: boonLeft(b) };
}

function snapshotCups(q) {
  return Number.isFinite(q.stewCups) ? Math.max(0, Math.floor(q.stewCups)) : 0;
}

function snapshotRow(st, q) {
  const row = st && st.rows instanceof Map ? st.rows.get(q.id) : null;
  const eaten = row && Number.isFinite(row.eaten) ? Math.max(0, Math.floor(row.eaten)) : 0;
  const count = snapshotCups(q);
  const { bi, left } = boonBits(q);
  return [q.id, count, bi, left, eaten];
}

export function snapshot(world) {
  if (!isObj(world)) return undefined;
  const st = stateOf(world);
  const list = livingHumans(world);
  if (!list.length) return undefined;
  const rows = [];
  for (const q of list) rows.push(snapshotRow(st, q));
  return { r: rows };
}

export default { id: 'stew-boon', on: true, init, playerTick, input, onEvent, snapshot };
