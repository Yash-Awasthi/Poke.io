import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SCHEMA_VERSION, TABLE_NAMES, problem, validateData, validateTable, manifestOf, formatProblem, schemaDigest } from '../shared/data-schema.js';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/game.fixture.json', import.meta.url), 'utf8'));
const clone = v => JSON.parse(JSON.stringify(v));
const find = (res, path, code) => res.problems.find(p => p.path === path && (!code || p.code === code));

test('fixture passes validation cleanly', () => {
  const before = JSON.stringify(fixture);
  const res = validateData(fixture);
  assert.equal(res.ok, true);
  assert.deepEqual(res.problems, []);
  assert.equal(res.truncated, false);
  assert.deepEqual(res.counts, { pokemon: 70, species: 33, moves: 157, types: 18, growth: 4, abilities: 43 });
  assert.equal(JSON.stringify(fixture), before);
  for (const name of TABLE_NAMES) assert.deepEqual(validateTable(name, fixture[name], fixture), []);
});

test('module exports stable constants and problem shape', () => {
  assert.equal(SCHEMA_VERSION, 1);
  assert.deepEqual([...TABLE_NAMES], ['pokemon', 'species', 'moves', 'types', 'growth', 'abilities']);
  const p = problem('DATA_BAD_RANGE', 'bad', 'moves.range', 'tackle', 'moves.tackle.p');
  assert.deepEqual(Object.keys(p).sort(), ['code', 'id', 'message', 'path', 'rule']);
  assert.equal(formatProblem(p), 'DATA_BAD_RANGE: moves.tackle.p: bad [moves.range]');
  assert.equal(formatProblem(null), 'DATA_BAD_SHAPE: : malformed problem [schema.problem]');
});

test('bad move row reports coded path and rule', () => {
  const d = clone(fixture);
  d.moves = { ...d.moves, tackle: { ...d.moves.tackle, p: -5, t: 'bogus', c: 'weird' } };
  const res = validateData(d);
  assert.equal(res.ok, false);
  const p = find(res, 'moves.tackle.p', 'DATA_BAD_RANGE');
  assert.ok(p);
  assert.equal(p.rule, 'moves.range');
  assert.equal(p.id, 'tackle');
  assert.equal(find(res, 'moves.tackle.t', 'DATA_BAD_REF').rule, 'moves.type-ref');
  assert.equal(find(res, 'moves.tackle.c', 'DATA_BAD_TYPE').rule, 'moves.class');
});

test('status move power change stays valid while bad power fails', () => {
  const d = clone(fixture);
  d.moves.growl.p = 10;
  assert.equal(validateData(d).ok, true);
  d.moves.tackle.p = 'bad';
  const res = validateData(d);
  assert.equal(res.ok, false);
  assert.equal(find(res, 'moves.tackle.p', 'DATA_BAD_TYPE').rule, 'moves.range');
});

test('bad learnset row and dangling move ref are locatable', () => {
  const d = clone(fixture);
  d.pokemon.bulbasaur.m[2][1] = 'nope';
  d.pokemon.bulbasaur.m.push([500, 'tackle']);
  const res = validateData(d);
  const ref = find(res, 'pokemon.bulbasaur.m[2][1]', 'DATA_BAD_REF');
  assert.ok(ref);
  assert.equal(ref.rule, 'pokemon.learnset');
  assert.equal(ref.id, 'bulbasaur');
  const lvl = find(res, 'pokemon.bulbasaur.m[15][0]', 'DATA_BAD_RANGE');
  assert.ok(lvl);
  assert.equal(lvl.rule, 'pokemon.learnset');
});

test('pokemon type, stats, sprite, size and ability problems', () => {
  const d = clone(fixture);
  const b = d.pokemon.bulbasaur;
  b.t[0] = 'bogus';
  b.s[1] = 'x';
  b.s.push(1);
  b.img = -1;
  b.h = 0;
  b.ab[0][0] = 'nope';
  b.ab[1][1] = -2;
  const res = validateData(d);
  assert.equal(find(res, 'pokemon.bulbasaur.t[0]', 'DATA_BAD_REF').rule, 'pokemon.type-ref');
  assert.equal(find(res, 'pokemon.bulbasaur.s[1]', 'DATA_BAD_TYPE').rule, 'pokemon.stats');
  assert.equal(find(res, 'pokemon.bulbasaur.s', 'DATA_BAD_SHAPE').rule, 'pokemon.stats');
  assert.equal(find(res, 'pokemon.bulbasaur.img', 'DATA_BAD_RANGE').rule, 'pokemon.sprite');
  assert.equal(find(res, 'pokemon.bulbasaur.h', 'DATA_BAD_RANGE').rule, 'pokemon.size');
  assert.equal(find(res, 'pokemon.bulbasaur.ab[0][0]', 'DATA_BAD_REF').rule, 'abilities.ref');
  assert.equal(find(res, 'pokemon.bulbasaur.ab[1][1]', 'DATA_BAD_ABILITY').rule, 'abilities.ref');
});

test('species evolution, growth and gmax problems', () => {
  const d = clone(fixture);
  d.species.charmander.g = 'bogus';
  d.species.charmander.evo[0].to = 'nope';
  d.species.charmander.evo[0].lvl = 150;
  d.species.charmander.base = 'nope';
  d.species.charmander.gmax = 5;
  const res = validateData(d);
  assert.equal(find(res, 'species.charmander.g', 'DATA_BAD_REF').rule, 'species.growth-ref');
  assert.equal(find(res, 'species.charmander.evo[0].to', 'DATA_BAD_REF').rule, 'species.evo-ref');
  assert.equal(find(res, 'species.charmander.evo[0].lvl', 'DATA_BAD_RANGE').rule, 'species.evo');
  assert.equal(find(res, 'species.charmander.base', 'DATA_BAD_REF').rule, 'species.base-ref');
  assert.equal(find(res, 'species.charmander.gmax', 'DATA_BAD_TYPE').rule, 'species.gmax');
});

