// Parent shell for the move-tags feature. Parts live in parts/move-tags/ and
// never import this file: tutor <- row <- snapshot <- parent.
import { snapshot } from './parts/move-tags/snapshot.js';
import { HUMANS_MAX, SLOTS, TYPE_MAX, TUTOR_CACHE_MAX, buildTutorSet, tagMove } from './parts/move-tags/tutor.js';

export { HUMANS_MAX, SLOTS, TYPE_MAX, TUTOR_CACHE_MAX, buildTutorSet, tagMove, snapshot };

export default { id: 'move-tags', on: true, snapshot };
