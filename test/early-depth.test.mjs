// BR-EARLYDEPTH (user_requirement.md item 4 follow-up): expanded TYPE_TUTOR early rows so every type has four
// damaging own-type moves by level 5 and low-level movesets fill all four slots.
// Invariants: table structure, early power cap (<= 80), preserved pre-change rows/levels, full-data early depth for all
// 1351 forms at L5/L20/L50 and 453 starters, typePool depth, fixture fallback, default progression/evolution legality,
// and RNG-free deterministic startMoves/typePool. Full-data assertions are gated on data/game.json existing; the
// fixture keeps the file runnable on a fresh clone.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { World, starterList } from '../shared/sim.js';
import { TYPE_NAMES, TYPE_TUTOR, tutorAtLevel } from '../shared/typedMoves.js';

const FULL = new URL('../data/game.json', import.meta.url);
const FIXTURE = new URL('./fixtures/game.fixture.json', import.meta.url);
const HAS_FULL = fs.existsSync(FULL);
const data = JSON.parse(fs.readFileSync(HAS_FULL ? FULL : FIXTURE, 'utf8'));
const fixture = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
const fresh = (d, seed = 7) => new World(d, { seed, wilds: 0 });

// Pre-change TYPE_TUTOR table, copied verbatim from git show HEAD:shared/typedMoves.js (75 rows across 18 types:
// normal 6, fire 5, the other 16 types 4 each). Used only by the original-rows preservation test below.
const OLD_ROWS = {
  normal: [
    [1, 'tackle'],
    [4, 'quick-attack'],
    [8, 'growl'],
    [16, 'headbutt'],
    [24, 'body-slam'],
    [36, 'take-down'],
  ],
  fire: [
    [1, 'ember'],
    [4, 'fire-spin'],
    [12, 'flame-wheel'],
    [24, 'flamethrower'],
    [36, 'fire-blast'],
  ],
  water: [
    [1, 'water-gun'],
    [8, 'bubble-beam'],
    [20, 'surf'],
    [32, 'hydro-pump'],
  ],
  electric: [
    [1, 'thunder-shock'],
    [8, 'spark'],
    [20, 'thunderbolt'],
    [36, 'thunder'],
  ],
  grass: [
    [1, 'vine-whip'],
    [8, 'razor-leaf'],
    [20, 'seed-bomb'],
    [32, 'energy-ball'],
  ],
  ice: [
    [1, 'powder-snow'],
    [8, 'icy-wind'],
    [20, 'ice-beam'],
    [36, 'blizzard'],
  ],
  fighting: [
    [1, 'karate-chop'],
    [12, 'brick-break'],
    [24, 'aura-sphere'],
    [36, 'close-combat'],
  ],
  poison: [
    [1, 'poison-sting'],
    [8, 'acid'],
    [20, 'sludge-bomb'],
    [36, 'gunk-shot'],
  ],
  ground: [
    [1, 'mud-slap'],
    [12, 'bulldoze'],
    [24, 'earth-power'],
    [36, 'earthquake'],
  ],
  flying: [
    [1, 'gust'],
    [8, 'wing-attack'],
    [20, 'air-slash'],
    [36, 'hurricane'],
  ],
  psychic: [
    [1, 'confusion'],
    [12, 'psybeam'],
    [24, 'psychic'],
    [36, 'future-sight'],
  ],
  bug: [
    [1, 'struggle-bug'],
    [8, 'bug-bite'],
    [20, 'x-scissor'],
    [36, 'megahorn'],
  ],
  rock: [
    [1, 'rock-throw'],
    [12, 'rock-slide'],
    [24, 'power-gem'],
    [36, 'stone-edge'],
  ],
  ghost: [
    [1, 'lick'],
    [12, 'shadow-punch'],
    [20, 'shadow-ball'],
    [32, 'phantom-force'],
  ],
  dragon: [
    [1, 'twister'],
    [12, 'dragon-breath'],
    [24, 'dragon-pulse'],
    [40, 'draco-meteor'],
  ],
  dark: [
    [1, 'bite'],
    [8, 'snarl'],
    [20, 'crunch'],
    [32, 'dark-pulse'],
  ],
  steel: [
    [1, 'metal-claw'],
    [10, 'magnet-bomb'],
    [20, 'flash-cannon'],
    [32, 'iron-head'],
  ],
  fairy: [
    [1, 'fairy-wind'],
    [8, 'disarming-voice'],
    [20, 'dazzling-gleam'],
    [32, 'moonblast'],
  ],
};

test('BR-EARLYDEPTH table structure: TYPE_TUTOR has exactly the 18 TYPE_NAMES keys, 145 rows (normal 9, others 8), ascending [level, moveId] ladders with unique move ids', () => {
  const PROTO_KEYS = ['__proto__', 'constructor', 'hasOwnProperty', 'toString', 'valueOf'];

  assert.ok(Array.isArray(TYPE_NAMES), 'TYPE_NAMES is an array');
  assert.equal(TYPE_NAMES.length, 18, `TYPE_NAMES lists exactly 18 types (got ${TYPE_NAMES.length})`);
  assert.equal(new Set(TYPE_NAMES).size, 18, 'TYPE_NAMES has no duplicate type names');
  for (const type of TYPE_NAMES) assert.ok(typeof type === 'string' && type.length > 0, `TYPE_NAMES entries are non-empty strings (got ${String(type)})`);

  const keys = Object.keys(TYPE_TUTOR);
  assert.deepEqual([...keys].sort(), [...TYPE_NAMES].sort(), 'TYPE_TUTOR own keys are exactly the 18 TYPE_NAMES');
  assert.equal(keys.length, 18, `TYPE_TUTOR exposes exactly 18 own keys (got ${keys.length})`);
  for (const protoKey of PROTO_KEYS) {
    assert.ok(!keys.includes(protoKey), `TYPE_TUTOR does not leak prototype key ${protoKey}`);
  }

  let typesChecked = 0;
  let rowsChecked = 0;
  for (const type of TYPE_NAMES) {
    assert.ok(Object.hasOwn(TYPE_TUTOR, type), `${type} is an own key of TYPE_TUTOR`);
    const rows = TYPE_TUTOR[type];
    assert.ok(Array.isArray(rows), `${type} tutor ladder is an array`);
    const seenIds = new Set();
    let prevLevel = 0;
    for (const row of rows) {
      assert.ok(Array.isArray(row), `${type} row ${JSON.stringify(row)} is an array`);
      assert.equal(row.length, 2, `${type} row ${JSON.stringify(row)} is a [level, moveId] pair`);
      const [level, moveId] = row;
      assert.ok(Number.isInteger(level) && level >= 1 && level <= 100, `${type} row ${String(moveId)} level ${String(level)} is a positive integer <= 100`);
      assert.ok(level >= prevLevel, `${type} levels are non-decreasing: ${prevLevel} then ${level} (${String(moveId)})`);
      prevLevel = level;
      assert.ok(typeof moveId === 'string' && moveId.length > 0, `${type} row id ${String(moveId)} is a non-empty string`);
      assert.ok(!seenIds.has(moveId), `${type} lists move id ${moveId} more than once`);
      seenIds.add(moveId);
      rowsChecked++;
    }
    assert.equal(rows.length, type === 'normal' ? 9 : 8, `${type} has ${type === 'normal' ? 9 : 8} rows (normal 9, every other type 8), got ${rows.length}`);
    typesChecked++;
  }

  assert.equal(typesChecked, 18, `checked all 18 types (got ${typesChecked})`);
  assert.equal(rowsChecked, 145, `TYPE_TUTOR has 145 rows (got ${rowsChecked})`);
});

