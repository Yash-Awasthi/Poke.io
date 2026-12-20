import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as roster from '../shared/features/parts/rival-pact/roster.js';

const { playerName, orderPairs, sortedPairs, prunePairs, nextPair, rematchExp, payRematch, announceFirst, announceRematch, shouldFeed, pushDuelFeed } = roster;

const NAMES = ['playerName', 'orderPairs', 'sortedPairs', 'prunePairs', 'nextPair', 'rematchExp', 'payRematch', 'announceFirst', 'announceRematch', 'shouldFeed', 'pushDuelFeed'];

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'shared', 'features');
const ROSTER = readFileSync(join(root, 'parts', 'rival-pact', 'roster.js'), 'utf8');
const PARENT = readFileSync(join(root, 'rival-pact.js'), 'utf8');

// Pre-split rival-pact.js lines 118-221, kept verbatim as the movement oracle.
const OLD_SLICE = `function playerName(world, id, p, q) {
  const inWorld = getPlayer(world, id);
  const player = inWorld || (p && p.id === id ? p : null) || (q && q.id === id ? q : null);
  return clipName(player && player.name, id);
}

function orderPairs(left, right) {
  const keyA = left[0];
  const keyB = right[0];
  const a = left[1];
  const b = right[1];
  if (b.meets !== a.meets) return b.meets - a.meets;
  if (b.lastT !== a.lastT) return b.lastT - a.lastT;
  if (keyA < keyB) return -1;
  if (keyA > keyB) return 1;
  return 0;
}

function sortedPairs(st) {
  return [...st.pairs.entries()].sort(orderPairs);
}

/**
 * Bound the pair table by dropping rows with the oldest last-duel time.
 * Ties keep insertion order because the sort is stable.
 */
function prunePairs(st) {
  if (st.pairs.size <= PAIR_MAX) return;
  const oldest = [...st.pairs.entries()].sort((left, right) => left[1].lastT - right[1].lastT);
  for (let i = 0; i < oldest.length && st.pairs.size > PAIR_MAX; i++) {
    st.pairs.delete(oldest[i][0]);
  }
}

function nextPair(st, a, b, winnerId, time) {
  const key = rivalKey(a, b);
  const prev = st.pairs.get(key);
  const pair = rivalRecord(
    {
      a,
      b,
      meets: prev ? prev.meets || 0 : 0,
      winsA: prev ? prev.winsA || 0 : 0,
      winsB: prev ? prev.winsB || 0 : 0,
    },
    winnerId
  );
  pair.lastT = Number.isFinite(time) ? Math.round(time * 10) / 10 : 0;
  st.pairs.set(key, pair);
  prunePairs(st);
  return pair;
}

function rematchExp(world, winner) {
  const chunk = typeof world.lvlChunk === 'function' ? world.lvlChunk(winner) : 50;
  const base = Number.isFinite(chunk) && chunk > 0 ? chunk : 50;
  return Math.max(1, Math.round(base * RIVAL.rematchExpMul));
}

function payRematch(world, winner, bond) {
  const exp = rematchExp(world, winner);
  if (typeof world.gainBond === 'function') world.gainBond(winner, bond);
  if (typeof world.gain === 'function') world.gain(winner, exp);
  return exp;
}

function announceFirst(world, p, q, pair) {
  const otherP = clipName(q.name, q.id);
  const otherQ = clipName(p.name, p.id);
  const winsP = winsFor(pair, p.id);
  const lossesP = lossesFor(pair, p.id);
  const winsQ = winsFor(pair, q.id);
  const lossesQ = lossesFor(pair, q.id);
  pushTxt(world, p.id, MSG.first(otherP, winsP, lossesP));
  pushTxt(world, q.id, MSG.first(otherQ, winsQ, lossesQ));
}

function announceRematch(world, p, q, pair, bond, exp) {
  const otherP = clipName(q.name, q.id);
  const otherQ = clipName(p.name, p.id);
  const winsP = winsFor(pair, p.id);
  const lossesP = lossesFor(pair, p.id);
  const winsQ = winsFor(pair, q.id);
  const lossesQ = lossesFor(pair, q.id);
  pushTxt(world, p.id, MSG.rematch(otherP, winsP, lossesP, bond, exp));
  pushTxt(world, q.id, MSG.rematch(otherQ, winsQ, lossesQ, bond, exp));
}

function shouldFeed(pair) {
  return pair.meets === 2 || pair.meets % RIVAL.feedEvery === 0;
}

function pushDuelFeed(world, p, q, pair) {
  const nameA = playerName(world, pair.a, p, q);
  const nameB = playerName(world, pair.b, p, q);
  const x = Math.round((p.x + q.x) / 2);
  const y = Math.round((p.y + q.y) / 2);
  pushFx(world, {
    k: 'feed',
    s: feed(nameA, nameB, pair.winsA, pair.winsB),
    x,
    y,
  });
}`;

