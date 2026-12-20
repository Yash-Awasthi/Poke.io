# PokemonGameEngine - reference notes

## Repo overview and licence boundary

PokemonGameEngine (`C:\_GH\_insp\pokemon\PokemonGameEngine`, untouched since 2024, ~378 MB mostly assets) is a C# 2D Pokemon-style RPG engine by Kermalis with three projects: the game (SDL2/Silk.NET/OpenGL, layout loaders, turn-based battles delegated to the separate PokemonBattleEngine library), an Avalonia `MapEditor`, and `PokemonDumper` for extracting data. Read for its structures, not its runtime: pokeio is a Node authoritative-tick browser game and cannot reuse any C#.

**Licence boundary.** Code is MIT (`LICENSE.md`, Copyright (c) 2022 Kermalis) - permissive, but we still copy nothing. The repo also bundles third-party libraries under their own licences (PokemonBattleEngine, SDL2, Silk.NET, Assimp, Newtonsoft.Json, Avalonia, SQLitePCLRaw), and its game data, sprites, cries, scripts and test tilesets are Pokemon IP or third-party art (README credits DeviantArt tileset authors) and are **not** covered by the MIT grant. pokeio keeps no assets in git and fetches its own data locally. Nothing below is code, data or art transfer; every item is an idea to rebuild originally in JavaScript.

Scope read: `World/` (maps, events, movement, encounters, time), `Script/` + `Assets/Script/`, `Pkmn/`, `Player/`, `Core/`, `Render/` (battle, GUIs, images, transitions), `Sound/`, `Item/`, `MapEditor/`, `TODO.txt`.

## Ranked adoptable ideas

Ranked by fit with pokeio's real-time tick, effort and player payoff. Effort: S, M, L. Priority: P1 do first, P2 next, P3 optional.

### 1. Active-partner field traits - P1, S

- **Source:** `World/EncounterMaker.cs` (`GetAffectedChance`, `GetAffectedEncounter`, `ShouldCancelEncounter`, `GetAffectedLevel/Gender/Nature`).
- **Behavior:** the lead party member's ability/item quietly rewrites wild encounters: a 50% chance to bias the roll toward one type, copy the partner's nature at 50%, flip encounter gender at 2/3, force the top level at 50%, double or halve encounter frequency, reduce it in matching weather, or cancel an encounter when the partner is 5+ levels above.
- **Why pokeio:** `ability-link` only matters in battle and `lure-module` is an item; no walking-time payoff exists for the active partner. This makes party choice felt between fights. Pair with a HUD chip naming the active trait whenever it fires so it never reads as a bug.
- **Sketch:** `shared/features/lead-traits.js` (`id: 'lead-traits'`, `playerTick`, `snapshot`) reads the active partner's ability/type via existing data, rolls from a private `hash32(seed, pid, stepCount)` stream (never `world.rand`, keeping replays bit-identical), and exposes two or three effects with a visible cue. `public/js/features/lead-traits.js` draws the chip and a short fx line.
- **Trigger:** automatic while walking; trait chip lights when a roll is modified.

### 2. Individual coat markings - P1, S

- **Source:** `Render/Images/SpindaSpotRenderer.cs`, `Render/Images/PokemonImageLoader.cs`.
- **Behavior:** a 32-bit per-individual personality value is split into four bytes; each byte picks one spot, with its low nibble shifting X and high nibble shifting Y around an anchor for that sprite (value 8 means centre). Marks are composited over the cached sprite, so two members of one species look different forever without storing art.
- **Why pokeio:** every same-species partner currently looks identical. A derived pattern gives each catch, hatch and trade a visible identity and makes LAN trading/duels personal. Pure client display, zero simulation risk. Distinguish shapes (blobs, bands, leaf-cuts) rather than colour alone so the marks survive colour-blind palettes.
- **Sketch:** `shared/features/coat-markings.js` exports a pure `markings(seed, id, speciesDex, form)` returning 3-5 shapes from a hash of stable identity fields (never copied anchor tables; generate original anchors from the hash). `public/js/features/coat-markings.js` caches an offscreen canvas per identity, composites it in `drawWorld` and card panels, and drops to two shapes for distant crowd sprites.
- **Trigger:** automatic on every wild, partner and camp-PC portrait; shown enlarged in the party/summary card.

