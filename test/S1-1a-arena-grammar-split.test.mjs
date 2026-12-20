import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import parent, { KIND, ARENA, arenaSoftMul, STALEMATE, MSG, input, playerTick, snapshot, init, feedTrial } from '../shared/features/arena-grammar.js';
import * as ns from '../shared/features/arena-grammar.js';

const EXPECT = {
  dashCharges: 3,
  dashRecharge: 3,
  iframe: 0.35,
  swapCd: 4,
  suddenDeath: 180,
  msg: {
    noCharge: 'No dash charge left yet.',
    trialOn: 'Arena Trial started: sudden death in 180 s.',
    trialOff: 'Arena Trial cancelled.',
    sudden: 'Sudden death! The arena sharpens.',
    trialDone: 'Sudden death! The arena sharpens.',
    unknown: 'Unknown arena op.',
  },
};

function makeWorld(extra = {}) {
  return { players: new Map(), fx: [], mode: 'arena', over: false, staleT: 0, ...extra };
}

function makePlayer(id, extra = {}) {
  return {
    id,
    name: `P${id}`,
    x: 10,
    y: 20,
    dead: false,
    bot: false,
    npc: false,
    wild: false,
    duel: false,
    swapCd: 0,
    roll: 0,
    dash: 0,
    prot: 0,
    wantDodge: false,
    dodgeCd: 0,
    ...extra,
  };
}

function addPlayer(world, p) {
  world.players.set(p.id, p);
  return p;
}

test('parent keeps exactly the 10 named exports and default hooks', () => {
  assert.deepEqual(
    Object.keys(ns)
      .filter(k => k !== 'default')
      .sort(),
    ['ARENA', 'KIND', 'MSG', 'STALEMATE', 'arenaSoftMul', 'feedTrial', 'init', 'input', 'playerTick', 'snapshot'],
  );
  assert.deepEqual(Object.keys(parent).sort(), ['id', 'init', 'input', 'on', 'playerTick', 'snapshot']);
  assert.equal(parent.id, 'arena-grammar');
  assert.equal(parent.on, true);
  for (const k of ['init', 'input', 'playerTick', 'snapshot']) assert.equal(parent[k], ns[k]);
  assert.deepEqual(KIND, {
    ids: ['arena-grammar'],
    tables: { ARENA, soft: ARENA.soft, compared: ARENA.compared },
    softMul: arenaSoftMul,
  });
  assert.equal(STALEMATE, ns.STALEMATE);
  assert.equal(init({}), undefined);
});

test('arena constants and messages match the pinned expectations', () => {
  assert.equal(ARENA.dashCharges, EXPECT.dashCharges);
  assert.equal(ARENA.dashRecharge, EXPECT.dashRecharge);
  assert.equal(ARENA.iframe, EXPECT.iframe);
  assert.equal(ARENA.swapCd, EXPECT.swapCd);
  assert.equal(ARENA.suddenDeath, EXPECT.suddenDeath);
  assert.deepEqual({ ...MSG }, EXPECT.msg);
  assert.equal(feedTrial('Ash'), 'Ash started an Arena Trial (180 s sudden death).');
});

test('snapshot preserves { p } shape, numeric id sort, cap 8 and undefined', () => {
  const empty = makeWorld();
  assert.equal(snapshot(empty), undefined);
  assert.equal(snapshot(null), undefined);
  addPlayer(empty, makePlayer(3, { bot: true }));
  addPlayer(empty, makePlayer(4, { dead: true }));
  assert.equal(snapshot(empty), undefined);

  const world = makeWorld();
  for (const id of [9, 2, 7, 1]) addPlayer(world, makePlayer(id));
  addPlayer(world, makePlayer(5, { dead: true }));
  addPlayer(world, makePlayer(6, { npc: true }));
  const snap = snapshot(world);
  const idle = [ARENA.dashCharges, 0, 0, 0, 0];
  assert.deepEqual(snap, { p: { 1: idle, 2: idle, 7: idle, 9: idle } });
  assert.deepEqual(Object.keys(snap.p), ['1', '2', '7', '9']);
  assert.equal(snap.p['5'], undefined);
  assert.equal(snap.p['6'], undefined);

  const big = makeWorld();
  for (let id = 10; id >= 1; id--) addPlayer(big, makePlayer(id));
  const bsnap = snapshot(big);
  assert.deepEqual(Object.keys(bsnap.p), ['1', '2', '3', '4', '5', '6', '7', '8']);
  assert.equal(Object.keys(bsnap.p).length, 8);
});

