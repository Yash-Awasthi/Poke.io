// P1-F6-2a: trait forge hooks, compiled flat traits and combat anchor parity.
import test from 'node:test';
import assert from 'node:assert/strict';
import traitForge, { init, registerTraits, traitsOf, runTrait, traitList } from '../shared/features/trait-forge.js';
import { ABIL, ABIL_HOOKS, pickAbility } from '../shared/abilities.js';
import { HELD, HELD_NAMES, HELD_HOOKS } from '../shared/items.js';
import { WorldCombatHit } from '../shared/world/combat-hit.js';
import { WorldCombatMath } from '../shared/world/combat-math.js';

const mkWorld = (opts = {}) => ({ opts, fx: [] });
const ready = (opts = {}) => {
  const w = mkWorld(opts);
  init(w);
  return w;
};

test('compiled hook maps are sparse snapshots of flat tables without changing them', () => {
  assert.equal(
    pickAbility([
      ['blaze', false],
      ['static', true],
    ]),
    'blaze',
  );
  assert.deepEqual(HELD_NAMES, Object.keys(HELD));
  assert.equal(ABIL.blaze.pinch, 'fire');
  assert.deepEqual(ABIL_HOOKS.blaze, { onBasePower: { pinch: 'fire' } });
  assert.deepEqual(HELD_HOOKS['expert-belt'], { onBasePower: { expert: 1.2 } });
  assert.deepEqual(HELD_HOOKS.leftovers, { onEnd: { regen: 0.015 } });
  assert.deepEqual(HELD_HOOKS['focus-sash'].onDamagingHit, { sash: 1 });
  assert.equal(ABIL_HOOKS.levitate.onBeforeHit.immune[0], 'ground');
  assert.equal('n' in ABIL_HOOKS.blaze.onBasePower, false);
});

test('init installs non-enumerable registry and identity dispatch', () => {
  const w = ready();
  assert.equal(Object.keys(w).includes('traitRegistry'), false);
  assert.equal(Object.keys(w).includes('runTrait'), false);
  assert.equal(typeof w.runTrait, 'function');
  assert.ok(w.traitRegistry && Array.isArray(traitList(w)));
  const ids = traitList(w).map(t => t.id);
  for (const id of ['leftovers', 'expert-belt', 'focus-sash', 'huge-power', 'static']) assert.ok(ids.includes(id), id);
  const ctx = { owner: { ab: 'no-such-ability', item: null }, type: 'fire' };
  assert.equal(runTrait(w, 'onBeforeHit', ctx, null), ctx);
  assert.equal(w.runTrait('onBeforeHit', ctx, null), ctx);
});

test('flat flags are published on their lifecycle hooks', () => {
  const w = ready();
  const left = runTrait(w, 'onEnd', { owner: { ab: null, item: 'leftovers' } }, null);
  assert.equal(left.regen, 0.015);
  const belt = runTrait(w, 'onBasePower', { owner: { ab: null, item: 'expert-belt' }, eff: 2 }, null);
  assert.equal(belt.expert, 1.2);
  const sash = runTrait(w, 'onDamagingHit', { owner: { ab: null, item: 'focus-sash' } }, null);
  assert.equal(sash.sash, 1);
  const blaze = runTrait(w, 'onBasePower', { owner: { ab: 'blaze', item: null } }, null);
  assert.equal(blaze.pinch, 'fire');
  // Defender ability is suppressed under Mold Breaker, its item is not.
  const suppressed = runTrait(w, 'onBeforeHit', { owner: { ab: 'levitate', item: 'focus-sash' }, moldBreaker: true, kind: 'ability' }, null);
  assert.equal(suppressed.immune, undefined);
  const item = runTrait(w, 'onDamagingHit', { owner: { ab: null, item: 'focus-sash' }, moldBreaker: true, kind: 'item' }, null);
  assert.equal(item.sash, 1);
});

test('traitHooks:false leaves the pure legacy path', () => {
  const w = ready({ traitHooks: false });
  assert.equal(w.runTrait, undefined);
  assert.equal(w.traitRegistry, undefined);
  assert.equal(traitList(w).length, 0);
  const ctx = { owner: { ab: 'leftovers', item: null } };
  assert.equal(runTrait(w, 'onEnd', ctx, null), ctx);
  assert.equal(traitsOf(w, 'leftovers').length, 0);
});

test('custom traits validate, override, cap at 64 and dispatch mods', () => {
  const w = ready({
    traits: [
      { id: 'custom-eb', kind: 'item', hooks: { onBasePower: () => ({ mul: 2 }) } },
      { id: 'bad-kind', kind: 'nope', hooks: {} },
      { id: 'bad-hook', kind: 'ability', hooks: { onNope: () => ({}) } },
    ],
  });
  assert.equal(traitsOf(w, 'custom-eb').length, 1);
  assert.equal(traitsOf(w, 'bad-kind').length, 0);
  const ctx = runTrait(w, 'onBasePower', { owner: { ab: null, item: 'custom-eb' } }, null);
  assert.equal(ctx.mul, 2);

  const big = [];
  for (let i = 0; i < 70; i++) big.push({ id: `cap-${i}`, kind: 'item', hooks: { onEnd: () => ({ ok: 1 }) } });
  const added = registerTraits(w, big);
  assert.equal(added.length, 63);
  assert.equal(traitsOf(w, 'cap-62').length, 1);
  assert.equal(traitsOf(w, 'cap-63').length, 0);
});

