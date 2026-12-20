import { onSnapshot } from './parts/juice-burst/state.js';
import { drawWorld } from './parts/juice-burst/draw.js';

export default { id: 'juice-burst', on: true, onSnapshot, drawWorld };
