import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as pact from '../shared/features/parts/rival-pact/pact.js';
import { stateOf } from '../shared/features/parts/rival-pact/model.js';

const { recordDuel, input, snapshot, init } = pact;
const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'shared', 'features');
const PACT = readFileSync(join(root, 'parts', 'rival-pact', 'pact.js'), 'utf8');

// Pre-split rival-pact.js lines 223-339, kept verbatim as the movement oracle.
const OLD_SLICE = `/**
 * Apply one successful duel to the rivalry table, payout rematches and emit
 * personal lines plus the periodic positioned feed. No clear winner means no
 * record; pair rows always keep the lower id in \`a\`.
 */
function recordDuel(world, st, p, q, beforeP, beforeQ) {
  if (!world || !st || !human(p) || !human(q) || p.id === q.id) return;

  const pWon = (p.friendlyWins || 0) > beforeP;
  const qWon = (q.friendlyWins || 0) > beforeQ;
  if (!pWon && !qWon) return;

  const winner = pWon ? p : q;
  const a = Math.min(p.id, q.id);
  const b = Math.max(p.id, q.id);
  const pair = nextPair(st, a, b, winner.id, world.time);

  if (pair.meets === 1) {
    announceFirst(world, p, q, pair);
    return;
  }

  const bond = RIVAL.rematchBond;
  const exp = payRematch(world, winner, bond);
  announceRematch(world, p, q, pair, bond, exp);
  if (shouldFeed(pair)) pushDuelFeed(world, p, q, pair);
}

/**
 * Handle the \`head\` request: report the player's most-played rivalry.
 * Only the player currently stored in \`world.players\` may act.
 */
function input(world, p, msg) {
  const me = p ? getPlayer(world, p.id) : null;
  if (!me || me !== p) return;
  if (!msg || msg.op !== 'head') return;

  if (!human(me)) {
    pushTxt(world, me.id, MSG.bad());
    return;
  }

  const st = stateOf(world);
  if (!st || st.pairs.size === 0) {
    pushTxt(world, me.id, MSG.none());
    return;
  }

  let found = null;
  for (const entry of sortedPairs(st)) {
    const pair = entry[1];
    if (pair.a === me.id || pair.b === me.id) {
      found = pair;
      break;
    }
  }
  if (!found) {
    pushTxt(world, me.id, MSG.none());
    return;
  }

  const otherId = otherIdFor(found, me.id);
  const other = getPlayer(world, otherId);
  const otherName = clipName(other && other.name, otherId);
  const wins = winsFor(found, me.id);
  const losses = found.meets - wins;
  pushTxt(world, me.id, MSG.head(otherName, wins, losses));
}

/**
 * Return the top rivalry pairs as \`{ r: [[a, b, meets, winsA, winsB], ...] }\`.
 * Pairs are ordered by meetings, recency and key, capped at \`pairCap\`, and an
 * empty table yields \`undefined\`.
 */
function snapshot(world) {
  const st = stateOf(world);
  if (!st || st.pairs.size === 0) return undefined;
  const rows = sortedPairs(st)
    .slice(0, RIVAL.pairCap)
    .map(entry => {
      const pair = entry[1];
      return [pair.a, pair.b, pair.meets, pair.winsA, pair.winsB];
    });
  if (!rows.length) return undefined;
  return { r: rows };
}

/**
 * Install the one-time duel wrapper and ensure per-world state exists.
 * A missing \`friendlyDuelWith\` leaves the feature inert without error.
 */
function init(world) {
  const st = stateOf(world);
  if (!st || st.wrapped) return;
  if (typeof world.friendlyDuelWith !== 'function') return;

  const origDuel = world.friendlyDuelWith;
  const wrapped = function (p, id) {
    const q = getPlayer(this, id);
    const beforeP = (p && p.friendlyWins) || 0;
    const beforeQ = (q && q.friendlyWins) || 0;
    const res = origDuel.call(this, p, id);
    if (res === true) {
      try {
        recordDuel(this, st, p, q, beforeP, beforeQ);
      } catch {}
    }
    return res;
  };

  st.wrapped = true;
  try {
    world.friendlyDuelWith = wrapped;
  } catch {
    st.wrapped = false;
  }
}`;

const flat = s => s.replace(/\s+/g, '').replace(/[(),;]/g, '');
const stripExport = s => s.replace(/^export /gm, '');
const human = (id, name, x = 0, y = 0) => ({ id, name, x, y });

