import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import feature, { RHYTHM, hitCap } from '../shared/features/fight-rhythm.js';
import * as parentMod from '../shared/features/fight-rhythm.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = rel => readFileSync(root + rel, 'utf8').replace(/\r\n/g, '\n');
const trimEnd = src => src.replace(/\n+$/, '').split('\n');

test('parent export surface, id and hooks', () => {
  const named = Object.keys(parentMod)
    .filter(k => k !== 'default')
    .sort();
  assert.deepEqual(named, ['RHYTHM', 'hitCap']);
  assert.equal(feature.id, 'fight-rhythm');
  assert.equal(feature.on, true);
  for (const hook of ['init', 'playerTick', 'input', 'snapshot', 'onEvent']) {
    assert.equal(typeof feature[hook], 'function', hook);
  }
  assert.equal(parentMod.default, feature);
});

test('RHYTHM values and hitCap edge behavior', () => {
  assert.deepEqual(
    { ...RHYTHM },
    {
      open: 0.35,
      step: 0.05,
      max: 0.45,
      crit: 0.05,
      stale: 0.35,
      chainWin: 1.5,
      chainAnnounce: 4,
      best: 4,
    },
  );
  assert.equal(Object.isFrozen(RHYTHM), true);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
  near(hitCap(0, false, false), 0.35);
  near(hitCap(1, false, false), 0.4);
  near(hitCap(1, true, false), 0.45);
  near(hitCap(2, true, false), 0.45);
  near(hitCap(4, false, false), 0.45);
  near(hitCap(99, true, false), 0.45);
  near(hitCap(-3, false, false), 0.35);
  near(hitCap(1.9, false, false), 0.4);
  near(hitCap(0, false, true), 0.35);
  near(hitCap(4, true, true), 0.35);
});

test('streak, snapshot, ko, reset and ttl parity on a small world', () => {
  const world = { time: 10, fx: [], players: new Map(), label: p => p.name };
  const ash = { id: 1, name: 'Ash' };
  const bo = { id: 2, name: 'Bo' };
  const bot = { id: 3, name: 'Bot', bot: true };
  world.players.set(1, ash);
  world.players.set(2, bo);
  world.players.set(3, bot);
  feature.init(world);

  assert.deepEqual(feature.snapshot(world, ash), { v: {} });
  feature.onEvent(world, { k: 'dmg', id: 2, by: 1, cb: 1 });
  assert.deepEqual(feature.snapshot(world, ash), { v: {} });
  feature.onEvent(world, { k: 'dmg', id: 2, by: 1, cb: 2 });
  assert.deepEqual(feature.snapshot(world, ash), { v: { 1: { n: 2, a: 1 } } });
  feature.onEvent(world, { k: 'dmg', id: 2, by: 1, cb: 3 });
  assert.deepEqual(feature.snapshot(world, ash), { v: { 1: { n: 3, a: 1 } } });
  assert.equal(world.fx.length, 0);

  feature.onEvent(world, { k: 'dmg', id: 2, by: 1, cb: 5 });
  assert.deepEqual(world.fx, [{ k: 'feed', s: 'Ash found the rhythm! (5 hits)' }]);
  world.time = 12;
  feature.onEvent(world, { k: 'dmg', id: 2, by: 1, cb: 5 });
  assert.equal(world.fx.length, 1);
  world.time = 17;
  feature.onEvent(world, { k: 'dmg', id: 2, by: 1, cb: 5 });
  assert.equal(world.fx.length, 2);

  feature.onEvent(world, { k: 'dmg', id: 1, by: 2, cb: 9 });
  assert.deepEqual(feature.snapshot(world, ash), { v: { 1: { n: 5, a: 1 }, 2: { n: 6, a: 1 } } });
  feature.onEvent(world, { k: 'dmg', id: 1, by: 3, cb: 4 });
  assert.equal('3' in feature.snapshot(world, ash).v, false);

  feature.onEvent(world, { k: 'ko', id: 2, by: 1 });
  assert.deepEqual(feature.snapshot(world, ash), { v: {} });
  feature.onEvent(world, { k: 'dmg', id: 2, by: 1, cb: 2 });
  feature.onEvent(world, { k: 'dmg', id: 1, by: 2, cb: 2 });
  feature.onEvent(world, { k: 'ko', id: 1 });
  assert.deepEqual(feature.snapshot(world, ash), { v: { 2: { n: 2, a: 1 } } });

  feature.input(world, ash, { act: 'reset' });
  assert.equal(world.fx.at(-1).k, 'txt');
  feature.onEvent(world, { k: 'dmg', id: 2, by: 1, cb: 2 });
  feature.input(world, ash, { act: 'reset' });
  assert.deepEqual(world.fx.at(-1), { k: 'txt', id: 1, s: 'Rhythm reset' });
  assert.equal('1' in feature.snapshot(world, ash).v, false);

  world.time = 20;
  feature.onEvent(world, { k: 'dmg', id: 2, by: 1, cb: 2 });
  world.time = 22.5;
  feature.playerTick(world, ash, 0.1);
  assert.equal('1' in feature.snapshot(world, ash).v, true);
  world.time = 22.6;
  feature.playerTick(world, ash, 0.1);
  assert.equal('1' in feature.snapshot(world, ash).v, false);

  assert.deepEqual(feature.snapshot(null, ash), { v: {} });
});

