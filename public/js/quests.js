// Rotating objectives kept in the profile. Three are active at a time; finishing one pays out and rolls a new one.
// BR-EGGS-b: every roll is driven by a deterministic LCG seeded from the UTC day and profile counters.
import { REGIONS } from '/shared/sim.js';
import { dailySeed } from '/shared/daily.js';

const TYPES = ['normal', 'fire', 'water', 'electric', 'grass', 'ice', 'fighting', 'poison', 'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy'];
const REWARDS = { exp: 'bonus EXP', candy: 'Rare Candy', item: 'a held item' };
const pick = (a, rand) => a[(rand() * a.length) | 0];
const cap = s => s[0].toUpperCase() + s.slice(1);

// Deterministic LCG seeded from the UTC day and the profile's quest/game counters, so the same saved state rolls the same quests.
function questRand(profile) {
  const p = profile?.p || {};
  let s = (dailySeed() ^ Math.imul(((p.questsDone | 0) + 1) >>> 0, 0x9e3779b1) ^ Math.imul(((p.games | 0) + 1) >>> 0, 0x85ebca6b)) >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function roll(ctx, rand) {
  const n = (lo, hi) => lo + ((rand() * (hi - lo + 1)) | 0),
    reward = pick(Object.keys(REWARDS), rand),
    r = ctx.region ?? 0;
  const t = pick(TYPES, rand),
    other = pick(
      REGIONS.map((_, i) => i).filter(i => i !== r),
      rand,
    );
  const q = pick(
    [
      () => ({ k: 'catchType', type: t, need: n(1, 3), text: `Catch ${'$N'} ${cap(t)}-type PokǸmon` }),
      () => ({ k: 'catch', need: n(2, 4), text: 'Catch $N PokǸmon' }),
      () => ({ k: 'koTrainer', need: n(2, 5), text: 'KO $N trainers' }),
      () => ({ k: 'koWild', need: n(4, 8), text: 'Defeat $N wild PokǸmon' }),
      () => ({ k: 'badge', need: 1, text: 'Earn a gym badge or beat a boss challenge' }),
      () => ({ k: 'evolve', need: 1, text: 'Evolve a PokǸmon' }),
      () => ({ k: 'level', need: Math.min(100, (ctx.lvl || 5) + n(4, 8)), text: 'Reach Lv $N' }),
      () => ({ k: 'visit', region: other, need: 1, text: `Travel to ${REGIONS[other].n}` }),
      () => ({ k: 'towns', need: n(2, 4), seen: [], text: 'Visit $N different towns' }),
      () => ({ k: 'combo', need: n(1, 3), text: 'Land $N combo hits (x3 chain or better)' }),
    ],
    rand,
  )();
  return { ...q, have: 0, reward };
}

export class Quests {
  constructor(profile) {
    this.profile = profile;
  }
  get list() {
    const list = (this.profile.p.quests ??= []);
    let stale = false;
    // Quests saved before the catch duel still carry the removed PokǸ Ball reward; bonus EXP replaces it.
    for (const q of list) {
      if (q.reward === 'balls') {
        q.reward = 'exp';
        stale = true;
      }
    }
    if (stale) this.profile.dirty = true;
    return list;
  }

  fill(ctx) {
    const rand = questRand(this.profile);
    while (this.list.length < 3) this.list.push(roll(ctx, rand));
    this.profile.dirty = true;
  }

  label(q) {
    return q.text.replace('$N', q.need) + ` - reward: ${REWARDS[q.reward] ?? REWARDS.exp}`;
  }

  // Feed game events in; returns finished quests (already removed and replaced).
  on(ev, ctx) {
    const done = [];
    for (const q of this.list) {
      const before = q.have;
      if (ev.k === 'catch' && (q.k === 'catch' || (q.k === 'catchType' && ev.types?.includes(q.type)))) q.have++;
      else if (ev.k === 'ko' && ((q.k === 'koTrainer' && !ev.wild) || (q.k === 'koWild' && ev.wild))) q.have++;
      else if (ev.k === q.k && (q.k === 'badge' || q.k === 'evolve' || q.k === 'combo')) q.have++;
      else if (ev.k === 'tick') {
        if (q.k === 'level') q.have = Math.min(q.need, ctx.lvl || 0);
        if (q.k === 'visit' && ctx.region === q.region) q.have = 1;
        if (q.k === 'towns' && ctx.town && !q.seen.includes(ctx.town)) {
          q.seen.push(ctx.town);
          q.have = q.seen.length;
        }
      }
      if (q.have !== before) this.profile.dirty = true;
      if (q.have >= q.need) done.push(q);
    }
    if (!done.length) return done;
    this.profile.p.quests = this.list.filter(q => !done.includes(q));
    this.profile.bump('questsDone', done.length);
    this.fill(ctx);
    return done;
  }
}
