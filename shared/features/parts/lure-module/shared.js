export const KINDS = Object.freeze([
  Object.freeze({ id: 'normal', n: 'Incense', types: null }),
  Object.freeze({ id: 'mossy', n: 'Mossy Lure', types: Object.freeze(['grass', 'bug']) }),
  Object.freeze({ id: 'magnetic', n: 'Magnetic Lure', types: Object.freeze(['electric', 'steel']) }),
  Object.freeze({ id: 'frost', n: 'Frost Lure', types: Object.freeze(['ice', 'water']) }),
]);

export const MAX_CHARGES = 3;
export const CHARGE_DIST = 600;
export const LURE_TIME = 90;
export const SPAWN_EVERY = 8;
export const COOL = 30;
export const SPAWN_MIN = 90;
export const SPAWN_MAX = 140;
export const MAX_SPAWNS = 11;
export const JUMP_IGNORE = 300;
export const WILD_HEADROOM = 12;
export const SNAP_CAP = 16;

export const TXT = Object.freeze({
  notNow: 'Not now.',
  already: 'A lure is already burning.',
  noCharge: 'No lure charges. Walk 600 px to earn one.',
  fizzled: 'The lure fizzled out.',
  burned: 'The lure burned out.',
  lit: k => 'Lit ' + KINDS[k].n + '! Wilds will approach for 90s.',
  cool: s => 'Lure cooldown: ' + s + 's.',
  charged: (c, m) => 'Lure charge earned! (' + c + '/' + m + ')',
  drew: (n, w) => 'Your ' + n + ' drew a wild ' + w + '!',
});

export const S = new WeakMap();

function isObj(v) {
  return !!v && (typeof v === 'object' || typeof v === 'function');
}

export function state(world) {
  if (!isObj(world)) return null;
  let s = S.get(world);
  if (!s) {
    s = { rows: new Map() };
    S.set(world, s);
  }
  return s;
}

function newRow(x, y) {
  return {
    charges: 1,
    dist: 0,
    lx: Number.isFinite(x) ? x : 0,
    ly: Number.isFinite(y) ? y : 0,
    hasPos: Number.isFinite(x) && Number.isFinite(y),
    cd: 0,
    seq: 0,
    spawned: 0,
    lure: null,
  };
}

export function getRow(ws, p) {
  if (!ws || !ws.rows) return null;
  let row = ws.rows.get(p.id);
  if (!row) {
    row = newRow(p.x, p.y);
    ws.rows.set(p.id, row);
  }
  return row;
}

export function say(world, p, s) {
  if (!world || !p) return;
  if (Array.isArray(world.fx)) {
    world.fx.push({ k: 'txt', id: p.id, s });
  }
}

export function realHuman(world, p) {
  if (!isObj(world) || !p) return null;
  const players = world.players;
  if (!players || typeof players.get !== 'function') return null;
  const me = players.get(p.id);
  if (!me || me !== p || me.bot || me.wild || me.npc) return null;
  return me;
}

export function inNoLure(world, p) {
  return !!(world.over || world.mode === 'br' || p.duel || p.race);
}

export function kindIndex(kind) {
  const idx = KINDS.findIndex(x => x.id === kind);
  return idx < 0 ? 0 : idx;
}
