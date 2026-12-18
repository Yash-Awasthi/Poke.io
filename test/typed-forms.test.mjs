// BR-TYPEMOVES (user_requirement.md items 4 + 12): movesets must match the PokÃ©mon's current type.
// Covers evolution type changes, temporary forms (Mega / Dynamax / Gmax) snapshot + restore, and learn/level invariants.
// Fixture-safe: the fetched data set is preferred, the committed fixture is the fallback; eevee-line tests skip when absent.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { World } from '../shared/sim.js';
import { TYPE_TUTOR } from '../shared/typedMoves.js';

const FULL = new URL('../data/game.json', import.meta.url);
const SOURCE = fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(SOURCE));
const world = (seed = 1234) => new World(data, { seed, wilds: 0 });

const ownType = (p, mv) => !!data.moves[mv] && p.types.includes(data.moves[mv].t);
const learnFx = (w, p) => w.fx.filter(f => f.k === 'learn' && f.id === p.id);

const assertSet = (w, p, label) => {
  assert.ok(Array.isArray(p.moves) && p.moves.length >= 1 && p.moves.length <= 4, `${label}: 1..4 moves, got ${JSON.stringify(p.moves)}`);
  assert.equal(new Set(p.moves).size, p.moves.length, `${label}: duplicate moves ${JSON.stringify(p.moves)}`);
  assert.deepEqual(p.types, data.pokemon[p.form].t, `${label}: p.types must match form ${p.form}`);
  for (const mv of p.moves) {
    assert.ok(data.moves[mv], `${label}: unknown move ${mv}`);
    assert.ok(ownType(p, mv), `${label}: off-type move ${mv} (${data.moves[mv].t}) not in [${p.types}]`);
  }
  assert.ok(Array.isArray(p.cd) && p.cd.length === 4, `${label}: cd must have length 4, got ${p.cd?.length}`);
  assert.ok(
    p.cd.every(c => Number.isFinite(c)),
    `${label}: cd must be finite, got ${JSON.stringify(p.cd)}`,
  );
};

// Eevee line and the mixed-set moves exist only in the fetched data set, not in the 33-species fixture.
const eeveeEvo = item => data.species?.eevee?.evo?.find(e => e.item === item)?.to;
const EE_STONES = ['water-stone', 'thunder-stone', 'fire-stone'].map(item => [item, eeveeEvo(item)]);
const HAS_EEVEE = !!data.pokemon?.eevee && EE_STONES.every(([, to]) => to && data.pokemon[to] && data.species[to]);
const HAS_EEVEE_MIX = HAS_EEVEE && ['tackle', 'water-gun', 'swift', 'surf', 'disarming-voice', 'bite', 'charm'].every(m => !!data.moves[m]);
const HAS_SURF = !!data.moves?.surf;

test('stone evolutions retype every slot: Eevee -> Vaporeon / Jolteon / Flareon are all own-type', { skip: !HAS_EEVEE && 'eevee line absent from fixture data' }, () => {
  const expected = { 'water-stone': 'water', 'thunder-stone': 'electric', 'fire-stone': 'fire' };
  for (const [stone, species] of EE_STONES) {
    const type = expected[stone];
    const w = world(),
      p = w.addPlayer('e', 'eevee'),
      pre = p.moves.slice();
    assert.ok(pre.length >= 1, `${stone}: eevee starts with a move`);
    w.fx.length = 0;
    w.spawnOrb(stone, p.x, p.y);
    w.tick(0.01);
    assert.equal(p.sp, species, `${stone}: species`);
    assert.equal(p.form, p.sp);
    assert.deepEqual(p.types, [type], `${stone}: pure ${type} type`);
    assertSet(w, p, `${stone} evolution`);
    for (const mv of p.moves) assert.equal(data.moves[mv].t, type, `${stone}: ${mv} must be ${type}`);
    const replaced = p.moves.filter(mv => !pre.includes(mv));
    assert.ok(replaced.length >= 1, `${stone}: at least one off-type slot replaced (pre ${JSON.stringify(pre)}, post ${JSON.stringify(p.moves)})`);
    assert.equal(learnFx(w, p).length, replaced.length, `${stone}: one learn fx per replaced slot`);
    assert.ok(
      w.fx.some(f => f.k === 'evo' && f.id === p.id && f.sp === p.sp),
      `${stone}: evo fx emitted`,
    );
  }
});

