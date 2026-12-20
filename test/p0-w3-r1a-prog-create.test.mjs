import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WorldProgression } from '../shared/world/progression.js';
import { WorldProgCreate } from '../shared/world/prog-create.js';

const rootUrl = new URL('../', import.meta.url);
const readSource = rel => readFileSync(new URL(rel, rootUrl), 'utf8').replace(/\r\n/g, '\n');

function makeFixture(world) {
  world.d = {
    species: {
      sprout: { base: 'sprout' },
      ember: { base: 'ember' },
      volt: { base: 'volt' },
    },
    pokemon: {
      sprout: { s: [45, 49, 49, 65, 65, 45] },
      ember: { s: [39, 52, 43, 60, 50, 65] },
      volt: { s: [35, 55, 40, 50, 50, 90] },
      'volt-alt': { s: [50, 60, 50, 70, 60, 80] },
    },
    moves: { tackle: {}, growl: {}, spark: {}, leaf: {} },
  };
  world.starters = ['sprout', 'ember'];
  world.starterSet = new Set(world.starters);
  world.legendSet = new Set(['volt']);
  world.seed = 0x12345678;
  world.rngState = 0x9e3779b9;
  world.rngDraws = 0;
  world.rngLog = [];
  world.rand = function rand() {
    this.rngDraws++;
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) >>> 0;
    const value = this.rngState / 0x100000000;
    this.rngLog.push(value);
    return value;
  };
  world.pick = function pick(list) {
    return list[(this.rand() * list.length) | 0];
  };
  // Legacy draws directly on rand; the split chunk uses roll seams, so route them to the same stream in this fixture.
  world.roll = function roll() {
    return this.rand();
  };
  world.expAt = function expAt(sp, lvl) {
    return lvl * lvl * 13 + sp.length;
  };
  world.startMoves = function startMoves(form, lvl) {
    return ['tackle', lvl >= 10 && form !== 'sprout' ? 'spark' : 'growl'];
  };
  world.recalc = function recalc(p) {
    p.recalcStamp = (p.recalcStamp || 0) + 1;
  };
  world.freeSpot = function freeSpot(p, near, region) {
    return [region === 'kanto' ? 11 : 21, 31];
  };
  world.speciesRegion = function speciesRegion(sp) {
    return sp === 'sprout' ? 'kanto' : 'paldea';
  };
  world.formFor = function formFor(sp, rf) {
    return sp === 'volt' && rf === 'alt' ? 'volt-alt' : sp;
  };
  world.resetEggTrack = function resetEggTrack(p) {
    p.eggTrackResets = (p.eggTrackResets || 0) + 1;
  };
  return world;
}

const Legacy = WorldProgression(class {});
const Chunk = WorldProgCreate(class {});
const newWorld = Factory => makeFixture(new Factory());
const rngState = w => ({ state: w.rngState, draws: w.rngDraws, log: w.rngLog });

