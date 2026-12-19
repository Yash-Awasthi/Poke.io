import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as core from '../shared/rules-core.js';
import * as old from '../shared/rules.js';

const EXPECTED_EXPORTS = [
  'TYPE_TUTOR', 'TYPE_COLORS', 'calcStat', 'NATURES', 'natureMul',
  'UPGRADE_MAX', 'UPGRADE_STEP', 'calcDamage', 'typeMul', 'stageMul',
  'cooldown', 'CRIT', 'WEATHER', 'FIELD_WEATHER', 'FIELD_WEATHER_RULE',
  'moveKind', 'meleeStyle', 'KIND', 'prep',
];
const PRIVATE_EXPORTS = ['NAT_ORDER', 'SELF', 'AOE', 'PROTECT', 'HAZARD', 'STRIKE', 'BEAM'];
const OTHER_PART_EXPORTS = ['ARENA', 'arenaSoftMul', 'STALEMATE', 'BOT_TIERS'];

// Partition: core owns old rules.js lines 1-147; other ranges stay outside this part.
const CORE_RANGE = [1, 147];
const OTHER_RANGES = [[149, 208], [210, 223], [225, 245], [247, 258]];
const sourceLines = file => readFileSync(new URL(`../shared/${file}`, import.meta.url), 'utf8')
  .replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
const coreLines = sourceLines('rules-core.js');
const parentLines = sourceLines('rules.js');
assert.equal(coreLines.length, CORE_RANGE[1], 'rules-core.js has exactly 147 lines');
for (const [a, b] of OTHER_RANGES) {
  assert.ok(b < CORE_RANGE[0] || a > CORE_RANGE[1], `core range disjoint from ${a}-${b}`);
}
if (parentLines.length > CORE_RANGE[1]) {
  assert.deepEqual(coreLines, parentLines.slice(CORE_RANGE[0] - 1, CORE_RANGE[1]), 'core matches old rules.js 1-147 verbatim');
}

// Export surface: exactly the 19 contract names once each; private/other-part names stay absent.
assert.deepEqual(Object.keys(core).sort(), [...EXPECTED_EXPORTS].sort());
for (const name of [...PRIVATE_EXPORTS, ...OTHER_PART_EXPORTS]) assert.equal(name in core, false, `${name} is not exported`);

// Value parity against the untouched parent module.
for (const name of EXPECTED_EXPORTS) {
  assert.ok(name in old, `old rules.js has ${name}`);
  if (typeof core[name] === 'function') {
    assert.equal(typeof old[name], 'function', `${name} stays a function`);
    assert.equal(core[name].toString(), old[name].toString(), `${name} source unchanged`);
  } else {
    assert.deepStrictEqual(core[name], old[name], `${name} value unchanged`);
  }
}

const CHART = { fire: { grass: 2, water: 0.5, fire: 0.5 }, water: { fire: 2, grass: 0.5 } };
assert.equal(core.calcDamage(50, 80, 120, 100), 44);
assert.equal(core.calcDamage(50, 80, 120, 100, 1.5), 66);
assert.equal(core.typeMul(CHART, 'fire', ['grass', 'water']), 1);
assert.equal(core.typeMul(CHART, 'fire', ['grass', 'flying']), 2);
assert.equal(core.typeMul(CHART, 'water', ['fire', 'grass']), 1);

const KIND_CASES = [
  [{ c: 'status', tg: 'self' }, 'protect', 'shield'],
  [{ c: 'status', tg: 'all' }, 'rain-dance', 'weather'],
  [{ c: 'status', tg: 'self', hl: 50 }, 'recover', 'heal'],
  [{ c: 'status', tg: 'all' }, 'spikes', 'zone'],
  [{ c: 'status', tg: 'user' }, 'swords-dance', 'self'],
  [{ c: 'special', tg: 'all-opponents', t: 'electric' }, 'thunder', 'strike'],
  [{ c: 'physical', tg: 'all-opponents', t: 'ground' }, 'earthquake', 'quake'],
  [{ c: 'special', tg: 'all-opponents', t: 'fire' }, 'heat-wave', 'aoe'],
  [{ c: 'status', tg: 'normal' }, 'splash', 'proj'],
  [{ c: 'physical', tg: 'normal', mh: [0, 2] }, 'double-kick', 'multi'],
  [{ c: 'special', tg: 'normal' }, 'hyper-beam', 'beam'],
  [{ c: 'physical', tg: 'normal', mh: null }, 'tackle', 'melee'],
  [{ c: 'special', tg: 'normal' }, 'swift', 'proj'],
];
for (const [move, name, expected] of KIND_CASES) {
  assert.equal(core.moveKind(move, name), expected, `moveKind ${name}`);
  assert.equal(core.moveKind(move, name), old.moveKind(move, name), `moveKind parity ${name}`);
}

for (const [name, expected] of [
  ['mach-punch', 'punch'], ['blaze-kick', 'kick'], ['crunch', 'bite'], ['slash', 'claw'],
  ['horn-attack', 'horn'], ['tail-whip', 'tail'], ['tackle', 'tackle'],
]) {
  assert.equal(core.meleeStyle(name), expected, `meleeStyle ${name}`);
  assert.equal(core.meleeStyle(name), old.meleeStyle(name), `meleeStyle parity ${name}`);
}

const makeDeck = () => ({ moves: {
  tackle: { c: 'physical', tg: 'normal', mh: null },
  'hyper-beam': { c: 'special', tg: 'normal' },
  protect: { c: 'status', tg: 'self' },
} });
const deck = core.prep(makeDeck());
assert.equal(core.prep(deck), deck, 'prep is idempotent');
assert.equal(deck.prepped, true);
assert.deepStrictEqual(Object.fromEntries(Object.entries(deck.moves).map(([n, m]) => [n, [m.id, m.k, m.st]])), {
  tackle: ['tackle', 'melee', 'tackle'],
  'hyper-beam': ['hyper-beam', 'beam', 'tackle'],
  protect: ['protect', 'shield', 'tackle'],
});
assert.deepStrictEqual(deck, old.prep(makeDeck()), 'prep output parity');
