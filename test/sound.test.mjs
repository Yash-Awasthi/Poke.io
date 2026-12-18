// Sound-design theory contract: pure mix math, evolution stages, cry pitch, event routing, and
// frozen synthesis profiles, verified without a DOM or audio backend.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  CRY_PITCH,
  MAX_CRY_STAGE,
  MIX_DEFAULT,
  MIX_KEY,
  MIX_CATEGORIES,
  CUE_NAMES,
  cryPitch,
  evolutionStage,
  normalizeMix,
  masterGain,
  channelGains,
  cryVolume,
  cueForEvent,
  CUE_FAMILY,
  cueProfile,
} from '../public/js/sound.js';

const EXPECTED_CRY_PITCH = Object.freeze([0.9, 1.0, 1.12]);
const EXPECTED_MIX_CATEGORIES = Object.freeze(['music', 'sfx', 'cries']);
const EXPECTED_MIX_DEFAULT = Object.freeze({ music: 1, sfx: 1, cries: 1 });
const EXPECTED_CUE_NAMES = Object.freeze([
  'cast',
  'melee',
  'aoe',
  'roll',
  'beam',
  'boom',
  'self',
  'hit',
  'super',
  'orb',
  'item',
  'lvl',
  'evo',
  'ko',
  'boss',
  'resist',
  'throw',
  'shake',
  'caught',
  'breakout',
]);
const MASTER_DEFAULT = 0.5;
const EPSILON = 1e-12;
const ALLOWED_WAVES = new Set(['square', 'triangle', 'sawtooth', 'sine', 'pulse']);

const SPECIES_FIXTURE = {
  bulbasaur: { from: null },
  ivysaur: { from: 'bulbasaur' },
  venusaur: { from: 'ivysaur' },
};

const NON_DMG_ROUTE_ENTRIES = Object.freeze([
  ['proj', 'cast'],
  ['multi', 'cast'],
  ['zone', 'cast'],
  ['strike', 'cast'],
  ['melee', 'melee'],
  ['aoe', 'aoe'],
  ['quake', 'aoe'],
  ['boom', 'boom'],
  ['beam', 'beam'],
  ['self', 'self'],
  ['shield', 'self'],
  ['weather', 'self'],
  ['roll', 'roll'],
  ['throw', 'throw'],
  ['ball', 'shake'],
  ['free', 'breakout'],
]);
const NON_DMG_ROUTES = new Map(NON_DMG_ROUTE_ENTRIES);
const EXPLICIT_NULL_KINDS = Object.freeze(['catch', 'lvl', 'evo', 'form', 'ko', 'pick', 'challenge', 'badge', 'win', 'feed', 'txt', 'fly', 'swap', 'learn', 'raid', 'stat', 'orb', 'item']);
const UNROUTED_CUE_KINDS = Object.freeze(['cast', 'hit', 'super', 'boss', 'resist', 'shake', 'caught', 'breakout']);
const PROTOTYPE_KINDS = Object.freeze(['toString', 'constructor', '__proto__']);
const ALL_NULL_KINDS = Object.freeze([...new Set([...EXPLICIT_NULL_KINDS, ...UNROUTED_CUE_KINDS, 'nope', ...PROTOTYPE_KINDS])]);

const FINITE_EXTENDED_VALUES = Object.freeze([-10, -1, -0.25, 0, 0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.999, 1, 1.0001, 1.5, 2, 10]);
const DOMAIN_VALUES = Object.freeze([...FINITE_EXTENDED_VALUES, NaN, Infinity, -Infinity, undefined, null, true, false, '0.5', '1', '', {}, [], [0.5], { valueOf: () => 0.5 }]);

function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

function assertClose(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) < EPSILON, `${message}: expected ${expected}, got ${actual}`);
}

function canonical(value, seen = new WeakSet()) {
  if (value === null) return 'null';
  const type = typeof value;
  if (type === 'number') {
    if (Number.isNaN(value)) return 'number:NaN';
    if (Object.is(value, -0)) return 'number:-0';
    return `number:${value}`;
  }
  if (type === 'string') return `string:${JSON.stringify(value)}`;
  if (type === 'boolean') return `boolean:${value}`;
  if (type === 'undefined') return 'undefined';
  if (type === 'bigint') return `bigint:${value}`;
  if (type === 'function') return `function:${value.name}`;
  if (type === 'symbol') return `symbol:${String(value.description)}`;
  if (seen.has(value)) return 'cycle';
  seen.add(value);
  let out;
  if (Array.isArray(value)) {
    out = `[${value.map(item => canonical(item, seen)).join(',')}]`;
  } else {
    const keys = Object.keys(value).sort();
    out = `{${keys.map(key => `${JSON.stringify(key)}:${canonical(value[key], seen)}`).join(',')}}`;
  }
  seen.delete(value);
  return out;
}

function assertDeeplyFrozen(value, label) {
  const seen = new WeakSet();
  const stack = [{ value, path: label }];
  while (stack.length > 0) {
    const { value: current, path } = stack.pop();
    if (current === null || typeof current !== 'object') continue;
    if (seen.has(current)) continue;
    seen.add(current);
    assert.ok(Object.isFrozen(current), `${path} should be frozen`);
    if (Array.isArray(current)) {
      current.forEach((item, index) => stack.push({ value: item, path: `${path}[${index}]` }));
    } else {
      for (const key of Reflect.ownKeys(current)) {
        stack.push({ value: current[key], path: `${path}.${String(key)}` });
      }
    }
  }
}

function referenceCryPitch(stage) {
  if (typeof stage !== 'number' || !Number.isFinite(stage) || stage < 0) return CRY_PITCH[0];
  const index = Math.min(MAX_CRY_STAGE, Math.trunc(stage));
  return CRY_PITCH[index];
}

function referenceDmgCue(energy, crit) {
  if (energy === 0) return null;
  if (energy < 1) return 'resist';
  if (energy > 1 || crit) return 'super';
  return 'hit';
}

