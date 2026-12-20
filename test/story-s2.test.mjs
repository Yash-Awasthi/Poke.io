// BR-STORY-S2 (user_requirement.md item 21): relic markers/art, collection journal, regional mystery chains,
// keeper hints via nearestRelic, LAN find visibility and relic trading.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World, REGIONS } from '../shared/sim.js';
import { RELIC, RELIC_FEED, RELIC_RULE, RELICS, STORY, MYSTERY_STEPS, MYSTERIES, MYSTERY_EPILOGUES, buildRelics, compassDir, hash32, mysteryFor, relicJournal } from '../shared/story.js';
import { createRoom, encodeSnapshot } from '../server/room.mjs';
import { regionRows } from '../public/js/worldmap.js';

const FULL = new URL('../data/game.json', import.meta.url);
const SOURCE = fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(SOURCE));
const src = rel => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const quiet = { log() {}, warn() {} };

const world = (seed = 20261219, opts = {}) => {
  const w = new World(data, { seed, wilds: 0, events: false, trainers: false, ...opts });
  w.players.clear();
  return w;
};
const anchor = (w, name = 'Ash', lvl = 20) => {
  const sp = w.starters[0];
  const h = w.addPlayer(name, sp, { lvl });
  w.place(h, sp, sp, lvl, 3000, 3000);
  h.prot = 0;
  return h;
};
const at = (h, r) => {
  h.x = r.x;
  h.y = r.y;
  return h;
};
const keeper = (w, x, y, region = 0, name = 'Keeper One') => {
  const npc = w.addPlayer(name, w.starters[0], { npc: { kind: 'gym', region, idx: 0, name }, lvl: 30 });
  w.place(npc, npc.pref, npc.pref, 30, x, y);
  npc.home = [x, y];
  npc.dormant = true;
  return npc;
};
const farSpot = w => {
  for (let y = 1200; y < 3100; y += 320)
    for (let x = 1200; x < 3100; x += 320) {
      if (w.relics.every(r => Math.hypot(r.x - x, r.y - y) > 120)) return [x, y];
    }
  return [3000, 3000];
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
function fakeSocket() {
  const handlers = {};
  const sent = [];
  return {
    readyState: 1,
    sent,
    on(ev, fn) {
      handlers[ev] = fn;
    },
    send(s) {
      sent.push(JSON.parse(s));
    },
    close() {
      this.readyState = 3;
    },
    fire(ev, arg) {
      handlers[ev]?.(arg);
    },
    last(type) {
      return sent.filter(m => m.t === type).at(-1);
    },
  };
}

test('story-s2 module: constants, 25 mysteries, compass, journal, feeds and source purity', () => {
  assert.ok(Object.isFrozen(STORY) && Object.isFrozen(MYSTERY_STEPS) && Object.isFrozen(MYSTERIES) && Object.isFrozen(MYSTERY_EPILOGUES));
  assert.deepEqual({ ...STORY }, { steps: 3, hintRange: 300, hintCd: 5, tradeRange: 220, tradeCd: 15, mysteryExpMul: 4 });
  assert.equal(RELIC.reachTiles, 128);
  assert.equal(MYSTERY_STEPS.length, 3);
  assert.deepEqual(
    MYSTERY_STEPS.map(s => s.k),
    ['relic', 'keeper', 'site'],
  );
  assert.equal(MYSTERIES.length, 25);
  for (let r = 0; r < 25; r++) {
    const m = MYSTERIES[r];
    assert.ok(Object.isFrozen(m));
    assert.equal(m.region, r);
    assert.equal(m.title, `${REGIONS[r].n} Mystery`);
    assert.equal(m.relic, RELICS[r].n);
    assert.ok(m.epilogue.includes(REGIONS[r].n) && m.epilogue.includes(RELICS[r].n), `epilogue mentions region and relic for ${r}`);
    assert.equal(m.steps, MYSTERY_STEPS);
    assert.equal(mysteryFor(r), m);
  }
  assert.equal(mysteryFor(-1), null);
  assert.equal(mysteryFor(25), null);
  assert.equal(mysteryFor(1.5), null);
  assert.equal(compassDir(10, 0), 'east');
  assert.equal(compassDir(10, 10), 'south-east');
  assert.equal(compassDir(0, 10), 'south');
  assert.equal(compassDir(-10, 10), 'south-west');
  assert.equal(compassDir(-10, 0), 'west');
  assert.equal(compassDir(-10, -10), 'north-west');
  assert.equal(compassDir(0, -10), 'north');
  assert.equal(compassDir(10, -10), 'north-east');
  assert.equal(compassDir(0, 0), 'nearby');
  assert.equal(compassDir(NaN, 1), 'nearby');
  // Journal: 25 rows, hidden entries carry no lore, mystery steps clamp to 0..3 with chapter/epilogue.
  const journal = relicJournal([0, 2, 99, 'x', -1, 2], [1, 9, 2, -4]);
  assert.equal(journal.length, 25);
  assert.equal(journal[0].found, true);
  assert.equal(journal[0].lore, RELICS[0].lore);
  assert.equal(journal[0].mystery, 1);
  assert.equal(journal[0].chapter, MYSTERY_STEPS[0].label);
  assert.equal(journal[0].epilogue, '');
  assert.equal(journal[1].found, false);
  assert.equal(journal[1].lore, '');
  assert.equal(journal[1].mystery, 3);
  assert.equal(journal[1].epilogue, MYSTERIES[1].epilogue);
  assert.equal(journal[2].found, true);
  assert.equal(journal[2].mystery, 2);
  assert.equal(journal[2].chapter, MYSTERY_STEPS[1].label);
  assert.equal(journal[3].mystery, 0);
  assert.equal(journal[3].chapter, '');
  assert.equal(
    relicJournal(null).every(r => !r.found && r.mystery === 0),
    true,
  );
  // Feeds.
  assert.match(RELIC_FEED.hint('Brock', 'Kanto', 'north', 42), /Brock: "The nearest hidden relic lies north, in Kanto, about 42 paces away\."/);
  assert.match(RELIC_FEED.hintNone('Brock'), /every regional relic already/);
  assert.match(RELIC_FEED.hintCool('Brock', 2.1), /3s/);
  assert.match(RELIC_FEED.mysteryStep('Kanto', 2, 3, 'Keeper consulted'), /^Kanto Mystery 2\/3: Keeper consulted$/);
  assert.match(RELIC_FEED.mysteryDone('Kanto', 'The end.'), /^Kanto Mystery complete! The end\.$/);
  assert.match(RELIC_FEED.mysteryAnnounce('Ash', 'Kanto'), /^Ash completed the Kanto Mystery!$/);
  assert.match(RELIC_FEED.relicTraded('Ash', 'Misty', 'Ember Seal', 'Bell Tower Chime'), /^Ash traded the Ember Seal to Misty for the Bell Tower Chime!$/);
  assert.match(RELIC_FEED.tradeDone('Ember Seal', 'Bell Tower Chime'), /^Traded the Ember Seal for the Bell Tower Chime!$/);
  assert.match(RELIC_FEED.tradeNone(), /relic the other lacks/);
  assert.match(RELIC_FEED.tradeCool(4.2), /5s left/);
  assert.match(RELIC_FEED.tradeFar(), /No trainer nearby/);
  assert.ok(RELIC_RULE.includes('keeper') && RELIC_RULE.includes('trade') && RELIC_RULE.includes('mystery'));
  for (const [file, label] of [
    ['../shared/story.js', 'story.js'],
    ['../shared/world/story.js', 'world/story.js'],
  ]) {
    const s = src(file);
    assert.ok(!/Math\.random|Date\.now|new Date|performance\.now/.test(s), `${label} is RNG and clock free`);
  }
  assert.ok(!/window\.|document\./.test(src('../shared/story.js')), 'story.js is DOM free');
});

test('placement: relics always land in open components of at least RELIC.reachTiles; tiny enclosed pockets are rejected', () => {
  const w = world(20261219, { story: false });
  const map = w.world;
  const blocked = new Set([2, 3, 8, 9, 11, 14, 16, 20, 21, 23, 24]);
  const reach = (r, cap) => {
    const tx = Math.floor(r.x / 32),
      ty = Math.floor(r.y / 32);
    if (blocked.has(map.tile(tx, ty))) return 0;
    const seen = new Set([ty * 6000 + tx]);
    const q = [tx, ty];
    let qi = 0,
      n = 0;
    while (qi < q.length && n < cap) {
      const x = q[qi++],
        y = q[qi++];
      n++;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = x + dx,
          ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= 6000 || ny >= 6000) continue;
        const key = ny * 6000 + nx;
        if (seen.has(key)) continue;
        seen.add(key);
        if (!blocked.has(map.tile(nx, ny))) q.push(nx, ny);
      }
    }
    return n;
  };
  for (const seed of [20261219, 7, 0, 999]) {
    const list = buildRelics(seed, map);
    assert.equal(list.length, 25);
    assert.deepEqual(list, buildRelics(seed, map), 'deterministic per seed');
    for (const r of list) {
      assert.equal(map.regionAt(Math.floor(r.x / 32), Math.floor(r.y / 32)), r.region, `relic ${r.id} stays in its region`);
      assert.ok(reach(r, RELIC.reachTiles) >= RELIC.reachTiles, `relic ${r.id} of seed ${seed} sits in an open component of >= ${RELIC.reachTiles} tiles`);
    }
  }
  assert.notDeepEqual(buildRelics(7, map), buildRelics(8, map), 'different seeds move relics');
  // Synthetic map: the first hashed tile is an open 3x3 pocket enclosed by walls; the region centre is a 15x15 clearing.
  const seed = 5;
  const px = 8 + (hash32(seed, 'relic', 0, 0, 'x') % (1200 - 16));
  const py = 8 + (hash32(seed, 'relic', 0, 0, 'y') % (1200 - 16));
  const open = (tx, ty) => (tx >= 0 && ty >= 0 && tx < 6000 && ty < 6000 && Math.abs(tx - px) <= 1 && Math.abs(ty - py) <= 1) || (Math.abs(tx - 600) <= 7 && Math.abs(ty - 600) <= 7);
  const fake = { tile: (tx, ty) => (open(tx, ty) ? 0 : 2) };
  const first = buildRelics(seed, fake)[0];
  assert.equal(Math.hypot(first.x - (px + 0.5) * 32, first.y - (py + 0.5) * 32) > 40, true, 'enclosed pocket candidate was rejected');
  assert.equal(first.x, Math.round((600 + 0.5) * 32), 'falls back to the open clearing at the region centre');
  assert.equal(first.y, Math.round((600 + 0.5) * 32));
});

