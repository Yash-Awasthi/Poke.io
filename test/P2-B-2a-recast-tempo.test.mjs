import test from 'node:test';
import assert from 'node:assert/strict';
import recast, { chainFor, RECAST } from '../shared/features/recast-chain.js';
import tempo, { TEMPO } from '../shared/features/move-tempo.js';

function mkP(id, extra = {}) {
  return { id, name: 'P' + id, cd: [1, 1, 1, 1], shield: 0, prot: 2, hp: 10, ...extra };
}

function mkWorld() {
  const players = new Map();
  const calls = [];
  return {
    time: 0,
    players,
    hits: calls,
    hit(a, q, m, o) {
      calls.push({ self: this, a, q, m, o });
      return m?.p ?? 0;
    },
  };
}

const cast = (w, id, mv, slot = 0) => {
  const ev = { k: 'cast', id, slot, mv, ty: 'normal', kind: 'strike', c: 'physical', cd: 1 };
  recast.onEvent(w, ev);
  tempo.onEvent(w, ev);
};

test('recast-chain escalates power on repeated casts, then applies over-penalty', () => {
  const w = mkWorld();
  const p = mkP(1);
  w.players.set(1, p);
  recast.init(w);
  const q = { id: 2 };
  const m = { p: 50, c: 'physical' };
  const o = { pw: 0 };
  cast(w, 1, 'tackle');
  assert.equal(w.hit(p, q, m, o), 50);
  cast(w, 1, 'tackle');
  assert.equal(w.hit(p, q, m, o), 56);
  cast(w, 1, 'tackle');
  assert.equal(w.hit(p, q, m, o), 62);
  cast(w, 1, 'tackle');
  assert.equal(w.hit(p, q, m, o), 68);
  assert.equal(chainFor(w, 1).n, 4);
  assert.ok(Math.abs(chainFor(w, 1).mult - 1.36) < 1e-9);
  cast(w, 1, 'tackle');
  assert.equal(w.hit(p, q, m, o), 43);
  cast(w, 1, 'tackle');
  assert.equal(w.hit(p, q, m, o), 43);
  assert.equal(chainFor(w, 1).n, RECAST.max + 1);
  assert.equal(m.p, 50);
  assert.equal(w.hits[0].m, m);
  assert.equal(w.hits[0].o, o);
  assert.equal(w.hits[1].o, o);
  assert.equal(w.hits[1].self, w);
  assert.notEqual(w.hits[1].m, m);
  assert.equal(w.hits.length, 6);
  assert.equal(w.rand, undefined);
});

test('recast-chain resets on a different move or on a gap past window/ttl', () => {
  const w = mkWorld();
  const p = mkP(1);
  w.players.set(1, p);
  recast.init(w);
  w.time = 0;
  cast(w, 1, 'tackle');
  cast(w, 1, 'tackle');
  assert.equal(chainFor(w, 1).n, 2);
  cast(w, 1, 'ember');
  assert.equal(chainFor(w, 1).n, 1);
  assert.equal(chainFor(w, 1).mv, 'ember');
  w.time = 3.5;
  cast(w, 1, 'ember');
  assert.equal(chainFor(w, 1).n, 1);
  w.time = 10;
  assert.equal(chainFor(w, 1), null);
  const m = { p: 50 };
  assert.equal(w.hit(p, {}, m, {}), 50);
  assert.equal(w.hits.at(-1).m, m);
});

test('recast-chain keeps worlds isolated and wraps world.hit once', () => {
  const a = mkWorld();
  const b = mkWorld();
  const p = mkP(1);
  a.players.set(1, p);
  b.players.set(1, p);
  recast.init(a);
  const wrapped = a.hit;
  recast.init(a);
  assert.equal(a.hit, wrapped);
  recast.init(b);
  cast(a, 1, 'tackle');
  cast(a, 1, 'tackle');
  const m = { p: 50 };
  assert.equal(a.hit(p, {}, m, {}), 56);
  assert.equal(b.hit(p, {}, m, {}), 50);
  assert.equal(a.hits.length, 1);
  recast.init({});
  assert.doesNotThrow(() => recast.init({ hit: null }));
});

