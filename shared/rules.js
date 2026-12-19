// Pure Pokémon math and move classification shared by sim, renderer and tests.
import { TYPE_TUTOR } from './typedMoves.js';
export { TYPE_TUTOR };

export const TYPE_COLORS = {
  normal: '#a8a878',
  fire: '#f08030',
  water: '#6890f0',
  electric: '#f8d030',
  grass: '#78c850',
  ice: '#98d8d8',
  fighting: '#c03028',
  poison: '#a040a0',
  ground: '#e0c068',
  flying: '#a890f0',
  psychic: '#f85888',
  bug: '#a8b820',
  rock: '#b8a038',
  ghost: '#705898',
  dragon: '#7038f8',
  dark: '#705848',
  steel: '#b8b8d0',
  fairy: '#ee99ac',
};

export const calcStat = (base, lvl, isHp, iv = 31) => Math.floor(((2 * base + iv) * lvl) / 100) + (isHp ? lvl + 10 : 5);

// Natures in canonical order; index n raises NAT_ORDER[n/5|0] and lowers NAT_ORDER[n%5] (same stat = neutral).
export const NATURES = [
  'Hardy',
  'Lonely',
  'Brave',
  'Adamant',
  'Naughty',
  'Bold',
  'Docile',
  'Relaxed',
  'Impish',
  'Lax',
  'Timid',
  'Hasty',
  'Serious',
  'Jolly',
  'Naive',
  'Modest',
  'Mild',
  'Quiet',
  'Bashful',
  'Rash',
  'Calm',
  'Gentle',
  'Sassy',
  'Careful',
  'Quirky',
];
const NAT_ORDER = [0, 1, 4, 2, 3]; // atk, def, spe, spa, spd -> indices into [atk, def, spa, spd, spe]
export const natureMul = (n, i) => (NAT_ORDER[(n / 5) | 0] === NAT_ORDER[n % 5] ? 1 : NAT_ORDER[(n / 5) | 0] === i ? 1.1 : NAT_ORDER[n % 5] === i ? 0.9 : 1);

export const UPGRADE_MAX = 15,
  UPGRADE_STEP = 0.04;

export const calcDamage = (lvl, power, atk, def, mul = 1) => Math.max(1, Math.floor((Math.floor((Math.floor((2 * lvl) / 5 + 2) * power * atk) / def) / 50 + 2) * mul));

export const typeMul = (chart, atkType, defTypes) => defTypes.reduce((m, t) => m * (chart[atkType]?.[t] ?? 1), 1);

export const stageMul = s => (s >= 0 ? (2 + s) / 2 : 2 / (2 - s));

// Strong, low-PP moves recharge slowly; weak spammable ones are quick (Tackle ~1s, Hyper Beam ~3.5s).
export const cooldown = (pp, power = 0) => 0.35 + 9 / (pp || 10) + (power || 0) / 110;

export const CRIT = [1 / 24, 1 / 8, 1 / 2, 1];

export const WEATHER = {
  'rain-dance': 'water',
  'sunny-day': 'fire',
  sandstorm: 'rock',
  hail: 'ice',
  snowscape: 'ice',
  'chilly-reception': 'ice',
  'electric-terrain': 'electric',
  'grassy-terrain': 'grass',
  'psychic-terrain': 'psychic',
  'misty-terrain': 'fairy',
};

export { FIELD_WEATHER, FIELD_WEATHER_RULE } from './fieldWeather.js';

const SELF = new Set(['user', 'users-field', 'user-and-allies', 'ally', 'user-or-ally', 'all-allies']);
const AOE = new Set(['all-opponents', 'all-other-pokemon', 'all-pokemon', 'entire-field', 'opponents-field']);
const PROTECT = /^(protect|detect|kings-shield|spiky-shield|baneful-bunker|obstruct|silk-trap|burning-bulwark|max-guard|endure|wide-guard|quick-guard|mat-block|crafty-shield)$/;
const HAZARD = /^(spikes|toxic-spikes|stealth-rock|sticky-web|fire-spin|whirlpool|sand-tomb|magma-storm|infestation|thunder-cage|toxic-debris)$/;
const STRIKE =
  /^(thunder|hurricane|future-sight|doom-desire|draco-meteor|meteor-beam|sky-attack|fissure|sheer-cold|wildbolt-storm|bleakwind-storm|sandsear-storm|springtide-storm|blizzard|rock-slide|stone-edge|magnitude|bolt-strike|blue-flare|precipice-blades|diamond-storm)$/;
const BEAM =
  /beam|pump|thrower|thunderbolt|cannon|^hyper-voice$|pulse|^aurora|scald|water-gun|inferno|tri-attack|dazzling|moongeist|prismatic|photon|spacial-rend|roar-of-time|core-enforcer|eternabeam|^psychic$|^bubble-beam$|^overheat$|^focus-blast$|^energy-ball$|^snipe-shot$|^steam-eruption$/;

// Game archetype of a move. Order matters: named specials first, then targeting, then damage class.
export function moveKind(m, n = '') {
  if (PROTECT.test(n)) return 'shield';
  if (WEATHER[n]) return 'weather';
  if (m.c === 'status' && (m.hl || 0) > 0) return 'heal';
  if (HAZARD.test(n)) return 'zone';
  if (SELF.has(m.tg)) return 'self';
  if (STRIKE.test(n)) return 'strike';
  if (AOE.has(m.tg)) return m.c !== 'status' && m.t === 'ground' ? 'quake' : 'aoe';
  if (m.c === 'status') return 'proj';
  if (m.mh?.[1] > 1) return 'multi';
  if (m.c === 'special' && BEAM.test(n)) return 'beam';
  return m.c === 'physical' ? 'melee' : 'proj';
}

