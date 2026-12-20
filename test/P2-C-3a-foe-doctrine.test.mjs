import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BOT_TIERS } from '../shared/rules-bots.js';
import { AI_TIER_ORDER, AI_PROFILES, profileFor, isAce, DOCTRINE_ORDER, DOCTRINES, DOCTRINE_DEFAULT, doctrineFor, pickDoctrine } from '../shared/aiProfiles.js';
import { hash32 } from '../shared/chunkgen.js';
import { WorldAiBehave } from '../shared/world/ai-behave.js';
import foeDoctrine, { ID, DOC, init, playerTick, input, snapshot, doctrineOf } from '../shared/features/foe-doctrine.js';

const FEATURE_SRC = fileURLToPath(new URL('../shared/features/foe-doctrine.js', import.meta.url));
const PROFILES_SRC = fileURLToPath(new URL('../shared/aiProfiles.js', import.meta.url));

function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function findDoc(seed, docId) {
  for (let id = 1; id < 5000; id++) if (pickDoctrine(seed, id) === docId) return id;
  throw new Error('no id for ' + docId);
}

function makeWorld(opts = {}, seed = 777) {
  return { seed, time: 0, opts: { ...opts }, fx: [], players: new Map() };
}

function add(world, id, patch = {}) {
  const q = { id, name: 'E' + id, bot: false, wild: false, boss: false, npc: null, hp: 50, mh: 50, dead: false, tier: 'normal', ...patch };
  world.players.set(id, q);
  return q;
}

function makeInst(opts, seed) {
  const Behave = WorldAiBehave(class {});
  const inst = new Behave();
  inst.opts = opts;
  if (seed !== undefined) inst.seed = seed;
  return inst;
}

test('tier profiles keep existing parity', () => {
  assert.deepEqual([...AI_TIER_ORDER], ['easy', 'normal', 'hard', 'ace']);
  assert.deepEqual(Object.keys(AI_PROFILES), ['easy', 'normal', 'hard', 'ace']);
  for (const t of AI_TIER_ORDER) {
    const pr = profileFor(t);
    assert.equal(pr, AI_PROFILES[t]);
    assert.deepEqual([...pr.react], [...BOT_TIERS[t].react]);
    assert.equal(pr.aim, BOT_TIERS[t].aim);
  }
  assert.equal(profileFor('nope'), AI_PROFILES.normal);
  assert.equal(profileFor(undefined), AI_PROFILES.normal);
  assert.equal(isAce('ace'), true);
  assert.equal(isAce('normal'), false);
});

test('DOCTRINES has four frozen rows with exact constants and safe fallback', () => {
  assert.equal(Object.isFrozen(DOCTRINE_ORDER), true);
  assert.deepEqual([...DOCTRINE_ORDER], ['closer', 'bulwark', 'harrier', 'duelist']);
  assert.equal(DOCTRINE_DEFAULT, 'closer');
  assert.equal(Object.isFrozen(DOCTRINES), true);
  assert.deepEqual(Object.keys(DOCTRINES), [...DOCTRINE_ORDER]);
  const rows = {
    closer: { id: 'closer', engage: 1.0, hold: 0, commit: 1.0, aim: 0, retreatHp: 0 },
    bulwark: { id: 'bulwark', engage: 0.8, hold: 24, commit: 1.15, aim: 0, retreatHp: 0.35 },
    harrier: { id: 'harrier', engage: 1.25, hold: 0, commit: 0.8, aim: 0.01, retreatHp: 0 },
    duelist: { id: 'duelist', engage: 0.95, hold: 0, commit: 0.95, aim: -0.005, retreatHp: 0 },
  };
  for (const d of DOCTRINE_ORDER) {
    const r = DOCTRINES[d];
    assert.equal(Object.isFrozen(r), true, `${d} frozen`);
    assert.deepEqual(Object.keys(r), ['id', 'label', 'engage', 'hold', 'commit', 'aim', 'retreatHp']);
    assert.equal(typeof r.label, 'string');
    assert.deepEqual({ ...r, label: undefined }, { ...rows[d], label: undefined });
    assert.equal(doctrineFor(d), r);
  }
  assert.equal(doctrineFor('missing'), DOCTRINES.closer);
  assert.equal(doctrineFor(null), DOCTRINES.closer);
  assert.equal(doctrineFor(undefined), DOCTRINES.closer);
});

