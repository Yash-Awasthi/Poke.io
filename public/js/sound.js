// Pure, DOM-free sound design helpers: cry pitch by evolution stage, mix normalization and gain math,
// event-to-cue routing, and cue-profile metadata. No dependencies and no runtime side effects.

/** @typedef {'music' | 'sfx' | 'cries'} MixCategory */
/** @typedef {{ music: number, sfx: number, cries: number }} Mix */
/** @typedef {'square' | 'triangle' | 'sawtooth' | 'sine' | 'pulse'} CueWave */
/** @typedef {{ at: number, hz: number, dur: number, wave: CueWave, to?: number }} CueNote */

/**
 * @typedef {object} CueEvent
 * @property {string} [k] Event kind, such as `proj`, `melee`, `ball` or `dmg`.
 * @property {number} [e] Damage effectiveness on `dmg` events: 0 immune, below 1 resisted, above 1 super effective.
 * @property {unknown} [c] Critical-hit flag on `dmg` events; truthy upgrades a neutral hit to `super`.
 * @property {number} [cb] Combo count on `dmg` events; carried for callers but ignored by routing.
 */

/**
 * @typedef {object} CueProfile
 * @property {string} kind Cue name from CUE_NAMES.
 * @property {string} family Unique family label for the cue.
 * @property {readonly CueNote[]} notes Frozen, ordered tone descriptors that make up the cue.
 * @property {readonly number[]} durations Frozen audible duration per note, in note order.
 * @property {boolean} noise Whether a hiss/noise layer belongs to the cue.
 * @property {number} minCount Minimum tone events the cue is expected to schedule (notes.length).
 */

/** Pitch multipliers for cry playback, indexed by clamped evolution stage. @type {readonly number[]} */
export const CRY_PITCH = Object.freeze([0.9, 1.0, 1.12]);
/** Highest evolution stage understood by {@link cryPitch}. */
export const MAX_CRY_STAGE = 2;
/** Default per-category mix levels. @type {Readonly<Mix>} */
export const MIX_DEFAULT = Object.freeze({ music: 1, sfx: 1, cries: 1 });
/** Persisted key for the three-channel mix. */
export const MIX_KEY = 'pokeio-mix';
/** Mix channels in canonical order. @type {readonly MixCategory[]} */
export const MIX_CATEGORIES = Object.freeze(['music', 'sfx', 'cries']);
/** Every cue name in the sound layer, including cues that callers trigger explicitly. @type {readonly string[]} */
export const CUE_NAMES = Object.freeze([
  'cast',
  'melee',
  'aoe',
  'roll',
  'beam',
  'boom',
  'self',
  'hit',
  'super',
  'orb',
  'item',
  'lvl',
  'evo',
  'ko',
  'boss',
  'resist',
  'throw',
  'shake',
  'caught',
  'breakout',
]);

/** Clamp a finite number to 0..1. */
const clamp01 = value => Math.min(1, Math.max(0, value));

/** Read one mix channel from a plain object; only real finite numbers are valid. */
function readMixValue(source, key) {
  if (source === null || typeof source !== 'object' || Array.isArray(source) || !Object.hasOwn(source, key)) return undefined;
  const value = /** @type {Record<string, unknown>} */ (source)[key];
  return typeof value === 'number' && Number.isFinite(value) ? clamp01(value) : undefined;
}

/**
 * Pitch multiplier for a cry at an evolution stage; non-numbers, non-finite values and negatives use stage 0,
 * while finite positives truncate toward zero and clamp to MAX_CRY_STAGE.
 * @param {unknown} stage
 * @returns {number}
 */
export function cryPitch(stage) {
  if (typeof stage !== 'number' || !Number.isFinite(stage) || stage < 0) return CRY_PITCH[0];
  return CRY_PITCH[Math.min(MAX_CRY_STAGE, Math.trunc(stage))];
}

/**
 * Evolution steps for a species key, walking `from` links back to the root (null, undefined or empty `from`).
 * Missing entries, broken links, non-string links and cycles anywhere in the chain return 0; valid counts clamp to 0..max.
 * @param {unknown} sp
 * @param {unknown} species
 * @param {unknown} [max=2]
 * @returns {number}
 */
