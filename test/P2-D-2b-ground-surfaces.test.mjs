import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import gs, { SURF, surfaceAt, init, tick, playerTick, snapshot, onEvent } from '../shared/features/ground-surfaces.js';
import client, { drawUnderWorld, drawWorld, panel } from '../public/js/features/ground-surfaces.js';

function mkWorld(extra = {}) {
  const players = new Map();
  const log = { dmg: [], st: [], mv: [] };
  const world = {
    time: 0,
    players,
    tile: () => 1,
    damage(q, amt, by) {
      log.dmg.push([q.id, amt, by]);
    },
    applyStatus(q, ail, by) {
      log.st.push([q.id, ail, by && by.id]);
      return true;
    },
    moveBy(p, mx, my) {
      log.mv.push([p.id, mx, my]);
      p.x += mx;
      p.y += my;
    },
    ...extra,
  };
  return { world, log, players };
}

function ent(id, x = 120, y = 120, mh = 100) {
  return { id, x, y, mh, dead: false, status: null };
}

const cast = (ty, x, y, extra = {}) => ({ k: 'aoe', id: 1, ty, x, y, ...extra });

test('module identity and frozen surface table', () => {
  assert.equal(gs.id, 'ground-surfaces');
  assert.equal(gs.on, true);
  assert.equal(client.id, 'ground-surfaces');
  assert.equal(client.on, true);
  assert.equal(Object.isFrozen(SURF), true);
  assert.equal(Object.isFrozen(SURF.conduction), true);
  assert.equal(SURF.cell, 48);
  assert.equal(SURF.max, 16);
  assert.equal(SURF.conductR, 90);
  assert.equal(SURF.conduction.ail, 'paralysis');
});

test('empty world has no snapshot and null surfaceAt', () => {
  const { world } = mkWorld();
  assert.equal(snapshot(world, null), undefined);
  assert.equal(surfaceAt(world, 10, 10), null);
  assert.equal(surfaceAt(null, 10, 10), null);
});

test('cast maps type to cell, unknown type and non-cast kinds are no-ops', () => {
  const { world } = mkWorld();
  const before = Object.keys(world).length;
  onEvent(world, cast('water', 100, 100));
  const c = surfaceAt(world, 100, 100);
  assert.ok(c);
  assert.equal(Object.isFrozen(c), true);
  assert.equal(c.ty, 0);
  assert.equal(c.x, 120);
  assert.equal(c.y, 120);
  assert.equal(c.ttl, 6);
  assert.equal(c.t, 6);
  assert.equal(c.ownerId, 1);
  assert.equal(Object.keys(world).length, before);
  assert.equal(world.d, undefined);
  const w2 = mkWorld().world;
  onEvent(w2, cast('grass', 100, 100));
  assert.equal(snapshot(w2, null), undefined);
  onEvent(w2, cast('fire', 100, 100, { k: 'txt' }));
  assert.equal(snapshot(w2, null), undefined);
  onEvent(w2, { k: 'aoe', ty: 'water', x: NaN, y: 100 });
  assert.equal(snapshot(w2, null), undefined);
  onEvent(w2, null);
  assert.equal(snapshot(w2, null), undefined);
});

test('patch spreads along facing a', () => {
  const { world } = mkWorld();
  onEvent(world, cast('water', 100, 100, { a: Math.PI / 2 }));
  const snap = snapshot(world, null);
  assert.equal(snap.s.length, 2);
  assert.ok(snap.s.some(r => r[1] > 100));
});

test('water expires after 6s and snapshot disappears', () => {
  const { world } = mkWorld();
  onEvent(world, cast('water', 100, 100));
  tick(world, 3);
  const mid = snapshot(world, null);
  assert.equal(mid.s[0][3], 5);
  assert.ok(surfaceAt(world, 100, 100));
  tick(world, 3.01);
  assert.equal(surfaceAt(world, 100, 100), null);
  assert.equal(snapshot(world, null), undefined);
});

test('cell cap evicts oldest deterministically', () => {
  const { world } = mkWorld();
  for (let i = 0; i < 17; i++) {
    onEvent(world, cast('water', 30 + i * 100, 30));
  }
  const snap = snapshot(world, null);
  assert.equal(snap.s.length, 16);
  assert.equal(surfaceAt(world, 30, 30), null);
  assert.ok(surfaceAt(world, 30 + 16 * 100, 30));
});

