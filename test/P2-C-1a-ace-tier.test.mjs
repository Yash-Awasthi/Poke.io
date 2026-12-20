import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BOT_TIERS, BOT_TIER_NAMES, BOT_FEEL } from '../shared/rules-bots.js';
import { AI_PROFILES, AI_TIER_ORDER, profileFor, isAce } from '../shared/aiProfiles.js';
import { WorldAiBehave } from '../shared/world/ai-behave.js';
import aceTier, { ID, MAX_ROWS, TXT_MAX, init, playerTick, input, snapshot } from '../shared/features/ace-tier.js';

const FEATURE_SRC = fileURLToPath(new URL('../shared/features/ace-tier.js', import.meta.url));

function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeWorld(opts = {}) {
  return { opts: { ...opts }, fx: [], players: new Map() };
}

function addHuman(world, id, patch = {}) {
  const p = { id, name: 'Human' + id, bot: false, wild: false, boss: false, npc: null, x: 12, y: 34, hp: 50, mh: 50, dead: false, tier: null, ...patch };
  world.players.set(id, p);
  return p;
}

function addGym(world, id, patch = {}) {
  const q = { id, name: 'Gym' + id, bot: true, wild: false, boss: false, npc: { kind: 'gym', name: 'G' + id }, tier: null, ...patch };
  world.players.set(id, q);
  return q;
}

function addLeague(world, id, patch = {}) {
  const q = { id, name: 'League' + id, bot: true, wild: false, boss: false, npc: { kind: 'league', name: 'L' + id }, tier: null, ...patch };
  world.players.set(id, q);
  return q;
}

function addBoss(world, id, patch = {}) {
  const q = { id, name: 'Boss' + id, bot: true, wild: true, boss: true, npc: null, tier: null, ...patch };
  world.players.set(id, q);
  return q;
}

function thinkSeq(tier, seed, n = 12) {
  const Behave = WorldAiBehave(class {});
  const inst = new Behave();
  inst.roll = lcg(seed);
  inst.thinkLeader = () => {};
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = { id: 1, tier, think: -1, npc: { kind: 'gym' }, x: 0, y: 0 };
    inst.think(p, 0.016);
    out.push(p.think);
  }
  return out;
}

function expectSeq(tier, seed, n = 12) {
  const r = lcg(seed);
  const t = BOT_TIERS[tier];
  return Array.from({ length: n }, () => t.react[0] + r() * t.react[1]);
}

function fightAim(tier, seed) {
  const Behave = WorldAiBehave(class {});
  const inst = new Behave();
  inst.roll = lcg(seed);
  inst.d = { moves: { slam: { k: 'melee', p: 40, t: 'normal', c: 'physical' } }, types: {} };
  inst.steer = () => {};
  const p = { tier, x: 0, y: 0, r: 14, types: ['normal'], moves: ['slam'], cd: [0], mh: 100, hp: 100, dead: false, prot: 0 };
  const f = { x: 100, y: 0, r: 14, types: ['normal'], vx: 0, vy: 0, hp: 100, mh: 100, status: '' };
  inst.fight(p, f, 100);
  return p.aim;
}

function bytes(v) {
  return Buffer.byteLength(JSON.stringify(v), 'utf8');
}

test('four tier names in order with easy/normal/hard frozen and BOT_FEEL untouched', () => {
  assert.equal(aceTier.id, ID);
  assert.equal(ID, 'ace-tier');
  assert.equal(aceTier.on, true);
  assert.deepEqual([...BOT_TIER_NAMES], ['easy', 'normal', 'hard', 'ace']);
  assert.equal(BOT_TIER_NAMES.length, 4);
  assert.deepEqual(BOT_TIERS.easy, { react: [0.34, 0.14], aim: 0.5 });
  assert.deepEqual(BOT_TIERS.normal, { react: [0.15, 0.1], aim: 0 });
  assert.deepEqual(BOT_TIERS.hard, { react: [0.09, 0.05], aim: 0.04 });
  assert.deepEqual(BOT_TIERS.ace, { react: [0.05, 0.03], aim: 0.015 });
  assert.deepEqual(Object.keys(BOT_TIERS.ace).sort(), ['aim', 'react']);
  assert.deepEqual(BOT_FEEL, { lead: 0.2, look: 0.25, pad: 12, shieldGap: 4, healBelow: 0.5 });
});

