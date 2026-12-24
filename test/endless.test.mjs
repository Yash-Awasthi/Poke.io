import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as nodeModule from 'node:module';
import { EndlessMap, landSeed } from '../shared/endless.js';
import { MAP, SOLID, T, TILE, WORLD } from '../shared/map.js';
import { SoloWorld } from '../shared/solo.js';

const root = new URL('../', import.meta.url);
const data = JSON.parse(fs.readFileSync(new URL('test/fixtures/game.fixture.json', root), 'utf8'));

test('neighbouring lands agree on every tile either can see, in all directions', () => {
  const a = new EndlessMap(42);
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
  ]) {
    const b = new EndlessMap(42, dx, dy);
    for (let i = 0; i < 60; i++) {
      const tx = dx > 0 ? MAP + i : dx < 0 ? -1 - i : 3000 + i,
        ty = dy > 0 ? MAP + i : dy < 0 ? -1 - i : 3000 + i;
      assert.equal(a.tile(tx, ty), b.tile(tx - dx * MAP, ty - dy * MAP));
      assert.equal(a.biome(tx, ty), b.biome(tx - dx * MAP, ty - dy * MAP));
      assert.equal(b.tile(tx - dx * MAP - dx * 100, ty - dy * MAP - dy * 100), a.tile(tx - dx * 100, ty - dy * 100));
    }
  }
});

test('lands differ, are repeatable, and never wall the player in', () => {
  assert.equal(landSeed(7, 0, 0), 7);
  assert.notEqual(landSeed(7, 1, 0), landSeed(7, 0, 1));
  const pick = m => Array.from({ length: 400 }, (_, i) => m.tile(1000 + (i % 20), 1000 + ((i / 20) | 0))).join();
  assert.equal(pick(new EndlessMap(7, 3, -2)), pick(new EndlessMap(7, 3, -2)));
  assert.notEqual(pick(new EndlessMap(7, 3, -2)), pick(new EndlessMap(7, 4, -2)));
  const m = new EndlessMap(7);
  for (let i = 0; i < MAP; i += 97)
    for (const [x, y] of [
      [0, i],
      [MAP - 1, i],
      [i, 0],
      [i, MAP - 1],
    ])
      assert.equal(m.tile(x, y), T.PATH);
  assert.equal(SOLID.has(T.PATH), false);
});

test('a player can walk past the edge, and nobody else can', () => {
  const w = new SoloWorld(data, { seed: 5, wilds: 0 });
  const me = w.addPlayer('Red', 'charmander', { at: [TILE, 3000 * TILE] });
  for (let i = 0; i < 40; i++) w.moveBy(me, -3, 0);
  assert.ok(me.x < 0, `x=${me.x}`);
  const bot = w.addPlayer('Rival', 'squirtle', { bot: true, at: [TILE * 3, 3000 * TILE] });
  for (let i = 0; i < 40; i++) w.moveBy(bot, -3, 0);
  assert.ok(bot.x >= TILE * 3);
});

// module.registerHooks exists from Node 22.15; CI also runs Node 20, so skip there.
const registerHooks = nodeModule.registerHooks;
test('crossing keeps what the player carries, and coming back finds the same land', { skip: typeof registerHooks !== 'function' && 'needs module.registerHooks (Node 22.15+)' }, async () => {
  registerHooks({ resolve: (s, c, next) => next(s.startsWith('/shared/') ? new URL('.' + s, root).href : s, c) });
  const { Offline } = await import('../public/js/offline.js');
  const o = new Offline(data, 'Red', 'charmander', 'ffa', { seed: 11 });
  const first = o.w;
  o.w.gain(o.me, 5000);
  o.me.item = 'leftovers';
  o.me.camp = { x: 1, y: 2 };
  const { lvl, hp, exp } = o.me;
  const y = o.me.y;
  o.me.x = -5;
  assert.equal(o.cross(), true);
  assert.deepEqual(o.land, { base: 11, sx: -1, sy: 0 });
  assert.notEqual(o.w, first);
  assert.equal(o.me.x, WORLD - 5);
  assert.equal(o.me.y, y);
  assert.deepEqual([o.me.lvl, o.me.hp, o.me.exp, o.me.item, o.me.camp], [lvl, hp, exp, 'leftovers', null]);
  assert.equal(
    [...first.players.values()].some(p => p.name === 'Red' && !p.bot),
    false,
  );
  assert.equal(o.input({ ix: 1, iy: 0, aim: 0, use: -1 }), true);
  o.me.x = WORLD + 3;
  assert.equal(o.cross(), true);
  assert.equal(o.w, first);
  assert.deepEqual(o.me.camp, { x: 1, y: 2 });
  assert.equal(o.me.x, 3);
  assert.equal(o.cross(), false);
});

test('full hands leave items on the ground; V swaps once and does not loop', () => {
  const w = new SoloWorld(data, { seed: 5, wilds: 0 });
  const me = w.addPlayer('Red', 'charmander', { at: [3000 * TILE, 3000 * TILE] });
  w.spawnOrb('leftovers', me.x, me.y);
  w.pickup(me, w.heldNear(me));
  assert.equal(me.item, 'leftovers');
  w.spawnOrb('focus-sash', me.x + 5, me.y);
  const sash = w.heldNear(me);
  w.pickup(me, sash);
  assert.equal(me.item, 'leftovers');
  assert.ok(w.orbs.has(sash.id));
  assert.equal(w.swapHeld(me), true);
  assert.equal(me.item, 'focus-sash');
  assert.equal(w.heldNear(me).k, 'leftovers');
  for (let i = 0; i < 30; i++) w.tick(1 / 30);
  assert.equal(me.item, 'focus-sash');
});
