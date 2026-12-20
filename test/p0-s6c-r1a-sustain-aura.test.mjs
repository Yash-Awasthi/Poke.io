import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as mod from '../shared/features/sustain-aura.js';
import { SUSTAIN, init, onEvent } from '../shared/features/parts/sustain-aura/events.js';
import { playerTick, input, snapshot } from '../shared/features/parts/sustain-aura/ticks.js';
import { HOT } from '../shared/rules.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const readLines = f => {
  const lines = readFileSync(join(ROOT, f), 'utf8').split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  return lines;
};
const eLines = readLines('shared/features/parts/sustain-aura/events.js');
const tLines = readLines('shared/features/parts/sustain-aura/ticks.js');
const pLines = readLines('shared/features/sustain-aura.js');

function makePlayer(id, bench = 0, extra = {}) {
  const party = [];
  for (let i = 0; i < bench; i++) party.push({ mh: 10, hp: 10, hots: [{ t: 1 }] });
  return { id, hp: 20, mh: 20, hots: [], party, ...extra };
}

test('line partition 1-122 / 124-200 and thin parent shell', () => {
  assert.equal(eLines.length, 122);
  assert.equal(tLines.length, 77);
  assert.match(eLines[0], /^import \{ HOT, OWN_AOE \} from '\.\.\/\.\.\/\.\.\/rules\.js';$/);
  assert.match(eLines[2], /^export const SUSTAIN = Object\.freeze\(\{$/);
  assert.match(eLines[81], /^export function init\(world\) \{$/);
  assert.match(eLines[85], /^export function onEvent\(world, ev\) \{$/);
  assert.equal(eLines[121], '}');
  assert.match(tLines[0], /^import \{ SUSTAIN, stateOf, benchOf, now, isHuman, isLiveHuman, pushEvent \} from '\.\/events\.js';$/);
  assert.match(tLines[2], /^export function playerTick\(world, p, dt\) \{$/);
  assert.match(tLines[18], /^export function input\(world, p, msg\) \{$/);
  assert.match(tLines[33], /^export function snapshot\(world, p\) \{$/);
  assert.equal(tLines[76], '}');
  assert.ok(pLines.length <= 16);
  assert.doesNotMatch(tLines.join('\n'), /function (init|onEvent)\(/);
  assert.doesNotMatch(eLines.join('\n'), /function (playerTick|input|snapshot)\(/);
});

test('SUSTAIN, exported hooks and default shape parity', () => {
  assert.deepEqual(
    { ...SUSTAIN },
    {
      spillHl: 4,
      spillCd: 6,
      braceHl: 3,
      braceCd: 8,
      windShield: 1.2,
      windCd: 10,
      stackCap: HOT.maxStacks,
      announceCd: 3,
    },
  );
  assert.equal(Object.isFrozen(SUSTAIN), true);
  assert.deepEqual(Object.keys(mod).sort(), ['SUSTAIN', 'default']);
  assert.equal(mod.default.id, 'sustain-aura');
  assert.equal(mod.default.on, true);
  assert.deepEqual(Object.keys(mod.default), ['id', 'on', 'init', 'playerTick', 'input', 'snapshot', 'onEvent']);
  assert.equal(mod.default.init, init);
  assert.equal(mod.default.onEvent, onEvent);
  assert.equal(mod.default.playerTick, playerTick);
  assert.equal(mod.default.input, input);
  assert.equal(mod.default.snapshot, snapshot);
});

test('init and onEvent spill/brace fixture parity', () => {
  assert.doesNotThrow(() => init(null));
  const world = {
    time: 10,
    fx: [],
    players: new Map(),
    d: { moves: { a1: { c: 'aoe' }, s1: { c: 'status' }, q1: { c: 'quake' } } },
  };
  const a = makePlayer('a', 2);
  world.players.set('a', a);
  init(world);
  onEvent(world, { k: 'heal', id: 'a' });
  onEvent(world, { k: 'heal', id: 'a' });
  onEvent(world, { k: 'aoe', id: 'a', mv: 's1' });
  onEvent(world, { k: 'aoe', id: 'a', mv: 'a1' });
  onEvent(world, { k: 'quake', id: 'a', mv: 'q1' });
  assert.deepEqual(world.fx, [
    { k: 'feed', s: '2 partners share the healing (Spillover)' },
    { k: 'txt', id: 'a', s: 'Brace and mend!' },
  ]);
  const deadWorld = { time: 5, fx: [], players: new Map(), d: { moves: {} } };
  deadWorld.players.set('d', makePlayer('d', 1, { dead: true }));
  onEvent(deadWorld, { k: 'heal', id: 'd' });
  assert.equal(deadWorld.fx.length, 0);
});

test('playerTick second wind and input info quirk parity', () => {
  const world = { time: 20, fx: [], players: new Map(), label: p => 'L-' + p.id };
  const p = makePlayer('p', 1, { hots: Array.from({ length: SUSTAIN.stackCap }, () => ({})) });
  world.players.set('p', p);
  playerTick(world, p, 0.1);
  playerTick(world, p, 0.1);
  assert.equal(p.shield, SUSTAIN.windShield);
  assert.deepEqual(world.fx, [
    { k: 'txt', id: 'p', s: 'Second Wind!' },
    { k: 'feed', s: 'L-p gains Second Wind!' },
  ]);
  input(world, p, { act: 'other' });
  input(world, p, null);
  assert.equal(world.fx.length, 2);
  input(world, p, { f: 'sustain-aura', act: 'info' });
  assert.deepEqual(world.fx[2], {
    k: 'txt',
    id: 'p',
    s: 'Sustain: HoT ' + SUSTAIN.stackCap + '/' + SUSTAIN.stackCap + ', Spillover in 0s, Brace in 0s',
  });
});

test('snapshot {v} empty branch, key order, dedupe and cap', () => {
  assert.deepEqual(snapshot(), { v: {} });
  assert.deepEqual(Object.keys(snapshot(null)), ['v']);
  const emptyWorld = { time: 5, players: new Map() };
  assert.deepEqual(snapshot(emptyWorld), { v: {} });

  const world = { time: 30, fx: [], players: new Map(), label: p => p.id };
  const p1 = makePlayer('p1', 1, { hots: Array.from({ length: SUSTAIN.stackCap }, () => ({})) });
  playerTick(world, p1, 0.1);
  world.players.set('p1', p1);
  world.players.set('wild', makePlayer('wild', 0, { wild: true, hots: [{}] }));
  world.players.set('p3', makePlayer('p3', 0));
  world.players.set('nullrow', makePlayer(null, 0, { hots: [{}] }));
  world.players.set('p4', makePlayer('p4', 0, { party: [{ mh: 10, hp: 10 }] }));
  for (let i = 1; i <= 6; i++) world.players.set('h' + i, makePlayer('h' + i, 0, { hots: [{}] }));

  const snap = snapshot(world, p1);
  const h = Math.min(3, SUSTAIN.stackCap);
  assert.deepEqual(Object.keys(snap), ['v']);
  assert.deepEqual(Object.keys(snap.v), ['p1', 'p4', 'h1', 'h2', 'h3', 'h4']);
  assert.deepEqual(Object.keys(snap.v.p1), ['h', 'b', 'w', 's']);
  assert.equal(
    JSON.stringify(snap),
    '{"v":{"p1":{"h":' +
      h +
      ',"b":1,"w":10,"s":1},' +
      '"p4":{"h":0,"b":0,"w":0,"s":0},' +
      '"h1":{"h":1,"b":0,"w":0,"s":0},"h2":{"h":1,"b":0,"w":0,"s":0},' +
      '"h3":{"h":1,"b":0,"w":0,"s":0},"h4":{"h":1,"b":0,"w":0,"s":0}}}',
  );
});
