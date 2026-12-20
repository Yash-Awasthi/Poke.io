// BR-STORY (user_requirement.md item 21): regional relics, lore, mysteries and side stories.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World, T } from '../shared/sim.js';
import { RELIC, RELIC_FEED, RELIC_RULE, RELICS, buildRelics, hash32 } from '../shared/story.js';
import { encodeSnapshot } from '../server/room.mjs';
import { decodeReplay, encodeReplay, makeReplay, playReplay } from '../shared/replay-player.js';

const FULL = new URL('../data/game.json', import.meta.url);
const SOURCE = fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(SOURCE));

const world = (seed = 20261219, opts = {}) => {
  const w = new World(data, { seed, wilds: 0, events: false, ...opts });
  w.players.clear();
  return w;
};
const anchor = (w, lvl = 20) => {
  const sp = w.starters[0];
  const h = w.addPlayer('Ash', sp, { lvl });
  w.place(h, sp, sp, lvl, 3000, 3000);
  h.prot = 0;
  return h;
};
const at = (h, r) => {
  h.x = r.x;
  h.y = r.y;
  return h;
};
const countRand = w => {
  let n = 0;
  const r = w.rand;
  w.rand = () => {
    n++;
    return r();
  };
  return () => {
    w.rand = r;
    return n;
  };
};
const countProgressRolls = w => {
  let n = 0;
  const orig = w.roll;
  w.roll = function (label, source, consumer) {
    if (source === 'progress') n++;
    return orig.call(this, label, source, consumer);
  };
  return () => {
    delete w.roll;
    return n;
  };
};

test('story module: constants and 25 original lore entries are frozen and pure', () => {
  assert.ok(Object.isFrozen(RELIC) && Object.isFrozen(RELICS) && Object.isFrozen(RELIC_FEED));
  assert.equal(RELIC.count, 25);
  assert.equal(RELIC.radius, 60);
  assert.equal(RELIC.expMul, 6);
  assert.equal(RELIC.expCapLvl, 50);
  assert.equal(RELIC.candyEvery, 5);
  assert.equal(RELICS.length, 25);
  assert.equal(typeof RELIC_RULE, 'string');
  const names = new Set();
  for (const r of RELICS) {
    assert.ok(Object.isFrozen(r));
    assert.ok(r.n && r.lore && r.lore.length > 10, 'relic entry has name and lore');
    assert.equal(names.has(r.n), false, `unique relic name ${r.n}`);
    names.add(r.n);
  }
  assert.equal(hash32('a', 1), hash32('a', 1));
  assert.notEqual(hash32('a', 1), hash32('a', 2));
  assert.match(RELIC_FEED.found('Ash', 'Ember Seal', 'Kanto'), /Ash uncovered the Ember Seal of Kanto!/);
  assert.match(RELIC_FEED.complete('Ash'), /uncovered every regional relic/);
  const src = fs.readFileSync(new URL('../shared/story.js', import.meta.url), 'utf8');
  assert.ok(!/Math\.random|Date\.now|new Date|performance\.now|window\.|document\./.test(src), 'story.js is deterministic and DOM-free');
  const wsrc = fs.readFileSync(new URL('../shared/world/story.js', import.meta.url), 'utf8');
  assert.ok(!/Math\.random|Date\.now|new Date|performance\.now/.test(wsrc), 'world/story.js is RNG/clock free');
});

test('buildRelics: 25 deterministic relics, one per region, in bounds on walkable land; seeds differ', () => {
  const w = world();
  assert.equal(w.relics.length, 25);
  assert.deepEqual(w.relics, buildRelics(w.seed, w.world), 'world relics match the pure builder');
  const w2 = world();
  assert.deepEqual(w.relics, w2.relics, 'same seed gives the same relics');
  const w3 = world(77);
  assert.notDeepEqual(w.relics, w3.relics, 'a different seed moves the relics');
  const blocked = new Set([T.TREE, T.WATER, T.LAVA, T.ROCK, T.SNOWTREE, T.CACTUS, T.BUILD, T.HOUSE, T.GRAVE, T.DEADTREE, T.PALM]);
  for (const r of w.relics) {
    assert.ok(r.id >= 0 && r.id < 25);
    assert.equal(r.region, r.id);
    assert.equal(r.radius, RELIC.radius);
    assert.equal(r.n, RELICS[r.id].n);
    assert.equal(r.lore, RELICS[r.id].lore);
    assert.ok(r.x >= 0 && r.x < 6000 * 32 && r.y >= 0 && r.y < 6000 * 32, `relic ${r.id} in bounds`);
    assert.equal(w.regionOf(r.x, r.y), r.region, `relic ${r.id} sits in its own region`);
    const t = w.tile(r.x, r.y);
    assert.ok(!blocked.has(t), `relic ${r.id} on walkable land (tile ${t})`);
  }
  assert.equal(new Set(w.relics.map(r => `${r.x},${r.y}`)).size, 25, 'relic coordinates are distinct');
});