### 3. Field-move permits - P1, M

- **Source:** `Assets/Script/FieldMoves.txt` (`Surf_Interaction`: `CheckPartyHasMove`, `YesNoChoice`, `BufferPartyMonNickname`), `World/Overworld.cs` (`GetBlockBehaviorScript`), `World/WorldConstants.cs` (`BlocksetBlockBehavior.Surf`, `Ledge_*`, `Stair_*`).
- **Behavior:** overworld obstacles and terrain are permissioned by a move known by a party member, with a yes/no prompt that names that member, then a short traversal state with its own movement rules and exit handling.
- **Why pokeio:** moves currently matter only in combat. Letting a partner's known move open a crossing or clear an obstacle ties team building to exploration. pokeio's Fly costs an upgrade point; it has no party-move-gated terrain (verified by grep).
- **Sketch:** `shared/features/field-moves.js` maps move tags to terrain: a Water move sets `p.fieldMove = {kind:'wade', until}` allowing a few seconds on water tiles with a ripple ring; a Grass/Steel/Normal move clears a seeded bramble node for an orb; a Flying move waives one Fly upgrade-point charge per region. Sent as `{f:'field-moves', op:'use'}`; `playerTick` counts down `until`; client draws the ring, prompt and timer. Staying server-authoritative needs one small core seam: the solid check in `shared/world/movement.js` consults `world.featurePass?.(world, p, tx, ty)` so the module can permit a tile type while its timer runs.
- **Trigger:** stand on the shore/bramble tile and press interact (or panel button); confirm prompt with partner nickname.

### 4. Ranch hand-off with FIFO move learning - P2, M

- **Source:** `Pkmn/DaycarePokemon.cs`, `Pkmn/BoxMoveset.cs` (`ShiftMovesUp`), `Pkmn/BoxPokemon.cs`.
- **Behavior:** a deposited creature gains EXP per step and levels without prompts while tracking `LevelsGained`. On level-up it learns the newest moves: empty slots fill first; when full, the oldest move is dropped and new ones append at the bottom. Stored records omit current HP and PP, so the returned creature comes back fresh.
- **Why pokeio:** its Day-Care (`eggs.js`) only produces eggs; the camp PC only stores. A camp ranch that progresses one benched partner through world time gives a reason to visit camp and returns a report ("+3 levels, learned X, forgot Y"), and it makes moveset maintenance part of planning.
- **Sketch:** `shared/features/ranch-handoff.js`: at a human's own camp, `input` ops `deposit` and `collect` move one benched partner into `{pid, since, level0, gains[], forgotten[]}` in the per-world WeakMap; walked distance advances progress (reuse the egg tracker's 800 px teleport guard) at one level per fixed chunk, capped at +3 levels; levels apply through the existing growth/makeMon path and learn the newest learnset moves with FIFO replacement. Only one partner per camp at a time; the client panel shows the report and the forgotten list so auto-learning is visible. Use world time or distance, never wall clock.
- **Trigger:** stand in your camp and press the panel action to hand off or collect.

### 5. Scene-direction scripts for staged moments - P2, L

- **Source:** `Script/ScriptContext.cs` (call stack, awaits on delay/message/movement/battle-return), `Script/ScriptCommands_Field.cs` (`LockAllObjs`, `LookLastTalkedTowardsPlayer`, `MoveObj`, `AwaitObjMovement`), `Script/ScriptMovement.cs`, `World/Objs/CameraObj.cs`.
- **Behavior:** a triggered script serialises its own steps and yields until each finishes: lock actors, walk or face them along a path, pan the camera to any object, print lines, then resume exactly where it paused.
- **Why pokeio:** its world events are mostly instant text/fx; a tiny await-style stage lets a relic uncover, NPC greeting or boss entrance breathe without new engine architecture. Run it as a per-viewer vignette so nobody else is frozen in a shared room.
- **Sketch:** `shared/features/scene-stage.js` holds per-player scene state `{scriptId, pc, waits}`; scripts are frozen step arrays chosen by hash of seed, town id and day, with steps `lock`, `face`, `walk`, `wait`, `say`, `camera`, `unlock`. `tick` advances waits and returns nothing to the sim; rewards (a single orb/EXP chunk) are emitted only through server-side `onEvent` validation. `public/js/features/scene-stage.js` uses ghost offsets for actors and a letterbox camera pan.
- **Trigger:** talk to a marked town NPC or step on a stage tile once per day.

