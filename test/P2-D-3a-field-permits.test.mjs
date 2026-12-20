import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WorldCoreLookup } from '../shared/world/core-lookup.js';
import { T, TILE } from '../shared/world/util.js';
import fp, { PERMITS, LIMITS, init, pass, playerTick, input, snapshot, permitsFor } from '../shared/features/field-permits.js';

const POS = (tx, ty) => [tx * TILE + TILE / 2, ty * TILE + TILE / 2];

function makeWorld() {
  const grid = new Map();
  const World = WorldCoreLookup(class {});
  const w = new World();
  w.d = {
    moves: {
      Surf: { ty: 'water' },
      Fly: { ty: 'flying' },
      Flamethrower: { ty: 'fire' },
      Earthquake: { ty: 'ground' },
      Tackle: { ty: 'normal' },
      Mystery: { ty: 'unknown-type' },
    },
  };
  w.time = 0;
  w.rand = () => {
    throw new Error('world RNG must not be drawn');
  };
  w.players = new Map();
  w.world = { tile: (tx, ty) => (grid.has(tx + ',' + ty) ? grid.get(tx + ',' + ty) : T.GRASS) };
  w.setTile = (tx, ty, t) => grid.set(tx + ',' + ty, t);
  init(w);
  return w;
}

function makePlayer(id, extra = {}) {
  const [x, y] = POS(0, 0);
  return { id, x, y, r: 10, bot: false, wild: false, npc: false, dead: false, moves: [], party: [], ...extra };
}

function put(w, p, tx, ty) {
  const [x, y] = POS(tx, ty);
  p.x = x;
  p.y = y;
  return [x, y];
}

test('PERMITS table resolved against T and frozen', () => {
  assert.equal(fp.id, 'field-permits');
  assert.equal(fp.on, true);
  assert.ok(PERMITS.length <= 4);
  assert.ok(Object.isFrozen(PERMITS));
  const knownTiles = new Set(Object.values(T).filter(Number.isFinite));
  for (const row of PERMITS) {
    assert.ok(Object.isFrozen(row));
    assert.ok(Object.isFrozen(row.tiles));
    assert.ok(row.tiles.length > 0);
    for (const t of row.tiles) assert.ok(knownTiles.has(t));
  }
  const tys = PERMITS.map(r => r.ty).sort();
  assert.deepEqual(tys, ['fire', 'flying', 'ground', 'water']);
  const bits = PERMITS.map(r => r.bit);
  assert.equal(new Set(bits).size, PERMITS.length);
});

test('drop undefined tile constants leaves no undefined values', () => {
  for (const row of PERMITS) for (const t of row.tiles) assert.equal(typeof t, 'number');
  assert.equal(
    PERMITS.reduce((n, r) => n + r.tiles.length, 0),
    5,
  );
});

test('solid pass order: arena-props blocked wins before field-permits', () => {
  const w = makeWorld();
  w.setTile(1, 0, T.WATER);
  const p = makePlayer(1, { moves: ['Surf'] });
  const [wx, wy] = put(w, p, 1, 0);
  w.time = 0.01;
  playerTick(w, p, 0.01);
  assert.equal(w.solid(p, wx, wy), false);
  const reg = w[Symbol.for('pokeio.featurePass.handlers')];
  assert.ok(reg instanceof Map);
  reg.set('arena-props', tag => (tag === 'blocked' ? true : undefined));
  assert.equal(w.solid(p, wx, wy), true);
});

test('permit cross true only for living human with matching bit', () => {
  const w = makeWorld();
  w.setTile(1, 0, T.WATER);
  const human = makePlayer(1, { moves: ['Surf'] });
  const [wx, wy] = put(w, human, 1, 0);
  assert.equal(w.featurePass('field-permits', 'cross', { p: human, x: wx, y: wy, t: T.WATER }), true);
  assert.equal(w.solid(human, wx, wy), false);
  for (const extra of [{ bot: true }, { wild: true }, { npc: true }, { dead: true }]) {
    const q = makePlayer(2, { moves: ['Surf'], ...extra });
    assert.equal(w.featurePass('field-permits', 'cross', { p: q, x: wx, y: wy, t: T.WATER }), undefined);
    assert.equal(w.solid(q, wx, wy), true);
  }
});

test('locked water blocks as before and bad t falls through', () => {
  const w = makeWorld();
  w.setTile(1, 0, T.WATER);
  const p = makePlayer(1, { moves: ['Tackle'], party: [{ moves: ['Tackle'], hp: 5, fainted: false }] });
  const [wx, wy] = put(w, p, 1, 0);
  playerTick(w, p, 0.016);
  assert.equal(w.featurePass('field-permits', 'cross', { p, x: wx, y: wy, t: T.WATER }), undefined);
  assert.equal(w.solid(p, wx, wy), true);
  assert.equal(w.featurePass('field-permits', 'cross', { p, x: wx, y: wy, t: NaN }), undefined);
  assert.equal(w.featurePass('field-permits', 'cross', { p, x: wx, y: wy, t: 999 }), undefined);
  const sw = makePlayer(2, { moves: ['Tackle'], swim: true });
  assert.equal(w.solid(sw, wx, wy), false);
});

