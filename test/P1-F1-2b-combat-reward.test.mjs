// P1-F1-2b: combat-reward ko and bondGain bus seams (veto before bookkeeping, relayable bond amount).
import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldCombatReward } from '../shared/world/combat-reward.js';
import { busOn, busListenerCount, eventFromFx } from '../shared/event-bus.js';
import { BOND } from '../shared/friendship.js';

// Minimal receiver: real WorldCombatReward mixin over stubbed collaborators it calls.
function makeWorld(opts = {}) {
  const calls = { bond: [], stage: [], orb: [], endDuel: [], wanderer: [], leader: [], damage: [], gain: [], raid: [] };
  class Base {
    constructor() {
      this.fx = [];
      this.players = new Map();
      this.staleT = 7;
      this.staleN = 3;
      this.mode = 'normal';
      this.rolls = 0;
    }
    roll() {
      this.rolls++;
      return ((this.rolls * 9301 + 49297) % 233280) / 233280;
    }
    spawnOrb(kind, x, y, v) {
      calls.orb.push({ kind, x, y, v });
    }
    gain(p, v) {
      calls.gain.push({ p, v });
    }
    stage(p, i, n) {
      calls.stage.push({ p, i, n });
    }
    label(q) {
      return q.name;
    }
    spName(q) {
      return q.sp;
    }
    endDuel(p, why) {
      calls.endDuel.push({ p, why });
    }
    wandererDefeated(p) {
      calls.wanderer.push(p);
    }
    leaderDefeated(p) {
      calls.leader.push(p);
    }
    damage(p, v, by) {
      calls.damage.push({ p, v, by });
    }
    pack(p) {
      return { hp: p.hp };
    }
    load(p, m) {
      calls.load = { p, m };
    }
  }
  const W = WorldCombatReward(Base);
  const w = new W();
  if (!opts.noGainBond) w.gainBond = (k, v) => calls.bond.push({ id: k.id, v });
  if (opts.stubRaid) w.raidReward = p => calls.raid.push(p);
  return { w, calls };
}

const makeWild = (over = {}) => ({
  id: 2,
  name: 'Pidgey',
  sp: 'pidgey',
  wild: true,
  boss: false,
  npc: null,
  kills: 0,
  streak: 0,
  dead: false,
  deadT: 0,
  hp: 12,
  exp: 100,
  r: 10,
  x: 10,
  y: 20,
  shiny: false,
  party: [],
  A: {},
  duel: null,
  prot: 0,
  swapCd: 0,
  status: null,
  ...over,
});

const makeKiller = (over = {}) => ({
  id: 1,
  name: 'Ash',
  sp: 'pikachu',
  wild: false,
  bot: false,
  boss: false,
  kills: 0,
  streak: 0,
  dead: false,
  deadT: 0,
  hp: 100,
  mh: 100,
  r: 10,
  x: 10,
  y: 20,
  stat: [10, 10],
  A: {},
  ...over,
});

const koFx = w => w.fx.filter(f => f.k === 'ko');

test('no-listener KO keeps kills, streak, bond, ko fx, drops and RNG draws', () => {
  const { w, calls } = makeWorld();
  const p = makeWild();
  const k = makeKiller();
  const keys = Object.keys(w);
  w.ko(p, k);
  assert.equal(k.kills, 1);
  assert.equal(k.streak, 1);
  assert.deepEqual(calls.bond, [{ id: k.id, v: BOND.koGain }]);
  assert.equal(calls.orb.length, 4);
  assert.equal(w.rolls, 8);
  assert.equal(koFx(w).length, 1);
  assert.deepEqual(koFx(w)[0], { k: 'ko', id: p.id, x: 10, y: 20, by: k.id, sp: 'pidgey', b: 0, w: 1 });
  assert.equal(eventFromFx(koFx(w)[0]), null);
  assert.ok(w.fx.some(f => f.k === 'feed' && f.s === "Ash KO'd Pidgey"));
  assert.equal(p.dead, true);
  assert.equal(p.hp, 0);
  assert.equal(p.killer, 'Ash');
  assert.equal(p.killerId, k.id);
  assert.equal(w.staleT, 7);
  assert.equal(w.staleN, 3);
  assert.deepEqual(Object.keys(w), keys);
});

