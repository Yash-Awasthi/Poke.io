import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import feature, * as parent from '../shared/features/ability-link.js';
import * as rules from '../shared/features/parts/ability-link/rules.js';
import * as hooks from '../shared/features/parts/ability-link/hooks.js';

const NAMES = ['LINK', 'THORNS', 'POWER_SELF', 'POWER_AMP', 'GUARD_A', 'GUARD_B', 'linkFor', 'init', 'playerTick', 'input', 'snapshot'];
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = rel => readFileSync(path.join(root, rel), 'utf8');
const rulesSrc = src('shared/features/parts/ability-link/rules.js');
const hooksSrc = src('shared/features/parts/ability-link/hooks.js');
const parentSrc = src('shared/features/ability-link.js');

test('old ranges partition into four disjoint slices covering 1-279', () => {
  const ranges = [
    [1, 87],
    [88, 163],
    [164, 175],
    [176, 279],
  ];
  const seen = new Set();
  for (const [a, b] of ranges) {
    assert.ok(a <= b);
    for (let n = a; n <= b; n++) {
      assert.ok(!seen.has(n), `overlap at ${n}`);
      seen.add(n);
    }
  }
  assert.equal(seen.size, 279);
  const ruleRanges = ranges.filter(r => r[0] === 1 || r[0] === 164);
  const hookRanges = ranges.filter(r => r[0] === 88 || r[0] === 176);
  assert.deepEqual(
    ruleRanges.flatMap(([a, b]) => [a, b]),
    [1, 87, 164, 175],
  );
  assert.deepEqual(
    hookRanges.flatMap(([a, b]) => [a, b]),
    [88, 163, 176, 279],
  );
});

test('rules and hooks own their declarations; hooks imports rules; no parent import', () => {
  const ruleConsts = ['LINK', 'THORNS', 'POWER_SELF', 'POWER_AMP', 'GUARD_A', 'GUARD_B'];
  for (const name of ruleConsts) {
    assert.equal(rulesSrc.split(`export const ${name} `).length - 1, 1, name);
    assert.equal(hooksSrc.includes(`export const ${name} `), false, name);
  }
  const ruleFns = ['linkFor', 'overlayFor', 'applyOverlay'];
  for (const name of ruleFns) {
    assert.equal(rulesSrc.split(`export function ${name}(`).length - 1, 1, name);
    assert.equal(hooksSrc.includes(`export function ${name}(`), false, name);
  }
  const hookFns = ['init', 'playerTick', 'input', 'snapshot'];
  for (const name of hookFns) {
    assert.equal(hooksSrc.split(`export function ${name}(`).length - 1, 1, name);
    assert.equal(rulesSrc.includes(`export function ${name}(`), false, name);
  }
  assert.equal(hooksSrc.split('const STATES = new WeakMap()').length - 1, 1);
  assert.equal(hooksSrc.split('const MAX_SNAPSHOT = 6').length - 1, 1);
  assert.equal(rulesSrc.includes('WeakMap'), false);
  assert.match(hooksSrc, /from '\.\/rules\.js';/);
  assert.equal(/ability-link\.js/.test(rulesSrc), false);
  assert.equal(/ability-link\.js/.test(hooksSrc), false);
  assert.equal(/export (function|const)|new WeakMap/.test(parentSrc), false);
});