function makeWorld(players = []) {
  return {
    time: 10,
    fx: [],
    randCalls: 0,
    gained: [],
    bonds: [],
    players: new Map(players.map(p => [p.id, p])),
    lvlChunk: () => 50,
    rand() {
      this.randCalls++;
      return 0.25;
    },
    gainBond(w, b) {
      this.bonds.push([w.id, b]);
    },
    gain(w, e) {
      this.gained.push([w.id, e]);
    },
    friendlyDuelWith(p, id) {
      const q = this.players.get(id);
      if (!q) return false;
      p.friendlyWins = (p.friendlyWins || 0) + 1;
      q.friendlyWins = q.friendlyWins || 0;
      return true;
    },
  };
}

test('moved slice equals old rival-pact.js lines 223-339 modulo added export', () => {
  const start = PACT.indexOf('/**\n * Apply one successful duel');
  assert.ok(start > 0, 'recordDuel doc present');
  assert.equal(flat(stripExport(PACT.slice(start))), flat(OLD_SLICE));
});

test('pact exports exact frozen list and imports only model/roster parts', () => {
  assert.deepEqual(Object.keys(pact).sort(), ['init', 'input', 'recordDuel', 'snapshot']);
  assert.equal(pact.default, undefined);
  assert.deepEqual(
    [...PACT.matchAll(/from\s+'([^']+)'/g)].map(m => m[1]),
    ['./model.js', './roster.js'],
  );
  assert.ok(!/from\s+'[^']*rival-pact\.js'/.test(PACT), 'never imports parent');
  const named = src => {
    const block = PACT.match(new RegExp(`import\\s*\\{([^}]+)\\}\\s*from\\s*'${src.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'`));
    assert.ok(block, `named import block from ${src}`);
    return block[1]
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .sort()
      .join(',');
  };
  assert.equal(named('./model.js'), 'MSG,RIVAL,clipName,getPlayer,human,otherIdFor,pushTxt,stateOf,winsFor');
  assert.equal(named('./roster.js'), 'announceFirst,announceRematch,nextPair,payRematch,pushDuelFeed,shouldFeed,sortedPairs');
  assert.ok(!/new WeakMap|Math\.random|Date\b|performance\b|setTimeout|setInterval|document\b/.test(PACT));
  assert.ok(!/^export\s+default/m.test(PACT), 'no default export in part');
  assert.equal((PACT.match(/st\.wrapped = true/g) || []).length, 1, 'one wrapper install site');
});

test('init installs one wrapper per world, is inert without friendlyDuelWith and resets on failure', () => {
  const world = makeWorld([human(1, 'Ash'), human(2, 'Misty')]);
  const orig = world.friendlyDuelWith;
  init(world);
  const wrapped = world.friendlyDuelWith;
  assert.notEqual(wrapped, orig);
  assert.equal(stateOf(world).wrapped, true);
  init(world);
  init(world);
  assert.equal(world.friendlyDuelWith, wrapped, 'double init keeps one wrapper');
  const inert = { players: new Map() };
  init(inert);
  assert.equal('friendlyDuelWith' in inert, false);
  assert.equal(stateOf(inert).wrapped, false);
  assert.equal(snapshot(inert), undefined);
  const readOnly = { players: new Map() };
  Object.defineProperty(readOnly, 'friendlyDuelWith', { value: () => false, writable: false, configurable: true });
  init(readOnly);
  assert.equal(stateOf(readOnly).wrapped, false);
  assert.notEqual(readOnly.friendlyDuelWith, wrapped);
  const other = makeWorld([human(1, 'Ash'), human(2, 'Misty')]);
  init(other);
  assert.notEqual(other.friendlyDuelWith, wrapped);
  assert.equal(stateOf(other).wrapped, true);
  assert.doesNotThrow(() => init(null));
});