test('exports frozen constant tables with exact cue names and mix identity', () => {
  assert.deepEqual(CRY_PITCH, EXPECTED_CRY_PITCH);
  assert.ok(Object.isFrozen(CRY_PITCH));
  assert.equal(MAX_CRY_STAGE, 2);
  assert.deepEqual(MIX_DEFAULT, EXPECTED_MIX_DEFAULT);
  assert.ok(Object.isFrozen(MIX_DEFAULT));
  assert.equal(MIX_KEY, 'pokeio-mix');
  assert.deepEqual(MIX_CATEGORIES, EXPECTED_MIX_CATEGORIES);
  assert.ok(Object.isFrozen(MIX_CATEGORIES));
  assert.deepEqual(CUE_NAMES, EXPECTED_CUE_NAMES);
  assert.ok(Object.isFrozen(CUE_NAMES));
  assert.equal(CUE_NAMES.length, 20);
  assert.equal(new Set(CUE_NAMES).size, CUE_NAMES.length);
  for (const cue of CUE_NAMES) assert.equal(typeof cue, 'string');
  for (const cue of ['resist', 'throw', 'shake', 'caught', 'breakout']) assert.ok(CUE_NAMES.includes(cue), `CUE_NAMES includes ${cue}`);

  assert.throws(() => {
    CRY_PITCH.push(1.5);
  }, TypeError);
  assert.throws(() => {
    MIX_DEFAULT.music = 0;
  }, TypeError);
  assert.throws(() => {
    MIX_CATEGORIES.pop();
  }, TypeError);
  assert.throws(() => {
    CUE_NAMES.push('extra');
  }, TypeError);

  assert.deepEqual(CRY_PITCH, EXPECTED_CRY_PITCH);
  assert.deepEqual(MIX_DEFAULT, EXPECTED_MIX_DEFAULT);
  assert.deepEqual(MIX_CATEGORIES, EXPECTED_MIX_CATEGORIES);
  assert.deepEqual(CUE_NAMES, EXPECTED_CUE_NAMES);
});

test('cryPitch clamps stages, truncates floats, and rejects non-finite or non-number input', () => {
  const cases = [
    [0, 0.9],
    [1, 1.0],
    [2, 1.12],
    [-1, 0.9],
    [3, 1.12],
    [99, 1.12],
    [1.9, 1.0],
    [0.5, 0.9],
    [2.9, 1.12],
    [0.999, 0.9],
    [-0, 0.9],
    [-0.5, 0.9],
    [-100, 0.9],
    [NaN, 0.9],
    [Infinity, 0.9],
    [-Infinity, 0.9],
    [undefined, 0.9],
    ['1', 0.9],
    ['0', 0.9],
    ['1.5', 0.9],
    [null, 0.9],
    [true, 0.9],
    [false, 0.9],
    [{}, 0.9],
    [[1], 0.9],
    [[], 0.9],
    [new Number(1), 0.9],
    [() => 1, 0.9],
  ];
  for (const [stage, expected] of cases) {
    const label = `cryPitch(${String(stage)})`;
    const result = cryPitch(stage);
    assert.equal(result, expected, label);
    assert.ok(CRY_PITCH.includes(result), `${label} returns a CRY_PITCH member`);
  }
  assert.deepEqual(CRY_PITCH, EXPECTED_CRY_PITCH);
});

test('evolutionStage walks parent chains backwards and clamps to max', () => {
  const species = { bulbasaur: { from: null }, ivysaur: { from: 'bulbasaur' }, venusaur: { from: 'ivysaur' } };
  assert.equal(evolutionStage('bulbasaur', species), 0);
  assert.equal(evolutionStage('ivysaur', species), 1);
  assert.equal(evolutionStage('venusaur', species), 2);
  assert.equal(evolutionStage('venusaur', species, 0), 0);
  assert.equal(evolutionStage('venusaur', species, 1), 1);
  assert.equal(evolutionStage('venusaur', species, 5), 2);
  assert.equal(evolutionStage('venusaur', species, 1.9), 1);
  assert.equal(evolutionStage('ivysaur', species, 0.9), 0);
  assert.equal(evolutionStage('venusaur', species, -1), 0);
  assert.equal(evolutionStage('venusaur', species, -0.5), 0);

  const fourStage = { a: { from: null }, b: { from: 'a' }, c: { from: 'b' }, d: { from: 'c' } };
  assert.equal(evolutionStage('d', fourStage), 2);
  assert.equal(evolutionStage('d', fourStage, 2), 2);
  assert.equal(evolutionStage('d', fourStage, 2.9), 2);
  assert.equal(evolutionStage('d', fourStage, 1), 1);
  assert.equal(evolutionStage('d', fourStage, 3), 3);
  assert.equal(evolutionStage('d', fourStage, 5), 3);
  assert.equal(evolutionStage('d', fourStage, 1.9), 1);

  for (const nonFiniteMax of [NaN, Infinity, -Infinity, undefined, '1', null, true]) {
    assert.equal(evolutionStage('d', fourStage, nonFiniteMax), 2, `invalid max ${String(nonFiniteMax)} uses default 2`);
    assert.equal(evolutionStage('venusaur', species, nonFiniteMax), 2, `invalid max ${String(nonFiniteMax)} on venusaur`);
  }
});

