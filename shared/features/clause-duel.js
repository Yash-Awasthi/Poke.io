// Opt-in friendly-duel clauses: species clause, held-item clause and level cap.
// Per-world state lives in a WeakMap; the world's friendlyDuelWith method is
// wrapped once in init so illegal opt-in duels are refused before delegation.

export const LEVEL_CAP = 50;
export const CODES = Object.freeze({
  ok: 0,
  species: 1,
  item: 2,
  level: 3,
});
export const CODE_WORD = Object.freeze({
  1: 'species clause',
  2: 'item clause',
  3: 'level cap',
});
export const ROW_CAP = 8;

export const CLAUSES = Object.freeze({
  species: Object.freeze({ code: CODES.species, word: CODE_WORD[1], max: 1 }),
  item: Object.freeze({ code: CODES.item, word: CODE_WORD[2], max: 1 }),
  level: Object.freeze({ code: CODES.level, word: CODE_WORD[3], max: LEVEL_CAP }),
});

export const MSG = Object.freeze({
  on: () => 'Duel clauses on: species clause, item clause, level cap (50).',
  off: () => 'Duel clauses off: friendly duels are unrestricted.',
  busy: () => 'Duel clauses unavailable: you are busy right now.',
  ok: n => `Duel clauses ok: ${n} team members legal.`,
  illegal: (who, why) => `${who}: ${why} violation.`,
  usage: code => `Duel clause report code ${code}.`,
});

// Per-world clause flags and wrapper bookkeeping.
const S = new WeakMap();
const WRAPPED = new WeakSet();

function isObjectLike(value) {
  return !!value && (typeof value === 'object' || typeof value === 'function');
}

function createState() {
  return { on: new Map() };
}

export function stateOf(world) {
  if (!isObjectLike(world)) return createState();
  let st = S.get(world);
  if (!st) {
    st = createState();
    S.set(world, st);
  }
  return st;
}

function stOf(world) {
  if (!isObjectLike(world)) return null;
  return S.get(world) || null;
}

function hasFx(world) {
  return isObjectLike(world) && isObjectLike(world.fx) && typeof world.fx.push === 'function';
}

function emitTxt(world, p, text) {
  if (!hasFx(world)) return false;
  try {
    world.fx.push({ k: 'txt', id: p && p.id, s: String(text) });
    return true;
  } catch (_) {
    return false;
  }
}

// Player and actor resolution.
export function isHuman(p) {
  return isObjectLike(p) && !p.bot && !p.wild && !p.npc;
}

export function livingHuman(p) {
  return isHuman(p) && !p.dead;
}

export function actor(world, p) {
  if (!isObjectLike(p)) return null;
  const id = p.id;
  if (id == null) return p;
  const players = isObjectLike(world) ? world.players : null;
  if (players && typeof players.get === 'function') {
    const found = players.get(id);
    if (isObjectLike(found)) return found;
  }
  return p;
}

export function isClauseOn(world, p) {
  const id = p && p.id;
  if (id == null) return false;
  const st = stOf(world);
  return !!(st && st.on.get(id));
}

export function setClauseOn(world, p, on) {
  if (!isObjectLike(p) || p.id == null) return false;
  const st = stateOf(world);
  const value = !!on;
  st.on.set(p.id, value);
  return value;
}

// Team views and legality rules.
function validSpecies(sp) {
  return sp != null && sp !== '';
}

function normalizeLevel(lvl) {
  return lvl | 0;
}

function normalizeItem(item) {
  return item ?? null;
}

function monView(m) {
  if (!isObjectLike(m) || !validSpecies(m.sp)) return null;
  return {
    sp: m.sp,
    lvl: normalizeLevel(m.lvl),
    item: normalizeItem(m.item),
  };
}

function pushMon(out, m) {
  const view = monView(m);
  if (!view) return false;
  out.push(view);
  return true;
}

export function team(p) {
  const out = [];
  if (!isObjectLike(p)) return out;
  pushMon(out, p);
  const bench = Array.isArray(p.party) ? p.party : [];
  for (let i = 0; i < bench.length; i++) {
    pushMon(out, bench[i]);
  }
  return out;
}

function checkSpecies(seen, m) {
  if (seen.has(m.sp)) return false;
  seen.add(m.sp);
  return true;
}

function checkItem(seen, m) {
  const item = m.item;
  if (item == null || item === '') return true;
  if (seen.has(item)) return false;
  seen.add(item);
  return true;
}

function checkLevel(m) {
  return m.lvl <= CLAUSES.level.max;
}

export function legality(p) {
  const list = team(p);
  const seenSp = new Set();
  const seenItem = new Set();
  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    if (!checkSpecies(seenSp, m)) return { ok: false, code: CODES.species };
    if (!checkItem(seenItem, m)) return { ok: false, code: CODES.item };
    if (!checkLevel(m)) return { ok: false, code: CODES.level };
  }
  return { ok: true, code: CODES.ok };
}

export function clauseWord(code) {
  return CODE_WORD[code] || 'unknown clause';
}

