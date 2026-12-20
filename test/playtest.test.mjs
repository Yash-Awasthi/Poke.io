// BR-FUN (user_requirement.md item 6): deterministic play-feel harness tests for tools/playtest.mjs.
// Same seed -> byte-identical metrics JSON + digest, finite ratio-bounded metrics, duel/mechanism counters,
// starter sampling caps, parseArgs validation, flat-spot register, static randomness/clock guards and a
// wall-time-free digest. Fixture data always runs; full-data checks run only when data/game.json exists.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { starterList } from '../shared/world/util.js';
import { DEFAULT_SEED, DEFAULT_TICKS, DT, SCENARIOS, SCENARIO_NAMES, digest, parseArgs, runScenario, scenarioSeed } from '../tools/playtest.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE_URL = new URL('./fixtures/game.fixture.json', import.meta.url);
const FULL_URL = new URL('../data/game.json', import.meta.url);
const FULL = fs.existsSync(FULL_URL) ? JSON.parse(fs.readFileSync(FULL_URL, 'utf8')) : null;
const fixture = JSON.parse(fs.readFileSync(FIXTURE_URL, 'utf8'));

const AUDIT_PATH = path.join(ROOT, 'docs', 'loop', 'designs', 'play-feel-audit.md');
const PLAN_PATH = path.join(ROOT, 'plan.md');
const PLAYTEST_PATH = path.join(ROOT, 'tools', 'playtest.mjs');

const REQUIRED_KEYS = [
  'scenario',
  'seed',
  'dt',
  'ticks',
  'ttd',
  'ttk',
  'timeToFirstLevel',
  'casts',
  'assistShots',
  'assistCasts',
  'hits',
  'hitsIncoming',
  'assistHits',
  'ownHits',
  'hitRate',
  'hitRateWithAssist',
  'hitRateWithoutAssist',
  'capShare',
  'capShareIncoming',
  'slotEntropy',
  'slotsUsed',
  'allCdShare',
  'topSlotShare',
  'partnerShare',
  'benchBlastShare',
  'hotShare',
  'hpLeft',
  'deaths',
  'busyFraction',
  'paralysisTicks',
  'interruptions',
  'statusesApplied',
  'statusesCleansed',
  'expStart',
  'expEnd',
  'lvlStart',
  'lvlEnd',
  'expRate',
  'kos',
  'duels',
  'mechanism',
  'budgetHits',
  'tickCapHit',
];
const INT_KEYS = [
  'seed',
  'ticks',
  'casts',
  'assistShots',
  'assistCasts',
  'hits',
  'hitsIncoming',
  'assistHits',
  'ownHits',
  'slotsUsed',
  'deaths',
  'paralysisTicks',
  'interruptions',
  'statusesApplied',
  'statusesCleansed',
  'kos',
  'budgetHits',
  'lvlStart',
  'lvlEnd',
];
const RATIO_KEYS = [
  'hitRate',
  'hitRateWithAssist',
  'hitRateWithoutAssist',
  'capShare',
  'capShareIncoming',
  'allCdShare',
  'topSlotShare',
  'partnerShare',
  'benchBlastShare',
  'hotShare',
  'hpLeft',
  'busyFraction',
];
const DUEL_KEYS = ['starts', 'wins', 'timeouts', 'leash', 'lost', 'gone', 'interruptions'];
const MECH_KEYS = ['assist', 'healCasts', 'duelStarts', 'ko', 'lvl', 'envReactions', 'signatureCasts', 'bondTierUps', 'swaps', 'rolls', 'zonesEnv', 'catchFx', 'feed'];

// Memoized sync runner: every scenario/seed/opts combination runs once for the whole file.
const cache = new Map();
const run = (data, name, opts) => {
  const key = (data === FULL ? 'full|' : 'fixture|') + name + '|' + JSON.stringify(opts);
  if (!cache.has(key)) cache.set(key, runScenario(data, name, opts));
  return cache.get(key);
};

const assertNonNegInts = (obj, keys, label) => {
  for (const k of keys) {
    assert.ok(Object.hasOwn(obj, k), `${label}.${k} exists`);
    assert.ok(Number.isInteger(obj[k]) && obj[k] >= 0, `${label}.${k} is a non-negative integer (${obj[k]})`);
  }
};

