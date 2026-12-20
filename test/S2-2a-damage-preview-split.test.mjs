// S2-2a: damage-preview split contract (parts under shared/features/parts/damage-preview/).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as parent from '../shared/features/damage-preview.js';
import {
  RANGE,
  SLOTS,
  SCAN_CD,
  MAX_PLAYERS,
  MV_MAX,
  TYPE_MAX,
  MV_ROW_MAX,
  TYPE_ROW_MAX,
  STATUS_KIND,
  bandOf,
  effectiveness,
  kindOf,
  powerOf,
  slotRows,
  bestRow,
  snapshot,
} from '../shared/features/damage-preview.js';

const HERE = new URL('./', import.meta.url);
const read = rel => fs.readFileSync(new URL(rel, HERE), 'utf8');
const SRC = {
  parent: read('../shared/features/damage-preview.js'),
  model: read('../shared/features/parts/damage-preview/model.js'),
  intel: read('../shared/features/parts/damage-preview/intel.js'),
  hooks: read('../shared/features/parts/damage-preview/hooks.js'),
};

const EXPECTED = [
  'RANGE',
  'SLOTS',
  'SCAN_CD',
  'MAX_PLAYERS',
  'MV_MAX',
  'TYPE_MAX',
  'MV_ROW_MAX',
  'TYPE_ROW_MAX',
  'STATUS_KIND',
  'PHYSICAL_KIND',
  'SPECIAL_KIND',
  'BAND_WORDS',
  'BAND_TAGS',
  'MSG',
  'isHuman',
  'alive',
  'actor',
  'hostile',
  'nearestTarget',
  'targetTypes',
  'kindOf',
  'powerOf',
  'effectiveness',
  'bandOf',
  'slotRows',
  'bestRow',
  'init',
  'tick',
  'input',
  'snapshot',
];

// Original 1-383 partition: model 5-196, intel 198-328, hooks 330-382, parent 1-4/197/329/383.
// Moved into hooks (single cooldown owner): line 48 (D), 62-69 (cooldownMap), 252-262 (cooling).
const PART_RANGES = {
  parent: [
    [1, 4],
    [197, 197],
    [329, 329],
    [383, 383],
  ],
  model: [
    [5, 47],
    [49, 61],
    [70, 196],
  ],
  intel: [
    [198, 251],
    [263, 328],
  ],
  hooks: [
    [48, 48],
    [62, 69],
    [252, 262],
    [330, 382],
  ],
};

function assertExactPartition() {
  const seen = new Array(384).fill(0);
  for (const ranges of Object.values(PART_RANGES)) {
    for (const [lo, hi] of ranges) {
      assert.ok(lo >= 1 && hi <= 383 && lo <= hi, `bad range ${lo}-${hi}`);
      for (let n = lo; n <= hi; n++) seen[n]++;
    }
  }
  for (let n = 1; n <= 383; n++) assert.equal(seen[n], 1, `line ${n} covered ${seen[n]} times`);
}

function makeWorld() {
  const p = { id: 1, team: 1, x: 0, y: 0, hp: 10, mh: 20, lvl: 5, moves: ['tackle', 'growl'] };
  const q = { id: 2, team: 2, x: 50, y: 0, hp: 30, mh: 40, lvl: 7, sp: 'foe' };
  return {
    time: 10,
    fx: [],
    players: new Map([
      [1, p],
      [2, q],
    ]),
    d: {
      types: {},
      moves: {
        tackle: { c: 'physical', pw: 40, t: 'normal' },
        growl: { c: 'status', pw: 0, t: 'normal' },
      },
      pokemon: { foe: { t: ['normal'] } },
    },
  };
}

test('parent exports all 30 names, id, hooks and default shape exactly once', () => {
  const names = Object.keys(parent)
    .filter(k => k !== 'default')
    .sort();
  assert.deepEqual(names, [...EXPECTED].sort());
  assert.equal(names.length, 30);
  const def = parent.default;
  assert.equal(def.id, 'damage-preview');
  assert.equal(def.on, true);
  for (const hook of ['init', 'tick', 'input', 'snapshot']) {
    assert.equal(typeof def[hook], 'function');
    assert.equal(def[hook], parent[hook]);
  }
});

test('constants, caps and MSG wording are preserved', () => {
  assert.equal(RANGE, 520);
  assert.equal(SLOTS, 4);
  assert.equal(SCAN_CD, 1);
  assert.equal(MAX_PLAYERS, 6);
  assert.equal(MV_MAX, 20);
  assert.equal(TYPE_MAX, 8);
  assert.equal(MV_ROW_MAX, 24);
  assert.equal(TYPE_ROW_MAX, 10);
  const words = parent.MSG;
  assert.equal(words.none(), 'Scout: no threat in range.');
  assert.equal(words.cool('0.5'), 'Scout: scanner cooling down (0.5s).');
  assert.equal(words.busy(), 'Scout: scanner busy right now.');
  assert.equal(words.scan('Lv7 target', 7, 'tackle', 'x1', 'neutral'), 'Scout: Lv7 target — tackle x1 neutral.');
  assert.equal(words.scan('Bulba', 9, 'vine', 'x2+', 'super effective'), 'Scout: Bulba Lv9 — vine x2+ super effective.');
});

