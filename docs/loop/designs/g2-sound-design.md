# G2 Sound design pass — Field Guide Sound

Status: build-tick specification (iteration 8), branch `loop/iter-8-g2-sound-design`.
Baseline: `58bc705` (V1 Daylight Field Guide merged; `npm test` 331 pass / 0 fail, `typecheck` clean, `lint:syntax` 116 files parse, `format:check` clean).
Scope: distinct cry pitch per evolution stage, a 20-cue synthesized palette covering hit/resist/super, catch/breakout, level-up, evolution and boss beats, a persisted three-channel mix (`music`/`sfx`/`cries`) under one master volume and mute, and a Cries slider in Options.

## 1. Decision

Adopt **Field Guide Sound** as the game's audio identity: the existing original route chiptune plus short synthesized WebAudio cues, shaped so every gameplay beat has a recognizable, non-overlapping voice. All music and effects are synthesized at runtime by `public/js/audio.js` with oscillators, a filtered-noise buffer and one pulse wave; no audio files are downloaded, bundled or fetched for music or SFX. PokeAPI cries served from `/cries/<id>.ogg` remain the only sampled voices. One master gain carries volume and mute; three persisted mix categories (`music`, `sfx`, `cries`) scale each layer; cries are pitched per evolution stage so a base form, middle form and final form sound like the same creature at different ages.

The layer contract:

| Layer         | Identity                                                                                                                                     | Gain                                                                                            |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Music         | One 16-bar D-major route loop (pulse lead, square arpeggio, triangle bass, sine kick, noise snare/hat) at 150 BPM eighth-note steps.         | `0.22 * music` into master (`channelGains`).                                                    |
| SFX           | 20 synthesized cues from `tone()` (square default, optional glide) and `hiss()` (high-passed noise); type-pitched cues read `TYPE_PITCH[t]`. | `0.5 * sfx` into master; every `play(kind, type)` cue goes to the `sfx` bus.                    |
| Cries         | PokeAPI OGG samples through one `HTMLAudioElement` per cry; `playbackRate` shifts pitch without preserving tempo.                            | Element volume `0.7 * cries * master`, clamped to 0..1; muted when the master mute flag is off. |
| Master / mute | One master gain node is the only path to `destination`; mute zeroes it and silences cries. Master level persists in `pokeio-volume`.         | `masterGain(on, volume)` = `on ? clamp01(volume) : 0`. Default volume 0.5.                      |

## 2. Cry pitch by evolution stage

`CRY_PITCH = [0.9, 1.0, 1.12]` (frozen, `sound.js`), indexed by a stage clamped to `0..MAX_CRY_STAGE` where `MAX_CRY_STAGE = 2`.

| Stage | Meaning                               | `CRY_PITCH[stage]` | Playback effect       |
| ----- | ------------------------------------- | ------------------ | --------------------- |
| 0     | Base / baby form (root of `from`)     | 0.9                | 10% slower and lower  |
| 1     | Middle form (one `from` hop)          | 1.0                | Native pitch          |
| 2     | Final form (two `from` hops, clamped) | 1.12               | 12% faster and higher |

### 2.1 Stage computation (`evolutionStage(sp, species, max = 2)`)

Walk `species[sp].from` back to a root and count hops. Return `Math.min(steps, limit)` when `from` is `null`, `undefined` or `''`; return `0` for a non-string or empty `sp`, a non-object table, a missing species key, a non-object entry, a non-string `from`, or any cycle seen during the walk. `limit` defaults to 2 and is truncated to a non-negative integer. `cryPitch(stage)` maps non-numbers, non-finite values and negatives to `CRY_PITCH[0]` (0.9), truncates finite positives, and clamps to `MAX_CRY_STAGE`; `cryPitch(9)` is 1.12 and `cryPitch('1')` is 0.9.

### 2.2 Playback path (`Audio.cry(id, stage = 0)`)

- Returns early when `!this.on`, `!this.ctx` or `!id`, so nothing plays before `start()` (the click-driven start handler) or while muted.
- Creates `new window.Audio('/cries/${id}.ogg')`.
- Sets `a.playbackRate = cryPitch(stage)` and `a.preservesPitch = false` inside `try/catch`; pitch follows rate rather than time-compensating.
- Sets `a.volume = cryVolume(this.mix, this.volume)` = `clamp01(0.7 * mix.cries * master)`; at defaults (cries 1, master 0.5) this is 0.35.
- Calls `a.play().catch(() => {})`.

The default `stage = 0` exists for defensive compatibility; every call site passes `evolutionStage(sp, data.species)`.

### 2.3 Stage pitch table and examples (`data/game.json`)

The shipped data has 1025 species keys: 541 at stage 0, 363 at stage 1, 121 at stage 2; maximum `from` depth 2; zero cycles or broken links; 19 branching parents (Eevee has 8 children). The 0..2 clamp is a no-op for the shipped data and is enforced for malformed input by `test/sound.test.mjs`.