export function clauseState(world, p) {
  const r = legality(p);
  return { on: isClauseOn(world, p), ok: r.ok, code: r.code };
}

export function reportLine(p) {
  const r = legality(p);
  if (r.ok) return MSG.ok(team(p).length);
  return MSG.illegal((p && p.name) || 'Your team', clauseWord(r.code));
}

// Duel wrapper: opt-in callers (and their resolved target) must be legal.
function isBusy(world, me) {
  if (!world) return false;
  if (world.over) return true;
  if (world.mode === 'br') return true;
  return !!(me && (me.duel || me.race));
}

function parseOp(msg) {
  if (!isObjectLike(msg) || typeof msg.op !== 'string') return null;
  if (msg.op !== 'toggle' && msg.op !== 'check') return null;
  return msg.op;
}

function eligibleCaller(world, me) {
  return isHuman(me) && me.id != null && hasFx(world);
}

function toggleClause(world, me) {
  return setClauseOn(world, me, !isClauseOn(world, me));
}

function reportClause(world, me) {
  emitTxt(world, me, reportLine(me));
}

function targetPlayer(world, id) {
  if (!isObjectLike(world)) return null;
  const players = world.players;
  if (!players || typeof players.get !== 'function') return null;
  return players.get(id) || null;
}

function firstViolation(p, fallbackName) {
  const r = legality(p);
  if (r.ok) return null;
  const who = (p && p.name) || fallbackName;
  return MSG.illegal(who, CODE_WORD[r.code]);
}

function targetViolation(world, id) {
  const target = targetPlayer(world, id);
  if (!target || !isHuman(target)) return null;
  return firstViolation(target, 'Target');
}

function guardCall(world, p, id, orig) {
  if (!isClauseOn(world, p) || !isObjectLike(p) || !isHuman(p) || p.dead) {
    return orig.call(world, p, id);
  }
  const ownText = firstViolation(p, 'You');
  if (ownText) {
    emitTxt(world, p, ownText);
    return false;
  }
  const targetText = targetViolation(world, id);
  if (targetText) {
    emitTxt(world, p, targetText);
    return false;
  }
  return orig.call(world, p, id);
}

function installGuard(world) {
  const orig = world.friendlyDuelWith;
  world.friendlyDuelWith = function (p, id) {
    return guardCall(this, p, id, orig);
  };
}

export function init(world) {
  if (!isObjectLike(world)) return;
  try {
    if (typeof world.friendlyDuelWith !== 'function' || WRAPPED.has(world)) return;
    WRAPPED.add(world);
    installGuard(world);
  } catch (_) {
    return;
  }
}

// Registry hooks.
export function input(world, p, msg) {
  const op = parseOp(msg);
  if (!op) return;
  const me = actor(world, p);
  if (!eligibleCaller(world, me)) return;
  if (isBusy(world, me)) {
    emitTxt(world, me, MSG.busy());
    return;
  }
  if (op === 'toggle') {
    const next = toggleClause(world, me);
    emitTxt(world, me, next ? MSG.on() : MSG.off());
    return;
  }
  reportClause(world, me);
}

function pruneState(st, players) {
  const canCheck = !!(players && typeof players.has === 'function');
  for (const pid of st.on.keys()) {
    if (!canCheck || !players.has(pid)) st.on.delete(pid);
  }
}

export function tick(world, dt) {
  if (!isObjectLike(world)) return;
  const st = stOf(world);
  if (!st) return;
  pruneState(st, world.players);
}

// Snapshot rows: [playerId, clausesOn, teamLegal, code], numeric only.
function compareId(a, b) {
  const ai = Number(a.id);
  const bi = Number(b.id);
  if (Number.isFinite(ai) && Number.isFinite(bi)) return ai - bi;
  const as = String(a.id);
  const bs = String(b.id);
  if (as < bs) return -1;
  if (as > bs) return 1;
  return 0;
}

function finiteId(id) {
  if (id == null || id === '') return null;
  const n = Number(id);
  return Number.isFinite(n) ? n : null;
}

function collectHumans(players) {
  const humans = [];
  for (const q of players.values()) {
    if (!livingHuman(q) || q.id == null) continue;
    if (finiteId(q.id) == null) continue;
    humans.push(q);
  }
  humans.sort(compareId);
  return humans;
}

function playersOf(world) {
  if (!isObjectLike(world)) return null;
  const players = world.players;
  if (!players || typeof players.values !== 'function') return null;
  return players;
}

function rowOf(st, p) {
  const r = legality(p);
  return [finiteId(p.id), st.on.get(p.id) ? 1 : 0, r.ok ? 1 : 0, r.code];
}

export function snapshot(world, p) {
  const players = playersOf(world);
  if (!players) return { p: [] };
  const st = stateOf(world);
  const humans = collectHumans(players);
  const rows = [];
  const count = Math.min(humans.length, ROW_CAP);
  for (let i = 0; i < count; i++) {
    rows.push(rowOf(st, humans[i]));
  }
  return { p: rows };
}

export default { id: 'clause-duel', on: true, init, tick, input, snapshot };
