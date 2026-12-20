import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { WorldAi } from '../shared/world/ai.js';
import { WorldAiBehave } from '../shared/world/ai-behave.js';

const LEGACY = new URL('../shared/world/ai.js', import.meta.url);
const BEHAVE = new URL('../shared/world/ai-behave.js', import.meta.url);
const METHODS = ['think', 'thinkWild', 'reactShot', 'statusScore', 'fight', 'flee', 'nearOrb', 'steer'];
const STARTS = {
  think: 205,
  thinkWild: 292,
  reactShot: 474,
  statusScore: 501,
  fight: 518,
  flee: 557,
  nearOrb: 568,
  steer: 581,
};
const CUTS = [
  { file: 'ai-util.js', ranges: [[1, 33]] },
  {
    file: 'ai-spawn.js',
    ranges: [
      [34, 204],
      [722, 747],
    ],
  },
  {
    file: 'ai-behave.js',
    ranges: [
      [205, 391],
      [474, 587],
    ],
  },
  { file: 'ai-boss.js', ranges: [[392, 473]] },
  { file: 'ai-herd.js', ranges: [[588, 721]] },
  { file: 'ai-leader.js', ranges: [[748, 885]] },
];
function sourceLines(url) {
  const lines = readFileSync(url, 'utf8').replace(/\r\n?/g, '\n').split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
}
function pair() {
  const Legacy = WorldAi(class {});
  const Behave = WorldAiBehave(class {});
  return [new Legacy(), new Behave()];
}
test('P0-w2 slices partition legacy ai.js with no gaps or overlaps', () => {
  const lines = sourceLines(LEGACY);
  assert.equal(lines.length, 885, 'legacy ai.js line count');
  const owner = new Array(lines.length + 1).fill(null);
  for (const cut of CUTS) {
    for (const [start, end] of cut.ranges) {
      assert.ok(start >= 1 && end <= lines.length && start <= end, `${cut.file} range ${start}-${end}`);
      for (let line = start; line <= end; line++) {
        assert.equal(owner[line], null, `line ${line} overlaps ${cut.file} and ${owner[line]}`);
        owner[line] = cut.file;
      }
    }
  }
  for (let line = 1; line <= lines.length; line++) assert.notEqual(owner[line], null, `line ${line} has no owner`);
  const behave = CUTS.find(cut => cut.file === 'ai-behave.js');
  assert.deepEqual(behave.ranges, [
    [205, 391],
    [474, 587],
  ]);
  for (const [name, line] of Object.entries(STARTS)) {
    assert.match(lines[line - 1], new RegExp(`^    ${name}\\(`), `${name} starts at legacy line ${line}`);
  }
});
test('WorldAiBehave prototype method set equals the owned methods in original order', () => {
  const Behave = WorldAiBehave(class {});
  const names = Object.getOwnPropertyNames(Behave.prototype).filter(name => name !== 'constructor');
  assert.deepEqual(names, METHODS);
});