test('Eevee -> Vaporeon keeps legal slots in order with their cooldowns and emits learn fx for replaced slots', { skip: !HAS_EEVEE_MIX && 'eevee line absent from fixture data' }, () => {
  const w = world(),
    p = w.addPlayer('e', 'eevee', { lvl: 34 }),
    pre = ['tackle', 'water-gun', 'swift', 'surf'],
    preCd = [1, 2, 3, 4];
  assert.equal(p.sp, 'eevee', 'a Lv 34 eevee added directly stays eevee until a stone is used');
  p.moves = pre.slice();
  p.cd = preCd.slice();
  w.fx.length = 0;
  w.spawnOrb('water-stone', p.x, p.y);
  w.tick(0.01);
  assert.equal(p.sp, 'vaporeon');
  assert.deepEqual(p.types, ['water']);
  assertSet(w, p, 'eevee mixed -> vaporeon');
  assert.deepEqual(p.moves.slice(0, 2), ['water-gun', 'surf'], `kept water moves stay first and in their original order: ${p.moves}`);
  // The pick-up tick decrements cooldowns by dt before the stone evolves: kept slots carry preCd - 0.01, new slots are 0.
  assert.ok(Math.abs(p.cd[0] - (2 - 0.01)) < 1e-6 && Math.abs(p.cd[1] - (4 - 0.01)) < 1e-6, `kept slots keep their cooldowns (minus the tick dt): ${p.cd}`);
  assert.equal(p.cd[2], 0, `newly filled slot cooldown is zero: ${p.cd}`);
  assert.equal(p.cd[3], 0, `newly filled slot cooldown is zero: ${p.cd}`);
  const replaced = p.moves.filter(mv => !pre.includes(mv));
  assert.ok(replaced.length >= 1 && replaced.every(mv => data.moves[mv].t === 'water'), `replaced slots are water: ${replaced}`);
  assert.equal(learnFx(w, p).length, replaced.length, 'one learn fx per replacement');
});

test('Charmander -> Charmeleon keeps fire moves; Bulbasaur stays grass/poison through evolution', () => {
  const w = world();
  const charm = w.addPlayer('c', 'charmander', { lvl: 15 });
  assertSet(w, charm, 'charmander L15');
  const pre = charm.moves.slice();
  assert.ok(pre.length >= 1 && pre.every(mv => data.moves[mv].t === 'fire'), `charmander L15 set is fire: ${pre}`);
  w.fx.length = 0;
  w.gain(charm, w.expAt('charmander', 16) - charm.exp);
  assert.equal(charm.sp, 'charmeleon');
  assert.deepEqual(charm.types, ['fire']);
  assertSet(w, charm, 'charmeleon L16');
  assert.deepEqual(
    charm.moves.filter(mv => pre.includes(mv)),
    pre,
    `every fire move kept in order: ${pre} -> ${charm.moves}`,
  );
  assert.ok(
    charm.moves.every(mv => data.moves[mv].t === 'fire'),
    `no off-type moves after evolving: ${charm.moves}`,
  );
  assert.ok(w.fx.some(f => f.k === 'evo' && f.id === charm.id && f.sp === 'charmeleon'));

  const bulb = w.addPlayer('b', 'bulbasaur', { lvl: 15 });
  assertSet(w, bulb, 'bulbasaur L15');
  assert.deepEqual(new Set(bulb.types), new Set(['grass', 'poison']));
  assert.ok(
    bulb.moves.every(mv => ['grass', 'poison'].includes(data.moves[mv].t)),
    `bulbasaur moves are grass/poison: ${bulb.moves}`,
  );
  w.gain(bulb, w.expAt('bulbasaur', 16) - bulb.exp);
  assert.equal(bulb.sp, 'ivysaur');
  assert.deepEqual(new Set(bulb.types), new Set(['grass', 'poison']));
  assertSet(w, bulb, 'ivysaur L16');
  w.gain(bulb, w.expAt('ivysaur', 32) - bulb.exp);
  assertSet(w, bulb, 'ivysaur L32');
  assert.ok(bulb.moves.every(mv => data.moves[mv].t === 'grass' || data.moves[mv].t === 'poison'));
});