test('discovery: collecting a relic grants capped bonus EXP and a lore text once, with no RNG draws', () => {
  const w = world();
  const h = anchor(w);
  const r = w.relics[0];
  at(h, r);
  const exp0 = h.exp;
  const lvlChunk = w.lvlChunk({ lvl: Math.min(RELIC.expCapLvl, h.lvl) });
  const draws = countRand(w);
  w.fx.length = 0;
  const got = w.stepRelics(h);
  assert.ok(Array.isArray(got) && got.length === 1 && got[0].id === r.id);
  assert.deepEqual(h.relics, [r.id]);
  assert.ok(h.exp >= exp0 + lvlChunk * RELIC.expMul - 1e-9, `bonus EXP granted (${h.exp - exp0})`);
  assert.equal(draws(), 0, 'relic discovery draws no main RNG');
  assert.ok(w.fx.some(f => f.k === 'txt' && f.id === h.id && f.s === RELIC_FEED.found(h.name, r.n, 'Kanto')));
  assert.ok(
    w.fx.some(f => f.k === 'feed' && f.s === RELIC_FEED.lore(r.lore)),
    'lore line is shared once',
  );
  // second call: once only
  w.fx.length = 0;
  assert.equal(w.stepRelics(h), null);
  assert.deepEqual(h.relics, [r.id]);
  assert.equal(w.fx.length, 0, 'no extra fx on revisit');
});

test('every fifth relic leaves a Rare Candy orb; earlier discoveries do not', () => {
  const w = world();
  const h = anchor(w);
  const rare0 = [...w.orbs.values()].filter(o => o.k === 'rare-candy').length;
  for (let i = 0; i < 4; i++) {
    at(h, w.relics[i]);
    w.stepRelics(h);
  }
  assert.equal([...w.orbs.values()].filter(o => o.k === 'rare-candy').length, rare0, 'no candy before the fifth relic');
  at(h, w.relics[4]);
  w.stepRelics(h);
  assert.equal([...w.orbs.values()].filter(o => o.k === 'rare-candy').length, rare0 + 1, 'fifth relic drops a Rare Candy');
  assert.equal(h.relics.length, 5);
});

test('only living humans in normal worlds discover relics; quiet mode allows discovery; wild/bot/dead/over/br skip', () => {
  const w = world();
  const h = anchor(w);
  at(h, w.relics[0]);
  const wild = w.addPlayer('', w.starters[1], { wild: true, lvl: 10, at: [w.relics[1].x, w.relics[1].y] });
  assert.equal(w.stepRelics(wild), null);
  const bot = w.addPlayer('bot', w.starters[1], { bot: true, lvl: 10, at: [w.relics[1].x, w.relics[1].y] });
  assert.equal(w.stepRelics(bot), null);
  h.dead = true;
  assert.equal(w.stepRelics(h), null);
  h.dead = false;
  w.over = 1;
  assert.equal(w.stepRelics(h), null);
  w.over = 0;
  w.mode = 'br';
  assert.equal(w.stepRelics(h), null, 'battle royale does not hand out relics');
  w.mode = 'ffa';
  w.quiet = true;
  assert.ok(w.stepRelics(h), 'quiet exploration mode still allows relic discovery');
  // non-finite position never discovers
  const w2 = world();
  const h2 = anchor(w2);
  h2.x = NaN;
  assert.equal(w2.stepRelics(h2), null);
});