test('evolutionStage rejects missing, broken, cyclic, and malformed chains before clamping', () => {
  const species = { bulbasaur: { from: null }, ivysaur: { from: 'bulbasaur' }, venusaur: { from: 'ivysaur' } };
  for (const badSp of [undefined, null, '', 'missing', 'pikachu', 'toString', 0, false]) {
    assert.equal(evolutionStage(badSp, species), 0, `missing sp ${String(badSp)}`);
  }
  for (const badSpecies of [null, undefined, 42, 'species', true, () => ({})]) {
    assert.equal(evolutionStage('bulbasaur', badSpecies), 0, `non-object species ${String(badSpecies)}`);
  }
  assert.equal(evolutionStage('bulbasaur', []), 0);
  assert.equal(evolutionStage('bulbasaur', {}), 0);
  assert.equal(evolutionStage('bulbasaur'), 0);

  const roots = {
    nullFrom: { from: null },
    undefinedFrom: { from: undefined },
    emptyFrom: { from: '' },
    missingFrom: {},
  };
  for (const name of Object.keys(roots)) assert.equal(evolutionStage(name, roots), 0, `root ${name}`);

  const broken = {
    root: { from: null },
    brokenParent: { from: 'missing' },
    oneStepToBroken: { from: 'brokenParent' },
    twoStepsToBroken: { from: 'oneStepToBroken' },
  };
  assert.equal(evolutionStage('brokenParent', broken), 0);
  assert.equal(evolutionStage('oneStepToBroken', broken), 0);
  assert.equal(evolutionStage('twoStepsToBroken', broken), 0);
  assert.equal(evolutionStage('oneStepToBroken', broken, 1), 0);
  assert.equal(evolutionStage('twoStepsToBroken', broken, 1), 0);
  assert.equal(evolutionStage('twoStepsToBroken', broken, 2), 0);

  const selfCycle = { a: { from: 'a' }, childOfA: { from: 'a' } };
  assert.equal(evolutionStage('a', selfCycle), 0);
  assert.equal(evolutionStage('childOfA', selfCycle), 0);
  assert.equal(evolutionStage('childOfA', selfCycle, 1), 0);

  const multiCycle = { a: { from: 'b' }, b: { from: 'a' }, c: { from: 'b' }, lead: { from: 'c' } };
  for (const name of ['a', 'b', 'c', 'lead']) {
    assert.equal(evolutionStage(name, multiCycle), 0, `cycle member ${name}`);
  }
  assert.equal(evolutionStage('c', multiCycle, 1), 0);
  assert.equal(evolutionStage('lead', multiCycle, 1), 0);
  assert.equal(evolutionStage('lead', multiCycle, 2), 0);
  assert.equal(evolutionStage('lead', multiCycle, 5), 0);

  const longCycle = { a: { from: 'b' }, b: { from: 'c' }, c: { from: 'a' }, lead: { from: 'a' } };
  assert.equal(evolutionStage('lead', longCycle, 2), 0);

  const badFrom = {
    numFrom: { from: 42 },
    objFrom: { from: { id: 'root' } },
    arrFrom: { from: ['root'] },
    boolFrom: { from: true },
    zeroFrom: { from: 0 },
    falseFrom: { from: false },
    protoFrom: { from: 'toString' },
    childOfNum: { from: 'numFrom' },
    childOfObj: { from: 'objFrom' },
    childOfZero: { from: 'zeroFrom' },
  };
  for (const name of Object.keys(badFrom)) {
    assert.equal(evolutionStage(name, badFrom), 0, `non-string truthy from ${name}`);
  }
  assert.equal(evolutionStage('childOfNum', badFrom, 1), 0);

  const badEntries = { parentNull: { from: 'p' }, p: null, parentPrimitive: { from: 'q' }, q: 'x', childOfNull: { from: 'parentNull' } };
  for (const name of Object.keys(badEntries)) {
    assert.equal(evolutionStage(name, badEntries), 0, `bad parent entry ${name}`);
  }

  const frozenSpecies = Object.freeze({ a: Object.freeze({ from: null }), b: Object.freeze({ from: 'a' }) });
  assert.equal(evolutionStage('b', frozenSpecies), 1);

  const mutableSpecies = { a: { from: null }, b: { from: 'a' }, c: { from: 'b' } };
  const snapshot = structuredClone(mutableSpecies);
  assert.equal(evolutionStage('c', mutableSpecies, 5), 2);
  assert.deepEqual(mutableSpecies, snapshot);
});

test('normalizeMix fills missing keys, clamps finite values, and returns fresh three-key objects', () => {
  assert.deepEqual(normalizeMix(), EXPECTED_MIX_DEFAULT);
  assert.deepEqual(normalizeMix(undefined), EXPECTED_MIX_DEFAULT);
  assert.deepEqual(normalizeMix({}), EXPECTED_MIX_DEFAULT);
  assert.deepEqual(normalizeMix({ music: 0.5 }), { music: 0.5, sfx: 1, cries: 1 });
  assert.deepEqual(normalizeMix({ sfx: 0.25 }), { music: 1, sfx: 0.25, cries: 1 });
  assert.deepEqual(normalizeMix({ cries: 0 }), { music: 1, sfx: 1, cries: 0 });
  assert.deepEqual(normalizeMix({ music: 2, sfx: -1, cries: NaN }), { music: 1, sfx: 0, cries: 1 });
  assert.deepEqual(normalizeMix({ music: -1, sfx: 2, cries: 0.999 }), { music: 0, sfx: 1, cries: 0.999 });
  assert.deepEqual(normalizeMix({ music: 0, sfx: 1, cries: 0.5 }), { music: 0, sfx: 1, cries: 0.5 });
  assert.deepEqual(normalizeMix({ music: 0.2, sfx: 0.3, cries: 0.4 }), { music: 0.2, sfx: 0.3, cries: 0.4 });
  assert.deepEqual(normalizeMix({ music: 0.2, sfx: 0.3, cries: 0.4 }, { music: 0.9, sfx: 0.8, cries: 0.7 }), { music: 0.2, sfx: 0.3, cries: 0.4 });
  assert.equal(Object.is(normalizeMix({ music: -0 }).music, 0), true, 'negative zero normalizes to positive zero');
  const inherited = Object.create({ music: 0.25 });
  inherited.sfx = 0.5;
  assert.deepEqual(normalizeMix(inherited), { music: 1, sfx: 0.5, cries: 1 }, 'only own mix properties are read');

  const withExtras = normalizeMix({ music: 0.4, master: 0.2, extra: true });
  assert.deepEqual(withExtras, { music: 0.4, sfx: 1, cries: 1 });
  assert.deepEqual(Object.keys(withExtras).sort(), ['cries', 'music', 'sfx']);
  assert.equal(Object.getPrototypeOf(withExtras), Object.prototype);

  for (const input of [undefined, {}, { music: 0.5 }, { music: 2, sfx: -1, cries: NaN }]) {
    const output = normalizeMix(input);
    assert.deepEqual(Object.keys(output).sort(), ['cries', 'music', 'sfx']);
    assert.equal(Object.getPrototypeOf(output), Object.prototype);
    assert.notStrictEqual(output, MIX_DEFAULT);
  }

  const fromDefault = normalizeMix(MIX_DEFAULT);
  assert.deepEqual(fromDefault, EXPECTED_MIX_DEFAULT);
  assert.notStrictEqual(fromDefault, MIX_DEFAULT);

  const first = normalizeMix({ music: 0.5 });
  const second = normalizeMix({ music: 0.5 });
  assert.deepEqual(first, second);
  assert.notStrictEqual(first, second);
  first.music = 0;
  assert.equal(second.music, 0.5);
  assert.equal(MIX_DEFAULT.music, 1);

  const once = normalizeMix({ music: 0.2, sfx: 2, cries: NaN });
  assert.deepEqual(normalizeMix(once), once);

  const input = { music: 0.2, sfx: 2, cries: NaN, extra: 'keep' };
  const snapshot = structuredClone(input);
  normalizeMix(input);
  assert.deepEqual(input, snapshot);
  assert.deepEqual(normalizeMix(Object.freeze({ music: 0.2, sfx: 0.3, cries: 0.4 })), { music: 0.2, sfx: 0.3, cries: 0.4 });
});

