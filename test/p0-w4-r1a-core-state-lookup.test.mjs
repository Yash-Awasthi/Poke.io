import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { WorldCore } from '../shared/world/core.js';
import { WorldCoreState } from '../shared/world/core-state.js';
import { WorldCoreLookup } from '../shared/world/core-lookup.js';
import { WorldCorePlayers } from '../shared/world/core-players.js';

const root = new URL('../', import.meta.url);
const read = rel => readFileSync(new URL(rel, root), 'utf8');
const coreSrc = read('shared/world/core.js');
const stateSrc = read('shared/world/core-state.js');
const lookupSrc = read('shared/world/core-lookup.js');
const playersSrc = read('shared/world/core-players.js');

const LOOKUP = [
  'tile',
  'biomeAt',
  'climateAt',
  'regionOf',
  'anchors',
  'nearAnchor',
  'nearSpot',
  'spotNearAnchor',
  'speciesRegion',
  'nearTown',
  'lavaSafe',
  'solid',
  'expAt',
  'spName',
  'label',
  'abName',
  'held',
  'trainers',
  'crowded',
  'inZone',
  'freeSpot',
  'spawnOrb',
  'removeOrb',
  'orbsNear',
];
const PLAYERS = ['addPlayer', 'addBots', 'removePlayer'];
const STATE = ['constructor', 'pick', 'rollItem'];

