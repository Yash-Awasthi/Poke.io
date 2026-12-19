// P0-w1-r1b: combat-cast.js is the exact 280-668 partition slice of shared/world/combat.js as a mixin factory.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const splitLines = text => {
  const s = text.endsWith('\n') ? text.slice(0, -1) : text;
  return s === '' ? [] : s.split('\n');
};
const METHOD_RE = /^    (?:async\s+|\*)?([A-Za-z_$][\w$]*)\s*\(/gm;
const methodNames = src => [...src.matchAll(METHOD_RE)].map(m => m[1]);

const CAST_FROM = 280;
const CAST_TO = 668;
const METHOD_SLICES = [
  { file: 'combat-duel.js', from: 1, to: 279 },
  { file: 'combat-cast.js', from: CAST_FROM, to: CAST_TO },
  { file: 'combat-math.js', from: 669, to: 770 },
  { file: 'combat-hit.js', from: 771, to: 991 },
  { file: 'combat-reward.js', from: 992, to: 1080 },
];
const EXPECTED = ['useMove', 'overBudget', 'shoot', 'stepProj', 'stepStalemate', 'boutPressure', 'stepAreas', 'initZone', 'nextZone', 'stepZone', 'newRound'];

const oldSource = read('shared/world/combat.js');
const oldLines = splitLines(oldSource);
const castSource = read('shared/world/combat-cast.js');
const castLines = splitLines(castSource);

test('p0-cuts.md slice bounds match the card and cover combat.js with no gaps or overlaps', () => {
  const cuts = read('.loop/notes/p0-cuts.md');
  const row = cuts.split('\n').find(l => l.includes('`combat-cast.js`:'));
  assert.ok(row, 'p0-cuts.md must document the combat-cast.js slice');
  const m = row.match(/`combat-cast\.js`:.*?~?(\d+)-(\d+)/);
  assert.ok(m, 'combat-cast.js row must carry a numeric line range');
  assert.equal(Number(m[1]), CAST_FROM);
  assert.equal(Number(m[2]), CAST_TO);
  assert.equal(oldLines.length, 1080, 'combat.js baseline is 1080 lines');
  assert.deepEqual(METHOD_SLICES, [...METHOD_SLICES].sort((a, b) => a.from - b.from));
  let next = 1;
  for (const s of METHOD_SLICES) {
    assert.equal(s.from, next, `${s.file} starts at ${s.from}, expected ${next} (gap/overlap)`);
    assert.ok(s.to >= s.from);
    next = s.to + 1;
  }
  assert.equal(next, oldLines.length + 1, 'method slices end at the last line of combat.js');
});

test('combat-cast.js method bodies are the verbatim 280-668 slice of combat.js', () => {
  const oldSlice = oldLines.slice(CAST_FROM - 1, CAST_TO);
  const start = castLines.findIndex(l => l === '    useMove(p, slot) {');
  const close = castLines.lastIndexOf('  };');
  assert.ok(start > 0, 'useMove method line found');
  assert.ok(close > start, 'factory closer found');
  const newSlice = castLines.slice(start, close);
  assert.equal(newSlice.length, oldSlice.length, 'cast method block length equals 668-280+1');
  for (let i = 0; i < oldSlice.length; i++) {
    if (newSlice[i] !== oldSlice[i]) {
      assert.fail(`line ${CAST_FROM + i} differs:\n old: ${oldSlice[i]}\n new: ${newSlice[i]}`);
    }
  }
});

test('factory wrapper contract, imports and method set', () => {
  assert.match(castSource, /\/\*\* @param \{new \(\.\.\.args: any\[\]\) => any\} Base \*\//);
  assert.match(castSource, /export function WorldCombatCast\(Base\) \{\n  return class extends Base \{/);
  assert.doesNotMatch(castSource, /\bconstructor\s*\(/, 'outer mixin must not declare a constructor');
  assert.doesNotMatch(castSource, /from\s+['"][^'"]*combat\.js['"]/, 'never import the legacy combat.js');
  assert.doesNotMatch(castSource, /\bexport\s+(?!function WorldCombatCast\b)/, 'only WorldCombatCast is exported');

  const importRe = /import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g;
  const allowed = new Map([
    ['./util.js', ['BUDGET', 'KIND', 'REGIONS', 'SOLID', 'T', 'WEATHER', 'WORLD', 'clamp', 'cooldown']],
    ['../rules.js', ['STALEMATE', 'sameTeam']],
    ['../fieldWeather.js', ['FIELD_WEATHER', 'weatherKind']],
    ['../terrainCombat.js', ['ENV']],
    ['./combat-util.js', ['HEAL_ONE', 'HEAL_ALL']],
  ]);
  const seen = new Map();
  for (const [, names, from] of castSource.matchAll(importRe)) {
    assert.ok(allowed.has(from), `unexpected import source ${from}`);
    seen.set(from, names.split(',').map(s => s.trim()).filter(Boolean));
  }
  assert.deepEqual([...seen.keys()].sort(), [...allowed.keys()].sort());
  for (const [from, names] of allowed) {
    assert.deepEqual([...seen.get(from)].sort(), [...names].sort(), `imports from ${from}`);
  }

  const names = methodNames(castSource);
  assert.deepEqual(names, EXPECTED, 'methods in original combat.js order');
  assert.equal(new Set(names).size, names.length, 'no duplicate method names');
});

test('slice method names are disjoint from the other combat.js partitions', () => {
  const all = methodNames(oldSource);
  const castSet = new Set(EXPECTED);
  const outside = new Set(all.filter(n => !castSet.has(n)));
  for (const n of EXPECTED) assert.ok(!outside.has(n), `${n} appears outside 280-668`);
  const outsideSource = oldLines.filter((_, i) => i < CAST_FROM - 1 || i >= CAST_TO).join('\n');
  assert.deepEqual(methodNames(outsideSource).filter(n => castSet.has(n)), []);
});

test('import check and mixin parity with legacy WorldCombat', async () => {
  const { WorldCombatCast } = await import(pathToFileURL(path.join(root, 'shared/world/combat-cast.js')).href);
  const { WorldCombat } = await import(pathToFileURL(path.join(root, 'shared/world/combat.js')).href);
  assert.equal(typeof WorldCombatCast, 'function');
  assert.equal(WorldCombatCast.length, 1);
  assert.equal(typeof WorldCombat, 'function');

  class Base {
    constructor() {
      this.baseMarker = 1;
    }
  }
  const Cast = WorldCombatCast(Base);
  const inst = new Cast();
  assert.ok(inst instanceof Base, 'mixin extends Base');
  assert.equal(inst.baseMarker, 1, 'Base constructor runs');
  assert.equal(Object.getPrototypeOf(Cast.prototype), Base.prototype, 'prototype chain preserved');

  const castNames = Object.getOwnPropertyNames(Cast.prototype).filter(n => n !== 'constructor').sort();
  assert.deepEqual(castNames, [...EXPECTED].sort());
  const legacyNames = new Set(Object.getOwnPropertyNames(WorldCombat(Base).prototype));
  for (const n of EXPECTED) {
    assert.equal(typeof Cast.prototype[n], 'function', `${n} is a function`);
    assert.ok(legacyNames.has(n), `${n} exists on legacy WorldCombat`);
    assert.equal(Cast.prototype[n].length, WorldCombat(Base).prototype[n].length, `${n} arity matches legacy`);
  }

  const legacyOutside = [...legacyNames].filter(n => !EXPECTED.includes(n));
  const overlap = EXPECTED.filter(n => legacyOutside.includes(n));
  assert.deepEqual(overlap, [], 'cast exposes no duplicate of methods owned by other combat chunks');
});
