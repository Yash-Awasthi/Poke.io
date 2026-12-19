// Catch duel (user_requirement.md item 10 / BR-CATCH): C + attack starts a 1v1 duel; winning it catches the wild Pokémon.
export const DUEL = Object.freeze({ range: 260, leash: 360, time: 60, aimCone: 0.9 });
export const DUEL_RULE = 'Catch: hold C + attack a wild Pokémon to start a 1v1 duel; win = catch.';

// Partner assist (user_requirement.md item 11 / BR-ASSIST): benched partners occasionally add an own-type attack when they can supplement the active Pokemon; suppressed during catch duels.
export const ASSIST = Object.freeze({ tick: 0.5, chance: 0.25, cooldown: 3.0, range: 380, power: 0.5, cap: 0.12, supplement: 1.25 });
export const ASSIST_RULE = 'Partner assist: benched partners occasionally add an own-type attack when they can supplement the active Pokemon; suppressed during catch duels.';

// Melee lunge (user_requirement.md item 6 / BR-FUN-R1): melee casts dart forward before the slash resolves, so melee can close on ranged foes.
export const MELEE = Object.freeze({ lunge: 96, step: 16 });
export const MELEE_RULE = 'Melee moves lunge up to 96 px forward before striking.';

// Catch reward (user_requirement.md item 6 / BR-FUN-R2): winning a catch duel grants a share of the wild EXP, with no kill or streak credit.
export const CATCH = Object.freeze({ expShare: 0.35 });
export const CATCH_RULE = 'Winning a catch duel grants 35% of the wild total EXP as bonus EXP; KO still pays orbs and streak credit.';

// Own-party sustain (user_requirement.md item 12 / BR-AOE + BR-HOT): AOE attacks also touch your own bench
// partners, and healing moves heal over time instead of instantly. HOT entries live on a player or bench
// snapshot as { mv, t, tickT, heal, by }; movement ticks them.
export const HOT = Object.freeze({ time: 4.0, tick: 0.5, cap: 0.1, maxStacks: 3 });
export const OWN_AOE = Object.freeze({ benchScale: 0.15 });
export const SUSTAIN_RULE = 'AOE attacks also touch your own bench partners; healing moves heal over 4 s.';

// Signature moves (user_requirement.md item 5 / BR-SIGNATURE): each species line has one own-type signature attack that is stronger and crits more often.
export const SIGNATURE = Object.freeze({ power: 1.25, crit: 1 });
export const SIGNATURE_RULE = 'Signature moves: each species line has one own-type signature attack that is stronger and crits more often.';

// Team mode, the rule set in one place.
// - Two sides, RED and BLUE. A trainer joins the side with fewer members; a tie goes to RED. Bots and wilds are
//   never on a side (a wild is everyone's enemy), so a lone player is not shot by their own bots' team.
// - Friendly fire is off: a hit between two trainers on the same side does nothing, not even a status move.
// - The score is shared: a side's score is the sum of its members' level and knockouts, so one player carrying is
//   still the side's win.
export const TEAMS = ['red', 'blue'];
export const TEAM_NAMES = { red: 'Red', blue: 'Blue' };

export const onTeam = (p, team) => !!p && !p.wild && !p.npc && p.team === team;
export const sameTeam = (a, b) => !!a?.team && a.team === b?.team;

// The side a joining trainer takes: fewer members wins, ties to the first side in TEAMS.
export function pickTeam(players) {
  const count = { red: 0, blue: 0 };
  for (const p of players || []) if (p.team && !p.wild && !p.npc) count[p.team]++;
  return count.red <= count.blue ? 'red' : 'blue';
}

// Shared score per side: level sum, knockout sum, and how many are still standing.
export function teamScores(players) {
  const out = Object.fromEntries(TEAMS.map(t => [t, { l: 0, kos: 0, alive: 0, members: 0 }]));
  for (const p of players || []) {
    if (!p.team || p.wild || p.npc) continue;
    const t = out[p.team];
    if (!t) continue;
    t.members++;
    t.l += p.lvl || 0;
    t.kos += p.kills || 0;
    if (!p.dead) t.alive++;
  }
  return out;
}

// Waterlogged (user_requirement.md item 6 / BR-FUN-FS): a target drenched by a water move takes reduced damage from
// further water moves until it dries, so water kits cannot chain full damage on one soaked target.
export const WATER = Object.freeze({ wet: 4, logged: 0.6 });
export const WATER_RULE = 'A drenched target takes 40% less damage from later water moves until it dries.';

// Boss telegraphs and phases (user_requirement.md item 6 / BR-FUN-FS): legendary raid bosses wind up marked ground
// slams that can be rolled through, stand still while winding up, recover between patterns, and escalate at 60% and
// 30% HP. Slam hits use their own per-hit cap below 35% of the target's max HP.
export const BOSS = Object.freeze({
  phase2: 0.6,
  phase3: 0.3,
  windup: Object.freeze([1.1, 0.95, 0.8]),
  recover: Object.freeze([1.5, 1.25, 1.0]),
  cap: Object.freeze([0.22, 0.2, 0.18]),
  radius: Object.freeze([110, 100, 90]),
  lead: 0.35,
  spread: 150,
  phaseGuard: 0.8,
  phasePause: 0.5,
});
export const BOSS_RULE = 'Legendary bosses wind up telegraphed ground slams you can roll through, rest between patterns, and change patterns at 60% and 30% HP.';