test('dash consumes a charge, pins i-frames, recharges and honors guards', () => {
  const world = makeWorld();
  const p = addPlayer(world, makePlayer(1));
  input(world, p, { f: 'arena-grammar', op: 'dash', dx: 1, dy: 0 });
  assert.equal(p.wantDodge, true);
  assert.equal(p.dodgeCd, 0);
  assert.deepEqual(p.dodgeDir, { ix: 1, iy: 0 });
  assert.deepEqual(snapshot(world).p['1'], [EXPECT.dashCharges - 1, 1, 0, 0, 0]);
  assert.equal(world.fx.length, 0);

  input(world, p, { f: 'arena-grammar', op: 'dash', dx: 1, dy: 0 });
  assert.deepEqual(world.fx, [{ k: 'txt', id: 1, s: MSG.noCharge }]);
  assert.deepEqual(snapshot(world).p['1'], [EXPECT.dashCharges - 1, 1, 0, 0, 0]);

  p.roll = 0.1;
  playerTick(world, p, 0.05);
  assert.equal(p.prot, Math.max(0, ARENA.iframe));
  assert.deepEqual(snapshot(world).p['1'], [EXPECT.dashCharges - 1, 0, 0, 0, 0]);
  playerTick(world, p, ARENA.dashRecharge);
  assert.deepEqual(snapshot(world).p['1'], [ARENA.dashCharges, 0, 0, 0, 0]);

  const w2 = makeWorld();
  const q = addPlayer(w2, makePlayer(2));
  input(w2, q, { f: 'arena-grammar', op: 'dash' });
  assert.equal(q.dodgeDir, null);
  playerTick(w2, q, 0.3);
  assert.equal(q.wantDodge, false);
  assert.deepEqual(snapshot(w2).p['2'], [ARENA.dashCharges, 0, 0, 0, 0]);

  const w3 = makeWorld();
  const duelist = addPlayer(w3, makePlayer(3, { duel: true }));
  const bot = addPlayer(w3, makePlayer(4, { bot: true }));
  const dead = addPlayer(w3, makePlayer(5, { dead: true }));
  for (const who of [duelist, bot, dead]) input(w3, who, { f: 'arena-grammar', op: 'dash' });
  assert.deepEqual(snapshot(w3), { p: { 3: [ARENA.dashCharges, 0, 0, 0, 0] } });
  assert.equal(w3.fx.length, 0);

  for (const mode of [{ mode: 'br' }, { over: true }]) {
    const w = makeWorld(mode);
    const x = addPlayer(w, makePlayer(6));
    input(w, x, { f: 'arena-grammar', op: 'dash' });
    assert.equal(x.wantDodge, false);
    assert.equal(w.fx.length, 0);
  }
});

test('swap cooldown is pinned to the arena value on a fresh swap', () => {
  const world = makeWorld();
  const p = addPlayer(world, makePlayer(1));
  p.swapCd = 1.5;
  playerTick(world, p, 0.016);
  assert.equal(p.swapCd, ARENA.swapCd);

  for (const cd of [4, 3.5]) {
    p.swapCd = cd;
    playerTick(world, p, 0.016);
    assert.equal(p.swapCd, cd);
  }
  p.swapCd = 0;
  playerTick(world, p, 0.016);
  assert.equal(p.swapCd, 0);
  p.swapCd = 1.5;
  playerTick(world, p, 0.016);
  assert.equal(p.swapCd, ARENA.swapCd);
});

test('trial countdown drives sudden death and stalemate floor exactly once', () => {
  const world = makeWorld();
  const p = addPlayer(world, makePlayer(1, { name: 'Ash', x: 12.6, y: 7.2 }));
  input(world, p, { f: 'arena-grammar', op: 'trial', on: 1 });
  assert.deepEqual(world.fx, [
    { k: 'txt', id: 1, s: MSG.trialOn },
    { k: 'feed', s: 'Ash started an Arena Trial (180 s sudden death).', x: 13, y: 7 },
  ]);
  assert.deepEqual(snapshot(world).p['1'], [ARENA.dashCharges, 0, 1, 0, EXPECT.suddenDeath]);

  input(world, p, { f: 'arena-grammar', op: 'trial', on: true });
  assert.equal(world.fx.length, 2);

  playerTick(world, p, 10);
  assert.deepEqual(snapshot(world).p['1'], [ARENA.dashCharges, 0, 1, 0, EXPECT.suddenDeath - 10]);

  const floor = STALEMATE.start + STALEMATE.step * STALEMATE.maxStacks;
  playerTick(world, p, EXPECT.suddenDeath - 10);
  assert.equal(world.staleT, Math.max(0, floor));
  assert.deepEqual(snapshot(world).p['1'], [ARENA.dashCharges, 0, 1, 1, 0]);
  assert.deepEqual(world.fx.slice(2), [
    { k: 'txt', id: 1, s: MSG.sudden },
    { k: 'feed', s: MSG.sudden, x: 13, y: 7 },
  ]);

  playerTick(world, p, 5);
  assert.equal(world.fx.length, 4);

  input(world, p, { f: 'arena-grammar', op: 'trial', on: false });
  assert.deepEqual(snapshot(world).p['1'], [ARENA.dashCharges, 0, 0, 0, 0]);
  assert.equal(world.fx[world.fx.length - 1].s, MSG.trialOff);
});