test('AI_PROFILES mirrors BOT_TIERS with derived feel constants and is fully frozen', () => {
  assert.deepEqual([...AI_TIER_ORDER], ['easy', 'normal', 'hard', 'ace']);
  assert.equal(Object.isFrozen(AI_TIER_ORDER), true);
  assert.deepEqual(Object.keys(AI_PROFILES), ['easy', 'normal', 'hard', 'ace']);
  assert.equal(Object.isFrozen(AI_PROFILES), true);
  const keys = ['id', 'tier', 'label', 'react', 'aim', 'lead', 'commit', 'telegraph', 'pad'];
  for (const t of AI_TIER_ORDER) {
    const pr = AI_PROFILES[t];
    assert.equal(Object.isFrozen(pr), true, `${t} frozen`);
    assert.equal(Object.isFrozen(pr.react), true, `${t}.react frozen`);
    assert.deepEqual(Object.keys(pr), keys, `${t} record keys`);
    assert.equal(pr.id, t);
    assert.equal(pr.tier, t);
    assert.equal(typeof pr.label, 'string');
    assert.deepEqual([...pr.react], [...BOT_TIERS[t].react], `${t}.react mirrors BOT_TIERS`);
    assert.equal(pr.aim, BOT_TIERS[t].aim, `${t}.aim mirrors BOT_TIERS`);
    assert.equal(pr.pad, BOT_FEEL.pad);
    assert.equal(pr.commit, t === 'ace' ? 2 : 1);
    assert.equal(pr.telegraph, t === 'ace' ? 0.15 : BOT_FEEL.look);
    assert.equal(pr.lead, BOT_FEEL.lead * (t === 'ace' ? 1.5 : 1));
  }
  assert.ok(AI_PROFILES.ace.lead > AI_PROFILES.hard.lead);
  assert.ok(AI_PROFILES.ace.telegraph < AI_PROFILES.hard.telegraph);
});

test('profileFor and isAce return cached records and fall back to normal on anything else', () => {
  for (const t of AI_TIER_ORDER) {
    assert.equal(profileFor(t), AI_PROFILES[t]);
    assert.equal(profileFor(t), profileFor(t));
    assert.equal(isAce(t), t === 'ace');
  }
  for (const bad of [undefined, null, '', 'bogus', 'ACE', 'normal ', 0, 1, true, {}, [], 'toString', 'constructor', 'hasOwnProperty', '__proto__', 'valueOf']) {
    assert.equal(profileFor(bad), AI_PROFILES.normal, `fallback for ${String(bad)}`);
    assert.equal(isAce(bad), false, `not ace for ${String(bad)}`);
  }
  assert.equal(Object.isFrozen(profileFor(undefined)), true);
});

test('ai-behave think parity for easy/normal/hard under a fixed seed', () => {
  for (const tier of ['easy', 'normal', 'hard']) {
    for (const seed of [1, 7, 12345]) {
      const got = thinkSeq(tier, seed);
      assert.deepEqual(got, expectSeq(tier, seed), `${tier} seed ${seed}`);
      assert.deepEqual(thinkSeq(tier, seed), got, `${tier} deterministic`);
    }
  }
  assert.deepEqual(thinkSeq(undefined, 7), thinkSeq('normal', 7));
  assert.deepEqual(thinkSeq('unknown', 7), thinkSeq('normal', 7));
});

test('ace re-reads faster through the seam and aims tighter in fight', () => {
  const ace = thinkSeq('ace', 7);
  assert.deepEqual(ace, expectSeq('ace', 7));
  const hard = thinkSeq('hard', 7);
  const normal = thinkSeq('normal', 7);
  for (let i = 0; i < ace.length; i++) {
    assert.ok(ace[i] >= 0.05 && ace[i] <= 0.08, `ace think in [0.05, 0.08]: ${ace[i]}`);
    assert.ok(ace[i] < hard[i], `ace faster than hard at ${i}`);
    assert.ok(ace[i] < normal[i], `ace faster than normal at ${i}`);
  }
  assert.equal(fightAim('normal', 7), 0);
  const a = fightAim('ace', 7);
  const h = fightAim('hard', 7);
  assert.notEqual(a, 0);
  assert.ok(Math.abs(a) <= 0.015 + 1e-12, `ace aim error bounded: ${a}`);
  assert.ok(Math.abs(h) <= 0.04 + 1e-12, `hard aim error bounded: ${h}`);
  assert.ok(Math.abs(a) < Math.abs(h), 'ace aim tighter than hard for the same roll');
});