test('snapshot stays undefined by default and input pushes one list row', () => {
  const w = ready();
  assert.equal(traitForge.snapshot(w, { id: 1 }), undefined);
  const listed = traitForge.input(w, { id: 7 }, { f: 'trait-forge', op: 'list' });
  assert.equal(listed, true);
  assert.equal(w.fx.length, 1);
  assert.equal(w.fx[0].s, `Traits: ${traitList(w).length}`);
  const w2 = ready({ traitForge: true });
  const snap = traitForge.snapshot(w2, { id: 1 });
  assert.equal(snap.n, traitList(w2).length);
  assert.ok(snap.ids.length <= 12);
  assert.ok(Buffer.byteLength(JSON.stringify(snap)) <= 2048);
});

class MathBase {
  constructor(opts = {}) {
    this.opts = opts;
    this.d = { species: { mon: { evo: ['next'] }, solo: {} } };
  }
  held(p) {
    return p.item && HELD[p.item] ? HELD[p.item] : {};
  }
  weatherTypeAt() {
    return null;
  }
}
const MathWorld = WorldCombatMath(MathBase);

test('atkMul and defMul anchors match legacy and honor custom traits', () => {
  const on = new MathWorld();
  init(on);
  const off = new MathWorld({ traitHooks: false });
  init(off);

  const attacker = { ab: 'huge-power', A: ABIL['huge-power'], item: 'choice-band', stat: {}, st: {}, status: null };
  assert.equal(on.atkMul(attacker, true), off.atkMul(attacker, true));
  assert.equal(on.atkMul(attacker, true), 3);
  assert.equal(on.atkMul({ ab: 'guts', A: ABIL.guts, item: null, status: 'burn' }, true), off.atkMul({ ab: 'guts', A: ABIL.guts, item: null, status: 'burn' }, true));

  const defender = { ab: 'fur-coat', A: ABIL['fur-coat'], item: 'eviolite', sp: 'mon', status: 'burn' };
  assert.equal(on.defMul(defender, true), off.defMul(defender, true));
  assert.equal(on.defMul(defender, true), 1.5 * 2);
  assert.equal(
    on.defMul({ ab: 'marvel-scale', A: ABIL['marvel-scale'], item: null, sp: 'solo', status: 'poison' }, true),
    off.defMul({ ab: 'marvel-scale', A: ABIL['marvel-scale'], item: null, sp: 'solo', status: 'poison' }, true),
  );

  const custom = new MathWorld({ traits: [{ id: 'atk-buff', kind: 'item', hooks: { onBasePower: () => ({ atk: 4, mul: 1.5 }) } }] });
  init(custom);
  const a2 = { ab: null, A: {}, item: 'atk-buff' };
  assert.equal(custom.atkMul(a2, true), 6);
  assert.equal(off.atkMul(a2, true), 1);
});

class HitBase {
  constructor(opts = {}) {
    this.opts = opts;
    this.fx = [];
    this.damageCalls = [];
    this.rolls = 0;
    this.players = new Map();
  }
  held(p) {
    return p.item && HELD[p.item] ? HELD[p.item] : {};
  }
  roll() {
    this.rolls++;
    return 0.99;
  }
  damage(p, v, by) {
    this.damageCalls.push({ id: p.id, v, by });
  }
  stage() {}
  abName() {
    return 'Trait';
  }
}
const HitWorld = WorldCombatHit(HitBase);

test('contact onDamagingHit anchor preserves spiky/helmet reactions and RNG draws', () => {
  const on = new HitWorld();
  init(on);
  const off = new HitWorld({ traitHooks: false });
  init(off);
  const mkFight = () => {
    const a = { id: 'a1', A: {}, mh: 160, hp: 160, x: 0, y: 0, r: 8, dead: false };
    const q = { id: 'q1', A: ABIL['rough-skin'], ab: 'rough-skin', item: 'rocky-helmet', mh: 160, hp: 160, x: 0, y: 0, r: 8, dead: false };
    return { a, q };
  };
  const fOn = mkFight();
  on.players.set('a1', fOn.a);
  on.players.set('q1', fOn.q);
  on.contact(fOn.a, fOn.q);
  const fOff = mkFight();
  off.players.set('a1', fOff.a);
  off.players.set('q1', fOff.q);
  off.contact(fOff.a, fOff.q);
  assert.deepEqual(on.fx, off.fx);
  assert.equal(fOn.a.hp, fOff.a.hp);
  assert.ok(fOn.a.hp < 160);
  assert.equal(on.rolls, off.rolls);
  assert.equal(on.rolls, 0);
});