### 6. Sight-cone ace trainers - P2, M

- **Source:** `World/Maps/MapEvents.cs` (`ObjEvent.TrainerType`, `TrainerSight`, `Flag`, `Script`), `Script/ScriptCommands_Trainer.cs` (`IsTrainerDefeated`, `DisableEventObjMovement`), `Trainer/TrainerCore.cs`; `TODO.txt` still lists trainer sight as unfinished, so treat this as a data-model idea, not a proven loop.
- **Behavior:** fixed trainers carry a facing and a sight length; spotting the player raises an alert, faces them and starts a challenge; winning sets a defeat flag that quiets the NPC.
- **Why pokeio:** travelling NPC trainers are wanderers; static gatekeepers at route chokepoints and town gates give places a memory and a skill check, and a win flag stops repeat ambushes.
- **Sketch:** `shared/features/sight-aces.js` places one ace per region at a hash-chosen road point, stores `{x,y,face,sight,pid,flag}` in a per-world WeakMap, and in `playerTick` tests distance plus a cone dot product and a sampled solid-tile line of sight. On trigger it opens a timed duel invite (reuse the friendly-duel path); defeat sets the per-player flag; snapshot rows drive the client's vision cone and alert icon.
- **Trigger:** walk into the cone; rematch only after leaving and returning if the flag allows.

### 7. Training vigour (contagious, step-decayed buff) - P2, S

- **Source:** `Pkmn/Pokerus.cs` (strain and days remaining packed into one byte: high nibble strain 1-15, low nibble duration `strain % 4 + 1`; infection roll 3/65536; spreads on a 1/3 roll only to immediate party neighbours, never back to the one that just passed it; expired carriers keep the strain mark as "cured" and cannot be reinfected).
- **Behavior:** a rare, log-silent condition that boosts training gain, spreads among neighbours in the party list, and decays over time; different strains last different windows and cured individuals remember the strain.
- **Why pokeio:** pokeio has no EV-style training, so translate the boost to level-chunk/bond gain. It rewards having a freshly caught partner in an active slot and makes party order matter. Tune the rarity far above 3/65536 for a short LAN session (for example 1/1024 per credited wild KO) and show the window clearly.
- **Sketch:** `shared/features/vigor-spark.js`: state stored per creature in the per-world WeakMap `{strain 1..15, left}`; a credited KO rolls an infection from a private hash stream; `playerTick` subtracts walked distance (ignore jumps over 800 px like the egg tracker) so each strain lasts `strain % 4 + 1` bands of walking; while active, `onEvent` EXP/bond grants get +50%, and an infection pass gives immediate party slots and co-op allies within 120 px a 1/3 chance, skipping the slot just infected; a cured creature keeps `{strain, cured:true}`. The client panel shows strain dot, bands left, a pulsing aura, and a "cured" tick.
- **Trigger:** random on KO; then automatic walking; shown in the party card and camp PC.

### 8. Pending evolution choice - P2, M

- **Source:** `Pkmn/Evolution.cs` (static queue of `(pkmn, evoData, canCancel)`, only level-up evolutions cancelable, held Everstone check), `Render/Pkmn/EvolutionGUI.cs` (move-learning queue after evolving).
- **Behavior:** evolution is queued instead of applied immediately; a held item blocks it; eligible evolutions can be declined and re-offer later; newly learned moves queue behind the evolution.
- **Why pokeio:** `shared/world/progression.js` evolves automatically at level (`evolve(p, to)`). A confirm step lets players keep a form they prefer for its move pool or sprite, and a held-item block adds a use for held items. Mid-battle evolution should resolve at the next safe moment, never inside a hit.
- **Sketch:** `shared/features/evo-choice.js`: the two `evolve()` call sites in `shared/world/progression.js` first ask `world.featureHoldEvo?.(p)`; while the module holds evolution, `playerTick` exposes `{from,to,canCancel}` once the player is alive and not mid-dash; `input` ops `accept`/`defer`; accept runs the existing evolve path and credits an `evolved` fx; defer re-queues with a step-distance cooldown; a held Everstone halts the queue. Client draws a compact modal with the two sprites and three buttons (Evolve / Not yet / Everstone).
- **Trigger:** level-up that would evolve; modal or panel prompt.

