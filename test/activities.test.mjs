// BR-ACTIVITIES (user_requirement.md item 23): Town Circuit time-trial race, first non-battle activity.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World, TILE, FLY_COST, T } from '../shared/sim.js';
import { RACE, RACE_FEED, RACE_RULE, hash32, raceCourse } from '../shared/activities.js';
import { createRoom, encodeSnapshot } from '../server/room.mjs';

const FULL = new URL('../data/game.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url)));
const src = rel => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const quiet = { log() {}, warn() {} };

const mk = (seed = 20261219, opts = {}) => {
  const w = new World(data, { seed, wilds: 0, events: false, story: false, ...opts });
  w.players.clear();
  return w;
};
const townPlayer = (w, town, lvl = 20, name = 'Racer') => {
  const sp = w.starters[0];
  const p = w.addPlayer(name, sp, { lvl });
  w.place(p, sp, sp, lvl, town.x, town.y);
  p.prot = 0;
  p.calm = 5;
  p.race = null;
  p.raceCd = 0;
  return p;
};
const countRand = w => {
  let n = 0;
  const r = w.rand;
  w.rand = () => {
    n++;
    return r();
  };
  return () => {
    w.rand = r;
    return n;
  };
};
// F2 routes addPlayer/reset creation rolls through the labeled 'progress' stream.
const countProgressRolls = w => {
  let n = 0;
  const orig = w.roll;
  w.roll = function (label, source, consumer) {
    if (source === 'progress') n++;
    return orig.call(this, label, source, consumer);
  };
  return () => {
    delete w.roll;
    return n;
  };
};
function fakeSocket() {
  const handlers = {};
  const sent = [];
  return {
    readyState: 1,
    sent,
    on(ev, fn) {
      handlers[ev] = fn;
    },
    send(s) {
      sent.push(JSON.parse(s));
    },
    close() {
      this.readyState = 3;
    },
    fire(ev, arg) {
      handlers[ev]?.(arg);
    },
    last(type) {
      return sent.filter(m => m.t === type).at(-1);
    },
  };
}

test('activities module: RACE constants, rule, feeds and source are pure and frozen', () => {
  assert.ok(Object.isFrozen(RACE) && Object.isFrozen(RACE_FEED));
  assert.deepEqual({ ...RACE }, { gates: 3, time: 60, gateR: 80, cd: 60, calm: 2, r0: 240, r1: 560, minGap: 140, maxGapDeg: 20, expMul: 4, rewardPts: 1 });
  assert.equal(typeof RACE_RULE, 'string');
  assert.match(RACE_FEED.start('Viridian'), /Town Circuit started in Viridian/);
  assert.equal(RACE_FEED.gate(2, 3), 'Gate 2/3!');
  assert.equal(RACE_FEED.done('Viridian'), 'Town Circuit complete in Viridian!');
  assert.match(RACE_FEED.timeout('Viridian'), /timed out/);
  assert.match(RACE_FEED.cool(12.2), /13s left/);
  assert.match(RACE_FEED.noFly(), /fly during a race/);
  assert.match(RACE_FEED.noDuel(), /catch duel during a race/);
  assert.equal(hash32('race', 1), hash32('race', 1));
  assert.notEqual(hash32('race', 1), hash32('race', 2));
  for (const rel of ['../shared/activities.js', '../shared/world/activities.js']) {
    const s = src(rel);
    assert.ok(!/Math\.random|Date\.now|new Date|performance\.now|window\.|document\./.test(s), `${rel} is deterministic and DOM-free`);
  }
});

test('raceCourse is deterministic per seed, region and town, with 3 gates on the annulus', () => {
  const w = mk();
  const t = w.towns[0];
  const a = raceCourse(w.seed, t.region, t);
  const b = raceCourse(w.seed, t.region, t);
  assert.deepEqual(a, b);
  assert.equal(a.length, 3);
  for (let i = 0; i < 3; i++) {
    assert.equal(a[i].i, i);
    assert.ok(Number.isInteger(a[i].x) && Number.isInteger(a[i].y));
    const d = Math.hypot(a[i].x - t.x, a[i].y - t.y);
    assert.ok(d >= RACE.r0 - 1 && d <= RACE.r1 + 1, `gate ${i} on annulus (${d})`);
  }
  assert.equal(new Set(a.map(g => `${g.x},${g.y}`)).size, 3, 'gates are distinct');
  const otherSeed = raceCourse(w.seed + 1, t.region, t);
  assert.notDeepEqual(a, otherSeed, 'a different seed changes the course');
  const otherTown = w.towns.find(x => x.id !== t.id);
  assert.notDeepEqual(a, raceCourse(w.seed, otherTown.region, otherTown), 'a different town changes the course');
  assert.deepEqual(raceCourse(w.seed, t.region, null), []);
  assert.deepEqual(raceCourse(w.seed, -1, t), []);
  assert.deepEqual(raceCourse(w.seed, t.region, { id: 1, x: NaN, y: 0 }), []);
});

test('startRace builds three walkable own-region gates at least minGap apart across seeds and towns', () => {
  let started = 0;
  for (const seed of [1, 7, 42, 20261219, 99]) {
    const w = mk(seed);
    for (const region of [0, 1, 5, 10, 24]) {
      const t = w.towns.find(x => x.region === region) || w.towns[region];
      const p = townPlayer(w, t, 20, `R${started}`);
      assert.equal(w.startRace(p), true, `seed ${seed} region ${region} starts`);
      const r = p.race;
      assert.equal(r.gates.length, 3);
      assert.equal(r.cp, 0);
      assert.equal(r.t, 0);
      assert.equal(r.lim, RACE.time);
      assert.equal(r.region, t.region);
      assert.equal(r.town, t.id);
      for (let i = 0; i < 3; i++) {
        const g = r.gates[i];
        assert.equal(w.regionOf(g.x, g.y), r.region, `gate ${i} in own region`);
        assert.notEqual(w.tile(g.x, g.y), T.LAVA);
        assert.equal(w.solid(null, g.x, g.y), false, `gate ${i} is walkable`);
        if (i > 0) assert.ok(Math.hypot(g.x - r.gates[i - 1].x, g.y - r.gates[i - 1].y) >= RACE.minGap, 'gates keep minGap');
      }
      w.players.delete(p.id);
      started++;
    }
  }
  assert.equal(started, 25);
  // raceGateSpot returns null when every candidate is unwalkable, and snaps to a nearby free spot otherwise.
  const walls = { regionOf: () => 0, wandererWalkable: () => false };
  assert.equal(World.prototype.raceGateSpot.call(walls, 0, 100, 100, []), null);
  const w = mk();
  const t = w.towns[0];
  const first = w.raceGateSpot(t.region, t.x, t.y, []);
  assert.ok(Array.isArray(first) && w.regionOf(first[0], first[1]) === t.region);
  assert.equal(w.raceGateSpot(t.region, first[0] + 10, first[1], [{ x: first[0], y: first[1] }]).length, 2, 'snaps away from a taken gate');
});

test('startRace refuses blocked states without changing race state', () => {
  const w = mk();
  const t = w.towns[0];
  const p = townPlayer(w, t);
  // Outside any town.
  p.x = TILE * 5;
  p.y = TILE * 5;
  assert.ok(!w.nearTown(p.x, p.y), 'test point is outside towns');
  w.fx.length = 0;
  assert.equal(w.startRace(p), false);
  assert.equal(p.race, null);
  assert.ok(w.fx.some(f => f.s === RACE_FEED.noTown()));
  // Back in town but not calm.
  p.x = t.x;
  p.y = t.y;
  p.calm = 1;
  assert.equal(w.startRace(p), false);
  assert.equal(p.race, null);
  // Calm and alive, then each blocked condition in turn.
  p.calm = 5;
  for (const mutate of [x => (x.dead = true), x => (x.bot = true), x => (x.wild = true), x => (x.npc = { kind: 'gym' }), x => (x.duel = { id: 999, t: 0 }), x => (x.raceCd = 5)]) {
    const q = townPlayer(w, t, 20, 'Guard');
    mutate(q);
    assert.equal(w.startRace(q), false);
    assert.equal(q.race, null);
    w.players.delete(q.id);
  }
  const br = mk(20261219, { mode: 'br' });
  const bp = townPlayer(br, br.towns[0]);
  assert.equal(br.startRace(bp), false);
  assert.equal(bp.race, null);
  w.over = 1;
  assert.equal(w.startRace(p), false);
  w.over = 0;
  // A valid race blocks a second start.
  assert.equal(w.startRace(p), true);
  w.fx.length = 0;
  assert.equal(w.startRace(p), false);
  assert.ok(w.fx.some(f => f.s === RACE_FEED.busy()));
  assert.ok(p.race);
});

test('gates advance once in order and only inside the gate radius', () => {
  const w = mk();
  const p = townPlayer(w, w.towns[0]);
  assert.equal(w.startRace(p), true);
  const r = p.race;
  // Standing at the town centre is outside gate 0 (r0 >= 240 > gateR 80).
  w.stepRace(p, 0.1);
  assert.equal(r.cp, 0);
  // Inside gateR of gate 0 advances once.
  p.x = r.gates[0].x + RACE.gateR - 1;
  p.y = r.gates[0].y;
  w.stepRace(p, 0.1);
  assert.equal(r.cp, 1);
  // Staying there or visiting the next gate out of order does nothing.
  w.stepRace(p, 0.1);
  assert.equal(r.cp, 1);
  p.x = r.gates[2].x;
  p.y = r.gates[2].y;
  w.stepRace(p, 0.1);
  assert.equal(r.cp, 1, 'gate 2 does not count before gate 1');
  // Gate 1 then gate 2.
  p.x = r.gates[1].x;
  p.y = r.gates[1].y;
  w.stepRace(p, 0.1);
  assert.equal(r.cp, 2);
  p.x = r.gates[2].x;
  p.y = r.gates[2].y;
  w.stepRace(p, 0.1);
  assert.equal(p.race, null, 'third gate finishes the race');
  assert.equal(r.cp, 3);
  // Outside the radius never advances.
  const w2 = mk();
  const q = townPlayer(w2, w2.towns[0]);
  w2.startRace(q);
  q.x = q.race.gates[0].x + RACE.gateR + 1;
  q.y = q.race.gates[0].y;
  w2.stepRace(q, 0.1);
  assert.equal(q.race.cp, 0);
});

test('finishRace pays lvlChunk * expMul EXP and one upgrade point once, sets cooldown and emits fx', () => {
  const w = mk();
  const p = townPlayer(w, w.towns[0]);
  assert.equal(w.startRace(p), true);
  const chunk = w.lvlChunk(p);
  const exp0 = p.exp,
    pts0 = p.pts;
  const r = p.race;
  for (let i = 0; i < 3; i++) {
    p.x = r.gates[i].x;
    p.y = r.gates[i].y;
    w.fx.length = 0;
    w.stepRace(p, 0.05);
  }
  assert.equal(p.race, null);
  assert.equal(p.raceCd, RACE.cd);
  assert.ok(Math.abs(p.exp - exp0 - chunk * RACE.expMul) < 1e-6, `EXP delta is lvlChunk * ${RACE.expMul} (${p.exp - exp0} vs ${chunk * RACE.expMul})`);
  assert.equal(p.pts, pts0 + RACE.rewardPts);
  assert.ok(w.fx.some(f => f.k === 'txt' && f.s === RACE_FEED.done(w.towns[0].n)));
  const feed = w.fx.find(f => f.k === 'feed' && f.s === RACE_FEED.done(w.towns[0].n));
  assert.ok(feed && Number.isFinite(feed.x) && Number.isFinite(feed.y), 'completion feed carries position');
  const exp1 = p.exp,
    pts1 = p.pts;
  assert.equal(w.stepRace(p, 0.05), false, 'no race means no second payout');
  assert.equal(p.exp, exp1);
  assert.equal(p.pts, pts1);
  // Second race after the cooldown pays again exactly once (start the level fresh so no level-up grants extra points).
  p.raceCd = 0;
  p.calm = 5;
  p.exp = w.expAt(p.sp, p.lvl);
  p.x = w.towns[0].x;
  p.y = w.towns[0].y;
  assert.equal(w.startRace(p), true);
  const r2 = p.race;
  const exp2 = p.exp,
    pts2 = p.pts,
    lvl2 = p.lvl;
  for (let i = 0; i < 3; i++) {
    p.x = r2.gates[i].x;
    p.y = r2.gates[i].y;
    w.stepRace(p, 0.05);
  }
  assert.equal(p.lvl, lvl2, 'fresh-level half-level reward does not level up');
  assert.equal(p.pts, pts2 + RACE.rewardPts, 'one point per completed race');
  assert.ok(Math.abs(p.exp - exp2 - chunk * RACE.expMul) < 1e-6, 'second race pays the same EXP chunk');
  assert.equal(p.raceCd, RACE.cd);
});

test('timeout and cancel pay nothing and set the cooldown; death cancels in step', () => {
  const w = mk();
  const p = townPlayer(w, w.towns[0]);
  w.startRace(p);
  const exp0 = p.exp,
    pts0 = p.pts;
  w.fx.length = 0;
  w.stepRace(p, RACE.time + 0.01);
  assert.equal(p.race, null);
  assert.equal(p.raceCd, RACE.cd);
  assert.equal(p.exp, exp0);
  assert.equal(p.pts, pts0);
  assert.ok(w.fx.some(f => f.s === RACE_FEED.timeout(w.towns[0].n)));
  // Cancel via endRace.
  p.raceCd = 0;
  p.calm = 5;
  assert.equal(w.startRace(p), true);
  w.fx.length = 0;
  assert.equal(w.endRace(p, 'cancel'), true);
  assert.equal(p.race, null);
  assert.equal(p.raceCd, RACE.cd);
  assert.equal(p.exp, exp0);
  assert.equal(p.pts, pts0);
  assert.ok(w.fx.some(f => f.s === RACE_FEED.left()));
  assert.equal(w.endRace(p, 'cancel'), false, 'no race, nothing to end');
  // Death cancels the race through step without reward.
  p.raceCd = 0;
  p.calm = 5;
  assert.equal(w.startRace(p), true);
  p.dead = true;
  w.fx.length = 0;
  w.step(p, 1 / 60);
  assert.equal(p.race, null);
  assert.equal(p.raceCd, RACE.cd);
  assert.equal(p.exp, exp0);
  assert.equal(p.pts, pts0);
  assert.ok(w.fx.some(f => f.s === RACE_FEED.left()));
});

test('fly and catch duels are refused while racing; reset clears race and cooldown with 8 draws', () => {
  const w = mk(7);
  const p = townPlayer(w, w.towns[0]);
  const dest = w.towns[1];
  p.pts = FLY_COST + 1;
  assert.equal(w.startRace(p), true);
  p.raceCd = 0;
  p.calm = 5;
  const x = p.x,
    y = p.y,
    pts = p.pts;
  w.fx.length = 0;
  w.fly(p, dest.id);
  assert.equal(p.x, x);
  assert.equal(p.y, y);
  assert.equal(p.pts, pts, 'refused fly spends nothing');
  assert.ok(w.fx.some(f => f.s === RACE_FEED.noFly()));
  const sp = w.starters[1];
  const wild = w.addPlayer('', sp, { wild: true, lvl: 5, at: [p.x + 30, p.y] });
  assert.equal(w.startDuel(p, wild), false, 'catch duel refused during race');
  assert.equal(p.duel, null);
  assert.equal(wild.duel, null);
  w.players.delete(wild.id);
  // Reset clears race state and cooldown, keeping the normal 8 RNG draws.
  p.dead = true;
  const progressDraws = countProgressRolls(w);
  w.reset(p, w.starters[0], 5, [w.towns[0].x, w.towns[0].y]);
  assert.equal(progressDraws(), 8, 'reset still draws 8 progress-stream values');
  assert.equal(p.race, null);
  assert.equal(p.raceCd, 0);
});

test('race flow draws zero main-RNG values across start, gates, finish, timeout and cancel', () => {
  const w = mk();
  const p = townPlayer(w, w.towns[0]);
  const draws = countRand(w);
  assert.equal(w.startRace(p), true);
  let r = p.race;
  for (let i = 0; i < 3; i++) {
    p.x = r.gates[i].x;
    p.y = r.gates[i].y;
    w.stepRace(p, 0.05);
  }
  assert.equal(p.race, null);
  p.raceCd = 0;
  p.calm = 5;
  p.x = w.towns[0].x;
  p.y = w.towns[0].y;
  assert.equal(w.startRace(p), true);
  w.stepRace(p, RACE.time + 1);
  p.raceCd = 0;
  p.calm = 5;
  assert.equal(w.startRace(p), true);
  w.endRace(p, 'cancel');
  // Refused starts also draw nothing.
  p.raceCd = 10;
  w.startRace(p);
  assert.equal(draws(), 0, 'zero main RNG draws across the whole activity');
});

test('mine exposes race only while active or cooling, room encoding is clean, and the room race action/schema works', () => {
  const w = mk(20261219);
  const t = w.towns[0];
  const p = townPlayer(w, t);
  const other = townPlayer(w, t, 20, 'Idle');
  const idle = JSON.stringify(w.mine(p));
  assert.equal(Object.hasOwn(w.mine(p), 'race'), false, 'idle mine has no race key');
  assert.equal(Object.hasOwn(w.mine(p), 'raceCd'), false, 'idle mine has no raceCd key');
  const otherBefore = JSON.stringify(w.mine(other));
  assert.equal(w.startRace(p), true);
  const mine = w.mine(p);
  assert.equal(Object.hasOwn(mine, 'raceCd'), false, 'active race has no cooldown key');
  assert.deepEqual({ town: mine.race.town, cp: mine.race.cp, t: mine.race.t, lim: mine.race.lim }, { town: t.id, cp: 0, t: 0, lim: RACE.time });
  assert.equal(mine.race.gates.length, 3);
  assert.deepEqual(Object.keys(mine.race.gates[0]).sort(), ['x', 'y']);
  assert.equal(JSON.stringify(w.mine(other)), otherBefore, "another player's mine stays clean");
  const snap = w.snapshot();
  const row = snap.p.find(r2 => r2.id === p.id);
  assert.equal(Object.hasOwn(row, 'race'), false, 'snapshot rows do not carry race');
  const wire = JSON.parse(encodeSnapshot(snap).for(row, '', mine));
  assert.equal(wire.me.race.gates.length, 3);
  assert.ok(!JSON.stringify(wire).includes('undefined'));
  w.endRace(p, 'cancel');
  const cool = w.mine(p);
  assert.equal(Object.hasOwn(cool, 'race'), false);
  assert.equal(cool.raceCd, RACE.cd);
  // Direct world state back to idle for the comparison after cooldown decode.
  p.raceCd = 0;
  assert.equal(JSON.stringify(w.mine(p)), idle, 'idle mine is byte-identical again after cooldown clears');

  // Room: schema accepts only race op start, applies it to the joining client, and ignores spectators.
  const world = mk(9);
  const room = createRoom({ world, bots: 0, log: quiet });
  const ws = fakeSocket();
  room.attach(ws);
  ws.fire('message', JSON.stringify({ t: 'join', name: 'Ash', sp: 'charmander' }));
  const init = ws.last('init');
  const me = world.players.get(init.id);
  const town = world.towns[0];
  me.x = town.x;
  me.y = town.y;
  me.calm = 5;
  me.prot = 0;
  me.raceCd = 0;
  const rej0 = room.stats.rejectedMessage;
  ws.fire('message', JSON.stringify({ t: 'race', op: 'fly' }));
  assert.equal(room.stats.rejectedMessage, rej0 + 1, 'bad race op is rejected');
  assert.equal(me.race ?? null, null);
  ws.fire('message', JSON.stringify({ t: 'race', op: 'start' }));
  assert.ok(me.race && me.race.gates.length === 3, 'race action started the race');
  const view = fakeSocket();
  room.attach(view);
  view.fire('message', JSON.stringify({ t: 'join', name: 'Watcher', sp: 'charmander', opts: { spectate: true } }));
  const before = world.players.size;
  view.fire('message', JSON.stringify({ t: 'race', op: 'start' }));
  assert.equal(world.players.size, before, 'spectator does not create a player');
  assert.equal([...world.players.values()].filter(q => q.race).length, 1, 'spectator did not start a second race');
});

test('same-seed worlds with the same race inputs stay identical, and default worlds draw no race RNG', () => {
  const run = seed => {
    const w = mk(seed);
    const t = w.towns[2];
    const p = townPlayer(w, t);
    assert.equal(w.startRace(p), true);
    for (let i = 0; i < 60; i++) {
      if (i === 5) {
        p.x = p.race.gates[0].x;
        p.y = p.race.gates[0].y;
      }
      if (i === 20) {
        p.x = p.race.gates[1].x;
        p.y = p.race.gates[1].y;
      }
      if (i === 35 && p.race) {
        p.x = p.race.gates[2].x;
        p.y = p.race.gates[2].y;
      }
      w.step(p, 0.05);
    }
    return { snap: JSON.stringify(w.snapshot()), mine: JSON.stringify(w.mine(p)), race: p.race, cd: p.raceCd, exp: p.exp, pts: p.pts };
  };
  const a = run(20261219);
  const b = run(20261219);
  assert.deepEqual(a, b, 'same seed and inputs produce identical snapshots and race outcomes');
  assert.equal(a.race, null);
  // Finish happened at tick 35; the remaining 24 steps tick the cooldown down from 60 by 0.05 each.
  assert.ok(Math.abs(a.cd - (RACE.cd - 24 * 0.05)) < 1e-6, `cooldown counted down in dt (${a.cd})`);
  // Idle worlds have no race keys in mine after ticking.
  const idle = mk(55);
  const p = townPlayer(idle, idle.towns[0]);
  for (let i = 0; i < 20; i++) idle.step(p, 0.05);
  assert.equal(idle.mine(p).race, undefined);
  assert.equal(idle.mine(p).raceCd, undefined);
});