test('feature off by default is inert and publishes no snapshot fragment', () => {
  const world = makeWorld();
  addHuman(world, 1);
  const gym = addGym(world, 2);
  const bot = { id: 3, bot: true, tier: 'hard', x: 0, y: 0 };
  world.players.set(3, bot);
  init(world);
  playerTick(world, world.players.get(1));
  assert.equal(gym.tier, null);
  assert.equal(bot.tier, 'hard');
  assert.equal(snapshot(world, world.players.get(1)), undefined);
  input(world, world.players.get(1), { f: ID, op: 'status' });
  assert.equal(world.fx.length, 1);
  assert.equal(world.fx[0].k, 'txt');
  assert.ok(world.fx[0].s.length <= TXT_MAX);
});

test('opts.aceTier promotes only elite entities and snapshot lists ids sorted', () => {
  const world = makeWorld({ aceTier: true });
  const human = addHuman(world, 1);
  const bot = { id: 2, bot: true, wild: false, boss: false, npc: null, tier: 'hard', x: 0, y: 0 };
  world.players.set(2, bot);
  const gym = addGym(world, 5);
  const league = addLeague(world, 3, { tier: 'hard' });
  const boss = addBoss(world, 4);
  const wild = { id: 6, bot: true, wild: true, boss: false, npc: null, tier: null, x: 0, y: 0 };
  const wanderer = { id: 7, bot: true, wild: false, boss: false, npc: { kind: 'wanderer' }, tier: null, x: 0, y: 0 };
  world.players.set(6, wild);
  world.players.set(7, wanderer);
  init(world);
  playerTick(world, human);
  assert.equal(gym.tier, 'ace');
  assert.equal(league.tier, 'ace');
  assert.equal(boss.tier, 'ace');
  assert.equal(bot.tier, 'hard');
  assert.equal(wild.tier, null);
  assert.equal(wanderer.tier, null);
  assert.equal(human.tier, null);
  const snap = snapshot(world, human);
  assert.deepEqual(snap, {
    on: 1,
    t: [
      [3, 'ace'],
      [4, 'ace'],
      [5, 'ace'],
    ],
  });
  assert.ok(bytes(snap) <= 2048);
});

test('off restores each prior tier, clears the snapshot, and on promotes again', () => {
  const world = makeWorld({ aceTier: true });
  const human = addHuman(world, 1);
  const gym = addGym(world, 2);
  const league = addLeague(world, 3, { tier: 'hard' });
  const boss = addBoss(world, 4);
  init(world);
  playerTick(world, human);
  assert.deepEqual([gym.tier, league.tier, boss.tier], ['ace', 'ace', 'ace']);
  input(world, human, { f: ID, op: 'off' });
  assert.deepEqual([gym.tier, league.tier, boss.tier], [null, 'hard', null]);
  assert.equal(snapshot(world, human), undefined);
  assert.equal(world.fx.length, 1);
  assert.equal(world.fx[0].id, 1);
  assert.ok(world.fx[0].s.length <= TXT_MAX);
  input(world, human, { f: ID, op: 'on' });
  assert.equal(world.fx.length, 2);
  playerTick(world, human);
  assert.deepEqual([gym.tier, league.tier, boss.tier], ['ace', 'ace', 'ace']);
  assert.deepEqual(snapshot(world, human), {
    on: 1,
    t: [
      [2, 'ace'],
      [3, 'ace'],
      [4, 'ace'],
    ],
  });
  input(world, human, { f: ID, op: 'status' });
  assert.equal(world.fx.length, 3);
  assert.ok(world.fx[2].s.length <= TXT_MAX);
  input(world, human, { f: ID, op: 'off' });
  assert.deepEqual([gym.tier, league.tier, boss.tier], [null, 'hard', null]);
  input(world, human, { f: ID, op: 'status' });
  assert.equal(world.fx.length, 5);
  assert.ok(world.fx[4].s.length <= TXT_MAX);
});