test('normalizeMix rejects invalid value types and normalizes custom fallbacks against defaults', () => {
  const invalidValues = ['0.5', '1', '', true, false, null, undefined, NaN, Infinity, -Infinity, {}, [], [0.5], { valueOf: () => 0.5 }, new Number(0.5)];
  for (const bad of invalidValues) {
    assert.deepEqual(normalizeMix({ music: bad, sfx: bad, cries: bad }), EXPECTED_MIX_DEFAULT, `all invalid ${String(bad)}`);
    assert.deepEqual(normalizeMix({ music: 0.25, sfx: bad, cries: 0.75 }), { music: 0.25, sfx: 1, cries: 0.75 }, `invalid sfx ${String(bad)}`);
  }
  assert.deepEqual(normalizeMix({ music: '0.5' }), { music: 1, sfx: 1, cries: 1 });

  assert.deepEqual(normalizeMix({ music: 0.2 }, { music: 0.9, sfx: 0.8, cries: 0.7 }), { music: 0.2, sfx: 0.8, cries: 0.7 });
  assert.deepEqual(normalizeMix({}, { music: 0.5 }), { music: 0.5, sfx: 1, cries: 1 });
  assert.deepEqual(normalizeMix({}, { music: 2, sfx: -1, cries: 0.4 }), { music: 1, sfx: 0, cries: 0.4 });
  assert.deepEqual(normalizeMix({ music: NaN, sfx: '0.5', cries: null }, { music: 0.3, sfx: 0.6, cries: 0.9 }), { music: 0.3, sfx: 0.6, cries: 0.9 });
  assert.deepEqual(normalizeMix({ music: 0.2, sfx: 0.4, cries: 0.6 }, { music: NaN, sfx: 5, cries: -5 }), { music: 0.2, sfx: 0.4, cries: 0.6 });
  assert.deepEqual(normalizeMix({ music: 0.2 }, undefined), { music: 0.2, sfx: 1, cries: 1 });
  assert.deepEqual(normalizeMix({}, null), { music: 1, sfx: 1, cries: 1 });
  assert.deepEqual(normalizeMix({}, '0.5'), { music: 1, sfx: 1, cries: 1 });
  assert.deepEqual(normalizeMix({ music: 0.2 }, { music: '0.9', sfx: 0.8, cries: Infinity }), { music: 0.2, sfx: 0.8, cries: 1 });
  assert.deepEqual(normalizeMix({}, { music: undefined, sfx: null, cries: '0.4' }), { music: 1, sfx: 1, cries: 1 });

  const validFallback = { music: 0.2, sfx: 0.3, cries: 0.4 };
  const fromFallback = normalizeMix(undefined, validFallback);
  assert.deepEqual(fromFallback, validFallback);
  assert.notStrictEqual(fromFallback, validFallback);
  assert.notStrictEqual(fromFallback, MIX_DEFAULT);
  fromFallback.music = 0;
  assert.equal(validFallback.music, 0.2);

  const input = { music: 0.2, sfx: '0.3', cries: NaN, extra: 1 };
  const fallback = { music: 0.9, sfx: 2, cries: -1, extra: 'keep' };
  const inputSnapshot = structuredClone(input);
  const fallbackSnapshot = structuredClone(fallback);
  const output = normalizeMix(input, fallback);
  assert.deepEqual(output, { music: 0.2, sfx: 1, cries: 0 });
  assert.deepEqual(Object.keys(output).sort(), ['cries', 'music', 'sfx']);
  assert.notStrictEqual(output, fallback);
  assert.deepEqual(input, inputSnapshot);
  assert.deepEqual(fallback, fallbackSnapshot);

  const once = normalizeMix({ music: 0.2 }, { music: 0.9, sfx: 0.8, cries: 0.7 });
  assert.deepEqual(normalizeMix(once, { music: 0.4, sfx: 0.4, cries: 0.4 }), once);
  assert.deepEqual(normalizeMix(Object.freeze({ music: 0.2 }), Object.freeze({ music: 0.9, sfx: 0.8, cries: 0.7 })), { music: 0.2, sfx: 0.8, cries: 0.7 });
});

test('normalizeMix treats non-object input as no valid keys and still applies fallback', () => {
  for (const input of [undefined, null, 0, 1, NaN, true, false, '', '0.5', 'music', () => ({ music: 0.5 })]) {
    assert.deepEqual(normalizeMix(input), EXPECTED_MIX_DEFAULT, `non-object ${String(input)}`);
  }
  assert.deepEqual(normalizeMix(null, { music: 0.2 }), { music: 0.2, sfx: 1, cries: 1 });
  assert.deepEqual(normalizeMix('bad', { music: 0.2, sfx: 0.4, cries: 0.6 }), { music: 0.2, sfx: 0.4, cries: 0.6 });
  assert.deepEqual(normalizeMix(1, { music: 2, sfx: -1 }), { music: 1, sfx: 0, cries: 1 });
  assert.deepEqual(normalizeMix(undefined, { music: 0.5 }), { music: 0.5, sfx: 1, cries: 1 });
  assert.deepEqual(normalizeMix([0.5, 0.25, 0.75]), EXPECTED_MIX_DEFAULT);
  assert.deepEqual(normalizeMix([0.5, 0.25, 0.75], { cries: 0.3 }), { music: 1, sfx: 1, cries: 0.3 });
  assert.deepEqual(normalizeMix({ music: 0.2 }, 123), { music: 0.2, sfx: 1, cries: 1 });
});

test('masterGain gates on truthiness, clamps finite volume, and defaults invalid volume to 0.5', () => {
  assert.equal(masterGain(true, 0.4), 0.4);
  assert.equal(masterGain(false, 0.4), 0);
  assert.equal(masterGain(true, 2), 1);
  assert.equal(masterGain(true, -1), 0);
  assert.equal(masterGain(true, 0), 0);
  assert.equal(masterGain(true, 1), 1);
  assert.equal(masterGain(true, 0.999), 0.999);
  assert.equal(masterGain(true, -0.001), 0);
  assert.equal(masterGain(true, 1.001), 1);
  assert.equal(masterGain(true, NaN), MASTER_DEFAULT);
  assert.equal(masterGain(true, Infinity), MASTER_DEFAULT);
  assert.equal(masterGain(true, -Infinity), MASTER_DEFAULT);
  assert.equal(masterGain(true, undefined), MASTER_DEFAULT);
  assert.equal(masterGain(true), MASTER_DEFAULT);
  assert.equal(masterGain(true, '0.4'), MASTER_DEFAULT);
  assert.equal(masterGain(true, null), MASTER_DEFAULT);
  assert.equal(masterGain(true, false), MASTER_DEFAULT);
  assert.equal(masterGain(true, true), MASTER_DEFAULT);
  assert.equal(masterGain(true, {}), MASTER_DEFAULT);
  assert.equal(masterGain(true, [0.4]), MASTER_DEFAULT);
  assert.equal(masterGain(true, new Number(0.4)), MASTER_DEFAULT);
  assert.equal(masterGain(true, { valueOf: () => 0.4 }), MASTER_DEFAULT);
  assert.equal(masterGain(false, NaN), 0);

  for (const falsy of [false, 0, -0, '', null, undefined, NaN]) {
    assert.equal(masterGain(falsy, 0.4), 0, `falsy gate ${String(falsy)}`);
    assert.equal(masterGain(falsy, NaN), 0, `falsy gate with NaN ${String(falsy)}`);
    assert.equal(masterGain(falsy, 2), 0, `falsy gate with 2 ${String(falsy)}`);
    assert.equal(masterGain(falsy, '0.4'), 0, `falsy gate with string ${String(falsy)}`);
  }
  for (const truthy of [true, 1, -1, 'on', {}, []]) {
    assert.equal(masterGain(truthy, 0.4), 0.4, `truthy gate ${String(truthy)}`);
  }
});

