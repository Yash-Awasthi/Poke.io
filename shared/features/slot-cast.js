// slot-cast: direct server-authoritative action-slot casting.
//
// Action controls on the client normally only feed the held-input loop in
// movement.js (p.use -> world.useMove). This feature adds a discrete cast op
// keyed by slot so clickable / on-screen controls can fire one chosen slot
// exactly once with an optional explicit aim. It validates the actor, busy
// state, slot bounds, move presence and cooldown before delegating to
// world.useMove, which owns all writes to cooldown, protection, facing, fx
// and projectiles. The snapshot exposes live slot cooldowns and move names
// for every living human so the action bar can draw timers and pick slots.

const MAX_ROWS = 8;
const NAME_MAX = 16;
const AIM_MIN = -7;
const AIM_MAX = 7;
const SLOT_MIN = 0;
const SLOT_MAX = 3;
const SLOT_COUNT = 4;
const MSG_DECIMALS = 10;
const MSG_BUSY = 'You cannot use a move right now.';
const MSG_BAD = 'Invalid move slot.';
const MSG_EMPTY = 'That move slot is empty.';
const MSG_COOLING_PRE = 'That move is still recharging (';
const MSG_COOLING_POST = 's).';

const MSG = Object.freeze({
  busy: () => MSG_BUSY,
  cooling: sec => `${MSG_COOLING_PRE}${sec}${MSG_COOLING_POST}`,
  empty: () => MSG_EMPTY,
  bad: () => MSG_BAD,
});

function isObj(v) {
  return !!v && typeof v === 'object';
}

function finiteNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function isPositive(v) {
  return finiteNum(v) && v > 0;
}

function isHuman(p) {
  return !!p && !p.wild && !p.npc && !p.bot;
}

function actor(world, p) {
  const players = world?.players;
  if (!players || typeof players.get !== 'function') return p;
  if (p == null || p.id == null) return p;
  return players.get(p.id) || p;
}

function isBusy(p) {
  if (!isObj(p)) return true;
  if (isPositive(p.stun)) return true;
  if (p.status === 'sleep') return true;
  if (p.status === 'freeze') return true;
  if (isPositive(p.roll)) return true;
  if (isPositive(p.dash)) return true;
  return false;
}

function clampAim(v) {
  if (v < AIM_MIN) return AIM_MIN;
  if (v > AIM_MAX) return AIM_MAX;
  return v;
}

function slotWithinRange(slot) {
  if (slot < SLOT_MIN) return false;
  if (slot > SLOT_MAX) return false;
  return true;
}

function validSlot(slot) {
  if (!Number.isInteger(slot)) return false;
  return slotWithinRange(slot);
}

function pushTxt(world, id, s) {
  if (!isObj(world)) return;
  if (!Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id, s });
}

function pushFeed(world, s, p) {
  if (!isObj(world)) return;
  if (!Array.isArray(world.fx)) return;
  const x = Math.round(p?.x) || 0;
  const y = Math.round(p?.y) || 0;
  world.fx.push({ k: 'feed', s, x, y });
}

function cdList(p) {
  if (!isObj(p)) return null;
  if (!isObj(p.cd)) return null;
  return p.cd;
}

function movesArray(p) {
  if (!isObj(p)) return null;
  if (!Array.isArray(p.moves)) return null;
  return p.moves;
}

function cleanCd(n) {
  if (!Number.isFinite(n)) return 0;
  if (n < 0) return 0;
  return n;
}

function slotCooldown(p, slot) {
  const cd = cdList(p);
  if (!cd) return 0;
  const raw = cd[slot];
  const n = Number(raw);
  return cleanCd(n);
}

function hasMove(p, slot) {
  const moves = movesArray(p);
  if (!moves) return false;
  return !!moves[slot];
}

function roundTenths(v) {
  return Math.round(v * MSG_DECIMALS) / MSG_DECIMALS;
}

function ceilTenths(v) {
  return Math.ceil(v * MSG_DECIMALS) / MSG_DECIMALS;
}

function cleanMove(v) {
  const s = String(v || '');
  if (s.length <= NAME_MAX) return s;
  return s.slice(0, NAME_MAX);
}

function rowCooldowns(p) {
  const out = [];
  const cd = cdList(p) || [];
  for (let i = 0; i < SLOT_COUNT; i++) {
    const raw = cd[i];
    const n = Number(raw);
    const v = cleanCd(n);
    out.push(roundTenths(v));
  }
  return out;
}

function rowMoves(p) {
  const out = [];
  const moves = movesArray(p) || [];
  for (let i = 0; i < SLOT_COUNT; i++) {
    out.push(cleanMove(moves[i]));
  }
  return out;
}

function snapshotRow(q) {
  return {
    cd: rowCooldowns(q),
    mv: rowMoves(q),
  };
}

function playerList(world) {
  const players = world?.players;
  if (!players) return null;
  if (typeof players.values === 'function') return players.values();
  if (Array.isArray(players)) return players;
  if (isObj(players)) return Object.values(players);
  return null;
}