// ---- Temporary forms: Mega / Dynamax / Gmax ----
const MEGA_FORMS = (data.species?.charizard?.mega || []).filter(f => data.pokemon[f]);
const GMAX_FORM = data.species?.charizard?.gmax;
const HAS_MEGA = !!data.pokemon.charizard && MEGA_FORMS.length > 0 && Object.keys(data.moves).some(m => data.moves[m].t === 'fire') && Object.keys(data.moves).some(m => data.moves[m].t === 'flying');

const megaSeed = wanted => {
  for (let seed = 1; seed < 400; seed++) {
    const w = new World(data, { seed, wilds: 0 });
    const p = w.addPlayer('t', 'charmander');
    w.evolve(p, 'charizard');
    w.pickup(p, { k: 'mega', id: -1 });
    if (p.form === wanted) return seed;
  }
  return null;
};

test('Mega forms keep own-type moves, snapshot moves/cd and restore the exact pre-mega set on timeout', { skip: !HAS_MEGA && 'charizard mega data absent' }, () => {
  const fire = data.pokemon.charizard.t.concat(MEGA_FORMS.map(f => data.pokemon[f].t)).find(t => t === 'fire');
  // Own-type damaging moves valid on base charizard (fire + flying), drawn from the loaded data.
  const dmg = t =>
    Object.keys(data.moves)
      .filter(m => data.moves[m].t === t && data.moves[m].c !== 'status')
      .slice(0, 2);
  const pre = [...dmg('fire'), ...dmg('flying')];
  assert.ok(fire && pre.length === 4 && pre.every(m => data.moves[m]?.t === 'fire' || data.moves[m]?.t === 'flying'), `need 2 fire + 2 flying moves in the data, got ${pre}`);
  const preCd = [1.5, 2.5, 3.5, 4.5];

  for (const wanted of MEGA_FORMS) {
    const seed = megaSeed(wanted);
    assert.ok(seed, `found a seed whose mega pick is ${wanted}`);
    const w = new World(data, { seed, wilds: 0 });
    const p = w.addPlayer('t', 'charmander');
    w.evolve(p, 'charizard');
    p.moves = pre.slice();
    p.cd = preCd.slice();
    w.recalc(p);
    const preMh = p.mh;
    w.fx.length = 0;

    w.pickup(p, { k: 'mega', id: -1 });
    assert.equal(p.temp?.k, 'mega', `${wanted}: temp kind`);
    assert.ok(p.temp.t > 0, `${wanted}: timer set`);
    assert.equal(p.form, wanted, `${wanted}: form picked`);
    assert.deepEqual(p.types, data.pokemon[wanted].t, `${wanted}: types follow the mega form`);
    assert.deepEqual(p.temp.moves, pre, `${wanted}: temp.moves snapshot`);
    assert.deepEqual(p.temp.cd, preCd, `${wanted}: temp.cd snapshot`);
    assertSet(w, p, `${wanted} active`);
    assert.ok(
      w.fx.some(f => f.k === 'form' && f.id === p.id),
      `${wanted}: form fx emitted`,
    );

    const legalBefore = pre.filter(mv => data.pokemon[wanted].t.includes(data.moves[mv].t));
    assert.deepEqual(
      p.moves.filter(mv => legalBefore.includes(mv)),
      legalBefore,
      `${wanted}: own-type slots kept in order`,
    );
    const replaced = p.moves.filter(mv => !pre.includes(mv));
    if (wanted === 'charizard-mega-x') {
      assert.ok(replaced.length >= 1, `mega-x retypes flying slots: ${p.moves}`);
      assert.ok(
        p.moves.every(mv => data.moves[mv].t !== 'flying'),
        `mega-x has no flying move: ${p.moves}`,
      );
    } else {
      assert.deepEqual(p.moves, pre, `${wanted}: fire/flying slots need no replacement: ${p.moves}`);
    }
    assert.equal(learnFx(w, p).length, replaced.length, `${wanted}: one learn fx per replaced slot`);

    p.temp.t = 0.001;
    w.tick(0.01);
    assert.equal(p.temp, null, `${wanted}: temp cleared`);
    assert.equal(p.form, 'charizard', `${wanted}: base form restored`);
    assert.deepEqual(p.types, ['fire', 'flying'], `${wanted}: base types restored`);
    assert.deepEqual(p.moves, pre, `${wanted}: pre-mega moves restored exactly`);
    assert.deepEqual(p.cd, preCd, `${wanted}: pre-mega cooldowns restored exactly`);
    assert.equal(p.mh, preMh, `${wanted}: max HP restored`);
    assertSet(w, p, `${wanted} reverted`);
  }
});