const flat = s => s.replace(/\s+/g, '').replace(/[(),;]/g, '');
const stripExport = s => s.replace(/^export /gm, '');

test('moved slice equals old rival-pact.js lines 118-221 modulo added export', () => {
  const start = ROSTER.indexOf('function playerName');
  assert.ok(start > 0, 'playerName present');
  assert.equal(flat(stripExport(ROSTER.slice(start))), flat(OLD_SLICE));
});

test('roster exports exact frozen list and imports only model.js', () => {
  assert.deepEqual(Object.keys(roster).sort(), [...NAMES].sort());
  for (const name of NAMES) assert.equal(typeof roster[name], 'function', name);
  assert.deepEqual(
    [...ROSTER.matchAll(/from\s+'([^']+)'/g)].map(m => m[1]),
    ['./model.js'],
  );
  assert.ok(!/from\s+'[^']*rival-pact\.js'/.test(ROSTER), 'never imports parent');
  const block = ROSTER.match(/import\s*\{([^}]+)\}\s*from\s*'\.\/model\.js'/);
  assert.ok(block, 'named import block from model.js');
  assert.deepEqual(
    block[1]
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .sort(),
    ['RIVAL', 'MSG', 'PAIR_MAX', 'feed', 'clipName', 'pushFx', 'pushTxt', 'winsFor', 'lossesFor', 'rivalKey', 'rivalRecord', 'getPlayer'].sort(),
  );
  for (const name of ['S', 'RIVAL', 'MSG', 'PAIR_MAX', 'clipName', 'pushFx', 'pushTxt', 'winsFor', 'lossesFor', 'rivalKey', 'rivalRecord', 'getPlayer', 'feed']) {
    assert.ok(!new RegExp(`^(?:export\\s+)?(?:const|let|var|function)\\s+${name}\\b`, 'm').test(ROSTER), `${name} is not redeclared in roster.js`);
  }
  assert.ok(!/new WeakMap/.test(ROSTER), 'no new state');
  for (const name of NAMES) {
    assert.ok(!new RegExp(`^export\\s+(?:function|const)\\s+${name}\\b`, 'm').test(PARENT), `${name} is not a named export of parent`);
  }
});

test('orderPairs and sortedPairs sort by meets desc, lastT desc, key asc', () => {
  const entries = [
    ['1-2', { meets: 1, lastT: 10 }],
    ['1-3', { meets: 2, lastT: 5 }],
    ['1-4', { meets: 2, lastT: 9 }],
    ['1-5', { meets: 2, lastT: 9 }],
    ['10-2', { meets: 2, lastT: 9 }],
    ['2-3', { meets: 3, lastT: 1 }],
  ];
  const st = { pairs: new Map(entries) };
  assert.deepEqual(
    sortedPairs(st).map(([key]) => key),
    ['2-3', '1-4', '1-5', '10-2', '1-3', '1-2'],
  );
  assert.deepEqual(
    [...st.pairs.keys()],
    entries.map(([key]) => key),
    'map order untouched',
  );
  assert.equal(orderPairs(['a', { meets: 2, lastT: 4 }], ['b', { meets: 2, lastT: 4 }]), -1);
  assert.equal(orderPairs(['b', { meets: 2, lastT: 4 }], ['a', { meets: 2, lastT: 4 }]), 1);
  assert.equal(orderPairs(['a', { meets: 2, lastT: 4 }], ['a', { meets: 2, lastT: 4 }]), 0);
  assert.ok(orderPairs(['z', { meets: 1, lastT: 99 }], ['a', { meets: 2, lastT: 0 }]) > 0);
  assert.ok(orderPairs(['z', { meets: 2, lastT: 5 }], ['a', { meets: 2, lastT: 6 }]) > 0);
});

