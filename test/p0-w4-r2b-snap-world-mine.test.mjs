import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { World } from '../shared/sim.js';
import { WorldSnapWorld } from '../shared/world/snap-world.js';
import { WorldSnapMine } from '../shared/world/snap-mine.js';

// The pinned digests include the daily draft, so they only hold for the day they were recorded.
mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 20, 12) });

const root = fileURLToPath(new URL('..', import.meta.url));
const read = p => readFileSync(path.join(root, p), 'utf8');
const linesOf = src => {
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
};
const FULL = new URL('../data/game.json', import.meta.url);
const FIXTURE = new URL('./fixtures/game.fixture.json', import.meta.url);
const hasFull = existsSync(FULL);
const data = JSON.parse(readFileSync(hasFull ? FULL : FIXTURE));
const sha16 = value => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);

const WORLD_SLICE = [13, 141];
const MINE_SLICE = [142, 284];

test('p0-w4 snapshot slice partition tiles 1-284 without gaps or overlaps', () => {
  // Expected partition from the P0-w4 cut card (kept inline so tests do not depend on untracked .loop notes).
  const parts = [
    { file: 'snap-world.js', start: 13, end: 141 },
    { file: 'snap-mine.js', start: 142, end: 284 },
  ];
  let next = 13;
  for (const p of parts) {
    assert.equal(p.start, next, `gap or overlap before ${p.file}`);
    assert.ok(p.end >= p.start);
    next = p.end + 1;
  }
  assert.equal(next, 285);
  assert.deepStrictEqual([parts[0].start, parts[0].end], WORLD_SLICE);
  assert.deepStrictEqual([parts[1].start, parts[1].end], MINE_SLICE);

  const legacy = linesOf(read('shared/world/snapshot.js'));
  assert.equal(legacy.length, 285);
  assert.equal(legacy[284], '}');
  const worldBody = legacy.slice(12, 141).join('\n');
  const mineBody = legacy.slice(141, 284).join('\n');
  const worldSrc = read('shared/world/snap-world.js');
  const worldNorm = worldSrc.replace(/^\s*rng: this\.rngState\(\),\n/m, '');
  const mineSrc = read('shared/world/snap-mine.js');
  assert.ok(worldNorm.includes(worldBody), 'snap-world.js must contain legacy lines 13-141 verbatim in order (plus the F2 rng state field)');
  assert.ok(mineSrc.includes(mineBody), 'snap-mine.js must contain legacy lines 142-284 verbatim in order');
  assert.ok(!worldNorm.includes(mineBody), 'snap-world.js must not contain the mine slice');
  assert.ok(!mineSrc.includes(worldBody), 'snap-mine.js must not contain the snapshot slice');
  assert.equal((worldSrc.match(/^ {4}snapshot\(\) \{$/gm) || []).length, 1, 'snapshot() stays one method');
  assert.equal((mineSrc.match(/^ {4}mine\(p\) \{$/gm) || []).length, 1, 'mine(p) stays one method');

  for (const [file, src, body] of [
    ['snap-world.js', worldSrc, worldBody],
    ['snap-mine.js', mineSrc, mineBody],
  ]) {
    assert.ok(!/from\s+['"]\.\/(snapshot|snap-world|snap-mine)\.js['"]/.test(src), `${file} must not import legacy or sibling chunks`);
    assert.ok(!/\bconstructor\s*\(/.test(src), `${file} mixin omits constructors`);
    const imports = [...src.matchAll(/^import\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"];$/gm)];
    for (const [, names, from] of imports) {
      for (const raw of names.split(',')) {
        const name = raw.trim();
        assert.ok(name.length > 0);
        if (/ as /.test(name)) assert.ok(!/ as /.test(name), `${file} keeps original import names`);
        const re = new RegExp(`\\b${name}\\b`);
        assert.ok(re.test(body), `${file} imports unused ${name} from ${from}`);
      }
    }
  }
});

test('WorldSnapWorld and WorldSnapMine prototypes own only their slice methods and compose over Base', () => {
  class Base {
    baseMarker() {
      return 'base';
    }
  }
  const WorldMixed = WorldSnapWorld(Base);
  const MineMixed = WorldSnapMine(Base);
  assert.deepStrictEqual(Object.getOwnPropertyNames(WorldMixed.prototype), ['constructor', 'snapshot']);
  assert.deepStrictEqual(Object.getOwnPropertyNames(MineMixed.prototype), ['constructor', 'mine']);
  const w = new WorldMixed();
  assert.equal(w.baseMarker(), 'base');
  assert.ok(w instanceof Base);
  const m = new MineMixed();
  assert.equal(m.baseMarker(), 'base');
  assert.ok(m instanceof Base);
  assert.ok(!Object.getOwnPropertyNames(WorldMixed.prototype).includes('mine'));
  assert.ok(!Object.getOwnPropertyNames(MineMixed.prototype).includes('snapshot'));

  const Composed = WorldSnapMine(WorldSnapWorld(Base));
  const c = new Composed();
  assert.equal(c.baseMarker(), 'base');
  assert.equal(typeof c.snapshot, 'function');
  assert.equal(typeof c.mine, 'function');
  assert.ok(c instanceof Base);
});

const OPTS = { seed: 20261219, wilds: 0, events: false, story: false, trainers: false };
const makeOn = Ctor => {
  const w = new Ctor(data, OPTS);
  w.players.clear();
  const p = w.addPlayer('Ash', w.starters[0], { lvl: 20 });
  return { w, p };
};
const legacyPair = () => makeOn(World);
const splitCtor = () => {
  // World extends WorldBase extends WorldSnapshot(Base): peel to the Base below WorldSnapshot.
  const worldBaseProto = Object.getPrototypeOf(World.prototype);
  const snapLayerProto = Object.getPrototypeOf(worldBaseProto);
  const Inner = Object.getPrototypeOf(snapLayerProto).constructor;
  return WorldSnapMine(WorldSnapWorld(Inner));
};

function withRandCount(world, fn) {
  let draws = 0;
  const orig = world.rand;
  const wrapped = (...args) => {
    draws += 1;
    return orig.apply(world, args);
  };
  // Preserve the seeded RNG state accessors so snapshot() keeps its real rng state while counting.
  if (typeof orig.state === 'function') wrapped.state = () => orig.state();
  if (typeof orig.restore === 'function') wrapped.restore = n => orig.restore(n);
  world.rand = wrapped;
  try {
    return { value: fn(), draws };
  } finally {
    world.rand = orig;
  }
}

test('split mixins match legacy WorldSnapshot snapshot() and mine(p) JSON, keys and digests on the fixture world', () => {
  const SplitWorld = splitCtor();
  const a = legacyPair();
  const b = makeOn(SplitWorld);
  const aSnapRun = withRandCount(a.w, () => a.w.snapshot());
  const bSnapRun = withRandCount(b.w, () => b.w.snapshot());
  const aSnap = aSnapRun.value;
  const bSnap = bSnapRun.value;
  assert.equal(JSON.stringify(bSnap), JSON.stringify(aSnap));
  assert.deepStrictEqual(Object.keys(bSnap), Object.keys(aSnap));
  assert.equal(bSnap.p.length, 1);
  assert.equal(bSnap.p.length, a.w.players.size);
  assert.ok(
    bSnap.p.some(row => row.id === a.p.id),
    'starter row present',
  );
  assert.deepStrictEqual(Object.keys(bSnap.p[0]), Object.keys(aSnap.p[0]));
  assert.equal(aSnapRun.draws, bSnapRun.draws, 'snapshot() draws the same number of RNG values');

  const aMineRun = withRandCount(a.w, () => a.w.mine(a.p));
  const bMineRun = withRandCount(b.w, () => b.w.mine(b.p));
  const aMine = aMineRun.value;
  const bMine = bMineRun.value;
  assert.equal(JSON.stringify(bMine), JSON.stringify(aMine));
  assert.deepStrictEqual(Object.keys(bMine), Object.keys(aMine));
  assert.deepStrictEqual(bMine.party, aMine.party);
  for (let i = 0; i < aMine.party.length; i++) {
    assert.deepStrictEqual(Object.keys(bMine.party[i]), Object.keys(aMine.party[i]));
  }
  assert.equal(aMineRun.draws, bMineRun.draws, 'mine(p) draws the same number of RNG values');

  assert.equal(sha16(bSnap), sha16(aSnap));
  assert.equal(sha16(bMine), sha16(aMine));

  for (const key of ['myst', 'race', 'raceCd', 'fish', 'contest', 'bracket', 'act', 'actCd', 'camp', 'camp2', 'ex']) {
    assert.equal(key in bMine, key in aMine, `optional mine key ${key}`);
    assert.ok(!(key in bMine), `idle fixture mine has no ${key}`);
  }
  for (const key of ['camp', 'egt', 'egb', 'campC', 'hd', 'al']) {
    assert.equal(key in bSnap.p[0], key in aSnap.p[0], `optional snapshot row key ${key}`);
    assert.ok(!(key in bSnap.p[0]), `idle fixture snapshot row has no ${key}`);
  }

  if (hasFull) {
    // F2 added the serialisable rng state ({main, streams}) to snapshot(); P2-A adds arena-soft/move-fx f keys;
    // P2-C adds the foe-doctrine f key; digests/bounds re-baselined.
    assert.equal(sha16(bSnap), '09f5bae6b2642412');
    assert.equal(sha16(bMine), 'e8ea8d031eec1d01');
    assert.equal(Buffer.byteLength(JSON.stringify(bSnap)), 8021);
    assert.equal(Object.keys(bSnap.f).length, 62);
    assert.equal(Buffer.byteLength(JSON.stringify(bSnap.f)), 3747);
  }
});
