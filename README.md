# PokéIO

A slither.io-style Pokémon battle game in the browser. It includes every Pokémon form (megas, Gigantamax and regional forms) and every move. Sprites use the FireRed/LeafGreen style.

This is a private, non-commercial fan project. It is not affiliated with Nintendo, Game Freak or The Pokémon Company. Pokémon names, sprites and cries belong to them.

**No game assets are redistributed in this repository.** `data/game.json`, `public/sprites`, `public/items` and `public/cries` are git-ignored; `npm run fetch` downloads them from [PokéAPI](https://pokeapi.co) (BSD 3-Clause) to your own machine, and `data/MANIFEST.json` records the source URLs and checksums. The code is MIT-licensed (see `LICENSE`), the fan-project and trademark statement is in `NOTICE`, and nothing here is sold, hosted for profit or monetised.

---

## 📸 Screenshots

<a href="docs/screenshots/showcase.jpg"><img src="docs/screenshots/showcase.jpg" width="100%" alt="PokeIO starter selection, journey log, battle gameplay and world map"></a>

---

## Setup

Node 20 or newer (declared in `package.json` `engines`; the server refuses to boot on anything older and CI runs the floor).

```
npm install
npm run fetch   # downloads data + sprites from PokeAPI (one time, a few minutes)
npm start
```

Open `http://localhost:3000`. Step-by-step Windows instructions, the measured fresh-clone timings and the known state of this build are in [`docs/SETUP.md`](docs/SETUP.md).

## LAN battle

Run `npm start` on one PC. The server prints a `LAN:` address. Other players on the same Wi-Fi open that address and pick **LAN Battle**.

**Watch** on the start screen joins the same room as a spectator: no Pokémon, no input, and the camera follows the current leader (highest level, then most exp) until another player takes the lead. Spectators do not use a player slot and get the same chat and snapshots; they can talk but cannot move, upgrade, learn a move or respawn anything.

If Windows Firewall asks, allow Node.js on private networks.

This is a LAN-only deployment; `docs/HOSTING.md` states what a public host would have to re-check first.

Bots fill empty slots, and the server holds up to 30 players. Environment variables:
- `MODE=br npm start` runs Battle Royale instead of free-for-all.
- `TEAMS=1 npm start` splits a room into two sides with friendly fire off.
- `BOTS=0 npm start` turns bots off.
- `DAILY=1 npm start` runs today's daily challenge: the world seed and the starter set come from the UTC date, so every server on a given day is the same world, and the room posts the live table into the game log every 30 s.
- `QUIET=1 npm start` runs the room in explore mode: no trainer can be knocked out and wilds ignore players until they strike first (the same toggle is in **Options → Explore mode** for offline play).
- `PORT` changes the port.

Limits the server enforces on every connection:
- A client may send at most 60 messages per second (bursts of 90 are allowed). Further messages
  close the socket with code `1008` and reason `Rate limit: 60 messages/s`.
- Chat lines are cut to 120 characters and throttled to one per 700 ms.
- A malformed or out-of-range message is dropped and counted, never applied; the 31st player is
  refused with code `1013` and reason `Server full`.

## Daily challenge

**Daily challenge** on the start screen plays the same world as everyone else today. The seed is an FNV-1a hash of `pokeio:YYYY-MM-DD` over the UTC date, and the starter pick is limited to the three species that seed draws from the regional starters. `DAILY=1 npm start` serves that same world to a LAN room and prints the table — `Daily 2026-11-24: 1. Red Lv12 · 2. Green Lv9` — into the game log every 30 s. Two people on two machines therefore play the same map with the same starters and can compare level and exp directly.

## Controls

| Action | Key |
| --- | --- |
| Move | Your Pokémon steers toward the mouse in any direction. WASD/arrows override. `F` toggles mouse steering. |
| Aim | Mouse. The foe nearest your cursor is soft-locked (red ring) and gets every attack. |
| Moves | `1`-`4`, left click (move 1), right click (move 2), Space (move 3), `E` (move 4) |
| Gamepad | Left stick moves (analog, 0.2 dead zone), right stick aims, A/B/X/Y fire moves 1-4, RT/LT fire moves 1-2, RB dodges, LB is the catch control (hold LB + attack starts a catch duel). Release the right stick and the aim falls back to the nearest foe. |
| Touch | Drag anywhere to steer (a stick ring appears under your thumb). A quick tap picks the target nearest the tapped spot and locks the attacks on it; tap again to change targets. The four move buttons, DODGE and CATCH work as buttons. Laid out for a 360×640 phone. |
| Dodge roll | `Q` (gamepad RB, or the DODGE button). Brief invulnerability. |
| Stat upgrades | `5`-`0` = HP/Atk/Def/SpA/SpD/Spe, or click the panel |
| Catch duel | Hold `C` + attack (gamepad LB, or touch CATCH). `C` alone does nothing. |
| Swap party Pokémon | `R`, or click a party slot |
| World map | `O` |
| Info | `I` or Tab shows stats, ability, size and evolutions |
| Learn a new move | `Shift+1-4` to replace a move, `X` to skip |
| Mute | `M` |
| Chat (LAN) | `Enter` |

On phones, drag anywhere to move and tap the move buttons. Aiming is automatic.

## Mechanics

- **Sizes** come from each Pokémon's real height (compressed so giants stay playable). Weight sets how far hits knock you back.
- **Abilities**: each Pokémon gets its real ability, 192 abilities have game effects, covering 94% of forms (Blaze, Levitate, Static, Intimidate, Huge Power, Drought...).
- **Move types**: every move plays as one of these archetypes:
  - Melee: claw, punch, bite, kick, horn or tackle
  - Shot or volley
  - Beam
  - Sky strike
  - Hazard zone
  - Burst or quake
  - Shield
  - Weather aura
  - Self-buff
  - Healing over time
- **Movesets**: every Pokémon knows only moves that match its current form's type; dual types can mix both. An 18-type tutor teaches four or more damaging own-type moves by level 5 (power 80 or less), plus further moves up to level 40, so every Pokémon starts with a full four-move set. Evolution and temporary forms re-check the set against the new form's type.
- **Stats**:
  - Every level gives 1 upgrade point (15 ranks per stat, +4% each).
  - Each spawn rolls random IVs and one of the 25 natures.
  - Growth rate matters: Fast growers level quicker than Slow ones from the same orbs.
- **Body**:
  - Light Pokémon accelerate and turn faster and recharge their dodge sooner.
  - Heavy Pokémon resist knockback and hit harder with contact moves.
  - Tiny Pokémon evade up to 15% of aimed attacks.
- **Cooldowns** scale with power and PP: Tackle is about 1 s, Hyper Beam about 3.5 s.
- **Spawns**: bots and wild Pokémon start from stage-1 species. They match a human's level (±3) and evolution stage, and 1 in 25 is one stage up or down, never more.
- **Fairness**: a single hit deals at most 35% of max HP. You get 3 s of spawn protection, and bots ignore much weaker trainers unless provoked.
- **Melee lunge**: melee moves dart up to 96 px forward along the aim line before the strike lands, stopping before walls, water for non-swimmers and lava; bots and leaders use the same reach.
- **Smart opponents**: trained bots and gym leaders lead moving targets and pick shield, heal and status moves by the situation; trained bots also roll out of predicted incoming shots, while wild Pokémon keep simpler aim and move choice.
- **Healing over time**: the 16 healing moves (Recover, Life Dew, Heal Pulse and others) no longer heal instantly; each cast queues a heal-over-time that ticks every 0.5 s for 4 s and heals the bench too.
- **Own-party AOE**: damaging burst and quake moves also hit your own benched partners for typed collateral at 15% scale; a partner reduced to 0 HP faints until it recovers.
- See [`docs/SUSTAIN.md`](docs/SUSTAIN.md) for the healing-over-time and own-party AOE rules.
- **Terrain reactions**: Electric moves conduct on water (1.25x damage and wet on a water tile, then arc to up to 2 nearby targets at half power); Fire moves leave a burning patch on grass, Route, Forest and Volcano (8% max HP per 0.5 s plus burn, no knockout credit); Ice moves freeze water and Snowfield into a patch that slows non-Ice types to 0.5x speed.
- See [`docs/ENVIRONMENT.md`](docs/ENVIRONMENT.md) for the terrain reaction rules.
- **Personalities**: every individual has one of six traits that change how it fights and moves. Timid moves 12% faster below half HP, and timid bots and aggroed wilds below 35% HP flee. Aggressive deals 8% more damage with its own hits (partner assists are unchanged), and aggressive bots and boss wilds spot foes 15% farther and hunt the weakest foe in reach. Curious picks up orbs from 25% farther (wild Pokémon do not pick up orbs), and wandering wilds and bots head for orbs within 400 px. Protective takes 8% less damage from hits. Bold adds 1 crit stage at or above half HP. Calm makes bots and boss wilds spot foes 25% closer.
- See [`docs/PERSONALITIES.md`](docs/PERSONALITIES.md) for the personality trait rules.

## World and progression

- **World:** a new random world every game, Minecraft-style.
  - 6000×6000 tiles (192,000 px across), generated in 64×64 chunks as you explore.
  - 25 regions on a shuffled 5×5 grid, linked by bridges over sea channels.
  - Each region has its real towns plus about 22 procedural villages, connected by roads.
  - Orbs, wild Pokémon and bots spawn around players and recycle when far away.
  - Fly: click any town you have visited on the world map (`O`).
  - The main series: Kanto, Johto, Hoenn, Sinnoh, Unova, Kalos, Alola, Galar and Paldea.
  - Side games and DLC: Hisui, Orange Islands, Sevii Islands, Orre, Fiore, Almia, Oblivia, Ransei, Isle of Armor, Crown Tundra, Kitakami, Blueberry Academy, Pasio, Lental, Ferrum and Decolore Islands.
  - Each region has its own mix of biomes: route, forest, hills, city, beach, islands, volcano, snowfield with slippery ice, marsh, cave and haunted grounds.
  - Towns have Pokémon Centers that heal your party.
  - Wild Pokémon are natives of their region and biome, including regional forms in Alola, Galar and Paldea. Legendary raid bosses reward everyone who fought them.
- **Exploration sites**: each of the 25 regions hides 2 sites, 50 per world: hidden caves, ancient ruins, underwater grottoes and secret islands, placed from the world seed. Walk within 70 px to discover one; the map marks every site and dims the ones you have found. Each site pays a one-time reward and has a hazard: cave rockfall (8% max HP), ruin sleep, an underwater current that soaks and pushes you, or an island ambush. The Info card (`I`) counts your discoveries.
- See [`docs/EXPLORATION.md`](docs/EXPLORATION.md) for the exploration site rules.
- **Foraging:** running through grass, surfing, or bumping into trees can drop berries and Rare Candy, or ambush you with a low-level wild Pokémon.
- **Catching:**
  - Hold `C` and attack a nearby wild Pokémon to start a 1v1 duel; `C` alone does nothing. No other Pokémon can interrupt it. Defeat the target in the duel to catch it.
  - Winning a catch duel also grants 35% of the wild Pokémon's EXP with a `Catch EXP!` pop-up. It pays no knockout or streak credit; knockouts still pay orbs and streak credit.
  - Caught Pokémon join your party if there is room, otherwise they go to the PC (30 slots). Benched party members trail behind you and occasionally add an assist attack of their own type when they can supplement your active Pokémon.
  - See [`docs/PARTNER_ASSIST.md`](docs/PARTNER_ASSIST.md) for the partner assist rules.
  - Swapping is instant, and a healthy teammate steps in when your active Pokémon faints; without one, your trainer dies.
  - See [`docs/CATCH_DUEL.md`](docs/CATCH_DUEL.md) for the full duel rules.
- **Profile:**
  - You start with 29 starters. Catching a Pokémon unlocks its line.
  - More catches of a line raise its mastery, which means stronger starting moves. 10 catches unlock its shiny.
  - The Pokédex tracks species seen and caught, by region.
- **Modes:**
  - Free-for-all.
  - Battle Royale: a shrinking zone, no respawns, spectate after death, and automatic new rounds.
  - Team battle: two sides, RED and BLUE. You join the side with fewer members (ties to RED), friendly fire is off for every source of damage, and the side score is the sum of its members — level, knockouts and players still standing — shown under your ability line. `TEAMS=1 npm start` puts a LAN room in the same mode; the rules live in `shared/rules.js`.
- **Combat extras:**
  - Combos: wet + Electric, wet + Ice freezes, exploiting a disabled target, and chain hits.
  - Kill streaks give an EXP bonus and put a bounty on you.
  - Held items: 14 to find on the map.

## Leagues

- **Gyms:** every region has its real gym leaders, or its boss challenges for side regions: Orange League, Orre colosseums, Hisui Nobles, Ransei warlords and so on.
  - Walk up to a leader and press `G`. The battle is real time against their type-themed team of 3, scaled to your level and ending with their ace. Other players can crash the fight.
- **Leagues:** each region's league (Elite Four, then the Champion, fought back to back) opens once you hold that region's badges.
- **Journey screen (`J`):** every region's anime arc or game, its badges and its league titles.

## Atmosphere and extras

- **Day/night:** a 6-minute day. Nights are dark with light around Pokémon and towns, Ghost and Dark moves get 1.2x, and more Ghost and Dark types spawn.
- **Regional weather:** rain, harsh sun, sandstorm, snow and fog. Each changes per region every 1-2.5 minutes, boosts matching types, and has on-screen effects.
- **World events:** the world seed gives a 35% chance every 2 minutes (starting at 130 seconds) of one event at a time, announced in the feed 8 s ahead: at night a meteor shower scatters EXP orbs (with occasional Rare Candy and held item orbs) in one region for 40 s while Rock and Dragon moves deal 1.15x damage there; unusual weather pins an out-of-season sky in one region for 90 s (a daytime meteor slot becomes this instead), where sand slows non-Rock/Ground/Steel types to 0.9x speed and snow slows non-Ice types to 0.95x; a legendary sighting spawns one level 60 legendary raid boss in one region for 120 s. Each event ends cleanly and leaves no lasting world change.
- See [`docs/EVENTS.md`](docs/EVENTS.md) for the world event rules.
- **Wild herds:** from 50 s, the seed may send one herd of 4-7 same-line wild Pokémon migrating through a region under a higher-level alpha (for 130 s); mates follow the alpha, join its fights, the alpha claims nearby trainers (never in explore mode), and the strongest survivor succeeds a fallen alpha. The HUD badges a herd near you.
- **Travelling trainers:** worlds with `trainers: true` (on by default in offline play and on the LAN server unless `TRAINERS=0`) send up to four original named wanderers along seeded town routes; they battle nearby wild Pokémon through the normal combat path, telegraph a challenge two seconds before starting a battle with a scaled two-Pokémon own-type party, and pay EXP plus orbs on a first win with a smaller rematch payout. Default test/tool worlds stay trainer-free.
- See [`docs/NPCTRAINERS.md`](docs/NPCTRAINERS.md) for the travelling trainer rules.
- **Regional relics:** each of the 25 regions hides one relic uncovered by walking within 60 px; discovery prints an original lore line and pays bonus EXP, and every fifth relic leaves a Rare Candy orb. Each relic starts a three-step regional mystery (find the relic, ask a town keeper for a hint, explore a regional site) that ends with an original epilogue and bonus EXP; the Journey panel carries a **Relic journal** of found lore and mystery progress, the world map, minimap and ground show gold/heal relic markers, other LAN trainers see positioned find announcements, and `K` asks a nearby keeper for a hint toward the nearest hidden relic while `L` trades relics with a nearby trainer.
- See [`docs/STORY.md`](docs/STORY.md) for the regional relic table and rules.
- **Region trails:** each region has a five-step Trail Chapter (visit 2 towns, discover a regional site, earn 1 badge or the league title, uncover the region relic, defeat a wandering trainer) tracked in the browser profile; the Journey panel shows progress, epilogue journal pages with long-form chapter stories and hosted goals, the world map shows trail progress badges, and finishing pays one Rare Candy, an egg and a share stamp. Clearing a Shared Survey counts as the region's hosted goal and persists across reloads.
- See [`docs/QUESTLINE.md`](docs/QUESTLINE.md) for the region trail rules.
- **Town Circuit race:** stand calm in a town and press `T` (or `START RACE` in the world map) to start a seeded three-gate race; passing the gates in order within 60 s pays 4x level-chunk EXP and 1 upgrade point once, timeouts and cancels pay nothing, and every race sets a 60 s cooldown.
- See [`docs/ACTIVITIES.md`](docs/ACTIVITIES.md) for the race and activity rules.
- **Activity depth (BR-ACTIVITIES-S2):** `Shift+T` starts a 3-town Grand Circuit with route hints, `L` runs a seeded fishing competition near water, `K` enters a move-appeal contest in town and `Z` enters an 8-trainer battle bracket; wins pay EXP, upgrade points and medals, Info/Journey/the world map show medals and the activity leaderboard, and LAN rooms record applied activity actions for replays.
- **Player camps:** press `B` on open land to pitch a camp, then `B` inside it to huddle with your party (heals active and bench partners, builds bond, 8 s cooldown); up to four decorations placed from the world map add small boons such as a lantern's slow heal or a wider signpost radius.
- **Camp depth:** craft four extra arts from held items (Herb Garden from Leftovers, Training Post from Choice Band, Hearth Stone from Lucky Egg, Watch Bell from Shell Bell) for eight decorated slots, store held items in the camp chest, deposit or withdraw bench Pokemon at the camp PC, play with the party (`Z`), visit another trainer's camp for shared lantern rest, fast-travel to camp (`K`) and defend camp (`L`) against three seeded waves for EXP and bond.
- See [`docs/BASES.md`](docs/BASES.md) for the camp rules and decorations.
- **Achievements and titles:** 23 profile achievements cover catches, shinies, badges, leagues, Trail Chapters, relics, exploration sites, camps, travelling trainers, level 50, Town Circuit races, world events, fishing, Contests and per-region completion (gym badges, league, Trail Chapter, relic and both sites). The Journey panel lists milestone progress and a Showcase timeline with unlock timestamps, lets you equip one of 14 earned titles and wear unlocked cosmetic flair, and shows 25 per-region completion badges; equipped titles appear on your Info card and on your name tag for LAN peers. Title achievements unlock LAN-visible titles; eleven achievements also unlock vanity flair. Fishing and Contest milestones read profile counters ready for those activities.
- See [`docs/ACHIEVEMENTS.md`](docs/ACHIEVEMENTS.md) for the achievement list, region badges, timestamps, LAN titles and cosmetics.
- **Co-op expeditions:** stand at a hidden exploration site and press `E` to start a seeded three-wave dungeon expedition; nearby humans join the crew automatically, clearing it pays EXP to every contributor (and one Rare Candy each when two or more contributed), and a 150 s timer or an empty crew ends it with no reward.
- See [`docs/COOP.md`](docs/COOP.md) for the expedition rules.
- **Social actions:** near another trainer press `V` to trade your first benched partner or `U` for a friendly duel (deterministic team-power score, both heal 15% and gain bond); in team mode press `Y` to start a 90-second Team Challenge, first team to 10 KOs wins EXP and bond for its members.
- See [`docs/SOCIAL.md`](docs/SOCIAL.md) for the trading, duel and Team Challenge rules.
- **Hosted events:** any living trainer can press `H` to host a four-entrant arena tournament among nearby trainers and bots (champion gains 6x level-chunk EXP and 3 bond, runner-up 1 bond), or press `N` at a hidden exploration site to start a 60-second Shared Survey Rally where nearby humans join and 2 new site or relic finds clear it for finder EXP and bond.
- See [`docs/HOSTED.md`](docs/HOSTED.md) for the hosted tournament and survey rules.
- **Clubs:** join one of four clubs in the Journey panel (Trailblazers, Collectors' Circle, Iron League or Horizon Club); each has three collective goals drawn from your profile totals, and finishing a goal pays one Rare Candy once while alive. Switch clubs freely and keep every claimed goal.
- See [`docs/CLUBS.md`](docs/CLUBS.md) for the club goals and rules.
- **Climates and environment-native Pokémon:** every tile also has a pure deterministic climate (Alpine, Highland, Temperate, Woodland, Wetland, Tropical, Arid, Volcanic, Cavern or Mistlands) computed from temperature, humidity and altitude noise; wild spawns prefer region generation plus biome plus climate (with regional-form typing counted), regional skies follow the region climate mix, native move types get a 12% boost, and the area sign, `#where` line and world map panel report the local climate.
- See [`docs/CLIMATES.md`](docs/CLIMATES.md) for the climate table, spawn ladder and boost rules.
- **Daily research and species candy:** every UTC day has three deterministic research tasks (hatch an egg, walk, win a friendly duel) shown in the Quests panel, each paying one egg reward once per day. Catching a line gives +2 species candy, hatching +3 and completing a quest +5; spend 10 candy on a species card to raise its starting level by +1 (up to +5). Quest rolls are deterministic per day and profile counters.
- See [`docs/RESEARCH.md`](docs/RESEARCH.md) and [`docs/CANDY.md`](docs/CANDY.md) for the research and candy rules.
- **Seasons and climate codex:** a 360 s year drifts climate by season (winter colder/wetter, summer hotter/drier), harsh climates give wilds +1 level and longer ambush aggro, drop treats follow a per-climate table, and the Journey panel lists every climate in a Climate codex while the world map shows the current season and ambient note. See [`docs/CLIMATES.md`](docs/CLIMATES.md).
- **Eggs and incubator:** stand in a Pokémon Center town for 20 s (60 s cooldown), shake trees (3%), finish a region trail or clear a raid boss for an egg. One egg incubates while up to three wait; walking 1200 px hatches a Pokémon from the environment pool where the egg was found (climate, biome and region types) into your party or PC, at hatch level 5 (Common), 8 (Uncommon, raid eggs) or 10 (Rare, quest eggs). Eggs have distinct procedural sprites per tier and persist across sessions; gift your first egg to a nearby trainer with G (or the Journey button), and use Warm/Super Incubator boosts earned every 2nd/5th hatch to walk eggs up to 2x faster. The HUD badge, Info card, world map and Journey panel show incubator progress, and eggs are disabled in Battle Royale.
- **Climate depth (tint, ambient hooks, pools, codex):** the corner minimap is tinted by each tile's seasonal climate; each climate has its own ambient particles and a sound hook on climate change; gym leaders, wanderers and ambushers prefer species matching the local climate; and walking a climate in any season records it in the persisted profile climate codex with field notes, three climate story steps and per-region climate surveys shown in the Journey and map panels. See [`docs/CLIMATES.md`](docs/CLIMATES.md).
- **Eggs and incubator:** stand in a Pokémon Center town for 20 s (60 s cooldown), shake trees (3%), finish a region trail or clear a raid boss for an egg. One egg incubates while up to three wait; walking 1200 px hatches a level 5 Pokémon from the environment pool where the egg was found (climate, biome and region types) into your party or PC. The HUD badge, Info card and world map show incubator progress, and eggs are disabled in Battle Royale.
- See [`docs/EGGS.md`](docs/EGGS.md) for the egg sources, walking rules, pool ladder and hatching details.
- **Chunk map generation:** the world map is generated lazily in 64×64 chunks from pure seed hashes; terrain noise and biome Voronoi cells are computed on demand, towns are a compact registry, town/road overlays are stamped per chunk on demand, and both the chunk and overlay caches are capped at 512 entries so memory stays bounded and any area is deterministic and rule-driven. Each chunk derives an optional landmark feature (grove, pond, meadow or rocks) from per-biome tables, applied only over wild soft terrain (ponds keep clear of roads and towns), and the renderer adds deterministic chunk-local ground props.
- See [`docs/MAPGEN.md`](docs/MAPGEN.md) for the chunk generator details.
- **Cries:** real Pokémon cries (`npm run fetch` downloads them) on spawn, swap, evolution and catch.
- **Quests:** 3 rotating objectives that pay out Rare Candy, held items or bonus EXP.
- **Area signs:** FireRed-style popups for each region, town and biome.
- **Title screen:** a live world with bots fighting behind the menu.
- **Reconnect and health:** a dropped browser socket reconnects with its session token within 30 s and resumes the same run; `GET /health` returns JSON tick p50/p99, player counts and memory, and the server logs one `health ...` line per minute.
- **Pause and options:** `Esc` pauses offline play. You can set master, music, SFX and cry volumes, particle quality, screen shake, reduced motion and name tags; `M` or the HUD button mutes and cuts active cries.
- **Death screen:** a summary of the run.

## Reference-repo adoption

Behaviour ideas from seven open reference projects (Arena-2D, Tuxemon, pokerogue, pokemon-showdown, pkmn-engine, PokemonGameEngine, pokemon-emerald-arena) were rewritten as original pokeio code with no copied source, data rows, strings or assets. Delivered systems include the priority event bus and ability/item/condition hooks behind combat, forked RNG streams with a named roll ledger and seeded scenario corpus, rulesets and data overlays/schema/contract diagnostics, input epochs with a legal action oracle, move traits/profiles/tempo/recast/delayed attacks, arena props and elemental ground surfaces, objective/terrain feature modules, trainer and boss AI profiles, arena vows, reward draft, coin purse, eggs gacha and daily contracts, odds card and damage trace, combat tape, world checkpoints, ascension and tower boons, plus client overlays/panels for them. The full item map, clean-room boundary and verification evidence are in plan.md and docs/reference-repos/CONSOLIDATED.md.

## Tests

```
npm test
```

The suite is deterministic: the simulation draws every random choice from a seed (`shared/rng.js`), so a replay is just `{seed, players, input log, tick length}` and `test/determinism.test.mjs` proves that a JSON round trip replays to the same snapshot hash.

Alongside it: `npm run typecheck` (`tsc` with `checkJs` over `shared/`), `npm run lint:syntax`, `npm run format:check`, and a longer message fuzz with `FUZZ_MS=10000 npm test`.
- **Playtest harness**: `node tools/playtest.mjs --scenario all --seed 20261219 --json` runs deterministic scripted scenarios; see [`docs/PLAYTEST.md`](docs/PLAYTEST.md).

## Code layout

- `shared/sim.js` — the `World` class (state, tick loop) plus the module boundaries.
- `shared/world/` – `util.js` (constants and helpers), then `core`, `movement`, `combat`, `ai`, `progression`, `events`, `trainers`, `snapshot`. Each exports a mixin class (`WorldCore`, `WorldMovement`, …) and `sim.js` extends one chain of them; `shared/worldevents.js`, `shared/sites.js` and `shared/trainers.js` hold the pure world-event, exploration-site and trainer tables and hashes.
- `shared/rng.js` — the seeded PRNG; `shared/replay.js` — the replay format.
- `server.mjs` — wiring only: data load, sprites check, the room, the tick interval, graceful stop.
- `server/static.mjs` — the file handler (serves `public/`, `shared/`, `data/`; refuses anything else).
- `server/room.mjs` — one room: sockets, the message gate, snapshots. No http and no timers, so a test drives it with fake sockets.
- `public/index.html` — the shell: markup and a script tag, no style and no script body. `public/css/app.css` holds the styles, `public/js/` the client modules.
- `public/js/canvas.js` — the one place a canvas is sized for the device and given a context; the game view and the world map both go through it.
- `shared/features/` — feature modules (`<id>.js`, default export `{ id, on, init, tick, playerTick, input, snapshot, onEvent }`) loaded by `shared/features/registry.js` through the generated gitignored `index.js`; snapshots merge under `snap.f[id]`. `public/js/features/` mirrors it with client modules (`onSnapshot`, `drawWorld`, `drawHud`, `keys`, `panel`) loaded by `public/js/features/registry.js`; `zz-panel-dock.js` keeps feature panels hidden behind the Panels drawer.
- `tools/gen-features.mjs` writes both feature indexes (runs on prestart/pretest and smoke); `tools/smoke-features.mjs` ticks a World 600 times and exercises every feature hook with a 2 KB snapshot cap; `tools/api-map.mjs` writes `.loop/api.md`; `tools/loc-rate.mjs` reports landed counted lines.
- `tools/bench-tick.mjs` — CPU and bytes for one room tick. `tools/load-report.mjs` — what the first screen costs to download.

## Limits

The server is meant to run on a volunteer LAN machine, so every budget below is enforced in code and covered by a test.

| Limit | Value | Where |
| --- | --- | --- |
| Players per room | 30, then close code 1013 `Server full` | `server.mjs` (`MAX`) |
| Messages per client | 60/s, burst 90, then close code 1008 | `server.mjs` (token bucket) |
| Chat line | 120 characters, 700 ms between lines | `server.mjs` |
| Projectiles | 1200 per tick (further shots are dropped) | `shared/sim.js` (`BUDGET.proj`) |
| Strikes / zones | 200 / 120 | `shared/sim.js` (`BUDGET.strike`, `BUDGET.zone`) |
| Effects per snapshot | 600 (oldest dropped) | `shared/sim.js` (`BUDGET.fx`) |

Entity budget: `BUDGET` in `shared/sim.js` is the per-tick ceiling for projectiles, strikes, zones and snapshot effects. A burst of inputs cannot exceed it, and `test/limits.test.mjs` fires 5000 shots and 30 players' worth of volleys to prove the caps hold.

## Performance

`node tools/bench-tick.mjs [clients] [ticks]` measures one full room tick (30 fake clients, real world, real encoding) and prints CPU per tick, bytes on the wire, the `VIEW` distance and what compression costs. Measured on this repo's machine with 30 clients, 326 players, ~6,000 orbs and `VIEW = 1800`:

| | CPU per tick | Wire per tick |
| --- | --- | --- |
| one room tick, entities serialised once | 5.15 ms | 268 KiB |
| plus `perMessageDeflate` level 1 (shipped) | 8.9 ms | 51 KiB |

Ticks are every 50 ms (20 Hz); a full 30-player room measured p50 6.43 ms per tick, about 13% of the budget, and 9.7 KiB/s per client (about 292 KiB/s total) over ten minutes. See `docs/LOAD.md` for the method, the wire totals and the measured degradation point. Interest: a client is sent the wilds, projectiles, zones and effects inside the 1800-unit square around its camera (`createRoom({ view })` sets the radius, `Infinity` sends the world); trainers, bosses, its own player, anything without a position and the orb add/remove deltas are always sent, the deltas being world-wide. `node tools/bench-tick.mjs 30 600` prints the trade on one client: 12 of 328 entities kept, 10.33 KiB with the view against 83.60 KiB with no radius (-88%), so the room average is 8.93 KiB per client per tick before compression and 1.69 KiB after; the ~3.7 ms of extra CPU per tick is the deflate, not the filter. Orbs survive a dropped snapshot: every snapshot repeats the last two ticks of orb deltas and a client whose tick numbers jump asks for the range it missed (`{t:"orbs", from}`), which the room replays from a 2 s ring or answers with the whole set. That costs 0.18 KiB per client in the same bench (273.3 KiB per tick against 268.0 before). Compression is worth it because Wi-Fi, not the CPU, is what chokes first in a room.

`node tools/load-report.mjs` follows the shell's stylesheet and module graph and prints the first screen: **26 requests, 274 KiB raw, 89 KiB gzipped**. Nothing else is on that path — no sprite, cry or data file is fetched until a player joins, and sprites are requested one at a time as Pokémon are drawn. Text files are gzipped by `server/static.mjs` (cached per file version), so those 89 KiB are what actually crosses the wire.

Time to playable is measured in the browser: the client marks `performance.measure('pokeio:playable')` when the first frame with a live player is drawn and logs `[pokeio] playable in N ms with M sprites loaded`; the same numbers are on `window.__pokeio` (`playableMs`, `frames`, `sprites`).
