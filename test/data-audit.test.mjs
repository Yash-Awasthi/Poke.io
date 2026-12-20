// T7 R2 data audit: learnsets, moves, abilities, type chart and gap counters over the loaded game data.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import feature, { auditData, validateMoves } from '../shared/features/learnset-audit.js';

const CANONICAL_TYPES = ['normal', 'fire', 'water', 'electric', 'grass', 'ice', 'fighting', 'poison', 'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy'];
const FULL_DATA_URL = new URL('../data/game.json', import.meta.url);
const FIXTURE_URL = new URL('./fixtures/game.fixture.json', import.meta.url);

// data/game.json is untracked and may be absent; the fixture stands in for it. POKEIO_TEST_FULL_DATA
// overrides the full-data path so the skip branch can be exercised without moving data/game.json.
const fullDataPath = process.env.POKEIO_TEST_FULL_DATA ?? FULL_DATA_URL;
const hasFullData = fs.existsSync(fullDataPath);
const hasFixture = fs.existsSync(FIXTURE_URL);
const hasAnyData = hasFullData || hasFixture;
const datasetPath = hasFullData ? fullDataPath : FIXTURE_URL;

let cachedData = null;
const loadData = () => {
  cachedData ??= JSON.parse(fs.readFileSync(datasetPath, 'utf8'));
  return cachedData;
};

const hasOwn = (obj, key) => obj != null && Object.prototype.hasOwnProperty.call(obj, key);
const isNonNegativeInt = v => Number.isInteger(v) && v >= 0;

test('auditData accepts the loaded dataset with zero bad references', { skip: !hasAnyData }, () => {
  const d = loadData();
  const a = auditData(d);
  assert.equal(a.ok, true);
  assert.equal(a.types.rows, 18);
  assert.ok(isNonNegativeInt(a.types.cells));
  assert.equal(a.badMoves, 0);
  assert.equal(a.badLevels, 0);
  assert.equal(a.badAbilities, 0);
  assert.equal(a.badLearnsets, 0);
  assert.equal(a.missingMoves, 0);
  assert.equal(a.duplicateMoves, 0);
  assert.equal(a.moves, Object.keys(d.moves).length);
  assert.equal(a.pokemon, Object.keys(d.pokemon).length);
  assert.equal(a.species, Object.keys(d.species).length);
  assert.equal(a.abilities, Object.keys(d.abilities).length);
  assert.ok(isNonNegativeInt(a.gaps.megas));
  assert.ok(isNonNegativeInt(a.gaps.gmax));
  assert.ok(isNonNegativeInt(a.gaps.forms));
  for (const key of ['badMoves', 'badLevels', 'badAbilities', 'missingMoves']) {
    assert.ok(Array.isArray(a.samples[key]));
    assert.ok(a.samples[key].length <= 8);
  }
  for (const [sp, pk] of Object.entries(d.pokemon)) {
    for (const entry of pk && Array.isArray(pk.m) ? pk.m : []) {
      if (!Array.isArray(entry) || entry.length !== 2) continue;
      const [level, mv] = entry;
      if (!hasOwn(d.moves, mv)) continue;
      assert.ok(Number.isInteger(level) && level >= 1 && level <= 100, sp + ': bad level ' + level + ' for ' + mv);
    }
  }
});

test('validateMoves flags empty slots and unknown move ids', { skip: !hasAnyData }, () => {
  const d = loadData();
  const unknown = validateMoves(d, { sp: 'charmander', moves: ['tackle', 'growl', 'ember', 'not-a-move'] });
  assert.equal(unknown.length, 1);
  assert.match(unknown[0], /unknown/);
  assert.match(unknown[0], /not-a-move/);
  const empty = validateMoves(d, { sp: 'charmander', moves: ['tackle', null] });
  assert.equal(empty.length, 1);
  assert.match(empty[0], /^slot 1 empty$/);
  assert.deepEqual(validateMoves(d, { sp: 'charmander' }), []);
  assert.deepEqual(validateMoves(d, null), []);
  const capped = validateMoves(d, { sp: 'charmander', moves: ['nope-1', 'nope-2', 'nope-3', 'nope-4', 'nope-5'] });
  assert.equal(capped.length, 4);
});

test('full data covers megas, Gigantamax, forms and finite type multipliers', t => {
  if (!hasFullData) return t.skip('full game data is not present');
  const d = loadData();
  const a = auditData(d);
  assert.ok(a.gaps.megas > 0);
  assert.ok(a.gaps.gmax > 0);
  assert.ok(a.gaps.forms > 0);
  assert.ok(Array.isArray(d.species.charizard.mega) && d.species.charizard.mega.length > 0);
  assert.ok(d.species.charizard.gmax);
  assert.equal(Object.keys(d.types).length, 18);
  assert.equal(a.types.rows, 18);
  assert.ok(a.types.cells > 0);
  for (const type of CANONICAL_TYPES) {
    const row = d.types[type];
    assert.ok(row && typeof row === 'object', 'missing type row ' + type);
    const values = Object.values(row);
    assert.ok(values.length > 0, 'empty type row ' + type);
    assert.ok(
      values.every(v => Number.isFinite(v) && [0, 0.5, 1, 2].includes(v)),
      'bad multiplier in ' + type,
    );
    assert.ok(
      values.some(v => v !== 1),
      'all-neutral type row ' + type,
    );
  }
});

