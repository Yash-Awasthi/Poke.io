import test from 'node:test';
import assert from 'node:assert/strict';
import { Input } from '../public/js/input.js';
import { WorldCoreInput, acceptInput, inputEpoch, bumpEpoch } from '../shared/world/core-input.js';
import { DODGE_GUARD, STEADY, MAX_ROWS, WINDUP, MSG, S, stateOf, isWindupArmed, readSlot } from '../shared/features/parts/emerald-controls/shared.js';
import { doDodge, doLandingDodge } from '../shared/features/parts/emerald-controls/dodge.js';
import { doWindup, doRelease, windupFor } from '../shared/features/parts/emerald-controls/aim.js';
import { input as controlInput, playerTick, tick, snapshot } from '../shared/features/emerald-controls.js';

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function makeInput(opts = {}) {
  const renderer = { opts, cam: { z: 1 }, screenToWorld: (x, y) => [x, y] };
  const input = new Input(null, [], { now: () => 0, pad: () => null });
  input.mouse.x = 100;
  input.mouse.y = 0;
  input.mouse.seen = true;
  const me = { id: 1, x: 0, y: 0, r: 10, fa: 0 };
  return { input, renderer, me, players: [me] };
}

function makeWorld(opts = { windupInput: true }, time = 0) {
  return { opts, time, players: new Map(), fx: [] };
}

function addPlayer(world, id = 1, extra = {}) {
  const p = {
    id,
    x: 0,
    y: 0,
    r: 10,
    fa: 0,
    team: 0,
    wild: false,
    npc: false,
    bot: false,
    dead: false,
    stun: 0,
    roll: 0,
    dash: 0,
    status: '',
    dodgeCd: 0,
    duel: false,
    use: -1,
    ix: 0,
    iy: 0,
    aim: 0,
    ad: 250,
    pp: 5,
    moves: [1, 2, 3, 4],
    cd: [0, 0, 0, 0],
    ...extra,
  };
  world.players.set(id, p);
  return p;
}

function step(world, p, dt) {
  world.time += dt;
  playerTick(world, p, dt);
}

test('input keeps baseline seven keys unless windupInput is enabled', () => {
  const base = makeInput();
  base.input.keys.add('Digit1');
  const off = base.input.read(base.renderer, base.me, base.players);
  assert.deepEqual(Object.keys(off), ['ix', 'iy', 'aim', 'ad', 'use', 'dodge', 'throw']);
  assert.equal(off.use, 0);
  assert.equal(hasOwn(off, 'release'), false);
  assert.equal(hasOwn(off, 'held'), false);
  base.input.keys.delete('Digit1');
  const releasedOff = base.input.read(base.renderer, base.me, base.players);
  assert.deepEqual(Object.keys(releasedOff).sort(), ['ad', 'aim', 'dodge', 'ix', 'iy', 'throw', 'use']);
  assert.equal(releasedOff.release, undefined);

  const on = makeInput({ windupInput: true });
  on.input.keys.add('Digit2');
  let out = on.input.read(on.renderer, on.me, on.players);
  assert.equal(out.use, 1);
  assert.equal(out.held, 1);
  assert.equal(out.release, false);
  assert.deepEqual(Object.keys(out).sort(), ['ad', 'aim', 'dodge', 'held', 'ix', 'iy', 'release', 'throw', 'use']);
  out = on.input.read(on.renderer, on.me, on.players);
  assert.equal(out.release, false);
  on.input.keys.delete('Digit2');
  out = on.input.read(on.renderer, on.me, on.players);
  assert.equal(out.use, -1);
  assert.equal(out.release, true);
  assert.equal(out.held, 1);
  out = on.input.read(on.renderer, on.me, on.players);
  assert.equal(out.release, false);
  assert.equal(out.held, -1);
  const idle = on.input.read(on.renderer, null, []);
  assert.equal(idle.use, -1);
  assert.equal(idle.release, false);
  assert.equal(idle.held, -1);
});

