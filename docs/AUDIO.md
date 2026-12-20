# Audio

pokeio has no downloaded music or sound-effect assets. The background route loop and every one-shot sound cue are synthesized in the browser with WebAudio from code in `public/js/audio.js`. The only audio files are real Pokémon cries, and those are not in the repository: `npm run fetch` (`tools/fetch-data.mjs` then `tools/fetch-cries.mjs`) downloads the 1025 latest cries from the PokeAPI cries repository into `public/cries/{dexId}.ogg` on your own machine, records the count and checksum in `data/MANIFEST.json`, and the directory stays git-ignored. Without that fetch the game still runs; each cry request fails silently and nothing else changes.

The audio code is split in two modules:

- `public/js/sound.js` is pure and DOM-free. It holds the frozen tables and math: `CRY_PITCH = [0.9, 1.0, 1.12]`, `MIX_DEFAULT = { music: 1, sfx: 1, cries: 1 }`, `MIX_KEY = 'pokeio-mix'`, `CUE_NAMES`, `CUE_FAMILY`, and the functions `cryPitch`, `evolutionStage`, `normalizeMix`, `masterGain`, `channelGains`, `cryVolume`, `cueForEvent` and `cueProfile`.
- `public/js/audio.js` is the engine: the `Audio` class creates the audio graph, schedules the music loop, synthesizes cues and plays cries.

`public/js/main.js` wires the modules to the game: it applies the stored mix at boot, starts audio on the first mode button, routes fx events to cues and calls `audio.cry` with an evolution stage.

## How audio works

Nothing is created at page load. `new Audio()` reads `localStorage` and builds the note list for the route loop; no `AudioContext` and no audio element exist yet. The context is created in `Audio.start()`, whose only call site is the first statement of `start(mode, extra)` in `main.js`, reached only from the six mode buttons on the title screen (`#offlineBtn`, `#brBtn`, `#lanBtn`, `#watchBtn`, `#dailyBtn`, `#teamBtn`). That click is the user gesture that satisfies browser autoplay policies, so no sound plays before it. `Audio.play()` and `Audio.cry()` return silently while `this.ctx` is undefined or the player is muted.

### Music: the route loop

After `start()`, the engine builds one mono 0.5 s white-noise buffer and a 25% pulse periodic wave (16 Fourier coefficients, `imag[n] = (2 / (n * π)) * sin(n * π * 0.25)` for n = 1..15). A 50 ms `setInterval` calls `schedule()`, which fills every step that starts before `ctx.currentTime + 0.25`; playback begins 0.1 s after `start()`.

The loop is an original 16-bar chiptune written inline in `audio.js` (`LEAD`, `CHORDS`, `TRIAD`, `STEP`):

- Tempo 150 BPM, one step per eighth note, `STEP = 60 / 150 / 2 = 0.2` s. Eight steps make a bar (1.6 s), so the 128-step, 56-note loop lasts 25.6 s and wraps with `step % steps`.
- Chords, one per bar: `D A Bm G D A G A G A F#m Bm G A D D`. Triads: D = D–F♯–A, A = A–C♯–E, Bm = B–D–F♯, G = G–B–D, F#m = F♯–A–C♯.
- Every step schedules six layers, all routed to the `music` gain:

| Layer         | Waveform                   | Pitch                                                  | Duration                             | Envelope start | Frequency sweep |
| ------------- | -------------------------- | ------------------------------------------------------ | ------------------------------------ | -------------- | --------------- |
| Lead          | 25% pulse (`this.pulse`)   | LEAD note, e.g. `F#5:2 A5:2 D6:3 C#6:1`                | `d * STEP * 0.95` s                  | 0.32           | none            |
| Arpeggio      | square                     | octave 4 triad tone, `[0, 1, 2, 1][s % 4]`             | `STEP * 0.6` s (0.12 s)              | 0.08           | none            |
| Bass          | triangle                   | triad root octave 2, doubled an octave up on odd steps | `STEP * 0.9` s (0.18 s)              | 0.45           | none            |
| Kick          | sine                       | 150 Hz                                                 | 0.12 s, on steps where `s % 4 === 0` | 0.6            | 150 → 40 Hz     |
| Backbeat hiss | high-passed noise, 1500 Hz | —                                                      | 0.1 s, on steps where `s % 4 === 2`  | 0.3            | none            |
| Hat hiss      | high-passed noise, 7000 Hz | —                                                      | 0.03 s, every step                   | 0.12           | none            |

Every tone and hiss envelope starts at its listed gain and ramps exponentially to 0.001 over its duration. The loop is static (no variation or fade), and it keeps playing while the Settings dialog is open: opening Options pauses an offline match, but audio is not paused or ducked.

### Cues: WebAudio one-shots

`audio.play(kind, type)` checks `this.ctx` and `this.on`, then dispatches on `kind` (see the cue reference). Unknown names do nothing; there is no fallback cue. Two helpers build every cue:

- `tone(t, f, dur, { type = 'square', vol = 0.3, to, out = this.sfx, wave })`: one oscillator at frequency `f`, exponentially ramped to `to` over `dur` when `to` is given, with a gain node starting at `vol` and ramping exponentially to 0.001 by `t + dur`; the oscillator stops at `t + dur + 0.02`. Passing `wave` uses the periodic wave instead of `type`.
- `hiss(t, dur, vol, hp = 4000, out = this.sfx)`: the 0.5 s noise buffer through a high-pass `BiquadFilter` at `hp` Hz, gain `vol` ramping exponentially to 0.001 over `dur`.

Both default to the `sfx` channel. Every `play()` cue uses that default; only `schedule()` passes `out: this.music`.

### Cries: plain audio elements

`audio.cry(id, stage = 0)` does not use WebAudio. It creates `new window.Audio('/cries/' + id + '.ogg')`, sets `playbackRate = cryPitch(stage)`, sets `preservesPitch = false` (inside a try/catch for engines without the property) so the rate actually changes pitch, sets `volume = cryVolume(this.mix, this.volume)`, and calls `play().catch(() => {})`. Cries therefore bypass the WebAudio master gain node; mute is enforced by an early return instead. See "Cries and evolution stage" for the stage, pitch and volume rules.

## Controls

