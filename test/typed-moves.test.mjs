// Type-matched movesets (BR-TYPEMOVES, BR-EARLYDEPTH, user_requirement.md items 4+12): strict own-type sets at every entry point and 4-slot early-depth sets from the expanded tutor pool.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { World, starterList } from '../shared/sim.js';
import { TYPE_TUTOR } from '../shared/typedMoves.js';

const FULL = new URL('../data/game.json', import.meta.url);
const FIXTURE = new URL('./fixtures/game.fixture.json', import.meta.url);
const HAS_FULL = fs.existsSync(FULL);
const data = JSON.parse(fs.readFileSync(HAS_FULL ? FULL : FIXTURE));
const fixture = JSON.parse(fs.readFileSync(FIXTURE));
console.log(`test data: ${HAS_FULL ? 'game.json' : 'game.fixture.json'}`);

const fresh = (d, seed = 7) => new World(d, { seed, wilds: 0 });
const isOwn = (d, form, mv) => {
  const m = d.moves[mv];
  return !!m && d.pokemon[form].t.includes(m.t);
};
const isDamaging = (d, mv) => !!d.moves[mv] && d.moves[mv].c !== 'status';
const hasOwnDamage = (d, form, moves) => moves.some(mv => isOwn(d, form, mv) && isDamaging(d, mv));
const tutorIdsAt = (types, lvl) => {
  const out = [];
  for (const t of types) {
    for (const [l, mv] of TYPE_TUTOR[t] || []) if (l === lvl && !out.includes(mv)) out.push(mv);
  }
  return out;
};

test('startMoves: every fixture form at Lv 5/20/50 returns non-empty own-type moves with valid ids', () => {
  const w = fresh(fixture);
  const forms = Object.keys(fixture.pokemon);
  let slots = 0;
  for (const form of forms) {
    for (const lvl of [5, 20, 50]) {
      const ms = w.startMoves(form, lvl);
      const where = `fixture ${form} L${lvl}: ${JSON.stringify(ms)}`;
      assert.ok(Array.isArray(ms) && ms.length >= 1 && ms.length <= 4, `${where} length`);
      assert.equal(new Set(ms).size, ms.length, `${where} duplicates`);
      for (const mv of ms) {
        assert.equal(typeof mv, 'string', `${where} id type`);
        assert.ok(fixture.moves[mv], `${where} unknown move ${mv}`);
        assert.ok(fixture.pokemon[form].t.includes(fixture.moves[mv].t), `${where} off-type ${mv} (${fixture.moves[mv].t}) for ${fixture.pokemon[form].t.join('/')}`);
        slots++;
      }
      assert.ok(
        ms.some(mv => fixture.moves[mv].c !== 'status'),
        `${where} has no damaging move`,
      );
    }
  }
  assert.ok(forms.length >= 70, `fixture forms ${forms.length}`);
  assert.ok(slots > 0, 'fixture check was not vacuous');
});

