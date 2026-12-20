// P0-w2-r1a: ai-util / ai-spawn source partition and parity with legacy shared/world/ai.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import * as aiUtil from '../shared/world/ai-util.js';
import { WorldAiSpawn } from '../shared/world/ai-spawn.js';
import { WorldAi } from '../shared/world/ai.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readLines = rel => readFileSync(path.join(root, rel), 'utf8').split(/\r?\n/);
const legacy = readLines('shared/world/ai.js');

const SLICES = {
  'ai-util.js': [[1, 33]],
  'ai-spawn.js': [
    [34, 204],
    [722, 747],
  ],
  'ai-behave.js': [
    [205, 391],
    [474, 587],
  ],
  'ai-boss.js': [[392, 473]],
  'ai-herd.js': [[588, 721]],
  'ai-leader.js': [[748, 885]],
};

const SPAWN_METHODS = [
  'depthOf',
  'maxDepth',
  'tier',
  'lineAt',
  'inGen',
  'regionalSuffix',
  'formFor',
  'typed',
  'hasRegional',
  'spawnTiered',
  'ambush',
  'dropTreat',
  'forage',
  'traitTell',
  'upkeepWild',
  'spawnWild',
];

const SPAWN_RANGES = {
  depthOf: [36, 40],
  maxDepth: [41, 48],
  tier: [50, 56],
  lineAt: [58, 69],
  inGen: [70, 73],
  regionalSuffix: [75, 78],
  formFor: [79, 82],
  typed: [84, 94],
  hasRegional: [96, 101],
  spawnTiered: [102, 134],
  ambush: [135, 160],
  dropTreat: [161, 167],
  forage: [169, 196],
  traitTell: [197, 204],
  upkeepWild: [722, 740],
  spawnWild: [741, 746],
};

test('P0-w2 slices partition old ai.js 1..885 with no gaps or overlaps', () => {
  const ranges = Object.values(SLICES)
    .flat()
    .sort((a, b) => a[0] - b[0]);
  let next = 1;
  for (const [lo, hi] of ranges) {
    assert.equal(lo, next, `gap/overlap before line ${lo}`);
    assert.ok(hi >= lo, `bad range ${lo}-${hi}`);
    next = hi + 1;
  }
  assert.equal(next, 886, 'slices must cover lines 1..885');
});

test('ai-util exports the five helpers with unchanged values', () => {
  assert.equal(aiUtil.BOT_FOE_RANGE, 480);
  assert.equal(aiUtil.BOSS_AGGRO_RANGE, 380);
  assert.equal(typeof aiUtil.traitOf, 'function');
  assert.equal(typeof aiUtil.noticeMul, 'function');
  assert.ok(Object.isFrozen(aiUtil.WILD_TELLS));
  assert.equal(aiUtil.traitOf({ tr: 'bold' }), 'bold');
  assert.equal(aiUtil.traitOf({ tr: 'constructor' }), null);
  assert.equal(aiUtil.traitOf(null), null);
  assert.equal(aiUtil.noticeMul('aggressive'), 1.15);
  assert.equal(aiUtil.noticeMul('calm'), 0.75);
  assert.equal(aiUtil.noticeMul('bold'), 1);
  assert.deepEqual(Object.keys(aiUtil.WILD_TELLS), ['timid', 'aggressive', 'curious', 'protective', 'bold', 'calm']);
});

test('ai-util keeps old lines 9-31 verbatim', () => {
  const block = legacy.slice(8, 31).join('\n');
  assert.ok(readFileSync(path.join(root, 'shared/world/ai-util.js'), 'utf8').includes(block));
});

test('WorldAiSpawn prototype matches expected method set', () => {
  const proto = WorldAiSpawn(class Base {}).prototype;
  const names = Object.getOwnPropertyNames(proto)
    .filter(n => n !== 'constructor')
    .sort();
  assert.deepEqual(names, [...SPAWN_METHODS].sort());
});

test('ai-spawn keeps old spawn/upkeep ranges verbatim modulo labeled roll seams', () => {
  const normRoll = src => src.replace(/this\.roll\('[^']*', '[^']*', '[^']*'\)/g, 'this.rand()');
  const src = readFileSync(path.join(root, 'shared/world/ai-spawn.js'), 'utf8').split(/\r?\n/).map(normRoll);
  for (const [name, [lo, hi]] of Object.entries(SPAWN_RANGES)) {
    const block = legacy.slice(lo - 1, hi);
    const at = src.findIndex((line, i) => block.every((bl, j) => src[i + j] === bl));
    assert.ok(at >= 0, `missing verbatim block for ${name} (${lo}-${hi})`);
  }
  assert.ok(!readFileSync(path.join(root, 'shared/world/ai-spawn.js'), 'utf8').includes("from './ai.js'"));
});

test('composed chunk methods equal legacy WorldAi methods by source modulo labeled roll seams', () => {
  const normRoll = src => src.replace(/this\.roll\('[^']*', '[^']*', '[^']*'\)/g, 'this.rand()');
  const base = class Base {};
  const chunk = WorldAiSpawn(base).prototype;
  const old = WorldAi(base).prototype;
  for (const name of SPAWN_METHODS) {
    assert.equal(typeof old[name], 'function', `legacy WorldAi.${name}`);
    assert.equal(normRoll(chunk[name].toString()), normRoll(old[name].toString()), `body parity for ${name}`);
  }
  const inst = new (WorldAiSpawn(
    class {
      constructor() {
        this.ok = true;
      }
    },
  ))();
  assert.equal(inst.ok, true);
  assert.equal(typeof inst.spawnTiered, 'function');
  assert.equal(typeof inst.upkeepWild, 'function');
});
