// BR-SIGNATURE (user_requirement.md item 5): per-species-line signature moves and real ability interactions.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World, T } from '../shared/sim.js';
import { SIGNATURE } from '../shared/rules.js';
import { signatureMoveId, signatureInfo } from '../shared/signatures.js';

const FULL = new URL('../data/game.json', import.meta.url);
const SOURCE = fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(SOURCE));
const FULL_DATA = SOURCE === FULL;
const Z = /^(max-|gmax-)/;

const world = () => {
  const w = new World(data, { seed: 20261219, wilds: 0 });
  w.solid = () => false;
  w.tile = () => T.GRASS;
  w.sizeEvade = () => 0;
  return w;
};

test('signature resolver: deterministic, own-type, damaging, bounded, alternate forms share their species line', () => {
  const forms = Object.keys(data.pokemon);
  let nonNull = 0;
  for (const form of forms) {
    const id = signatureMoveId(data, form);
    if (id) nonNull++;
    const info = signatureInfo(data, form);
    assert.equal(id, signatureMoveId(data, form), `${form}: deterministic`);
    if (FULL_DATA) assert.ok(id, `${form}: has a signature`);
    if (id) {
      const m = data.moves[id];
      assert.ok(m, `${form}: move exists`);
      assert.ok(m.c === 'physical' || m.c === 'special', `${form}: damaging`);
      assert.ok((m.p || 0) <= 200, `${form}: power <= 200`);
      assert.ok(!Z.test(id) && !id.includes('--physical'), `${form}: not a max/z move`);
      const sp = data.pokemon[form]?.sp;
      const base = data.species[form]?.base || data.species[sp]?.base || sp || form;
      const pk = data.pokemon[base] || data.pokemon[form];
      assert.ok(pk.t.includes(m.t), `${form}: own type for base line`);
      if (sp && sp !== form && data.pokemon[sp]) assert.equal(signatureMoveId(data, sp), signatureMoveId(data, form), `${form} shares ${sp} signature`);
    }
  }
  if (FULL_DATA) assert.equal(nonNull, forms.length, 'all 1351 forms resolve a signature');
  assert.equal(signatureMoveId(null, 'charmander'), null);
  assert.equal(signatureMoveId({}, 'nope'), null);
  assert.equal(signatureInfo({}, 'nope'), null);
  const a = signatureInfo(data, forms[0]);
  assert.ok(a && a.move && a.type && Number.isFinite(a.power), 'signatureInfo shape');
});

test('signature boost: powMul gets 1.25x, fx carries sg, crit stage rises and RNG draw count is unchanged', () => {
  const w = world();
  const p = w.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  const sid = signatureMoveId(data, p.form || p.sp);
  assert.ok(sid, 'charmander line signature resolved');
  const m = data.moves[sid];
  assert.equal(w.signatureMove(p), sid);
  assert.equal(w.isSignature(p, m), true, 'data move object matches stamped id');
  const q = w.addPlayer('', 'squirtle', { wild: true, lvl: 20, at: [p.x + 70, p.y] });
  q.prot = 0;
  const eff = 1;
  const withSig = w.powMul(p, m, m.t, {}, eff);
  const real = w.signatureMove.bind(w);
  w.signatureMove = () => null;
  const withoutSig = w.powMul(p, m, m.t, {}, eff);
  w.signatureMove = real;
  assert.ok(Math.abs(withSig / withoutSig - SIGNATURE.power) < 1e-9, `signature power multiplier ${SIGNATURE.power}`);

  // fx.sg from useMove on the signature move (give the signature move a real slot and cast it).
  p.moves = [sid, sid, sid, sid];
  p.cd = [0, 0, 0, 0];
  w.fx.length = 0;
  w.setInput(p, { ix: 0, iy: 0, aim: 0, ad: 70, use: 0, dodge: false, throw: false });
  w.tick(1 / 30);
  assert.ok(
    w.fx.some(f => f.mv === sid && f.sg === 1),
    'signature cast fx carries sg=1',
  );
  w.flush();

  // Crit stage: with rand()=0.05 (above 1/24, below 1/8) a cr-0 tackle misses crit, a signature-stamped tackle crits.
  const tackle = data.moves.tackle;
  const critRun = sig => {
    const w2 = world();
    const a = w2.addPlayer('a', 'charmander', { lvl: 20, at: [3000, 3000] });
    const b = w2.addPlayer('', 'rattata', { wild: true, lvl: 20, at: [a.x + 70, a.y] });
    a.tr = 'calm'; // neutral trait: no bold crit stage, no aggressive/protective multipliers
    b.tr = 'calm';
    b.prot = 0;
    w2.rand = () => 0.05;
    let draws = 0;
    const r = w2.rand;
    w2.rand = () => {
      draws++;
      return r();
    };
    w2.signatureMove = () => (sig ? 'tackle' : null);
    w2.fx.length = 0;
    w2.hit(a, b, tackle, {});
    const dmg = w2.fx.find(f => f.k === 'dmg');
    return { crit: dmg?.c || 0, draws };
  };
  const off = critRun(false);
  const on = critRun(true);
  assert.equal(off.crit, 0, 'non-signature hit with r=0.05 does not crit at cr 0');
  assert.equal(on.crit, 1, 'signature hit gains a crit stage and crits at r=0.05');
  assert.equal(on.draws, off.draws, 'signature adds no extra RNG draws');
});