test('playtest: same seed twice gives byte-identical metrics JSON and digest for solo and party', () => {
  const soloOpts = { seed: DEFAULT_SEED, ticks: 60 };
  const soloA = run(fixture, 'solo', soloOpts);
  const soloB = runScenario(fixture, 'solo', soloOpts);
  assert.equal(JSON.stringify(soloB), JSON.stringify(soloA), 'solo JSON is byte-identical across two runs');
  assert.equal(digest(soloB), digest(soloA), 'solo digest is identical across two runs');
  assert.equal(digest(soloA), digest(JSON.parse(JSON.stringify(soloA))), 'digest survives a JSON round-trip');

  const partyOpts = { seed: DEFAULT_SEED, ticks: 100 };
  const partyA = run(fixture, 'party', partyOpts);
  const partyB = runScenario(fixture, 'party', partyOpts);
  assert.equal(JSON.stringify(partyB), JSON.stringify(partyA), 'party JSON is byte-identical across two runs');
  assert.equal(digest(partyB), digest(partyA), 'party digest is identical across two runs');

  assert.notEqual(digest(soloA), digest(partyA), 'different scenarios produce different digests');
  assert.notEqual(digest({ ...soloA, seed: soloA.seed + 1 }), digest(soloA), 'digest is sensitive to metric values');
  assert.equal(soloA.seed, scenarioSeed(DEFAULT_SEED, 0));
  assert.equal(partyA.seed, scenarioSeed(DEFAULT_SEED, 3));
  assert.equal(soloA.dt, DT);
  assert.equal(partyA.dt, DT);
});

test('playtest: solo 60 s emits every required metric key as a finite number with ratios in [0,1]', () => {
  // 100 ticks (5 s at dt 0.05) keeps the solo run active while staying cheap for CI. F2 labeled roll streams
  // re-baselined this seed: solo now faints at tick 118 (casts 4, hits 5, deaths 1), so 120 ticks no longer hits the cap.
  const m = run(fixture, 'solo', { seed: DEFAULT_SEED, ticks: 100 });
  for (const k of REQUIRED_KEYS) assert.ok(Object.hasOwn(m, k), `metrics owns key ${k}`);
  const nonNumeric = new Set(['scenario', 'duels', 'mechanism', 'tickCapHit']);
  for (const k of REQUIRED_KEYS) {
    if (!nonNumeric.has(k)) assert.ok(Number.isFinite(m[k]), `${k} is a finite number (${m[k]})`);
  }
  assert.equal(m.scenario, 'solo');
  assert.equal(m.seed, scenarioSeed(DEFAULT_SEED, 0));
  assert.equal(m.dt, DT);
  assert.equal(m.ticks, 100);
  assert.equal(m.tickCapHit, true, 'solo ran to its tick limit without a stopWhen');
  assertNonNegInts(m, INT_KEYS, 'metrics');
  for (const k of ['ttd', 'ttk', 'timeToFirstLevel']) assert.ok(m[k] >= -1, `${k} is -1 or a non-negative time (${m[k]})`);
  // hitRate = hits / casts counts own damage events per own cast; one cast can land several damage events
  // (multi-hit or multi-target moves), so the hit-rate keys are non-negative but not bounded by 1. Pin the
  // [0,1] bound on the other ratios and assert hitRate equals hits / casts rounded to 6 decimals.
  for (const k of RATIO_KEYS.filter(k => !['hitRate', 'hitRateWithAssist', 'hitRateWithoutAssist'].includes(k))) {
    assert.ok(m[k] >= 0 && m[k] <= 1, `${k} is in [0,1] (${m[k]})`);
  }
  for (const k of ['hitRate', 'hitRateWithAssist', 'hitRateWithoutAssist']) assert.ok(Number.isFinite(m[k]) && m[k] >= 0, `${k} is non-negative (${m[k]})`);
  assert.ok(m.slotEntropy >= 0 && m.slotEntropy <= 2, `slotEntropy is in [0,2] (${m.slotEntropy})`);
  assert.ok(m.casts >= 1, `solo 160 casts at least once (${m.casts})`);
  assert.ok(m.hits >= 1, `solo 160 lands at least one hit (${m.hits})`);
  assert.equal(m.hitRate, Math.round((m.hits / m.casts) * 1e6) / 1e6, 'hitRate equals hits / casts rounded to 6 decimals');
  assert.deepEqual(Object.keys(m.duels).sort(), [...DUEL_KEYS].sort(), 'duels has exactly the outcome keys');
  assertNonNegInts(m.duels, DUEL_KEYS, 'duels');
  assert.deepEqual(Object.keys(m.mechanism).sort(), [...MECH_KEYS].sort(), 'mechanism has exactly the 13 counters');
  assertNonNegInts(m.mechanism, MECH_KEYS, 'mechanism');
});