test('discovery pauses under spawn protection and duels; LAN finds post a positioned feed; chapter 1 starts', () => {
  const w = world();
  const h = anchor(w);
  const r = w.relics[0];
  at(h, r);
  h.prot = 2;
  assert.equal(w.stepRelics(h), null, 'spawn protection pauses discovery');
  assert.deepEqual(h.relics, []);
  h.prot = 0;
  h.duel = { id: 999, t: 0 };
  assert.equal(w.stepRelics(h), null, 'a catch duel pauses discovery');
  h.duel = null;
  const draws = countRand(w);
  w.fx.length = 0;
  const got = w.stepRelics(h);
  assert.equal(draws(), 0, 'discovery draws no main RNG');
  assert.deepEqual(
    got.map(x => x.id),
    [r.id],
  );
  const rn = REGIONS[r.region].n;
  const line = RELIC_FEED.found(h.name, r.n, rn);
  assert.ok(w.fx.some(f => f.k === 'txt' && f.id === h.id && f.s === line));
  const lan = w.fx.find(f => f.k === 'feed' && f.s === line);
  assert.ok(lan, 'LAN feed line carries the finder, relic and region');
  assert.equal(lan.x, Math.round(h.x));
  assert.equal(lan.y, Math.round(h.y));
  assert.ok(w.fx.some(f => f.k === 'feed' && f.s === RELIC_FEED.lore(r.lore)));
  assert.equal(h.myst.length, 25);
  assert.equal(h.myst[r.region], 1, 'chapter 1 starts on discovery');
  assert.ok(w.mine(h).myst && w.mine(h).myst[r.region] === 1);
  assert.ok(
    w.fx.some(f => f.k === 'feed' && f.x !== undefined && f.s === line),
    'positioned feed is sent to LAN peers',
  );
});

