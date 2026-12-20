// Shared feature (id 'ace-tier'): optional fourth bot tier for elite opponents.
// When on, gym leaders, league leaders and bosses are promoted to tier 'ace' on the next player tick;
// switching off or re-initialising with aceTier unset restores each promoted entity's previous tier.
// Touches only q.tier and its own WeakMap state; no stats, HP, moves, RNG, clocks, DOM or network.

export const ID = 'ace-tier';
export const MAX_ROWS = 8;
export const TXT_MAX = 64;
const ACE = 'ace';
const STATES = new WeakMap();

const TXT = Object.freeze({
  on: () => 'Ace tier on: elite leaders promoted.',
  off: () => 'Ace tier off: prior tiers restored.',
  statusOn: n => `Ace tier on (${n} elite).`,
  statusOff: () => 'Ace tier off (0 elite).',
});

function isObject(v) {
  return v !== null && (typeof v === 'object' || typeof v === 'function');
}

function optsOn(world) {
  return isObject(world) && isObject(world.opts) && world.opts.aceTier === true;
}

function stateOf(world) {
  if (!isObject(world)) return null;
  let st = STATES.get(world);
  if (!st) {
    st = { on: optsOn(world), rows: new Map(), count: 0 };
    STATES.set(world, st);
  }
  return st;
}

function isElite(q) {
  if (!q || typeof q !== 'object') return false;
  if (q.boss) return true;
  const kind = q.npc && q.npc.kind;
  return kind === 'gym' || kind === 'league';
}

function cmpId(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const sa = String(a),
    sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function liveHuman(world, p) {
  if (!isObject(p) || p.id == null) return null;
  const map = world.players;
  if (!isObject(map) || typeof map.get !== 'function') return null;
  const me = map.get(p.id);
  if (!me || typeof me !== 'object') return null;
  if (me.bot || me.wild || me.boss || me.npc) return null;
  if (me.dead) return null;
  if (typeof me.hp === 'number' && !(me.hp > 0)) return null;
  return me;
}

function say(world, me, text) {
  const fx = world.fx;
  if (!fx || typeof fx.push !== 'function') return;
  const s = String(text);
  fx.push({ k: 'txt', id: me.id, s: s.length > TXT_MAX ? s.slice(0, TXT_MAX) : s });
}

function restore(world, st) {
  const map = isObject(world.players) && typeof world.players.get === 'function' ? world.players : null;
  for (const [id, prev] of st.rows) {
    const q = map ? map.get(id) : undefined;
    if (q && typeof q === 'object') q.tier = prev;
  }
  st.rows.clear();
  st.count = 0;
}

export function init(world) {
  if (!isObject(world)) return;
  const st = stateOf(world);
  const want = optsOn(world);
  if (!want) restore(world, st);
  st.on = want;
}

export function playerTick(world) {
  if (!isObject(world)) return;
  const st = stateOf(world);
  if (!st || !st.on) return;
  const map = world.players;
  if (!isObject(map) || typeof map.values !== 'function') return;
  const get = typeof map.get === 'function' ? id => map.get(id) : () => undefined;
  for (const [id, prev] of [...st.rows]) {
    const q = get(id);
    if (!q) {
      st.rows.delete(id);
      continue;
    }
    if (!isElite(q)) {
      q.tier = prev;
      st.rows.delete(id);
    }
  }
  for (const q of map.values()) {
    if (!isElite(q) || q.id == null) continue;
    if (!st.rows.has(q.id)) st.rows.set(q.id, q.tier);
    if (q.tier !== ACE) q.tier = ACE;
  }
  st.count = st.rows.size;
}

export function input(world, p, msg) {
  if (!isObject(world) || !isObject(msg)) return;
  if (msg.f != null && msg.f !== ID) return;
  const op = msg.op;
  if (op !== 'on' && op !== 'off' && op !== 'status') return;
  const me = liveHuman(world, p);
  if (!me) return;
  const st = stateOf(world);
  if (!st) return;
  if (op === 'on') {
    st.on = true;
    say(world, me, TXT.on());
  } else if (op === 'off') {
    restore(world, st);
    st.on = false;
    say(world, me, TXT.off());
  } else {
    say(world, me, st.on ? TXT.statusOn(st.rows.size) : TXT.statusOff());
  }
}

export function snapshot(world) {
  if (!isObject(world)) return undefined;
  const st = STATES.get(world);
  const on = st ? st.on : optsOn(world);
  const rows = st ? st.rows : null;
  if (!on && (!rows || rows.size === 0)) return undefined;
  const t = [];
  if (rows && rows.size > 0) {
    const ids = [...rows.keys()].sort(cmpId).slice(0, MAX_ROWS);
    const map = isObject(world.players) && typeof world.players.get === 'function' ? world.players : null;
    for (const id of ids) {
      const q = map ? map.get(id) : undefined;
      const tier = q && typeof q.tier === 'string' ? q.tier : on ? ACE : rows.get(id);
      t.push([id, tier]);
    }
  }
  return { on: on ? 1 : 0, t };
}

export default { id: ID, on: true, init, playerTick, input, snapshot };
