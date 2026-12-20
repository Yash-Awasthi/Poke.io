// P2-D-1a arena-props: deterministic seeding, O(1) blocked lookup, roll/fx shattering,
// debris cap/ttl, snapshot shape, movement/status seam parity and null-safe client drawing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import feature, { PROPS, TYPES, pass } from '../shared/features/arena-props.js';
import { World, DOT } from '../shared/sim.js';
import { WorldMovement } from '../shared/world/movement.js';
import { WorldCoreLookup } from '../shared/world/core-lookup.js';
import clientFeature from '../public/js/features/arena-props.js';

const FULL = new URL('../data/game.json', import.meta.url);
const FIXTURE = new URL('./fixtures/game.fixture.json', import.meta.url);
let data = null;
if (fs.existsSync(FULL) || fs.existsSync(FIXTURE)) {
  try {
    data = JSON.parse(fs.readFileSync(fs.existsSync(FULL) ? FULL : FIXTURE, 'utf8'));
  } catch {
    data = null;
  }
}

function fakeWorld(seed = 1, opts = {}) {
  const w = { seed, opts: { ...opts }, players: new Map(), tile: () => 0, solid: () => false };
  feature.init(w);
  return w;
}
const human = (x, y) => ({ x, y, r: 10 });
const POS = [];
for (let iy = 0; iy < 10; iy++) for (let ix = 0; ix < 10; ix++) POS.push([300 + ix * 400, 300 + iy * 400]);

function seedUntil(world, min, positions = POS) {
  let snap = feature.snapshot(world);
  for (let round = 0; round < 30 && (!snap || !snap.c || snap.c.length < min); round++) {
    for (const [x, y] of positions) {
      feature.playerTick(world, human(x, y), 0.016);
      snap = feature.snapshot(world);
      if (snap && snap.c && snap.c.length >= min) return snap;
    }
  }
  return snap;
}

function findSeeded(min, type = -1) {
  for (let seed = 1; seed < 80; seed++) {
    const world = fakeWorld(seed);
    const snap = seedUntil(world, min);
    if (!snap || !snap.c || snap.c.length < min) continue;
    if (type >= 0 && !snap.c.some(r => r[2] === type)) continue;
    return { world, snap, seed };
  }
  return null;
}

test('seeding is deterministic per seed and capped at 2 per human per tick', () => {
  let seed = 7;
  for (let i = 1; i < 80; i++) {
    const probe = fakeWorld(i);
    for (let r = 0; r < 15; r++) feature.playerTick(probe, human(300, 300), 0.016);
    const s = feature.snapshot(probe);
    if (s && s.c && s.c.length > 0) {
      seed = i;
      break;
    }
  }
  const w = fakeWorld(seed);
  feature.playerTick(w, human(300, 300), 0.016);
  const first = feature.snapshot(w);
  assert.ok(!first || first.c.length <= 2, 'at most 2 seeds per human per call');
  const a = fakeWorld(seed);
  const b = fakeWorld(seed);
  for (let i = 0; i < 15; i++) {
    feature.playerTick(a, human(300, 300), 0.016);
    feature.playerTick(b, human(300, 300), 0.016);
  }
  const sa = feature.snapshot(a);
  const sb = feature.snapshot(b);
  assert.ok(sa && sa.c.length > 0, 'seeded props near a human');
  assert.deepEqual(sa, sb);
  const off = fakeWorld(seed, { arenaProps: false });
  for (const [x, y] of POS) feature.playerTick(off, human(x, y), 0.016);
  assert.equal(feature.snapshot(off), undefined);
  const blocked = fakeWorld(7);
  blocked.solid = () => true;
  for (const [x, y] of POS) feature.playerTick(blocked, human(x, y), 0.016);
  assert.equal(feature.snapshot(blocked), undefined);
  const bots = fakeWorld(7);
  feature.playerTick(bots, { x: 300, y: 300, r: 10, bot: true }, 0.016);
  feature.playerTick(bots, { x: 300, y: 300, r: 10, dead: true }, 0.016);
  assert.equal(feature.snapshot(bots), undefined);
});