test('fire on an ice cell converts it to water', () => {
  const { world } = mkWorld();
  onEvent(world, cast('ice', 100, 100));
  assert.equal(surfaceAt(world, 100, 100).ty, 2);
  assert.equal(surfaceAt(world, 100, 100).ttl, 7);
  onEvent(world, cast('fire', 100, 100));
  const c = surfaceAt(world, 100, 100);
  assert.equal(c.ty, 0);
  assert.equal(c.ttl, 6);
  assert.equal(c.t, 6);
  tick(world, 5);
  assert.ok(surfaceAt(world, 100, 100));
});

test('fire on plain ground stays fire with 5s ttl', () => {
  const { world } = mkWorld();
  onEvent(world, cast('fire', 100, 100));
  assert.equal(surfaceAt(world, 100, 100).ty, 1);
  assert.equal(surfaceAt(world, 100, 100).ttl, 5);
});

test('ice slide moves living humans along facing once per tick, bounded', () => {
  const { world, log, players } = mkWorld();
  onEvent(world, cast('ice', 100, 100));
  const p = ent(1, 100, 100, 80);
  p.bot = false;
  p.face = 0;
  players.set(1, p);
  playerTick(world, p, 1 / 60);
  assert.equal(log.mv.length, 1);
  assert.equal(log.mv[0][1], 1.6);
  assert.ok(Math.abs(log.mv[0][2]) < 1e-9);
  p.face = Math.PI / 2;
  playerTick(world, p, 1 / 60);
  assert.equal(log.mv.length, 2);
  assert.ok(Math.abs(log.mv[1][2] - 1.6) < 1e-9);
  playerTick(world, p, 60);
  assert.ok(Math.abs(log.mv[2][1]) <= SURF.cell / 2);
  assert.ok(Math.abs(log.mv[2][2]) <= SURF.cell / 2);
});

test('bots, wilds, dead, duelists and off-cell players do not slide', () => {
  const { world, log } = mkWorld();
  onEvent(world, cast('ice', 100, 100));
  const cases = [
    { id: 2, x: 100, y: 100, face: 0, bot: true },
    { id: 3, x: 100, y: 100, face: 0, wild: true },
    { id: 4, x: 100, y: 100, face: 0, dead: true },
    { id: 5, x: 100, y: 100, face: 0, duel: { id: 9 } },
    { id: 6, x: 500, y: 500, face: 0 },
  ];
  for (const p of cases) playerTick(world, p, 1 / 60);
  assert.equal(log.mv.length, 0);
});

test('electric cast overlapping water pulses once per conductEvery, capped, sorted by id', () => {
  const { world, log, players } = mkWorld();
  const owner = ent(1, 10, 10, 100);
  players.set(1, owner);
  onEvent(world, cast('water', 100, 100, { id: 1 }));
  for (const id of [9, 4, 2, 8, 3, 7, 5]) players.set(id, ent(id, 120, 120, 100));
  world.damage = (q, amt, by) => {
    log.dmg.push([q.id, amt, by]);
    if (q.id === 4) q.dead = true;
  };
  onEvent(world, cast('electric', 100, 100, { id: 1 }));
  assert.deepEqual(
    log.dmg.map(r => r[0]),
    [2, 3, 4, 5, 7, 8],
  );
  for (const r of log.dmg) assert.equal(r[1], 8);
  assert.deepEqual(
    log.st.map(r => r[0]),
    [2, 3, 5, 7, 8],
  );
  for (const r of log.st) assert.deepEqual(r, [r[0], 'paralysis', 1]);
  assert.equal(surfaceAt(world, 100, 100).ty, 0);
  world.time = 0.5;
  onEvent(world, cast('electric', 100, 100, { id: 1 }));
  assert.equal(log.dmg.length, 6);
  world.time = 1.1;
  onEvent(world, cast('electric', 100, 100, { id: 1 }));
  assert.equal(log.dmg.length, 12);
});

test('conduction ignores entities beyond conductR and outside living set', () => {
  const { world, log, players } = mkWorld();
  players.set(1, ent(1, 10, 10, 100));
  onEvent(world, cast('water', 100, 100, { id: 1 }));
  players.set(2, ent(2, 120 + 91, 120, 1000));
  players.set(3, ent(3, 120, 120, 3));
  onEvent(world, cast('electric', 100, 100, { id: 1 }));
  assert.deepEqual(log.dmg, [[3, 1, 1]]);
});

