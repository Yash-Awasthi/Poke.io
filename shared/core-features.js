// Which feature modules run in the game, and which may draw over it. The test suite runs every module:
// ?features=all in the browser or POKEIO_FEATURES=all in Node lifts both rules.

// Each of these changes hit damage, cooldowns or status timing on top of the others, so a fight stops being
// readable. They come back one at a time, each folded into the base combat rules instead of stacked on them.
const STACKED_COMBAT = [
  'boss-momentum',
  'comeback-mods',
  'counter-swap',
  'delayed-attacks',
  'fight-rhythm',
  'item-snatch',
  'momentum-cast',
  'move-tempo',
  'recast-chain',
  'status-clock',
  'stride-ailments',
  'training-vigour',
  'type-aptitude',
];

// These need a second human, and the game is single-player.
const NEEDS_HUMANS = ['clause-duel', 'club-achievements', 'club-emblems', 'club-flair', 'crew-link', 'rival-pact', 'social-chronicle', 'spar-circuit', 'trade-offers'];

// Forces a fight on a new player while the tutorial is open.
const INTERRUPTS = ['starter-trial'];

export const HELD_BACK = new Set([...STACKED_COMBAT, ...NEEDS_HUMANS, ...INTERRUPTS]);

// Modules allowed to draw on the HUD canvas. The rest show their state in the MORE drawer.
export const HUD_DRAW = new Set(['boss-segments', 'cvd-glyphs', 'impact-stop', 'juice-burst', 'juice-pack', 'ko-zoom-punch', 'pickup-pulse']);

// Panels allowed to float over the HUD instead of living in the drawer.
export const HUD_OVERLAYS = new Set(['feat-boss-segments']);

export function allFeatures() {
  if (globalThis.process?.env?.POKEIO_FEATURES === 'all') return true;
  try {
    return new URLSearchParams(globalThis.location?.search ?? '').get('features') === 'all';
  } catch {
    return false;
  }
}
