// Aim look-ahead and respawn camera snap for the V3 client camera.
//
// While the local entrant is alive the camera drifts a small distance toward
// the aim direction. The drift is applied to renderer.cam.x / cam.y on top of
// the 0.25 world lerp that render.js performs each draw, so the visible camera
// settles at base + offset without touching interpolation or prediction.
// When the local entrant dies or disappears the offset is removed at once.
// When the entrant respawns the camera is initialised directly on the new
// position and zoom by clearing renderer.camInit, and the look-ahead restarts
// from zero. Reduced motion keeps the camera centred on the player.

const ID = 'aim-lookahead';
const LOOKAHEAD_PX = 22;
const LERP_KEEP = 0.25;
const LERP_GAIN = 1 - LERP_KEEP;
const EASE_RATE = 8;
const MAX_DT = 0.05;
const SETTLE_EPS = 0.01;

// Per-module tracking cache. Never contains snapshot or renderer references;
// those are resolved fresh on every hook call so spectating and hot reloads
// cannot leave stale objects behind.
const S = {
  prev: { x: 0, y: 0 },
  off: { x: 0, y: 0 },
  dead: false,
  hasDead: false,
  lastId: null,
  lastT: -1,
  acc: 0,
  lastNow: 0,
};

function isObject(value) {
  return !!value && typeof value === 'object';
}

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function clearPrev() {
  S.prev.x = 0;
  S.prev.y = 0;
}

function clearOff() {
  S.off.x = 0;
  S.off.y = 0;
}

function clearBoth() {
  clearOff();
  clearPrev();
}

function resetTracking() {
  clearBoth();
  S.dead = false;
  S.hasDead = false;
  S.lastId = null;
  S.lastT = -1;
  S.acc = 0;
  S.lastNow = 0;
}

function resetForPlayer(id, snapTime) {
  clearBoth();
  S.dead = false;
  S.hasDead = false;
  S.lastId = id;
  S.lastT = snapTime;
  S.acc = 0;
  S.lastNow = 0;
}

function resetForRewind(snapTime) {
  clearBoth();
  S.dead = false;
  S.hasDead = false;
  S.acc = 0;
  S.lastT = snapTime;
}

function rendererFromWindow() {
  try {
    const win = globalThis.window;
    if (!isObject(win)) return null;
    const host = win.__pokeio;
    if (!isObject(host)) return null;
    const renderer = host.renderer;
    return isObject(renderer) ? renderer : null;
  } catch {
    return null;
  }
}

function cameraOf(renderer) {
  if (!isObject(renderer)) return null;
  try {
    const cam = renderer.cam;
    return isObject(cam) ? cam : null;
  } catch {
    return null;
  }
}

function cameraInitialised(renderer) {
  if (!isObject(renderer)) return false;
  try {
    return renderer.camInit !== false;
  } catch {
    return false;
  }
}

function reducedMotion() {
  try {
    const doc = globalThis.document;
    if (!isObject(doc)) return false;
    const root = doc.documentElement;
    if (!isObject(root)) return false;
    const dataset = root.dataset;
    if (!isObject(dataset)) return false;
    return dataset.motion === 'reduce';
  } catch {
    return false;
  }
}

function validSnapshot(state) {
  if (!isObject(state)) return null;
  if (state.id == null) return null;
  const snap = state.snap;
  if (!isObject(snap)) return null;
  if (!Array.isArray(snap.p)) return null;
  return snap;
}

function snapTimeOf(snap) {
  if (!isObject(snap)) return 0;
  return finite(snap.t) ? snap.t : 0;
}

function localRow(snap, id) {
  if (!isObject(snap) || !Array.isArray(snap.p)) return null;
  for (let i = 0; i < snap.p.length; i++) {
    const row = snap.p[i];
    if (isObject(row) && row.id === id) return row;
  }
  return null;
}

function rowIsDead(row) {
  if (!isObject(row)) return true;
  return row.d === 1;
}

function rowAim(row) {
  if (!isObject(row) || row.d === 1) return null;
  if (!finite(row.a)) return null;
  return row.a;
}

function aimTarget(row, reduced) {
  if (reduced) return { x: 0, y: 0 };
  const angle = rowAim(row);
  if (angle == null) return { x: 0, y: 0 };
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  if (!finite(dx) || !finite(dy)) return { x: 0, y: 0 };
  return { x: dx * LOOKAHEAD_PX, y: dy * LOOKAHEAD_PX };
}

function applyAxis(cam, axis, delta) {
  if (!isObject(cam) || !finite(delta)) return false;
  if (!finite(cam[axis])) return false;
  cam[axis] += delta;
  return true;
}

// Applies the offset change to the camera before render.js runs its own lerp.
// render.js does cam += (mp - cam) * LERP_KEEP, so adding
// next / (1 - LERP_KEEP) - prev here makes the post-lerp camera equal
// base + next. Tracking prev keeps the correction non-accumulating.
function applyOffset(cam, nextX, nextY) {
  const safeX = finite(nextX) ? nextX : 0;
  const safeY = finite(nextY) ? nextY : 0;
  applyAxis(cam, 'x', safeX / LERP_GAIN - S.prev.x);
  applyAxis(cam, 'y', safeY / LERP_GAIN - S.prev.y);
  S.prev.x = safeX;
  S.prev.y = safeY;
}

