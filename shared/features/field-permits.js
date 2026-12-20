// Field-move permits: party-known move types unlock terrain traversal for living humans.
// Pure module: no world RNG, wall clocks or DOM. Per-world state lives in a WeakMap.
import { T } from '../world/util.js';

const SPEC = [
  { ty: 'water', tiles: ['WATER'], label: 'Water crossing' },
  { ty: 'flying', tiles: ['WATER', 'LAVA'], label: 'Sky crossing' },
  { ty: 'fire', tiles: ['LAVA'], label: 'Lava crossing' },
  { ty: 'ground', tiles: ['ROCK'], label: 'Rock crossing' },
];

function resolvePermits() {
  const out = [];
  const tileTable = T && typeof T === 'object' ? T : {};
  for (const row of SPEC) {
    const tiles = [];
    for (const name of row.tiles) {
      const val = tileTable[name];
      if (Number.isFinite(val)) tiles.push(val);
    }
    if (tiles.length === 0) continue;
    out.push(Object.freeze({ ty: row.ty, tiles: Object.freeze(tiles), label: row.label, bit: 1 << out.length }));
  }
  return Object.freeze(out);
}

export const PERMITS = resolvePermits();

const TYPE_BITS = new Map();
for (const row of PERMITS) TYPE_BITS.set(row.ty, (TYPE_BITS.get(row.ty) || 0) | row.bit);

export const LIMITS = Object.freeze({ recompute: 0.25, rowCap: 6, crossedCap: 999 });

const PASS_KEY = Symbol.for('pokeio.featurePass.handlers');
const PASS_MARK = Symbol.for('pokeio.featurePass.dispatcher');
const S = new WeakMap();

function buildTileVals() {
  const map = new Map();
  for (const row of PERMITS) {
    for (const t of row.tiles) map.set(t, (map.get(t) || 0) | row.bit);
  }
  return map;
}

function stateOf(world, create) {
  if (!world || typeof world !== 'object') return undefined;
  let st = S.get(world);
  if (!st && create) {
    st = { rows: new Map(), tileVals: buildTileVals(), on: true };
    S.set(world, st);
  }
  return st;
}

function isLiveHuman(p) {
  return !!p && typeof p === 'object' && !p.dead && !p.bot && !p.wild && !p.npc;
}

function partyLenOf(p) {
  return Array.isArray(p?.party) ? p.party.length : 0;
}

function clampMask(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(15, Math.round(n)));
}

function clampCrossed(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(LIMITS.crossedCap, Math.floor(n));
}

function maskFor(world, p) {
  const moves = world?.d?.moves;
  if (!moves || typeof moves !== 'object') return 0;
  let mask = 0;
  const add = list => {
    if (!Array.isArray(list)) return;
    for (const name of list) {
      if (typeof name !== 'string') continue;
      const entry = moves[name];
      const ty = entry && typeof entry === 'object' ? entry.ty : undefined;
      if (typeof ty !== 'string') continue;
      const bit = TYPE_BITS.get(ty);
      if (bit) mask |= bit;
    }
  };
  add(p?.moves);
  if (Array.isArray(p?.party)) {
    for (const m of p.party) {
      if (!m || typeof m !== 'object') continue;
      if (m.fainted) continue;
      if (m.hp !== undefined && !(m.hp > 0)) continue;
      add(m.moves);
    }
  }
  return mask & 15;
}

function tileAt(world, x, y) {
  if (!world || typeof world.tile !== 'function') return NaN;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return NaN;
  try {
    const t = world.tile(x, y);
    return Number.isFinite(t) ? t : NaN;
  } catch {
    return NaN;
  }
}

function nowOf(world) {
  return Number.isFinite(world?.time) ? world.time : 0;
}

function newRow(world, p, lastTile) {
  return {
    mask: maskFor(world, p),
    crossed: 0,
    lastTile: Number.isFinite(lastTile) ? lastTile : NaN,
    at: nowOf(world),
    partyLen: partyLenOf(p),
  };
}

function rowFor(world, st, p, initTile) {
  let row = st.rows.get(p.id);
  if (!row) {
    row = newRow(world, p, initTile);
    st.rows.set(p.id, row);
  }
  return row;
}

function passWith(world, tag, payload) {
  const st = stateOf(world, false);
  if (!st || !st.on) return undefined;
  if (tag === 'cross') {
    const p = payload?.p;
    if (!isLiveHuman(p)) return undefined;
    const t = payload?.t;
    if (!Number.isFinite(t)) return undefined;
    const bit = st.tileVals.get(t);
    if (!bit) return undefined;
    const row = rowFor(world, st, p, tileAt(world, p.x, p.y));
    return (row.mask & bit) !== 0 ? true : undefined;
  }
  if (tag === 'moved') {
    const p = payload?.p;
    if (!isLiveHuman(p)) return undefined;
    const x = Number.isFinite(payload?.x) ? payload.x : p.x;
    const y = Number.isFinite(payload?.y) ? payload.y : p.y;
    const t = tileAt(world, x, y);
    if (!Number.isFinite(t)) return undefined;
    const row = rowFor(world, st, p, NaN);
    const prev = row.lastTile;
    row.lastTile = t;
    if (prev === t) return undefined;
    const bit = st.tileVals.get(t) || 0;
    if ((row.mask & bit) !== 0) row.crossed = Math.min(LIMITS.crossedCap, row.crossed + 1);
    return undefined;
  }
  return undefined;
}

