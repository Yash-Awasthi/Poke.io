// Active-partner field traits: walking with a matching lead ability or held
// item can summon typed ambushers or drop treats on a deterministic cadence.

const MAX_ROWS = 4;
const MAX_TRAIT_ID = 24;
const MAX_COUNT = 999;
const AHEAD = 90;
const STATES = new WeakMap();

function leadRow(id, label, types, treatMul) {
  const row = { id, label };
  if (Array.isArray(types)) row.types = Object.freeze(types.slice());
  if (treatMul !== undefined) row.treatMul = treatMul;
  return Object.freeze(row);
}

export const LEAD_TRAITS = Object.freeze({
  static: leadRow('electric', 'Static', ['electric']),
  'lightning-rod': leadRow('electric', 'Lightning Rod', ['electric']),
  'motor-drive': leadRow('electric', 'Motor Drive', ['electric']),
  'flame-body': leadRow('fire', 'Flame Body', ['fire']),
  'poison-point': leadRow('poison', 'Poison Point', ['poison']),
  swarm: leadRow('bug', 'Swarm', ['bug']),
  'lucky-egg': leadRow('treat', 'Lucky Egg', undefined, 1.5),
});

export function traitOf(p) {
  if (!p || typeof p !== 'object') return null;
  const ab = p.ab;
  if (typeof ab === 'string' && Object.hasOwn(LEAD_TRAITS, ab)) return LEAD_TRAITS[ab];
  const item = p.item;
  if (typeof item === 'string' && Object.hasOwn(LEAD_TRAITS, item)) return LEAD_TRAITS[item];
  return null;
}

export function observe(_world, p) {
  return traitOf(p);
}

export function init(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return;
  STATES.set(world, { rows: new Map() });
}

function stateFor(world) {
  let st = STATES.get(world);
  if (!st) {
    st = { rows: new Map() };
    STATES.set(world, st);
  }
  return st;
}

function isHuman(p) {
  return !!p && typeof p === 'object' && p.id !== undefined && p.id !== null && !p.dead && !p.wild && !p.npc && !p.bot;
}

function blockedTile(world, p) {
  if (typeof world.tile !== 'function') return true;
  const t = world.tile(p.x, p.y);
  if (typeof t === 'string') {
    const s = t.toLowerCase();
    return s === 'water' || s === 'solid' || s === 'wall' || s === 'blocked' || s === 'void' || s === 'zone';
  }
  if (t && typeof t === 'object') {
    return t.walkable === false || !!t.solid || !!t.water || !!t.blocked || !!t.zone;
  }
  return false;
}

function cadenceFor(p) {
  const raw = Number(p.lvl);
  const lvl = Number.isFinite(raw) ? raw : 0;
  return Math.max(4, 9 - lvl / 20);
}

function nowOf(world) {
  const raw = Number(world.time);
  return Number.isFinite(raw) ? raw : 0;
}

export function playerTick(world, p, _dt) {
  if (!world || typeof world !== 'object' || !isHuman(p)) return;
  const st = STATES.get(world);
  const key = String(p.id);
  const prev = st && st.rows.get(key);
  const cur = traitOf(p);
  if (prev && prev.trait !== cur) prev.trait = cur;
  if (p.duel) return;
  if (blockedTile(world, p)) return;
  if (typeof world.inZone === 'function' && world.inZone(p.x, p.y, 0)) return;
  const vx = Number(p.vx) || 0;
  const vy = Number(p.vy) || 0;
  if (Math.hypot(vx, vy) <= 80) return;
  if (!cur) return;
  const now = nowOf(world);
  const cadence = cadenceFor(p);
  const state = st || stateFor(world);
  if (!prev) {
    state.rows.set(key, { trait: cur, count: 0, nextT: now + cadence });
    return;
  }
  prev.trait = cur;
  if (now < prev.nextT) return;
  const x = p.x + AHEAD;
  const y = p.y;
  if (Array.isArray(cur.types) && cur.types.length) {
    if (typeof world.ambush !== 'function') return;
    world.ambush(p, cur.types, 'approaches', x, y);
  } else if (cur.treatMul) {
    if (typeof world.dropTreat !== 'function') return;
    world.dropTreat(p, x, y);
  } else {
    return;
  }
  prev.count = Math.min(MAX_COUNT, prev.count + 1);
  prev.nextT = now + cadence;
}

export function snapshot(world, p = null) {
  if (!world || typeof world !== 'object') return undefined;
  const st = STATES.get(world);
  if (!st || st.rows.size === 0) return undefined;
  const rows = [];
  for (const [key, row] of st.rows) {
    let trait = row.trait;
    if (p && typeof p === 'object' && p.id !== undefined && p.id !== null && String(p.id) === key) {
      if (!isHuman(p)) continue;
      trait = traitOf(p);
      if (!trait) continue;
    }
    if (!trait || trait.id === undefined || trait.id === null) continue;
    const num = Number(key);
    rows.push({ key, num: Number.isFinite(num) ? num : Infinity, trait, count: row.count });
  }
  if (rows.length === 0) return undefined;
  rows.sort((a, b) => {
    if (a.num !== b.num) return a.num < b.num ? -1 : 1;
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });
  const out = {};
  for (const row of rows.slice(0, MAX_ROWS)) {
    const raw = Math.trunc(Number(row.count));
    const count = Math.max(0, Math.min(MAX_COUNT, Number.isFinite(raw) ? raw : 0));
    out[String(row.key)] = [String(row.trait.id).slice(0, MAX_TRAIT_ID), count];
  }
  return { p: out };
}

export default { id: 'active-field-traits', on: true, init, playerTick, snapshot };
