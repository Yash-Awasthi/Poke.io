// P0-w2-r2a: ai-boss.js / ai-herd.js slice parity, partition and Base composition checks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WorldAiBoss } from '../shared/world/ai-boss.js';
import { WorldAiHerd } from '../shared/world/ai-herd.js';
import { noticeMul, traitOf } from '../shared/world/ai-util.js';

const src = rel => readFileSync(new URL(`../shared/world/${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const oldLines = src('ai.js').split('\n');
const bossSrc = src('ai-boss.js');
const herdSrc = src('ai-herd.js');

// Cut map from .loop/notes/p0-cuts.md "shared/world/ai.js (885) -> 6 files".
const CUTS = [
  ['ai-util.js', [[1, 33]]],
  [
    'ai-spawn.js',
    [
      [34, 204],
      [722, 747],
    ],
  ],
  [
    'ai-behave.js',
    [
      [205, 391],
      [474, 587],
    ],
  ],
  ['ai-boss.js', [[392, 473]]],
  ['ai-herd.js', [[588, 721]]],
  ['ai-leader.js', [[748, 885]]],
];
const lastLine = oldLines.length - (oldLines[oldLines.length - 1] === '' ? 1 : 0);
const oldSlice = (a, b) => oldLines.slice(a - 1, b).join('\n');

function methodsIn(text) {
  return [...text.matchAll(/^ {4}([A-Za-z_$][\w$]*)\(/gm)].map(m => m[1]);
}

const BOSS_METHODS = ['bossPhase', 'bossSlamPlan', 'bossFight'];
const HERD_METHODS = ['herdFoe', 'herdAlphaPick', 'herdWaypoint', 'stepHerds', 'stepHerd', 'spawnHerd'];

test('source line partition: every old ai.js line belongs to exactly one P0-w2 slice', () => {
  assert.equal(lastLine, 885, 'old ai.js source line count');
  const owners = new Map();
  for (const [file, ranges] of CUTS) {
    for (const [a, b] of ranges) {
      assert.ok(a <= b && a >= 1 && b <= 885, `${file} range ${a}-${b} in bounds`);
      for (let n = a; n <= b; n++) {
        assert.ok(!owners.has(n), `line ${n} owned by both ${owners.get(n)} and ${file}`);
        owners.set(n, file);
      }
    }
  }
  for (let n = 1; n <= 885; n++) assert.ok(owners.has(n), `line ${n} has no owner`);
  assert.deepEqual(CUTS.find(([f]) => f === 'ai-boss.js')[1], [[392, 473]]);
  assert.deepEqual(CUTS.find(([f]) => f === 'ai-herd.js')[1], [[588, 721]]);
  assert.equal(oldLines[473 - 1].trim(), '// movement, which rolls on the next step if the dodge cooldown is ready.');
  assert.match(oldLines[474 - 1], /^ {4}reactShot\(p\) \{/, 'ai-behave starts at reactShot');
});

test('boss slice: exact bossPhase/bossSlamPlan/bossFight bodies, ends before reactShot', () => {
  assert.ok(bossSrc.includes(oldSlice(392, 471)), 'boss methods 392-471 verbatim');
  assert.equal(methodsIn(oldSlice(392, 471)).join(','), BOSS_METHODS.join(','), 'magic old slice');
  assert.deepEqual(methodsIn(bossSrc), BOSS_METHODS, 'boss method names and order');
  assert.doesNotMatch(bossSrc, /\breactShot\b/, 'reactShot stays in ai-behave');
  assert.doesNotMatch(bossSrc, /['"]\.\/ai\.js['"]/, 'never imports legacy ai.js');
  assert.match(bossSrc, /^\/\/ WorldAiBoss:/);
  assert.match(bossSrc, /import \{ BOSS \} from '\.\.\/rules\.js';/);
  assert.equal((bossSrc.match(/from '/g) || []).length, 1, 'only BOSS is imported for boss bodies');
});

test('herd slice: exact herd bodies including BR-HERDS comment, imports ai-util helpers', () => {
  assert.ok(herdSrc.includes(oldSlice(586, 721)), 'BR-HERDS comment + herd methods verbatim');
  assert.match(herdSrc, /\/\/ BR-HERDS: one migrating herd at a time\./);
  assert.deepEqual(methodsIn(herdSrc), HERD_METHODS, 'herd method names and order');
  assert.doesNotMatch(herdSrc, /['"]\.\/ai\.js['"]/, 'never imports legacy ai.js');
  assert.match(herdSrc, /^\/\/ WorldAiHerd:/);
  assert.match(herdSrc, /import \{[^}]*\btraitOf\b[^}]*\} from '\.\/ai-util\.js';/, 'traitOf from ai-util');
  assert.match(herdSrc, /import \{[^}]*\bnoticeMul\b[^}]*\} from '\.\/ai-util\.js';/, 'noticeMul from ai-util');
  assert.match(herdSrc, /import \{ HERD, HERD_FEED, herdFor, herdSpecies \} from '\.\.\/herds\.js';/);
  assert.match(herdSrc, /import \{[^}]*\bNEAR\b[^}]*\bREGIONS\b[^}]*\bTILE\b[^}]*\bWORLD\b[^}]*\bclamp\b[^}]*\} from '\.\/util\.js';/);
});

test('ai-util exports the herd notice helpers with original behavior', () => {
  assert.equal(typeof traitOf, 'function');
  assert.equal(typeof noticeMul, 'function');
  assert.equal(traitOf({ tr: 'calm' }), 'calm');
  assert.equal(traitOf({ tr: 'nope' }), null);
  assert.equal(traitOf(null), null);
  assert.equal(noticeMul('aggressive'), 1.15);
  assert.equal(noticeMul('calm'), 0.75);
  assert.equal(noticeMul(null), 1);
});

test('factory contract: outer mixins have no constructor and expose exact prototype method sets', () => {
  for (const [name, file] of [
    ['WorldAiBoss', bossSrc],
    ['WorldAiHerd', herdSrc],
  ]) {
    assert.doesNotMatch(file, /\bconstructor\s*\(/, `${name} has no constructor`);
    assert.match(file, new RegExp(`export function ${name}\\(Base\\) \\{\\n  return class extends Base \\{\\n`));
  }
  const B = WorldAiBoss(class {});
  const H = WorldAiHerd(class {});
  assert.deepEqual(
    Object.getOwnPropertyNames(B.prototype).filter(k => k !== 'constructor'),
    BOSS_METHODS,
  );
  assert.deepEqual(
    Object.getOwnPropertyNames(H.prototype).filter(k => k !== 'constructor'),
    HERD_METHODS,
  );
  const overlap = BOSS_METHODS.filter(m => HERD_METHODS.includes(m));
  assert.deepEqual(overlap, [], 'no duplicate methods across boss and herd chunks');
});

test('Base composition: instantiation exposes both method sets, exactly once, in order', () => {
  let baseCtorRuns = 0;
  class Base {
    constructor() {
      baseCtorRuns++;
      this.baseField = 'ok';
    }
  }
  const Composed = WorldAiHerd(WorldAiBoss(Base));
  const inst = new Composed();
  assert.equal(baseCtorRuns, 1, 'Base constructor called once');
  assert.equal(inst.baseField, 'ok', 'Base initialization preserved');

  const chain = [];
  for (let proto = Composed.prototype; proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
    for (const key of Object.getOwnPropertyNames(proto)) {
      if (key !== 'constructor') chain.push(key);
    }
  }
  assert.deepEqual(chain, [...HERD_METHODS, ...BOSS_METHODS], 'methods found once each, outermost first');
  assert.equal(new Set(chain).size, chain.length, 'no duplicate names in prototype chain');
  for (const name of [...BOSS_METHODS, ...HERD_METHODS]) {
    assert.equal(typeof inst[name], 'function', `${name} exposed on instance`);
    assert.equal(Object.hasOwn(inst, name), false, `${name} stays on the prototype`);
  }
});