test('pickDoctrine is deterministic, pure and falls back for invalid ids', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 12; seed++) {
    for (let id = 1; id <= 40; id++) {
      const got = pickDoctrine(seed, id);
      const want = DOCTRINE_ORDER[hash32(seed, 'doctrine', id | 0) % DOCTRINE_ORDER.length];
      assert.equal(got, want);
      assert.equal(pickDoctrine(seed, id), got);
      seen.add(got);
    }
  }
  assert.equal(seen.size, 4);
  for (const bad of [undefined, null, NaN, Infinity, '', 'abc', {}]) assert.equal(pickDoctrine(9, bad), 'closer');
});

test('ai-behave baseline react and roll count with doctrine off or identity', () => {
  const seed = 42;
  const id = findDoc(seed, 'harrier');
  for (const tier of ['easy', 'normal', 'hard', 'ace']) {
    let rolls = 0;
    const rr = lcg(123);
    const inst = makeInst({ foeDoctrine: false }, seed);
    inst.roll = () => {
      rolls++;
      return rr();
    };
    inst.thinkLeader = () => {};
    const p = { id, tier, think: -1, npc: { kind: 'gym' }, x: 0, y: 0, wild: false };
    inst.think(p, 0.016);
    assert.equal(p.think, BOT_TIERS[tier].react[0] + lcg(123)() * BOT_TIERS[tier].react[1]);
    assert.equal(rolls, 1);
  }
  // Absent opts with default doctrine (closer, identity) matches baseline too.
  let rolls = 0;
  const rr = lcg(123);
  const inst = makeInst(undefined, undefined);
  inst.roll = () => {
    rolls++;
    return rr();
  };
  inst.thinkLeader = () => {};
  const p = { tier: 'normal', think: -1, npc: { kind: 'gym' }, x: 0, y: 0, wild: false };
  inst.think(p, 0.016);
  assert.equal(p.think, BOT_TIERS.normal.react[0] + lcg(123)() * BOT_TIERS.normal.react[1]);
  assert.equal(rolls, 1);
});

test('think scales reaction delay by doctrine commit with one roll', () => {
  const seed = 42;
  const tier = 'hard';
  for (const d of DOCTRINE_ORDER) {
    const id = findDoc(seed, d);
    let rolls = 0;
    const rr = lcg(55);
    const inst = makeInst({}, seed);
    inst.roll = () => {
      rolls++;
      return rr();
    };
    inst.thinkLeader = () => {};
    const p = { id, tier, think: -1, npc: { kind: 'gym' }, x: 0, y: 0, wild: false };
    inst.think(p, 0.016);
    const want = BOT_TIERS[tier].react[0] * DOCTRINES[d].commit + lcg(55)() * BOT_TIERS[tier].react[1];
    assert.ok(Math.abs(p.think - want) < 1e-12, d);
    assert.equal(rolls, 1);
  }
});

function runNotice({ docId, gap, opts }) {
  const seed = 555;
  const id = findDoc(seed, docId);
  const inst = makeInst(opts ?? {}, seed);
  inst.roll = lcg(9);
  inst.boutPressure = () => false;
  inst.orbsNear = () => [];
  inst.zone = null;
  inst.reactShot = p => {
    p.wantDodge = false;
  };
  let fought = null;
  inst.fight = (p, f, d) => {
    fought = { f, d };
  };
  const bot = { id, bot: true, wild: false, npc: null, tier: 'normal', lvl: 10, x: 0, y: 0, lx: 0, ly: 0, hp: 100, mh: 100, dead: false, prot: 0, duel: null, think: -1, lastHit: -1, aggro: 0 };
  const foe = { id: 9000, bot: false, wild: true, boss: false, lvl: 10, x: gap, y: 0, hp: 100, mh: 100, dead: false, prot: 0, duel: null, aggro: 0 };
  inst.players = new Map([
    [bot.id, bot],
    [foe.id, foe],
  ]);
  inst.think(bot, 0.016);
  return fought;
}

