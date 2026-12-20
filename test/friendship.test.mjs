// BR-FRIENDSHIP (user_requirement.md item 15): travelling and fighting together builds bonds that give real rewards.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World, T } from '../shared/sim.js';
import { ASSIST } from '../shared/rules.js';
import { BOND, BOND_TIERS, bondInfo, bondTier, clampBond } from '../shared/friendship.js';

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

test('bond constants and tiers: clamp, thresholds, next tier and perks', () => {
  assert.equal(BOND.start, 50);
  assert.equal(BOND.wildStart, 25);
  assert.equal(BOND.max, 255);
  assert.equal(clampBond(-5), 0);
  assert.equal(clampBond(999), 255);
  assert.equal(clampBond('x'), 0);
  assert.equal(clampBond(NaN), 0);
  assert.equal(bondTier(0).id, 'new');
  assert.equal(bondTier(99).id, 'new');
  assert.equal(bondTier(100).id, 'friendly');
  assert.equal(bondTier(179).id, 'friendly');
  assert.equal(bondTier(180).id, 'bonded');
  assert.equal(bondTier(255).id, 'bonded');
  const a = bondInfo(60);
  assert.equal(a.bd, 60);
  assert.equal(a.id, 'new');
  assert.equal(a.next, 100);
  assert.equal(bondInfo(120).next, 180);
  assert.equal(bondInfo(200).next, null);
  assert.ok(BOND_TIERS.length === 3 && a.perks && a.d.length > 0);
});

test('bond assignment, persistence through pack/load/swap, and no extra main RNG draws', () => {
  const w = world();
  const p = w.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  assert.equal(p.bd, BOND.start, 'human starts at 50');
  p.bd = 123;
  p.bdDist = 77;
  w.reset(p, 'charmander', 20, [3000, 3000]);
  assert.equal(p.bd, 123, 'respawn keeps earned bond');
  assert.equal(p.bdDist, 77);
  let progressRolls = 0;
  const origRoll = w.roll;
  w.roll = function (label, source, consumer) {
    if (source === 'progress') progressRolls++;
    return origRoll.call(this, label, source, consumer);
  };
  w.reset(p, 'charmander', 20, [3000, 3000]);
  delete w.roll;
  assert.equal(progressRolls, 8, 'reset still draws 8 progress-stream values');
  const wild = w.addPlayer('', 'rattata', { wild: true, lvl: 5, at: [3200, 3000] });
  assert.equal(wild.bd, BOND.wildStart, 'wild starts at 25');
  const mon = w.makeMon('squirtle', 20, { iv: [1, 2, 3, 4, 5, 6], nat: 0 });
  assert.equal(mon.bd, BOND.start, 'makeMon defaults to 50');
  assert.equal(w.makeMon('squirtle', 20, { iv: [1, 2, 3, 4, 5, 6], nat: 0, bd: 150 }).bd, 150);
  assert.equal(w.makeMon('squirtle', 20, { iv: [1, 2, 3, 4, 5, 6], nat: 0, bd: 999 }).bd, 255);
  w.giveMon(p, w.makeMon('squirtle', 20, { iv: [15, 15, 15, 15, 15, 15], nat: 0, bd: 150 }));
  assert.equal(p.party[0].bd, 150);
  const snap = JSON.parse(JSON.stringify(w.snapshot()));
  const me = snap.p.find(e => e.id === p.id);
  assert.equal(me.bd, 123, 'snapshot player carries bd');
  assert.equal(me.pf[0][5], 150, 'party pf 6th element is bench bond');
  assert.equal(JSON.parse(JSON.stringify(w.mine(p))).bd, 123);
  const packed = w.pack(p);
  assert.equal(packed.bd, 123);
  w.load(p, packed);
  assert.equal(p.bd, 123);
  assert.equal(p.bdDist, 77);
  assert.equal(w.swapTo(p, 0), true);
  assert.equal(p.bd, 150, 'swapped-in partner brings its bond');
  assert.equal(p.party[0].bd, 123, 'benched partner keeps its bond');
});

test('bond gains: level-up +2, KO +3 for non-wild killer, catch +5, capped at 255', () => {
  const w = world();
  const p = w.addPlayer('p', 'charmander', { lvl: 5, at: [3000, 3000] });
  assert.equal(p.bd, 50);
  w.gain(p, w.expAt('charmander', 6) - p.exp + 1);
  assert.ok(p.bd >= 52, `level-up adds bond (${p.bd})`);
  const before = p.bd;
  const q = w.addPlayer('', 'rattata', { wild: true, lvl: 5, at: [p.x + 70, p.y] });
  q.hp = 1;
  q.prot = 0;
  w.damage(q, 10, p.id);
  assert.equal(p.bd, Math.min(255, before + BOND.koGain), 'KO adds +3 bond');
  // Catch via duel win gives +5 bond and the partner keeps its bond/trait.
  const w2 = world();
  const a = w2.addPlayer('a', 'charmander', { lvl: 20, at: [3000, 3000] });
  const target = w2.addPlayer('', 'squirtle', { wild: true, lvl: 20, at: [a.x + 70, a.y] });
  target.bd = 90;
  target.exp = 0; // isolate the catch bond gain from any Catch EXP level-up
  target.prot = 0;
  const bd0 = a.bd;
  const hpBefore = a.pc.length + a.party.length;
  a.duel = { id: target.id, t: 0 };
  target.duel = { id: a.id, t: 0 };
  w2.signatureMove = () => null;
  w2.rand = () => 0.5;
  w2.winDuel(a, target);
  assert.equal(a.bd, Math.min(255, bd0 + BOND.catchGain), 'catch adds +5 bond');
  assert.equal(a.party.length + a.pc.length, hpBefore + 1, 'caught mon stored');
  assert.equal(a.party[0].bd, 90, 'caught partner keeps wild bond progress');
  // Cap at 255.
  p.bd = 254;
  w.gain(p, w.expAt('charmander', 7) - p.exp + 1);
  assert.equal(p.bd, 255, 'bond caps at 255');
});