| Species                      | Dex id          | `from`    | Stage | `playbackRate` |
| ---------------------------- | --------------- | --------- | ----- | -------------- |
| bulbasaur                    | 1               | null      | 0     | 0.9            |
| ivysaur                      | 2               | bulbasaur | 1     | 1.0            |
| venusaur                     | 3               | ivysaur   | 2     | 1.12           |
| pichu                        | 172             | null      | 0     | 0.9            |
| pikachu                      | 25              | pichu     | 1     | 1.0            |
| raichu                       | 26              | pikachu   | 2     | 1.12           |
| eevee                        | 133             | null      | 0     | 0.9            |
| vaporeon / jolteon / sylveon | 134 / 135 / 700 | eevee     | 1     | 1.0            |
| magikarp                     | 129             | null      | 0     | 0.9            |
| gyarados                     | 130             | magikarp  | 1     | 1.0            |

### 2.4 Cry call sites in `public/js/main.js`

| Site (line) | Trigger                                      | Call                                                       |
| ----------- | -------------------------------------------- | ---------------------------------------------------------- |
| 392         | Run start, 400 ms after `audio.start()`      | `audio.cry(dex(sp), evolutionStage(sp, data.species))`     |
| 591         | Own `evo` (or `form` carrying `sp`) event    | `audio.cry(dex(e.sp), evolutionStage(e.sp, data.species))` |
| 610         | Own `swap` event (current mon from snapshot) | `audio.cry(dex(p.sp), evolutionStage(p.sp, data.species))` |
| 618         | Own `catch` event                            | `audio.cry(dex(e.sp), evolutionStage(e.sp, data.species))` |
| 1115        | Respawn button, 300 ms later                 | `audio.cry(dex(sp), evolutionStage(sp, data.species))`     |

`dex(sp)` resolves `data.pokemon[data.species[sp]?.base]?.id`, so form aliases play the base form's cry sample.

## 3. Cue set and sound grammar

All 20 names in `CUE_NAMES` have a branch in `Audio.play(kind, type)` and a frozen profile in `CUE_FAMILY`. Common helpers: `t = ctx.currentTime`; `p = TYPE_PITCH[type] || 440`; `tone(t, f, dur, { type = 'square', vol = 0.3, to, out = sfx, wave })` with exponential glide to `to` and exponential decay to 0.001; `hiss(t, dur, vol, hp = 4000, out = sfx)` high-pass noise. Type-scaled cues (`cast`, `melee`, `aoe`, `beam`, `self`) use `p`; the remaining cues ignore the type argument. Every cue is emitted on the `sfx` bus; only `schedule()` writes to `music`. `play()` returns immediately when `!ctx || !on`.

### 3.1 Cue table

| Cue      | Trigger (event or caller)                            | Recipe (waveform / frequency / duration / volume / noise)                                                                                                                       | Family metadata  |
| -------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| cast     | `proj`, `multi`, `zone`, `strike` via `cueForEvent`  | `tone(t, p*2 → p, 0.12, square, 0.12)`                                                                                                                                          | `cast-sweep`     |
| melee    | `melee` via `cueForEvent`                            | `hiss(0.08, 0.25, 2000)` + `tone(t, p → p/2, 0.08, square, 0.12)`                                                                                                               | `melee-swipe`    |
| aoe      | `aoe`, `quake` via `cueForEvent`                     | `hiss(0.35, 0.3, 300)` + `tone(t, p/2 → 60, 0.35, sawtooth, 0.12)`                                                                                                              | `aoe-slam`       |
| roll     | `roll` via `cueForEvent`                             | `hiss(0.18, 0.2, 2500)` only                                                                                                                                                    | `roll-whoosh`    |
| beam     | `beam` via `cueForEvent`                             | `tone(t, p*2 → p/2, 0.35, sawtooth, 0.1)` + `hiss(0.3, 0.15, 3000)`                                                                                                             | `beam-zap`       |
| boom     | `boom` via `cueForEvent` (strike lands)              | `hiss(0.5, 0.45, 150)` + `tone(t, 120 → 30, 0.5, sine, 0.5)`                                                                                                                    | `boom-blast`     |
| self     | `self`, `shield`, `weather` via `cueForEvent`        | 3 × `tone(t + i*0.06, p*(1 + i*0.25), 0.08, square, 0.1)`                                                                                                                       | `self-rise`      |
| hit      | `dmg` neutral via `cueForEvent`                      | `hiss(0.1, 0.35, 800)` + `tone(t, 220 → 80, 0.1, square, 0.15)`                                                                                                                 | `hit-punch`      |
| super    | `dmg` with `e > 1` or crit via `cueForEvent`         | `hiss(0.18, 0.45, 500)` + `tone(t, 330 → 60, 0.18, square, 0.2)`                                                                                                                | `super-impact`   |
| orb      | Own `pick` of `e` / `x` pickups (explicit `main.js`) | `tone(t, 1320 + rand(0..200), 0.05, square, 0.05)`                                                                                                                              | `orb-twinkle`    |
| item     | Own `pick` of any other pickup (explicit `main.js`)  | 2 × `tone(t + i*0.08, [988, 1319][i], 0.12, square, 0.15)`                                                                                                                      | `item-chime`     |
| lvl      | Own `lvl`, `learn`, `raid`, quest reward             | 4 × `tone(t + i*0.09, [523, 659, 784, 1047][i], 0.14, pulse, 0.18)`                                                                                                             | `lvl-fanfare`    |
| evo      | Own `evo`/`form`, `fly`, `badge`, `win`              | 7 × `tone(t + i*0.12, [392, 523, 659, 784, 659, 784, 1047][i], 0.2, pulse, 0.2)`                                                                                                | `evo-fanfare`    |
| ko       | Own `ko`                                             | `tone(t, 600 → 60, 0.6, square, 0.25)`                                                                                                                                          | `ko-fall`        |
| boss     | Own `challenge`, boss `feed`                         | 3 × `tone(t + d, 220 → 440, 0.25, sawtooth, 0.18)`, `d ∈ {0, 0.3, 0.6}`                                                                                                         | `boss-roar`      |
| resist   | `dmg` with `0 < e < 1` via `cueForEvent`             | `hiss(0.05, 0.12, 1200)` + `tone(t, 180 → 110, 0.09, triangle, 0.16)`                                                                                                           | `resist-dull`    |
| throw    | `throw` via `cueForEvent`                            | `hiss(0.12, 0.18, 1500)` + `tone(t, 200 → 480, 0.12, sine, 0.14)`                                                                                                               | `throw-lob`      |
| shake    | `ball` via `cueForEvent` (catch ball wobble)         | For `d ∈ {0, 0.08}`: `tone(t + d, 900, 0.025, square, 0.12)` + `hiss(t + d, 0.025, 0.08, 3000)`                                                                                 | `shake-wobble`   |
| caught   | Own `catch`                                          | 4 × pulse `[523, 659, 784, 1047]` at `t + i*0.07`, 0.14, 0.18; `tone(t + 0.28, 1319, 0.36, pulse, 0.22)`; `hiss(t + 0.3, 0.35, 0.12, 6000)`; `hiss(t + 0.42, 0.25, 0.08, 8000)` | `caught-fanfare` |
| breakout | `free` via `cueForEvent` (break free / ball dodged)  | `hiss(0.2, 0.22, 250)` + `tone(t, 140 → 55, 0.22, triangle, 0.28)`                                                                                                              | `breakout-burst` |

