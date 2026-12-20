// Authoritative game simulation. Runs in the browser for offline play and on the server for LAN.
// World's methods are grouped by concern in shared/world/*.js and mixed into the class chain below.
import {
  BIOMES,
  BOSS_EVERY,
  BOT_NAMES,
  CELL,
  DAY,
  FAR,
  HELD,
  HELD_NAMES,
  MAP,
  NEAR,
  ORBS,
  REGIONS,
  RS,
  SKIES,
  SOLID,
  STONES,
  T,
  TILE,
  WILDS,
  WORLD,
  clamp,
  genMap,
  prep,
  randomSeed,
  rng,
  starterList,
} from './world/util.js';
import { WorldCoreState } from './world/core-state.js';
import { WorldCoreLookup } from './world/core-lookup.js';
import { WorldCorePlayers } from './world/core-players.js';
import { WorldCoreInput } from './world/core-input.js';
import { WorldCoreTick } from './world/core-tick.js';
import { WorldCoreWeather } from './world/core-weather.js';
import { WorldCoreSites } from './world/core-sites.js';
import { WorldMovement } from './world/movement.js';
import { WorldConditions } from './world/conditions.js';
import { WorldCombatDuel } from './world/combat-duel.js';
import { WorldCombatCast } from './world/combat-cast.js';
import { WorldCombatMath } from './world/combat-math.js';
import { WorldCombatHit } from './world/combat-hit.js';
import { WorldCombatReward } from './world/combat-reward.js';
import { WorldAiSpawn } from './world/ai-spawn.js';
import { WorldAiBehave } from './world/ai-behave.js';
import { WorldAiBoss } from './world/ai-boss.js';
import { WorldAiHerd } from './world/ai-herd.js';
import { WorldAiLeader } from './world/ai-leader.js';
import { WorldProgCreate } from './world/prog-create.js';
import { WorldProgMoves } from './world/prog-moves.js';
import { WorldProgItems } from './world/prog-items.js';
import { WorldProgGrow } from './world/prog-grow.js';
import { WorldSnapWorld } from './world/snap-world.js';
import { WorldSnapMine } from './world/snap-mine.js';
import { WorldEvents } from './world/events.js';
import { WorldTrainers } from './world/trainers.js';
import { WorldStory } from './world/story.js';
import { WorldActivities } from './world/activities.js';
import { WorldBases } from './world/bases.js';
import { WorldCoop } from './world/coop.js';
import { WorldSocial } from './world/social.js';
import { WorldHosted } from './world/hosted.js';
import { WorldEggs } from './world/eggs.js';

export * from './world/util.js';

// WorldProgression and WorldSnapshot are composed from their split chunk mixins below
// (WorldProgression: WorldProgCreate/Moves/Items/Grow; WorldSnapshot: WorldSnapWorld/Mine).
/** @type {any} */
let WorldChain = WorldCoreState();
WorldChain = WorldCoreLookup(WorldChain);
WorldChain = WorldCorePlayers(WorldChain);
WorldChain = WorldCoreInput(WorldChain);
WorldChain = WorldCoreTick(WorldChain);
WorldChain = WorldCoreWeather(WorldChain);
WorldChain = WorldCoreSites(WorldChain);
WorldChain = WorldStory(WorldChain);
WorldChain = WorldHosted(WorldChain);
WorldChain = WorldSocial(WorldChain);
WorldChain = WorldCoop(WorldChain);
WorldChain = WorldBases(WorldChain);
WorldChain = WorldActivities(WorldChain);
WorldChain = WorldMovement(WorldChain);
WorldChain = WorldConditions(WorldChain);
WorldChain = WorldCombatDuel(WorldChain);
WorldChain = WorldCombatCast(WorldChain);
WorldChain = WorldCombatMath(WorldChain);
WorldChain = WorldCombatHit(WorldChain);
WorldChain = WorldCombatReward(WorldChain);
WorldChain = WorldAiSpawn(WorldChain);
WorldChain = WorldAiBehave(WorldChain);
WorldChain = WorldAiBoss(WorldChain);
WorldChain = WorldAiHerd(WorldChain);
WorldChain = WorldAiLeader(WorldChain);
WorldChain = WorldProgCreate(WorldChain);
WorldChain = WorldProgMoves(WorldChain);
WorldChain = WorldProgItems(WorldChain);
WorldChain = WorldProgGrow(WorldChain);
WorldChain = WorldEvents(WorldChain);
WorldChain = WorldTrainers(WorldChain);
WorldChain = WorldEggs(WorldChain);
WorldChain = WorldSnapWorld(WorldChain);
WorldChain = WorldSnapMine(WorldChain);
class WorldBase extends WorldChain {
  /** @param {any} data @param {{seed?: number, wilds?: number, mode?: string, events?: boolean, trainers?: boolean, story?: boolean, mapFeatures?: boolean}} [opts] */
  constructor(data, opts) {
    super(data, opts);
  }
}

export class World extends WorldBase {
  /**
   * @param {any} data the fetched game data (`data/game.json` or a fixture)
   * @param {{seed?: number, wilds?: number, mode?: string, events?: boolean, trainers?: boolean, story?: boolean, mapFeatures?: boolean}} [opts]
   */
  constructor(data, opts) {
    super(data, opts);
  }
}
for (let proto = World.prototype, seen = new Set(); proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
  for (const name of Object.getOwnPropertyNames(proto)) {
    if (name === 'constructor') continue;
    if (seen.has(name)) throw new Error(`duplicate World method ${name}`);
    seen.add(name);
  }
}
