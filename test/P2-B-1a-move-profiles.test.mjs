// P2-B-1a: move-profiles feature plus the combat-cast `cast` fx and combat-reward `swap.slot` seams.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World, T } from '../shared/sim.js';
import { WorldCombatReward } from '../shared/world/combat-reward.js';
import feature, { PROFILES, profileFor } from '../shared/features/move-profiles.js';

const FULL = new URL('../data/game.json', import.meta.url);
const SOURCE = fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(SOURCE));
const SEED = 20261219;

function mkSim() {
  const w = new World(data, { seed: SEED, wilds: 0, events: false });
  w.solid = () => false;
  w.tile = () => T.GRASS;
  return w;
}

function mkHuman(id, over = {}) {
  return { id, bot: false, wild: false, boss: false, npc: null, dead: false, ...over };
}

function mkWorld(players) {
  return { time: 0, players: new Map(players.map(p => [p.id, p])), fx: [] };
}

const CAST_KEYS = ['a', 'c', 'cd', 'id', 'k', 'kind', 'mv', 'r', 'slot', 'ty', 'x', 'y'];

test('PROFILES is frozen code schema <=12 rows and profileFor maps KIND plus fallback', () => {
  assert.equal(feature.id, 'move-profiles');
  assert.equal(feature.on, true);
  for (const h of ['init', 'tick', 'snapshot', 'onEvent']) assert.equal(typeof feature[h], 'function');
  assert.equal(Object.isFrozen(PROFILES), true);
  const rows = Object.keys(PROFILES);
  assert.ok(rows.length > 0 && rows.length <= 12);
  for (const key of rows) {
    const row = PROFILES[key];
    assert.equal(Object.isFrozen(row), true);
    for (const f of ['wind', 'act', 'rec']) assert.ok(Number.isFinite(row[f]) && row[f] > 0, `${key}.${f}`);
  }
  const prof = profileFor('melee');
  assert.deepEqual(prof, { wind: PROFILES.melee.wind, act: PROFILES.melee.act, rec: PROFILES.melee.rec });
  assert.notEqual(prof, PROFILES.melee);
  prof.wind = 99;
  assert.equal(profileFor('melee').wind, PROFILES.melee.wind);
  assert.deepEqual(profileFor('proj'), profileFor('rush'));
  assert.deepEqual(profileFor('multi'), profileFor('cone'));
  for (const kind of ['self', 'heal', 'shield', 'weather', 'zone', 'strike', 'aoe', 'quake', 'proj', 'multi', 'beam', 'melee']) {
    const p = profileFor(kind);
    assert.ok(
      rows.some(k => PROFILES[k].wind === p.wind && PROFILES[k].act === p.act && PROFILES[k].rec === p.rec),
      kind,
    );
  }
  const fb = profileFor('mystery', { p: 44 });
  assert.equal(fb.wind, 0.12);
  assert.equal(fb.act, 0.18);
  assert.ok(Math.abs(fb.rec - 0.6) < 1e-9);
  assert.equal(profileFor('mystery').rec, 0.4 + 50 / 220);
  assert.equal(profileFor(null, { p: 999 }).rec, 1.2);
});

test('accepted cast pushes exactly one cast fx with declared rounded fields and keeps the f fx', () => {
  const w = mkSim();
  const p = w.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  p.moves = ['tackle', '', '', ''];
  p.cd = [0, 0, 0, 0];
  p.aim = 0;
  const ox = p.x,
    oy = p.y;
  w.fx.length = 0;
  w.useMove(p, 0);
  const casts = w.fx.filter(f => f.k === 'cast');
  assert.equal(casts.length, 1);
  const c = casts[0];
  const kind = w.d.moves.tackle.k;
  assert.deepEqual(Object.keys(c).sort(), CAST_KEYS);
  assert.equal(c.id, p.id);
  assert.equal(c.slot, 0);
  assert.equal(c.mv, 'tackle');
  assert.equal(c.kind, kind);
  assert.equal(c.ty, w.d.moves.tackle.t);
  assert.equal(c.c, w.d.moves.tackle.c);
  assert.equal(c.x, Math.round(ox));
  assert.equal(c.y, Math.round(oy));
  assert.equal(c.a, +p.aim.toFixed(2));
  assert.equal(c.r, Math.round(p.r));
  assert.equal(c.cd, +p.cd[0].toFixed(2));
  assert.ok(c.cd > 0);
  for (const v of [c.id, c.slot, c.cd, c.x, c.y, c.a, c.r]) assert.ok(Number.isFinite(v));
  const fxs = w.fx.filter(f => f.k === kind && f.mv === 'tackle' && f.id === p.id);
  assert.equal(fxs.length, 1);
  assert.equal(fxs[0].mv, 'tackle');
  assert.equal(fxs[0].a, c.a);
  assert.equal(fxs[0].t, c.ty);
  assert.ok(Number.isFinite(fxs[0].x) && Number.isFinite(fxs[0].y));
  assert.equal(fxs[0].sg, undefined);
});