test('keeper hints use nearestRelic, respect range and cooldown, and advance chapter 2 of the keeper region', () => {
  const w = world();
  const h = anchor(w);
  const r0 = w.relics[0];
  at(h, r0);
  assert.ok(w.stepRelics(h));
  const npc = keeper(w, h.x + 40, h.y, 0);
  const farNpc = keeper(w, h.x + STORY.hintRange + 80, h.y, 0, 'Far Keeper');
  w.fx.length = 0;
  const res = w.relicHint(h, npc.id);
  assert.ok(res && res.relic, 'hint returned');
  const near = w.nearestRelic(h, Infinity);
  assert.equal(res.relic.id, near.relic.id, 'hint uses nearestRelic');
  assert.equal(res.dir, compassDir(near.relic.x - h.x, near.relic.y - h.y));
  assert.equal(res.paces, Math.max(1, Math.round(near.distance / 32)));
  assert.equal(res.region, near.relic.region);
  assert.equal(res.keeper, 'Keeper One');
  const expected = RELIC_FEED.hint('Keeper One', REGIONS[near.relic.region].n, res.dir, res.paces);
  assert.ok(
    w.fx.some(f => f.k === 'relic' && f.id === h.id && f.s === expected),
    'personal hint line pushed',
  );
  assert.ok(w.fx.some(f => f.k === 'relic' && f.s === RELIC_FEED.mysteryStep('Kanto', 2, 3, MYSTERY_STEPS[1].label)));
  assert.equal(res.advanced, 2);
  assert.equal(h.myst[0], 2);
  // Cooldown: immediate second ask is refused with the cooling line.
  w.fx.length = 0;
  assert.equal(w.relicHint(h, npc.id), null);
  assert.ok(w.fx.some(f => f.k === 'relic' && /still pondering/.test(f.s)));
  // After the cooldown, asking again gives a hint but chapter 2 is not granted twice.
  w.time += STORY.hintCd;
  w.fx.length = 0;
  const again = w.relicHint(h, npc.id);
  assert.ok(again && again.relic);
  assert.equal(again.advanced, 0);
  assert.equal(
    w.fx.some(f => /Mystery 2\/3/.test(f.s || '')),
    false,
  );
  // Out-of-range keeper, non-keeper targets, dead keeper and finished/BR worlds are refused.
  assert.equal(w.relicHint(h, farNpc.id), null, 'keeper out of range');
  assert.equal(w.relicHint(h, h.id), null, 'the player is not a keeper');
  assert.equal(w.relicHint(h, 999999), null, 'unknown id');
  npc.dead = true;
  assert.equal(w.relicHint(h, npc.id), null, 'dead keeper');
  npc.dead = false;
  w.time += STORY.hintCd;
  w.mode = 'br';
  assert.equal(w.relicHint(h, npc.id), null, 'no hints in Battle Royale');
  w.mode = 'ffa';
  // Collection finished: the keeper says there is nothing left to find.
  h.relics = w.relics.map(r => r.id);
  w.time += STORY.hintCd;
  w.fx.length = 0;
  const none = w.relicHint(h, npc.id);
  assert.equal(none.relic, null);
  assert.ok(w.fx.some(f => f.k === 'relic' && f.s === RELIC_FEED.hintNone('Keeper One')));
  // Opt-out world: hints are a no-op.
  const off = world(20261219, { story: false });
  const ho = anchor(off);
  const no = keeper(off, ho.x + 30, ho.y, 0);
  assert.equal(off.relicHint(ho, no.id), null);
});