### 9. Partner passport with home-ground bond nudge - P2, S

- **Source:** `Core/OTInfo.cs` (original trainer name, female flag, trainer ID, secret ID, language enum), `Pkmn/PartyPokemon.cs` (`OT`, `MetLocation`, `MetLevel`, `MetDate`, `CaughtBall`), `Pkmn/Friendship.cs` (`GetAdjustedFriendship`: +1 when the current map equals the met map, +1 from Luxury Ball, x1.5 from Soothe Bell), `Player/Save.cs`, `Render/Pkmn/SummaryGUI.cs`.
- **Behavior:** each creature records original trainer identity plus where, at what level and when it was met, and its ball. Positive bond gains get small bumps for fighting on home ground or holding a comfort item.
- **Why pokeio:** `trade-offers.js` moves partners between players, but a traded mon carries no story. A passport gives caught, hatched and traded partners distinct provenance, travels through trades, and the home-ground nudge is a positive-only reason to take a partner back to its origin region. Keep the modifiers small and never penalise traded creatures.
- **Sketch:** `shared/features/partner-passport.js` stores per-partner `{otName, otId, metRegion, metKind:'caught'|'hatched'|'trade'|'starter', metDay, trades[]}` on first acquisition and appends an entry in `onEvent` for `trade`; `onEvent` on bond gains adds +1 in the met region and multiplies by an existing comfort item equivalent; `snapshot` sends only the active partner's passport; `public/js/features/partner-passport.js` adds a passport card with the origin line and a short trade trail. No wall-clock strings in the sim: store a day index from the shared day key or omit the day.
- **Trigger:** automatic on catch/hatch/trade; opened from the party card.

### 10. Paged dialogue reader with hold-to-accelerate - P2, S

- **Source:** `Script/ScriptContext.cs` and `Script/ScriptCommands_Messages.cs` (`AwaitMessageRead` vs `AwaitMessageComplete`, `MessageScale`), `Render/GUIs/StringPrinter.cs` (about 10 chars/s normally, 70 while a button is held; `\f` waits for a press, clears the page and continues; `\v` waits and resumes on the same page), `Render/Battle/BattleGUI_Tasks.cs`.
- **Behavior:** text reveals glyph by glyph, holding the confirm input accelerates it, one tap finishes the reveal and a second advances; control codes either clear the page or keep the current page for a short pause; the final press acknowledges.
- **Why pokeio:** narrative already exists across relics, couriers, rivals and hunt boards, but it arrives as toasts/feed lines. A single client-only reader makes multi-line story moments readable on phone and gamepad, with a fast-forward for repeat readers and a skip preference.
- **Sketch:** pure helpers in `public/js/letters.js` (`state = {pages, pi, shown, done}`; `reveal(dt, held)`, `tap()`, `autoAdvance(dt)`), wrapped by `public/js/features/letter-reader.js`: `onSnapshot` queues new multi-line `say` fx or story feed lines, `drawHud` draws the page with a speaker label and a hold hint, and key mapping Space/E/Enter. Client only: never gate simulation or timed prompts, remember a skip flag, honour reduced motion by revealing instantly.
- **Trigger:** push of any multi-line story fx; reader auto-opens and dismisses on the last page.

### 11. Adaptive audio hand-off and positioned priority cues - P2, S