test('startMoves: full data 453 starters at Lv 5/20/50 and all 1351 forms at Lv 50 are 100% own-type', { skip: !HAS_FULL }, () => {
  const w = fresh(data);
  const starters = starterList(data);
  assert.equal(starters.length, 453, 'starterList size');
  let slots = 0,
    own = 0,
    empty = 0,
    noDmg = 0;
  for (const sp of starters) {
    const form = data.species[sp].base;
    for (const lvl of [5, 20, 50]) {
      const ms = w.startMoves(form, lvl);
      const where = `starter ${sp} (${form}) L${lvl}: ${JSON.stringify(ms)}`;
      if (!ms.length) empty++;
      if (!hasOwnDamage(data, form, ms)) noDmg++;
      assert.ok(ms.length >= 1 && ms.length <= 4, `${where} length`);
      assert.equal(new Set(ms).size, ms.length, `${where} duplicates`);
      for (const mv of ms) {
        slots++;
        assert.ok(data.moves[mv], `${where} unknown move ${mv}`);
        assert.ok(isOwn(data, form, mv), `${where} off-type ${mv} (${data.moves[mv].t}) for ${data.pokemon[form].t.join('/')}`);
        own++;
      }
    }
  }
  const forms = Object.keys(data.pokemon);
  assert.equal(forms.length, 1351, 'pokemon form count');
  let slots50 = 0,
    own50 = 0,
    empty50 = 0,
    off50 = 0,
    zeroOwn = 0,
    zeroDmg = 0;
  for (const form of forms) {
    const ms = w.startMoves(form, 50);
    const where = `${form} L50: ${JSON.stringify(ms)}`;
    if (!ms.length) {
      empty50++;
      zeroOwn++;
      continue;
    }
    assert.ok(ms.length <= 4, `${where} length`);
    assert.equal(new Set(ms).size, ms.length, `${where} duplicates`);
    if (!ms.some(mv => isOwn(data, form, mv))) zeroOwn++;
    if (!ms.some(mv => isOwn(data, form, mv) && isDamaging(data, mv))) zeroDmg++;
    for (const mv of ms) {
      slots50++;
      assert.ok(data.moves[mv], `${where} unknown move ${mv}`);
      if (isOwn(data, form, mv)) own50++;
      else {
        off50++;
        assert.fail(`${where} off-type ${mv} (${data.moves[mv].t}) for ${data.pokemon[form].t.join('/')}`);
      }
    }
  }
  console.log(
    `typed startMoves full: starters=${starters.length} slots=${slots} own=${own} off=${slots - own} empty=${empty} noDamage=${noDmg}; allForms=${forms.length} L50 slots=${slots50} own=${own50} off=${off50} empty=${empty50} zeroOwn=${zeroOwn} zeroOwnDamage=${zeroDmg}`,
  );
  assert.equal(empty, 0, 'empty starter sets');
  assert.equal(slots - own, 0, 'off-type starter slots');
  assert.equal(noDmg, 0, 'starter sets without an own-type damaging move');
  assert.equal(empty50, 0, 'empty L50 sets');
  assert.equal(off50, 0, 'off-type L50 slots');
  assert.equal(zeroOwn, 0, 'forms with no own-type move at L50');
  assert.equal(zeroDmg, 0, 'forms with no own-type damaging move at L50');
  assert.ok(slots50 > 0, 'full check was not vacuous');
});

test('BR-EARLYDEPTH: full data all 1351 forms fill exactly 4 own-type slots with a damaging move at Lv 5/20/50', { skip: !HAS_FULL }, () => {
  const w = fresh(data);
  const forms = Object.keys(data.pokemon);
  const levels = [5, 20, 50];
  const stats = Object.fromEntries(levels.map(lvl => [lvl, { under4: 0, off: 0, zeroDmg: 0, dup: 0, unknown: 0 }]));
  const under4Ex = [];
  const offEx = [];
  const zeroDmgEx = [];
  let slots = 0;
  for (const lvl of levels) {
    const st = stats[lvl];
    for (const form of forms) {
      const ms = w.startMoves(form, lvl);
      if (ms.length !== 4) {
        st.under4++;
        if (under4Ex.length < 8) under4Ex.push(`${form} L${lvl}: ${JSON.stringify(ms)}`);
      }
      if (new Set(ms).size !== ms.length) st.dup++;
      let ownDmg = false;
      for (const mv of ms) {
        slots++;
        const m = data.moves[mv];
        if (!m) {
          st.unknown++;
          st.off++;
          if (offEx.length < 8) offEx.push(`${form} L${lvl}: unknown move ${mv}`);
          continue;
        }
        if (!isOwn(data, form, mv)) {
          st.off++;
          if (offEx.length < 8) offEx.push(`${form} L${lvl}: ${mv} (${m.t}) for ${data.pokemon[form].t.join('/')}`);
        } else if (isDamaging(data, mv)) {
          ownDmg = true;
        }
      }
      if (!ownDmg) {
        st.zeroDmg++;
        if (zeroDmgEx.length < 8) zeroDmgEx.push(`${form} L${lvl}: ${JSON.stringify(ms)}`);
      }
    }
  }
  console.log(
    `BR-EARLYDEPTH startMoves full: forms=${forms.length} levels=${levels.join('/')} slots=${slots} under4=${levels.map(l => `${l}:${stats[l].under4}`).join(',')} off=${levels.map(l => `${l}:${stats[l].off}`).join(',')} zeroDmg=${levels.map(l => `${l}:${stats[l].zeroDmg}`).join(',')} dup=${levels.map(l => `${l}:${stats[l].dup}`).join(',')} unknown=${levels.map(l => `${l}:${stats[l].unknown}`).join(',')}`,
  );
  assert.equal(forms.length, 1351, 'pokemon form count');
  assert.equal(slots, forms.length * levels.length * 4, `expected 4 slots for every form at every level, got ${slots}`);
  for (const lvl of levels) {
    const st = stats[lvl];
    assert.equal(st.under4, 0, `L${lvl} forms with fewer than 4 moves: ${under4Ex.join(' | ')}`);
    assert.equal(st.off, 0, `L${lvl} off-type or unknown move slots: ${offEx.join(' | ')}`);
    assert.equal(st.zeroDmg, 0, `L${lvl} forms without an own-type damaging move: ${zeroDmgEx.join(' | ')}`);
    assert.equal(st.dup, 0, `L${lvl} forms with duplicate moves`);
    assert.equal(st.unknown, 0, `L${lvl} unknown move ids`);
  }
});