test('cooldown, empty slot and paralysis casts push no cast fx', () => {
  const w = mkSim();
  const p = w.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  p.moves = ['tackle', '', '', ''];
  p.cd = [0, 0, 0, 0];
  p.aim = 0;
  w.fx.length = 0;
  w.useMove(p, 0);
  assert.equal(w.fx.filter(f => f.k === 'cast').length, 1);
  const cd0 = p.cd[0];
  w.fx.length = 0;
  w.useMove(p, 0);
  assert.equal(w.fx.length, 0, 'cooldown cast is rejected with no fx');
  assert.equal(p.cd[0], cd0, 'rejected cooldown cast leaves cooldown unchanged');
  p.cd[1] = 0;
  w.fx.length = 0;
  w.useMove(p, 1);
  assert.equal(w.fx.length, 0, 'empty slot is rejected with no fx');
  assert.equal(p.cd[1], 0);
  p.cd[0] = 0;
  p.status = 'paralysis';
  const origRoll = w.roll;
  w.roll = () => 0;
  w.fx.length = 0;
  w.useMove(p, 0);
  w.roll = origRoll;
  p.status = null;
  assert.equal(w.fx.filter(f => f.k === 'cast').length, 0);
  assert.equal(w.fx.filter(f => f.k === 'tackle').length, 0);
  assert.deepEqual(
    w.fx.map(f => f.k),
    ['txt'],
  );
  assert.ok(p.cd[0] > 0, 'paralysis still consumed the cooldown');
});

test('identical casts in two worlds draw the same fx and cooldowns', () => {
  const run = () => {
    const w = mkSim();
    const p = w.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
    p.moves = ['tackle', '', '', ''];
    p.cd = [0, 0, 0, 0];
    p.aim = 0.25;
    w.fx.length = 0;
    w.useMove(p, 0);
    return { fx: JSON.stringify(w.fx), cd: p.cd.slice() };
  };
  const a = run(),
    b = run();
  assert.deepEqual(a, b);
});

test('swap fx gains slot next without changing ko fx, exp or orbs', () => {
  const orbs = [];
  const loaded = [];
  class Base {
    constructor() {
      this.fx = [];
      this.players = new Map();
      this.staleT = 3;
      this.staleN = 2;
      this.mode = 'normal';
      this.rolls = 0;
    }
    roll() {
      this.rolls++;
      return 0.25;
    }
    spawnOrb(kind, x, y, v) {
      orbs.push({ kind, x, y, v });
    }
    label(q) {
      return q.name;
    }
    spName(q) {
      return q.sp;
    }
    pack(p) {
      return { hp: p.hp };
    }
    load(p, m) {
      loaded.push(m);
    }
  }
  const w = new (WorldCombatReward(Base))();
  const p = {
    id: 5,
    name: 'Ash',
    sp: 'pidgey',
    wild: false,
    boss: false,
    npc: null,
    kills: 0,
    streak: 2,
    dead: false,
    deadT: 0,
    hp: 10,
    mh: 10,
    exp: 100,
    shiny: false,
    r: 10,
    x: 10,
    y: 20,
    party: [
      { fainted: true, hp: 0 },
      { fainted: false, hp: 50 },
    ],
    A: {},
    prot: 0,
    swapCd: 0,
    status: 'burn',
    duel: null,
  };
  w.ko(p, null);
  const swap = w.fx.find(f => f.k === 'swap');
  assert.deepEqual(swap, { k: 'swap', id: 5, slot: 1, s: 'Go! pidgey!' });
  assert.equal(loaded.length, 1);
  assert.deepEqual(
    w.fx.find(f => f.k === 'ko'),
    { k: 'ko', id: 5, x: 10, y: 20, by: 0, sp: 'pidgey', b: 0, w: 0 },
  );
  assert.deepEqual([...new Set(w.fx.map(f => f.k))].sort(), ['feed', 'ko', 'swap']);
  assert.ok(orbs.length >= 4);
  assert.equal(p.prot, 1.5);
  assert.equal(p.swapCd, 1.5);
  assert.equal(p.status, null);
});