### 3.2 Distinctness rules

- **hit vs resist vs super**: hit is a 0.10 s / 800 Hz hiss over a 220→80 square at 0.35/0.15; resist is a short 0.05 s / 1200 Hz hiss at 0.12/0.16 with a dry triangle 180→110 for 0.09 s; super is twice as long (0.18 s), lower-noise (500 Hz at 0.45/0.20), and a deeper square 330→60. Length, waveform and filter cut separate all three by ear.
- **caught vs lvl vs evo**: `lvl` is four rising pulse notes 0.09 s apart with no noise (~0.41 s). `caught` shares the 523/659/784/1047 climb but tightens the spacing to 0.07 s, holds a fifth pulse note at 1319 for 0.36 s, and adds two high sparkle hisses at 0.3 s and 0.42 s. `evo` starts a minor third lower (392), has seven pulse notes and no noise.
- **throw vs roll**: throw is a rising sine 200→480 with a 0.12 s / 1500 Hz hiss (the lob); roll is the older 0.18 s / 2500 Hz dodge whoosh only. `throw` is no longer routed to `roll`.
- **shake**: two 25 ms 900 Hz square ticks at 0 and 0.08 s with 3000 Hz hiss, the only sub-30 ms blip pair in the set; it reads as the ball wobbling. The world `shake` event (tree bump) is not audio.
- **breakout vs boom**: breakout is a 0.22 s triangle 140→55 at 0.22/0.28 with a 250 Hz hiss; boom is a 0.5 s sine 120→30 at 0.45/0.50 with a 150 Hz hiss. Breakout is clearly shorter, lighter and a different waveform.

### 3.3 Channel, mute and gesture rules

- Music plays only through the `music` gain into master; cues play only through the `sfx` gain into master; cries bypass the WebAudio graph and compute their own element volume from `cries * master`.
- Muting (`toggle()`, `pokeio-mute` = `'1'`) sets the master gain to 0, `play()` returns early because `on` is false, and `cry()` returns early; unmuting restores `masterGain(true, volume)`. Mute never changes `mix` or the `settings` JSON.
- `Audio.start()` creates the `AudioContext`, buses, noise buffer, pulse wave and the 50 ms scheduler; it is called only from the click-driven `start(mode)` handler. Before that, `ctx` is undefined and `play()`/`cry()` are silent, so no cue or music can autoplay before the first gesture. `start()` is idempotent.

## 4. Mix model, persistence and UI

### 4.1 Constants and pure helpers (`public/js/sound.js`)