test(
  'BR-EARLYDEPTH early depth: every type has at least 4 own-type damaging tutor moves at level <= 5 with power 1..80 and a damaging level-1 move with power 1..80',
  { skip: !HAS_FULL && 'data/game.json absent' },
  () => {
    const EARLY_MAX_LEVEL = 5;
    const EARLY_MAX_POWER = 80;
    const moves = data?.moves;
    assert.ok(moves && typeof moves === 'object', 'full data exposes data.moves');

    let typesChecked = 0;
    let rowsChecked = 0;
    let earlyRowsChecked = 0;
    let levelOneRowsChecked = 0;
    for (const type of TYPE_NAMES) {
      const rows = TYPE_TUTOR[type];
      assert.ok(Array.isArray(rows), `${type} tutor ladder is an array`);
      const seenIds = new Set();
      const early = [];
      const levelOne = [];
      for (const [level, moveId] of rows) {
        assert.ok(!seenIds.has(moveId), `${type} lists move id ${moveId} more than once`);
        seenIds.add(moveId);
        assert.ok(Object.hasOwn(moves, moveId), `${type} tutor move ${moveId} exists in data.moves`);
        const move = moves[moveId];
        assert.equal(move.t, type, `${type} tutor move ${moveId} has data type ${String(move.t)}`);
        rowsChecked++;
        if (level <= EARLY_MAX_LEVEL) early.push([level, moveId, move]);
        if (level === 1) levelOne.push([moveId, move]);
      }

      assert.ok(early.length >= 4, `${type} has at least 4 tutor rows at level <= ${EARLY_MAX_LEVEL} (got ${early.length})`);
      for (const [level, moveId, move] of early) {
        const where = `${type} early move ${moveId} (level ${level})`;
        assert.ok(Number.isInteger(level) && level >= 1 && level <= EARLY_MAX_LEVEL, `${where}: level is an integer in 1..${EARLY_MAX_LEVEL}`);
        assert.notEqual(move.c, 'status', `${where}: must be damaging, got c=${String(move.c)}`);
        assert.ok(typeof move.p === 'number' && Number.isFinite(move.p), `${where}: power must be numeric, got ${String(move.p)}`);
        assert.ok(move.p > 0, `${where}: power ${move.p} must be > 0`);
        assert.ok(move.p <= EARLY_MAX_POWER, `${where}: power ${move.p} exceeds early cap ${EARLY_MAX_POWER}`);
        earlyRowsChecked++;
      }

      assert.ok(levelOne.length >= 1, `${type} has at least one tutor row at level 1 (got ${levelOne.length})`);
      for (const [moveId, move] of levelOne) {
        const where = `${type} level-1 move ${moveId}`;
        assert.notEqual(move.c, 'status', `${where}: must be damaging, got c=${String(move.c)}`);
        assert.ok(typeof move.p === 'number' && Number.isFinite(move.p), `${where}: power must be numeric, got ${String(move.p)}`);
        assert.ok(move.p >= 1 && move.p <= EARLY_MAX_POWER, `${where}: power ${move.p} must be in 1..${EARLY_MAX_POWER}`);
        levelOneRowsChecked++;
      }
      typesChecked++;
    }

    assert.equal(typesChecked, 18, `checked all 18 types (got ${typesChecked})`);
    assert.equal(rowsChecked, 145, `checked all 145 tutor rows (got ${rowsChecked})`);
    assert.ok(earlyRowsChecked >= 72, `checked at least 4 early rows per type = 72 early rows (got ${earlyRowsChecked})`);
    assert.ok(levelOneRowsChecked >= 18, `checked at least one level-1 row per type = 18 level-1 rows (got ${levelOneRowsChecked})`);
  },
);

test(
  'BR-EARLYDEPTH original rows: every pre-change tutor row keeps its exact type and level, including growl at normal Lv8 and named milestone moves',
  { skip: !HAS_FULL && 'data/game.json absent' },
  () => {
    assert.deepEqual(Object.keys(OLD_ROWS).sort(), [...TYPE_NAMES].sort(), 'OLD_ROWS covers exactly the 18 canonical types');

    let typesChecked = 0;
    let oldRowsChecked = 0;
    for (const [type, oldRows] of Object.entries(OLD_ROWS)) {
      const rows = TYPE_TUTOR[type];
      assert.ok(Array.isArray(rows), `${type} tutor ladder is an array`);
      for (const [level, moveId] of oldRows) {
        const matches = rows.filter(([, rowId]) => rowId === moveId);
        assert.equal(matches.length, 1, `${type} still lists pre-change move ${moveId} exactly once (got ${matches.length})`);
        assert.equal(matches[0][0], level, `${type} pre-change move ${moveId} must stay at level ${level}, got level ${matches[0][0]}`);
        oldRowsChecked++;
      }
      typesChecked++;
    }
    assert.equal(typesChecked, 18, `checked all 18 types in OLD_ROWS (got ${typesChecked})`);
    assert.equal(oldRowsChecked, 75, `checked all 75 pre-change rows (got ${oldRowsChecked})`);

    const milestones = [
      ['normal', 1, 'tackle'],
      ['normal', 8, 'growl'],
      ['water', 8, 'bubble-beam'],
      ['water', 20, 'surf'],
      ['water', 32, 'hydro-pump'],
      ['fire', 24, 'flamethrower'],
      ['fire', 36, 'fire-blast'],
      ['dragon', 40, 'draco-meteor'],
    ];
    for (const [type, level, moveId] of milestones) {
      assert.ok(
        TYPE_TUTOR[type].some(([rowLevel, rowId]) => rowLevel === level && rowId === moveId),
        `milestone row ${type} [${level}, '${moveId}'] must be present at its original level`,
      );
    }

    const growlRow = TYPE_TUTOR.normal.find(([, moveId]) => moveId === 'growl');
    assert.ok(growlRow, 'normal still lists growl');
    assert.deepEqual([...growlRow], [8, 'growl'], "growl is still present as [8, 'growl'] on normal");
    assert.deepEqual(tutorAtLevel(['water'], 20), [[20, 'surf']], 'tutorAtLevel water L20 is surf');
    assert.deepEqual(
      tutorAtLevel(['water'], 8).map(row => row[1]),
      ['bubble-beam'],
      'tutorAtLevel water L8 is bubble-beam only',
    );
  },
);

