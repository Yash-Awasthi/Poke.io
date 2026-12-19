// Camp stew: berry pantry, simmer at camp, stew cups.
// Picked berry orbs fill a per-player pantry; standing in your camp you can
// simmer 3 berries into a stew cup. Leaving camp or dying spoils the pot.

export const BERRIES = Object.freeze(['oran-berry', 'sitrus-berry', 'lum-berry']);
export const KEYS = Object.freeze(['oran', 'sitrus', 'lum']);
export const PANTRY_MAX = 5;
export const NEED = 3;
export const COOK_TIME = 8;
export const CAMP_R = 140;
export const CUPS_MAX = 3;
export const BOND_COOK = 2;
export const HUMANS_MAX = 4;

export const TXT = Object.freeze({
  noCamp: 'Pitch a camp first (B on open land).',
  outside: 'Stand inside your camp to cook.',
  simmering: 'The pot is already simmering.',
  needBerries: 'Need 3 berries in the pantry — pick berry orbs to fill it.',
  started: 'Stew simmering: stay in camp for 8 s.',
  abandoned: 'The stew was abandoned.',
  spoiled: 'Stew spoiled — you left camp.',
});

const FULL = 'Stew is ready but your cups are full (3).';

const states = new WeakMap();

function isObj(v) {
  return !!v && typeof v === 'object';
}

function isIntId(id) {
  return typeof id === 'number' && Number.isInteger(id);
}

export function human(p) {
  return !!p && isObj(p) && !p.wild && !p.npc && !p.bot && p.id != null;
}

export function inCamp(world, p) {
  if (!p || !p.camp) return false;
  if (typeof world.inBase === 'function') return !!world.inBase(p, p.camp);
  return Math.hypot(p.x - p.camp.x, p.y - p.camp.y) <= CAMP_R;
}

function ensure(world) {
  if (!isObj(world)) return null;
  let st = states.get(world);
  if (!st) {
    st = { rows: new Map() };
    states.set(world, st);
  }
  return st;
}

function stateOf(world) {
  if (!isObj(world)) return null;
  return states.get(world) || ensure(world);
}

function newRow() {
  return { oran: 0, sitrus: 0, lum: 0, cook: null, cooks: 0 };
}

function rowOf(st, p) {
  if (!st || !p || p.id == null) return newRow();
  let row = st.rows.get(p.id);
  if (!row) {
    row = newRow();
    st.rows.set(p.id, row);
  }
  return row;
}

function peekRow(st, id) {
  if (!st || id == null) return null;
  return st.rows.get(id) || null;
}

export function pantryOf(row) {
  if (!row) return [0, 0, 0];
  return [row.oran, row.sitrus, row.lum];
}

export function mirror(p, row) {
  if (!p || !isObj(p)) return;
  if (!row) row = newRow();
  p.stewPantry = {
    'oran-berry': row.oran,
    'sitrus-berry': row.sitrus,
    'lum-berry': row.lum,
  };
}

function say(world, p, s) {
  if (!world || !Array.isArray(world.fx) || !p) return;
  world.fx.push({ k: 'txt', id: p.id, s });
}

function cupsOf(p) {
  return Number.isFinite(p && p.stewCups) ? Math.floor(p.stewCups) : 0;
}

function clampCups(v) {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(CUPS_MAX, Math.floor(v)));
}

export function init(world) {
  ensure(world);
}

export function onEvent(world, ev) {
  if (!isObj(world) || !isObj(ev)) return;
  if (ev.k !== 'pick') return;
  if (!isIntId(ev.id)) return;
  const idx = BERRIES.indexOf(ev.it);
  if (idx < 0) return;
  let p = null;
  try {
    p = world.players && typeof world.players.get === 'function' ? world.players.get(ev.id) : null;
  } catch {
    p = null;
  }
  if (!human(p) || p.dead) return;
  const st = stateOf(world);
  if (!st) return;
  const row = rowOf(st, p);
  const key = KEYS[idx];
  if (row[key] < PANTRY_MAX) row[key]++;
  mirror(p, row);
}