test('startMoves: unknown form returns [] and empty data guards return [] without throwing', () => {
  const w = fresh(data);
  assert.deepEqual(w.startMoves('no-such-form', 50), []);
  assert.deepEqual(w.startMoves(undefined, 50), []);
  const bare = Object.create(World.prototype);
  bare.d = { pokemon: {}, moves: {} };
  assert.deepEqual(bare.startMoves('charmander', 50), []);
  assert.deepEqual(bare.startMoves(undefined, 50), []);
  bare.d = { pokemon: { x: { t: ['fire'], m: [] } }, moves: {} };
  assert.deepEqual(bare.startMoves('x', 50), []);
  bare.d = { pokemon: { x: { t: ['fire'], m: [[1, 'missing-move']] } }, moves: {} };
  assert.deepEqual(bare.startMoves('x', 50), []);
});

test('fallback: magikarp, metapod, abra, feebas and beldum at Lv 5 field own-type damaging moves', { skip: !HAS_FULL }, () => {
  const w = fresh(data);
  for (const sp of ['magikarp', 'metapod', 'abra', 'feebas', 'beldum']) {
    const form = data.species[sp].base;
    const direct = w.startMoves(form, 5);
    assert.ok(direct.length >= 1 && direct.length <= 4, `${sp} startMoves L5: ${JSON.stringify(direct)}`);
    assert.equal(new Set(direct).size, direct.length, `${sp} duplicates`);
    for (const mv of direct) {
      assert.ok(data.moves[mv], `${sp}: unknown move ${mv}`);
      assert.ok(isOwn(data, form, mv), `${sp} L5 off-type ${mv} (${data.moves[mv].t}) for ${data.pokemon[form].t.join('/')}`);
    }
    assert.ok(hasOwnDamage(data, form, direct), `${sp} startMoves L5 ${JSON.stringify(direct)} has no own-type damaging move`);
    const p = w.addPlayer(`t-${sp}`, sp, { lvl: 5, wild: true });
    assert.ok(p.moves.length >= 1 && p.moves.length <= 4, `${sp} player L5: ${JSON.stringify(p.moves)}`);
    for (const mv of p.moves) assert.ok(isOwn(data, p.form, mv), `${sp} player L5 off-type ${mv}`);
    assert.ok(hasOwnDamage(data, p.form, p.moves), `${sp} player L5 ${JSON.stringify(p.moves)} has no own-type damaging move`);
  }
});