| Control       | Where                                                                         | Range / values    | Stored in                                  | Controls                                                        |
| ------------- | ----------------------------------------------------------------------------- | ----------------- | ------------------------------------------ | --------------------------------------------------------------- |
| Music         | Settings dialog, `#setMusic` (range, step 0.05)                               | 0..1, default 1   | `settings.music`, mirrored to `pokeio-mix` | The synthesized route loop only                                 |
| Sound effects | Settings dialog, `#setSfx` (range, step 0.05)                                 | 0..1, default 1   | `settings.sfx`, mirrored to `pokeio-mix`   | Every one-shot cue fired through `audio.play()`                 |
| Cries         | Settings dialog, `#setCries` (range, step 0.05)                               | 0..1, default 1   | `settings.cries`, mirrored to `pokeio-mix` | The Pokémon cry elements only                                   |
| Mute          | HUD button `#muteBtn` (`SOUND ON` / `SOUND OFF`) and the `M` key              | on / muted        | `pokeio-mute`                              | Everything: master gain to 0 plus `play()`/`cry()` early return |
| Master volume | Settings dialog master slider injected by `sound-mix` (`#feat-master-volume`) | 0..1, default 0.5 | `pokeio-volume`                            | Final level for music, effects and cries                        |

**Opening Options.** The Settings dialog (`#settings`, `role="dialog"`, "Paused · Settings") is opened with `OPTIONS` on the title screen (`#menuSettingsBtn`), `OPTIONS (Esc)` in the HUD (`#settingsBtn`), or `Esc` when `Esc` is not dismissing chat, the Pokédex, the Journey screen, the world map or a learn-move prompt. `Resume (Esc)`, `Esc` again, or `Quit to title` closes it. Opening moves focus to the first control (the Music slider) and closing restores focus. The three audio sliders are the first controls in the dialog; each is a native range input wrapped in its `<label>`, so "Music", "Sound effects" and "Cries" are also their accessible names. All three range from 0 to 1 inclusive in 21 stops of 0.05.

**Live apply.** Each slider uses `oninput`, so dragging or arrowing applies continuously: the handler writes `+value` into `settings` and calls `applySettings()`. `applySettings()` sends `{ music, sfx, cries }` to `audio.setMix()`, which updates the channel gains immediately when audio has started and persists `pokeio-mix`; it then stores the whole `settings` object in `localStorage`. Every other Options change re-runs the same call. An offline match pauses while the dialog is open; LAN play does not; the `sound-options` feature pauses music while Options is open and restores it when the dialog closes.

**Mute.** `#muteBtn` lives in the HUD tool row (`#tools` inside `#hud`), so it appears when a game starts and is not on the title screen. Its text flips between `SOUND ON` and `SOUND OFF`; clicking calls `audio.toggle()`, which flips `this.on`, writes `pokeio-mute`, sets master gain to 0 or back to the saved master volume, and returns the new state. Muting never changes the sliders, `settings` or `pokeio-mix`. The `M` key (`e.code === 'KeyM'`) clicks `#muteBtn`. `M` only works while a game is running (`if (!src) return`), when the Settings dialog is closed, the chat input is not focused, and keyboard focus is not inside `input, select, textarea, button, a` or `[role="dialog"]`. In practice `M` does nothing on the title screen, while Options is open, or right after clicking any button (focus stays on the button), and holding `M` toggles on each auto-repeat because the handler has no `e.repeat` guard.

**Master volume.** `audio.volume` is read from `pokeio-volume` at page load (default 0.5) and changed by `audio.setVolume(v)`, which clamps to 0..1, persists `pokeio-volume`, and updates the master gain immediately. The `sound-mix` client feature injects the master range slider into the Settings dialog and keeps it synced with `audio.volume`; `sound-options` adds accessible names/value text and pauses/restores music while Options is open.

**Reduced motion does not mute audio.** `settings.motion` (OS `prefers-reduced-motion` by default, or the "Reduced motion" checkbox) feeds `document.documentElement.dataset.motion` and the renderer's motion policy (`public/js/feedback.js`). Neither `audio.js`, `sound.js`, `feedback.js` nor `applySettings()` couples motion to `audio.on`, the mix or the master level. Reduced motion stops flashes, shake, wobble and decoration particles; cues, cries and music keep playing unchanged. Silence is controlled only by mute and the three sliders.

**No sound before the first click.** There is no title-screen music, no cry prefetch and no audio from the attract loop. `new Audio()`, `audio.setMix(...)` at boot and `audio.toggle()` never create an `AudioContext`; `start()` is the only place `new AudioContext()` runs, and `play()`/`cry()` are no-ops until then. Every cry call site is after `start()`.

**Mute-button sync and cry cut.** The `sound-mix` feature syncs `#muteBtn` text and `aria-pressed` to `audio.on` on load and after clicks; `sound-cut` wraps `audio.cry` and pauses any active cry element as soon as the mixer is muted (button click, `M`, or an external `audio.on` flip).

## Cue reference

All 20 cues dispatched by `Audio.play(kind, type)`. Every cue outputs on the `sfx` channel (gain `0.5 * mix.sfx`), starts at `t = ctx.currentTime`, and ramps every envelope exponentially from its listed `vol` to 0.001 over the note duration. In the Sound column: "square", "sawtooth", "triangle" and "sine" are oscillator types; "pulse" is the 25% periodic wave; `a→b` is an exponential frequency ramp from `a` to `b` over the duration; "hiss(dur, vol, hp)" is the high-pass noise burst; `p = TYPE_PITCH[type] || 440` (fallback 440 Hz for a missing or unknown type). Only `cast`, `melee`, `aoe`, `beam` and `self` use `p`; the other 15 cues ignore `type`.

Trigger rules: `near(e, players)` is Euclidean distance under 900 px from the local player, using the event position or `players.get(e.id)` when the fx has no x/y; `dmg` cues use 700 px; `mine` means `e.id === me?.id`. `cueForEvent(e)` in `public/js/sound.js` maps fx kinds to cue names; `onFx` in `public/js/main.js` applies proximity and ownership.

