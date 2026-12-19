// Field weathers (BR-6, user_requirement.md item 7): world-level weather state with real gameplay effects.
// Pure data and lookups: no imports, no DOM, no randomness, no clocks, no mutation.
// Weather moves and weather abilities set one field weather shared by every entity; regional sky still applies
// when no field weather overrides it. Effects: type boosts/penalties, speed changes, hazard chip, terrain heal
// and status blocking.

export const FIELD_WEATHER = Object.freeze({
  time: 20,
  abilityTime: 20,
  kindOfType: Object.freeze({
    water: 'rain',
    fire: 'sun',
    rock: 'sand',
    ice: 'snow',
    electric: 'electric',
    grass: 'grassy',
    psychic: 'psychic',
    fairy: 'misty',
  }),
  typeOfKind: Object.freeze({
    rain: 'water',
    sun: 'fire',
    sand: 'rock',
    snow: 'ice',
    electric: 'electric',
    grassy: 'grass',
    psychic: 'psychic',
    misty: 'fairy',
  }),
  skyKind: Object.freeze({ rain: 'rain', sun: 'sun', sand: 'sand', snow: 'snow', hail: 'snow' }),
  kinds: Object.freeze({
    rain: Object.freeze({
      label: 'Rain',
      boost: Object.freeze({ water: 1.5, fire: 0.5 }),
      speed: null,
      hazard: null,
      heal: 0,
      block: null,
      dragon: 1,
    }),
    sun: Object.freeze({
      label: 'Harsh sun',
      boost: Object.freeze({ fire: 1.5, water: 0.5 }),
      speed: null,
      hazard: null,
      heal: 0,
      block: null,
      dragon: 1,
    }),
    sand: Object.freeze({
      label: 'Sandstorm',
      boost: Object.freeze({ rock: 1.3, ground: 1.1, steel: 1.1 }),
      speed: Object.freeze({ mul: 0.9, exempt: Object.freeze(['rock', 'ground', 'steel']) }),
      hazard: Object.freeze({ chip: 1 / 16, exempt: Object.freeze(['rock', 'ground', 'steel']) }),
      heal: 0,
      block: null,
      dragon: 1,
    }),
    snow: Object.freeze({
      label: 'Snow',
      boost: Object.freeze({ ice: 1.3 }),
      speed: Object.freeze({ mul: 0.9, exempt: Object.freeze(['ice']) }),
      hazard: Object.freeze({ chip: 1 / 16, exempt: Object.freeze(['ice']) }),
      heal: 0,
      block: null,
      dragon: 1,
    }),
    electric: Object.freeze({
      label: 'Electric Terrain',
      boost: Object.freeze({ electric: 1.3 }),
      speed: null,
      hazard: null,
      heal: 0,
      block: Object.freeze(['sleep']),
      dragon: 1,
    }),
    grassy: Object.freeze({
      label: 'Grassy Terrain',
      boost: Object.freeze({ grass: 1.3 }),
      speed: null,
      hazard: null,
      heal: 1 / 16,
      block: null,
      dragon: 1,
    }),
    psychic: Object.freeze({
      label: 'Psychic Terrain',
      boost: Object.freeze({ psychic: 1.3 }),
      speed: null,
      hazard: null,
      heal: 0,
      block: Object.freeze(['confusion']),
      dragon: 1,
    }),
    misty: Object.freeze({
      label: 'Misty Terrain',
      boost: Object.freeze({ fairy: 1.3 }),
      speed: null,
      hazard: null,
      heal: 0,
      block: Object.freeze(['burn', 'poison', 'paralysis', 'sleep', 'freeze', 'confusion']),
      dragon: 0.5,
    }),
  }),
});

export const FIELD_WEATHER_RULE = 'Weather moves and weather abilities set one field weather that boosts or weakens move types, changes speed, chips or heals grounded Pokemon and blocks statuses.';

/** Resolve a weather kind from either a kind ('rain') or a type ('water'); null when unknown. */
export function weatherKind(v) {
  if (typeof v !== 'string') return null;
  if (Object.hasOwn(FIELD_WEATHER.kinds, v)) return v;
  return Object.hasOwn(FIELD_WEATHER.kindOfType, v) ? FIELD_WEATHER.kindOfType[v] : null;
}

/** Canonical boost type for a weather kind ('rain' -> 'water'), or null when unknown. */
export function weatherType(kind) {
  const k = weatherKind(kind);
  return k ? FIELD_WEATHER.typeOfKind[k] : null;
}

/** Move-type multiplier for a field weather kind; 1 when unknown or unaffected. */
export function fieldBoost(kind, type) {
  const k = weatherKind(kind);
  if (!k || typeof type !== 'string') return 1;
  return FIELD_WEATHER.kinds[k].boost[type] ?? 1;
}

/** Map a regional sky id to a weather kind, or null when the sky is neutral. */
export function skyWeatherKind(sky) {
  return typeof sky === 'string' && Object.hasOwn(FIELD_WEATHER.skyKind, sky) ? FIELD_WEATHER.skyKind[sky] : null;
}

/** Speed multiplier from field weather for a set of defender types. */
export function weatherSpeedMul(kind, types = []) {
  const k = weatherKind(kind);
  const sp = k ? FIELD_WEATHER.kinds[k].speed : null;
  if (!sp) return 1;
  const ts = Array.isArray(types) ? types : [];
  return sp.exempt.some(t => ts.includes(t)) ? 1 : sp.mul;
}

/** Hazard chip fraction of max HP per second; 0 for immune types and Magic Guard. */
export function weatherHazardChip(kind, types = [], magicGuard = false) {
  if (magicGuard) return 0;
  const k = weatherKind(kind);
  const hz = k ? FIELD_WEATHER.kinds[k].hazard : null;
  if (!hz) return 0;
  const ts = Array.isArray(types) ? types : [];
  return hz.exempt.some(t => ts.includes(t)) ? 0 : hz.chip;
}

/** Heal fraction of max HP per second from terrain weather (0 when none). */
export function weatherHeal(kind) {
  const k = weatherKind(kind);
  return k ? FIELD_WEATHER.kinds[k].heal || 0 : 0;
}

/** Whether a terrain weather blocks an ailment. */
export function weatherBlocks(kind, ail) {
  const k = weatherKind(kind);
  const block = k ? FIELD_WEATHER.kinds[k].block : null;
  return !!block && block.includes(ail);
}

/** Incoming damage multiplier for a move type from terrain weather (Misty resists Dragon). */
export function weatherTakenMul(kind, type) {
  const k = weatherKind(kind);
  if (!k || typeof type !== 'string') return 1;
  return type === 'dragon' ? (FIELD_WEATHER.kinds[k].dragon ?? 1) : 1;
}