test(
  'BR-EARLYDEPTH table/data consistency: every tutor row exists with the row type, each type teaches one implemented status move at Lv24 plus growl, all other rows are damaging',
  { skip: !HAS_FULL && 'data/game.json absent' },
  () => {
    const EARLY_MAX_LEVEL = 5;
    const moves = data?.moves;
    assert.ok(moves && typeof moves === 'object', 'full data exposes data.moves');

    let rowsChecked = 0;
    let nonEarlyRowsChecked = 0;
    const statusRows = [];
    for (const type of TYPE_NAMES) {
      let statusCount = 0;
      for (const [level, moveId] of TYPE_TUTOR[type]) {
        const where = `${type} tutor move ${moveId} (level ${level})`;
        assert.ok(Object.hasOwn(moves, moveId), `${where} exists in data.moves`);
        const move = moves[moveId];
        assert.equal(move.t, type, `${where} has data type ${String(move.t)}`);
        rowsChecked++;
        if (move.c === 'status') {
          statusRows.push([type, level, moveId]);
          statusCount++;
          assert.ok(level > EARLY_MAX_LEVEL, `${where} status rows are post-early only`);
        } else if (level > EARLY_MAX_LEVEL) {
          nonEarlyRowsChecked++;
        }
      }
      assert.equal(statusCount, type === 'normal' ? 2 : 1, `${type} has one status tutor entry (+growl for normal)`);
    }

    assert.equal(rowsChecked, 145, `checked all 145 tutor rows against data.moves (got ${rowsChecked})`);
    assert.ok(nonEarlyRowsChecked > 0, `non-early damaging check is non-vacuous (got ${nonEarlyRowsChecked})`);
    assert.equal(statusRows.length, 19, `expected 19 status rows, got ${JSON.stringify(statusRows)}`);
    assert.ok(
      statusRows.some(([type, level, moveId]) => type === 'normal' && level === 8 && moveId === 'growl'),
      'growl stays at normal Lv8',
    );
    for (const type of TYPE_NAMES) {
      const row = statusRows.find(([t, level]) => t === type && level === 24);
      assert.ok(row, `${type} has a Lv24 status tutor row`);
      assert.notEqual(row[2], 'growl');
    }
    assert.ok(Object.hasOwn(moves, 'growl'), 'growl exists in data.moves');
    assert.equal(moves.growl.c, 'status', `data.moves.growl must be a status move, got c=${String(moves.growl.c)}`);
    assert.equal(moves.growl.t, 'normal', `data.moves.growl must be a normal move, got t=${String(moves.growl.t)}`);
  },
);

test('world early depth: all 1351 full-data forms at L5/L20/L50 get 4 unique existing own-type moves with damage', { skip: !HAS_FULL }, () => {
  const forms = Object.keys(data.pokemon);
  assert.equal(forms.length, 1351, 'full pokemon form count');
  // Baseline before BR-EARLYDEPTH (old 75-row table): forms with <4 startMoves were L5=959, L20=177, L50=0. Expected now: 0/0/0.
  for (const lvl of [5, 20, 50]) {
    const w = new World(data, { seed: 7, wilds: 0 });
    let under4 = 0,
      over4 = 0,
      nonOwn = 0,
      dup = 0,
      missing = 0,
      noDamage = 0,
      totalSlots = 0;
    const shortSamples = [],
      dupSamples = [],
      missingSamples = [],
      nonOwnSamples = [],
      noDamageSamples = [];
    for (const form of forms) {
      const pk = data.pokemon[form];
      assert.ok(pk && Array.isArray(pk.t), `${form}: form data missing types array`);
      const ms = w.startMoves(form, lvl);
      const where = `${form} L${lvl} ${JSON.stringify(ms)}`;
      if (!Array.isArray(ms)) assert.fail(`${form} L${lvl}: startMoves must return an array, got ${typeof ms}`);
      if (ms.length < 4) {
        under4++;
        if (shortSamples.length < 10) shortSamples.push(`${form}(len=${ms.length})`);
      }
      if (ms.length > 4) {
        over4++;
        if (shortSamples.length < 10) shortSamples.push(`${form}(len=${ms.length})`);
      }
      if (new Set(ms).size !== ms.length) {
        dup++;
        if (dupSamples.length < 10) dupSamples.push(where);
      }
      for (const mv of ms) {
        totalSlots++;
        const m = data.moves[mv];
        if (!m) {
          missing++;
          if (missingSamples.length < 10) missingSamples.push(`${where} unknown move ${mv}`);
          continue;
        }
        if (!pk.t.includes(m.t)) {
          nonOwn++;
          if (nonOwnSamples.length < 10) nonOwnSamples.push(`${where} off-type ${mv} (${m.t}) for ${pk.t.join('/')}`);
        }
      }
      if (!ms.some(mv => data.moves[mv] && data.moves[mv].c !== 'status')) {
        noDamage++;
        if (noDamageSamples.length < 10) noDamageSamples.push(where);
      }
    }
    console.log(`early-depth world L${lvl}: forms=${forms.length} under4=${under4} nonOwn=${nonOwn} dup=${dup} missing=${missing} noDamage=${noDamage} totalSlots=${totalSlots}`);
    assert.equal(under4, 0, `L${lvl} forms with <4 moves (${under4}): ${shortSamples.join(', ')}`);
    assert.equal(over4, 0, `L${lvl} forms with >4 moves (${over4}): ${shortSamples.join(', ')}`);
    assert.equal(dup, 0, `L${lvl} forms with duplicate moves (${dup}): ${dupSamples.join(' | ')}`);
    assert.equal(missing, 0, `L${lvl} forms with unknown move ids (${missing}): ${missingSamples.join(' | ')}`);
    assert.equal(nonOwn, 0, `L${lvl} off-type move slots (${nonOwn}): ${nonOwnSamples.join(' | ')}`);
    assert.equal(noDamage, 0, `L${lvl} forms with no damaging move (${noDamage}): ${noDamageSamples.join(' | ')}`);
    assert.equal(totalSlots, 1351 * 4, `L${lvl} total move slots`);
    assert.ok(totalSlots > 0, `L${lvl} check was not vacuous`);
  }
});

