// Shareable loadout codes: per-world copy/paste ops that pack the active partner and apply a pasted
// build's moves and held item only. Pure state, zero RNG, never writes new world keys.
import { CODE_MAX, SLOTS, packLoadout, unpackLoadout } from '../team-code.js';

const S = new WeakMap();
const MAX_ROWS = 2;

function stateOf(world) {
  let st = S.get(world);
  if (!st || typeof st !== 'object') {
    st = { rows: new Map() };
    S.set(world, st);
  }
  if (!(st.rows instanceof Map)) st.rows = new Map();
  return st;
}

function isHuman(p) {
  return !!p && !p.dead && !p.wild && !p.npc && !p.bot;
}

function knownIn(box, id) {
  if (box == null) return false;
  try {
    if (typeof box.has === 'function') return box.has(id);
    if (Array.isArray(box)) return box.includes(id);
    if (typeof box === 'object') return Object.prototype.hasOwnProperty.call(box, id);
  } catch {
    return false;
  }
  return false;
}

function moveKnown(mv, d) {
  if (typeof mv !== 'string' || !mv) return false;
  if (d && d.moves !== undefined) return knownIn(d.moves, mv);
  return true;
}

function itemKnown(item, world) {
  const d = world && world.d;
  if (d && d.items !== undefined) return knownIn(d.items, item);
  const helper = world && world.items;
  try {
    if (typeof helper === 'function') return !!helper(item);
    if (helper && typeof helper.has === 'function') return helper.has(item);
    if (helper !== undefined && helper !== null) return knownIn(helper, item);
  } catch {
    return false;
  }
  return true;
}

function applyMoves(me, want, d) {
  const old = Array.isArray(me.moves) ? me.moves.slice(0, SLOTS) : [];
  const src = Array.isArray(want) ? want.slice(0, SLOTS) : [];
  if (!src.length) return;
  const out = old.slice();
  for (let i = 0; i < src.length; i++) {
    if (moveKnown(src[i], d)) out[i] = src[i];
  }
  const clean = [];
  for (let i = 0; i < out.length && i < SLOTS; i++) {
    if (typeof out[i] === 'string' && out[i]) clean.push(out[i]);
  }
  if (clean.length) me.moves = clean;
}

function pushTxt(world, id, s) {
  const item = { k: 'txt', id, s };
  try {
    if (world && Array.isArray(world.fx)) {
      world.fx.push(item);
      return;
    }
    if (world && typeof world.pushFx === 'function') {
      world.pushFx(item);
      return;
    }
    if (world && world.fx && typeof world.fx.push === 'function') {
      world.fx.push(item);
      return;
    }
    if (world && Array.isArray(world._fx)) {
      world._fx.push(item);
      return;
    }
    if (world && Array.isArray(world.events)) {
      world.events.push(item);
      return;
    }
    if (world && Array.isArray(world.ev)) world.ev.push(item);
  } catch {
    // fx delivery is best-effort
  }
}

export function init(world) {
  try {
    if (world && (typeof world === 'object' || typeof world === 'function')) S.set(world, { rows: new Map() });
  } catch {
    // ignore non-object worlds
  }
}

export function input(world, p, msg) {
  try {
    const me = world && world.players && typeof world.players.get === 'function' ? world.players.get(p && p.id) : undefined;
    if (!me || me !== p || !isHuman(me)) return;
    if (me.id === undefined || me.id === null) return;
    const op = msg && msg.op;
    if (op !== 'copy' && op !== 'paste') return;
    const st = stateOf(world);
    if (op === 'copy') {
      let row = null;
      if (Number.isInteger(msg.slot) && msg.slot >= 0 && msg.slot <= 5 && Array.isArray(me.party)) row = me.party[msg.slot] || null;
      if (!row) row = (Array.isArray(me.party) && me.party[0]) || me;
      const mv = row.moves || me.moves || [];
      const mon = {
        sp: row.form || row.sp || me.form || me.sp,
        lvl: row.lvl ?? me.lvl,
        ab: row.ab || row.ability || '',
        item: row.item || '',
        moves: Array.isArray(mv) ? mv.slice(0, SLOTS) : [],
      };
      const code = packLoadout([mon], world.d);
      const err = code ? '' : 'cannot pack loadout';
      st.rows.set(me.id, { op: 'copy', code, err });
      pushTxt(world, me.id, code ? 'Loadout code ready.' : 'Loadout: cannot pack loadout');
      return;
    }
    const code = typeof msg.code === 'string' ? msg.code.trim().slice(0, CODE_MAX + 1) : '';
    const res = unpackLoadout(code, world.d, { ruleset: world.ruleset });
    if (!res || !res.ok) {
      const error = String((res && res.error) || 'bad code').slice(0, 64);
      st.rows.set(me.id, { op: 'paste', code: '', err: error });
      pushTxt(world, me.id, 'Loadout: ' + error);
      return;
    }
    const build = res.team[0];
    applyMoves(me, build.moves, world.d);
    if (build.item === '') me.item = '';
    else if (itemKnown(build.item, world)) me.item = build.item;
    st.rows.set(me.id, { op: 'paste', code: code.slice(0, CODE_MAX), err: '' });
    pushTxt(world, me.id, 'Loadout applied.');
  } catch {
    // malformed ops are ignored
  }
}

function opCode(op) {
  return op === 'copy' ? 1 : op === 'paste' ? 2 : 0;
}

function rowCopy(row) {
  return [
    opCode(row && row.op),
    String((row && row.code) || '')
      .trim()
      .slice(0, 120),
    String((row && row.err) || '').slice(0, 64),
  ];
}

export function loadoutRow(world, id) {
  try {
    const st = world ? S.get(world) : undefined;
    const row = st && st.rows ? st.rows.get(id) : undefined;
    return row ? Object.freeze(rowCopy(row)) : undefined;
  } catch {
    return undefined;
  }
}

export function snapshot(world, p) {
  try {
    const st = world ? S.get(world) : undefined;
    if (!st || !st.rows || st.rows.size === 0) return undefined;
    const players = world && world.players;
    let list = [];
    if (players && typeof players.values === 'function') list = Array.from(players.values());
    else if (Array.isArray(players)) list = players.slice();
    if (!list.length && p) list = [p];
    const humans = [];
    for (const pl of list) {
      if (!isHuman(pl) || pl.id === undefined || pl.id === null) continue;
      if (!st.rows.has(pl.id) && !st.rows.has(String(pl.id))) continue;
      humans.push(pl);
    }
    humans.sort((a, b) => {
      const ka = String(a.id);
      const kb = String(b.id);
      const na = Number(ka);
      const nb = Number(kb);
      if (ka !== '' && kb !== '' && Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
    const out = {};
    let n = 0;
    for (const pl of humans) {
      if (n >= MAX_ROWS) break;
      const row = st.rows.get(pl.id) || st.rows.get(String(pl.id));
      if (!row) continue;
      out[String(pl.id)] = rowCopy(row);
      n++;
    }
    if (!n) return undefined;
    return { p: out };
  } catch {
    return undefined;
  }
}

export default { id: 'loadout-code', on: true, init, input, snapshot };
