// Type-matched movesets (BR-TYPEMOVES, user_requirement.md item 4).
// Each of the 18 types teaches a fixed ladder of its own moves at fixed levels; progression.js reads this table to
// build type-matched learnsets. Pure data plus pure lookups: no imports, no DOM, no Node builtins, no side effects.
//
// Table (type: [level, moveId]):
//   normal:    [1, 'tackle'], [2, 'pound'], [4, 'quick-attack'], [5, 'scratch'], [8, 'growl'], [16, 'headbutt'], [24, 'body-slam'], [36, 'take-down']
//   fire:      [1, 'ember'], [2, 'flame-charge'], [4, 'fire-spin'], [5, 'incinerate'], [12, 'flame-wheel'], [24, 'flamethrower'], [36, 'fire-blast']
//   water:     [1, 'water-gun'], [2, 'bubble'], [3, 'aqua-jet'], [5, 'water-pulse'], [8, 'bubble-beam'], [20, 'surf'], [32, 'hydro-pump']
//   electric:  [1, 'thunder-shock'], [2, 'nuzzle'], [3, 'thunder-fang'], [5, 'charge-beam'], [8, 'spark'], [20, 'thunderbolt'], [36, 'thunder']
//   grass:     [1, 'vine-whip'], [2, 'absorb'], [3, 'mega-drain'], [5, 'bullet-seed'], [8, 'razor-leaf'], [20, 'seed-bomb'], [32, 'energy-ball']
//   ice:       [1, 'powder-snow'], [2, 'ice-shard'], [3, 'ice-ball'], [5, 'avalanche'], [8, 'icy-wind'], [20, 'ice-beam'], [36, 'blizzard']
//   fighting:  [1, 'karate-chop'], [2, 'double-kick'], [3, 'mach-punch'], [5, 'rock-smash'], [12, 'brick-break'], [24, 'aura-sphere'], [36, 'close-combat']
//   poison:    [1, 'poison-sting'], [2, 'smog'], [3, 'acid-spray'], [5, 'poison-fang'], [8, 'acid'], [20, 'sludge-bomb'], [36, 'gunk-shot']
//   ground:    [1, 'mud-slap'], [2, 'sand-tomb'], [3, 'bone-rush'], [5, 'mud-shot'], [12, 'bulldoze'], [24, 'earth-power'], [36, 'earthquake']
//   flying:    [1, 'gust'], [2, 'peck'], [3, 'dual-wingbeat'], [5, 'acrobatics'], [8, 'wing-attack'], [20, 'air-slash'], [36, 'hurricane']
//   psychic:   [1, 'confusion'], [2, 'stored-power'], [3, 'twin-beam'], [5, 'heart-stamp'], [12, 'psybeam'], [24, 'psychic'], [36, 'future-sight']
//   bug:       [1, 'struggle-bug'], [2, 'infestation'], [3, 'pin-missile'], [5, 'fury-cutter'], [8, 'bug-bite'], [20, 'x-scissor'], [36, 'megahorn']
//   rock:      [1, 'rock-throw'], [2, 'rock-blast'], [3, 'rollout'], [5, 'accelerock'], [12, 'rock-slide'], [24, 'power-gem'], [36, 'stone-edge']
//   ghost:     [1, 'lick'], [2, 'astonish'], [3, 'shadow-sneak'], [5, 'last-respects'], [12, 'shadow-punch'], [20, 'shadow-ball'], [32, 'phantom-force']
//   dragon:    [1, 'twister'], [2, 'scale-shot'], [3, 'dual-chop'], [5, 'dragon-darts'], [12, 'dragon-breath'], [24, 'dragon-pulse'], [40, 'draco-meteor']
//   dark:      [1, 'bite'], [2, 'power-trip'], [3, 'pursuit'], [5, 'payback'], [8, 'snarl'], [20, 'crunch'], [32, 'dark-pulse']
//   steel:     [1, 'metal-claw'], [2, 'bullet-punch'], [3, 'gear-grind'], [5, 'tachyon-cutter'], [10, 'magnet-bomb'], [20, 'flash-cannon'], [32, 'iron-head']
//   fairy:     [1, 'fairy-wind'], [2, 'draining-kiss'], [3, 'spirit-break'], [5, 'alluring-voice'], [8, 'disarming-voice'], [20, 'dazzling-gleam'], [32, 'moonblast']
//
// Every type has at least four damaging own-type moves at level <= 5 (power <= 80) so early sets fill four slots;
// Every type also teaches one implemented own-type status move at level 24 (normal also keeps growl at level 8);
// early entries (level <= 5) stay damaging so every set fills four damage slots from level 5.

