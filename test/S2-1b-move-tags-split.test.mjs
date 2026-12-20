import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import moveTags, * as moveTagsNs from '../shared/features/move-tags.js';

const { HUMANS_MAX, SLOTS, TYPE_MAX, TUTOR_CACHE_MAX, buildTutorSet, tagMove, snapshot } = moveTagsNs;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const SOURCE = {
  tutor: read('shared/features/parts/move-tags/tutor.js'),
  row: read('shared/features/parts/move-tags/row.js'),
  snapshot: read('shared/features/parts/move-tags/snapshot.js'),
  parent: read('shared/features/move-tags.js'),
};
const OWNED = {
  tutor:
    `HUMANS_MAX SLOTS TYPE_MAX TUTOR_CACHE_MAX SLOT_INDEX EMPTY_MOVES GLOBAL_TUTOR_CACHE WORLD_STATE isObject isNonEmptyString copyTypes collectTypeNames sortTypeNames typeKey hasTutorRows tutorRowsFor eachTutorRow addTypeTutorIds addTutorIds cacheHit evictOldest cacheStore buildTutorSetIn buildTutorSet lookupMove moveTypeOf formatTypeLabel moveTypeIncludes ownTypeFlag tutorFlag emptyRow buildRow tagMove`.split(
      ' ',
    ),
  row: `worldState worldTutorSet moveTable isPlayerRecord isActivePlayer isLivingHuman numericId compareHumans sortedByNumericId capList collectHumans activeMoves playerTypeList slotMoveId rowForSlot eachSlot buildRows emptyFragment playersOf putPlayerRows fragmentFor`.split(
    ' ',
  ),
  snapshot: ['snapshot'],
};

test('parent keeps default id, hook shape and exactly seven named exports', () => {
  assert.deepEqual(
    Object.keys(moveTagsNs)
      .sort()
      .filter(k => k !== 'default'),
    ['HUMANS_MAX', 'SLOTS', 'TUTOR_CACHE_MAX', 'TYPE_MAX', 'buildTutorSet', 'snapshot', 'tagMove'],
  );
  assert.equal(moveTags.id, 'move-tags');
  assert.equal(moveTags.on, true);
  assert.equal(moveTags.snapshot, snapshot);
  assert.deepEqual(Object.keys(moveTags).sort(), ['id', 'on', 'snapshot']);
});

test('caps, tutor cache keys and per-slot tag rows stay intact', () => {
  assert.deepEqual([HUMANS_MAX, SLOTS, TYPE_MAX, TUTOR_CACHE_MAX], [4, 4, 10, 32]);
  const first = buildTutorSet(['water', 'fire']);
  const second = buildTutorSet(['fire', 'water']);
  assert.ok(first instanceof Set);
  assert.equal(first, second);
  assert.equal(buildTutorSet(['not-a-type', '__proto__', 'constructor', 'toString']).size, 0);
  const moves = { flamethrower: { t: 'fire' }, growl: { t: 'normal' } };
  const tutor = new Set(['flamethrower']);
  assert.deepEqual(tagMove(['fire'], 'flamethrower', moves, tutor), [1, 1, 'fire']);
  assert.deepEqual(tagMove(['water'], 'growl', moves, tutor), [0, 0, 'normal']);
  assert.deepEqual(tagMove(['fire'], 'missing', moves, tutor), [0, 0, '']);
  assert.deepEqual(tagMove(['fire'], '', moves, tutor), [0, 0, '']);
  assert.deepEqual(tagMove(['x'], 'long', { long: { t: 'abcdefghijklmnop' } }, null), [0, 0, 'abcdefghij']);
});