test('engage and hold scale the notice range', () => {
  // Base BOT_FOE_RANGE is 480.
  assert.equal(runNotice({ docId: 'closer', gap: 500 }), null);
  assert.ok(runNotice({ docId: 'closer', gap: 470 }));
  // Harrier: 480 * 1.25 = 600.
  assert.ok(runNotice({ docId: 'harrier', gap: 520 }));
  assert.equal(runNotice({ docId: 'harrier', gap: 600 }), null);
  assert.equal(runNotice({ docId: 'harrier', gap: 520, opts: { foeDoctrine: false } }), null);
  // Bulwark: 480 * 0.8 + 24 = 408.
  assert.ok(runNotice({ docId: 'bulwark', gap: 400 }));
  assert.equal(runNotice({ docId: 'bulwark', gap: 410 }), null);
  assert.ok(runNotice({ docId: 'bulwark', gap: 410, opts: { foeDoctrine: false } }));
});

function runFight({ tier = 'normal', docId, opts, seed = 321, rollSeed = 77 }) {
  const inst = makeInst(opts ?? {}, seed);
  let rolls = 0;
  const rr = lcg(rollSeed);
  inst.roll = () => {
    rolls++;
    return rr();
  };
  inst.d = { moves: { slam: { k: 'melee', p: 40, t: 'normal', c: 'physical' } }, types: {} };
  inst.steer = () => {};
  const id = findDoc(seed, docId);
  const p = { id, tier, x: 0, y: 0, r: 14, types: ['normal'], moves: ['slam'], cd: [0], mh: 100, hp: 100, dead: false, prot: 0 };
  const f = { x: 100, y: 0, r: 14, types: ['normal'], vx: 0, vy: 0, hp: 100, mh: 100, status: '' };
  inst.fight(p, f, 100);
  return { aim: p.aim, rolls };
}

test('aim error uses clamped tier.aim + doc.aim and preserves baseline when off', () => {
  const r0 = lcg(77)();
  // Normal tier + harrier: 0 + 0.01, one draw.
  let out = runFight({ tier: 'normal', docId: 'harrier' });
  assert.ok(Math.abs(out.aim - (r0 - 0.5) * 2 * 0.01) < 1e-12);
  assert.equal(out.rolls, 1);
  // Normal tier + duelist clamps to 0: no draw, no error.
  out = runFight({ tier: 'normal', docId: 'duelist' });
  assert.equal(out.aim, 0);
  assert.equal(out.rolls, 0);
  // Hard tier + duelist: 0.04 - 0.005 = 0.035.
  out = runFight({ tier: 'hard', docId: 'duelist' });
  assert.ok(Math.abs(out.aim - (r0 - 0.5) * 2 * 0.035) < 1e-12);
  assert.equal(out.rolls, 1);
  // Closer keeps baseline numbers.
  out = runFight({ tier: 'normal', docId: 'closer' });
  assert.equal(out.aim, 0);
  assert.equal(out.rolls, 0);
  // Off restores round-2 baseline for the same id.
  out = runFight({ tier: 'hard', docId: 'harrier', opts: { foeDoctrine: false } });
  assert.ok(Math.abs(out.aim - (r0 - 0.5) * 2 * 0.04) < 1e-12);
  assert.equal(out.rolls, 1);
  out = runFight({ tier: 'normal', docId: 'harrier', opts: { foeDoctrine: false } });
  assert.equal(out.aim, 0);
  assert.equal(out.rolls, 0);
});

function runRetreat({ docId, hp, opts }) {
  const seed = 888;
  const id = findDoc(seed, docId);
  const inst = makeInst(opts ?? {}, seed);
  inst.roll = lcg(3);
  inst.boutPressure = () => false;
  inst.zone = null;
  inst.reactShot = p => {
    p.wantDodge = false;
  };
  let fought = false,
    steered = null;
  inst.fight = () => {
    fought = true;
  };
  inst.steer = (p, dx, dy) => {
    steered = [dx, dy];
  };
  const bot = { id, bot: true, wild: false, npc: null, tier: 'normal', lvl: 10, x: 0, y: 0, lx: 0, ly: 0, hp, mh: 100, dead: false, prot: 0, duel: null, think: -1, lastHit: -1, aggro: 0 };
  const foe = { id: 9000, bot: false, wild: true, boss: false, lvl: 10, x: 100, y: 0, hp: 100, mh: 100, dead: false, prot: 0, duel: null, aggro: 0 };
  inst.players = new Map([
    [bot.id, bot],
    [foe.id, foe],
  ]);
  inst.think(bot, 0.016);
  return { fought, steered };
}