test('mystery chapter 3 completes on a regional site, pays capped EXP without RNG, tick-wires and survives reset', () => {
  const w = world();
  const h = anchor(w);
  const r0 = w.relics[0];
  at(h, r0);
  w.stepRelics(h);
  const npc = keeper(w, h.x + 40, h.y, 0);
  assert.ok(w.relicHint(h, npc.id));
  assert.equal(h.myst[0], 2);
  // A site from another region does not complete the Kanto mystery.
  h.disc = [2];
  assert.equal(w.stepMysteries(h), null);
  assert.equal(h.myst[0], 2);
  // Owning a regional site id completes chapter 3 immediately with capped level-chunk EXP and zero RNG.
  h.disc = [0];
  w.fx.length = 0;
  const before = h.exp;
  const chunk = w.lvlChunk({ lvl: Math.min(RELIC.expCapLvl, h.lvl) });
  const draws = countRand(w);
  const done = w.stepMysteries(h);
  assert.equal(draws(), 0, 'mystery completion draws no main RNG');
  assert.deepEqual(done, [0]);
  assert.equal(h.myst[0], 3);
  assert.ok(Math.abs(h.exp - before - chunk * STORY.mysteryExpMul) < 1e-6, 'mystery reward is lvlChunk at call level * 4');
  assert.ok(w.fx.some(f => f.k === 'relic' && f.id === h.id && f.s === RELIC_FEED.mysteryDone('Kanto', MYSTERIES[0].epilogue)));
  assert.ok(w.fx.some(f => f.k === 'feed' && f.s === RELIC_FEED.mysteryAnnounce(h.name, 'Kanto')));
  assert.equal(w.stepMysteries(h), null, 'once only');
  // Tick wiring: a studied (chapter 2) region completes when its regional site id is present.
  const [fx0, fy0] = farSpot(w);
  h.x = fx0;
  h.y = fy0;
  h.myst[1] = 2;
  h.disc = [0];
  w.tick(0.05);
  assert.equal(h.myst[1], 2, 'site 0 belongs to Kanto, not Johto');
  h.disc.push(2);
  w.tick(0.05);
  assert.equal(h.myst[1], 3, 'tick completes the Johto mystery from site 2');
  // Reset preserves mystery progress and still draws the usual 8 values.
  const have = [...h.myst];
  const drawsReset = countProgressRolls(w);
  w.reset(h, h.pref || w.starters[0], 5, [h.x, h.y]);
  assert.deepEqual(h.myst, have, 'reset keeps mystery progress');
  assert.equal(drawsReset(), 8, 'reset still draws 8 progress-stream values');
  // Idle mine carries no myst key until a chain starts.
  const fresh = world();
  const f = anchor(fresh);
  assert.equal(Object.hasOwn(fresh.mine(f), 'myst'), false, 'idle mine unchanged');
});