test('snapshot returns sorted capped rows for living humans and stays pure', () => {
  const moves = { a: { t: 'fire' }, b: { t: 'normal' }, c: { t: 'water' }, d: { t: 'grass' }, e: { t: 'electric' } };
  const players = new Map([
    ['p9', { id: 9, types: ['fire'], moves: ['a', 'b'] }],
    ['p2', { id: 2, types: ['water'], moves: ['c'] }],
    ['p7', { id: 7, types: ['fire', 'water'], moves: ['a', 'b', 'c', 'd', 'e'] }],
    ['p4', { id: 4, types: [], moves: [] }],
    ['p1', { id: 1, types: ['normal'], moves: ['b', 'a'] }],
    ['dead', { id: 3, types: ['fire'], moves: ['a'], dead: true }],
    ['bot', { id: 5, types: ['fire'], moves: ['a'], bot: true }],
    ['npc', { id: 6, types: ['fire'], moves: ['a'], npc: true }],
    ['wild', { id: 8, types: ['fire'], moves: ['a'], wild: true }],
  ]);
  const world = { players, d: { moves } };
  const movesBefore = JSON.stringify(moves);
  const playersBefore = JSON.stringify([...players.entries()]);
  const result = snapshot(world);
  const byId = new Map([...players.values()].map(p => [p.id, p]));
  const expected = {};
  for (const id of [1, 2, 4, 7]) {
    const q = byId.get(id);
    const types = q.types.slice();
    const tutor = buildTutorSet(types);
    expected[String(id)] = [0, 1, 2, 3].map(i => tagMove(types, q.moves[i], moves, tutor));
  }
  assert.deepEqual(result, { p: expected });
  assert.deepEqual(Object.keys(result.p), ['1', '2', '4', '7']);
  for (const rows of Object.values(result.p)) {
    assert.equal(rows.length, SLOTS);
    for (const row of rows) {
      assert.equal(row.length, 3);
      assert.deepEqual(
        row.map(v => typeof v),
        ['number', 'number', 'string'],
      );
    }
  }
  assert.equal(JSON.stringify(moves), movesBefore);
  assert.equal(JSON.stringify([...players.entries()]), playersBefore);
});

test('snapshot returns empty fragment for empty, fake and throwing worlds', () => {
  const brokenPlayers = {};
  Object.defineProperty(brokenPlayers, 'players', {
    get() {
      throw new Error('players failed');
    },
  });
  const brokenMoves = { players: new Map([['x', { id: 1, types: [], moves: [] }]]) };
  Object.defineProperty(brokenMoves, 'd', {
    get() {
      throw new Error('moves failed');
    },
  });
  const worlds = [undefined, null, {}, { players: {} }, { players: new Map() }, brokenPlayers, brokenMoves];
  for (const world of worlds) assert.deepEqual(snapshot(world), { p: {} });
});

test('parts preserve original range ownership and never import parent', () => {
  const decl = name => new RegExp(`(?:function|const|let|class)\\s+${name}\\b`);
  const partNames = ['tutor', 'row', 'snapshot'];
  for (const [owner, names] of Object.entries(OWNED)) {
    for (const name of names) {
      const re = decl(name);
      assert.match(SOURCE[owner], re, `${name} must be declared in ${owner}.js`);
      for (const other of partNames) {
        if (other !== owner) assert.doesNotMatch(SOURCE[other], re, `${name} duplicated in ${other}.js`);
      }
      assert.doesNotMatch(SOURCE.parent, re, `${name} redeclared in parent`);
    }
  }
  for (const name of partNames) assert.doesNotMatch(SOURCE[name], /move-tags\.js/);
  assert.match(SOURCE.parent, /export default \{ id: 'move-tags', on: true, snapshot \};/);
  assert.match(SOURCE.snapshot, /export function snapshot\(world, _p = null\)/);
  assert.doesNotMatch(SOURCE.snapshot, /export default/);
  assert.ok(SOURCE.tutor.indexOf('function buildTutorSet(') < SOURCE.tutor.indexOf('function lookupMove('));
  assert.ok(SOURCE.row.indexOf('function worldState(') < SOURCE.row.indexOf('function moveTable('));
});
