// Ordered region-radio rules and actor emote mapping. Pure and deterministic: no world state, RNG or clock.

const freezeRows = rows => Object.freeze(rows.map(row => Object.freeze(row)));

export const STATIONS = Object.freeze([Object.freeze({ id: 'trail', n: 'Trail Radio' }), Object.freeze({ id: 'arena', n: 'Arena Radio' })]);

export const RULES = freezeRows([
  { st: 0, flag: 'weather', line: 'Rain sweeps the trail — duck under cover until the sky clears.' },
  { st: 0, region: 1, flag: 'site', line: 'A quiet landmark waits just off the eastern path.' },
  { st: 0, flag: 'site', line: 'Something old stirs nearby — a landmark is close at hand.' },
  { st: 0, flag: 'streak', line: 'Three wins in a row! The trail is talking about you.' },
  { st: 0, flag: 'any', line: 'Clear skies over the trail. Keep your team close.' },
  { st: 1, flag: 'boss', line: 'A powerful presence looms nearby — steady your team.' },
  { st: 1, flag: 'duel', line: 'A challenger has stepped up. The arena is watching.' },
  { st: 1, flag: 'raid', line: 'Raid horns sound across the arena — brace for company.' },
  { st: 1, flag: 'calm', line: 'The arena stands quiet — a good moment to rest and plan.' },
  { st: 1, flag: 'any', line: 'The arena floor is quiet. Sharpen your next move.' },
]);

export const EMOTES = Object.freeze(['...', '?', '♥', '!', '★', '♪']);

export function hash32(...parts) {
  let h = 2166136261 >>> 0;
  const s = parts.map(v => String(v)).join('|');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

function stationIndex(station) {
  return station === 1 || station === 'arena' ? 1 : 0;
}

export function bulletinFor(seed, station, ctx, period) {
  const st = stationIndex(station);
  const c = ctx && typeof ctx === 'object' ? ctx : {};
  const per = period ?? 0;
  for (let i = 0; i < RULES.length; i++) {
    const r = RULES[i];
    if (r.st !== st) continue;
    if (r.region != null && c.region !== r.region) continue;
    if (r.flag !== 'any' && !c[r.flag]) continue;
    return { i, text: r.line, key: st + ':' + i + ':' + per };
  }
  return null;
}

export function emoteFor(actorRow, selfId) {
  const r = actorRow;
  if (!r || typeof r !== 'object') return null;
  if (selfId != null && r.id === selfId) return null;
  if (r.d || r.dead) return null;
  const np = r.np;
  if (Array.isArray(np)) {
    if (np[3]) return 0;
    if (np[4]) return 1;
    if (np[5]) return 2;
  }
  if (r.challenge || r.challenger || r.ch || r.chT) return 3;
  if (r.b || r.boss) return 4;
  if (r.dl || r.duel) return 3;
  return null;
}
