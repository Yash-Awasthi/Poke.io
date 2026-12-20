import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as model from '../shared/features/parts/rival-pact/model.js';

const ROOT = new URL('../shared/features/', import.meta.url);
const read = rel => readFileSync(new URL(rel, ROOT), 'utf8');
const MODEL = 'parts/rival-pact/model.js';

const NAMES = ['S', 'PAIR_MAX', 'RIVAL', 'MSG', 'feed', 'isObject', 'stateOf', 'getPlayer', 'human', 'clipName', 'pushFx', 'pushTxt', 'rivalKey', 'rivalRecord', 'winsFor', 'lossesFor', 'otherIdFor'];

const stripExport = s => s.replace(/^export /gm, '');

test('moved slice equals old rival-pact lines 10-116 modulo export keywords', () => {
  const partSrc = read(MODEL);
  assert.ok(partSrc.trim().split('\n').length > 80);
  const parentSrc = read('rival-pact.js');
  const parentLines = parentSrc.split('\n');
  const slice = parentLines.slice(9, 116).join('\n');
  const hasOld = /^const S = new WeakMap\(\);$/m.test(parentLines[9] || '') && /^function otherIdFor\(pair, id\) \{$/.test(parentLines[113] || '');
  if (hasOld) {
    const norm = s =>
      stripExport(s)
        .replace(/\s+/g, '')
        .replace(/[(),;]/g, '');
    assert.equal(norm(partSrc), norm(slice));
  } else {
    assert.match(partSrc, /^export const S = new WeakMap\(\);$/m);
    assert.match(partSrc, /^export function otherIdFor\(pair, id\) \{$/m);
  }
  assert.ok(!/\bimport\b/.test(partSrc));
  assert.ok(!/\brequire\b/.test(partSrc));
  assert.ok(!/rival-pact\.js/.test(partSrc));
  assert.ok(!/world\.rand|Math\.random|Date\b|performance\b|setTimeout|setInterval|document\b/.test(partSrc));
  assert.ok(!/default\s*\{/.test(partSrc));
  assert.equal((partSrc.match(/new WeakMap\(\)/g) || []).length, 1);
});

test('exact export surface without default export', () => {
  assert.equal(NAMES.length, 17);
  assert.equal(new Set(NAMES).size, 17);
  assert.deepEqual(Object.keys(model).sort(), [...NAMES].sort());
  assert.equal(model.default, undefined);
  for (const n of NAMES) assert.ok(n in model, `missing ${n}`);
});

test('constants and message tables are frozen and exact', () => {
  assert.equal(model.PAIR_MAX, 24);
  assert.deepEqual(model.RIVAL, {
    pairCap: 6,
    nameMax: 12,
    rematchBond: 1,
    rematchExpMul: 0.5,
    feedEvery: 3,
  });
  assert.ok(Object.isFrozen(model.RIVAL));
  assert.deepEqual(Object.keys(model.RIVAL), ['pairCap', 'nameMax', 'rematchBond', 'rematchExpMul', 'feedEvery']);
  assert.ok(Object.isFrozen(model.MSG));
  assert.equal(model.MSG.bad(), 'Not now.');
  assert.equal(model.MSG.first('Ash', 2, 1), 'Rivalry started with Ash: 2W/1L.');
  assert.equal(model.MSG.rematch('Ash', 2, 1, 1, 5), 'Rivalry rematch vs Ash: 2W/1L (+1 bond, +5 EXP).');
  assert.equal(model.MSG.none(), 'No rivalries yet.');
  assert.equal(model.MSG.head('Ash', 3, 0), 'Rival vs Ash: 3W/0L.');
  assert.equal(model.feed('Ash', 'Misty', 3, 1), 'Rivalry rematch: Ash 3-1 Misty.');
});

test('isObject accepts objects and functions only', () => {
  assert.equal(model.isObject({}), true);
  assert.equal(model.isObject([]), true);
  assert.equal(
    model.isObject(() => {}),
    true,
  );
  assert.equal(model.isObject(new Map()), true);
  for (const v of [null, undefined, 0, 1, '', 'x', false, true, NaN]) {
    assert.equal(model.isObject(v), false, `expected false for ${String(v)}`);
  }
});

test('stateOf lazily creates one state per world in module S WeakMap', () => {
  assert.ok(model.S instanceof WeakMap);
  for (const bad of [null, undefined, 0, 1, '', 'w', false, NaN]) {
    assert.equal(model.stateOf(bad), null);
    assert.equal(model.S.has(bad), false);
  }
  const w1 = {};
  const w2 = {};
  assert.equal(model.S.has(w1), false);
  const st1 = model.stateOf(w1);
  assert.deepEqual(st1, { wrapped: false, pairs: new Map() });
  assert.ok(st1.pairs instanceof Map);
  assert.equal(st1.pairs.size, 0);
  assert.equal(model.S.get(w1), st1);
  assert.equal(model.stateOf(w1), st1);
  const st2 = model.stateOf(w2);
  assert.notEqual(st2, st1);
  assert.equal(model.S.get(w2), st2);
  st1.wrapped = true;
  st1.pairs.set('1-2', { a: 1, b: 2 });
  assert.equal(model.stateOf(w1).wrapped, true);
  assert.equal(model.stateOf(w1).pairs.size, 1);
  assert.equal(model.stateOf(w2).wrapped, false);
  const fn = function world() {};
  const stFn = model.stateOf(fn);
  assert.deepEqual(stFn, { wrapped: false, pairs: new Map() });
  assert.equal(model.S.get(fn), stFn);
});

test('getPlayer reads world.players.get safely', () => {
  assert.equal(model.getPlayer(null, 1), null);
  assert.equal(model.getPlayer(undefined, 1), null);
  assert.equal(model.getPlayer({}, 1), null);
  assert.equal(model.getPlayer({ players: {} }, 1), null);
  assert.equal(model.getPlayer({ players: { get: 5 } }, 1), null);
  assert.equal(model.getPlayer({ players: new Map() }, 1), null);
  const p = { id: 1, name: 'Ash' };
  assert.equal(model.getPlayer({ players: new Map([[1, p]]) }, 1), p);
  assert.equal(model.getPlayer({ players: new Map([[1, p]]) }, 2), null);
  const custom = { get: id => (id === 9 ? p : undefined) };
  assert.equal(model.getPlayer({ players: custom }, 9), p);
  assert.equal(model.getPlayer({ players: custom }, 8), null);
});

test('human matrix checks live, non-wild, non-npc, non-bot, finite id/x/y', () => {
  const base = { id: 1, x: 0, y: 0 };
  assert.equal(model.human(base), true);
  assert.equal(model.human({ ...base, name: 'Ash' }), true);
  for (const flag of ['dead', 'wild', 'npc', 'bot']) {
    assert.equal(model.human({ ...base, [flag]: true }), false, flag);
    assert.equal(model.human({ ...base, [flag]: 1 }), false, `${flag} truthy`);
    assert.equal(model.human({ ...base, [flag]: false }), true, `${flag} false`);
  }
  assert.equal(model.human(null), false);
  assert.equal(model.human(undefined), false);
  assert.equal(model.human({}), false);
  assert.equal(model.human({ id: '1', x: 0, y: 0 }), false);
  assert.equal(model.human({ id: NaN, x: 0, y: 0 }), false);
  assert.equal(model.human({ id: Infinity, x: 0, y: 0 }), false);
  assert.equal(model.human({ id: 1, x: NaN, y: 0 }), false);
  assert.equal(model.human({ id: 1, x: 0, y: Infinity }), false);
  assert.equal(model.human({ id: 1, x: 0 }), false);
  assert.equal(model.human({ id: 1, y: 0 }), false);
});

test('clipName defaults to Trainer id and truncates to RIVAL.nameMax', () => {
  assert.equal(model.clipName(undefined, 7), 'Trainer 7');
  assert.equal(model.clipName('', 7), 'Trainer 7');
  assert.equal(model.clipName(null, 12), 'Trainer 12');
  assert.equal(model.clipName(0, 5), 'Trainer 5');
  assert.equal(model.clipName(42, 1), '42');
  assert.equal(model.clipName('Ash', 1), 'Ash');
  assert.equal(model.clipName('123456789012', 1), '123456789012');
  assert.equal(model.clipName('1234567890123', 1), '123456789012');
  assert.equal(model.clipName('A very long trainer name', 1), 'A very long ');
  assert.equal(model.clipName('A very long trainer name', 1).length, model.RIVAL.nameMax);
});

test('pushFx and pushTxt tolerate missing fx and append exact payloads', () => {
  assert.doesNotThrow(() => model.pushFx(null, { k: 'x' }));
  assert.doesNotThrow(() => model.pushFx(undefined, { k: 'x' }));
  assert.doesNotThrow(() => model.pushFx({}, { k: 'x' }));
  assert.doesNotThrow(() => model.pushFx({ fx: null }, { k: 'x' }));
  assert.doesNotThrow(() => model.pushFx({ fx: { push: 3 } }, { k: 'x' }));
  const w = { fx: [] };
  model.pushFx(w, { k: 'a' });
  assert.deepEqual(w.fx, [{ k: 'a' }]);
  model.pushTxt(w, 3, 'hi');
  assert.deepEqual(w.fx, [{ k: 'a' }, { k: 'txt', id: 3, s: 'hi' }]);
  assert.equal(w.fx[1].k, 'txt');
  assert.doesNotThrow(() => model.pushTxt({}, 1, 'x'));
  assert.doesNotThrow(() => model.pushTxt(null, 1, 'x'));
});

test('rivalKey coerces to signed 32-bit ints and orders low to high', () => {
  assert.equal(model.rivalKey(3, 1), '1-3');
  assert.equal(model.rivalKey(1, 3), '1-3');
  assert.equal(model.rivalKey(4, 4), '4-4');
  assert.equal(model.rivalKey(-1, 2), '-1-2');
  assert.equal(model.rivalKey(2, -1), '-1-2');
  assert.equal(model.rivalKey(-5, -2), '-5--2');
  assert.equal(model.rivalKey(1.9, 3.2), '1-3');
  assert.equal(model.rivalKey(3.9, -2.9), '-2-3');
  assert.equal(model.rivalKey(-0.5, 0.5), '0-0');
  assert.equal(model.rivalKey('10', '2'), '2-10');
  assert.equal(model.rivalKey('3', 1), '1-3');
  assert.equal(model.rivalKey(NaN, 5), '0-5');
  assert.equal(model.rivalKey(5, undefined), '0-5');
  assert.equal(model.rivalKey(2147483648, 0), '-2147483648-0');
  assert.equal(model.rivalKey(3000000000, 1), '-1294967296-1');
  assert.equal(model.rivalKey(4294967295, 0), '-1-0');
  assert.equal(model.rivalKey(4294967296, 0), '0-0');
});

test('rivalRecord folds immutably with winner attribution', () => {
  const src = Object.freeze({ a: 1, b: 2, meets: 2, winsA: 1, winsB: 1, extra: 'x' });
  const first = model.rivalRecord(src, 1);
  assert.notEqual(first, src);
  assert.deepEqual(first, { a: 1, b: 2, meets: 3, winsA: 2, winsB: 1, extra: 'x' });
  assert.deepEqual(src, { a: 1, b: 2, meets: 2, winsA: 1, winsB: 1, extra: 'x' });
  const second = model.rivalRecord(src, 2);
  assert.deepEqual(second, { a: 1, b: 2, meets: 3, winsA: 1, winsB: 2, extra: 'x' });
  assert.deepEqual(src, { a: 1, b: 2, meets: 2, winsA: 1, winsB: 1, extra: 'x' });
  const neither = model.rivalRecord(src, 9);
  assert.deepEqual(neither, { a: 1, b: 2, meets: 3, winsA: 1, winsB: 1, extra: 'x' });
  const empty = model.rivalRecord(null, 5);
  assert.deepEqual(empty, { meets: 1, winsA: 0, winsB: 0 });
  const partial = model.rivalRecord({ a: 1, b: 2 }, 2);
  assert.deepEqual(partial, { a: 1, b: 2, meets: 1, winsA: 0, winsB: 1 });
  const undefA = model.rivalRecord({ b: 2 }, 5);
  assert.deepEqual(undefA, { b: 2, meets: 1, winsA: 0, winsB: 0 });
  let row = { a: 1, b: 2, meets: 0, winsA: 0, winsB: 0 };
  const history = [row];
  for (const winner of [2, 1, 1, 2, 2]) {
    row = model.rivalRecord(row, winner);
    history.push(row);
  }
  assert.deepEqual(row, { a: 1, b: 2, meets: 5, winsA: 2, winsB: 3 });
  assert.equal(history.length, 6);
  assert.deepEqual(history[0], { a: 1, b: 2, meets: 0, winsA: 0, winsB: 0 });
  assert.deepEqual(history[1], { a: 1, b: 2, meets: 1, winsA: 0, winsB: 1 });
  assert.notEqual(history[1], history[0]);
});

test('winsFor, lossesFor and otherIdFor read a pair row', () => {
  const pair = { a: 1, b: 2, meets: 3, winsA: 2, winsB: 1 };
  assert.equal(model.winsFor(pair, 1), 2);
  assert.equal(model.winsFor(pair, 2), 1);
  assert.equal(model.winsFor(pair, 9), 1);
  assert.equal(model.lossesFor(pair, 1), 1);
  assert.equal(model.lossesFor(pair, 2), 2);
  assert.equal(model.lossesFor(pair, 9), 2);
  assert.equal(model.otherIdFor(pair, 1), 2);
  assert.equal(model.otherIdFor(pair, 2), 1);
  assert.equal(model.otherIdFor(pair, 9), 1);
  const tied = { a: 5, b: 5, meets: 2, winsA: 1, winsB: 1 };
  assert.equal(model.winsFor(tied, 5), 1);
  assert.equal(model.lossesFor(tied, 5), 1);
  assert.equal(model.otherIdFor(tied, 5), 5);
});

test('pair key plus fold matches rival record flow for note-order ids', () => {
  const key = model.rivalKey(7, 3);
  assert.equal(key, '3-7');
  const lo = Math.min(7, 3);
  const hi = Math.max(7, 3);
  let pair = { a: lo, b: hi, meets: 0, winsA: 0, winsB: 0 };
  pair = model.rivalRecord(pair, 7);
  assert.equal(pair.meets, 1);
  assert.equal(model.winsFor(pair, hi), 1);
  assert.equal(model.winsFor(pair, lo), 0);
  assert.equal(model.lossesFor(pair, lo), 1);
  assert.equal(model.otherIdFor(pair, lo), hi);
  pair = model.rivalRecord(pair, 3);
  assert.equal(pair.meets, 2);
  assert.equal(pair.winsA, 1);
  assert.equal(pair.winsB, 1);
  assert.equal(model.lossesFor(pair, hi), 1);
  const st = model.stateOf({});
  st.pairs.set(key, pair);
  assert.deepEqual(st.pairs.get(model.rivalKey(3, 7)), pair);
});
