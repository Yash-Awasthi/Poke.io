import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World } from '../shared/sim.js';
import { STABLE, stableBase, stableKey, stableRoster, stableStep } from '../shared/trainers.js';
import mod, { STAB, pass, onEvent, snapshot, stableOf } from '../shared/features/trainer-stables.js';

const FULL = new URL('../data/game.json', import.meta.url);
const SOURCE = fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(SOURCE));

const world = (seed = 7, opts = {}) => {
  const w = new World(data, { seed, wilds: 0, events: false, ...opts });
  w.players.clear();
  return w;
};
const anchor = (w, lvl = 5) => {
  const sp = w.starters[0];
  const h = w.addPlayer('Ash', sp, { lvl });
  w.place(h, sp, sp, lvl, 3000, 3000);
  h.prot = 0;
  return h;
};
const wandererOf = w => [...w.players.values()].find(p => p.npc?.kind === 'wanderer');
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

function speciesDB() {
  return {
    a: { base: 'a', evo: [{ to: 'b', lvl: 5 }] },
    b: { base: 'b', evo: [{ to: 'c', lvl: 20 }] },
    c: { base: 'c', evo: [] },
    x: { base: 'x', evo: [] },
  };
}
function fakeWorld(seed = 11, opts = {}) {
  const w = {
    seed,
    opts,
    d: { species: speciesDB() },
    players: new Map(),
    fx: [],
    draws: 0,
    rand() {
      this.draws++;
      throw new Error('feature must not draw world.rand');
    },
    formFor(sp) {
      return 'f:' + sp;
    },
    startMoves(form, lvl) {
      return ['m:' + form + ':' + lvl];
    },
    maxDepth(sp) {
      const row = this.d.species[sp];
      const e = row && row.evo;
      return Array.isArray(e) && e.length ? 1 + Math.max(...e.map(x => this.maxDepth(x.to))) : 0;
    },
  };
  return w;
}
function addWanderer(w, id, region, idx, tier = 'normal', name = 'Tester') {
  const t = { id, name, bot: true, dead: false, npc: { kind: 'wanderer', region, idx, tier, name } };
  w.players.set(id, t);
  return t;
}
function addHuman(w, id = 1) {
  const h = { id, name: 'Ash', bot: false, wild: false, npc: null, dead: false };
  w.players.set(id, h);
  return h;
}
function baseTeam() {
  return [
    { sp: 'a', lvl: 10, form: 'a', moves: ['tackle'], hp: 20, mh: 20, bd: 5 },
    { sp: 'x', lvl: 11, form: 'x', moves: ['scratch'], hp: 22, mh: 22, bd: 5 },
  ];
}

test('pure helpers: STABLE frozen, keys/base/step deterministic and clamped', () => {
  assert.ok(Object.isFrozen(STABLE));
  assert.deepEqual(STABLE, { growEvery: 2, levelStep: 1, maxTier: 3, maxWins: 99, size: 3 });
  assert.equal(stableKey(2, 3), '2:3');
  assert.equal(stableKey('2', 3), '2:3');
  const base = stableBase();
  assert.ok(Object.isFrozen(base));
  assert.deepEqual(base, { wins: 0, tier: 0, roster: 1 });
  assert.deepEqual(stableStep(base), { wins: 1, tier: 0, roster: 1 });
  assert.deepEqual(stableStep({ wins: 1, tier: 0, roster: 1 }), { wins: 2, tier: 1, roster: 2 });
  assert.deepEqual(stableStep({ wins: 2, tier: 1, roster: 2 }), { wins: 3, tier: 1, roster: 2 });
  assert.deepEqual(stableStep({ wins: 99, tier: 3, roster: 3 }), { wins: 99, tier: 3, roster: 3 });
  assert.deepEqual(stableStep({ wins: 98, tier: 3, roster: 3 }), { wins: 99, tier: 3, roster: 3 });
});