export function evolutionStage(sp, species, max = 2) {
  const limit = typeof max === 'number' && Number.isFinite(max) ? Math.max(0, Math.trunc(max)) : 2;
  if (typeof sp !== 'string' || sp === '' || species === null || typeof species !== 'object') return 0;
  const table = /** @type {Record<string, unknown>} */ (species);
  const seen = new Set();
  let current = sp;
  let steps = 0;
  for (;;) {
    if (seen.has(current)) return 0;
    seen.add(current);
    if (!Object.hasOwn(table, current)) return 0;
    const entry = table[current];
    if (entry === null || typeof entry !== 'object') return 0;
    const from = /** @type {{ from?: unknown }} */ (entry).from;
    if (from === null || from === undefined || from === '') return Math.min(steps, limit);
    if (typeof from !== 'string') return 0;
    steps++;
    current = from;
  }
}

/**
 * Normalize a partial mix into a fresh `{ music, sfx, cries }` object, each finite and clamped to 0..1. Missing or
 * invalid channels use `fallback` (itself normalized against MIX_DEFAULT); arrays and non-objects contribute nothing.
 * @param {unknown} input
 * @param {unknown} [fallback=MIX_DEFAULT]
 * @returns {Mix}
 */
export function normalizeMix(input, fallback = MIX_DEFAULT) {
  /** @param {MixCategory} key */
  const pick = key => readMixValue(input, key) ?? readMixValue(fallback, key) ?? MIX_DEFAULT[key];
  return { music: pick('music'), sfx: pick('sfx'), cries: pick('cries') };
}

/**
 * Master output gain: 0 when `on` is falsy; otherwise the finite numeric volume (default 0.5) clamped to 0..1.
 * @param {unknown} on
 * @param {unknown} volume
 * @returns {number}
 */
export function masterGain(on, volume) {
  if (!on) return 0;
  return clamp01(typeof volume === 'number' && Number.isFinite(volume) ? volume : 0.5);
}

/**
 * Per-channel gains for a mix without a master factor: full scale is music 0.22, sfx 0.5, cries 0.7.
 * @param {unknown} mix
 * @returns {Mix}
 */
export function channelGains(mix) {
  const m = normalizeMix(mix);
  return { music: 0.22 * m.music, sfx: 0.5 * m.sfx, cries: 0.7 * m.cries };
}

/**
 * Cry playback level: 0.7 * normalized cries channel * clamped master, clamped to 0..1; missing or non-finite master defaults to 0.5.
 * @param {unknown} mix
 * @param {unknown} [master]
 * @returns {number}
 */
export function cryVolume(mix, master) {
  const { cries } = normalizeMix(mix);
  const level = typeof master === 'number' && Number.isFinite(master) ? clamp01(master) : 0.5;
  return clamp01(0.7 * cries * level);
}

/**
 * Route a game event to a cue name from CUE_NAMES, or null when the caller handles the kind itself.
 * proj/multi/zone/strike -> cast, aoe/quake -> aoe, self/shield/weather -> self, ball -> shake, free -> breakout, throw -> throw.
 * dmg: e === 0 -> null, e < 1 -> resist, e > 1 or truthy `c` -> super, else hit. All other kinds, including
 * prototype names and explicit caller cues, return null.
 * @param {unknown} event
 * @returns {string | null}
 */
export function cueForEvent(event) {
  if (event === null || typeof event !== 'object') return null;
  const e = /** @type {CueEvent} */ (event);
  switch (e.k) {
    case 'proj':
    case 'multi':
    case 'zone':
    case 'strike':
      return 'cast';
    case 'melee':
      return 'melee';
    case 'aoe':
    case 'quake':
      return 'aoe';
    case 'boom':
      return 'boom';
    case 'beam':
      return 'beam';
    case 'self':
    case 'shield':
    case 'weather':
      return 'self';
    case 'roll':
      return 'roll';
    case 'throw':
      return 'throw';
    case 'ball':
      return 'shake';
    case 'free':
      return 'breakout';
    case 'dmg':
      if (e.e === 0) return null;
      if (e.e < 1) return 'resist';
      if (e.e > 1 || e.c) return 'super';
      return 'hit';
    default:
      return null;
  }
}