test('ai-behave imports resolve only to ai-util and existing modules', () => {
  const src = readFileSync(BEHAVE, 'utf8');
  const specs = [...src.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(match => match[1]);
  assert.deepEqual([...specs].sort(), ['../aiProfiles.js', '../herds.js', '../rules.js', './ai-util.js', './util.js']);
  for (const spec of specs) {
    assert.ok(existsSync(fileURLToPath(new URL(spec, BEHAVE))), `missing module ${spec}`);
    assert.ok(!/ai\.js$|ai-(?:spawn|boss|herd|leader)\.js$/.test(spec), `forbidden module ${spec}`);
  }
  const aiUtil = src.match(/import\s*\{([^}]*)\}\s*from\s*'\.\/ai-util\.js'/);
  assert.ok(aiUtil, 'ai-util import present');
  const imported = aiUtil[1].split(',').map(name => name.trim());
  for (const name of ['traitOf', 'noticeMul', 'WILD_TELLS', 'BOT_FOE_RANGE', 'BOSS_AGGRO_RANGE']) {
    assert.ok(imported.includes(name), `ai-util import includes ${name}`);
  }
});
test('steer parity with legacy WorldAi', () => {
  for (const [dx, dy] of [
    [3, 4],
    [0, 0],
    [-2, 7],
    [1e-9, -3.5],
    [100, 0],
    [-0.4, 0.8],
  ]) {
    const [legacy, mine] = pair();
    const a = {};
    const b = {};
    legacy.steer(a, dx, dy);
    mine.steer(b, dx, dy);
    assert.deepEqual(b, a, `steer(${dx}, ${dy})`);
  }
});
test('statusScore parity with legacy WorldAi', () => {
  const cases = [
    { p: { hp: 30, mh: 100, hots: [] }, f: {}, m: { k: 'heal' }, d: 100 },
    { p: { hp: 30, mh: 100, hots: [1] }, f: {}, m: { k: 'heal' }, d: 100 },
    { p: { hp: 100, mh: 100, hots: [] }, f: {}, m: { k: 'heal' }, d: 100 },
    { p: { hp: 40, mh: 100, hots: [] }, f: {}, m: { k: 'status', c: 'status', hl: 1 }, d: 100 },
    { p: { hp: 40, mh: 100, shield: 5 }, f: {}, m: { k: 'shield' }, d: 100 },
    { p: { hp: 40, mh: 100, botShieldT: 95 }, f: {}, m: { k: 'shield' }, d: 100, time: 100 },
    { p: { hp: 40, mh: 100, botShieldT: 0 }, f: {}, m: { k: 'shield' }, d: 100, time: 100 },
    { p: { hp: 40, mh: 100 }, f: {}, m: { k: 'weather' }, d: 100, field: null },
    { p: { hp: 40, mh: 100 }, f: {}, m: { k: 'weather' }, d: 100, field: 'rain' },
    { p: { hp: 40, mh: 100 }, f: {}, m: { k: 'self' }, d: 100 },
    { p: { hp: 40, mh: 100 }, f: {}, m: { k: 'status', ail: 'burn' }, d: 380 },
    { p: { hp: 40, mh: 100 }, f: { status: 'burn' }, m: { k: 'status', ail: 'burn' }, d: 380 },
    { p: { hp: 40, mh: 100 }, f: {}, m: { k: 'zone' }, d: 360 },
    { p: { hp: 40, mh: 100 }, f: {}, m: { k: 'status' }, d: 100 },
  ];
  for (const c of cases) {
    const [legacy, mine] = pair();
    for (const inst of [legacy, mine]) {
      inst.time = c.time ?? 100;
      inst.fieldKind = () => c.field ?? null;
    }
    assert.equal(mine.statusScore(c.p, c.f, c.m, c.d), legacy.statusScore(c.p, c.f, c.m, c.d), JSON.stringify(c));
  }
});
test('nearOrb parity with legacy WorldAi', () => {
  const orbs = [
    { id: 'a', x: 4, y: 0, k: 'e' },
    { id: 'b', x: 1, y: 0, k: 'e' },
    { id: 'c', x: 0, y: 6, k: 'e' },
    { id: 'd', x: 3, y: 4, k: 'e' },
    { id: 'edge', x: 5, y: 0, k: 'e' },
  ];
  const cases = [
    { p: { x: 0, y: 0 }, rad: 5 },
    { p: { x: 0, y: 0 }, rad: 5, z: true, minX: 3 },
    { p: { x: 0, y: 0 }, rad: 5, z: true, minX: 5 },
    { p: { x: 1, y: 1 }, rad: 2 },
    { p: { x: 100, y: 100 }, rad: 5 },
  ];
  for (const c of cases) {
    const [legacy, mine] = pair();
    for (const inst of [legacy, mine]) {
      inst.orbsNear = () => orbs;
      inst.inZone = (x, y, margin) => margin === 40 && x >= (c.minX ?? 3);
    }
    const a = c.z ? legacy.nearOrb(c.p, c.rad, c.z) : legacy.nearOrb(c.p, c.rad);
    const b = c.z ? mine.nearOrb(c.p, c.rad, c.z) : mine.nearOrb(c.p, c.rad);
    assert.equal(b?.id ?? null, a?.id ?? null, JSON.stringify(c));
  }
});
