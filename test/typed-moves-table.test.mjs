// Type-matched movesets (BR-TYPEMOVES, BR-EARLYDEPTH): the static per-type tutor table and the pure lookup helpers.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TYPE_NAMES, TYPE_TUTOR, isOwnType, tutorEntries, tutorAtLevel } from '../shared/typedMoves.js';

const CANONICAL_TYPES = ['normal', 'fire', 'water', 'electric', 'grass', 'ice', 'fighting', 'poison', 'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy'];
const MODULE_URL = new URL('../shared/typedMoves.js', import.meta.url);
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

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

// Independent oracle: merge the table's entries for the given types, sorted by level then type order
// then table order, keeping the first occurrence of each move id.
function expectedEntries(types, lvl) {
  const max = Number.isFinite(lvl) ? lvl : 0;
  const rows = [];
  types.forEach((type, typeIndex) => {
    if (!hasOwn(TYPE_TUTOR, type)) return;
    const list = TYPE_TUTOR[type];
    if (!Array.isArray(list)) return;
    list.forEach(([level, moveId], tableIndex) => {
      if (level <= max) rows.push({ level, moveId, typeIndex, tableIndex });
    });
  });
  rows.sort((a, b) => a.level - b.level || a.typeIndex - b.typeIndex || a.tableIndex - b.tableIndex);
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    if (seen.has(row.moveId)) continue;
    seen.add(row.moveId);
    out.push([row.level, row.moveId]);
  }
  return out;
}

const BANNED_ZMOVE_IDS = new Set([
  'catastropika',
  'lets-snuggle-forever',
  '10000000-volt-thunderbolt',
  'pulverizing-pancake',
  'extreme-evoon',
  'sinister-arrow-raid',
  'malicious-moonsault',
  'oceanic-operetta',
  'splintered-stormshards',
  'menacing-moonraze-maelstrom',
  'light-that-burns-the-sky',
  'searing-sunraze-smash',
  'soul-stealing-7-star-strike',
  'clangorous-soulblaze',
  'guardian-of-alola',
  'subzero-slammer',
  'genesis-supernova',
  'bloom-doom',
  'gigavolt-havoc',
  'shattered-psyche',
  'acid-downpour',
  'tectonic-rage',
  'continental-crush',
  'savage-spin-out',
  'never-ending-nightmare',
  'corkscrew-crash',
  'inferno-overdrive',
  'hydro-vortex',
  'supersonic-skystrike',
  'black-hole-eclipse',
  'devastating-drake',
  'twinkle-tackle',
  'all-out-pummeling',
  'breakneck-blitz',
]);
const MAX_ID_PATTERN = /^(?:max|gmax)-/;
const KEBAB_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EARLY_LEVEL = 5;
const EARLY_POWER_CAP = 80;
const isDamaging = move => move.c !== 'status' && typeof move.p === 'number' && move.p > 0;
const isEarlyDamaging = move => isDamaging(move) && move.p <= EARLY_POWER_CAP;

test('TYPE_NAMES lists the 18 canonical types and TYPE_TUTOR holds a well-formed entry list for each', () => {
  assert.deepEqual(TYPE_NAMES, CANONICAL_TYPES);
  assert.equal(TYPE_NAMES.length, 18);
  assert.deepEqual(Object.keys(TYPE_TUTOR).sort(), [...CANONICAL_TYPES].sort());
  assert.equal(Object.keys(TYPE_TUTOR).length, 18);
  for (const type of CANONICAL_TYPES) {
    const list = TYPE_TUTOR[type];
    assert.ok(Array.isArray(list), `${type} tutor list is an array`);
    assert.ok(list.length > 0, `${type} tutor list is non-empty`);
    for (const entry of list) {
      assert.ok(Array.isArray(entry), `${type} entry is an array`);
      assert.equal(entry.length, 2, `${type} entry ${JSON.stringify(entry)} is a [level, moveId] pair`);
      const [level, moveId] = entry;
      assert.ok(Number.isInteger(level) && level > 0, `${type} entry level ${String(level)} is a positive integer`);
      assert.ok(typeof moveId === 'string' && moveId.length > 0, `${type} entry id ${String(moveId)} is a non-empty string`);
    }
  }
});

