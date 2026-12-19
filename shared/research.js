// BR-EGGS-b (user_requirement.md item 16): deterministic daily research.
// Three tasks per UTC day (hatch, walk, duel) from dailySeed + LCG, each paying one egg request.
// Pure: no DOM, no clocks beyond the passed/stated date, no nondeterministic RNG, no stored RNG state.
import { dailySeed, dayKey } from './daily.js';

export const RESEARCH = Object.freeze({
  count: 3,
  kinds: Object.freeze(['hatch', 'walk', 'duel']),
  reward: 'egg',
  hatchNeed: 1,
  walkMin: 300,
  walkMax: 900,
  duelMin: 1,
  duelMax: 2,
  jumpMax: 800, // single frame deltas above this are teleports and ignored for walk tasks
});

export const RESEARCH_RULE = 'Every UTC day brings three research tasks (hatch an egg, walk, and win a friendly duel). Each task pays one Pokemon Egg once; progress resets at midnight UTC.';

/** Short human title for a research task (no progress suffix). */
export function researchTitle(task) {
  if (!task || typeof task !== 'object') return '';
  const need = Number.isFinite(task.need) ? task.need : 0;
  return task.k === 'hatch' ? 'Hatch an egg' : task.k === 'walk' ? `Walk ${need} px` : `Win ${need} friendly duel${need === 1 ? '' : 's'}`;
}

export const RESEARCH_FEED = Object.freeze({
  done: name => `Research complete: ${name} - egg reward!`,
  label: task => {
    if (!task || typeof task !== 'object') return '';
    const need = Number.isFinite(task.need) ? task.need : 0;
    const have = Number.isFinite(task.have) ? Math.min(task.have, need) : 0;
    const text = researchTitle(task);
    return `${text} (${Math.floor(have)}/${need}) - reward: Pokemon Egg`;
  },
});

function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Stable day seed for research, distinct from the daily challenge seed. */
export function researchSeed(date = new Date()) {
  return (dailySeed(date) ^ 0x9e3779b9) >>> 0;
}

/**
 * Deterministic task plan for a date: exactly three tasks in order hatch, walk, duel.
 * Needs are folded from that day's LCG (hatch 1, walk 300..900, duel 1..2) and each reward is 'egg'.
 */
export function researchPlan(date = new Date()) {
  const key = dayKey(date),
    r = lcg(researchSeed(date)),
    walkNeed = RESEARCH.walkMin + ((r() * (RESEARCH.walkMax - RESEARCH.walkMin + 1)) | 0),
    duelNeed = RESEARCH.duelMin + ((r() * (RESEARCH.duelMax - RESEARCH.duelMin + 1)) | 0);
  return [
    { id: `${key}:hatch`, day: key, k: 'hatch', need: RESEARCH.hatchNeed, reward: RESEARCH.reward },
    { id: `${key}:walk`, day: key, k: 'walk', need: walkNeed, reward: RESEARCH.reward },
    { id: `${key}:duel`, day: key, k: 'duel', need: duelNeed, reward: RESEARCH.reward },
  ];
}

/**
 * Sanitize a saved research ledger for a date: same-day progress is clamped and kept (claimed only when complete),
 * any other day or malformed value starts fresh from the deterministic plan.
 */
export function researchDefaults(saved, date = new Date()) {
  const key = dayKey(date),
    plan = researchPlan(date),
    prev = new Map();
  if (saved && typeof saved === 'object' && saved.day === key && Array.isArray(saved.tasks)) {
    for (const t of saved.tasks) if (t && typeof t.id === 'string' && t.id.startsWith(key + ':')) prev.set(t.id, t);
  }
  return {
    day: key,
    tasks: plan.map(p => {
      const old = prev.get(p.id);
      let have = old && Number.isFinite(old.have) ? Math.max(0, Math.min(p.need, Math.floor(old.have))) : 0;
      const claimed = !!(old && old.claimed && have >= p.need);
      if (claimed) have = p.need;
      return { id: p.id, k: p.k, need: p.need, have, reward: p.reward || RESEARCH.reward, claimed };
    }),
  };
}

/** Ensure a ledger belongs to the date (mutates and returns it; resets on day rollover). */
export function researchEnsure(state, date = new Date()) {
  const key = dayKey(date);
  const valid =
    state &&
    typeof state === 'object' &&
    state.day === key &&
    Array.isArray(state.tasks) &&
    state.tasks.length === RESEARCH.count &&
    state.tasks.every(t => t && typeof t.id === 'string' && t.id.startsWith(key + ':'));
  if (valid) return state;
  const fresh = researchDefaults(state, date);
  if (state && typeof state === 'object') {
    // Keep the caller's ledger reference on rollover/malformed state so profile.p.research stays live.
    state.day = fresh.day;
    state.tasks = fresh.tasks;
    return state;
  }
  return fresh;
}

/** Progress rows for the day, freshly sanitized for date (does not mutate `state`). */
export function researchRows(state, date = new Date()) {
  return researchDefaults(state, date).tasks;
}

/**
 * Advance matching unfinished tasks with an event:
 * - { k: 'hatch', n? } -> hatch tasks
 * - { k: 'walk', d } -> walk tasks (d > RESEARCH.jumpMax or non-finite ignored)
 * - { k: 'duel', n? } -> duel tasks
 * Mutates `state`, marks newly completed tasks claimed (so each reward pays once), and returns the newly
 * completed task objects (empty when nothing new finished). Does not draw RNG or emit fx.
 */
export function researchOn(state, ev, date = new Date()) {
  const st = researchEnsure(state, date);
  const done = [];
  if (!ev || typeof ev !== 'object' || !RESEARCH.kinds.includes(ev.k)) return done;
  let amount = 1;
  if (ev.k === 'walk') {
    amount = Number.isFinite(ev.d) && ev.d > 0 && ev.d <= RESEARCH.jumpMax ? ev.d : 0;
  } else if (Number.isFinite(ev.n) && ev.n > 0) amount = Math.floor(ev.n);
  if (!amount) return done;
  for (const t of st.tasks) {
    if (t.k !== ev.k || t.claimed) continue;
    const before = t.have;
    t.have = Math.max(0, Math.min(t.need, (Number.isFinite(t.have) ? t.have : 0) + amount));
    if (t.have !== before && t.have >= t.need) {
      t.claimed = true;
      done.push(t);
    }
  }
  return done;
}

/** Count of completed (claimed) tasks in the ledger for the date. */
export function researchDoneCount(state, date = new Date()) {
  return researchRows(state, date).filter(t => t.claimed).length;
}