test('relic trading swaps exclusive relics with a shared cooldown, guards, positioned feed and zero RNG', () => {
  const w = world();
  const a = anchor(w, 'Ash');
  const b = w.addPlayer('Misty', w.starters[1], { lvl: 20 });
  w.place(b, w.starters[1], w.starters[1], 20, a.x + 80, a.y);
  b.prot = 0;
  a.relics = [0, 2];
  b.relics = [1];
  a.tradeCd = 0;
  b.tradeCd = 0;
  w.fx.length = 0;
  const draws = countRand(w);
  assert.equal(w.relicTrade(a, b.id), true);
  assert.equal(draws(), 0, 'relic trade draws no main RNG');
  assert.deepEqual(a.relics, [1, 2]);
  assert.deepEqual(b.relics, [0]);
  assert.equal(a.tradeCd, STORY.tradeCd);
  assert.equal(b.tradeCd, STORY.tradeCd);
  assert.ok(w.fx.some(f => f.k === 'txt' && f.id === a.id && f.s === RELIC_FEED.tradeDone(RELICS[0].n, RELICS[1].n)));
  assert.ok(w.fx.some(f => f.k === 'txt' && f.id === b.id && f.s === RELIC_FEED.tradeDone(RELICS[1].n, RELICS[0].n)));
  const feed = w.fx.find(f => f.k === 'feed');
  assert.ok(feed && feed.s === RELIC_FEED.relicTraded('Ash', 'Misty', RELICS[0].n, RELICS[1].n));
  assert.equal(feed.x, Math.round(a.x + 40));
  // Shared 15 s cooldown blocks both trainers until it ticks down.
  w.fx.length = 0;
  assert.equal(w.relicTrade(a, b.id), false);
  assert.ok(w.fx.some(f => /Relic trade cooldown/.test(f.s)));
  assert.equal(w.relicTrade(b, a.id), false, 'target cooldown also blocks');
  w.stepSocialTimers(a, STORY.tradeCd);
  w.stepSocialTimers(b, STORY.tradeCd);
  assert.equal(a.tradeCd, 0);
  // Identical sets have nothing to swap and are not mutated.
  a.relics = [1, 2];
  b.relics = [1, 2];
  w.fx.length = 0;
  assert.equal(w.relicTrade(a, b.id), false);
  assert.deepEqual(a.relics, [1, 2]);
  assert.deepEqual(b.relics, [1, 2]);
  assert.ok(w.fx.some(f => f.s === RELIC_FEED.tradeNone()));
  // Guards: range, dead, duel, bot, self and opt-out worlds.
  a.relics = [0];
  b.relics = [1];
  b.x = a.x + STORY.tradeRange + 10;
  w.fx.length = 0;
  assert.equal(w.relicTrade(a, b.id), false);
  assert.ok(w.fx.some(f => f.s === RELIC_FEED.tradeFar()));
  b.x = a.x + 50;
  b.dead = true;
  assert.equal(w.relicTrade(a, b.id), false);
  b.dead = false;
  a.duel = { id: 77, t: 0 };
  assert.equal(w.relicTrade(a, b.id), false);
  a.duel = null;
  const bot = w.addPlayer('Bot', w.starters[2], { bot: true, lvl: 10 });
  w.place(bot, w.starters[2], w.starters[2], 10, a.x + 30, a.y);
  bot.relics = [5];
  assert.equal(w.relicTrade(a, bot.id), false);
  assert.equal(w.relicTrade(a, a.id), false);
  assert.deepEqual(a.relics, [0]);
  const off = world(20261219, { story: false });
  const oa = anchor(off, 'One');
  const ob = off.addPlayer('Two', off.starters[1], { lvl: 20 });
  off.place(ob, off.starters[1], off.starters[1], 20, oa.x + 30, oa.y);
  ob.prot = 0;
  assert.equal(off.relicTrade(oa, ob.id), false, 'story:false trades nothing');
});