export function meleeStyle(n) {
  if (/punch|hammer-arm|mach|jab|fist|uppercut|knuckle|meteor-mash|close-combat/.test(n)) return 'punch';
  if (/kick|stomp|jump|axe|trop/.test(n)) return 'kick';
  if (/bite|fang|crunch|jaw|chomp/.test(n)) return 'bite';
  if (/claw|slash|cut|scratch|swipe|blade|scissor|sword|razor|cross|aerial|edge|false-swipe|fury/.test(n)) return 'claw';
  if (/horn|drill|peck|spear|smart-strike|megahorn|pin|needle/.test(n)) return 'horn';
  if (/tail|whip|slam|wing|lash|hammer/.test(n)) return 'tail';
  return 'tackle';
}

export const KIND = {
  self: { label: 'BOOST', range: Infinity },
  heal: { label: 'HEAL', range: 320 },
  shield: { label: 'GUARD', range: 160 },
  weather: { label: 'WEATHER', range: Infinity },
  zone: { label: 'ZONE', range: 360 },
  strike: { label: 'STRIKE', range: 380 },
  aoe: { label: 'BURST', range: 150 },
  quake: { label: 'QUAKE', range: 150 },
  proj: { label: 'SHOT', range: 460 },
  multi: { label: 'VOLLEY', range: 420 },
  beam: { label: 'BEAM', range: 400 },
  melee: { label: 'MELEE', range: 90 },
};

// Annotate moves once with archetype (k) and melee style (st). Safe to call repeatedly.
export function prep(d) {
  if (d.prepped) return d;
  for (const [n, m] of Object.entries(d.moves)) {
    m.id = n;
    m.k = moveKind(m, n);
    m.st = meleeStyle(n);
  }
  d.prepped = true;
  return d;
}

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

// Bot difficulty, two measured knobs and no stat changes:
// - react: seconds before the bot re-reads the fight, drawn as lo + rand*span at each decision;
// - aim: maximum bearing error in radians, uniform once per decision, so mean error is aim/2.
// Moves, level, HP and every stat roll are identical in all three tiers; only timing and aim differ.
// normal is exactly the pre-tier 0.15 + rand*0.1 and a zero-degree aim, so existing replays do not move.
export const BOT_TIERS = {
  easy: { react: [0.34, 0.14], aim: 0.5 },
  normal: { react: [0.15, 0.1], aim: 0 },
  hard: { react: [0.09, 0.05], aim: 0.04 },
};
export const BOT_TIER_NAMES = Object.keys(BOT_TIERS);
// Smart-bot feel (user_requirement.md item 6 / BR-FUN-R3): trained bots and leaders lead moving targets, pop shields on a gap,
// heal when low and value status moves deterministically; trained bots also roll away from incoming shots.
export const BOT_FEEL = Object.freeze({ lead: 0.2, look: 0.25, pad: 12, shieldGap: 4, healBelow: 0.5 });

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

// Stalemate pressure (user_requirement.md item 6 / BR-FUN-FS): in a two-trainer bout with no living wilds, 32 s without
// a knockout starts pressure: every attack gains +30% damage every 6 s (capped) and healing moves are halved, and bots
// hunt each other across the bout instead of drifting apart.
export const STALEMATE = Object.freeze({ start: 32, step: 6, ramp: 0.3, healMul: 0.5, maxStacks: 12 });
export const STALEMATE_RULE = 'In a two-trainer bout with no wilds, 32 s without a knockout starts stalemate pressure: damage rises 30% every 6 s, healing is halved and rolls no longer negate hits.';

// Arena grammar (user_requirement.md item 30): adopted from the 7 reference repos' arena ideas, softened against
// pokeio's current rules. 3 dash charges recharging every 3 s with 0.35 s i-frames, 4 s swap cooldown (was 1.5 s),
// softened effectiveness multipliers, 180 s sudden-death trial, 4 AI tiers and 25 tower stages.
export const ARENA = Object.freeze({ dashCharges: 3, dashRecharge: 3, iframe: 0.35, swapCd: 4, suddenDeath: 180, towerStages: 25, tiers: 4, soft: Object.freeze({ immune: 0.33, resist2: 0.5, super: 1.33, stab: 1.25 }), compared: Object.freeze({ pokeioSwapCd: 1.5, pokeioDash: 1, pokeioCrit: [1/24, 1/8, 1/2, 1], pokeioStalemateStart: 32 }) });
export function arenaSoftMul(mul, stab = 1) { const m = Number.isFinite(mul) ? mul : 1, s = Number.isFinite(stab) ? stab : 1; if (m <= 0) return ARENA.soft.immune; if (m < 1) return ARENA.soft.resist2; if (m > 1) return ARENA.soft.super; return s > 1 ? ARENA.soft.stab : 1; }
export const ARENA_RULE = 'Arena grammar: 3 dash charges (3 s recharge, 0.35 s i-frames), 4 s swap cooldown, softened multipliers (0.33 immunity, 0.5 double resist, 1.33 super, 1.25 STAB), 180 s sudden-death trial, 4 AI tiers and a 25-stage tower structure.';