test('playtest: party scenario reports positive partnerShare, benchBlastShare and hotShare (or documents 0 when the move kinds are absent in fixture data); solo reports 0 for the three shares', () => {
  // Measured at seed 20261219, dt 0.05 on the current harness: fixture party 100 partnerShare 0.285714,
  // benchBlastShare 0, hotShare 1 (mechanism.assist 3, healCasts 4); fixture multi 300 partnerShare 0.111111,
  // benchBlastShare 0, hotShare 0 (mechanism.assist 2, healCasts 0). Partner assist and heal-over-time fire on
  // the fixture party run and partner assist fires on fixture multi; bench-AOE collateral does not fire on the
  // fixture at this seed, so fixture benchBlastShare is the documented zero (it fires on full-data multi 300:
  // benchBlastShare 0.413793, partnerShare 0.058824, hotShare 0, which the full-data branch asserts). Solo has
  // no bench, so all three shares must be exactly 0.
  const solo = run(fixture, 'solo', { seed: DEFAULT_SEED, ticks: 160 });
  const party = run(fixture, 'party', { seed: DEFAULT_SEED, ticks: 100 });
  const multi = run(fixture, 'multi', { seed: DEFAULT_SEED, ticks: 300 });
  const shares = ['partnerShare', 'benchBlastShare', 'hotShare'];

  for (const k of shares) assert.equal(solo[k], 0, `solo ${k} is 0`);
  for (const [name, m] of [
    ['party', party],
    ['multi', multi],
  ]) {
    for (const k of shares) assert.ok(Number.isFinite(m[k]) && m[k] >= 0 && m[k] <= 1, `${name} ${k} is finite in [0,1] (${m[k]})`);
  }

  // Assist casts fire and heal-over-time lands on the heal-capable party active; assist shots may miss, so
  // partnerShare is a valid share in [0,1] rather than a guaranteed positive on the fixture.
  assert.ok(party.mechanism.assist > 0, `party mechanism.assist fires (${party.mechanism.assist})`);
  assert.ok(party.mechanism.healCasts > 0, `party mechanism.healCasts fires (${party.mechanism.healCasts})`);
  assert.ok(party.hotShare > 0, `party hotShare is positive when heal-over-time fires (${party.hotShare})`);

  assert.ok(multi.mechanism.assist > 0, `multi mechanism.assist fires (${multi.mechanism.assist})`);
  assert.equal(multi.mechanism.healCasts, 0, 'multi active holds no heal-kind move on fixture data');
  assert.equal(multi.hotShare, 0, 'multi hotShare is 0 when no heal-over-time fires');

  if (FULL) {
    // Full data is where bench-AOE collateral fires for the 3-mon multi fight at this seed.
    const fm = run(FULL, 'multi', { seed: DEFAULT_SEED, ticks: 300 });
    for (const k of shares) assert.ok(Number.isFinite(fm[k]) && fm[k] >= 0 && fm[k] <= 1, `full multi ${k} is finite in [0,1] (${fm[k]})`);
    assert.ok(fm.benchBlastShare > 0, `full multi benchBlastShare is positive (${fm.benchBlastShare})`);
    assert.ok(fm.partnerShare > 0, `full multi partnerShare is positive (${fm.partnerShare})`);
    assert.equal(fm.mechanism.healCasts, 0, 'full multi active holds no heal-kind move');
    assert.equal(fm.hotShare, 0, 'full multi hotShare is 0 when no heal-over-time fires');
  }
});