test('snapshot/mine expose mystery progress privately; room story actions, rejections and spectator isolation work', () => {
  const w = world();
  const h = anchor(w);
  const idleSnap = JSON.stringify(w.snapshot());
  assert.ok(!idleSnap.includes('"myst"'));
  at(h, w.relics[0]);
  w.stepRelics(h);
  const snap = w.snapshot();
  const row = snap.p.find(r => r.id === h.id);
  assert.equal(row.relics, 1);
  assert.deepEqual(row.rs, [0]);
  assert.equal(JSON.stringify(snap).includes('"myst"'), false, 'root snapshot carries no mystery state');
  const mine = w.mine(h);
  assert.equal(mine.myst.length, 25);
  assert.equal(mine.myst[0], 1);
  const wire = JSON.parse(encodeSnapshot(snap).for(row, '', mine));
  assert.deepEqual(wire.c.p.find(r => r.id === h.id).rs, [0]);
  assert.equal(wire.me.myst[0], 1);
  assert.ok(!JSON.stringify(wire).includes('undefined'));

  const rw = new World(data, { seed: 20261219, wilds: 0, events: false, trainers: false });
  rw.players.clear();
  const room = createRoom({ world: rw, bots: 0, log: quiet });
  const wsA = fakeSocket(),
    wsB = fakeSocket();
  room.attach(wsA);
  wsA.fire('message', JSON.stringify({ t: 'join', name: 'Ash', sp: 'charmander' }));
  room.attach(wsB);
  wsB.fire('message', JSON.stringify({ t: 'join', name: 'Misty', sp: 'squirtle' }));
  const a = rw.players.get(wsA.last('init').id),
    b = rw.players.get(wsB.last('init').id);
  rw.place(a, a.pref, a.pref, 20, 3000, 3000);
  rw.place(b, b.pref, b.pref, 20, 3060, 3000);
  a.prot = 0;
  b.prot = 0;
  a.relics = [0, 2];
  b.relics = [1];
  a.tradeCd = 0;
  b.tradeCd = 0;
  const npc = keeper(rw, 3040, 3000, 0);
  rw.storyMyst(a)[0] = 1;
  const rej0 = room.stats.rejectedMessage;
  wsA.fire('message', JSON.stringify({ t: 'story', op: 'hint' }));
  wsA.fire('message', JSON.stringify({ t: 'story', op: 'bogus', id: b.id }));
  wsA.fire('message', JSON.stringify({ t: 'story', op: 'trade', id: 'x' }));
  wsA.fire('message', JSON.stringify({ t: 'story', op: 'trade', id: 0 }));
  assert.equal(room.stats.rejectedMessage, rej0 + 4, 'malformed story messages rejected');
  wsA.fire('message', JSON.stringify({ t: 'story', op: 'hint', id: npc.id }));
  assert.equal(a.myst[0], 2, 'room hint advanced chapter 2');
  wsA.fire('message', JSON.stringify({ t: 'story', op: 'trade', id: b.id }));
  assert.deepEqual(a.relics, [1, 2]);
  assert.deepEqual(b.relics, [0]);
  assert.equal(a.tradeCd, STORY.tradeCd);
  const view = fakeSocket();
  room.attach(view);
  view.fire('message', JSON.stringify({ t: 'join', name: 'Watcher', sp: 'charmander', spectate: true }));
  assert.equal(room.viewers.has(view), true);
  const before = JSON.stringify([a.relics, b.relics, a.myst]);
  view.fire('message', JSON.stringify({ t: 'story', op: 'trade', id: a.id }));
  view.fire('message', JSON.stringify({ t: 'story', op: 'hint', id: npc.id }));
  assert.equal(JSON.stringify([a.relics, b.relics, a.myst]), before, 'spectator story messages change nothing');
  assert.equal(rw.players.size, 3, 'no extra entities from spectator actions');
});