function takeBerries(row, want) {
  let left = want;
  for (let i = 0; i < KEYS.length && left > 0; i++) {
    const key = KEYS[i];
    const have = row[key] > 0 ? row[key] : 0;
    const take = Math.min(have, left);
    if (take > 0) {
      row[key] = have - take;
      left -= take;
    }
  }
  return want - left;
}

export function pantryTotal(row) {
  if (!row) return 0;
  return (row.oran || 0) + (row.sitrus || 0) + (row.lum || 0);
}

export function cookLeft(row) {
  if (!row || !row.cook) return 0;
  return Math.max(0, Math.ceil(row.cook.need - row.cook.t));
}

export function canCook(world, p) {
  if (!isObj(world) || !human(p)) return false;
  if (world.over || world.mode === 'br') return false;
  if (!p.camp || !inCamp(world, p)) return false;
  const st = stateOf(world);
  if (!st) return false;
  const row = peekRow(st, p.id);
  if (row && row.cook) return false;
  return !row || pantryTotal(row) >= NEED;
}

export function input(world, p, msg) {
  if (!isObj(world) || !isObj(msg)) return;
  if (msg.op !== 'cook') return;
  if (!human(p)) return;
  if (world.over || world.mode === 'br') return;
  if (!p.camp) {
    say(world, p, TXT.noCamp);
    return;
  }
  if (!inCamp(world, p)) {
    say(world, p, TXT.outside);
    return;
  }
  const st = stateOf(world);
  if (!st) return;
  const row = rowOf(st, p);
  if (row.cook) {
    say(world, p, TXT.simmering);
    return;
  }
  if (pantryTotal(row) < NEED) {
    say(world, p, TXT.needBerries);
    return;
  }
  takeBerries(row, NEED);
  row.cook = { t: 0, need: COOK_TIME };
  row.cooks++;
  mirror(p, row);
  say(world, p, TXT.started);
}

export function playerTick(world, p, dt) {
  if (!isObj(world) || !human(p)) return;
  const st = stateOf(world);
  if (!st) return;
  const row = peekRow(st, p.id);
  if (!row || !row.cook) return;
  if (p.dead || world.over || world.mode === 'br') {
    row.cook = null;
    say(world, p, TXT.abandoned);
    return;
  }
  if (!inCamp(world, p)) {
    row.cook = null;
    say(world, p, TXT.spoiled);
    return;
  }
  if (!Number.isFinite(dt) || dt <= 0) return;
  row.cook.t += dt;
  if (row.cook.t < row.cook.need) return;
  row.cook = null;
  const cups = cupsOf(p);
  if (cups >= CUPS_MAX) {
    say(world, p, FULL);
    mirror(p, row);
    return;
  }
  p.stewCups = cups + 1;
  if (typeof world.gainBond === 'function') world.gainBond(p, BOND_COOK);
  say(world, p, `Stew is ready! ${cups + 1}/${CUPS_MAX} cup(s) stored.`);
  mirror(p, row);
}

function livingHumans(world) {
  const list = [];
  const players = world && world.players;
  if (!players || typeof players.values !== 'function') return list;
  for (const q of players.values()) {
    if (!human(q) || q.dead) continue;
    list.push(q);
  }
  list.sort((a, b) => a.id - b.id);
  return list;
}

export function snapshot(world) {
  if (!isObj(world)) return undefined;
  const st = stateOf(world);
  if (!st) return undefined;
  const humans = livingHumans(world);
  if (!humans.length) return undefined;
  const out = [];
  for (let i = 0; i < humans.length && out.length < HUMANS_MAX; i++) {
    const q = humans[i];
    const row = peekRow(st, q.id) || { oran: 0, sitrus: 0, lum: 0, cook: null };
    const cook = row.cook;
    const left = cook ? cookLeft(row) : 0;
    out.push([
      q.id,
      row.oran || 0,
      row.sitrus || 0,
      row.lum || 0,
      clampCups(q.stewCups),
      left,
    ]);
  }
  if (!out.length) return undefined;
  return { p: out };
}

export default { id: 'camp-stew', on: true, init, playerTick, input, onEvent, snapshot };