test('retreatHp extends the existing back-off branch only for bulwark', () => {
  let res = runRetreat({ docId: 'bulwark', hp: 34 });
  assert.equal(res.fought, false);
  assert.deepEqual(res.steered, [-100, 0]);
  res = runRetreat({ docId: 'bulwark', hp: 40 });
  assert.equal(res.fought, true);
  res = runRetreat({ docId: 'bulwark', hp: 34, opts: { foeDoctrine: false } });
  assert.equal(res.fought, true);
  res = runRetreat({ docId: 'closer', hp: 34 });
  assert.equal(res.fought, true);
});

test('feature init sets opts only when undefined and resets state', () => {
  assert.equal(foeDoctrine.id, 'foe-doctrine');
  assert.equal(ID, 'foe-doctrine');
  assert.equal(foeDoctrine.on, true);
  assert.deepEqual(DOC, { rowCap: 8, on: true });
  assert.equal(Object.isFrozen(DOC), true);
  const w1 = makeWorld();
  init(w1);
  assert.equal(w1.opts.foeDoctrine, true);
  const w2 = makeWorld({ foeDoctrine: false });
  init(w2);
  assert.equal(w2.opts.foeDoctrine, false);
  assert.equal(snapshot(w2), undefined);
  playerTick(w2, add(w2, 7, { bot: true }));
  assert.equal(snapshot(w2), undefined);
  const w3 = makeWorld({ foeDoctrine: true });
  init(w3);
  assert.equal(w3.opts.foeDoctrine, true);
  playerTick(w3, add(w3, 7, { bot: true }));
  assert.ok(snapshot(w3).p['7']);
  init(w3);
  assert.deepEqual(snapshot(w3), { on: 1, p: {} });
});

test('playerTick records living bots, npc trainers and wild bosses once', () => {
  const w = makeWorld();
  init(w);
  add(w, 1);
  const bot = add(w, 2, { bot: true });
  add(w, 3, { npc: { kind: 'wanderer' } });
  add(w, 4, { bot: true, npc: { kind: 'gym' } });
  add(w, 5, { wild: true, boss: true });
  add(w, 6, { wild: true });
  add(w, 7, { bot: true, dead: true });
  add(w, 8, { bot: true, hp: 0 });
  add(w, 9, { boss: true });
  for (const p of w.players.values()) playerTick(w, p);
  const snap = snapshot(w);
  assert.deepEqual(Object.keys(snap.p).map(Number), [2, 3, 4, 5]);
  for (const [k, v] of Object.entries(snap.p)) {
    const d = pickDoctrine(w.seed, Number(k));
    assert.equal(v[0], DOCTRINE_ORDER.indexOf(d));
    assert.equal(v[1], Math.round(DOCTRINES[d].engage * 100));
    assert.equal(v[2], Math.round(DOCTRINES[d].commit * 100));
  }
  const before = [...snap.p['2']];
  w.seed += 1000;
  playerTick(w, bot);
  assert.deepEqual(snapshot(w).p['2'], before);
});

test('snapshot sorts numeric ids asc, caps at 8 and stays under 2 KB', () => {
  const w = makeWorld();
  init(w);
  for (const id of [30, 4, 101, 7, 55, 12, 9, 200, 88, 1, 64]) playerTick(w, add(w, id, { bot: true }));
  const snap = snapshot(w);
  assert.equal(snap.on, 1);
  assert.deepEqual(Object.keys(snap.p).map(Number), [1, 4, 7, 9, 12, 30, 55, 64]);
  assert.ok(Buffer.byteLength(JSON.stringify(snap), 'utf8') <= 2048);
  for (const v of Object.values(snap.p)) {
    assert.equal(v.length, 3);
    assert.ok(v[0] >= 0 && v[0] <= 3);
    assert.ok(v[1] >= 80 && v[1] <= 125);
    assert.ok(v[2] >= 80 && v[2] <= 115);
  }
});

