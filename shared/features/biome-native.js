// Native biome sightings and the Lure action.
// Shared feature: thin parent shell; lookups live in parts/biome-native/lookup.js
// and stateful hooks live in parts/biome-native/hooks.js.

export { NATIVE, speciesOf, isNative } from './parts/biome-native/lookup.js';

import { init, playerTick, input, snapshot, onEvent } from './parts/biome-native/hooks.js';

export default {
  id: 'biome-native',
  on: true,
  init,
  playerTick,
  input,
  snapshot,
  onEvent,
};
