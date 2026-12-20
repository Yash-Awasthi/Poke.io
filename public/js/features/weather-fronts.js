// Weather front visuals: world tint discs with drifting particles and a top-left HUD strip.
// Reads the shared weather-fronts fragment; sends only the forecast action from the Period key.

import { ID } from './parts/weather-fronts/state.js';
import { onSnapshot, drawWorld, drawHud, keys } from './parts/weather-fronts/hooks.js';

export default {
  id: ID,
  on: true,
  fr: [],
  v: null,
  onSnapshot,
  drawWorld,
  drawHud,
  keys,
};