test('prunePairs caps at 24, evicts oldest lastT and keeps stable tie order', () => {
  const pairs = new Map();
  pairs.set('k0', { lastT: 5 });
  pairs.set('k1', { lastT: 3 });
  pairs.set('k2', { lastT: 3 });
  for (let i = 3; i < 26; i++) pairs.set(`k${i}`, { lastT: 100 + i });
  assert.equal(pairs.size, 26);
  prunePairs({ pairs });
  assert.equal(pairs.size, 24);
  assert.equal(pairs.has('k0'), true);
  assert.equal(pairs.has('k1'), false);
  assert.equal(pairs.has('k2'), false);
  assert.equal(pairs.has('k25'), true);

  const tied = new Map();
  tied.set('t1', { lastT: 3 });
  tied.set('t2', { lastT: 3 });
  for (let i = 3; i < 26; i++) tied.set(`t${i}`, { lastT: 100 + i });
  assert.equal(tied.size, 25);
  prunePairs({ pairs: tied });
  assert.equal(tied.size, 24);
  assert.equal(tied.has('t1'), false, 'older insertion evicted first on tie');
  assert.equal(tied.has('t2'), true);

  const atCap = new Map(Array.from({ length: 24 }, (_, i) => [`e${i}`, { lastT: 24 - i }]));
  const st = { pairs: atCap };
  prunePairs(st);
  assert.equal(atCap.size, 24);
  assert.equal(atCap.has('e23'), true);
  const small = { pairs: new Map([['a', { lastT: 1 }]]) };
  prunePairs(small);
  assert.deepEqual([...small.pairs.keys()], ['a']);
});

test('nextPair keys strictly by rivalKey, folds results, rounds lastT and prunes', () => {
  const st = { pairs: new Map() };
  const first = nextPair(st, 3, 7, 3, 12.345);
  assert.equal(st.pairs.has('3-7'), true);
  assert.deepEqual(first, { a: 3, b: 7, meets: 1, winsA: 1, winsB: 0, lastT: 12.3 });
  const second = nextPair(st, 3, 7, 7, 4.25);
  assert.deepEqual(second, { a: 3, b: 7, meets: 2, winsA: 1, winsB: 1, lastT: 4.3 });
  const third = nextPair(st, 3, 7, 3, NaN);
  assert.deepEqual(third, { a: 3, b: 7, meets: 3, winsA: 2, winsB: 1, lastT: 0 });
  assert.equal(nextPair(st, 3, 7, 7, Infinity).lastT, 0);
  assert.equal(st.pairs.size, 1);

  const full = { pairs: new Map() };
  for (let i = 0; i < 24; i++) full.pairs.set(`f-${i}`, { a: i, b: i + 1, meets: 1, winsA: 0, winsB: 0, lastT: i + 1 });
  const added = nextPair(full, 8, 9, 8, 100);
  assert.equal(full.pairs.size, 24);
  assert.equal(full.pairs.has('8-9'), true);
  assert.equal(full.pairs.has('f-0'), false, 'oldest lastT pruned');
  assert.equal(added.lastT, 100);
});

test('rematchExp uses lvlChunk with fallback 50 and half rounding', () => {
  const winner = { id: 4 };
  assert.equal(rematchExp({ lvlChunk: w => (assert.equal(w, winner), 51) }, winner), 26);
  assert.equal(rematchExp({ lvlChunk: () => 50 }, winner), 25);
  assert.equal(rematchExp({ lvlChunk: () => 1 }, winner), 1);
  assert.equal(rematchExp({ lvlChunk: () => 2 }, winner), 1);
  assert.equal(rematchExp({ lvlChunk: () => NaN }, winner), 25);
  assert.equal(rematchExp({ lvlChunk: () => 0 }, winner), 25);
  assert.equal(rematchExp({ lvlChunk: () => -10 }, winner), 25);
  assert.equal(rematchExp({ lvlChunk: 'x' }, winner), 25);
  assert.equal(rematchExp({}, winner), 25);
});

test('payRematch gains bond then exp, returns exp, guards missing helpers', () => {
  const calls = [];
  const winner = { id: 9 };
  const world = {
    lvlChunk: () => 80,
    gainBond: (w, b) => calls.push(['bond', w, b]),
    gain: (w, e) => calls.push(['exp', w, e]),
  };
  assert.equal(payRematch(world, winner, 1), 40);
  assert.deepEqual(calls, [
    ['bond', winner, 1],
    ['exp', winner, 40],
  ]);
  const bondOnly = { gainBond: (w, b) => calls.push(['bond-only', w, b]) };
  assert.equal(payRematch(bondOnly, winner, 2), 25);
  const expOnly = { lvlChunk: () => 51, gain: (w, e) => calls.push(['exp-only', w, e]) };
  assert.equal(payRematch(expOnly, winner, 2), 26);
  assert.deepEqual(calls.slice(2), [
    ['bond-only', winner, 2],
    ['exp-only', winner, 26],
  ]);
  assert.equal(payRematch({ gainBond: 1, gain: 2 }, winner, 1), 25);
  assert.equal(payRematch({}, winner, 1), 25);
});