test('stableRoster: copies only, level gain capped +6/60, evolution gated by wins, lvl and species table', () => {
  const team = baseTeam();
  const before = JSON.stringify(team);
  const r0 = stableRoster({ wins: 0, tier: 0, roster: 1 }, team, speciesDB());
  assert.deepEqual(
    r0.map(m => [m.sp, m.lvl]),
    [
      ['a', 10],
      ['x', 11],
    ],
  );
  const r1 = stableRoster({ wins: 1, tier: 0, roster: 1 }, team, speciesDB());
  assert.deepEqual(
    r1.map(m => [m.sp, m.lvl]),
    [
      ['a', 11],
      ['x', 12],
    ],
  );
  const r2 = stableRoster({ wins: 2, tier: 1, roster: 2 }, team, speciesDB());
  assert.equal(r2[0].sp, 'b', 'first eligible evo at wins >= growEvery');
  assert.equal(r2[1].sp, 'x');
  assert.equal(r2[0].lvl, 12);
  assert.notEqual(r2[0], team[0]);
  assert.equal(JSON.stringify(team), before, 'base party untouched');
  const r80 = stableRoster({ wins: 80, tier: 3, roster: 3 }, team, speciesDB());
  assert.equal(r80[0].lvl, 16, 'level gain capped at +6');
  assert.equal(r80[1].lvl, 17);
  const hi = stableRoster({ wins: 5, tier: 3, roster: 3 }, [{ sp: 'a', lvl: 59 }], speciesDB());
  assert.equal(hi[0].lvl, 60, 'level capped at 60');
  const lowGate = stableRoster({ wins: 2, tier: 1, roster: 2 }, [{ sp: 'a', lvl: 1 }], speciesDB());
  assert.equal(lowGate[0].sp, 'a', 'evo.lvl above mon level blocks evolution');
});

test('0 wins parity: pass returns undefined and real challenge team/tier/RNG draws are exact', () => {
  const wA = world(7, { trainers: true });
  const wB = world(7, { trainers: true });
  mod.init(wA);
  const hA = anchor(wA);
  const hB = anchor(wB);
  wA.tick(0.05);
  wB.tick(0.05);
  const tA = wandererOf(wA);
  const tB = wandererOf(wB);
  assert.ok(tA && tB);
  for (const [w, h, t] of [
    [wA, hA, tA],
    [wB, hB, tB],
  ]) {
    t.cool = 0;
    h.x = t.x + 40;
    h.y = t.y;
  }
  const stopA = countRand(wA);
  const okA = wA.wandererChallenge(tA, hA);
  const dA = stopA();
  const stopB = countRand(wB);
  const okB = wB.wandererChallenge(tB, hB);
  const dB = stopB();
  assert.equal(okA, true);
  assert.equal(okB, true);
  assert.equal(dA, dB, 'no extra RNG draws');
  assert.equal(tA.tier, tB.tier);
  assert.equal(tA.sp, tB.sp);
  assert.equal(tA.lvl, tB.lvl);
  assert.equal(tA.mh, tB.mh);
  assert.deepEqual(
    tA.party.map(m => [m.sp, m.lvl, m.moves]),
    tB.party.map(m => [m.sp, m.lvl, m.moves]),
  );
  assert.equal(tA.party.length, 1);
  assert.equal(snapshot(wA), undefined, 'no snapshot before any human win');
  assert.equal(wA.rand !== undefined, true);
  assert.equal(wA.draws, undefined);
});

