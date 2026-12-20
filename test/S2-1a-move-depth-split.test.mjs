import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as mod from '../shared/features/move-depth.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONSTANTS = [
  'HEAL_OWN',
  'HEAL_SINGLE',
  'HEAL_OWN_SCORE',
  'HEAL_SINGLE_SCORE',
  'SHIELD_SCORE',
  'WEATHER_OWN',
  'WEATHER_OTHER',
  'SELF_BASE',
  'SELF_STEP',
  'AIL_STRONG',
  'AIL_OTHER',
  'INERT',
  'DEAD_MAX',
  'HUMANS_MAX',
  'GRADE_S',
  'GRADE_A',
  'GRADE_B',
  'GRADE_C',
  'GRADE_D',
];
const EXPECTED_EXPORTS = [...CONSTANTS, 'statusScore', 'gradeOf', 'slotScores', 'snapshot', 'install', 'init'];
const PARTITION = [
  { file: 'state', ranges: '61-65, 94-105', symbols: ['installed', 'S', 'moveAt'] },
  { file: 'status-score', ranges: '25-59, 67-93, 106-222', symbols: [...CONSTANTS, 'asTypes', 'typesOf', 'statusScore', 'gradeOf'] },
  { file: 'slot-rows', ranges: '223-360', symbols: ['slotScores', 'snapshot'] },
  { file: 'install', ranges: '362-391', symbols: ['install', 'init'] },
];
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const count = (src, re) => (src.match(re) || []).length;

function createWorld() {
  const calls = [];
  const moves = {
    tackle: { c: 'damage' },
    heal: { c: 'status', k: 'heal', hl: 1, tg: 'user' },
    inert: { c: 'status', k: 'self', sc: [['atk', 0]] },
  };
  return {
    d: { moves },
    calls,
    moveScore(pk, mv) {
      calls.push([pk, mv]);
      return mv === 'tackle' ? 55.6 : 10;
    },
  };
}
const player = (id, moves = ['tackle', 'heal', 'inert']) => ({
  id,
  t: ['fire'],
  s: [40, 40, 40, 40, 40, 40],
  moves,
});

test('parent keeps id, hooks and all 25 named exports', () => {
  const names = Object.keys(mod)
    .filter(key => key !== 'default')
    .sort();
  assert.deepEqual(names, [...EXPECTED_EXPORTS].sort());
  assert.equal(names.length, 25);
  assert.equal(mod.default.id, 'move-depth');
  assert.equal(mod.default.on, true);
  assert.equal(mod.default.init, mod.init);
  assert.equal(mod.default.snapshot, mod.snapshot);
});

test('statusScore and gradeOf preserve scores and thresholds', () => {
  assert.equal(mod.statusScore({ t: ['fire'] }, { k: 'heal', hl: 1, tg: 'user' }), 46);
  assert.equal(mod.statusScore({ t: ['fire'] }, { k: 'heal', hl: 1, tg: 'selected-pokemon' }), 6);
  assert.equal(mod.statusScore({}, { k: 'shield' }), 40);
  assert.equal(mod.statusScore({ t: ['fire'] }, { k: 'weather', t: 'fire' }), 45);
  assert.equal(mod.statusScore({ t: ['water'] }, { k: 'weather', t: 'fire' }), 15);
  assert.equal(mod.statusScore({}, { k: 'self', sc: [['atk', 2]] }), 51);
  assert.equal(mod.statusScore({}, { k: 'status', ail: 'sleep' }), 40);
  assert.equal(mod.statusScore({}, { k: 'zone' }), 30);
  assert.equal(mod.statusScore({}, { k: 'self', sc: [['atk', 0]] }), 4);
  assert.equal(mod.statusScore({}, null), 4);
  const grades = [
    [60, 'S'],
    [59, 'A'],
    [45, 'A'],
    [44, 'B'],
    [30, 'B'],
    [29, 'C'],
    [12, 'C'],
    [11, 'D'],
    [5, 'D'],
    [4, 'F'],
  ];
  for (const [score, grade] of grades) assert.equal(mod.gradeOf(score), grade);
});