test('client, renderer, map, room and docs wiring: keys, journal, markers, wrappers and stage blocks', () => {
  const main = src('../public/js/main.js');
  assert.ok(main.includes("import { STORY, relicJournal } from '/shared/story.js'"));
  assert.ok(main.includes('function nearestKeeper(range)'));
  assert.ok(main.includes('function relicHintWith()') && main.includes('function relicTradeWith()'));
  assert.ok(main.includes("else if (e.code === 'KeyK' && !e.repeat) relicHintWith();"));
  assert.ok(main.includes("else if (e.code === 'KeyL' && !e.repeat) relicTradeWith();"));
  assert.ok(main.includes('const t = nearestKeeper(STORY.hintRange);') && main.includes("src.story('hint', t.id)"));
  assert.ok(main.includes('const t = nearestHuman(STORY.tradeRange);') && main.includes("src.story('trade', t.id)"));
  assert.ok(main.includes("e.k === 'relic'") && main.includes('Relic lore!'));
  assert.ok(main.includes("el('b', '', 'Relic journal')"));
  assert.ok(main.includes('relicJournal(me?.relics, me?.myst)'));
  assert.ok(main.includes('Relics: ${relicFoundN}/${relicRows.length} found'));
  assert.ok(main.includes('| Relics ${journalFound}/${journal.length}'));
  assert.ok(main.includes('K: relic hint'));
  assert.ok(main.includes('K ask a keeper for a hint, L trade relics with nearest trainer'));
  const render = src('../public/js/render.js');
  assert.ok(render.includes("import { buildRelics, RELIC } from '/shared/story.js'"));
  assert.ok(render.includes('storyRelics()') && render.includes('this.relics = null'));
  assert.ok(render.includes('buildRelics(this.world.seed ?? 0, this.world)'));
  assert.ok(render.includes('drawRelicMarker(g, r.x, r.y, rr'));
  assert.ok(render.includes('drawRelicMapMarker(g, r.x * s, r.y * s'));
  assert.ok(render.includes('drawRelicMiniMarker(g, (r.x - ox) * s, (r.y - oy) * s'));
  assert.ok(render.includes('relicDiscovered(me, snap)'));
  const room = src('../server/room.mjs');
  assert.ok(room.includes("story: m => (m.op === 'hint' || m.op === 'trade') && Number.isInteger(m.id) && m.id > 0"));
  assert.ok(room.includes('world.relicHint(p, m.id) : world.relicTrade(p, m.id)'));
  assert.ok(src('../public/js/offline.js').includes("if (op === 'hint') this.w.relicHint(this.me, id);"));
  assert.ok(src('../public/js/offline.js').includes("else if (op === 'trade') this.w.relicTrade(this.me, id);"));
  assert.ok(src('../public/js/net.js').includes("this.send({ t: 'story', op, id });"));
  const core = src('../shared/world/core.js');
  assert.ok(core.includes('this.stepMysteries(p);'));
  assert.ok(src('../shared/world/progression.js').includes('if (myst) p.myst = myst;'));
  assert.ok(src('../shared/world/snapshot.js').includes('{ myst: p.myst.map('));
  const map = src('../public/js/worldmap.js');
  assert.ok(map.includes('relics = null') && map.includes('...(rl ? { relic: rl } : {})'));
  // regionRows optional callback: default rows stay unchanged, callback adds relic { found, step }.
  const w = world(20261219, { story: false });
  const plain = regionRows(data, { towns: w.towns, visited: new Set(), here: 0 });
  assert.equal(
    plain.every(r => !Object.hasOwn(r, 'relic')),
    true,
  );
  const withRelics = regionRows(data, { towns: w.towns, visited: new Set(), here: 0, relics: i => ({ found: i === 0, step: i === 0 ? 2 : 0 }) });
  assert.deepEqual(withRelics[0].relic, { found: true, step: 2 });
  assert.deepEqual(withRelics[1].relic, { found: false, step: 0 });
  // Docs record the second slice.
  const doc = src('../docs/STORY.md');
  assert.ok(doc.includes('BR-STORY-S2') && doc.includes('Relic journal') && doc.includes('test/story-s2.test.mjs'));
  const design = src('../docs/loop/designs/regional-relics-s2.md');
  assert.ok(design.includes('item 21') && design.includes('nearestRelic') && design.includes('relicTrade'));
  assert.ok(src('../README.md').includes('Relic journal') || src('../README.md').includes('relic journal'));
});