test(
  'dmax -> charizard-gmax is own-type, snapshots moves/cd and reverts cleanly',
  { skip: (!GMAX_FORM || !data.pokemon[GMAX_FORM] || !data.pokemon.charizard) && 'charizard gmax data absent' },
  () => {
    const w = world();
    const p = w.addPlayer('t', 'charmander');
    w.evolve(p, 'charizard');
    assertSet(w, p, 'charizard pre-gmax');
    const pre = p.moves.slice();
    const preCd = [1.25, 2.25, 3.25, 4.25];
    p.cd = preCd.slice();
    w.recalc(p);
    const preMh = p.mh;
    w.fx.length = 0;

    w.pickup(p, { k: 'dmax', id: -1 });
    assert.equal(p.temp?.k, 'gmax');
    assert.ok(p.temp.t > 0);
    assert.equal(p.form, GMAX_FORM);
    assert.deepEqual(p.types, data.pokemon[GMAX_FORM].t);
    assert.deepEqual(p.temp.moves, pre);
    assert.deepEqual(p.temp.cd, preCd);
    assertSet(w, p, 'charizard-gmax');
    assert.deepEqual(p.moves, pre, `gmax keeps isomorphic fire/flying slots: ${pre} -> ${p.moves}`);
    assert.ok(
      p.moves.every(mv => data.pokemon[GMAX_FORM].t.includes(data.moves[mv].t)),
      'gmax moves are own-type',
    );
    assert.equal(p.mh, preMh * 2, 'gmax doubles max HP');
    assert.ok(w.fx.some(f => f.k === 'form' && f.id === p.id));

    p.temp.t = 0.001;
    w.tick(0.01);
    assert.equal(p.temp, null);
    assert.equal(p.form, 'charizard');
    assert.deepEqual(p.moves, pre);
    assert.deepEqual(p.cd, preCd);
    assert.equal(p.mh, preMh);
    assertSet(w, p, 'charizard post-gmax');
  },
);

// ---- Learn / level invariants ----
const SAMPLE = [
  'charmander',
  'charmeleon',
  'charizard',
  'squirtle',
  'wartortle',
  'blastoise',
  'bulbasaur',
  'ivysaur',
  'venusaur',
  'pikachu',
  'raichu',
  'pidgey',
  'pidgeotto',
  'pidgeot',
  'rattata',
  'raticate',
  'gastly',
  'haunter',
  'gengar',
  'dratini',
  'dragonair',
  'dragonite',
  'rhyhorn',
  'rhydon',
  'rhyperior',
  'cleffa',
  'clefairy',
  'clefable',
  'munchlax',
  'snorlax',
  'diglett',
  'dugtrio',
  'pichu',
].filter(sp => {
  // Base species only: `addPlayer` silently replaces non-starters (species with `from`, legends) with a random starter.
  const s = data.species[sp];
  return !!s && !!data.pokemon[sp] && !!data.pokemon[s.base] && !s.from && !s.leg;
});

test('Lv 5 / 20 / 50 / 100 sets are own-type, 1..4, unique, cd[4] for every sample species', () => {
  assert.ok(SAMPLE.length >= 10, `sample starter species present in loaded data (${SAMPLE.length})`);
  for (const sp of SAMPLE) {
    for (const lvl of [5, 20, 50, 100]) {
      const w = world(),
        p = w.addPlayer('t', sp, { lvl });
      assert.equal(p.sp, sp, `${sp}: allowed as a human starter`);
      assert.equal(p.lvl, lvl, `${sp}: level ${lvl}`);
      assertSet(w, p, `${sp} L${lvl}`);
    }
  }
});

test('startMoves(form, 100) is own-type for every form in the data', () => {
  const w = world();
  const bad = [];
  for (const form of Object.keys(data.pokemon)) {
    const ms = w.startMoves(form, 100);
    const types = data.pokemon[form].t;
    if (!Array.isArray(ms) || ms.length < 1 || ms.length > 4 || new Set(ms).size !== ms.length) bad.push(`${form}: malformed ${JSON.stringify(ms)}`);
    else
      for (const mv of ms) {
        const m = data.moves[mv];
        if (!m || !types.includes(m.t)) bad.push(`${form}: ${mv}(${m?.t}) not in [${types}]`);
      }
  }
  assert.deepEqual(bad, [], `off-type or malformed L100 sets: ${bad.slice(0, 20).join('; ')}`);
});

