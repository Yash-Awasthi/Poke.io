// P2-A-1a: arena-soft seam (combat-hit/combat-math) + `arena-soft` feature wrapper.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { WorldCombatHit } from '../shared/world/combat-hit.js';
import { WorldCombatMath } from '../shared/world/combat-math.js';
import { BIOMES, calcDamage, stageMul } from '../shared/world/util.js';
import { ARENA, arenaSoftMul } from '../shared/rules-arena.js';
import { busOn } from '../shared/event-bus.js';
import arenaSoft, { init as featureInit, input as featureInput, snapshot as featureSnapshot } from '../shared/features/arena-soft.js';

const Combat = WorldCombatHit(WorldCombatMath(class {}));

// Fire vs grass/water/rock, normal vs ghost, water vs fire; anything else is neutral.
const CHART = {
  fire: { grass: 2, water: 0.5, rock: 0.25 },
  water: { fire: 2 },
  normal: { ghost: 0 },
};
const SAFE_BIOME = Object.keys(BIOMES).find(k => !['fire', 'normal', 'water'].some(t => BIOMES[k].types?.includes(t))) ?? Object.keys(BIOMES)[0];
const STAGE0 = 100 * stageMul(0);
const ROLL_MUL = 0.85 + 0.5 * 0.15;

function makeWorld(opts = {}) {
  const w = new Combat();
  w.d = { types: CHART };
  w.fx = [];
  w.players = new Map();
  w.time = 10;
  w.staleN = 0;
  w.quiet = false;
  w.teamsOn = false;
  w.opts = opts;
  w.rolls = [];
  w.roll = label => {
    w.rolls.push(label);
    return label === 'damage-roll' ? 0.5 : 1;
  };
  w.held = () => ({});
  w.moveType = (a, m) => m.t;
  w.duelOkay = () => true;
  w.atkMul = () => 1;
  w.defMul = () => 1;
  w.isSignature = () => false;
  w.fieldMul = () => 1;
  w.eventBoost = () => 1;
  w.isNight = () => false;
  w.biomeAt = () => SAFE_BIOME;
  w.skyAt = () => '__none__';
  w.climateAt = () => '__none__';
  w.tile = () => -999;
  w.grounded = () => false;
  w.fieldKind = () => 'none';
  w.weatherTypeAt = () => 'none';
  w.reactHit = () => {};
  w.sizeEvade = () => 0;
  return w;
}

function fighter(id, types, extra = {}) {
  return {
    id,
    A: {},
    ab: '',
    tr: undefined,
    types,
    bd: 0,
    lvl: 50,
    hp: 10000,
    mh: 10000,
    stat: [100, 100, 100, 100],
    st: [0, 0, 0, 0],
    chain: { id: null, n: 0, t: -99 },
    temp: null,
    kg: 20,
    x: 0,
    y: 0,
    r: 4,
    dead: false,
    wild: false,
    npc: false,
    bot: false,
    roll: 0,
    prot: 0,
    shield: 0,
    calm: 0,
    aggro: 0,
    aggroT: 0,
    wet: 0,
    flash: 0,
    ...extra,
  };
}

function moveOf(t) {
  return { t, c: 'special', p: 80, cr: 0, dr: 0, ail: 'none', sc: [], fl: 0, st: '', k: 'beam' };
}

// Runs one hit between fresh fighters and returns the damage fx row, HP and RNG labels.
function runHit(w, { type, atkTypes, defTypes }) {
  const a = fighter(1, atkTypes);
  const q = fighter(2, defTypes, { wild: true });
  w.players.set(a.id, a);
  w.fx.length = 0;
  w.rolls.length = 0;
  w.hit(a, q, moveOf(type), { zone: true, cap: 1 });
  const row = w.fx.find(f => f.k === 'dmg');
  return { a, q, row, hp: q.hp, rolls: w.rolls.slice(), fx: JSON.parse(JSON.stringify(w.fx)) };
}

function expectedDmg(effMul) {
  return calcDamage(50, 80, STAGE0, STAGE0, effMul * ROLL_MUL);
}

test('arena-soft module shape and feature snapshot contract', () => {
  assert.equal(arenaSoft.id, 'arena-soft');
  assert.equal(arenaSoft.on, true);
  assert.equal(typeof arenaSoft.init, 'function');
  assert.equal(typeof arenaSoft.input, 'function');
  assert.equal(typeof arenaSoft.snapshot, 'function');
  assert.equal(arenaSoft.tick, undefined);
  assert.equal(arenaSoft.playerTick, undefined);

  const w = makeWorld({});
  featureInit(w);
  assert.deepEqual(featureSnapshot(w, { id: 1 }), { on: 0 });
  assert.equal('arenaSoft' in w.opts, false);

  const human = fighter(1, ['normal'], { bot: false });
  featureInput(w, human, { f: 'arena-soft', op: 'on' });
  assert.equal(w.opts.arenaSoft, true);
  assert.deepEqual(featureSnapshot(w), { on: 1 });
  assert.deepEqual(Object.keys(featureSnapshot(w)), ['on']);
  assert.ok(JSON.stringify(featureSnapshot(w)).length <= 2048);

  featureInput(w, human, { f: 'arena-soft', op: 'off' });
  assert.equal('arenaSoft' in w.opts, false);
  assert.deepEqual(featureSnapshot(w), { on: 0 });
});