test('onEvent: only a living human killing a wanderer increments the stable; feed every 2 wins <=120 chars', () => {
  const w = fakeWorld();
  mod.init(w);
  const h = addHuman(w, 1);
  const t = addWanderer(w, 2, 3, 4, 'normal');
  const nonWanderer = { id: 3, name: 'npc', bot: true, npc: { kind: 'trainer' }, dead: false };
  w.players.set(3, nonWanderer);
  onEvent(w, { k: 'ko', id: t.id, by: 99 });
  onEvent(w, { k: 'ko', id: t.id, by: 0 });
  assert.equal(stableOf(w, 3, 4), null);
  onEvent(w, { k: 'ko', id: nonWanderer.id, by: h.id });
  assert.equal(stableOf(w, 3, 4), null);
  onEvent(w, { k: 'ko', id: t.id, by: 2 });
  assert.equal(stableOf(w, 3, 4), null, 'non-human killer ignored');
  const dead = addHuman(w, 5);
  dead.dead = true;
  onEvent(w, { k: 'ko', id: t.id, by: dead.id });
  assert.equal(stableOf(w, 3, 4), null, 'dead human killer ignored');
  onEvent(w, { k: 'ko', id: t.id, by: h.id });
  assert.deepEqual(stableOf(w, 3, 4), { wins: 1, tier: 1, roster: 1 });
  assert.equal(w.fx.length, 0, 'no feed at odd wins');
  onEvent(w, { k: 'ko', id: t.id, by: h.id });
  assert.deepEqual(stableOf(w, 3, 4), { wins: 2, tier: 2, roster: 2 });
  assert.equal(w.fx.length, 1);
  assert.equal(w.fx[0].k, 'feed');
  assert.ok(w.fx[0].s.length <= 120);
  assert.match(w.fx[0].s, /Tester.*2 wins/);
  onEvent(w, { k: 'ko', id: t.id, by: h.id });
  assert.equal(w.fx.length, 1);
  onEvent(w, { k: 'ko', id: t.id, by: h.id });
  assert.equal(w.fx.length, 2);
  assert.equal(stableOf(w, 3, 4).wins, 4);
  assert.equal(stableOf(w, 3, 4).tier, 3);
  assert.equal(stableOf(w, 3, 4).roster, 3);
  assert.equal(w.draws, 0, 'no rand calls');
});

test('pass team: returns fresh grown copies, no mutation, no new keys, moves/form on evolved species', () => {
  const w = fakeWorld(21);
  mod.init(w);
  const h = addHuman(w, 1);
  const t = addWanderer(w, 2, 1, 0, 'normal');
  onEvent(w, { k: 'ko', id: t.id, by: h.id });
  const first = pass('team', { t, ch: h, team: baseTeam(), tier: 'normal' }, w);
  assert.ok(first);
  assert.deepEqual(
    first.team.map(m => m.lvl),
    [11, 12],
    'wins 1 grows levels without evolving',
  );
  assert.equal(first.team[0].sp, 'a');
  assert.equal(first.tier, 'normal');
  onEvent(w, { k: 'ko', id: t.id, by: h.id });
  const input = baseTeam();
  const keysIn = input.map(m => Object.keys(m).sort());
  const before = JSON.stringify(input);
  const out = pass('team', { t, ch: h, team: input, tier: 'normal' }, w);
  assert.ok(out && Array.isArray(out.team));
  assert.equal(out.team.length, input.length);
  assert.equal(out.tier, 'hard');
  assert.equal(JSON.stringify(input), before, 'incoming team untouched');
  assert.deepEqual(
    out.team.map(m => Object.keys(m).sort()),
    keysIn,
    'no new mon fields',
  );
  assert.equal(out.team[0].sp, 'b');
  assert.equal(out.team[0].lvl, 12);
  assert.equal(out.team[0].form, 'f:b');
  assert.deepEqual(out.team[0].moves, ['m:f:b:12']);
  assert.equal(out.team[1].sp, 'x');
  assert.equal(out.team[1].lvl, 13);
  assert.deepEqual(out.team[1].moves, ['scratch']);
  assert.equal(out.team[0].hp, 20);
  assert.equal(w.draws, 0);
});