test('world early depth: all 453 full-data starters at L5 get 4 unique existing own-type moves with damage', { skip: !HAS_FULL }, () => {
  const starters = starterList(data);
  assert.equal(starters.length, 453, 'starterList size');
  const w = new World(data, { seed: 7, wilds: 0 });
  let checked = 0,
    under4 = 0,
    over4 = 0,
    nonOwn = 0,
    dup = 0,
    missing = 0,
    noDamage = 0,
    totalSlots = 0;
  const shortSamples = [],
    dupSamples = [],
    missingSamples = [],
    nonOwnSamples = [],
    noDamageSamples = [];
  for (const sp of starters) {
    const form = data.species[sp].base;
    const pk = data.pokemon[form];
    assert.ok(pk && Array.isArray(pk.t), `starter ${sp}: missing base form data ${form}`);
    const ms = w.startMoves(form, 5);
    const where = `starter ${sp} (${form}) L5 ${JSON.stringify(ms)}`;
    checked++;
    if (!Array.isArray(ms)) assert.fail(`${where}: startMoves must return an array, got ${typeof ms}`);
    if (ms.length < 4) {
      under4++;
      if (shortSamples.length < 10) shortSamples.push(`${sp}/${form}(len=${ms.length})`);
    }
    if (ms.length > 4) {
      over4++;
      if (shortSamples.length < 10) shortSamples.push(`${sp}/${form}(len=${ms.length})`);
    }
    if (new Set(ms).size !== ms.length) {
      dup++;
      if (dupSamples.length < 10) dupSamples.push(where);
    }
    for (const mv of ms) {
      totalSlots++;
      const m = data.moves[mv];
      if (!m) {
        missing++;
        if (missingSamples.length < 10) missingSamples.push(`${where} unknown move ${mv}`);
        continue;
      }
      if (!pk.t.includes(m.t)) {
        nonOwn++;
        if (nonOwnSamples.length < 10) nonOwnSamples.push(`${where} off-type ${mv} (${m.t}) for ${pk.t.join('/')}`);
      }
    }
    if (!ms.some(mv => data.moves[mv] && data.moves[mv].c !== 'status')) {
      noDamage++;
      if (noDamageSamples.length < 10) noDamageSamples.push(where);
    }
  }
  console.log(`early-depth starters L5: starters=${starters.length} checked=${checked} under4=${under4} nonOwn=${nonOwn} dup=${dup} missing=${missing} noDamage=${noDamage} totalSlots=${totalSlots}`);
  assert.equal(checked, 453, 'starters checked');
  assert.equal(under4, 0, `starter L5 forms with <4 moves (${under4}): ${shortSamples.join(', ')}`);
  assert.equal(over4, 0, `starter L5 forms with >4 moves (${over4}): ${shortSamples.join(', ')}`);
  assert.equal(dup, 0, `starter L5 forms with duplicate moves (${dup}): ${dupSamples.join(' | ')}`);
  assert.equal(missing, 0, `starter L5 forms with unknown move ids (${missing}): ${missingSamples.join(' | ')}`);
  assert.equal(nonOwn, 0, `starter L5 off-type move slots (${nonOwn}): ${nonOwnSamples.join(' | ')}`);
  assert.equal(noDamage, 0, `starter L5 forms with no damaging move (${noDamage}): ${noDamageSamples.join(' | ')}`);
  assert.equal(totalSlots, 453 * 4, 'starter move slots');
  assert.ok(totalSlots > 0, 'starter check was not vacuous');
});

test('world early depth: full-data typePool(pk, lvl) returns >=4 unique existing own-type moves for every form at L5/L20/L50', { skip: !HAS_FULL }, () => {
  const w = new World(data, { seed: 7, wilds: 0 });
  // typePool takes the pokemon DATA OBJECT, not a form id string. Guards: null / non-array types return [] without throwing.
  assert.deepEqual(w.typePool(null, 5), [], 'typePool(null, 5) returns []');
  assert.deepEqual(w.typePool(undefined, 5), [], 'typePool(undefined, 5) returns []');
  assert.deepEqual(w.typePool({ t: 'fire', m: [] }, 5), [], 'typePool with non-array types returns []');
  const forms = Object.keys(data.pokemon);
  let checked = 0,
    shortAt5 = 0,
    shortAt20 = 0,
    shortAt50 = 0,
    nonArray = 0,
    dup = 0,
    missing = 0,
    nonOwn = 0,
    poolSlots5 = 0;
  const shortSamples = [],
    nonArraySamples = [],
    dupSamples = [],
    missingSamples = [],
    nonOwnSamples = [];
  for (const form of forms) {
    const pk = data.pokemon[form];
    assert.ok(pk && Array.isArray(pk.t), `${form}: form data missing types array`);
    for (const lvl of [5, 20, 50]) {
      const pool = w.typePool(pk, lvl);
      const where = `typePool ${form} L${lvl}`;
      if (!Array.isArray(pool)) {
        nonArray++;
        if (nonArraySamples.length < 10) nonArraySamples.push(`${where} returned ${typeof pool}`);
        continue;
      }
      if (lvl === 5) poolSlots5 += pool.length;
      if (pool.length < 4) {
        if (lvl === 5) shortAt5++;
        else if (lvl === 20) shortAt20++;
        else shortAt50++;
        if (shortSamples.length < 10) shortSamples.push(`${form}@L${lvl}(len=${pool.length})`);
      }
      if (new Set(pool).size !== pool.length) {
        dup++;
        if (dupSamples.length < 10) dupSamples.push(`${where} ${JSON.stringify(pool)}`);
      }
      for (const mv of pool) {
        const m = data.moves[mv];
        if (!m) {
          missing++;
          if (missingSamples.length < 10) missingSamples.push(`${where} unknown move ${mv}`);
          continue;
        }
        if (!pk.t.includes(m.t)) {
          nonOwn++;
          if (nonOwnSamples.length < 10) nonOwnSamples.push(`${where} off-type ${mv} (${m.t}) for ${pk.t.join('/')}`);
        }
      }
    }
    checked++;
  }
  console.log(
    `early-depth typePool: forms=${checked} shortAt5=${shortAt5} shortAt20=${shortAt20} shortAt50=${shortAt50} nonOwn=${nonOwn} dup=${dup} missing=${missing} nonArray=${nonArray} poolSlots5=${poolSlots5}`,
  );
  assert.equal(checked, 1351, 'forms checked');
  assert.equal(nonArray, 0, `typePool non-array results (${nonArray}): ${nonArraySamples.join(' | ')}`);
  assert.equal(shortAt5, 0, `typePool length <4 at L5 (${shortAt5}): ${shortSamples.join(', ')}`);
  assert.equal(shortAt20, 0, `typePool length <4 at L20 (${shortAt20}): ${shortSamples.join(', ')}`);
  assert.equal(shortAt50, 0, `typePool length <4 at L50 (${shortAt50}): ${shortSamples.join(', ')}`);
  assert.equal(dup, 0, `typePool duplicate move ids (${dup}): ${dupSamples.join(' | ')}`);
  assert.equal(missing, 0, `typePool unknown move ids (${missing}): ${missingSamples.join(' | ')}`);
  assert.equal(nonOwn, 0, `typePool off-type moves (${nonOwn}): ${nonOwnSamples.join(' | ')}`);
  assert.ok(poolSlots5 > 0, 'typePool check was not vacuous');
});