- `MIX_DEFAULT = { music: 1, sfx: 1, cries: 1 }` (frozen); `MIX_KEY = 'pokeio-mix'`; `MIX_CATEGORIES = ['music', 'sfx', 'cries']`.
- `normalizeMix(input, fallback = MIX_DEFAULT)` returns a fresh `{ music, sfx, cries }`: each channel accepts only a finite number, clamped to 0..1; anything else (missing, string, NaN, array, non-object) falls back to the matching `fallback` channel, then `MIX_DEFAULT`.
- `channelGains(mix)` returns `{ music: 0.22 * m.music, sfx: 0.5 * m.sfx, cries: 0.7 * m.cries }` without the master factor.
- `masterGain(on, volume)` returns 0 when `on` is falsy, otherwise `clamp01(volume)` with 0.5 for non-finite/missing volume.
- `cryVolume(mix, master)` returns `clamp01(0.7 * normalized.cries * clamp01(master ?? 0.5))`.

### 4.2 Gain graph

| Path        | Formula                                                           | Default (master 0.5, mix 1/1/1) |
| ----------- | ----------------------------------------------------------------- | ------------------------------- |
| master node | `masterGain(on, volume)`                                          | 0.5 (0 while muted)             |
| music node  | `0.22 * mix.music` (feeds master)                                 | 0.22 node → 0.11 effective      |
| sfx node    | `0.5 * mix.sfx` (feeds master)                                    | 0.5 node → 0.25 effective       |
| cry element | `cryVolume(mix, volume)` (bypasses WebAudio, muted by `on` guard) | 0.35                            |

Exactly one gain node connects to `AudioContext.destination`: `master`. `music` and `sfx` connect only to `master`; no channel bypasses it.

### 4.3 Engine API (`public/js/audio.js`)

| Member                   | Behaviour                                                                                                                                                                                            |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `constructor()`          | Reads `pokeio-mute` (default on), `pokeio-volume` (default 0.5, clamped 0..1, non-finite → 0.5), and `pokeio-mix` (JSON parse in `try/catch`); normalizes into `this.mix` and builds the song.       |
| `start()`                | Idempotent; creates `master`, `music`, `sfx` gain nodes from `masterGain`/`channelGains`, 0.5 s noise buffer, 25% pulse wave, scheduler interval.                                                    |
| `setMix(input)`          | Merges a partial object over `this.mix` (or resets to `MIX_DEFAULT` for null/non-object), normalizes, writes `pokeio-mix` JSON, applies `master`/`music`/`sfx` gains if started, returns `this.mix`. |
| `setVolumes(music, sfx)` | Legacy compatibility: `return this.setMix({ music, sfx })`; leaves `cries` untouched. Existing `test/audio.test.mjs` keeps exercising it.                                                            |
| `setVolume(v)`           | Clamps number to 0..1, keeps old value when non-finite, writes `pokeio-volume`, updates master, returns the volume.                                                                                  |
| `cry(id, stage = 0)`     | Stage-pitched PokeAPI cry as in §2.2.                                                                                                                                                                |
| `toggle()`               | Flips `on`, writes `pokeio-mute` `'1'`/`'0'`, updates master, returns `on`.                                                                                                                          |
| `play(kind, type)`       | Returns if `ctx` is missing or `on` is false; dispatches the 20 cues in §3.1.                                                                                                                        |
| fields                   | `on`, `volume`, `mix`, `song`, `ctx`, `master`, `music`, `sfx`, `noise`, `pulse`, `step`, `next`.                                                                                                    |

### 4.4 Persistence and migration

| Key             | Writer(s)                   | Format                                      | Default                               | Bad value handling                                                   |
| --------------- | --------------------------- | ------------------------------------------- | ------------------------------------- | -------------------------------------------------------------------- |
| `pokeio-mute`   | `audio.toggle()`            | `'1'` muted / `'0'` on                      | absent → `'0'` (on)                   | Anything other than `'1'` is treated as on                           |
| `pokeio-volume` | `audio.setVolume()`         | decimal string                              | 0.5                                   | Non-finite → 0.5, clamped 0..1                                       |
| `pokeio-mix`    | `audio.setMix()`, boot sync | JSON `{ music, sfx, cries }`                | `MIX_DEFAULT`                         | Parse errors → null → `MIX_DEFAULT`; per-channel `normalizeMix`      |
| `settings`      | `main.js applySettings()`   | JSON with `music, sfx, cries` plus UI prefs | `{ music: 1, sfx: 1, cries: 1, ... }` | Parse errors or non-object → `{}`; missing keys filled from defaults |

- Fresh browser: no keys; `settings.cries = 1`, `audio.mix = { 1, 1, 1 }`; boot writes `pokeio-mix` to `{ 1, 1, 1 }` and cry volume at master 0.5 is 0.35.
- Legacy install (stored `settings` has `music`/`sfx` only, no `cries` entry, no `pokeio-mix`): spread over defaults gives `cries: 1`; the old "Sound effects & cries" slider now only controls SFX, and cries default to full channel level.
- Boot sanitation: a saved `settings.cries` that is missing, non-numeric or non-finite resets to 1; a finite value is clamped to 0..1, so a stored 0 stays muted and out-of-range values clamp.
- Boot source of truth: `main.js` calls `audio.setMix({ music, sfx, cries })` from `settings` before `start()`. `settings` JSON wins on reload; `pokeio-mix` is the engine's persisted mirror and last-known mix. A devtools-only `audio.setMix()` call is overwritten on the next boot unless the matching `settings` field is written too.
- Partial `setMix({ music: 0.5 })` keeps the other two channels, persists the merged triple and updates node gains live. `setVolumes(0.5, 1)` on mix `{ 1, 1, 0.25 }` yields `{ 0.5, 1, 0.25 }`. `setMix(null)` resets to `MIX_DEFAULT`.
- Every `localStorage` read/write is wrapped in `try/catch` (private mode falls back to in-memory defaults).

