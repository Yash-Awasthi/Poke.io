import { impactOnEvent } from './parts/juice-pack/impact.js';
import { magnetPlayerTick } from './parts/juice-pack/magnet.js';
// Juice pack simulation: hit-stop, heavy-hit knockback accent, pickup magnet and burst flag.
const CELL = 512;
const KEYS = Object.freeze(['hs', 'kb', 'mg', 'lv']);
const MAGNET_R = 110;
const MAGNET_HOLD = 14;
const MAGNET_SPEED = 190;
const SCAN_CAP = 64;

const S = new WeakMap();

function defaults() {
  return { hs: true, kb: true, mg: true, lv: true };
}

function isObject(v) {
  return (typeof v === 'object' && v !== null) || typeof v === 'function';
}

function stateOf(world, create = true) {
  if (!isObject(world)) return defaults();
  let st = S.get(world);
  if (!st && create) {
    st = defaults();
    S.set(world, st);
  }
  return st || defaults();
}

function cellKey(x, y) {
  return ((x / CELL) | 0) * 1000 + ((y / CELL) | 0);
}

function round2(v) {
  return Math.round(v * 100) / 100;
}

export function init(world) {
  if (!isObject(world)) return;
  S.set(world, defaults());
}

export function input(world, p, msg) {
  try {
    if (!isObject(world) || !isObject(msg) || msg.op !== 'set') return;
    const st = stateOf(world);
    for (const k of KEYS) {
      if (typeof msg[k] === 'boolean') st[k] = msg[k];
    }
  } catch {}
}

export function onEvent(world, ev) {
  impactOnEvent(world, ev, stateOf, isObject);
}

export function playerTick(world, p, dt) {
  magnetPlayerTick(world, p, dt, { stateOf, isObject, MAGNET_R, MAGNET_HOLD, MAGNET_SPEED, SCAN_CAP, cellKey, round2 });
}

export function snapshot(world, p) {
  const st = stateOf(world, false);
  return { s: [st.hs ? 1 : 0, st.kb ? 1 : 0, st.mg ? 1 : 0, st.lv ? 1 : 0] };
}

export default { id: 'juice-pack', on: true, init, playerTick, input, snapshot, onEvent };