test('arena-soft input ignores non-human actors and unknown ops; worlds are isolated', () => {
  const w1 = makeWorld({});
  const w2 = makeWorld({});
  featureInit(w1);
  featureInit(w2);
  const living = fighter(1, ['normal']);
  for (const bad of [
    fighter(2, ['normal'], { bot: true }),
    fighter(3, ['normal'], { wild: true }),
    fighter(4, ['normal'], { npc: true }),
    fighter(5, ['normal'], { dead: true }),
    fighter(6, ['normal'], { hp: 0 }),
    null,
    undefined,
  ]) {
    featureInput(w1, bad, { f: 'arena-soft', op: 'on' });
    assert.equal(w1.opts.arenaSoft, undefined);
    assert.deepEqual(featureSnapshot(w1), { on: 0 });
  }
  featureInput(w1, living, { f: 'other', op: 'on' });
  featureInput(w1, living, { f: 'arena-soft', op: 'toggle' });
  assert.equal(w1.opts.arenaSoft, undefined);
  featureInput(w1, living, { f: 'arena-soft', op: 'on' });
  assert.equal(w1.opts.arenaSoft, true);
  assert.equal(w2.opts.arenaSoft, undefined);
  assert.deepEqual(featureSnapshot(w2), { on: 0 });
  // A world whose flag is set directly (arena trial) reports on without any input.
  w2.opts.arenaSoft = true;
  assert.deepEqual(featureSnapshot(w2), { on: 1 });
});

test('flag off: hit result, fx tuple, HP and RNG draws match the pre-feature baseline', () => {
  const w = makeWorld({});
  featureInit(w);
  const base = runHit(w, { type: 'fire', atkTypes: ['fire'], defTypes: ['grass'] });
  assert.equal(base.row.e, 2);
  assert.equal(base.row.c, 0);
  assert.equal(base.row.by, 1);
  assert.equal(base.row.v, expectedDmg(1.5 * 2));
  assert.equal(base.hp, 10000 - base.row.v);
  assert.deepEqual(base.rolls, ['accuracy', 'crit', 'damage-roll']);
  assert.deepEqual(base.fx, [{ k: 'dmg', id: 2, by: 1, x: 0, y: -4, v: expectedDmg(1.5 * 2), e: 2, c: 0, cb: 1 }]);
  const again = runHit(w, { type: 'fire', atkTypes: ['fire'], defTypes: ['grass'] });
  assert.deepEqual(again.fx, base.fx);
  assert.equal(again.hp, base.hp);
  assert.deepEqual(again.rolls, base.rolls);
});

test('flag on maps immune/resist/super/STAB through arenaSoftMul', () => {
  const w = makeWorld({ arenaSoft: true });
  featureInit(w);
  const cases = [
    { name: 'super + stab', type: 'fire', atkTypes: ['fire'], defTypes: ['grass'], eff: 2, stab: 1.5 },
    { name: 'super no stab', type: 'fire', atkTypes: ['fighting'], defTypes: ['grass'], eff: 2, stab: 1 },
    { name: 'resist + stab', type: 'fire', atkTypes: ['fire'], defTypes: ['water'], eff: 0.5, stab: 1.5 },
    { name: 'double resist', type: 'fire', atkTypes: ['fire'], defTypes: ['water', 'rock'], eff: 0.125, stab: 1.5 },
    { name: 'neutral STAB', type: 'normal', atkTypes: ['normal'], defTypes: ['grass'], eff: 1, stab: 1.5 },
    { name: 'neutral no STAB', type: 'normal', atkTypes: ['fighting'], defTypes: ['grass'], eff: 1, stab: 1 },
  ];
  for (const c of cases) {
    const softMul = arenaSoftMul(c.eff, c.stab);
    const off = runHit(makeWorld({}), { type: c.type, atkTypes: c.atkTypes, defTypes: c.defTypes });
    const on = runHit(w, { type: c.type, atkTypes: c.atkTypes, defTypes: c.defTypes });
    assert.equal(on.row.e, c.eff, c.name);
    assert.equal(on.row.v, expectedDmg(softMul), c.name);
    if (c.eff !== 1 || c.stab > 1) assert.notEqual(on.row.v, off.row.v, c.name);
    if (c.eff === 1 && c.stab === 1) assert.equal(on.row.v, off.row.v, c.name);
  }
  // concrete table values
  assert.equal(arenaSoftMul(2, 1.5), ARENA.soft.super);
  assert.equal(arenaSoftMul(0.5, 1.5), ARENA.soft.resist2);
  assert.equal(arenaSoftMul(0, 1.5), ARENA.soft.immune);
  assert.equal(arenaSoftMul(1, 1.5), ARENA.soft.stab);

  // immune stays 0 damage, but the trace reports the softened row
  let seen = null;
  busOn(w, 'dmg', p => {
    seen = p;
  });
  const imm = runHit(w, { type: 'normal', atkTypes: ['normal'], defTypes: ['ghost'] });
  assert.equal(imm.row.v, 0);
  assert.equal(imm.row.e, 0);
  assert.deepEqual(seen.tr.at(-1), ['soft', ARENA.soft.immune]);
});