test('auditData tolerates missing and malformed tables', () => {
  for (const bad of [null, undefined, 5, 'x']) {
    const a = auditData(bad);
    assert.equal(typeof a, 'object');
    assert.equal(a.ok, false);
    assert.equal(a.types.rows, 0);
    assert.equal(a.badMoves, 0);
    assert.deepEqual(a.gaps, { megas: 0, gmax: 0, forms: 0 });
  }
  const empty = auditData({});
  assert.equal(empty.ok, false);
  assert.equal(empty.types.rows, 0);
  const broken = auditData({
    moves: { bad: { n: 1 } },
    types: {},
    pokemon: { x: { m: [['1', 'x']], ab: [['nope']] } },
    species: { a: {} },
    abilities: {},
  });
  assert.equal(broken.ok, false);
  assert.equal(broken.badMoves, 1);
  assert.equal(broken.badLevels, 1);
  assert.equal(broken.badAbilities, 1);
  assert.equal(broken.missingMoves, 1);
  assert.equal(broken.samples.badMoves.length, 1);
  assert.ok(broken.samples.badMoves[0].includes('bad'));
  assert.equal(broken.samples.badLevels.length, 1);
  assert.equal(broken.samples.badAbilities.length, 1);
  assert.equal(broken.samples.missingMoves.length, 1);
});

function smallData() {
  const types = {};
  for (const t of CANONICAL_TYPES) types[t] = { [t]: 1 };
  return {
    types,
    moves: {
      tackle: { n: 'Tackle', t: 'normal', pp: 35, c: 'physical' },
      growl: { n: 'Growl', t: 'normal', pp: 40, c: 'status' },
      ember: { n: 'Ember', t: 'fire', pp: 25, c: 'special' },
    },
    abilities: { blaze: { n: 'Blaze' } },
    pokemon: {
      charmander: {
        m: [
          [1, 'tackle'],
          [1, 'growl'],
          [1, 'ember'],
        ],
        ab: [['blaze', 0]],
      },
    },
    species: {
      charmander: { mega: [], gmax: null },
      charizard: { mega: ['mega-x'], gmax: 'charizard-gmax' },
      'raichu-alola': {},
    },
  };
}

test('learnset-audit feature reports, warns once per key and exposes a compact snapshot', () => {
  const fresh = {};
  assert.equal(feature.id, 'learnset-audit');
  assert.equal(feature.on, true);
  assert.equal(feature.snapshot(fresh, null), undefined);

  const world = { d: smallData(), fx: [], players: new Map() };
  feature.init(world);
  assert.deepEqual(feature.snapshot(world, null), { ok: 1, m: 3, p: 1, b: 0, g: [1, 1, 1], i: 0 });
  world.d = {};
  assert.equal(feature.snapshot(world, null).ok, 1);
  world.d = smallData();

  const p = { id: 7, name: 'Ash', x: 12.4, y: 30.6, dead: false, sp: 'charmander', form: '', moves: ['tackle', 'growl'], party: [] };
  world.players.set(p.id, p);
  feature.playerTick(world, p, 0.1);
  assert.equal(world.fx.length, 1);
  assert.deepEqual(world.fx[0], { k: 'txt', id: 7, x: 12, y: 31, s: 'Data audit: 3 moves, 1 learnsets, 0 bad refs; megas 1, gmax 1, forms 1' });
  feature.playerTick(world, p, 0.2);
  assert.equal(world.fx.length, 1);

  p.moves = ['tackle', 'ember'];
  feature.playerTick(world, p, 0.3);
  assert.equal(world.fx.length, 2);
  assert.match(world.fx[1].s, /^Data audit: 3 moves, 1 learnsets, 0 bad refs/);

  p.moves = ['tackle', 'not-a-move'];
  feature.playerTick(world, p, 0.4);
  assert.equal(world.fx.length, 4);
  assert.equal(world.fx[2].k, 'txt');
  assert.equal(world.fx[2].s, 'Data audit: 1 illegal move(s) - slot 1 unknown not-a-move');
  assert.deepEqual(world.fx[3], { k: 'feed', s: 'Ash has an illegal moveset!' });
  assert.equal(feature.snapshot(world, null).i, 1);
  feature.playerTick(world, p, 0.5);
  assert.equal(world.fx.length, 4);

  p.moves = ['tackle', 'also-bad'];
  feature.playerTick(world, p, 0.6);
  assert.equal(world.fx.length, 6);
  assert.equal(world.fx[5].k, 'feed');
  p.moves = ['tackle', 'not-a-move'];
  feature.playerTick(world, p, 0.7);
  assert.equal(world.fx.length, 7);
  assert.equal(world.fx[6].k, 'txt');
  assert.equal(world.fx.filter(r => r.k === 'feed').length, 2);

  feature.input(world, p, { f: 'learnset-audit', op: 'audit' });
  assert.equal(world.fx.length, 8);
  assert.equal(world.fx[7].k, 'txt');
  assert.ok(JSON.stringify(feature.snapshot(world, null)).length < 512);
  feature.input(world, p, { f: 'learnset-audit', op: 'nope' });
  p.dead = true;
  feature.input(world, p, { f: 'learnset-audit', op: 'audit' });
  assert.equal(world.fx.length, 8);
  p.dead = false;

  const fake = { id: 9999, x: 0, y: 0, dead: false, bot: true };
  world.players.set(fake.id, fake);
  assert.doesNotThrow(() => feature.input(world, fake, { f: 'learnset-audit' }));
  assert.equal(world.fx.length, 8);
  assert.ok(JSON.stringify(feature.snapshot(world, fake)).length < 2048);
  assert.equal(feature.snapshot(world, null).i, 1);
});