test('channelGains returns fresh normalized category gains without master scaling', () => {
  assert.deepEqual(channelGains(), { music: 0.22, sfx: 0.5, cries: 0.7 });
  assert.deepEqual(channelGains(undefined), { music: 0.22, sfx: 0.5, cries: 0.7 });
  assert.deepEqual(channelGains(null), { music: 0.22, sfx: 0.5, cries: 0.7 });
  assert.deepEqual(channelGains({}), { music: 0.22, sfx: 0.5, cries: 0.7 });
  assert.deepEqual(channelGains({ music: 0, sfx: 0, cries: 0 }), { music: 0, sfx: 0, cries: 0 });

  const partial = channelGains({ music: 0.5 });
  assert.deepEqual(partial, { music: 0.22 * 0.5, sfx: 0.5, cries: 0.7 });
  assert.equal(partial.music, 0.11);

  const mixed = channelGains({ music: 0.25, sfx: 0.5, cries: 0.4 });
  assert.deepEqual(mixed, { music: 0.22 * 0.25, sfx: 0.5 * 0.5, cries: 0.7 * 0.4 });
  assert.equal(mixed.music, 0.22 * 0.25);
  assert.equal(mixed.sfx, 0.5 * 0.5);
  assert.equal(mixed.cries, 0.7 * 0.4);

  assert.deepEqual(channelGains({ music: 2, sfx: -1, cries: NaN }), { music: 0.22, sfx: 0, cries: 0.7 });
  assert.deepEqual(channelGains({ music: '0.5', sfx: true, cries: {} }), { music: 0.22, sfx: 0.5, cries: 0.7 });

  const extras = channelGains({ music: 0.5, sfx: 0.5, cries: 0.5, master: 0.1, extra: true });
  assert.deepEqual(extras, { music: 0.22 * 0.5, sfx: 0.5 * 0.5, cries: 0.7 * 0.5 });
  assert.deepEqual(Object.keys(extras).sort(), ['cries', 'music', 'sfx']);
  assert.equal(Object.getPrototypeOf(extras), Object.prototype);
  assert.equal('master' in extras, false);

  const raw = { music: 2, sfx: -1, cries: NaN, extra: 'x' };
  const snapshot = structuredClone(raw);
  channelGains(raw);
  assert.deepEqual(raw, snapshot);

  const first = channelGains({ music: 0.5, sfx: 0.25, cries: 0.75 });
  const second = channelGains({ music: 0.5, sfx: 0.25, cries: 0.75 });
  assert.deepEqual(first, second);
  assert.notStrictEqual(first, second);
  first.music = 99;
  assert.equal(second.music, 0.22 * 0.5);
});

test('cryVolume scales only the cries category by 0.7 and the clamped master', () => {
  assert.equal(cryVolume(undefined, 0.5), 0.35);
  assert.equal(cryVolume(MIX_DEFAULT, 0.5), 0.35);
  assert.equal(cryVolume(null, undefined), 0.35);
  assert.equal(cryVolume({ cries: 0.5 }, 0.5), 0.175);
  assert.equal(cryVolume({ cries: 1 }, 0), 0);
  assert.equal(cryVolume({ cries: 0 }, 0.5), 0);
  assert.equal(cryVolume({ cries: 1 }, 9), 0.7);
  assert.equal(cryVolume({ cries: 1 }, -1), 0);
  assert.equal(cryVolume(1, 0.5), 0.35);
  assert.equal(cryVolume({ cries: 1 }, 1), 0.7);
  assert.equal(cryVolume({ cries: 1 }, 2), 0.7);
  assert.equal(cryVolume({ cries: 1 }, -0.5), 0);
  assert.equal(cryVolume({ cries: 0.5 }, 1), 0.35);
  assert.equal(cryVolume({ cries: 1 }, 0.25), 0.175);

  assert.equal(cryVolume({ music: 0, sfx: 0, cries: 1 }, 0.5), 0.35);
  assert.equal(cryVolume({ music: 0, sfx: 0, cries: 0.5 }, 0.5), 0.175);
  assert.equal(cryVolume({ music: 0 }, 0.5), 0.35);
  assert.equal(cryVolume({ sfx: 0.1 }, 0.5), 0.35);
  assert.equal(cryVolume({ music: 1, sfx: 1, cries: 0.5 }, 0.5), 0.175);

  assert.equal(cryVolume({ cries: 2 }, 0.5), 0.35);
  assert.equal(cryVolume({ cries: -1 }, 0.5), 0);
  for (const badMix of [
    undefined,
    null,
    1,
    'x',
    {},
    [],
    [1],
    { cries: NaN },
    { cries: Infinity },
    { cries: '0.25' },
    { cries: '0' },
    { cries: null },
    { cries: true },
    { cries: {} },
    { cries: [0.5] },
  ]) {
    assert.equal(cryVolume(badMix, 0.5), 0.35, `normalized invalid mix ${String(badMix)}`);
  }

  assert.equal(cryVolume({ cries: 1 }), 0.35);
  for (const badMaster of [undefined, NaN, Infinity, -Infinity, '0.9', '0', null, true, false, {}, [], [0.5]]) {
    assert.equal(cryVolume({ cries: 1 }, badMaster), 0.35, `default master ${String(badMaster)}`);
  }

  for (const cries of [0, 0.1, 0.25, 0.5, 0.75, 1]) {
    for (const master of [0, 0.1, 0.25, 0.5, 0.75, 1]) {
      const volume = cryVolume({ cries }, master);
      assert.ok(Number.isFinite(volume));
      assert.ok(volume >= 0 && volume <= 0.7);
    }
  }
});

