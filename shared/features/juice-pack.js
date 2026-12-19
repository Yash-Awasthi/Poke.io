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
  if (!ev || ev.k !== 'dmg' || !(ev.v > 0)) return;
  if (!(ev.c === 1 || ev.e > 1)) return;
  if (!isObject(world) || !world.players || typeof world.players.get !== 'function') return;

  const q = world.players.get(ev.id);
  if (!q || q.dead) return;
  const a = world.players.get(ev.by);
  const st = stateOf(world);

  if (st.hs) {
    if (!(q.stun > 0.1)) q.stun = Math.max(q.stun || 0, 0.065);
    if (a && !a.dead && !(a.stun > 0.1)) a.stun = Math.max(a.stun || 0, 0.05);
  }

  if (st.kb && a && !a.dead && q.A?.anchor !== true) {
    const angle = Math.atan2(q.y - a.y, q.x - a.x);
    const mag = 70 * Math.max(0.2, Math.min(1.4, 4 / Math.sqrt(q.kg || 4)));
    q.kx = (q.kx || 0) + Math.cos(angle) * mag;
    q.ky = (q.ky || 0) + Math.sin(angle) * mag;
  }
}

export function playerTick(world, p, dt) {
  if (!isObject(world) || !p) return;
  const st = stateOf(world);
  if (!st.mg || p.dead || p.bot || p.wild || p.npc) return;
  if (typeof world.orbsNear !== 'function') return;
  if (!world.orbs || typeof world.orbs.has !== 'function') return;
  if (!world.og || typeof world.og.get !== 'function' || typeof world.og.set !== 'function') return;

  const hold = (Number.isFinite(p.r) ? p.r : 4) + MAGNET_HOLD;
  const maxStep = MAGNET_SPEED * Math.max(0, Number.isFinite(dt) ? dt : 0);
  const near = world.orbsNear(p.x, p.y, MAGNET_R);
  if (!near || typeof near[Symbol.iterator] !== 'function') return;

  const done = new Set();
  let scanned = 0;
  for (const o of near) {
    if (++scanned > SCAN_CAP) break;
    if (!o || done.has(o) || !Number.isFinite(o.x) || !Number.isFinite(o.y)) continue;
    if (!world.orbs.has(o.id)) continue;
    done.add(o);

    const d = Math.hypot(o.x - p.x, o.y - p.y);
    if (!(d > hold && d <= MAGNET_R)) continue;
    const step = Math.min(d - hold, maxStep);
    if (!(step > 0)) continue;

    const ux = (p.x - o.x) / d;
    const uy = (p.y - o.y) / d;
    o.x = round2(o.x + ux * step);
    o.y = round2(o.y + uy * step);

    const nk = cellKey(o.x, o.y);
    if (nk !== o.ck) {
      const old = world.og.get(o.ck);
      if (old && typeof old.delete === 'function') old.delete(o);
      let next = world.og.get(nk);
      if (!next) {
        next = new Set();
        world.og.set(nk, next);
      }
      next.add(o);
      o.ck = nk;
    }
  }
}

export function snapshot(world, p) {
  const st = stateOf(world, false);
  return { s: [st.hs ? 1 : 0, st.kb ? 1 : 0, st.mg ? 1 : 0, st.lv ? 1 : 0] };
}

export default { id: 'juice-pack', on: true, init, playerTick, input, snapshot, onEvent };
