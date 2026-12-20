import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import feature, * as mod from '../shared/features/tourney-board.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'shared', 'features');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const parts = {
  table: read('parts/tourney-board/table.js'),
  board: read('parts/tourney-board/board.js'),
  purse: read('parts/tourney-board/purse.js'),
  hooks: read('parts/tourney-board/hooks.js'),
  parent: read('tourney-board.js'),
};

test('tourney-board partition keeps one WeakMap and acyclic part imports', () => {
  const all = Object.values(parts).join('\n');
  assert.equal((all.match(/new WeakMap\(/g) || []).length, 1);
  assert.match(parts.board, /const S = new WeakMap\(\)/);
  assert.match(parts.table, /export const WINDOW = 30/);
  assert.match(parts.table, /export const MSG = Object\.freeze/);
  assert.match(parts.board, /export function openBoard/);
  assert.match(parts.board, /export function joinBoard/);
  assert.match(parts.board, /export function cancelBoard/);
  assert.doesNotMatch(parts.board, /function resolve\b|function runLadder\b/);
  assert.match(parts.purse, /export function resolve/);
  assert.match(parts.purse, /function runLadder/);
  assert.match(parts.purse, /function awardWinner/);
  assert.doesNotMatch(parts.purse, /new WeakMap/);
  assert.match(parts.hooks, /export function init/);
  assert.match(parts.hooks, /export function tick/);
  assert.match(parts.hooks, /export function input/);
  assert.match(parts.hooks, /export function snapshot/);
  assert.doesNotMatch(parts.hooks, /new WeakMap/);
  assert.doesNotMatch(parts.parent, /new WeakMap|function (openBoard|resolve|tick)\b/);
  assert.doesNotMatch(parts.table, /from '\.\.\//);
  assert.doesNotMatch(parts.board, /from '\.\/(purse|hooks)\.js'|tourney-board\.js/);
  assert.doesNotMatch(parts.purse, /from '\.\/hooks\.js'|tourney-board\.js/);
  assert.doesNotMatch(parts.hooks, /tourney-board\.js/);
  for (const src of Object.values(parts)) {
    const code = src.replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(code, /\bMath\.random\b|new Date\b|\bDate\.now\b|\bdocument\b|\bwindow\b/);
  }
});

test('tourney-board parent export parity', () => {
  const keys = Object.keys(mod).sort();
  assert.deepEqual(keys, ['COOLDOWN', 'EXP_MUL', 'FEES', 'HIST_MAX', 'MAX_ENTRANTS', 'MIN_ENTRANTS', 'MSG', 'RANGE', 'WINDOW', 'default', 'init', 'input', 'snapshot', 'tick']);
  assert.equal(keys.length, 14);
  assert.equal(mod.WINDOW, 30);
  assert.equal(mod.RANGE, 320);
  assert.equal(mod.COOLDOWN, 60);
  assert.equal(mod.MIN_ENTRANTS, 4);
  assert.equal(mod.MAX_ENTRANTS, 8);
  assert.deepEqual(mod.FEES, [1, 2]);
  assert.equal(mod.HIST_MAX, 3);
  assert.equal(mod.EXP_MUL, 2);
  assert.equal(feature.id, 'tourney-board');
  assert.equal(feature.on, true);
  assert.equal(feature.init, mod.init);
  assert.equal(feature.tick, mod.tick);
  assert.equal(feature.input, mod.input);
  assert.equal(feature.snapshot, mod.snapshot);
  assert.equal(typeof mod.MSG.cancel(4), 'string');
});

function mkPlayer(id, name, x, y, bd) {
  return {
    id,
    name,
    x,
    y,
    bd,
    lvl: 10,
    mh: 100,
    hp: 100,
    kills: 2,
    party: [],
    wild: false,
    npc: false,
    bot: false,
    dead: false,
    duel: false,
  };
}

function mkWorld() {
  const ps = [mkPlayer(1, 'HostA', 0, 0, 10), mkPlayer(2, 'Bee', 10, 10, 5), mkPlayer(3, 'Cee', 20, 0, 5), mkPlayer(4, 'Dee', 0, 20, 5), mkPlayer(5, 'Far', 2000, 2000, 5)];
  const players = new Map(ps.map(p => [p.id, p]));
  const gained = [];
  const orbs = [];
  const world = {
    players,
    fx: [],
    seed: 12345,
    mode: 'normal',
    over: false,
    gained,
    orbs,
    lvlChunk: () => 10,
    gain: (p, amt) => gained.push([p.id, amt]),
    spawnOrb: (kind, x, y) => orbs.push([kind, x, y]),
  };
  return { world, ps, gained, orbs };
}

test('tourney-board open, join, expiry resolve and cooldown match legacy behavior', () => {
  const { world, gained, orbs } = mkWorld();
  const [host, p2, p3, p4, far] = world.players.values();
  mod.init(world);
  assert.deepEqual(mod.snapshot(world), { w: null, c: 0, h: [] });

  mod.input(world, host, { op: 'open', fee: 2 });
  assert.deepEqual(mod.snapshot(world), { w: [1, 0, 0, 30, 2, [1]], c: 0, h: [] });
  assert.deepEqual(world.fx, [
    { k: 'txt', id: 1, s: 'HostA opened a tournament board: 30 s to enter (2 bond entry).' },
    { k: 'feed', s: 'HostA opened a tournament board: 30 s to enter (2 bond entry).', x: 0, y: 0 },
  ]);

  mod.input(world, p2, { op: 'join' });
  mod.input(world, p2, { op: 'join' });
  mod.input(world, p3, { op: 'join' });
  mod.input(world, p4, { op: 'join' });
  mod.input(world, far, { op: 'join' });
  assert.equal(p2.bd, 3);
  assert.equal(p3.bd, 3);
  assert.equal(p4.bd, 3);
  assert.equal(far.bd, 5);
  assert.deepEqual(mod.snapshot(world).w, [1, 0, 0, 30, 2, [1, 2, 3, 4]]);
  assert.ok(world.fx.some(e => e.k === 'txt' && e.id === 2 && e.s === 'You are already entered in this tournament.'));
  assert.ok(world.fx.some(e => e.k === 'txt' && e.id === 5 && e.s === 'Move within 320 px of the tournament board to enter.'));

  mod.tick(world, 10);
  assert.deepEqual(mod.snapshot(world).w, [1, 0, 0, 20, 2, [1, 2, 3, 4]]);
  mod.tick(world, 20);

  const snap = mod.snapshot(world);
  assert.equal(snap.w, null);
  assert.equal(snap.c, 60);
  assert.equal(snap.h.length, 1);
  assert.deepEqual(snap.h[0].slice(1), [6, 4]);
  const winnerId = snap.h[0][0];
  const winner = world.players.get(winnerId);
  assert.equal(winner.bd, 16);
  assert.deepEqual(gained, [[winnerId, 20]]);
  assert.deepEqual(orbs, [['rare-candy', Math.round(winner.x) + 24, Math.round(winner.y) + 8]]);
  const line = `${winner.name} won the tournament, beating 4 entrants and claiming the 6 bond purse!`;
  for (const q of [host, p2, p3, p4]) {
    assert.ok(world.fx.some(e => e.k === 'txt' && e.id === q.id && e.s === line));
  }
  assert.ok(world.fx.some(e => e.k === 'feed' && e.s === `${winner.name} won the tournament and the 6 bond purse!`));

  mod.tick(world, 15);
  assert.equal(mod.snapshot(world).c, 45);
  mod.input(world, host, { op: 'open', fee: 2 });
  assert.deepEqual(world.fx[world.fx.length - 1], {
    k: 'txt',
    id: 1,
    s: 'Tournament board cooldown: 45s left.',
  });
});

test('tourney-board cancel refunds entrants and malformed or bot input is rejected', () => {
  const { world } = mkWorld();
  const [host, p2] = world.players.values();
  mod.init(world);
  mod.input(world, host, { op: 'open', fee: 1 });
  mod.input(world, p2, { op: 'join' });
  assert.equal(p2.bd, 4);
  mod.input(world, host, null);
  mod.input(world, host, { op: 'nope' });
  const bot = mkPlayer(9, 'Bot', 0, 0, 5);
  bot.bot = true;
  world.players.set(9, bot);
  mod.input(world, bot, { op: 'open', fee: 1 });
  assert.deepEqual(world.fx[world.fx.length - 1], {
    k: 'txt',
    id: 9,
    s: 'No tournament board is open.',
  });
  mod.tick(world, 30);
  assert.equal(p2.bd, 5);
  assert.deepEqual(mod.snapshot(world), { w: null, c: 60, h: [] });
  const cancelLine = 'Tournament cancelled: fewer than 4 entrants; entry bonds refunded.';
  assert.ok(world.fx.some(e => e.k === 'txt' && e.id === 2 && e.s === 'Tournament cancelled: refunded 1 bond.'));
  assert.ok(world.fx.some(e => e.k === 'feed' && e.s === cancelLine));
});