### 4.5 Options UI and settings hooks

- `public/index.html` `#settings` dialog keeps sliders `#setMusic` ("Music"), `#setSfx` ("Sound effects") and adds `#setCries` ("Cries"); each is `<input type="range" min="0" max="1" step="0.05" />`. `#muteBtn` in `#tools` keeps its `SOUND ON` / `SOUND OFF` toggle and the `M` shortcut.
- `public/js/main.js`: `settings` defaults include `cries: 1` before spreading saved settings; boot calls `audio.setMix({ music: settings.music, sfx: settings.sfx, cries: settings.cries })`; `applySettings()` calls `audio.setMix(...)`, syncs `#setCries.value = settings.cries`, and persists `store.set('settings', JSON.stringify(settings))`; `toggleSettings()` syncs all three slider values when opening; `#setCries.oninput` assigns `settings.cries = +e.target.value` and calls `applySettings()`; `window.__pokeio.audio` exposes the live `Audio` instance and `window.__pokeio.mix` is a getter returning `audio.mix` (never a stale snapshot).
- `public/css/app.css`: `.setBox` gets `max-height: calc(100vh - 32px); overflow-y: auto` so the extra slider row fits 1280×800 and 360×640; a short-landscape `@media (max-height: 480px) and (orientation: landscape)` block lays the settings box out in two columns; the phone block keeps `#settings` scrolling.

## 5. Wiring, files and ownership

| File                                   | Role                                                                                                                                                                                                                                                                                                                                                                 | Owner slice   |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `public/js/sound.js` (new)             | Pure, DOM-free ESM, imports nothing: `CRY_PITCH`, `MAX_CRY_STAGE`, `MIX_DEFAULT`, `MIX_KEY`, `MIX_CATEGORIES`, `CUE_NAMES`, `CUE_FAMILY`, `cueProfile`, `cryPitch`, `evolutionStage`, `normalizeMix`, `masterGain`, `channelGains`, `cryVolume`, `cueForEvent`.                                                                                                      | sound-theory  |
| `public/js/audio.js`                   | Imports `sound.js`; WebAudio engine: music scheduler, 20 cue branches, cry element, mix/master/mute persistence, legacy `setVolumes`.                                                                                                                                                                                                                                | audio-engine  |
| `public/js/main.js`                    | Imports `Audio`, `evolutionStage`, `cueForEvent`; `settings.cries`, `#setCries` handlers, `applySettings`/`toggleSettings`, `onFx` routing, five stage-pitched cry sites, `__pokeio.audio`.                                                                                                                                                                          | main-wiring   |
| `public/index.html`                    | `#setCries` slider row; `#setSfx` label "Sound effects"; existing settings dialog ARIA intact.                                                                                                                                                                                                                                                                       | ui-settings   |
| `public/css/app.css`                   | Settings scroll clamp, landscape two-column settings, existing range styles reused.                                                                                                                                                                                                                                                                                  | ui-settings   |
| `test/sound.test.mjs` (new)            | 20 pure tests: constants, `cryPitch`, `evolutionStage` (walk, cycles, broken chains), mix math, routing, frozen profiles, DOM-free purity.                                                                                                                                                                                                                           | sound-theory  |
| `test/audio.test.mjs`                  | Engine tests under fake `AudioContext`/`window.Audio`/`localStorage` (37 tests): mute persistence, single master gain, volume clamp, pre-gesture silence, legacy `setVolumes`, mix persistence/migration, stage pitch (`playbackRate`, `preservesPitch=false`), cry volume, new cues.                                                                                | audio-tests   |
| `test/sound-settings.test.mjs` (new)   | Skip-guarded headless Chrome test: `#setCries` geometry/accessible name, `settings.cries` persistence across reload, `__pokeio.audio.mix` tracks sliders, mute toggle does not disturb mix.                                                                                                                                                                          | settings-test |
| `test/sound-a11y.test.mjs` (new)       | 14 static tests: labelled Music/Sound effects/Cries sliders, dialog semantics and pinch-zoom viewport, token-driven range CSS, `cries: 1` default, `setMix`/`#setCries` sync and handler, stage arg on every `audio.cry` site, `__pokeio.audio`, mute/master keys, single master destination, `setMix`/cries, new cues, `sound.js` purity, `CRY_PITCH`, `CUE_NAMES`. | audio-a11y    |
| `docs/AUDIO.md` (planned)              | Player/developer audio reference: channels, sliders, cue list, provenance.                                                                                                                                                                                                                                                                                           | audio-docs    |
| `docs/loop/designs/g2-sound-design.md` | This specification.                                                                                                                                                                                                                                                                                                                                                  | design-doc    |