function isReportedHuman(q) {
  if (!isHuman(q)) return false;
  if (q.dead) return false;
  if (q.id == null) return false;
  if (!finiteNum(q.x)) return false;
  if (!finiteNum(q.y)) return false;
  return true;
}

function sortKey(q) {
  const n = Number(q.id);
  if (Number.isFinite(n)) return n;
  return 0;
}

function sortHumans(list) {
  list.sort((a, b) => sortKey(a) - sortKey(b));
  return list;
}

function collectHumans(iter) {
  const list = [];
  for (const q of iter) {
    if (!isReportedHuman(q)) continue;
    list.push(q);
  }
  return list;
}

function capRows(list) {
  if (list.length <= MAX_ROWS) return list;
  return list.slice(0, MAX_ROWS);
}

function livingHumans(world) {
  const iter = playerList(world);
  if (!iter) return [];
  const list = collectHumans(iter);
  sortHumans(list);
  return capRows(list);
}

function validWorld(world) {
  if (!isObj(world)) return false;
  if (Array.isArray(world)) return false;
  return true;
}

function messagePlain(msg) {
  if (!isObj(msg)) return false;
  if (Array.isArray(msg)) return false;
  return true;
}

function messageCastOp(msg) {
  if (msg.op !== 'cast') return false;
  return true;
}

function validMessage(msg) {
  if (!messagePlain(msg)) return false;
  if (!messageCastOp(msg)) return false;
  return true;
}

function casterAlive(me) {
  if (!isHuman(me)) return false;
  if (me.dead) return false;
  return true;
}

function casterIdentified(me) {
  if (me.id == null) return false;
  return true;
}

function validCaster(me) {
  if (!casterAlive(me)) return false;
  if (!casterIdentified(me)) return false;
  return true;
}

function worldEnded(world) {
  return !!world.over;
}

function worldModeIs(world, mode) {
  return world.mode === mode;
}

function worldBattleRoyale(world) {
  return worldModeIs(world, 'br');
}

function casterDueling(me) {
  return !!me.duel;
}

function blockedByWorld(world, me) {
  if (worldEnded(world)) return true;
  if (worldBattleRoyale(world)) return true;
  if (casterDueling(me)) return true;
  return false;
}

function fail(world, me, text) {
  pushTxt(world, me.id, text);
  return false;
}

function rejectBlocked(world, me) {
  if (!blockedByWorld(world, me)) return false;
  fail(world, me, MSG.busy());
  return true;
}

function rejectSlot(world, me, slot) {
  if (validSlot(slot)) return false;
  fail(world, me, MSG.bad());
  return true;
}

function rejectBusy(world, me) {
  if (!isBusy(me)) return false;
  fail(world, me, MSG.busy());
  return true;
}

function rejectMove(world, me, slot) {
  if (hasMove(me, slot)) return false;
  fail(world, me, MSG.empty());
  return true;
}

function rejectCooldown(world, me, slot) {
  const cd = slotCooldown(me, slot);
  if (cd <= 0) return false;
  fail(world, me, MSG.cooling(ceilTenths(cd)));
  return true;
}

function aimOf(msg) {
  if (!finiteNum(msg.aim)) return null;
  return clampAim(msg.aim);
}

function applyAim(me, msg) {
  const aim = aimOf(msg);
  if (aim === null) return false;
  me.aim = aim;
  return true;
}

function canDelegate(world, me) {
  if (typeof world.useMove !== 'function') return false;
  if (!isObj(me.cd)) return false;
  return true;
}

function rejectDelegate(world, me) {
  if (canDelegate(world, me)) return false;
  fail(world, me, MSG.empty());
  return true;
}

function dispatchCast(world, me, msg) {
  const slot = msg.slot;
  if (rejectSlot(world, me, slot)) return;
  if (rejectBusy(world, me)) return;
  if (rejectMove(world, me, slot)) return;
  if (rejectCooldown(world, me, slot)) return;
  applyAim(me, msg);
  if (rejectDelegate(world, me)) return;
  world.useMove(me, slot);
}

export function input(world, p, msg) {
  if (!validWorld(world)) return;
  if (!validMessage(msg)) return;
  const me = actor(world, p);
  if (!validCaster(me)) return;
  if (rejectBlocked(world, me)) return;
  dispatchCast(world, me, msg);
}

export function snapshot(world) {
  if (!validWorld(world)) return { p: {} };
  const out = {};
  const humans = livingHumans(world);
  for (const q of humans) {
    out[q.id] = snapshotRow(q);
  }
  return { p: out };
}

export const SLOT_CAST = Object.freeze({
  MAX_ROWS,
  NAME_MAX,
  AIM_MIN,
  AIM_MAX,
  MSG,
});

export default {
  id: 'slot-cast',
  on: true,
  input,
  snapshot,
};