function levelRun(d, sp, startLvl = 5, seed = 7) {
  const w = fresh(d, seed);
  const p = w.addPlayer('t', sp, { lvl: startLvl });
  const everHeld = new Set(p.moves);
  const learnFx = [];
  const steps = [];
  const tutorAcq = [];
  const check = where => {
    const pk = d.pokemon[p.form];
    assert.ok(pk, `${where}: unknown form ${p.form}`);
    assert.ok(Array.isArray(p.moves) && p.moves.length >= 1 && p.moves.length <= 4, `${where}: moves ${JSON.stringify(p.moves)}`);
    assert.equal(new Set(p.moves).size, p.moves.length, `${where}: duplicate moves ${JSON.stringify(p.moves)}`);
    assert.equal(p.cd.length, 4, `${where}: cd length ${p.cd.length}`);
    assert.equal(p.pending, null, `${where}: pending prompt`);
    for (const mv of p.moves) {
      assert.ok(d.moves[mv], `${where}: unknown move id ${mv}`);
      assert.ok(pk.t.includes(d.moves[mv].t), `${where}: off-type ${mv} (${d.moves[mv].t}) on ${p.form} (${pk.t.join('/')})`);
    }
  };
  check(`${sp} start`);
  let guard = 0;
  while (p.lvl < 100) {
    assert.ok(guard++ < 500, `${sp}: level loop stuck at L${p.lvl}`);
    const before = p.moves.slice();
    const formBefore = p.form;
    const fx0 = w.fx.length;
    const need = w.expAt(p.sp, p.lvl + 1) - p.exp;
    w.gain(p, need > 0 ? need : 1);
    const lvl = p.lvl;
    const after = p.moves.slice();
    check(`${sp} (${p.form}) after L${lvl}`);
    const newFx = w.fx.slice(fx0).filter(f => f.k === 'learn' && f.id === p.id);
    for (const mv of after) {
      if (before.includes(mv)) continue;
      const disp = d.moves[mv].n;
      const fx = newFx.find(f => f.s.includes(`learned ${disp}`));
      assert.ok(fx, `${sp} L${lvl} (${p.form}): new move ${mv} (${disp}) missing learn fx; got ${JSON.stringify(newFx.map(f => f.s))}`);
      if (before.length === 4 && after.length === 4) {
        assert.match(fx.s, /forgot .+ and learned /, `${sp} L${lvl}: replacement fx must name the forgotten move: ${fx.s}`);
        const oldNames = before.filter(x => !after.includes(x)).map(x => d.moves[x].n);
        assert.ok(
          oldNames.some(n => fx.s.includes(`forgot ${n}`)),
          `${sp} L${lvl}: fx ${fx.s} does not name any removed move ${JSON.stringify(oldNames)}`,
        );
      }
      const pkNow = d.pokemon[p.form];
      if (tutorIdsAt(pkNow.t, lvl).includes(mv) && !pkNow.m.some(([l, m]) => l === lvl && m === mv)) tutorAcq.push({ lvl, form: p.form, mv });
    }
    for (const mv of before) everHeld.add(mv);
    for (const mv of after) everHeld.add(mv);
    for (const f of newFx) learnFx.push({ lvl, form: p.form, s: f.s });
    steps.push({ lvl, formBefore, form: p.form, sp: p.sp, before, after, newFx: newFx.map(f => f.s), cd: p.cd.slice() });
    assert.equal(p.pending, null, `${sp} L${lvl}: pending after level-up`);
    assert.equal(p.cd.length, 4, `${sp} L${lvl}: cd length ${p.cd.length}`);
  }
  return { w, p, everHeld, learnFx, steps, tutorAcq };
}