test('each type ladder is sorted by level, has no duplicate move ids and caps at level 100', () => {
  for (const type of CANONICAL_TYPES) {
    const list = TYPE_TUTOR[type];
    const seen = new Set();
    for (let i = 0; i < list.length; i++) {
      const [level, moveId] = list[i];
      assert.ok(level <= 100, `${type} move ${moveId} level ${level} exceeds 100`);
      if (i > 0) assert.ok(level >= list[i - 1][0], `${type} levels are non-decreasing: ${list[i - 1][0]} then ${level} (${moveId})`);
      assert.ok(!seen.has(moveId), `${type} lists move id ${moveId} more than once`);
      seen.add(moveId);
    }
  }
});

test('BR-EARLYDEPTH + tutor tuning: every type has a level-1 entry, at least four entries by level 50 and at least four entries by level 5, with 145 entries overall (eight per type, normal nine)', () => {
  let total = 0;
  for (const type of CANONICAL_TYPES) {
    const list = TYPE_TUTOR[type];
    total += list.length;
    assert.ok(list.length >= 7, `${type} has at least 7 tutor entries (got ${list.length})`);
    const atOne = list.filter(([level]) => level <= 1);
    const byFifty = list.filter(([level]) => level <= 50);
    const byFive = list.filter(([level]) => level <= EARLY_LEVEL);
    assert.ok(atOne.length >= 1, `${type} has an entry at level 1`);
    assert.ok(byFifty.length >= 4, `${type} has at least 4 entries at level <= 50 (got ${byFifty.length})`);
    assert.ok(byFive.length >= 4, `${type} has at least 4 entries at level <= ${EARLY_LEVEL} (got ${byFive.length})`);
  }
  assert.equal(total, 145, `BR-EARLYDEPTH + tutor tuning table has 145 entries overall (got ${total})`);
});

test('BR-EARLYDEPTH: existing anchor rows and levels are preserved', () => {
  const anchors = [
    ['normal', 8, 'growl'],
    ['fire', 1, 'ember'],
    ['fire', 4, 'fire-spin'],
    ['water', 20, 'surf'],
    ['water', 32, 'hydro-pump'],
  ];
  for (const [type, level, moveId] of anchors) {
    assert.ok(
      TYPE_TUTOR[type].some(([rowLevel, rowId]) => rowLevel === level && rowId === moveId),
      `${type} keeps anchor row [${level}, '${moveId}']`,
    );
  }
});

test('tutor move ids are lowercase kebab-case and exclude Z-Move, Max Move and G-Max ids', () => {
  for (const type of CANONICAL_TYPES) {
    for (const [, moveId] of TYPE_TUTOR[type]) {
      assert.ok(!MAX_ID_PATTERN.test(moveId), `${type} tutor id ${moveId} is a max/gmax id`);
      assert.ok(!BANNED_ZMOVE_IDS.has(moveId), `${type} tutor id ${moveId} is a banned Z-Move id`);
      assert.match(moveId, KEBAB_ID_PATTERN, `${type} tutor id ${moveId} is not lowercase kebab-case`);
    }
  }
});