test('electrified entity standing on water conducts to nearby living entities', () => {
  const { world, log, players } = mkWorld();
  const src = ent(1, 100, 100, 50);
  src.status = 'paralysis';
  players.set(1, src);
  players.set(2, ent(2, 130, 120, 100));
  onEvent(world, cast('water', 100, 100, { id: 1 }));
  assert.equal(log.dmg.length, 0);
  playerTick(world, src, 1 / 60);
  assert.deepEqual(
    log.dmg.map(r => r[0]),
    [1, 2],
  );
  playerTick(world, src, 1 / 60);
  assert.equal(log.dmg.length, 2);
});

test('worlds are isolated and init resets state', () => {
  const a = mkWorld().world;
  const b = mkWorld().world;
  onEvent(a, cast('water', 100, 100));
  assert.ok(surfaceAt(a, 100, 100));
  assert.equal(surfaceAt(b, 100, 100), null);
  init(a);
  assert.equal(surfaceAt(a, 100, 100), null);
});

test('snapshot rows are sorted, capped and small', () => {
  const { world } = mkWorld();
  onEvent(world, cast('ice', 300, 100, { a: 0 }));
  onEvent(world, cast('water', 100, 300, { a: 0 }));
  onEvent(world, cast('fire', 100, 100, { a: 0 }));
  const snap = snapshot(world, null);
  assert.ok(snap.s.length <= 16);
  assert.ok(snap.s.length > 0);
  for (let i = 1; i < snap.s.length; i++) {
    const p = snap.s[i - 1],
      q = snap.s[i];
    assert.ok(p[0] < q[0] || (p[0] === q[0] && p[1] <= q[1]));
  }
  for (const row of snap.s) {
    assert.equal(row.length, 5);
    assert.ok(row[2] >= 0 && row[2] <= 3);
    assert.ok(row[3] >= 0 && row[3] <= 10);
    assert.ok(Number.isFinite(row[4]));
  }
  assert.ok(Buffer.byteLength(JSON.stringify(snap)) <= 2048);
});

test('feature sources use no RNG, Date, DOM or world.rand', () => {
  const src = readFileSync(new URL('../shared/features/ground-surfaces.js', import.meta.url), 'utf8');
  assert.equal(/Math\.random/.test(src), false);
  assert.equal(/\bDate\b/.test(src), false);
  assert.equal(/world\.rand/.test(src), false);
  assert.equal(/\bdocument\b/.test(src), false);
  const csrc = readFileSync(new URL('../public/js/features/ground-surfaces.js', import.meta.url), 'utf8');
  assert.equal(/Math\.random|\bDate\b/.test(csrc), false);
  assert.equal(/state\.send/.test(csrc), false);
});

test('client draws rows null-safely and ignores malformed rows', () => {
  const calls = { arc: 0, fill: 0, stroke: 0, save: 0, restore: 0 };
  const ctx = {
    save: () => calls.save++,
    restore: () => calls.restore++,
    beginPath: () => {},
    arc: () => calls.arc++,
    fill: () => calls.fill++,
    stroke: () => calls.stroke++,
  };
  assert.doesNotThrow(() => drawWorld(null, null, null));
  assert.doesNotThrow(() => drawWorld(ctx, null, {}));
  drawWorld(ctx, { x: 0, y: 0 }, { f: { 'ground-surfaces': { s: null } } });
  assert.equal(calls.arc, 0);
  const state = {
    f: {
      'ground-surfaces': {
        s: [
          [120, 120, 0, 5, 54],
          [200, 200, 3, 10, 54],
          ['bad', 1, 1, 1, 1],
          [1, 1, 9, 1, 1],
          [1, 1, 1],
        ],
      },
    },
  };
  drawWorld(ctx, { x: 10, y: 20 }, state);
  assert.equal(calls.arc, 2);
  assert.equal(calls.fill, 2);
  assert.equal(calls.stroke, 2);
  assert.equal(calls.save, 1);
  assert.equal(calls.restore, 1);
  assert.doesNotThrow(() => drawUnderWorld(undefined, undefined, undefined));
});

test('client panel is null-safe and tags overlay root only with rows', () => {
  assert.equal(panel(null), '');
  assert.equal(panel({}), '');
  assert.equal(panel({ f: { 'ground-surfaces': { s: [] } } }), '');
  const html = panel({ f: { 'ground-surfaces': { s: [[120, 120, 0, 5, 54]] } } });
  assert.ok(html.includes('id="feat-ground-surfaces"'));
  assert.ok(html.includes('data-feat-overlay'));
  assert.ok(html.includes('water 1'));
});