test('core-input keeps epoch/sequence validation and stores release/held non-enumerably', () => {
  const W = WorldCoreInput(class {});
  const w = new W();
  const p = { id: 7 };
  assert.equal(w.setInput(p, { ix: 2, iy: 0, aim: 0, ad: 100, use: 2 }), true);
  assert.equal(p.use, 2);
  assert.equal(p.inputRelease, false);
  assert.equal(p.inputHeld, -1);
  assert.equal(Object.keys(p).includes('inputRelease'), false);
  assert.equal(Object.keys(p).includes('inputHeld'), false);
  assert.equal(Object.getOwnPropertyDescriptor(p, 'inputRelease').enumerable, false);
  assert.equal(Object.getOwnPropertyDescriptor(p, 'inputHeld').enumerable, false);

  assert.equal(w.setInput(p, { ix: 0, iy: 0, aim: 0, ad: 100, use: -1, release: true, held: 2 }), true);
  assert.equal(p.use, -1);
  assert.equal(p.inputRelease, true);
  assert.equal(p.inputHeld, 2);
  assert.equal(w.setInput(p, { ix: 0, iy: 0, aim: 0, ad: 100, use: 1, held: 9 }), true);
  assert.equal(p.inputHeld, -1);
  assert.equal(p.inputRelease, false);

  assert.equal(bumpEpoch(p), 1);
  assert.equal(w.setInput(p, { e: 1, q: 1, ix: 0, iy: 0, aim: 0, ad: 100, use: 0 }), true);
  assert.equal(w.setInput(p, { e: 1, q: 1, ix: 0, iy: 0, aim: 0, ad: 100, use: 1, release: true, held: 1 }), false);
  assert.equal(p.use, 0);
  assert.equal(p.inputRelease, false);
  assert.equal(w.setInput(p, { e: 0, q: 2, ix: 0, iy: 0, aim: 0, ad: 100, use: 2 }), false);
  assert.equal(p.use, 0);
  assert.equal(acceptInput(p, { e: 1, q: 2 }), true);
  assert.equal(inputEpoch(p), 1);
  assert.equal(Object.keys(p).includes('inputEpoch'), false);
});

test('windup constants, messages, pure helpers and opt-in arming', () => {
  assert.ok(Object.isFrozen(WINDUP));
  assert.deepEqual({ ...WINDUP }, { commit: 0.14, buffer: 0.18, landing: 0.22, ppGrace: 0.08 });
  for (const k of ['busy', 'cooling', 'early', 'steady', 'quick', 'empty', 'bad', 'windup', 'buffered', 'landing']) {
    assert.equal(typeof MSG[k], 'function');
    assert.equal(typeof MSG[k](), 'string');
  }
  assert.equal(MSG.busy(), 'Not now.');
  assert.equal(MSG.bad(), 'Unknown control.');
  assert.equal(readSlot(0), 0);
  assert.equal(readSlot(3), 3);
  assert.equal(readSlot(4), -1);
  assert.equal(readSlot('1'), -1);
  assert.equal(readSlot({ slot: 2 }), 2);
  assert.equal(isWindupArmed({ opts: { windupInput: true } }, {}), true);
  assert.equal(isWindupArmed({}, {}), false);
  assert.equal(isWindupArmed({ opts: { windupInput: true } }, { dead: true }), false);
  assert.equal(DODGE_GUARD, 0.25);
  assert.equal(STEADY.max, 1);
  assert.equal(MAX_ROWS, 8);
});

test('windup flag off keeps baseline aim, dodge and snapshot behavior', () => {
  const world = makeWorld({});
  const p = addPlayer(world);
  p.use = 2;
  world.time = 0.5;
  playerTick(world, p, 0.5);
  assert.equal(S.get(world), undefined);
  assert.equal(hasOwn(p, 'windupCommit'), false);
  assert.deepEqual(snapshot(world), { p: { 1: [1, 0, 0, 0] } });

  const st = stateOf(world);
  doDodge(world, p, { dx: 1, dy: 0 }, st);
  assert.equal(p.wantDodge, true);
  assert.equal(st.guard.get(1), 0.5);
  assert.equal(windupFor(world, 1), null);
});

test('holding commits once at the window end; PP and snapshot rows stay untouched', () => {
  const world = makeWorld();
  const p = addPlayer(world);
  p.use = 1;
  step(world, p, 0.05);
  const wf = windupFor(world, p.id);
  assert.ok(Object.isFrozen(wf));
  assert.equal(wf.slot, 1);
  assert.equal(wf.phase, 'windup');
  assert.ok(wf.rem > 0 && wf.rem < WINDUP.commit);
  assert.equal(hasOwn(p, 'windupCommit'), false);

  step(world, p, 0.05);
  assert.equal(hasOwn(p, 'windupCommit'), false);
  step(world, p, 0.04);
  assert.equal(hasOwn(p, 'windupCommit'), true);
  assert.equal(p.windupCommit.slot, 1);
  assert.equal(p.windupCommit.at, world.time);
  assert.equal(Object.getOwnPropertyDescriptor(p, 'windupCommit').enumerable, false);
  assert.equal(Object.keys(p).includes('windupCommit'), false);
  assert.equal(windupFor(world, p.id).phase, 'committed');
  assert.equal(windupFor(world, p.id).rem, 0);

  const row = snapshot(world).p[p.id];
  assert.deepEqual(row, [1, 0, 0, 0]);
  assert.equal(row.length, 4);
  assert.equal(p.pp, 5);
  assert.deepEqual(p.moves, [1, 2, 3, 4]);
  assert.deepEqual(p.cd, [0, 0, 0, 0]);
});

