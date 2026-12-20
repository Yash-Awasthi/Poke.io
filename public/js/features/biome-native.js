// Client HUD strip for biome natives: split into parts under
// ./parts/biome-native/. Default export is the state object S itself so
// this-bound hook calls keep resolving against the same id/hooks shape.

import { S } from './parts/biome-native/state.js';
import { onSnapshot, drawHud, keys } from './parts/biome-native/hooks.js';

Object.assign(S, { id: 'biome-native', on: true, onSnapshot, drawHud, keys });
export default S;