| Cue        | Fires when                                                                                                   | Sound                                                                                                                                                                                                       | Channel |
| ---------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `cast`     | fx `proj`, `multi`, `zone` or `strike` within 900 px (passes `e.t`)                                          | square `2p → p`, 0.12 s, vol 0.12                                                                                                                                                                           | sfx     |
| `melee`    | fx `melee` within 900 px (passes `e.t`)                                                                      | hiss(0.08 s, 0.25, 2000) + square `p → p/2`, 0.08 s, vol 0.12                                                                                                                                               | sfx     |
| `aoe`      | fx `aoe` or `quake` within 900 px (passes `e.t`)                                                             | hiss(0.35 s, 0.3, 300) + sawtooth `p/2 → 60`, 0.35 s, vol 0.12                                                                                                                                              | sfx     |
| `roll`     | fx `roll` (dodge roll) within 900 px                                                                         | hiss(0.18 s, 0.2, 2500) only, no tone                                                                                                                                                                       | sfx     |
| `beam`     | fx `beam` within 900 px (passes `e.t`)                                                                       | sawtooth `2p → p/2`, 0.35 s, vol 0.1 + hiss(0.3 s, 0.15, 3000)                                                                                                                                              | sfx     |
| `boom`     | fx `boom` (strike detonation) within 900 px                                                                  | hiss(0.5 s, 0.45, 150) + sine `120 → 30`, 0.5 s, vol 0.5                                                                                                                                                    | sfx     |
| `self`     | fx `self`, `shield` or `weather` within 900 px (passes `e.t`)                                                | 3 square notes at +0, +0.06, +0.12 s: `p`, `1.25p`, `1.5p`, 0.08 s each, vol 0.1 (at 440 Hz: 440, 550, 660 Hz)                                                                                              | sfx     |
| `hit`      | fx `dmg` within 700 px, neutral damage (not immune, not resisted, not super or critical)                     | hiss(0.1 s, 0.35, 800) + square `220 → 80`, 0.1 s, vol 0.15                                                                                                                                                 | sfx     |
| `super`    | fx `dmg` within 700 px, `e > 1` or truthy crit flag `c`                                                      | hiss(0.18 s, 0.45, 500) + square `330 → 60`, 0.18 s, vol 0.2                                                                                                                                                | sfx     |
| `resist`   | fx `dmg` within 700 px, `0 < e < 1`                                                                          | hiss(0.05 s, 0.12, 1200) + triangle `180 → 110`, 0.09 s, vol 0.16                                                                                                                                           | sfx     |
| `orb`      | fx `pick` with `mine`, orb code `'e'` (map exp orb) or `'x'` (exp orb dropped on a knockout)                 | square at random 1320 + `Math.random() * 200` Hz (1320–1520 Hz), 0.05 s, vol 0.05                                                                                                                           | sfx     |
| `item`     | fx `pick` with `mine`, any other item                                                                        | 2 square notes at +0 and +0.08 s: 988, 1319 Hz, 0.12 s each, vol 0.15                                                                                                                                       | sfx     |
| `lvl`      | fx `lvl` with `mine`; fx `learn` with `mine`; fx `raid` with `mine`; once per completed quest in `questDone` | 4 pulse notes at +0, +0.09, +0.18, +0.27 s: 523, 659, 784, 1047 Hz (C5 E5 G5 C6), 0.14 s each, vol 0.18                                                                                                     | sfx     |
| `evo`      | fx `evo` with `mine`; fx `fly` with `mine`; fx `badge` with `mine`; fx `win` (any player)                    | 7 pulse notes at +0, +0.12, +0.24, +0.36, +0.48, +0.60, +0.72 s: 392, 523, 659, 784, 659, 784, 1047 Hz, 0.2 s each, vol 0.2                                                                                 | sfx     |
| `ko`       | fx `ko` with `mine` (the local player was knocked out)                                                       | square `600 → 60`, 0.6 s, vol 0.25                                                                                                                                                                          | sfx     |
| `boss`     | fx `challenge` with `mine`; fx `feed` with a truthy `e.boss`                                                 | 3 sawtooth notes at +0, +0.30, +0.60 s, each `220 → 440` over 0.25 s, vol 0.18                                                                                                                              | sfx     |
| `throw`    | fx `throw` (a Poké Ball is thrown) within 900 px                                                             | hiss(0.12 s, 0.18, 1500) + sine `200 → 480`, 0.12 s, vol 0.14                                                                                                                                               | sfx     |
| `shake`    | fx `ball` (the ball connects with a target and a catch roll starts) within 900 px                            | 2 ticks at +0 and +0.08 s: square 900 Hz, 0.025 s, vol 0.12 + hiss(0.025 s, 0.08, 3000) each                                                                                                                | sfx     |
| `caught`   | fx `catch` with `mine` (successful catch; played directly in `onFx`)                                         | 5 pulse notes: 523, 659, 784, 1047 Hz at +0, +0.07, +0.14, +0.21 s (0.14 s, vol 0.18), then 1319 Hz at +0.28 s (0.36 s, vol 0.22); hiss(0.35 s, 0.12, 6000) at +0.30 s; hiss(0.25 s, 0.08, 8000) at +0.42 s | sfx     |
| `breakout` | fx `free` within 900 px (wild Pokémon broke free or a trainer dodged the ball)                               | hiss(0.2 s, 0.22, 250) + triangle `140 → 55`, 0.22 s, vol 0.28                                                                                                                                              | sfx     |

### Type pitches

`TYPE_PITCH` in `audio.js` holds 18 base frequencies; any other or missing type falls back to 440 Hz.

| Type     |  Hz | Type    |  Hz | Type   |  Hz |
| -------- | --: | ------- | --: | ------ | --: |
| fire     | 330 | poison  | 233 | ghost  | 208 |
| water    | 262 | ground  | 147 | dragon | 175 |
| electric | 660 | flying  | 523 | dark   | 185 |
| grass    | 294 | psychic | 587 | steel  | 740 |
| ice      | 880 | bug     | 392 | fairy  | 784 |
| fighting | 196 | rock    | 165 | normal | 440 |

Type-pitched examples: `cast` with a fire move (330 Hz) plays 660 → 330 Hz; `self` with a water move (262 Hz) plays 262, 327.5, 393 Hz; a cue with no type (for example `hit` or `throw`) uses 440 Hz where `p` is used; `weather` passes its boosted type, so it is type-pitched too.

### Trigger notes

- Damage effectiveness decides the hit cue in `cueForEvent`: `e === 0` (immune) plays nothing; `0 < e < 1` plays `resist`; `e > 1` or a critical `c` plays `super`; otherwise `hit`.
- `weather` uses the same proximity route as `self` (type-pitched within 900 px); when the weather aura is the local player's (`mine`), `onFx` also shows the boosted-type dialogue line.
- `catch` is handled directly by `onFx` and plays `caught`; `catch` is not routed through `cueForEvent`. The catch branch then shows the dialogue, unlocks profile entries, plays a cry, counts the catch and runs quest checks (which can add `lvl`).
- The ball `shake` cue fires once per throw, when the `ball` fx is emitted on contact. The simulation emits a single `ball` fx, then one `catch` or one `free` fx; it is not a three-wobble sequence. The fx kind `shake` (a world prop shaking) is not routed and is silent.
- `throw` was added for the ball throw; `roll` remains only for dodge rolls.
- `evo` also plays for the global `win` event even when someone else won (`profile.bump('wins')` is the only part gated by `mine`), for badges and for `fly`. `evo`/`form` events with `mine` show a dialogue line; `evo` runs the evolve quest and plays a cry for the new species when `e.sp` is present.
- `ko` plays only for the local player's own knockout; scoring a KO does not play `ko` (it can complete a KO quest, which plays `lvl`).
- `questDone` is the only `audio.play` call outside `onFx`: it plays `lvl` once for each quest completed in that call.
- `boss` plays for `challenge` (a leader challenges you) and for feed events flagged `boss` (gym leaders, Elite Four/champion, raid bosses). Ordinary feed lines are silent.
- `caught` shares its first four pitches with `lvl`, at a faster 70 ms spacing, then adds 1319 Hz and two high hisses.