test('input toggles doctrine on/off for living humans only', () => {
  const w = makeWorld();
  init(w);
  const human = add(w, 1);
  const bot = add(w, 2, { bot: true });
  const ghost = add(w, 99, { dead: true, hp: 0 });
  playerTick(w, bot);
  const rows = snapshot(w).p;
  input(w, ghost, { f: 'foe-doctrine', op: 'off' });
  assert.equal(w.opts.foeDoctrine, true);
  assert.equal(w.fx.length, 0);
  input(w, human, { f: 'foe-doctrine', op: 'off' });
  assert.equal(w.opts.foeDoctrine, false);
  assert.equal(w.fx.length, 1);
  assert.equal(w.fx[0].k, 'txt');
  assert.equal(w.fx[0].id, 1);
  assert.ok(w.fx[0].s.length <= 64);
  const offSnap = snapshot(w);
  assert.equal(offSnap.on, 0);
  assert.deepEqual(offSnap.p, rows);
  assert.equal(doctrineOf(w, bot.id), null);
  playerTick(w, add(w, 3, { bot: true }));
  assert.equal(snapshot(w).p['3'], undefined);
  input(w, human, { f: 'foe-doctrine', op: 'on' });
  assert.equal(w.opts.foeDoctrine, true);
  assert.equal(w.fx.length, 2);
  assert.equal(snapshot(w).on, 1);
  assert.equal(doctrineOf(w, bot.id).id, pickDoctrine(w.seed, bot.id));
  input(w, human, { f: 'other', op: 'off' });
  input(w, human, { f: 'foe-doctrine', op: 'status' });
  assert.equal(w.opts.foeDoctrine, true);
  assert.equal(w.fx.length, 2);
});

test('doctrineOf returns frozen copies and null when unavailable', () => {
  const w = makeWorld();
  init(w);
  const bot = add(w, 11, { bot: true });
  playerTick(w, bot);
  const d = doctrineOf(w, 11);
  const expect = DOCTRINES[pickDoctrine(w.seed, 11)];
  assert.equal(Object.isFrozen(d), true);
  assert.deepEqual(Object.keys(d), ['id', 'label', 'engage', 'hold', 'commit', 'aim', 'retreatHp']);
  assert.deepEqual({ ...d }, { ...expect });
  assert.notEqual(d, expect);
  assert.equal(doctrineOf(w, 999).id, pickDoctrine(w.seed, 999));
  assert.equal(doctrineOf(w, undefined), null);
  assert.equal(doctrineOf(w, 'abc'), null);
  assert.equal(doctrineOf(null, 11), null);
});

test('two worlds keep isolated doctrine state', () => {
  const w1 = makeWorld({}, 10);
  const w2 = makeWorld({}, 20);
  init(w1);
  init(w2);
  const a = add(w1, 5, { bot: true });
  const b = add(w2, 5, { bot: true });
  playerTick(w1, a);
  assert.ok(snapshot(w1).p['5']);
  assert.equal(snapshot(w2).p['5'], undefined);
  playerTick(w2, b);
  assert.ok(snapshot(w2).p['5']);
  input(w1, add(w1, 1), { f: 'foe-doctrine', op: 'off' });
  assert.equal(snapshot(w1).on, 0);
  assert.equal(snapshot(w2).on, 1);
  assert.equal(w1.opts.foeDoctrine, false);
  assert.equal(w2.opts.foeDoctrine, true);
});

test('pure modules avoid direct RNG, clocks and DOM access', () => {
  for (const path of [FEATURE_SRC, PROFILES_SRC]) {
    const src = readFileSync(path, 'utf8');
    for (const bad of ['Math.random', 'Date', 'document', 'window', 'world.rand', 'setTimeout', 'performance.now']) {
      assert.equal(src.includes(bad), false, `${path} contains ${bad}`);
    }
  }
});