test('release inside the commit window commits; dodge cancels pending with no PP write', () => {
  const world = makeWorld();
  const p = addPlayer(world);
  p.use = 2;
  step(world, p, 0.05);
  p.use = -1;
  p.inputRelease = true;
  step(world, p, 0.02);
  assert.equal(p.windupCommit.slot, 2);
  assert.equal(Object.getOwnPropertyDescriptor(p, 'windupCommit').enumerable, false);
  const rec = stateOf(world).windup.get(p.id);
  assert.equal(rec.released, true);
  assert.equal(rec.committed, true);
  assert.equal(p.pp, 5);
  assert.deepEqual(p.moves, [1, 2, 3, 4]);

  const w2 = makeWorld();
  const q = addPlayer(w2, 2);
  q.use = 0;
  step(w2, q, 0.04);
  assert.equal(windupFor(w2, q.id).phase, 'windup');
  q.roll = 0.1;
  step(w2, q, 0.01);
  doDodge(w2, q, { dx: 1, dy: 0 }, stateOf(w2));
  assert.equal(windupFor(w2, q.id), null);
  assert.equal(hasOwn(q, 'windupCommit'), false);
  assert.equal(q.wantDodge, true);
  assert.equal(q.pp, 5);
  assert.deepEqual(q.moves, [1, 2, 3, 4]);

  const w3 = makeWorld();
  const r = addPlayer(w3, 3);
  const st3 = stateOf(w3);
  doWindup(w3, r, { slot: 1 }, st3);
  st3.windup.get(3).t = WINDUP.commit + WINDUP.ppGrace;
  assert.equal(doRelease(w3, r, {}, st3), true);
  assert.equal(r.windupCommit.slot, 1);
  const at = r.windupCommit.at;
  assert.equal(doRelease(w3, r, {}, st3), true);
  assert.equal(r.windupCommit.at, at);
});

test('malformed ops are rejected with existing text; valid windup/release stay silent', () => {
  const world = makeWorld();
  const p = addPlayer(world);
  const st = stateOf(world);

  controlInput(world, p, { op: 'windup', slot: 9 });
  assert.equal(world.fx.length, 1);
  assert.equal(world.fx[0].k, 'txt');
  assert.equal(world.fx[0].s, MSG.empty());
  assert.equal(windupFor(world, p.id), null);

  world.fx.length = 0;
  controlInput(world, p, { op: 'bogus' });
  assert.equal(world.fx.length, 1);
  assert.equal(world.fx[0].s, MSG.bad());

  world.fx.length = 0;
  controlInput(world, p, { op: 'release' });
  assert.equal(world.fx.length, 0);

  p.roll = 0.1;
  world.time = 1;
  assert.doesNotThrow(() => doLandingDodge(world, p, { dx: 0, dy: 0 }, st));
  assert.equal(world.fx.at(-1).s, MSG.bad());
  assert.ok(!p.wantDodge);

  p.roll = 0;
  world.fx.length = 0;
  controlInput(world, p, { op: 'windup', slot: 1 });
  assert.equal(world.fx.length, 0);
  assert.equal(windupFor(world, p.id).phase, 'windup');
  controlInput(world, p, { op: 'release' });
  assert.equal(hasOwn(p, 'windupCommit'), true);
  assert.equal(p.windupCommit.slot, 1);
  assert.equal(world.fx.length, 0);
});

