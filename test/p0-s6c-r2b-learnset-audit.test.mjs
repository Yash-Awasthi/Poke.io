import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import feature, { auditData, validateMoves, init } from '../shared/features/learnset-audit.js';
import * as parentNs from '../shared/features/learnset-audit.js';
import { auditData as partAudit, validateMoves as partValidate } from '../shared/features/parts/learnset-audit/data-audit.js';
import { init as partInit, playerTick, input, snapshot } from '../shared/features/parts/learnset-audit/feature.js';

const TYPES = ['normal', 'fire', 'water', 'electric', 'grass', 'ice', 'fighting', 'poison', 'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy'];
const read = rel => fs.readFileSync(new URL('../shared/features/' + rel, import.meta.url), 'utf8');
function fixture() {
  return {
    moves: { tackle: { n: 'Tackle', t: 'normal', pp: 35, c: 'physical' } },
    types: Object.fromEntries(TYPES.map(t => [t, { normal: 1 }])),
    abilities: { overgrow: {} },
    pokemon: { bulba: { m: [[1, 'tackle']], ab: [['overgrow']] } },
    species: {},
  };
}
function makeWorld() {
  return { d: fixture(), fx: [], players: new Map() };
}
function human(id, moves) {
  return { id, name: 'Ash', sp: 'bulba', form: '', moves, x: 3, y: 4, party: [] };
}

test('parts partition old module: pure data-audit, stateful feature, thin shell', () => {
  const data = read('parts/learnset-audit/data-audit.js');
  const feat = read('parts/learnset-audit/feature.js');
  const shell = read('learnset-audit.js');
  assert.match(data, /export function auditData\(d\)/);
  assert.match(data, /export function validateMoves\(d, mon\)/);
  assert.doesNotMatch(data, /\bSTATE\b|\bWeakMap\b|\binit\b/);
  assert.doesNotMatch(data, /learnset-audit\.js|feature\.js/);
  assert.match(feat, /const STATE = new WeakMap\(\);/);
  assert.match(feat, /import \{ auditData, validateMoves \} from '\.\/data-audit\.js';/);
  assert.doesNotMatch(feat, /export function auditData|export function validateMoves|learnset-audit\.js/);
  for (const hook of ['init', 'playerTick', 'input', 'snapshot']) assert.match(feat, new RegExp('export function ' + hook + '\\('));
  assert.doesNotMatch(shell, /\bfunction\b|WeakMap/);
  assert.match(shell, /export default \{ id: 'learnset-audit', on: true, init, playerTick, input, snapshot \};/);
});

test('parent exposes exactly three named exports and matching default hooks', () => {
  assert.deepEqual(
    Object.keys(parentNs)
      .filter(k => k !== 'default')
      .sort(),
    ['auditData', 'init', 'validateMoves'],
  );
  assert.equal(auditData, partAudit);
  assert.equal(validateMoves, partValidate);
  assert.equal(init, partInit);
  assert.equal(feature.id, 'learnset-audit');
  assert.equal(feature.on, true);
  assert.deepEqual(Object.keys(feature), ['id', 'on', 'init', 'playerTick', 'input', 'snapshot']);
  assert.equal(feature.init, init);
  assert.equal(feature.playerTick, playerTick);
  assert.equal(feature.input, input);
  assert.equal(feature.snapshot, snapshot);
});

test('auditData and validateMoves match part and expected fixture results', () => {
  const d = fixture();
  assert.deepEqual(auditData(d), partAudit(d));
  const a = auditData(d);
  assert.equal(a.ok, true);
  assert.equal(a.moves, 1);
  assert.equal(a.pokemon, 1);
  assert.equal(a.types.rows, 18);
  assert.deepEqual(a.gaps, { megas: 0, gmax: 0, forms: 0 });
  assert.deepEqual(auditData(null), partAudit(null));
  const bad = fixture();
  bad.pokemon.bulba.m.push([0, 'nope']);
  const b = auditData(bad);
  assert.equal(b.ok, false);
  assert.equal(b.badLevels, 1);
  assert.equal(b.missingMoves, 1);
  assert.deepEqual(auditData(bad), partAudit(bad));
  const mon = { moves: ['tackle', 'nope', 7] };
  assert.deepEqual(validateMoves(d, mon), ['slot 1 unknown nope', 'slot 2 empty']);
  assert.deepEqual(validateMoves(d, mon), partValidate(d, mon));
  assert.deepEqual(validateMoves(d, null), []);
});

test('snapshot keeps exact key order, issue cap shape, and undefined branches', () => {
  assert.equal(snapshot(null), undefined);
  assert.equal(snapshot({}), undefined);
  assert.equal(snapshot(1), undefined);
  const w = makeWorld();
  assert.equal(snapshot(w), undefined);
  init(w);
  const snap = snapshot(w);
  assert.deepEqual(Object.keys(snap), ['ok', 'm', 'p', 'b', 'g', 'i']);
  assert.deepEqual(snap, { ok: 1, m: 1, p: 1, b: 0, g: [0, 0, 0], i: 0 });
});

test('input ignores wrong f/op and non-living or unowned players, warns once per key', () => {
  const w = makeWorld();
  const p = human(1, ['tackle', 'bogus']);
  w.players.set(p.id, p);
  init(w);
  for (const msg of [{ f: 'other', op: 'audit' }, { f: 'learnset-audit', op: 'other' }, { f: 'learnset-audit' }, null]) {
    input(w, p, msg);
  }
  const other = human(2, ['tackle']);
  input(w, other, { f: 'learnset-audit', op: 'audit' });
  const dead = human(3, ['bogus']);
  dead.dead = true;
  w.players.set(dead.id, dead);
  input(w, dead, { f: 'learnset-audit', op: 'audit' });
  const bot = human(4, ['bogus']);
  bot.bot = true;
  w.players.set(bot.id, bot);
  input(w, bot, { f: 'learnset-audit', op: 'audit' });
  assert.equal(w.fx.length, 0);
  input(w, p, { f: 'learnset-audit', op: 'audit' });
  assert.equal(w.fx.length, 2);
  assert.deepEqual(w.fx[0], { k: 'txt', id: 1, x: 3, y: 4, s: 'Data audit: 1 illegal move(s) - slot 1 unknown bogus' });
  assert.deepEqual(w.fx[1], { k: 'feed', s: 'Ash has an illegal moveset!' });
  input(w, p, { f: 'learnset-audit', op: 'audit' });
  assert.equal(w.fx.length, 3);
  assert.equal(w.fx.filter(r => r.k === 'feed').length, 1);
  assert.equal(snapshot(w).i, 1);
  assert.equal(snapshot(w).b, 0);
});