test('trial start is refused in br/over and auto-cancelled on death or br', () => {
  const world = makeWorld();
  const p = addPlayer(world, makePlayer(1));
  input(world, p, { f: 'arena-grammar', op: 'trial', on: 'on' });
  assert.equal(snapshot(world).p['1'][2], 1);
  p.dead = true;
  playerTick(world, p, 1);
  p.dead = false;
  assert.deepEqual(snapshot(world).p['1'], [ARENA.dashCharges, 0, 0, 0, 0]);

  input(world, p, { f: 'arena-grammar', op: 'trial', on: 1 });
  world.mode = 'br';
  playerTick(world, p, 1);
  world.mode = 'arena';
  assert.deepEqual(snapshot(world).p['1'], [ARENA.dashCharges, 0, 0, 0, 0]);

  for (const extra of [{ mode: 'br' }, { over: true }]) {
    const w = makeWorld(extra);
    const q = addPlayer(w, makePlayer(2));
    input(w, q, { f: 'arena-grammar', op: 'trial', on: 1 });
    assert.deepEqual(snapshot(w).p['2'], [ARENA.dashCharges, 0, 0, 0, 0]);
    assert.equal(w.fx.length, 0);
  }
});

const PARTS = {
  core: {
    rel: '../shared/features/parts/arena-grammar/core.js',
    ranges: [
      [11, 96],
      [151, 183],
      [217, 247],
    ],
    decls: [
      'S',
      'MSG',
      'feedTrial',
      'freshRow',
      'stateOf',
      'rowOf',
      'isHuman',
      'isLivingHuman',
      'playersOf',
      'pushFx',
      'pushTxt',
      'pushFeed',
      'prune',
      'resolveMe',
      'stepCharges',
      'stepPending',
      'stepSwap',
      'init',
      'snapshot',
    ],
  },
  dash: {
    rel: '../shared/features/parts/arena-grammar/dash.js',
    ranges: [[98, 117]],
    decls: ['doDash'],
  },
  trial: {
    rel: '../shared/features/parts/arena-grammar/trial.js',
    ranges: [
      [119, 137],
      [185, 203],
    ],
    decls: ['doTrial', 'stepTrial'],
  },
  parent: {
    rel: '../shared/features/arena-grammar.js',
    ranges: [
      [1, 10],
      [139, 150],
      [204, 216],
      [248, 257],
    ],
    decls: ['input', 'playerTick', 'KIND'],
  },
};

function topDecls(src) {
  const out = [];
  for (const line of src.split(/\r?\n/)) {
    const m = line.match(/^(?:export\s+)?(?:function|const|let|var)\s+([A-Za-z_$][\w$]*)/);
    if (m) out.push(m[1]);
  }
  return out;
}

test('parts partition the original 1-257 source range exactly and stay acyclic', () => {
  const src = {};
  for (const [name, spec] of Object.entries(PARTS)) {
    src[name] = fs.readFileSync(fileURLToPath(new URL(spec.rel, import.meta.url)), 'utf8');
  }

  const seen = new Map();
  for (const [name, spec] of Object.entries(PARTS)) {
    for (const [a, b] of spec.ranges) {
      assert.ok(a >= 1 && b <= 257 && a <= b, `${name} range ${a}-${b}`);
      for (let n = a; n <= b; n++) {
        assert.equal(seen.has(n), false, `line ${n} covered twice (${seen.get(n)} and ${name})`);
        seen.set(n, name);
      }
    }
  }
  const missing = [];
  for (let n = 1; n <= 257; n++) if (!seen.has(n)) missing.push(n);
  assert.deepEqual(missing, [97, 118, 138, 184], 'only blank separator lines are unassigned');

  const owned = new Map();
  for (const [name, spec] of Object.entries(PARTS)) {
    const actual = topDecls(src[name]);
    assert.deepEqual(actual, spec.decls, `${name} declarations`);
    for (const d of actual) {
      assert.equal(owned.has(d), false, `${d} declared in both ${owned.get(d)} and ${name}`);
      owned.set(d, name);
    }
  }
  assert.equal(owned.size, 25);

  assert.equal(/doDash\(world, me, msg, st\)/.test(src.parent), true);
  assert.equal(/function\s+(doDash|doTrial|stepTrial|stepCharges|stepPending|stepSwap|snapshot|init|feedTrial)\b/.test(src.parent), false);
  assert.equal(/arena-grammar\.js/.test(src.core + src.dash + src.trial), false);
  assert.equal(/dash\.js|trial\.js/.test(src.core), false);
  assert.equal(/trial\.js/.test(src.dash), false);
  assert.equal(/dash\.js/.test(src.trial), false);
  assert.equal(/\.\/core\.js/.test(src.dash), true);
  assert.equal(/\.\/core\.js/.test(src.trial), true);
  for (const part of ['core', 'dash', 'trial']) {
    assert.equal(src.parent.includes(`./parts/arena-grammar/${part}.js`), true, `parent imports ${part}`);
  }
});