test('recast-chain snapshot rows, order, cap and undefined-empty', () => {
  const w = mkWorld();
  recast.init(w);
  assert.equal(recast.snapshot(w), undefined);
  for (let id = 8; id >= 1; id--) w.players.set(id, mkP(id));
  cast(w, 1, 'tackle');
  cast(w, 1, 'tackle');
  for (let id = 2; id <= 8; id++) cast(w, id, 'ember');
  const snap = recast.snapshot(w);
  assert.deepEqual(Object.keys(snap.p), ['1', '2', '3', '4', '5', '6']);
  assert.deepEqual(snap.p['1'], ['tackle', 2, 11]);
  assert.deepEqual(snap.p['2'], ['ember', 1, 10]);
  for (const row of Object.values(snap.p)) {
    assert.equal(row.length, 3);
    assert.ok(row.every((v, i) => (i === 0 ? typeof v === 'string' : Number.isInteger(v))));
  }
  assert.ok(Buffer.byteLength(JSON.stringify(snap)) <= 2048);
  const withExtra = recast.snapshot(w, mkP(9));
  assert.equal(withExtra.p['9'], undefined);
  assert.deepEqual(Object.keys(withExtra.p), ['1', '2', '3', '4', '5', '6']);
  w.time = 100;
  assert.equal(recast.snapshot(w), undefined);
});

test('move-tempo adds one cooldown penalty when a slot crosses heatCap', () => {
  const w = mkWorld();
  const p = mkP(1);
  w.players.set(1, p);
  tempo.init(w);
  cast(w, 1, 'tackle', 0);
  assert.equal(p.cd[0], 1);
  cast(w, 1, 'tackle', 0);
  assert.equal(p.cd[0], 1);
  cast(w, 1, 'tackle', 0);
  assert.equal(p.cd[0], 1 + TEMPO.cooldownPenalty);
  assert.equal(p.cd[0], 1.8);
  for (let i = 0; i < 10; i++) cast(w, 1, 'tackle', 0);
  assert.equal(p.cd[0], 1.8);
  assert.equal(recRow(w, 1)[0], 6);
  cast(w, 1, 'tackle', 1);
  cast(w, 1, 'tackle', 1);
  cast(w, 1, 'tackle', 1);
  assert.equal(p.cd[1], 1.8);
  assert.equal(p.cd[0], 1.8);
});

function recRow(w, id) {
  const snap = tempo.snapshot(w);
  return snap?.p?.[String(id)] || [0, 0, 0];
}

test('move-tempo heat decays by dt every decayEvery seconds and never below zero', () => {
  const w = mkWorld();
  w.players.set(1, mkP(1));
  tempo.init(w);
  cast(w, 1, 'tackle', 0);
  cast(w, 1, 'tackle', 0);
  cast(w, 1, 'tackle', 0);
  tempo.tick(w, 2.4);
  assert.equal(recRow(w, 1)[0], 3);
  tempo.tick(w, 0.1);
  assert.equal(recRow(w, 1)[0], 2);
  tempo.tick(w, 7.5);
  assert.equal(recRow(w, 1)[0], 0);
  tempo.tick(w, 20);
  assert.equal(recRow(w, 1)[0], 0);
  tempo.tick(w, 0);
  tempo.tick(w, -3);
  assert.equal(recRow(w, 1)[0], 0);
});