test('level-up to Lv100 for 20 starters stays strictly own-type; squirtle never learns bite and gets tutor moves instead', () => {
  const starters = starterList(data);
  const picks = [
    'charmander',
    'squirtle',
    'bulbasaur',
    'pikachu',
    'pidgey',
    'rattata',
    'pichu',
    'cleffa',
    'dratini',
    'gastly',
    'diglett',
    'rhyhorn',
    'eevee',
    'magikarp',
    'abra',
    'metapod',
    'feebas',
    'beldum',
    'lapras',
    'munchlax',
  ].filter(sp => starters.includes(sp));
  for (const sp of starters) if (picks.length < Math.min(20, starters.length) && !picks.includes(sp)) picks.push(sp);
  const target = Math.min(20, starters.length);
  assert.equal(picks.length, target, `starter picks ${picks.length} want ${target}`);
  assert.ok(picks.includes('squirtle'), 'squirtle included in the level run');
  assert.ok(target >= 12, `at least 12 starters available (${target})`);
  for (const sp of picks) {
    const { p } = levelRun(data, sp);
    assert.equal(p.lvl, 100, `${sp} reached L${p.lvl}`);
    assert.ok(p.moves.length >= 1 && p.moves.length <= 4, `${sp} L100 moves ${JSON.stringify(p.moves)}`);
    assert.ok(hasOwnDamage(data, p.form, p.moves), `${sp} L100 ${JSON.stringify(p.moves)} lacks an own-type damaging move`);
    for (const mv of p.moves) assert.ok(isOwn(data, p.form, mv), `${sp} L100 off-type ${mv}`);
  }

  const run = levelRun(data, 'squirtle');
  const lineForms = ['squirtle', 'wartortle', 'blastoise'].map(sp => data.species[sp] && data.pokemon[data.species[sp].base]).filter(Boolean);
  assert.ok(lineForms.length >= 1, 'squirtle line data');
  const offIds = new Set();
  for (const pk of lineForms) {
    for (const [l, mv] of pk.m) if (l > 5 && data.moves[mv] && !pk.t.includes(data.moves[mv].t)) offIds.add(mv);
  }
  assert.ok(offIds.has('bite'), `squirtle line off-type learnset moves include bite: ${[...offIds].join(', ')}`);
  for (const mv of offIds) {
    assert.equal(run.everHeld.has(mv), false, `squirtle line off-type move ${mv} entered the moveset`);
    const disp = data.moves[mv].n;
    assert.equal(
      run.learnFx.some(f => f.s.includes(`learned ${disp}`)),
      false,
      `squirtle line emitted a learn fx for off-type ${mv}`,
    );
    assert.equal(
      run.learnFx.some(f => f.s.includes(`forgot ${disp}`)),
      false,
      `squirtle line emitted a forget fx for off-type ${mv}`,
    );
  }
  const sq = data.pokemon.squirtle;
  const biteLvl = Math.min(...sq.m.filter(([, mv]) => mv === 'bite').map(([l]) => l));
  assert.ok(Number.isFinite(biteLvl) && biteLvl > 5 && biteLvl < 100, `squirtle bite level ${biteLvl}`);
  const biteStep = run.steps.find(s => s.lvl === biteLvl);
  assert.ok(biteStep, `squirtle step at L${biteLvl}`);
  assert.deepEqual(biteStep.after, biteStep.before, `squirtle L${biteLvl}: off-type bite level must not change the set`);
  assert.equal(biteStep.newFx.length, 0, `squirtle L${biteLvl}: off-type bite must not emit a learn fx: ${JSON.stringify(biteStep.newFx)}`);
  assert.equal(run.everHeld.has('bite'), false, 'squirtle never holds bite');
  assert.ok(run.tutorAcq.length >= 1, `squirtle: expected own-type tutor move(s) to enter on level-up, got ${JSON.stringify(run.tutorAcq)}`);
  for (const a of run.tutorAcq) assert.ok(isOwn(data, a.form, a.mv), `tutor acquisition ${a.mv} must be own-type on ${a.form}`);
  const recorded = run.learnFx.map(f => f.s).join(' | ');
  for (const a of run.tutorAcq) assert.ok(recorded.includes(`learned ${data.moves[a.mv].n}`), `tutor move ${a.mv} lacks a learn fx: ${recorded}`);
  const last = run.steps.at(-1);
  assert.equal(last.after.length, 4, `squirtle L100 moves ${JSON.stringify(last.after)}`);
  assert.ok(hasOwnDamage(data, run.p.form, last.after), `squirtle L100 ${JSON.stringify(last.after)} lacks an own-type damaging move`);
});