Out of scope and forbidden: `shared/**`, `server/**`, `data/`, `public/sprites/`, `public/items/`, `public/cries/`, `package.json`/`package-lock.json`, `tools/**`, historical screenshots, other docs. `sound.js` must stay DOM-free and pure so Node tests can import it without a browser; it must not read `document`, `window`, `localStorage` or timers at module top level.

## 6. Event routing

`cueForEvent(event)` reads only `event.k` (sim fx objects all carry `k`) and returns a cue name or `null` when the caller handles the kind explicitly. `onFx(e, players)` computes `mine = e.id === me?.id`, then:

1. `sound = cueForEvent(e)`; if `sound` and `e.k !== 'dmg'` and `near(e, players)` (distance `< 900`), play `audio.play(sound, e.t)`; for `weather` the same branch also runs `say(...)` when `mine`.
2. Else if `e.k === 'dmg'` and `near(e, players, 700)`: play `sound` when non-null; if `e.by === me?.id && e.cb === 3`, run the combo quest.
3. Else the explicit `else if` chain below.

`near(e, players, dist = 900)` measures `e` itself when `e.x` is defined (or `players.get(e.id)`), against the local player; `e.t` carries the move type for type-pitched cues.

### 6.1 Generic routes from `cueForEvent`

| Event `k`                                  | Cue returned    | Gate / notes                                                                                 |
| ------------------------------------------ | --------------- | -------------------------------------------------------------------------------------------- |
| `proj`, `multi`, `zone`, `strike`          | `cast`          | `near` 900, type-pitched                                                                     |
| `melee`                                    | `melee`         | `near` 900, type-pitched                                                                     |
| `aoe`, `quake`                             | `aoe`           | `near` 900, type-pitched                                                                     |
| `beam`                                     | `beam`          | `near` 900, type-pitched                                                                     |
| `self`, `shield`, `weather`                | `self`          | `near` 900, type-pitched; a local `weather` event also runs `say` with the boosted-type hint |
| `roll`                                     | `roll`          | `near` 900                                                                                   |
| `throw`                                    | `throw`         | `near` 900; previously mapped to `roll`                                                      |
| `ball` (catch ball lands / wobble)         | `shake`         | `near` 900                                                                                   |
| `free` (ball breaks free / trainer dodges) | `breakout`      | `near` 900                                                                                   |
| `boom`                                     | `boom`          | `near` 900                                                                                   |
| `dmg`                                      | see damage rule | `near` 700; no type argument                                                                 |

Damage rule: `e === 0` (immunity, e.g. Wonder Guard) returns `null` and stays silent; `e < 1` (including a crit on a resisted target) returns `resist`; `e > 1` or truthy `c` returns `super`; anything else returns `hit`.

### 6.2 Explicit handlers in `main.js` `onFx`

| Event `k`   | Gate         | Audio / side effects                                                                             |
| ----------- | ------------ | ------------------------------------------------------------------------------------------------ |
| `pick`      | `mine`       | `orb` for `e`/`x` pickups, `item` otherwise                                                      |
| `lvl`       | `mine`       | `lvl`                                                                                            |
| `evo`       | `mine`       | `evo`, `say`, `profile.see(e.sp)`, `cry(dex(e.sp), stage)`, evolve quest                         |
| `form`      | `mine`       | `evo`, `say`; no cry because `form` events carry no `sp`                                         |
| `ko`        | any / `mine` | `mine` plays `ko`; if `e.by === me` bump KOs, count and quest; `questDone` may play `lvl`        |
| `learn`     | `mine`       | `say`, `lvl`                                                                                     |
| `fly`       | `mine`       | `say`, `evo`                                                                                     |
| `swap`      | `mine`       | `toast`, `cry(dex(p.sp), stage)` of the current mon (no cue)                                     |
| `weather`   | `mine`       | `self` via the generic near route (type-pitched) plus `say` with the boosted-type hint           |
| `catch`     | `mine`       | `caught` (was `evo` pre-G2), `say`, `profile.caught`, `cry(dex(e.sp), stage)`, catch quest, save |
| `raid`      | `mine`       | `profile.bump('raids')`, `lvl`                                                                   |
| `challenge` | `mine`       | `say`, `boss`                                                                                    |
| `badge`     | `mine`       | profile badge/champion, `questDone`, `say`, `evo`, save, gym toast                               |
| `win`       | any client   | `banner`, `evo` (pre-existing; plays for all clients, `profile.bump('wins')` only `mine`)        |
| `feed`      | any client   | `feed()`; when `e.boss`, also `boss` and `say`                                                   |

Outside `onFx`: `questDone` plays `lvl` once per completed quest; the start handler and respawn button play only the stage-pitched cry (`cry`), with no cue.

### 6.3 Events with no sound