test('tutor moves enter at their levels: Squirtle gets Surf at Lv 20 and Hydro Pump at Lv 32', { skip: !HAS_SURF && 'surf absent from fixture data' }, () => {
  const base = new Set(data.pokemon.squirtle.m.map(([, mv]) => mv));
  const tutorOnly = TYPE_TUTOR.water.map(([, mv]) => mv).filter(mv => !base.has(mv) && data.moves[mv]);
  assert.ok(tutorOnly.includes('surf') && tutorOnly.includes('hydro-pump'), `water tutor supplies Surf and Hydro Pump (${tutorOnly})`);

  const w = world();
  const p20 = w.addPlayer('t', 'squirtle', { lvl: 20 });
  assertSet(w, p20, 'squirtle L20');
  assert.ok(p20.moves.includes('surf'), `L20 squirtle has tutor move Surf: ${p20.moves}`);

  const p32 = w.addPlayer('t', 'squirtle', { lvl: 32 });
  assertSet(w, p32, 'squirtle L32');
  assert.ok(
    p32.moves.some(mv => tutorOnly.includes(mv)),
    `L32 squirtle uses a tutor-only water move: ${p32.moves}`,
  );
  assert.ok(p32.moves.includes('surf') && p32.moves.includes('hydro-pump'), `L32 squirtle has Surf + Hydro Pump: ${p32.moves}`);
});

test('learn() at a tutor level replaces exactly one slot and zeroes only that cooldown', { skip: !HAS_SURF && 'surf absent from fixture data' }, () => {
  const w = world();
  const p = w.addPlayer('t', 'squirtle', { lvl: 20 });
  const pre = ['water-gun', 'bubble-beam', 'aqua-ring', 'aqua-jet'];
  p.moves = pre.slice();
  p.cd = [5, 5, 5, 5];
  w.fx.length = 0;
  w.learn(p, 20);
  const changed = p.moves.map((mv, i) => (mv !== pre[i] ? i : -1)).filter(i => i >= 0);
  assert.equal(changed.length, 1, `exactly one slot replaced: ${JSON.stringify(pre)} -> ${JSON.stringify(p.moves)}`);
  assert.equal(p.moves[changed[0]], 'surf');
  assert.equal(p.cd[changed[0]], 0, `replaced slot cooldown zeroed: ${p.cd}`);
  for (let i = 0; i < 4; i++) if (i !== changed[0]) assert.equal(p.cd[i], 5, `untouched slot ${i} cooldown kept`);
  assert.equal(learnFx(w, p).length, 1, 'one learn fx for the replacement');
  assertSet(w, p, 'squirtle after tutor learn');
});

test(
  'off-type learnset moves never enter via learn(): Squirtle ignores Bite / Icy Wind / Iron Defense, Eevee ignores Fairy / Dark moves',
  { skip: !HAS_EEVEE && 'eevee absent from fixture data' },
  () => {
    const w = world();
    const s = w.addPlayer('t', 'squirtle');
    s.moves = [];
    s.cd = [0, 0, 0, 0];
    for (const lvl of [12, 40]) w.learn(s, lvl); // bite (dark), iron-defense (steel)
    assert.deepEqual(s.moves, [], 'no off-type learnset move entered');
    w.learn(s, 15); // bubble-beam (water)
    w.learn(s, 20); // icy-wind (ice, off-type) + tutor surf (water)
    assert.deepEqual(
      s.moves.filter(mv => ['bite', 'icy-wind', 'iron-defense', 'tackle', 'tail-whip'].includes(mv)),
      [],
      `off-type ids absent: ${s.moves}`,
    );
    assert.ok(s.moves.includes('bubble-beam') && s.moves.includes('surf'), `own-type moves entered: ${s.moves}`);

    const e = w.addPlayer('e', 'eevee');
    assert.deepEqual(e.types, ['normal']);
    e.moves = [];
    e.cd = [0, 0, 0, 0];
    for (const lvl of [15, 25, 45]) w.learn(e, lvl); // disarming-voice (fairy), bite (dark), charm (fairy)
    assert.deepEqual(e.moves, [], 'normal-type eevee refuses off-type learnset moves');
  },
);

