import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { profileFor } from '../shared/aiProfiles.js';
import aimModel, { ID, AIM, MAX_ROWS, aimFor, init, playerTick, tick, telegraphFor, snapshot } from '../shared/features/aim-model.js';
import * as tmRead from '../shared/features/parts/threat-marker/read.js';
import { LOCK_MAX, ROW_EXTRA, extraTenths } from '../shared/features/parts/threat-marker/read.js';
import { threatRow, snapshot as threatSnapshot, init as threatInit } from '../shared/features/parts/threat-marker/scan.js';
import * as client from '../public/js/features/threat-marker.js';

const AIM_SRC = fileURLToPath(new URL('../shared/features/aim-model.js', import.meta.url));

function makeWorld(time = 10) {
  return { time, tile: 0, inZone: () => true, players: new Map() };
}

function addHuman(world, id, patch = {}) {
  const p = { id, name: 'H' + id, bot: false, wild: false, boss: false, npc: null, x: 0, y: 0, hp: 100, mh: 100, dead: false, ...patch };
  world.players.set(id, p);
  return p;
}

function addBot(world, id, patch = {}) {
  const b = { id, name: 'B' + id, bot: true, wild: false, boss: false, npc: { kind: 'gym' }, x: 100, y: 0, hp: 40, mh: 40, lvl: 10, tier: 'normal', dead: false, ...patch };
  world.players.set(id, b);
  return b;
}

function bytes(v) {
  return Buffer.byteLength(JSON.stringify(v), 'utf8');
}

function mockCtx() {
  const calls = { arc: [], stroke: 0 };
  return {
    calls,
    canvas: { width: 800, height: 600 },
    save() {},
    restore() {},
    beginPath() {},
    arc(x, y, r, a0, a1) {
      calls.arc.push([x, y, r, a0, a1]);
    },
    moveTo() {},
    lineTo() {},
    closePath() {},
    stroke() {
      calls.stroke++;
    },
    fill() {},
    strokeText() {},
    fillText() {},
    strokeRect() {},
    fillRect() {},
  };
}

test('aim-model identity and frozen curve constants', () => {
  assert.equal(aimModel.id, ID);
  assert.equal(ID, 'aim-model');
  assert.equal(aimModel.on, true);
  assert.deepEqual(AIM, { range: 600, lockBase: 0.55, lockPerLvl: 0.01, errBase: 0.12, errPerLvl: 0.006, windMax: 0.5 });
  assert.equal(Object.isFrozen(AIM), true);
  assert.equal(MAX_ROWS, 8);
  assert.equal(typeof aimModel.tick, 'function');
  assert.equal(typeof aimModel.playerTick, 'function');
  assert.equal(typeof aimModel.snapshot, 'function');
});

test('aimFor is finite, deterministic, monotonic in level and distance, and ace beats easy', () => {
  const world = makeWorld();
  const target = { id: 1, x: 0, y: 0 };
  const bot = (tier, lvl, x = 0) => ({ id: 2, tier, lvl, x, y: 0 });
  for (const tier of ['easy', 'normal', 'hard', 'ace']) {
    let prevLock = -1;
    for (const lvl of [1, 10, 50, 100]) {
      const a = aimFor(world, bot(tier, lvl), target);
      for (const k of ['err', 'lock', 'lead', 'wind']) {
        assert.equal(Number.isFinite(a[k]), true, `${tier} lvl ${lvl} ${k}`);
      }
      assert.ok(a.lock >= prevLock, `${tier} lock grows with lvl`);
      prevLock = a.lock;
      assert.deepEqual(aimFor(world, bot(tier, lvl), target), a);
      const prof = profileFor(tier);
      const b = bot(tier, lvl);
      const d = Math.hypot(b.x - target.x, b.y - target.y);
      const expErr = Math.min(0.5, Math.max(0, AIM.errBase * prof.aim + (AIM.errPerLvl * d) / 600));
      const expLock = Math.min(2, Math.max(0.1, AIM.lockBase + AIM.lockPerLvl * lvl + prof.telegraph));
      const expWind = Math.min(AIM.windMax, Math.max(0, expLock * 0.6));
      assert.ok(Math.abs(a.err - expErr) < 1e-12);
      assert.ok(Math.abs(a.lock - expLock) < 1e-12);
      assert.ok(Math.abs(a.wind - expWind) < 1e-12);
      assert.equal(a.lead, prof.lead);
    }
  }
  const easy = aimFor(world, bot('easy', 20, 0), target);
  const ace = aimFor(world, bot('ace', 20, 0), target);
  assert.ok(ace.err < easy.err, 'ace smaller error');
  assert.ok(ace.lock < easy.lock, 'ace earlier lock');
  const near = aimFor(world, bot('normal', 20, 0), target);
  const far = aimFor(world, bot('normal', 20, 600), target);
  assert.ok(far.err > near.err, 'distance widens error');
  assert.ok(near.lock === far.lock, 'lock independent of distance');
  const missing = aimFor(world, null, null);
  for (const k of ['err', 'lock', 'lead', 'wind']) assert.equal(Number.isFinite(missing[k]), true);
});