test('cast event starts wind-up, active and recovery phases then expires', () => {
  const p1 = mkHuman(1);
  const w = mkWorld([p1]);
  feature.init(w);
  w.time = 5;
  feature.onEvent(w, { k: 'cast', id: 1, slot: 2, mv: 'ember', ty: 'fire', kind: 'beam', c: 'special', cd: 1.5, x: 5, y: 6, a: 0.5, r: 12 });
  const prof = profileFor('beam');
  const total = prof.wind + prof.act + prof.rec;
  let snap = feature.snapshot(w, p1);
  assert.deepEqual(snap.p['1'], [2, 'ember', 'wind', Math.round(total * 10), 0, prof.wind, prof.act, prof.rec]);

  w.time = 5 + prof.wind + 0.005;
  feature.tick(w, prof.wind + 0.005);
  snap = feature.snapshot(w, p1);
  assert.equal(snap.p['1'][2], 'act');
  const actPct = snap.p['1'][4];
  assert.ok(actPct > 0 && actPct < 100);

  w.time = 5 + prof.wind + prof.act + 0.005;
  feature.tick(w, prof.act);
  snap = feature.snapshot(w, p1);
  assert.equal(snap.p['1'][2], 'rec');
  assert.ok(snap.p['1'][4] > actPct);
  assert.ok(snap.p['1'][3] >= 0);

  w.time = 5 + total + 0.01;
  feature.tick(w, prof.rec + 0.01);
  assert.equal(feature.snapshot(w, p1), undefined);
});

test('non-cast, invalid and non-human timelines never appear', () => {
  const p1 = mkHuman(1);
  const bot = mkHuman(2, { bot: true });
  const dead = mkHuman(3, { dead: true });
  const w = mkWorld([p1, bot, dead]);
  feature.init(w);
  w.time = 1;
  feature.onEvent(w, { k: 'txt', id: 1, s: 'hi' });
  feature.onEvent(w, null);
  feature.onEvent(w, { k: 'cast', id: 1, slot: 9, mv: 'x', kind: 'melee' });
  feature.onEvent(w, { k: 'cast', id: NaN, slot: 0, mv: 'x', kind: 'melee' });
  assert.equal(feature.snapshot(w, p1), undefined);
  feature.onEvent(w, { k: 'cast', id: 2, slot: 0, mv: 'x', kind: 'melee' });
  feature.onEvent(w, { k: 'cast', id: 3, slot: 0, mv: 'x', kind: 'melee' });
  assert.equal(feature.snapshot(w, null), undefined);
  feature.onEvent(w, { k: 'cast', id: 1, slot: 0, mv: 'x', kind: 'melee' });
  assert.deepEqual(Object.keys(feature.snapshot(w, p1).p), ['1']);
});

test('snapshot caps at 6 humans sorted by id, truncates names and stays <=2 KB', () => {
  const ids = [9, 3, 7, 1, 5, 2, 8, 4];
  const players = ids.map(id => mkHuman(id));
  players.push(mkHuman(0, { bot: true }), mkHuman(6, { wild: true }));
  const w = mkWorld(players);
  feature.init(w);
  w.time = 10;
  for (const q of players) {
    feature.onEvent(w, { k: 'cast', id: q.id, slot: q.id % 4, mv: 'z'.repeat(55) + q.id, kind: q.id === 4 ? 'mystery' : 'melee' });
  }
  const snap = feature.snapshot(w, null);
  assert.deepEqual(Object.keys(snap.p), ['1', '2', '3', '4', '5', '7']);
  const meleeRem10 = Math.round((PROFILES.melee.wind + PROFILES.melee.act + PROFILES.melee.rec) * 10);
  for (const key of Object.keys(snap.p)) {
    const row = snap.p[key];
    assert.equal(row.length, 8);
    assert.equal(row[1].length, 40);
    for (const v of [row[0], row[3], row[4]]) assert.ok(Number.isInteger(v) && v >= 0);
    if (key === '4') assert.equal(row[3], Math.round((0.12 + 0.18 + profileFor('mystery').rec) * 10));
    else assert.equal(row[3], meleeRem10);
  }
  assert.deepEqual(snap.p['4'].slice(5), [0.12, 0.18, Math.round(profileFor('mystery').rec * 100) / 100]);
  assert.ok(JSON.stringify(snap).length <= 2048);
});

test('two worlds keep isolated timelines and init resets one world', () => {
  const p1 = mkHuman(1);
  const w1 = mkWorld([p1]);
  const w2 = mkWorld([p1]);
  feature.init(w1);
  feature.init(w2);
  w1.time = 2;
  w2.time = 2;
  feature.onEvent(w1, { k: 'cast', id: 1, slot: 0, mv: 'tackle', kind: 'melee' });
  feature.onEvent(w2, { k: 'cast', id: 1, slot: 1, mv: 'ember', kind: 'beam' });
  assert.deepEqual(feature.snapshot(w1, p1).p['1'].slice(0, 2), [0, 'tackle']);
  assert.deepEqual(feature.snapshot(w2, p1).p['1'].slice(0, 2), [1, 'ember']);
  assert.notEqual(feature.snapshot(w1, p1).p['1'][5], feature.snapshot(w2, p1).p['1'][5]);
  feature.init(w1);
  assert.equal(feature.snapshot(w1, p1), undefined);
  assert.ok(feature.snapshot(w2, p1), 'other world untouched');
});