test('evolution: Eevee stone evolutions give all-water Vaporeon and all-electric Jolteon with learn fx and no prompt', { skip: !HAS_FULL }, () => {
  for (const [stone, sp, type] of [
    ['water-stone', 'vaporeon', 'water'],
    ['thunder-stone', 'jolteon', 'electric'],
    ['fire-stone', 'flareon', 'fire'],
  ]) {
    const w = fresh(data);
    const p = w.addPlayer('t', 'eevee', { lvl: 5 });
    const pre = p.moves.slice();
    assert.ok(pre.length >= 1 && pre.length <= 4, `eevee pre moves ${JSON.stringify(pre)}`);
    for (const mv of pre) assert.equal(data.moves[mv].t, 'normal', `eevee starts normal, got ${mv} (${data.moves[mv]?.t})`);
    w.fx = [];
    w.spawnOrb(stone, p.x, p.y);
    for (let i = 0; i < 60 && p.sp !== sp; i++) w.tick(0.01);
    assert.equal(p.sp, sp, `${stone} should evolve eevee into ${sp}, got ${p.sp}`);
    assert.deepEqual(p.types, [type], `${sp} types`);
    assert.ok(p.moves.length >= 1 && p.moves.length <= 4, `${sp} moves ${JSON.stringify(p.moves)}`);
    assert.equal(new Set(p.moves).size, p.moves.length, `${sp} duplicates`);
    for (const mv of p.moves) {
      assert.ok(data.moves[mv], `${sp}: unknown move ${mv}`);
      assert.equal(data.moves[mv].t, type, `${sp}: expected all ${type}, got ${mv} (${data.moves[mv].t})`);
    }
    assert.ok(
      p.moves.some(mv => data.moves[mv].c !== 'status'),
      `${sp} has no damaging ${type} move`,
    );
    assert.equal(p.pending, null, `${sp}: pending prompt`);
    assert.equal(w.mine(p).pending, null, `${sp}: mine().pending prompt`);
    const learnFx = w.fx.filter(f => f.k === 'learn' && f.id === p.id);
    const newMoves = p.moves.filter(mv => !pre.includes(mv));
    assert.ok(newMoves.length >= 1, `${sp}: expected replaced slots, pre=${JSON.stringify(pre)} post=${JSON.stringify(p.moves)}`);
    for (const mv of newMoves)
      assert.ok(
        learnFx.some(f => f.s.includes(`learned ${data.moves[mv].n}`)),
        `${sp}: missing learn fx for ${mv}: ${JSON.stringify(learnFx.map(f => f.s))}`,
      );
    assert.ok(
      learnFx.some(f => /forgot .+ and learned /.test(f.s)),
      `${sp}: expected a forgot-and-learned fx for replaced slots: ${JSON.stringify(learnFx.map(f => f.s))}`,
    );
  }
});

test('evolution: Charmander -> Charmeleon keeps its fire moves with no pending prompt', () => {
  const w = fresh(data);
  const p = w.addPlayer('t', 'charmander', { lvl: 5 });
  const pre = p.moves.slice();
  assert.ok(pre.length >= 1 && pre.length <= 4, `charmander pre moves ${JSON.stringify(pre)}`);
  for (const mv of pre) assert.equal(data.moves[mv].t, 'fire', `charmander starts fire, got ${mv} (${data.moves[mv]?.t})`);
  w.fx = [];
  w.gain(p, w.expAt('charmander', 16) - p.exp);
  assert.equal(p.sp, 'charmeleon', `charmander should evolve at L16, got ${p.sp}`);
  assert.equal(p.lvl, 16);
  assert.ok(p.moves.length >= 1 && p.moves.length <= 4, `charmeleon moves ${JSON.stringify(p.moves)}`);
  for (const mv of p.moves) assert.equal(data.moves[mv].t, 'fire', `charmeleon off-type ${mv}`);
  assert.ok(
    p.moves.some(mv => pre.includes(mv)),
    `charmeleon should keep its fire moves: pre=${JSON.stringify(pre)} post=${JSON.stringify(p.moves)}`,
  );
  assert.equal(p.pending, null, 'charmeleon pending prompt');
  assert.equal(w.mine(p).pending, null, 'charmeleon mine().pending prompt');
});

