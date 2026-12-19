// BR-QUESTLINE (user_requirement.md item 22): region-specific trail questlines alongside gyms and leagues.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World, REGIONS } from '../shared/sim.js';
import { QUESTLINE, QUESTLINE_EPILOGUES, QUESTLINE_FEED, QUESTLINE_RULE, hash32, questlineClaim, questlineDefaults, questlineFor, questlineProgress, questlineRecord } from '../shared/questline.js';
import { regionRows } from '../public/js/worldmap.js';
import { Profile } from '../public/js/profile.js';

const FULL = new URL('../data/game.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url)));
const src = rel => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

test('questline constants and module are frozen and pure', () => {
  assert.ok(Object.isFrozen(QUESTLINE) && Object.isFrozen(QUESTLINE_EPILOGUES) && Object.isFrozen(QUESTLINE_FEED));
  assert.deepEqual({ ...QUESTLINE }, { steps: 3, towns: 2, sites: 1, badges: 1, reward: 'candy' });
  assert.equal(QUESTLINE_EPILOGUES.length, 4);
  assert.equal(typeof QUESTLINE_RULE, 'string');
  assert.equal(hash32('questline', 0), hash32('questline', 0));
  assert.match(QUESTLINE_FEED.step('Kanto', 'town', 1, 2), /Kanto Trail: town 1\/2/);
  assert.match(QUESTLINE_FEED.done('Kanto', 'Done.'), /Trail complete in Kanto! Done\./);
  assert.equal(QUESTLINE_FEED.done('Kanto'), 'Trail complete in Kanto!');
  const s = src('../shared/questline.js');
  assert.ok(!/Math\.random|Date\.now|new Date|performance\.now|window\.|document\./.test(s), 'questline.js is deterministic and DOM-free');
});

test('questlineFor gives every region three ordered steps and invalid regions null', () => {
  assert.equal(REGIONS.length, 25);
  for (let r = 0; r < REGIONS.length; r++) {
    const q = questlineFor(r);
    assert.ok(q, `region ${r} has a trail`);
    assert.equal(q.region, r);
    assert.ok(q.title.includes(REGIONS[r].n), 'title names the region');
    assert.equal(q.title, `${REGIONS[r].n} Trail`);
    assert.deepEqual(
      q.steps.map(s => s.k),
      ['town', 'site', 'badge'],
    );
    assert.deepEqual(
      q.steps.map(s => s.need),
      [2, 1, 1],
    );
    assert.ok(q.steps.every(s => typeof s.text === 'string' && s.text.length > 5));
    assert.ok(typeof q.epilogue === 'string' && q.epilogue.length > 20);
    assert.equal(q.epilogue, questlineFor(r).epilogue, 'epilogue is deterministic');
    assert.ok(q.epilogue.includes(REGIONS[r].n) || q.epilogue.length > 0);
  }
  for (const bad of [-1, 25, 1.5, '0', NaN, null, undefined]) assert.equal(questlineFor(bad), null);
});

test('questlineRecord towns cap at two, dedupe and ignore junk', () => {
  const state = {};
  const a = questlineRecord(state, 0, 'town', ' Viridian ');
  assert.deepEqual(a, { added: true, region: 0, kind: 'town', have: 1, need: 2 });
  assert.equal(questlineRecord(state, 0, 'town', 'Viridian').added, false, 'duplicate town ignored');
  assert.equal(questlineRecord(state, 0, 'town', '').added, false);
  assert.equal(questlineRecord(state, 0, 'town', '   ').added, false);
  assert.equal(questlineRecord(state, 0, 'town', 'x'.repeat(65)).added, false, 'too long rejected');
  assert.equal(questlineRecord(state, 0, 'town', 42).added, false);
  assert.equal(questlineRecord(state, 0, 'town', 'Pewter').added, true);
  const third = questlineRecord(state, 0, 'town', 'Cerulean');
  assert.deepEqual(third, { added: false, region: 0, kind: 'town', have: 2, need: 2 });
  assert.deepEqual(state[0].towns, ['Viridian', 'Pewter']);
  assert.equal(questlineRecord(state, 1, 'town', 'New Bark').added, true, 'regions are isolated');
  assert.deepEqual(state[0].towns, ['Viridian', 'Pewter']);
  assert.equal(questlineRecord(null, 0, 'town', 'Viridian').added, false);
  assert.equal(questlineRecord(state, 99, 'town', 'Viridian').added, false);
});

test('questlineRecord sites accept only own-region ids and cap at one', () => {
  const state = {};
  const first = questlineRecord(state, 3, 'site', 3 * 2 + 1);
  assert.deepEqual(first, { added: true, region: 3, kind: 'site', have: 1, need: 1 });
  const again = questlineRecord(state, 3, 'site', 3 * 2);
  assert.deepEqual(again, { added: false, region: 3, kind: 'site', have: 1, need: 1 });
  assert.equal(questlineRecord(state, 2, 'site', 3 * 2).added, false, 'other region id rejected');
  assert.equal(questlineRecord(state, 3, 'site', -1).added, false);
  assert.equal(questlineRecord(state, 3, 'site', NaN).added, false);
  assert.equal(questlineRecord(state, 3, 'site', 6.5).added, false);
  assert.equal(questlineRecord(state, 3, 'site', '6').added, false);
  assert.equal(questlineRecord(state, 24, 'site', 48).added, true, 'last region ids accepted');
  assert.equal(state[3].sites, 1);
  assert.equal(state[3].claimed, 0);
});

test('questlineProgress reads badges and champions for its own region only', () => {
  const state = {};
  questlineRecord(state, 0, 'town', 'A');
  questlineRecord(state, 0, 'town', 'B');
  questlineRecord(state, 0, 'site', 0);
  let p = questlineProgress(state, 0, { badges: [], champs: 0 });
  assert.equal(p.done, 2);
  assert.equal(p.total, 3);
  assert.equal(p.complete, false);
  assert.deepEqual(
    p.steps.map(s => [s.k, s.have, s.need, s.done]),
    [
      ['town', 2, 2, true],
      ['site', 1, 1, true],
      ['badge', 0, 1, false],
    ],
  );
  assert.equal(questlineProgress(state, 0, { badges: [], champs: 0, other: [1] }).complete, false);
  assert.equal(questlineProgress(state, 0, { badges: [0], champs: 0 }).complete, true, 'a badge in the region completes the trail');
  assert.equal(questlineProgress(state, 0, { badges: [], champs: 1 }).complete, true, 'a league title also completes it');
  assert.equal(questlineProgress(state, 1, { badges: [0], champs: 1 }).complete, false, 'badges in region 0 do not help region 1');
  assert.equal(questlineProgress(state, 0).claimed, false, 'progress never mutates the ledger');
  assert.equal(state[0].claimed, 0);
  assert.equal(questlineProgress(state, 99), null);
});

test('questlineClaim pays exactly once and only on a complete trail', () => {
  const state = {};
  assert.equal(questlineClaim(state, 0, { badges: [0], champs: 0 }), false);
  assert.equal(questlineClaim(state, 0), false);
  assert.equal(state[0], undefined, 'failed claim does not create an entry');
  questlineRecord(state, 0, 'town', 'A');
  questlineRecord(state, 0, 'town', 'B');
  questlineRecord(state, 0, 'site', 0);
  assert.equal(questlineClaim(state, 0, { badges: [], champs: 0 }), false);
  assert.equal(questlineClaim(state, 0, { badges: [0], champs: 0 }), true);
  assert.equal(state[0].claimed, 1);
  assert.equal(questlineClaim(state, 0, { badges: [0], champs: 0 }), false, 'second claim refused');
  assert.equal(questlineClaim(state, 0, { badges: [], champs: 2 }), false);
  const p = questlineProgress(state, 0, { badges: [0], champs: 0 });
  assert.equal(p.claimed, true);
  assert.equal(p.epilogue, questlineFor(0).epilogue);
  assert.equal(questlineClaim(state, 99, { badges: [0] }), false);
  assert.equal(questlineClaim(null, 0, { badges: [0] }), false);
});

test('questlineDefaults sanitizes legacy and malformed ledgers', () => {
  for (const junk of [undefined, null, 'x', 42, [], true]) assert.deepEqual(questlineDefaults(junk), {});
  assert.deepEqual(questlineDefaults({}), {});
  const proto = JSON.parse('{"__proto__":{"towns":["Evil"]},"01":{"towns":["Bad"]},"25":{"towns":["Far"]},"-1":{"towns":["Neg"]},"2.5":{"towns":["Float"]}}');
  const cleaned = questlineDefaults(proto);
  assert.deepEqual(Object.keys(cleaned), []);
  assert.equal(Object.getPrototypeOf(cleaned), Object.prototype);
  const saved = {
    0: { towns: ['A', 'B', 'C', 'A', 'x'.repeat(70), '  Pad  '], sites: [2, 3, 5], claimed: true },
    1: { towns: 'not-an-array', sites: 4, claimed: 'yes' },
    2: { towns: null, sites: -3, claimed: 1 },
    3: { towns: ['Ok'], sites: 2 },
    4: 'bad',
  };
  const out = questlineDefaults(saved);
  assert.deepEqual(out[0], { towns: ['A', 'B'], sites: 0, claimed: 1 }, 'site ids 2, 3, 5 are out of region 0; towns capped and cleaned');
  assert.deepEqual(out[1], { towns: [], sites: 1, claimed: 0 });
  assert.deepEqual(out[2], { towns: [], sites: 0, claimed: 1 });
  assert.deepEqual(out[3], { towns: ['Ok'], sites: 1, claimed: 0 });
  assert.deepEqual(out[4], { towns: [], sites: 0, claimed: 0 });
  // Out-of-range site ids alone never count; own-region array ids do.
  assert.equal(questlineDefaults({ 0: { sites: [2, 3] } })[0].sites, 0);
  assert.equal(questlineDefaults({ 0: { sites: [0] } })[0].sites, 1);
  // Profile constructor normalizes legacy saved ledgers without throwing.
  const profile = new Profile(data);
  assert.deepEqual(profile.p.questlines, {});
  assert.equal(Profile.prototype.badges.call({ p: { badges: {} } }, 0).length, 0);
});

test('questline has no RNG or clock and leaves world state and snapshots unchanged', () => {
  const w = new World(data, { seed: 1, wilds: 0, events: false, story: false });
  const p = w.addPlayer('Trail', w.starters[0], { lvl: 10 });
  p.prot = 0;
  let draws = 0;
  const r = w.rand;
  w.rand = () => {
    draws++;
    return r();
  };
  w.reward(p, 'candy');
  w.rand = r;
  assert.equal(draws, 0, 'reward candy draws no world RNG');
  assert.ok(!JSON.stringify(w.snapshot()).includes('questline'));
  assert.ok(!JSON.stringify(w.mine(p)).includes('questline'));
  const s = src('../shared/questline.js');
  assert.ok(!/\.rand\b|seed/.test(s.replace(/\/\/[^\n]*/g, '')), 'module never touches world RNG or seeds');
});

test('worldmap regionRows keeps its default shape and adds q only with a callback', () => {
  const towns = w =>
    w.towns.map(t => ({
      id: t.id,
      n: t.n,
      region: t.region,
      x: t.x,
      y: t.y,
    }));
  const w = new World(data, { seed: 7, wilds: 0, events: false, story: false });
  const base = { towns: towns(w), visited: new Set(), badges: () => [], champs: () => 0, here: 0 };
  const plain = regionRows(data, base);
  assert.equal(plain.length, REGIONS.length);
  for (const row of plain) {
    assert.equal(Object.hasOwn(row, 'q'), false, 'default rows have no q key');
    assert.equal(row.name, REGIONS[row.i].n);
  }
  const withQ = regionRows(data, { ...base, questlines: i => ({ done: i % 4, total: 3 }) });
  for (const row of withQ) {
    assert.deepEqual(row.q, { done: row.i % 4, total: 3 });
    assert.equal(row.badges, plain[row.i].badges);
    assert.deepEqual(row.natives, plain[row.i].natives);
  }
  const nulls = regionRows(data, { ...base, questlines: () => null });
  assert.equal(Object.hasOwn(nulls[0], 'q'), false);
});

test('claim persistence survives a JSON round-trip', () => {
  const state = {};
  questlineRecord(state, 5, 'town', 'Lumiose');
  questlineRecord(state, 5, 'town', 'Shalour');
  questlineRecord(state, 5, 'site', 10);
  assert.equal(questlineClaim(state, 5, { badges: [0], champs: 0 }), true);
  const restored = questlineDefaults(JSON.parse(JSON.stringify(state)));
  const p = questlineProgress(restored, 5, { badges: [0], champs: 0 });
  assert.equal(p.complete, true);
  assert.equal(p.claimed, true);
  assert.equal(p.done, 3);
  assert.deepEqual(restored[5].towns, ['Lumiose', 'Shalour']);
  assert.equal(questlineClaim(restored, 5, { badges: [0], champs: 0 }), false);
});

test('claiming never mutates badges or champions and callers pay once', () => {
  const badges = [0];
  const champs = 1;
  const badgesCopy = [...badges];
  const state = {};
  questlineRecord(state, 0, 'town', 'A');
  questlineRecord(state, 0, 'town', 'B');
  questlineRecord(state, 0, 'site', 0);
  const paid = [];
  const pay = ctx => {
    if (questlineClaim(state, 0, ctx)) paid.push(QUESTLINE.reward);
  };
  pay({ badges: [], champs: 0 });
  assert.equal(paid.length, 0, 'incomplete trail pays nothing');
  pay({ badges, champs });
  assert.deepEqual(paid, ['candy']);
  pay({ badges, champs });
  assert.deepEqual(paid, ['candy'], 'caller pays once');
  assert.deepEqual(badges, badgesCopy);
  assert.equal(champs, 1);
  assert.equal(paid.filter(k => k === 'candy').length, 1);
});

test('trails do not gate badges, leagues or the challenge send', () => {
  const main = src('../public/js/main.js');
  assert.ok(main.includes('src.challenge(promptLeader.id, profile.badges(promptLeader.np[1]).length)'), 'challenge still sends earned badges');
  assert.ok(main.includes('tryQuestline(me)'), 'per-second tick calls tryQuestline');
  assert.ok(main.includes('src.reward(QUESTLINE.reward)'), 'claim pays via src.reward');
  const q = src('../shared/questline.js');
  assert.ok(!/(\.badges|\.champs)\s*=[^=]|(badges|champs)\.(push|splice|pop|shift|unshift)|champs\+\+|\+\+champs/.test(q), 'questline never writes badges or champs');
  const ai = src('../shared/world/ai.js');
  assert.ok(!/questline/i.test(ai), 'world AI does not read questline state');
});