/** @typedef {[number, string]} TutorEntry */

/** @typedef {readonly (readonly [number, string])[]} FrozenRows */

/**
 * Freeze one type's ladder so every reader shares one immutable list.
 * @param {Array<[number, string]>} rows
 * @returns {FrozenRows}
 */
const freezeRows = rows => Object.freeze(rows.map(([level, moveId]) => Object.freeze(/** @type {readonly [number, string]} */ ([level, moveId]))));

/**
 * The 18 canonical type names, in the game data's `types` order. Never mutate.
 * @type {readonly string[]}
 */
export const TYPE_NAMES = Object.freeze([
  'normal',
  'fire',
  'water',
  'electric',
  'grass',
  'ice',
  'fighting',
  'poison',
  'ground',
  'flying',
  'psychic',
  'bug',
  'rock',
  'ghost',
  'dragon',
  'dark',
  'steel',
  'fairy',
]);

/**
 * Type tutor table: canonical type name -> ascending [level, moveId] ladder of that type's own moves. Never mutate.
 * @type {Readonly<Record<string, FrozenRows>>}
 */
export const TYPE_TUTOR = Object.freeze({
  normal: freezeRows([
    [1, 'tackle'],
    [2, 'pound'],
    [4, 'quick-attack'],
    [5, 'scratch'],
    [8, 'growl'],
    [16, 'headbutt'],
    [24, 'swords-dance'],
    [24, 'body-slam'],
    [36, 'take-down'],
  ]),
  fire: freezeRows([
    [1, 'ember'],
    [2, 'flame-charge'],
    [4, 'fire-spin'],
    [5, 'incinerate'],
    [12, 'flame-wheel'],
    [24, 'sunny-day'],
    [24, 'flamethrower'],
    [36, 'fire-blast'],
  ]),
  water: freezeRows([
    [1, 'water-gun'],
    [2, 'bubble'],
    [3, 'aqua-jet'],
    [5, 'water-pulse'],
    [8, 'bubble-beam'],
    [20, 'surf'],
    [24, 'rain-dance'],
    [32, 'hydro-pump'],
  ]),
  electric: freezeRows([
    [1, 'thunder-shock'],
    [2, 'nuzzle'],
    [3, 'thunder-fang'],
    [5, 'charge-beam'],
    [8, 'spark'],
    [20, 'thunderbolt'],
    [24, 'thunder-wave'],
    [36, 'thunder'],
  ]),
  grass: freezeRows([
    [1, 'vine-whip'],
    [2, 'absorb'],
    [3, 'mega-drain'],
    [5, 'bullet-seed'],
    [8, 'razor-leaf'],
    [20, 'seed-bomb'],
    [24, 'spore'],
    [32, 'energy-ball'],
  ]),
  ice: freezeRows([
    [1, 'powder-snow'],
    [2, 'ice-shard'],
    [3, 'ice-ball'],
    [5, 'avalanche'],
    [8, 'icy-wind'],
    [20, 'ice-beam'],
    [24, 'snowscape'],
    [36, 'blizzard'],
  ]),
  fighting: freezeRows([
    [1, 'karate-chop'],
    [2, 'double-kick'],
    [3, 'mach-punch'],
    [5, 'rock-smash'],
    [12, 'brick-break'],
    [24, 'bulk-up'],
    [24, 'aura-sphere'],
    [36, 'close-combat'],
  ]),
  poison: freezeRows([
    [1, 'poison-sting'],
    [2, 'smog'],
    [3, 'acid-spray'],
    [5, 'poison-fang'],
    [8, 'acid'],
    [20, 'sludge-bomb'],
    [24, 'toxic'],
    [36, 'gunk-shot'],
  ]),
  ground: freezeRows([
    [1, 'mud-slap'],
    [2, 'sand-tomb'],
    [3, 'bone-rush'],
    [5, 'mud-shot'],
    [12, 'bulldoze'],
    [24, 'shore-up'],
    [24, 'earth-power'],
    [36, 'earthquake'],
  ]),
  flying: freezeRows([
    [1, 'gust'],
    [2, 'peck'],
    [3, 'dual-wingbeat'],
    [5, 'acrobatics'],
    [8, 'wing-attack'],
    [20, 'air-slash'],
    [24, 'roost'],
    [36, 'hurricane'],
  ]),
  psychic: freezeRows([
    [1, 'confusion'],
    [2, 'stored-power'],
    [3, 'twin-beam'],
    [5, 'heart-stamp'],
    [12, 'psybeam'],
    [24, 'calm-mind'],
    [24, 'psychic'],
    [36, 'future-sight'],
  ]),
  bug: freezeRows([
    [1, 'struggle-bug'],
    [2, 'infestation'],
    [3, 'pin-missile'],
    [5, 'fury-cutter'],
    [8, 'bug-bite'],
    [20, 'x-scissor'],
    [24, 'quiver-dance'],
    [36, 'megahorn'],
  ]),
  rock: freezeRows([
    [1, 'rock-throw'],
    [2, 'rock-blast'],
    [3, 'rollout'],
    [5, 'accelerock'],
    [12, 'rock-slide'],
    [24, 'sandstorm'],
    [24, 'power-gem'],
    [36, 'stone-edge'],
  ]),
  ghost: freezeRows([
    [1, 'lick'],
    [2, 'astonish'],
    [3, 'shadow-sneak'],
    [5, 'last-respects'],
    [12, 'shadow-punch'],
    [20, 'shadow-ball'],
    [24, 'confuse-ray'],
    [32, 'phantom-force'],
  ]),
  dragon: freezeRows([
    [1, 'twister'],
    [2, 'scale-shot'],
    [3, 'dual-chop'],
    [5, 'dragon-darts'],
    [12, 'dragon-breath'],
    [24, 'dragon-dance'],
    [24, 'dragon-pulse'],
    [40, 'draco-meteor'],
  ]),
  dark: freezeRows([
    [1, 'bite'],
    [2, 'power-trip'],
    [3, 'pursuit'],
    [5, 'payback'],
    [8, 'snarl'],
    [20, 'crunch'],
    [24, 'nasty-plot'],
    [32, 'dark-pulse'],
  ]),
  steel: freezeRows([
    [1, 'metal-claw'],
    [2, 'bullet-punch'],
    [3, 'gear-grind'],
    [5, 'tachyon-cutter'],
    [10, 'magnet-bomb'],
    [20, 'flash-cannon'],
    [24, 'iron-defense'],
    [32, 'iron-head'],
  ]),
  fairy: freezeRows([
    [1, 'fairy-wind'],
    [2, 'draining-kiss'],
    [3, 'spirit-break'],
    [5, 'alluring-voice'],
    [8, 'disarming-voice'],
    [20, 'dazzling-gleam'],
    [24, 'moonlight'],
    [32, 'moonblast'],
  ]),
});

