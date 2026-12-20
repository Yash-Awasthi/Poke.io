// P2-H-2b: impact-stop freeze seam in WorldCoreTick.tick. Frozen frames drain fx and run init/tick
// hooks with zero simulation dt; no impacts or options off keep every tick path and RNG draw identical.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World } from '../shared/sim.js';
import impactStop, { STOP, impactStopActive, impactStopAdvance, impactStopLeft, impactStopRequest, impactStopScale, impactStopState } from '../shared/features/impact-stop.js';

const FULL = new URL('../data/game.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url)));
const DT = 1 / 30;
const INPUT = { ix: 1, iy: 0, aim: 0, use: 0, dodge: false, throw: false };

function makeWorld(seed = 20261220, opts) {
  const w = new World(data, opts === undefined ? { seed } : { seed, impactStop: opts });
  const me = w.addPlayer('me', 'charmander');
  return { w, me };
}

function sizeOf(v) {
  if (!v) return 0;
  if (typeof v.size === 'number') return v.size;
  if (Array.isArray(v)) return v.length;
  return typeof v === 'object' ? Object.keys(v).length : 0;
}

function sigOf(v) {
  if (v == null) return 'none';
  if (v instanceof Map) return JSON.stringify([...v.values()].slice(0, 8));
  if (Array.isArray(v)) return JSON.stringify(v.slice(0, 8));
  try {
    return JSON.stringify(v).slice(0, 240);
  } catch {
    return 'unprintable';
  }
}

const projSig = w => sigOf(w.proj ?? w.projs ?? w.projectiles);
const meSig = p => JSON.stringify({ x: p.x, y: p.y, faceT: p.faceT, stT: p.stT, cd: p.cd });

// Spy on world tick methods: records call order and normalized arguments, plus RNG draw count.
function spyWorld(w) {
  const calls = [];
  const counts = {};
  const names = [
    'stepField',
    'step',
    'stepEggs',
    'stepSites',
    'stepRelics',
    'stepMysteries',
    'stepProj',
    'stepAreas',
    'stepZone',
    'stepSky',
    'stepEvents',
    'upkeepWanderers',
    'stepExpedition',
    'stepDefense',
    'stepTeamChallenge',
    'stepHosted',
    'spawnOrb',
    'recycle',
    'upkeepWild',
  ];
  const norm = v => (typeof v === 'number' ? v : v === null ? 'null' : typeof v === 'object' ? 'obj' : typeof v);
  for (const name of names) {
    counts[name] = 0;
    const orig = w[name];
    if (typeof orig !== 'function') continue;
    w[name] = function (...args) {
      counts[name]++;
      calls.push([name, ...args.map(norm)]);
      return orig.apply(this, args);
    };
  }
  let rand = 0;
  const origRand = w.rand;
  if (typeof origRand === 'function') {
    w.rand = function (...args) {
      rand++;
      return origRand.apply(this, args);
    };
  }
  return { calls, counts, rand: () => rand };
}

test('impact-stop helpers are no-ops on a world with no ledger state', () => {
  const plain = {};
  assert.equal(impactStopAdvance(plain, DT), 0);
  assert.equal(impactStopScale(plain), 1);
  assert.equal(impactStopLeft(plain), 0);
  assert.equal(impactStopActive(plain), false);
});

test('off or no-impact ticks keep the baseline call order, dt args and RNG draw count', () => {
  const a = makeWorld(4242, false);
  impactStop.init(a.w);
  const b = makeWorld(4242); // impact-stop on, no impact events
  const sa = spyWorld(a.w);
  const sb = spyWorld(b.w);
  for (let i = 0; i < 6; i++) {
    a.w.tick(DT);
    b.w.tick(DT);
  }
  assert.deepEqual(sa.calls, sb.calls, 'tick call order and dt args must match baseline');
  assert.equal(sa.rand(), sb.rand(), 'RNG draw count must match baseline');
  assert.equal(a.w.time, b.w.time);
  assert.ok(sa.counts.stepField === 6 && sa.counts.step >= 6);
  assert.ok(sa.counts.recycle === 6 && sa.counts.upkeepWild === 6);
});

test('a frozen tick pauses time, players, projectiles, ambient upkeep and RNG while still running hooks', () => {
  const { w, me } = makeWorld(777);
  w.tick(DT);
  w.setInput(me, { ...INPUT, throw: true });
  w.tick(DT);
  w.setInput(me, INPUT);
  const left = impactStopRequest(w, STOP.heavy, 'freeze-1', 'impact');
  assert.ok(left > 0 && left <= STOP.heavy);
  const spy = spyWorld(w);
  const time0 = w.time;
  const me0 = meSig(me);
  const proj0 = projSig(w);
  const orbs0 = sizeOf(w.orbs);
  const players0 = sizeOf(w.players);
  const rand0 = spy.rand();
  w.tick(DT);
  assert.equal(w.time, time0, 'frozen tick must not advance world.time');
  assert.equal(meSig(me), me0, 'frozen tick must not move players or timers');
  assert.equal(projSig(w), proj0, 'frozen tick must not move projectiles');
  assert.equal(sizeOf(w.orbs), orbs0);
  assert.equal(sizeOf(w.players), players0);
  assert.equal(spy.counts.spawnOrb, 0, 'ambient spawn skipped while frozen');
  assert.equal(spy.counts.recycle, 0, 'recycle skipped while frozen');
  assert.equal(spy.counts.upkeepWild, 0, 'upkeepWild skipped while frozen');
  assert.equal(spy.rand(), rand0, 'frozen tick must not draw RNG');
  assert.ok(spy.counts.stepField === 1 && spy.counts.step > 0);
  assert.equal(spy.counts.stepProj, 1);
  assert.equal(spy.counts.stepHosted, 1);
});

test('a heavy hit queues one freeze window on the next tick and resumes exact baseline dt after expiry', () => {
  const { w, me } = makeWorld(909);
  w.setInput(me, INPUT);
  w.tick(DT);
  const origStep = w.step;
  let armed = true;
  w.step = function (p, dt) {
    const out = origStep.call(this, p, dt);
    if (armed && p === me) {
      armed = false;
      this.fx.push({ k: 'break', dur: STOP.heavy });
    }
    return out;
  };
  w.tick(DT);
  assert.ok(impactStopLeft(w) > 0 && impactStopLeft(w) <= STOP.heavy, 'impact fx queued a freeze window');
  let frozen = 0;
  let resumed = false;
  for (let i = 0; i < 20; i++) {
    const t0 = w.time;
    const s0 = meSig(me);
    w.tick(DT);
    if (w.time === t0) {
      frozen++;
      assert.equal(meSig(me), s0, 'frozen tick inside window must not move the player');
    } else {
      assert.ok(Math.abs(w.time - t0 - DT) < 1e-12, 'resume tick advances by full dt');
      resumed = true;
      break;
    }
  }
  assert.ok(frozen >= 1, 'heavy hit froze at least one tick');
  assert.ok(frozen <= Math.ceil(STOP.max / DT), 'freeze window bounded by STOP.max');
  assert.ok(resumed, 'simulation resumed after the freeze window');
  assert.equal(impactStopLeft(w), 0);
  assert.equal(impactStopScale(w), 1);
});

test('one freeze per deduped impact key and requests clamp to STOP.max', () => {
  const { w } = makeWorld(1212);
  w.tick(DT);
  const key = { hit: 1 };
  const a = impactStopRequest(w, 0.1, key, 'impact');
  const b = impactStopRequest(w, 0.1, key, 'impact');
  assert.equal(a, 0.1);
  assert.equal(b, 0.1);
  assert.equal(impactStopState(w).count, 1, 'duplicate key must not queue a second freeze');
  w.tick(DT);
  const leftNow = impactStopLeft(w);
  assert.ok(leftNow > 0 && leftNow < 0.1);
  const dup = impactStopRequest(w, 0.12, key, 'impact');
  assert.equal(dup, leftNow, 'duplicate key must not extend an active window');
  assert.equal(impactStopState(w).count, 1);
  const c = impactStopRequest(w, 0.12, 'other-key', 'impact');
  assert.equal(c, 0.12);
  assert.equal(impactStopState(w).count, 2);
  const big = impactStopRequest(w, 10, 'huge', 'impact');
  assert.equal(big, STOP.max, 'freeze duration clamps to STOP.max');
  assert.equal(impactStopLeft(w), STOP.max);
  assert.equal(impactStopLeft(w) <= STOP.max, true);
});

test('options off disables the freeze ledger and leaves ticks unfrozen', () => {
  for (const cfg of [false, { on: false }, { mode: 'off' }]) {
    const { w } = makeWorld(3131, cfg);
    impactStop.init(w);
    assert.equal(impactStopActive(w), false);
    const req = impactStopRequest(w, STOP.max, 'off-key', 'impact');
    assert.equal(req, 0, 'request must be ignored when impact-stop is off');
    assert.equal(impactStopLeft(w), 0);
    assert.equal(impactStopScale(w), 1);
    w.tick(DT);
    assert.equal(impactStopLeft(w), 0);
    const t0 = w.time;
    w.tick(DT);
    assert.ok(Math.abs(w.time - t0 - DT) < 1e-12, 'off ticks advance at full dt');
  }
});

test('zero and non-finite dt stay safe while frozen', () => {
  const { w, me } = makeWorld(5151);
  w.tick(DT);
  impactStopRequest(w, STOP.heavy, 'edge-key', 'impact');
  const time0 = w.time;
  const me0 = meSig(me);
  const left0 = impactStopLeft(w);
  for (const dt of [0, NaN, Infinity, -DT, undefined]) {
    w.tick(dt);
    assert.equal(w.time, time0, 'bad dt during freeze must not advance time');
    assert.equal(meSig(me), me0);
    assert.equal(impactStopLeft(w), left0, 'bad dt must not decay the freeze ledger');
    assert.equal(impactStopScale(w), 0);
  }
  let resumed = false;
  for (let i = 0; i < 6; i++) {
    w.tick(DT);
    if (w.time > time0) {
      resumed = true;
      break;
    }
  }
  assert.ok(resumed, 'resumes once the window expires');
});

test('fx queued during a frozen tick still reaches featureOnEvent', () => {
  const { w } = makeWorld(6161);
  w.tick(DT);
  impactStopRequest(w, 0.04, 'fx-key', 'impact');
  const origStepField = w.stepField;
  let once = true;
  w.stepField = function (dt) {
    const out = origStepField.call(this, dt);
    if (once) {
      once = false;
      this.fx.push({ k: 'break', dur: STOP.max });
    }
    return out;
  };
  const time0 = w.time;
  w.tick(DT);
  assert.equal(w.time, time0, 'tick was frozen');
  assert.equal(impactStopLeft(w), STOP.max, 'drained break fx extended freeze via onEvent on frozen tick');
});
