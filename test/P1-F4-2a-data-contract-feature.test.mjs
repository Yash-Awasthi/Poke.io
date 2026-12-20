import test from 'node:test';
import assert from 'node:assert/strict';
import feature, { contractOf, contractFragment, issueList, init, input, snapshot, ID } from '../shared/features/data-contract.js';
import { manifestOf, validateData } from '../shared/data-schema.js';
import { featureInit, featureSnapshot } from '../shared/features/registry.js';
import { auditData } from '../shared/features/learnset-audit.js';

const TYPES = ['normal', 'fire', 'water', 'electric', 'grass', 'ice', 'fighting', 'poison', 'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy'];
const COUNT_KEYS = ['pokemon', 'species', 'moves', 'types', 'growth', 'abilities'];
const bytes = s => Buffer.byteLength(JSON.stringify(s), 'utf8');

function validData() {
  const types = {};
  for (const t of TYPES) types[t] = { normal: 1 };
  return {
    moves: { tackle: { n: 'Tackle', t: 'normal', p: 40, pp: 35, c: 'physical', mh: [0, 0], sc: [] } },
    abilities: { overgrow: { n: 'Overgrow', e: 'Grass boost' } },
    growth: { medium: [0, 10] },
    pokemon: {
      bulba: { id: 1, sp: 'bulba', t: ['grass'], s: [45, 49, 49, 65, 65, 45], m: [[1, 'tackle']], ab: [['overgrow', 0]], img: 1, shiny: 1, bk: 1, bks: 1, h: 1, w: 1 },
    },
    species: {
      bulba: { n: 'Bulbasaur', g: 'medium', base: 'bulba', from: null, leg: false, evo: [], mega: [], gmax: null },
    },
    types,
  };
}
function badData() {
  const d = validData();
  d.moves.tackle.pp = 0;
  d.pokemon.bulba.t = ['bogus'];
  for (let i = 0; i < 6; i++) d.moves['bad' + i] = { n: '', t: 'nope', p: -1, pp: 0, c: 'weird', mh: [1], sc: 5 };
  return d;
}
function makeWorld(data, opts) {
  return { d: data, opts: opts || {}, fx: [], players: new Map() };
}
function player(id) {
  return { id, x: 3, y: 4 };
}

test('valid world: default snapshot is unchanged and the manifest matches data-schema', () => {
  const w = makeWorld(validData());
  assert.equal(feature.id, ID);
  assert.equal(feature.on, true);
  assert.equal(snapshot(w, null), undefined);
  assert.equal(snapshot(w, player(1)), undefined);
  init(w);
  assert.equal(snapshot(w, null), undefined);
  featureInit(w);
  assert.equal('data-contract' in featureSnapshot(w, null), false);
  const c = contractOf(w);
  assert.equal(c.ok, true);
  assert.equal(c.v, manifestOf(w.d).v);
  assert.deepEqual(Object.keys(c.counts), COUNT_KEYS);
  assert.deepEqual(c, {
    ok: true,
    v: manifestOf(w.d).v,
    counts: { pokemon: 1, species: 1, moves: 1, types: 18, growth: 1, abilities: 1 },
    issues: [],
    mismatch: false,
    expect: undefined,
    shown: new Set(),
  });
  assert.deepEqual(issueList(w), []);
  assert.equal(contractOf(null), null);
  assert.equal(contractFragment(1), undefined);
});

test('mismatched opts.dataVersion publishes the fragment for every player before the first tick', () => {
  const w = makeWorld(validData(), { dataVersion: 'feedfacecafe' });
  const v = manifestOf(w.d).v;
  const frag = snapshot(w, null);
  assert.deepEqual(Object.keys(frag), ['ok', 'v', 'counts', 'issues', 'mismatch', 'expect']);
  assert.equal(frag.ok, true);
  assert.equal(frag.v, v);
  assert.equal(frag.mismatch, 1);
  assert.equal(frag.expect, 'feedfacecafe');
  assert.deepEqual(Object.keys(frag.counts), COUNT_KEYS);
  assert.deepEqual(frag.issues, []);
  assert.deepEqual(snapshot(w, player(9)), frag);
  assert.ok(bytes(frag) <= 2048);
  const c = contractOf(w);
  assert.equal(c.mismatch, true);
  assert.equal(c.expect, 'feedfacecafe');
  const same = makeWorld(validData(), { dataVersion: v });
  assert.equal(snapshot(same, null), undefined);
  assert.equal(contractOf(same).mismatch, false);
});