test('bond perks: friendly +8% max HP and +5% own damage, bonded +1 crit stage, same RNG draws', () => {
  const mhFor = bd => {
    const w = world();
    const p = w.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
    p.bd = 50;
    w.recalc(p);
    const base = p.mh;
    p.bd = bd;
    w.recalc(p);
    return { base, mh: p.mh };
  };
  const neutral = mhFor(50);
  const friendly = mhFor(120);
  assert.equal(friendly.base, neutral.base);
  assert.ok(Math.abs(friendly.mh / neutral.mh - BOND.hpBonus) < 0.02, `friendly mh +8% (${friendly.mh} vs ${neutral.mh})`);
  const bonded = mhFor(200);
  assert.equal(bonded.mh, friendly.mh, 'bonded HP same as friendly');

  const dmg = (bd, rand = 0.5) => {
    const w = world();
    const a = w.addPlayer('a', 'charmander', { lvl: 20, at: [3000, 3000] });
    const b = w.addPlayer('', 'rattata', { wild: true, lvl: 20, at: [a.x + 70, a.y] });
    a.bd = bd;
    a.tr = 'calm';
    b.tr = 'calm';
    b.prot = 0;
    w.signatureMove = () => null;
    w.rand = () => rand;
    let draws = 0;
    w.roll = () => {
      draws++;
      return rand;
    };
    w.fx.length = 0;
    w.hit(a, b, data.moves.tackle, {});
    return { v: w.fx.find(f => f.k === 'dmg')?.v || 0, c: w.fx.find(f => f.k === 'dmg')?.c || 0, draws };
  };
  const n = dmg(50);
  const f = dmg(120);
  assert.ok(f.v > n.v, `friendly hits harder (${f.v} vs ${n.v})`);
  assert.ok(Math.abs(f.v / n.v - BOND.dmgBonus) < 0.06, 'friendly ~1.05x damage');
  const nr = dmg(120, 0.05);
  const br = dmg(200, 0.05);
  assert.equal(nr.c, 0, 'friendly at r=0.05 does not get the crit stage');
  assert.equal(br.c, 1, 'bonded crits at r=0.05');
  assert.equal(br.draws, nr.draws, 'bonded adds no extra RNG draws');
});

test('friendly bench partner shortens assist cooldown and walking builds bond', () => {
  const runAssist = bd => {
    const w = world();
    const p = w.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
    const m = w.makeMon('squirtle', 20, { iv: [15, 15, 15, 15, 15, 15], nat: 0, bd });
    w.giveMon(p, m);
    const q = w.addPlayer('', 'charmander', { wild: true, lvl: 20, at: [p.x + 100, p.y] });
    q.stun = 1e9;
    q.moves = [];
    w.rand = () => 0;
    w.setInput(p, { ix: 0, iy: 0, aim: 0, ad: 100, use: -1, dodge: false, throw: false });
    for (let i = 0; i < 30; i++) {
      w.tick(1 / 30);
      w.flush();
    }
    return p.supCds[0];
  };
  const cold = runAssist(50);
  const friendly = runAssist(150);
  assert.ok(cold > 0 && friendly > 0, 'assist fired in both runs');
  // Both values were set earlier and decremented for the same remaining ticks, so the set difference is the cooldown reduction.
  assert.ok(Math.abs(cold - friendly - ASSIST.cooldown * (1 - BOND.assistCdMul)) < 0.12, `friendly cooldown is 0.8x (${friendly}/${cold})`);

  const w = world();
  const p = w.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  p.bdDist = 0;
  const bd0 = p.bd;
  p.trail = [];
  // Walk in a straight line by stepping the world with input; displacement accumulates bond distance.
  for (let i = 0; i < 120; i++) {
    w.setInput(p, { ix: 1, iy: 0, aim: 0, ad: 100, use: -1, dodge: false, throw: false });
    w.tick(1 / 30);
    w.flush();
  }
  assert.ok(p.bd > bd0 || p.bdDist > 0, `walking accumulates bond progress (bd ${p.bd}, dist ${p.bdDist})`);
});
