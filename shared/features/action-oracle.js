// Action oracle: one pure legal-action enumerator and message gate shared by server room and client hints.
// Reads world/player state only; no RNG, clocks, DOM or mutation. Every message returned by legalActions()
// is accepted by validateAction() at the same world state, and transport q/n/e check rides alongside.
import { BASE_CRAFTS, BASE_DECOR } from '../bases.js';
import { achievementPublicTitle } from '../achievements.js';

export const ORACLE_LIMITS = Object.freeze({
  ixMin: -1,
  ixMax: 1,
  iyMin: -1,
  iyMax: 1,
  aimMin: -7,
  aimMax: 7,
  adMin: 0,
  adMax: 2000,
  adDefault: 250,
  useMin: -1,
  useMax: 3,
  upSlots: 6,
  learnSlots: 4,
  windowBack: 120,
  windowAhead: 2,
  spMax: 40,
  featureIdMax: 40,
  eggIdMax: 24,
});

export const actionKinds = Object.freeze([
  'in',
  'learn',
  'up',
  'swap',
  'fly',
  'reward',
  'challenge',
  'race',
  'fish',
  'contest',
  'bracket',
  'base',
  'coop',
  'raid',
  'invite',
  'social',
  'egg',
  'hosted',
  'story',
  'respawn',
  'title',
  'chat',
  'f',
]);

const KNOWN_KINDS = new Set(actionKinds);
const REWARD_KINDS = Object.freeze(['balls', 'candy', 'item', 'exp', 'egg']);
const REWARD_SET = new Set(REWARD_KINDS);
const BASE_OPS = new Set(['pitch', 'huddle', 'store', 'take', 'play', 'visit', 'travel', 'defend']);
const TRANSPORT = Object.freeze(['q', 'n', 'e']);

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function isPlayer(world, player) {
  if (!player || typeof player !== 'object' || Array.isArray(player) || player.spectate === true) return false;
  if (typeof player.id !== 'number') return false;
  const players = world && world.players;
  if (players && typeof players.has === 'function' && !players.has(player.id)) return false;
  return true;
}

function validSp(sp) {
  return typeof sp === 'string' && sp.length > 0 && sp.length <= ORACLE_LIMITS.spMax;
}

function transportTypeError(msg) {
  for (const k of TRANSPORT) {
    if (msg[k] !== undefined && (!Number.isInteger(msg[k]) || msg[k] < 0)) return { ok: false, c: 'bad-input', rule: k };
  }
  return null;
}

function transportError(msg, ctx) {
  const typeErr = transportTypeError(msg);
  if (typeErr) return typeErr;
  const c = ctx && typeof ctx === 'object' ? ctx : {};
  if (msg.n !== undefined && Number.isInteger(c.tick) && (msg.n < c.tick - ORACLE_LIMITS.windowBack || msg.n > c.tick + ORACLE_LIMITS.windowAhead)) {
    return { ok: false, c: 'tick-window' };
  }
  if (msg.q !== undefined && Number.isInteger(c.lastQ) && msg.q <= c.lastQ) return { ok: false, c: 'duplicate-q' };
  if (msg.e !== undefined && Number.isInteger(c.epoch) && msg.e !== c.epoch) return { ok: false, c: 'stale-epoch' };
  return null;
}

/**
 * Normalize an input message or return `{ ok:false, c }`. Finite ix/iy/aim are required; ix/iy/aim/ad clamp;
 * use must be an integer in -1..3 when present; dodge/throw become strict booleans. Valid q/n/e pass through
 * so WorldCoreInput can double-check stale epoch and duplicate sequence.
 */
export function sanitizeInput(msg, ctx = {}) {
  void ctx;
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return { ok: false, c: 'bad-input', rule: 'message' };
  const typeErr = transportTypeError(msg);
  if (typeErr) return typeErr;
  if (!Number.isFinite(msg.ix) || !Number.isFinite(msg.iy) || !Number.isFinite(msg.aim)) return { ok: false, c: 'bad-input', rule: 'move' };
  let use = -1;
  if (msg.use !== undefined) {
    if (!Number.isInteger(msg.use) || msg.use < ORACLE_LIMITS.useMin || msg.use > ORACLE_LIMITS.useMax) return { ok: false, c: 'bad-input', rule: 'use' };
    use = msg.use;
  }
  const out = {
    ix: clamp(msg.ix, ORACLE_LIMITS.ixMin, ORACLE_LIMITS.ixMax),
    iy: clamp(msg.iy, ORACLE_LIMITS.iyMin, ORACLE_LIMITS.iyMax),
    aim: clamp(msg.aim, ORACLE_LIMITS.aimMin, ORACLE_LIMITS.aimMax),
    ad: Number.isFinite(msg.ad) ? clamp(msg.ad, ORACLE_LIMITS.adMin, ORACLE_LIMITS.adMax) : ORACLE_LIMITS.adDefault,
    use,
    dodge: msg.dodge === true,
    throw: msg.throw === true || msg.catch === true,
  };
  for (const k of TRANSPORT) if (msg[k] !== undefined) out[k] = msg[k];
  return out;
}

