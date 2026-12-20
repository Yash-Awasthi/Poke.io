// Move Depth one-time world.moveScore wrapper installation.

import { installed, S, moveAt } from './state.js';
import { statusScore } from './status-score.js';

/**
 * Wrap `world.moveScore` once per world. Does nothing when the world is
 * missing, has no callable `moveScore`, or was already wrapped.
 * @param {any} world
 * @returns {boolean} true when the wrapper was installed
 */
export function install(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return false;
  if (typeof world.moveScore !== 'function' || installed.has(world)) return false;
  const orig = world.moveScore;
  const wrapper = function moveScore(pk, mv) {
    const self = this && this.d ? this : world;
    const m = moveAt(self, mv);
    if (!m) return 0;
    if (m.c !== 'status') return orig.call(self, pk, mv);
    return statusScore(pk, m, mv);
  };
  world.moveScore = wrapper;
  installed.add(world);
  S.set(world, { orig });
  return true;
}

/**
 * Feature init hook: install the move scorer on the world instance.
 * @param {any} world
 */
export function init(world) {
  install(world);
}
