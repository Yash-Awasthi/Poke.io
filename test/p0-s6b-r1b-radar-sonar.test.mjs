import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import feature, * as parent from '../shared/features/radar-sonar.js';
import * as scanPart from '../shared/features/parts/radar-sonar/scan.js';
import * as hooksPart from '../shared/features/parts/radar-sonar/hooks.js';

const NAMES = [
  'RADAR_CD',
  'RADAR_R',
  'RADAR_R2',
  'BLIP_MAX',
  'HUMANS_MAX',
  'NAME_MAX',
  'TXT',
  'finite',
  'human',
  'livingHuman',
  'nowOf',
  'spName',
  'pushTxt',
  'distance2',
  'bearingDeg',
  'blipFor',
  'formatBlips',
  'compareFound',
  'init',
  'scan',
  'input',
  'snapshot',
];
const read = rel => readFileSync(new URL(rel, import.meta.url), 'utf8');

function mkWorld() {
  const players = new Map();
  players.set(1, { id: 1, x: 100, y: 100 });
  players.set(2, { id: 2, x: 160, y: 100, wild: true, sp: 'a' });
  players.set(3, { id: 3, x: 100, y: 180, wild: true, sp: 'b' });
  players.set(4, { id: 4, x: 50, y: 100, wild: true, sp: 'c' });
  players.set(6, { id: 6, x: 130, y: 140, wild: true, sp: 'a' });
  players.set(7, { id: 7, x: 101, y: 100, wild: true, boss: true, sp: 'a' });
  players.set(8, { id: 8, x: 102, y: 100, wild: true, dead: true, sp: 'a' });
  players.set(10, { id: 10, x: 2000, y: 100, wild: true, sp: 'a' });
  for (const id of [9, 5, 12, 11]) players.set(id, { id, x: 900, y: 900 });
  return {
    time: 100,
    d: { species: { a: { n: 'Pidgey' }, b: { n: 'Rattata' }, c: { n: 'VeryLongSpeciesName' } } },
    fx: [],
    players,
  };
}

test('partition and export parity', () => {
  const scanSrc = read('../shared/features/parts/radar-sonar/scan.js');
  const hookSrc = read('../shared/features/parts/radar-sonar/hooks.js');
  assert.ok(scanSrc.split('\n').length - 1 <= 250, 'scan part <= 250 lines');
  assert.ok(scanSrc.includes('export function scan(world, p, px, py)'));
  assert.ok(scanSrc.includes('export function compareFound(a, b)'));
  assert.ok(!scanSrc.includes('ensureState') && !scanSrc.includes('new WeakMap'));
  assert.ok(hookSrc.includes('const states = new WeakMap();'));
  assert.ok(hookSrc.includes('function ensureState(world)'));
  assert.ok(!hookSrc.includes('export function scan(') && !hookSrc.includes('export function distance2'));
  const names = Object.keys(parent)
    .filter(k => k !== 'default')
    .sort();
  assert.equal(names.length, 22);
  assert.deepEqual(names, [...NAMES].sort());
  for (const name of Object.keys(scanPart)) assert.equal(parent[name], scanPart[name], name);
  for (const name of Object.keys(hooksPart)) assert.equal(parent[name], hooksPart[name], name);
  assert.equal(feature.id, 'radar-sonar');
  assert.equal(feature.on, true);
  assert.equal(feature.init, hooksPart.init);
  assert.equal(feature.input, hooksPart.input);
  assert.equal(feature.snapshot, hooksPart.snapshot);
});

test('input ping, scan and snapshot parity', () => {
  const w = mkWorld();
  const p = w.players.get(1);
  const blips = [
    ['VeryLongSpecie', 50, 180],
    ['Pidgey', 50, 53],
    ['Pidgey', 60, 0],
  ];
  assert.equal(feature.snapshot(w), undefined);
  assert.deepEqual(parent.scan(w, p, 100, 100), blips);
  feature.init(w);
  feature.input(w, p, { op: 'scan' });
  assert.equal(p.radar, undefined);
  assert.deepEqual(w.fx, []);
  feature.input(w, p, { op: 'ping' });
  assert.deepEqual(p.radar, { until: 110, pings: 1 });
  assert.equal(w.fx.length, 1);
  assert.equal(w.fx[0].s, 'Sonar ping: VeryLongSpecie 50px 180deg; Pidgey 50px 53deg; Pidgey 60px 0deg.');
  const snap = feature.snapshot(w);
  assert.deepEqual(Object.keys(snap), ['r']);
  assert.deepEqual(snap, {
    r: [
      [1, 1, 10, blips],
      [5, 0, 0, []],
      [9, 0, 0, []],
      [11, 0, 0, []],
    ],
  });
  w.time = 101;
  feature.input(w, p, { op: 'ping' });
  assert.equal(w.fx[1].s, 'Sonar cooling down: 9s.');
  w.time = 110;
  assert.deepEqual(feature.snapshot(w).r[0], [1, 1, 0, []]);
  assert.equal(feature.snapshot({ ...w, players: new Map() }), undefined);
});