test('init re-reads opts.aceTier and restores promoted tiers on reset', () => {
  const world = makeWorld();
  const human = addHuman(world, 1);
  const league = addLeague(world, 2, { tier: 'normal' });
  init(world);
  input(world, human, { f: ID, op: 'on' });
  playerTick(world, human);
  assert.equal(league.tier, 'ace');
  init(world);
  assert.equal(league.tier, 'normal');
  assert.equal(snapshot(world, human), undefined);
  world.opts.aceTier = true;
  init(world);
  assert.deepEqual(snapshot(world, human), { on: 1, t: [] });
  playerTick(world, human);
  assert.equal(league.tier, 'ace');
});

test('input requires a living human present in world players and ignores bad messages', () => {
  const world = makeWorld();
  const human = addHuman(world, 1);
  const dead = addHuman(world, 8, { dead: true });
  const zeroHp = addHuman(world, 9, { hp: 0 });
  const bot = { id: 2, bot: true, wild: false, boss: false, npc: null, tier: 'normal', x: 0, y: 0 };
  const gym = addGym(world, 3);
  world.players.set(2, bot);
  init(world);
  input(world, human, { f: ID, op: 'on' });
  assert.equal(snapshot(world, human).on, 1);
  world.fx.length = 0;
  input(world, bot, { f: ID, op: 'off' });
  input(world, gym, { f: ID, op: 'off' });
  input(world, { id: 99, bot: false }, { f: ID, op: 'off' });
  input(world, dead, { f: ID, op: 'off' });
  input(world, zeroHp, { f: ID, op: 'off' });
  input(world, null, { f: ID, op: 'off' });
  input(world, human, null);
  input(world, human, { f: 'other', op: 'off' });
  input(world, human, { f: ID, op: 'bogus' });
  input(world, human, { f: ID });
  assert.equal(world.fx.length, 0);
  assert.equal(snapshot(world, human).on, 1);
  input(world, human, { op: 'status' });
  assert.equal(world.fx.length, 1);
  assert.equal(world.fx[0].id, 1);
  assert.ok(world.fx[0].s.length <= TXT_MAX);
  input(world, human, { f: ID, op: 'off' });
  assert.equal(snapshot(world, human), undefined);
});

test('snapshot caps rows at 8 sorted by id and stays within 2 KB', () => {
  const world = makeWorld({ aceTier: true });
  const human = addHuman(world, 100);
  const ids = [20, 3, 11, 7, 18, 1, 14, 9, 5, 16, 2, 12];
  for (const id of ids) addGym(world, id);
  init(world);
  playerTick(world, human);
  const snap = snapshot(world, human);
  assert.equal(snap.on, 1);
  assert.equal(snap.t.length, MAX_ROWS);
  assert.deepEqual(
    snap.t.map(r => r[0]),
    [1, 2, 3, 5, 7, 9, 11, 12],
  );
  for (const row of snap.t) {
    assert.equal(row.length, 2);
    assert.equal(row[1], 'ace');
  }
  assert.ok(bytes(snap) <= 2048);
});

test('feature has no RNG, clock or DOM access and keeps worlds isolated', () => {
  const src = readFileSync(FEATURE_SRC, 'utf8');
  assert.equal(/Math\.random|Date\.now|new Date|document\.|window\.|\.roll\(/.test(src), false);
  const a = makeWorld({ aceTier: true });
  const b = makeWorld();
  const ha = addHuman(a, 1);
  const hb = addHuman(b, 1);
  const ga = addGym(a, 2);
  const gb = addGym(b, 2);
  for (const w of [a, b]) {
    Object.defineProperty(w, 'roll', {
      value: () => {
        throw new Error('feature drew RNG');
      },
    });
  }
  init(a);
  init(b);
  playerTick(a, ha);
  playerTick(b, hb);
  assert.equal(ga.tier, 'ace');
  assert.equal(gb.tier, null);
  assert.deepEqual(snapshot(a, ha), { on: 1, t: [[2, 'ace']] });
  assert.equal(snapshot(b, hb), undefined);
  input(a, ha, { f: ID, op: 'off' });
  assert.equal(ga.tier, null);
  assert.equal(snapshot(a, ha), undefined);
  playerTick(b, hb);
  assert.equal(gb.tier, null);
});