test('playtest: duel scenario counts starts/wins/timeouts/leash/lost/gone and zero third-party interruptions', () => {
  const m = run(fixture, 'duel', { seed: DEFAULT_SEED, ticks: 600 });
  assert.ok(m.duels && typeof m.duels === 'object' && !Array.isArray(m.duels), 'duels is an object');
  assert.deepEqual(Object.keys(m.duels).sort(), [...DUEL_KEYS].sort(), 'duels has exactly the outcome keys');
  assertNonNegInts(m.duels, DUEL_KEYS, 'duels');
  assert.ok(m.duels.starts >= 1, `a duel started (${m.duels.starts})`);
  assert.equal(m.duels.interruptions, 0, 'no third-party damage interrupted the duel');
  assert.equal(m.mechanism.duelStarts, m.duels.starts, 'mechanism.duelStarts matches duels.starts');
  assert.ok(Number.isInteger(m.mechanism.catchFx) && m.mechanism.catchFx >= 0, `mechanism.catchFx is a non-negative integer (${m.mechanism.catchFx})`);
  assert.equal(m.tickCapHit, false, 'duel scenario resolved before its 600-tick limit');
  assert.ok(m.ticks < 600, `duel resolved early (ran ${m.ticks} of 600 ticks)`);
  // F2 labeled roll streams re-baselined the fixture duel at this seed: it now resolves as a loss at tick 29
  // (starts 1, losses 1, wins 0, ttk -1; old pre-F2 pin was wins 1, ttk 0.7). Full data still ends in a catch win.
  assert.equal(m.duels.starts, m.duels.wins + m.duels.timeouts + m.duels.leash + m.duels.lost + m.duels.gone, 'every started duel resolves into exactly one outcome');
  assert.equal(m.duels.lost, 1, 'fixture duel at this seed is lost');
  assert.equal(m.duels.wins, 0, 'fixture duel has no catch win at this seed');
  if (FULL) {
    const f = run(FULL, 'duel', { seed: DEFAULT_SEED, ticks: 600 });
    assert.deepEqual(Object.keys(f.duels).sort(), [...DUEL_KEYS].sort(), 'full duel has exactly the outcome keys');
    assertNonNegInts(f.duels, DUEL_KEYS, 'full duels');
    assert.ok(f.duels.starts >= 1, `full duel started (${f.duels.starts})`);
    assert.ok(f.duels.wins >= 1, `full duel catch counts as a win (${f.duels.wins})`);
    assert.equal(f.duels.lost + f.duels.timeouts + f.duels.leash + f.duels.gone, 0, 'full duel ends on the catch, not another outcome');
    assert.equal(f.mechanism.catchFx, f.duels.wins, 'catch fx count matches duel wins on the full-data run');
    assert.equal(f.duels.interruptions, 0, 'no third-party damage interrupted the full duel');
    assert.equal(f.tickCapHit, false, 'full duel resolved before its 600-tick limit');
    assert.ok(f.ticks < 600, `full duel resolved early (ran ${f.ticks} of 600 ticks)`);
    assert.equal(f.duels.starts, f.duels.wins + f.duels.timeouts + f.duels.leash + f.duels.lost + f.duels.gone, 'full duel resolves into exactly one outcome');
  }
});