test('pass: level cap +6/60, tier cap ace, depth gate skips evolution, disabled off returns undefined', () => {
  const w = fakeWorld(31);
  mod.init(w);
  const h = addHuman(w, 1);
  const t = addWanderer(w, 2, 0, 1, 'normal');
  for (let i = 0; i < 120; i++) onEvent(w, { k: 'ko', id: t.id, by: h.id });
  assert.equal(stableOf(w, 0, 1).wins, STAB.winsCap);
  assert.equal(stableOf(w, 0, 1).tier, STAB.maxTier);
  assert.equal(stableOf(w, 0, 1).roster, STABLE.size);
  const out = pass('team', { t, ch: h, team: [{ sp: 'a', lvl: 54 }], tier: 'normal' }, w);
  assert.equal(out.team[0].lvl, 60);
  assert.equal(out.tier, 'ace');
  const capped = pass('team', { t, ch: h, team: [{ sp: 'a', lvl: 10 }], tier: 'normal' }, w);
  assert.equal(capped.team[0].lvl, 16);

  const wg = fakeWorld(32);
  wg.maxDepth = null;
  mod.init(wg);
  const hg = addHuman(wg, 1);
  const tg = addWanderer(wg, 2, 0, 2, 'easy');
  for (let i = 0; i < 2; i++) onEvent(wg, { k: 'ko', id: tg.id, by: hg.id });
  const og = pass('team', { t: tg, ch: hg, team: [{ sp: 'a', lvl: 10, moves: ['t'] }], tier: 'easy' }, wg);
  assert.equal(og.team[0].sp, 'a', 'missing maxDepth skips evolution');
  assert.equal(og.team[0].lvl, 12);
  assert.equal(og.tier, 'normal');

  const off = fakeWorld(33, { trainerStables: false });
  mod.init(off);
  const ho = addHuman(off, 1);
  const to = addWanderer(off, 2, 0, 2, 'easy');
  onEvent(off, { k: 'ko', id: to.id, by: ho.id });
  assert.equal(snapshot(off), undefined);
  assert.equal(pass('team', { t: to, ch: ho, team: [{ sp: 'a', lvl: 10 }], tier: 'easy' }, off), undefined);
  assert.equal(off.featurePass('trainer-stables', 'team', { t: to, ch: ho, team: [{ sp: 'a', lvl: 10 }], tier: 'easy' }), undefined);
});

test('pass: first meeting creates zero-win row and returns undefined; stableOf frozen/null', () => {
  const w = fakeWorld(41);
  mod.init(w);
  const h = addHuman(w, 1);
  const t = addWanderer(w, 2, 2, 2, 'hard');
  assert.equal(stableOf(w, 2, 2), null);
  assert.equal(pass('team', { t, ch: h, team: baseTeam(), tier: 'hard' }, w), undefined);
  const s = stableOf(w, 2, 2);
  assert.ok(Object.isFrozen(s));
  assert.deepEqual(s, { wins: 0, tier: 2, roster: 1 });
  assert.equal(snapshot(w), undefined);
});

test('persistence across wanderer object retire/respawn via region:idx key', () => {
  const w = fakeWorld(51);
  mod.init(w);
  const h = addHuman(w, 1);
  const old = addWanderer(w, 2, 5, 0, 'normal');
  onEvent(w, { k: 'ko', id: old.id, by: h.id });
  onEvent(w, { k: 'ko', id: old.id, by: h.id });
  w.players.delete(old.id);
  const fresh = addWanderer(w, 7, 5, 0, 'normal', 'Tester II');
  const out = pass('team', { t: fresh, ch: h, team: baseTeam(), tier: 'normal' }, w);
  assert.ok(out);
  assert.equal(out.team[0].sp, 'b');
  assert.equal(out.team[0].lvl, 12);
  assert.equal(out.tier, 'hard');
});

