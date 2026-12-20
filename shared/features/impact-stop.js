// Shared impact-stop ledger: one composed hitstop span per world, deduped by fx event.
const S = new WeakMap();

export const STOP = Object.freeze({
  max: 0.14,
  heavy: 0.075,
  light: 0.032,
  break: 0.05,
  cooldown: 0.09,
  rowCap: 6,
});

const MODE_IDX = { compose: 0, replace: 1, off: 2 };

function getState(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return null;
  return S.get(world) || null;
}

function readOpts(world) {
  const raw = world && typeof world === 'object' && world.opts && typeof world.opts === 'object' ? world.opts.impactStop : undefined;
  if (raw === false) return { on: false, mode: 'off' };
  if (raw && typeof raw === 'object') {
    return {
      on: raw.on !== false,
      mode: raw.mode === 'replace' ? 'replace' : raw.mode === 'off' ? 'off' : 'compose',
    };
  }
  return { on: true, mode: 'compose' };
}

function init(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return;
  const cfg = readOpts(world);
  S.set(world, {
    on: cfg.on,
    mode: cfg.mode,
    left: 0,
    count: 0,
    lastAt: -Infinity,
    seen: new Map(),
    touched: false,
  });
}

function playerAt(world, ref) {
  const players = world && world.players;
  if (!players || ref == null) return undefined;
  if (typeof players.get === 'function') {
    let found = players.get(ref);
    if (!found && ref && typeof ref === 'object' && ref.id != null) found = players.get(ref.id);
    return found;
  }
  if (typeof players === 'object') {
    if (Object.prototype.hasOwnProperty.call(players, ref)) return players[ref];
    if (ref && typeof ref === 'object' && ref.id != null) {
      const id = ref.id;
      if (Object.prototype.hasOwnProperty.call(players, id)) return players[id];
    }
  }
  return undefined;
}

function isDedupeKey(key) {
  return (key && typeof key === 'object') || typeof key === 'string';
}

export function impactStopRequest(world, dur, key, src) {
  const st = getState(world);
  if (!st || !st.on || st.mode === 'off') return 0;
  if (!Number.isFinite(dur) || !(dur > 0)) return st.left;
  const d = Math.min(STOP.max, dur);
  if (isDedupeKey(key) && st.seen.has(key)) {
    // Same fx event across sources (juice-pack and impact-stop) counts once; a different
    // source may only raise the active span to the max duration, never stack it.
    if (st.seen.get(key) !== src && d > st.left) st.left = d;
    return st.left;
  }
  if (src === 'juice' && st.mode === 'replace') return 0;
  const now = world && Number.isFinite(world.time) ? world.time : 0;
  st.touched = true;
  st.left = Math.max(st.left, d);
  if (isDedupeKey(key)) st.seen.set(key, src);
  st.count++;
  st.lastAt = now;
  return st.left;
}

export function impactStopActive(world) {
  const st = getState(world);
  return !!(st && st.on && st.mode !== 'off');
}

export function impactStopLeft(world) {
  const st = getState(world);
  return st && st.left > 0 ? st.left : 0;
}

export function impactStopMode(world) {
  const st = getState(world);
  return st ? st.mode : 'compose';
}

export function impactStopAdvance(world, dt) {
  const st = getState(world);
  if (!st) return 0;
  if (Number.isFinite(dt) && dt > 0) st.left = Math.max(0, st.left - dt);
  if (st.left <= 0) {
    st.left = 0;
    st.seen.clear();
  }
  return st.left;
}

export function impactStopScale(world) {
  return impactStopLeft(world) > 0 ? 0 : 1;
}

export function impactStopState(world) {
  const st = getState(world);
  if (!st) return undefined;
  return Object.freeze({
    on: st.on,
    mode: st.mode,
    left: st.left,
    count: st.count,
    active: !!(st.on && st.mode !== 'off'),
    touched: st.touched,
  });
}

function tick(world, dt) {
  if (Number.isFinite(dt) && dt > 0) impactStopAdvance(world, dt);
}

function input(world, p, msg) {
  const st = getState(world);
  if (!st) return;
  if (!p || typeof p !== 'object' || p.dead || p.bot || p.wild || p.npc) return;
  if (!msg || typeof msg !== 'object' || msg.op !== 'set') return;

  const hasOn = Object.prototype.hasOwnProperty.call(msg, 'on');
  const hasMode = Object.prototype.hasOwnProperty.call(msg, 'mode');
  if (!hasOn && !hasMode) return;
  if (hasOn && typeof msg.on !== 'boolean') return;
  if (hasMode && msg.mode !== 'compose' && msg.mode !== 'replace' && msg.mode !== 'off') return;

  if (hasOn) st.on = msg.on;
  if (hasMode) st.mode = msg.mode;
  st.touched = true;
  if (Array.isArray(world.fx)) {
    world.fx.push({
      k: 'txt',
      id: p.id,
      s: 'Impact stop ' + (st.on ? 'on' : 'off') + ' (' + st.mode + ')',
    });
  }
}

function snapshot(world) {
  const st = getState(world);
  if (!st || !st.touched) return undefined;
  const left100 = Math.max(0, Math.min(999, Math.round(st.left * 1000)));
  const count = Math.max(0, Math.min(999, Math.round(st.count)));
  return { s: [st.on ? 1 : 0, MODE_IDX[st.mode] ?? 0, left100, count] };
}

function onEvent(world, ev) {
  if (!ev || typeof ev !== 'object') return;
  if (ev.k === 'dmg') {
    if (!(ev.v > 0)) return;
    if (!(ev.c === 1 || ev.e > 1)) return;
    const target = playerAt(world, ev.q);
    if (!target || target.dead) return;
    const dur = ev.c === 1 ? STOP.heavy * 0.8 : STOP.heavy;
    impactStopRequest(world, dur, ev, 'impact');
    return;
  }
  if (ev.k === 'break') {
    const raw = ev.dur !== undefined ? ev.dur : ev.d;
    const dur = Number.isFinite(raw) && raw > 0 ? raw : STOP.break;
    impactStopRequest(world, dur, ev, 'impact');
  }
}

export default { id: 'impact-stop', on: true, init, tick, input, snapshot, onEvent };