test('cueForEvent maps every non-damage event kind to its cue', () => {
  for (const [kind, cue] of NON_DMG_ROUTE_ENTRIES) {
    const result = cueForEvent(Object.freeze({ k: kind }));
    assert.equal(result, cue, `kind ${kind}`);
    assert.ok(CUE_NAMES.includes(result), `cue ${result} is a CUE_NAMES member`);
  }
  for (const [kind, cue] of NON_DMG_ROUTE_ENTRIES) {
    assert.equal(cueForEvent(Object.freeze({ k: kind, e: 0, c: 1 })), cue, `non-dmg kind ${kind} ignores damage fields`);
  }
});

test('cueForEvent applies the damage rule in exact order', () => {
  const cases = [
    [{ k: 'dmg', e: 0 }, null],
    [{ k: 'dmg', e: 0, c: 1 }, null],
    [{ k: 'dmg', e: 0, cb: 9 }, null],
    [{ k: 'dmg', e: -0, c: 1 }, null],
    [{ k: 'dmg', e: 0.5 }, 'resist'],
    [{ k: 'dmg', e: 0.5, c: 1 }, 'resist'],
    [{ k: 'dmg', e: 0.999 }, 'resist'],
    [{ k: 'dmg', e: -1 }, 'resist'],
    [{ k: 'dmg', e: -1, c: 1 }, 'resist'],
    [{ k: 'dmg', e: 1 }, 'hit'],
    [{ k: 'dmg', e: 1, c: 1 }, 'super'],
    [{ k: 'dmg', e: 1, c: true }, 'super'],
    [{ k: 'dmg', e: 1, c: 0 }, 'hit'],
    [{ k: 'dmg', e: 1, cb: 3 }, 'hit'],
    [{ k: 'dmg', e: 1.5 }, 'super'],
    [{ k: 'dmg', e: 2 }, 'super'],
    [{ k: 'dmg', e: 1.0001 }, 'super'],
    [{ k: 'dmg' }, 'hit'],
    [{ k: 'dmg', c: 1 }, 'super'],
    [{ k: 'dmg', e: NaN }, 'hit'],
    [{ k: 'dmg', e: NaN, c: 1 }, 'super'],
  ];
  for (const [event, expected] of cases) {
    const result = cueForEvent(Object.freeze(event));
    const label = `k=dmg e=${String(event.e)} c=${String(event.c)} cb=${String(event.cb)}`;
    assert.equal(result, expected, label);
    if (expected !== null) assert.ok(CUE_NAMES.includes(result), `cue ${result} is a CUE_NAMES member`);
  }
});

test('cueForEvent returns null for unrouted, unknown, prototype, non-string, and non-object inputs', () => {
  for (const kind of ALL_NULL_KINDS) {
    assert.equal(cueForEvent(Object.freeze({ k: kind })), null, `kind ${kind}`);
    assert.equal(cueForEvent(Object.freeze({ k: kind, e: 0.5, c: 1 })), null, `kind with damage fields ${kind}`);
  }
  for (const kind of [null, undefined, 0, 1, true, false, {}, ['melee'], { toString: () => 'melee' }]) {
    assert.equal(cueForEvent(Object.freeze({ k: kind })), null, `non-string kind ${String(kind)}`);
  }
  for (const input of [null, undefined, 0, 1, true, false, '', 'melee', 'dmg', NaN, [], () => ({})]) {
    assert.equal(cueForEvent(input), null, `non-object event ${String(input)}`);
  }
  assert.equal(cueForEvent({}), null);

  const event = { k: 'dmg', e: 0.5, c: 1, extra: { nested: true } };
  const snapshot = structuredClone(event);
  assert.equal(cueForEvent(event), 'resist');
  assert.deepEqual(event, snapshot);
});

test('CUE_FAMILY covers every cue with deeply frozen, well-formed profiles and safe lookup', () => {
  assert.ok(Object.isFrozen(CUE_FAMILY));
  assert.deepEqual(Object.keys(CUE_FAMILY).sort(), [...CUE_NAMES].sort());
  assert.equal(Object.keys(CUE_FAMILY).length, CUE_NAMES.length);

  const seen = new Set();
  for (const name of CUE_NAMES) {
    assert.ok(Object.hasOwn(CUE_FAMILY, name), `CUE_FAMILY has own key ${name}`);
    const profile = CUE_FAMILY[name];
    assert.equal(profile.kind, name, `profile kind for ${name}`);
    assert.equal(typeof profile.family, 'string', `family type for ${name}`);
    assert.ok(profile.family.length > 0, `family non-empty for ${name}`);
    assert.ok(Array.isArray(profile.notes), `notes array for ${name}`);
    assert.ok(profile.notes.length > 0, `notes non-empty for ${name}`);
    assert.ok(Array.isArray(profile.durations), `durations array for ${name}`);
    assert.ok(profile.durations.length > 0, `durations non-empty for ${name}`);
    assert.equal(profile.durations.length, profile.notes.length, `durations match notes for ${name}`);

    assert.ok(Object.isFrozen(profile), `profile frozen for ${name}`);
    assert.ok(Object.isFrozen(profile.notes), `notes frozen for ${name}`);
    assert.ok(Object.isFrozen(profile.durations), `durations frozen for ${name}`);
    for (const [index, note] of profile.notes.entries()) {
      assert.equal(typeof note, 'object', `note descriptor object for ${name}[${index}]`);
      assert.notEqual(note, null, `note descriptor non-null for ${name}[${index}]`);
      assert.ok(Object.isFrozen(note), `note descriptor frozen for ${name}[${index}]`);
      assert.ok(Number.isFinite(note.at) && note.at >= 0, `note at finite and non-negative for ${name}[${index}]`);
      assert.ok(Number.isFinite(note.hz) && note.hz > 0, `note hz positive for ${name}[${index}]`);
      assert.ok(Number.isFinite(note.dur) && note.dur > 0, `note dur positive for ${name}[${index}]`);
      assert.ok(ALLOWED_WAVES.has(note.wave), `note wave allowed for ${name}[${index}]`);
      if (note.to !== undefined) assert.ok(Number.isFinite(note.to) && note.to > 0, `note glide target positive for ${name}[${index}]`);
      assert.equal(profile.durations[index], note.dur, `duration mirrors note for ${name}[${index}]`);
    }
    for (const duration of profile.durations) {
      assert.equal(typeof duration, 'number', `duration number for ${name}`);
      assert.ok(Number.isFinite(duration), `duration finite for ${name}`);
      assert.ok(duration > 0, `duration positive for ${name}`);
    }
    assert.equal(typeof profile.noise, 'boolean', `noise boolean for ${name}`);
    assert.ok(Number.isInteger(profile.minCount), `minCount integer for ${name}`);
    assert.ok(profile.minCount > 0, `minCount positive for ${name}`);
    assert.equal(profile.minCount, profile.notes.length, `minCount matches notes for ${name}`);

    assertDeeplyFrozen(profile, `CUE_FAMILY.${name}`);
    assert.strictEqual(cueProfile(name), profile, `cueProfile returns profile for ${name}`);
    assert.equal(cueProfile(name).kind, name);
    assert.notStrictEqual(profile, CUE_FAMILY);
    seen.add(name);
  }
  assert.equal(seen.size, CUE_NAMES.length);

  assert.throws(() => {
    CUE_FAMILY.cast = null;
  }, TypeError);
  assert.throws(() => {
    CUE_FAMILY.extra = {};
  }, TypeError);
  const first = cueProfile('hit');
  assert.throws(() => {
    first.noise = !first.noise;
  }, TypeError);
  assert.throws(() => {
    first.notes.push({});
  }, TypeError);
  assert.throws(() => {
    first.durations.pop();
  }, TypeError);
  assert.equal(first.kind, 'hit');
});