- **Source:** `Sound/MusicPlayer.cs` (`BeginNewMusicAndBackupCurrentMusic`, `FadeToBackupMusic`), `Sound/SoundChannel.cs` (`Panpot`, `GetLeftVol`/`GetRightVol`, `Priority`, `GetState`), `Sound/SoundMixer.cs` (priority-sorted channel list), `Core/BackTask.cs` (fades retargeted, not stacked).
- **Behavior:** starting a special track snapshots the current music (asset, sample offset, loop offsets, pitch, pan, priority), cuts to the special track, then restores the snapshot and fades it back in. Each one-shot voice carries volume, linear pan, pitch and priority; higher priority voices mix first and fades run per sample.
- **Why pokeio:** `docs/AUDIO.md` describes one static 16-bar 25.6 s loop, and cues are distance-gated only and stay centred. A boss/duel/league hand-off that resumes route music at the same bar keeps the scene's energy, while panning nearby fight cues by horizontal screen offset and quietening far or lower-priority sounds makes LAN fights easier to read. Keep UI, personal and cry cues centred and offer a mono option.
- **Sketch:** small seam in `public/js/audio.js`: `handoff(tier)` swaps the lead/chord tables on the same 8-step bar grid and remembers the step counter to resume; `play(kind, type, {pan, gain, priority})`, sampled at the 50 ms `schedule()` tick. `public/js/features/score-mix.js` reads `onSnapshot` and `fx` to request `'battle'`/`'boss'` hand-off for boss, duel and league windows, computes pan from each fx's screen-space x relative to the camera, distance falloff from the player, and priority tiers (ambient 1, fight 2, personal/cry 3). Persist a mono toggle beside the existing mix settings.
- **Trigger:** boss, duel, league or special music windows; every spatial cue drawn for a fight.

### 12. Condition-driven idle cadence - P3, S

- **Source:** `Render/Battle/BattlePokemon.cs` (`UpdateAnimationSpeed`, `UpdateMaskColor`), `Render/Images/AnimatedImage.cs` (`SpeedModifier`, `IsPaused`).
- **Behavior:** frozen pauses idle frames; paralysis, sleep or HP at 25% or lower halves animation speed; status tints pulse except frozen, which stays static; a substitute swaps the sprite.
- **Why pokeio:** status is currently shown by rings and tint (`sprite-style.js` `modulationFor`, `cvd-glyphs`). Cadence adds a non-colour cue: a sleeping or badly hurt partner visibly breathes or bobs slower, and a frozen one stops entirely.
- **Sketch:** `public/js/features/idle-cadence.js` reads the entity status and hp ratio from `state`, computes `cadence = frozen ? 0 : (asleep || para || hp<=25% ? 0.5 : 1)` in a pure helper (testable), and `drawWorld` scales only the sprite's bob/flap phase, never movement, cooldown rings or projectiles. Reduced-motion users get a static pose. No shared module or snapshot field.
- **Trigger:** automatic on status change or dropping to 25% HP.

## Already delivered upstream or skipped