`shake` (tree bump), `rustle` (tall grass), `splash` (water), `pop` (projectile impact; the `dmg` event carries the sound), `stat`, `txt` and all other unknown kinds return `null` from `cueForEvent` and have no explicit branch. Immunity `dmg` (`e = 0`, `v = 0`) is intentionally silent.

## 7. Non-goals and follow-ups

- Non-goals for G2: audio sprites, spatial panning or stereo positioning of cues, dynamic/adaptive music layers or ducking on pause, the G1 juice pack (hit-stop, knockback, magnet, level-up burst), new audio assets or files, music track variation, and any `shared/` or `server/` change. Cries remain fetched PokeAPI files, never committed.
- Follow-ups recorded during the build tick:
  - Align `CUE_FAMILY` metadata with the engine: `roll` advertises a 180→90 Hz triangle note that `play('roll')` does not schedule; fixed `hz` values for type-scaled cues equal the `p = 440` default only; `orb` jitters 1320–1520 Hz against profile 1320.
  - Extend `tsconfig.json` to cover pure browser modules such as `public/js/sound.js` with `checkJs` (V1 follow-up carried forward; `npm run typecheck` currently checks only `shared/**/*.js`).
  - Optional browser CI job so `test/sound-settings.test.mjs` runs instead of skipping on runners without Chrome/data; keep the skip guard.
  - Ideas not adopted in G2: per-cue debounce/variant jitter, low-HP/faint cry pitch modifiers, music ducking on pause, temporary jingle resuming BGM.

## 8. Acceptance and evidence

Run from the repo root; reported results must come from observed command output. Never overlap two Chrome tools.

| Gate                     | Command / check                                                                                                                                                                                                                              | Expected PASS result                                                                                                                                                                                             |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Parse                    | `npm run lint:syntax`                                                                                                                                                                                                                        | `syntax: <N> files parse`, exit 0                                                                                                                                                                                |
| Format                   | `npx prettier --write` on changed files, then `npm run format:check`                                                                                                                                                                         | `All matched files use Prettier code style!`, exit 0                                                                                                                                                             |
| Typecheck                | `npm run typecheck`                                                                                                                                                                                                                          | Exit 0 (covers `shared/**/*.js`)                                                                                                                                                                                 |
| Sound helpers            | `node --test test/sound.test.mjs`                                                                                                                                                                                                            | 20 tests pass, `fail 0`, `skipped 0`                                                                                                                                                                             |
| Engine                   | `node --test test/audio.test.mjs`                                                                                                                                                                                                            | All tests pass (37 in the build tick), including mix persistence, `setVolumes` legacy merge, stage pitch via `playbackRate` and `preservesPitch=false`, one master gain, pre-gesture silence, new cues; `fail 0` |
| Settings skip guard      | `POKEIO_SKIP_HEADLESS=1 node --test test/sound-settings.test.mjs` (PowerShell: `$env:POKEIO_SKIP_HEADLESS='1'; node --test test/sound-settings.test.mjs`)                                                                                    | `tests 1`, `skipped 1`, exit 0                                                                                                                                                                                   |
| Settings headless        | `node --test test/sound-settings.test.mjs`                                                                                                                                                                                                   | 1 test pass locally with data and Chrome (`fail 0`, `skipped 0`); skips in CI                                                                                                                                    |
| Sound static a11y        | `node --test test/sound-a11y.test.mjs`                                                                                                                                                                                                       | 14 static tests pass, `fail 0`, `skipped 0`                                                                                                                                                                      |
| Full suite               | `npm test`                                                                                                                                                                                                                                   | Baseline 331 plus new tests; `fail 0`, `skipped 0` locally when data and Chrome exist                                                                                                                            |
| Load graph               | `node tools/load-report.mjs`                                                                                                                                                                                                                 | No `missing:` line; `sound.js` resolves in the first-screen graph                                                                                                                                                |
| Determinism / boundaries | `node --test test/determinism.test.mjs`; `git diff --name-only origin/master -- shared/ server/`; `git ls-files data public/sprites public/items public/cries`; `git diff --stat origin/master -- package.json package-lock.json`            | Determinism 5 pass; empty shared/server diff; 0 tracked asset paths; no dependency change                                                                                                                        |
| Screenshot recapture     | `node tools/shots.mjs --out docs/screenshots/v1/after --repeat 2`                                                                                                                                                                            | 9/9 shots ok, `DETERMINISM identical=9/9 verdict=PASS`, `errors=0`, font loaded; `settings.png` shows the Cries slider                                                                                           |
| Visual compare           | `node tools/visual-check.mjs --before docs/screenshots/v1/before --after docs/screenshots/v1/after --expect 1280x800,360x640,844x390 --require-diff 5 --palette "<27-colour V1 palette>" --write-manifest docs/screenshots/v1/manifest.json` | `VISUAL-CHECK pairs=9 pass=9 fail=0 contrast_pass=<n> contrast_fail=0 checks_pass=6 checks_fail=0 verdict=PASS`                                                                                                  |
| Visual verify            | `node tools/visual-check.mjs --verify docs/screenshots/v1/manifest.json`                                                                                                                                                                     | `VERIFY sets=2 shots=18 ok=18 fail=0 verdict=PASS`                                                                                                                                                               |
| UI audit                 | `node tools/ui-audit.mjs` and `node tools/ui-audit.mjs --allow-fallback-font`                                                                                                                                                                | `overlap=0 offscreen=0 targets_under_44=0 ... verdict=PASS`; settings with three sliders fits 1280×800, 360×640 and 844×390                                                                                      |
| Contrast audit           | `node tools/contrast-audit.mjs`                                                                                                                                                                                                              | `CONTRAST-AUDIT pairs=<n> fail=0 ... min_ratio>=4.5 verdict=PASS`                                                                                                                                                |
| Frame budget             | `node tools/frame-budget.mjs --json --compare .cache/v1/frame-before.json --save .cache/v1/frame-after.json` (run alone)                                                                                                                     | Exit 0; `FRAME-BUDGET ... verdict=PASS`; `PERF-COMPARE ... verdict=PASS`; live `work.p95 <= 16 ms` and within +5 ms of baseline                                                                                  |
| Historical evidence      | `git diff --stat -- docs/screenshots/before docs/screenshots/after docs/screenshots/showcase.jpg`                                                                                                                                            | Empty output; `docs/screenshots/v1/before` unchanged                                                                                                                                                             |
| Scope / provenance       | `git status --short`; read `.loop/swarm/8/design-doc/references.md` and the diff                                                                                                                                                             | Only in-scope files changed; no reference-repo code or audio pasted                                                                                                                                              |

