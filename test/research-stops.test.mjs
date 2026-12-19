// BR-RESSTOPS (user_requirement.md item 16 GO-like optional): deterministic town research stops.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TILE } from '../shared/map.js';
import {
  RESEARCH_STOP,
  RESEARCH_STOP_RULE,
  RESEARCH_STOP_FEED,
  researchStopAtTown,
  researchStops,
  researchStopDefaults,
  stopReady,
  stopCooldownLeft,
  claimResearchStop,
} from '../shared/researchStops.js';
import { World } from '../shared/sim.js';
import { Profile } from '../public/js/profile.js';

const FULL = new URL('../data/game.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url)));
const src = rel => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

const towns = [
  { id: 0, n: 'Pallet Town', region: 0, x: 1000, y: 2000 },
  { id: 1, n: 'Viridian City', region: 0, x: 5000, y: 6000 },
  { id: 2, n: 'Rustboro City', region: 2, x: 90000, y: 70000 },
];

test('research stop module: frozen constants, rule/feed and purity', () => {
  assert.equal(RESEARCH_STOP.radius, 60);
  assert.equal(RESEARCH_STOP.cooldown, 120);
  assert.equal(RESEARCH_STOP.reward, 'candy');
  assert.equal(RESEARCH_STOP.dx, 4);
  assert.ok(Object.isFrozen(RESEARCH_STOP) && Object.isFrozen(RESEARCH_STOP_FEED));
  assert.ok(RESEARCH_STOP_RULE.includes('60 px') && RESEARCH_STOP_RULE.includes('120 s'));
  assert.ok(RESEARCH_STOP_FEED.claimed('Pallet Town').includes('Pallet Town'));
  assert.ok(RESEARCH_STOP_FEED.cooling(4.2).includes('5s'));
  const s = src('../shared/researchStops.js');
  for (const banned of ['Math.random', 'Date.now', 'performance.now', 'document', 'window', 'setTimeout']) {
    assert.equal(s.includes(banned), false, `researchStops.js must not use ${banned}`);
  }
});

test('stop placement is deterministic per seed/town and stays inside the paved town square', () => {
  for (const seed of [7, 20261219, 0]) {
    const a = researchStopAtTown(seed, towns[0]),
      b = researchStopAtTown(seed, towns[0]);
    assert.deepEqual(a, b, 'same seed + town is deterministic');
    assert.ok(Object.isFrozen(a));
    for (const t of towns) {
      const st = researchStopAtTown(seed, t);
      assert.equal(st.id, t.id);
      assert.equal(st.town, t.id);
      assert.equal(st.n, t.n);
      assert.equal(st.region, t.region);
      const dx = (st.x - t.x - TILE / 2) / TILE,
        dy = (st.y - t.y - TILE / 2) / TILE;
      assert.ok(Number.isInteger(dx) && dx >= -RESEARCH_STOP.dx && dx <= RESEARCH_STOP.dx, `dx in paved area: ${dx}`);
      assert.ok(Number.isInteger(dy) && dy >= 2 && dy <= 4, `dy in paved area: ${dy}`);
      assert.ok(Number.isFinite(st.x) && Number.isFinite(st.y));
    }
    assert.equal(researchStopAtTown(seed, null), null);
    assert.equal(researchStopAtTown(seed, { id: 1, x: NaN, y: 0 }), null);
  }
  const diff = [towns[0], towns[1], towns[2]].some(t => {
    const a = researchStopAtTown(7, t),
      b = researchStopAtTown(8, t);
    return a.x !== b.x || a.y !== b.y;
  });
  assert.ok(diff, 'different seeds move at least one stop');
});

test('researchStops returns one stop per valid town in order and tolerates malformed input', () => {
  assert.deepEqual(researchStops(7, null), []);
  assert.deepEqual(researchStops(7, 'nope'), []);
  const list = researchStops(7, [towns[0], null, towns[1], { ...towns[1], x: 999, y: 999 }, towns[2]]);
  assert.equal(list.length, 3, 'duplicate ids are dropped and invalid rows skipped');
  assert.deepEqual(
    list.map(s => s.id),
    [0, 1, 2],
  );
  assert.deepEqual(list, researchStops(7, towns));
  // Real world towns: one unique finite stop per town.
  const w = new World(data, { seed: 7, wilds: 0, events: false, story: false });
  const real = researchStops(7, w.towns);
  assert.equal(real.length, new Set(w.towns.map(t => t.id)).size);
  assert.ok(real.length >= 1);
  for (const st of real) {
    assert.ok(Number.isFinite(st.x) && Number.isFinite(st.y));
    assert.ok(Number.isInteger(st.region) && st.region >= 0);
  }
});

test('researchStopDefaults sanitizes legacy, malformed and prototype-polluted ledgers', () => {
  assert.deepEqual(researchStopDefaults(undefined), { last: {} });
  assert.deepEqual(researchStopDefaults(null), { last: {} });
  assert.deepEqual(researchStopDefaults([]), { last: {} });
  assert.deepEqual(researchStopDefaults('junk'), { last: {} });
  assert.deepEqual(researchStopDefaults({ last: { 0: 12.5, 2: -3, bad: 5, '01': 4, constructor: 9 } }), { last: { 0: 12.5 } });
  assert.deepEqual(researchStopDefaults({ 0: 5, 1: 10 }), { last: { 0: 5, 1: 10 } }, 'legacy bare map accepted');
  const proto = JSON.parse('{"last":{"__proto__":{"x":1},"3":7,"4":"8","5":1e99}}');
  const clean = researchStopDefaults(proto);
  assert.equal(clean.last['3'], 7);
  assert.equal(Object.hasOwn(clean.last, '4'), false);
  assert.equal(clean.last['5'], 1e12, 'timestamps capped');
  assert.equal(Object.hasOwn(clean.last, '__proto__'), false);
  assert.equal(stopReady({ last: {} }, 0, 0), true);
  assert.equal(stopReady({ last: {} }, '__proto__', 0), false);
});

test('stopReady and stopCooldownLeft honor the 120 s cooldown and fail closed on invalid input', () => {
  const ledger = { last: { 0: 1000 } };
  assert.equal(stopReady(ledger, 0, 1000), false);
  assert.equal(stopReady(ledger, 0, 1119.999), false);
  assert.equal(stopReady(ledger, 0, 1120), true, 'exact 120 s boundary is ready');
  assert.equal(stopReady(ledger, 0, 999), false, 'clock going backwards stays cooling');
  assert.equal(stopReady(ledger, 1, 10), true, 'unclaimed stop is ready');
  assert.equal(stopReady(ledger, -1, 2000), false);
  assert.equal(stopReady(ledger, 1.5, 2000), false);
  assert.equal(stopReady(ledger, 0, NaN), false);
  assert.equal(stopReady(ledger, 0, 1500, -5), false);
  assert.equal(stopCooldownLeft(ledger, 0, 1100), 20);
  assert.equal(stopCooldownLeft(ledger, 0, 1200), 0);
  assert.equal(stopCooldownLeft(ledger, 1, 1200), 0);
  assert.equal(stopCooldownLeft(ledger, 'x', 1200), 0);
});

test('claimResearchStop pays once per cooldown, mutates only on success and supports repeated cycles', () => {
  const ledger = { last: {} };
  assert.deepEqual(claimResearchStop(ledger, 0, 500), { ok: true, reward: 'candy' });
  assert.equal(ledger.last['0'], 500);
  assert.deepEqual(claimResearchStop(ledger, 0, 550), { ok: false, reason: 'cooldown', left: 70 });
  assert.equal(ledger.last['0'], 500, 'failed claim does not move the timestamp');
  assert.equal(claimResearchStop(ledger, 0, 619.9).ok, false);
  assert.deepEqual(claimResearchStop(ledger, 0, 620), { ok: true, reward: 'candy' });
  assert.equal(ledger.last['0'], 620);
  // Different stops have independent cooldowns.
  assert.equal(claimResearchStop(ledger, 1, 620).ok, true);
  // Invalid inputs fail closed without creating mutations.
  for (const bad of [null, undefined, [], 'x']) assert.equal(claimResearchStop(bad, 2, 100).reason, 'invalid');
  const before = JSON.stringify(ledger);
  assert.equal(claimResearchStop(ledger, -1, 100).reason, 'invalid');
  assert.equal(claimResearchStop(ledger, 1.2, 100).reason, 'invalid');
  assert.equal(claimResearchStop(ledger, 2, NaN).reason, 'invalid');
  assert.equal(claimResearchStop(ledger, 2, 100, -1).reason, 'invalid');
  assert.equal(JSON.stringify(ledger), before);
  // A bare/malformed ledger gains a last map on success.
  const legacy = { last: 'bad' };
  assert.equal(claimResearchStop(legacy, 3, 10).ok, true);
  assert.equal(legacy.last['3'], 10);
  assert.equal(claimResearchStop(legacy, 3, 10).ok, false);
});

test('Profile normalizes the stop ledger on load and persists claims across reload', () => {
  const prevStorage = globalThis.localStorage;
  try {
    delete globalThis.localStorage;
    const fresh = new Profile(data);
    assert.deepEqual(fresh.p.stops, { last: {} });
    let stored = null;
    globalThis.localStorage = {
      getItem() {
        return stored;
      },
      setItem(k, v) {
        stored = v;
      },
    };
    stored = JSON.stringify({ stops: { last: { 0: 42, bad: 9, 1: -5 } } });
    const loaded = new Profile(data);
    assert.deepEqual(loaded.p.stops, { last: { 0: 42 } });
    const res = claimResearchStop(loaded.p.stops, 2, 500);
    assert.equal(res.ok, true);
    loaded.dirty = true;
    loaded.save();
    const reloaded = new Profile(data);
    assert.equal(reloaded.p.stops.last['2'], 500);
    assert.equal(claimResearchStop(reloaded.p.stops, 2, 550).ok, false, 'cooldown survives reload');
  } finally {
    if (prevStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevStorage;
  }
});

test('client, renderer and docs wiring: visit radius, claim reward, map markers and panel line', () => {
  const main = src('../public/js/main.js');
  assert.ok(main.includes("from '/shared/researchStops.js'") && main.includes('researchStops(seed, towns)'));
  assert.ok(main.includes('function ensureStops()') && main.includes('ensureStops()'));
  assert.ok(main.includes('Math.hypot(mine.x - st.x, mine.y - st.y) > RESEARCH_STOP.radius') || main.includes('Math.hypot(mine.x - st.x, mine.y - st.y) <= RESEARCH_STOP.radius'));
  assert.ok(main.includes('claimResearchStop(profile.p.stops, st.id, nowSec)'));
  assert.ok(main.includes('src.reward(res.reward)') && main.includes('RESEARCH_STOP_FEED.claimed(st.n)'));
  assert.ok(main.includes("runMode !== 'br' && me.mode !== 'br'"), 'no research stops in Battle Royale');
  assert.ok(main.includes('Research stops: ${hereStops} in this region'));
  const profile = src('../public/js/profile.js');
  assert.ok(profile.includes("from '../../shared/researchStops.js'") && profile.includes('researchStopDefaults(this.p.stops)'));
  const render = src('../public/js/render.js');
  assert.ok(render.includes("from '/shared/researchStops.js'") && render.includes('researchStops(this.world.seed, this.towns)'));
  assert.ok(render.includes('this.stops = null') && render.includes('research stop markers on the world map'));
  assert.ok(render.includes('FX_TOKENS.level') && render.includes('g.arc(sx, sy, 2, 0, TWO_PI)'));
  const doc = src('../docs/RESEARCH_STOPS.md');
  const design = src('../docs/loop/designs/research-stops.md');
  assert.ok(doc.includes('shared/researchStops.js') && doc.includes('test/research-stops.test.mjs'));
  assert.ok(design.includes('item 16') && design.includes('60') && design.includes('120'));
});
