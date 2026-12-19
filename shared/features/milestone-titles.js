/**
 * Milestone titles: world-earned titles derived from live player and world state.
 * Selection is held in per-world feature state; player records stay read-only.
 */

const MAX_PLAYERS = 8;
const CAMP_CAP = 8;

const TITLES = Object.freeze([
  Object.freeze({ id: 'relic-seeker', n: 'Relic Seeker', renown: 2, need: 5, desc: 'Uncover 5 regional relics.' }),
  Object.freeze({ id: 'pathfinder', n: 'Pathfinder', renown: 2, need: 5, desc: 'Discover 5 hidden exploration sites.' }),
  Object.freeze({ id: 'medalist', n: 'Medalist', renown: 2, need: 5, desc: 'Earn 5 activity medals across the five activity kinds.' }),
  Object.freeze({ id: 'circuit-racer', n: 'Circuit Racer', renown: 1, need: 3, desc: 'Finish 3 Town Circuit races.' }),
  Object.freeze({ id: 'camp-host', n: 'Camp Host', renown: 2, need: 4, desc: 'Have 4 camp decorations (placed or crafted).' }),
  Object.freeze({ id: 'siege-warden', n: 'Siege Warden', renown: 3, need: 1, desc: 'Clear a camp defense.' }),
  Object.freeze({ id: 'bonded', n: 'Bonded', renown: 2, need: 48, desc: 'Raise bond to 48.' }),
  Object.freeze({ id: 'veteran', n: 'Veteran', renown: 3, need: 50, desc: 'Reach level 50 with any party member.' }),
]);

const TITLE_BY_ID = new Map();
for (const row of TITLES) TITLE_BY_ID.set(row.id, row);

const STR = Object.freeze({
  locked: n => 'Title locked: ' + n + '.',
  equipped: n => 'Title equipped: ' + n + '.',
  unequipped: 'Title unequipped.',
  noTitle: 'No title equipped.',
  unknown: 'Unknown title.',
});

const S = new WeakMap();

function isObject(v) {
  return !!v && typeof v === 'object';
}