test('install wraps moveScore once and delegates non-status moves', () => {
  const world = createWorld();
  const pk = player(1);
  assert.equal(mod.install(null), false);
  assert.equal(mod.install({}), false);
  assert.equal(mod.install(world), true);
  const wrapped = world.moveScore;
  assert.equal(mod.install(world), false);
  assert.equal(world.moveScore, wrapped);
  assert.equal(world.moveScore(pk, 'tackle'), 55.6);
  assert.equal(world.calls.length, 1);
  assert.equal(world.calls[0][0], pk);
  assert.equal(world.calls[0][1], 'tackle');
  assert.equal(world.moveScore(pk, 'heal'), 46);
  assert.equal(world.calls.length, 1);
  assert.equal(world.moveScore(pk, 'missing'), 0);
  const other = createWorld();
  const original = other.moveScore;
  mod.init(other);
  const wrappedOther = other.moveScore;
  assert.notEqual(wrappedOther, original);
  mod.init(other);
  assert.equal(other.moveScore, wrappedOther);
  assert.equal(other.moveScore(player(2), 'tackle'), 55.6);
});

test('slotScores and snapshot keep rows, ordering, caps and shape', () => {
  const world = createWorld();
  mod.install(world);
  const players = new Map();
  players.set(1, player(1, ['tackle', 'heal', 'inert']));
  players.set(2, player(2, ['tackle']));
  players.set(3, { ...player(3), bot: true });
  players.set(4, { ...player(4), dead: true });
  players.set(5, { ...player(5), wild: true });
  for (let id = 6; id <= 8; id++) players.set(id, player(id, ['tackle']));
  world.players = players;
  assert.deepEqual(mod.slotScores(world, players.get(1)), [
    [56, 0],
    [46, 0],
    [4, 1],
    [0, 1],
  ]);
  const snap = mod.snapshot(world);
  assert.deepEqual(Object.keys(snap.p), ['1', '2', '6', '7']);
  assert.deepEqual(snap.p['1'], [
    [56, 0],
    [46, 0],
    [4, 1],
    [0, 1],
  ]);
  assert.deepEqual(snap.p['2'], [
    [56, 0],
    [0, 1],
    [0, 1],
    [0, 1],
  ]);
  assert.ok(JSON.stringify(snap).length <= 2048);
});

test('range partition keeps declarations single-owner and parts acyclic', () => {
  const sources = {
    parent: read('shared/features/move-depth.js'),
    state: read('shared/features/parts/move-depth/state.js'),
    'status-score': read('shared/features/parts/move-depth/status-score.js'),
    'slot-rows': read('shared/features/parts/move-depth/slot-rows.js'),
    install: read('shared/features/parts/move-depth/install.js'),
  };
  for (const entry of PARTITION) {
    for (const name of entry.symbols) {
      const decl = new RegExp(`export\\s+(?:function|const)\\s+${name}\\b`, 'g');
      for (const [file, source] of Object.entries(sources)) {
        const n = count(source, decl);
        assert.equal(n, file === entry.file ? 1 : 0, `${name} lives only in ${entry.file}.js (${entry.ranges})`);
      }
    }
  }
  for (const part of PARTITION) {
    assert.doesNotMatch(sources[part.file], /(?:from|import)\s+['"][^'"]*move-depth\.js['"]/);
    assert.ok(sources.parent.includes(`./parts/move-depth/${part.file}.js`));
  }
  assert.doesNotMatch(sources.parent, /new Weak(?:Map|Set)\(\)/);
  assert.match(sources['slot-rows'], /from '\.\/state\.js'/);
  assert.match(sources['slot-rows'], /from '\.\/status-score\.js'/);
  assert.match(sources.install, /from '\.\/state\.js'/);
  assert.match(sources.install, /from '\.\/status-score\.js'/);
  assert.match(sources.parent, /export default \{ id: 'move-depth', on: true, init, snapshot \};/);
});