test('party moves collected from active and living bench', () => {
  const w = makeWorld();
  const p = makePlayer(1, { moves: [], party: [{ moves: ['Fly'], hp: 10, fainted: false }] });
  w.time = 0.01;
  playerTick(w, p, 0.016);
  assert.equal(w.featurePass('field-permits', 'cross', { p, t: T.WATER }), true);
  assert.equal(w.featurePass('field-permits', 'cross', { p, t: T.LAVA }), true);
  const q = makePlayer(2, { moves: ['Flamethrower'], party: [] });
  w.time = 0.02;
  playerTick(w, q, 0.016);
  assert.equal(w.featurePass('field-permits', 'cross', { p: q, t: T.LAVA }), true);
  assert.equal(w.featurePass('field-permits', 'cross', { p: q, t: T.WATER }), undefined);
  const g = permitsFor(w, 2);
  assert.deepEqual(g.types, ['fire']);
});

test('fainted or zero-hp party mons ignored; unknown moves ignored', () => {
  const w = makeWorld();
  const p = makePlayer(1, {
    moves: ['Mystery'],
    party: [
      { moves: ['Surf'], hp: 10, fainted: true },
      { moves: ['Fly'], hp: 0, fainted: false },
    ],
  });
  w.time = 0.01;
  playerTick(w, p, 0.016);
  assert.equal(w.featurePass('field-permits', 'cross', { p, t: T.WATER }), undefined);
  const info = permitsFor(w, 1);
  assert.equal(info.mask, 0);
  assert.deepEqual(info.types, []);
  const noHp = makePlayer(2, { party: [{ moves: ['Earthquake'], fainted: false }] });
  w.time = 0.02;
  playerTick(w, noHp, 0.016);
  assert.equal(permitsFor(w, 2).mask, PERMITS.find(r => r.ty === 'ground').bit);
});

test('moved increments crossed on tile change while standing on permitted tile', () => {
  const w = makeWorld();
  w.setTile(1, 0, T.WATER);
  const p = makePlayer(1, { moves: ['Surf'] });
  w.time = 0.01;
  playerTick(w, p, 0.016);
  const [wx, wy] = put(w, p, 1, 0);
  w.featurePass('field-permits', 'moved', { p, x: wx, y: wy });
  assert.equal(permitsFor(w, 1).crossed, 1);
  w.featurePass('field-permits', 'moved', { p, x: wx, y: wy });
  assert.equal(permitsFor(w, 1).crossed, 1);
  const [gx, gy] = put(w, p, 0, 0);
  w.featurePass('field-permits', 'moved', { p, x: gx, y: gy });
  assert.equal(permitsFor(w, 1).crossed, 1);
  const [wx2, wy2] = put(w, p, 1, 0);
  w.featurePass('field-permits', 'moved', { p, x: wx2, y: wy2 });
  assert.equal(permitsFor(w, 1).crossed, 2);
  const locked = makePlayer(2, { moves: ['Tackle'] });
  playerTick(w, locked, 0.016);
  w.featurePass('field-permits', 'moved', { p: locked, x: wx2, y: wy2 });
  assert.equal(permitsFor(w, 2).crossed, 0);
});

test('mask lazy computes on first cross without playerTick', () => {
  const w = makeWorld();
  const p = makePlayer(1, { moves: ['Surf'] });
  assert.equal(permitsFor(w, 1), null);
  assert.equal(w.featurePass('field-permits', 'cross', { p, t: T.WATER }), true);
  const info = permitsFor(w, 1);
  assert.ok(info);
  assert.deepEqual(info.types, ['water']);
});

test('mask recompute throttled at 0.25s and on party length change', () => {
  const w = makeWorld();
  const p = makePlayer(1, { moves: [] });
  w.time = 1;
  playerTick(w, p, 0.016);
  assert.equal(permitsFor(w, 1).mask, 0);
  p.moves = ['Surf'];
  w.time = 1.1;
  playerTick(w, p, 0.016);
  assert.equal(permitsFor(w, 1).mask, 0);
  w.time = 1.26;
  playerTick(w, p, 0.016);
  assert.notEqual(permitsFor(w, 1).mask, 0);
  p.party = [{ moves: ['Flamethrower'], hp: 4, fainted: false }];
  w.time = 1.27;
  playerTick(w, p, 0.016);
  assert.ok(permitsFor(w, 1).types.includes('fire'));
});