test('O(1) blocked lookup, radius edge, neighbour cells and broken prop clearing', () => {
  const found = findSeeded(1);
  assert.ok(found, 'found seeded world');
  const { world, snap } = found;
  const target =
    snap.c.find(row => {
      const px = row[0] + PROPS.radius + 3;
      const py = row[1];
      return !snap.c.some(o => o !== row && Math.hypot(o[0] - px, o[1] - py) <= PROPS.radius + 2);
    }) || snap.c[0];
  const [x, y] = target;
  assert.equal(world.featurePass('arena-props', 'blocked', { p: { r: 10 }, x, y }), true);
  const ox = x + PROPS.radius + 3;
  if (!snap.c.some(o => o !== target && Math.hypot(o[0] - ox, o[1] - y) <= PROPS.radius + 2)) {
    assert.notEqual(world.featurePass('arena-props', 'blocked', { p: { r: 10 }, x: ox, y }), true);
  }
  assert.equal(pass.call(world, 'unknown', {}), undefined);

  // A prop near the right cell edge: small entities only check their own cell, large ones check neighbours.
  let edge = null;
  for (let seed = 1; seed < 90 && !edge; seed++) {
    const w = fakeWorld(seed);
    const s = seedUntil(w, 6);
    if (!s || !s.c) continue;
    for (const row of s.c) {
      const fx = row[0] - Math.floor(row[0] / PROPS.cell) * PROPS.cell;
      const ex = row[0] + 10;
      const ey = row[1];
      const clear = !s.c.some(o => o !== row && Math.hypot(o[0] - ex, o[1] - ey) <= PROPS.radius + 2);
      if (clear && fx >= 54 && fx <= 55) {
        edge = { world: w, x: row[0], y: row[1] };
        break;
      }
    }
  }
  assert.ok(edge, 'found edge prop');
  const ex = edge.x + 10;
  assert.notEqual(Math.floor(ex / PROPS.cell), Math.floor(edge.x / PROPS.cell), 'point crosses cell boundary');
  assert.notEqual(edge.world.featurePass('arena-props', 'blocked', { p: { r: 10 }, x: ex, y: edge.y }), true);
  assert.equal(edge.world.featurePass('arena-props', 'blocked', { p: { r: 40 }, x: ex, y: edge.y }), true);
});

test('dodge roll breaks on contact only while rolling; blocked clears', () => {
  const { world, snap } = findSeeded(1);
  const target = snap.c.find(row => !snap.c.some(o => o !== row && Math.hypot(o[0] - row[0], o[1] - row[1]) <= PROPS.radius + 12)) || snap.c[0];
  const [x, y] = target;
  const before = snap.c.length;
  world.featurePass('arena-props', 'moved', { p: { r: 10, roll: 0 }, x, y });
  assert.equal(feature.snapshot(world).c.length, before, 'no break without roll');
  world.featurePass('arena-props', 'moved', { p: { r: 10, roll: 0.2 }, x, y });
  const after = feature.snapshot(world);
  assert.ok(after.c.length < before, 'roll broke a prop');
  assert.ok(!after.c.some(r => r[0] === x && r[1] === y), 'contact prop gone');
  assert.notEqual(world.featurePass('arena-props', 'blocked', { p: { r: 10 }, x, y }), true);
  assert.ok(after.d.length >= 1 && after.d.length <= PROPS.debrisMax);
});

test('fx breaks: qualifying kinds, damage cap, single delete and malformed events ignored', () => {
  const kinds = ['melee', 'aoe', 'quake', 'beam', 'boom', 'strike'];
  for (const k of kinds) {
    const { world, snap } = findSeeded(1);
    const [x, y, ty, hp] = snap.c[0];
    feature.onEvent(world, { k, x, y, r: 20 });
    const after = feature.snapshot(world);
    const row = after.c.find(r => r[0] === x && r[1] === y);
    if (hp <= 1) assert.ok(!row, k + ' broke 1-hp prop');
    else assert.equal(row[3], hp - 1, k + ' dealt 1');
    assert.equal(TYPES[ty] != null, true);
  }
  const cr = findSeeded(1, 0) || findSeeded(1, 2) || findSeeded(1);
  assert.ok(cr);
  const cw = cr.world;
  const [cx, cy, cty, chp] = cr.snap.c.find(r => r[2] === 0) || cr.snap.c[0];
  assert.ok(cty >= 0 && chp >= 1);
  const beforeSnap = feature.snapshot(cw);
  feature.onEvent(cw, { k: 'dmg', x: cx, y: cy, r: 20 });
  feature.onEvent(cw, { k: 'melee', x: NaN, y: cy, r: 20 });
  feature.onEvent(cw, { k: 'melee', x: cx, y: cy, r: Infinity });
  assert.deepEqual(feature.snapshot(cw), beforeSnap, 'non-qualifying/malformed events ignored');
  // Large radius deals 2 damage (enough to break a crate in one hit).
  if (cty === 0) {
    feature.onEvent(cw, { k: 'boom', x: cx, y: cy, r: 80 });
    assert.ok(!feature.snapshot(cw).c.some(r => r[0] === cx && r[1] === cy), 'radius > 70 deals 2');
  }

  const pod = findSeeded(1, 1);
  assert.ok(pod, 'found pod');
  const beforeRows = pod.snap.c;
  const row = beforeRows.find(r => r[2] === 1);
  const origDelete = Map.prototype.delete;
  let deletes = 0;
  Map.prototype.delete = function (key) {
    deletes++;
    return origDelete.call(this, key);
  };
  try {
    feature.onEvent(pod.world, { k: 'melee', x: row[0], y: row[1], r: 20 });
  } finally {
    Map.prototype.delete = origDelete;
  }
  const afterSnap = feature.snapshot(pod.world);
  const remaining = afterSnap ? afterSnap.c : [];
  const removed = beforeRows.filter(r => !remaining.some(a => a[0] === r[0] && a[1] === r[1])).length;
  assert.ok(removed >= 1, 'pod broken');
  assert.equal(deletes, removed, 'one Map.delete per broken prop');
  assert.ok(!remaining.some(r => r[0] === row[0] && r[1] === row[1]));
});