test('shared/typedMoves.js is a static browser-safe module with no DOM, Node or data-file coupling', () => {
  const source = fs.readFileSync(MODULE_URL, 'utf8');
  assert.ok(source.length > 0, 'module source is readable');
  const forbidden = [
    ['document.', /document\./],
    ['window.', /window\./],
    ['localStorage', /localStorage/],
    ['node:fs', /node:fs/],
    ['require(', /require\(/],
    ["from 'node:", /from\s+['"]node:/],
    ['import(', /import\(/],
    ['game.json', /game\.json/],
  ];
  for (const [label, pattern] of forbidden) {
    assert.ok(!pattern.test(source), `shared/typedMoves.js must not contain ${label}`);
  }
});

test(
  'BR-EARLYDEPTH: every tutor move present in the dataset has the matching type, with damaging early and level-1 entries where available',
  { skip: !hasAnyData && 'game data and fixture absent' },
  () => {
    const data = loadData();
    const moves = data.moves ?? {};
    let presentCount = 0;
    const missing = [];
    for (const type of CANONICAL_TYPES) {
      for (const [, moveId] of TYPE_TUTOR[type]) {
        const move = hasOwn(moves, moveId) ? moves[moveId] : undefined;
        if (!move) {
          missing.push(moveId);
          continue;
        }
        presentCount++;
        assert.equal(move.t, type, `${type} tutor move ${moveId} has data type ${move.t}`);
      }
    }
    assert.ok(presentCount >= 40, `expected at least 40 table moves present in the dataset, got ${presentCount}`);
    for (const type of CANONICAL_TYPES) {
      const atOne = TYPE_TUTOR[type].filter(([level]) => level <= 1);
      const presentAtOne = atOne.map(([, moveId]) => (hasOwn(moves, moveId) ? moves[moveId] : undefined)).filter(Boolean);
      // Tolerate datasets that lack a level-1 move for this type; only assert when the ladder's level-1 entries are all present.
      if (atOne.length === 0 || presentAtOne.length < atOne.length) continue;
      assert.ok(presentAtOne.some(isDamaging), `${type} has level-1 table entries present in the dataset but none is damaging`);
    }
    for (const type of CANONICAL_TYPES) {
      const early = TYPE_TUTOR[type].filter(([level]) => level <= EARLY_LEVEL);
      const presentEarly = early.map(([, moveId]) => (hasOwn(moves, moveId) ? moves[moveId] : undefined));
      // Fixture datasets may omit some early ids; only assert the BR-EARLYDEPTH early-damaging count when every one is present.
      if (presentEarly.some(move => !move)) continue;
      const earlyDamaging = presentEarly.filter(isEarlyDamaging);
      assert.ok(
        earlyDamaging.length >= 4,
        `${type} has ${early.length} level<=${EARLY_LEVEL} tutor entries present in the dataset, but only ${earlyDamaging.length} are damaging with power <= ${EARLY_POWER_CAP}`,
      );
    }
    if (hasFullData) assert.equal(missing.length, 0, `full data is missing table ids: ${missing.join(', ')}`);
  },
);

test(
  'BR-EARLYDEPTH real data: every tutor id exists with the right type and every type has a damaging level-1 move, four moves by level 50 and four damaging early moves by level 5 with power <= 80',
  { skip: !hasFullData && 'data/game.json absent' },
  () => {
    const data = loadData();
    assert.deepEqual(Object.keys(TYPE_TUTOR).sort(), Object.keys(data.types).sort());
    assert.deepEqual([...CANONICAL_TYPES].sort(), Object.keys(data.types).sort());
    for (const type of CANONICAL_TYPES) {
      assert.ok(hasOwn(data.types, type), `data.types has key ${type}`);
      const damagingOfType = Object.entries(data.moves).filter(([, move]) => move.t === type && typeof move.p === 'number' && move.p > 0);
      assert.ok(damagingOfType.length > 0, `data.moves has a damaging ${type} move`);
      let lvl1Damaging = 0;
      let byFifty = 0;
      let earlyDamaging = 0;
      for (const [level, moveId] of TYPE_TUTOR[type]) {
        assert.ok(hasOwn(data.moves, moveId), `${type} tutor move ${moveId} exists in data.moves`);
        const move = data.moves[moveId];
        assert.equal(move.t, type, `${type} tutor move ${moveId} has data type ${move.t}`);
        assert.ok(Number.isInteger(level) && level >= 1 && level <= 100, `${type} ${moveId} level ${level} is a real level in range`);
        const damaging = isDamaging(move);
        if (level <= 1 && damaging) lvl1Damaging++;
        if (level <= 50) byFifty++;
        if (level <= EARLY_LEVEL) {
          assert.ok(damaging, `${type} early tutor move ${moveId} (level ${level}) must be damaging with numeric power`);
          assert.ok(move.p <= EARLY_POWER_CAP, `${type} early tutor move ${moveId} (level ${level}) power ${move.p} exceeds ${EARLY_POWER_CAP}`);
          earlyDamaging++;
        }
      }
      assert.ok(lvl1Damaging >= 1, `${type} has a damaging tutor move at level 1 (got ${lvl1Damaging})`);
      assert.ok(byFifty >= 4, `${type} has at least 4 own-type tutor moves by level 50 (got ${byFifty})`);
      assert.ok(earlyDamaging >= 4, `${type} has at least 4 damaging own-type tutor moves at level <= ${EARLY_LEVEL} with power <= ${EARLY_POWER_CAP} (got ${earlyDamaging})`);
    }
  },
);

test('isOwnType matches single and dual types, is case-sensitive and rejects non-arrays and empty inputs', () => {
  assert.equal(isOwnType(['fire'], 'fire'), true);
  assert.equal(isOwnType(['fire', 'flying'], 'fire'), true);
  assert.equal(isOwnType(['fire', 'flying'], 'flying'), true);
  assert.equal(isOwnType(['fire', 'flying'], 'water'), false);
  assert.equal(isOwnType([], 'fire'), false);
  assert.equal(isOwnType(['fire'], 'Fire'), false);
  assert.equal(isOwnType(['Fire'], 'fire'), false);
  assert.equal(isOwnType(['fire'], 'FIRE'), false);
  assert.equal(isOwnType(['fire'], undefined), false);
  assert.equal(isOwnType(['fire'], null), false);
  for (const input of [null, undefined, 'fire', 42, {}, new Set(['fire']), true]) {
    assert.equal(isOwnType(input, 'fire'), false, `non-array types ${String(input)} -> false`);
  }
});

const LEVEL_PROBES = [0, 1, 4, 5, 8, 12, 16, 20, 24, 32, 36, 40, 50, 100, -3];

test('tutorEntries for a single type returns every table entry up to the level, sorted and as fresh tuples', () => {
  for (const type of CANONICAL_TYPES) {
    const table = TYPE_TUTOR[type];
    const tableTuples = new Set(table);
    for (const lvl of LEVEL_PROBES) {
      const types = [type];
      const snapshot = [...types];
      const result = tutorEntries(types, lvl);
      const expected = table.filter(([level]) => level <= lvl).map(([level, moveId]) => [level, moveId]);
      assert.deepEqual(result, expected, `tutorEntries(['${type}'], ${lvl})`);
      assert.notStrictEqual(result, table, 'result is a fresh array, not the table list');
      for (let i = 0; i < result.length; i++) {
        const tuple = result[i];
        assert.ok(Array.isArray(tuple) && tuple.length === 2, 'each entry is a [level, moveId] pair');
        assert.ok(!tableTuples.has(tuple), `${type} tuple ${JSON.stringify(tuple)} must be a fresh array, not a table tuple`);
        if (i > 0) assert.ok(tuple[0] >= result[i - 1][0], `tutorEntries(['${type}'], ${lvl}) is sorted by ascending level`);
      }
      assert.deepEqual(tutorEntries(types, lvl), result, 'repeated calls are deterministic');
      assert.deepEqual(types, snapshot, 'input types array is not mutated');
    }
  }
});

test('tutorEntries merges multiple types by level with type-order tie breaks and dedups move ids', () => {
  const fireWater = tutorEntries(['fire', 'water'], 20);
  assert.deepEqual(fireWater, expectedEntries(['fire', 'water'], 20));
  const waterFire = tutorEntries(['water', 'fire'], 20);
  assert.deepEqual(waterFire, expectedEntries(['water', 'fire'], 20));
  // Swapping the type order preserves the move set; only tie order may change.
  assert.deepEqual(waterFire.map(([, id]) => id).sort(), fireWater.map(([, id]) => id).sort());

  for (const lvl of [1, 20, 50, 100]) {
    assert.deepEqual(tutorEntries(['fire', 'fire'], lvl), tutorEntries(['fire'], lvl), `duplicate type ${lvl}`);
    assert.deepEqual(tutorEntries(['fire', 'water', 'fire'], lvl), tutorEntries(['fire', 'water'], lvl), `interleaved duplicate type ${lvl}`);
    for (const result of [tutorEntries(['fire', 'fire'], lvl), tutorEntries(['fire', 'water', 'fire'], lvl)]) {
      const ids = result.map(([, id]) => id);
      assert.equal(new Set(ids).size, ids.length, 'no duplicate move ids');
    }
  }

  // Exhaustive property loop over all 18 x 18 type pairs at level 100.
  for (const a of CANONICAL_TYPES) {
    for (const b of CANONICAL_TYPES) {
      const result = tutorEntries([a, b], 100);
      const ids = result.map(([, id]) => id);
      assert.equal(new Set(ids).size, ids.length, `${a}/${b}: no duplicate move ids`);
      for (let i = 1; i < result.length; i++) assert.ok(result[i][0] >= result[i - 1][0], `${a}/${b}: sorted by ascending level`);
      assert.deepEqual(result, expectedEntries([a, b], 100), `${a}/${b}: merge order and dedup`);
      const union = new Set([...TYPE_TUTOR[a].map(([, id]) => id), ...TYPE_TUTOR[b].map(([, id]) => id)]);
      assert.deepEqual(new Set(ids), union, `${a}/${b}: union of per-type move ids`);
    }
  }
});

test('tutorEntries sanitises bad types, bad levels, unknown type names and prototype keys', () => {
  for (const types of [null, undefined, 'fire', 5, {}, true, new Set(['fire'])]) {
    assert.deepEqual(tutorEntries(types, 100), [], `non-array types ${String(types)} -> []`);
  }
  for (const badLvl of [NaN, Infinity, -Infinity, undefined, null, '100', 0, -1, -3]) {
    assert.deepEqual(tutorEntries(['fire'], badLvl), [], `level ${String(badLvl)} -> []`);
    assert.deepEqual(tutorEntries(['fire', 'water'], badLvl), [], `level ${String(badLvl)} multi-type -> []`);
  }
  for (const unknown of ['flying-fish', '', 'FIRE', 'Fire', 'fire ', ' constructor']) {
    assert.deepEqual(tutorEntries([unknown], 100), [], `unknown type ${JSON.stringify(unknown)} is ignored`);
  }
  for (const protoKey of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf']) {
    assert.deepEqual(tutorEntries([protoKey], 100), [], `prototype key ${protoKey} is ignored`);
    assert.deepEqual(tutorEntries([protoKey], 1), [], `prototype key ${protoKey} at level 1 is ignored`);
    assert.deepEqual(tutorEntries(['fire', protoKey], 100), tutorEntries(['fire'], 100), `mixed fire + ${protoKey} returns fire only`);
  }
  for (const type of CANONICAL_TYPES) {
    const result = tutorEntries([type], 100);
    const distinct = new Set(TYPE_TUTOR[type].map(([, id]) => id));
    assert.equal(result.length, distinct.size, `${type} at level 100 returns every distinct move id`);
    assert.deepEqual(new Set(result.map(([, id]) => id)), distinct);
  }
});

test('tutorAtLevel returns exactly the entries unlocked at that level, as fresh tuples, consistent with tutorEntries', () => {
  for (const type of CANONICAL_TYPES) {
    const table = TYPE_TUTOR[type];
    const tableTuples = new Set(table);
    const levels = [...new Set(table.map(([level]) => level))];
    for (const level of levels) {
      const result = tutorAtLevel([type], level);
      const expected = table.filter(([l]) => l === level).map(([l, id]) => [l, id]);
      assert.deepEqual(result, expected, `tutorAtLevel(['${type}'], ${level})`);
      for (const tuple of result) {
        assert.ok(!tableTuples.has(tuple), `${type} level ${level} tuple must be a fresh array`);
        assert.equal(tuple[0], level);
      }
    }
    const levelSet = new Set(levels);
    for (const absent of [13, 2, 99, 0, -1, 5.5, NaN, Infinity, -Infinity, undefined, null, '20']) {
      if (levelSet.has(absent)) continue; // probe level happens to exist in this ladder
      assert.deepEqual(tutorAtLevel([type], absent), [], `${type} has no entry at level ${String(absent)}`);
    }
  }

  // Dual type at level 20 follows the same merge/dedup order as tutorEntries.
  assert.deepEqual(
    tutorAtLevel(['fire', 'water'], 20),
    expectedEntries(['fire', 'water'], 20).filter(([level]) => level === 20),
  );
  assert.deepEqual(
    tutorAtLevel(['water', 'fire'], 20),
    expectedEntries(['water', 'fire'], 20).filter(([level]) => level === 20),
  );

  // Subset property: the exact-level result is the level-filtered slice of tutorEntries' prefix.
  for (const type of CANONICAL_TYPES) {
    for (const lvl of [1, 4, 8, 12, 20, 32, 36, 40, 50]) {
      const atLevel = tutorAtLevel([type], lvl);
      const upTo = tutorEntries([type], lvl);
      assert.deepEqual(
        atLevel,
        upTo.filter(([level]) => level === lvl),
        `tutorAtLevel is the exact-level subset of tutorEntries for ${type} at ${lvl}`,
      );
    }
  }
});

test('mutating returned entries does not affect TYPE_TUTOR or later calls', () => {
  const beforeTable = JSON.parse(JSON.stringify(TYPE_TUTOR));
  const expected = expectedEntries(['fire', 'water'], 100);
  const result = tutorEntries(['fire', 'water'], 100);
  assert.deepEqual(result, expected);
  result.push([1, 'injected']);
  result[0][1] = 'hacked';
  result[0][0] = 999;
  const again = tutorEntries(['fire', 'water'], 100);
  assert.deepEqual(again, expected, 'later calls are unaffected by mutating an earlier result');
  assert.deepEqual(TYPE_TUTOR, beforeTable, 'TYPE_TUTOR is unchanged');
  const tableTuples = new Set(CANONICAL_TYPES.flatMap(type => TYPE_TUTOR[type]));
  for (const tuple of again) assert.ok(!tableTuples.has(tuple), 'returned tuple is not shared with TYPE_TUTOR');
  assert.notStrictEqual(tutorEntries(['fire'], 100)[0], TYPE_TUTOR.fire[0]);
  assert.notStrictEqual(tutorEntries(['fire'], 100)[0], tutorEntries(['fire'], 100)[0]);

  const fireLvl = TYPE_TUTOR.fire[0][0];
  const atLevel = tutorAtLevel(['fire'], fireLvl);
  const atLevelExpected = TYPE_TUTOR.fire.filter(([l]) => l === fireLvl).map(([l, id]) => [l, id]);
  assert.deepEqual(atLevel, atLevelExpected);
  atLevel[0][1] = 'hacked';
  atLevel.push([1, 'injected']);
  assert.deepEqual(tutorAtLevel(['fire'], fireLvl), atLevelExpected, 'tutorAtLevel results are fresh too');
});