test('Unaware: attacker ignores defender defensive stages; defender ignores attacker offensive stages', () => {
  const hitDmg = ({ atkStages = 0, defStages = 0, attackerUnaware = false, defenderUnaware = false }) => {
    const w = world();
    const a = w.addPlayer('a', 'charmander', { lvl: 20, at: [3000, 3000] });
    const b = w.addPlayer('', 'rattata', { wild: true, lvl: 20, at: [a.x + 70, a.y] });
    b.prot = 0;
    a.st[0] = atkStages;
    b.st[1] = defStages;
    if (attackerUnaware) a.A = { ...a.A, unaware: 1 };
    if (defenderUnaware) b.A = { ...b.A, unaware: 1 };
    w.signatureMove = () => null;
    w.rand = () => 0.5;
    w.fx.length = 0;
    w.hit(a, b, data.moves.tackle, {});
    return w.fx.find(f => f.k === 'dmg')?.v || 0;
  };
  const base = hitDmg({});
  const boostedDef = hitDmg({ defStages: 4 });
  const unawareDef = hitDmg({ defStages: 4, attackerUnaware: true });
  assert.ok(boostedDef < base, 'defensive boosts reduce damage normally');
  assert.equal(unawareDef, base, 'attacker Unaware ignores the defender stages');

  const boostedAtk = hitDmg({ atkStages: 4 });
  const unawareAtk = hitDmg({ atkStages: 4, defenderUnaware: true });
  assert.ok(boostedAtk > base, 'offensive boosts raise damage normally');
  assert.equal(unawareAtk, base, 'defender Unaware ignores the attacker stages');
});

test('Arena Trap slows foes within 260 px and blocks Fly while trapped', () => {
  const w = world();
  const holder = w.addPlayer('trap', 'charmander', { lvl: 20, at: [3000, 3000] });
  holder.A = { ...holder.A, arenaTrap: 1 };
  const near = w.addPlayer('near', 'squirtle', { lvl: 20, at: [3000 + 150, 3000] });
  const far = w.addPlayer('far', 'squirtle', { lvl: 20, at: [3000 + 500, 3000] });
  const normal = w.speedMul(near);
  far.x = 3000 + 500;
  const farSpeed = w.speedMul(far);
  far.x = 3000 - 1000;
  const normal2 = w.speedMul(far);
  assert.equal(far.hp > 0, true);
  assert.ok(normal < normal2, `near speed ${normal} < far speed ${normal2}`);
  assert.ok(Math.abs(normal / normal2 - 0.45) < 1e-9, 'trapped speed is 0.45x');
  // Fly refused while trapped, accepted when far away.
  const tid = Math.max(
    0,
    w.towns.findIndex(t => t),
  );
  near.calm = 10;
  near.pts = 5;
  w.fx.length = 0;
  w.fly(near, tid);
  assert.ok(
    w.fx.some(f => f.k === 'txt' && /trapped/i.test(f.s)),
    'Fly refused while trapped',
  );
  far.x = 3000 + 1500;
  far.calm = 10;
  far.pts = 5;
  w.fx.length = 0;
  w.fly(far, tid);
  assert.ok(!w.fx.some(f => f.k === 'txt' && /trapped/i.test(f.s)), 'far foe is not trapped');
  void normal;
});

test('weather-gated abilities: Rain Dish/Dry Skin heal in rain, Ice Body heals in snow, Dry Skin burns in sun', () => {
  const run = (abil, sky, ticks = 45) => {
    const w = world();
    const p = w.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
    p.A = { ...p.A, ...abil };
    p.hp = Math.floor(p.mh * 0.4);
    w.skyAt = () => sky;
    const hp0 = p.hp;
    for (let i = 0; i < ticks; i++) {
      w.tick(1 / 30);
      w.flush();
    }
    return { delta: p.hp - hp0, dead: p.dead, mh: p.mh };
  };
  const rainDishRain = run({ rainDish: 1 }, 'rain');
  assert.ok(rainDishRain.delta > 0, 'Rain Dish heals in rain');
  const rainDishClear = run({ rainDish: 1 }, 'clear');
  assert.equal(rainDishClear.delta, 0, 'Rain Dish does not heal under clear sky');
  const iceSnow = run({ iceBody: 1 }, 'snow');
  assert.ok(iceSnow.delta > 0, 'Ice Body heals in snow');
  const iceClear = run({ iceBody: 1 }, 'clear');
  assert.equal(iceClear.delta, 0, 'Ice Body does not heal under clear sky');
  const dryRain = run({ drySkin: 1 }, 'rain');
  assert.ok(dryRain.delta > rainDishRain.delta, 'Dry Skin heals faster in rain');
  const drySun = run({ drySkin: 1 }, 'sun');
  assert.ok(drySun.delta < 0, 'Dry Skin takes damage in sun');
  const drySunMg = run({ drySkin: 1, magicGuard: 1 }, 'sun');
  assert.equal(drySunMg.delta, 0, 'Magic Guard blocks Dry Skin sun damage');
});