test('all cue profiles are pairwise distinct and sanitize lookup misses safely', () => {
  const signatures = new Map();
  for (const name of CUE_NAMES) {
    const profile = cueProfile(name);
    const signature = canonical({ notes: profile.notes, durations: profile.durations, noise: profile.noise, minCount: profile.minCount });
    assert.equal(signatures.has(signature), false, `${name} duplicates sound signature of ${signatures.get(signature)}`);
    signatures.set(signature, name);
  }
  assert.equal(signatures.size, CUE_NAMES.length);

  const keyCues = ['hit', 'resist', 'super', 'caught', 'lvl'];
  const keySignatures = new Map();
  for (const name of keyCues) {
    const profile = cueProfile(name);
    const signature = canonical({ notes: profile.notes, durations: profile.durations, noise: profile.noise });
    assert.equal(keySignatures.has(signature), false, `${name} shares notes/durations/noise with ${keySignatures.get(signature)}`);
    keySignatures.set(signature, name);
  }
  assert.equal(keySignatures.size, keyCues.length);

  for (const miss of [undefined, null, 0, 1, true, false, '', 'nope', 'toString', 'constructor', '__proto__', 'hasOwnProperty', 'valueOf', {}, ['cast']]) {
    assert.equal(cueProfile(miss), null, `cueProfile miss ${String(miss)}`);
  }
});

