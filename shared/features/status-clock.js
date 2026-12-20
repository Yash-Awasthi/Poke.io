// Active-time status clock: statuses drain only while a living human is moving, dodging, casting
// or dueling. Pure module: no world RNG, clocks, DOM or writes to entity timers.

export const CLOCK = Object.freeze({ idleSpeed: 25, rowCap: 6, activePad: 0.05 });

const PASS_KEY = Symbol.for('pokeio.featurePass.handlers');
const PASS_MARK = Symbol.for('pokeio.featurePass.dispatcher');
const S = new WeakMap();

function stateOf(world, create) {
  if (!world || typeof world !== 'object') return undefined;
  let st = S.get(world);
  if (!st && create) {
    st = { rows: new Map() };
    S.set(world, st);
  }
  return st;
}

function isLiveHuman(p) {
  return !!p && typeof p === 'object' && !p.dead && !p.wild && !p.npc && !p.bot;
}

function isActive(p) {
  if (!isLiveHuman(p)) return false;
  const vx = Number(p.vx) || 0;
  const vy = Number(p.vy) || 0;
  if (Math.hypot(vx, vy) > CLOCK.idleSpeed) return true;
  if (!!p.duel) return true;
  if ((Number(p.dash) || 0) > 0) return true;
  if ((Number(p.faceT) || 0) > 0) return true;
  return false;
}

function pass(tag, payload) {
  if (tag !== 'statusDt') return undefined;
  const p = payload && typeof payload === 'object' ? payload.p : null;
  const dt = payload && typeof payload === 'object' ? payload.dt : NaN;
  if (!p || typeof p !== 'object') return 0;
  if (!Number.isFinite(dt) || dt <= 0) return 0;
  return isActive(p) ? dt : 0;
}

