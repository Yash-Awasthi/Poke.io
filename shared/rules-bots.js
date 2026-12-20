// Bot difficulty, two measured knobs and no stat changes:
// - react: seconds before the bot re-reads the fight, drawn as lo + rand*span at each decision;
// - aim: maximum bearing error in radians, uniform once per decision, so mean error is aim/2.
// Moves, level, HP and every stat roll are identical in every tier; only timing and aim differ.
// normal is exactly the pre-tier 0.15 + rand*0.1 and a zero-degree aim, so existing replays do not move.
// ace is the optional elite tier: fastest re-read and tightest aim, one committed reaction shot per read.
export const BOT_TIERS = {
  easy: { react: [0.34, 0.14], aim: 0.5 },
  normal: { react: [0.15, 0.1], aim: 0 },
  hard: { react: [0.09, 0.05], aim: 0.04 },
  ace: { react: [0.05, 0.03], aim: 0.015 },
};
export const BOT_TIER_NAMES = Object.keys(BOT_TIERS);
// Smart-bot feel (user_requirement.md item 6 / BR-FUN-R3): trained bots and leaders lead moving targets, pop shields on a gap,
// heal when low and value status moves deterministically; trained bots also roll away from incoming shots.
export const BOT_FEEL = Object.freeze({ lead: 0.2, look: 0.25, pad: 12, shieldGap: 4, healBelow: 0.5 });