test('public/js/sound.js is a pure DOM-free ESM module with no forbidden tokens', () => {
  const source = readFileSync(new URL('../public/js/sound.js', import.meta.url), 'utf8');
  assert.ok(source.length > 0, 'sound.js source is non-empty');
  assert.doesNotMatch(source, /(?:^|[\n;])\s*import\b/m, 'no static import declarations');
  assert.doesNotMatch(source, /\bimport\s*\(/, 'no dynamic import');
  assert.doesNotMatch(source, /\brequire\s*\(/, 'no CommonJS require');
  assert.doesNotMatch(source, /audio\.js/i, 'no audio.js reference');
  assert.doesNotMatch(source, /\b(?:window|document|localStorage|AudioContext|navigator|globalThis|setTimeout|setInterval|fetch)\b/, 'no browser, DOM, or global timer identifiers');
  assert.doesNotMatch(source, /\bMath\s*\.\s*random\b/, 'no Math.random');
  assert.doesNotMatch(source, /\bDate\s*\.\s*now\b/, 'no Date.now');
  assert.doesNotMatch(source, /\bperformance\s*\.\s*now\b/, 'no performance.now');
});

test('module functions are deterministic and return fresh objects where specified', () => {
  const mix = Object.freeze({ music: 0.2, sfx: 0.3, cries: 0.4 });
  const event = Object.freeze({ k: 'dmg', e: 0.5, c: 1 });
  const species = Object.freeze(SPECIES_FIXTURE);
  const expectedMix = { music: 0.2, sfx: 0.3, cries: 0.4 };
  const expectedChannels = { music: 0.22 * 0.2, sfx: 0.5 * 0.3, cries: 0.7 * 0.4 };

  for (let i = 0; i < 50; i++) {
    const normalized = normalizeMix(mix);
    assert.deepEqual(normalized, expectedMix);
    assert.notStrictEqual(normalized, mix);
    assert.notStrictEqual(normalized, MIX_DEFAULT);
    const channels = channelGains(mix);
    assert.deepEqual(channels, expectedChannels);
    assert.notStrictEqual(channels, normalized);
    assertClose(cryVolume(mix, MASTER_DEFAULT), 0.7 * 0.4 * 0.5, 'cryVolume deterministic');
    assert.equal(cryPitch(1.9), 1.0);
    assert.equal(evolutionStage('venusaur', species), 2);
    assert.equal(masterGain(true, 0.4), 0.4);
    assert.equal(cueForEvent(event), 'resist');
    assert.strictEqual(cueProfile('cast'), CUE_FAMILY.cast);
  }
  const a = normalizeMix(mix);
  const b = normalizeMix(mix);
  assert.deepEqual(a, b);
  assert.notStrictEqual(a, b);
  const ca = channelGains(mix);
  const cb = channelGains(mix);
  assert.deepEqual(ca, cb);
  assert.notStrictEqual(ca, cb);
});

test('mix, master, and cry-volume domain tables satisfy bounds, clamping, monotonicity, and idempotence', () => {
  for (const value of DOMAIN_VALUES) {
    const finite = typeof value === 'number' && Number.isFinite(value);
    const label = String(value);
    const expectedMixValue = finite ? clamp01(value) : 1;
    const normalized = normalizeMix(Object.freeze({ music: value, sfx: value, cries: value }));
    assert.deepEqual(Object.keys(normalized).sort(), ['cries', 'music', 'sfx']);
    for (const key of MIX_CATEGORIES) {
      assert.equal(normalized[key], expectedMixValue, `${key} for ${label}`);
      assert.ok(Number.isFinite(normalized[key]) && normalized[key] >= 0 && normalized[key] <= 1, `${key} bounds for ${label}`);
    }
    assert.deepEqual(normalizeMix(normalized), normalized, `normalizeMix idempotent for ${label}`);
    assert.deepEqual(normalizeMix(normalized, { music: 0.123, sfx: 0.456, cries: 0.789 }), normalized, `complete mix overrides fallback for ${label}`);
    assert.notStrictEqual(normalizeMix(normalized), normalized, `normalizeMix fresh for ${label}`);

    const fallback = Object.freeze({ music: 0.4, sfx: 0.6, cries: 0.8 });
    const partial = normalizeMix(Object.freeze({ music: value }), fallback);
    assert.equal(partial.music, finite ? clamp01(value) : 0.4, `partial music for ${label}`);
    assert.equal(partial.sfx, 0.6, `partial sfx fallback for ${label}`);
    assert.equal(partial.cries, 0.8, `partial cries fallback for ${label}`);

    const expectedMaster = finite ? clamp01(value) : MASTER_DEFAULT;
    for (const gate of [true, 1, 'on', {}, []]) {
      const gain = masterGain(gate, value);
      assert.equal(gain, expectedMaster, `masterGain for ${label}`);
      assert.ok(Number.isFinite(gain) && gain >= 0 && gain <= 1, `masterGain bounds for ${label}`);
      assert.equal(masterGain(true, gain), gain, `masterGain idempotent for ${label}`);
    }
    for (const gate of [false, 0, -0, '', null, undefined, NaN]) {
      assert.equal(masterGain(gate, value), 0, `falsy master gate for ${label}`);
    }
  }

  for (const criesValue of DOMAIN_VALUES) {
    const finiteCries = typeof criesValue === 'number' && Number.isFinite(criesValue);
    const normalizedCries = finiteCries ? clamp01(criesValue) : 1;
    for (const masterValue of DOMAIN_VALUES) {
      const finiteMaster = typeof masterValue === 'number' && Number.isFinite(masterValue);
      const normalizedMaster = finiteMaster ? clamp01(masterValue) : MASTER_DEFAULT;
      const expected = clamp01(0.7 * normalizedCries * normalizedMaster);
      const actual = cryVolume(Object.freeze({ music: 0, sfx: 0, cries: criesValue }), masterValue);
      assert.ok(Number.isFinite(actual), `cryVolume finite for ${String(criesValue)} and ${String(masterValue)}`);
      assert.ok(actual >= 0 && actual <= 1, `cryVolume bounds for ${String(criesValue)} and ${String(masterValue)}`);
      assertClose(actual, expected, `cryVolume(${String(criesValue)}, ${String(masterValue)})`);
    }
  }

  for (let i = 1; i < FINITE_EXTENDED_VALUES.length; i++) {
    const previous = FINITE_EXTENDED_VALUES[i - 1];
    const next = FINITE_EXTENDED_VALUES[i];
    assert.ok(normalizeMix({ music: previous }).music <= normalizeMix({ music: next }).music, `normalizeMix monotonic ${previous}->${next}`);
    assert.ok(masterGain(true, previous) <= masterGain(true, next), `masterGain monotonic ${previous}->${next}`);
    assert.ok(cryVolume({ cries: previous }, 0.5) <= cryVolume({ cries: next }, 0.5), `cryVolume cries monotonic ${previous}->${next}`);
    assert.ok(cryVolume({ cries: 1 }, previous) <= cryVolume({ cries: 1 }, next), `cryVolume master monotonic ${previous}->${next}`);
  }
});

test('cryPitch and cueForEvent satisfy total-domain table properties', () => {
  const stages = [-100, -3, -1, -0.5, 0, 0.1, 0.5, 0.999, 1, 1.5, 1.999, 2, 2.5, 3, 99, NaN, Infinity, -Infinity, undefined, null, '0', '1', '2', true, false, {}, [], [1], new Number(1), () => 1];
  for (const stage of stages) {
    const pitch = cryPitch(stage);
    assert.ok(CRY_PITCH.includes(pitch), `pitch member for ${String(stage)}`);
    assert.equal(pitch, referenceCryPitch(stage), `pitch for ${String(stage)}`);
  }

  const expectedKinds = new Map([...NON_DMG_ROUTES.entries(), ...ALL_NULL_KINDS.map(kind => [kind, null])]);
  for (const [kind, expected] of expectedKinds) {
    const result = cueForEvent(Object.freeze({ k: kind }));
    assert.ok(result === null || CUE_NAMES.includes(result), `cue member for ${kind}`);
    assert.equal(result, expected, `cue for kind ${kind}`);
  }
  for (const kind of [null, undefined, 0, 1, true, false, {}, ['melee'], { toString: () => 'melee' }]) {
    const result = cueForEvent(Object.freeze({ k: kind }));
    assert.ok(result === null || CUE_NAMES.includes(result));
    assert.equal(result, null, `non-string kind ${String(kind)}`);
  }
  for (const nonObject of [null, undefined, 0, 1, true, false, '', 'melee', 'dmg', NaN, [], () => ({})]) {
    assert.equal(cueForEvent(nonObject), null, `non-object event ${String(nonObject)}`);
  }

  const energies = [0, -0, 0.25, 0.5, 0.999, 1, 1.0001, 1.5, 2, -1, NaN, undefined];
  const crits = [undefined, 0, 1, true];
  for (const energy of energies) {
    for (const crit of crits) {
      const event = { k: 'dmg' };
      if (energy !== undefined) event.e = energy;
      if (crit !== undefined) event.c = crit;
      const result = cueForEvent(Object.freeze(event));
      assert.ok(result === null || CUE_NAMES.includes(result), `dmg member e=${String(energy)} c=${String(crit)}`);
      assert.equal(result, referenceDmgCue(energy, crit), `dmg cue e=${String(energy)} c=${String(crit)}`);
    }
  }
});

test('repeated evaluations over a fixed corpus are identical across 50 runs', () => {
  const mixes = [undefined, null, { music: 0.2 }, { music: 2, sfx: -1, cries: NaN }, { music: 0.5, sfx: 0.25, cries: 0.75 }, 'bad'];
  const events = [undefined, null, { k: 'proj' }, { k: 'ball' }, { k: 'dmg', e: 0 }, { k: 'dmg', e: 0.5, c: 1 }, { k: 'dmg', e: 1, c: 1 }, { k: 'nope' }, { k: 'constructor' }];
  const stages = [-1, 0, 0.5, 1.9, 2, 99, NaN, '1'];
  const species = { a: { from: null }, b: { from: 'a' }, c: { from: 'b' }, broken: { from: 'missing' } };
  const snapshot = () => ({
    stage: stages.map(stage => cryPitch(stage)),
    evolution: ['a', 'b', 'c', 'broken', 'missing'].map(sp => evolutionStage(sp, species)),
    normalized: mixes.map(mix => normalizeMix(mix)),
    master: mixes.map((_, index) => masterGain(index % 2 === 0, index === 0 ? NaN : index / 5)),
    channels: mixes.map(mix => channelGains(mix)),
    cryVolumes: mixes.map((mix, index) => cryVolume(mix, index === 0 ? MASTER_DEFAULT : index)),
    cues: events.map(event => cueForEvent(event)),
    profiles: CUE_NAMES.map(name => canonical(cueProfile(name))),
  });

  const baseline = snapshot();
  for (let run = 0; run < 50; run++) {
    assert.deepEqual(snapshot(), baseline, `run ${run}`);
  }
});
