import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import feature, * as featureNs from '../shared/features/emerald-controls.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PARENT = path.join(ROOT, 'shared/features/emerald-controls.js');
const PARTS_DIR = path.join(ROOT, 'shared/features/parts/emerald-controls');
const PARTS = {
  'parts/emerald-controls/shared.js': path.join(PARTS_DIR, 'shared.js'),
  'parts/emerald-controls/dodge.js': path.join(PARTS_DIR, 'dodge.js'),
  'parts/emerald-controls/aim.js': path.join(PARTS_DIR, 'aim.js'),
};

function makeWorld() {
  const world = { time: 0, mode: 'test', over: false, players: new Map(), fx: [], casts: [] };
  world.useMove = (p, slot) => world.casts.push([p.id, slot]);
  return world;
}

function addPlayer(world, id, x = 0, y = 0, extra = {}) {
  const p = { id, x, y, dead: false, wild: false, npc: false, bot: false, dodgeCd: 0, moves: ['tackle', 'ember', 'gust', 'splash'], cd: [], ...extra };
  world.players.set(id, p);
  return p;
}

const send = (world, p, msg) => feature.input(world, p, { f: 'emerald-controls', ...msg });
const lastTxt = world => world.fx[world.fx.length - 1]?.s;

function readSources() {
  return [['emerald-controls.js', fs.readFileSync(PARENT, 'utf8')], ...Object.entries(PARTS).map(([rel, file]) => [rel, fs.readFileSync(file, 'utf8')])];
}

test('parent keeps exactly 8 named exports and default hooks', () => {
  assert.deepEqual(
    Object.keys(featureNs)
      .filter(k => k !== 'default')
      .sort(),
    ['DODGE_GUARD', 'MAX_ROWS', 'MSG', 'STEADY', 'input', 'playerTick', 'snapshot', 'tick'],
  );
  assert.equal(feature.id, 'emerald-controls');
  assert.equal(feature.on, true);
  assert.deepEqual(Object.keys(feature), ['id', 'on', 'input', 'playerTick', 'tick', 'snapshot']);
  for (const k of ['input', 'playerTick', 'tick', 'snapshot']) assert.equal(typeof feature[k], 'function');
  assert.equal(featureNs.DODGE_GUARD, 0.25);
  assert.deepEqual(featureNs.STEADY, { max: 1, need: 0.5, range: 420 });
  assert.equal(featureNs.MAX_ROWS, 8);
  assert.equal(featureNs.MSG.steady(), 'Steady shot!');
});

