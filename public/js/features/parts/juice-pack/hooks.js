import { ID, UI, ensureDom, readCfg, applyCfgToDom, applyDataset, getCfg, setCfg, setLastState, getDom } from './options.js';

function reflectIfVisible() {
  const d = getDom();
  if (!d || !d.box) return;
  try {
    if (d.box.hidden) return;
    const stored = readCfg();
    const sig = JSON.stringify(stored);
    if (sig === UI.lastSync) return;
    setCfg(stored);
    UI.lastSync = sig;
    applyCfgToDom();
    applyDataset();
  } catch {}
}

function noteT(state) {
  const snap = state && state.snap;
  if (!snap) return null;
  const t = Number.isFinite(snap.t) ? snap.t : 0;
  if (UI.lastT !== null && t < UI.lastT) {
    UI.syncedT = Infinity;
    UI.reset = true;
  }
  UI.lastT = t;
  return t;
}

export function onSnapshot(state, f) {
  setLastState(state || null);
  try {
    noteT(state);
  } catch {}
}

export function panel(state) {
  ensureDom();
  setLastState(state || null);
  reflectIfVisible();
  try {
    if (!state || !state.me || !state.snap || typeof state.send !== 'function') return;
    const t = noteT(state);
    if (t === null) return;
    if (UI.reset || t < UI.syncedT) {
      try {
        const c = getCfg();
        state.send({ f: ID, op: 'set', hs: c.hs, kb: c.kb, mg: c.mg, lv: c.lv });
      } catch {}
      UI.syncedT = t;
      UI.reset = false;
    }
  } catch {}
}
