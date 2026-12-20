// P1-F1-2a: core-tick fx dispatch seam and combat-cast heal/spawn seams.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World, T } from '../shared/sim.js';
import { HOT, STALEMATE } from '../shared/rules.js';
import { EVENT_NAMES, FX_EVENTS, busEmitFx, busOn } from '../shared/event-bus.js';

const FULL = new URL('../data/game.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url)));

const mk = (seed = 20261219, opts = {}) => {
  const w = new World(data, { seed, wilds: 0, events: false, story: false, ...opts });
  w.players.clear();
  return w;
};
const flat = seed => {
  const w = mk(seed);
  w.solid = () => false;
  w.tile = () => T.GRASS;
  w.sizeEvade = () => 0;
  return w;
};
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

const MAPPED = [
  ['duel', 'duelStart'],
  ['duelEnd', 'duelEnd'],
  ['catch', 'catch'],
  ['disc', 'siteFound'],
  ['lvl', 'levelUp'],
  ['break', 'break'],
  ['trade', 'trade'],
];

test('FX_EVENTS maps only the seven fx-sourced catalogue events', () => {
  assert.deepEqual(Object.keys(FX_EVENTS).sort(), MAPPED.map(m => m[0]).sort());
  for (const [k, name] of MAPPED) {
    assert.equal(FX_EVENTS[k], name);
    assert.ok(EVENT_NAMES.includes(name));
  }
  for (const k of ['dmg', 'ko', 'txt', 'feed', 'win', 'heal', 'spawn']) assert.ok(!hasOwn(FX_EVENTS, k));
});

test('busEmitFx emits each mapped fx once in order and returns null for unmapped kinds', () => {
  const w = mk(11);
  const seen = [];
  for (const name of EVENT_NAMES)
    busOn(w, name, payload => {
      seen.push([name, payload]);
    });
  for (const k of ['dmg', 'ko', 'txt', 'feed', 'win', 'heal', 'spawn', 'nope']) {
    assert.equal(busEmitFx(w, { k, id: 1 }), null, `fx kind ${k} is not fx-mapped`);
  }
  assert.equal(busEmitFx(w, null), null);
  assert.equal(busEmitFx(w, { k: 7 }), null);
  assert.equal(seen.length, 0, 'unmapped fx kinds never reach listeners');

  for (const [k, name] of MAPPED) {
    const fx = { k, id: 42, tag: k };
    const res = busEmitFx(w, fx);
    assert.deepEqual(res, { name, vetoed: false, payload: fx });
  }
  assert.deepEqual(
    seen.map(s => s[0]),
    MAPPED.map(m => m[1]),
  );
  assert.deepEqual(
    seen.map(s => s[1]),
    MAPPED.map(m => ({ k: m[0], id: 42, tag: m[0] })),
  );
});

test('busEmitFx veto reports vetoed and keeps the fx object as payload', () => {
  const w = mk(12);
  const seen = [];
  busOn(w, 'duelStart', fx => {
    seen.push(fx);
    return false;
  });
  const fx = { k: 'duel', id: 3 };
  assert.deepEqual(busEmitFx(w, fx), { name: 'duelStart', vetoed: true, payload: fx });
  assert.equal(seen.length, 1);
  assert.equal(seen[0], fx);
});

test('tick emits every mapped fx pushed during the tick once, after featureOnEvent, in fx order', () => {
  const w = mk(13);
  const pushed = [
    { k: 'lvl', id: 3 },
    { k: 'dmg', id: 3, by: 1, v: 1, e: 1, c: 0 },
    { k: 'duel', id: 3 },
    { k: 'ko', id: 4 },
    { k: 'txt', s: 'hello' },
    { k: 'catch', id: 5 },
    { k: 'break', id: 6 },
    { k: 'disc', id: 7 },
    { k: 'trade', id: 7 },
    { k: 'duelEnd', id: 3 },
  ];
  w.upkeepWild = () => {
    w.fx.push(...pushed);
  };
  const seen = [];
  for (const name of EVENT_NAMES)
    busOn(w, name, payload => {
      seen.push([name, payload]);
    });
  const before = w.fx.length;
  w.tick(0.016);
  const tickFx = w.fx.slice(before);
  assert.deepEqual(tickFx.slice(-pushed.length), pushed, 'stub fx were queued during the tick');
  const expected = tickFx.filter(f => hasOwn(FX_EVENTS, f.k));
  assert.deepEqual(
    seen.map(s => s[0]),
    expected.map(f => FX_EVENTS[f.k]),
  );
  assert.equal(seen.length, expected.length);
  for (let i = 0; i < expected.length; i++) assert.equal(seen[i][1], expected[i], 'payload is the queued fx object');
});

test('with no listeners tick fx is baseline; vetoes keep fx and only inform listeners', () => {
  const base = [
    { k: 'duel', id: 1 },
    { k: 'dmg', id: 1 },
    { k: 'duelEnd', id: 1 },
  ];
  const wA = mk(21);
  const wB = mk(21);
  wA.upkeepWild = () => wA.fx.push(...base.map(f => ({ ...f })));
  wB.upkeepWild = () => wB.fx.push(...base.map(f => ({ ...f })));
  const events = [];
  for (const [k, name] of Object.entries(FX_EVENTS)) busOn(wB, name, () => (events.push(name), false));
  const beforeA = wA.fx.length;
  const beforeB = wB.fx.length;
  wA.tick(0.016);
  wB.tick(0.016);
  assert.deepEqual(wB.fx, wA.fx, 'vetoes do not remove or reorder queued fx');
  assert.deepEqual(wB.fx.slice(beforeB), wA.fx.slice(beforeA));
  assert.deepEqual(events, ['duelStart', 'duelEnd']);
});

const healMove = w => {
  const id = Object.keys(w.d.moves).find(k => w.d.moves[k].k === 'heal' && (w.d.moves[k].hl || 0) > 0);
  assert.ok(id, 'dataset has a heal-kind move');
  return id;
};
const healer = (w, sp) => {
  const id = healMove(w);
  const p = w.addPlayer('Healer', sp, { lvl: 20 });
  w.place(p, sp, sp, 20, 3000, 3000);
  p.prot = 0;
  p.moves = [id, id, id, id];
  p.cd = [0, 0, 0, 0];
  p.aim = 0;
  p.status = 'none';
  return p;
};
const resetCast = p => {
  p.hots = [];
  p.cd = [0, 0, 0, 0];
};
const hotAmount = (w, p, hl) => {
  const ticks = Math.max(1, Math.round(HOT.time / HOT.tick));
  return Math.min((p.mh * hl) / 100 / ticks, p.mh * HOT.cap) * (w.staleN > 0 ? STALEMATE.healMul : 1);
};
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ~= ${b}`);

test('heal seam: no listeners keeps the HoT amount and fx as before', () => {
  const w = flat(31);
  const p = healer(w, w.starters[0]);
  const id = p.moves[0];
  const m = w.d.moves[id];
  w.useMove(p, 0);
  assert.equal(p.hots.length, 1);
  assert.equal(p.hots[0].mv, id);
  close(p.hots[0].heal, hotAmount(w, p, m.hl));
  const f = w.fx[w.fx.length - 1];
  assert.equal(f.k, 'heal');
  assert.equal(f.mv, id);
  assert.equal(f.s, 'Healing over time');
});

test('heal seam: one emit per cast, relay replaces the applied percent, invalid relay falls back', () => {
  const w = flat(32);
  const p = healer(w, w.starters[0]);
  const id = p.moves[0];
  const m = w.d.moves[id];
  const seen = [];
  let reply;
  busOn(w, 'heal', (payload, world) => {
    seen.push([payload, world]);
    return reply;
  });

  w.useMove(p, 0);
  assert.equal(seen.length, 1, 'heal fires once per cast');
  assert.equal(seen[0][1], w);
  assert.deepEqual(seen[0][0], { id: p.id, v: m.hl, by: p.id, kind: 'move', move: id });
  const baseAmount = hotAmount(w, p, m.hl);
  close(p.hots[0].heal, baseAmount);

  const rv = m.hl / 4;
  reply = { ...seen[0][0], v: rv };
  resetCast(p);
  w.useMove(p, 0);
  assert.equal(seen.length, 2);
  assert.equal(p.hots.length, 1);
  close(p.hots[0].heal, hotAmount(w, p, rv));
  assert.ok(p.hots[0].heal < baseAmount, 'relayed percent changed the queued HoT');

  reply = { ...seen[0][0], v: 0 };
  resetCast(p);
  w.useMove(p, 0);
  assert.equal(seen.length, 3);
  assert.equal(p.hots.length, 1);
  close(p.hots[0].heal, hotAmount(w, p, m.hl));
});

test('heal seam: veto skips applyHot but keeps the heal fx entry', () => {
  const w = flat(33);
  const p = healer(w, w.starters[0]);
  const emitted = [];
  busOn(w, 'heal', payload => {
    emitted.push(payload);
    return false;
  });
  w.useMove(p, 0);
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].kind, 'move');
  assert.equal(emitted[0].v, w.d.moves[p.moves[0]].hl);
  assert.equal((p.hots || []).length, 0, 'veto queues no HoT');
  const f = w.fx[w.fx.length - 1];
  assert.equal(f.k, 'heal');
  assert.equal(f.s, 'Healing over time');
});

test('heal seam: non-heal moves never emit heal', () => {
  const w = flat(34);
  const sp = w.starters[0];
  const selfId = Object.keys(w.d.moves).find(k => w.d.moves[k].k === 'self');
  assert.ok(selfId, 'dataset has a self-kind move');
  const p = w.addPlayer('Self', sp, { lvl: 20 });
  w.place(p, sp, sp, 20, 3000, 3000);
  p.moves = [selfId, selfId, selfId, selfId];
  p.cd = [0, 0, 0, 0];
  p.aim = 0;
  let n = 0;
  busOn(w, 'heal', () => {
    n++;
  });
  w.useMove(p, 0);
  assert.equal(n, 0);
});

const roundWorld = seed => {
  const w = mk(seed);
  const sp = w.starters[0];
  const a = w.addPlayer('A', sp, { lvl: 20 });
  const b = w.addPlayer('B', sp, { lvl: 20 });
  const bot1 = w.addPlayer('Bot1', sp, { bot: true, lvl: 20 });
  const bot2 = w.addPlayer('Bot2', sp, { bot: true, lvl: 20 });
  const calls = { reset: [], spawnTiered: [] };
  w.reset = p => calls.reset.push(p.id);
  w.spawnTiered = p => calls.spawnTiered.push(p.id);
  return { w, a, b, bot1, bot2, calls };
};

test('spawn seam: newRound emits spawn once per respawned trainer in ts order before reset/spawnTiered', () => {
  const { w, a, b, bot1, bot2, calls } = roundWorld(41);
  const spawned = [];
  busOn(w, 'spawn', payload => {
    spawned.push(payload);
  });
  const round0 = w.round;
  w.newRound();
  assert.equal(w.round, round0 + 1);
  assert.deepEqual(spawned, [
    { id: a.id, round: w.round, bot: false },
    { id: b.id, round: w.round, bot: false },
    { id: bot1.id, round: w.round, bot: true },
    { id: bot2.id, round: w.round, bot: true },
  ]);
  assert.deepEqual(calls.reset, [a.id, b.id]);
  assert.deepEqual(calls.spawnTiered, [bot1.id, bot2.id]);
});

test('spawn seam: veto skips reset/spawnTiered for that trainer only', () => {
  const { w, a, b, bot1, bot2, calls } = roundWorld(42);
  const spawned = [];
  busOn(w, 'spawn', payload => {
    spawned.push(payload.id);
    if (payload.id === b.id || payload.id === bot1.id) return false;
  });
  w.newRound();
  assert.deepEqual(spawned, [a.id, b.id, bot1.id, bot2.id], 'every trainer is offered spawn in ts order');
  assert.deepEqual(calls.reset, [a.id]);
  assert.deepEqual(calls.spawnTiered, [bot2.id]);
});