test('parts partition original lines 1-361 exactly once and stay acyclic', () => {
  const owner = new Array(362).fill(null);
  for (const [name, text] of readSources()) {
    const line = text.split(/\r?\n/).find(l => l.includes('@source emerald-controls.js'));
    assert.ok(line, `${name} needs @source marker`);
    const spec = line.match(/@source\s+emerald-controls\.js\s+(.+)$/)[1];
    for (const part of spec
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)) {
      const [a, b] = part.split('-').map(Number);
      const end = Number.isFinite(b) ? b : a;
      assert.ok(a >= 1 && end <= 361 && a <= end, `${name} bad range ${part}`);
      for (let i = a; i <= end; i++) {
        assert.equal(owner[i], null, `line ${i} assigned twice (${owner[i]} and ${name})`);
        owner[i] = name;
      }
    }
  }
  assert.deepEqual(
    owner.filter((v, i) => v === null && i > 0),
    [],
    'every original line has exactly one owner',
  );
  const sources = new Map(readSources());
  const shared = sources.get('parts/emerald-controls/shared.js');
  assert.equal((shared.match(/new WeakMap\(\)/g) || []).length, 1);
  assert.match(shared, /export const S = new WeakMap\(\)/);
  for (const [name, text] of sources) {
    if (name === 'parts/emerald-controls/shared.js') continue;
    assert.ok(!/new WeakMap\(\)/.test(text), `${name} must not duplicate state`);
    if (name !== 'emerald-controls.js') assert.ok(!/from\s+['"][^'"]*emerald-controls\.js['"]/.test(text), `${name} imports parent`);
  }
  assert.match(sources.get('parts/emerald-controls/dodge.js'), /export function doDodge\(/);
  assert.match(sources.get('parts/emerald-controls/dodge.js'), /export function withinSteadyRange\(/);
  assert.match(sources.get('parts/emerald-controls/aim.js'), /export function doHold\(/);
  assert.ok(sources.get('parts/emerald-controls/dodge.js').includes('./shared.js'));
  assert.ok(sources.get('parts/emerald-controls/aim.js').includes('./shared.js'));
  for (const rel of Object.keys(PARTS)) assert.ok(sources.get('emerald-controls.js').includes(`./${rel}`), `parent imports ${rel}`);
});

test('dodge normalization, guard window, cooldown gate and lock states', () => {
  const world = makeWorld();
  const me = addPlayer(world, 1, 10, 20);
  send(world, me, { op: 'dodge', dx: 0, dy: 0 });
  assert.equal(lastTxt(world), 'Unknown control.');
  assert.equal(me.wantDodge, undefined);

  send(world, me, { op: 'dodge', dx: 3, dy: 4 });
  assert.deepEqual(me.dodgeDir, { ix: 0.6, iy: 0.8 });
  assert.equal(me.wantDodge, true);

  world.time = 0.1;
  send(world, me, { op: 'dodge', dx: -1, dy: 0 });
  assert.deepEqual(me.dodgeDir, { ix: 0.6, iy: 0.8 }, 'guard window ignores duplicate dodge');

  world.time = 1;
  me.dodgeCd = 0.25;
  send(world, me, { op: 'dodge', dx: -1, dy: 0 });
  assert.equal(lastTxt(world), 'Dodge recharging (0.3s)');
  assert.deepEqual(me.dodgeDir, { ix: 0.6, iy: 0.8 }, 'cooldown rejection does not arm');

  me.dodgeCd = 0;
  send(world, me, { op: 'dodge', dx: 0, dy: -2 });
  assert.deepEqual(me.dodgeDir, { ix: 0, iy: -1 });

  world.mode = 'br';
  const before = world.fx.length;
  send(world, me, { op: 'dodge', dx: 1, dy: 0 });
  assert.equal(world.fx.length, before + 1);
  assert.equal(lastTxt(world), 'Not now.');

  world.mode = 'test';
  world.over = true;
  send(world, me, { op: 'dodge', dx: 1, dy: 0 });
  assert.equal(lastTxt(world), 'Not now.');
  world.over = false;

  const bot = addPlayer(world, 2, 0, 0, { bot: true });
  const count = world.fx.length;
  send(world, bot, { op: 'dodge', dx: 1, dy: 0 });
  send(world, bot, { op: 'dodge', dx: 1, dy: 0 });
  assert.equal(world.fx.length, count, 'bots are ignored');
  assert.equal(bot.wantDodge, undefined);

  const ghost = addPlayer(world, 3, 0, 0, { dead: true });
  send(world, ghost, { op: 'dodge', dx: 1, dy: 0 });
  assert.equal(ghost.wantDodge, undefined);
  send(world, me, { op: 'wat' });
  assert.equal(lastTxt(world), 'Unknown control.');
});

test('hold charge, steady snap, tie-break and quick cast', () => {
  const world = makeWorld();
  const me = addPlayer(world, 1, 0, 0);
  const near = addPlayer(world, 5, -100, 0);
  addPlayer(world, 2, 100, 0);
  const far = addPlayer(world, 9, 1000, 0);
  assert.equal(far.dead, false);

  send(world, me, { op: 'hold', on: true, slot: 9 });
  assert.equal(lastTxt(world), 'No move in that slot.');

  send(world, me, { op: 'hold', on: 1, slot: 1 });
  assert.deepEqual(feature.snapshot(world).p[1], [1, 0, 1, 0]);
  feature.playerTick(world, me, 0.2);
  assert.deepEqual(feature.snapshot(world).p[1], [1, 0.2, 1, 0]);
  me.stun = 1;
  feature.playerTick(world, me, 0.5);
  assert.deepEqual(feature.snapshot(world).p[1], [1, 0.2, 1, 0], 'stun freezes charge');
  me.stun = 0;
  feature.playerTick(world, me, 0.3);
  feature.playerTick(world, me, 2);
  assert.deepEqual(feature.snapshot(world).p[1], [1, 1, 1, 0], 'charge caps at STEADY.max');

  send(world, me, { op: 'hold', on: false });
  assert.deepEqual(world.casts, [[1, 1]]);
  assert.equal(me.aim, 0, 'nearest target by id wins the tie at x=100');
  assert.equal(me.ad, 100);
  assert.equal(lastTxt(world), 'Steady shot!');
  assert.ok(near.id === 5);

  const quick = addPlayer(world, 3, 0, 0);
  send(world, quick, { op: 'hold', on: 'on', slot: 0 });
  feature.playerTick(world, quick, 0.25);
  send(world, quick, { op: 'hold', on: false, slot: 0 });
  assert.equal(lastTxt(world), 'Quick cast');
  assert.equal(quick.aim, undefined);
  assert.deepEqual(world.casts[world.casts.length - 1], [3, 0]);

  const cool = addPlayer(world, 4, 0, 0, { cd: [0.25] });
  send(world, cool, { op: 'hold', on: true, slot: 0 });
  send(world, cool, { op: 'hold', on: false });
  assert.equal(lastTxt(world), 'Dodge recharging (0.3s)');
  assert.equal(world.casts.length, 2);

  const lonely = addPlayer(world, 6, 5000, 0);
  send(world, lonely, { op: 'hold', on: true, slot: 2 });
  feature.playerTick(world, lonely, 0.6);
  send(world, lonely, { op: 'hold', on: false });
  assert.equal(lonely.aim, undefined, 'no target in steady range leaves aim untouched');
  assert.equal(lastTxt(world), 'Steady shot!');
});

test('snapshot shape, numeric order, MAX_ROWS cap, empty worlds and tick prune', () => {
  const world = makeWorld();
  assert.deepEqual(feature.snapshot(world), { p: {} });
  assert.deepEqual(feature.snapshot({}), { p: {} });
  assert.deepEqual(feature.snapshot(null), { p: {} });

  for (const id of [10, 2, 1, 7, 3, 9, 4, 8, 6, 5, 20]) addPlayer(world, id, id, 0, id % 2 ? {} : { moves: [] });
  addPlayer(world, 30, 0, 0, { bot: true });
  addPlayer(world, 31, 0, 0, { dead: true });
  const snap = feature.snapshot(world);
  assert.deepEqual(Object.keys(snap.p), ['1', '2', '3', '4', '5', '6', '7', '8']);
  assert.deepEqual(snap.p['1'], [1, 0, 0, 0]);
  for (const row of Object.values(snap.p)) {
    assert.equal(row.length, 4);
    assert.equal(row[0], 1);
    assert.equal(row[2], 0);
  }

  const small = makeWorld();
  const holder = addPlayer(small, 4, 0, 0);
  send(small, holder, { op: 'hold', on: true, slot: 0 });
  feature.playerTick(small, holder, 0.4);
  assert.deepEqual(feature.snapshot(small).p[4], [1, 0.4, 1, 0]);
  small.players.delete(4);
  feature.tick(small, 1 / 60);
  assert.deepEqual(feature.snapshot(small), { p: {} });
  const back = addPlayer(small, 4, 0, 0);
  feature.tick(small, 1 / 60);
  assert.deepEqual(feature.snapshot(small).p[4], [1, 0, 0, 0]);
  assert.equal(back.wantDodge, undefined);
  const plain = { players: {} };
  assert.deepEqual(feature.snapshot(plain), { p: {} });
  feature.tick(plain, 1 / 60);
  assert.deepEqual(feature.snapshot(null), { p: {} });
});
