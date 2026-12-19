// BR-EGGS-S2 (user_requirement.md item 16 depth): egg rarity tiers, waiting list and egg inventory panel.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EGG, EGG_TIERS, EGG_TIER_BY_ID, EGG_TIER_BY_SRC, EGG_FEED, eggTierFor, eggTierInfo, eggProgress } from '../shared/eggs.js';
import { World } from '../shared/sim.js';

const FULL = new URL('../data/game.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url)));
const src = rel => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

function mkWorld(seed = 7) {
  return new World(data, { seed, wilds: 0, events: false, story: false });
}

test('egg tier table is frozen, ordered and maps sources to tiers deterministically', () => {
  assert.equal(EGG_TIERS.length, 3);
  assert.deepEqual(
    EGG_TIERS.map(t => t.id),
    ['common', 'uncommon', 'rare'],
  );
  assert.deepEqual(
    EGG_TIERS.map(t => t.hatchLvl),
    [5, 8, 10],
  );
  assert.ok(Object.isFrozen(EGG_TIERS) && EGG_TIERS.every(t => Object.isFrozen(t)));
  assert.ok(Object.isFrozen(EGG_TIER_BY_SRC) && Object.isFrozen(EGG_TIER_BY_ID));
  assert.equal(eggTierFor('daycare'), 'common');
  assert.equal(eggTierFor('tree'), 'common');
  assert.equal(eggTierFor('raid'), 'uncommon');
  assert.equal(eggTierFor('quest'), 'rare');
  assert.equal(eggTierFor('wild'), 'common');
  assert.equal(eggTierFor('bogus'), 'common');
  assert.equal(eggTierFor('__proto__'), 'common');
  assert.equal(eggTierFor(null), 'common');
  assert.equal(eggTierInfo('quest'), EGG_TIER_BY_ID.rare);
  assert.equal(eggTierInfo('raid').hatchLvl, 8);
  assert.equal(eggTierInfo('nope'), EGG_TIER_BY_ID.common);
  assert.equal(EGG.hatchLvl, 5, 'base hatch level unchanged');
  assert.equal(EGG.need, 1200, 'all tiers share EGG.need (existing timing contract)');
  assert.ok(EGG_FEED.got('quest').includes('Rare'));
  assert.ok(EGG_FEED.got('tree').includes('Common'));
  assert.ok(eggProgress({ walked: 600, need: 1200 }) === 0.5);
});

test('giveEgg stamps source tier on active and waiting eggs and mine exposes the waiting list', () => {
  const w = mkWorld(7);
  const p = w.addPlayer('Ash', 'charmander');
  const fresh = w.mine(p);
  assert.deepEqual(fresh.waiting, [], 'fresh player has no waiting eggs');
  assert.equal(fresh.incubator, null);
  const a = w.giveEgg(p, 'daycare');
  assert.equal(a.tier, 'common');
  assert.equal(p.incubator.tier, 'common');
  assert.equal(p.incubator.need, EGG.need);
  const b = w.giveEgg(p, 'raid');
  assert.equal(b.tier, 'uncommon');
  const c = w.giveEgg(p, 'quest');
  assert.equal(c.tier, 'rare');
  const d = w.giveEgg(p, 'tree');
  assert.equal(d.tier, 'common');
  const m = w.mine(p);
  assert.equal(m.eggs, 3);
  assert.equal(m.incubator.tier, 'common');
  assert.equal(m.waiting.length, 3);
  assert.deepEqual(
    m.waiting.map(e => e.tier),
    ['uncommon', 'rare', 'common'],
  );
  assert.deepEqual(
    m.waiting.map(e => e.src),
    ['raid', 'quest', 'tree'],
  );
  for (const e of m.waiting) {
    assert.ok(Array.isArray(e.pool) && e.pool.length >= 1);
    assert.equal(e.need, EGG.need);
    assert.equal(e.walked, 0);
  }
  // Returned pools are copies; mutating mine.waiting does not touch live eggs.
  m.waiting[0].pool.push('not-a-species');
  m.waiting[0].tier = 'rare';
  assert.equal(p.eggs[0].tier, 'uncommon');
  assert.equal(p.eggs[0].pool.includes('not-a-species'), false);
});

test('hatch level follows tier (common 5, uncommon 8, rare 10) while need and one-fx behavior stay intact', () => {
  const w = mkWorld(7);
  const p = w.addPlayer('Ash', 'charmander');
  p.party = [];
  p.pc = [];
  p.x = 1000;
  p.y = 1000;
  for (const [tier, lvl, sp] of [
    ['common', 5, 'charmander'],
    ['uncommon', 8, 'squirtle'],
    ['rare', 10, 'bulbasaur'],
  ]) {
    p.incubator = { pool: [sp], need: EGG.need, walked: EGG.need, src: 'test', tier };
    w.fx.length = 0;
    const res = w.hatchEgg(p);
    assert.ok(res, `hatched ${tier}`);
    assert.equal(res.base, sp);
    const hatched = p.party.find(m => m.sp === sp) || p.pc.find(m => m.sp === sp);
    assert.ok(hatched);
    assert.equal(hatched.lvl, lvl, `${tier} egg hatches at level ${lvl}`);
    const hatchFx = w.fx.filter(f => f.k === 'hatch');
    assert.equal(hatchFx.length, 1);
    assert.equal(hatchFx[0].tier, tier);
  }
  assert.equal(p.hatched, 3);
});

test('next waiting egg auto-starts with its tier/source preserved and unknown tier values sanitize to common', () => {
  const w = mkWorld(7);
  const p = w.addPlayer('Ash', 'charmander');
  p.incubator = { pool: ['charmander'], need: 100, walked: 100, src: 'daycare', tier: 'common' };
  p.eggs = [
    { pool: ['squirtle'], need: 100, walked: 0, src: 'raid', tier: 'uncommon' },
    { pool: ['bulbasaur'], need: 100, walked: 0, src: 'mystery', tier: 'bogus' },
  ];
  w.hatchEgg(p);
  assert.ok(p.incubator);
  assert.equal(p.incubator.src, 'raid');
  assert.equal(p.incubator.tier, 'uncommon');
  assert.equal(p.incubator.walked, 0);
  w.hatchEgg(p);
  assert.equal(p.incubator.tier, 'common', 'unknown stored tier falls back to source/common mapping');
  assert.equal(p.incubator.src, 'mystery');
  assert.equal(w.mine(p).incubator.tier, 'common');
  // Missing tier on manual eggs uses source mapping.
  const q = w.addPlayer('Misty', 'squirtle');
  q.incubator = { pool: ['squirtle'], need: 100, walked: 0, src: 'quest' };
  assert.equal(w.mine(q).incubator.tier, 'rare');
});

test('tier display data stays pure and deterministic with no extra RNG in giveEgg/mine', () => {
  const w = mkWorld(7);
  const p = w.addPlayer('Ash', 'charmander');
  let draws = 0;
  const orig = w.rand;
  w.rand = (...a) => {
    draws++;
    return orig.apply(w, a);
  };
  w.giveEgg(p, 'daycare');
  w.giveEgg(p, 'raid');
  w.giveEgg(p, 'quest');
  w.mine(p);
  w.rand = orig;
  assert.equal(draws, 0, 'tiers/waiting list draw no world RNG');
  const a = mkWorld(7),
    b = mkWorld(7);
  const pa = a.addPlayer('Ash', 'charmander'),
    pb = b.addPlayer('Ash', 'charmander');
  for (const s of ['daycare', 'raid', 'quest']) {
    a.giveEgg(pa, s);
    b.giveEgg(pb, s);
  }
  assert.deepEqual(a.mine(pa), b.mine(pb));
  const eggsSrc = src('../shared/eggs.js');
  assert.ok(eggsSrc.includes('EGG_TIERS') && eggsSrc.includes('eggTierFor') && eggsSrc.includes('eggTierInfo'));
  for (const banned of ['Math.random', 'Date.now', 'performance.now', 'document', 'window']) {
    assert.equal(eggsSrc.includes(banned), false, `eggs.js must not use ${banned}`);
  }
});

test('client wiring: Journey egg/incubator inventory panel, tier labels and map line', () => {
  const main = src('../public/js/main.js');
  assert.ok(main.includes('EGG_TIER_BY_ID') && main.includes("from '/shared/eggs.js'"));
  assert.ok(main.includes('BR-EGGS-S2: dedicated egg and incubator inventory panel'));
  assert.ok(main.includes('Incubator: ${tier.n} egg') && main.includes('Waiting ${i + 1}: ${tier.n} egg'));
  assert.ok(main.includes('Waiting eggs: 0/${EGG.max}'));
  assert.ok(main.includes('eggPanel.append') && main.includes('box.append(eggPanel)'));
  assert.ok(main.includes("incubating ${EGG_TIER_BY_ID[inc.tier]?.n || 'Common'}"));
  const design = src('../docs/loop/designs/eggs-s2.md');
  const doc = src('../docs/EGGS.md');
  assert.ok(design.includes('item 16') && design.includes('EGG_TIERS') && design.includes('eggs-s2.test.mjs'));
  assert.ok(doc.includes('Rarity tiers') || doc.includes('BR-EGGS-S2'));
});