const methodsIn = lines => {
  const out = [];
  for (const line of lines) {
    const m = /^ {4}(\*?[A-Za-z_$][\w$]*|constructor)\(/.exec(line);
    if (m) out.push(m[1].replace(/^\*/, ''));
  }
  return out;
};

test('source line partition: state 1-153, lookup 154-290, players 291-308', () => {
  const lines = coreSrc.split(/\r?\n/);
  assert.equal(lines[152].trim(), '}');
  assert.ok(lines[153].startsWith('    tile('));
  assert.equal(lines[289].trim(), '}');
  assert.ok(lines[290].startsWith('    addPlayer('));
  assert.equal(lines[307].trim(), '}');

  const state = methodsIn(lines.slice(0, 153));
  const lookup = methodsIn(lines.slice(153, 290));
  const players = methodsIn(lines.slice(290, 308));
  assert.deepEqual(state, STATE);
  assert.deepEqual(lookup, LOOKUP);
  assert.deepEqual(players, PLAYERS);

  // No gaps or overlaps with the remaining P0-w4 core.js slices (309-573).
  const rest = methodsIn(lines.slice(308, 573));
  const owned = new Set([...state, ...lookup, ...players]);
  assert.ok(rest.length > 0);
  for (const name of rest) assert.ok(!owned.has(name), `${name} belongs to another P0-w4 slice`);
  const union = new Set([...state, ...lookup, ...players]);
  assert.equal(union.size, state.length + lookup.length + players.length);
});

test('factories: state innermost with default Base and constructor; outer mixins omit constructor', () => {
  assert.match(WorldCoreState.toString(), /Base\s*=\s*class\s*\{\}/);
  const StateClass = WorldCoreState();
  assert.match(StateClass.toString(), /constructor\s*\(/);
  const stateMethods = Object.getOwnPropertyNames(StateClass.prototype)
    .filter(n => n !== 'constructor')
    .sort();
  assert.deepEqual(stateMethods, ['pick', 'rollItem', 'stream', 'randFor', 'roll', 'rngState', 'restoreRngState'].sort());
  for (const name of ['stream', 'randFor', 'roll', 'rngState', 'restoreRngState']) {
    assert.equal(typeof StateClass.prototype[name], 'function', `split RNG method ${name}`);
  }

  const LookupClass = WorldCoreLookup(class {});
  assert.doesNotMatch(LookupClass.toString(), /constructor\s*\(/);
  assert.deepEqual(
    Object.getOwnPropertyNames(LookupClass.prototype)
      .filter(n => n !== 'constructor')
      .sort(),
    [...LOOKUP].sort(),
  );

  const PlayersClass = WorldCorePlayers(class {});
  assert.doesNotMatch(PlayersClass.toString(), /constructor\s*\(/);
  assert.deepEqual(
    Object.getOwnPropertyNames(PlayersClass.prototype)
      .filter(n => n !== 'constructor')
      .sort(),
    [...PLAYERS].sort(),
  );

  for (const [name, src] of [
    ['core-state.js', stateSrc],
    ['core-lookup.js', lookupSrc],
    ['core-players.js', playersSrc],
  ]) {
    assert.doesNotMatch(src, /from\s+['"][^'"]*\/core\.js['"]/, `${name} imports legacy core.js`);
  }
  assert.match(stateSrc, /export function WorldCoreState\(Base = class \{\}\)/);
  assert.match(lookupSrc, /export function WorldCoreLookup\(Base\)/);
  assert.match(playersSrc, /export function WorldCorePlayers\(Base\)/);
});

test('behavior parity: state, RNG draws, lookups, orbs and players match legacy WorldCore', () => {
  class Stubs {
    spawnLeaders() {}
    initZone() {}
    reset(p, sp, lvl, at) {
      p.sp = sp;
      p.lvl = lvl;
      p.x = at ? at[0] : 0;
      p.y = at ? at[1] : 0;
      p.types = ['normal'];
      p.A = {};
    }
    spawnTiered(p) {
      return p;
    }
    endDuel() {}
  }
  const Legacy = WorldCore(Stubs);
  const Split = WorldCorePlayers(WorldCoreLookup(WorldCoreState(Stubs)));
  const dataFile = existsSync(new URL('../data/game.json', import.meta.url)) ? new URL('../data/game.json', import.meta.url) : new URL('./fixtures/game.fixture.json', import.meta.url);
  const data = JSON.parse(readFileSync(dataFile, 'utf8'));
  const opts = { seed: 424242, quiet: true, mapFeatures: false };
  const legacy = new Legacy(data, opts);
  const split = new Split(data, opts);

  assert.deepEqual(Object.keys(split), Object.keys(legacy));
  assert.equal(split.seed, legacy.seed);
  assert.equal(split.world.seed, legacy.world.seed);
  assert.equal(split.sites.length, legacy.sites.length);
  assert.equal(split.relics.length, legacy.relics.length);
  assert.deepEqual([...split.players.keys()], [...legacy.players.keys()]);

  const pool = ['a', 'b', 'c', 'd', 'e'];
  for (let i = 0; i < 40; i++) assert.equal(split.pick(pool), legacy.pick(pool));
  for (let i = 0; i < 80; i++) assert.equal(split.rollItem(), legacy.rollItem());

  for (const [x, y] of [
    [0, 0],
    [16, 16],
    [32, 32],
    [500, 700],
    [12345, 23456],
    [96000, 96000],
    [192000, 192000],
  ]) {
    assert.equal(split.tile(x, y), legacy.tile(x, y));
    assert.equal(split.biomeAt(x, y), legacy.biomeAt(x, y));
    assert.equal(split.regionOf(x, y), legacy.regionOf(x, y));
    assert.equal(split.climateAt(x, y), legacy.climateAt(x, y));
  }

  legacy.spawnOrb();
  split.spawnOrb();
  assert.equal(split.ambient, legacy.ambient);
  assert.deepEqual([...split.orbs.keys()], [...legacy.orbs.keys()]);
  assert.deepEqual(split.added, legacy.added);
  const legacyOrb = [...legacy.orbs.values()][0];
  const splitOrb = [...split.orbs.values()][0];
  assert.deepEqual(splitOrb, legacyOrb);
  legacy.removeOrb(legacyOrb);
  split.removeOrb(splitOrb);
  assert.equal(split.ambient, legacy.ambient);
  assert.deepEqual(split.removed, legacy.removed);

  legacy.addBots(2);
  split.addBots(2);
  assert.deepEqual([...split.players.keys()], [...legacy.players.keys()]);
  const legacyRow = [...legacy.players.values()][0];
  const splitRow = [...split.players.values()][0];
  assert.deepEqual(Object.keys(splitRow), Object.keys(legacyRow));
  assert.equal(splitRow.name, legacyRow.name);
  assert.equal(splitRow.pref, legacyRow.pref);
  assert.equal(splitRow.tier, legacyRow.tier);
  legacy.removePlayer(legacyRow.id);
  split.removePlayer(splitRow.id);
  assert.deepEqual([...split.players.keys()], [...legacy.players.keys()]);
});
