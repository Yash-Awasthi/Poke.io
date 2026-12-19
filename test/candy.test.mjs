// BR-EGGS-b (user_requirement.md item 16): species candy, starting-level bonuses and LAN opts trust model.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CANDY, CANDY_RULE, CANDY_FEED, candyDefaults, candyLevelDefaults, candyCount, candyBonus, candyStartLevel, candyAdd, candyBuy } from '../shared/candy.js';
import { World } from '../shared/sim.js';
import { Profile } from '../public/js/profile.js';
import { createRoom, cleanOpts } from '../server/room.mjs';

const FULL = new URL('../data/game.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url)));
const src = rel => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

test('candy module: frozen constants, feeds, rule and purity', () => {
  assert.equal(CANDY.catch, 2);
  assert.equal(CANDY.hatch, 3);
  assert.equal(CANDY.quest, 5);
  assert.equal(CANDY.cost, 10);
  assert.equal(CANDY.maxBonus, 5);
  assert.equal(CANDY.startLevel, 5);
  assert.ok(Object.isFrozen(CANDY) && Object.isFrozen(CANDY_FEED));
  assert.ok(typeof CANDY_RULE === 'string' && CANDY_RULE.includes('10 candy'));
  assert.ok(CANDY_FEED.gain('Pikachu', 2).includes('+2'));
  assert.ok(CANDY_FEED.spend('Pikachu', 7).includes('Lv7'));
  const s = src('../shared/candy.js');
  for (const banned of ['Math.random', 'Date.now', 'performance.now', 'document', 'window', 'setTimeout']) {
    assert.equal(s.includes(banned), false, `candy.js must not use ${banned}`);
  }
});

test('candyDefaults and candyLevelDefaults sanitize legacy, malformed and prototype-polluted ledgers', () => {
  assert.deepEqual(candyDefaults(undefined), {});
  assert.deepEqual(candyDefaults(null), {});
  assert.deepEqual(candyDefaults([]), {});
  assert.deepEqual(candyDefaults('junk'), {});
  const proto = JSON.parse('{"__proto__":{"x":1},"constructor":5,"prototype":2,"bad key":4,"charmander":12,"squirtle":-3,"bulbasaur":2.5,"pikachu":"7","eevee":0,"snorlax":999999999}');
  assert.deepEqual(candyDefaults(proto), { charmander: 12, snorlax: CANDY.cap });
  assert.deepEqual(candyLevelDefaults({ charmander: 3, squirtle: 9, bulbasaur: -1, eevee: 1.5, __proto__: { x: 1 } }), { charmander: 3, squirtle: 5 });
  // Prototype keys are never read as own values.
  const polluted = {};
  assert.equal(candyCount(polluted, 'toString'), 0);
  assert.equal(candyBonus(polluted, 'constructor'), 0);
  assert.equal(candyCount({ charmander: 4 }, 'charmander'), 4);
  assert.equal(candyCount({ charmander: 4.2 }, 'charmander'), 0);
  assert.equal(candyBonus({ charmander: 7 }, 'charmander'), 5);
  assert.equal(candyStartLevel({ charmander: 7 }, 'charmander'), 10);
  assert.equal(candyStartLevel({}, 'charmander'), 5);
});

test('candyAdd respects validity, cap and accepts integer gains only', () => {
  const c = {};
  assert.equal(candyAdd(c, 'charmander', 2), 2);
  assert.equal(c.charmander, 2);
  assert.equal(candyAdd(c, 'charmander', 3), 3);
  assert.equal(c.charmander, 5);
  assert.equal(candyAdd(c, 'charmander', 0), 0);
  assert.equal(candyAdd(c, 'charmander', -4), 0);
  assert.equal(candyAdd(c, 'charmander', 1.5), 0);
  assert.equal(candyAdd(c, 'charmander', NaN), 0);
  assert.equal(candyAdd(c, '__proto__', 5), 0);
  assert.equal(candyAdd(null, 'charmander', 5), 0);
  const near = { mew: CANDY.cap - 2 };
  assert.equal(candyAdd(near, 'mew', 10), 2, 'clamped at cap');
  assert.equal(near.mew, CANDY.cap);
});

test('candyBuy spends 10 for +1 starting level, stacks to +5 and rejects low/max/invalid', () => {
  const c = { charmander: 25 },
    lv = {};
  assert.deepEqual(candyBuy(c, lv, 'charmander'), { ok: true, level: 1, startLevel: 6, left: 15 });
  assert.equal(c.charmander, 15);
  assert.equal(lv.charmander, 1);
  assert.deepEqual(candyBuy(c, lv, 'charmander'), { ok: true, level: 2, startLevel: 7, left: 5 });
  assert.equal(c.charmander, 5);
  assert.deepEqual(candyBuy(c, lv, 'charmander'), { ok: false, reason: 'candy', have: 5 });
  assert.equal(lv.charmander, 2, 'failed purchase leaves the bonus untouched');
  assert.equal(c.charmander, 5, 'failed purchase leaves candy untouched');
  c.charmander = 100;
  for (let i = 3; i <= 5; i++) assert.equal(candyBuy(c, lv, 'charmander').level, i);
  assert.equal(lv.charmander, CANDY.maxBonus);
  const before = JSON.stringify([c, lv]);
  assert.deepEqual(candyBuy(c, lv, 'charmander'), { ok: false, reason: 'max', level: CANDY.maxBonus });
  assert.equal(JSON.stringify([c, lv]), before, 'max rejection mutates nothing');
  // Exactly 10 leaves no zero entry behind.
  assert.deepEqual(candyBuy({ squirtle: 10 }, {}, 'squirtle'), { ok: true, level: 1, startLevel: 6, left: 0 });
  const c2 = { squirtle: 10 },
    lv2 = {};
  candyBuy(c2, lv2, 'squirtle');
  assert.equal(Object.hasOwn(c2, 'squirtle'), false);
  assert.equal(lv2.squirtle, 1);
  assert.deepEqual(candyBuy(null, lv, 'charmander'), { ok: false, reason: 'invalid' });
  assert.deepEqual(candyBuy({}, {}, '__proto__'), { ok: false, reason: 'invalid' });
});

test('Profile normalizes saved candy and research ledgers on construction', () => {
  const prevStorage = globalThis.localStorage;
  try {
    delete globalThis.localStorage;
    const fresh = new Profile(data);
    assert.deepEqual(fresh.p.candy, {});
    assert.deepEqual(fresh.p.candyLv, {});
    assert.ok(fresh.p.research && Array.isArray(fresh.p.research.tasks) && fresh.p.research.tasks.length === 3);
    let stored = null;
    globalThis.localStorage = {
      getItem() {
        return stored;
      },
      setItem(k, v) {
        stored = v;
      },
    };
    stored = JSON.stringify({ candy: { charmander: 12, bad: -1 }, candyLv: { charmander: 9 } });
    const saved = new Profile(data);
    assert.deepEqual(saved.p.candy, { charmander: 12 });
    assert.deepEqual(saved.p.candyLv, { charmander: 5 });
    assert.ok(saved.p.research?.day);
  } finally {
    if (prevStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevStorage;
  }
});

test('Profile catch, hatch and quest candy gains root species lines and set dirty', () => {
  const prevStorage = globalThis.localStorage;
  try {
    delete globalThis.localStorage;
    const profile = new Profile(data);
    profile.dirty = false;
    profile.see('charmander');
    profile.caught('charmander', false);
    assert.equal(profile.candy('charmander'), 2, 'catch gives +2 candy');
    assert.equal(profile.dirty, true, 'catch marks profile dirty');
    const news = profile.caught('charmeleon', false);
    assert.ok(Array.isArray(news));
    assert.equal(profile.candy('charmander'), 4, 'evolved forms share the line root');
    assert.equal(profile.candy('charmeleon'), 4);
    profile.candyAdd('charmander', CANDY.hatch);
    assert.equal(profile.candy('charmander'), 7, 'hatch gives +3');
    profile.candyAdd('charmander', CANDY.quest);
    assert.equal(profile.candy('charmander'), 12, 'quest gives +5');
    assert.equal(profile.candy('squirtle'), 0);
    const res = profile.candyBuy('charmeleon');
    assert.equal(res.ok, true);
    assert.equal(res.startLevel, 6);
    assert.equal(profile.candy('charmander'), 2);
    assert.equal(profile.candyBonus('charmander'), 1);
    assert.equal(profile.candyStart('charmander'), 6);
  } finally {
    if (prevStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevStorage;
  }
});

test('Profile candy and bonus round-trip through save and reload', () => {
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
    p.p.badges = { 0: [0] };
    p.candyAdd('bulbasaur', 23);
    p.candyBuy('bulbasaur');
    p.dirty = true;
    p.save();
    const reloaded = new Profile(data);
    assert.equal(reloaded.candy('bulbasaur'), 13);
    assert.equal(reloaded.candyBonus('bulbasaur'), 1);
    assert.equal(reloaded.candyStart('bulbasaur'), 6);
  } finally {
    if (prevStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevStorage;
  }
});

test('starting-level bonus applies to human spawns and respawns, clamps at +5, and never touches bots or wilds', () => {
  const w = new World(data, { seed: 7, wilds: 0, events: false, story: false });
  const a = w.addPlayer('A', 'charmander', { opts: { mastery: 0, shiny: false } });
  assert.equal(a.lvl, 5, 'no bonus starts at level 5');
  const b = w.addPlayer('B', 'charmander', { opts: { mastery: 0, shiny: false, start: 3 } });
  assert.equal(b.lvl, 8, 'start 3 buys level 8');
  assert.equal(b.exp, w.expAt('charmander', 8));
  assert.ok(Number.isFinite(b.mh) && b.mh > 0, 'mh finite');
  assert.ok(b.mh > a.mh, 'higher starting level has more max HP');
  const c = w.addPlayer('C', 'charmander', { opts: { mastery: 0, start: 99 } });
  assert.equal(c.lvl, 10, 'bonus clamps to +5');
  const bot = w.addPlayer('Bot', 'charmander', { bot: true, opts: { mastery: 0, start: 5 } });
  assert.equal(bot.lvl, 5, 'bots ignore starting bonus');
  const wild = w.addPlayer('', 'pidgey', { wild: true, opts: { start: 5 } });
  assert.equal(wild.lvl, 5, 'wilds ignore starting bonus');
  // Respawn applies the bonus again from the new opts.
  b.dead = true;
  b.deadT = 2;
  w.respawn(b, 'charmander', { mastery: 0, shiny: false, start: 2 });
  assert.equal(b.dead, false);
  assert.equal(b.lvl, 7, 'respawn uses clean opts start bonus');
  // Negative/huge/NaN starts clamp safely.
  const d = w.addPlayer('D', 'squirtle', { opts: { start: -4 } });
  assert.equal(d.lvl, 5);
  const e = w.addPlayer('E', 'squirtle', { opts: { start: NaN } });
  assert.equal(e.lvl, 5);
});

test('room cleanOpts trust model accepts bounded start bonus and rejects junk', () => {
  assert.deepEqual(cleanOpts({ mastery: 99, shiny: 1 }), { mastery: 5, shiny: true });
  assert.deepEqual(cleanOpts({ mastery: 2, shiny: false, start: 3 }), { mastery: 2, shiny: false, start: 3 });
  assert.deepEqual(cleanOpts({ mastery: 0, shiny: false, start: 99 }), { mastery: 0, shiny: false, start: 5 });
  assert.deepEqual(cleanOpts({ mastery: 0, shiny: false, start: 2.9 }), { mastery: 0, shiny: false, start: 2 });
  assert.deepEqual(cleanOpts({ mastery: 0, shiny: false, start: -3 }), { mastery: 0, shiny: false });
  assert.deepEqual(cleanOpts({ start: null }), { mastery: 0, shiny: false });
  assert.deepEqual(cleanOpts({ start: '5' }), { mastery: 0, shiny: false });
  assert.deepEqual(cleanOpts({ start: NaN }), { mastery: 0, shiny: false });
});

test('room join and respawn pass the clamped starting bonus to the server world', () => {
  const world = new World(data, { seed: 9, wilds: 0, events: false, story: false });
  let clock = 1_000_000;
  const room = createRoom({ world, bots: 0, now: () => clock, log: { log() {}, warn() {} } });
  const handlers = {};
  const sent = [];
  const ws = {
    readyState: 1,
    on(ev, fn) {
      handlers[ev] = fn;
    },
    send(s) {
      sent.push(JSON.parse(s));
    },
    close() {},
    fire(ev, a) {
      handlers[ev]?.(a);
    },
    last(t) {
      return sent.filter(m => m.t === t).at(-1);
    },
  };
  room.attach(ws);
  ws.fire('message', JSON.stringify({ t: 'join', name: 'Ash', sp: 'charmander', opts: { mastery: 0, shiny: false, start: 99 } }));
  const id = ws.last('init').id;
  const me = [...world.players.values()].find(q => q.id === id);
  assert.equal(me.lvl, 10, 'server clamps start bonus to +5 (level 10)');
  me.dead = true;
  me.deadT = 2;
  ws.fire('message', JSON.stringify({ t: 'respawn', sp: 'charmander', opts: { mastery: 0, shiny: false, start: -9 } }));
  assert.equal(me.lvl, 5, 'respawn with negative start falls back to level 5');
  ws.fire('message', JSON.stringify({ t: 'respawn', sp: 'charmander', opts: { mastery: 0, shiny: false, start: 1 } }));
  // Only respawns when dead after deadT > 1.5; force death again to test a valid start.
  me.dead = true;
  me.deadT = 2;
  ws.fire('message', JSON.stringify({ t: 'respawn', sp: 'charmander', opts: { mastery: 0, shiny: false, start: 1 } }));
  assert.equal(me.lvl, 6, 'respawn start 1 buys level 6');
});

test('friendly duel fx carry structured duel/win fields for research tracking', () => {
  const w = new World(data, { seed: 7, wilds: 0, events: false, story: false });
  const a = w.addPlayer('A', 'charmander'),
    b = w.addPlayer('B', 'squirtle');
  a.x = 1000;
  a.y = 1000;
  b.x = 1040;
  b.y = 1000;
  a.calm = b.calm = 5;
  w.fx.length = 0;
  assert.equal(w.friendlyDuelWith(a, b.id), true);
  const txtA = w.fx.find(f => f.k === 'txt' && f.id === a.id && f.duel === 1);
  const txtB = w.fx.find(f => f.k === 'txt' && f.id === b.id && f.duel === 1);
  assert.ok(txtA && txtB, 'both duelists get structured duel result lines');
  assert.equal(txtA.win + txtB.win, 1, 'exactly one winner');
  assert.ok(txtA.win === 1 || txtB.win === 1);
});

test('client wiring: deterministic quests, research UI, candy UI, spawn opts and hooks', () => {
  const quests = src('../public/js/quests.js');
  assert.equal(quests.includes('Math.random'), false, 'quests.js must not use Math.random');
  assert.ok(quests.includes('dailySeed') && quests.includes('questRand') && quests.includes('1664525'));
  const main = src('../public/js/main.js');
  assert.ok(main.includes("from '/shared/candy.js'") && main.includes("from '/shared/research.js'") && main.includes("from './research.js'"));
  assert.ok(main.includes('new Research(profile)') && main.includes("research.on({ k: 'walk', d })"));
  assert.ok(main.includes('e.duel === 1 && e.win === 1') && main.includes("research.on({ k: 'duel' })"));
  assert.ok(main.includes("research.on({ k: 'hatch' })") && main.includes('CANDY.hatch') && main.includes('CANDY.quest'));
  assert.ok(main.includes('CANDY_FEED.gain') && main.includes('CANDY_FEED.spend') && main.includes('profile.candyBuy'));
  assert.ok(main.includes('Daily research') && main.includes('RESEARCH_FEED.label') && main.includes('RESEARCH_RULE'));
  assert.ok(main.includes('start = profile.candyBonus(sp)') && main.includes('{ start }'));
  assert.ok(main.includes("src.reward('egg')"), 'research completion requests the egg reward');
  const profile = src('../public/js/profile.js');
  assert.ok(profile.includes("from '../../shared/candy.js'") && profile.includes("from '../../shared/research.js'"));
  assert.ok(profile.includes('candyDefaults(this.p.candy)') && profile.includes('candyLevelDefaults(this.p.candyLv)') && profile.includes('researchDefaults(this.p.research)'));
  const design = src('../docs/loop/designs/research-candy.md');
  const researchDoc = src('../docs/RESEARCH.md');
  const candyDoc = src('../docs/CANDY.md');
  assert.ok(design.includes('item 16') && design.includes('shared/candy.js') && design.includes('shared/research.js'));
  assert.ok(researchDoc.includes('shared/research.js') && researchDoc.includes('test/research.test.mjs'));
  assert.ok(candyDoc.includes('shared/candy.js') && candyDoc.includes('test/candy.test.mjs'));
});
