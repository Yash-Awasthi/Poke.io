// S2-2b battle-props split: parent export surface, pure math/check parts and
// the onEvent warning/snapshot behavior stay identical after the split.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import feature, { clamp01, num, damageRoll, accuracyHit, orderActions, checkDamageEvent } from '../shared/features/battle-props.js';
import { calcDamage } from '../shared/rules.js';

const read = rel => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const MATH = read('../shared/features/parts/battle-props/math.js');
const CHECK = read('../shared/features/parts/battle-props/check.js');
const PARENT = read('../shared/features/battle-props.js');

test('parent keeps all 6 named exports, id and hooks', () => {
  for (const fn of [clamp01, num, damageRoll, accuracyHit, orderActions, checkDamageEvent]) {
    assert.equal(typeof fn, 'function');
  }
  assert.equal(feature.id, 'battle-props');
  assert.equal(feature.on, true);
  assert.equal(typeof feature.onEvent, 'function');
  assert.equal(typeof feature.snapshot, 'function');
  assert.deepEqual(Object.keys(feature), ['id', 'on', 'onEvent', 'snapshot']);
});

test('range partition: helpers only in math, check only in check, state only in parent', () => {
  const all = MATH + '\n' + CHECK + '\n' + PARENT;
  for (const decl of [
    'export function clamp01(',
    'export function num(',
    'export function damageRoll(',
    'export function accuracyHit(',
    'export function orderActions(',
    'export function checkDamageEvent(',
  ]) {
    assert.equal(all.split(decl).length - 1, 1, decl);
  }
  assert.equal(all.split('new WeakMap()').length - 1, 1);
  assert.match(MATH, /const MAX_N\b/);
  assert.match(MATH, /const DMG_FX\b/);
  assert.doesNotMatch(MATH, /checkDamageEvent|onEvent|WeakMap/);
  assert.match(CHECK, /from '\.\/math\.js'/);
  assert.doesNotMatch(CHECK, /battle-props\.js|WeakMap|onEvent/);
  assert.doesNotMatch(PARENT, /function (clamp01|num|damageRoll|accuracyHit|orderActions|checkDamageEvent)\(/);
  assert.doesNotMatch(MATH, /from '\.\.\/battle-props\.js'|from '\.\.\/\.\.\/battle-props\.js'/);
  assert.doesNotMatch(CHECK, /from '.*battle-props\.js'/);
  assert.match(PARENT, /export \{ clamp01, num, damageRoll, accuracyHit, orderActions \}/);
  assert.match(PARENT, /export \{ checkDamageEvent \}/);
});

test('math helpers keep bounds, defaults and tie ordering', () => {
  assert.equal(clamp01(NaN), 0);
  assert.equal(clamp01(-2), 0);
  assert.equal(clamp01(2), 1);
  assert.equal(clamp01(0.25), 0.25);
  assert.equal(num(NaN, 7), 7);
  assert.equal(num(Infinity, 7), 7);
  assert.equal(num(3, 7), 3);

  const got = damageRoll(50, 80, 120, 90, 1.5, 0.5);
  assert.equal(got, calcDamage(50, 80, 120, 90, 1.5 * (0.85 + 0.15 * 0.5)));
  assert.ok(Number.isInteger(got) && got >= 1);
  assert.equal(damageRoll('x', -5, 0, 0, -1, 4), calcDamage(5, 0, 1, 1, 0));

  assert.equal(accuracyHit(0, 1), true);
  assert.equal(accuracyHit(50, 0.5), false);
  assert.equal(accuracyHit(51, 0.5), true);
  assert.equal(accuracyHit(100, 0.99), true);
  assert.equal(accuracyHit(100, 1), false);

  const rows = [
    { name: 'b', prio: 1, speed: 5, seq: 2, id: 'b' },
    { name: 'a1', prio: 1, speed: 5, seq: 1, id: 'z' },
    { name: 'hi', prio: 2, speed: 1, seq: 9, id: 'h' },
    { name: 'a0', prio: 1, speed: 5, seq: 1, id: 'a' },
    { name: 's2', prio: 1, speed: 6, seq: 9, id: 's' },
  ];
  const snapshotIn = JSON.stringify(rows);
  assert.deepEqual(
    orderActions(rows).map(r => r.name),
    ['hi', 's2', 'a0', 'a1', 'b'],
  );
  assert.equal(JSON.stringify(rows), snapshotIn);
  assert.deepEqual(orderActions(null), []);
  const same = [{ id: 1 }, { id: 1 }, { id: 1 }];
  assert.deepEqual(orderActions(same), same);
});

test('checkDamageEvent returns the same reason codes and cap tolerance', () => {
  assert.equal(checkDamageEvent(null), 'ev');
  assert.equal(checkDamageEvent({ k: 'heal', v: 1, e: 1 }), 'ev');
  assert.equal(checkDamageEvent({ k: 'dmg', v: -1, e: 1 }), 'v');
  assert.equal(checkDamageEvent({ k: 'dmg', v: 1.5, e: 1 }), 'v');
  assert.equal(checkDamageEvent({ k: 'dmg', v: 1, e: 9 }), 'e');
  assert.equal(checkDamageEvent({ k: 'dmg', v: 1, e: 1, c: 2 }), 'c');
  assert.equal(checkDamageEvent({ k: 'dmg', v: 151, e: 1, c: 0 }, 100), 'cap');
  assert.equal(checkDamageEvent({ k: 'dmg', v: 150, e: 1, c: 0 }, 100), null);
  assert.equal(checkDamageEvent({ k: 'dmg', v: 0, e: 0, c: 0 }, Infinity), null);
});

test('onEvent warning feed, txt fx and snapshot tuple parity', () => {
  const world = {
    players: new Map([
      [1, { mh: 100 }],
      [2, { name: 'attacker' }],
    ]),
    fx: [],
  };
  assert.equal(feature.snapshot(world), undefined);
  assert.equal(feature.snapshot(null), undefined);
  feature.onEvent(world, { k: 'heal', id: 1 });
  assert.equal(feature.snapshot(world), undefined);

  feature.onEvent(world, { k: 'dmg', id: 1, by: 2, v: -4, e: 1, c: 0, x: 2.4, y: 3.6 });
  assert.deepEqual(feature.snapshot(world), { n: 1, bad: 1, last: null });
  const text = 'Battle proof warning: damage event failed v check.';
  assert.deepEqual(world.fx, [
    { k: 'txt', id: 2, x: 2, y: 4, s: text },
    { k: 'feed', s: text },
  ]);

  feature.onEvent(world, { k: 'dmg', id: 1, by: 2, v: 12, e: 2, c: 1 });
  const snap = feature.snapshot(world);
  assert.deepEqual(snap, { n: 2, bad: 1, last: [12, 2, 1] });
  snap.last[0] = 999;
  assert.equal(feature.snapshot(world).last[0], 12);

  feature.onEvent(world, { k: 'dmg', id: 1, by: 2, v: 500, e: 0 });
  assert.equal(world.fx.length, 4);
  assert.equal(world.fx[3].k, 'feed');
  assert.equal(world.fx[3].s, 'Battle proof warning: damage event failed cap check.');
  assert.deepEqual(feature.snapshot(world), { n: 3, bad: 2, last: [12, 2, 1] });

  feature.onEvent(world, { k: 'dmg', id: 1, by: 2, v: 1.5, e: 0 });
  assert.equal(world.fx.filter(f => f.k === 'feed').length, 2);
  assert.equal(world.fx.filter(f => f.k === 'txt').length, 3);
});
