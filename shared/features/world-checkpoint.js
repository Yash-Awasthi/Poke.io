// world-checkpoint: up to three in-memory checkpoint slots per living human player.
import { captureState, applyState, stateHash, CHECKPOINT_VERSION } from '../world/state.js';

export const CHECKPOINT = Object.freeze({ slots: 3, cap: 6, ttl: 600, codecMax: 24 });

const MAX_CHARS = 4096;
const S = new WeakMap();

function store(world) {
  let m = S.get(world);
  if (!m) {
    m = new Map();
    S.set(world, m);
  }
  return m;
}

function isHuman(p) {
  return !!(p && typeof p === 'object' && Number.isFinite(p.id) && !p.bot && !p.wild && !p.npc && !p.dead);
}

function slotOk(slot) {
  return Number.isInteger(slot) && slot >= 0 && slot < CHECKPOINT.slots;
}

function ticks(world) {
  return Number.isFinite(world.tick) ? world.tick : Number.isFinite(world.time) ? Math.round(world.time * 60) : 0;
}

function say(world, p, s) {
  try {
    if (world && world.fx && typeof world.fx.push === 'function') world.fx.push({ k: 'txt', id: p.id, s });
  } catch {}
}

function liveSlot(sl, now) {
  return !!(sl && sl.cp && typeof sl.cp === 'object' && Number.isFinite(sl.at) && now >= sl.at && now - sl.at <= CHECKPOINT.ttl);
}

const clampInt = v => (Number.isFinite(v) ? Math.max(0, Math.min(9999999, Math.round(v))) : 0);

function input(world, p, msg) {
  if (!world || typeof world !== 'object' || !msg || typeof msg !== 'object') return;
  const op = msg.op;
  if (op !== 'save' && op !== 'load' && op !== 'clear') return;
  if (!p || typeof p !== 'object' || !Number.isFinite(p.id)) return;
  if (!isHuman(p) || world.over) {
    say(world, p, world.over ? 'Checkpoints are closed.' : 'Checkpoints need a living human.');
    return;
  }
  const slot = msg.slot;
  if (!slotOk(slot)) {
    say(world, p, 'Invalid checkpoint slot.');
    return;
  }
  const m = store(world);
  let rec = m.get(p.id);
  if (op === 'save') {
    let clone;
    let len = 0;
    try {
      clone = JSON.parse(JSON.stringify(captureState(world)));
      len = JSON.stringify(clone).length;
    } catch {
      say(world, p, 'Checkpoint too large.');
      return;
    }
    if (!clone || typeof clone !== 'object' || clone.v !== CHECKPOINT_VERSION || len > MAX_CHARS) {
      say(world, p, 'Checkpoint too large.');
      return;
    }
    if (!rec || !Array.isArray(rec.slots)) {
      rec = { slots: [null, null, null] };
      m.set(p.id, rec);
    }
    rec.slots[slot] = { cp: clone, at: clone.time, tick: ticks(world), sig: stateHash(clone) };
    say(world, p, `Checkpoint ${slot + 1} saved.`);
    return;
  }
  const cur = rec && Array.isArray(rec.slots) ? rec.slots[slot] : null;
  if (op === 'load') {
    if (!cur || !cur.cp) {
      say(world, p, `Checkpoint ${slot + 1} empty.`);
      return;
    }
    if (!applyState(world, cur.cp)) {
      say(world, p, `Checkpoint ${slot + 1} load failed.`);
      return;
    }
    if (Number.isFinite(cur.cp.time)) cur.at = cur.cp.time;
    cur.tick = ticks(world);
    say(world, p, `Checkpoint ${slot + 1} loaded.`);
    return;
  }
  if (!cur) {
    say(world, p, `Checkpoint ${slot + 1} empty.`);
    return;
  }
  rec.slots[slot] = null;
  say(world, p, `Checkpoint ${slot + 1} cleared.`);
}

function snapshot(world, p) {
  if (!world || typeof world !== 'object') return undefined;
  const m = S.get(world);
  if (!m || !m.size) return undefined;
  const now = Number.isFinite(world.time) ? world.time : 0;
  const humans = [];
  try {
    if (world.players && typeof world.players.values === 'function') {
      for (const h of world.players.values()) if (isHuman(h)) humans.push(h);
    }
  } catch {
    return undefined;
  }
  humans.sort((a, b) => a.id - b.id);
  const pm = {};
  const union = [null, null, null];
  let rowsOut = 0;
  for (const h of humans.slice(0, CHECKPOINT.cap)) {
    const rec = m.get(h.id);
    if (!rec || !Array.isArray(rec.slots)) continue;
    let mask = 0;
    const t = [0, 0, 0];
    for (let s = 0; s < CHECKPOINT.slots; s++) {
      const sl = rec.slots[s];
      if (!liveSlot(sl, now)) continue;
      mask |= 1 << s;
      const time10 = clampInt(sl.at * 10);
      t[s] = time10;
      if (!union[s]) {
        union[s] = {
          time10,
          n: Array.isArray(sl.cp.players) ? sl.cp.players.length : 0,
          sig: Number.isInteger(sl.sig) ? sl.sig : stateHash(sl.cp),
        };
      }
    }
    if (!mask) continue;
    pm[String(h.id)] = [mask, t[0], t[1], t[2]];
    rowsOut++;
  }
  if (!rowsOut) return undefined;
  const rows = [];
  for (let s = 0; s < CHECKPOINT.slots; s++) {
    const u = union[s];
    if (u) rows.push([s, u.time10, u.n, u.sig]);
  }
  return { p: pm, s: rows };
}

function deepFreeze(v) {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v)) deepFreeze(v[k]);
  }
  return v;
}

/** Frozen copy of a saved checkpoint, or null when the slot is empty/invalid. */
export function checkpointOf(world, id, slot) {
  try {
    if (!world || typeof world !== 'object' || !slotOk(slot)) return null;
    const numId = Number(id);
    if (!Number.isFinite(numId)) return null;
    const m = S.get(world);
    const rec = m && m.get(numId);
    const sl = rec && Array.isArray(rec.slots) ? rec.slots[slot] : null;
    if (!sl || !sl.cp) return null;
    return deepFreeze(JSON.parse(JSON.stringify(sl.cp)));
  } catch {
    return null;
  }
}

function init(world) {
  if (world && typeof world === 'object') S.set(world, new Map());
}

export default { id: 'world-checkpoint', on: true, init, input, snapshot };