function idNumber(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function roundCoord(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function titleOf(id) {
  if (typeof id !== 'string') return null;
  return TITLE_BY_ID.get(id) || null;
}

function arrayCount(v) {
  return Array.isArray(v) ? v.length : 0;
}

function countOf(v) {
  return Math.max(0, Math.floor(v | 0));
}

function relicCount(p) {
  if (!isObject(p)) return 0;
  return arrayCount(p.relics);
}

function discCount(p) {
  if (!isObject(p)) return 0;
  return arrayCount(p.disc);
}

function medalBag(p) {
  if (!isObject(p)) return {};
  const act = p.act;
  if (!isObject(act)) return {};
  const medals = act.medals;
  return isObject(medals) ? medals : {};
}

function medals(p) {
  const m = medalBag(p);
  return (
    countOf(m.race) +
    countOf(m.circuit) +
    countOf(m.fish) +
    countOf(m.contest) +
    countOf(m.bracket)
  );
}

function raceCount(p) {
  const m = medalBag(p);
  return countOf(m.race);
}

function campDecorTotal(p) {
  if (!isObject(p) || !p.camp) return 0;
  const placed = arrayCount(p.camp.decor);
  const crafted = arrayCount(p.campCraft);
  return placed + crafted;
}

function campDecorCount(p) {
  if (!isObject(p) || !p.camp) return 0;
  return Math.min(CAMP_CAP, campDecorTotal(p));
}

function levelOf(entry) {
  if (!isObject(entry)) return 0;
  const lvl = Number(entry.lvl);
  return Number.isFinite(lvl) && lvl > 0 ? lvl : 0;
}

function bestLevel(p) {
  if (!isObject(p)) return 0;
  let best = levelOf(p);
  const party = Array.isArray(p.party) ? p.party : [];
  for (const member of party) {
    const lvl = levelOf(member);
    if (lvl > best) best = lvl;
  }
  return best;
}

function bondValue(p) {
  if (!isObject(p)) return 0;
  return Number.isFinite(p.bd) ? Math.max(0, p.bd) : 0;
}

function defenseClears(p) {
  if (!isObject(p)) return 0;
  return Math.max(0, Math.floor(p.campDefends | 0));
}

function progressOf(p, id) {
  if (!isObject(p)) return 0;
  if (id === 'relic-seeker') return relicCount(p);
  if (id === 'pathfinder') return discCount(p);
  if (id === 'medalist') return medals(p);
  if (id === 'circuit-racer') return raceCount(p);
  if (id === 'camp-host') return campDecorCount(p);
  if (id === 'siege-warden') return defenseClears(p);
  if (id === 'bonded') return bondValue(p);
  if (id === 'veteran') return bestLevel(p);
  return 0;
}

function unlocked(p, row) {
  if (!isObject(p) || !row) return false;
  return progressOf(p, row.id) >= row.need;
}

function renown(p) {
  let total = 0;
  for (const row of TITLES) {
    if (unlocked(p, row)) total += row.renown;
  }
  return total;
}

function unlockedCount(p) {
  let count = 0;
  for (const row of TITLES) {
    if (unlocked(p, row)) count += 1;
  }
  return count;
}

function normalizeProgress(row, raw) {
  if (!row) return 0;
  const value = Number.isFinite(raw) ? Math.floor(raw) : 0;
  if (value <= 0) return 0;
  if (value >= row.need) return row.need;
  return value;
}

function progressRow(p) {
  const values = [];
  for (const title of TITLES) {
    const raw = progressOf(p, title.id);
    values.push(normalizeProgress(title, raw));
  }
  return values;
}

function titleState(p, row) {
  if (!row) return null;
  const progress = progressOf(p, row.id);
  return {
    id: row.id,
    n: row.n,
    renown: row.renown,
    need: row.need,
    desc: row.desc,
    progress: Math.max(0, Math.floor(Number.isFinite(progress) ? progress : 0)),
    unlocked: progress >= row.need,
  };
}

function titleStatus(p) {
  const rows = [];
  for (const row of TITLES) {
    const entry = titleState(p, row);
    if (entry) rows.push(entry);
  }
  return rows;
}

function stateOf(world) {
  if (!isObject(world)) return null;
  let st = S.get(world);
  if (!st) {
    st = { picked: new Map() };
    S.set(world, st);
  }
  return st;
}

function init(world) {
  stateOf(world);
}

function isHuman(p) {
  if (!isObject(p)) return false;
  return !p.wild && !p.npc && !p.bot;
}

function canEquip(p) {
  if (!isHuman(p)) return false;
  return !p.dead;
}

function compareIds(a, b) {
  const na = idNumber(a);
  const nb = idNumber(b);
  return na - nb;
}

function humanPlayers(world) {
  const list = [];
  if (!isObject(world) || !world.players) return list;
  const players = world.players;
  if (typeof players.values !== 'function') return list;
  for (const p of players.values()) {
    if (isHuman(p)) list.push(p);
  }
  list.sort((a, b) => compareIds(a.id, b.id));
  return list;
}

function snapshotPool(world) {
  const humans = humanPlayers(world);
  if (!humans.length) return null;
  return humans.slice(0, MAX_PLAYERS);
}

function pushFx(world, fx) {
  if (!isObject(world)) return;
  if (!world.fx || typeof world.fx.push !== 'function') return;
  world.fx.push(fx);
}

function pushTxt(world, me, text) {
  pushFx(world, {
    k: 'txt',
    id: me.id,
    x: roundCoord(me.x),
    y: roundCoord(me.y),
    s: text,
  });
}

function pushFeed(world, x, y, text) {
  pushFx(world, {
    k: 'feed',
    s: text,
    x,
    y,
  });
}

function selectedTitleId(p, picked) {
  if (!picked) return null;
  const id = picked.get(p.id);
  if (typeof id !== 'string') return null;
  const row = titleOf(id);
  if (!row) return null;
  if (!unlocked(p, row)) return null;
  return row.id;
}

function handleTitle(world, me, msg) {
  const row = titleOf(msg.id);
  if (!row) {
    pushTxt(world, me, STR.unknown);
    return;
  }
  if (!canEquip(me)) return;
  if (!unlocked(me, row)) {
    pushTxt(world, me, STR.locked(row.n));
    return;
  }
  const st = stateOf(world);
  if (!st) return;
  st.picked.set(me.id, row.id);
  const x = roundCoord(me.x);
  const y = roundCoord(me.y);
  pushFx(world, {
    k: 'txt',
    id: me.id,
    x,
    y,
    s: STR.equipped(row.n),
  });
  const who = me.name || 'A trainer';
  pushFeed(world, x, y, who + ' equipped the ' + row.n + ' title!');
}

function handleUnequip(world, me) {
  const st = stateOf(world);
  if (!st) return;
  if (!st.picked.has(me.id)) {
    pushTxt(world, me, STR.noTitle);
    return;
  }
  st.picked.delete(me.id);
  pushTxt(world, me, STR.unequipped);
}

function input(world, p, msg) {
  const me = p && world && world.players ? world.players.get(p.id) : null;
  if (!me || me !== p) return;
  if (!isObject(msg)) return;
  if (msg.f !== 'milestone-titles') return;
  const op = msg.op;
  if (op === 'title') {
    handleTitle(world, me, msg);
    return;
  }
  if (op === 'unequip') {
    handleUnequip(world, me);
  }
}

function titleMapFor(pool, picked) {
  const t = {};
  if (!picked) return t;
  for (const p of pool) {
    const id = selectedTitleId(p, picked);
    if (id) t[p.id] = id;
  }
  return t;
}

function compareRank(a, b) {
  if (b.renown !== a.renown) return b.renown - a.renown;
  if (b.count !== a.count) return b.count - a.count;
  return compareIds(a.pid, b.pid);
}

function rankRow(p) {
  return {
    pid: p.id,
    renown: renown(p),
    count: unlockedCount(p),
  };
}

function boardRows(pool) {
  const rows = [];
  for (const p of pool) {
    rows.push(rankRow(p));
  }
  rows.sort(compareRank);
  const out = [];
  const cap = Math.min(rows.length, MAX_PLAYERS);
  for (let i = 0; i < cap; i += 1) {
    const row = rows[i];
    out.push([row.pid, row.renown, row.count]);
  }
  return out;
}

function progressMapFor(pool) {
  const c = {};
  for (const p of pool) {
    c[p.id] = progressRow(p);
  }
  return c;
}

function snapshot(world) {
  const pool = snapshotPool(world);
  if (!pool) return undefined;
  const st = isObject(world) ? S.get(world) : null;
  const picked = st && st.picked ? st.picked : null;
  const t = titleMapFor(pool, picked);
  const b = boardRows(pool);
  const c = progressMapFor(pool);
  return { t, b, c };
}

export { TITLES, titleOf, progressOf, unlocked, renown, unlockedCount, titleState, titleStatus };

export default { id: 'milestone-titles', on: true, init, input, snapshot };
