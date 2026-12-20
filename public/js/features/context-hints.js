// Contextual one-time hints: shows a small toast once per first-time situation,
// persisted forever in localStorage `pk_hints_v1`, throttled with a 3-item queue.

import { ID } from './parts/context-hints/data.js';
import { hasDocument } from './parts/context-hints/state.js';
import { initHints, panel } from './parts/context-hints/hooks.js';

if (hasDocument()) initHints();

export default { id: ID, on: true, panel };