test('learn/replace: only a setScore improvement enters, never above 4, replaced slot cooldown resets and off-type moves never enter', () => {
  const w = fresh(data);
  const p = w.addPlayer('t', 'charmander', { lvl: 5 });
  const pk = data.pokemon.charmander;

  // 1) Weaker own-type candidates on a full top-4 set do not enter and leave cooldowns untouched.
  const top = Object.keys(data.moves)
    .filter(id => data.moves[id].t === 'fire' && data.moves[id].c !== 'status')
    .sort((a, b) => w.moveScore(pk, b) - w.moveScore(pk, a) || a.localeCompare(b))
    .slice(0, 4);
  assert.equal(top.length, 4, `need 4 damaging fire moves in data, got ${JSON.stringify(top)}`);
  p.moves = top.slice();
  p.cd = [7, 7, 7, 7];
  w.fx = [];
  w.learn(p, 4);
  assert.deepEqual(p.moves, top, 'weaker own-type candidates at L4 must not change the top-4 set');
  assert.deepEqual(p.cd, [7, 7, 7, 7], 'cooldowns unchanged when nothing entered');
  assert.equal(w.fx.filter(f => f.k === 'learn' && f.id === p.id).length, 0, 'no learn fx when nothing entered');

  // 2) A stronger own-type move replaces exactly the best slot, zeroing its cooldown and emitting fx.
  const base = ['ember', 'fire-spin', 'fire-fang', 'flamethrower'];
  for (const mv of base) assert.ok(data.moves[mv] && data.moves[mv].t === 'fire', `base move ${mv} fire`);
  p.moves = base.slice();
  p.cd = [7, 7, 7, 7];
  w.fx = [];
  const gain = 'flare-blitz';
  assert.ok(data.moves[gain] && data.moves[gain].t === 'fire', 'flare-blitz fire move exists');
  assert.ok(!base.includes(gain), 'flare-blitz not already in the set');
  const beforeScore = w.setScore(pk, p.moves);
  let bestSlot = -1;
  let bestScore = beforeScore;
  p.moves.forEach((_, i) => {
    const s = w.setScore(
      pk,
      p.moves.map((x, j) => (j === i ? gain : x)),
    );
    if (s > bestScore) {
      bestScore = s;
      bestSlot = i;
    }
  });
  assert.ok(bestSlot >= 0 && bestScore > beforeScore, 'flare-blitz must improve the set');
  const old = p.moves[bestSlot];
  w.learn(p, 54);
  assert.equal(p.moves.length, 4, 'never exceeds 4 moves');
  assert.equal(new Set(p.moves).size, 4, 'no duplicate moves');
  assert.equal(p.moves[bestSlot], gain, `flare-blitz enters slot ${bestSlot}, got ${JSON.stringify(p.moves)}`);
  assert.ok(w.setScore(pk, p.moves) > beforeScore, 'setScore improved');
  assert.equal(p.cd.length, 4, 'cd length stays 4');
  for (let i = 0; i < 4; i++) assert.equal(p.cd[i], i === bestSlot ? 0 : 7, `cd[${i}] after replacement`);
  for (const mv of p.moves) assert.ok(pk.t.includes(data.moves[mv].t), `own-type after replacement: ${mv}`);
  const fx = w.fx.filter(f => f.k === 'learn' && f.id === p.id);
  assert.ok(
    fx.some(f => /forgot /.test(f.s) && f.s.includes(data.moves[old].n) && f.s.includes(data.moves[gain].n)),
    `replacement fx should name ${data.moves[old].n} and ${data.moves[gain].n}: ${JSON.stringify(fx.map(f => f.s))}`,
  );
  assert.equal(p.pending, null, 'replacement leaves no pending prompt');

  // 3) A duplicate candidate is ignored.
  p.moves = ['ember', 'fire-spin'];
  p.cd = [3, 4, 0, 0];
  w.fx = [];
  w.learn(p, 4);
  assert.deepEqual(p.moves, ['ember', 'fire-spin'], 'duplicate ember is ignored');
  assert.deepEqual(p.cd, [3, 4, 0, 0], 'cd untouched for duplicate candidate');

  // 4) An off-type learnset move at a level with no own-type tutor entry never enters or disturbs the set.
  const offEntry = pk.m.find(([l, mv]) => l > 5 && data.moves[mv] && !pk.t.includes(data.moves[mv].t) && tutorIdsAt(pk.t, l).length === 0);
  assert.ok(offEntry, 'charmander has an off-type learnset level with no tutor move at that level');
  const [offLvl, offId] = offEntry;
  p.moves = ['ember', 'fire-spin'];
  p.cd = [7, 7, 7, 7];
  w.fx = [];
  w.learn(p, offLvl);
  assert.deepEqual(p.moves, ['ember', 'fire-spin'], `off-type ${offId} at L${offLvl} must not enter`);
  assert.deepEqual(p.cd, [7, 7, 7, 7], `off-type ${offId} at L${offLvl} must not touch cooldowns`);
  assert.equal(w.fx.filter(f => f.k === 'learn' && f.id === p.id).length, 0, `off-type ${offId} at L${offLvl} must not emit learn fx`);
});