## Cries and evolution stage

### Stage calculation

`evolutionStage(sp, species, max = 2)` in `public/js/sound.js` walks `from` links backwards from the species key to the root and returns the number of hops, clamped to 0..2:

- `sp` must be a non-empty string and `species` a non-null object, otherwise 0.
- Starting at `current = sp`, steps = 0: a missing own key (including prototype names such as `toString`), a non-object entry, or a revisited key (cycle) returns 0 for the whole chain.
- `from = species[current].from`: when it is `null`, `undefined` or `''`, the root is reached and the result is `min(steps, max)`. When `from` is any other non-string value (including `0` and `false`), the result is 0. Otherwise steps increments, `current = from`, and the walk continues.
- The whole chain is validated before clamping, so a broken link, non-string link or cycle anywhere returns 0 rather than a partial count. `max` is truncated and floored at 0, and non-finite `max` falls back to 2.

In the real data (`data/species[sp].from`, built from PokeAPI's `evolves_from_species.name`), all 1025 species have chains of length 0, 1 or 2 with no cycles or dangling references: 541 species are stage 0, 363 stage 1 and 121 stage 2. Stone, item and trade evolutions are ordinary `from` links (Onix → Steelix is one hop); branching lines give every branch the stage of its depth (Eevee → Vaporeon is stage 1; Poliwag → Poliwhirl → Poliwrath and Politoed are stages 0, 1, 2). Form keys such as `charizard-mega-x` are Pokémon keys, not species keys, and are not passed to `evolutionStage`.

`main.js` resolves the cry file id with `dex(sp) = data.pokemon[data.species[sp]?.base]?.id`, the National Dex number of the species' default variety. Species whose `base` differs from the species key (for example `mimikyu` → `mimikyu-disguised`, `wormadam` → `wormadam-plant`) use the default-variety id and cry.

### Pitch table

`CRY_PITCH = [0.9, 1.0, 1.12]`; `cryPitch(stage)` maps the stage to the audio element's `playbackRate` (with `preservesPitch = false`):

| Evolution stage | Playback rate | Sound                          | Examples (species key → dex id)                                                                          |
| --------------: | ------------: | ------------------------------ | -------------------------------------------------------------------------------------------------------- |
|               0 |           0.9 | Lower and slower: unevolved    | Bulbasaur → 1, Charmander → 4, Pidgey → 16, Eevee → 133, Mewtwo → 150, Rayquaza → 384, Mimikyu → 778     |
|               1 |           1.0 | Normal pitch: first evolution  | Ivysaur → 2, Charmeleon → 5, Pidgeotto → 17, Pikachu → 25, Vaporeon → 134, Steelix → 208, Wormadam → 413 |
|               2 |          1.12 | Higher and faster: final stage | Venusaur → 3, Charizard → 6, Pidgeot → 18, Raichu → 26, Poliwrath → 62, Politoed → 186                   |

`cryPitch` input handling: `0`, fractions below 1, negative numbers, `NaN`, `±Infinity`, `undefined`, `null` and non-numbers all give 0.9; finite positives are truncated toward zero and clamped to 2, so `1.9` gives 1.0 and `2.5`, `3`, `99` give 1.12. `audio.cry(id)` with no stage uses stage 0 (0.9).

### Volume formula

`cryVolume(mix, master)` returns `clamp01(0.7 * mix.cries * master)`:

- `mix.cries` is the normalized Cries channel (finite number clamped to 0..1; invalid or missing falls back to 1).
- `master` is `audio.volume`, clamped to 0..1; a non-finite or non-number value defaults to 0.5.
- With defaults (`cries = 1`, master 0.5): `0.7 * 1 * 0.5 = 0.35`. With cries 0.5 and master 0.8: `0.7 * 0.5 * 0.8 = 0.28`. With cries 1 and master 1: 0.7, the ceiling. Music and sound-effect levels never enter this formula.
- The value is assigned once to the element's `.volume` when the cry starts. Slider or master changes affect only cries started afterwards.

### When cries play

| Event                                        | Code path              |  Delay | Species                                                                      | Stage heard                                             |
| -------------------------------------------- | ---------------------- | -----: | ---------------------------------------------------------------------------- | ------------------------------------------------------- |
| Run start (any mode button)                  | `start()` in `main.js` | 400 ms | Partner from `spawnChoice()`                                                 | Stage 0 in practice (starters are roots)                |
| Respawn                                      | `#respawnBtn` handler  | 300 ms | New partner from `spawnChoice()`                                             | Stage 0 in practice                                     |
| Evolution (`evo` fx, `mine`, `e.sp` present) | `onFx`                 |   none | Evolved species `e.sp`                                                       | New species' stage                                      |
| Mega / Dynamax (`form` fx, `mine`)           | `onFx`                 |   none | No cry: the `form` fx carries no `sp`; the `evo` cue and dialogue still play | —                                                       |
| Party swap (`swap` fx, `mine`)               | `onFx`                 |   none | Current form's species `p.sp` from the snapshot                              | Swapped-in species' stage                               |
| Catch (`catch` fx, `mine`)                   | `onFx`                 |   none | Caught species `e.sp`                                                        | Caught species' stage (a wild stage-2 catch plays 1.12) |

There is no ditto or transform code in the game, so no cry site exists for it. The two delayed cries are not cancelled if the player leaves before the timer fires.

A cry that cannot play is simply silent: a missing `/cries/{id}.ogg` (404 because `npm run fetch` was not run), a decode failure or an autoplay rejection is swallowed by `a.play().catch(() => {})`. A falsy `id`, a muted player or audio that has not started returns before creating an element. There is no fallback synthesized cry, and a cry skipped while muted is not replayed on unmute.

## Volume and mix math

### Signal path

```
Music (WebAudio, scheduled route loop):
  oscillator / noise buffer -> per-note envelope gain (vol -> 0.001)
    -> music gain = 0.22 * mix.music
    -> master gain = on ? volume : 0        (masterGain)
    -> AudioContext.destination

Sound effects (WebAudio, every audio.play cue):
  oscillator / noise buffer -> per-note envelope gain (vol -> 0.001)
    -> sfx gain = 0.5 * mix.sfx
    -> master gain = on ? volume : 0
    -> AudioContext.destination

Cries (HTMLAudioElement, bypasses the WebAudio graph):
  /cries/{id}.ogg
    playbackRate = cryPitch(stage)          0.9 / 1.0 / 1.12
    volume       = clamp01(0.7 * mix.cries * master)
    -> browser media output
```

Only the master gain node connects to `ctx.destination`; both channel nodes connect only to it. `channelGains(mix)` returns the channel weights without the master factor: music 0.22, sound effects 0.5, cries 0.7 at mix 1. The cries weight is applied only inside `cryVolume`, alongside the master level; there is no WebAudio cries node.

### Constants and defaults

| Quantity           | Value                                                                  | Where                                                              |
| ------------------ | ---------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Mix defaults       | `{ music: 1, sfx: 1, cries: 1 }`                                       | `MIX_DEFAULT` in `sound.js`; `settings` defaults in `main.js`      |
| Mix storage key    | `'pokeio-mix'`                                                         | `MIX_KEY` in `sound.js`                                            |
| Channel weights    | music `0.22 * mix.music`, sfx `0.5 * mix.sfx`, cries `0.7 * mix.cries` | `channelGains` in `sound.js`                                       |
| Master level       | default 0.5, clamped 0..1, non-finite → 0.5                            | `audio.js` constructor and `setVolume`; `masterGain` in `sound.js` |
| Master gain node   | `0` when muted, else `clamp01(volume)`                                 | `masterGain` in `sound.js`                                         |
| Cry element volume | `clamp01(0.7 * cries * master)`                                        | `cryVolume` in `sound.js`                                          |
| Cry pitch table    | `[0.9, 1.0, 1.12]`, max stage 2                                        | `CRY_PITCH`, `MAX_CRY_STAGE` in `sound.js`                         |
| Mute flag          | `on = read('pokeio-mute', '0') !== '1'` (only exact `'1'` mutes)       | `audio.js` constructor                                             |
| Envelope floor     | every tone/hiss ramps exponentially to 0.001 over its duration         | `tone`, `hiss` in `audio.js`                                       |

### Worked examples

Values are linear gain, not decibels.

| Case              | Master / unmuted | Mix music / sfx / cries | Music node | SFX node | Effective music (node × master) | Effective SFX (node × master) |                   Cry element volume |
| ----------------- | ---------------- | ----------------------- | ---------: | -------: | ------------------------------: | ----------------------------: | -----------------------------------: |
| Defaults          | 0.5 / on         | 1 / 1 / 1               |       0.22 |      0.5 |                            0.11 |                          0.25 |                                 0.35 |
| Custom            | 0.8 / on         | 0.35 / 0.6 / 0.4        |      0.077 |      0.3 |                          0.0616 |                          0.24 |                                0.224 |
| All sliders 0     | 0.5 / on         | 0 / 0 / 0               |          0 |        0 |                               0 |                             0 |                                    0 |
| Muted             | 0.5 / off        | 1 / 1 / 1               |       0.22 |      0.5 |                               0 |                             0 | no element created (`cry()` returns) |
| Master 0, unmuted | 0 / on           | 1 / 1 / 1               |       0.22 |      0.5 |                               0 |                             0 |            0 (element still created) |
| Everything max    | 1 / on           | 1 / 1 / 1               |       0.22 |      0.5 |                            0.22 |                           0.5 |                                  0.7 |
| Quiet mix         | 0.5 / on         | 0.5 / 0.25 / 0.75       |       0.11 |    0.125 |                           0.055 |                        0.0625 |                               0.2625 |

Applying per-layer envelope peaks at defaults (effective SFX scale 0.25, music scale 0.11): `boom`'s sine (vol 0.5) peaks at 0.125 and its hiss (0.45) at 0.1125; `super`'s hiss (0.45) at 0.1125 and tone (0.2) at 0.05; `hit`'s hiss (0.35) at 0.0875; music lead (0.32) at 0.0352 and kick (0.6) at 0.066.

Mute and a zero master are different states. Muting (`on === false`) sets master gain to 0 and makes `play()` and `cry()` return before scheduling or creating anything; the channel nodes keep their mix values, and unmuting restores the saved master volume. A master of 0 while unmuted is silent but does not short-circuit: WebAudio notes still schedule into a zero-gain master and cry elements are still created with volume 0. Muting does not cut off a cry that is already sounding, because cries bypass the master gain node and are not tracked.

### Persistence and load order

| Key             | Value                                                                                                                                                            | Written by                                                                                             | Read by                     |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------- |
| `pokeio-mute`   | `'1'` muted, `'0'` unmuted; only exact `'1'` mutes                                                                                                               | `Audio.toggle()` (mute button, `M` key)                                                                | `Audio` constructor at load |
| `pokeio-volume` | Decimal string 0..1, default `'0.5'`; clamped, non-finite parsed value → 0.5                                                                                     | `Audio.setVolume()` only (console; no UI caller)                                                       | `Audio` constructor at load |
| `pokeio-mix`    | JSON `{"music":n,"sfx":n,"cries":n}`, each finite 0..1; corrupt or non-object JSON falls back to `{1,1,1}`, invalid channels to 1                                | `Audio.setMix()`: at boot from `settings`, on every `applySettings()`, and through legacy `setVolumes` | `Audio` constructor at load |
| `settings`      | JSON object with `music`, `sfx`, `cries` plus the other Options values (`particles`, `shake`, `names`, `quiet`, `motion`, `motionUser`); corrupt JSON → defaults | `applySettings()` on any Options change or OS reduced-motion change while `motionUser` is false        | `main.js` once at load      |

All four keys are per-origin. `localStorage` reads and writes in `audio.js` and `store` in `main.js` are wrapped in try/catch: when storage is unavailable the game runs on defaults and persists nothing.

Boot order in `main.js`:

1. `settings` is parsed from `localStorage`, defaults fill any missing key (`music`, `sfx`, `cries` are 1), saved keys override, and saved `cries` is sanitized: a non-number or non-finite value becomes 1, a finite value is clamped to 0..1, and a stored 0 stays 0. Saved `music` and `sfx` get no such check.
2. `new Audio()` reads `pokeio-mute`, `pokeio-volume` and `pokeio-mix`.
3. `audio.setMix({ music: settings.music, sfx: settings.sfx, cries: settings.cries })` runs immediately, before any gesture, merging over the loaded mix, normalizing, and writing the result back to `pokeio-mix`.

Consequences:

- A valid numeric channel in `settings` wins over the same channel in `pokeio-mix`. Because `settings` supplies the default 1 for any missing audio key, a legacy `settings` without `cries` (or corrupt/missing `settings`) overwrites a stored `pokeio-mix.cries` with 1. Editing `pokeio-mix` alone does not change the reloaded mix; edit `settings` (or move the sliders).
- A malformed saved `settings.cries` becomes 1 (not the `pokeio-mix` value). A malformed saved `settings.music` or `settings.sfx` falls through inside `setMix` to the `pokeio-mix` value, then to 1; the range input shows its midpoint until moved, and the next slider input heals the stored value.
- `setVolume` clamps and persists legacy `pokeio-volume` strings via `Number()`: for example `'0.4'` → 0.4, `'abc'` → 0.5, `'-2'` → 0, `'2'` → 1.
- `pokeio-mute` values other than `'1'` (including `'0'`, `''` or an absent key) mean sound on.
- `setMix(input)` merges a plain object over the current mix, clamps out-of-range channels, ignores invalid or inherited values, writes `pokeio-mix` and returns the new mix. `setMix({})` changes nothing and re-persists; `setMix()` with no argument resets the mix to `{ music: 1, sfx: 1, cries: 1 }` and persists it.
- `setVolumes(music, sfx)` is kept as a legacy wrapper for the old two-slider API: it calls `setMix({ music, sfx })`, leaves `cries` untouched, and now persists `pokeio-mix` like any other `setMix`.

## Debugging and tuning

`window.__pokeio` exposes the live audio state:

- `window.__pokeio.audio` is the module's `Audio` instance. Before the first mode click it has `on`, `volume`, `mix`, `song`, and `ctx`, `master`, `music`, `sfx` are undefined. After start it also has `ctx`, `master`, `music`, `sfx` (gain nodes), `noise`, `pulse`, `step` and `next`. Methods: `start()`, `setMix(input)`, `setVolumes(music, sfx)`, `setVolume(v)`, `toggle()`, `cry(id, stage)`, `play(kind, type)`, `tone(...)`, `hiss(...)`, `schedule()`.
- `window.__pokeio.mix` is a live getter returning `audio.mix`, so it updates after slider changes and console `setMix` calls.

Inspect in the browser console (game page, devtools Console):

```js
// Current mix and gain values (after the first mode click for the gain nodes)
({ on: __pokeio.audio.on, volume: __pokeio.audio.volume, mix: { ...__pokeio.audio.mix }, state: __pokeio.audio.ctx?.state });
({ master: __pokeio.audio.master?.gain.value, music: __pokeio.audio.music?.gain.value, sfx: __pokeio.audio.sfx?.gain.value });
JSON.parse(localStorage.getItem('settings') || '{}');
JSON.parse(localStorage.getItem('pokeio-mix') || 'null');
```

Preset a mix, mute or master level before reload. `settings` is what the game re-applies at boot, so edit `settings` for the three channels (the other Options keys are kept):

```js
(() => {
  const s = JSON.parse(localStorage.getItem('settings') || '{}');
  Object.assign(s, { music: 0.35, sfx: 0.6, cries: 0.4 });
  localStorage.setItem('settings', JSON.stringify(s));
  location.reload();
})();
```

```js
localStorage.setItem('pokeio-mute', '1'); // '0' or removing the key unmutes
location.reload();
```

```js
localStorage.setItem('pokeio-volume', '0.8');
location.reload();
```

Reset the audio settings to defaults while keeping the other Options values:

```js
(() => {
  const s = JSON.parse(localStorage.getItem('settings') || '{}');
  delete s.music;
  delete s.sfx;
  delete s.cries;
  localStorage.setItem('settings', JSON.stringify(s));
  for (const k of ['pokeio-mute', 'pokeio-volume', 'pokeio-mix']) localStorage.removeItem(k);
  location.reload();
})();
```

Reset everything including the other Options values: `for (const k of ['pokeio-mute', 'pokeio-volume', 'pokeio-mix', 'settings']) localStorage.removeItem(k); location.reload();`. The same edits can be made in DevTools → Application → Local Storage, followed by a reload.

Live tuning without reload, while a game is running:

```js
__pokeio.audio.setMix({ music: 0.35, sfx: 0.6, cries: 0.4 }); // updates gains now, persists pokeio-mix
__pokeio.audio.setVolume(0.8); // persists pokeio-volume
__pokeio.audio.toggle(); // flips and persists pokeio-mute; the HUD button label does not update until clicked
__pokeio.audio.play('caught'); // audition any cue
__pokeio.audio.cry(25, 2); // Pikachu cry at stage 2 (playbackRate 1.12)
```

`setMix` from the console does not update `settings`. The next Options change (any control) re-sends `settings.music`, `settings.sfx` and `settings.cries` over the mix, and a reload re-applies `settings` at boot, so make tuning survive reload by changing `settings` or the sliders. Changes to `localStorage` while the page is open do not apply until reload; there is no `storage` listener. `audio.play` and `audio.cry` are silent no-ops before start or while muted.

Where to tune constants in source (tests pin several of these numbers, so update the matching test):

| What                                        | Constant / function                                                                      |
| ------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Channel weights 0.22 / 0.5 / 0.7            | `channelGains` in `public/js/sound.js`                                                   |
| Default mix `{1,1,1}`                       | `MIX_DEFAULT` in `public/js/sound.js`; keep the `settings` defaults in `main.js` in sync |
| Mix key `'pokeio-mix'`                      | `MIX_KEY` in `public/js/sound.js`                                                        |
| Master gate and default 0.5                 | `masterGain` in `public/js/sound.js`; `'0.5'` default in `public/js/audio.js`            |
| Cry level 0.7 and default master 0.5        | `cryVolume` in `public/js/sound.js`                                                      |
| Cry pitch table and max stage               | `CRY_PITCH`, `MAX_CRY_STAGE`, `cryPitch` in `public/js/sound.js`                         |
| Mute and master storage keys                | `MUTE_KEY`, `VOL_KEY` in `public/js/audio.js`                                            |
| Music layer envelopes                       | `schedule()` in `public/js/audio.js`                                                     |
| Cue envelopes and recipes                   | `play()` in `public/js/audio.js`                                                         |
| First note offset 0.1 s and 50 ms scheduler | `start()` in `public/js/audio.js`                                                        |

## Accessibility

- **Sound is never the only feedback cue.** Mute only flips `audio.on`; `onFx` plays sounds alongside the renderer fx and DOM text without gating either on audio state. Every cue has a visual or text equivalent:

| Audio                                                                                | Visual / text equivalent                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hit`, `super`, `resist`                                                             | Floating damage labels: `24!` for super effective, `(6)` in grey for resisted, `No effect` for immune, separate `CRIT` and `x3` combo tags, `+n` heal; hurt mark, particle burst (more on super/critical) and screen shake for the local player (shake follows the shake setting and reduced motion). Labels are characters and words, never colour alone. `feedback.js` `damageLabel` returns `'12'`, `'24!'`, `'6~'`, `'No effect'`, `'33! CRIT'`, `'5 x3'`. |
| `cast`, `melee`, `aoe`, `beam`, `boom`, `self`, `roll`, `throw`, `shake`, `breakout` | Renderer fx: attack lunge, quake/boom shake and dust, beam spark, aoe dust, self aura, roll dust, ball burst. A failed catch also prints `It broke free!` or `Dodged the ball!` as floating text. Weather shows a type-weather label and, for the local player, the dialogue line `"<name>! <Type> moves are boosted."`                                                                                                                                        |
| `orb`, `item`                                                                        | Gold pickup particles; the exp bar, ball count and held-item label update in the HUD; a held item also shows a floating name label.                                                                                                                                                                                                                                                                                                                            |
| `lvl`                                                                                | Floating `Lv UP!` label, star particles, HUD level and exp bar. Quest completion adds a dialogue line `Quest complete: <label>` and updates the quest list; raids add `RAID CLEAR!` and a feed line.                                                                                                                                                                                                                                                           |
| `evo`                                                                                | Dialogue text (evolution, Mega/Dynamax, `Flew to <town>!`, badge or league win, learn-move line), form-burst or star particles, sprite/name/status changes in the HUD.                                                                                                                                                                                                                                                                                         |
| `caught`                                                                             | Dialogue `Gotcha! <name> was caught!` plus milestone lines (starter unlock, mastery, shiny), floating `Gotcha!` label, capture particles, picker refresh, dex/profile counts.                                                                                                                                                                                                                                                                                  |
| `ko`                                                                                 | Death dialog (`role="dialog"`, `aria-modal="true"`) with `"<name> fainted! KO'd by <killer>."`, run stats and best runs; other players' KOs appear in the feed.                                                                                                                                                                                                                                                                                                |
| `boss`                                                                               | Dialogue for challenges, a feed line, and dialogue for boss feed lines.                                                                                                                                                                                                                                                                                                                                                                                        |
| Cries                                                                                | The partner's name and level in the HUD, its sprite and name tag on the canvas; evolution, catch and swap also have the dialogue, toast and sprite changes above. A cry never carries information absent from the screen.                                                                                                                                                                                                                                      |

- **Live regions.** `#feed` and `#toast` carry `role="status"`, so feed lines and toasts are announced politely. `#dialog` and `#banner` have no `role` or `aria-live`, so dialogue-driven events and the win banner are visual-only for screen readers; canvas-drawn labels are not exposed either (`#game` is `role="img"` with a text `aria-label`).
- **Labels.** Each Options slider and checkbox is wrapped in its `<label>`; the headless settings test confirms `#setCries` has the accessible name "Cries". `#muteBtn` exposes its state through its text (`SOUND ON` / `SOUND OFF`) and has no `aria-pressed`. The button is inside `#hud`, so it is not visible on the title screen, where Options sliders are the only audio controls (and audio itself is silent until a mode starts).
- **Reduced motion.** Disables shake, flashes, wobble and decoration particles while keeping gameplay identical; it never mutes, lowers or otherwise changes audio.
- **No autoplay.** No `AudioContext` or audio element exists before the click on a mode button, so nothing plays on load, on the title screen or in the attract loop.
- **Mute persists.** `pokeio-mute` survives reload and silences both WebAudio output (master gain 0) and new cries (early return). The saved state is honoured even though the button label starts as `SOUND ON` until clicked.
- **Not verified.** No screen-reader (NVDA, JAWS, VoiceOver) pass has been run; the statements above are static code and HTML facts plus the headless accessible-name check in `test/sound-settings.test.mjs`.

## Tests

| File                                                                   | Tests | What it pins                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------------------------------------------- | ----: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test/sound.test.mjs`                                                  |    20 | Pure helpers in `sound.js`, no DOM: frozen tables (`CRY_PITCH`, `MIX_DEFAULT`, `MIX_KEY`, `MIX_CATEGORIES`, `CUE_NAMES` with all 20 names, `MAX_CRY_STAGE`), `cryPitch` and `evolutionStage` edge cases (clamping, truncation, cycles, broken links, prototype names), `normalizeMix`, `masterGain`, `channelGains`, `cryVolume`, every `cueForEvent` route and the exact damage rule order (immune → resisted → super/crit → hit), `CUE_FAMILY` completeness/distinctness and `cueProfile` safety, purity of `sound.js` (no imports, DOM, timers, `Math.random`, `Date.now`, `performance.now`), determinism and domain bounds.                                                                                                       |
| `test/audio.test.mjs`                                                  |    37 | The `Audio` engine with a fake `AudioContext`, `localStorage` and `window.Audio` (with `setInterval` stubbed): mute and master persistence, one master gain between every channel and the destination, `setVolume` clamping, silence before `start()` and while muted, every required cue (`hit`, `resist`, `super`, `caught`, `lvl`, `throw`, `shake`, `breakout`) scheduling output and sounding distinct, unknown cues as no-ops, `setMix` merge/clamp/persist and corrupt-storage fallback, channel gains 0.22/0.5, legacy `setVolumes`, cry stage pitch with `preservesPitch === false`, cry volume `0.7 * cries * master`, cry guards and rejected-play safety, single context on repeated `start()`, storage-failure tolerance. |
| `test/sound-settings.test.mjs`                                         |     1 | Headless Chrome against a real server: `#settings` opens from the title screen; `#setCries` exists, is visible, is a range 0..1 step 0.05, has an accessible name matching "cries"; moving each slider updates `settings` and `window.__pokeio.audio.mix` live; values survive reload; the mute button toggles text, `pokeio-mute` and `audio.on` without changing the mix. Skips cleanly when `POKEIO_SKIP_HEADLESS=1`, `data/game.json` is absent or no Chrome binary is found.                                                                                                                                                                                                                                                      |
| `test/sound-a11y.test.mjs`                                             |    14 | Static/import checks: labelled Music, Sound effects and Cries sliders in a modal dialog, `settings.cries` default, `applySettings` calls `audio.setMix` with all three channels, `#setCries` handler persists, every `audio.cry(dex(...))` call passes `evolutionStage(..., data.species)`, `window.__pokeio` exposes `audio`, mute/master keys and silent guards in `audio.js`, `setMix` and the five new cues exist, `sound.js` purity and tables.                                                                                                                                                                                                                                                                                   |
| `test/a11y.test.mjs`, `test/feedback.test.mjs`, `test/static.test.mjs` |    26 | Audio-UI pins: `#toast` and `#feed` are `role="status"`; every input is labelled; `#muteBtn` keeps `SOUND ON` and toggles between `SOUND ON`/`SOUND OFF`; reduced-motion and damage-label behaviour; static serving.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

Run the sound tests from the repository root:

```sh
node --test test/audio.test.mjs test/sound.test.mjs test/sound-settings.test.mjs test/sound-a11y.test.mjs
node --test test/a11y.test.mjs test/feedback.test.mjs test/static.test.mjs
```

At the time of writing: 72 tests pass, 0 fail (37 + 20 + 1 + 14) and 26 pass, 0 fail. Without Chrome or fetched data the headless settings test is reported as skipped, not failed.

### Adding a cue safely

The sound layer has two halves that are kept in step by hand: the synth in `Audio.play()` (`public/js/audio.js`) and the frozen metadata in `public/js/sound.js`. `Audio.play()` does not read `CUE_FAMILY`; it is design and test metadata, and some of its simplified profiles (for example `roll` or `orb`) differ from what `audio.js` actually schedules. The cue reference above is taken from `audio.js`.

1. **Name the cue in `sound.js`.** Append the name to `CUE_NAMES` and add a `buildProfile('<name>', '<family>', <noise>, [ { at, hz, dur, wave, to? }, ... ])` entry to `CUE_FAMILY`. Families must be unique strings; the note, duration and noise signature must differ from every other cue; `wave` is one of `square`, `triangle`, `sawtooth`, `sine`, `pulse`; `hz` and `dur` are positive finite numbers. Keep `sound.js` pure: no imports, no `audio.js`, no `window`/`document`/`localStorage`/`AudioContext`/`navigator`/`globalThis`, no timers, no `Math.random`, `Date.now` or `performance.now` (the purity test fails on those tokens).
2. **Choose how it fires.**
   - Event-routed cue (shared by fx kind): add `case '<fx kind>': return '<cue>';` in `cueForEvent` (`sound.js`). `onFx` then plays it for that fx within 900 px (`audio.play(sound, e.t)`), except `dmg` (700 px, no type); for `weather`, the same branch also runs `say` when `mine`. Keep `dmg` cases inside the existing `case 'dmg'` in its current order, with immunity first.
   - Caller-handled cue (personal or global): return `null` from `cueForEvent` for that kind and add an `else if (e.k === '<kind>' && mine) audio.play('<cue>'[, e.t]);` branch in `onFx`. Only one `else if` branch runs per event, so branch order matters. Give the event a visual or text equivalent in the same branch if it does not already have one.
3. **Write the synth branch in `Audio.play()`.** Add `else if (kind === '<cue>') { ... }` using `this.tone(...)` and `this.hiss(...)`. All cues default to the `sfx` channel (`out = this.sfx`), controlled by the Sound effects slider; only pass `out: this.music` for a music-layer sound. `t` is `this.ctx.currentTime` and `p = TYPE_PITCH[type] || 440`. Use only original synthesis: no audio files, no new dependencies, no changes to the fetch steps. The `!this.ctx || !this.on` guard at the top of `play()` keeps the cue silent before the first click and while muted; never call `start()` from a cue.
4. **Type-pitched cues.** A cue receives a type only when the caller passes one (`onFx` passes `e.t` on the routed branch). Explicit branches and `questDone` pass none, so `p` is 440. Use `p`, `p * k` or `p / k` in the recipe if the cue should vary by move type, as `cast`, `melee`, `aoe`, `beam` and `self` do.
5. **Update the tests that know cue names.** In `test/sound.test.mjs`, add the name to `EXPECTED_CUE_NAMES`; add the event kind → cue pair to `NON_DMG_ROUTE_ENTRIES` (or to the explicit-null lists for a caller-handled cue). In `test/audio.test.mjs`, add the name to `ALL_CUES` for the generic output/silence tests and add a distinctness check using the existing `cueSignature(cue[, type])` helper where useful. `test/sound-settings.test.mjs` needs no change unless `settings`, the Options controls or `window.__pokeio` change.
6. **Verify.** Check syntax (`node --check public/js/sound.js && node --check public/js/audio.js && node --check public/js/main.js`), run the sound tests and the a11y/feedback/static tests above, and format only the touched files with Prettier using the repo config (`.prettierrc.json`). Never add audio files under `public/` or new dependencies.

## Known gaps and behaviours to know

- The mute button label is not synced from `pokeio-mute` on load: after a muted reload it reads `SOUND ON` until the first click, which unmutes. The button has no `aria-pressed`.
- `M` only works during a running game with Options closed and focus outside buttons, inputs, links and dialogs, and it repeats while held. The title screen has no mute button; use the Options sliders there.
- There is no master-volume slider; the master level stays at 0.5 in normal play unless `pokeio-volume` is preset or `setVolume` is called from the console.
- Opening Options pauses an offline match but not the music, and not a LAN match.
- `settings` overrides `pokeio-mix` at boot and rewrites it before any gesture, so edit `settings` to change the reloaded mix.
- Muting does not stop a cry that is already playing.
- Immune damage (`e === 0`) plays no cue. Before this sound pass it played `hit`.
- `shake` fires once at ball contact, not per wobble; the world-prop `shake` fx kind is silent. `throw` now covers ball throws; `roll` covers dodge rolls only.
- A remote player's weather aura plays the type-pitched `self` cue within 900 px; your own weather aura also shows the dialogue line.
- Evolution (`evo`) plays a cry at the new species' stage, but Mega/Dynamax form events carry no species and therefore play no cry, only the `evo` cue and dialogue.
- `#dialog` and `#banner` are not live regions, so dialogue lines and the win banner are not announced to screen readers; canvas damage labels are not exposed either.
- `README.md` still describes "music and SFX volume" in the options bullet; the dialog has Music, Sound effects and Cries.

## File map

| File                                                                                                     | Role                                                                                                                                           |
| -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `public/js/sound.js`                                                                                     | Pure tables and math: cry pitch and stage, mix normalization, gains, cry volume, event-to-cue routing, cue profile metadata.                   |
| `public/js/audio.js`                                                                                     | `Audio` class: WebAudio graph, route-loop scheduler, 20 cue recipes, cry playback, persistence of mute, master and mix.                        |
| `public/js/main.js`                                                                                      | Settings and Options wiring, first-gesture start, `onFx` trigger routing, cry call sites with evolution stage, `window.__pokeio` debug handle. |
| `public/index.html`                                                                                      | Settings dialog with the three labelled audio sliders; HUD mute button.                                                                        |
| `public/js/feedback.js`                                                                                  | Motion policy and `damageLabel`; no audio coupling.                                                                                            |
| `tools/fetch-cries.mjs`                                                                                  | Downloads the 1025 cries to `public/cries/{id}.ogg` during `npm run fetch`; records the checksum in `data/MANIFEST.json`.                      |
| `test/sound.test.mjs`, `test/audio.test.mjs`, `test/sound-settings.test.mjs`, `test/sound-a11y.test.mjs` | Sound-layer tests.                                                                                                                             |