test('fixture fallback: every fixture form at L5/L20/L50 returns valid moves and own-type typePool without product internals', () => {
  const forms = Object.keys(fixture.pokemon);
  assert.ok(forms.length >= 70, `fixture forms ${forms.length}`);
  const w = fresh(fixture);
  const levels = [5, 20, 50];
  const pool4 = { 5: 0, 20: 0, 50: 0 };
  const ownSets = { 5: 0, 20: 0, 50: 0 };
  let ownDmgForms = 0,
    totalSets = 0;
  // Independent oracle from fixture data + TYPE_TUTOR only: any own-type damaging move reachable at any level.
  const hasAnyOwnDamage = pk => {
    const types = Array.isArray(pk.t) ? pk.t : [];
    for (const entry of Array.isArray(pk.m) ? pk.m : []) {
      if (!Array.isArray(entry)) continue;
      const m = fixture.moves[entry[1]];
      if (m && m.c !== 'status' && types.includes(m.t)) return true;
    }
    for (const t of types) {
      const rows = Object.hasOwn(TYPE_TUTOR, t) ? TYPE_TUTOR[t] : [];
      for (const [, mv] of rows) {
        const m = fixture.moves[mv];
        if (m && m.c !== 'status' && types.includes(m.t)) return true;
      }
    }
    return false;
  };
  for (const form of forms) {
    const pk = fixture.pokemon[form];
    assert.ok(pk && Array.isArray(pk.t) && Array.isArray(pk.m), `fixture ${form}: expected t and m arrays`);
    const ownDamageAvailable = hasAnyOwnDamage(pk);
    if (ownDamageAvailable) ownDmgForms++;
    for (const lvl of levels) {
      const ms = w.startMoves(form, lvl);
      const where = `fixture ${form} L${lvl}: ${JSON.stringify(ms)}`;
      totalSets++;
      assert.ok(Array.isArray(ms), `${where} must be an array`);
      assert.ok(ms.length >= 1 && ms.length <= 4, `${where} length ${ms.length} outside 1..4`);
      assert.equal(new Set(ms).size, ms.length, `${where} duplicates`);
      let allOwn = true;
      for (const mv of ms) {
        assert.equal(typeof mv, 'string', `${where} move id must be a string`);
        const m = fixture.moves[mv];
        assert.ok(m, `${where} unknown move ${mv}`);
        if (!pk.t.includes(m.t)) allOwn = false;
      }
      assert.ok(
        ms.some(mv => fixture.moves[mv] && fixture.moves[mv].c !== 'status'),
        `${where} has no damaging move`,
      );
      if (allOwn) ownSets[lvl]++;
      if (ownDamageAvailable) {
        for (const mv of ms) {
          const m = fixture.moves[mv];
          assert.ok(pk.t.includes(m.t), `${where} off-type ${mv} (${m.t}) for ${pk.t.join('/')} while own-type damage is available`);
        }
      }
      const pool = w.typePool(pk, lvl);
      const poolWhere = `typePool fixture ${form} L${lvl}`;
      assert.ok(Array.isArray(pool), `${poolWhere} must be an array`);
      for (const mv of pool) {
        const m = fixture.moves[mv];
        assert.ok(m, `${poolWhere} unknown move ${mv}`);
        assert.ok(pk.t.includes(m.t), `${poolWhere} off-type ${mv} (${m.t}) for ${pk.t.join('/')}`);
      }
      if (pool.length >= 4) {
        pool4[lvl]++;
        if (ownDamageAvailable) assert.equal(ms.length, 4, `${where} expected 4 moves because typePool has ${pool.length} own-type moves`);
      }
    }
  }
  console.log(
    `early-depth fixture: forms=${forms.length} pool>=4 L5=${pool4[5]} L20=${pool4[20]} L50=${pool4[50]} ownTypeSets L5=${ownSets[5]} L20=${ownSets[20]} L50=${ownSets[50]} formsWithOwnDamage=${ownDmgForms} sets=${totalSets}`,
  );
  assert.equal(totalSets, forms.length * levels.length, 'fixture sets checked');
  assert.ok(ownDmgForms > 0, 'fixture own-type damaging availability oracle was vacuous');
  assert.ok(pool4[5] > 0, 'fixture forms with typePool >=4 at L5 was vacuous');
  // Old 75-row table gave pool>=4 counts L5=18, L20=57, L50=70; the expanded table keeps or raises these (measured 32/64/70).
  assert.ok(pool4[5] >= 18, `fixture pool>=4 at L5 regressed below previous 18: ${pool4[5]}`);
  assert.ok(pool4[20] >= 57, `fixture pool>=4 at L20 regressed below previous 57: ${pool4[20]}`);
  assert.ok(pool4[50] >= 70, `fixture pool>=4 at L50 regressed below previous 70: ${pool4[50]}`);
  assert.deepEqual(w.typePool(null, 5), [], 'fixture typePool(null, 5) returns []');
  assert.deepEqual(w.typePool(undefined, 5), [], 'fixture typePool(undefined, 5) returns []');
  assert.deepEqual(w.startMoves('no-such-form', 5), [], 'unknown form returns []');
  assert.deepEqual(w.startMoves(undefined, 5), [], 'undefined form returns []');
});

const PROG_PREFERRED = ['charmander', 'squirtle', 'bulbasaur', 'pikachu', 'pidgey', 'rattata', 'eevee', 'gastly', 'dratini', 'magikarp', 'abra'];
// Full data guarantees 4 own-type moves at every early level; the fixture only carries a subset of moves, so exact depth is gated.
const PROG_EXACT4 = HAS_FULL;

/**
 * Assert a player's moveset is a legal own-type set for its current form (1..4 unique known own-type moves, at least one damaging,
 * no pending prompt, cd length 4). When `exact4` is true the set must hold exactly 4 moves.
 */
