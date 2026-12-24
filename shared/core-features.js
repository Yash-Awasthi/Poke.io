// Which feature modules run in the game, and which may draw over it. The test suite runs every module:
// ?features=all in the browser or POKEIO_FEATURES=all in Node lifts both rules.

// Contradicted or duplicated by a system that is on: move-tempo punishes the repeats momentum-cast rewards,
// recast-chain is a second copy of that reward, and the last two make standing still stop poison and burn.
const CONFLICTS = ['move-tempo', 'recast-chain', 'status-clock', 'stride-ailments'];

// These need a second human, and the game is single-player.
const NEEDS_HUMANS = ['clause-duel', 'club-achievements', 'club-emblems', 'club-flair', 'crew-link', 'rival-pact', 'social-chronicle', 'spar-circuit', 'trade-offers'];

export const HELD_BACK = new Set([...CONFLICTS, ...NEEDS_HUMANS]);

// Modules allowed to draw on the HUD canvas. The rest show their state in the MORE drawer.
export const HUD_DRAW = new Set(['boss-segments', 'cvd-glyphs', 'impact-stop', 'juice-burst', 'juice-pack', 'ko-zoom-punch', 'pickup-pulse']);

// Modules allowed to draw over Pokemon. The world drawings of the rest go on the ground beneath them.
export const OVER_WORLD = new Set(['boss-segments', 'proj-glow']);

// World drawings left out: meters that ringed the player, and pulses that made every item on the ground flash.
export const NO_WORLD = new Set(['arena-grammar', 'bond-gifts', 'orb-beacon', 'pickup-pulse', 'trait-field']);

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