test('progression.js partition covers every line once and assigns create the method slice', () => {
  const src = readSource('shared/world/progression.js');
  const lines = src.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  assert.equal(lines.length, 747);
  assert.match(lines[43], /^export function WorldProgression\(Base\)/);
  assert.match(lines[45], /^\s+reset\(/);
  assert.match(lines[181], /^\s+makeMon\(/);
  assert.match(lines[232], /^\s+giveMon\(/);

  const owners = new Map();
  const assign = (name, from, to) => {
    for (let line = from; line <= to; line++) {
      assert.equal(owners.has(line), false, `overlap at line ${line}`);
      owners.set(line, name);
    }
  };
  assign('prog-create', 1, 9);
  assign('prog-moves', 10, 43);
  assign('prog-create', 44, 245);
  assign('prog-moves', 246, 384);
  assign('prog-items', 385, 534);
  assign('prog-grow', 535, 747);
  for (let line = 1; line <= 747; line++) assert.ok(owners.has(line), `gap at line ${line}`);
  assert.equal(owners.get(10), 'prog-moves');
  assert.equal(owners.get(44), 'prog-create');
  assert.equal(owners.get(246), 'prog-moves');
  assert.equal(owners.get(385), 'prog-items');
  assert.equal(owners.get(535), 'prog-grow');

  const createSrc = readSource('shared/world/prog-create.js');
  for (const forbidden of ['LEARNSET_SRC', 'TUTOR_SRC', 'ownTypePool', 'progression.js']) {
    assert.equal(createSrc.includes(forbidden), false, `prog-create.js must not contain ${forbidden}`);
  }
  assert.match(createSrc, /export function WorldProgCreate\(Base\)\s*{\s*return class extends Base \{/);
});

test('WorldProgCreate prototype exposes only reset, makeMon and giveMon', () => {
  const methods = Object.getOwnPropertyNames(Chunk.prototype)
    .filter(name => name !== 'constructor')
    .sort();
  assert.deepEqual(methods, ['giveMon', 'makeMon', 'reset']);
  for (const name of methods) assert.equal(typeof Legacy.prototype[name], 'function');
});

test('reset parity with legacy WorldProgression, including 8-draw RNG sequence', () => {
  const cases = [
    {
      args: ['sprout', 5, null],
      p: {
        id: 42,
        bot: false,
        wild: false,
        npc: false,
        opts: { start: 3, mastery: 1, title: 'champ', shiny: true },
        disc: [1, 2],
        relics: ['r1'],
        myst: [5],
        camp: { level: 2 },
        eggs: ['e1'],
        incubator: { n: 1 },
        hatched: 4,
        bd: 3,
        bdDist: 12,
        pc: [{ sp: 'ember' }],
        trail: [{ x: 1 }],
        party: ['old'],
        race: { n: 1 },
        raceCd: 3,
      },
      draws: 8,
    },
    { args: ['volt', 12], p: { id: 7, bot: true, wild: false, npc: false, opts: { start: 9, mastery: 4, shiny: true }, pc: [], hatched: -1 }, draws: 9 },
    { args: ['ember', 5, [9, 10]], p: { id: 9, bot: false, wild: true, npc: false, opts: { start: 9, shiny: true }, disc: null, relics: 'bad', myst: null }, draws: 8 },
    { args: ['volt', 30], p: { id: 11, bot: false, wild: false, npc: false, opts: { start: 0, title: 'ace' }, bd: undefined }, draws: 8 },
  ];
  for (const scenario of cases) {
    const run = Factory => {
      const world = newWorld(Factory);
      const p = structuredClone(scenario.p);
      world.reset(p, ...scenario.args);
      return { p, rng: rngState(world) };
    };
    const legacy = run(Legacy);
    const chunk = run(Chunk);
    assert.deepEqual(chunk, legacy);
    assert.equal(chunk.rng.draws, scenario.draws);
    assert.equal(chunk.p.eggTrackResets, 1);
  }
});

test('makeMon parity with legacy WorldProgression and unchanged RNG draw counts', () => {
  const cases = [
    { args: ['sprout', 7], draws: 7 },
    { args: ['unknown', 0], draws: 7 },
    {
      args: [
        'volt',
        100.6,
        { rf: 'alt', iv: [31, 0, 15, 7, 29, 3], nat: 24, up: [1, 2, 3, 4, 5, 6], moves: ['spark', 'missing', 'growl', 'tackle', 'leaf'], hp: 5, shiny: true, bd: 12, id: 9, form: 'volt-alt' },
      ],
      draws: 0,
    },
    { args: ['ember', 5, { bd: 999, tr: 'not-a-real-trait', iv: 'bad', nat: 99, up: [1, 2] }], draws: 7 },
  ];
  for (const scenario of cases) {
    const run = Factory => {
      const world = newWorld(Factory);
      const mon = world.makeMon(...scenario.args);
      return { mon, rng: rngState(world) };
    };
    const legacy = run(Legacy);
    const chunk = run(Chunk);
    assert.deepEqual(chunk, legacy);
    assert.equal(chunk.rng.draws, scenario.draws);
  }
});

test('giveMon parity for party, PC overflow, default arrays and null guards', () => {
  const fill = (prefix, n) => Array.from({ length: n }, (_, i) => ({ sp: `${prefix}${i}` }));
  const cases = [
    { p: {}, mon: { sp: 'sprout' } },
    { p: null, mon: { sp: 'sprout' } },
    { p: {}, mon: null },
    { p: { party: null, pc: null }, mon: { sp: 'ember' } },
    { p: { party: fill('p', 10), pc: [] }, mon: { sp: 'first-box' } },
    { p: { party: fill('p', 10), pc: fill('old', 35) }, mon: { sp: 'newest' } },
  ];
  for (const scenario of cases) {
    const run = Factory => {
      const p = structuredClone(scenario.p);
      const mon = structuredClone(scenario.mon);
      const ret = newWorld(Factory).giveMon(p, mon);
      return { ret, p };
    };
    const legacy = run(Legacy);
    const chunk = run(Chunk);
    assert.deepEqual(chunk, legacy);
  }
  const world = newWorld(Chunk);
  const p = { party: fill('p', 10), pc: fill('old', 35) };
  const landed = world.giveMon(p, { sp: 'newest' });
  assert.deepEqual(landed, { to: 'pc', box: 29 });
  assert.equal(p.pc.length, 30);
  assert.equal(p.pc[0].sp, 'old6');
  assert.equal(p.pc[29].sp, 'newest');
});