test('shouldFeed is true at meeting 2 and every third meeting', () => {
  const expected = { 1: false, 2: true, 3: true, 5: false, 6: true, 9: true, 4: false, 12: true };
  for (const [meets, want] of Object.entries(expected)) {
    assert.equal(shouldFeed({ meets: Number(meets) }), want, `meets ${meets}`);
  }
});

test('announceFirst pushes clipped first-meet txt fx to both players', () => {
  const world = { fx: [] };
  const p = { id: 1, name: 'Ash' };
  const q = { id: 2, name: 'A very long trainer name' };
  announceFirst(world, p, q, { a: 1, b: 2, meets: 2, winsA: 2, winsB: 0 });
  assert.deepEqual(world.fx, [
    { k: 'txt', id: 1, s: 'Rivalry started with A very long : 2W/0L.' },
    { k: 'txt', id: 2, s: 'Rivalry started with Ash: 0W/2L.' },
  ]);
  const swapped = { fx: [] };
  announceFirst(swapped, { id: 2, name: 'Misty' }, { id: 1, name: 'Ash' }, { a: 1, b: 2, meets: 3, winsA: 1, winsB: 2 });
  assert.deepEqual(swapped.fx, [
    { k: 'txt', id: 2, s: 'Rivalry started with Ash: 2W/1L.' },
    { k: 'txt', id: 1, s: 'Rivalry started with Misty: 1W/2L.' },
  ]);
  announceFirst({}, p, q, { a: 1, b: 2, meets: 1, winsA: 1, winsB: 0 });
});

test('announceRematch pushes rematch txt fx with bond and exp amounts', () => {
  const world = { fx: [] };
  const p = { id: 1, name: 'Ash' };
  const q = { id: 2, name: 'Misty' };
  announceRematch(world, p, q, { a: 1, b: 2, meets: 3, winsA: 1, winsB: 2 }, 1, 26);
  assert.deepEqual(world.fx, [
    { k: 'txt', id: 1, s: 'Rivalry rematch vs Misty: 1W/2L (+1 bond, +26 EXP).' },
    { k: 'txt', id: 2, s: 'Rivalry rematch vs Ash: 2W/1L (+1 bond, +26 EXP).' },
  ]);
  announceRematch({}, p, q, { a: 1, b: 2, meets: 3, winsA: 2, winsB: 1 }, 0, 1);
});

test('playerName prefers world players, falls back to p/q, then Trainer id', () => {
  const world = { players: new Map([[1, { id: 1, name: 'World One' }]]) };
  const p = { id: 1, name: 'Local One' };
  const q = { id: 2, name: 'Longer Than Twelve' };
  assert.equal(playerName(world, 1, p, q), 'World One');
  assert.equal(playerName(world, 2, p, q), 'Longer Than ');
  assert.equal(playerName(world, 3, null, null), 'Trainer 3');
  assert.equal(playerName(null, 4, null, null), 'Trainer 4');
  assert.equal(playerName({ players: new Map() }, 5, { id: 5, name: 'Local Five' }, q), 'Local Five');
  assert.equal(playerName({}, 2, null, { id: 2, name: 'Q Name' }), 'Q Name');
});

test('pushDuelFeed pushes one feed fx at rounded midpoint with names and score', () => {
  const world = {
    fx: [],
    players: new Map([
      [1, { id: 1, name: 'Ash' }],
      [2, { id: 2, name: 'A very long trainer name' }],
    ]),
  };
  const p = { id: 1, name: 'Ignored', x: 3, y: 0 };
  const q = { id: 2, name: 'Ignored', x: 8, y: 5 };
  pushDuelFeed(world, p, q, { a: 1, b: 2, meets: 3, winsA: 2, winsB: 1 });
  assert.deepEqual(world.fx, [{ k: 'feed', s: 'Rivalry rematch: Ash 2-1 A very long .', x: 6, y: 3 }]);

  const fallback = { fx: [] };
  pushDuelFeed(fallback, { id: 2, name: 'Misty', x: 2, y: 1 }, { id: 1, name: 'Brock', x: 7, y: 2 }, { a: 1, b: 2, meets: 2, winsA: 0, winsB: 1 });
  assert.deepEqual(fallback.fx, [{ k: 'feed', s: 'Rivalry rematch: Brock 0-1 Misty.', x: 5, y: 2 }]);
  pushDuelFeed({}, p, q, { a: 1, b: 2, meets: 3, winsA: 1, winsB: 1 });
});
