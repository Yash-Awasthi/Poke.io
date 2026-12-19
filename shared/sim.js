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
import { WorldCore } from './world/core.js';
import { WorldMovement } from './world/movement.js';
import { WorldCombat } from './world/combat.js';
import { WorldAi } from './world/ai.js';
import { WorldProgression } from './world/progression.js';
import { WorldSnapshot } from './world/snapshot.js';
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

class WorldBase extends WorldSnapshot(
  WorldEggs(WorldTrainers(WorldEvents(WorldProgression(WorldAi(WorldCombat(WorldMovement(WorldActivities(WorldBases(WorldCoop(WorldSocial(WorldHosted(WorldStory(WorldCore()))))))))))))),
) {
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