/** Build a deeply frozen cue profile; durations mirror each note's `dur`. */
function buildProfile(kind, family, noise, notes) {
  const frozen = Object.freeze(notes.map(note => Object.freeze(note)));
  const durations = Object.freeze(frozen.map(note => note.dur));
  return Object.freeze({ kind, family, notes: frozen, durations, noise, minCount: frozen.length });
}

/**
 * Deeply frozen cue profiles keyed by every name in CUE_NAMES. Each cue has a unique family, note sequence,
 * durations and noise flag; profiles are design and test metadata only and schedule nothing themselves.
 * @type {Readonly<Record<string, CueProfile>>}
 */
export const CUE_FAMILY = Object.freeze({
  cast: buildProfile('cast', 'cast-sweep', false, [{ at: 0, hz: 880, dur: 0.12, wave: 'square', to: 440 }]),
  melee: buildProfile('melee', 'melee-swipe', true, [{ at: 0, hz: 440, dur: 0.08, wave: 'square', to: 220 }]),
  aoe: buildProfile('aoe', 'aoe-slam', true, [{ at: 0, hz: 220, dur: 0.35, wave: 'sawtooth', to: 60 }]),
  roll: buildProfile('roll', 'roll-whoosh', true, [{ at: 0, hz: 180, dur: 0.18, wave: 'triangle', to: 90 }]),
  beam: buildProfile('beam', 'beam-zap', true, [{ at: 0, hz: 880, dur: 0.35, wave: 'sawtooth', to: 220 }]),
  boom: buildProfile('boom', 'boom-blast', true, [{ at: 0, hz: 120, dur: 0.5, wave: 'sine', to: 30 }]),
  self: buildProfile('self', 'self-rise', false, [
    { at: 0, hz: 440, dur: 0.08, wave: 'square' },
    { at: 0.06, hz: 550, dur: 0.08, wave: 'square' },
    { at: 0.12, hz: 660, dur: 0.08, wave: 'square' },
  ]),
  hit: buildProfile('hit', 'hit-punch', true, [{ at: 0, hz: 220, dur: 0.1, wave: 'square', to: 80 }]),
  super: buildProfile('super', 'super-impact', true, [{ at: 0, hz: 330, dur: 0.18, wave: 'square', to: 60 }]),
  orb: buildProfile('orb', 'orb-twinkle', false, [{ at: 0, hz: 1320, dur: 0.05, wave: 'square' }]),
  item: buildProfile('item', 'item-chime', false, [
    { at: 0, hz: 988, dur: 0.12, wave: 'square' },
    { at: 0.08, hz: 1319, dur: 0.12, wave: 'square' },
  ]),
  lvl: buildProfile('lvl', 'lvl-fanfare', false, [
    { at: 0, hz: 523, dur: 0.14, wave: 'pulse' },
    { at: 0.09, hz: 659, dur: 0.14, wave: 'pulse' },
    { at: 0.18, hz: 784, dur: 0.14, wave: 'pulse' },
    { at: 0.27, hz: 1047, dur: 0.14, wave: 'pulse' },
  ]),
  evo: buildProfile('evo', 'evo-fanfare', false, [
    { at: 0, hz: 392, dur: 0.2, wave: 'pulse' },
    { at: 0.12, hz: 523, dur: 0.2, wave: 'pulse' },
    { at: 0.24, hz: 659, dur: 0.2, wave: 'pulse' },
    { at: 0.36, hz: 784, dur: 0.2, wave: 'pulse' },
    { at: 0.48, hz: 659, dur: 0.2, wave: 'pulse' },
    { at: 0.6, hz: 784, dur: 0.2, wave: 'pulse' },
    { at: 0.72, hz: 1047, dur: 0.2, wave: 'pulse' },
  ]),
  ko: buildProfile('ko', 'ko-fall', false, [{ at: 0, hz: 600, dur: 0.6, wave: 'square', to: 60 }]),
  boss: buildProfile('boss', 'boss-roar', false, [
    { at: 0, hz: 220, dur: 0.25, wave: 'sawtooth', to: 440 },
    { at: 0.3, hz: 220, dur: 0.25, wave: 'sawtooth', to: 440 },
    { at: 0.6, hz: 220, dur: 0.25, wave: 'sawtooth', to: 440 },
  ]),
  resist: buildProfile('resist', 'resist-dull', true, [{ at: 0, hz: 180, dur: 0.09, wave: 'triangle', to: 110 }]),
  throw: buildProfile('throw', 'throw-lob', true, [{ at: 0, hz: 200, dur: 0.12, wave: 'sine', to: 480 }]),
  shake: buildProfile('shake', 'shake-wobble', true, [
    { at: 0, hz: 900, dur: 0.025, wave: 'square' },
    { at: 0.08, hz: 900, dur: 0.025, wave: 'square' },
  ]),
  caught: buildProfile('caught', 'caught-fanfare', true, [
    { at: 0, hz: 523, dur: 0.14, wave: 'pulse' },
    { at: 0.07, hz: 659, dur: 0.14, wave: 'pulse' },
    { at: 0.14, hz: 784, dur: 0.14, wave: 'pulse' },
    { at: 0.21, hz: 1047, dur: 0.14, wave: 'pulse' },
    { at: 0.28, hz: 1319, dur: 0.36, wave: 'pulse' },
  ]),
  breakout: buildProfile('breakout', 'breakout-burst', true, [{ at: 0, hz: 140, dur: 0.22, wave: 'triangle', to: 55 }]),
});