function removeOffset(cam) {
  clearOff();
  applyOffset(cam, 0, 0);
  S.acc = 0;
}

function clockOf(state) {
  if (!isObject(state)) return null;
  if (!finite(state.now)) return null;
  return state.now;
}

function advanceClock(now) {
  if (now == null) return null;
  const previous = S.lastNow;
  S.lastNow = now;
  if (!finite(previous) || previous <= 0) return 0;
  let dt = (now - previous) / 1000;
  if (!Number.isFinite(dt)) return null;
  if (dt < 0) dt = 0;
  if (dt > MAX_DT) dt = MAX_DT;
  return dt;
}

function settleOffsets(target) {
  if (target.x === 0 && Math.abs(S.off.x) < SETTLE_EPS) S.off.x = 0;
  if (target.y === 0 && Math.abs(S.off.y) < SETTLE_EPS) S.off.y = 0;
}

function sanitizeOffset() {
  if (!finite(S.off.x)) S.off.x = 0;
  if (!finite(S.off.y)) S.off.y = 0;
  const magnitude = Math.hypot(S.off.x, S.off.y);
  if (!finite(magnitude)) {
    clearOff();
    return;
  }
  if (magnitude > LOOKAHEAD_PX) {
    const ratio = LOOKAHEAD_PX / magnitude;
    S.off.x *= ratio;
    S.off.y *= ratio;
  }
}

function easeToward(target, now) {
  const dt = advanceClock(now);
  if (dt == null) return false;
  S.acc += dt;
  if (dt === 0) return true;
  const k = 1 - Math.exp(-dt * EASE_RATE);
  if (!finite(k) || k <= 0) return true;
  S.off.x += (target.x - S.off.x) * k;
  S.off.y += (target.y - S.off.y) * k;
  if (!finite(S.off.x)) S.off.x = 0;
  if (!finite(S.off.y)) S.off.y = 0;
  settleOffsets(target);
  return true;
}

function handleRespawn(renderer) {
  clearBoth();
  S.acc = 0;
  // Next render.js draw sets cam.x = mp.x, cam.y = mp.y and cam.z = zt
  // directly, which is the smooth respawn snap without a long pan.
  // renderer.follow is owned by main.js spectate handling and stays untouched.
  try {
    renderer.camInit = false;
  } catch {
    // A frozen fake renderer in smoke harnesses is ignored quietly.
  }
}

function handleDead(cam) {
  removeOffset(cam);
}

function updateAliveOffset(state, row) {
  const now = clockOf(state);
  const target = aimTarget(row, false);
  const eased = easeToward(target, now);
  sanitizeOffset();
  return eased;
}

function applyAliveCamera(renderer, cam) {
  if (!cameraInitialised(renderer)) {
    // render.js overwrites cam from the local player on this draw, so the
    // offset is not present in the camera yet; prev starts again from zero.
    clearPrev();
    return;
  }
  applyOffset(cam, S.off.x, S.off.y);
}

function handleAlive(state, row, renderer, cam) {
  const now = clockOf(state);
  const reduced = reducedMotion();
  if (reduced) {
    // No look-ahead under reduced motion; drop any existing offset at once
    // so the camera stays centred on the player without easing.
    if (now != null) S.lastNow = now;
    removeOffset(cam);
    return;
  }
  updateAliveOffset(state, row);
  applyAliveCamera(renderer, cam);
}

function trackDeadState(row) {
  const deadNow = !row || rowIsDead(row);
  const wasDead = S.hasDead && S.dead;
  S.hasDead = true;
  S.dead = deadNow;
  return { deadNow, respawned: wasDead && !deadNow };
}

function syncSnapshotClock(snap, cam, id) {
  const snapTime = snapTimeOf(snap);
  if (id !== S.lastId) {
    removeOffset(cam);
    resetForPlayer(id, snapTime);
    return;
  }
  if (snapTime < S.lastT) {
    removeOffset(cam);
    resetForRewind(snapTime);
    return;
  }
  S.lastT = snapTime;
}

export function onSnapshot(state, f) {
  const snap = validSnapshot(state);
  if (!snap) {
    resetTracking();
    return;
  }
  const renderer = rendererFromWindow();
  const cam = cameraOf(renderer);
  if (!renderer || !cam) {
    resetTracking();
    return;
  }
  const id = state.id;
  syncSnapshotClock(snap, cam, id);
  const row = localRow(snap, id);
  const status = trackDeadState(row);
  if (status.respawned) {
    handleRespawn(renderer);
    return;
  }
  if (status.deadNow || !row) {
    handleDead(cam);
    return;
  }
  handleAlive(state, row, renderer, cam);
}

export default { id: ID, on: true, onSnapshot };