test('snapshot: sorted region then idx asc, cap rowCap, bounded row shape, empty undefined', () => {
  const w = fakeWorld(61);
  mod.init(w);
  const h = addHuman(w, 1);
  assert.equal(snapshot(w), undefined);
  for (const [region, idx] of [
    [3, 0],
    [1, 2],
    [1, 0],
    [2, 1],
    [0, 3],
    [4, 0],
    [0, 1],
  ]) {
    const t = addWanderer(w, 100 + region * 10 + idx, region, idx, 'easy');
    onEvent(w, { k: 'ko', id: t.id, by: h.id });
  }
  const snap = snapshot(w);
  assert.ok(snap && Array.isArray(snap.s));
  assert.equal(snap.s.length, STAB.rowCap);
  assert.deepEqual(
    snap.s.map(r => [r[0], r[1]]),
    [
      [0, 1],
      [0, 3],
      [1, 0],
      [1, 2],
      [2, 1],
      [3, 0],
    ],
  );
  for (const r of snap.s) {
    assert.equal(r.length, 5);
    assert.ok(r[2] >= 1 && r[2] <= STAB.winsCap);
    assert.ok(r[3] >= 0 && r[3] <= STAB.maxTier);
    assert.ok(r[4] >= 1 && r[4] <= STABLE.size);
  }
});

test('two worlds are isolated; no rand/Date/DOM/storage in owned sources', () => {
  const w1 = fakeWorld(71);
  const w2 = fakeWorld(71);
  mod.init(w1);
  mod.init(w2);
  const h1 = addHuman(w1, 1);
  const t1 = addWanderer(w1, 2, 1, 1, 'normal');
  addHuman(w2, 1);
  addWanderer(w2, 2, 1, 1, 'normal');
  onEvent(w1, { k: 'ko', id: t1.id, by: h1.id });
  assert.equal(stableOf(w1, 1, 1).wins, 1);
  assert.equal(stableOf(w2, 1, 1), null);
  assert.equal(snapshot(w2), undefined);
  for (const f of ['shared/trainers.js', 'shared/features/trainer-stables.js']) {
    const src = fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
    assert.ok(!/Math\.random|Date\.now|new Date|performance\.now|window\.|document\.|localStorage|sessionStorage/.test(src), `${f} is RNG/clock/DOM/storage free`);
  }
  const feat = fs.readFileSync(new URL('../shared/features/trainer-stables.js', import.meta.url), 'utf8');
  assert.ok(!/world\.rand\b|\.rand\(/.test(feat), 'feature never draws world.rand');
});

test('trigger: human beats wanderer twice -> snapshot row wins=2 tier up, rematch fields evolved higher team', () => {
  const w = world(7, { trainers: true });
  mod.init(w);
  const h = anchor(w);
  w.tick(0.05);
  const t = wandererOf(w);
  assert.ok(t);
  t.cool = 0;
  h.x = t.x + 40;
  h.y = t.y;
  assert.equal(w.wandererChallenge(t, h), true);
  const baseLvl = t.lvl;
  const baseTier = t.tier;
  const region = t.npc.region;
  const idx = t.npc.idx;
  // win twice through the event path the world emits on KO
  mod.onEvent(w, { k: 'ko', id: t.id, by: h.id });
  mod.onEvent(w, { k: 'ko', id: t.id, by: h.id });
  const TIERS = ['easy', 'normal', 'hard', 'ace'];
  const baseTierIdx = Math.max(0, TIERS.indexOf(baseTier));
  const expTier = TIERS[Math.min(STAB.maxTier, baseTierIdx + 1)];
  const row = snapshot(w);
  assert.ok(row && row.s && row.s.length === 1);
  assert.equal(row.s[0][0], region);
  assert.equal(row.s[0][1], idx);
  assert.equal(row.s[0][2], 2);
  assert.equal(row.s[0][3], Math.min(STAB.maxTier, baseTierIdx + 1));
  assert.equal(row.s[0][4], 2);
  // retire/respawn: reset the wanderer to travel and challenge again
  t.npc.mode = 'travel';
  t.dead = false;
  t.dormant = true;
  t.cool = 0;
  h.x = t.x + 40;
  h.y = t.y;
  assert.equal(w.wandererChallenge(t, h), true);
  assert.ok(t.lvl >= baseLvl + 2, 'rematch mon levels grew');
  assert.equal(t.tier, expTier);
  const keys = [...w.players.keys()];
  assert.ok(keys.length >= 2);
});
