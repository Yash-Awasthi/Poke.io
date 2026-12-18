// Personality traits (BR-PERSONALITY, user_requirement.md item 14).
// Shared by client and server: pure ESM data and lookups with ZERO imports, no DOM or Node APIs, no host
// randomness, no clock and no mutable shared state. Keep this module small and dependency-free.

/**
 * The six personality trait ids, in display order. Frozen; never mutate.
 * @type {readonly string[]}
 */
export const TRAITS = Object.freeze(['timid', 'aggressive', 'curious', 'protective', 'bold', 'calm']);

/**
 * Display name (`n`) and effect summary (`d`) for every trait id in {@link TRAITS}, in the same order.
 * The table and its nested entries are frozen so no caller can alter the shared data. Use {@link traitInfo}
 * to obtain a caller-owned `{ id, n, d }` copy.
 * @type {Readonly<Record<string, Readonly<{ n: string, d: string }>>>}
 */
export const TRAIT_INFO = Object.freeze({
  timid: Object.freeze({ n: 'Timid', d: 'Moves faster when hurt and flees when low.' }),
  aggressive: Object.freeze({ n: 'Aggressive', d: 'Hits harder and hunts the weakest foe.' }),
  curious: Object.freeze({ n: 'Curious', d: 'Wanders toward orbs and picks them up from farther away.' }),
  protective: Object.freeze({ n: 'Protective', d: 'Takes less damage.' }),
  bold: Object.freeze({ n: 'Bold', d: 'Steadies itself: +1 crit stage when healthy.' }),
  calm: Object.freeze({ n: 'Calm', d: 'Aggros later and moves quietly.' }),
});

/**
 * Coerce a hash field to text without ever throwing. For every ordinary value this matches template-literal
 * interpolation exactly; Symbols, null-prototype objects and hostile `toString` methods resolve instead of throwing.
 * @param {any} v
 * @returns {string}
 */
const text = v => {
  try {
    return String(v);
  } catch {
    return '';
  }
};

/**
 * Pick a Pokemon's personality trait with a stateless pure hash.
 *
 * The hash key is the exact string `${seed}|${sp}|${rf || ''}|${(iv || []).join(',')}|${id || 0}`, except that a
 * non-array `iv` counts as `[]` (so null, undefined, numbers, strings and plain objects all contribute an empty
 * segment). The key is hashed with 32-bit FNV-1a: offset basis 2166136261, prime 16777619, each step
 * `hash = Math.imul(hash ^ code, 16777619) >>> 0`. The loop runs over UTF-16 code units via `String.prototype.charCodeAt`,
 * so each unit is XORed whole (values above 0xFF are not split into bytes, surrogate pairs count as two units, and no
 * Unicode normalisation is applied). The final unsigned hash modulo `TRAITS.length` selects the trait.
 *
 * Stateless and deterministic: the same arguments always give the same trait on client and server. This is a pure
 * hash and draws ZERO values from the world's main RNG (the `this.rand()` stream); it never advances or reads that
 * stream, so assigning traits leaves the existing seeded draw order untouched. It mutates neither its inputs nor any
 * export and never throws: null and undefined arguments, Symbols, objects, null-prototype objects, arrays holding
 * Symbols and revoked Proxies are all tolerated. If an input cannot be coerced at all, the key falls back to the
 * empty string, which still maps to a valid member of {@link TRAITS}.
 *
 * @param {any} seed - World seed.
 * @param {any} sp - Species id.
 * @param {any} iv - IV array (normally six numbers); any non-array counts as empty.
 * @param {any} id - Per-individual salt (respawn/extra id); falsy counts as 0, matching `id || 0`.
 * @param {any} rf - Regional form suffix; falsy counts as '', matching `rf || ''`.
 * @returns {string} One member of {@link TRAITS}.
 */
export function traitFor(seed, sp, iv, id, rf) {
  let key = '';
  try {
    key = `${text(seed)}|${text(sp)}|${text(rf || '')}|${Array.isArray(iv) ? iv.join(',') : ''}|${text(id || 0)}`;
  } catch {
    // Only hostile exotic values reach here (for example a revoked Proxy makes Array.isArray throw, or a custom
    // join returns a Symbol). Fall back to a fixed key so the function still returns a valid trait.
    key = '';
  }
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619) >>> 0;
  return TRAITS[hash % TRAITS.length];
}

/**
 * Look up a trait's display name and description with an own-property, prototype-safe check.
 *
 * Returns a fresh plain `{ id, n, d }` object owned by the caller (never the frozen internal entry, so mutating the
 * result cannot affect {@link TRAIT_INFO}). Any input that is not an own string key of `TRAIT_INFO` - null,
 * undefined, numbers, booleans, objects, Symbols, unknown strings and Object.prototype names such as `'constructor'`,
 * `'__proto__'` or `'toString'` - returns the fresh fallback `{ id: 'unknown', n: 'Unknown', d: 'No known trait.' }`.
 * Never throws and never mutates `TRAIT_INFO`.
 *
 * @param {any} tr - Candidate trait id.
 * @returns {{ id: string, n: string, d: string }} Fresh info object; `id` is `'unknown'` when `tr` is not a valid trait id.
 */
export function traitInfo(tr) {
  if (typeof tr === 'string' && Object.prototype.hasOwnProperty.call(TRAIT_INFO, tr)) {
    const info = TRAIT_INFO[tr];
    return { id: tr, n: info.n, d: info.d };
  }
  return { id: 'unknown', n: 'Unknown', d: 'No known trait.' };
}