The 27-colour V1 palette for the visual compare (matches `docs/screenshots/v1/manifest.json`):

```text
#2b2338,#fbf6e4,#fffdf6,#e7dcc0,#b5810c,#c4302f,#f8d030,#4fc46a,#f8b030,#54806c,#527d8c,#9cbd84,#c8ad8d,#e0d0b0,#b6b684,#869b7c,#8f8174,#908187,#9b93a6,#a39277,#a84a44,#b5d5dd,#e8edf0,#bdb9c3,#a8a3b3,#6f9fa6,#eef3e6
```

## 9. Reference and licence table

Reference repos under `C:\_GH\_insp\pokemon` were consulted for concept-level patterns only, at the commits recorded in `.loop/swarm/8/design-doc/references.md`. No source code, note sequences, audio files or artwork from any repo are copied, including MIT repositories; every cue and music parameter is original to pokeio.

| Repo                  | Licence                                                                                     | Audio surface                                                                              | Ideas considered (concept only)                                                        | Excluded                                    |
| --------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- | ------------------------------------------- |
| pkmn-engine           | MIT                                                                                         | None (no audio files or audio APIs)                                                        | None                                                                                   | All code, data, assets                      |
| pokemon-showdown      | MIT                                                                                         | None (`sound` is a battle-mechanic flag)                                                   | None                                                                                   | All code, data, assets                      |
| pokemon-emerald-arena | MIT (newly authored code only; ROM material excluded)                                       | GBA `PlaySE`/`PlayBGM` event mapping in overlay C code                                     | Map move/terrain events to cue families; separate BGM from fanfares                    | Overlay code, ROM-derived audio, recordings |
| PokemonGameEngine     | MIT                                                                                         | C# software mixer, 5 BGM WAVs, 655 cry WAVs                                                | Cry pitch scaling by battle state (original formula), priority channels, fade/restore  | All C# code, WAV assets, melodies           |
| Tuxemon               | GPL-3.0-or-later; assets separately CC/PD                                                   | Pygame mixer, 331 audio files, YAML sound maps                                             | Logical volume separate from muted gain; same-song no reload; lazy slug cache          | All code, audio files, YAML, tests          |
| pokerogue             | AGPL-3.0-only code; docs/assets CC-BY-NC-SA-4.0                                             | Phaser WebAudio wrapper, five multiplicative buses, cry rate lowering, loop-point metadata | `master * channel` gain buses; category cue routing; lowered cry rate for low HP/faint | All AGPL source, CC-BY-NC-SA docs/assets    |
| Arena-2D              | No licence file (unlicensed; README lists CC BY-NC sprites, CC BY-SA/CC0/CC0 music and SFX) | `js/audio.js` single module, 6 music tracks, 31 SFX OGGs, PokeAPI cries                    | Single master with buses; per-cue debounce; variant/rate jitter; music duck on pause   | All JS code, music, SFX, art                |

Provenance statement: Field Guide Sound is original work built on pokeio's own WebAudio engine and PokeAPI cries. Reference repositories contributed concept-level ideas only; Tuxemon (GPL-3.0-or-later), Pokerogue (AGPL-3.0-only; CC-BY-NC-SA-4.0 docs and assets) and Arena-2D (unlicensed) contributed no code, audio or art, and the MIT repositories (pkmn-engine, pokemon-showdown, pokemon-emerald-arena, PokemonGameEngine) likewise contributed no code or audio. All music and cues are synthesized at runtime with WebAudio oscillators, noise and filters; no audio files are downloaded or bundled; the only sampled voices remain PokeAPI cries served from `/cries/<id>.ogg` and excluded from version control.