test('debris cap, ttl decay, snapshot sort/cap/size and world isolation', () => {
  const many = findSeeded(12);
  assert.ok(many, 'found world with props');
  const { world, snap } = many;
  const c = snap.c;
  assert.ok(c.length <= PROPS.maxSnap && c.length > 0);
  for (let i = 1; i < c.length; i++) {
    assert.ok(c[i - 1][0] < c[i][0] || (c[i - 1][0] === c[i][0] && c[i - 1][1] <= c[i][1]), 'sorted by x then y');
  }
  for (const row of c) {
    assert.equal(row.length, 4);
    assert.ok(row[2] >= 0 && row[2] <= 2);
    assert.ok(row[3] >= 1);
  }
  assert.ok(JSON.stringify(snap).length <= 2048, 'snapshot <= 2KB');

  const targets = c.slice(0, 12);
  for (const [x, y] of targets) {
    for (let i = 0; i < 3; i++) feature.onEvent(world, { k: 'strike', x, y, r: 20 });
  }
  const s1 = feature.snapshot(world);
  assert.ok(s1 && s1.d.length <= PROPS.debrisMax && s1.d.length > 0);
  for (const row of s1.d) assert.ok(row[2] >= 0 && row[2] < Math.PI * 2);
  feature.tick(world, 0.3);
  const s2 = feature.snapshot(world);
  assert.ok(s2 && s2.d.length > 0, 'debris survives half ttl');
  feature.tick(world, 0.4);
  const s3 = feature.snapshot(world);
  assert.equal(s3 ? s3.d.length : 0, 0, 'debris expires after ttl');

  const iso = findSeeded(5);
  assert.ok(iso, 'found isolated-enough world');
  const aseed = iso.seed;
  const a = fakeWorld(aseed);
  const b = fakeWorld(aseed);
  seedUntil(a, 5);
  seedUntil(b, 5);
  const sa = feature.snapshot(a);
  const sb = feature.snapshot(b);
  assert.deepEqual(sa, sb);
  const [px, py] = sa.c[0];
  feature.onEvent(a, { k: 'melee', x: px, y: py, r: 80 });
  assert.notDeepEqual(feature.snapshot(a), feature.snapshot(b), 'worlds isolated');
  assert.deepEqual(feature.snapshot(b), sb);
});

test('feature has no direct RNG, clock or DOM access', () => {
  const src = fs.readFileSync(new URL('../shared/features/arena-props.js', import.meta.url), 'utf8');
  assert.ok(!/world\.rand|Math\.random|\bDate\b|document\./.test(src));
});

