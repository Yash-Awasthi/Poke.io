// Biome native client hooks: snapshot reader, HUD draw and F2 lure key.
// `this` is the parent default export object S; drawHud falls back to the
// module-level current fragment when called without a bound `this.v`.

import { setCurrent, getCurrent } from './state.js';
import { drawStrip } from './draw.js';

export function onSnapshot(state, f) {
  let v = null;
  if (state && state.snap !== null && state.id !== null && state.id !== undefined) {
    v = f?.['biome-native']?.v?.[state.id] || null;
  }
  this.v = v;
  setCurrent(v);
}

export function drawHud(ctx, state) {
  const v = this?.v ?? getCurrent();
  if (!v) return;
  drawStrip(ctx, state, v);
}

export const keys = {
  F2(state) {
    if (!state || typeof state.send !== 'function') return false;
    state.send({ f: 'biome-native', act: 'lure' });
    return true;
  },
};