test('snapshot and mine: relic count/id list are exposed without leaking hidden coordinates', () => {
  const w = world();
  const h = anchor(w);
  at(h, w.relics[2]);
  w.stepRelics(h);
  at(h, w.relics[5]);
  w.stepRelics(h);
  const snap = w.snapshot();
  const row = snap.p.find(r => r.id === h.id);
  assert.equal(row.relics, 2);
  assert.deepEqual(row.rs, [2, 5]);
  assert.equal(Object.hasOwn(snap, 'relics'), false, 'root snapshot does not expose relic coordinates');
  assert.deepEqual(w.mine(h).relics, [2, 5]);
  assert.equal(w.mine(h).relicTotal, 25);
  const parsed = JSON.parse(encodeSnapshot(snap).for(row, '', w.mine(h)));
  const wireRow = parsed.c.p.find(r => r.id === h.id);
  assert.equal(wireRow.relics, 2);
  assert.deepEqual(wireRow.rs, [2, 5]);
  assert.ok(!JSON.stringify(parsed).includes('undefined'));
});

test('other players keep separate relic lists', () => {
  const w = world();
  const a = anchor(w, 10);
  const b = w.addPlayer('Misty', w.starters[1], { lvl: 10 });
  w.place(b, w.starters[1], w.starters[1], 10, 3000, 3000);
  b.prot = 0;
  at(a, w.relics[0]);
  at(b, w.relics[0]);
  w.stepRelics(a);
  assert.deepEqual(a.relics, [0]);
  assert.deepEqual(b.relics || [], []);
  w.stepRelics(b);
  assert.deepEqual(b.relics, [0]);
});

test('reset preserves discovered relics and draws the usual 8 values', () => {
  const w = world();
  const h = anchor(w);
  at(h, w.relics[1]);
  w.stepRelics(h);
  const have = [...h.relics];
  const progressDraws = countProgressRolls(w);
  w.reset(h, h.pref || w.starters[0], 5, [h.x, h.y]);
  assert.deepEqual(h.relics, have, 'reset keeps relics');
  assert.equal(progressDraws(), 8, 'reset still draws 8 progress-stream values');
});

test('completing all 25 relics unlocks the completion feed and leaves 5 Rare Candy orbs', () => {
  const w = world();
  const h = anchor(w);
  w.fx.length = 0;
  for (const r of w.relics) {
    at(h, r);
    const got = w.stepRelics(h);
    assert.ok(got && got.length === 1, `relic ${r.id} discovered`);
  }
  assert.equal(h.relics.length, 25);
  assert.ok(
    w.fx.some(f => f.k === 'feed' && f.s === RELIC_FEED.complete(h.name)),
    'completion feed',
  );
  assert.equal([...w.orbs.values()].filter(o => o.k === 'rare-candy').length, 5, 'five candy orbs');
  assert.equal(w.stepRelics(h), null);
});

test('story:false builds no relics, discovery is a no-op and replays record the opt-out', () => {
  const w = new World(data, { seed: 20261219, wilds: 0, events: false, story: false });
  assert.deepEqual(w.relics, []);
  w.players.clear();
  const h = w.addPlayer('Ash', w.starters[0], { lvl: 20 });
  h.prot = 0;
  h.x = 3000;
  h.y = 3000;
  assert.equal(w.stepRelics(h), null);
  assert.equal(w.snapshot().p.find(r => r.id === h.id).relics, 0);
  const replay = makeReplay({ seed: 7, players: [{ name: 'me', sp: 'charmander' }], log: [], events: false, story: false });
  assert.equal(replay.story, false);
  assert.equal(replay.events, false);
  const out = playReplay(data, decodeReplay(encodeReplay(replay)));
  assert.deepEqual(out.relics, []);
  const back = playReplay(data, decodeReplay(encodeReplay(makeReplay({ seed: 7, players: [{ name: 'me', sp: 'charmander' }], log: [] }))));
  assert.equal(back.relics.length, 25, 'default replay worlds keep relics');
});

test('nearestRelic finds the nearest undiscovered relic within range', () => {
  const w = world();
  const h = anchor(w);
  const r0 = w.relics[0];
  h.x = r0.x;
  h.y = r0.y;
  const near = w.nearestRelic(h, 10);
  assert.ok(near && near.relic.id === r0.id && near.distance <= 10);
  assert.equal(w.stepRelics(h)?.length, 1);
  assert.equal(w.nearestRelic(h, 10), null, 'discovered relics are skipped');
  assert.equal(w.nearestRelic(h, Infinity)?.relic.id !== r0.id, true);
});