function withTransport(action, msg) {
  for (const k of TRANSPORT) if (msg[k] !== undefined) action[k] = msg[k];
  return action;
}

function normalizeAction(world, player, kind, msg) {
  const illegal = rule => ({ ok: false, c: 'illegal', rule });
  const done = action => ({ ok: true, action: withTransport(action, msg) });
  const party = Array.isArray(player.party) ? player.party : [];
  const towns = Array.isArray(world && world.towns) ? world.towns : [];
  switch (kind) {
    case 'learn':
      return Number.isInteger(msg.slot) && msg.slot >= 0 && msg.slot < ORACLE_LIMITS.learnSlots ? done({ t: 'learn', slot: msg.slot }) : illegal('schema:learn');
    case 'up':
      return Number.isInteger(msg.i) && msg.i >= 0 && msg.i < ORACLE_LIMITS.upSlots ? done({ t: 'up', i: msg.i }) : illegal('schema:up');
    case 'swap':
      return Number.isInteger(msg.i) && msg.i >= 0 && msg.i < party.length ? done({ t: 'swap', i: msg.i }) : illegal('schema:swap');
    case 'fly':
      return Number.isInteger(msg.town) && msg.town >= 0 && msg.town < towns.length ? done({ t: 'fly', town: msg.town }) : illegal('schema:fly');
    case 'reward':
      return REWARD_SET.has(msg.kind) ? done({ t: 'reward', kind: msg.kind }) : illegal('schema:reward');
    case 'challenge':
      return Number.isInteger(msg.id) && msg.id > 0 && Number.isInteger(msg.badges) && msg.badges >= 0 && msg.badges <= 8
        ? done({ t: 'challenge', id: msg.id, badges: msg.badges })
        : illegal('schema:challenge');
    case 'race':
      return msg.op === 'start' || msg.op === 'circuit' ? done({ t: 'race', op: msg.op }) : illegal('schema:race');
    case 'fish':
      return msg.op === 'start' || msg.op === 'reel' ? done({ t: 'fish', op: msg.op }) : illegal('schema:fish');
    case 'contest':
      return msg.op === 'start' ? done({ t: 'contest', op: 'start' }) : illegal('schema:contest');
    case 'bracket':
      return msg.op === 'start' ? done({ t: 'bracket', op: 'start' }) : illegal('schema:bracket');
    case 'base': {
      const op = msg.op;
      if (BASE_OPS.has(op)) return done({ t: 'base', op });
      if (op === 'decor' || op === 'craft' || op === 'deposit' || op === 'withdraw') {
        const max = op === 'decor' ? BASE_DECOR.length : op === 'craft' ? BASE_CRAFTS.length : op === 'deposit' ? 2 : 30;
        if (Number.isInteger(msg.k) && msg.k >= 0 && msg.k < max) return done({ t: 'base', op, k: msg.k });
      }
      return illegal('schema:base');
    }
    case 'coop':
      return msg.op === 'start' ? done({ t: 'coop', op: 'start' }) : illegal('schema:coop');
    case 'raid':
      return msg.op === 'start' ? done({ t: 'raid', op: 'start' }) : illegal('schema:raid');
    case 'invite':
      return msg.op === 'expedition' ? done({ t: 'invite', op: 'expedition' }) : illegal('schema:invite');
    case 'social':
      if (msg.op === 'team') return done({ t: 'social', op: 'team' });
      if ((msg.op === 'trade' || msg.op === 'duel' || msg.op === 'egg') && Number.isInteger(msg.id) && msg.id > 0) return done({ t: 'social', op: msg.op, id: msg.id });
      return illegal('schema:social');
    case 'egg':
      return msg.op === 'boost' && typeof msg.id === 'string' && msg.id.length > 0 && msg.id.length <= ORACLE_LIMITS.eggIdMax ? done({ t: 'egg', op: 'boost', id: msg.id }) : illegal('schema:egg');
    case 'hosted':
      return msg.op === 'tournament' || msg.op === 'survey' ? done({ t: 'hosted', op: msg.op }) : illegal('schema:hosted');
    case 'story':
      return (msg.op === 'hint' || msg.op === 'trade') && Number.isInteger(msg.id) && msg.id > 0 ? done({ t: 'story', op: msg.op, id: msg.id }) : illegal('schema:story');
    case 'respawn':
      return validSp(msg.sp) ? done({ t: 'respawn', sp: msg.sp, ...(msg.opts !== undefined ? { opts: msg.opts } : {}) }) : illegal('schema:respawn');
    case 'title':
      return typeof msg.id === 'string' && (msg.id === '' || achievementPublicTitle(msg.id) !== '') ? done({ t: 'title', id: msg.id }) : illegal('schema:title');
    case 'chat':
      return typeof msg.s === 'string' ? done({ t: 'chat', s: msg.s }) : illegal('schema:chat');
    case 'f':
      return typeof msg.f === 'string' && msg.f.length > 0 && msg.f.length <= ORACLE_LIMITS.featureIdMax ? done({ ...msg }) : illegal('schema:f');
    default:
      return { ok: false, c: 'unknown-action' };
  }
}