test('types, growth and abilities tables report row problems', () => {
  const d = clone(fixture);
  d.types.fire.rock = -1;
  d.types.fire.nope = 2;
  d.types.water = [];
  d.growth.fast[2] = 'x';
  d.abilities.overgrow.n = '';
  const res = validateData(d);
  assert.equal(find(res, 'types.fire.rock', 'DATA_BAD_RANGE').rule, 'types.row');
  assert.equal(find(res, 'types.fire.nope', 'DATA_BAD_REF').rule, 'types.ref');
  assert.equal(find(res, 'types.water', 'DATA_BAD_ROW').rule, 'types.row');
  assert.equal(find(res, 'growth.fast[2]', 'DATA_BAD_GROWTH').rule, 'growth.shape');
  assert.equal(find(res, 'abilities.overgrow.n', 'DATA_BAD_TYPE').rule, 'abilities.shape');
});

test('missing and malformed root or tables never throw', () => {
  const missing = clone(fixture);
  delete missing.species;
  const r1 = validateData(missing);
  const m = find(r1, 'species', 'DATA_MISSING_TABLE');
  assert.ok(m);
  assert.equal(m.rule, 'species.shape');

  const wrong = clone(fixture);
  wrong.moves = [];
  const r2 = validateData(wrong);
  assert.equal(find(r2, 'moves', 'DATA_BAD_SHAPE').rule, 'moves.shape');

  for (const bad of [null, undefined, [], 'x', 42, { pokemon: null, moves: 3 }]) {
    assert.doesNotThrow(() => validateData(bad));
    const r = validateData(bad);
    assert.equal(r.ok, false);
    assert.ok(r.problems.length > 0);
  }
  assert.equal(validateData(null).problems[0].code, 'DATA_BAD_SHAPE');
  assert.equal(validateData('x').truncated, false);
});

test('standalone validateTable handles unknown names and skips unavailable refs', () => {
  const bad = validateTable('moves', { tackle: { ...fixture.moves.tackle, t: 'bogus' } });
  assert.deepEqual(bad, []);
  const withCtx = validateTable('moves', { tackle: { ...fixture.moves.tackle, t: 'bogus' } }, fixture);
  assert.equal(withCtx[0].code, 'DATA_BAD_REF');
  const unknown = validateTable('nope', {});
  assert.equal(unknown[0].code, 'DATA_BAD_SHAPE');
  assert.equal(unknown[0].rule, 'schema.table');
  const notObj = validateTable('moves', []);
  assert.equal(notObj[0].code, 'DATA_BAD_SHAPE');
});

test('problems are sorted by path then code and capped at 100', () => {
  const d = clone(fixture);
  d.moves = {};
  for (let i = 0; i < 130; i++) {
    const id = 'bad-' + String(i).padStart(3, '0');
    d.moves[id] = null;
  }
  const res = validateData(d);
  assert.equal(res.truncated, true);
  assert.equal(res.problems.length, 100);
  for (let i = 1; i < res.problems.length; i++) {
    const a = res.problems[i - 1],
      b = res.problems[i];
    assert.ok(a.path < b.path || (a.path === b.path && a.code <= b.code));
  }
  const d2 = clone(fixture);
  d2.moves.tackle = { ...d2.moves.tackle, p: -1, pp: -1 };
  const res2 = validateData(d2);
  assert.ok(res2.problems.length >= 2);
  assert.equal(res2.problems[0].path, 'moves.tackle.p');
  assert.equal(res2.problems[1].path, 'moves.tackle.pp');
});

test('manifest is deterministic, key-order independent and does not mutate data', () => {
  const before = JSON.stringify(fixture);
  const m1 = manifestOf(fixture);
  assert.match(m1.v, /^[0-9a-f]{12}$/);
  assert.deepEqual(m1.counts, { pokemon: 70, species: 33, moves: 157, types: 18, growth: 4, abilities: 43 });
  for (const name of TABLE_NAMES) assert.match(m1.tables[name], /^[0-9a-f]{8}$/);
  assert.equal(schemaDigest(m1), m1.v);
  assert.equal(JSON.stringify(fixture), before);

  const reverseKeys = v => {
    if (Array.isArray(v)) return v.map(reverseKeys);
    if (v && typeof v === 'object') {
      const o = {};
      for (const k of Object.keys(v).reverse()) o[k] = reverseKeys(v[k]);
      return o;
    }
    return v;
  };
  const m2 = manifestOf(reverseKeys(clone(fixture)));
  assert.deepEqual(m2, m1);
  assert.deepEqual(manifestOf(clone(fixture)), m1);

  const changed = clone(fixture);
  changed.moves.tackle.p = 41;
  const m3 = manifestOf(changed);
  assert.notEqual(m3.tables.moves, m1.tables.moves);
  assert.notEqual(m3.v, m1.v);
  assert.equal(m3.tables.pokemon, m1.tables.pokemon);
  assert.equal(schemaDigest(m3), m3.v);
});

test('manifestOf tolerates malformed input', () => {
  for (const bad of [null, undefined, [], 'x', { moves: [] }]) {
    assert.doesNotThrow(() => manifestOf(bad));
    const m = manifestOf(bad);
    assert.match(m.v, /^[0-9a-f]{12}$/);
    assert.equal(schemaDigest(m), m.v);
  }
  assert.match(schemaDigest(null), /^[0-9a-f]{12}$/);
});
