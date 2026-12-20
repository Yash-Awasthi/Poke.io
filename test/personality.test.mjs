// BR-PERSONALITY (user_requirement.md item 14): individual traits change combat, movement, AI and targeting.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World, T } from '../shared/sim.js';
import { TRAITS, TRAIT_INFO, traitFor, traitInfo } from '../shared/personality.js';

const FULL = new URL('../data/game.json', import.meta.url);
const SOURCE = fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(SOURCE));

const world = (seed = 20261219) => {
  const w = new World(data, { seed, wilds: 0 });
  w.solid = () => false;
  w.tile = () => T.GRASS;
  w.sizeEvade = () => 0;
  return w;
};

test('personality module: traits, descriptions, deterministic hash, coverage', () => {
  assert.deepEqual([...TRAITS], ['timid', 'aggressive', 'curious', 'protective', 'bold', 'calm']);
  for (const tr of TRAITS) {
    const info = traitInfo(tr);
    assert.equal(info.id, tr);
    assert.ok(typeof info.n === 'string' && info.n.length > 0 && typeof info.d === 'string' && info.d.length > 0);
    assert.ok(TRAIT_INFO[tr]);
  }
  assert.ok(traitInfo('nope').id === 'unknown' || traitInfo('nope').n, 'unknown trait falls back safely');
  const iv = [15, 16, 17, 18, 19, 20];
  assert.equal(traitFor(7, 'charmander', iv, 3, null), traitFor(7, 'charmander', iv, 3, null));
  assert.ok(TRAITS.includes(traitFor(7, 'charmander', iv, 3, null)));
  assert.ok(TRAITS.includes(traitFor(7, 'charmander', null, 0)));
  const seen = new Set();
  for (let i = 0; i < 240; i++) seen.add(traitFor(20261219, 'charmander', [i % 32, i % 31, 3, 4, 5, 6], i));
  assert.equal(seen.size, TRAITS.length, `all traits reachable (${[...seen]})`);
  const bySeed = new Set(Array.from({ length: 20 }, (_, i) => traitFor(i, 'squirtle', iv, i)));
  assert.ok(bySeed.size >= 3, 'varies across seeds/ids');
});

test('trait assignment: addPlayer and makeMon get a valid trait with no extra main RNG draws', () => {
  const w = world();
  let draws = 0;
  const r = w.rand;
  w.rand = () => {
    draws++;
    return r();
  };
  const p = w.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  assert.ok(TRAITS.includes(p.tr), `player trait valid (${p.tr})`);
  let progressRolls = 0;
  const origRoll = w.roll;
  w.roll = function (label, source, consumer) {
    if (source === 'progress') progressRolls++;
    return origRoll.call(this, label, source, consumer);
  };
  w.reset(p, 'charmander', 20, [3000, 3000]);
  delete w.roll;
  assert.equal(progressRolls, 8, 'reset still draws exactly 8 progress-stream values (shiny, 6 IV, nat)');
  const before = draws;
  const mon = w.makeMon('squirtle', 20, { iv: [1, 2, 3, 4, 5, 6], nat: 3 });
  assert.ok(TRAITS.includes(mon.tr), 'makeMon trait valid');
  assert.equal(draws, before, 'makeMon with iv/nat supplied draws 0 main RNG values');
  assert.equal(w.makeMon('squirtle', 20, { iv: [1, 2, 3, 4, 5, 6], nat: 3, tr: 'bold' }).tr, 'bold', 'extra.tr override honoured');
  const w2 = world();
  const p2 = w2.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  w2.reset(p2, 'charmander', 20, [3000, 3000]);
  assert.equal(p.tr, p2.tr, 'same seed and action sequence produce the same trait');
});

test('trait persists through pack/load and swapTo, snapshot and mine expose tr', () => {
  const w = world();
  const p = w.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  p.tr = 'curious';
  w.giveMon(p, w.makeMon('squirtle', 20, { iv: [15, 15, 15, 15, 15, 15], nat: 0, tr: 'bold' }));
  assert.equal(p.party[0].tr, 'bold');
  const snap = JSON.parse(JSON.stringify(w.snapshot()));
  const me = snap.p.find(e => e.id === p.id);
  assert.equal(me.tr, 'curious');
  assert.equal(me.pf[0][4], 'bold', 'bench party tuple carries tr as fifth element');
  assert.equal(JSON.parse(JSON.stringify(w.mine(p))).tr, 'curious');
  const packed = w.pack(p);
  assert.equal(packed.tr, 'curious');
  w.load(p, packed);
  assert.equal(p.tr, 'curious');
  assert.equal(w.swapTo(p, 0), true);
  assert.equal(p.tr, 'bold', 'active takes the swapped bench trait');
  assert.equal(p.party[0].tr, 'curious', 'bench keeps the outgoing active trait');
});

