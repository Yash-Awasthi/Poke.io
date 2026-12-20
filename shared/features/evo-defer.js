// Evolution defer: when enabled, a level-up that would evolve holds the evolution as a pending
// choice. The HUD fragment shows the awaiting evolution; the player can send `evolve` to perform
// it once or `defer` to keep the current species (the offer returns on the next level-up).
// Installed through the shared world.featureHoldEvo(p, evo) seam: #45 evo-rites gates automatic
// evolution, #57b turns a held evolution into an explicit player choice. An explicit `evolve`
// overrides any other holder. Per-world state lives in a WeakMap; the only property written on
// the world is the chained featureHoldEvo function. No RNG, Date or DOM here.

export const DEFER = Object.freeze({ rowCap: 4, maxPending: 4 });

const STATE = new WeakMap(); // world -> { on, prevFn, fn, rows: Map<id, row> }
const MSG = Object.freeze({
  on: 'Evolution defer on: level-up evolutions wait for your choice.',
  off: 'Evolution defer off: evolutions happen as usual.',
});

function isObj(v) {
  return !!v && typeof v === 'object';
}

function isHuman(p) {
  return isObj(p) && p.id != null && !p.bot && !p.wild && !p.npc && !p.dead && !p.temp;
}

function intIn(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  const i = Math.floor(n);
  return i < lo ? lo : i > hi ? hi : i;
}

function clip(s, max) {
  const str = String(s);
  return str.length > max ? str.slice(0, max) : str;
}

function nameOf(p) {
  const n = p && p.name != null ? String(p.name).trim() : '';
  return n || 'Partner';
}

function rowFor(st, id) {
  let r = st.rows.get(id);
  if (!r) {
    r = { pending: null, offered: 0, evolved: 0, deferred: 0 };
    st.rows.set(id, r);
  }
  return r;
}

function pendingCount(st) {
  let n = 0;
  for (const r of st.rows.values()) if (r.pending) n++;
  return n;
}

function pushFx(world, fx) {
  if (Array.isArray(world.fx)) world.fx.push(fx);
}

// Pure-ish check: true when this feature takes responsibility for holding the evolution.
function ownHold(world, p, evo) {
  const st = STATE.get(world);
  if (!st || !st.on) return false;
  if (!isHuman(p)) return false;
  if (!evo || typeof evo.to !== 'string' || !evo.to) return false;
  if (p.lvl == null) return false;
  const existing = st.rows.get(p.id);
  if (existing && existing.pending && existing.pending.lvl === p.lvl && existing.pending.to === evo.to) return false;
  const adding = !existing || !existing.pending;
  if (adding && pendingCount(st) >= DEFER.maxPending) return false;
  const row = rowFor(st, p.id);
  const at = Number.isFinite(world.time) ? world.time : 0;
  row.pending = { to: evo.to, sp: p.sp, lvl: p.lvl, at };
  row.offered++;
  pushFx(world, { k: 'feed', s: clip(`${nameOf(p)} is ready to evolve! Choose evolve or defer.`, 120) });
  return true;
}

export function init(world) {
  if (!isObj(world)) return;
  const old = STATE.get(world);
  const prev = old ? old.prevFn : typeof world.featureHoldEvo === 'function' ? world.featureHoldEvo : null;
  const raw = world.opts && typeof world.opts === 'object' ? world.opts.evoDefer : undefined;
  const st = { on: raw === true, prevFn: prev, fn: null, rows: new Map() };
  const base = function (p, evo) {
    let own = false;
    try {
      own = ownHold(world, p, evo) === true;
    } catch {
      own = false;
    }
    if (own) return true;
    if (typeof prev === 'function') {
      try {
        return prev.call(world, p, evo) === true;
      } catch {
        return false;
      }
    }
    return false;
  };
  let current = base;
  // Later holders (for example evo-rites) assign their wrapper and keep `prev`. The accessor
  // keeps this feature's own hold first in the chain so a held rite still records the pending
  // choice regardless of init order; the wrapper still falls through to the previous chain.
  Object.defineProperty(world, 'featureHoldEvo', {
    configurable: true,
    enumerable: true,
    get() {
      return current;
    },
    set(v) {
      if (typeof v !== 'function') {
        current = null;
        return;
      }
      if (v === current) return;
      const later = v;
      current = function (p, evo) {
        let own = false;
        try {
          own = ownHold(world, p, evo) === true;
        } catch {
          own = false;
        }
        if (own) return true;
        try {
          return later.call(this, p, evo) === true;
        } catch {
          return false;
        }
      };
    },
  });
  st.fn = base;
  STATE.set(world, st);
}

