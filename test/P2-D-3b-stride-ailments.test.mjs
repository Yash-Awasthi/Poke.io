import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import mod, { STRIDE, init, tick, playerTick, snapshot, strideOf } from '../shared/features/stride-ailments.js';
import { busEmit, busListenerCount } from '../shared/event-bus.js';

function player(id, extra = {}) {
  return {
    id,
    name: `P${id}`,
    x: 0,
    y: 0,
    mh: 100,
    dead: false,
    wild: false,
    npc: false,
    bot: false,
    status: '',
    statusT: 0,
    lastHit: 0,
    ...extra,
  };
}

function worldWith(players = [], extra = {}) {
  const map = new Map();
  for (const p of players) map.set(p.id, p);
  return { players: map, fx: [], ...extra };
}

function start(world, p) {
  playerTick(world, p, 0.1);
}

function move(world, p, dx, dy = 0) {
  p.x += dx;
  p.y += dy;
  playerTick(world, p, 0.1);
}

function walk(world, p, px, dy = 0, chunk = 60) {
  let left = px;
  while (left > 0) {
    const step = Math.min(chunk, left);
    move(world, p, step, dy ? (step / px) * dy : 0);
    left -= step;
  }
}

test('metadata, frozen constants and single bus registration', () => {
  assert.equal(mod.id, 'stride-ailments');
  assert.equal(mod.on, true);
  assert.equal(Object.isFrozen(STRIDE), true);
  assert.deepEqual(STRIDE, {
    stepPx: 180,
    poisePx: 220,
    poiseMax: 2,
    stepFrac: 0.02,
    tickSec: 0.6,
    teleportClamp: 64,
    rowCap: 6,
    statusMax: 7,
  });
  const p = player(1);
  const w = worldWith([p]);
  init(w);
  assert.equal(busListenerCount(w, 'status'), 1);
  assert.equal(busListenerCount(w, 'ko'), 1);
});

test('distance accumulates and thresholds step per 180px with no HP change while healthy', () => {
  const p = player(1, { status: 'poison', statusT: 5 });
  const calls = [];
  const w = worldWith([p], { damage: (...args) => calls.push(args) });
  start(w, p);
  p.status = '';
  move(w, p, 60);
  move(w, p, 60);
  assert.equal(strideOf(w, p.id).step, 0);
  move(w, p, 60);
  const st = strideOf(w, p.id);
  assert.equal(st.step, 1);
  assert.equal(st.dist, 180);
  assert.equal(calls.length, 0);
  assert.equal(p.statusT, 5);
});

test('teleport jump clamps stride without counting distance', () => {
  const p = player(1);
  const w = worldWith([p]);
  start(w, p);
  move(w, p, 1000);
  assert.deepEqual({ ...strideOf(w, p.id) }, { dist: 0, poise: 0, braced: 0, step: 0 });
  move(w, p, 60);
  assert.equal(strideOf(w, p.id).dist, 60);
  assert.equal(snapshot(w, p).p['1'][0], 6);
});

test('poise builds only while unafflicted and caps at 2', () => {
  const p = player(1);
  const w = worldWith([p]);
  start(w, p);
  walk(w, p, 240);
  assert.equal(strideOf(w, p.id).poise, 1);
  walk(w, p, 240);
  assert.equal(strideOf(w, p.id).poise, 2);
  walk(w, p, 360);
  assert.equal(strideOf(w, p.id).poise, 2);
});

test('afflicted walking resets poiseAcc so clearing status does not bank poise', () => {
  const p = player(1, { status: 'paralysis', statusT: 5 });
  const w = worldWith([p]);
  start(w, p);
  walk(w, p, 200);
  assert.equal(strideOf(w, p.id).poise, 0);
  p.status = '';
  walk(w, p, 60);
  assert.equal(strideOf(w, p.id).poise, 0);
  walk(w, p, 180);
  assert.equal(strideOf(w, p.id).poise, 1);
});