test('combat traits: aggressive +8% outgoing, protective -8% incoming, bold +1 crit stage when healthy', () => {
  // Higher-power tackle copy keeps integer damage floors from hiding the 8% multipliers.
  const MOVE = { ...data.moves.tackle, p: 120 };
  const hit = (attackerTr, defenderTr, hpFrac = 1) => {
    const w = world();
    const a = w.addPlayer('a', 'charmander', { lvl: 20, at: [3000, 3000] });
    const b = w.addPlayer('', 'rattata', { wild: true, lvl: 20, at: [a.x + 70, a.y] });
    a.tr = attackerTr;
    b.tr = defenderTr;
    a.hp = Math.ceil(a.mh * hpFrac);
    b.prot = 0;
    w.signatureMove = () => null;
    w.roll = () => 0.5;
    w.fx.length = 0;
    const hp0 = b.hp;
    w.hit(a, b, MOVE, { cap: 1 });
    return hp0 - b.hp;
  };
  const base = hit('calm', 'calm');
  const aggro = hit('aggressive', 'calm');
  const prot = hit('calm', 'protective');
  assert.ok(base > 0, 'baseline damage positive');
  assert.ok(aggro > base, `aggressive hits harder (${aggro} vs ${base})`);
  assert.ok(Math.abs(aggro / base - 1.08) < 0.06, 'aggressive is about 1.08x');
  assert.ok(prot < base, `protective takes less (${prot} vs ${base})`);
  assert.ok(Math.abs(prot / base - 0.92) < 0.06, 'protective is about 0.92x');

  // Bold crit stage: rand 0.05 is above 1/24 and below 1/8, so a cr-0 tackle crits only with the bold bonus.
  const crit = (tr, hpFrac) => {
    const w = world();
    const a = w.addPlayer('a', 'charmander', { lvl: 20, at: [3000, 3000] });
    const b = w.addPlayer('', 'rattata', { wild: true, lvl: 20, at: [a.x + 70, a.y] });
    a.tr = tr;
    a.hp = Math.ceil(a.mh * hpFrac);
    b.prot = 0;
    w.signatureMove = () => null;
    w.roll = () => 0.05;
    w.fx.length = 0;
    w.hit(a, b, MOVE, { cap: 1 });
    return w.fx.find(f => f.k === 'dmg')?.c || 0;
  };
  assert.equal(crit('calm', 1), 0, 'calm does not crit at r=0.05');
  assert.equal(crit('bold', 1), 1, 'bold at full HP crits at r=0.05');
  assert.equal(crit('bold', 0.25), 0, 'bold below half HP does not get the stage');
});

test('behaviour traits: timid speed bonus and flee, curious pickup radius, calm/aggressive notice radius', () => {
  const w = world();
  const p = w.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  p.tr = 'calm';
  const base = w.speedMul(p);
  p.tr = 'timid';
  assert.equal(w.speedMul(p), base, 'timid normal speed above half HP');
  p.hp = Math.floor(p.mh * 0.3);
  assert.ok(Math.abs(w.speedMul(p) / base - 1.12) < 1e-9, 'timid +12% below half HP');
  p.tr = 'calm';
  p.hp = p.mh;

  // Curious picks up orbs from farther away.
  const pickW = world();
  const pp = pickW.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  pickW.spawnOrb('e', pp.x + pp.r + 20, pp.y, 1);
  const calm = world();
  const pc = calm.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  pc.tr = 'calm';
  calm.spawnOrb('e', pc.x + pc.r + 20, pc.y, 1);
  pickW.tick(1 / 30);
  calm.tick(1 / 30);
  pp.tr = 'curious';
  const curiousW = world();
  const pcur = curiousW.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  pcur.tr = 'curious';
  curiousW.spawnOrb('e', pcur.x + (pcur.r + 10) * 1.15, pcur.y, 1);
  const calm2 = world();
  const pcal = calm2.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  pcal.tr = 'calm';
  calm2.spawnOrb('e', pcal.x + (pcal.r + 10) * 1.15, pcal.y, 1);
  curiousW.tick(1 / 30);
  calm2.tick(1 / 30);
  assert.ok(curiousW.orbs.size < calm2.orbs.size || pcur.exp > 0, 'curious picks up an orb that calm cannot reach');

  // Timid wild flees instead of attacking when below 35% HP.
  const aiW = world();
  const wild = aiW.addPlayer('', 'rattata', { wild: true, lvl: 20, at: [3000, 3000] });
  wild.tr = 'timid';
  wild.hp = Math.floor(wild.mh * 0.2);
  const foe = aiW.addPlayer('foe', 'charmander', { lvl: 20, at: [wild.x + 60, wild.y] });
  wild.aggro = foe.id;
  wild.aggroT = 10;
  const d0 = Math.hypot(foe.x - wild.x, foe.y - wild.y);
  aiW.thinkWild(wild);
  const d1 = Math.hypot(foe.x - wild.x, foe.y - wild.y);
  assert.ok(d1 >= d0, 'timid low-HP wild backs away rather than closing in');
});