test('effectiveness, bands and slot rows behave as before', () => {
  const world = makeWorld();
  assert.equal(effectiveness(world, { c: 'status', t: 'normal' }, STATUS_KIND, ['fire']), 1);
  assert.equal(bandOf(2), 2);
  assert.equal(bandOf(1.5), 1);
  assert.equal(bandOf(1), 0);
  assert.equal(bandOf(0), -2);
  assert.equal(bandOf(0.5), -1);
  assert.equal(kindOf({ c: 'physical' }), 1);
  assert.equal(kindOf({ c: 'special' }), 2);
  assert.equal(powerOf({ pw: 40 }), 40);
  assert.equal(powerOf({ p: 25 }), 25);
  const p = world.players.get(1);
  const q = world.players.get(2);
  const rows = slotRows(world, p, q);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], [0, 'tackle', 'normal', 1, 40, 1, 0, 40]);
  assert.deepEqual(rows[1], [1, 'growl', 'normal', 0, 0, 1, 0, 0]);
  assert.equal(bestRow(rows), rows[0]);
  assert.equal(bestRow([rows[1]]), null);
});

test('snapshot returns uppercase P rows with target and move data', () => {
  const world = makeWorld();
  assert.deepEqual(snapshot(world), {
    P: [
      {
        pid: 1,
        q: [2, 30, 40, 7],
        m: [
          [0, 'tackle', 'normal', 1, 40, 1, 0, 40],
          [1, 'growl', 'normal', 0, 0, 1, 0, 0],
        ],
      },
    ],
  });
  const far = makeWorld();
  far.players.get(2).x = 1000;
  assert.deepEqual(snapshot(far), { P: [] });
});

test('scan input uses one cooldown map through init/tick/input', () => {
  const world = makeWorld();
  const p = world.players.get(1);
  parent.input(world, p, { op: 'scan' });
  assert.equal(world.fx.length, 1);
  assert.deepEqual(world.fx[0], { k: 'txt', id: 1, s: 'Scout: Lv7 target — tackle x1 neutral.' });
  parent.input(world, p, { op: 'scan' });
  assert.equal(world.fx[1].s, 'Scout: scanner cooling down (1s).');
  world.time = 10.5;
  parent.input(world, p, { op: 'scan' });
  assert.equal(world.fx[2].s, 'Scout: scanner cooling down (0.5s).');
  world.time = 11;
  parent.input(world, p, { op: 'scan' });
  assert.equal(world.fx[3].s, 'Scout: Lv7 target — tackle x1 neutral.');
  parent.init(world);
  parent.input(world, p, { op: 'scan' });
  assert.equal(world.fx[4].s, 'Scout: Lv7 target — tackle x1 neutral.');
  world.players.delete(1);
  parent.tick(world, 0.016);
  world.players.set(1, p);
  parent.input(world, p, { op: 'scan' });
  assert.equal(world.fx[5].s, 'Scout: Lv7 target — tackle x1 neutral.');
  world.mode = 'br';
  parent.input(world, p, { op: 'scan' });
  assert.equal(world.fx[6].s, 'Scout: scanner busy right now.');
  const far = makeWorld();
  far.players.get(2).x = 1000;
  parent.input(far, far.players.get(1), { op: 'scan' });
  assert.equal(far.fx[0].s, 'Scout: no threat in range.');
});

test('range partition and single D owner hold across parts', () => {
  assertExactPartition();
  for (const [name, src] of Object.entries(SRC)) {
    assert.ok(!/from\s+['"][^'"]*damage-preview\.js['"]/.test(src), `${name} imports parent`);
  }
  assert.ok(!/from\s+['"][^'"]*\/hooks\.js['"]/.test(SRC.model), 'model imports hooks');
  assert.ok(!/from\s+['"][^'"]*\/hooks\.js['"]/.test(SRC.intel), 'intel imports hooks');
  const all = Object.values(SRC);
  assert.equal(
    all.reduce((n, s) => n + (s.match(/new WeakMap\(/g) || []).length, 0),
    1,
  );
  for (const key of ['model', 'intel', 'parent']) {
    assert.ok(!SRC[key].includes('new WeakMap'), `${key} owns a WeakMap`);
    assert.ok(!/function\s+cooldownMap\b/.test(SRC[key]), `${key} declares cooldownMap`);
    assert.ok(!/function\s+cooling\b/.test(SRC[key]), `${key} declares cooling`);
  }
  assert.ok(SRC.hooks.includes('const D = new WeakMap();'));
  assert.ok(/function\s+cooldownMap\b/.test(SRC.hooks));
  assert.ok(/function\s+cooling\b/.test(SRC.hooks));
  assert.ok(SRC.model.includes('export const RANGE = 520;') && SRC.model.includes('export function bandOf'));
  assert.ok(!SRC.model.includes('export function slotRows'));
  assert.ok(SRC.intel.includes('function slotRow(') && SRC.intel.includes('export function snapshotRow'));
  assert.ok(!SRC.intel.includes('export function init'));
  for (const hook of ['init', 'tick', 'input', 'snapshot']) {
    assert.ok(new RegExp(`export function\\s+${hook}\\b`).test(SRC.hooks), `hooks missing ${hook}`);
  }
});