function installPass(world) {
  try {
    let reg = world[PASS_KEY];
    if (!(reg instanceof Map)) {
      reg = new Map();
      Object.defineProperty(world, PASS_KEY, { value: reg, enumerable: false, configurable: true });
    }
    const handler = (tag, payload) => passWith(world, tag, payload);
    reg.set('field-permits', handler);
    const existing = world.featurePass;
    if (typeof existing === 'function' && existing[PASS_MARK]) return;
    const base = typeof existing === 'function' ? existing : null;
    const dispatcher = function featurePass(idOrTag, tagOrPayload, maybePayload) {
      const handlers = this && this[PASS_KEY];
      const three = arguments.length >= 3;
      const id = three ? idOrTag : null;
      const tag = three ? tagOrPayload : idOrTag;
      const payload = three ? maybePayload : tagOrPayload;
      if (handlers instanceof Map) {
        if (id !== null) {
          const fn = handlers.get(id);
          if (typeof fn === 'function') {
            try {
              const out = fn(tag, payload);
              if (out !== undefined) return out;
            } catch {
              // fall through to base
            }
          }
        } else {
          for (const fn of handlers.values()) {
            let out;
            try {
              out = fn(tag, payload);
            } catch {
              out = undefined;
            }
            if (out !== undefined) return out;
          }
        }
      }
      if (base) {
        try {
          return base.apply(this, arguments);
        } catch {
          return undefined;
        }
      }
      return undefined;
    };
    dispatcher[PASS_MARK] = true;
    Object.defineProperty(world, 'featurePass', {
      value: dispatcher,
      enumerable: false,
      writable: true,
      configurable: true,
    });
  } catch {
    // Non-extensible world: no pass seam.
  }
}

export function init(world) {
  if (!world || typeof world !== 'object') return;
  S.set(world, { rows: new Map(), tileVals: buildTileVals(), on: true });
  installPass(world);
}

export function pass(tag, payload) {
  return passWith(this, tag, payload);
}

export function playerTick(world, p, _dt) {
  if (!world || typeof world !== 'object' || !p || typeof p !== 'object' || p.id == null) return;
  const st = stateOf(world, true);
  if (!st) return;
  if (!isLiveHuman(p)) {
    st.rows.delete(p.id);
    return;
  }
  if (!st.on) return;
  const now = nowOf(world);
  const plen = partyLenOf(p);
  let row = st.rows.get(p.id);
  if (!row) {
    st.rows.set(p.id, newRow(world, p, tileAt(world, p.x, p.y)));
    return;
  }
  const stale = !(now >= row.at) || now - row.at >= LIMITS.recompute;
  if (stale || row.partyLen !== plen) {
    row.mask = maskFor(world, p);
    row.at = now;
    row.partyLen = plen;
  }
}

export function input(world, _p, msg) {
  if (!world || typeof world !== 'object') return;
  const st = stateOf(world, true);
  if (!st || !msg || typeof msg !== 'object') return;
  if (msg.op === 'off') st.on = false;
  else if (msg.op === 'on') st.on = true;
}

export function permitsFor(world, id) {
  const st = stateOf(world, false);
  if (!st || id == null) return null;
  let row = st.rows.get(id);
  if (!row) {
    const str = String(id);
    row = st.rows.get(str);
    if (!row && typeof id === 'string' && id.trim() !== '' && Number.isFinite(Number(id))) row = st.rows.get(Number(id));
  }
  if (!row) return null;
  const mask = clampMask(row.mask);
  const types = [];
  for (const rule of PERMITS) if (mask & rule.bit) types.push(rule.ty);
  return Object.freeze({ mask, types: Object.freeze(types), crossed: clampCrossed(row.crossed) });
}

function idNumber(id) {
  const num = Number(id);
  return Number.isFinite(num) ? num : Infinity;
}

export function snapshot(world, p) {
  const st = stateOf(world, false);
  if (!st) return undefined;
  const live = new Map();
  const list = world && world.players;
  if (list) {
    if (typeof list.values === 'function') {
      for (const q of list.values()) if (q && typeof q === 'object' && q.id != null) live.set(q.id, q);
    } else if (Array.isArray(list)) {
      for (const q of list) if (q && typeof q === 'object' && q.id != null) live.set(q.id, q);
    }
  }
  if (p && typeof p === 'object' && p.id != null) live.set(p.id, p);
  const entries = [];
  for (const [id, row] of st.rows) {
    if (!row) continue;
    let ent = live.get(id);
    if (!ent) ent = live.get(String(id));
    if (!ent && typeof id === 'string' && id.trim() !== '' && Number.isFinite(Number(id))) ent = live.get(Number(id));
    if (ent && !isLiveHuman(ent)) continue;
    entries.push({ id, row: [clampMask(row.mask), clampCrossed(row.crossed)] });
  }
  if (entries.length === 0) return undefined;
  entries.sort((a, b) => {
    const na = idNumber(a.id);
    const nb = idNumber(b.id);
    if (na !== nb) return na - nb;
    const sa = String(a.id);
    const sb = String(b.id);
    return sa < sb ? -1 : sa > sb ? 1 : 0;
  });
  const out = {};
  const cap = Math.min(entries.length, LIMITS.rowCap);
  for (let i = 0; i < cap; i++) out[String(entries[i].id)] = entries[i].row;
  return { on: st.on ? 1 : 0, p: out };
}

export default { id: 'field-permits', on: true, init, playerTick, input, snapshot };