test('dmg bus payload carries ordered finite trace rows, capped at 12, single fx push', () => {
  const w = makeWorld({});
  featureInit(w);
  let seen = null;
  let emits = 0;
  const off = busOn(w, 'dmg', p => {
    emits++;
    seen = p;
  });
  const r = runHit(w, { type: 'fire', atkTypes: ['fire'], defTypes: ['grass'] });
  assert.equal(emits, 1);
  assert.equal(r.fx.filter(f => f.k === 'dmg').length, 1);
  assert.deepEqual(
    seen.tr.map(row => row[0]),
    ['stab', 'eff', 'roll', 'pow', 'take', 'combo'],
  );
  assert.deepEqual(seen.tr, [
    ['stab', 1.5],
    ['eff', 2],
    ['roll', 0.925],
    ['pow', 1],
    ['take', 1],
    ['combo', 1],
  ]);
  assert.ok(seen.tr.every(row => row.length === 2 && typeof row[0] === 'string' && Number.isFinite(row[1])));
  seen = null;
  featureInput(w, fighter(1, ['normal']), { f: 'arena-soft', op: 'on' });
  runHit(w, { type: 'fire', atkTypes: ['fire'], defTypes: ['grass'] });
  assert.deepEqual(
    seen.tr.map(row => row[0]),
    ['stab', 'eff', 'roll', 'pow', 'take', 'combo', 'soft'],
  );
  assert.deepEqual(seen.tr.at(-1), ['soft', ARENA.soft.super]);
  assert.equal(emits, 2);
  assert.equal(seen.tr.length <= 12, true);
  off();

  // powMul/takeMul never append past 12 rows and accept a null trace unchanged.
  const a = fighter(1, ['fire']);
  const q = fighter(2, ['grass'], { wild: true });
  const full = Array.from({ length: 12 }, (_, i) => [`x${i}`, 1]);
  const kPow = w.powMul(a, moveOf('fire'), 'fire', { q }, 2, full);
  const kTake = w.takeMul(q, a, 'fire', 2, {}, full);
  assert.equal(full.length, 12);
  assert.deepEqual(full.at(-1), ['x11', 1]);
  assert.equal(w.powMul(a, moveOf('fire'), 'fire', { q }, 2), kPow);
  assert.equal(w.takeMul(q, a, 'fire', 2, {}), kTake);
  const live = [];
  w.powMul(a, moveOf('fire'), 'fire', { q }, 2, live);
  w.takeMul(q, a, 'fire', 2, {}, live);
  assert.deepEqual(
    live.map(row => row[0]),
    ['pow', 'take'],
  );
});

test('toggling off restores exact pre-feature damage for the same seed and trace stays local', () => {
  const w = makeWorld({});
  featureInit(w);
  const scenario = { type: 'fire', atkTypes: ['fire'], defTypes: ['grass'] };
  const before = runHit(w, scenario);
  featureInput(w, fighter(1, ['fire']), { f: 'arena-soft', op: 'on' });
  const boosted = runHit(w, scenario);
  assert.notEqual(boosted.row.v, before.row.v);
  assert.equal(boosted.row.v, expectedDmg(ARENA.soft.super));
  featureInput(w, fighter(1, ['fire']), { f: 'arena-soft', op: 'off' });
  const after = runHit(w, scenario);
  assert.deepEqual(after.fx, before.fx);
  assert.equal(after.hp, before.hp);
  assert.deepEqual(after.rolls, before.rolls);
  assert.equal(w.opts.arenaSoft, undefined);
});

test('arena-soft feature source stays pure: no RNG, timers, DOM or rules.js import', () => {
  const src = fs.readFileSync(new URL('../shared/features/arena-soft.js', import.meta.url), 'utf8');
  for (const banned of ['Math.random', 'Date', 'document', 'window', 'rules.js', 'setTimeout', 'requestAnimationFrame']) {
    assert.equal(src.includes(banned), false, banned);
  }
  const hitSrc = fs.readFileSync(new URL('../shared/world/combat-hit.js', import.meta.url), 'utf8');
  assert.ok(hitSrc.includes("from '../rules-arena.js'"));
  assert.ok(hitSrc.includes('arenaSoftMul'));
  assert.equal((hitSrc.match(/busEmit\(this, 'dmg'/g) || []).length, 1);
});