test('ko listener sees payload before any bookkeeping and fires once', () => {
  const { w, calls } = makeWorld();
  const p = makeWild({ boss: true });
  const k = makeKiller();
  const seen = [];
  busOn(w, 'ko', (payload, world) => {
    seen.push({ payload, kills: k.kills, fx: world.fx.length, dead: !!p.dead });
    return undefined;
  });
  w.ko(p, k);
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].payload, { id: p.id, by: k.id, wild: true, boss: true, sp: 'pidgey' });
  assert.equal(seen[0].kills, 0);
  assert.equal(seen[0].fx, 0);
  assert.equal(seen[0].dead, false);
  assert.equal(k.kills, 1);
  assert.equal(calls.bond.length, 1);
});

test('ko payload by is 0 for self or missing killer', () => {
  const { w, calls } = makeWorld();
  const seen = [];
  busOn(w, 'ko', payload => {
    seen.push(payload);
  });
  const p1 = makeWild({ id: 5 });
  w.ko(p1);
  assert.deepEqual(seen[0], { id: 5, by: 0, wild: true, boss: false, sp: 'pidgey' });
  assert.equal(p1.dead, true);
  assert.equal(koFx(w)[0].by, 0);
  const p2 = makeWild({ id: 6 });
  w.ko(p2, p2);
  assert.deepEqual(seen[1], { id: 6, by: 0, wild: true, boss: false, sp: 'pidgey' });
  assert.equal(calls.bond.length, 0);
});

test('ko veto returns before stale clock, duel cleanup, kills, fx, rewards or death', () => {
  const { w, calls } = makeWorld({ stubRaid: true });
  const p = makeWild({
    wild: false,
    npc: { kind: 'wanderer' },
    boss: true,
    raid: {},
    duel: {},
    party: [{ fainted: false }],
    id: 9,
  });
  const k = makeKiller();
  let bondEvents = 0;
  busOn(w, 'ko', () => false);
  busOn(w, 'bondGain', () => {
    bondEvents++;
  });
  w.ko(p, k);
  assert.equal(w.staleT, 7);
  assert.equal(w.staleN, 3);
  assert.equal(calls.endDuel.length, 0);
  assert.equal(calls.raid.length, 0);
  assert.equal(k.kills, 0);
  assert.equal(k.streak, 0);
  assert.equal(calls.stage.length, 0);
  assert.equal(calls.bond.length, 0);
  assert.equal(bondEvents, 0);
  assert.equal(calls.wanderer.length, 0);
  assert.equal(calls.leader.length, 0);
  assert.equal(calls.orb.length, 0);
  assert.equal(w.rolls, 0);
  assert.equal(w.fx.length, 0);
  assert.equal(koFx(w).length, 0);
  assert.equal(p.dead, false);
  assert.equal(p.hp, 12);
  assert.equal(p.killer, undefined);
  assert.equal(p.killerId, undefined);
});

test('ko relay return does not veto; only false does', () => {
  const { w, calls } = makeWorld();
  const p = makeWild();
  const k = makeKiller();
  busOn(w, 'ko', () => ({ id: 999, by: 999 }));
  w.ko(p, k);
  assert.equal(k.kills, 1);
  assert.equal(calls.bond.length, 1);
  assert.equal(koFx(w).length, 1);
  assert.equal(p.dead, true);
});

test('bondGain payload matches catalogue and relay changes gainBond amount', () => {
  const { w, calls } = makeWorld();
  const p = makeWild();
  const k = makeKiller();
  const seen = [];
  busOn(w, 'bondGain', payload => {
    seen.push(payload);
    return { ...payload, v: 2.5 };
  });
  w.ko(p, k);
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0], { id: k.id, v: BOND.koGain, by: k.id, reason: 'ko' });
  assert.deepEqual(calls.bond, [{ id: k.id, v: 2.5 }]);
  assert.equal(koFx(w).length, 1);
});

test('bondGain relay accepts finite non-negative values including zero', () => {
  for (const v of [0, 7]) {
    const { w, calls } = makeWorld();
    const p = makeWild();
    const k = makeKiller();
    busOn(w, 'bondGain', payload => ({ ...payload, v }));
    w.ko(p, k);
    assert.deepEqual(calls.bond, [{ id: k.id, v }]);
  }
});