test('snapshot cap 8 entries and n cap 6', () => {
  const world = { time: 1, fx: [], players: new Map() };
  feature.init(world);
  for (let id = 1; id <= 10; id++) {
    const p = { id, name: 'P' + id };
    world.players.set(id, p);
    feature.onEvent(world, { k: 'dmg', id: 99, by: id, cb: 2 + id });
  }
  const { v } = feature.snapshot(world, null);
  assert.equal(Object.keys(v).length, 8);
  assert.deepEqual(v['1'], { n: 3, a: 1 });
  assert.deepEqual(v['8'], { n: 6, a: 1 });
  assert.equal(v['9'], undefined);
});

test('range partition, part direction and combat import path', () => {
  const cap = read('shared/features/parts/fight-rhythm/cap.js');
  const streak = read('shared/features/parts/fight-rhythm/streak.js');
  const parent = read('shared/features/fight-rhythm.js');
  const combat = read('shared/world/combat.js');

  const capLines = trimEnd(cap);
  assert.equal(capLines.length, 21);
  assert.equal(capLines[0], 'export const RHYTHM = Object.freeze({');
  assert.equal(capLines.at(-1), '}');
  assert.match(cap, /export function hitCap\(prevN, crit, stale\)/);
  assert.doesNotMatch(cap, /STATES|from ['"]\.\.?\/|export default/);

  const streakLines = trimEnd(streak);
  assert.equal(streakLines[0], "import { RHYTHM, STREAK_TTL, ANNOUNCE_COOLDOWN, SNAPSHOT_MAX, SNAPSHOT_N_CAP } from './cap.js';");
  assert.equal(streakLines[1], '');
  const origLines = streakLines.slice(2);
  assert.equal(origLines.length, 131);
  assert.equal(origLines[0], 'const STATES = new WeakMap();');
  assert.equal(origLines[1], '');
  assert.equal(origLines[2], 'function isObject(value) {');
  assert.equal(origLines.at(-1), '};');
  assert.match(streak, /export default \{\n  id: 'fight-rhythm',\n  on: true,/);
  assert.doesNotMatch(streak, /from ['"][^'"]*cap\.js['"];\n[\s\S]*RHYTHM\s*=|export const RHYTHM|export function hitCap/);
  assert.doesNotMatch(streak, /combat\.js|features\/fight-rhythm/);
  assert.equal(capLines.length + origLines.length + 1, 153);

  assert.equal(parent, "import feature from './parts/fight-rhythm/streak.js';\n\nexport { RHYTHM, hitCap } from './parts/fight-rhythm/cap.js';\n\nexport default feature;\n");
  assert.doesNotMatch(parent, /^\s*(const|let|var|function)\s/m);
  const symbols = [...cap.matchAll(/^(?:export )?(?:const|function) (\w+)/gm), ...streak.matchAll(/^(?:export )?(?:const|function) (\w+)/gm)].map(m => m[1]);
  const expected = [
    'RHYTHM',
    'STREAK_TTL',
    'ANNOUNCE_COOLDOWN',
    'SNAPSHOT_MAX',
    'SNAPSHOT_N_CAP',
    'hitCap',
    'STATES',
    'isObject',
    'freshState',
    'stateFor',
    'hasValidId',
    'isHuman',
    'pushFx',
    'playerFor',
    'labelFor',
    'init',
    'playerTick',
    'input',
    'addSnapshotEntry',
    'snapshot',
    'onEvent',
  ];
  assert.deepEqual(symbols.sort(), expected.sort());
  assert.equal(new Set(symbols).size, symbols.length);

  const combatLines = combat.split('\n');
  assert.equal(combatLines[35], "import { hitCap } from '../features/fight-rhythm.js';");
  assert.doesNotMatch(combat, /features\/parts\//);
});
