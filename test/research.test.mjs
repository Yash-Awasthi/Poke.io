// BR-EGGS-b (user_requirement.md item 16): deterministic daily research (hatch/walk/duel) and wiring.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  RESEARCH,
  RESEARCH_RULE,
  RESEARCH_FEED,
  researchSeed,
  researchPlan,
  researchDefaults,
  researchEnsure,
  researchOn,
  researchRows,
  researchDoneCount,
  researchTitle,
} from '../shared/research.js';
import { dayKey, dailySeed } from '../shared/daily.js';
import { Profile } from '../public/js/profile.js';
import { Research } from '../public/js/research.js';

const FULL = new URL('../data/game.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url)));
const src = rel => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const at = iso => new Date(`${iso}T12:00:00Z`);
const clone = v => JSON.parse(JSON.stringify(v));

test('research module: frozen constants, feeds, titles and purity', () => {
  assert.equal(RESEARCH.count, 3);
  assert.deepEqual([...RESEARCH.kinds], ['hatch', 'walk', 'duel']);
  assert.equal(RESEARCH.reward, 'egg');
  assert.ok(RESEARCH.walkMin > 0 && RESEARCH.walkMin < RESEARCH.walkMax);
  assert.ok(RESEARCH.duelMin >= 1 && RESEARCH.duelMin <= RESEARCH.duelMax);
  assert.equal(RESEARCH.jumpMax, 800);
  assert.ok(Object.isFrozen(RESEARCH) && Object.isFrozen(RESEARCH.kinds) && Object.isFrozen(RESEARCH_FEED));
  assert.ok(RESEARCH_RULE.includes('hatch') && RESEARCH_RULE.includes('duel'));
  assert.equal(researchTitle({ k: 'hatch', need: 1 }), 'Hatch an egg');
  assert.equal(researchTitle({ k: 'walk', need: 600 }), 'Walk 600 px');
  assert.equal(researchTitle({ k: 'duel', need: 1 }), 'Win 1 friendly duel');
  assert.equal(researchTitle({ k: 'duel', need: 2 }), 'Win 2 friendly duels');
  assert.ok(RESEARCH_FEED.label({ k: 'walk', need: 600, have: 120 }).includes('120/600'));
  assert.ok(RESEARCH_FEED.done('Hatch an egg').includes('egg reward'));
  const s = src('../shared/research.js');
  for (const banned of ['Math.random', 'performance.now', 'document', 'window', 'setTimeout']) {
    assert.equal(s.includes(banned), false, `research.js must not use ${banned}`);
  }
});

test('researchPlan is deterministic per UTC day and emits hatch, walk, duel with egg rewards', () => {
  const d1 = at('2026-12-19'),
    d2 = at('2026-12-19');
  assert.equal(researchSeed(d1), researchSeed(d2));
  assert.notEqual(researchSeed(d1), researchSeed(at('2026-12-20')));
  const p1 = researchPlan(d1),
    p2 = researchPlan(d2);
  assert.deepEqual(p1, p2, 'same day gives the same plan');
  assert.equal(p1.length, 3);
  assert.deepEqual(
    p1.map(t => t.k),
    ['hatch', 'walk', 'duel'],
  );
  const key = dayKey(d1);
  for (const t of p1) {
    assert.equal(t.day, key);
    assert.equal(t.id, `${key}:${t.k}`);
    assert.equal(t.reward, 'egg');
    assert.ok(Number.isFinite(t.need) && t.need >= 1);
  }
  const walk = p1.find(t => t.k === 'walk'),
    duel = p1.find(t => t.k === 'duel'),
    hatch = p1.find(t => t.k === 'hatch');
  assert.equal(hatch.need, 1);
  assert.ok(walk.need >= RESEARCH.walkMin && walk.need <= RESEARCH.walkMax);
  assert.ok(duel.need >= RESEARCH.duelMin && duel.need <= RESEARCH.duelMax);
  const next = researchPlan(at('2026-12-20'));
  assert.notEqual(next[0].id, p1[0].id, 'next day gives new ids');
  assert.equal(next.length, 3);
  // Across many days the needs vary (not a fixed constant) while staying in bounds.
  const walks = new Set(),
    duels = new Set();
  for (let i = 1; i <= 20; i++) {
    const plan = researchPlan(at(`2026-12-${String(i).padStart(2, '0')}`));
    walks.add(plan.find(t => t.k === 'walk').need);
    duels.add(plan.find(t => t.k === 'duel').need);
  }
  assert.ok(walks.size > 3, 'walk needs vary by day');
  assert.ok(duels.size >= 1);
});

test('researchDefaults sanitizes fresh, malformed, wrong-day and partial same-day ledgers', () => {
  const day = at('2026-12-19'),
    key = dayKey(day);
  assert.deepEqual(
    researchDefaults(undefined, day).tasks.map(t => t.have),
    [0, 0, 0],
  );
  assert.deepEqual(
    researchDefaults(null, day).tasks.map(t => t.claimed),
    [false, false, false],
  );
  assert.deepEqual(researchDefaults('junk', day).tasks.length, 3);
  const stale = { day: '2026-12-18', tasks: [{ id: '2026-12-18:hatch', k: 'hatch', need: 1, have: 1, claimed: true }] };
  const fresh = researchDefaults(stale, day);
  assert.equal(fresh.day, key);
  assert.equal(
    fresh.tasks.every(t => t.have === 0 && t.claimed === false),
    true,
    'old day resets',
  );
  const partial = {
    day: key,
    tasks: [
      { id: `${key}:hatch`, k: 'hatch', need: 1, have: 5, claimed: true },
      { id: `${key}:walk`, k: 'walk', need: 500, have: 120, claimed: false },
      { id: `${key}:duel`, k: 'duel', need: 2, have: 99, claimed: false },
      { id: 'evil', k: 'catch', need: 1, have: 1, claimed: true },
    ],
  };
  const cleaned = researchDefaults(partial, day);
  assert.deepEqual(
    cleaned.tasks.map(t => t.k),
    ['hatch', 'walk', 'duel'],
  );
  const hatch = cleaned.tasks[0],
    walk = cleaned.tasks[1],
    duel = cleaned.tasks[2];
  assert.equal(hatch.have, 1);
  assert.equal(hatch.claimed, true);
  assert.equal(walk.have, 120);
  assert.equal(walk.claimed, false);
  assert.equal(duel.have, duel.need, 'have clamped to need');
  assert.equal(duel.claimed, false, 'clamped progress is not auto-claimed');
  // Claimed only counts when complete.
  const lying = { day: key, tasks: [{ id: `${key}:hatch`, k: 'hatch', need: 1, have: 0, claimed: true }] };
  assert.equal(researchDefaults(lying, day).tasks[0].claimed, false);
  assert.equal(JSON.stringify(researchDefaults(cleaned, day)), JSON.stringify(cleaned), 'idempotent');
});

test('researchOn advances hatch/walk/duel tasks, marks completion claimed once and returns newly completed tasks', () => {
  const day = at('2026-12-19');
  const st = researchDefaults(null, day);
  const plan = researchPlan(day);
  const walkNeed = plan.find(t => t.k === 'walk').need,
    duelNeed = plan.find(t => t.k === 'duel').need;
  // Invalid events and non-positive/oversized walk deltas do nothing.
  for (const ev of [null, {}, { k: 'catch' }, { k: 'walk', d: 0 }, { k: 'walk', d: -50 }, { k: 'walk', d: RESEARCH.jumpMax + 1 }, { k: 'walk', d: NaN }, { k: 'walk', d: Infinity }]) {
    assert.deepEqual(researchOn(st, ev, day), []);
  }
  assert.equal(
    st.tasks.every(t => t.have === 0),
    true,
  );
  assert.deepEqual(
    researchOn(st, { k: 'hatch' }, day).map(t => t.k),
    ['hatch'],
  );
  assert.equal(st.tasks[0].have, 1);
  assert.equal(st.tasks[0].claimed, true);
  assert.deepEqual(researchOn(st, { k: 'hatch' }, day), [], 'claimed hatch pays once');
  assert.equal(st.tasks[0].have, 1);
  assert.deepEqual(researchOn(st, { k: 'walk', d: 100 }, day), []);
  assert.equal(st.tasks[1].have, 100);
  const big = researchDefaults(null, day);
  big.tasks[1].need = 2000;
  assert.deepEqual(researchOn(big, { k: 'walk', d: RESEARCH.jumpMax }, day), []);
  assert.equal(big.tasks[1].have, RESEARCH.jumpMax, 'jumpMax is accepted (exact boundary)');
  researchOn(big, { k: 'walk', d: RESEARCH.jumpMax + 1 }, day);
  assert.equal(big.tasks[1].have, RESEARCH.jumpMax, 'jumpMax + 1 is ignored');
  const before = st.tasks[1].have;
  researchOn(st, { k: 'walk', d: 1 }, day);
  assert.equal(st.tasks[1].have, before + 1);
  st.tasks[1].have = walkNeed - 1;
  assert.deepEqual(
    researchOn(st, { k: 'walk', d: 5 }, day).map(t => t.k),
    ['walk'],
  );
  assert.equal(st.tasks[1].have, walkNeed, 'clamped at need');
  assert.equal(st.tasks[1].claimed, true);
  assert.deepEqual(researchOn(st, { k: 'walk', d: 100 }, day), [], 'claimed walk pays once');
  assert.equal(st.tasks[2].have, 0);
  st.tasks[2].have = duelNeed - 1;
  assert.deepEqual(
    researchOn(st, { k: 'duel', n: 3 }, day).map(t => t.k),
    ['duel'],
  );
  assert.equal(st.tasks[2].have, duelNeed);
  assert.equal(st.tasks[2].claimed, true);
  assert.equal(researchDoneCount(st, day), 3);
  // Unknown kinds in state are ignored, duplicate idempotent JSON round-trip.
  assert.deepEqual(researchOn(clone(st), { k: 'duel' }, day), []);
});

test('research day rollover resets progress and allows fresh rewards; researchRows does not mutate state', () => {
  const d1 = at('2026-12-19'),
    d2 = at('2026-12-20');
  const st = researchDefaults(null, d1);
  assert.equal(researchOn(st, { k: 'hatch' }, d1).length, 1);
  assert.equal(researchDoneCount(st, d1), 1);
  assert.equal(researchDoneCount(st, d2), 0, 'next day view is fresh without mutating yet');
  assert.equal(st.day, dayKey(d1), 'rows for another day do not mutate saved day');
  assert.equal(researchEnsure(st, d1), st, 'same day returns same state object');
  assert.deepEqual(
    researchOn(st, { k: 'hatch' }, d2).map(t => t.k),
    ['hatch'],
    'event on new day rolls over and completes',
  );
  assert.equal(st.day, dayKey(d2));
  assert.equal(researchDoneCount(st, d2), 1);
  const rows = researchRows(st, d2);
  rows[0].have = 999;
  rows[0].claimed = 'tampered';
  assert.equal(st.tasks[0].have, 1, 'returned rows are fresh copies');
  assert.notEqual(rows, st.tasks);
});

test('Research wrapper persists progress, marks profile dirty and reports newly completed tasks once', () => {
  const prevStorage = globalThis.localStorage;
  try {
    delete globalThis.localStorage;
    const profile = new Profile(data);
    const r = new Research(profile);
    profile.dirty = false;
    const day = new Date();
    const rows = r.rows(day);
    assert.equal(rows.length, 3);
    assert.equal(r.on({ k: 'hatch' }, day).length, 1);
    assert.equal(profile.dirty, true);
    assert.equal(r.rows(day).filter(t => t.claimed).length, 1);
    assert.deepEqual(r.on({ k: 'hatch' }, day), [], 'claimed tasks stay paid');
    const plan = researchPlan(day),
      walkNeed = plan.find(t => t.k === 'walk').need;
    profile.dirty = false;
    assert.deepEqual(r.on({ k: 'walk', d: 50 }, day), []);
    assert.equal(profile.dirty, true, 'partial progress marks dirty');
    assert.equal(r.on({ k: 'walk', d: researchRows(profile.p.research, day)[1].need - 50 + 1 }, day).length, 1);
    assert.equal(r.rows(day)[1].have, walkNeed);
    // Invalid day rollover sanitizes and reports dirty.
    profile.p.research = { day: '1999-01-01', tasks: [] };
    profile.dirty = false;
    const fresh = r.ensure(day);
    assert.equal(fresh.day, dayKey(day));
    assert.equal(profile.dirty, true);
  } finally {
    if (prevStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevStorage;
  }
});

test('JSON round-trip of research state preserves day, progress and claimed flags', () => {
  const day = at('2026-12-19');
  let st = researchDefaults(null, day);
  researchOn(st, { k: 'hatch' }, day);
  researchOn(st, { k: 'walk', d: 123 }, day);
  const copy = clone(st);
  const again = researchDefaults(copy, day);
  assert.deepEqual(again, st);
  assert.equal(again.tasks[0].claimed, true);
  assert.equal(again.tasks[1].have, 123);
});

test('quests.js replaces Math.random with deterministic dailySeed/LCG rolling', () => {
  const q = src('../public/js/quests.js');
  assert.equal(/Math\.random/.test(q), false, 'no Math.random in quests.js');
  assert.ok(q.includes("import { dailySeed } from '/shared/daily.js'"));
  assert.ok(q.includes('function questRand(profile)') && q.includes('dailySeed()') && q.includes('1664525') && q.includes('1013904223'));
  assert.ok(q.includes('const rand = questRand(this.profile)') && q.includes('roll(ctx, rand)'));
  // Seeded quest rolling is still pure given the same profile counters.
  assert.equal(q.includes('profile.bump('), true);
  assert.ok(q.includes('reshuffle') || q.includes('rolld') || q.includes('roll(ctx, rand)'));
});

test('daily research integrates into profile: construction sanitizes and save persists across reload', () => {
  const prevStorage = globalThis.localStorage;
  try {
    let stored = null;
    globalThis.localStorage = {
      getItem() {
        return stored;
      },
      setItem(k, v) {
        stored = v;
      },
    };
    const p = new Profile(data);
    const r = new Research(p);
    r.on({ k: 'hatch' });
    p.save();
    const reloaded = new Profile(data);
    const r2 = new Research(reloaded);
    assert.equal(r2.rows().filter(t => t.claimed).length, 1, 'claimed research persists across reload');
    assert.deepEqual(r2.on({ k: 'hatch' }), [], 'already claimed after reload');
  } finally {
    if (prevStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevStorage;
  }
});

test('research completion requests egg reward once per task and does not draw world RNG', () => {
  const day = at('2026-12-19');
  const st = researchDefaults(null, day);
  const calls = [];
  const reward = kind => calls.push(kind);
  for (const ev of [{ k: 'hatch' }, { k: 'hatch' }, { k: 'duel', n: 2 }]) {
    for (const t of researchOn(st, ev, day)) reward(t.reward);
  }
  assert.deepEqual(calls, ['egg', 'egg'], 'two distinct completed tasks paid once each');
  const main = src('../public/js/main.js');
  assert.ok(main.includes('function researchDone(list)') && main.includes("src.reward('egg')"));
  assert.ok(main.includes("researchDone(research.on({ k: 'walk', d }))"));
  assert.ok(main.includes("researchDone(research.on({ k: 'duel' }))"));
  assert.ok(main.includes("researchDone(research.on({ k: 'hatch' }))"));
  const docs = src('../docs/loop/designs/research-candy.md');
  assert.ok(docs.includes('test/research.test.mjs') && docs.includes('test/candy.test.mjs'));
  assert.ok(docs.includes('optional') || docs.includes('Research stops'));
});