test('aim-model source has no RNG, clock, DOM or ace-tier/AI world imports', () => {
  const src = readFileSync(AIM_SRC, 'utf8');
  assert.equal(/Math\.random|Date\.now|new Date|document\.|window\.|\.roll\(/.test(src), false);
  assert.equal(/features\/ace-tier|world\/ai-|shared\/world\//.test(src), false);
  assert.equal(/from ['"][^'"]*ace-tier/.test(src), false);
  const imports = src.match(/^import .*$/gm) || [];
  assert.deepEqual(imports, ["import { profileFor } from '../aiProfiles.js';"]);
  const orig = Math.random;
  Math.random = () => {
    throw new Error('rng drawn');
  };
  try {
    const world = makeWorld();
    const h = addHuman(world, 1);
    addBot(world, 2, { tier: 'ace', lvl: 30 });
    init(world);
    tick(world, 0.016);
    playerTick(world, h, 0.016);
    const a = snapshot(world, h);
    assert.deepEqual(a, snapshot(world, h));
  } finally {
    Math.random = orig;
  }
});

test('telegraphFor tracks near hostile bots with frozen copy, expiry, nearest human and no mutation', () => {
  const world = makeWorld(12.5);
  const h = addHuman(world, 1);
  addHuman(world, 9, { dead: true });
  const gym = addBot(world, 5, { tier: 'easy', lvl: 10, x: 100, y: 0 });
  const ace = addBot(world, 2, { tier: 'ace', lvl: 10, x: 0, y: 200, npc: { kind: 'league' } });
  addBot(world, 3, { wild: true, x: 50, y: 0 });
  addBot(world, 4, { dead: true, x: 50, y: 0 });
  addBot(world, 6, { x: 601, y: 0 });
  const before = JSON.stringify([...world.players.values()]);
  init(world);
  assert.equal(telegraphFor(world, 5), null);
  tick(world, 0.016);
  assert.equal(JSON.stringify([...world.players.values()]), before, 'no entity mutation');
  assert.equal(telegraphFor(world, 3), null, 'wild skipped');
  assert.equal(telegraphFor(world, 4), null, 'dead skipped');
  assert.equal(telegraphFor(world, 6), null, 'out of range skipped');
  assert.equal(telegraphFor(world, 'missing'), null);
  assert.equal(telegraphFor(world, null), null);
  assert.equal(telegraphFor(null, 5), null);
  const tg = telegraphFor(world, 5);
  const a5 = aimFor(world, gym, h);
  assert.deepEqual(tg, { bot: 5, target: 1, x: 100, y: 0, lock: a5.lock, wind: a5.wind, at: 12.5 });
  assert.equal(Object.isFrozen(tg), true);
  const snap = snapshot(world, h);
  const exp5 = [5, 1, 100, 0, Math.round(a5.lock * 10), Math.round(a5.err * 100)];
  const a2 = aimFor(world, ace, h);
  const exp2 = [2, 1, 0, 200, Math.round(a2.lock * 10), Math.round(a2.err * 100)];
  assert.deepEqual(snap, { t: [exp2, exp5] });
  assert.ok(bytes(snap) <= 2048);
  assert.ok(exp2[4] < exp5[4], 'ace lock tenths earlier than easy');
  assert.ok(exp2[5] < exp5[5], 'ace error hundredths smaller than easy');

  const h2 = addHuman(world, 7, { x: 0, y: 210 });
  tick(world, 0.016);
  assert.equal(telegraphFor(world, 2).target, 7, 'nearest human chosen');
  h2.x = 5000;
  h2.y = 5000;
  playerTick(world, h, 0.016);
  assert.equal(telegraphFor(world, 2).target, 1, 'retargets after human leaves');
  h.x = 5000;
  h.y = 5000;
  tick(world, 0.016);
  assert.equal(telegraphFor(world, 5), null, 'out of range cleared');
  assert.equal(telegraphFor(world, 2), null, 'out of range cleared');
  assert.equal(snapshot(world, h), undefined);
  gym.dead = true;
  h.x = 0;
  h.y = 0;
  tick(world, 0.016);
  assert.equal(telegraphFor(world, 5), null, 'dead bot cleared');
});

test('snapshot caps at 8 rows sorted by numeric botId and init resets per-world state', () => {
  const world = makeWorld(3);
  const h = addHuman(world, 100);
  for (const id of [20, 3, 11, 7, 18, 1, 14, 9, 5, 16, 2, 12]) addBot(world, id);
  init(world);
  tick(world, 0.016);
  const snap = snapshot(world, h);
  assert.deepEqual(
    snap.t.map(r => r[0]),
    [1, 2, 3, 5, 7, 9, 11, 12],
  );
  assert.equal(snap.t.length, 8);
  for (const row of snap.t) {
    assert.equal(row.length, 6);
    for (const v of row) assert.equal(Number.isInteger(v), true);
    assert.equal(row[1], 100);
  }
  assert.ok(bytes(snap) <= 2048);

  const other = makeWorld(3);
  const ho = addHuman(other, 1);
  addBot(other, 2);
  init(other);
  tick(other, 0.016);
  assert.deepEqual(
    snapshot(other, ho).t.map(r => r[0]),
    [2],
  );
  init(world);
  assert.equal(snapshot(world, h), undefined);
  assert.equal(telegraphFor(world, 1), null);
  assert.deepEqual(
    snapshot(other, ho).t.map(r => r[0]),
    [2],
    'worlds isolated',
  );
});

test('threat-marker read exports preserved and extraTenths clamps', () => {
  assert.equal(LOCK_MAX, 99);
  assert.equal(ROW_EXTRA, 2);
  assert.equal(extraTenths(0), 0);
  assert.equal(extraTenths(NaN), 0);
  assert.equal(extraTenths(-5), 0);
  assert.equal(extraTenths(7.6), 8);
  assert.equal(extraTenths(500), 99);
  assert.equal(extraTenths('x'), 0);
  for (const k of [
    'ID',
    'RANGE',
    'SCAN_CD',
    'MAX_ROWS',
    'DEFAULT_TYPE',
    'TYPE_MAX',
    'fmtSec',
    'MSG',
    'H',
    'isObject',
    'stateOf',
    'finite',
    'roundCoord',
    'idOrder',
    'isHuman',
    'alive',
    'actor',
    'distanceBetween',
    'hostile',
    'mapPlayers',
    'nearest',
    'typesOf',
    'primaryType',
    'bestEff',
    'targetName',
    'targetLevel',
  ]) {
    assert.notEqual(tmRead[k], undefined, k);
  }
  assert.equal(tmRead.ID, 'threat-marker');
  assert.equal(tmRead.fmtSec(0), '0.1');
});

test('threatRow keeps first 10 fields exact and appends [lock10, wind10] when telegraphed', () => {
  const world = makeWorld(4);
  const h = addHuman(world, 1);
  const q = addBot(world, 2, { tier: 'hard', lvl: 15, x: 100, y: 0 });
  threatInit(world);
  const plain = threatRow(world, h, q);
  assert.deepEqual(plain, [1, 2, 100, 0, 15, 40, 40, 0, 1, 'normal', 0, 0]);
  assert.equal(plain.length, 12);

  init(world);
  playerTick(world, h, 0.016);
  const tg = telegraphFor(world, 2);
  assert.ok(tg && tg.lock > 0);
  const row = threatRow(world, h, q);
  assert.deepEqual(row.slice(0, 10), plain.slice(0, 10));
  assert.equal(row[10], Math.round(tg.lock * 10));
  assert.equal(row[11], Math.round(tg.wind * 10));
  assert.ok(row[10] > 0);
  const snap = threatSnapshot(world);
  assert.deepEqual(Object.keys(snap), ['t']);
  assert.deepEqual(snap.t, [row]);
  assert.equal(snap.t[0].length, 12);
});

test('client accepts old 10-field rows and new 12-field rows, malformed extras and null hooks', () => {
  const oldRow = [1, 2, 100, 0, 10, 40, 40, 0, 1, 'normal'];
  const newRow = [1, 3, 200, 10, 12, 50, 50, 0, 2, 'water', 12, 16];
  const badExtra = [1, 4, 300, 20, 5, 10, 10, 0, 1, 'fire', 'bad', null];
  const badRow = [1, 5];
  const state = { id: 1, snap: { t: 10 }, now: 100, W: 800, H: 600, me: true };
  client.onSnapshot(state, { 'threat-marker': { t: [oldRow, newRow, badExtra, badRow, null] } });
  const ctx = mockCtx();
  client.drawWorld(ctx, { z: 1 }, state);
  assert.equal(ctx.calls.stroke, 1, 'old 10-field row draws only the marker ring');
  client.drawHud(ctx, state);
  client.panel(state);
  assert.equal(typeof client.default, 'object');

  const state2 = { id: 1, snap: { t: 11 }, now: 100, W: 800, H: 600, me: true };
  client.onSnapshot(state2, { 'threat-marker': { t: [newRow] } });
  const ctx2 = mockCtx();
  client.drawWorld(ctx2, { z: 1 }, state2);
  assert.equal(ctx2.calls.arc.length, 3, 'locked row draws ring, lock arc and wind ring');
  assert.equal(ctx2.calls.stroke, 3, 'locked row draws extra telegraph arc/ring');
  client.onSnapshot(state2, { 'threat-marker': { t: [badExtra] } });
  const ctx3 = mockCtx();
  client.drawWorld(ctx3, { z: 1 }, state2);
  assert.equal(ctx3.calls.arc.length, 1, 'malformed extras read as zero');
  client.onSnapshot(null, null);
  client.drawWorld(null, null, null);
  client.drawHud(null, null);
  client.panel(null);
});
