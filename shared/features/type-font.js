import { init, input, snapshot } from './parts/type-font/hooks.js';

export * from './parts/type-font/geom.js';
export { stateOf, init, rowOf, input, snapshot } from './parts/type-font/hooks.js';

export default { id: 'type-font', on: true, init, input, snapshot };
