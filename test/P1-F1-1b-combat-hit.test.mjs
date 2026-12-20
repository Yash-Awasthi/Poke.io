// P1-F1-1b: dmg/status/heal bus seams in combat-hit (no-op default, relay and veto).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World } from '../shared/sim.js';
import { busOn, busListenerCount } from '../shared/event-bus.js';

const FULL = new URL('../data/game.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url)));

const MOVE = { id: 0, k: 'single', t: 'normal', c: 'physical', p: 80, q: 0, cr: 0, dr: 0, sc: [], ail: 'none', fl: 0, ac: 0, sp: 100, pri: 0 };
const cloneA = (x, extra) => Object.assign(Object.create(Object.getPrototypeOf(x)), x, extra);

function setup(seed = 20261219) {
  const w = new World(data, { seed, wilds: 0, events: false, story: false });
  w.players.clear();
  const sp = w.starters[0];
  const town = w.towns[0];
  const a = w.addPlayer('Attacker', sp, { lvl: 50 });
  w.place(a, sp, sp, 50, town.x, town.y);
  a.prot = 0;
  a.calm = 5;
  a.dead = false;
  a.duel = null;
  a.item = null;
  a.chain = a.chain ? { ...a.chain, id: null, n: 0, t: -99 } : { id: null, n: 0, t: -99 };
  a.types = ['normal'];
  a.st = a.st.map(() => 0);
  a.A = cloneA(a.A, { moldBreaker: false, infiltrator: false, scrappy: false, superLuck: false, sniper: false, adaptability: false, protean: false });
  const q = w.addPlayer('Target', sp, { lvl: 20 });
  w.place(q, sp, sp, 20, town.x + 4, town.y);
  q.wild = true;
  q.prot = 0;
  q.roll = 0;
  q.shield = 0;
  q.dead = false;
  q.duel = null;
  q.item = null;
  q.status = null;
  q.statusT = 0;
  q.hp = q.mh;
  q.types = ['normal'];
  q.st = q.st.map(() => 0);
  q.A = cloneA(q.A, { dodge: 0, immune: [], wonderGuard: false, noCrit: false, sturdy: false, absorb: undefined, noStatus: [], shieldDust: false });
  w.roll = () => 0.5;
  w.fx.length = 0;
  return { w, a, q };
}

const dmgFx = w => w.fx.find(f => f.k === 'dmg');
const countRand = w => {
  let n = 0;
  w.roll = () => {
    n++;
    return 0.5;
  };
  return () => n;
};
const healReady = () => {
  const r = setup();
  r.q.mh = 40;
  r.q.hp = 10;
  r.q.A = cloneA(r.q.A, { absorb: 'heal' });
  r.w.fx.length = 0;
  return r;
};

test('hit: zero listeners keeps the same dmg fx tuple and target HP across identical worlds', () => {
  const r1 = setup();
  const r2 = setup();
  r1.w.hit(r1.a, r1.q, MOVE);
  r2.w.hit(r2.a, r2.q, MOVE);
  const f1 = dmgFx(r1.w),
    f2 = dmgFx(r2.w);
  assert.ok(f1 && f2, 'dmg fx pushed');
  assert.ok(f1.v > 0, 'positive damage');
  assert.deepEqual({ id: f1.id, by: f1.by, v: f1.v, e: f1.e, c: f1.c }, { id: f2.id, by: f2.by, v: f2.v, e: f2.e, c: f2.c });
  assert.equal(r1.q.hp, r2.q.hp);
  assert.equal(r1.q.hp, r1.q.mh - f1.v);
});

test('hit: dmg listener sees payload and relay halves fx v and HP loss', () => {
  const base = setup();
  base.w.hit(base.a, base.q, MOVE);
  const baseDmg = dmgFx(base.w).v;
  assert.ok(baseDmg >= 2, `baseline dmg ${baseDmg} large enough to halve`);

  const relay = setup();
  let seen = null;
  busOn(relay.w, 'dmg', p => {
    seen = p;
    return { ...p, v: Math.floor(p.v / 2) };
  });
  relay.w.hit(relay.a, relay.q, MOVE);
  assert.deepEqual(seen, {
    a: relay.a.id,
    q: relay.q.id,
    v: baseDmg,
    e: 1,
    c: 0,
    tr: [
      ['stab', 1.5],
      ['eff', 1],
      ['roll', 0.925],
      ['pow', 1],
      ['take', 1],
      ['combo', 1],
    ],
  });
  const want = Math.floor(baseDmg / 2);
  assert.equal(dmgFx(relay.w).v, want);
  assert.equal(relay.q.hp, relay.q.mh - want);
});

test('hit: dmg listener returning v: 1 caps damage to 1', () => {
  const r = setup();
  busOn(r.w, 'dmg', p => ({ ...p, v: 1 }));
  r.w.hit(r.a, r.q, MOVE);
  assert.equal(dmgFx(r.w).v, 1);
  assert.equal(r.q.hp, r.q.mh - 1);
});

test('hit: dmg veto leaves HP, fx, status and contact untouched', () => {
  const r = setup();
  r.q.A = cloneA(r.q.A, { spiky: false, contact: ['burn', 100] });
  let calls = 0;
  busOn(r.w, 'dmg', () => {
    calls++;
    return false;
  });
  const hp0 = r.q.hp;
  r.w.hit(r.a, r.q, MOVE, { contact: true });
  assert.equal(calls, 1);
  assert.equal(r.q.hp, hp0);
  assert.equal(r.q.status, null);
  assert.equal(r.w.fx.length, 0);
  assert.equal(r.a.hp, r.a.mh);
});

test('hit: a throwing dmg listener is dropped and the hit still resolves', () => {
  const r = setup();
  busOn(r.w, 'dmg', () => {
    throw new Error('boom');
  });
  let ran = false;
  busOn(r.w, 'dmg', () => {
    ran = true;
  });
  assert.doesNotThrow(() => r.w.hit(r.a, r.q, MOVE));
  assert.equal(ran, true);
  const fx = dmgFx(r.w);
  assert.ok(fx);
  assert.equal(r.q.hp, r.q.mh - fx.v);
  assert.equal(busListenerCount(r.w, 'dmg'), 1, 'throwing listener removed, survivor kept');
});

test('rand draw count: no listeners, observing listener and veto use the same draws', () => {
  const plain = setup();
  const drawsPlain = countRand(plain.w);
  plain.w.hit(plain.a, plain.q, MOVE);
  const baseDmg = dmgFx(plain.w).v;

  const observed = setup();
  let seen = null;
  busOn(observed.w, 'dmg', p => {
    seen = p;
  });
  const drawsObserved = countRand(observed.w);
  observed.w.hit(observed.a, observed.q, MOVE);

  const vetoed = setup();
  busOn(vetoed.w, 'dmg', () => false);
  const drawsVeto = countRand(vetoed.w);
  vetoed.w.hit(vetoed.a, vetoed.q, MOVE);

  assert.equal(drawsObserved(), drawsPlain());
  assert.equal(drawsVeto(), drawsPlain());
  assert.equal(seen.v, baseDmg);
  assert.equal(vetoed.q.hp, vetoed.q.mh);
});

test('applyStatus: status payload, relay to another valid ailment, veto returns false', () => {
  const relay = setup();
  const seen = [];
  busOn(relay.w, 'status', p => {
    seen.push(p);
    return { ...p, ail: 'paralysis' };
  });
  assert.equal(relay.w.applyStatus(relay.q, 'burn', relay.a), true);
  assert.deepEqual(seen, [{ id: relay.q.id, ail: 'burn', by: relay.a.id }]);
  assert.equal(relay.q.status, 'paralysis');
  assert.equal(relay.q.statusBy, relay.a.id);
  assert.ok(relay.q.statusT > 0);

  const veto = setup();
  busOn(veto.w, 'status', () => false);
  assert.equal(veto.w.applyStatus(veto.q, 'burn', veto.a), false);
  assert.equal(veto.q.status, null);
  assert.equal(veto.q.statusT, 0);

  const invalid = setup();
  busOn(invalid.w, 'status', p => ({ ...p, ail: 'not-an-ailment' }));
  assert.equal(invalid.w.applyStatus(invalid.q, 'burn', invalid.a), true);
  assert.equal(invalid.q.status, 'burn');

  const guarded = setup();
  guarded.q.duel = { id: 999, t: 0 };
  const guardedSeen = [];
  busOn(guarded.w, 'status', p => {
    guardedSeen.push(p);
    return false;
  });
  assert.equal(guarded.w.applyStatus(guarded.q, 'burn', guarded.a), false);
  assert.equal(guardedSeen.length, 1, 'status emitted before duel guard');
  assert.equal(guarded.q.status, null);
});

test('absorb heal: payload, relay amount, veto keeps HP and trailing ability fx', () => {
  const plain = healReady();
  let seen = null;
  busOn(plain.w, 'heal', p => {
    seen = p;
  });
  plain.w.absorb(plain.q, 'normal', plain.a);
  assert.deepEqual(seen, { id: plain.q.id, v: 10, by: plain.a.id, kind: 'absorb' });
  assert.equal(plain.q.hp, 20);
  assert.ok(
    plain.w.fx.some(f => f.k === 'txt' && f.id === plain.q.id),
    'ability name fx still pushed',
  );

  const relay = healReady();
  busOn(relay.w, 'heal', p => ({ ...p, v: 7 }));
  relay.w.absorb(relay.q, 'normal', relay.a);
  assert.equal(relay.q.hp, 17);
  assert.ok(relay.w.fx.some(f => f.k === 'txt' && f.id === relay.q.id));

  const veto = healReady();
  busOn(veto.w, 'heal', () => false);
  veto.w.absorb(veto.q, 'normal', veto.a);
  assert.equal(veto.q.hp, 10);
  assert.equal(veto.w.fx.length, 1);
  assert.equal(veto.w.fx[0].k, 'txt');
  assert.equal(veto.w.fx[0].id, veto.q.id);
});

test('absorb non-heal branches emit no heal event', () => {
  const r = setup();
  r.q.A = cloneA(r.q.A, { absorb: 'fire' });
  r.q.ffire = false;
  let calls = 0;
  busOn(r.w, 'heal', () => {
    calls++;
  });
  r.w.absorb(r.q, 'fire', r.a);
  assert.equal(calls, 0);
  assert.equal(r.q.ffire, true);
});