test('veto consumes one poise charge with one txt line and returns false', () => {
  const p = player(1, { name: 'Ash' });
  const w = worldWith([p]);
  init(w);
  start(w, p);
  walk(w, p, 240);
  assert.equal(strideOf(w, p.id).poise, 1);
  const res = busEmit(w, 'status', { id: p.id, ail: 'poison', by: 2 });
  assert.equal(res.vetoed, true);
  assert.equal(w.fx.length, 1);
  assert.equal(w.fx[0].k, 'txt');
  assert.equal(w.fx[0].id, 1);
  assert.equal(w.fx[0].s, 'Ash braces against poison!');
  assert.ok(w.fx[0].s.length <= 80);
  const st = strideOf(w, p.id);
  assert.equal(st.poise, 0);
  assert.equal(st.braced, 1);
  const res2 = busEmit(w, 'status', { id: p.id, ail: 'burn', by: 2 });
  assert.equal(res2.vetoed, false);
  assert.equal(res2.payload.ail, 'burn');
  assert.equal(w.fx.length, 1);
});

test('long name and ailment keep brace text under 80 chars', () => {
  const p = player(1, { name: 'A'.repeat(120) });
  const w = worldWith([p]);
  init(w);
  start(w, p);
  walk(w, p, 240);
  const res = busEmit(w, 'status', { id: p.id, ail: 'confusion', by: 0 });
  assert.equal(res.vetoed, true);
  assert.ok(w.fx[0].s.length <= 80);
});

test('non-veto status resets poise charges and poiseAcc, never relays', () => {
  const p = player(1);
  const w = worldWith([p]);
  init(w);
  start(w, p);
  walk(w, p, 150);
  const res = busEmit(w, 'status', { id: p.id, ail: 'sleep', by: 0 });
  assert.equal(res.vetoed, false);
  assert.equal(res.payload.ail, 'sleep');
  walk(w, p, 120);
  assert.equal(strideOf(w, p.id).poise, 0);
  walk(w, p, 120);
  assert.equal(strideOf(w, p.id).poise, 1);
});

test('damaging status ticks damage rounded >=1 and shortens timer', () => {
  const p = player(1, { status: 'burn', statusT: 5, mh: 100, lastHit: 7 });
  const calls = [];
  const w = worldWith([p], { damage: (...args) => calls.push(args) });
  start(w, p);
  move(w, p, 60);
  move(w, p, 60);
  move(w, p, 60);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], p);
  assert.equal(calls[0][1], 2);
  assert.equal(calls[0][2], 7);
  assert.ok(Math.abs(p.statusT - 4.4) < 1e-9);
  const q = player(2, { status: 'poison', statusT: 1, mh: 10 });
  const calls2 = [];
  const w2 = worldWith([q], { damage: (...args) => calls2.push(args) });
  start(w2, q);
  walk(w2, q, 180);
  assert.equal(calls2.length, 1);
  assert.equal(calls2[0][1], 1);
  assert.ok(Math.abs(q.statusT - 0.4) < 1e-9);
});

test('non-damaging status shortens timer only and missing statusT is a no-op', () => {
  const p = player(1, { status: 'paralysis', statusT: 3 });
  const calls = [];
  const w = worldWith([p], { damage: (...args) => calls.push(args) });
  start(w, p);
  walk(w, p, 180);
  assert.equal(calls.length, 0);
  assert.ok(Math.abs(p.statusT - 2.4) < 1e-9);
  const q = player(2, { status: 'trap' });
  delete q.statusT;
  const w2 = worldWith([q], { damage: (...args) => calls.push(args) });
  start(w2, q);
  walk(w2, q, 180);
  assert.equal(calls.length, 0);
  assert.equal('statusT' in q, false);
});

test('dead, absent and non-finite entities are skipped; tick drops removed rows', () => {
  const p = player(1, { status: 'burn', statusT: 4 });
  const calls = [];
  const w = worldWith([p], { damage: (...args) => calls.push(args) });
  start(w, p);
  p.dead = true;
  move(w, p, 60);
  assert.equal(strideOf(w, p.id), null);
  assert.equal(snapshot(w, p), undefined);
  p.dead = false;
  p.x = NaN;
  playerTick(w, p, 0.1);
  assert.equal(strideOf(w, p.id), null);
  p.x = 0;
  start(w, p);
  move(w, p, 60);
  assert.ok(strideOf(w, p.id));
  w.players.delete(p.id);
  tick(w, 0.1);
  assert.equal(strideOf(w, p.id), null);
  assert.equal(calls.length, 0);
});