test('show/hide/check input drive per-player diagnostics without touching RNG or data', () => {
  const d = validData();
  const w = makeWorld(d, {
    rand: () => {
      throw new Error('rng drawn');
    },
  });
  const before = JSON.stringify(d);
  const p = player(4),
    other = player(5);
  input(w, p, { f: 'other', op: 'show' });
  input(w, p, { f: 'data-contract', op: 'bogus' });
  input(w, p, null);
  assert.equal(w.fx.length, 0);
  assert.equal(snapshot(w, p), undefined);
  input(w, p, { f: 'data-contract', op: 'show' });
  const v = manifestOf(d).v;
  assert.deepEqual(w.fx, [{ k: 'txt', id: 4, x: 3, y: 4, s: 'Data: ' + v + ' ok' }]);
  assert.equal(contractOf(w).shown.has(4), true);
  const frag = snapshot(w, p);
  assert.deepEqual(Object.keys(frag), ['ok', 'v', 'counts', 'issues', 'mismatch']);
  assert.equal(frag.mismatch, 0);
  assert.equal(snapshot(w, other), undefined);
  assert.equal(snapshot(w, null), undefined);
  input(w, p, { f: 'data-contract', op: 'check' });
  assert.equal(w.fx.length, 2);
  assert.equal(w.fx[1].s, 'Data: ' + v + ' ok');
  input(w, p, { f: 'data-contract', op: 'hide' });
  assert.equal(contractOf(w).shown.has(4), false);
  assert.equal(snapshot(w, p), undefined);
  input(w, p, { f: 'data-contract', op: 'hide' });
  assert.equal(w.fx.length, 2);
  assert.equal(JSON.stringify(d), before);
  const opted = makeWorld(d, { dataContract: true });
  assert.equal(snapshot(opted, null).mismatch, 0);
});

test('bad data yields coded capped issues, negative ok and a bounded fragment', () => {
  const d = badData();
  const w = makeWorld(d, { dataVersion: 'abc' });
  const c = contractOf(w);
  assert.equal(c.ok, false);
  assert.equal(c.issues.length, 8);
  for (const row of c.issues) {
    assert.equal(row.length, 4);
    for (const field of row) assert.equal(typeof field, 'string');
  }
  const raw = validateData(d).problems;
  assert.deepEqual(c.issues[0], [raw[0].code, raw[0].rule, raw[0].id, raw[0].path]);
  assert.deepEqual(issueList(w, 2), c.issues.slice(0, 2));
  assert.equal(issueList(w, 0).length, 0);
  assert.equal(issueList(w, 99).length, 8);
  const frag = snapshot(w, null);
  assert.equal(frag.ok, false);
  assert.equal(frag.mismatch, 1);
  assert.equal(frag.issues.length, 8);
  assert.ok(bytes(frag) <= 2048);
  input(w, player(1), { f: 'data-contract', op: 'show' });
  assert.equal(w.fx[0].s, 'Data: ' + c.v + ' 8 issue(s)');
  input(w, player(1), { f: 'data-contract', op: 'check' });
  assert.match(w.fx[1].s, /^Data version differs: expected abc, got [0-9a-f]{12} - first /);
});

test('hooks never throw on malformed worlds and keep data untouched', () => {
  for (const bad of [null, undefined, 1, 'x', { d: null }, { d: [], fx: [] }, { d: validData(), opts: null, fx: [] }]) {
    assert.doesNotThrow(() => {
      init(bad);
      snapshot(bad, null);
      input(bad, null, { f: 'data-contract', op: 'show' });
      input(bad, { id: 1 }, { f: 'data-contract', op: 'check' });
      issueList(bad);
      contractOf(bad);
    });
  }
  const d = validData();
  const before = JSON.stringify(d);
  const w = makeWorld(d);
  init(w);
  init(w);
  const c1 = contractOf(w),
    c2 = contractOf(w);
  assert.deepEqual(c1, c2);
  assert.equal(JSON.stringify(d), before);
  c1.counts.pokemon = 99;
  c1.issues.push(['x']);
  assert.equal(contractOf(w).counts.pokemon, 1);
  assert.deepEqual(contractOf(w).issues, []);
});

test('learnset audit keeps existing keys in order and reports schema problems', () => {
  const good = auditData(validData());
  assert.deepEqual(Object.keys(good).slice(-2), ['problems', 'schemaOk']);
  assert.equal(good.schemaOk, true);
  assert.deepEqual(good.problems, []);
  assert.equal(good.ok, true);
  const bad = auditData(badData());
  const raw = validateData(badData()).problems;
  assert.equal(bad.schemaOk, false);
  assert.equal(bad.ok, false);
  assert.ok(bad.problems.length > 0 && bad.problems.length <= 12);
  assert.deepEqual(Object.keys(bad.problems[0]), ['c', 'rule', 'id', 'path']);
  assert.deepEqual(bad.problems[0], { c: raw[0].code, rule: raw[0].rule, id: raw[0].id, path: raw[0].path });
  const nil = auditData(null);
  assert.equal(nil.ok, false);
  assert.equal(nil.schemaOk, false);
  assert.equal(nil.problems.length, 1);
  assert.equal(nil.problems[0].c, 'DATA_BAD_SHAPE');
});