test('wrapper returns original result, records only res === true and swallows recordDuel throws', () => {
  const q = human(1, 'Ash', 2, 3);
  const p = human(2, 'Misty', 8, 5);
  const world = makeWorld([q, p]);
  init(world);
  assert.equal(world.friendlyDuelWith(p, 1), true);
  assert.deepEqual(snapshot(world), { r: [[1, 2, 1, 0, 1]] });
  assert.deepEqual(world.fx.splice(0), [
    { k: 'txt', id: 2, s: 'Rivalry started with Ash: 1W/0L.' },
    { k: 'txt', id: 1, s: 'Rivalry started with Misty: 0W/1L.' },
  ]);
  assert.deepEqual([world.gained, world.bonds, world.randCalls], [[], [], 0]);
  world.time = 20.04;
  assert.equal(world.friendlyDuelWith(q, 2), true);
  assert.deepEqual(snapshot(world), { r: [[1, 2, 2, 1, 1]] });
  assert.deepEqual(world.fx.splice(0), [
    { k: 'txt', id: 1, s: 'Rivalry rematch vs Misty: 1W/1L (+1 bond, +25 EXP).' },
    { k: 'txt', id: 2, s: 'Rivalry rematch vs Ash: 1W/1L (+1 bond, +25 EXP).' },
    { k: 'feed', s: 'Rivalry rematch: Ash 1-1 Misty.', x: 5, y: 4 },
  ]);
  assert.deepEqual([world.bonds, world.gained, world.randCalls], [[[1, 1]], [[1, 25]], 0]);
  for (const result of [false, undefined, 'true', 1, null]) {
    const quiet = makeWorld([human(1, 'Ash'), human(2, 'Misty')]);
    quiet.friendlyDuelWith = () => result;
    init(quiet);
    assert.equal(quiet.friendlyDuelWith(quiet.players.get(1), 2), result);
    assert.equal(stateOf(quiet).pairs.size, 0, `res ${String(result)} does not record`);
  }
  const bad = makeWorld([human(1, 'Ash'), human(2, 'Misty')]);
  bad.fx = {
    push() {
      throw new Error('fx boom');
    },
  };
  init(bad);
  assert.equal(bad.friendlyDuelWith(bad.players.get(1), 2), true);
  assert.equal(stateOf(bad).pairs.size, 1, 'pair recorded before fx throw');
});

test('recordDuel first meet vs rematch vs no-winner vs same-id/non-human', () => {
  const q = human(1, 'Ash', 8, 5);
  const p = human(2, 'Misty', 2, 3);
  const world = makeWorld([q, p]);
  world.time = 12.34;
  const st = stateOf(world);
  recordDuel(world, st, p, q, 0, 0);
  assert.equal(st.pairs.size, 0, 'no friendlyWins increase means no record');
  p.friendlyWins = 1;
  recordDuel(world, st, p, q, 0, 0);
  assert.deepEqual(st.pairs.get('1-2'), { a: 1, b: 2, meets: 1, winsA: 0, winsB: 1, lastT: 12.3 });
  assert.deepEqual(
    world.fx.splice(0).map(f => [f.k, f.id, f.s]),
    [
      ['txt', 2, 'Rivalry started with Ash: 1W/0L.'],
      ['txt', 1, 'Rivalry started with Misty: 0W/1L.'],
    ],
  );
  assert.deepEqual([world.gained, world.bonds], [[], []]);
  world.time = 20.04;
  p.friendlyWins = 2;
  recordDuel(world, st, p, q, 1, 0);
  assert.deepEqual(st.pairs.get('1-2'), { a: 1, b: 2, meets: 2, winsA: 0, winsB: 2, lastT: 20 });
  assert.deepEqual(world.fx.splice(0), [
    { k: 'txt', id: 2, s: 'Rivalry rematch vs Ash: 2W/0L (+1 bond, +25 EXP).' },
    { k: 'txt', id: 1, s: 'Rivalry rematch vs Misty: 0W/2L (+1 bond, +25 EXP).' },
    { k: 'feed', s: 'Rivalry rematch: Ash 0-2 Misty.', x: 5, y: 4 },
  ]);
  assert.deepEqual([world.bonds, world.gained], [[[2, 1]], [[2, 25]]]);
  for (const [meets, feeds] of [
    [3, 1],
    [4, 0],
  ]) {
    p.friendlyWins = meets;
    recordDuel(world, st, p, q, meets - 1, 0);
    assert.equal(st.pairs.get('1-2').meets, meets);
    assert.equal(world.fx.splice(0).filter(f => f.k === 'feed').length, feeds, `meeting ${meets}`);
  }
  const snap = st.pairs.get('1-2');
  const guards = makeWorld([]);
  const st2 = { wrapped: false, pairs: new Map() };
  recordDuel(null, st2, p, q, 0, 0);
  recordDuel(guards, st2, p, p, 0, 0);
  recordDuel(guards, st2, { ...p, id: 1 }, q, 0, 0);
  recordDuel(guards, st2, { ...p, dead: true }, q, 0, 0);
  recordDuel(guards, st2, p, { ...q, bot: true }, 99, 0);
  recordDuel(guards, st2, p, null, 0, 0);
  assert.equal(st2.pairs.size, 0);
  assert.equal(st.pairs.get('1-2'), snap);
  assert.equal(guards.randCalls, 0);
});