test('playtest: starter scenario respects --max-starters cap and reports totalStarters 453 only on full data; under4 is a non-negative integer', () => {
  // parseArgs accepts both the kebab-case usage spellings (--max-starters / --all-starters) and the camelCase
  // DEFAULTS keys (--maxStarters / --allStarters). These tests pass maxStarters through runScenario opts
  // directly and also check the kebab-case aliases parse to the same option.
  const m = run(fixture, 'starter', { seed: DEFAULT_SEED, ticks: 10, maxStarters: 2 });
  assert.equal(m.scenario, 'starter');
  assert.equal(m.seed, DEFAULT_SEED);
  assert.equal(m.dt, DT);
  assert.equal(m.sampled, 2, 'sample respects the maxStarters 2 cap');
  assert.ok(m.sampled <= 2 && m.sampled < 12, `sampled ${m.sampled} is capped below the 12 fixture starters`);
  assert.equal(m.totalStarters, 12);
  assert.equal(m.totalStarters, starterList(fixture).length);
  assert.equal(m.allStarters, false);
  assert.ok(Number.isInteger(m.under4) && m.under4 >= 0 && m.under4 <= m.sampled, `under4 is a non-negative integer <= sampled (${m.under4})`);
  assert.ok(Number.isInteger(m.oneMove) && m.oneMove >= 0 && m.oneMove <= m.sampled, `oneMove is a non-negative integer <= sampled (${m.oneMove})`);
  assert.ok(Number.isInteger(m.zeroDmg) && m.zeroDmg >= 0 && m.zeroDmg <= m.sampled, `zeroDmg is in [0, sampled] (${m.zeroDmg})`);
  assert.ok(Number.isInteger(m.offType) && m.offType >= 0 && m.offType <= m.sampled, `offType is in [0, sampled] (${m.offType})`);
  assert.ok(Number.isFinite(m.avgSet) && m.avgSet >= 0, `avgSet is finite and non-negative (${m.avgSet})`);
  assert.ok(Number.isFinite(m.medianTtd) && m.medianTtd >= -1, `medianTtd is finite (${m.medianTtd})`);
  assert.ok(Number.isFinite(m.hitRate) && m.hitRate >= 0, `hitRate is finite and non-negative (${m.hitRate})`);
  assert.ok(Number.isFinite(m.slotEntropy) && m.slotEntropy >= 0, `slotEntropy is finite and non-negative (${m.slotEntropy})`);
  assert.ok(Number.isFinite(m.expRate) && m.expRate >= 0, `expRate is finite and non-negative (${m.expRate})`);

  const defaults = parseArgs(['--scenario', 'starter']);
  assert.equal(defaults.maxStarters, 24);
  assert.equal(defaults.allStarters, false);
  assert.ok(m.sampled <= defaults.maxStarters, 'sampled stays within the default cap');
  assert.equal(parseArgs(['--scenario', 'starter', '--max-starters', '5']).maxStarters, 5, 'kebab-case --max-starters maps to maxStarters');
  assert.equal(parseArgs(['--scenario', 'starter', '--all-starters']).allStarters, true, 'kebab-case --all-starters maps to allStarters');
  assert.throws(() => parseArgs(['--max-starters', '0']), /must be positive/, 'kebab-case --max-starters still validates');
  assert.equal(DEFAULT_TICKS.starter, 400);
  assert.equal(SCENARIOS.starter.ticks, 400);

  if (FULL) {
    // Full data reports the whole starter pool (453) without running all of them.
    const f = run(FULL, 'starter', { seed: DEFAULT_SEED, ticks: 10, maxStarters: 1 });
    assert.equal(f.scenario, 'starter');
    assert.equal(f.sampled, 1, 'sample respects the maxStarters 1 cap');
    assert.equal(f.totalStarters, 453);
    assert.equal(f.totalStarters, starterList(FULL).length);
    assert.equal(f.allStarters, false);
    assert.ok(Number.isInteger(f.under4) && f.under4 >= 0 && f.under4 <= f.sampled, `full under4 is a non-negative integer (${f.under4})`);
    assert.ok(Number.isFinite(f.avgSet) && f.avgSet > 0, `full avgSet is positive (${f.avgSet})`);
  }
});

test('playtest: mechanism counters object has all keys and stays all-zero for solo when no listed mechanic fires', () => {
  const idle = run(fixture, 'solo', { seed: DEFAULT_SEED, ticks: 60 });
  assert.deepEqual(Object.keys(idle.mechanism).sort(), [...MECH_KEYS].sort(), 'mechanism has exactly the 13 counters');
  // No listed mechanic fires in the first 60 solo ticks on fixture data (casts 0, hits 0, kos 0); if a future
  // data or behaviour change makes something fire, keep the exact key set and require non-negative integers.
  if (idle.casts === 0 && idle.hits === 0 && idle.kos === 0 && idle.mechanism.lvl === 0) {
    for (const k of MECH_KEYS) assert.equal(idle.mechanism[k], 0, `mechanism.${k} stays 0 when nothing fires`);
  } else {
    assertNonNegInts(idle.mechanism, MECH_KEYS, 'idle.mechanism');
  }

  const active = run(fixture, 'solo', { seed: DEFAULT_SEED, ticks: 160 });
  assert.deepEqual(Object.keys(active.mechanism).sort(), [...MECH_KEYS].sort(), 'solo160 mechanism has exactly the 13 counters');
  assertNonNegInts(active.mechanism, MECH_KEYS, 'solo160.mechanism');

  // Probed party fixture 100 mechanism: assist 3, healCasts 4, ko 1, rolls 2, feed 1.
  const party = run(fixture, 'party', { seed: DEFAULT_SEED, ticks: 100 });
  assert.deepEqual(Object.keys(party.mechanism).sort(), [...MECH_KEYS].sort(), 'party mechanism has exactly the 13 counters');
  assertNonNegInts(party.mechanism, MECH_KEYS, 'party.mechanism');
  assert.ok(party.mechanism.assist > 0, `party mechanism.assist fires (${party.mechanism.assist})`);
  assert.ok(party.mechanism.ko > 0, `party mechanism.ko fires (${party.mechanism.ko})`);
});