function progCheckSet(d, p, where, exact4) {
  const pk = d.pokemon[p.form];
  assert.ok(pk, `${where}: unknown form ${p.form}`);
  assert.ok(Array.isArray(p.moves), `${where}: moves is not an array: ${JSON.stringify(p.moves)}`);
  assert.ok(p.moves.length >= 1 && p.moves.length <= 4, `${where}: set length ${p.moves.length} (${JSON.stringify(p.moves)})`);
  if (exact4) assert.equal(p.moves.length, 4, `${where}: expected 4 own-type moves, got ${p.moves.length} (${JSON.stringify(p.moves)})`);
  assert.equal(new Set(p.moves).size, p.moves.length, `${where}: duplicate moves ${JSON.stringify(p.moves)}`);
  assert.ok(Array.isArray(p.types), `${where}: p.types missing`);
  assert.deepEqual(p.types, pk.t, `${where}: p.types stale for form ${p.form}`);
  let damaging = 0;
  for (const mv of p.moves) {
    assert.equal(typeof mv, 'string', `${where}: move id type ${typeof mv}`);
    const m = d.moves[mv];
    assert.ok(m, `${where}: unknown move id ${JSON.stringify(mv)}`);
    assert.ok(pk.t.includes(m.t), `${where}: off-type ${mv} (${m.t}) for ${p.form} (${pk.t.join('/')})`);
    assert.ok(p.types.includes(m.t), `${where}: off-type ${mv} (${m.t}) for player types ${p.types.join('/')}`);
    if (m.c !== 'status') damaging++;
  }
  assert.ok(damaging >= 1, `${where}: set ${JSON.stringify(p.moves)} has no damaging move`);
  assert.equal(p.pending, null, `${where}: pending prompt ${JSON.stringify(p.pending)}`);
  assert.ok(Array.isArray(p.cd), `${where}: cd is not an array`);
  assert.equal(p.cd.length, 4, `${where}: cd length ${p.cd.length}`);
}

/** First starter in `d` whose species data has a level-up evolution whose target species and base form both exist. */
function progLevelEvoStarter(d) {
  for (const sp of starterList(d)) {
    const s = d.species[sp];
    const evo = Array.isArray(s.evo) ? s.evo.find(e => e.lvl && d.species[e.to] && d.pokemon[d.species[e.to].base]) : null;
    if (evo) return sp;
  }
  return null;
}

/**
 * Pick a starter evolution that changes the Pokemon's typing for dataset `d`.
 * 1) Prefer a real starter evolution entry (item evolutions first, then disjoint typings); full data yields eevee -> vaporeon.
 * 2) Fallback for datasets without one (the fixture): any starter evolved directly into a disjoint-type species present in data.
 */
function progFindTypeChange(w, d) {
  const starters = starterList(d);
  const typesOf = form => (d.pokemon[form] && Array.isArray(d.pokemon[form].t) ? d.pokemon[form].t : []);
  const disjoint = (a, b) => a.length > 0 && b.length > 0 && a.every(t => !b.includes(t));
  const hasOwnDamage = (form, lvl) => {
    const pk = d.pokemon[form];
    if (!pk) return false;
    return w.typePool(pk, lvl).some(mv => d.moves[mv] && d.moves[mv].c !== 'status');
  };
  const natural = [];
  for (const sp of starters) {
    const s = d.species[sp];
    const fromTypes = typesOf(s.base);
    if (!hasOwnDamage(s.base, 5)) continue;
    for (const e of Array.isArray(s.evo) ? s.evo : []) {
      const ts = e && e.to ? d.species[e.to] : null;
      const targetBase = ts && ts.base;
      const targetPk = targetBase ? d.pokemon[targetBase] : null;
      if (!targetPk) continue;
      const toTypes = typesOf(targetBase);
      const changed = fromTypes.length !== toTypes.length || fromTypes.some(t => !toTypes.includes(t));
      if (!changed || !hasOwnDamage(targetBase, 5)) continue;
      natural.push({ sourceSp: sp, targetSp: e.to, item: !!e.item, disjoint: disjoint(fromTypes, toTypes), natural: true });
    }
  }
  natural.sort((a, b) => Number(b.item) - Number(a.item) || Number(b.disjoint) - Number(a.disjoint));
  if (natural.length) return natural[0];
  for (const sp of starters) {
    const s = d.species[sp];
    const fromTypes = typesOf(s.base);
    if (!hasOwnDamage(s.base, 5)) continue;
    for (const targetSp of Object.keys(d.species)) {
      const ts = d.species[targetSp];
      const targetBase = ts && ts.base;
      const targetPk = targetBase ? d.pokemon[targetBase] : null;
      if (!targetPk || !disjoint(fromTypes, typesOf(targetBase))) continue;
      if (!hasOwnDamage(targetBase, 5)) continue;
      return { sourceSp: sp, targetSp, item: false, disjoint: true, natural: false };
    }
  }
  return null;
}

test('progression: addPlayer at Lv 5 and level-ups to Lv 10 and Lv 20 keep legal own-type sets (4 deep on full data)', () => {
  const starters = starterList(data);
  const picks = PROG_PREFERRED.filter(sp => starters.includes(sp));
  assert.ok(picks.length >= 4, `expected at least 4 preferred starters in this dataset, got ${picks.length} (${picks.join(', ')})`);
  let checked = 0;
  let evolved = 0;
  for (const sp of picks) {
    const w = fresh(data, 777);
    const p = w.addPlayer('t', sp, { lvl: 5 });
    const trace = [];
    const snap = step => trace.push({ step, sp: p.sp, form: p.form, lvl: p.lvl, moves: p.moves.slice(), cdLen: p.cd.length });

    assert.equal(p.sp, sp, `${sp}: addPlayer changed the requested starter to ${p.sp}`);
    assert.equal(p.lvl, 5, `${sp}: addPlayer should start at Lv 5, got L${p.lvl}`);
    progCheckSet(data, p, `${sp} L5 (${p.form})`, PROG_EXACT4);
    snap('L5');

    const to10 = w.expAt(p.sp, 10) - p.exp;
    assert.ok(to10 > 0, `${sp}: exp to Lv 10 must be positive, got ${to10}`);
    w.gain(p, to10);
    assert.equal(p.lvl, 10, `${sp}: expected Lv 10 after gain, got L${p.lvl} (sp=${p.sp})`);
    progCheckSet(data, p, `${sp} L10 (${p.form})`, PROG_EXACT4);
    snap('L10');

    const to20 = w.expAt(p.sp, 20) - p.exp;
    assert.ok(to20 > 0, `${sp}: exp to Lv 20 must be positive, got ${to20}`);
    w.gain(p, to20);
    assert.equal(p.lvl, 20, `${sp}: expected Lv 20 after gain, got L${p.lvl} (sp=${p.sp})`);
    progCheckSet(data, p, `${sp} L20 (${p.form})`, PROG_EXACT4);
    snap('L20');

    assert.equal(trace.length, 3, `${sp}: expected 3 captured steps, got ${trace.length}`);
    for (const row of trace) assert.equal(row.cdLen, 4, `${sp} ${row.step} (${row.form}): cd length ${row.cdLen}`);
    if (p.sp !== sp) evolved++;
    checked++;
  }
  assert.equal(checked, picks.length, `progression check covered ${checked}/${picks.length} picks`);
  assert.ok(evolved >= 1, 'expected at least one pick to evolve by Lv 20 and stay legal on the evolved form');
});

