// BR-ACHIEVEMENTS (user_requirement.md item 25): achievements, titles and collection milestones.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World } from '../shared/sim.js';
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_FEED,
  ACHIEVEMENT_RULE,
  COSMETICS,
  METRICS,
  TITLES,
  achievementDefaults,
  achievementEquip,
  achievementEquipCosmetic,
  achievementProgress,
  achievementPublicTitle,
  achievementRegions,
  achievementStats,
  achievementTitle,
  achievementCosmetic,
  achievementEarn,
  regionProgress,
} from '../shared/achievements.js';
import { Profile } from '../public/js/profile.js';

const FULL = new URL('../data/game.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url)));
const src = rel => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const clone = v => JSON.parse(JSON.stringify(v));

test('achievements module: constants, titles, feeds and source are pure and frozen', () => {
  assert.ok(Object.isFrozen(ACHIEVEMENTS) && Object.isFrozen(TITLES) && Object.isFrozen(METRICS) && Object.isFrozen(ACHIEVEMENT_FEED) && Object.isFrozen(COSMETICS));
  assert.equal(ACHIEVEMENTS.length, 23);
  const ids = new Set(),
    names = new Set();
  for (const a of ACHIEVEMENTS) {
    assert.ok(Object.isFrozen(a));
    assert.ok(a.id && a.n && a.desc && Number.isInteger(a.need) && a.need > 0);
    assert.ok(METRICS.includes(a.metric), `metric ${a.metric} is declared`);
    assert.equal(ids.has(a.id), false, `unique id ${a.id}`);
    assert.equal(names.has(a.n), false, `unique name ${a.n}`);
    assert.equal(typeof a.title, 'boolean');
    assert.equal(typeof a.titleName, 'string');
    if (a.title) assert.ok(a.titleName.length > 0, `title achievement ${a.id} has a display title`);
    ids.add(a.id);
    names.add(a.n);
  }
  assert.equal(TITLES.length, 14);
  assert.deepEqual(
    TITLES.map(t => t.id),
    [
      'monster-slayer',
      'league-champion',
      'trailblazer',
      'keeper-of-lore',
      'site-seer',
      'camp-host',
      'wanderers-rival',
      'high-flier',
      'circuit-ace',
      'event-chaser',
      'master-angler',
      'ribbon-collector',
      'grand-tour',
      'world-tour',
    ],
  );
  assert.equal(COSMETICS.length, 11);
  assert.ok(COSMETICS.every(c => Object.isFrozen(c) && ACHIEVEMENTS.some(a => a.id === c.achievement)));
  assert.equal(typeof ACHIEVEMENT_RULE, 'string');
  assert.equal(ACHIEVEMENT_FEED.unlocked('Collector'), 'Achievement unlocked: Collector!');
  assert.equal(ACHIEVEMENT_FEED.equipped('Camp Host'), 'Title equipped: Camp Host.');
  assert.equal(ACHIEVEMENT_FEED.region('Kanto'), 'Region completion badge earned: Kanto!');
  const s = src('../shared/achievements.js');
  assert.ok(!/Math\.random|Date\.now|new Date|performance\.now|window\.|document\./.test(s), 'achievements.js is deterministic and DOM-free');
});

test('achievementDefaults sanitizes legacy, malformed and prototype-polluted ledgers', () => {
  const EMPTY = { earned: {}, at: {}, title: '', cosmetic: '', regionAt: {} };
  for (const junk of [undefined, null, 'x', 42, [], true]) assert.deepEqual(achievementDefaults(junk), EMPTY);
  assert.deepEqual(achievementDefaults({}), EMPTY);
  assert.deepEqual(achievementDefaults({ earned: { collector: 1, bogus: 1, 'high-flier': true, 'shiny-spotter': 'yes', 'first-badge': 0 }, title: 'high-flier' }), {
    ...EMPTY,
    earned: { collector: 1, 'high-flier': 1 },
    title: 'high-flier',
  });
  // A title must be both earned and title-granting; timestamps, cosmetics and region stamps must be earned/valid.
  assert.equal(achievementDefaults({ earned: { collector: 1 }, title: 'collector' }).title, '');
  assert.equal(achievementDefaults({ earned: { collector: 1 }, title: 'camp-host' }).title, '');
  assert.equal(achievementDefaults({ earned: { 'camp-host': 1 }, title: 'camp-host' }).title, 'camp-host');
  assert.deepEqual(achievementDefaults({ earned: { 'camp-host': 1 }, at: { 'camp-host': 123.9, collector: 9 }, cosmetic: 'camp-flag', regionAt: { 0: 50, 25: 1, bogus: 1 } }), {
    ...EMPTY,
    earned: { 'camp-host': 1 },
    at: { 'camp-host': 123 },
    cosmetic: 'camp-flag',
    regionAt: { 0: 50 },
  });
  assert.equal(achievementDefaults({ earned: { collector: 1 }, cosmetic: 'camp-flag' }).cosmetic, '');
  // Own-property checks only: inherited keys and JSON __proto__ payloads are ignored.
  const inherited = Object.create({ earned: { collector: 1 }, title: 'high-flier' });
  assert.deepEqual(achievementDefaults(inherited), EMPTY);
  const proto = JSON.parse('{"earned":{"__proto__":1,"constructor":1,"collector":1},"title":"__proto__"}');
  const cleaned = achievementDefaults(proto);
  assert.deepEqual(cleaned, { ...EMPTY, earned: { collector: 1 } });
  assert.equal(Object.getPrototypeOf(cleaned), Object.prototype);
  // JSON round trip is stable and idempotent.
  const round = achievementDefaults(JSON.parse(JSON.stringify(cleaned)));
  assert.deepEqual(round, cleaned);
  assert.deepEqual(achievementDefaults(cleaned), cleaned);
});

test('achievementStats totals profile and mine fields and tolerates legacy shapes', () => {
  assert.deepEqual(achievementStats(undefined, undefined), {
    badges: 0,
    champs: 0,
    trails: 0,
    relics: 0,
    sites: 0,
    catches: 0,
    shinies: 0,
    best: 0,
    kos: 0,
    wins: 0,
    raids: 0,
    games: 0,
    wanderWins: 0,
    campDecor: 0,
    regionBadges: 0,
    races: 0,
    events: 0,
    fish: 0,
    contests: 0,
  });
  const profile = {
    badges: { 0: [0, 1], 1: [0], 2: 'junk' },
    champs: { 0: 2, 3: 1 },
    questlines: { 0: { claimed: 1 }, 1: { claimed: 0 }, 2: { claimed: true }, 3: null },
    caught: { charmander: 2, pidgey: 3 },
    shiny: { charmander: 1, pidgey: 0 },
    best: 37,
    kos: 12,
    wins: 4,
    raids: 2,
    games: 9,
  };
  const me = { relics: [1, 2, 3], disc: [5, 6], camp: { decor: ['lantern', 'cot'] }, wanderWins: 2 };
  assert.deepEqual(achievementStats(profile, me), {
    badges: 3,
    champs: 3,
    trails: 1,
    relics: 3,
    sites: 2,
    catches: 5,
    shinies: 1,
    best: 37,
    kos: 12,
    wins: 4,
    raids: 2,
    games: 9,
    wanderWins: 2,
    campDecor: 2,
    regionBadges: 0,
    races: 0,
    events: 0,
    fish: 0,
    contests: 0,
  });
  // Legacy aliases: rs/ds lists and numeric fallbacks; junk values become zero.
  assert.equal(achievementStats({}, { rs: [1, 2], ds: [3, 4, 5], camp: null, wanderWins: -3 }).relics, 2);
  assert.equal(achievementStats({}, { rs: [1, 2], ds: [3, 4, 5] }).sites, 3);
  assert.equal(achievementStats({}, { wanderWins: -3 }).wanderWins, 0);
  assert.equal(achievementStats({ best: NaN, kos: '50' }, {}).best, 0);
  // The inputs are never mutated.
  const pCopy = clone(profile);
  const mCopy = clone(me);
  achievementStats(profile, me);
  assert.deepEqual(profile, pCopy);
  assert.deepEqual(me, mCopy);
});

test('achievementProgress is read-only, clamped and ordered like ACHIEVEMENTS', () => {
  const stats = { catches: 12, shiny: 1, shinies: 1, best: 999, kos: -4, relics: 25, campDecor: 30 };
  const copy = clone(stats);
  const rows = achievementProgress(stats);
  assert.equal(rows.length, ACHIEVEMENTS.length);
  assert.deepEqual(
    rows.map(r => r.id),
    ACHIEVEMENTS.map(a => a.id),
  );
  assert.deepEqual(rows[0], { id: 'collector', n: 'Collector', desc: 'Catch 10 Pokemon.', metric: 'catches', have: 10, need: 10, done: true, title: false, titleName: '' });
  const byId = Object.fromEntries(rows.map(r => [r.id, r]));
  assert.equal(byId['shiny-spotter'].done, true);
  assert.equal(byId['high-flier'].have, 50, 'progress clamps to need');
  assert.equal(byId['high-flier'].done, true);
  assert.equal(byId['monster-slayer'].have, 0, 'negative counts read as zero');
  assert.equal(byId['monster-slayer'].done, false);
  assert.equal(byId['keeper-of-lore'].done, true);
  assert.equal(byId['camp-host'].have, 4);
  assert.equal(byId['first-badge'].done, false);
  assert.deepEqual(stats, copy, 'progress never mutates its stats input');
  assert.deepEqual(
    achievementProgress(null).map(r => r.have),
    ACHIEVEMENTS.map(() => 0),
  );
});

test('achievementEarn marks each achievement once, preserves order and auto-equips the first title', () => {
  const ledger = achievementDefaults(undefined);
  assert.deepEqual(achievementEarn(null, {}), []);
  assert.deepEqual(achievementEarn(ledger, { catches: 9 }), [], 'incomplete achievements earn nothing');
  assert.deepEqual(ledger.earned, {});
  const newly = achievementEarn(ledger, { catches: 10, shinies: 1, best: 50 });
  assert.deepEqual(
    newly.map(a => a.id),
    ['collector', 'shiny-spotter', 'high-flier'],
    'newly earned definitions come in ACHIEVEMENTS order',
  );
  assert.deepEqual(ledger.earned, { collector: 1, 'shiny-spotter': 1, 'high-flier': 1 });
  assert.equal(ledger.title, 'high-flier', 'first newly earned title is equipped automatically');
  assert.deepEqual(achievementEarn(ledger, { catches: 10, shinies: 1, best: 50 }), [], 're-evaluating earns nothing');
  const more = achievementEarn(ledger, { catches: 10, shinies: 1, best: 50, campDecor: 4 });
  assert.deepEqual(
    more.map(a => a.id),
    ['camp-host'],
  );
  assert.equal(ledger.title, 'high-flier', 'an existing valid title is kept');
  // Invalid/stale title gets replaced by a newly earned title.
  ledger.title = 'gone';
  const another = achievementEarn(ledger, { best: 50, campDecor: 4, kos: 50 });
  assert.deepEqual(
    another.map(a => a.id),
    ['monster-slayer'],
  );
  assert.equal(ledger.title, 'monster-slayer');
});

test('achievementEquip and achievementTitle only accept earned title achievements', () => {
  const ledger = achievementDefaults(undefined);
  assert.equal(achievementEquip(null, 'camp-host'), false);
  assert.equal(achievementEquip(ledger, 'camp-host'), false, 'unearned title refused');
  assert.equal(achievementTitle(ledger), null);
  achievementEarn(ledger, { campDecor: 4, badges: 1, kos: 50 });
  assert.equal(ledger.title, 'monster-slayer', 'first title auto-equipped in list order');
  assert.equal(achievementEquip(ledger, 'camp-host'), true);
  assert.equal(ledger.title, 'camp-host');
  assert.deepEqual(achievementTitle(ledger), { id: 'camp-host', n: 'Camp Host' });
  assert.equal(achievementEquip(ledger, 'collector'), false, 'non-title achievement refused');
  assert.equal(achievementEquip(ledger, 'high-flier'), false, 'unearned title refused');
  assert.equal(achievementEquip(ledger, 7), false);
  assert.equal(achievementEquip(ledger, ''), true);
  assert.equal(ledger.title, '');
  assert.equal(achievementTitle(ledger), null);
  assert.equal(achievementEquip(ledger, 'camp-host'), true);
  assert.equal(achievementEquip(ledger, null), true);
  assert.equal(ledger.title, '');
  // A ledger claiming a title it has not earned returns null.
  assert.equal(achievementTitle({ earned: {}, title: 'camp-host' }), null);
  assert.equal(achievementTitle({ earned: { 'camp-host': 1 }, title: 'camp-host' }).n, 'Camp Host');
});

test('a full lifetime of milestones unlocks all 12 achievements and 8 titles without duplicates', () => {
  const ledger = achievementDefaults(undefined);
  const steps = [
    [{}, []],
    [{ catches: 9 }, []],
    [{ catches: 10 }, ['collector']],
    [{ catches: 10, shinies: 1 }, ['shiny-spotter']],
    [{ catches: 10, shinies: 1, badges: 1 }, ['first-badge']],
    [{ catches: 10, shinies: 1, badges: 1, kos: 49 }, []],
    [{ catches: 10, shinies: 1, badges: 1, kos: 50 }, ['monster-slayer']],
    [{ catches: 10, shinies: 1, badges: 1, kos: 50, champs: 1 }, ['league-champion']],
    [{ catches: 10, shinies: 1, badges: 1, kos: 50, champs: 1, trails: 1 }, ['trailblazer']],
    [{ catches: 10, shinies: 1, badges: 1, kos: 50, champs: 1, trails: 1, relics: 4 }, []],
    [{ catches: 10, shinies: 1, badges: 1, kos: 50, champs: 1, trails: 1, relics: 5 }, ['relic-scout']],
    [{ catches: 10, shinies: 1, badges: 1, kos: 50, champs: 1, trails: 1, relics: 24 }, []],
    [{ catches: 10, shinies: 1, badges: 1, kos: 50, champs: 1, trails: 1, relics: 25 }, ['keeper-of-lore']],
    [{ catches: 10, shinies: 1, badges: 1, kos: 50, champs: 1, trails: 1, relics: 25, sites: 5 }, ['site-seer']],
    [{ catches: 10, shinies: 1, badges: 1, kos: 50, champs: 1, trails: 1, relics: 25, sites: 5, campDecor: 4 }, ['camp-host']],
    [{ catches: 10, shinies: 1, badges: 1, kos: 50, champs: 1, trails: 1, relics: 25, sites: 5, campDecor: 4, wanderWins: 1 }, ['wanderers-rival']],
    [{ catches: 10, shinies: 1, badges: 1, kos: 50, champs: 1, trails: 1, relics: 25, sites: 5, campDecor: 4, wanderWins: 1, best: 50 }, ['high-flier']],
  ];
  let prev = 0;
  for (const [stats, expected] of steps) {
    const got = achievementEarn(ledger, stats).map(a => a.id);
    assert.deepEqual(got, expected);
    const count = Object.keys(ledger.earned).length;
    assert.ok(count >= prev);
    prev = count;
  }
  assert.equal(prev, 12);
  assert.equal(Object.keys(ledger.earned).length, 12);
  assert.equal(ledger.title, 'monster-slayer', 'first earned title stays equipped');
  for (const t of TITLES.filter(t => ledger.earned[t.id])) {
    assert.equal(achievementEquip(ledger, t.id), true, `equip ${t.id}`);
    assert.equal(ledger.title, t.id);
    assert.equal(achievementTitle(ledger).n, t.n);
  }
  const restored = achievementDefaults(JSON.parse(JSON.stringify(ledger)));
  assert.deepEqual(restored, ledger);
  assert.equal(Object.keys(restored.earned).length, 12);
});

test('Profile normalizes saved and legacy achievement ledgers on construction', () => {
  const prevStorage = globalThis.localStorage;
  try {
    delete globalThis.localStorage;
    const fresh = new Profile(data);
    assert.deepEqual(fresh.p.achievements, { earned: {}, at: {}, title: '', cosmetic: '', regionAt: {} }, 'Node/legacy missing storage yields an empty ledger');
    let stored = null;
    globalThis.localStorage = {
      getItem() {
        return stored;
      },
      setItem(k, v) {
        stored = v;
      },
    };
    const legacy = new Profile(data);
    assert.deepEqual(legacy.p.achievements, { earned: {}, at: {}, title: '', cosmetic: '', regionAt: {} }, 'profile without achievements is normalized');
    legacy.p.achievements = { earned: { collector: 1, bogus: 1 }, title: 'bogus' };
    legacy.p.badges = { 0: [0] };
    legacy.dirty = true;
    legacy.save();
    const loaded = new Profile(data);
    assert.deepEqual(loaded.p.achievements, { earned: { collector: 1 }, at: {}, title: '', cosmetic: '', regionAt: {} }, 'malformed saved ledger is sanitized on load');
    assert.equal(loaded.badges(0).length, 1, 'other profile fields still load');
  } finally {
    if (prevStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevStorage;
  }
  const s = src('../public/js/profile.js');
  assert.ok(s.includes("import { achievementDefaults } from '../../shared/achievements.js'"));
  assert.ok(s.includes('this.p.achievements = achievementDefaults(this.p.achievements)'));
});

test('achievements are client-side: world snapshots, mine and RNG are untouched', () => {
  const w = new World(data, { seed: 20261219, wilds: 0, events: false, story: false, trainers: false });
  w.players.clear();
  const p = w.addPlayer('Ash', w.starters[0], { lvl: 20 });
  const snapText = JSON.stringify(w.snapshot());
  const mineText = JSON.stringify(w.mine(p));
  assert.ok(!snapText.toLowerCase().includes('achievement'));
  assert.ok(!mineText.toLowerCase().includes('achievement'));
  assert.ok(!Object.hasOwn(w.snapshot(), 'achievements'));
  assert.ok(!Object.hasOwn(w.mine(p), 'achievements'));
  let draws = 0;
  const r = w.rand;
  w.rand = () => {
    draws++;
    return r();
  };
  const profile = { caught: { charmander: 9 }, best: 49, badges: { 0: [0] } };
  const me = { relics: [1, 2], disc: [3], camp: { decor: ['lantern'] } };
  achievementEarn(achievementDefaults(undefined), achievementStats(profile, me));
  achievementProgress(achievementStats(profile, me));
  achievementStats(profile, me);
  w.rand = r;
  assert.equal(draws, 0, 'achievement evaluation draws no world RNG');
  const s = src('../shared/achievements.js');
  assert.ok(!/\.rand\b|seed/.test(s.replace(/\/\/[^\n]*/g, '')), 'module never touches world RNG or seeds');
});

test('main.js wires tryAchievements into the tick, badge branch, Journey, info title and fixes questline order', () => {
  const main = src('../public/js/main.js');
  const impEnd = main.indexOf("} from '/shared/achievements.js';");
  const achImp = main.slice(main.lastIndexOf('import {', impEnd), impEnd);
  for (const name of ['ACHIEVEMENTS', 'achievementEarn', 'achievementRegions', 'achievementShowcase', 'regionProgress']) assert.match(achImp, new RegExp(`\\b${name}\\b`));
  assert.ok(main.includes('function tryAchievements(me)'));
  // Per-second tick: tryQuestline, then tryAchievements, then profile.save().
  const tickBlock = main.slice(main.indexOf('if (now - seenAt > 1000 && mine) {'), main.indexOf('stats.frameMs ='));
  assert.ok(tickBlock.includes('tryQuestline(me);'));
  assert.ok(tickBlock.indexOf('tryAchievements(me);') > tickBlock.indexOf('tryQuestline(me);'));
  assert.ok(tickBlock.indexOf('tryAchievements(me);') < tickBlock.indexOf('profile.save();'));
  // Badge branch tries questline + achievements before profile.save() (no save-before-claim window).
  const badgeBlock = main.slice(main.indexOf("} else if (e.k === 'badge' && mine) {"), main.indexOf("} else if (e.k === 'win') {"));
  assert.ok(badgeBlock.indexOf('tryAchievements(me);') > 0);
  assert.ok(badgeBlock.indexOf('tryAchievements(me);') < badgeBlock.indexOf('profile.save();'));
  assert.ok(main.includes('achievementTitle(profile.p.achievements)'));
  assert.ok(main.includes('Milestones'));
  assert.ok(main.includes('achievements unlocked'));
  assert.ok(main.includes('Achievement unlocked:') === false, 'feed text comes from the pure module');
  assert.ok(main.includes('ACHIEVEMENT_FEED.unlocked(a.n)'));
  assert.ok(main.includes('ACHIEVEMENT_FEED.equipped(label)'));
  assert.ok(main.includes('`Title: ${title.n}`'));
  assert.ok(main.includes('profile.p.achievements.title === a.id'), 'Journey title buttons show equipped state');
  // Questline audit fixes folded in: LAN BR guard and save order.
  assert.ok(main.includes("if (!me || me.dead || runMode === 'br' || me.mode === 'br') return null;"));
  assert.equal(main.includes('profile.save();\n    if (me) tryQuestline(me);'), false);
});

test('S2 sanity: region badges, timestamps, cosmetics and LAN-visible titles', () => {
  const profile = {
    badges: { 0: [0, 1, 2, 3, 4, 5, 6, 7] },
    champs: { 0: 1 },
    questlines: { 0: { claimed: 1 } },
  };
  const me = { relics: [0], disc: [0, 1] };
  assert.equal(regionProgress(profile, me)[0].complete, true);
  const ledger = achievementDefaults(undefined);
  const stats = achievementStats(profile, me);
  assert.equal(stats.regionBadges, 1);
  assert.ok(achievementEarn(ledger, stats, 5000).some(a => a.id === 'regional-ace'));
  assert.equal(ledger.at['regional-ace'], 5000);
  assert.equal(achievementRegions(ledger, regionProgress(profile, me), 6000)[0].at, 6000);
  assert.equal(achievementRegions(ledger, regionProgress(profile, me), 7000).length, 0, 'region stamps are once-only');
  achievementEarn(ledger, { ...stats, kos: 50 }, 5500);
  assert.equal(achievementEquipCosmetic(ledger, 'ember-pin'), true);
  assert.equal(achievementCosmetic(ledger).n, 'Ember Pin');
  assert.equal(achievementPublicTitle('camp-host'), 'Camp Host');
  const w = new World(data, { seed: 20261219, wilds: 0, events: false, story: false, trainers: false });
  w.players.clear();
  const p = w.addPlayer('Ash', w.starters[0], { opts: { title: 'camp-host' } });
  assert.equal(w.snapshot().p.find(q => q.id === p.id).ti, 'Camp Host');
  assert.equal(w.setAchievementTitle(p, 'high-flier'), true);
  assert.equal(w.snapshot().p.find(q => q.id === p.id).ti, 'High Flier');
  assert.equal(w.setAchievementTitle(p, 'not-a-title'), false);
  assert.ok(src('../server/room.mjs').includes('title: (m, p) => world.setAchievementTitle(p, m.id)'));
  assert.ok(src('../public/js/render.js').includes('p.ti ?'));
});