test('parent re-exports exactly 11 named exports equal to parts and old values', () => {
  assert.deepEqual(
    Object.keys(parent)
      .filter(k => k !== 'default')
      .sort(),
    [...NAMES].sort(),
  );
  assert.deepEqual(Object.keys(rules).sort(), ['GUARD_A', 'GUARD_B', 'LINK', 'POWER_AMP', 'POWER_SELF', 'THORNS', 'applyOverlay', 'linkFor', 'overlayFor']);
  assert.deepEqual(Object.keys(hooks).sort(), ['init', 'input', 'playerTick', 'snapshot']);
  for (const name of NAMES) {
    const part = name in rules ? rules[name] : hooks[name];
    assert.equal(parent[name], part, name);
  }
  assert.deepEqual(parent.LINK, {
    cadence: 18,
    flare: 6,
    range: 420,
    power: 1.12,
    guard: 1.15,
    fieldPower: 1,
  });
  assert.deepEqual(parent.THORNS, ['contact', 'spiky', 'gooey', 'poisonTouch', 'aftermath', 'stench']);
  assert.deepEqual(parent.POWER_SELF, ['atk', 'spa', 'power', 'pinchAll', 'parentalBond']);
  assert.deepEqual(parent.POWER_AMP, ['technician', 'ironFist', 'strongJaw', 'sharpness', 'toughClaws', 'megaLauncher', 'reckless', 'sniper', 'superLuck', 'tintedLens', 'sheerForce']);
  assert.deepEqual(parent.GUARD_A, ['resist', 'filter', 'multiscale', 'furCoat', 'iceScales', 'fluffy']);
  assert.deepEqual(parent.GUARD_B, ['sturdy', 'noCrit', 'magicGuard', 'shortStatus']);
});

test('default export keeps id, on flag and hook parity', () => {
  assert.deepEqual(Object.keys(feature).sort(), ['id', 'init', 'input', 'on', 'playerTick', 'snapshot']);
  assert.equal(feature.id, 'ability-link');
  assert.equal(feature.on, true);
  assert.equal(feature.init, hooks.init);
  assert.equal(feature.playerTick, hooks.playerTick);
  assert.equal(feature.input, hooks.input);
  assert.equal(feature.snapshot, hooks.snapshot);
});

test('rule results, empty snapshot, populated row key order and cycle input', () => {
  assert.deepEqual(rules.linkFor({ technician: true }, { atk: true }), { kind: 'power', label: 'Power Relay' });
  assert.deepEqual(rules.linkFor({ resist: true }, { sturdy: true }), { kind: 'guard', label: 'Guard Relay' });
  assert.deepEqual(rules.linkFor({ spiky: true }, { gooey: true }), { kind: 'spiky', label: 'Thorns Relay' });
  assert.equal(rules.linkFor({}, {}), null);
  const field = rules.linkFor({ weather: 'water' }, { rainDish: true });
  assert.equal(field.kind, 'field');
  assert.equal(field.w, 'water');
  assert.ok(field.label.endsWith(' Relay'));
  assert.deepEqual(rules.overlayFor({ kind: 'power' }, { power: 2 }), { power: 2 * 1.12 });
  assert.deepEqual(rules.overlayFor({ kind: 'guard' }, { def: 2 }), { def: 2 * 1.15 });
  assert.deepEqual(rules.overlayFor({ kind: 'spiky' }, {}), { spiky: 1 });
  assert.deepEqual(rules.overlayFor(null, {}), {});
  const target = {};
  const base = { power: 2 };
  rules.applyOverlay(target, base, { kind: 'power' });
  assert.deepEqual(target.A, { power: 2 * 1.12 });

  assert.deepEqual(hooks.snapshot(null), { v: {} });
  const emptyWorld = {};
  hooks.init(emptyWorld);
  const empty = hooks.snapshot(emptyWorld);
  assert.deepEqual(Object.keys(empty), ['v']);
  assert.deepEqual(empty, { v: {} });

  const p = { id: 'p1', hp: 1, party: [{}] };
  const world = { time: -1, fx: [], players: [p] };
  hooks.init(world);
  hooks.input(world, p, { act: 'other' });
  assert.deepEqual(world.fx, []);
  assert.deepEqual(hooks.snapshot(world), { v: {} });
  hooks.input(world, p, { act: 'cycle' });
  assert.deepEqual(world.fx, [{ k: 'txt', id: 'p1', s: 'Link partner 1' }]);
  const out = hooks.snapshot(world);
  assert.deepEqual(Object.keys(out), ['v']);
  assert.deepEqual(Object.keys(out.v), ['p1']);
  assert.deepEqual(Object.keys(out.v.p1), ['l', 'k', 't', 'c', 'i']);
  assert.deepEqual(out.v.p1, { l: '', k: null, t: 1, c: 1, i: 0 });
});
