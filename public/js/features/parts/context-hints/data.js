// Contextual one-time hints: shows a small toast once per first-time situation,
// persisted forever in localStorage `pk_hints_v1`, throttled with a 3-item queue.

export const ID = 'context-hints';
export const STORE_KEY = 'pk_hints_v1';
export const CHECK_MS = 450;
export const SHOW_MS = 6000;
export const GAP_MS = 9000;
export const QUEUE_MAX = 3;

export const HINTS = Object.freeze([
  Object.freeze({ id: 'points', text: 'You have stat points - press 5-0 to spend them.' }),
  Object.freeze({ id: 'party', text: 'Press R to swap your active partner.' }),
  Object.freeze({
    id: 'wild',
    text: 'Hold C (or touch CATCH) then attack a wild Pokémon to start a duel and catch it.',
  }),
  Object.freeze({
    id: 'lowhp',
    text: 'Low HP - back off and press Q to dodge, or step into a Pokémon Center in town to heal.',
  }),
  Object.freeze({ id: 'trainer', text: 'A gym leader or trainer is nearby - press G to challenge.' }),
  Object.freeze({
    id: 'town',
    text: 'Pokémon Centers in towns heal your whole party while you stand in them.',
  }),
  Object.freeze({
    id: 'duel',
    text: 'Win the duel to catch the wild Pokémon - move, dodge and attack in the ring.',
  }),
]);

export const HINT_BY_ID = Object.freeze(Object.fromEntries(HINTS.map(h => [h.id, h])));
export const HINT_IDS = new Set(HINTS.map(h => h.id));

let nearRowImpl = () => false;
export function setNearRow(fn) {
  if (typeof fn === 'function') nearRowImpl = fn;
}

export const CHECK = {
  points(state) {
    return Number(state.me.pts) > 0 && !state.me.dead;
  },
  party(state) {
    return Array.isArray(state.me.party) && state.me.party.length > 1;
  },
  wild(state, mineRow, rows) {
    return nearRowImpl(rows, mineRow, q => q.w === 1 && !q.d, 260);
  },
  lowhp(state, mineRow) {
    return !!mineRow && !mineRow.d && Number.isFinite(mineRow.mh) && mineRow.mh > 0 && Number.isFinite(mineRow.hp) && mineRow.hp / mineRow.mh < 0.35;
  },
  trainer(state, mineRow, rows) {
    return nearRowImpl(rows, mineRow, q => Array.isArray(q.np) && !q.np[3] && !q.np[4], 300);
  },
  town(state) {
    return typeof state.me.town === 'string' && state.me.town.length > 0;
  },
  duel(state, mineRow) {
    return !!(state.me.duel || (mineRow && mineRow.dl));
  },
};