function installPass(world) {
  try {
    let reg = world[PASS_KEY];
    if (!(reg instanceof Map)) {
      reg = new Map();
      Object.defineProperty(world, PASS_KEY, { value: reg, enumerable: false, configurable: true });
    }
    const handler = (tag, payload) => pass.call(world, tag, payload);
    reg.set('status-clock', handler);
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
  stateOf(world, true);
  installPass(world);
}

function finiteNonNeg(value) {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function clampInt(value, min, max) {
  const num = Number(value);
  if (!Number.isFinite(num)) return min;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function conditionSummary(world, p) {
  const out = { n: 0, max: 0, rem: 0, label: '' };
  if (!world || typeof world !== 'object' || typeof world.conditionsOf !== 'function') return out;
  let raw;
  try {
    raw = world.conditionsOf(p);
  } catch {
    return out;
  }
  if (raw == null) return out;
  if (typeof raw === 'number') {
    out.n = clampInt(raw, 0, 8);
    return out;
  }
  let list = null;
  let direct = null;
  if (Array.isArray(raw)) list = raw;
  else if (raw instanceof Set) list = Array.from(raw);
  else if (raw instanceof Map) list = Array.from(raw.values());
  else if (typeof raw === 'object') {
    const inner = raw.conditions;
    if (Array.isArray(inner)) list = inner;
    else if (inner instanceof Set || inner instanceof Map) list = Array.from(inner.values());
    else if (typeof raw.count === 'number') direct = raw;
    else if (inner && typeof inner === 'object') list = Object.values(inner);
    else list = Object.values(raw);
  }
  if (direct) {
    out.n = clampInt(direct.count, 0, 8);
    out.max = finiteNonNeg(direct.max ?? direct.maxT ?? direct.duration);
    out.rem = finiteNonNeg(direct.rem ?? direct.remT ?? direct.left ?? direct.remaining);
    const name = direct.label ?? direct.name ?? direct.id ?? direct.status;
    if (typeof name === 'string') out.label = name;
    return out;
  }
  if (!Array.isArray(list)) return out;
  let n = 0;
  for (const item of list) {
    if (!item) continue;
    if (typeof item === 'object') {
      if (item.active === false || item.on === false || item.expired === true || item.dead === true) continue;
      if (item.removed === true) continue;
    }
    n += 1;
    if (typeof item === 'string') {
      if (!out.label) out.label = item;
      continue;
    }
    if (typeof item === 'number') {
      const m = finiteNonNeg(item);
      if (m > out.max) out.max = m;
      continue;
    }
    const name = item.label ?? item.name ?? item.id ?? item.key ?? item.status;
    if (!out.label && typeof name === 'string' && name) out.label = name;
    const m = finiteNonNeg(item.max ?? item.maxT ?? item.duration ?? item.dur ?? item.total ?? item.ttl);
    if (m > out.max) out.max = m;
    const r = finiteNonNeg(item.rem ?? item.remT ?? item.left ?? item.remaining ?? item.t ?? item.activeT);
    if (r > out.rem) out.rem = r;
  }
  out.n = clampInt(n, 0, 8);
  return out;
}

export function playerTick(world, p, _dt) {
  if (!world || typeof world !== 'object' || !p || typeof p !== 'object' || p.id == null) return;
  const st = stateOf(world, true);
  if (!st) return;
  const key = p.id;
  if (!isLiveHuman(p)) {
    st.rows.delete(key);
    return;
  }
  const cond = conditionSummary(world, p);
  const status = typeof p.status === 'string' ? p.status : '';
  const statusT = finiteNonNeg(p.statusT);
  const prev = st.rows.get(key);
  if (status) {
    const label = status.slice(0, 16);
    const cap = Math.max(statusT, cond.max);
    if (!prev || prev.status !== label) {
      st.rows.set(key, { status: label, max: cap, active: statusT });
    } else {
      prev.status = label;
      prev.max = Math.max(prev.max || 0, statusT, cap);
      prev.active = statusT;
    }
    return;
  }
  if (cond.n > 0) {
    const label = (cond.label || 'condition').slice(0, 16);
    const rem = cond.rem > 0 ? cond.rem : cond.max;
    if (!prev || prev.status !== label) {
      st.rows.set(key, { status: label, max: Math.max(cond.max, rem), active: rem });
    } else {
      prev.status = label;
      prev.max = Math.max(prev.max || 0, cond.max, rem);
      prev.active = rem;
    }
    return;
  }
  st.rows.delete(key);
}

export function clockOf(world, id) {
  const st = stateOf(world, false);
  if (!st || id == null) return null;
  let row = st.rows.get(id);
  if (!row) {
    const str = String(id);
    row = st.rows.get(str);
    if (!row && typeof id === 'string' && id.trim() !== '' && Number.isFinite(Number(id))) row = st.rows.get(Number(id));
  }
  if (!row) return null;
  return Object.freeze({ status: row.status, max: row.max, active: row.active });
}

function idNumber(id) {
  const num = Number(id);
  return Number.isFinite(num) ? num : Infinity;
}

export function snapshot(world, p) {
  const st = stateOf(world, false);
  if (!st || st.rows.size === 0) return undefined;
  const players = new Map();
  const collect = q => {
    if (q && typeof q === 'object' && q.id != null) players.set(q.id, q);
  };
  const list = world && world.players;
  if (list) {
    if (typeof list.values === 'function') {
      for (const q of list.values()) collect(q);
    } else if (Array.isArray(list)) {
      for (const q of list) collect(q);
    }
  }
  collect(p);
  const entries = [];
  for (const [id, row] of st.rows) {
    if (!row || typeof row.status !== 'string' || !row.status) continue;
    const live = players.get(id);
    if (live && !isLiveHuman(live)) continue;
    const cond = live ? conditionSummary(world, live) : { n: 0 };
    const active = finiteNonNeg(row.active);
    const max = finiteNonNeg(row.max);
    const rem10 = Math.max(0, Math.min(999, Math.round(active * 10)));
    const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((active / max) * 100))) : 0;
    entries.push({
      id,
      row: [row.status.slice(0, 16), rem10, pct, clampInt(cond.n, 0, 8)],
    });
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
  const cap = Math.min(entries.length, CLOCK.rowCap);
  for (let i = 0; i < cap; i++) {
    const e = entries[i];
    out[String(e.id)] = e.row;
  }
  return { p: out };
}

export default { id: 'status-clock', on: true, init, playerTick, snapshot };