test('move-tempo swap grants a shield token only for a hot living human', () => {
  const w = mkWorld();
  const p = mkP(1, { shield: 0.2 });
  const npc = mkP(2, { wild: true });
  const dead = mkP(3, { dead: true });
  w.players.set(1, p);
  w.players.set(2, npc);
  w.players.set(3, dead);
  tempo.init(w);
  tempo.onEvent(w, { k: 'swap', id: 1, slot: 1 });
  assert.equal(p.shield, 0.2);
  cast(w, 1, 'tackle', 1);
  tempo.onEvent(w, { k: 'swap', id: 1, slot: 1 });
  assert.equal(p.shield, 0.2);
  cast(w, 1, 'tackle', 1);
  const prot = p.prot;
  const hp = p.hp;
  tempo.onEvent(w, { k: 'swap', id: 1, slot: 2 });
  assert.equal(p.shield, TEMPO.shield);
  assert.equal(p.prot, prot);
  assert.equal(p.hp, hp);
  assert.deepEqual(recRow(w, 1), [0, 1, 1]);
  tempo.onEvent(w, { k: 'swap', id: 1, slot: 3 });
  assert.equal(p.shield, TEMPO.shield);
  assert.deepEqual(recRow(w, 1), [0, 1, 1]);
  p.shield = 0.9;
  cast(w, 1, 'tackle', 1);
  cast(w, 1, 'tackle', 1);
  tempo.onEvent(w, { k: 'swap', id: 1, slot: 3 });
  assert.equal(p.shield, 0.9);
  assert.deepEqual(recRow(w, 1), [0, 2, 2]);
  cast(w, 2, 'tackle', 0);
  cast(w, 2, 'tackle', 0);
  tempo.onEvent(w, { k: 'swap', id: 2, slot: 1 });
  assert.equal(npc.shield, 0);
  cast(w, 3, 'tackle', 0);
  cast(w, 3, 'tackle', 0);
  tempo.onEvent(w, { k: 'swap', id: 3, slot: 1 });
  assert.equal(dead.shield, 0);
  assert.equal(tempo.snapshot(w, p).p['1'][1], 2);
});

test('move-tempo snapshot caps six humans sorted by id and is undefined when empty', () => {
  const w = mkWorld();
  tempo.init(w);
  assert.equal(tempo.snapshot(w), undefined);
  for (let id = 9; id >= 1; id--) w.players.set(id, mkP(id));
  for (let id = 1; id <= 4; id++) cast(w, id, 'tackle', 0);
  cast(w, 8, 'tackle', 2);
  const snap = tempo.snapshot(w);
  assert.deepEqual(Object.keys(snap.p), ['1', '2', '3', '4', '8']);
  assert.deepEqual(snap.p['1'], [1, 0, 0]);
  assert.deepEqual(snap.p['8'], [1, 0, 0]);
  const many = mkWorld();
  const origHit = many.hit;
  tempo.init(many);
  for (let id = 12; id >= 1; id--) {
    many.players.set(id, mkP(id));
    cast(many, id, 'tackle', 0);
  }
  const out = tempo.snapshot(many);
  assert.deepEqual(Object.keys(out.p), ['1', '2', '3', '4', '5', '6']);
  for (const row of Object.values(out.p)) {
    assert.ok(row.every(v => Number.isInteger(v)));
  }
  assert.ok(Buffer.byteLength(JSON.stringify(out)) <= 2048);
  assert.equal(tempo.snapshot(many, mkP(13)).p['13'], undefined);
  assert.equal(many.hit, origHit);
  assert.equal(many.rand, undefined);
});

test('both features consume one cast fx without double scaling', () => {
  const w = mkWorld();
  const p = mkP(1);
  w.players.set(1, p);
  tempo.init(w);
  recast.init(w);
  cast(w, 1, 'tackle', 0);
  cast(w, 1, 'tackle', 0);
  cast(w, 1, 'tackle', 0);
  assert.equal(p.cd[0], 1.8);
  assert.equal(w.hit(p, {}, { p: 50 }, {}), 62);
  assert.equal(w.hits.length, 1);
  tempo.onEvent(w, { k: 'swap', id: 1, slot: 3 });
  assert.equal(p.shield, 0.6);
  assert.equal(recast.snapshot(w).p['1'][1], 3);
  assert.equal(chainFor(w, 1).n, 3);
});