test('input head handles non-owner, unknown op, non-human, none, top pair and missing other player', () => {
  const me = human(2, 'Misty', 0, 0);
  const other = human(1, 'Ash', 0, 0);
  const world = makeWorld([me, other]);
  input(world, { ...me }, { op: 'head' });
  input(world, null, { op: 'head' });
  input(world, me, null);
  input(world, me, { op: 'other' });
  input(world, me, { f: 'rival-pact', act: 'head' });
  assert.deepEqual(world.fx.splice(0), []);
  input(world, me, { f: 'rival-pact', op: 'head' });
  assert.deepEqual(world.fx.splice(0), [{ k: 'txt', id: 2, s: 'No rivalries yet.' }]);
  me.dead = true;
  input(world, me, { op: 'head' });
  assert.deepEqual(world.fx.splice(0), [{ k: 'txt', id: 2, s: 'Not now.' }]);
  me.dead = false;
  const st = stateOf(world);
  st.pairs.set('3-4', { a: 3, b: 4, meets: 5, winsA: 3, winsB: 2, lastT: 9 });
  input(world, me, { op: 'head' });
  assert.deepEqual(world.fx.splice(0), [{ k: 'txt', id: 2, s: 'No rivalries yet.' }]);
  st.pairs.set('1-2', { a: 1, b: 2, meets: 2, winsA: 1, winsB: 1, lastT: 5 });
  st.pairs.set('2-5', { a: 2, b: 5, meets: 3, winsA: 1, winsB: 2, lastT: 1 });
  st.pairs.set('2-6', { a: 2, b: 6, meets: 1, winsA: 0, winsB: 1, lastT: 99 });
  world.players.set(5, { id: 5, name: 'A very long trainer name' });
  input(world, me, { op: 'head' });
  assert.deepEqual(world.fx.splice(0), [{ k: 'txt', id: 2, s: 'Rival vs A very long : 1W/2L.' }]);
  world.players.delete(5);
  input(world, me, { op: 'head' });
  assert.deepEqual(world.fx.splice(0), [{ k: 'txt', id: 2, s: 'Rival vs Trainer 5: 1W/2L.' }]);
  st.pairs.delete('2-5');
  input(world, me, { op: 'head' });
  assert.deepEqual(world.fx.splice(0), [{ k: 'txt', id: 2, s: 'Rival vs Ash: 1W/1L.' }]);
  assert.equal(world.randCalls, 0);
});

test('snapshot returns undefined when empty and caps sorted rows at RIVAL.pairCap', () => {
  assert.equal(snapshot(null), undefined);
  const world = makeWorld([]);
  assert.equal(snapshot(world), undefined);
  const st = stateOf(world);
  assert.equal(snapshot(world), undefined);
  st.pairs.set('1-2', { a: 1, b: 2, meets: 2, winsA: 1, winsB: 1, lastT: 5 });
  st.pairs.set('1-3', { a: 1, b: 3, meets: 2, winsA: 0, winsB: 2, lastT: 9 });
  st.pairs.set('1-4', { a: 1, b: 4, meets: 2, winsA: 2, winsB: 0, lastT: 9 });
  st.pairs.set('1-5', { a: 1, b: 5, meets: 5, winsA: 5, winsB: 0, lastT: 1 });
  st.pairs.set('2-3', { a: 2, b: 3, meets: 2, winsA: 2, winsB: 0, lastT: 9 });
  for (let i = 0; i < 5; i++) st.pairs.set(`10-${20 + i}`, { a: 10, b: 20 + i, meets: 1, winsA: 1, winsB: 0, lastT: 50 + i });
  const snap = snapshot(world);
  assert.deepEqual(Object.keys(snap), ['r']);
  assert.deepEqual(snap, {
    r: [
      [1, 5, 5, 5, 0],
      [1, 3, 2, 0, 2],
      [1, 4, 2, 2, 0],
      [2, 3, 2, 2, 0],
      [1, 2, 2, 1, 1],
      [10, 24, 1, 1, 0],
    ],
  });
  assert.equal(st.pairs.size, 10, 'snapshot does not prune');
  assert.deepEqual([[...st.pairs.keys()][0], [...st.pairs.keys()][9], world.randCalls], ['1-2', '10-24', 0]);
});
