// Evolution rites: optional gating for level-up evolution on climate, party, bond and held item.
// Holds a player's evolution through the shared world.featureHoldEvo(p, evo) seam while the rite is
// active. Per-world state lives in a WeakMap; the only property written on the world is the
// featureHoldEvo function (chained over any previous handler). No RNG, Date or DOM here.

export const RITE = Object.freeze({ bondMin: 25, partyMin: 2, rowCap: 4 });

const STATE = new WeakMap(); // world -> { active, conf, rows: Map<id, row>, prev, fn }
const DEFAULT_CONF = Object.freeze({ climate: null, partyMin: RITE.partyMin, bondMin: RITE.bondMin, item: null });
const MSG = Object.freeze({
  on: 'Evolution rites on: evolutions wait for climate, party, bond and held item.',
  off: 'Evolution rites off: evolutions happen as usual.',
});

function isObj(v) {
  return !!v && typeof v === 'object';
}

function isEligible(p) {
  return isObj(p) && p.id != null && !p.dead && !p.bot && !p.wild && !p.npc;
}

function intIn(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  const i = Math.floor(n);
  return i < lo ? lo : i > hi ? hi : i;
}

function confFrom(raw) {
  if (raw === true) return { ...DEFAULT_CONF };
  if (!isObj(raw)) return null;
  return {
    climate: raw.climate ?? null,
    partyMin: raw.partyMin ?? RITE.partyMin,
    bondMin: raw.bondMin ?? RITE.bondMin,
    item: raw.item ?? null,
  };
}

function livingParty(p) {
  if (!Array.isArray(p.party)) return 0;
  let n = 0;
  for (const m of p.party) {
    if (m && typeof m === 'object' && m.dead) continue;
    n++;
  }
  return n;
}

function climateAt(world, p) {
  if (!world || typeof world.climateAt !== 'function') return null;
  try {
    const c = world.climateAt(p.x, p.y);
    return Number.isFinite(c) ? c : null;
  } catch {
    return null;
  }
}

// Evaluate all four gates in fixed order climate -> party -> bond -> item.
function measure(world, p, conf) {
  const bond = intIn(p.bd ?? 0, 0, 255);
  const party = intIn(livingParty(p), 0, 99);
  const itemOk = conf.item == null ? 1 : p.item === conf.item ? 1 : 0;
  let climateOk = 1;
  if (conf.climate != null) {
    const cur = climateAt(world, p);
    climateOk = cur != null && cur === conf.climate ? 1 : 0;
  }
  let reason = null;
  if (!climateOk) reason = 'climate';
  else if (party < conf.partyMin) reason = 'party';
  else if (bond < conf.bondMin) reason = 'bond';
  else if (!itemOk) reason = 'item';
  return { reason, bond, party, itemOk, climateOk };
}

// Pure gate check: true when any rite condition is unsatisfied for this living human player.
// `evo` is read only for a possible future evo.to requirement and is never mutated.
export function riteHold(world, p, evo) {
  void evo;
  const st = STATE.get(world);
  if (!st || !isObj(p)) return false;
  if (!isEligible(p)) return false;
  return measure(world, p, st.conf).reason != null;
}

function ownHold(world, p, evo) {
  const st = STATE.get(world);
  if (!st || !st.active) return false;
  return riteHold(world, p, evo);
}

export function init(world) {
  if (!isObj(world)) return;
  const old = STATE.get(world);
  if (old) {
    if (typeof old.prev === 'function') world.featureHoldEvo = old.prev;
    else if (world.featureHoldEvo === old.fn) delete world.featureHoldEvo;
  }
  const prev = typeof world.featureHoldEvo === 'function' ? world.featureHoldEvo : null;
  const opts = world.opts && typeof world.opts === 'object' ? world.opts.evoRites : undefined;
  const conf = confFrom(opts) || { ...DEFAULT_CONF };
  const st = { active: !!confFrom(opts), conf, rows: new Map(), prev, fn: null };
  const fn = function (p, evo) {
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
  st.fn = fn;
  STATE.set(world, st);
  world.featureHoldEvo = fn;
}

export function playerTick(world, p, dt) {
  void dt;
  const st = STATE.get(world);
  if (!st) return;
  if (!st.active || !isEligible(p)) {
    if (isObj(p) && p.id != null) st.rows.delete(p.id);
    return;
  }
  const m = measure(world, p, st.conf);
  const at = Number.isFinite(world.tick) ? world.tick : Number.isFinite(world.time) ? world.time : 0;
  st.rows.set(p.id, { reason: m.reason, at, bond: m.bond, party: m.party, itemOk: m.itemOk, climateOk: m.climateOk });
}

export function input(world, p, msg) {
  if (!isObj(world) || !isObj(msg) || !isEligible(p)) return;
  const st = STATE.get(world);
  if (!st) return;
  if (msg.op !== 'on' && msg.op !== 'off') return;
  st.active = msg.op === 'on';
  if (!st.active) st.rows.clear();
  else if (Number.isFinite(world.tick) || Number.isFinite(world.time)) playerTick(world, p, 0);
  if (Array.isArray(world.fx)) world.fx.push({ k: 'txt', id: p.id, s: st.active ? MSG.on : MSG.off });
}

export function snapshot(world, p) {
  void p;
  const st = STATE.get(world);
  if (!st || !st.active || !st.rows.size) return undefined;
  const ids = [...st.rows.keys()]
    .filter(id => Number.isFinite(Number(id)))
    .sort((a, b) => Number(a) - Number(b))
    .slice(0, RITE.rowCap);
  if (!ids.length) return undefined;
  const out = {};
  for (const id of ids) {
    const r = st.rows.get(id);
    out[String(id)] = [st.active ? 1 : 0, intIn(r.bond, 0, 255), intIn(r.party, 0, 99), r.itemOk ? 1 : 0, r.climateOk ? 1 : 0];
  }
  return { p: out };
}

// Frozen copy of the cached progress row for one player id, or null.
export function riteFor(world, id) {
  const st = STATE.get(world);
  if (!st) return null;
  const r = st.rows.get(id) ?? st.rows.get(String(id)) ?? (Number.isFinite(Number(id)) ? st.rows.get(Number(id)) : undefined);
  if (!r) return null;
  return Object.freeze({
    reason: r.reason,
    at: r.at,
    bond: r.bond,
    party: r.party,
    itemOk: r.itemOk ? 1 : 0,
    climateOk: r.climateOk ? 1 : 0,
  });
}

export default { id: 'evo-rites', on: true, init, playerTick, input, snapshot };
