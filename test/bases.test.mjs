// BR-BASES (user_requirement.md item 24): player camps that can be decorated and used to huddle with the party.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World, T } from '../shared/sim.js';
import { BASE, BASE_DECOR, BASE_FEED, BASE_RULE, baseDecor, baseRadius } from '../shared/bases.js';
import { createRoom, encodeSnapshot } from '../server/room.mjs';

const FULL = new URL('../data/game.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url)));
const src = rel => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const quiet = { log() {}, warn() {} };
const IV = [15, 15, 15, 15, 15, 15];

const mk = (seed = 20261219, opts = {}) => {
  const w = new World(data, { seed, wilds: 0, events: false, story: false, trainers: false, ...opts });
  w.players.clear();
  return w;
};
const camper = (w, name = 'Camper', lvl = 20) => {
  const sp = w.starters[0];
  const p = w.addPlayer(name, sp, { lvl });
  p.prot = 0;
  p.calm = 5;
  return p;
};
const openSpot = (w, fromX, fromY) => {
  for (let r = 64; r <= 4000; r += 64) {
    for (let k = 0; k < 24; k++) {
      const a = (k * Math.PI) / 12;
      const x = Math.round(fromX + Math.cos(a) * r),
        y = Math.round(fromY + Math.sin(a) * r);
      if (w.baseSpotWalkable(null, x, y)) return [x, y];
    }
  }
  return null;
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
const addBench = (w, p, sp = 'squirtle') => {
  const m = w.giveMon(p, w.makeMon(sp, 20, { iv: IV, nat: 0 })) && p.party[p.party.length - 1];
  assert.ok(m, 'bench partner added');
  return m;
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

test('bases module: constants, decorations, feeds and sources are pure and frozen', () => {
  assert.ok(Object.isFrozen(BASE) && Object.isFrozen(BASE_DECOR) && Object.isFrozen(BASE_FEED));
  assert.deepEqual(
    { ...BASE },
    {
      radius: 150,
      maxDecor: 4,
      moveCd: 15,
      huddleCd: 8,
      huddleMin: 6,
      activeHeal: 0.12,
      benchHeal: 0.08,
      cotBonus: 0.15,
      potBonus: 0.1,
      bondGain: 3,
      bannerBond: 2,
      lanternPct: 0.01,
      signpostRadius: 50,
      windchimeCut: 2,
    },
  );
  assert.equal(BASE_DECOR.length, 6);
  const ids = new Set(),
    names = new Set();
  for (const d of BASE_DECOR) {
    assert.ok(Object.isFrozen(d) && d.id && d.n && d.desc && d.desc.length > 15);
    assert.equal(ids.has(d.id), false, `unique id ${d.id}`);
    assert.equal(names.has(d.n), false, `unique name ${d.n}`);
    ids.add(d.id);
    names.add(d.n);
  }
  assert.deepEqual([...ids], ['lantern', 'cot', 'berry-pot', 'banner', 'signpost', 'windchime']);
  assert.equal(typeof BASE_RULE, 'string');
  assert.match(BASE_FEED.pitch(), /Camp pitched/);
  assert.match(BASE_FEED.cool(15.2), /16s left/);
  assert.equal(BASE_FEED.placed('Camp Lantern'), 'Placed Camp Lantern at camp!');
  assert.match(BASE_FEED.huddleCool(3), /ready in 3s/);
  assert.equal(baseRadius([]), BASE.radius);
  assert.equal(baseRadius(['signpost']), BASE.radius + BASE.signpostRadius);
  assert.equal(baseRadius(null), BASE.radius);
  assert.equal(baseDecor(0).id, 'lantern');
  assert.equal(baseDecor('windchime').id, 'windchime');
  assert.equal(baseDecor(6), null);
  assert.equal(baseDecor(-1), null);
  assert.equal(baseDecor('nope'), null);
  for (const rel of ['../shared/bases.js', '../shared/world/bases.js']) {
    const s = src(rel);
    assert.ok(!/Math\.random|Date\.now|new Date|performance\.now|window\.|document\./.test(s), `${rel} is deterministic and DOM-free`);
  }
});

test('pitchBase creates a camp on open land with region, empty decorations and zero cooldowns', () => {
  const w = mk();
  const p = camper(w);
  assert.equal(w.baseSpotWalkable(p, p.x, p.y), true, 'the default spawn is open dry land');
  w.fx.length = 0;
  assert.equal(w.pitchBase(p), true);
  assert.deepEqual(p.camp, { x: Math.round(p.x), y: Math.round(p.y), region: w.regionOf(p.x, p.y), decor: [], cd: 0, moveCd: 0 });
  assert.equal(w.inBase(p), true);
  assert.equal(w.baseRadiusFor(p.camp), BASE.radius);
  assert.ok(w.fx.some(f => f.k === 'txt' && f.s === BASE_FEED.pitch()));
  w.fx.length = 0;
  assert.equal(w.pitchBase(p), false, 'cannot pitch again while already at camp');
  assert.ok(w.fx.some(f => f.s === BASE_FEED.near()));
});

test('pitchBase refuses blocked states and non-land spots', () => {
  const w = mk();
  const p = camper(w);
  w.pitchBase(p);
  // Walkability helper: grass is fine, water and lava are not, solid tiles are not.
  const stub = (tile, solid) => ({ tile: () => tile, solid: () => solid });
  assert.equal(World.prototype.baseSpotWalkable.call(stub(T.GRASS, false), null, 10, 10), true);
  assert.equal(World.prototype.baseSpotWalkable.call(stub(T.WATER, false), null, 10, 10), false);
  assert.equal(World.prototype.baseSpotWalkable.call(stub(T.LAVA, false), null, 10, 10), false);
  assert.equal(World.prototype.baseSpotWalkable.call(stub(T.GRASS, true), null, 10, 10), false);
  assert.equal(World.prototype.baseSpotWalkable.call(stub(T.GRASS, false), null, NaN, 10), false);
  for (const mutate of [q => (q.dead = true), q => (q.bot = true), q => (q.wild = true), q => (q.npc = { kind: 'gym' }), q => (q.duel = { id: 999, t: 0 })]) {
    const q = camper(w, 'Guard');
    mutate(q);
    assert.equal(w.pitchBase(q), false);
    assert.ok(!q.camp);
    w.players.delete(q.id);
  }
  const br = mk(7, { mode: 'br' });
  const bp = camper(br);
  assert.equal(br.pitchBase(bp), false);
  w.over = 1;
  const q = camper(w, 'Over');
  assert.equal(w.pitchBase(q), false);
  assert.ok(!q.camp);
  // A water tile refuses and sets no base.
  const w2 = mk();
  const p2 = camper(w2);
  const wet = { mode: 'ffa', over: 0, tile: () => T.WATER, solid: () => false, fx: [], regionOf: () => 0, baseSpotWalkable: World.prototype.baseSpotWalkable };
  assert.equal(World.prototype.pitchBase.call(wet, p2), false);
  assert.ok(!p2.camp);
  assert.ok(wet.fx.some(f => f.s === BASE_FEED.noSpot()));
});

test('pitchBase moves the camp away from its spot with a 15 s cooldown and keeps decorations', () => {
  const w = mk();
  const p = camper(w);
  assert.equal(w.pitchBase(p), true);
  w.decorateBase(p, 0);
  const spot = openSpot(w, p.x + 220, p.y);
  assert.ok(spot, 'found an open spot away from camp');
  p.x = spot[0];
  p.y = spot[1];
  w.fx.length = 0;
  assert.equal(w.pitchBase(p), true);
  assert.equal(p.camp.x, Math.round(spot[0]));
  assert.equal(p.camp.y, Math.round(spot[1]));
  assert.equal(p.camp.region, w.regionOf(spot[0], spot[1]));
  assert.deepEqual(p.camp.decor, ['lantern'], 'decorations travel with the camp');
  assert.equal(p.camp.moveCd, BASE.moveCd);
  assert.ok(w.fx.some(f => f.s === BASE_FEED.moved()));
  // Moving again while cooling down is refused.
  const spot2 = openSpot(w, p.x + 220, p.y);
  assert.ok(spot2);
  p.x = spot2[0];
  p.y = spot2[1];
  w.fx.length = 0;
  assert.equal(w.pitchBase(p), false);
  assert.ok(w.fx.some(f => f.s === BASE_FEED.cool(BASE.moveCd)));
  assert.equal(p.camp.x, Math.round(spot[0]));
  // stepBase ticks the move cooldown down by dt.
  w.stepBase(p, 5);
  assert.equal(p.camp.moveCd, 10);
  w.stepBase(p, 10.5);
  assert.equal(p.camp.moveCd, 0);
  assert.equal(w.pitchBase(p), true, 'camp moves again once the cooldown is over');
  assert.equal(p.camp.x, Math.round(spot2[0]));
});

test('decorateBase accepts unique crafts only within camp and caps at four', () => {
  const w = mk();
  const p = camper(w);
  w.fx.length = 0;
  assert.equal(w.decorateBase(p, 0), false);
  assert.ok(w.fx.some(f => f.s === BASE_FEED.noBase()));
  w.pitchBase(p);
  w.fx.length = 0;
  assert.equal(w.decorateBase(p, 0), true);
  assert.deepEqual(p.camp.decor, ['lantern']);
  assert.ok(w.fx.some(f => f.s === BASE_FEED.placed('Camp Lantern')));
  w.fx.length = 0;
  assert.equal(w.decorateBase(p, 0), false, 'duplicate index refused');
  assert.ok(w.fx.some(f => f.s === BASE_FEED.duplicate()));
  assert.equal(w.decorateBase(p, 'lantern'), false, 'duplicate id refused');
  assert.equal(w.decorateBase(p, 99), false);
  assert.equal(w.decorateBase(p, 'nope'), false);
  assert.equal(w.decorateBase(p, 1.5), false);
  assert.equal(w.decorateBase(p, 'cot'), true);
  assert.equal(w.decorateBase(p, 2), true);
  assert.equal(w.decorateBase(p, 3), true);
  assert.deepEqual(p.camp.decor, ['lantern', 'cot', 'berry-pot', 'banner']);
  w.fx.length = 0;
  assert.equal(w.decorateBase(p, 4), false, 'fifth craft refused at the cap');
  assert.ok(w.fx.some(f => f.s === BASE_FEED.full()));
  // Far from camp refuses any placement.
  const q = camper(w, 'Far');
  w.pitchBase(q);
  q.x += 400;
  w.fx.length = 0;
  assert.equal(w.decorateBase(q, 0), false);
  assert.ok(w.fx.some(f => f.s === BASE_FEED.far()));
  // Dead, BR and duelling players cannot decorate.
  const q2 = camper(w, 'Guard');
  w.pitchBase(q2);
  q2.dead = true;
  assert.equal(w.decorateBase(q2, 0), false);
  q2.dead = false;
  q2.duel = { id: 1, t: 0 };
  assert.equal(w.decorateBase(q2, 0), false);
});

test('huddle heals active and bench partners, builds bond and recharges in 8 seconds', () => {
  const w = mk();
  const p = camper(w);
  const bench = addBench(w, p);
  w.pitchBase(p);
  p.hp = 10;
  p.mh = 100;
  bench.hp = 10;
  const bmh = bench.mh;
  p.bd = 50;
  w.fx.length = 0;
  assert.equal(w.huddleBase(p), true);
  assert.ok(Math.abs(p.hp - 22) < 1e-9, `active heals 12% (${p.hp})`);
  assert.ok(Math.abs(bench.hp - (10 + bmh * 0.08)) < 1e-9, 'bench heals 8%');
  assert.equal(p.bd, 53, 'base huddle builds 3 bond');
  assert.equal(p.camp.cd, BASE.huddleCd);
  assert.ok(w.fx.some(f => f.s === BASE_FEED.huddle()));
  w.fx.length = 0;
  assert.equal(w.huddleBase(p), false);
  assert.ok(w.fx.some(f => f.s === BASE_FEED.huddleCool(BASE.huddleCd)));
  w.stepBase(p, 8.01);
  assert.equal(p.camp.cd, 0);
  assert.equal(w.huddleBase(p), true, 'huddle is ready after 8 s');
  // Refusals: no base, far from camp, dead, duelling, BR.
  const q = camper(w, 'NoCamp');
  w.fx.length = 0;
  assert.equal(w.huddleBase(q), false);
  assert.ok(w.fx.some(f => f.s === BASE_FEED.noBase()));
  w.pitchBase(q);
  q.x += 400;
  w.fx.length = 0;
  assert.equal(w.huddleBase(q), false);
  assert.ok(w.fx.some(f => f.s === BASE_FEED.far()));
  const q2 = camper(w, 'Guard');
  w.pitchBase(q2);
  q2.dead = true;
  assert.equal(w.huddleBase(q2), false);
  q2.dead = false;
  q2.duel = { id: 1, t: 0 };
  assert.equal(w.huddleBase(q2), false);
  const br = mk(7, { mode: 'br' });
  const bp = camper(br);
  br.pitchBase(bp);
  assert.equal(br.huddleBase(bp), false);
});

test('decorations add their boons: cot, berry pot, banner and wind chime', () => {
  const w = mk();
  const p = camper(w);
  const bench = addBench(w, p);
  w.pitchBase(p);
  for (const id of ['cot', 'berry-pot', 'banner', 'windchime']) assert.equal(w.decorateBase(p, id), true);
  assert.deepEqual(p.camp.decor, ['cot', 'berry-pot', 'banner', 'windchime']);
  p.hp = 10;
  p.mh = 100;
  bench.hp = 10;
  const bmh = bench.mh;
  p.bd = 200;
  assert.equal(w.huddleBase(p), true);
  assert.ok(Math.abs(p.hp - 37) < 1e-9, `active heals 12% + 15% cot (${p.hp})`);
  assert.ok(Math.abs(bench.hp - (10 + bmh * 0.18)) < 1e-9, 'bench heals 8% + 10% berry pot');
  assert.equal(p.bd, 205, 'banner adds 2 bond on top of 3');
  assert.equal(p.camp.cd, 6, 'wind chime cuts the huddle cooldown to 6 s');
  // Bond never exceeds the clamp.
  p.bd = 254;
  p.camp.cd = 0;
  assert.equal(w.huddleBase(p), true);
  assert.equal(p.bd, 255);
});

test('lantern heals slowly while inside camp and signpost widens the camp radius', () => {
  const w = mk();
  const p = camper(w);
  const bench = addBench(w, p);
  w.pitchBase(p);
  assert.equal(w.decorateBase(p, 'lantern'), true);
  p.hp = 10;
  p.mh = 100;
  bench.hp = 10;
  const bmh = bench.mh;
  w.stepBase(p, 10);
  assert.ok(Math.abs(p.hp - 20) < 1e-6, `lantern heals 1%/s for 10 s (${p.hp})`);
  assert.ok(Math.abs(bench.hp - (10 + bmh * 0.1)) < 1e-6, 'lantern heals bench too');
  // Fainted partners are never healed.
  bench.fainted = true;
  bench.hp = 0;
  w.stepBase(p, 5);
  assert.equal(bench.hp, 0);
  // Outside camp there is no aura, but cooldowns still tick.
  p.camp.cd = 5;
  p.x = p.camp.x + BASE.radius + 50;
  const hpBefore = p.hp;
  w.stepBase(p, 3);
  assert.equal(p.hp, hpBefore);
  assert.equal(p.camp.cd, 2);
  // Signpost extends the radius from 150 to 200 px.
  const q = camper(w, 'Sign');
  w.pitchBase(q);
  assert.equal(w.decorateBase(q, 'signpost'), true);
  assert.equal(w.baseRadiusFor(q.camp), BASE.radius + BASE.signpostRadius);
  q.x = q.camp.x + 180;
  q.y = q.camp.y;
  assert.equal(w.inBase(q), true, '180 px is inside the widened camp');
  assert.equal(w.huddleBase(q), true);
  const r = camper(w, 'Plain');
  w.pitchBase(r);
  r.x = r.camp.x + 180;
  r.y = r.camp.y;
  assert.equal(w.inBase(r), false, '180 px is outside a plain camp');
  assert.equal(w.huddleBase(r), false);
});

test('mine and snapshot rows carry camp state only for players who pitched a camp', () => {
  const w = mk();
  const p = camper(w);
  const other = camper(w, 'Other');
  const rootKeys = Object.keys(w.snapshot()).sort();
  const beforeMine = JSON.stringify(w.mine(p));
  const beforeOther = JSON.stringify(w.snapshot().p.find(r => r.id === other.id));
  assert.equal(Object.hasOwn(w.mine(p), 'camp'), false);
  assert.equal(
    Object.hasOwn(
      w.snapshot().p.find(r => r.id === other.id),
      'base',
    ),
    false,
  );
  w.pitchBase(p);
  w.decorateBase(p, 'lantern');
  const row = w.snapshot().p.find(r => r.id === p.id);
  assert.deepEqual(row.camp, { x: Math.round(p.x), y: Math.round(p.y), r: BASE.radius, d: ['lantern'] });
  assert.deepEqual(Object.keys(w.mine(p).camp).sort(), ['cd', 'decor', 'moveCd', 'r', 'region', 'x', 'y']);
  assert.deepEqual(w.mine(p).camp.decor, ['lantern']);
  assert.equal(w.mine(p).camp.region, w.regionOf(p.x, p.y));
  assert.deepEqual(Object.keys(w.snapshot()).sort(), rootKeys, 'root snapshot keys unchanged');
  assert.equal(JSON.stringify(w.snapshot().p.find(r => r.id === other.id)), beforeOther, "other players' rows unchanged");
  assert.equal(Object.hasOwn(w.mine(other), 'camp'), false);
  const wire = JSON.parse(encodeSnapshot(w.snapshot()).for(row, '', w.mine(p)));
  assert.deepEqual(wire.c.p.find(r => r.id === p.id).camp.d, ['lantern']);
  assert.equal(wire.me.camp.r, BASE.radius);
  assert.ok(!JSON.stringify(wire).includes('undefined'));
  // Removing the camp returns mine and row to the idle shape.
  p.camp = null;
  assert.equal(JSON.stringify(w.mine(p)), beforeMine);
  assert.equal(
    Object.hasOwn(
      w.snapshot().p.find(r => r.id === p.id),
      'base',
    ),
    false,
  );
});

test('room base schema accepts pitch, decor and huddle, rejects malformed ops and ignores spectators', () => {
  const world = mk(9);
  const room = createRoom({ world, bots: 0, log: quiet });
  const ws = fakeSocket();
  room.attach(ws);
  ws.fire('message', JSON.stringify({ t: 'join', name: 'Ash', sp: 'charmander' }));
  const init = ws.last('init');
  const me = world.players.get(init.id);
  me.prot = 0;
  me.duel = null;
  const rej0 = room.stats.rejectedMessage;
  ws.fire('message', JSON.stringify({ t: 'base', op: 'decor', k: 99 }));
  ws.fire('message', JSON.stringify({ t: 'base', op: 'bogus' }));
  ws.fire('message', JSON.stringify({ t: 'base', op: 'decor', k: 'lantern' }));
  assert.ok(room.stats.rejectedMessage >= rej0 + 3, 'malformed base messages are rejected');
  assert.equal(me.camp ?? null, null, 'nothing happened before pitch');
  ws.fire('message', JSON.stringify({ t: 'base', op: 'pitch' }));
  assert.ok(me.camp && me.camp.decor.length === 0, 'pitch created the camp');
  ws.fire('message', JSON.stringify({ t: 'base', op: 'decor', k: 0 }));
  assert.deepEqual(me.camp.decor, ['lantern']);
  ws.fire('message', JSON.stringify({ t: 'base', op: 'huddle' }));
  assert.equal(me.camp.cd, BASE.huddleCd);
  const view = fakeSocket();
  room.attach(view);
  view.fire('message', JSON.stringify({ t: 'join', name: 'Watcher', sp: 'charmander', spectate: true }));
  const playersBefore = world.players.size;
  view.fire('message', JSON.stringify({ t: 'base', op: 'pitch' }));
  assert.equal(world.players.size, playersBefore, 'spectator creates no player');
  assert.equal([...world.players.values()].filter(q => q.camp).length, 1, 'spectator did not pitch a camp');
});

test('camp flow draws zero main RNG, stays deterministic and survives reset with 8 draws', () => {
  const setup = seed => {
    const w = mk(seed);
    const p = camper(w);
    addBench(w, p);
    return { w, p };
  };
  const { w, p } = setup(20261219);
  p.hp = 10;
  const draws = countRand(w);
  assert.equal(w.pitchBase(p), true);
  assert.equal(w.decorateBase(p, 'lantern'), true);
  assert.equal(w.huddleBase(p), true);
  w.stepBase(p, 5);
  const spot = openSpot(w, p.x + 220, p.y);
  p.x = spot[0];
  p.y = spot[1];
  p.camp.cd = 0;
  assert.equal(w.pitchBase(p), true);
  assert.equal(draws(), 0, 'pitch, decorate, huddle, aura and move draw no main RNG');
  // step() drives the camp timer on the real tick path.
  p.camp.moveCd = 5;
  w.step(p, 0.5);
  assert.ok(p.camp.moveCd < 5 && p.camp.moveCd >= 4.4, `step ticks moveCd (${p.camp.moveCd})`);
  // Two same-seed worlds with the same actions match.
  const run = seed => {
    const { w: w2, p: p2 } = setup(seed);
    p2.hp = 10;
    w2.pitchBase(p2);
    w2.decorateBase(p2, 'signpost');
    w2.huddleBase(p2);
    for (let i = 0; i < 10; i++) w2.step(p2, 0.05);
    return { snap: JSON.stringify(w2.snapshot()), mine: JSON.stringify(w2.mine(p2)) };
  };
  assert.deepEqual(run(7), run(7), 'same seed and actions match');
  // Reset preserves the camp and keeps 8 draws.
  const baseBefore = JSON.parse(JSON.stringify(p.camp));
  p.dead = true;
  const resetDraws = countProgressRolls(w);
  w.reset(p, w.starters[0], 5, [p.x, p.y]);
  assert.equal(resetDraws(), 8, 'reset still draws 8 progress-stream values');
  assert.deepEqual(p.camp, baseBefore, 'camp survives respawn');
});