/**
 * True when `moveType` is one of the Pokémon's `types` (exact string match).
 * A non-array `types` (null, undefined, a bare string, an object, ...) never matches.
 * @param {unknown} types
 * @param {string} moveType
 * @returns {boolean}
 */
export const isOwnType = (types, moveType) => Array.isArray(types) && types.includes(moveType);

/**
 * Every tutor move a Pokémon with the given `types` can know at or below `lvl`, earliest first.
 * Unknown type names (including Object.prototype keys such as 'toString' or 'constructor') are skipped; duplicate
 * type names and duplicate move ids are collapsed to their first occurrence in sorted order; non-finite or negative
 * levels yield nothing. Pure: the table is never mutated and every call returns fresh [level, moveId] tuples.
 * @param {unknown} types
 * @param {number} lvl
 * @returns {TutorEntry[]}
 */
export const tutorEntries = (types, lvl) => {
  if (!Array.isArray(types)) return [];
  const max = Number.isFinite(lvl) ? lvl : 0;
  /** @type {{ level: number, order: number, moveId: string }[]} */
  const candidates = [];
  let order = 0;
  for (const type of types) {
    if (typeof type !== 'string' || !Object.hasOwn(TYPE_TUTOR, type)) continue;
    for (const [level, moveId] of TYPE_TUTOR[type]) {
      const idx = order++;
      if (level <= max) candidates.push({ level, order: idx, moveId });
    }
  }
  candidates.sort((a, b) => a.level - b.level || a.order - b.order);
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {TutorEntry[]} */
  const out = [];
  for (const { level, moveId } of candidates) {
    if (seen.has(moveId)) continue;
    seen.add(moveId);
    out.push([level, moveId]);
  }
  return out;
};

/**
 * Tutor moves available exactly at `lvl`, in the same deduplicated order as `tutorEntries`.
 * Non-finite and non-integer levels yield nothing. Returns fresh [level, moveId] tuples.
 * @param {unknown} types
 * @param {number} lvl
 * @returns {TutorEntry[]}
 */
export const tutorAtLevel = (types, lvl) => {
  const want = Number.isFinite(lvl) ? lvl : 0;
  return tutorEntries(types, want).filter(([level]) => level === want);
};