/**
 * Validate one incoming wire message without mutating world or player.
 * Returns `{ ok:true, kind, action }` with the normalized message, or `{ ok:false, c, rule? }`.
 * Codes: bad-input, stale-epoch, duplicate-q, tick-window, illegal, unknown-action, foreign.
 */
export function validateAction(world, player, msg, ctx = {}) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.t !== 'string') return { ok: false, c: 'bad-input', rule: 'message' };
  const kind = msg.t;
  if (!KNOWN_KINDS.has(kind)) return { ok: false, c: 'unknown-action' };
  if (!isPlayer(world, player)) return { ok: false, c: 'foreign' };
  if (kind === 'in') {
    const norm = sanitizeInput(msg);
    if (norm.ok === false) return norm;
    const tr = transportError(msg, ctx);
    if (tr) return tr;
    if (player.dead) return { ok: false, c: 'illegal', rule: 'dead' };
    return { ok: true, kind: 'in', action: norm };
  }
  const tr = transportError(msg, ctx);
  if (tr) return tr;
  const built = normalizeAction(world, player, kind, msg);
  if (!built.ok) return built;
  return { ok: true, kind, action: built.action };
}

/**
 * Enumerate every ready-to-send wire message currently legal for this player, without transport q/n/e.
 * A dead player gets only respawn (when the starter species is available); a missing/spectator player gets none.
 * Hidden state (cooldowns, held items, traps) is never read, so hints leak nothing beyond the player's own basics.
 */
export function legalActions(world, player, opts = {}) {
  void opts;
  if (!isPlayer(world, player)) return [];
  if (player.dead) return validSp(player.sp) ? [{ t: 'respawn', sp: player.sp }] : [];
  const out = [];
  for (let ix = ORACLE_LIMITS.ixMin; ix <= ORACLE_LIMITS.ixMax; ix++) {
    for (let iy = ORACLE_LIMITS.iyMin; iy <= ORACLE_LIMITS.iyMax; iy++) {
      for (let use = ORACLE_LIMITS.useMin; use <= ORACLE_LIMITS.useMax; use++) {
        for (const dodge of [false, true]) {
          for (const thr of [false, true]) out.push({ t: 'in', ix, iy, aim: 0, ad: ORACLE_LIMITS.adDefault, use, dodge, throw: thr });
        }
      }
    }
  }
  for (let i = 0; i < ORACLE_LIMITS.upSlots; i++) out.push({ t: 'up', i });
  for (let slot = 0; slot < ORACLE_LIMITS.learnSlots; slot++) out.push({ t: 'learn', slot });
  const party = Array.isArray(player.party) ? player.party : [];
  for (let i = 0; i < party.length; i++) out.push({ t: 'swap', i });
  for (const kind of REWARD_KINDS) out.push({ t: 'reward', kind });
  const towns = Array.isArray(world && world.towns) ? world.towns : [];
  for (let town = 0; town < towns.length; town++) out.push({ t: 'fly', town });
  if (validSp(player.sp)) out.push({ t: 'respawn', sp: player.sp });
  return out;
}

export default { id: 'action-oracle', on: true };