test('bondGain relay ignores non-finite, negative or missing v and keeps default', () => {
  for (const bad of [NaN, Infinity, -1, null, undefined, '3']) {
    const { w, calls } = makeWorld();
    const p = makeWild();
    const k = makeKiller();
    busOn(w, 'bondGain', payload => ({ ...payload, v: bad }));
    w.ko(p, k);
    assert.deepEqual(calls.bond, [{ id: k.id, v: BOND.koGain }]);
  }
  const { w, calls } = makeWorld();
  const p = makeWild();
  const k = makeKiller();
  busOn(w, 'bondGain', () => ({ other: 1 }));
  w.ko(p, k);
  assert.deepEqual(calls.bond, [{ id: k.id, v: BOND.koGain }]);
});

test('bondGain veto skips gainBond but KO still resolves', () => {
  const { w, calls } = makeWorld();
  const p = makeWild();
  const k = makeKiller();
  busOn(w, 'bondGain', () => false);
  w.ko(p, k);
  assert.equal(calls.bond.length, 0);
  assert.equal(k.kills, 1);
  assert.equal(k.streak, 1);
  assert.equal(koFx(w).length, 1);
  assert.equal(p.dead, true);
  assert.equal(calls.orb.length, 4);
  assert.equal(w.rolls, 8);
});

test('no bondGain event when killer is wild', () => {
  const { w, calls } = makeWorld();
  const p = makeWild();
  const k = makeKiller({ wild: true });
  let events = 0;
  busOn(w, 'bondGain', () => {
    events++;
  });
  w.ko(p, k);
  assert.equal(events, 0);
  assert.equal(calls.bond.length, 0);
  assert.equal(k.kills, 1);
  assert.equal(k.streak, 0);
  assert.equal(p.dead, true);
  assert.equal(koFx(w).length, 1);
});

test('no bondGain event when gainBond is missing', () => {
  const { w, calls } = makeWorld({ noGainBond: true });
  const p = makeWild();
  const k = makeKiller();
  let events = 0;
  busOn(w, 'bondGain', () => {
    events++;
  });
  assert.equal(w.gainBond, undefined);
  w.ko(p, k);
  assert.equal(events, 0);
  assert.equal(calls.bond.length, 0);
  assert.equal(k.kills, 1);
  assert.equal(k.streak, 1);
  assert.equal(p.dead, true);
  assert.equal(koFx(w).length, 1);
});

test('throwing ko listener is swallowed and removed; KO still resolves', () => {
  const { w, calls } = makeWorld();
  const p = makeWild();
  const k = makeKiller();
  let calls_ = 0;
  busOn(w, 'ko', () => {
    calls_++;
    throw new Error('boom');
  });
  assert.doesNotThrow(() => w.ko(p, k));
  assert.equal(calls_, 1);
  assert.equal(busListenerCount(w, 'ko'), 0);
  assert.equal(k.kills, 1);
  assert.equal(k.streak, 1);
  assert.equal(calls.bond.length, 1);
  assert.equal(koFx(w).length, 1);
  assert.equal(p.dead, true);
});

test('throwing bondGain listener is swallowed and gainBond still gets default amount', () => {
  const { w, calls } = makeWorld();
  const p = makeWild();
  const k = makeKiller();
  busOn(w, 'bondGain', () => {
    throw new Error('boom');
  });
  assert.doesNotThrow(() => w.ko(p, k));
  assert.equal(busListenerCount(w, 'bondGain'), 0);
  assert.deepEqual(calls.bond, [{ id: k.id, v: BOND.koGain }]);
  assert.equal(koFx(w).length, 1);
  assert.equal(p.dead, true);
});

test('wild KO with no listeners is byte-identical across two runs', () => {
  const run = () => {
    const { w, calls } = makeWorld();
    const p = makeWild();
    const k = makeKiller();
    w.ko(p, k);
    return { w, calls };
  };
  const a = run();
  const b = run();
  assert.deepEqual(a.w.fx, b.w.fx);
  assert.deepEqual(a.calls, b.calls);
  assert.equal(a.w.rolls, b.w.rolls);
  assert.equal(a.calls.orb.length, 4);
  assert.ok(a.w.fx.some(f => f.k === 'feed'));
});
