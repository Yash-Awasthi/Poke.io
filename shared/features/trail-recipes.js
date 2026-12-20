// Trail recipes: cook camp recipes from pantry berries with reusable camp tools.
// Delegates the actual pantry spend and simmer timer to camp-stew, then grants
// a deterministic weighted outcome with no world RNG draws.
import { inCamp, input as campCook, snapshot as campSnapshot } from './camp-stew.js';
import { baseCraft, campHasCraft } from '../bases.js';

export const TOOLS = Object.freeze(['herb-garden', 'training-post', 'hearth-stone', 'watch-bell']);
export const PERIOD_SPAN = 600;
export const OUTCOMES = Object.freeze(['bond', 'exp', 'store']);
export const OUTCOME_ITEMS = Object.freeze(['oran-berry', 'sitrus-berry', 'lum-berry', 'leftovers', 'choice-band', 'lucky-egg']);

const RAW_RECIPES = [
  {
    id: 'berry-mash',
    n: 'Berry Mash',
    need: { oran: 2, sitrus: 1, lum: 0 },
    tool: null,
    out: [
      { w: 8, k: 'bond', n: 1 },
      { w: 6, k: 'exp', n: 1 },
      { w: 2, k: 'store', n: 1, item: 'oran-berry' },
    ],
  },
  {
    id: 'herb-skillet',
    n: 'Herb Skillet',
    need: { oran: 1, sitrus: 1, lum: 1 },
    tool: 'herb-garden',
    out: [
      { w: 6, k: 'bond', n: 2 },
      { w: 4, k: 'exp', n: 1 },
      { w: 1, k: 'store', n: 1, item: 'leftovers' },
    ],
  },
  {
    id: 'training-broth',
    n: 'Training Broth',
    need: { oran: 1, sitrus: 2, lum: 0 },
    tool: 'training-post',
    out: [
      { w: 7, k: 'exp', n: 2 },
      { w: 5, k: 'bond', n: 1 },
      { w: 1, k: 'store', n: 1, item: 'choice-band' },
    ],
  },
  {
    id: 'hearth-tea',
    n: 'Hearth Tea',
    need: { oran: 0, sitrus: 1, lum: 2 },
    tool: 'hearth-stone',
    out: [
      { w: 5, k: 'bond', n: 2 },
      { w: 5, k: 'exp', n: 2 },
      { w: 2, k: 'store', n: 1, item: 'sitrus-berry' },
      { w: 1, k: 'store', n: 1, item: 'lucky-egg' },
    ],
  },
];

function freezeRecipe(r) {
  return Object.freeze({
    ...r,
    need: Object.freeze({ ...r.need }),
    out: Object.freeze(r.out.map(o => Object.freeze({ ...o }))),
  });
}

export const RECIPES = Object.freeze(RAW_RECIPES.map(freezeRecipe));

const S = new WeakMap();

function isObj(v) {
  return !!v && typeof v === 'object';
}

function isHuman(p) {
  return isObj(p) && !p.bot && !p.wild && !p.npc && !p.boss;
}

function isAlive(p) {
  return isHuman(p) && !p.dead;
}

function stateOf(world) {
  if (!isObj(world)) return null;
  let st = S.get(world);
  if (!st) {
    st = { last: new Map() };
    S.set(world, st);
  }
  return st;
}

