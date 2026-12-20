import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { WorldProgItems } from '../shared/world/prog-items.js';
import { WorldProgression } from '../shared/world/progression.js';
import { UPGRADE_MAX } from '../shared/world/util.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = p => readFileSync(path.join(root, p), 'utf8');
const linesOf = src => {
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
};

const METHODS = ['reward', 'respawn', 'setAchievementTitle', 'pack', 'load', 'swapTo', 'pickup', 'lvlChunk', 'autoUpgrade'];
const SLICE = [385, 534];

test('p0-w3 progression slice partition tiles 1-747 without gaps or overlaps', () => {
  // Expected partition from the P0-w3 cut card (kept inline so tests do not depend on untracked .loop notes).
  const parts = [
    { file: 'prog-create.js', start: 1, end: 245 },
    { file: 'prog-moves.js', start: 246, end: 384 },
    { file: 'prog-items.js', start: 385, end: 534 },
    { file: 'prog-grow.js', start: 535, end: 747 },
  ];
  assert.deepStrictEqual(
    parts.map(p => p.file),
    ['prog-create.js', 'prog-moves.js', 'prog-items.js', 'prog-grow.js'],
  );
  assert.deepStrictEqual(
    parts.map(p => [p.start, p.end]),
    [
      [1, 245],
      [246, 384],
      [385, 534],
      [535, 747],
    ],
  );
  let next = 1;
  for (const p of parts) {
    assert.equal(p.start, next, `gap or overlap before ${p.file}`);
    assert.ok(p.end >= p.start);
    next = p.end + 1;
  }
  assert.equal(next, 748);
  const items = parts.find(p => p.file === 'prog-items.js');
  assert.deepStrictEqual([items.start, items.end], SLICE);
  const legacy = linesOf(read('shared/world/progression.js'));
  assert.equal(legacy.length, 747);
  const src = read('shared/world/prog-items.js');
  // F2 routes the loot roll through a labeled seam; normalize it for legacy line parity.
  const norm = src.replace(/this\.roll\('[^']*', '[^']*', '[^']*'\)/g, 'this.rand()');
  assert.ok(norm.includes(legacy.slice(384, 534).join('\n')), 'prog-items.js must contain legacy lines 385-534 verbatim in order modulo roll seams');
  assert.ok(!/from\s+['"]\.\/(progression|prog-)/.test(src), 'prog-items.js must not import progression or sibling slices');
  for (const file of parts.map(p => p.file)) {
    if (file === 'prog-items.js') continue;
    const full = path.join(root, 'shared/world', file);
    if (existsSync(full)) assert.ok(!readFileSync(full, 'utf8').includes(legacy.slice(384, 534).join('\n')), `${file} overlaps prog-items slice`);
  }
});

test('WorldProgItems prototype owns exactly the nine slice methods in order and composes over Base', () => {
  class Base {
    baseMarker() {
      return 'base';
    }
  }
  const Mixed = WorldProgItems(Base);
  assert.deepStrictEqual(Object.getOwnPropertyNames(Mixed.prototype), ['constructor', ...METHODS]);
  const w = new Mixed();
  assert.equal(w.baseMarker(), 'base');
  assert.ok(w instanceof Base);
  const own = Object.getOwnPropertyNames(Mixed.prototype);
  for (const name of ['gain', 'gainBond', 'levelUp', 'evolve', 'mergeLearned', 'enforceTypes']) {
    assert.ok(!own.includes(name), `${name} belongs to prog-grow.js`);
  }
});

function pair() {
  class Base {}
  return [new (WorldProgression(Base))(), new (WorldProgItems(Base))()];
}

test('lvlChunk parity with legacy WorldProgression', () => {
  const growth = Array.from({ length: 101 }, (_, lvl) => Math.round(lvl ** 3 * 0.8));
  const [legacy, mine] = pair();
  legacy.d = { growth: { medium: growth } };
  mine.d = { growth: { medium: growth } };
  for (const lvl of [0, 1, 2, 5, 17, 50, 99, 100, 101]) {
    assert.equal(mine.lvlChunk({ lvl }), legacy.lvlChunk({ lvl }), `lvl ${lvl}`);
  }
  assert.equal(mine.lvlChunk({ lvl: 100 }), 0);
});

test('autoUpgrade parity with legacy WorldProgression (same RNG draws and upgrade order)', () => {
  const makeRng = seed => {
    let s = seed >>> 0;
    return () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  };
  const run = (World, seed, pts, base, up) => {
    const C = World(class Base {});
    const w = new C();
    w.rand = makeRng(seed);
    w.roll = function roll() {
      return this.rand();
    };
    const log = [];
    w.upgrade = (p, i) => {
      log.push(i);
      p.up[i] += 1;
      p.pts -= 1;
    };
    const p = { pts, base: base.slice(), up: up.slice() };
    w.autoUpgrade(p);
    return { pts: p.pts, up: p.up, log };
  };
  const cases = [
    [1, 0, [1, 2, 3, 4, 5, 6], [0, 0, 0, 0, 0, 0]],
    [7, 25, [1, 2, 3, 4, 5, 6], [0, 0, 0, 0, 0, 0]],
    [99, 10, [9, 0, 9, 4, 1, 2], [0, 2, 0, 1, 0, 0]],
    [12345, 5, [1, 1, 1, 1, 1, 1], Array(6).fill(UPGRADE_MAX)],
    [42, 40, [6, 5, 4, 3, 2, 1], Array(6).fill(UPGRADE_MAX - 2)],
  ];
  for (const [seed, pts, base, up] of cases) {
    assert.deepStrictEqual(run(WorldProgItems, seed, pts, base, up), run(WorldProgression, seed, pts, base, up), `seed ${seed}`);
  }
});

test('setAchievementTitle parity with legacy WorldProgression', () => {
  const players = () => [{ id: 1, opts: { a: 1 } }, { id: 2, opts: null }, { id: 3, wild: true }, { id: 4, npc: true }, { id: 5, bot: true }, null];
  const values = ['', null, undefined, 'unknown-title-xyz'];
  for (const value of values) {
    for (const proto of players()) {
      const [legacy, mine] = pair();
      const a = proto ? structuredClone(proto) : null,
        b = proto ? structuredClone(proto) : null;
      const ra = legacy.setAchievementTitle(a, value);
      const rb = mine.setAchievementTitle(b, value);
      assert.equal(rb, ra);
      assert.deepStrictEqual(b, a);
      if (value === '' && proto && !proto.wild && !proto.npc && !proto.bot) {
        assert.equal(rb, true);
        assert.equal(b.title, '');
        assert.equal(b.opts.title, '');
      }
    }
  }
});