- **Height planes / elevation masks** (`World/WorldUtils.cs`, `World/Maps/MapLayout.cs`, `World/Objs/Obj_Movement.cs`, `MapEditor/UI/ElevationConverter.cs`): an 8-bit set of valid heights per block with stairs as the only height change and art/collision/talk resolved per plane. Interesting (bridges over walkable ground), but pokeio is continuous pixel space with one flat world and no depth-sorted layers; it needs a large core movement and render rewrite, so defer until verticality is a stated goal.
- **Day/night tint and seasonal time bands** (`Render/World/DayTint.cs` 24-entry colour table with minute interpolation, `World/OverworldTime.cs` season-dependent hour cut-offs, Deerling/Sawsbuck month form, Burmy per-map form): pokeio has `night-scout`, `aurora-sky`, `sky-omens`, `climates`, `seasonal-bounty`; the cosmetic month-form hook is not worth a module on its own.
- **Weather visuals, battle weather mapping and battle backgrounds** (`Core/BattleMaker.cs`, `World/Maps/MapDetails.cs`): `weather-fronts`, `terrain-react`, `ENVIRONMENT.md`.
- **Tile animation data and tileset animation loader** (`World/Data/TileAnimationData.cs`, `TilesetAnimationLoader.cs`): `tile-motion` already animates water/grass procedurally.
- **Eggs, daycare egg cycles, hatch-on-step** (`Player/Daycare.cs`, `Pkmn/Pokedata/EggMoves.cs`): `eggs`, `candy`, `fossil-*` cover the player loop; the compatibility meter is a thin UI addition not worth a module. The daycare's levelling idea is adopted in idea 4.
- **Pokedex seen/caught/shiny/form ledger** (`Player/Pokedex.cs`) and **characteristic epithets** (`Pkmn/Characteristic.cs`): `field-journal`, `collection-gallery`, `wanderer-codex`, `personality.js`/`trait-field`, `type-aptitude` cover identity and collection.
- **Flags/Vars/GameStats counters, badges, money, save bundle, PC boxes, inventory pouches, "new item" bag flags** (`Core/FlagsVars.cs`, `Core/GameStats.cs`, `Player/Save.cs`, `Pkmn/PCBoxes.cs`, `Item/InventorySlot.cs`, `Item/InventoryPouch.cs`): profile ledgers, `region-badges`, `achievements`, camp PC, `milestone-titles` cover this space; binary save formats are irrelevant. The bag's "new" pip is a possible five-line cosmetic if a bag panel ever needs it.
- **Turn-based battle internals** (`Render/Battle/ActionsBuilder.cs`, `SwitchesBuilder.cs`, `TargetsGUI.cs`, `BattleGUI_*.cs`, `BattlePokemonParty.cs`, faint replacement): built for sequential multi-battler turn selection; pokeio's real-time combat already has `slot-cast`, `auto-swap`, `damage-preview`, `threat-marker`, `aim-lookahead`.
- **Known-info scouting HUD** (`Render/Battle/BattlePokemon.cs` `_useKnownInfo`, `BattleGUI_Events.cs` explicit reveals): a good fit only for a fog-duel mode where the server sends each viewer revealed fields only; pokeio currently sends full snapshots and `threat-marker` already provides intel. Park until a hidden-info mode exists.
- **Seamed multi-map stitching and warps** (`World/Maps/Map_Connection.cs`, `World/Warp.cs`): pokeio is one procedural chunked map with towns via `route-graph`; seams solve a problem it does not have.
- **Grid movement rules** (ledges, spin tiles, bike, facing-cone talk, block behaviours) and `MapEditor` tools (`MovementImage.cs` flood fill/eyedropper, `ConnectionEditor`, `EncounterEditor` odds display): block-grid only; the editor is a desktop tool with no player trigger. A read-only debug overlay is useful but not a shippable feature.
- **Visual polish pieces** (`Render/GUIs/TripleColorBackground.cs` slanted three-band shader, `Render/Transitions/BattleTransition_Liquid.cs` 2.5 s wipe, `Render/Images/AnimatedImage.cs` multi-frame sprites, party tile bounce): `env-theme`, `fx-theme`, `tile-motion`, `juice-pack`/`juice-burst`, `aurora-sky` already own this space; the triptych shader is the weakest idea in the batch.
- **Ambient NPC wander/patrol/sleep leashes** (`World/Objs/EventObj.cs`): pokeio's travelling NPC trainers and camp NPCs already provide ambient motion; a second movement vocabulary adds little.
- **Sound mixer, input manager, asset loader, debug log** (`Sound/SoundMixer.cs`, `Input/InputManager.cs`, `Core/AssetLoader.cs`, `Debug/Log.cs`): pokeio's `audio.js`/`sound.js`, `input.js`/`gamepad.js`, lazy sprites and fetch/MANIFEST pipeline already cover this; no audio assets can be taken.
- **`TODO.txt` wishlist** (title screen, bag GUI, nickname GUI, trainer money, PC/Mart, hidden items, etc.): either unfinished upstream or already covered by pokeio's menus and economy. Do not cite unfinished entries (including trainer sight) as working mechanisms.

## Clean-room note

This note was written from read-only inspection of `C:\_GH\_insp\pokemon\PokemonGameEngine`; the repo was not modified and nothing was copied into pokeio. No C# source, script files, binary tables, species data, sprites, cries or audio were transferred. Implementation sketches above deliberately replace the reference's tables and formats with original, seed-derived JavaScript under pokeio's own MIT `LICENSE`/`NOTICE` and asset policy (`data/` and `public/sprites|items|cries` stay fetched/git-ignored). Anyone implementing a card should design from this description and pokeio's existing modules, not from the C# source; where a sketch needs numbers or anchor tables (for example markings in idea 2 or the audio plan in idea 11), derive original ones procedurally rather than reproducing the reference's data.