test('Squirtle level-up 5 -> 100: every level is own-type, <=4, unique, no off-type learnset move; replaced cooldown zeroed', () => {
  const w = world();
  const p = w.addPlayer('t', 'squirtle');
  const offType = ['tackle', 'tail-whip', 'bite', 'icy-wind', 'iron-defense'];
  assertSet(w, p, 'squirtle L5');
  for (let target = 6; target <= 100; target++) {
    const before = p.moves.slice();
    // At Lv 32 (Hydro Pump tutor level) arm every cooldown so a replacement is observable.
    if (target === 32) p.cd = [5, 5, 5, 5];
    while (p.lvl < target) w.gain(p, w.expAt(p.sp, p.lvl + 1) - p.exp);
    assertSet(w, p, `squirtle L${p.lvl} (${p.sp})`);
    for (const mv of offType) assert.ok(!p.moves.includes(mv), `L${p.lvl}: off-type ${mv} entered: ${p.moves}`);
    if (target === 20 && HAS_SURF) assert.ok(p.moves.includes('surf'), `L20 learns tutor Surf: ${p.moves}`);
    if (target === 32 && data.moves['hydro-pump']) {
      assert.ok(p.moves.includes('hydro-pump'), `L32 learns tutor Hydro Pump: ${p.moves}`);
      const changed = p.moves.map((mv, i) => (i < before.length && mv !== before[i] ? i : -1)).filter(i => i >= 0);
      assert.ok(changed.length >= 1 && changed.length <= 2, `L32 replaces at least one slot: ${before} -> ${p.moves}`);
      for (const i of changed) assert.equal(p.cd[i], 0, `L32 replaced slot ${i} cooldown zeroed: ${p.cd}`);
      for (let i = 0; i < 4; i++) if (!changed.includes(i)) assert.equal(p.cd[i], 5, `L32 untouched slot ${i} keeps cooldown`);
    }
  }
  assert.equal(p.lvl, 100);
  assert.ok(p.moves.length >= 1 && p.moves.every(mv => data.moves[mv].t === 'water'), `Squirtle L100 set is water: ${p.moves}`);
});

test('Eevee level-up 5 -> 100 stays own-type through its Lv 30 evolution', { skip: !HAS_EEVEE && 'eevee absent from fixture data' }, () => {
  const w = world();
  const p = w.addPlayer('t', 'eevee');
  assert.deepEqual(p.types, ['normal']);
  const offNormal = ['bite', 'disarming-voice', 'charm'].filter(mv => data.moves[mv] && data.moves[mv].t !== 'normal');
  for (let target = 6; target <= 100; target++) {
    while (p.lvl < target) w.gain(p, w.expAt(p.sp, p.lvl + 1) - p.exp);
    assertSet(w, p, `eevee/evo L${p.lvl} (${p.sp})`);
    if (p.types.includes('normal')) for (const mv of offNormal) assert.ok(!p.moves.includes(mv), `L${p.lvl}: off-type normal member ${mv}: ${p.moves}`);
  }
  assert.notEqual(p.sp, 'eevee', 'eevee evolves at Lv 30 as usual');
  assert.ok(
    p.moves.every(mv => ownType(p, mv)),
    `L100 evolved moves own-type: ${p.moves} for [${p.types}]`,
  );
});

test('two same-seed worlds with the same actions produce identical movesets and snapshot hash', { skip: !HAS_MEGA && 'charizard mega data absent' }, () => {
  const run = () => {
    const w = new World(data, { seed: 777, wilds: 0 });
    const a = w.addPlayer('a', 'squirtle');
    for (let t = 6; t <= 60; t++) while (a.lvl < t) w.gain(a, w.expAt(a.sp, a.lvl + 1) - a.exp);
    const b = w.addPlayer('b', 'charmander');
    w.evolve(b, 'charizard');
    w.pickup(b, { k: 'mega', id: -1 });
    for (let i = 0; i < 30; i++) w.tick(1 / 30);
    const body = JSON.stringify([w.snapshot(), w.mine(a), w.mine(b)]);
    return { a: a.moves.slice(), b: b.moves.slice(), bForm: b.form, hash: crypto.createHash('sha256').update(body).digest('hex') };
  };
  const x = run(),
    y = run();
  assert.deepEqual(x.a, y.a);
  assert.deepEqual(x.b, y.b);
  assert.equal(x.bForm, y.bForm);
  assert.ok(MEGA_FORMS.includes(x.bForm), `mega form active: ${x.bForm}`);
  assert.equal(x.hash, y.hash);
});
