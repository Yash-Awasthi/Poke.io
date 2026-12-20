import { S, LERP, isObject, isFiniteNumber, getCamera } from './state.js';
import { syncWorld, readNowMs, scanKoEvents, evaluatePunch } from './pulse.js';

function applyCamera(out) {
  const cam = getCamera();
  if (!cam) {
    S.prev = 0;
    return;
  }
  if (!isFiniteNumber(cam.z) || !isFiniteNumber(out)) {
    S.prev = 0;
    return;
  }
  const delta = out / (1 - LERP) - S.prev;
  if (!isFiniteNumber(delta)) {
    S.prev = 0;
    return;
  }
  cam.z += delta;
  S.prev = out;
}

function hasSnapshotArrays(state) {
  if (!isObject(state)) return false;
  const snap = state.snap;
  if (!isObject(snap)) return false;
  if (!Array.isArray(snap.p)) return false;
  if (!Array.isArray(snap.fx)) return false;
  return true;
}

function clearOnMissingState() {
  S.prev = 0;
  S.punch = 0;
}

function onSnapshot(state, f) {
  if (!hasSnapshotArrays(state)) {
    clearOnMissingState();
    return;
  }
  const snap = state.snap;
  syncWorld(state, snap);
  const nowMs = readNowMs(state);
  const nowSec = nowMs / 1000;
  scanKoEvents(state, snap, nowMs, nowSec);
  const out = evaluatePunch(nowSec);
  applyCamera(out);
}

export { onSnapshot };