test('off disables pass and marks snapshot; on restores', () => {
  const w = makeWorld();
  const p = makePlayer(1, { moves: ['Surf'] });
  w.time = 0.01;
  playerTick(w, p, 0.016);
  assert.equal(w.featurePass('field-permits', 'cross', { p, t: T.WATER }), true);
  fp.input(w, p, { f: 'field-permits', op: 'off' });
  assert.equal(w.featurePass('field-permits', 'cross', { p, t: T.WATER }), undefined);
  const [wx, wy] = put(w, p, 1, 0);
  w.featurePass('field-permits', 'moved', { p, x: wx, y: wy });
  assert.equal(permitsFor(w, 1).crossed, 0);
  const offSnap = snapshot(w, p);
  assert.equal(offSnap.on, 0);
  assert.ok(offSnap.p['1']);
  fp.input(w, p, { f: 'field-permits', op: 'on' });
  assert.equal(w.featurePass('field-permits', 'cross', { p, t: T.WATER }), true);
  assert.equal(snapshot(w, p).on, 1);
});

test('snapshot caps 6 sorted id asc, bounded ints and size; undefined empty', () => {
  const w = makeWorld();
  const empty = makePlayer(0, { moves: ['Surf'] });
  assert.equal(snapshot(w, {}), undefined);
  const ids = [10, 2, 1, 20, 3, 7, 30, 4];
  for (const id of ids) {
    const p = makePlayer(id, { moves: ['Fly'] });
    w.players.set(id, p);
    w.time += 0.3;
    playerTick(w, p, 0.016);
    const [wx, wy] = put(w, p, 1, 0);
    w.setTile(1, 0, T.WATER);
    w.featurePass('field-permits', 'moved', { p, x: wx, y: wy });
  }
  const snap = snapshot(w, empty);
  assert.equal(snap.on, 1);
  assert.deepEqual(Object.keys(snap.p), ['1', '2', '3', '4', '7', '10']);
  for (const row of Object.values(snap.p)) {
    assert.equal(row.length, 2);
    assert.ok(Number.isInteger(row[0]) && row[0] >= 0 && row[0] <= 15);
    assert.ok(Number.isInteger(row[1]) && row[1] >= 0 && row[1] <= 999);
  }
  assert.ok(JSON.stringify(snap).length <= 2048);
  const before = JSON.stringify(snapshot(w, empty));
  snap.p['1'][0] = 99;
  assert.ok(Object.isFrozen(snap.p['1']) === false);
  assert.equal(JSON.stringify(snapshot(w, empty)), before);
  assert.ok(snapshot(w, empty).p['1'][0] <= 15);
});

test('permitsFor returns frozen copy or null', () => {
  const w = makeWorld();
  assert.equal(permitsFor(w, 99), null);
  const p = makePlayer(1, { moves: ['Surf', 'Earthquake'] });
  w.time = 0.01;
  playerTick(w, p, 0.016);
  const info = permitsFor(w, 1);
  assert.ok(Object.isFrozen(info));
  assert.ok(Object.isFrozen(info.types));
  assert.ok(Object.isFrozen(info));
  assert.deepEqual(Object.keys(info).sort(), ['crossed', 'mask', 'types']);
  assert.ok(info.types.includes('water'));
  assert.ok(info.types.includes('ground'));
  assert.throws(() => {
    'use strict';
    info.mask = 0;
  });
});

test('two worlds isolated and init resets state', () => {
  const a = makeWorld();
  const b = makeWorld();
  a.setTile(1, 0, T.WATER);
  const pa = makePlayer(1, { moves: ['Surf'] });
  const pb = makePlayer(1, { moves: ['Tackle'] });
  a.time = 0.01;
  playerTick(a, pa, 0.016);
  b.setTile(1, 0, T.WATER);
  b.time = 0.01;
  playerTick(b, pb, 0.016);
  const [wx, wy] = put(a, pa, 1, 0);
  assert.equal(a.featurePass('field-permits', 'cross', { p: pa, t: T.WATER }), true);
  assert.equal(b.featurePass('field-permits', 'cross', { p: pb, t: T.WATER }), undefined);
  assert.equal(b.solid(pb, wx, wy), true);
  input(a, pa, { op: 'off' });
  assert.equal(b.featurePass('field-permits', 'cross', { p: pb, t: T.WATER }), undefined);
  init(a);
  assert.equal(snapshot(a, pa), undefined);
  assert.equal(a.featurePass('field-permits', 'cross', { p: pa, t: T.WATER }), true);
});

test('feature source has no RNG, Date or DOM usage', () => {
  const src = readFileSync(new URL('../shared/features/field-permits.js', import.meta.url), 'utf8');
  assert.ok(!/\bMath\s*\.\s*random\b/.test(src));
  assert.ok(!/\bDate\b/.test(src));
  assert.ok(!/\bdocument\b/.test(src));
  assert.ok(!/\bwindow\b/.test(src));
  assert.ok(!/world\s*\.\s*rand\b/.test(src));
  const world = makeWorld();
  const p = makePlayer(1, { moves: ['Surf'] });
  world.time = 0.01;
  playerTick(world, p, 0.016);
  assert.equal(world.featurePass('field-permits', 'cross', { p, t: T.WATER }), true);
  assert.equal(LIMITS.recompute, 0.25);
});
