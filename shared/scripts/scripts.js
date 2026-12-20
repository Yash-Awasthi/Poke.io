// Data scripts for town squares, route gates and camp edges. Pure data plus tiny pure helpers:
// no world access, no RNG, no side effects.

export const ACTION_CAP = 16;
export const TIMEOUT_S = 20;
export const CHOICE_MAX = 4;

// FNV-1a style 32-bit hash for stable labels/keys. Returns an unsigned integer in [0, 2^32).
export function hash32(str) {
  let h = 2166136261 >>> 0;
  const s = String(str ?? '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

// Per-script flag namespace, capped so flag maps stay small.
export function flagKey(sid, id) {
  return (String(sid ?? '') + ':' + String(id ?? '')).slice(0, 40);
}

function freezeRow(row) {
  const towns = row.towns === 'any' ? 'any' : Object.freeze(row.towns.slice());
  const when = Object.freeze(row.when.map(c => Object.freeze(c.slice())));
  const then = Object.freeze(
    row.then.map(a =>
      Object.freeze(
        a.map(v => {
          if (!Array.isArray(v)) return v;
          return Object.freeze(v.map(pair => (Array.isArray(pair) ? Object.freeze(pair.slice()) : pair)));
        }),
      ),
    ),
  );
  return Object.freeze({ ...row, towns, when, then });
}

// Literal content: <= 5 rows. Each row pairs a region/town radius with composable conditions
// and an ordered action list; flags and cooldowns are scoped per player and per script id.
export const SCRIPTS = Object.freeze(
  [
    {
      id: 'square-hello',
      region: 0,
      towns: 'any',
      r: 180,
      once: true,
      when: [],
      then: [
        ['say', 'Welcome to the town square.'],
        ['feed', 'A quiet square hums with life.'],
        ['flag', 'greeted'],
      ],
    },
    {
      id: 'square-bundle',
      region: 0,
      towns: 'any',
      r: 150,
      once: true,
      when: [['done', 'square-hello']],
      then: [
        ['say', 'A small bundle rests on the stones.'],
        ['orb', 'e'],
      ],
    },
    {
      id: 'camp-rest',
      region: 1,
      towns: 'any',
      r: 160,
      cooldown: 60,
      when: [],
      then: [
        ['say', 'You rest a moment by the gate.'],
        ['feed', 'The camp settles around you.'],
        ['flag', 'rested'],
      ],
    },
    {
      id: 'trail-choice',
      region: 1,
      towns: 'any',
      r: 120,
      once: true,
      when: [],
      then: [
        ['say', 'A fork splits between two trail posts.'],
        [
          'choice',
          'Which trail mark do you take?',
          [
            ['Left', 'trail-left'],
            ['Right', 'trail-right'],
          ],
        ],
        ['flag', 'marked'],
        ['feed', 'Your mark is set on the post.'],
      ],
    },
    {
      id: 'trail-blessing',
      region: 1,
      towns: 'any',
      r: 110,
      once: true,
      when: [
        ['notFlag', 'blocked'],
        ['cool', 'camp-rest'],
      ],
      then: [
        ['say', 'The trail wind feels steady here.'],
        ['feed', 'The path ahead stays clear.'],
        ['flag', 'blessed'],
      ],
    },
  ].map(freezeRow),
);

const EMPTY = Object.freeze([]);

// Scripts matching region and town, in data order. Unknown/empty inputs return the shared empty
// array without allocating.
export function scriptsFor(region, town) {
  if (!Number.isInteger(region) || region < 0) return EMPTY;
  if (typeof town !== 'string' || town.length === 0) return EMPTY;
  let out = null;
  for (const s of SCRIPTS) {
    if (s.region !== region) continue;
    if (s.towns !== 'any' && !(Array.isArray(s.towns) && s.towns.includes(town))) continue;
    if (!out) out = [];
    out.push(s);
  }
  return out || EMPTY;
}
