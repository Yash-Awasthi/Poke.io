// BR-EARLYDEPTH (user_requirement.md item 4 follow-up): expanded TYPE_TUTOR early rows so every type has four
// damaging own-type moves by level 5 and low-level movesets fill all four slots.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World } from '../shared/sim.js';
import { TYPE_TUTOR, TYPE_NAMES, tutorAtLevel } from '../shared/typedMoves.js';

const FULL = new URL('../data/game.json', import.meta.url);
const SOURCE = fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(SOURCE));
const FULL_DATA = SOURCE === FULL;
const world = () => new World(data, { seed: 20261219, wilds: 0 });

test('expanded tutor table: 127 rows, every type has four damaging early moves at level <= 5 (power <= 80)', () => {
  let total = 0;
  for (const t of TYPE_NAMES) {
    const rows = TYPE_TUTOR[t];
    assert.ok(Array.isArray(rows), `${t}: rows exist`);
    total += rows.length;
    assert.ok(rows.length >= 7, `${t}: at least 7 rows (${rows.length})`);
    assert.deepEqual(
      rows.map(r => r[0]),
      rows
        .map(r => r[0])
        .slice()
        .sort((a, b) => a - b),
      `${t}: ascending levels`,
    );
    const ids = rows.map(r => r[1]);
    assert.equal(new Set(ids).size, ids.length, `${t}: distinct move ids`);
    const early = rows.filter(([lvl, id]) => lvl <= 5 && data.moves[id] && data.moves[id].c !== 'status');
    assert.ok(early.length >= 4, `${t}: >=4 damaging early rows (${early.length})`);
    if (FULL_DATA) {
      for (const [, id] of early) {
        const m = data.moves[id];
        assert.ok(m, `${t}: ${id} exists`);
        assert.equal(m.t, t, `${t}: ${id} type`);
        assert.ok((m.p || 0) > 0 && m.p <= 80, `${t}: ${id} early power within 80 (${m.p})`);
      }
    }
  }
  assert.equal(total, 127, 'total tutor rows = 127 (normal 8, every other type 7)');
});

test('original milestone tutor rows and levels are preserved', () => {
  const has = (t, lvl, id) => TYPE_TUTOR[t].some(([l, m]) => l === lvl && m === id);
  for (const [t, lvl, id] of [
    ['normal', 1, 'tackle'],
    ['normal', 4, 'quick-attack'],
    ['normal', 8, 'growl'],
    ['fire', 1, 'ember'],
    ['fire', 4, 'fire-spin'],
    ['fire', 24, 'flamethrower'],
    ['fire', 36, 'fire-blast'],
    ['water', 1, 'water-gun'],
    ['water', 8, 'bubble-beam'],
    ['water', 20, 'surf'],
    ['water', 32, 'hydro-pump'],
    ['electric', 20, 'thunderbolt'],
    ['grass', 32, 'energy-ball'],
    ['ice', 36, 'blizzard'],
    ['dragon', 40, 'draco-meteor'],
    ['fairy', 32, 'moonblast'],
  ])
    assert.ok(has(t, lvl, id), `${t} retains [${lvl}, ${id}]`);
  assert.deepEqual(tutorAtLevel(['water'], 20), [[20, 'surf']]);
  assert.deepEqual(
    tutorAtLevel(['water'], 8).map(r => r[1]),
    ['bubble-beam'],
  );
});

test('full data: every form fills four own-type moves at L5, L20 and L50 (zero under-4 sets)', () => {
  if (!FULL_DATA) return;
  const w = world();
  const forms = Object.keys(data.pokemon);
  for (const lvl of [5, 20, 50]) {
    let under = 0,
      bad = 0;
    for (const form of forms) {
      const ms = w.startMoves(form, lvl);
      if (ms.length !== 4) under++;
      const types = (data.pokemon[form] && data.pokemon[form].t) || [];
      if (new Set(ms).size !== ms.length) bad++;
      for (const mv of ms) {
        const m = data.moves[mv];
        if (!m || !types.includes(m.t)) bad++;
      }
    }
    assert.equal(under, 0, `L${lvl}: no form has fewer than 4 moves`);
    assert.equal(bad, 0, `L${lvl}: no off-type or duplicate moves in sets`);
  }
  const c5 = w.startMoves('charmander', 5);
  assert.equal(c5.length, 4);
  assert.ok(
    c5.every(mv => data.moves[mv].t === 'fire'),
    `charmander L5 is four fire moves: ${c5}`,
  );
});

test('fixture or partial sets stay non-empty and own-type; startMoves draws no RNG; same-seed sets match', () => {
  const w = world();
  let draws = 0;
  const r = w.rand;
  w.rand = () => {
    draws++;
    return r();
  };
  for (const form of Object.keys(data.pokemon).slice(0, 80)) {
    const ms = w.startMoves(form, 5);
    assert.ok(Array.isArray(ms) && ms.length >= 1 && ms.length <= 4, `${form}: 1..4 moves`);
    const types = (data.pokemon[form] && data.pokemon[form].t) || [];
    for (const mv of ms) assert.ok(!data.moves[mv] || types.includes(data.moves[mv].t), `${form}: ${mv} own type`);
  }
  assert.equal(draws, 0, 'startMoves draws no main RNG values');
  const w2 = world();
  for (const form of ['charmander', 'squirtle', 'bulbasaur', 'pikachu', 'eevee']) {
    if (!data.pokemon[form]) continue;
    assert.deepEqual(w2.startMoves(form, 20), world().startMoves(form, 20));
  }
});
