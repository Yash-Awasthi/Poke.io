// Decides which world events the player gets to see. Rivals fight and level constantly; their numbers, level-ups and
// feed lines only bury the player's own fight.

const PERSONAL = new Set(['txt', 'dmg', 'lvl', 'evo', 'form', 'stat']);
const LABEL_MAX = 24;

/** True when a floating effect belongs to the player, was caused by them, or is status text on the foe they are fighting. */
export function concernsMe(e, meId, focusId = 0) {
  if (meId === undefined || !PERSONAL.has(e.k)) return true;
  if (e.id === meId || e.by === meId) return true;
  return e.id === focusId && focusId !== 0 && e.by === undefined && (e.k === 'txt' || e.k === 'stat');
}

/** Long text would cover the player's Pokemon: returns the line for the feed, '' to drop it, or null to float it as usual. */
export function routeText(e, meId) {
  if (e.k !== 'txt' || typeof e.s !== 'string' || e.s.length <= LABEL_MAX) return null;
  if (e.id !== meId || e.s.startsWith('Data audit')) return '';
  return e.s;
}

/** False for a feed line about another trainer, or about a region the player is not in. Boss news always passes. */
export function feedConcernsMe(e, players, meId, here = '', regions = []) {
  if (e.boss || meId === undefined || typeof e.s !== 'string') return true;
  const mine = players.get(meId)?.n;
  if (mine && e.s.includes(mine)) return true;
  if (/ geyser blasted out /.test(e.s)) return false;
  if (here && regions.some(n => n !== here && e.s.startsWith(n + ': '))) return false;
  for (const p of players.values()) if (p.bt && p.n && e.s.includes(p.n)) return false;
  return !/^Wild .+ KO'd /.test(e.s);
}
