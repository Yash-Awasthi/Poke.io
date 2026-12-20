import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import feature, * as parent from '../shared/features/slot-cast.js';

const read = rel => fs.readFileSync(new URL('../shared/features/' + rel, import.meta.url), 'utf8');
const part = name => read(`parts/slot-cast/${name}.js`);
const count = (hay, needle) => hay.split(needle).length - 1;

function mkWorld(over = {}) {
  const calls = [];
  const me = {
    id: 1,
    x: 2,
    y: 3,
    moves: ['tackle', '', 'ember', ''],
    cd: [0, 0, 0, 0],
    ...over.me,
  };
  const world = {
    players: new Map([[me.id, me]]),
    fx: [],
    useMove(m, slot) {
      calls.push([m, slot]);
    },
    ...over,
  };
  return { world, me, calls };
}

test('parent export surface, hooks and parts wiring', async () => {
  assert.deepEqual(Object.keys(parent).sort(), ['SLOT_CAST', 'default', 'input', 'snapshot']);
  assert.equal(feature.id, 'slot-cast');
  assert.equal(feature.on, true);
  assert.equal(feature.input, parent.input);
  assert.equal(feature.snapshot, parent.snapshot);
  for (const h of ['init', 'tick', 'playerTick']) assert.equal(feature[h], undefined);
  const applyMod = await import('../shared/features/parts/slot-cast/apply.js');
  const snapMod = await import('../shared/features/parts/slot-cast/snapshot.js');
  assert.equal(parent.input, applyMod.input);
  assert.equal(parent.snapshot, snapMod.snapshot);
  const sc = parent.SLOT_CAST;
  assert.equal(Object.isFrozen(sc), true);
  assert.equal(sc.MAX_ROWS, 8);
  assert.equal(sc.NAME_MAX, 16);
  assert.equal(sc.AIM_MIN, -7);
  assert.equal(sc.AIM_MAX, 7);
  assert.equal(sc.MSG.busy(), 'You cannot use a move right now.');
  assert.equal(sc.MSG.bad(), 'Invalid move slot.');
  assert.equal(sc.MSG.empty(), 'That move slot is empty.');
  assert.equal(sc.MSG.cooling(1.3), 'That move is still recharging (1.3s).');
});

test('valid cast dispatches once and clamps aim', () => {
  const { world, me, calls } = mkWorld();
  parent.input(world, me, { op: 'cast', slot: 2, aim: 99 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], me);
  assert.equal(calls[0][1], 2);
  assert.equal(me.aim, 7);
  parent.input(world, me, { op: 'cast', slot: 0, aim: -99 });
  assert.equal(calls.length, 2);
  assert.equal(me.aim, -7);
  parent.input(world, me, { op: 'cast', slot: 2, aim: 3 });
  assert.equal(me.aim, 3);
  parent.input(world, me, { op: 'cast', slot: 2, aim: 'x' });
  assert.equal(me.aim, 3);
  assert.equal(calls.length, 4);
});

test('blocked and out-of-range attempts reject with the same messages', () => {
  const cases = [
    [{ op: 'cast', slot: 4 }, {}, 'Invalid move slot.'],
    [{ op: 'cast', slot: 1.5 }, {}, 'Invalid move slot.'],
    [{ op: 'cast', slot: 1 }, {}, 'That move slot is empty.'],
    [{ op: 'cast', slot: 2 }, { me: { stun: 1 } }, 'You cannot use a move right now.'],
    [{ op: 'cast', slot: 2 }, { me: { status: 'sleep' } }, 'You cannot use a move right now.'],
    [{ op: 'cast', slot: 2 }, { over: true }, 'You cannot use a move right now.'],
    [{ op: 'cast', slot: 2 }, { mode: 'br' }, 'You cannot use a move right now.'],
    [{ op: 'cast', slot: 2 }, { me: { duel: 1 } }, 'You cannot use a move right now.'],
    [{ op: 'cast', slot: 2, aim: 5 }, { me: { cd: [0, 0, 1.23, 0] } }, 'That move is still recharging (1.3s).'],
    [{ op: 'cast', slot: 2, aim: 5 }, { useMove: 'nope' }, 'That move slot is empty.', 5],
    [{ op: 'cast', slot: 2, aim: 5 }, { me: { cd: null } }, 'That move slot is empty.', 5],
  ];
  for (const [msg, over, expected, aim] of cases) {
    const { world, me, calls } = mkWorld(over);
    parent.input(world, me, msg);
    assert.equal(calls.length, 0, expected);
    assert.deepEqual(world.fx, [{ k: 'txt', id: 1, s: expected }]);
    assert.equal(me.aim, aim);
  }
});

test('invalid world, message and caster are silent no-ops', () => {
  for (const [w, p, msg] of [
    [null, { id: 1 }, { op: 'cast', slot: 0 }],
    [[], { id: 1 }, { op: 'cast', slot: 0 }],
    [{ fx: [], useMove() {} }, { id: 1, cd: {}, moves: ['a'] }, null],
    [
      { fx: [], useMove() {} },
      { id: 1, cd: {}, moves: ['a'] },
      { op: 'use', slot: 0 },
    ],
    [
      { fx: [], useMove() {} },
      { id: 1, dead: true, cd: {}, moves: ['a'] },
      { op: 'cast', slot: 0 },
    ],
    [
      { fx: [], useMove() {} },
      { id: 1, bot: true, cd: {}, moves: ['a'] },
      { op: 'cast', slot: 0 },
    ],
    [
      { fx: [], useMove() {} },
      { id: null, cd: {}, moves: ['a'] },
      { op: 'cast', slot: 0 },
    ],
  ]) {
    assert.doesNotThrow(() => parent.input(w, p, msg));
    if (w && Array.isArray(w.fx)) assert.deepEqual(w.fx, []);
  }
  const stored = { id: 7, x: 0, y: 0, cd: {}, moves: ['a'] };
  const world = {
    players: new Map([[7, stored]]),
    fx: [],
    useMove() {
      this.called = true;
    },
  };
  parent.input(world, { id: 7 }, { op: 'cast', slot: 0 });
  assert.equal(world.called, true);
});