test('playtest: parseArgs rejects unknown scenarios and non-integer seeds; --dt override is accepted', () => {
  assert.throws(() => parseArgs(['--scenario', 'nope']), /unknown scenario: nope/);
  assert.throws(() => parseArgs(['--scenario', '']), /needs a value/);
  assert.throws(() => parseArgs(['--bogus']), /unknown flag/);
  assert.throws(() => parseArgs(['x']), /unexpected argument/);
  for (const bad of ['1.5', 'abc', '-1', '1e3']) {
    assert.throws(() => parseArgs(['--seed', bad]), /--seed must be a non-negative integer/, `--seed ${bad} is rejected`);
  }
  assert.throws(() => parseArgs(['--seed', '4294967296']), /must fit in 32 bits/);
  assert.throws(() => parseArgs(['--ticks', '0']), /--ticks must be positive/);
  assert.throws(() => parseArgs(['--ticks', '2.5']), /non-negative integer/);

  for (const name of SCENARIO_NAMES) assert.equal(parseArgs(['--scenario', name]).scenario, name, `--scenario ${name} is accepted`);
  assert.equal(parseArgs(['--scenario', 'all']).scenario, 'all');

  const dt = parseArgs(['--scenario', 'solo', '--dt', '0.03333333333333333']);
  assert.equal(dt.dt, 0.03333333333333333);
  assert.equal(dt.scenario, 'solo');
  assert.equal(dt.seed, DEFAULT_SEED);
  assert.equal(dt.ticks, 0, 'ticks 0 selects the scenario default');
  assert.equal(DEFAULT_TICKS.solo, 1200);
  assert.equal(SCENARIOS.solo.ticks, 1200);
  assert.equal(parseArgs(['--scenario=solo', '--dt=0.1']).dt, 0.1, 'equals-form --dt is accepted');
  for (const bad of ['0', '0.3', 'abc']) {
    assert.throws(() => parseArgs(['--dt', bad]), /--dt must be a number in \(0, 0\.25\]/, `--dt ${bad} is rejected`);
  }

  const eq = parseArgs(['--scenario=solo', '--seed=7', '--maxStarters=5', '--allStarters', '--json']);
  assert.equal(eq.scenario, 'solo');
  assert.equal(eq.seed, 7);
  assert.equal(eq.maxStarters, 5);
  assert.equal(eq.allStarters, true);
  assert.equal(eq.json, true);
  const kebab = parseArgs(['--max-starters=7', '--all-starters']);
  assert.equal(kebab.maxStarters, 7, 'kebab-case equals-form --max-starters is accepted');
  assert.equal(kebab.allStarters, true, 'kebab-case --all-starters is accepted');

  assert.deepEqual(parseArgs([]), {
    scenario: 'all',
    seed: DEFAULT_SEED,
    dt: DT,
    maxStarters: 24,
    allStarters: false,
    starter: 'charmander',
    ticks: 0,
    data: 'data/game.json',
    json: false,
    md: '',
  });
});