export function playerTick(world, p, dt) {
  void dt;
  const st = STATE.get(world);
  if (!st || !isObj(p) || p.id == null) return;
  const row = st.rows.get(p.id);
  if (!row || !row.pending) return;
  if (p.dead || p.temp || p.sp !== row.pending.sp) row.pending = null;
}

export function input(world, p, msg) {
  if (!isObj(world) || !isObj(p) || !isObj(msg)) return;
  const st = STATE.get(world);
  if (!st || !isHuman(p)) return;
  const op = msg.op;
  if (op === 'on' || op === 'off') {
    st.on = op === 'on';
    if (!st.on) {
      for (const r of st.rows.values()) r.pending = null;
    }
    pushFx(world, { k: 'txt', id: p.id, s: st.on ? MSG.on : MSG.off });
    return;
  }
  if (op === 'evolve') {
    const row = st.rows.get(p.id);
    const pending = row && row.pending ? row.pending : null;
    if (!pending) return;
    if (p.sp !== pending.sp) {
      row.pending = null;
      return;
    }
    row.pending = null;
    let result;
    let called = false;
    if (typeof world.evolve === 'function') {
      try {
        result = world.evolve(p, pending.to);
        called = true;
      } catch {
        called = false;
      }
    }
    void result;
    if (called) row.evolved++;
    pushFx(world, { k: 'txt', id: p.id, s: clip(`${nameOf(p)} evolved by choice.`, 80) });
    return;
  }
  if (op === 'defer') {
    const row = st.rows.get(p.id);
    const pending = row && row.pending ? row.pending : null;
    if (!pending) return;
    row.pending = null;
    row.deferred++;
    pushFx(world, { k: 'txt', id: p.id, s: clip(`${nameOf(p)} chose to wait before evolving.`, 80) });
  }
}

export function snapshot(world, p) {
  void p;
  const st = STATE.get(world);
  if (!st || !st.rows.size) return undefined;
  const ids = [...st.rows.keys()]
    .filter(id => Number.isFinite(Number(id)))
    .sort((a, b) => Number(a) - Number(b))
    .slice(0, DEFER.rowCap);
  if (!ids.length) return undefined;
  const out = {};
  for (const id of ids) {
    const r = st.rows.get(id);
    const pd = r && r.pending ? r.pending : null;
    const toSp = pd && typeof pd.to === 'string' ? clip(pd.to, 32) : '';
    const lvl = pd ? intIn(pd.lvl, 0, 9999) : 0;
    out[String(id)] = [pd ? 1 : 0, toSp, lvl, intIn(r ? r.offered : 0, 0, 999)];
  }
  return { on: st.on ? 1 : 0, p: out };
}

// Frozen copy of the pending evolution choice for one player id, or null.
export function pendingEvo(world, id) {
  const st = STATE.get(world);
  if (!st || id == null) return null;
  let row = st.rows.get(id);
  if (!row) {
    for (const [k, r] of st.rows) {
      if (String(k) === String(id)) {
        row = r;
        break;
      }
    }
  }
  if (!row || !row.pending) return null;
  const pd = row.pending;
  return Object.freeze({ to: pd.to, sp: pd.sp, lvl: pd.lvl });
}

export default { id: 'evo-defer', on: true, init, playerTick, input, snapshot };