test('snapshot returns empty or sorted capped human rows', () => {
  assert.deepEqual(parent.snapshot(null), { p: {} });
  assert.deepEqual(parent.snapshot([]), { p: {} });
  assert.deepEqual(parent.snapshot({}), { p: {} });
  const players = new Map([
    [9, { id: 9, x: 0, y: 0, cd: [0.04, -2, 'abc', '0.55'], moves: ['abcdefghijklmnopqrstuvwxyz'] }],
    [2, { id: 2, x: 0, y: 0, dead: true, cd: [1, 1, 1, 1], moves: ['a', 'b', 'c', 'd'] }],
    [5, { id: 5, x: 0, y: 0 }],
    [1, { id: 1, x: 0, y: 0, cd: [1.26, 2.34, 0, 0.06], moves: ['tackle', '', null, 'ember'] }],
    [3, { id: 3, x: 0, y: 0, bot: true, cd: [], moves: [] }],
    [4, { id: 4, x: 0, y: 0, npc: true, cd: [], moves: [] }],
    [6, { id: 6, x: 0, y: 0, wild: true, cd: [], moves: [] }],
    [8, { id: 8, x: 0, y: 0, moves: ['', '', '', ''] }],
  ]);
  const snap = parent.snapshot({ players });
  assert.deepEqual(Object.keys(snap.p), ['1', '5', '8', '9']);
  assert.deepEqual(snap.p[1], { cd: [1.3, 2.3, 0, 0.1], mv: ['tackle', '', '', 'ember'] });
  assert.deepEqual(snap.p[5], { cd: [0, 0, 0, 0], mv: ['', '', '', ''] });
  assert.deepEqual(snap.p[9], { cd: [0, 0, 0, 0.6], mv: ['abcdefghijklmnop', '', '', ''] });
  const many = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, x: 0, y: 0 }));
  assert.equal(Object.keys(parent.snapshot({ players: many }).p).length, 8);
  const obj = { players: { a: { id: 3, x: 0, y: 0 }, b: { id: 2, x: 0, y: 0 } } };
  assert.deepEqual(Object.keys(parent.snapshot(obj).p), ['2', '3']);
  const arr = parent.snapshot({
    players: [
      { id: 12, x: 0, y: 0 },
      { id: 11, x: 0, y: 0 },
    ],
  });
  assert.deepEqual(Object.keys(arr.p), ['11', '12']);
});

test('range partition: each original slice has one owner and parts never import parent', () => {
  const v = part('validate');
  const g = part('gate');
  const a = part('apply');
  const s = part('snapshot');
  const p = read('slot-cast.js');
  assert.match(v, /^const MAX_ROWS = 8;$/m);
  assert.match(v, /^function validCaster\(me\) \{$/m);
  assert.doesNotMatch(v, /function worldEnded|function dispatchCast|export function input|export function snapshot/);
  assert.match(g, /^function worldEnded\(world\) \{$/m);
  assert.match(g, /^function rejectDelegate\(world, me\) \{$/m);
  assert.doesNotMatch(g, /function dispatchCast|export function input|export function snapshot|SLOT_CAST/);
  assert.match(a, /^function dispatchCast\(world, me, msg\) \{$/m);
  assert.match(a, /^export function input\(world, p, msg\) \{$/m);
  assert.doesNotMatch(a, /export function snapshot|function validCaster|function worldEnded/);
  assert.match(s, /^export function snapshot\(world\) \{$/m);
  assert.match(s, /return \{ p: out \};/);
  assert.doesNotMatch(s, /function dispatchCast|export function input|SLOT_CAST/);
  assert.match(p, /^\/\/ slot-cast: direct server-authoritative action-slot casting\.$/m);
  assert.match(p, /^export const SLOT_CAST = Object\.freeze\(\{$/m);
  assert.match(p, /id: 'slot-cast'/);
  assert.doesNotMatch(p, /function dispatchCast|function validCaster|function worldEnded|function rejectSlot/);
  const all = v + g + a + s + p;
  for (const decl of [
    'const MAX_ROWS = 8;',
    'function validCaster(me)',
    'function rejectBlocked(world, me)',
    'function dispatchCast(world, me, msg)',
    'export function input(world, p, msg)',
    'export function snapshot(world)',
    'export const SLOT_CAST = Object.freeze(',
  ]) {
    assert.equal(count(all, decl), 1, decl);
  }
  assert.doesNotMatch(v, /^import /m);
  assert.equal(count(g, "from './validate.js'"), 1);
  assert.equal(count(g, 'import '), 1);
  assert.equal(count(a, "from './validate.js'"), 1);
  assert.equal(count(a, "from './gate.js'"), 1);
  assert.equal(count(s, "from './validate.js'"), 1);
  assert.doesNotMatch(g + a + s + v, /from '\.\.\/\.\.\/slot-cast\.js'|from '\.\.\/slot-cast\.js'/);
});