test('playtest: flat-spot register lists at least 12 rows with valid BR ids, a proposed target and no ball-waste wording', () => {
  assert.ok(fs.existsSync(AUDIT_PATH), 'docs/loop/designs/play-feel-audit.md exists');
  const text = fs.readFileSync(AUDIT_PATH, 'utf8');
  const cellsOf = line => {
    const s = line.trim().replace(/^\|/, '').replace(/\|$/, '');
    return s.split(/(?<!\\)\|/).map(c => c.replace(/\\\|/g, '|').trim());
  };
  const plain = s =>
    String(s || '')
      .replace(/[`*_]/g, '')
      .trim();
  const lines = text.split(/\r?\n/);
  let header = null;
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim().startsWith('|')) continue;
    const cells = cellsOf(lines[i]).map(c => plain(c).toLowerCase());
    const idCol = cells.indexOf('id');
    const targetCol = cells.findIndex(c => /proposed target/.test(c));
    // The proposed-target header itself may say "(owner signs off)", so prefer an explicit "owner BR" cell.
    if (idCol < 0 || targetCol < 0) continue;
    let ownerCol = cells.findIndex((c, idx) => idx !== targetCol && /\bowner\b/.test(c) && /\bbr\b/.test(c));
    if (ownerCol < 0) ownerCol = cells.findIndex((c, idx) => idx !== targetCol && idx !== idCol && /\bowner\b/.test(c));
    if (ownerCol < 0) continue;
    header = { cells, idCol, targetCol, ownerCol, statusCol: cells.indexOf('status') };
    for (let j = i + 1; j < lines.length; j++) {
      if (!lines[j].trim().startsWith('|')) break;
      const row = cellsOf(lines[j]);
      const id = plain(row[idCol]);
      if (!/^FS-\d+$/.test(id)) continue;
      rows.push({ id, target: row[targetCol], owner: row[ownerCol], status: header.statusCol >= 0 ? row[header.statusCol] : null });
    }
    break;
  }
  assert.ok(header, 'found a register table header with id, proposed target and owner BR columns');
  assert.ok(rows.length >= 12, `register lists at least 12 flat-spot rows (found ${rows.length})`);
  const ids = rows.map(r => r.id);
  assert.equal(new Set(ids).size, ids.length, 'FS ids are unique');
  const plan = fs.existsSync(PLAN_PATH) ? fs.readFileSync(PLAN_PATH, 'utf8') : null;
  const placeholders = new Set(['', '-', '—', '–', 'n/a', 'tbd', '?', 'none']);
  for (const r of rows) {
    assert.match(r.id, /^FS-\d{2}$/, `id ${r.id} is FS-NN`);
    const target = plain(r.target);
    assert.ok(!placeholders.has(target.toLowerCase()), `${r.id} has a proposed target (${r.target})`);
    const owner = plain(r.owner);
    const tokens = owner.match(/BR-[A-Z][A-Z0-9]*(?:-[A-Za-z0-9]+)*/g) || [];
    assert.ok(tokens.length >= 1, `${r.id} names an owner BR id (${r.owner})`);
    for (const t of tokens) {
      assert.match(t, /^BR-[A-Z][A-Z0-9]*(?:-[A-Za-z0-9]+)*$/, `${r.id} owner BR token ${t} is well formed`);
      if (plan) assert.ok(plan.includes(t), `${r.id} owner BR ${t} appears in plan.md`);
    }
    if (r.status !== null) {
      const st = plain(r.status).toLowerCase();
      assert.ok(['open', 'measuring', 'redesigning', 'fixed', 'wontfix'].includes(st), `${r.id} status "${r.status}" is a valid register state`);
    }
  }
  const forbidden = /\bballs?[\s-]*wast(?:e|ed|ing)\b|\bballs?[\s-]*throw(?:s|n|ing)?\b|\bcatch[\s-]*chance\b/i;
  const hit = text.match(forbidden);
  assert.equal(hit, null, `register avoids ball-waste/catch-chance wording (found "${hit?.[0]}")`);
});

test('playtest: static guard - zero Math.random/Date.now/performance.now in tools/playtest.mjs; fixture-only data path works without data/game.json', () => {
  const raw = fs.readFileSync(PLAYTEST_PATH, 'utf8');
  // Strip comments and string/template literal text so only executable code is scanned; template `${...}`
  // expressions stay as code.
  const code = (() => {
    let out = '';
    let i = 0;
    const skipString = q => {
      i++;
      while (i < raw.length) {
        const ch = raw[i];
        if (ch === '\\') {
          i += 2;
          continue;
        }
        if (ch === q) {
          i++;
          return;
        }
        if (ch === '\n') out += '\n';
        i++;
      }
    };
    const scanTemplate = () => {
      while (i < raw.length) {
        const ch = raw[i];
        if (ch === '\\') {
          i += 2;
          continue;
        }
        if (ch === '`') {
          i++;
          return;
        }
        if (ch === '$' && raw[i + 1] === '{') {
          i += 2;
          out += ' ';
          scan(true);
          out += ' ';
          continue;
        }
        if (ch === '\n') out += '\n';
        i++;
      }
    };
    const scan = untilBrace => {
      let depth = 0;
      while (i < raw.length) {
        const ch = raw[i];
        const nx = raw[i + 1];
        if (ch === '/' && nx === '/') {
          while (i < raw.length && raw[i] !== '\n') i++;
          continue;
        }
        if (ch === '/' && nx === '*') {
          i += 2;
          while (i < raw.length && !(raw[i] === '*' && raw[i + 1] === '/')) {
            if (raw[i] === '\n') out += '\n';
            i++;
          }
          i += 2;
          continue;
        }
        if (ch === "'" || ch === '"') {
          skipString(ch);
          out += ' ';
          continue;
        }
        if (ch === '`') {
          i++;
          scanTemplate();
          out += ' ';
          continue;
        }
        if (untilBrace) {
          if (ch === '{') depth++;
          else if (ch === '}' && depth === 0) {
            i++;
            return;
          } else if (ch === '}') depth--;
        }
        out += ch;
        i++;
      }
    };
    scan(false);
    return out;
  })();

  for (const call of ['Math.random(', 'Date.now(', 'performance.now(']) assert.ok(!raw.includes(call), `raw harness source has no ${call}`);
  assert.doesNotMatch(code, /\bMath\s*\.\s*random\b/, 'no Math.random in harness code');
  assert.doesNotMatch(code, /\bDate\s*\.\s*now\b/, 'no Date.now in harness code');
  assert.doesNotMatch(code, /\bperformance\s*\.\s*now\b/, 'no performance.now in harness code');
  assert.doesNotMatch(code, /\bnew\s+Date\s*\(/, 'no new Date() in harness code');
  assert.doesNotMatch(code, /\bDate\b/, 'no Date reference in harness code');
  assert.doesNotMatch(code, /\brandomSeed\s*\(/, 'no randomSeed() call in harness code');
  assert.doesNotMatch(raw, /from\s+['"][^'"]*dominance\.mjs['"]/, 'harness does not import tools/dominance.mjs');
  assert.ok(code.length > 1000, 'stripped harness code is non-empty');

  // No test in this file writes any file. docs/PLAYTEST.md and the sprite/item/cry asset dirs are never read.
  // data/game.json is only read (optionally) for full-data checks; the fixture run below passes the fixture
  // object straight to runScenario, so the harness works on fixture-only checkouts without data/game.json.
  assert.ok(raw.includes('test/fixtures/game.fixture.json'), 'harness falls back to the fixture path');
  assert.ok(fs.existsSync(FIXTURE_URL), 'fixture data file exists');
  assert.ok(fixture && typeof fixture === 'object' && fixture.species && fixture.moves && fixture.pokemon, 'fixture carries species, moves and pokemon');
  assert.ok(fixture.species.charmander, 'fixture carries charmander');
  const m = run(fixture, 'solo', { seed: DEFAULT_SEED, ticks: 60 });
  assert.ok(m && typeof m === 'object', 'fixture solo run returns a metrics object');
  assert.equal(m.scenario, 'solo');
  assert.equal(m.ticks, 60);
  assert.ok(Number.isFinite(m.hitRate), 'fixture solo hitRate is finite');
});