test('evolution: Charmander line and a type-changing evolution keep legal own-type sets (4 deep on full data)', () => {
  let evoChecks = 0;

  const hasCharmanderLine =
    !!data.species.charmander &&
    !!data.species.charmeleon &&
    !!data.species.charizard &&
    !!data.pokemon[data.species.charmander.base] &&
    !!data.pokemon[data.species.charmeleon.base] &&
    !!data.pokemon[data.species.charizard.base] &&
    (Array.isArray(data.species.charmander.evo) ? data.species.charmander.evo : []).some(e => e.lvl === 16 && e.to === 'charmeleon') &&
    (Array.isArray(data.species.charmeleon.evo) ? data.species.charmeleon.evo : []).some(e => e.lvl === 36 && e.to === 'charizard');

  if (hasCharmanderLine) {
    const w = fresh(data, 5);
    const p = w.addPlayer('t', 'charmander', { lvl: 5 });
    assert.equal(p.sp, 'charmander', `addPlayer changed charmander to ${p.sp}`);
    assert.equal(p.lvl, 5, `charmander start level ${p.lvl}`);
    progCheckSet(data, p, 'charmander L5', PROG_EXACT4);

    const to16 = w.expAt('charmander', 16) - p.exp;
    assert.ok(to16 > 0, `charmander exp to L16 must be positive, got ${to16}`);
    w.gain(p, to16);
    assert.equal(p.lvl, 16, `charmander expected L16 after gain, got L${p.lvl}`);
    assert.equal(p.sp, 'charmeleon', `charmander should evolve to charmeleon at L16, got ${p.sp}`);
    progCheckSet(data, p, `charmeleon L16 (${p.form})`, PROG_EXACT4);
    evoChecks++;

    const to36 = w.expAt(p.sp, 36) - p.exp;
    assert.ok(to36 > 0, `charmeleon exp to L36 must be positive, got ${to36}`);
    w.gain(p, to36);
    assert.equal(p.lvl, 36, `charmeleon expected L36 after gain, got L${p.lvl}`);
    assert.equal(p.sp, 'charizard', `charmeleon should evolve to charizard at L36, got ${p.sp}`);
    progCheckSet(data, p, `charizard L36 (${p.form})`, PROG_EXACT4);
    evoChecks++;
  } else {
    const lvlSp = progLevelEvoStarter(data);
    assert.ok(lvlSp, 'dataset has neither the charmander line nor a starter with a level-up evolution');
    const w = fresh(data, 5);
    const p = w.addPlayer('t', lvlSp, { lvl: 5 });
    progCheckSet(data, p, `${lvlSp} L5`, PROG_EXACT4);
    const evo = data.species[lvlSp].evo.find(e => e.lvl && data.species[e.to] && data.pokemon[data.species[e.to].base]);
    assert.ok(evo, `${lvlSp}: expected a level-up evo with data, got ${JSON.stringify(data.species[lvlSp].evo)}`);
    w.gain(p, w.expAt(p.sp, evo.lvl) - p.exp);
    assert.ok(p.lvl >= evo.lvl, `${lvlSp}: expected at least L${evo.lvl}, got L${p.lvl}`);
    assert.equal(p.sp, evo.to, `${lvlSp} should evolve to ${evo.to}, got ${p.sp}`);
    progCheckSet(data, p, `${evo.to} L${p.lvl} (${p.form})`, PROG_EXACT4);
    evoChecks++;
  }

  const probe = fresh(data, 9);
  const plan = progFindTypeChange(probe, data);
  assert.ok(plan, 'no type-changing evolution available in this dataset');
  if (HAS_FULL) {
    assert.equal(plan.natural, true, 'full data should expose a natural starter typing-change evolution');
    assert.equal(plan.sourceSp, 'eevee', `full-data type-change source ${plan.sourceSp}`);
    assert.equal(plan.targetSp, 'vaporeon', `full-data type-change target ${plan.targetSp}`);
  }
  const w = fresh(data, 9);
  const p = w.addPlayer('t', plan.sourceSp, { lvl: 5 });
  assert.equal(p.sp, plan.sourceSp, `${plan.sourceSp}: addPlayer changed the starter to ${p.sp}`);
  progCheckSet(data, p, `${plan.sourceSp} L5 before evolve`, PROG_EXACT4);
  const preTypes = p.types.slice();
  const preMoves = p.moves.slice();
  w.evolve(p, plan.targetSp);
  assert.equal(p.sp, plan.targetSp, `evolve should set species to ${plan.targetSp}, got ${p.sp}`);
  assert.equal(p.form, data.species[plan.targetSp].base, `evolve should set form to ${data.species[plan.targetSp].base}, got ${p.form}`);
  const targetPk = data.pokemon[p.form];
  assert.ok(targetPk, `evolved form ${p.form} missing from pokemon data`);
  assert.deepEqual(p.types, targetPk.t, `evolved p.types for ${p.form}`);
  progCheckSet(data, p, `${plan.sourceSp}->${plan.targetSp} (${p.form}) L${p.lvl}`, PROG_EXACT4);
  for (const mv of p.moves) {
    const m = data.moves[mv];
    assert.ok(m, `${plan.sourceSp}->${plan.targetSp}: unknown move ${mv}`);
    assert.ok(targetPk.t.includes(m.t), `${plan.sourceSp}->${plan.targetSp}: off-type ${mv} (${m.t}) for ${targetPk.t.join('/')}`);
    if (plan.disjoint) assert.equal(preTypes.includes(m.t), false, `${plan.sourceSp}->${plan.targetSp}: pre-evolution type ${m.t} move ${mv} survived`);
  }
  if (HAS_FULL && plan.targetSp === 'vaporeon') {
    for (const mv of p.moves) assert.equal(data.moves[mv].t, 'water', `vaporeon move ${mv} must be water, got ${data.moves[mv].t}`);
    assert.equal(
      preMoves.some(mv => p.moves.includes(mv)),
      false,
      'Eevee normal-type moves must not carry over to Vaporeon',
    );
  }
  evoChecks++;
  assert.ok(evoChecks >= 1, 'at least one evolution was checked');
});

