// move-tempo: repeating one move slot builds heat; crossing TEMPO.heatCap adds one cooldown
// penalty to that slot, and swapping a partner in while heat is pending grants a shield token
// and clears the heat. Heat cools by one per slot every TEMPO.decayEvery seconds of tick dt.
//
// Reads `cast` { id, slot } and `swap` { id } fx. Only p.cd[slot] (bounded add) and p.shield
// (max raise) are mutated; p.prot and p.hp are never touched. Per-world state lives only in the
// WeakMap below; no RNG, no fx output, no wrapper on world.hit.

const TEMPO = Object.freeze({
  heatCap: 3,
  cooldownPenalty: 0.8,
  swapHeat: 2,
  shield: 0.6,
  decayEvery: 2.5,
});

const STATES = new WeakMap();
const MAX_ROWS = 6;
const SLOT_MAX = 3;
const SLOT_HEAT_MAX = 6;
const CD_MAX = 99;

export { TEMPO };

function isObject(v) {
  return v !== null && (typeof v === 'object' || typeof v === 'function');
}

function isHuman(p) {
  return !!p && !p.bot && !p.wild && !p.boss && !p.npc && Number.isFinite(p.id);
}

function stateFor(world) {
  if (!isObject(world)) return null;
  let st = STATES.get(world);
  if (!st) {
    st = { players: new Map() };
    STATES.set(world, st);
  }
  return st;
}

function recFor(st, id) {
  let rec = st.players.get(id);
  if (!rec) {
    rec = { slots: [0, 0, 0, 0], timer: 0, token: 0, swaps: 0 };
    st.players.set(id, rec);
  }
  return rec;
}

function heatOf(rec) {
  let total = 0;
  for (let i = 0; i < rec.slots.length; i++) total += rec.slots[i] | 0;
  return total;
}

function playerFor(world, id) {
  const players = world?.players;
  if (!players) return null;
  if (typeof players.get === 'function') return players.get(id) || null;
  if (Array.isArray(players)) return players.find(q => q && q.id === id) || null;
  return null;
}

function init(world) {
  if (!isObject(world)) return;
  const st = stateFor(world);
  st.players.clear();
}

function onEvent(world, ev) {
  if (!isObject(world) || !isObject(ev)) return;
  const st = stateFor(world);
  if (!st) return;
  if (ev.k === 'cast') {
    if (!Number.isFinite(ev.id)) return;
    if (!Number.isInteger(ev.slot) || ev.slot < 0 || ev.slot > SLOT_MAX) return;
    const p = playerFor(world, ev.id);
    if (!isObject(p)) return;
    const rec = recFor(st, ev.id);
    rec.timer = 0;
    const prev = rec.slots[ev.slot] | 0;
    if (prev >= SLOT_HEAT_MAX) return;
    const next = prev + 1;
    rec.slots[ev.slot] = next;
    if (next === TEMPO.heatCap && Array.isArray(p.cd)) {
      const base = Number.isFinite(p.cd[ev.slot]) ? p.cd[ev.slot] : 0;
      p.cd[ev.slot] = Math.min(CD_MAX, base + TEMPO.cooldownPenalty);
    }
    return;
  }
  if (ev.k === 'swap') {
    if (!Number.isFinite(ev.id)) return;
    const p = playerFor(world, ev.id);
    if (!isObject(p) || !isHuman(p) || p.dead) return;
    const rec = st.players.get(ev.id);
    if (!rec) return;
    if (heatOf(rec) < TEMPO.swapHeat) return;
    const cur = Number.isFinite(p.shield) ? p.shield : 0;
    p.shield = Math.max(cur, TEMPO.shield);
    rec.token += 1;
    rec.swaps += 1;
    for (let i = 0; i < rec.slots.length; i++) rec.slots[i] = 0;
    rec.timer = 0;
  }
}

function tick(world, dt) {
  if (!isObject(world)) return;
  if (!Number.isFinite(dt) || dt <= 0) return;
  const st = STATES.get(world);
  if (!st) return;
  for (const rec of st.players.values()) {
    rec.timer += dt;
    while (rec.timer >= TEMPO.decayEvery) {
      rec.timer -= TEMPO.decayEvery;
      for (let i = 0; i < rec.slots.length; i++) {
        const s = rec.slots[i] | 0;
        rec.slots[i] = s > 0 ? s - 1 : 0;
      }
    }
  }
}

function snapshot(world, p) {
  if (!isObject(world)) return undefined;
  const st = STATES.get(world);
  if (!st) return undefined;
  const ids = new Set();
  const players = world.players;
  if (players && typeof players.values === 'function') {
    for (const q of players.values()) if (isHuman(q) && !q.dead) ids.add(q.id);
  }
  if (isHuman(p) && !p.dead) ids.add(p.id);
  const rows = [];
  for (const id of ids) {
    const rec = st.players.get(id);
    if (!rec) continue;
    const heatTotal = heatOf(rec);
    const token = rec.token | 0;
    const swaps = rec.swaps | 0;
    if (heatTotal === 0 && token === 0 && swaps === 0) continue;
    rows.push({ id, row: [heatTotal, token, swaps] });
  }
  if (!rows.length) return undefined;
  rows.sort((x, y) => x.id - y.id);
  const out = {};
  for (const { id, row } of rows.slice(0, MAX_ROWS)) out[String(id)] = row;
  return { p: out };
}

export default {
  id: 'move-tempo',
  on: true,
  init,
  tick,
  snapshot,
  onEvent,
};