test('playtest: digest excludes wall time (two runs with different injected wallMs produce the same digest)', () => {
  const m = run(fixture, 'solo', { seed: DEFAULT_SEED, ticks: 160 });
  const d = digest(m);
  assert.match(d, /^[0-9a-f]{64}$/, 'digest is a 64-char lowercase sha256 hex');
  assert.equal(digest({ ...m, wallMs: 1 }), d, 'top-level wallMs 1 is excluded');
  assert.equal(digest({ ...m, wallMs: 987654321 }), d, 'top-level wallMs 987654321 is excluded');
  assert.equal(digest({ seed: 1, dt: DT, scenarios: { solo: { ...m, wallMs: 42 } } }), digest({ seed: 1, dt: DT, scenarios: { solo: m } }), 'nested wallMs is excluded');
  assert.equal(digest({ ...m, digest: 'abc', heap: 123 }), d, 'digest and heap fields are excluded');
  assert.equal(digest({ a: 1, b: 2 }), digest({ b: 2, a: 1 }), 'key order does not affect the digest');
  assert.notEqual(digest({ ...m, hits: m.hits + 1 }), d, 'a real hit change alters the digest');
  assert.notEqual(digest({ ...m, casts: m.casts + 1 }), d, 'a real cast change alters the digest');
});
