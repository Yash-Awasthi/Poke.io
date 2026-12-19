// BR-CLIMATE-S3 (user_requirement.md item 9 depth): minimap tint, climate ambient hooks, climate-aware
// trainer/ambush pools, climate story/survey steps and persistent seasonal climate codex.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  CLIMATES,
  CLIMATE_BY_ID,
  CLIMATE_TINT,
  CLIMATE_TINT_MUL,
  CLIMATE_AMBIENT_FX,
  CLIMATE_AMBIENT_CAP,
  CLIMATE_STORY,
  CLIMATE_STORY_GOALS,
  CLIMATE_CODEX_RULE,
  CLIMATE_FEED,
  seasonIndex,
  climateTintRgb,
  climateAmbientFx,
  climateAmbientCue,
  climateCodexDefaults,
  climateCodexSee,
  climateSurveyFor,
  climateSurveyProgress,
  climateRegionsSurveyed,
  climateStoryProgress,
  climateAt,
} from '../shared/climates.js';
import { B } from '../shared/biomes.js';
import { World, REGIONS } from '../shared/sim.js';
import { Profile } from '../public/js/profile.js';
import { CUE_NAMES } from '../public/js/sound.js';

const FULL = new URL('../data/game.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url)));
const src = rel => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

function mkWorld(seed = 7) {
  return new World(data, { seed, wilds: 0, events: false, story: false });
}

function spyRand(w) {
  let n = 0;
  const orig = w.rand;
  w.rand = (...a) => {
    n++;
    return orig.apply(w, a);
  };
  return {
    get n() {
      return n;
    },
    restore() {
      w.rand = orig;
    },
  };
}

test('minimap climate tint: frozen RGB table, pure blending bounds and renderer local-minimap wiring', () => {
  assert.ok(Object.isFrozen(CLIMATE_TINT));
  assert.ok(CLIMATE_TINT_MUL > 0 && CLIMATE_TINT_MUL < 1);
  assert.equal(Object.keys(CLIMATE_TINT).length, CLIMATES.length);
  for (const c of CLIMATES) {
    const t = CLIMATE_TINT[c.id];
    assert.ok(Array.isArray(t) && t.length === 3 && Object.isFrozen(t), `${c.id} tint`);
    assert.ok(t.every(v => Number.isInteger(v) && v >= 0 && v <= 255));
  }
  const base = 0x3a7a2a;
  assert.equal(climateTintRgb(base, 'alpine'), climateTintRgb(base, 'alpine'), 'deterministic');
  assert.notEqual(climateTintRgb(base, 'alpine'), base);
  assert.notEqual(climateTintRgb(base, 'volcanic'), climateTintRgb(base, 'alpine'), 'tint depends on climate');
  assert.equal(climateTintRgb(base, 'unknown'), base, 'unknown climate keeps the terrain colour');
  assert.equal(climateTintRgb(base, '__proto__'), base, 'prototype names are rejected');
  assert.equal(climateTintRgb(base, null), base);
  assert.equal(climateTintRgb(base, 'alpine', 0), base, 'zero strength keeps the base colour');
  const tint = CLIMATE_TINT.alpine;
  assert.equal(climateTintRgb(base, 'alpine', 1), (tint[0] << 16) | (tint[1] << 8) | tint[2]);
  assert.equal(climateTintRgb(base, 'alpine', 5), climateTintRgb(base, 'alpine', 1), 'strength clamps high');
  assert.equal(climateTintRgb(base, 'alpine', -2), base, 'strength clamps low');
  assert.equal(climateTintRgb(base, 'alpine', NaN), climateTintRgb(base, 'alpine', CLIMATE_TINT_MUL));
  assert.equal(climateTintRgb(NaN, 'alpine'), climateTintRgb(0, 'alpine'));
  for (const c of CLIMATES)
    for (const rgb of [0x000000, 0xffffff, 0x123456]) {
      const out = climateTintRgb(rgb, c.id);
      assert.ok(Number.isInteger(out) && out >= 0 && out <= 0xffffff, `${c.id} stays packed rgb`);
    }
  // Seasonal classification changes the tinted colour of some tiles.
  let shifted = 0;
  for (let tx = 0; tx < 600; tx += 13)
    for (let ty = 0; ty < 600; ty += 17) {
      const a = climateTintRgb(base, climateAt(7, tx, ty, B.FOREST, 0).id);
      const b = climateTintRgb(base, climateAt(7, tx, ty, B.FOREST, 0.5).id);
      if (a !== b) shifted++;
    }
  assert.ok(shifted > 0, `season shifts minimap tint for some tiles (${shifted})`);
  const render = src('../public/js/render.js');
  assert.ok(render.includes("from '/shared/climates.js'") && render.includes('climateTintRgb') && render.includes('climateForTile'));
  assert.ok(render.includes('refreshLocalMini(snap?.t ?? 0)') && render.includes('seasonPhase(') && render.includes('w.biome(tx, ty)'));
});

test('climate ambient hooks: one frozen particle/audio hook per climate with valid sound cues and client wiring', () => {
  assert.equal(Object.keys(CLIMATE_AMBIENT_FX).length, CLIMATES.length);
  const allowed = new Set(['snow', 'wind', 'pollen', 'leaf', 'mist', 'rain', 'sand', 'ember', 'drip', 'wisp']);
  const used = new Set();
  for (const c of CLIMATES) {
    const fx = CLIMATE_AMBIENT_FX[c.id];
    assert.ok(fx && Object.isFrozen(fx), `${c.id} hook row`);
    assert.ok(allowed.has(fx.p) && !used.has(fx.p), `${c.id} unique particle kind`);
    used.add(fx.p);
    assert.ok(CUE_NAMES.includes(fx.cue), `${c.id} cue ${fx.cue} is a known sound cue`);
    assert.ok(Number.isFinite(fx.rate) && fx.rate > 0, `${c.id} drift rate`);
    assert.equal(climateAmbientFx(c.id), fx);
    assert.equal(climateAmbientCue(c.id), fx.cue);
  }
  assert.equal(used.size, CLIMATES.length, 'every climate has its own particle kind');
  assert.equal(climateAmbientFx('unknown'), CLIMATE_AMBIENT_FX.temperate, 'unknown falls back to temperate');
  assert.equal(climateAmbientFx('__proto__'), CLIMATE_AMBIENT_FX.temperate);
  assert.equal(climateAmbientCue(null), CLIMATE_AMBIENT_FX.temperate.cue);
  assert.ok(CLIMATE_AMBIENT_CAP > 0 && CLIMATE_AMBIENT_CAP <= 160);
  const render = src('../public/js/render.js');
  assert.ok(render.includes('climateAmbientFx(me.climate)') && render.includes('drawClimateAmbient') && render.includes('this.cdrops'));
  assert.ok(render.includes('M?.ambientDrops'), 'climate particles respect the motion ambient budget');
  assert.ok(render.includes("if (sky && sky !== 'clear')"), 'clear sky no longer returns before climate particles');
  const main = src('../public/js/main.js');
  assert.ok(main.includes('climateAmbientCue') && main.includes('audio.play(climateAmbientCue(me.climate))'), 'sound hook on climate change');
});

test('climate-aware ambush pools prefer species matching both trigger types and local climate, then type, then climate', () => {
  const w = mkWorld(7);
  const a = w.addPlayer('A', 'charmander');
  a.x = 3000;
  a.y = 3000;
  w.place = (p, base, sp, L, x, y) => {
    p.base = base;
    p.sp = sp;
    p.lvl = L;
    p.x = x;
    p.y = y;
    return p;
  };
  let filters = null;
  w.lineAt = (stage, ...fs) => {
    filters = fs;
    return { base: w.starters[0], sp: w.starters[0] };
  };
  w.climateAt = () => 'volcanic'; // fire/rock/dragon
  w.regionOf = () => 0;
  w.typed = (b, types) => types.some(t => String(b).includes(t));
  w.inGen = b => String(b).includes('native');
  w.ambush(a, ['water'], 'test', 3010, 3000);
  assert.ok(filters);
  assert.equal(filters.length, 6, 'gen+type+climate, type+climate, gen+type, type, gen+climate, climate');
  const first = b => filters.findIndex(f => f(b));
  assert.equal(first('native water fire'), 0, 'in-region species matching trigger and climate');
  assert.equal(first('water fire'), 1, 'off-region species matching trigger and climate');
  assert.equal(first('native water'), 2, 'in-region trigger type');
  assert.equal(first('water'), 3, 'trigger type');
  assert.equal(first('native fire'), 4, 'in-region climate type');
  assert.equal(first('fire'), 5, 'climate type');
  assert.equal(first('grass'), -1, 'non-matching species falls through to lineAt any');
  // Unknown climate keeps the legacy type-only ladder.
  w.climateAt = () => 'unknown';
  w.ambush(a, ['water'], 'test', 3010, 3000);
  assert.equal(filters.length, 2, 'unknown climate keeps type-only filters');
  assert.equal(filters[0]('native water'), true);
  assert.equal(filters[1]('water'), true);
  // Missing trigger types still prefers local climate types.
  w.climateAt = () => 'volcanic';
  w.ambush(a, [], 'test', 3010, 3000);
  assert.equal(filters.length, 2, 'climate-only ladder when no trigger types are given');
  assert.equal(filters[0]('native fire'), true);
  assert.equal(filters[1]('fire'), true);
});

test('climate-aware trainer pools: leaders and wanderers prefer own-type + climate species with zero extra RNG', () => {
  // Gym/league leaders: filters put own-type + local climate first, then own-type; climate-only is never used.
  const w = mkWorld(7);
  const L = [...w.players.values()].find(p => p.npc?.kind === 'gym');
  assert.ok(L && Array.isArray(L.home), 'world has a gym leader with a home');
  const ch = w.addPlayer('Ch', w.starters[0], { lvl: 12 });
  const climateOff = CLIMATES.find(c => c.types.every(t => t !== L.npc.type));
  assert.ok(climateOff, 'a climate without the leader type exists');
  let filters = null;
  w.lineAt = (stage, ...fs) => {
    filters = fs;
    return { base: w.starters[0], sp: w.starters[0] };
  };
  w.climateAt = () => climateOff.id;
  w.typed = (b, types, region) => types.some(t => String(b).includes(t));
  w.inGen = b => String(b).includes('native');
  const c0 = climateOff.types[0],
    t = L.npc.type;
  w.wake(L, ch);
  assert.ok(filters && filters.length === 4, 'gen+type+climate, type+climate, gen+type, type');
  assert.equal(
    filters.findIndex(f => f(`native ${t} ${c0}`)),
    0,
  );
  assert.equal(
    filters.findIndex(f => f(`${t} ${c0}`)),
    1,
  );
  assert.equal(
    filters.findIndex(f => f(`native ${t}`)),
    2,
  );
  assert.equal(
    filters.findIndex(f => f(`${t}`)),
    3,
  );
  assert.equal(
    filters.findIndex(f => f(`${c0}`)),
    -1,
    'leaders never drop their own type for climate',
  );
  assert.equal(L.dormant, false, 'leader still wakes with a full team');

  // Wanderers: party pool ladder and display species prefer type + local climate, then type, then climate.
  const w2 = mkWorld(7);
  let askedAt = null;
  w2.climateAt = (x, y) => {
    askedAt = [x, y];
    return 'volcanic';
  };
  w2.typed = (b, types) => types.some(t => String(b).includes(t));
  w2.inGen = (b, region) => String(b).includes('native');
  w2.maxDepth = () => 2;
  const t2 = { x: 100, y: 100, npc: { region: 0, idx: 0, type: 'water' } };
  const pickWith = starters => {
    w2.starters = starters;
    return w2.wandererPick(t2, 0, 0);
  };
  assert.equal(pickWith(['nativewaterfire', 'waterfire', 'watera', 'firea', 'grassa']).base, 'nativewaterfire', 'own type + climate + region');
  assert.equal(askedAt[0], 100);
  assert.equal(askedAt[1], 100);
  assert.equal(pickWith(['waterfire', 'watera', 'firea']).base, 'waterfire', 'own type + climate');
  assert.equal(pickWith(['nativewater', 'watera', 'firea']).base, 'nativewater', 'own type + region beats climate-only');
  assert.equal(pickWith(['watera', 'firea', 'nativefire']).base, 'watera', 'own type beats climate-only');
  assert.equal(pickWith(['firea', 'nativefire', 'grassa']).base, 'nativefire', 'climate + region fallback when no own-type species exist');
  assert.equal(pickWith(['firea', 'grassa']).base, 'firea', 'climate fallback');
  assert.equal(pickWith(['grassa']).base, 'grassa', 'any species fallback');
  // Hash-only picks draw zero main-stream RNG.
  w2.starters = ['waterfire', 'watera', 'firea'];
  const spy = spyRand(w2);
  const a = w2.wandererPick(t2, 0, 0);
  const b = w2.wandererPick(t2, 0, 0);
  assert.deepEqual(a, b, 'deterministic party pick');
  assert.equal(spy.n, 0, 'wandererPick draws no RNG');
  assert.equal(w2.wandererDisplaySpecies(0, 'water', 0, 'volcanic'), 'waterfire', 'display species prefers own type + climate');
  assert.equal(w2.wandererDisplaySpecies(0, 'water', 0, 'volcanic'), w2.wandererDisplaySpecies(0, 'water', 0, 'volcanic'), 'deterministic display');
  assert.equal(spy.n, 0, 'wandererDisplaySpecies draws no RNG');
  w2.climateAt = () => 'unknown';
  w2.starters = ['watera', 'firea'];
  assert.equal(w2.wandererDisplaySpecies(0, 'water', 0, null), 'watera', 'unknown climate keeps the type ladder');
  spy.restore();
});

test('climate codex sanitizer and record helpers: masks, fail-closed invalid input and prototype safety', () => {
  for (const junk of [undefined, null, 'x', 42, [], true]) assert.deepEqual(climateCodexDefaults(junk), { climates: {}, regions: {} });
  const proto = JSON.parse(
    '{"__proto__":{"climates":{"alpine":15}},"climates":{"alpine":3,"__proto__":1,"constructor":2,"bogus":5,"volcanic":"bad","arid":0,"mist":15.9},"regions":{"0":2,"01":4,"25":8,"-1":1,"2.5":1,"__proto__":3,"7":"x","8":0,"9":1024}}',
  );
  const clean = climateCodexDefaults(proto);
  assert.deepEqual(clean.climates, { alpine: 3, mist: 15 });
  assert.deepEqual(clean.regions, { 0: 2 });
  assert.equal(Object.getPrototypeOf(clean.climates), Object.prototype);
  assert.equal(Object.getPrototypeOf(clean), Object.prototype);
  assert.equal(Object.hasOwn(clean.climates, '__proto__'), false);
  // Legacy/inherited fields are ignored (only own keys are read).
  const inherited = Object.create({ climates: { alpine: 15 }, regions: { 0: 1 } });
  assert.deepEqual(climateCodexDefaults(inherited), { climates: {}, regions: {} });

  // seasonIndex accepts names (case-insensitive), integers 0..3, and rejects junk.
  assert.equal(seasonIndex(0), 0);
  assert.equal(seasonIndex(3), 3);
  assert.equal(seasonIndex('Winter'), 0);
  assert.equal(seasonIndex(' summer '), 2);
  assert.equal(seasonIndex('AUTUMN'), 3);
  for (const bad of [-1, 4, 1.5, NaN, 'Monsoon', '__proto__', null, undefined]) assert.equal(seasonIndex(bad), -1);

  const state = {};
  const first = climateCodexSee(state);
  assert.equal(first.added, false);
  assert.equal(JSON.stringify(state), '{}', 'invalid inputs fail closed without mutation');
  for (const bad of [null, [], 'x', 5]) assert.equal(climateCodexSee(bad, 'alpine', 0, 0).added, false);
  for (const bad of ['bogus', '__proto__', 'constructor', null, 3]) assert.equal(climateCodexSee(state, bad, 0, 0).added, false);
  for (const bad of [-1, 4, 'Monsoon', null, undefined]) assert.equal(climateCodexSee(state, 'alpine', bad, 0).added, false);
  assert.deepEqual(state, {});

  const a = climateCodexSee(state, 'alpine', 'Winter', 0);
  assert.deepEqual(a, { added: true, first: true, seasonNew: true, regionNew: true, climate: 'alpine', season: 0, seasonName: 'Winter', region: 0 });
  assert.equal(state.climates.alpine, 1);
  assert.equal(state.regions['0'], 1);
  const repeat = climateCodexSee(state, 'alpine', 0, 0);
  assert.equal(repeat.added, false);
  assert.equal(repeat.first, false);
  assert.equal(state.climates.alpine, 1, 'repeat leaves masks unchanged');
  const summer = climateCodexSee(state, 'alpine', 'Summer', 0);
  assert.equal(summer.added, true);
  assert.equal(summer.first, false, 'climate already recorded');
  assert.equal(summer.seasonNew, true);
  assert.equal(summer.regionNew, false);
  assert.equal(state.climates.alpine, 1 | 4);
  const noRegion = climateCodexSee(state, 'volcanic', 'Autumn', 99);
  assert.equal(noRegion.added, true);
  assert.equal(noRegion.region, -1, 'invalid region is ignored');
  assert.equal(noRegion.regionNew, false);
  assert.deepEqual(state.climates, { alpine: 5, volcanic: 8 });
  assert.deepEqual(state.regions, { 0: 1 });
  // Malformed sub-objects are replaced on a successful record.
  const broken = { climates: 'bad', regions: [] };
  const fixed = climateCodexSee(broken, 'mist', 'Spring', 3);
  assert.equal(fixed.added, true);
  assert.deepEqual(broken, { climates: { mist: 2 }, regions: { 3: 1 << CLIMATES.findIndex(c => c.id === 'mist') } });
});

test('climate survey and story steps follow the persisted codex ledger per region and globally', () => {
  assert.equal(CLIMATE_STORY_GOALS.observe, 3);
  assert.equal(CLIMATE_STORY_GOALS.seasons, 2);
  assert.equal(CLIMATE_STORY_GOALS.surveys, 1);
  assert.ok(CLIMATE_CODEX_RULE.length > 20);
  for (const c of CLIMATES) assert.ok(typeof CLIMATE_STORY[c.id] === 'string' && CLIMATE_STORY[c.id].length > 20, `${c.id} story note`);
  assert.match(CLIMATE_FEED.first('Alpine', 'Winter', 'Note.'), /Climate recorded: Alpine \(Winter\)\. Note\./);
  assert.equal(CLIMATE_FEED.first('Alpine', 'Winter'), 'Climate recorded: Alpine (Winter).');
  assert.match(CLIMATE_FEED.season('Alpine', 'Summer'), /Alpine in Summer/);
  assert.match(CLIMATE_FEED.survey('Kanto'), /Climate survey complete in Kanto!/);

  assert.equal(climateSurveyFor(-1), null);
  assert.equal(climateSurveyFor(25), null);
  assert.equal(climateSurveyFor(1.5), null);
  assert.equal(climateSurveyProgress({}, 99), null);
  for (let r = 0; r < REGIONS.length; r++) {
    const row = climateSurveyFor(r);
    assert.ok(row && Object.isFrozen(row) && row.climates.length >= 1, `region ${r} survey`);
    assert.equal(row.name, REGIONS[r].n);
    assert.ok(row.climates.every(c => CLIMATE_BY_ID[c.id] && c.n === CLIMATE_BY_ID[c.id].n));
    const empty = climateSurveyProgress({}, r);
    assert.equal(empty.have, 0);
    assert.equal(empty.need, row.climates.length);
    assert.equal(empty.complete, false);
  }

  const state = {};
  const kanto = climateSurveyFor(0);
  assert.ok(kanto.climates.length >= 2);
  // Record every Kanto survey climate in January (winter) and check progress after each new climate.
  kanto.climates.forEach((c, i) => {
    const res = climateCodexSee(state, c.id, 0, 0);
    assert.equal(res.added, true);
    const sv = climateSurveyProgress(state, 0);
    assert.equal(sv.have, i + 1);
    assert.equal(sv.complete, i === kanto.climates.length - 1);
  });
  assert.equal(climateRegionsSurveyed(state), 1);
  assert.equal(climateSurveyProgress(state, 1).have, 0, 'other regions are unaffected');
  // Re-observing does not add survey progress beyond need.
  climateCodexSee(state, kanto.climates[0].id, 2, 0);
  assert.equal(climateSurveyProgress(state, 0).have, kanto.climates.length);

  // A second region recorded only in the global part does not complete its survey.
  const other = climateSurveyFor(1);
  climateCodexSee(state, other.climates[0].id, 1);
  assert.equal(climateSurveyProgress(state, 1).have, 0, 'no region argument means no survey credit');
  assert.equal(climateRegionsSurveyed(state), 1);
  // Alpine is not one of Kanto's survey climates; record it in winter and summer in Sinnoh (partial survey).
  climateCodexSee(state, 'alpine', 0, 3);
  climateCodexSee(state, 'alpine', 2, 3);
  assert.equal(climateSurveyProgress(state, 3).complete, false);
  assert.equal(climateRegionsSurveyed(state), 1);

  let story = climateStoryProgress(state);
  assert.equal(story.rows.length, CLIMATES.length);
  assert.equal(story.max.climates, CLIMATES.length);
  assert.equal(story.max.seasons, CLIMATES.length * 4);
  assert.equal(story.steps.length, 3);
  assert.deepEqual(
    story.steps.map(s => s.k),
    ['observe', 'season', 'survey'],
  );
  assert.equal(story.steps[0].done, true, 'Kanto survey observed several climates');
  assert.equal(story.steps[1].done, true, 'alpine was recorded in winter and summer');
  assert.equal(story.steps[2].done, true, 'one regional survey completed');
  assert.equal(story.done, 3);
  assert.equal(story.total, 3);
  assert.equal(story.complete, true);
  assert.equal(story.surveys, 1);
  const alpineRow = story.rows.find(r => r.id === 'alpine');
  assert.deepEqual([...alpineRow.seasons], [true, false, true, false]);
  assert.equal(alpineRow.note, CLIMATE_STORY.alpine);
  // Sanitizer + progress never mutate the input and tolerate malformed ledgers.
  const snapshot = JSON.stringify(state);
  climateStoryProgress(state);
  assert.equal(JSON.stringify(state), snapshot, 'progress is read-only');
  const empty = climateStoryProgress(null);
  assert.equal(empty.climates, 0);
  assert.equal(empty.seasonEntries, 0);
  assert.equal(empty.complete, false);
  assert.deepEqual(
    empty.steps.map(s => [s.k, s.have, s.need, s.done]),
    [
      ['observe', 0, 3, false],
      ['season', 0, 2, false],
      ['survey', 0, 1, false],
    ],
  );
  // One climate plus a second season completes only the season step.
  const partial = {};
  climateCodexSee(partial, 'mist', 'Winter', 4);
  climateCodexSee(partial, 'mist', 'Spring', 4);
  const ps = climateStoryProgress(partial);
  assert.deepEqual(
    ps.steps.map(s => s.done),
    [false, true, false],
  );
  assert.equal(ps.done, 1);
});

test('Profile normalizes the climate codex on load and persists seasonal records across reload', () => {
  const prevStorage = globalThis.localStorage;
  try {
    delete globalThis.localStorage;
    const fresh = new Profile(data);
    assert.deepEqual(fresh.p.climateCodex, { climates: {}, regions: {} });
    let stored = null;
    globalThis.localStorage = {
      getItem() {
        return stored;
      },
      setItem(k, v) {
        stored = v;
      },
    };
    stored = JSON.stringify(JSON.parse('{"climateCodex":{"climates":{"alpine":3,"bogus":1,"__proto__":15},"regions":{"0":2,"bad":1,"99":4}}}'));
    const loaded = new Profile(data);
    assert.deepEqual(loaded.p.climateCodex, { climates: { alpine: 3 }, regions: { 0: 2 } });
    const res = climateCodexSee(loaded.p.climateCodex, 'alpine', 'Summer', 0);
    assert.equal(res.added, true);
    assert.equal(res.seasonNew, true);
    assert.equal(res.regionNew, true);
    loaded.dirty = true;
    loaded.save();
    const reloaded = new Profile(data);
    assert.equal(reloaded.p.climateCodex.climates.alpine, 3 | 4, 'seasonal mask survives reload');
    assert.equal(reloaded.p.climateCodex.regions['0'], 2 | 1, 'regional survey mask survives reload');
    assert.equal(climateCodexSee(reloaded.p.climateCodex, 'alpine', 'Summer', 0).added, false, 'repeat after reload adds nothing');
    assert.equal(climateStoryProgress(reloaded.p.climateCodex).rows.find(r => r.id === 'alpine').count, 3);
  } finally {
    if (prevStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevStorage;
  }
});

test('client, renderer and docs wiring for the S3 climate slice', () => {
  const main = src('../public/js/main.js');
  assert.ok(main.includes("from '/shared/climates.js'"));
  assert.ok(main.includes('function tryClimateCodex(me)') && main.includes('tryClimateCodex(me)'));
  assert.ok(main.includes('climateCodexSee(profile.p.climateCodex, me.climate, season, me.region)'));
  assert.ok(main.includes('climateSurveyProgress(profile.p.climateCodex, me.region)'));
  assert.ok(main.includes('climateStoryProgress') && main.includes('climateSurveyProgress(codexState, i)'));
  assert.ok(main.includes('CLIMATE_FEED.first(') && main.includes('CLIMATE_FEED.survey('));
  assert.ok(main.includes('CLIMATE_STORY[me.climate]') && main.includes('CLIMATE_STORY[c.id]'));
  assert.ok(main.includes('Recorded ${story.climates}/${story.max.climates} climates'));
  assert.ok(main.includes('Climate survey ${survey.have}/${survey.need}'));
  assert.ok(main.includes('audio.play(climateAmbientCue(me.climate))'));
  assert.ok(main.includes('(here)') && main.includes('Climate codex'), 'existing codex markers kept');
  const profile = src('../public/js/profile.js');
  assert.ok(profile.includes("from '../../shared/climates.js'") && profile.includes('climateCodexDefaults(this.p.climateCodex)'));
  const render = src('../public/js/render.js');
  assert.ok(render.includes('climateTintRgb') && render.includes('climateAmbientFx') && render.includes('drawClimateAmbient'));
  const doc = src('../docs/CLIMATES.md');
  assert.ok(doc.includes('BR-CLIMATE-S3') && doc.includes('minimap') && doc.includes('codex'));
  const design = src('../docs/loop/designs/climate-s3.md');
  assert.ok(design.includes('item 9') && design.includes('minimap') && design.includes('ambient') && design.includes('test/climate-s3.test.mjs'));
});