test('solid seam calls featurePass first and no-pass status/moveBy stay exact', () => {
  const Lookup = WorldCoreLookup(class {});
  const sw = new Lookup();
  sw.tile = () => 0;
  const p = { r: 10 };
  assert.equal(sw.solid(p, 10, 10), false);
  const seen = [];
  sw.featurePass = (id, tag, payload) => {
    seen.push([id, tag, payload]);
    return true;
  };
  assert.equal(sw.solid(p, 10, 10), true);
  assert.deepEqual(seen, [['arena-props', 'blocked', { p, x: 10, y: 10 }]]);

  const Movement = WorldMovement(class {});
  const proto = Movement.prototype;
  const runMoveBy = handler => {
    const calls = [];
    const world = { solid: () => false, tile: () => 0 };
    if (handler) {
      world.featurePass = (id, tag, payload) => {
        calls.push([id, tag, payload]);
        return handler(id, tag, payload);
      };
    }
    const pl = { x: 500, y: 500, r: 20, roll: 0 };
    proto.moveBy.call(world, pl, 3, -2);
    return { pl, calls };
  };
  const base = runMoveBy(null);
  const noop = runMoveBy(() => undefined);
  assert.equal(base.pl.x, noop.pl.x);
  assert.equal(base.pl.y, noop.pl.y);
  assert.equal(noop.calls.length, 2);
  assert.equal(noop.calls[0][0], 'arena-props');
  assert.equal(noop.calls[0][1], 'moved');
  assert.equal(noop.calls[0][2].p, noop.calls[0][2].p);
  assert.equal(noop.calls[0][2].x, noop.pl.x);
  assert.equal(noop.calls[0][2].y, noop.pl.y);
  assert.equal(noop.calls[1][0], 'field-permits');
  assert.equal(noop.calls[1][1], 'moved');
  assert.equal(noop.calls[1][2].p, noop.calls[1][2].p);
  assert.equal(noop.calls[1][2].x, noop.pl.x);
  assert.equal(noop.calls[1][2].y, noop.pl.y);

  if (!data) return;
  const mk = handler => {
    const w = new World(data, { seed: 11, wilds: 0, events: false, story: false, trainers: false });
    if (handler) w.featurePass = handler;
    const sp = w.starters[0];
    const pl = w.addPlayer('Hero', sp, { lvl: 5 });
    pl.status = 'poison';
    pl.statusT = 10;
    pl.statusBy = null;
    pl.hp = 1000;
    pl.mh = 1000;
    w.step(pl, 0.1);
    return pl;
  };
  const plain = mk(null);
  const undef = mk(() => undefined);
  assert.ok(Math.abs(plain.statusT - 9.9) < 1e-9);
  assert.equal(undef.statusT, plain.statusT);
  assert.equal(undef.hp, plain.hp);
  const plainDrop = 1000 - plain.hp;
  const half = mk((id, tag, payload) => (id === 'status-clock' && tag === 'statusDt' && payload.dt === 0.1 ? 0.05 : undefined));
  assert.ok(Math.abs(half.statusT - 9.95) < 1e-9);
  const halfDrop = 1000 - half.hp;
  assert.ok(Math.abs(plainDrop - halfDrop - DOT.poison * 1000 * 0.05) < 1e-6);
  for (const bad of [NaN, 999]) {
    const pl = mk((id, tag) => (id === 'status-clock' && tag === 'statusDt' ? bad : undefined));
    assert.ok(Math.abs(pl.statusT - plain.statusT) < 1e-9, 'fallback/clamp for ' + bad);
    assert.ok(Math.abs(pl.hp - plain.hp) < 1e-9);
  }
  const neg = mk((id, tag) => (id === 'status-clock' && tag === 'statusDt' ? -1 : undefined));
  assert.ok(Math.abs(neg.statusT - 10) < 1e-9, 'negative clamps to zero');
  assert.equal(neg.hp, 1000);
});

test('client draw is null-safe, reads state.f fragment and falls back to drawWorld', () => {
  assert.equal(clientFeature.id, 'arena-props');
  assert.equal(clientFeature.on, true);
  assert.doesNotThrow(() => clientFeature.drawWorld(null, null, null));
  assert.doesNotThrow(() => clientFeature.drawWorld({}, {}, {}));
  assert.doesNotThrow(() => clientFeature.panel(null));
  const calls = [];
  const ctx = {
    canvas: { width: 800, height: 600 },
    save() {
      calls.push('save');
    },
    restore() {
      calls.push('restore');
    },
    beginPath() {},
    arc() {
      calls.push('arc');
    },
    fill() {
      calls.push('fill');
    },
    stroke() {},
    fillRect() {
      calls.push('rect');
    },
    strokeRect() {},
    moveTo() {},
    lineTo() {},
  };
  const f = {
    'arena-props': {
      c: [[100, 100, 0, 1], [120, 110, 1, 1], [140, 130, 2, 3], ['bad'], [200, 200, 7, 1]],
      d: [
        [100, 100, 0.5],
        [NaN, 1, 0],
      ],
    },
  };
  const state = { W: 800, H: 600, now: 100, me: { x: 120, y: 110 }, f };
  clientFeature.onSnapshot(state, f);
  clientFeature.drawUnderWorld(ctx, { x: 120, y: 110, z: 1 }, state);
  assert.ok(calls.includes('rect') && calls.includes('arc'));
  const n = calls.length;
  clientFeature.drawWorld(ctx, { x: 120, y: 110, z: 1 }, state);
  assert.equal(calls.length, n, 'drawWorld skips when drawUnderWorld already ran this frame');
  clientFeature.drawWorld(ctx, { x: 120, y: 110, z: 1 }, { ...state, now: 200 });
  assert.ok(calls.length > n, 'drawWorld draws standalone');
  assert.doesNotThrow(() => clientFeature.drawWorld(ctx, null, { f: { 'arena-props': { c: 'bad', d: null } } }));
});