/**
 * Look up a cue profile by name; unknown, null, non-string and prototype keys return null.
 * @param {unknown} kind
 * @returns {CueProfile | null}
 */
export function cueProfile(kind) {
  return typeof kind === 'string' && Object.hasOwn(CUE_FAMILY, kind) ? CUE_FAMILY[kind] : null;
}

/**
 * Feature cue aliases mapping logical scene/dialogue/idle/radio cue names onto existing CUE_NAMES entries.
 * Values are always members of CUE_NAMES; unknown or prototype keys are never consulted.
 * @type {Readonly<Record<string, string>>}
 */
export const FEATURE_CUES = Object.freeze({
  scene: 'self',
  dialogue: 'item',
  idle: 'orb',
  radio: 'cast',
  'scene-enter': 'self',
  'scene-exit': 'item',
  'line-end': 'item',
  'idle-ping': 'orb',
  'radio-open': 'cast',
  'radio-close': 'item',
});

const KIND_CUE_ALIASES = Object.freeze({ scene: 'self', dialogue: 'item', idle: 'orb', radio: 'cast' });

/**
 * Resolve a shared feature cue event to an existing CUE_NAMES cue name, or null when it names no valid cue.
 * Accepts `{ k: 'feature-cue', cue }` or the scene/dialogue/idle/radio alias kinds; prototype keys return null.
 * @param {unknown} ev
 * @returns {string | null}
 */
export function cueForFeature(ev) {
  if (ev === null || typeof ev !== 'object') return null;
  const e = /** @type {{ k?: unknown, cue?: unknown }} */ (ev);
  const k = e.k;
  if (typeof k !== 'string') return null;
  const isFeature = k === 'feature-cue';
  const isAlias = Object.hasOwn(KIND_CUE_ALIASES, k);
  if (!isFeature && !isAlias) return null;
  const raw = e.cue;
  if (raw === undefined || raw === null || raw === '') return isAlias ? KIND_CUE_ALIASES[k] : null;
  if (typeof raw !== 'string') return null;
  if (Object.hasOwn(FEATURE_CUES, raw) && typeof FEATURE_CUES[raw] === 'string') return FEATURE_CUES[raw];
  return cueProfile(raw) ? raw : null;
}

/**
 * Normalise a feature cue event into `{ cue, ty, vol }` (ty <= 16 chars, vol clamped 0..1 default 1),
 * or null when the event names no valid cue.
 * @param {unknown} ev
 * @returns {{ cue: string, ty: string, vol: number } | null}
 */
export function sanitizeFeatureCue(ev) {
  const cue = cueForFeature(ev);
  if (cue === null) return null;
  const e = /** @type {{ ty?: unknown, vol?: unknown }} */ (ev);
  const ty = typeof e.ty === 'string' ? e.ty.slice(0, 16) : '';
  const vol = typeof e.vol === 'number' && Number.isFinite(e.vol) ? clamp01(e.vol) : 1;
  return { cue, ty, vol };
}