const LOG = Array.from({ length: 200 }, (_, t) => ({
  ix: Math.sin(t / 10),
  iy: Math.cos(t / 13),
  aim: t / 20,
  use: t % 4,
  dodge: t % 7 === 0,
  throw: t % 11 === 0,
}));

const play = (d, seed) => {
  const w = new World(d, { seed });
  const me = w.addPlayer('me', 'charmander');
  const foe = w.addPlayer('foe', 'squirtle');
  w.addBots(3);
  foe.x = me.x + 120;
  for (let t = 0; t < LOG.length; t++) {
    w.setInput(me, LOG[t]);
    w.tick(1 / 30);
    w.flush();
  }
  const body = JSON.stringify([w.snapshot(), w.mine(me), w.mine(foe)]);
  return { hash: crypto.createHash('sha256').update(body).digest('hex'), me, foe };
};

test('determinism: same seed and input log give identical hash and movesets; bot tiers pick identical movesets; startMoves draws no RNG', () => {
  const a = play(data, 20261124);
  const b = play(data, 20261124);
  const c = play(data, 20261125);
  assert.equal(a.hash, b.hash, `hashes differ: ${a.hash} vs ${b.hash}`);
  assert.deepEqual(a.me.moves, b.me.moves, 'me moves identical across replays');
  assert.deepEqual(a.foe.moves, b.foe.moves, 'foe moves identical across replays');
  assert.notEqual(a.hash, c.hash, 'a different seed gives a different hash');
  for (const p of [a.me, a.foe]) {
    const pk = data.pokemon[p.form];
    for (const mv of p.moves) assert.ok(pk.t.includes(data.moves[mv].t), `after replay off-type ${mv} on ${p.form}`);
  }

  for (const sp of ['charmander', 'squirtle']) {
    const sets = ['easy', 'normal', 'hard'].map(tier => {
      const w = new World(data, { seed: 99, wilds: 0 });
      w.players.clear();
      const p = w.addPlayer('bot', sp, { bot: true, tier, lvl: 20 });
      return p.moves.slice();
    });
    assert.deepEqual(sets[0], sets[1], `${sp}: easy vs normal movesets`);
    assert.deepEqual(sets[1], sets[2], `${sp}: normal vs hard movesets`);
    assert.ok(sets[0].length >= 1 && sets[0].length <= 4, `${sp}: bot moveset ${JSON.stringify(sets[0])}`);
  }

  // startMoves must not advance the seeded RNG stream: extra calls leave later players identical.
  const w1 = fresh(data, 4242);
  const w2 = fresh(data, 4242);
  for (let i = 0; i < 50; i++) w2.startMoves('squirtle', 50);
  const p1 = w1.addPlayer('a', 'charmander', { lvl: 20 });
  const p2 = w2.addPlayer('a', 'charmander', { lvl: 20 });
  assert.deepEqual(p1.moves, p2.moves, 'startMoves must not consume RNG (moves)');
  assert.deepEqual(p1.iv, p2.iv, 'startMoves must not consume RNG (ivs)');
  assert.equal(p1.nat, p2.nat, 'startMoves must not consume RNG (nature)');
  assert.equal(p1.shiny, p2.shiny, 'startMoves must not consume RNG (shiny)');
  assert.deepEqual([p1.x, p1.y], [p2.x, p2.y], 'startMoves must not consume RNG (spawn)');
});
