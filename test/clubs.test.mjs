// BR-CLUBS (user_requirement.md item 29): clubs with collective goals and one-time goal rewards.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World } from '../shared/sim.js';
import { CLUBS, CLUB_FEED, CLUB_RULE, clubClaim, clubDefaults, clubFor, clubJoin, clubLeave, clubProgress, clubStats } from '../shared/clubs.js';
import { Profile } from '../public/js/profile.js';

const FULL = new URL('../data/game.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url)));
const src = rel => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const clone = v => JSON.parse(JSON.stringify(v));
const STAT_KEYS = ['badges', 'champs', 'trails', 'catches', 'shinies', 'kos', 'wins', 'raids'];
const profileOf = o => ({ badges: {}, champs: {}, questlines: {}, caught: {}, shiny: {}, lines: {}, kos: 0, wins: 0, raids: 0, ...o });
const richProfile = () =>
  profileOf({
    badges: { 0: [0, 1, 2], 1: [0, 1] },
    champs: { 0: 1, 1: 1 },
    questlines: { 0: { claimed: 1 }, 1: { claimed: 1 } },
    caught: { a: 20, b: 20 },
    lines: { charmander: 10 },
    kos: 100,
    wins: 15,
    raids: 3,
  });

test('clubs module: constants, club goals, feeds and source are pure and frozen', () => {
  assert.ok(Object.isFrozen(CLUBS) && Object.isFrozen(CLUB_FEED));
  assert.equal(CLUBS.length, 4);
  const ids = new Set(),
    names = new Set();
  let goals = 0;
  for (const c of CLUBS) {
    assert.ok(Object.isFrozen(c) && Object.isFrozen(c.goals) && c.id && c.n && c.motto);
    assert.equal(ids.has(c.id), false, `unique club id ${c.id}`);
    assert.equal(names.has(c.n), false, `unique club name ${c.n}`);
    ids.add(c.id);
    names.add(c.n);
    assert.equal(c.goals.length, 3);
    const labels = new Set();
    for (const g of c.goals) {
      assert.ok(Object.isFrozen(g));
      assert.ok(STAT_KEYS.includes(g.k), `goal metric ${g.k} is a club stat`);
      assert.ok(Number.isInteger(g.need) && g.need > 0);
      assert.ok(g.label && !labels.has(g.label), 'goal labels unique per club');
      labels.add(g.label);
      goals++;
    }
  }
  assert.deepEqual([...ids], ['trailblazers', 'collectors', 'iron-league', 'horizon']);
  assert.equal(goals, 12);
  assert.equal(typeof CLUB_RULE, 'string');
  assert.equal(CLUB_FEED.joined('Horizon Club', 'One more ridge.'), 'Joined Horizon Club: One more ridge.');
  assert.equal(CLUB_FEED.left(), 'Left the club.');
  assert.equal(CLUB_FEED.claim('Trailblazers', 'Earn 2 gym badges'), 'Trailblazers club goal complete: Earn 2 gym badges!');
  assert.equal(clubFor('horizon').n, 'Horizon Club');
  assert.equal(clubFor('nope'), null);
  assert.equal(clubFor(null), null);
  assert.equal(clubFor(7), null);
  const s = src('../shared/clubs.js');
  assert.ok(!/Math\.random|Date\.now|new Date|performance\.now|window\.|document\./.test(s), 'clubs.js is deterministic and DOM-free');
});

test('clubDefaults sanitizes legacy, malformed and prototype-polluted ledgers', () => {
  for (const junk of [undefined, null, 'x', 42, [], true]) assert.deepEqual(clubDefaults(junk), { club: '', claimed: {} });
  assert.deepEqual(clubDefaults({}), { club: '', claimed: {} });
  const saved = {
    club: 'trailblazers',
    claimed: { trailblazers: [1, 0, true], collectors: [1, 'yes', 0], bogus: [1, 1, 1], horizon: 'nope' },
  };
  assert.deepEqual(clubDefaults(saved), { club: 'trailblazers', claimed: { trailblazers: [1, 0, 1], collectors: [1, 0, 0] } });
  assert.deepEqual(clubDefaults({ club: 'bogus', claimed: { 'iron-league': [true, true, true] } }), { club: '', claimed: { 'iron-league': [1, 1, 1] } });
  const inherited = Object.create({ club: 'horizon', claimed: { horizon: [1, 1, 1] } });
  assert.deepEqual(clubDefaults(inherited), { club: '', claimed: {} });
  const proto = JSON.parse('{"club":"__proto__","claimed":{"__proto__":[1,1,1],"constructor":[1,1,1],"trailblazers":[1,1,0]}}');
  const cleaned = clubDefaults(proto);
  assert.deepEqual(cleaned, { club: '', claimed: { trailblazers: [1, 1, 0] } });
  assert.equal(Object.getPrototypeOf(cleaned), Object.prototype);
  assert.deepEqual(clubDefaults(JSON.parse(JSON.stringify(cleaned))), cleaned);
  assert.deepEqual(clubDefaults(cleaned), cleaned);
});

test('clubStats totals profile fields, counts 10-catch shiny unlocks and tolerates legacy shapes', () => {
  const zero = { badges: 0, champs: 0, trails: 0, catches: 0, shinies: 0, kos: 0, wins: 0, raids: 0 };
  assert.deepEqual(clubStats(undefined), zero);
  assert.deepEqual(clubStats(null), zero);
  assert.deepEqual(clubStats('x'), zero);
  const rich = richProfile();
  const copy = clone(rich);
  assert.deepEqual(clubStats(rich), { badges: 5, champs: 2, trails: 2, catches: 40, shinies: 1, kos: 100, wins: 15, raids: 3 });
  assert.deepEqual(rich, copy, 'stats never mutate the profile');
  // Legacy shapes: junk arrays/strings ignored, claimed:true counts, shiny union with lines>=10 and unique roots.
  const odd = {
    badges: { 0: [0, 1], 1: 'x' },
    champs: { 0: 2, 1: -1 },
    questlines: { 0: { claimed: true }, 1: { claimed: 0 }, 2: null },
    caught: { a: 2.9, b: -5, c: '7' },
    shiny: { charmander: 1, pidgey: 'yes' },
    lines: { charmander: 10, squirtle: 9 },
    kos: 12.7,
    wins: NaN,
    raids: '3',
  };
  assert.deepEqual(clubStats(odd), { badges: 2, champs: 2, trails: 1, catches: 2, shinies: 1, kos: 12, wins: 0, raids: 0 });
});

test('clubJoin, clubLeave and clubProgress validate ids and show read-only goal progress', () => {
  const profile = profileOf({ badges: { 0: [0] }, champs: { 0: 1 }, questlines: { 0: { claimed: 1 } } });
  const empty = clubDefaults(undefined);
  assert.equal(clubProgress(empty, profile), null);
  assert.equal(clubJoin(null, 'horizon'), false);
  assert.equal(clubJoin(empty, 'bogus'), false);
  assert.equal(clubJoin(empty, null), false);
  assert.equal(clubJoin(empty, 7), false);
  assert.equal(clubJoin(empty, 'trailblazers'), true);
  assert.equal(empty.club, 'trailblazers');
  assert.deepEqual(empty.claimed.trailblazers, [0, 0, 0]);
  const p = clubProgress(empty, profile);
  assert.equal(p.id, 'trailblazers');
  assert.equal(p.name, 'Trailblazers');
  assert.equal(p.motto, 'Every road is a promise.');
  assert.equal(p.total, 3);
  assert.deepEqual(
    p.goals.map(g => [g.k, g.have, g.need, g.done, g.claimed]),
    [
      ['badges', 1, 2, false, false],
      ['trails', 1, 2, false, false],
      ['champs', 1, 1, true, false],
    ],
  );
  assert.equal(p.done, 1);
  assert.equal(p.complete, false);
  // Progress never mutates the ledger or profile.
  const ledgerCopy = clone(empty),
    profileCopy = clone(profile);
  clubProgress(empty, profile);
  assert.deepEqual(empty, ledgerCopy);
  assert.deepEqual(profile, profileCopy);
  // Leaving keeps claimed masks and clears the active club.
  assert.equal(clubLeave(empty), true);
  assert.equal(empty.club, '');
  assert.equal(clubProgress(empty, profile), null);
  assert.equal(clubLeave(null), false);
  // Re-joining restores the same mask.
  assert.equal(clubJoin(empty, 'trailblazers'), true);
  assert.equal(clubProgress(empty, profile).done, 1);
});

test('clubProgress clamps counts and reports partial and complete goals for each club', () => {
  const rich = richProfile();
  const ledger = clubDefaults(undefined);
  for (const c of CLUBS) {
    assert.equal(clubJoin(ledger, c.id), true);
    const p = clubProgress(ledger, rich);
    assert.equal(p.id, c.id);
    assert.equal(p.complete, true, `${c.id} complete on rich profile`);
    assert.equal(p.done, 3);
    for (const g of p.goals) assert.ok(g.have === g.need && g.done && !g.claimed);
  }
  // Partial data: Trailblazers at badges 1, trails 0, champs 0.
  clubJoin(ledger, 'trailblazers');
  let p = clubProgress(ledger, profileOf({ badges: { 0: [0] } }));
  assert.deepEqual(
    p.goals.map(g => [g.have, g.done]),
    [
      [1, false],
      [0, false],
      [0, false],
    ],
  );
  assert.equal(p.done, 0);
  // Collectors: catches 25 meets only the catch goal; a 10-catch line also unlocks shiny.
  clubJoin(ledger, 'collectors');
  p = clubProgress(ledger, profileOf({ caught: { a: 25 }, lines: { a: 10 } }));
  assert.deepEqual(
    p.goals.map(g => [g.k, g.have, g.done]),
    [
      ['catches', 25, true],
      ['shinies', 1, true],
      ['wins', 0, false],
    ],
  );
  assert.equal(p.done, 2);
  // Over-cap counts clamp to need.
  p = clubProgress(ledger, profileOf({ caught: { a: 999 }, lines: { a: 10 }, wins: 999 }));
  assert.equal(p.goals[0].have, 25);
  assert.equal(p.goals[2].have, 10);
  assert.equal(p.complete, true);
});

test('clubClaim pays each completed goal exactly once and rejects invalid claims', () => {
  const ledger = clubDefaults(undefined);
  const profile = profileOf({ badges: { 0: [0] }, champs: { 0: 1 }, questlines: { 0: { claimed: 1 } } });
  assert.equal(clubClaim(ledger, 0, profile), false, 'no active club yet');
  clubJoin(ledger, 'trailblazers');
  assert.equal(clubClaim(ledger, 0, profile), false, 'incomplete goal refused');
  assert.deepEqual(ledger.claimed.trailblazers, [0, 0, 0]);
  assert.equal(clubClaim(ledger, 2, profile), true, 'completed league goal claims');
  assert.deepEqual(ledger.claimed.trailblazers, [0, 0, 1]);
  assert.equal(clubClaim(ledger, 2, profile), false, 'second claim refused');
  assert.equal(clubClaim(ledger, -1, profile), false);
  assert.equal(clubClaim(ledger, 3, profile), false);
  assert.equal(clubClaim(ledger, 1.5, profile), false);
  assert.equal(clubClaim(null, 0, profile), false);
  const p = clubProgress(ledger, profile);
  assert.deepEqual(
    p.goals.map(g => g.claimed),
    [false, false, true],
  );
  assert.equal(p.done, 1);
  // Claim order is independent: the rich profile can claim goal 0 before later goals.
  clubJoin(ledger, 'horizon');
  assert.equal(clubClaim(ledger, 0, richProfile()), true);
  assert.deepEqual(ledger.claimed.horizon, [1, 0, 0]);
});

test('all four clubs can be joined in turn and their 12 goals claimed once across JSON round trips', () => {
  const ledger = clubDefaults(undefined);
  const rich = richProfile();
  let total = 0;
  for (const c of CLUBS) {
    assert.equal(clubJoin(ledger, c.id), true);
    for (let i = 0; i < 3; i++) {
      assert.equal(clubClaim(ledger, i, rich), true, `${c.id} goal ${i} claimed`);
      total++;
    }
    for (let i = 0; i < 3; i++) assert.equal(clubClaim(ledger, i, rich), false, 'repeat claims refused');
  }
  assert.equal(total, 12);
  assert.equal(ledger.club, 'horizon');
  const restored = clubDefaults(JSON.parse(JSON.stringify(ledger)));
  assert.deepEqual(restored, ledger);
  for (const c of CLUBS) assert.deepEqual(restored.claimed[c.id], [1, 1, 1]);
  // Switching back keeps every claimed bit.
  clubJoin(restored, 'trailblazers');
  const p = clubProgress(restored, rich);
  assert.deepEqual(
    p.goals.map(g => g.claimed),
    [true, true, true],
  );
  assert.equal(p.complete, true);
  // Claim bits stay sticky even if current stats drop below the thresholds.
  assert.equal(
    clubProgress(restored, profileOf({})).goals.every(g => g.claimed),
    true,
  );
  assert.equal(clubClaim(restored, 0, profileOf({})), false);
});

test('switching clubs preserves independent claimed masks and leaving keeps them for re-join', () => {
  const ledger = clubDefaults(undefined);
  const rich = richProfile();
  clubJoin(ledger, 'trailblazers');
  assert.equal(clubClaim(ledger, 0, rich), true);
  clubJoin(ledger, 'horizon');
  assert.equal(clubClaim(ledger, 1, rich), true);
  clubJoin(ledger, 'trailblazers');
  let p = clubProgress(ledger, rich);
  assert.deepEqual(
    p.goals.map(g => g.claimed),
    [true, false, false],
  );
  assert.deepEqual(ledger.claimed.horizon, [0, 1, 0]);
  // Leave keeps the trailblazers mask.
  clubLeave(ledger);
  assert.equal(clubProgress(ledger, rich), null);
  assert.deepEqual(ledger.claimed.trailblazers, [1, 0, 0]);
  clubJoin(ledger, 'horizon');
  p = clubProgress(ledger, rich);
  assert.deepEqual(
    p.goals.map(g => g.claimed),
    [false, true, false],
  );
});

test('Profile normalizes saved and legacy club ledgers on construction', () => {
  const prevStorage = globalThis.localStorage;
  try {
    delete globalThis.localStorage;
    const fresh = new Profile(data);
    assert.deepEqual(fresh.p.clubs, { club: '', claimed: {} }, 'missing storage yields an empty club ledger');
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
    assert.deepEqual(legacy.p.clubs, { club: '', claimed: {} });
    stored = JSON.stringify({ clubs: { club: 'bogus', claimed: { trailblazers: [1, 0, 1], bogus: [1, 1, 1] } } });
    const malformed = new Profile(data);
    assert.deepEqual(malformed.p.clubs, { club: '', claimed: { trailblazers: [1, 0, 1] } });
    malformed.p.clubs = { club: 'horizon', claimed: { horizon: [1, 1, 0] } };
    malformed.p.badges = { 0: [0, 1] };
    malformed.dirty = true;
    malformed.save();
    const wellFormed = new Profile(data);
    assert.deepEqual(wellFormed.p.clubs, { club: 'horizon', claimed: { horizon: [1, 1, 0] } });
    assert.equal(wellFormed.badges(0).length, 2, 'other profile fields still load');
  } finally {
    if (prevStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevStorage;
  }
  const s = src('../public/js/profile.js');
  assert.ok(s.includes("import { clubDefaults } from '../../shared/clubs.js'"));
  assert.ok(s.includes('this.p.clubs = clubDefaults(this.p.clubs)'));
});

test('clubs are client-side: world snapshot, mine and RNG are untouched', () => {
  const w = new World(data, { seed: 20261219, wilds: 0, events: false, story: false, trainers: false });
  w.players.clear();
  const p = w.addPlayer('Ash', w.starters[0], { lvl: 20 });
  const snapText = JSON.stringify(w.snapshot()).toLowerCase();
  const mineText = JSON.stringify(w.mine(p)).toLowerCase();
  assert.equal(snapText.includes('club'), false);
  assert.equal(mineText.includes('club'), false);
  assert.equal(Object.hasOwn(w.snapshot(), 'clubs'), false);
  assert.equal(Object.hasOwn(w.mine(p), 'clubs'), false);
  let draws = 0;
  const r = w.rand;
  w.rand = () => {
    draws++;
    return r();
  };
  const ledger = clubDefaults(undefined);
  const profile = richProfile();
  clubJoin(ledger, 'horizon');
  clubProgress(ledger, profile);
  clubClaim(ledger, 0, profile);
  w.rand = r;
  assert.equal(draws, 0, 'club evaluation draws no world RNG');
  const s = src('../shared/clubs.js');
  assert.ok(!/\.rand\b|seed/.test(s.replace(/\/\/[^\n]*/g, '')), 'module never touches world RNG or seeds');
});

test('main.js wires tryClubs into the tick, badge branch, Journey and Info card with once-only candy payouts', () => {
  const main = src('../public/js/main.js');
  assert.ok(main.includes("import { CLUBS, CLUB_FEED, clubClaim, clubDefaults, clubJoin, clubLeave, clubProgress } from '/shared/clubs.js'"));
  assert.ok(main.includes('function tryClubs(me)'));
  const tickBlock = main.slice(main.indexOf('if (now - seenAt > 1000 && mine) {'), main.indexOf('stats.frameMs ='));
  assert.ok(tickBlock.includes('tryAchievements(me);'));
  assert.ok(tickBlock.includes('tryClubs(me);'));
  assert.ok(tickBlock.indexOf('tryClubs(me);') > tickBlock.indexOf('tryAchievements(me);'));
  assert.ok(tickBlock.indexOf('tryClubs(me);') < tickBlock.indexOf('profile.save();'));
  const badgeBlock = main.slice(main.indexOf("} else if (e.k === 'badge' && mine) {"), main.indexOf("} else if (e.k === 'win') {"));
  assert.ok(badgeBlock.includes('tryClubs(me);'));
  assert.ok(badgeBlock.indexOf('tryClubs(me);') < badgeBlock.indexOf('profile.save();'));
  const fn = main.slice(main.indexOf('function tryClubs(me)'), main.indexOf('// Partner-assist HUD state'));
  assert.ok(fn.includes("src.reward('candy')"), 'completed goals pay one Rare Candy via the normal reward path');
  assert.ok(fn.includes("if (!me || me.dead || runMode === 'br' || me.mode === 'br') return before;"), 'dead players defer and LAN BR skips claims');
  assert.ok(fn.includes('clubClaim(profile.p.clubs, i, profile.p)'));
  assert.ok(main.includes("clubRow.append(el('b', '', 'Club')"));
  assert.ok(main.includes('`Join ${c.n}`'));
  assert.ok(main.includes("el('button', 'btn small', 'Leave club')"));
  assert.ok(main.includes('CLUB_FEED.joined(c.n, c.motto)'));
  assert.ok(main.includes('CLUB_FEED.claim(before.name, g.label)'));
  assert.ok(main.includes('`Club: ${clubNow.name}`'));
  const html = src('../public/index.html');
  assert.ok(!/clubBtn|Join Horizon|clubList/i.test(html), 'no new HTML buttons or ids');
});

test('club thresholds are reachable, distinct and claimable as profile totals grow', () => {
  const ledger = clubDefaults(undefined);
  assert.equal(clubJoin(ledger, 'collectors'), true);
  const profile = profileOf({ caught: { a: 24 }, wins: 9 });
  let p = clubProgress(ledger, profile);
  assert.equal(p.done, 0);
  assert.equal(clubClaim(ledger, 0, profile), false);
  // One more catch reaches the first threshold.
  profile.caught.a = 25;
  p = clubProgress(ledger, profile);
  assert.equal(p.goals[0].done, true);
  assert.equal(clubClaim(ledger, 0, profile), true);
  assert.equal(clubClaim(ledger, 0, profile), false);
  // Ten catches of one line count as a shiny unlock for the second goal.
  profile.lines.a = 10;
  assert.equal(clubStats(profile).shinies, 1);
  assert.equal(clubClaim(ledger, 1, profile), true);
  // Wins threshold completes the third goal.
  profile.wins = 10;
  p = clubProgress(ledger, profile);
  assert.equal(p.complete, true);
  assert.equal(clubClaim(ledger, 2, profile), true);
  assert.deepEqual(ledger.claimed.collectors, [1, 1, 1]);
  // Totals across all clubs: 12 goals, none requiring zero progress.
  assert.equal(
    CLUBS.reduce((n, c) => n + c.goals.length, 0),
    12,
  );
  assert.ok(CLUBS.every(c => c.goals.every(g => g.need >= 1)));
});