test('landing dodge opens guard during a roll and in the landing grace, not after', () => {
  const world = makeWorld();
  const p = addPlayer(world);
  const st = stateOf(world);
  world.time = 2;
  p.roll = 0.1;
  p.dodgeCd = 0;
  doDodge(world, p, { dx: 0, dy: 1 }, st);
  assert.equal(p.wantDodge, true);
  assert.deepEqual(p.dodgeDir, { ix: 0, iy: 1 });
  assert.equal(st.guard.get(p.id), 2);
  assert.equal(st.landing.get(p.id), 2.1);

  p.roll = 0;
  p.wantDodge = false;
  world.time = 2.12;
  st.guard.delete(p.id);
  assert.equal(doLandingDodge(world, p, { dx: 1, dy: 0 }, st), true);
  assert.equal(p.wantDodge, true);
  assert.equal(st.guard.get(p.id), 2.12);

  p.wantDodge = false;
  world.time = 2.1 + WINDUP.landing + 0.01;
  st.guard.delete(p.id);
  assert.equal(doLandingDodge(world, p, { dx: 1, dy: 0 }, st), false);
  assert.equal(p.wantDodge, false);
  assert.equal(st.guard.has(p.id), false);

  const w2 = makeWorld();
  const q = addPlayer(w2, 4);
  const s2 = stateOf(w2);
  w2.time = 5;
  q.roll = 0.05;
  q.dodgeCd = 0.3;
  doDodge(w2, q, { dx: 1, dy: 0 }, s2);
  assert.ok(!q.wantDodge);
  assert.equal(w2.fx.length, 1);
  assert.ok(w2.fx[0].s.startsWith('Dodge recharging'));
});

test('buffered slot replaces older presses, expires, and commits once on the first legal frame', () => {
  const world = makeWorld();
  const p = addPlayer(world);
  p.roll = 0.3;
  p.use = 1;
  step(world, p, 0.02);
  let wf = windupFor(world, p.id);
  assert.equal(wf.phase, 'buffered');
  assert.equal(wf.slot, 1);
  assert.ok(wf.rem > 0);
  assert.equal(hasOwn(p, 'windupCommit'), false);

  p.use = 2;
  step(world, p, 0.02);
  wf = windupFor(world, p.id);
  assert.equal(wf.slot, 2);
  assert.equal(world.fx.length, 0);

  p.roll = 0.25;
  step(world, p, 0.05);
  assert.equal(windupFor(world, p.id).phase, 'buffered');

  p.roll = 0;
  step(world, p, 0.01);
  assert.equal(hasOwn(p, 'windupCommit'), true);
  assert.equal(p.windupCommit.slot, 2);
  assert.equal(Object.getOwnPropertyDescriptor(p, 'windupCommit').enumerable, false);
  assert.equal(windupFor(world, p.id).phase, 'committed');
  const at = p.windupCommit.at;

  step(world, p, 0.05);
  assert.equal(p.windupCommit.at, at);
  assert.equal(windupFor(world, p.id).phase, 'committed');
  assert.equal(p.pp, 5);
  assert.deepEqual(p.moves, [1, 2, 3, 4]);
  assert.deepEqual(snapshot(world).p[p.id], [1, 0, 0, 0]);

  const w2 = makeWorld();
  const q = addPlayer(w2, 5);
  q.roll = 1;
  q.use = 0;
  step(w2, q, 0.01);
  assert.equal(windupFor(w2, q.id).phase, 'buffered');
  step(w2, q, WINDUP.buffer);
  assert.equal(windupFor(w2, q.id), null);
  step(w2, q, 0.05);
  assert.equal(windupFor(w2, q.id), null);
  assert.equal(hasOwn(q, 'windupCommit'), false);
});

test('two worlds stay isolated, dt<=0 is idempotent, dead cancels and tick prunes', () => {
  const a = makeWorld();
  const b = makeWorld();
  const pa = addPlayer(a, 1);
  const pb = addPlayer(b, 1);
  pa.use = 1;
  step(a, pa, 0.02);
  assert.equal(windupFor(a, 1).phase, 'windup');
  assert.equal(windupFor(b, 1), null);
  const before = windupFor(a, 1).rem;
  playerTick(a, pa, 0);
  playerTick(a, pa, -0.05);
  assert.equal(windupFor(a, 1).rem, before);

  pb.use = 3;
  step(b, pb, 0.02);
  assert.equal(windupFor(a, 1).slot, 1);
  assert.equal(windupFor(b, 1).slot, 3);

  pa.dead = true;
  playerTick(a, pa, 0.01);
  assert.equal(windupFor(a, 1), null);
  assert.equal(hasOwn(pa, 'windupCommit'), false);
  a.players.delete(1);
  tick(a, 0.1);
  assert.equal(stateOf(a).windup.has(1), false);
  assert.equal(stateOf(a).prevUse.has(1), false);
  assert.equal(stateOf(a).landing.has(1), false);
});
