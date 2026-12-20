import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as parent from '../shared/features/threat-marker.js';
import * as read from '../shared/features/parts/threat-marker/read.js';
import * as scan from '../shared/features/parts/threat-marker/scan.js';

const NAMES = [
  'ID',
  'RANGE',
  'SCAN_CD',
  'MAX_ROWS',
  'DEFAULT_TYPE',
  'TYPE_MAX',
  'MSG',
  'isHuman',
  'alive',
  'actor',
  'distanceBetween',
  'hostile',
  'nearest',
  'typesOf',
  'primaryType',
  'bestEff',
  'cooldownLeft',
  'input',
  'tick',
  'threatRow',
  'snapshot',
  'init',
];
const READ_NAMES = NAMES.slice(0, 16);
const SCAN_NAMES = NAMES.slice(16);
const CUTS = { read: [[1, 210]], scan: [[211, 365]] };

function cutSet(ranges) {
  const out = new Set();
  for (const [a, b] of ranges) {
    for (let i = a; i <= b; i++) {
      assert.ok(!out.has(i), `overlap at ${i}`);
      out.add(i);
    }
  }
  return out;
}

function linesOf(rel) {
  const src = readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const lines = src.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

function makeWorld() {
  const world = { time: 10, fx: [], players: new Map(), d: { pokemon: { rattata: { t: ['electric'] } } } };
  const human = { id: 'h1', name: 'Ash', x: 100, y: 100, hp: 50, team: 'red', moves: [] };
  const wild = { id: 'w1', name: 'Rattata', sp: 'rattata', x: 120, y: 104, hp: 20, mh: 30, lvl: 5, wild: true };
  world.players.set(human.id, human);
  world.players.set(wild.id, wild);
  return { world, human, wild };
}

test('parts partition old lines 1-210 / 211-365, no gap or overlap', () => {
  const r = cutSet(CUTS.read);
  const s = cutSet(CUTS.scan);
  for (const i of r) assert.ok(!s.has(i), `overlap at ${i}`);
  const covered = [...new Set([...r, ...s])].sort((a, b) => a - b);
  const expected = [];
  for (let i = 1; i <= 365; i++) expected.push(i);
  assert.deepEqual(covered, expected);
  assert.deepEqual(CUTS.read, [[1, 210]]);
  assert.deepEqual(CUTS.scan, [[211, 365]]);

  const readLines = linesOf('../shared/features/parts/threat-marker/read.js');
  assert.equal(readLines.length, 210);
  assert.equal(readLines[0], "import { typeMul, sameTeam } from '../../../rules.js';");
  assert.equal(readLines[2], "export const ID = 'threat-marker';");
  assert.equal(readLines[35], 'export const H = new WeakMap();');
  assert.equal(readLines[209], '}');

  const scanLines = linesOf('../shared/features/parts/threat-marker/scan.js');
  const start = scanLines.indexOf('function say(world, p, text) {');
  assert.ok(start > 0);
  assert.equal(scanLines.length - start, 120);
  assert.equal(scanLines[start - 1], '');
  assert.equal(scanLines[0], 'import {');

  const readSrc = readLines.join('\n');
  const scanSrc = scanLines.join('\n');
  assert.doesNotMatch(readSrc, /threat-marker\.js/);
  assert.doesNotMatch(scanSrc, /threat-marker\.js/);
  assert.doesNotMatch(scanSrc, /new WeakMap/);
  assert.doesNotMatch(readSrc, /export function input\(/);
  assert.match(scanSrc, /export function input\(/);
  assert.match(scanSrc, /from '\.\/read\.js';/);
});

test('parent re-exports all 22 names once and keeps default hooks', () => {
  assert.equal(NAMES.length, 22);
  assert.equal(new Set(NAMES).size, 22);
  const pNames = Object.keys(parent)
    .filter(k => k !== 'default')
    .sort();
  assert.deepEqual(pNames, [...NAMES].sort());
  const rNames = Object.keys(read).filter(k => k !== 'default');
  const sNames = Object.keys(scan).filter(k => k !== 'default');
  for (const n of READ_NAMES) {
    assert.ok(rNames.includes(n), `read missing ${n}`);
    assert.ok(!sNames.includes(n), `scan duplicates ${n}`);
  }
  for (const n of SCAN_NAMES) {
    assert.ok(sNames.includes(n), `scan missing ${n}`);
    assert.ok(!rNames.includes(n), `read duplicates ${n}`);
  }
  const d = parent.default;
  assert.deepEqual(Object.keys(d), ['id', 'on', 'init', 'tick', 'input', 'snapshot']);
  assert.equal(d.id, 'threat-marker');
  assert.equal(d.id, parent.ID);
  assert.equal(d.on, true);
  assert.equal(d.init, parent.init);
  assert.equal(d.tick, parent.tick);
  assert.equal(d.input, parent.input);
  assert.equal(d.snapshot, parent.snapshot);
  assert.equal(d.init, scan.init);
  assert.equal(d.tick, scan.tick);
  assert.equal(d.input, scan.input);
  assert.equal(d.snapshot, scan.snapshot);
});

test('snapshot keeps { t: rows } shape and MAX_ROWS cap', () => {
  assert.deepEqual(parent.snapshot(), { t: [] });
  assert.deepEqual(parent.snapshot({}), { t: [] });
  const { world } = makeWorld();
  const snap = parent.snapshot(world);
  assert.deepEqual(Object.keys(snap), ['t']);
  assert.deepEqual(snap, { t: [['h1', 'w1', 120, 104, 5, 20, 30, 0, 1, 'electric', 0, 0]] });
  assert.equal(parent.MAX_ROWS, 8);

  const cap = { time: 0, fx: [], players: new Map(), d: { pokemon: {} } };
  for (let i = 0; i < 10; i++) {
    cap.players.set('h' + i, { id: 'h' + i, x: 100 + i, y: 100, hp: 10, team: 'red' });
    cap.players.set('w' + i, { id: 'w' + i, x: 100 + i, y: 101, hp: 10, mh: 10, lvl: 1, wild: true });
  }
  const rows = parent.snapshot(cap).t;
  assert.equal(rows.length, 8);
  assert.deepEqual(
    rows.map(row => row[0]),
    ['h0', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7'],
  );
  assert.deepEqual(
    rows.map(row => row[1]),
    ['w0', 'w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7'],
  );
});

test('input ignores non-scan ops; scan keeps messages, cooldown, busy, none and tick pruning', () => {
  const { world, human } = makeWorld();
  parent.input(world, human, { f: 'threat-marker', op: 'other' });
  parent.input(world, human, { f: 'threat-marker' });
  parent.input(world, human, null);
  assert.equal(world.fx.length, 0);
  assert.equal(parent.cooldownLeft(world, 'h1'), 0);

  parent.input(world, human, { f: 'threat-marker', op: 'scan' });
  assert.deepEqual(world.fx, [{ k: 'txt', id: 'h1', s: 'Threat: Rattata Lv5 electric — best multiplier x1.' }]);
  assert.equal(parent.cooldownLeft(world, 'h1'), 1);

  parent.input(world, human, { f: 'threat-marker', op: 'scan' });
  assert.deepEqual(world.fx[1], { k: 'txt', id: 'h1', s: 'Threat scan recharging (1s).' });

  world.time = 11.5;
  world.fx.length = 0;
  parent.input(world, human, { f: 'threat-marker', op: 'scan' });
  assert.equal(world.fx.length, 1);
  assert.equal(world.fx[0].s, 'Threat: Rattata Lv5 electric — best multiplier x1.');

  world.players.delete('h1');
  parent.tick(world, 0.016);
  assert.equal(parent.cooldownLeft(world, 'h1'), 0);

  const busy = makeWorld();
  busy.world.over = true;
  parent.input(busy.world, busy.human, { f: 'threat-marker', op: 'scan' });
  assert.deepEqual(busy.world.fx, [{ k: 'txt', id: 'h1', s: 'Threat scan is unavailable while busy.' }]);

  const lone = { time: 5, fx: [], players: new Map(), d: { pokemon: {} } };
  const solo = { id: 's1', x: 0, y: 0, hp: 10, team: 'blue' };
  lone.players.set('s1', solo);
  parent.init(lone);
  parent.input(lone, solo, { f: 'threat-marker', op: 'scan' });
  assert.deepEqual(lone.fx, [{ k: 'txt', id: 's1', s: 'No hostile target within 600 px.' }]);
});
