import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WorldCombat } from '../shared/world/combat.js';
import { WorldCombatDuel } from '../shared/world/combat-duel.js';

function sourceLines(raw) {
  return raw.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
}

const root = new URL('../shared/world/', import.meta.url);
const oldRaw = readFileSync(new URL('combat.js', root), 'utf8');
const oldLines = sourceLines(oldRaw);
const utilSource = readFileSync(new URL('combat-util.js', root), 'utf8');
const duelSource = readFileSync(new URL('combat-duel.js', root), 'utf8');
const utilLines = sourceLines(utilSource);
const duelLines = sourceLines(duelSource);

const EXPECTED_METHODS = [
  'duelWith',
  'duelOkay',
  'startDuel',
  'endDuel',
  'loseDuel',
  'winDuel',
  'meleeLunge',
  'assist',
  'ownSide',
  'applyHot',
  'benchBlast',
  'moveType',
  'envReaction',
  'signatureMove',
  'isSignature',
];

test('P0-w1 slice line partition has no gaps or overlaps', () => {
  assert.equal(oldLines.length, 1080, 'combat.js baseline is 1080 lines');
  const ranges = [
    ['util:hitCap', 36, 36],
    ['util:constants', 39, 43],
    ['duel', 46, 279],
    ['cast', 280, 668],
    ['math', 669, 770],
    ['hit', 771, 991],
    ['reward', 992, 1080],
  ];
  const seen = new Set();
  for (const [name, from, to] of ranges) {
    for (let line = from; line <= to; line++) {
      assert.equal(seen.has(line), false, `${name} overlaps old combat.js line ${line}`);
      seen.add(line);
    }
  }
  const chain = ranges.slice(2);
  assert.equal(chain[0][1], 46);
  assert.equal(chain.at(-1)[2], 1080);
  for (let i = 1; i < chain.length; i++) {
    assert.equal(chain[i][1], chain[i - 1][2] + 1, `gap or overlap between ${chain[i - 1][0]} and ${chain[i][0]}`);
  }
});

test('combat-util.js owns old lines 36 and 39-43 only', () => {
  const expected = [
    oldLines[35],
    "import { TRAITS } from '../personality.js';",
    '',
    'export { hitCap };',
    '',
    oldLines[37],
    oldLines[38].replace(/^const /, 'export const '),
    oldLines[39],
    oldLines[40],
    oldLines[41].replace(/^const /, 'export const '),
    oldLines[42].replace(/^const /, 'export const '),
  ];
  assert.deepEqual(utilLines, expected);
  assert.equal(utilLines.filter(line => line.includes('from ')).length, 2, 'imports only hitCap and TRAITS');
  assert.ok(!utilSource.includes('WorldCombat'), 'no factory in util');
});

