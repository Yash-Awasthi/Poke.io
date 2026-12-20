// BR-EGGS-a (user_requirement.md item 16): eggs, incubator, walking, Day-Care, hatching and wiring.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World, T } from '../shared/sim.js';
import { B } from '../shared/biomes.js';
import { EGG, EGG_FEED, EGG_RULE, EGG_SRC, eggPool, eggProgress } from '../shared/eggs.js';
import { createRoom } from '../server/room.mjs';

const FULL = new URL('../data/game.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url)));

const quiet = { log() {}, warn() {} };

function mkWorld(seed = 7, opts = {}) {
  return new World(data, { seed, wilds: 0, events: false, story: false, ...opts });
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

function seqRand(w, values) {
  // F2 routes forage side/treat/ambush/egg rolls through this.roll; script the labeled seam.
  const orig = w.roll;
  let i = 0;
  w.roll = (...args) => (i < values.length ? values[i++] : orig.apply(w, args));
  return () => {
    delete w.roll;
  };
}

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

test('eggs module: frozen constants, feeds and pure eggPool tier selection', () => {
  assert.equal(EGG.max, 3);
  assert.equal(EGG.daycareTime, 20);
  assert.equal(EGG.daycareCooldown, 60);
  assert.equal(EGG.bumpChance, 0.03);
  assert.ok(EGG.need > 0 && EGG.hatchLvl === 5 && EGG.jumpMax === 800);
  assert.ok(Object.isFrozen(EGG) && Object.isFrozen(EGG_RULE) && Object.isFrozen(EGG_SRC) && Object.isFrozen(EGG_FEED));
  assert.ok(EGG_FEED.got('daycare').includes('Day-Care'));
  assert.ok(EGG_FEED.got('raid').includes('raid'));
  assert.equal(EGG_FEED.hatch('Pidgey'), 'Your egg hatched into Pidgey!');
  assert.equal(eggProgress(null), 0);
  assert.equal(eggProgress({ walked: 600, need: 1200 }), 0.5);
  assert.equal(eggProgress({ walked: 5000, need: 1200 }), 1);
  const src = fs.readFileSync(new URL('../shared/eggs.js', import.meta.url), 'utf8');
  for (const banned of ['Math.random', 'Date.now', 'performance.now', 'document', 'window', 'setTimeout']) {
    assert.equal(src.includes(banned), false, `eggs.js must not use ${banned}`);
  }
  const cands = [
    { sp: 'native-both', types: ['ice', 'fire'] },
    { sp: 'native-biome', types: ['ice'] },
    { sp: 'native-climate', types: ['fire'] },
    { sp: 'native-none', types: ['normal'] },
    { sp: 'other-both', types: ['ice', 'fire'] },
    { sp: 'other-none', types: ['grass'] },
  ];
  const env = (native, biomeTypes, climateTypes) => ({ native: sp => native.includes(sp), biomeTypes, climateTypes });
  assert.deepEqual(eggPool(cands, env(['native-both', 'native-biome', 'native-climate', 'native-none'], ['ice'], ['fire'])), ['native-both'], 'native + biome + climate first');
  assert.deepEqual(
    eggPool(
      [
        { sp: 'native-biome', types: ['ice'] },
        { sp: 'other-both', types: ['ice', 'fire'] },
        { sp: 'other-none', types: ['grass'] },
      ],
      env(['native-biome'], ['ice'], ['fire']),
    ),
    ['native-biome', 'other-both'],
    'biome second',
  );
  assert.deepEqual(
    eggPool(
      [
        { sp: 'native-climate', types: ['fire'] },
        { sp: 'other-none', types: ['grass'] },
      ],
      env(['native-climate', 'other-none'], ['ice'], ['fire']),
    ),
    ['native-climate'],
    'climate third',
  );
  assert.deepEqual(
    eggPool(
      [
        { sp: 'native-none', types: ['normal'] },
        { sp: 'other-none', types: ['grass'] },
      ],
      env(['native-none'], ['ice'], ['fire']),
    ),
    ['native-none'],
    'native gen fourth',
  );
  assert.deepEqual(
    eggPool(cands, env([], [], [])),
    cands.map(c => c.sp),
    'any starter fallback',
  );
  assert.deepEqual(eggPool([], { biomeTypes: ['ice'], climateTypes: ['ice'] }), []);
  assert.deepEqual(eggPool(null), []);
  // Pure: repeated calls and reordered calls do not mutate candidates or env.
  const copy = JSON.parse(JSON.stringify(cands));
  eggPool(cands, env(['native-both'], ['ice'], ['rock']));
  assert.deepEqual(cands, copy);
});

test('Day-Care gives an egg after 20 s in town and enforces the 60 s cooldown with a 3-egg waiting cap', () => {
  const w = mkWorld(7);
  const p = w.addPlayer('Ash', 'charmander');
  p.town = 'Test Town';
  p.x = 500;
  p.y = 500;
  w.resetEggTrack(p);
  assert.equal(w.mine(p).incubator, null);
  w.stepEggs(p, 19.9);
  assert.equal(p.incubator, null, 'no egg before 20 s');
  w.stepEggs(p, 0.2);
  assert.ok(p.incubator, 'egg starts incubating at 20 s');
  assert.equal(p.incubator.src, 'daycare');
  assert.equal(p.incubator.need, EGG.need);
  assert.equal(p.incubator.walked, 0);
  assert.ok(Array.isArray(p.incubator.pool) && p.incubator.pool.length >= 1, 'egg pool is populated');
  assert.equal(p.eggs.length, 0);
  assert.equal(p.eggCd, EGG.daycareCooldown);
  // Cooldown blocks a second offer even while standing in town.
  w.stepEggs(p, 30);
  assert.equal(p.eggs.length, 0, 'cooldown blocks the next offer');
  assert.ok(Math.abs(p.eggCd - 30) < 1e-9);
  w.stepEggs(p, 29.9);
  assert.equal(p.eggs.length, 0, 'still cooling down');
  assert.ok(Math.abs(p.eggCd - 0.1) < 1e-9);
  w.stepEggs(p, 0.2);
  assert.equal(p.eggCd, 0, 'cooldown expires');
  assert.equal(p.eggT, 0.2, 'timer starts once eligible');
  // Another 20 s wait gives a waiting egg.
  w.stepEggs(p, 19.9);
  assert.equal(p.eggs.length, 1);
  assert.equal(p.eggCd, EGG.daycareCooldown);
  assert.equal(p.eggs[0].src, 'daycare');
  // Fill the remaining waiting slots, then check the cap resets the timer without adding an egg.
  p.eggCd = 0;
  w.stepEggs(p, 20.2);
  assert.equal(p.eggs.length, 2);
  p.eggCd = 0;
  w.stepEggs(p, 20.2);
  assert.equal(p.eggs.length, 3);
  p.eggCd = 0;
  w.stepEggs(p, 25);
  assert.equal(p.eggs.length, 3, 'waiting cap stays at 3');
  assert.equal(p.eggT, 0, 'full pouch does not bank Day-Care time');
  // Leaving town resets the timer; dead players do not get Day-Care eggs.
  p.town = null;
  p.eggT = 15;
  w.stepEggs(p, 1);
  assert.equal(p.eggT, 0, 'leaving town resets the timer');
  const q = w.addPlayer('Misty', 'squirtle');
  q.town = 'Test Town';
  q.dead = true;
  w.stepEggs(q, 25);
  assert.equal(q.incubator, null, 'dead players get no Day-Care egg');
});

test('giveEgg capacity: one active incubator plus at most three waiting eggs, humans only and never in BR', () => {
  const w = mkWorld(7);
  const p = w.addPlayer('Ash', 'charmander');
  const e1 = w.giveEgg(p, 'daycare');
  assert.ok(e1 && p.incubator === e1);
  assert.equal(w.mine(p).eggs, 0);
  assert.equal(w.mine(p).incubator.src, 'daycare');
  for (let i = 0; i < EGG.max; i++) assert.ok(w.giveEgg(p, 'tree'), `waiting egg ${i + 1}`);
  assert.equal(p.eggs.length, EGG.max);
  assert.equal(w.mine(p).eggs, EGG.max);
  assert.equal(w.giveEgg(p, 'quest'), null, 'full pouch refuses eggs');
  assert.equal(p.eggs.length, EGG.max);
  const bot = w.addPlayer('Bot', 'charmander', { bot: true });
  assert.equal(w.giveEgg(bot, 'daycare'), null, 'bots never get eggs');
  const wild = w.addPlayer('', 'pidgey', { wild: true });
  assert.equal(w.giveEgg(wild, 'tree'), null, 'wilds never get eggs');
  const dead = w.addPlayer('Dead', 'squirtle');
  dead.dead = true;
  assert.equal(w.giveEgg(dead, 'raid'), null, 'dead players never get eggs');
  w.mode = 'br';
  const brp = w.addPlayer('BR', 'squirtle');
  assert.equal(w.giveEgg(brp, 'daycare'), null, 'no eggs in Battle Royale');
  w.mode = 'ffa';
  // pool content is a non-empty list of starter base species.
  for (const sp of e1.pool) assert.ok(w.starters.includes(sp), `${sp} is a starter base species`);
});

test('walking advances the incubator within jumpMax; jumps >800 are ignored; fly resets the tracker', () => {
  const w = mkWorld(7);
  const p = w.addPlayer('Ash', 'charmander');
  p.x = 1000;
  p.y = 1000;
  w.resetEggTrack(p);
  const inc = w.giveEgg(p, 'tree');
  assert.ok(inc && p.incubator);
  const spy = spyRand(w);
  p.x += 100;
  w.stepEggs(p, 0.05);
  p.x += 200;
  w.stepEggs(p, 0.05);
  spy.restore();
  assert.equal(spy.n, 0, 'walking below hatch draws no RNG');
  assert.equal(p.incubator.walked, 300);
  // Big jump is ignored and resets the baseline to the new position.
  p.x += 2000;
  w.stepEggs(p, 0.05);
  assert.equal(p.incubator.walked, 300, 'jump over 800 px is ignored');
  assert.deepEqual(p.eggTrack, { x: p.x, y: p.y });
  // Fly resets the tracker too and keeps existing walk progress.
  p.pts = 5;
  p.calm = 5;
  p.flyCd = 0;
  const t = w.towns[0];
  w.fly(p, 0);
  assert.ok(Math.hypot(p.x - t.x, p.y - t.y) < 1e-6 || p.x === t.x, 'flew to town');
  assert.deepEqual(p.eggTrack, { x: p.x, y: p.y }, 'fly resets the walk tracker');
  assert.equal(p.incubator.walked, 300, 'fly does not advance or reset egg progress');
  p.x += 50;
  w.stepEggs(p, 0.05);
  assert.equal(p.incubator.walked, 350, 'next step counts only post-fly movement');
  // Dead players do not advance; reset preserves eggs, incubator and hatched count.
  p.dead = true;
  p.x += 100;
  w.stepEggs(p, 0.05);
  assert.equal(p.incubator.walked, 350, 'dead players do not walk eggs');
  p.dead = false;
  w.reset(p, 'charmander');
  assert.equal(p.incubator, inc, 'respawn preserves the incubator');
});

test('hatching happens at need, uses makeMon L5, fills party then PC, starts the next egg and emits one hatch fx', () => {
  const w = mkWorld(7);
  const p = w.addPlayer('Ash', 'charmander');
  p.x = 1000;
  p.y = 1000;
  w.resetEggTrack(p);
  p.incubator = { pool: ['charmander'], need: 1000, walked: 0, src: 'test' };
  p.eggs = [
    { pool: ['squirtle'], need: 1000, walked: 0, src: 'test' },
    { pool: ['bulbasaur'], need: 1000, walked: 0, src: 'test' },
  ];
  p.hatched = 0;
  p.party = [];
  p.pc = [];
  // Walk to 999: no hatch yet.
  for (let i = 0; i < 9; i++) {
    p.x += 111;
    w.stepEggs(p, 0.05);
  }
  assert.ok(p.incubator && p.incubator.walked === 999, 'just below the 1000 px threshold');
  assert.equal(p.hatched, 0);
  p.x += 1;
  w.stepEggs(p, 0.05);
  assert.equal(p.hatched, 1, 'hatched at the threshold');
  assert.equal(p.party.length, 1, 'first hatch enters the party');
  const m1 = p.party[0];
  assert.equal(m1.sp, 'charmander');
  assert.equal(m1.lvl, EGG.hatchLvl);
  assert.ok(m1.mh > 0 && m1.moves.length >= 1 && m1.moves.length <= 4);
  // Next egg auto-starts immediately at 0 walked and the remaining waiting egg stays queued.
  assert.ok(p.incubator && p.incubator.src === 'test' && p.incubator.walked === 0 && p.incubator.pool[0] === 'squirtle', 'next egg auto-starts at 0');
  assert.equal(p.eggs.length, 1);
  w.hatchEgg(p);
  assert.equal(p.party.length, 2, 'second hatch fills the party');
  assert.equal(p.party[1].sp, 'squirtle');
  assert.equal(p.hatched, 2);
  assert.equal(p.eggs.length, 0);
  // Third hatch goes to PC because party is full.
  assert.ok(p.incubator && p.incubator.pool[0] === 'bulbasaur');
  w.fx.length = 0;
  const res = w.hatchEgg(p);
  assert.equal(res.to, 'pc');
  assert.equal(p.party.length, 2, 'party stays full');
  assert.equal(p.pc.length, 1);
  assert.equal(p.pc[0].sp, 'bulbasaur');
  assert.equal(p.hatched, 3);
  assert.equal(p.incubator, null, 'no waiting egg left');
  assert.equal(w.mine(p).hatched, 3);
  assert.equal(w.mine(p).pc, 1);
  const hatches = w.fx.filter(f => f.k === 'hatch');
  assert.equal(hatches.length, 1, 'exactly one hatch fx');
  assert.equal(hatches[0].sp, 'bulbasaur');
  assert.equal(hatches[0].to, 'pc');
  assert.ok(typeof hatches[0].s === 'string' && hatches[0].s.includes('hatched'));
  assert.equal(w.hatchEgg(p), null, 'no incubator means no hatch');
});

test('walking stepEggs through World.tick hatches at the exact threshold with one fx and no duplicate', () => {
  const w = mkWorld(7);
  const p = w.addPlayer('Ash', 'charmander');
  p.townT = 999; // keep p.town null so only walking drives the test
  p.town = null;
  p.x = 1000;
  p.y = 1000;
  w.resetEggTrack(p);
  p.incubator = { pool: ['pidgey'], need: 200, walked: 0, src: 'test' };
  p.party = [];
  w.fx.length = 0;
  // Tick the world once per step with no input; move manually between ticks (server position).
  w.tick(0.05);
  assert.equal(p.incubator.walked, 0);
  p.x += 100;
  w.tick(0.05);
  assert.equal(p.incubator.walked, 100);
  assert.equal(p.hatched | 0, 0);
  p.x += 100;
  w.tick(0.05);
  assert.equal(p.incubator, null);
  assert.equal(p.hatched, 1);
  assert.equal(p.party.length, 1);
  assert.equal(p.party[0].sp, 'pidgey');
  assert.equal(w.fx.filter(f => f.k === 'hatch').length, 1, 'one hatch fx from the real tick');
  w.tick(0.05);
  assert.equal(p.hatched, 1, 'hatching is one-shot');
});

test('egg pool follows the world environment: climate, biome and region types', () => {
  const w = mkWorld(7);
  const p = w.addPlayer('Ash', 'charmander');
  w.regionOf = () => 0;
  w.biomeAt = () => B.SNOW;
  w.climateAt = () => 'alpine';
  const alpine = w.eggPoolFor(p);
  assert.ok(alpine.length >= 1, 'alpine snowfield pool is non-empty');
  for (const sp of alpine) {
    const types = w.d.pokemon[w.d.species[sp].base].t;
    assert.ok(types.includes('ice') || types.includes('flying') || types.includes('rock'), `${sp} matches alpine types`);
  }
  w.biomeAt = () => B.ROUTE;
  w.climateAt = () => 'volcanic';
  const volcano = w.eggPoolFor(p);
  assert.ok(volcano.length >= 1, 'volcanic route pool is non-empty');
  for (const sp of volcano) {
    const types = w.d.pokemon[w.d.species[sp].base].t;
    assert.ok(types.includes('fire') || types.includes('rock') || types.includes('dragon'), `${sp} matches volcanic climate`);
    assert.ok(w.inGen(sp, 0) || w.hasRegional(sp, 0), `${sp} is a region-0 native when tier 1 applies`);
  }
  // An egg created in one environment keeps that pool even if the player moves before hatching.
  w.biomeAt = () => B.SNOW;
  w.climateAt = () => 'alpine';
  p.x = 1000;
  p.y = 1000;
  const egg = w.giveEgg(p, 'daycare');
  const pool = [...egg.pool];
  w.biomeAt = () => B.VOLCANO;
  w.climateAt = () => 'volcanic';
  assert.deepEqual(p.incubator.pool, pool, 'pool is stored on the incubator at creation');
});

test('tree bumps give eggs with 3% chance on the bump roll', () => {
  const w = mkWorld(7);
  const p = w.addPlayer('Ash', 'charmander');
  p.rustT = 0;
  p.vx = 200;
  p.vy = 0;
  p.face = 0;
  p.x = 500;
  p.y = 500;
  w.tile = () => T.GRASS;
  // treat roll 0.5 (no), ambush roll 0.5 (no), egg roll 0.01 (< 0.03) -> egg.
  let restore = seqRand(w, [0.5, 0.5, 0.5, 0.01]); // side, treat, ambush, egg
  p.bump = [10, 10];
  p.bumpCd = 0;
  w.time = 0;
  w.forage(p, 0.1);
  restore();
  assert.ok(p.incubator, 'tree bump gave an incubator egg');
  assert.equal(p.incubator.src, 'tree');
  assert.equal(p.bumpCd, 1.2);
  // Egg roll 0.04 (>= 0.03) -> no egg.
  const q = w.addPlayer('Misty', 'squirtle');
  q.rustT = 0;
  q.vx = 200;
  q.vy = 0;
  q.face = 0;
  q.x = 500;
  q.y = 500;
  restore = seqRand(w, [0.5, 0.5, 0.5, 0.04]); // side, treat, ambush, no egg
  q.bump = [10, 10];
  q.bumpCd = 0;
  w.time = 0;
  w.forage(q, 0.1);
  restore();
  assert.equal(q.incubator, null, 'roll above 3% gives no egg');
});

test('quest and raid rewards grant eggs; bot and wild crew are skipped', () => {
  const w = mkWorld(7);
  const p = w.addPlayer('Ash', 'charmander');
  w.reward(p, 'egg');
  assert.ok(p.incubator && p.incubator.src === 'quest', 'quest reward egg starts incubating');
  assert.ok(w.fx.some(f => f.k === 'txt' && f.id === p.id && f.s.includes('Egg')));
  // Full pouch: reward('egg') gives nothing and does not claim a reward line.
  const q = w.addPlayer('Misty', 'squirtle');
  q.incubator = { pool: ['squirtle'], need: EGG.need, walked: 0, src: 'test' };
  q.eggs = [1, 2, 3].map(() => ({ pool: ['squirtle'], need: EGG.need, walked: 0, src: 'test' }));
  w.fx.length = 0;
  w.reward(q, 'egg');
  assert.equal(q.eggs.length, EGG.max);
  assert.equal(w.fx.filter(f => f.k === 'txt' && f.id === q.id).length, 0, 'full pouch gives no reward text');
  // Raid reward: human crew gets a raid egg, bot crew does not.
  const r = w.addPlayer('Brock', 'rhyhorn');
  const bot = w.addPlayer('Bot', 'pidgey', { bot: true });
  const boss = { exp: 100, mh: 100, sp: 'pidgey', name: 'Raid Boss', raid: { [r.id]: 50, [bot.id]: 50 } };
  w.raidReward(boss);
  assert.ok(r.incubator && r.incubator.src === 'raid', 'human raid crew gets an egg');
  assert.equal(bot.incubator, null, 'bot raid crew gets no egg');
  // Bot/wild direct reward egg is refused.
  w.reward(bot, 'egg');
  assert.equal(bot.incubator, null);
});

test('no eggs in Battle Royale: give, step, hatch and Day-Care are all disabled', () => {
  const w = mkWorld(7, { mode: 'br' });
  const p = w.addPlayer('Ash', 'charmander');
  p.town = 'Test Town';
  p.x = 1000;
  p.y = 1000;
  w.resetEggTrack(p);
  assert.equal(w.giveEgg(p, 'daycare'), null);
  p.incubator = { pool: ['charmander'], need: 100, walked: 99, src: 'test' };
  p.eggs = [];
  p.hatched = 0;
  p.x += 200;
  w.stepEggs(p, 25);
  assert.equal(p.incubator.walked, 99, 'no walking progress in BR');
  assert.equal(p.hatched, 0, 'no BR hatch');
  assert.equal(w.hatchEgg(p), null, 'direct hatch refused in BR');
  assert.equal(p.hatched, 0);
  assert.equal(w.mine(p).incubator.src, 'test', 'existing state is not mutated by BR guard');
});

test('egg acquisition and walking are deterministic with zero RNG draws until hatch', () => {
  const run = seed => {
    const w = mkWorld(seed);
    const p = w.addPlayer('Ash', 'charmander');
    p.x = 1000;
    p.y = 1000;
    w.resetEggTrack(p);
    const spy = spyRand(w);
    w.giveEgg(p, 'daycare');
    for (let i = 0; i < 5; i++) {
      p.x += 50;
      w.stepEggs(p, 0.05);
    }
    const drawBefore = spy.n;
    spy.restore();
    p.incubator.need = p.incubator.walked + 40;
    p.incubator.pool = ['charmander', 'squirtle'];
    p.party = [];
    p.x += 40;
    w.stepEggs(p, 0.05);
    return {
      drawBefore,
      pool: p.incubator ? null : 'hatched',
      party: p.party.map(m => ({ sp: m.sp, lvl: m.lvl, iv: m.iv, nat: m.nat })),
      mine: w.mine(p),
      hatchFx: w.fx.filter(f => f.k === 'hatch').length,
    };
  };
  const a = run(7),
    b = run(7);
  assert.equal(a.drawBefore, 0, 'giveEgg and walking below hatch draw zero RNG');
  assert.deepEqual(a, b, 'same seed reproduces the same hatch, mon and mine state');
  assert.equal(a.party.length, 1);
  assert.equal(a.party[0].lvl, 5);
  assert.equal(a.hatchFx, 1);
});

test('mine exposes eggs, incubator, hatched and pc and room accepts the egg quest reward schema', () => {
  const w = mkWorld(7);
  const p = w.addPlayer('Ash', 'charmander');
  const mine = w.mine(p);
  assert.equal(mine.eggs, 0);
  assert.equal(mine.incubator, null);
  assert.equal(mine.hatched, 0);
  assert.equal(mine.pc, 0);
  assert.equal(typeof mine.pc, 'number');
  const egg = w.giveEgg(p, 'daycare');
  const m2 = w.mine(p);
  assert.equal(m2.eggs, 0);
  assert.ok(m2.incubator && m2.incubator.src === 'daycare' && m2.incubator.need === EGG.need && m2.incubator.walked === 0);
  assert.deepEqual(m2.incubator.pool, egg.pool);
  // Room: join, snapshot carries egg fields, reward kind 'egg' is accepted and bad reward kinds rejected.
  const world = new World(data, { seed: 9, wilds: 0, events: false, story: false });
  let clock = 1_000_000;
  const room = createRoom({ world, bots: 0, now: () => clock, log: quiet });
  const ws = fakeSocket();
  room.attach(ws);
  ws.fire('message', JSON.stringify({ t: 'join', name: 'Ash', sp: 'charmander' }));
  const id = ws.last('init').id;
  const me = [...world.players.values()].find(q => q.id === id);
  room.tick(1 / 30);
  let snap = ws.last('s');
  assert.equal(snap.me.eggs, 0);
  assert.equal(snap.me.incubator, null);
  assert.equal(snap.me.hatched, 0);
  assert.equal(typeof snap.me.pc, 'number');
  const rej0 = room.stats.rejectedMessage;
  ws.fire('message', JSON.stringify({ t: 'reward', kind: 'bogus' }));
  assert.equal(room.stats.rejectedMessage, rej0 + 1, 'unknown reward kind rejected');
  ws.fire('message', JSON.stringify({ t: 'reward', kind: 'egg' }));
  room.tick(1 / 30);
  snap = ws.last('s');
  assert.ok(me.incubator && me.incubator.src === 'quest', 'room reward egg accepted');
  assert.equal(snap.me.incubator.src, 'quest');
  assert.equal(snap.me.incubator.need, EGG.need);
  assert.equal(snap.me.hatched, 0);
  // Walking authority is the server: moving the server entity advances snap.me.incubator.walked.
  me.x += 120;
  clock += 50;
  room.tick(1 / 30);
  snap = ws.last('s');
  assert.equal(snap.me.incubator.walked, 120, 'server position drives egg walk progress');
});

test('client and docs wiring: hatch fx, HUD egg badge, Info/map lines, quest reward and docs', () => {
  const main = fs.readFileSync(new URL('../public/js/main.js', import.meta.url), 'utf8');
  assert.ok(main.includes("from '/shared/eggs.js'") && main.includes('eggProgress'));
  assert.ok(main.includes("e.k === 'hatch'") && main.includes("audio.play('caught')"), 'hatch fx narration');
  assert.ok(main.includes("src.reward('egg')"), 'questline claim asks for the egg reward');
  assert.ok(main.includes('EGG ${pct}%') && main.includes('EGGS ${me.eggs}'), 'HUD incubator/egg count badge');
  assert.ok(main.includes('|eg:') || main.includes('|egs:'), 'HUD key updates with incubator progress and egg count');
  assert.ok(main.includes('px walked') && main.includes('Eggs: incubating'), 'Info and map panel show egg state');
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('id="meStatus"') && html.includes('id="mapPanel"') && html.includes('id="where"'), 'existing HUD nodes cover egg UI');
  const offline = fs.readFileSync(new URL('../public/js/offline.js', import.meta.url), 'utf8');
  const net = fs.readFileSync(new URL('../public/js/net.js', import.meta.url), 'utf8');
  assert.ok(offline.includes('reward(kind)') && offline.includes('this.w.reward(this.me, kind)'));
  assert.ok(net.includes("this.send({ t: 'reward', kind })"));
  const room = fs.readFileSync(new URL('../server/room.mjs', import.meta.url), 'utf8');
  assert.ok(room.includes("'egg'") && room.includes('REWARDS.has(m.kind)'));
  const sim = fs.readFileSync(new URL('../shared/sim.js', import.meta.url), 'utf8');
  assert.ok(sim.includes('WorldEggs') && sim.includes("from './world/eggs.js'"));
  const snap = fs.readFileSync(new URL('../shared/world/snapshot.js', import.meta.url), 'utf8');
  assert.ok(snap.includes('eggMine'));
  const design = fs.readFileSync(new URL('../docs/loop/designs/eggs.md', import.meta.url), 'utf8');
  const doc = fs.readFileSync(new URL('../docs/EGGS.md', import.meta.url), 'utf8');
  assert.ok(design.includes('item 16') && design.includes('shared/eggs.js') && design.includes('test/eggs.test.mjs'));
  assert.ok(doc.includes('shared/eggs.js') && doc.includes('Day-Care') && doc.includes('test/eggs.test.mjs'));
  assert.ok(fs.existsSync(new URL('../test/hud-headless.test.mjs', import.meta.url)));
});
