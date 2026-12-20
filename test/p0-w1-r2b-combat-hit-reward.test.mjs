import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'shared/world');
const lines = f => readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/);
const src = lines('combat.js');
const old = (a, b) => src.slice(a - 1, b);
const METHOD = /^ {4}(?! )(?:async\s+)?(?:static\s+)?(?:get\s+|set\s+)?([A-Za-z_$][\w$]*)\s*\(/gm;
const methods = ls => [...ls.join('\n').matchAll(METHOD)].map(m => m[1]).filter(n => n !== 'constructor');
const HIT = ['hit', 'absorb', 'contact', 'reactHit', 'stage', 'applyStatus', 'effects', 'damage'];
const REWARD = ['raidReward', 'dropExp', 'ko'];
const OTHER = [
  ['combat-duel.js', 1, 279],
  ['combat-cast.js', 280, 668],
  ['combat-math.js', 669, 770],
];
const hitSrc = lines('combat-hit.js');
const rewardSrc = lines('combat-reward.js');
const { WorldCombatHit } = await import(pathToFileURL(path.join(dir, 'combat-hit.js')).href);
const { WorldCombatReward } = await import(pathToFileURL(path.join(dir, 'combat-reward.js')).href);
const { WorldCombat } = await import(pathToFileURL(path.join(dir, 'combat.js')).href);
const Base = class {};

test('source partition: hit 771-991, reward 992-1080, no gaps or overlaps', () => {
  assert.deepEqual(methods(old(771, 991)), HIT);
  assert.deepEqual(methods(old(992, 1080)), REWARD);
  // F2 routes old rand() sites through labeled roll seams and extends the shared roll helper, so
  // compare the split method sets/order and boundary methods rather than raw source lines.
  assert.deepEqual(methods(hitSrc), HIT);
  assert.deepEqual(methods(rewardSrc), REWARD);
  assert.ok(hitSrc.some(l => l === '    hit(a, q, m, o = {}) {'));
  assert.ok(rewardSrc.some(l => l === '    raidReward(boss) {'));
  let next = 1;
  for (const [file, from, to] of [...OTHER, ['combat-hit.js', 771, 991], ['combat-reward.js', 992, 1080]]) {
    assert.equal(from, next, `${file} gap/overlap at ${from}`);
    next = to + 1;
  }
  assert.equal(next, 1081);
});

test('prototype method sets equal slices', () => {
  const proto = C =>
    Object.getOwnPropertyNames(C.prototype)
      .filter(n => n !== 'constructor')
      .sort();
  assert.deepEqual(proto(WorldCombatHit(Base)), [...HIT].sort());
  assert.deepEqual(proto(WorldCombatReward(Base)), [...REWARD].sort());
  const legacyProto = WorldCombat(Base).prototype;
  for (const name of [...HIT, ...REWARD]) assert.equal(typeof legacyProto[name], 'function', name);
});

test('no duplicate method names across six chunks', () => {
  const files = ['combat-util.js', 'combat-duel.js', 'combat-cast.js', 'combat-math.js', 'combat-hit.js', 'combat-reward.js'];
  const owner = new Map();
  const add = (name, file) => {
    assert.equal(owner.has(name), false, `${file}:${name} duplicates ${owner.get(name)}`);
    owner.set(name, file);
  };
  for (const file of files) {
    if (!existsSync(path.join(dir, file))) {
      if (file === 'combat-hit.js' || file === 'combat-reward.js') assert.fail(`missing ${file}`);
      continue;
    }
    for (const name of methods(lines(file))) add(name, file);
  }
  for (const name of [...HIT, ...REWARD]) assert.equal(typeof owner.get(name), 'string', name);
});

function runKoSample(Mixin) {
  const calls = [],
    fx = [];
  let seed = 0x9e3779b9,
    draws = 0;
  const rand = () => {
    draws++;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const w = Object.create(Mixin.prototype);
  Object.assign(w, {
    fx,
    rand,
    calls,
    mode: 'normal',
    tc: true,
    staleT: 7,
    staleN: 2,
    teamsOn: false,
    roll(_label, _source) {
      return rand();
    },
    players: new Map(),
    gain(q, exp) {
      calls.push(['gain', q.id, exp]);
    },
    spawnOrb(...args) {
      calls.push(['spawnOrb', ...args]);
    },
    pick(list) {
      calls.push(['pick', list.length]);
      return list[0];
    },
    giveEgg(q, from) {
      calls.push(['giveEgg', q.id, from]);
    },
    gainBond(q, amt) {
      calls.push(['gainBond', q.id, amt]);
    },
    label(p) {
      return p.name;
    },
    spName(p) {
      return p.name;
    },
    expeditionFoeDefeated(p, killer) {
      calls.push(['expeditionFoeDefeated', p.id, killer?.id]);
    },
    defenseFoeDefeated(p, killer) {
      calls.push(['defenseFoeDefeated', p.id, killer?.id]);
    },
    scoreTeamChallenge(killer) {
      calls.push(['scoreTeamChallenge', killer.id]);
    },
  });
  const killer = {
    id: 1,
    name: 'Red',
    wild: false,
    bot: false,
    dead: false,
    x: 100,
    y: 100,
    r: 12,
    mh: 200,
    hp: 200,
    kills: 0,
    streak: 0,
    stat: [10, 20, 30, 40, 50, 60],
    st: [0, 0, 0, 0, 0, 0],
    A: { moxie: true, moxieSpa: true, beastBoost: true, magicGuard: false },
  };
  const ally = { id: 2, name: 'Blue', wild: false, bot: false, dead: false, x: 60, y: 60, r: 12 };
  const boss = {
    id: 10,
    name: 'Bossmon',
    wild: true,
    boss: true,
    npc: false,
    dead: false,
    x: 100,
    y: 100,
    r: 20,
    mh: 500,
    hp: 10,
    exp: 400,
    sp: 25,
    shiny: false,
    streak: 0,
    expedition: true,
    defense: true,
    raid: { 1: 100, 2: 30 },
    A: { aftermath: true },
  };
  w.players.set(killer.id, killer);
  w.players.set(ally.id, ally);
  w.ko(boss, killer);
  return { fx, calls, draws, staleT: w.staleT, staleN: w.staleN, killer, ally, boss };
}

test('composed hit+reward matches legacy on stub boss KO', () => {
  const Composed = WorldCombatReward(WorldCombatHit(Base));
  for (const name of [...HIT, ...REWARD]) assert.equal(typeof Composed.prototype[name], 'function', name);
  const a = runKoSample(Composed);
  const b = runKoSample(WorldCombat(Base));
  assert.deepEqual(a, b);
  assert.ok(a.fx.some(e => e.k === 'ko'));
  assert.ok(a.fx.some(e => e.k === 'raid'));
  assert.ok(a.fx.some(e => e.k === 'stat'));
  assert.ok(a.calls.some(c => c[0] === 'scoreTeamChallenge'));
  assert.ok(a.calls.some(c => c[0] === 'giveEgg'));
  assert.ok(a.calls.some(c => c[0] === 'expeditionFoeDefeated'));
  assert.ok(a.calls.some(c => c[0] === 'defenseFoeDefeated'));
  assert.ok(a.draws > 0);
});