export function hash32(...parts) {
  const s = parts.map(x => String(x)).join('\u001f');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

export function weightedOutcome(seed, pid, rid, period) {
  const recipe = RECIPES.find(r => r.id === rid);
  if (!recipe) return null;
  let total = 0;
  for (const row of recipe.out) total += row.w;
  if (total <= 0) return null;
  let roll = hash32(seed, pid, rid, period) % total;
  for (const row of recipe.out) {
    if (roll < row.w) return { k: row.k, n: row.n, item: row.item };
    roll -= row.w;
  }
  return null;
}

export function init(world) {
  if (!isObj(world)) return;
  S.set(world, { last: new Map() });
}

export function playerTick(world) {
  if (!isObj(world)) return;
  const st = S.get(world);
  if (!st) return;
  const players = world.players;
  if (!players || typeof players.has !== 'function') return;
  for (const id of Array.from(st.last.keys())) {
    if (!players.has(id)) st.last.delete(id);
  }
  while (st.last.size > 8) {
    const it = st.last.keys().next();
    if (it.done) break;
    st.last.delete(it.value);
  }
}

function say(world, me, s) {
  if (Array.isArray(world.fx)) world.fx.push({ k: 'txt', id: me.id, s });
}

function fail(world, me, s) {
  say(world, me, s);
}

function periodOf(world) {
  if (Number.isInteger(world?.day)) return world.day;
  return Math.floor((Number(world?.time) || 0) / PERIOD_SPAN);
}

function campRow(world, id) {
  let snap;
  try {
    snap = campSnapshot(world);
  } catch {
    return null;
  }
  if (!Array.isArray(snap)) return null;
  for (const row of snap) {
    if (Array.isArray(row) && row[0] === id) return row;
  }
  return null;
}

function hasTool(me, tool) {
  if (typeof tool !== 'string' || !TOOLS.includes(tool)) return false;
  const store = Array.isArray(me.campStore) ? me.campStore : [];
  if (store.includes(tool)) return true;
  if (typeof campHasCraft !== 'function') return false;
  try {
    if (typeof baseCraft === 'function' && !baseCraft(tool)) return false;
    return !!campHasCraft(me.campCraft, tool);
  } catch {
    return false;
  }
}

function venueOk(world, me) {
  if (!me.camp || !isAlive(me)) return false;
  try {
    return !!inCamp(world, me);
  } catch {
    return false;
  }
}

function rowNums(row) {
  if (!Array.isArray(row)) return null;
  return {
    oran: Number(row[1]) || 0,
    sitrus: Number(row[2]) || 0,
    lum: Number(row[3]) || 0,
    left: Number(row[5]) || 0,
  };
}

function hasNeed(row, need) {
  return row.oran >= need.oran && row.sitrus >= need.sitrus && row.lum >= need.lum;
}

function canRecipe(world, q, recipe, row) {
  if (!isAlive(q) || !row || !venueOk(world, q)) return 0;
  if (row.left > 0 || !hasNeed(row, recipe.need)) return 0;
  if (row.oran + row.sitrus + row.lum < 3) return 0;
  if (recipe.tool && !hasTool(q, recipe.tool)) return 0;
  return 1;
}

function itemKnown(world, item) {
  if (typeof item !== 'string' || !item) return false;
  if (OUTCOME_ITEMS.includes(item)) return true;
  const items = world?.d?.items;
  if (!items || typeof items !== 'object') return false;
  if (Array.isArray(items)) return items.includes(item);
  return Object.prototype.hasOwnProperty.call(items, item);
}

export function input(world, p, msg) {
  try {
    if (!isObj(world) || !isObj(msg)) return;
    const players = world.players;
    const me = players && typeof players.get === 'function' ? players.get(p?.id) : undefined;
    if (!me || me !== p) return;
    if (msg.op !== 'cook' || typeof msg.id !== 'string') return;
    if (!isHuman(me) || me.dead) {
      fail(world, me, 'You cannot cook trail recipes now.');
      return;
    }
    if (!me.camp || !venueOk(world, me)) {
      fail(world, me, 'Stand inside your own camp to cook.');
      return;
    }
    const recipe = RECIPES.find(r => r.id === msg.id);
    if (!recipe) {
      fail(world, me, 'Unknown trail recipe.');
      return;
    }
    const row = rowNums(campRow(world, me.id));
    if (!row) {
      fail(world, me, 'The camp pantry is empty.');
      return;
    }
    if (row.left > 0) {
      fail(world, me, 'The camp pot is already simmering.');
      return;
    }
    if (row.oran + row.sitrus + row.lum < 3) {
      fail(world, me, 'Need 3 berries in the camp pantry.');
      return;
    }
    if (!hasNeed(row, recipe.need)) {
      fail(world, me, 'The camp pantry lacks berries for that recipe.');
      return;
    }
    if (recipe.tool && !hasTool(me, recipe.tool)) {
      fail(world, me, `Needs a ${recipe.tool} in the camp chest.`);
      return;
    }
    const cooked = /** @type {any} */ (campCook(world, me, { f: 'camp-stew', op: 'cook' }));
    if (cooked === false) {
      fail(world, me, 'The camp pot is not ready.');
      return;
    }
    const period = periodOf(world);
    const seed = world.seed ?? 0;
    const out = weightedOutcome(seed, me.id, recipe.id, period) || { k: 'bond', n: 1, item: undefined };
    const n = out.n;
    if (out.k === 'bond') {
      if (typeof world.gainBond === 'function') world.gainBond(me, n);
    } else if (out.k === 'exp') {
      if (isAlive(me) && typeof world.gain === 'function' && typeof world.lvlChunk === 'function') {
        world.gain(me, world.lvlChunk(me) * n * 0.5);
      }
    } else if (out.k === 'store' && itemKnown(world, out.item)) {
      if (!Array.isArray(me.campStore)) me.campStore = [];
      if (me.campStore.length < 12) me.campStore.push(out.item);
    }
    const st = stateOf(world);
    const day = Number.isInteger(world.day) ? world.day : period;
    st.last.set(me.id, { rid: recipe.id, out: out.k, n, item: out.item || null, day });
    const detail = out.k === 'store' && out.item ? `${out.item} -> camp chest` : `${out.k} +${n}`;
    say(world, me, `Trail recipe: ${recipe.n} (${detail}).`);
  } catch {
    // Malformed worlds/messages are ignored.
  }
}

export function snapshot(world) {
  if (!isObj(world)) return undefined;
  const players = world.players;
  if (!players || typeof players.values !== 'function') return undefined;
  const st = S.get(world);
  const lastMap = st ? st.last : null;
  let campRows = [];
  try {
    const cs = campSnapshot(world);
    if (Array.isArray(cs)) campRows = cs;
  } catch {
    campRows = [];
  }
  const findRow = id => {
    for (const row of campRows) {
      if (Array.isArray(row) && row[0] === id) return rowNums(row);
    }
    return null;
  };
  const list = [];
  for (const q of players.values()) {
    if (!isAlive(q)) continue;
    const hasLast = !!(lastMap && lastMap.has(q.id));
    let here = false;
    try {
      here = !!inCamp(world, q);
    } catch {
      here = false;
    }
    if (!here && !hasLast) continue;
    list.push(q);
  }
  list.sort((a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0));
  const out = {};
  for (let i = 0; i < list.length && i < 4; i++) {
    const q = list[i];
    const row = findRow(q.id);
    const rows = /** @type {any} */ (RECIPES.map(r => [r.id, canRecipe(world, q, r, row)]));
    const last = lastMap ? lastMap.get(q.id) : null;
    if (last) rows.l = [last.rid, last.out, last.n, last.day];
    out[String(q.id)] = rows;
  }
  return Object.keys(out).length ? out : undefined;
}

export default { id: 'trail-recipes', on: true, init, playerTick, input, snapshot };
