// Clubs with collective goals (user_requirement.md item 29 / BR-CLUBS).
// Pure module: no DOM, clocks or world RNG. A club is chosen in the browser profile; three
// collective goals per club read existing profile totals and pay one Rare Candy once each.

export const CLUBS = Object.freeze([
  Object.freeze({
    id: 'trailblazers',
    n: 'Trailblazers',
    motto: 'Every road is a promise.',
    goals: Object.freeze([
      Object.freeze({ k: 'badges', label: 'Earn 2 gym badges', need: 2 }),
      Object.freeze({ k: 'trails', label: 'Finish 2 Trail Chapters', need: 2 }),
      Object.freeze({ k: 'champs', label: 'Conquer 1 league', need: 1 }),
    ]),
  }),
  Object.freeze({
    id: 'collectors',
    n: "Collectors' Circle",
    motto: 'Nothing lost, everything kept.',
    goals: Object.freeze([
      Object.freeze({ k: 'catches', label: 'Catch 25 Pokemon', need: 25 }),
      Object.freeze({ k: 'shinies', label: 'Unlock a shiny Pokemon', need: 1 }),
      Object.freeze({ k: 'wins', label: 'Win 10 duels or battles', need: 10 }),
    ]),
  }),
  Object.freeze({
    id: 'iron-league',
    n: 'Iron League',
    motto: 'Stronger every round.',
    goals: Object.freeze([
      Object.freeze({ k: 'kos', label: 'Knock out 100 Pokemon', need: 100 }),
      Object.freeze({ k: 'wins', label: 'Win 15 duels or battles', need: 15 }),
      Object.freeze({ k: 'raids', label: 'Clear 3 legendary raids', need: 3 }),
    ]),
  }),
  Object.freeze({
    id: 'horizon',
    n: 'Horizon Club',
    motto: 'One more ridge.',
    goals: Object.freeze([
      Object.freeze({ k: 'catches', label: 'Catch 40 Pokemon', need: 40 }),
      Object.freeze({ k: 'badges', label: 'Earn 5 gym badges', need: 5 }),
      Object.freeze({ k: 'champs', label: 'Conquer 2 leagues', need: 2 }),
    ]),
  }),
]);

export const CLUB_RULE =
  'Join one of four clubs in the Journey panel. Each club has three collective goals tracked from your profile totals (badges, Trail Chapters, league titles, catches, shiny unlocks, wins, KOs or raids); finishing a goal pays one Rare Candy once while you are alive. You can switch clubs at any time and keep every goal already claimed.';

export const CLUB_FEED = Object.freeze({
  joined(name, motto) {
    return `Joined ${name}: ${motto}`;
  },
  left() {
    return 'Left the club.';
  },
  claim(name, label) {
    return `${name} club goal complete: ${label}!`;
  },
});

const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const num = v => (Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);

/** Club definition by id, or null for unknown/non-string ids. */
export function clubFor(id) {
  return typeof id === 'string' ? CLUBS.find(c => c.id === id) || null : null;
}

/** Sanitize a saved clubs ledger: canonical active id and 3-bit claimed masks per known club. */
export function clubDefaults(saved) {
  const out = { club: '', claimed: {} };
  if (!isPlain(saved)) return out;
  if (typeof saved.club === 'string' && clubFor(saved.club)) out.club = saved.club;
  const src = isPlain(saved.claimed) ? saved.claimed : {};
  for (const c of CLUBS) {
    if (!Object.hasOwn(src, c.id)) continue;
    const arr = src[c.id];
    if (!Array.isArray(arr)) continue;
    out.claimed[c.id] = c.goals.map((_, i) => (arr[i] === 1 || arr[i] === true ? 1 : 0));
  }
  return out;
}

/** Profile totals used by club goals: badges, champs, trails, catches, shinies, kos, wins, raids. */
export function clubStats(profile) {
  const p = isPlain(profile) ? profile : {};
  let badges = 0,
    champs = 0,
    trails = 0,
    catches = 0;
  const shinyRoots = new Set();
  if (isPlain(p.badges)) {
    for (const k of Object.keys(p.badges)) {
      const arr = p.badges[k];
      if (Array.isArray(arr)) badges += arr.length;
    }
  }
  if (isPlain(p.champs)) for (const k of Object.keys(p.champs)) champs += num(p.champs[k]);
  if (isPlain(p.questlines)) {
    for (const k of Object.keys(p.questlines)) {
      const q = p.questlines[k];
      if (isPlain(q) && (q.claimed === 1 || q.claimed === true)) trails++;
    }
  }
  if (isPlain(p.caught)) for (const k of Object.keys(p.caught)) catches += num(p.caught[k]);
  if (isPlain(p.shiny)) for (const k of Object.keys(p.shiny)) if (p.shiny[k] === 1 || p.shiny[k] === true) shinyRoots.add(k);
  if (isPlain(p.lines)) for (const k of Object.keys(p.lines)) if (num(p.lines[k]) >= 10) shinyRoots.add(k);
  return {
    badges,
    champs,
    trails,
    catches,
    shinies: shinyRoots.size,
    kos: num(p.kos),
    wins: num(p.wins),
    raids: num(p.raids),
  };
}

function ensureClaimed(ledger, id) {
  if (!isPlain(ledger.claimed)) ledger.claimed = {};
  if (!Array.isArray(ledger.claimed[id])) ledger.claimed[id] = [0, 0, 0];
  return ledger.claimed[id];
}

/** Read-only progress for the active club, or null when no valid club is joined. */
export function clubProgress(ledger, profile) {
  const l = isPlain(ledger) ? ledger : {};
  const def = clubFor(l.club);
  if (!def) return null;
  const stats = clubStats(profile);
  const mask = isPlain(l.claimed) && Array.isArray(l.claimed[def.id]) ? l.claimed[def.id] : [];
  const goals = def.goals.map((g, i) => {
    const raw = stats[g.k];
    const have = Math.min(g.need, Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0);
    return { k: g.k, label: g.label, need: g.need, have, done: have >= g.need, claimed: mask[i] === 1 || mask[i] === true };
  });
  const done = goals.filter(g => g.done).length;
  return { id: def.id, name: def.n, motto: def.motto, goals, done, total: def.goals.length, complete: done >= def.goals.length };
}

/** Join or switch to a club; returns true when accepted, false for unknown ids or non-plain ledgers. */
export function clubJoin(ledger, id) {
  if (!isPlain(ledger)) return false;
  const def = clubFor(id);
  if (!def) return false;
  ledger.club = id;
  ensureClaimed(ledger, id);
  return true;
}

/** Leave the active club; claimed masks are kept for future re-joining. */
export function clubLeave(ledger) {
  if (!isPlain(ledger)) return false;
  ledger.club = '';
  return true;
}

/** Mark one goal of the active club claimed once; returns true only on the first claim of a completed goal. */
export function clubClaim(ledger, index, profile) {
  if (!isPlain(ledger)) return false;
  const def = clubFor(ledger.club);
  if (!def) return false;
  if (!Number.isInteger(index) || index < 0 || index >= def.goals.length) return false;
  const p = clubProgress(ledger, profile);
  if (!p) return false;
  const g = p.goals[index];
  if (!g || !g.done || g.claimed) return false;
  const mask = ensureClaimed(ledger, def.id);
  if (mask[index] === 1 || mask[index] === true) return false;
  mask[index] = 1;
  return true;
}