test('bots and wilds are tracked internally but excluded from snapshot rows', () => {
  const bot = player(2, { bot: true });
  const wild = player(3, { wild: true });
  const human = player(1);
  const w = worldWith([bot, wild, human]);
  start(w, bot);
  start(w, wild);
  start(w, human);
  walk(w, bot, 240);
  walk(w, wild, 240);
  assert.equal(strideOf(w, 2).dist, 240);
  assert.equal(strideOf(w, 3).poise, 1);
  const snap = snapshot(w, human);
  assert.deepEqual(Object.keys(snap.p), ['1']);
  const onlyBots = worldWith([player(4, { bot: true }), player(5, { wild: true })]);
  for (const q of onlyBots.players.values()) {
    start(onlyBots, q);
    walk(onlyBots, q, 60);
  }
  assert.equal(snapshot(onlyBots), undefined);
});

test('snapshot rows sorted numeric asc cap 6, ints, small size and undefined when empty', () => {
  const empty = worldWith([]);
  init(empty);
  assert.equal(snapshot(empty), undefined);
  const ids = [5, 3, 7, 1, 6, 2, 4];
  const players = ids.map(id => player(id));
  const w = worldWith(players);
  for (const p of players) {
    start(w, p);
    p.status = '';
    walk(w, p, 180);
  }
  const snap = snapshot(w, players[0]);
  assert.deepEqual(Object.keys(snap.p), ['1', '2', '3', '4', '5', '6']);
  assert.deepEqual(snap.p['1'], [18, 0, 0, 1]);
  assert.ok(Buffer.byteLength(JSON.stringify(snap)) <= 2048);
  for (const row of Object.values(snap.p)) {
    assert.equal(row.length, 4);
    for (const v of row) assert.equal(Number.isInteger(v), true);
  }
});

test('strideOf returns frozen copy or null and snapshot row caps poise 2 braced/step 999', () => {
  const p = player(1);
  const w = worldWith([p]);
  assert.equal(strideOf(w, 1), null);
  start(w, p);
  walk(w, p, 240);
  const st = strideOf(w, p.id);
  assert.equal(Object.isFrozen(st), true);
  assert.deepEqual({ ...st }, { dist: 240, poise: 1, braced: 0, step: 1 });
  const s1 = strideOf(w, p.id);
  for (let i = 0; i < 3; i++) {
    walk(w, p, 240);
    busEmit(w, 'status', { id: p.id, ail: 'poison', by: 0 });
    walk(w, p, 240);
  }
  const st2 = strideOf(w, p.id);
  assert.ok(st2.poise <= STRIDE.poiseMax);
  assert.ok(st2.braced <= 999);
  assert.ok(st2.step <= 999);
});

test('ko observer clears poise; two worlds are isolated and re-init resets state', () => {
  const p1 = player(1);
  const p2 = player(1);
  const w1 = worldWith([p1]);
  const w2 = worldWith([p2]);
  init(w1);
  init(w2);
  start(w1, p1);
  walk(w1, p1, 240);
  assert.equal(strideOf(w1, 1).poise, 1);
  assert.equal(strideOf(w2, 1), null);
  busEmit(w1, 'ko', { id: 1, by: 0, wild: 0, boss: 0, sp: 0 });
  assert.equal(strideOf(w1, 1).poise, 0);
  walk(w1, p1, 240);
  assert.equal(strideOf(w1, 1).poise, 1);
  init(w1);
  assert.equal(strideOf(w1, 1), null);
  assert.equal(busListenerCount(w1, 'status'), 1);
  assert.equal(busListenerCount(w1, 'ko'), 1);
  start(w1, p1);
  assert.equal(strideOf(w1, 1).poise, 0);
});

test('no own keys added to world, no RNG or clock reads in source', () => {
  const p = player(1);
  const w = worldWith([p]);
  const before = Object.keys(w).slice().sort();
  init(w);
  start(w, p);
  walk(w, p, 240);
  busEmit(w, 'status', { id: 1, ail: 'poison', by: 0 });
  assert.deepEqual(Object.keys(w).slice().sort(), before);
  const src = readFileSync(new URL('../shared/features/stride-ailments.js', import.meta.url), 'utf8');
  assert.equal(/Math\.random|world\.rand|\bnew Date\b|Date\.now|\bdocument\.|\bwindow\./.test(src), false);
});
