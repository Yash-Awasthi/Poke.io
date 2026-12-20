// Client feature: trait field (BR-PERSONALITY, user_requirement.md item 14).
// Shows the local mon's personality trait and spark progress in the world, HUD and DOM panel on top of
// the shared feature fragment `snap.f['trait-field']`. Every hook tolerates attract/spectator state
// (null snap, me or id) and never sends input outside the Semicolon key handler.
import { TRAITS, traitInfo } from '/shared/personality.js';

export { traitInfo };

export const MAX_SPARK = 30;
export const SEGMENT_SPARK = 10;
export const SEGMENTS = 3;
export const SEG_DEG = 100;
export const GAP_DEG = 20;
export const RING_OFFSET = 14;
export const HALO_OFFSET = 20;
export const KINDRED_RANGE = 260;
export const KINDRED_CAP = 12;
export const KINDRED_GAP = 10;
export const DASH_ON = 6;
export const DASH_OFF = 6;
export const PANEL_ID = 'feat-trait-field';
export const SPECTATE_TEXT = 'Trait field: spectating';
export const HUD_X = 12;
export const HUD_W = 220;
export const HUD_H = 22;
export const HUD_BOTTOM = 72;
export const HUD_RADIUS = 4;
export const HUD_PAD = 8;
export const BAR_OFFSET_X = 6;
export const BAR_OFFSET_Y = 4;
export const BAR_W = 208;
export const BAR_H = 6;
export const BAR_RADIUS = 3;
export const DEG = Math.PI / 180;
export const TAU = Math.PI * 2;
export const START_DEG = -90;

// Module-level cache shared by the hooks: onSnapshot owns derived values, draw/panel only read them.
export const UI = { world: null, t: -Infinity, id: null, row: null, spark: 0, mastered: false, trait: null, html: '', el: null };

/** Coerce a value to a finite number without ever throwing. */
export function finite(v, fallback = 0) {
  let n;
  try {
    n = Number(v);
  } catch {
    return fallback;
  }
  return Number.isFinite(n) ? n : fallback;
}

/** Clamp a spark count to the 0..30 display range. */
export function clampSpark(v) {
  const n = Math.floor(finite(v, MAX_SPARK));
  if (n < 0) return 0;
  if (n > MAX_SPARK) return MAX_SPARK;
  return n;
}

/** Validate a trait id against the shared TRAITS list; unknown or non-string values become null. */
export function validTraitId(tr) {
  return typeof tr === 'string' && TRAITS.includes(tr) ? tr : null;
}

/** Map a fragment trait index to its TRAITS entry; negative or out-of-range indexes become null. */
export function traitFromIndex(idx) {
  const i = Number(idx);
  if (!Number.isInteger(i) || i < 0 || i >= TRAITS.length) return null;
  return TRAITS[i] || null;
}

/** Resolve the active trait id from the cached row, falling back to the local mon's own trait. */
export function activeTrait(state) {
  if (UI.trait) return UI.trait;
  return validTraitId(state?.me?.tr);
}

/** Spark value that belongs to the given local id; zero when the cache is for another id. */
export function sparkFor(state) {
  return UI.id === state?.id ? UI.spark : 0;
}

/** Mastered flag that belongs to the given local id; false when the cache is for another id. */
export function masteredFor(state) {
  return UI.id === state?.id && UI.mastered === true;
}

/** Clear every derived value when the world resets or the local player id changes. */
export function resetDerived(id, t) {
  UI.id = id ?? null;
  UI.t = t;
  UI.row = null;
  UI.spark = 0;
  UI.mastered = false;
  UI.trait = null;
  UI.html = '';
}

/**
 * Find the local player's row in the shared feature fragment.
 * Returns `{ spark, mastered, trait }`; missing fragments yield zeros and the local mon's trait.
 */
export function readFragment(state, f) {
  const id = state?.id ?? null;
  const meTrait = validTraitId(state?.me?.tr);
  const source = f && typeof f === 'object' ? f : state?.f;
  const frag = source && typeof source === 'object' ? source['trait-field'] : null;
  const rows = frag && Array.isArray(frag.r) ? frag.r : null;
  if (!rows) return { row: null, spark: 0, mastered: false, trait: meTrait };
  let row = null;
  if (id != null) {
    for (let i = 0; i < rows.length; i++) {
      const entry = rows[i];
      if (Array.isArray(entry) && entry[0] === id) {
        row = entry;
        break;
      }
    }
  }
  if (!row) return { row: null, spark: 0, mastered: false, trait: meTrait };
  const trait = traitFromIndex(row[3]);
  return {
    row,
    spark: clampSpark(row[1]),
    mastered: row[2] === true || row[2] === 1,
    trait,
  };
}

/** Snapshot hook: reset on a new world or id, then cache the local row's spark, mastery and trait. */
export function onSnapshot(state, f) {
  const snap = state?.snap;
  const id = state?.id ?? null;
  const rawT = snap?.t;
  const t = Number.isFinite(rawT) ? rawT : UI.id === id ? UI.t : 0;
  if (UI.id !== id || t < UI.t) resetDerived(id, t);
  UI.id = id;
  UI.t = t;
  const next = readFragment(state, f);
  UI.row = next.row;
  UI.spark = next.spark;
  UI.mastered = next.mastered;
  UI.trait = next.trait;
}