test('combat-duel.js copies old lines 46-279 with wrapper renamed and closers added', () => {
  const wrapper = duelLines.indexOf('  return class extends Base {');
  assert.ok(wrapper > 0, 'class extends Base wrapper present');
  assert.equal(duelLines[wrapper - 2], '/** @param {new (...args: any[]) => any} Base */');
  assert.equal(duelLines[wrapper - 1], 'export function WorldCombatDuel(Base) {');
  const moved = duelLines.slice(wrapper + 1, wrapper + 1 + (279 - 48 + 1));
  assert.deepEqual(moved, oldLines.slice(47, 279), 'lines 48-279 preserved verbatim');
  assert.deepEqual(duelLines.slice(wrapper + 1 + (279 - 48 + 1)), ['  };', '}']);
  assert.ok(!/from\s+['"]\.\/combat\.js['"]/.test(duelSource), 'never imports legacy combat.js');
});

test('WorldCombatDuel prototype method set equals old methods 51-279', () => {
  const Composed = WorldCombatDuel(class {});
  const names = Object.getOwnPropertyNames(Composed.prototype)
    .filter(name => name !== 'constructor')
    .sort();
  assert.deepEqual(names, [...EXPECTED_METHODS].sort());
});

test('WorldCombatDuel composes with a Base and instantiates', () => {
  class Base {
    constructor() {
      this.players = new Map();
      this.fx = [];
    }
  }
  class Composed extends WorldCombatDuel(Base) {}
  const world = new Composed();
  assert.ok(world instanceof Composed);
  assert.ok(world instanceof Base);
  assert.ok(world.players instanceof Map);
  assert.ok(Array.isArray(world.fx));
  for (const name of EXPECTED_METHODS) assert.equal(typeof world[name], 'function', `${name} method available`);
});

function makeFixture(Mixin) {
  class Base {
    constructor() {
      this.players = new Map();
      this.fx = [];
      this.mode = 'coop';
    }
    label(q) {
      return q.name || q.sp || 'Wild';
    }
  }
  class Composed extends Mixin(Base) {}
  const world = new Composed();
  const base = { wild: false, boss: false, npc: false, dead: false, duel: null, race: null, fish: null, contest: null, bracket: null, use: 0, aggro: 0, aggroT: 0, r: 10 };
  const trainer = { ...base, id: 1, name: 'Ash', x: 10, y: 20 };
  const wild = { ...base, id: 2, name: 'Pidgey', sp: 'pidgey', lvl: 5, wild: true, x: 40, y: 50 };
  const third = { ...base, id: 3, name: 'Misty', x: 70, y: 80 };
  for (const p of [trainer, wild, third]) world.players.set(p.id, p);
  return { world, trainer, wild, third };
}

function duelState(world) {
  return {
    fx: world.fx,
    players: [...world.players.values()].map(p => ({
      id: p.id,
      duel: p.duel,
      use: p.use,
      aggro: p.aggro,
      aggroT: p.aggroT,
    })),
  };
}

function duelTrace(Mixin) {
  const { world, trainer, wild, third } = makeFixture(Mixin);
  const trace = [];
  trace.push(['initial duelWith', world.duelWith(trainer)]);
  trace.push(['initial duelOkay trainer wild', world.duelOkay(trainer, wild)]);
  trace.push(['start self', world.startDuel(trainer, trainer)]);
  trace.push(['start nonwild', world.startDuel(trainer, third)]);
  trace.push(['duelOkay before', world.duelOkay(trainer, third)]);
  trace.push(['started', world.startDuel(trainer, wild)]);
  trace.push(['trainer duelWith', world.duelWith(trainer)?.id ?? null]);
  trace.push(['wild duelWith', world.duelWith(wild)?.id ?? null]);
  trace.push(['third duelWith', world.duelWith(third)]);
  trace.push(['duelOkay partners', world.duelOkay(trainer, wild)]);
  trace.push(['duelOkay third', world.duelOkay(trainer, third)]);
  trace.push(['duelOkay third self', world.duelOkay(third, third)]);
  trace.push(['restart existing', world.startDuel(trainer, wild)]);
  trace.push(['state', duelState(world)]);
  return trace;
}

function orphanTrace(Mixin) {
  const { world, trainer, wild } = makeFixture(Mixin);
  trainer.duel = { id: 999, t: 0 };
  const missing = world.duelWith(trainer);
  const cleared = trainer.duel;
  trainer.duel = { id: wild.id, t: 0 };
  const nonMutual = world.duelWith(trainer);
  return { missing, cleared, nonMutual, after: trainer.duel };
}

test('duelWith/duelOkay/startDuel parity against legacy WorldCombat', () => {
  const trace = duelTrace(WorldCombatDuel);
  assert.deepEqual(trace[0], ['initial duelWith', null]);
  assert.deepEqual(trace[4], ['duelOkay before', true]);
  assert.deepEqual(trace[5], ['started', true]);
  assert.deepEqual(trace[6], ['trainer duelWith', 2]);
  assert.deepEqual(trace[7], ['wild duelWith', 1]);
  assert.deepEqual(trace[9], ['duelOkay partners', true]);
  assert.deepEqual(trace[10], ['duelOkay third', false]);
  assert.deepEqual(trace[12], ['restart existing', false]);
  assert.deepEqual(trace, duelTrace(WorldCombat));

  const orphan = orphanTrace(WorldCombatDuel);
  assert.deepEqual(orphan, { missing: null, cleared: null, nonMutual: null, after: null });
  assert.deepEqual(orphan, orphanTrace(WorldCombat));
});