test('purity: startMoves and typePool draw no RNG (same-seed worlds stay identical after extra helper calls)', () => {
  const w1 = fresh(data, 4242);
  const w2 = fresh(data, 4242);
  const forms = Object.keys(data.pokemon).slice(0, 12);
  assert.ok(forms.length > 0, 'expected pokemon forms for the purity probe');
  // Direct draw counter: neither helper may touch the seeded PRNG while building pools or sets.
  const origRand = w2.rand;
  let draws = 0;
  w2.rand = () => {
    draws++;
    return origRand();
  };
  for (let i = 0; i < 50; i++) {
    for (const lvl of [5, 20, 50]) {
      for (const form of forms) {
        w2.startMoves(form, lvl);
        w2.typePool(data.pokemon[form], lvl);
      }
    }
  }
  w2.rand = origRand;
  assert.equal(draws, 0, `startMoves/typePool drew ${draws} PRNG values during 1800 helper calls`);
  const starters = starterList(data);
  const spA = starters.includes('charmander') ? 'charmander' : starters[0];
  assert.ok(spA && data.species[spA] && data.pokemon[data.species[spA].base], `expected a starter species for the purity probe, got ${spA}`);
  const p1 = w1.addPlayer('a', spA, { lvl: 5 });
  const p2 = w2.addPlayer('a', spA, { lvl: 5 });
  assert.deepEqual(p1.moves, p2.moves, 'startMoves/typePool consumed RNG (moves)');
  assert.deepEqual(p1.iv, p2.iv, 'startMoves/typePool consumed RNG (iv)');
  assert.equal(p1.nat, p2.nat, 'startMoves/typePool consumed RNG (nat)');
  assert.equal(p1.shiny, p2.shiny, 'startMoves/typePool consumed RNG (shiny)');
  assert.deepEqual([p1.x, p1.y], [p2.x, p2.y], 'startMoves/typePool consumed RNG (spawn position)');
  assert.deepEqual(p1.types, p2.types, 'startMoves/typePool changed the player types');
  const hash1 = crypto
    .createHash('sha256')
    .update(JSON.stringify([w1.snapshot(), w1.mine(p1)]))
    .digest('hex');
  const hash2 = crypto
    .createHash('sha256')
    .update(JSON.stringify([w2.snapshot(), w2.mine(p2)]))
    .digest('hex');
  assert.equal(hash1, hash2, `same-seed worlds diverged after pure helper calls on w2: ${hash1} vs ${hash2}`);
  // Draw once from each PRNG in lockstep so both streams are compared at the same position.
  const draw1 = w1.rand();
  const draw2 = w2.rand();
  assert.equal(Number.isFinite(draw1), true, `seeded RNG draw must be finite, got ${draw1}`);
  assert.equal(draw1, draw2, 'next RNG draw equal after pure helper calls');
  assert.equal(w1.rand(), w2.rand(), 'RNG streams stay aligned after pure helper calls');
});

test('determinism: same-seed builds produce identical snapshot/mine/moves hash; a different seed differs', () => {
  const starters = starterList(data);
  assert.ok(starters.length >= 3, `expected at least 3 starters for the deterministic build, got ${starters.length}`);
  const [spA, spB, spC] = starters;
  const build = seed => {
    const w = fresh(data, seed);
    const a = w.addPlayer('a', spA, { lvl: 5 });
    const b = w.addPlayer('b', spB, { lvl: 20 });
    const c = w.addPlayer('c', spC, { lvl: 50 });
    const ps = [a, b, c];
    const body = JSON.stringify([w.snapshot(), ps.map(p => w.mine(p)), ps.map(p => p.moves), w.rand()]);
    return crypto.createHash('sha256').update(body).digest('hex');
  };
  const first = build(20261219);
  const second = build(20261219);
  const other = build(20261220);
  assert.equal(first, second, `same-seed builds differ: ${first} vs ${second}`);
  assert.notEqual(first, other, `different seeds produced the same build hash: ${first}`);
});

test('stateless helpers: startMoves and typePool repeat identically across calls and worlds and return fresh arrays', () => {
  const forms = Object.keys(data.pokemon);
  assert.ok(forms.length > 0, 'expected pokemon forms for stateless helper checks');
  const pickedForms = [...new Set([0, Math.floor(forms.length / 3), Math.floor((2 * forms.length) / 3), forms.length - 1].map(i => forms[i]))];
  const w1 = fresh(data, 11);
  const w2 = fresh(data, 11);
  const tableBefore = JSON.stringify(TYPE_TUTOR);
  let checks = 0;
  for (const form of pickedForms) {
    const pk = data.pokemon[form];
    for (const lvl of [5, 20, 50]) {
      const ms1 = w1.startMoves(form, lvl);
      const ms2 = w1.startMoves(form, lvl);
      const ms3 = w2.startMoves(form, lvl);
      assert.ok(Array.isArray(ms1) && ms1.length >= 1 && ms1.length <= 4, `${form} L${lvl}: startMoves set ${JSON.stringify(ms1)}`);
      assert.deepEqual(ms2, ms1, `${form} L${lvl}: repeated startMoves call differs`);
      assert.deepEqual(ms3, ms1, `${form} L${lvl}: startMoves differs on a second world`);
      const msSnap = ms1.slice();
      ms1.push('__mutated__');
      ms1.reverse();
      assert.deepEqual(w1.startMoves(form, lvl), msSnap, `${form} L${lvl}: mutating a returned startMoves array leaked into later calls`);

      const tp1 = w1.typePool(pk, lvl);
      const tp2 = w1.typePool(pk, lvl);
      const tp3 = w2.typePool(pk, lvl);
      assert.ok(Array.isArray(tp1), `${form} L${lvl}: typePool must return an array`);
      assert.deepEqual(tp2, tp1, `${form} L${lvl}: repeated typePool call differs`);
      assert.deepEqual(tp3, tp1, `${form} L${lvl}: typePool differs on a second world`);
      const tpSnap = tp1.slice();
      tp1.push('__mutated__');
      tp1.reverse();
      assert.deepEqual(w1.typePool(pk, lvl), tpSnap, `${form} L${lvl}: mutating a returned typePool array leaked into later calls`);
      checks++;
    }
  }
  assert.ok(checks > 0, 'stateless helper checks ran at least once');
  assert.equal(JSON.stringify(TYPE_TUTOR), tableBefore, 'TYPE_TUTOR table was mutated by startMoves/typePool');
});
