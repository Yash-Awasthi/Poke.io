# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Versions are tagged per playable build, identified by the SHA-256 hash of the
data manifest.

## Unreleased

### Fixed

- The game loop no longer stops after its first in-game frame: HUD cooldown bars use dedicated nodes and all HUD writes tolerate a missing element.

### Added

- Reduced motion option: defaults from the system preference, persists per player, and turns off screen shake, hurt wobble and the white hit flash while damage numbers stay readable.

## 1.0.0 - 2026-11-26

Data manifest: `0c6f255bbf51e46a7ab5d1c907ae9954c6319ebfa3cb7c36b74de6164df29a02`

### Added

- A slither.io-style Pokémon battle game in the browser, including every Pokémon
  form (megas, Gigantamax and regional forms) and every move.
- `npm run fetch`, which downloads the game data and public assets from PokéAPI
  to the local machine.
- `data/MANIFEST.json`, which records the source URLs and checksums of the
  downloaded data and assets.

### Notes

- `data/` and the `public/` assets are git-ignored and are not redistributed in
  this repository. They are regenerated on each machine with `npm run fetch`.
