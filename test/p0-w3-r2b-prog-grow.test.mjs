import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WorldProgression } from '../shared/world/progression.js';
import { WorldProgCreate } from '../shared/world/prog-create.js';
import { WorldProgMoves } from '../shared/world/prog-moves.js';
import { WorldProgItems } from '../shared/world/prog-items.js';
import { WorldProgGrow } from '../shared/world/prog-grow.js';

const growUrl = new URL('../shared/world/prog-grow.js', import.meta.url);
const legacyUrl = new URL('../shared/world/progression.js', import.meta.url);
const splitLines = text => text.split(/\r?\n/);
const asciiOnly = s => s.replace(/[^\x00-\x7F]/g, '');
const clone = value => JSON.parse(JSON.stringify(value));

const SLICES = [
  ['prog-create.js', 1, 245],
  ['prog-moves.js', 246, 384],
  ['prog-items.js', 385, 534],
  ['prog-grow.js', 535, 747],
];

test('prog-grow source is exactly legacy progression.js lines 535-747 modulo the featureHoldEvo seam', () => {
  const legacy = splitLines(readFileSync(legacyUrl, 'utf8'));
  const GROW_SEAM = [
    '      let held = false;',
    "      if (evo && typeof this.featureHoldEvo === 'function') {",
    '        try {',
    '          held = this.featureHoldEvo(p, evo) === true;',
    '        } catch {',
    '          held = false;',
    '        }',
    '      }',
    '      if (evo && !held) this.evolve(p, evo.to);',
  ].join('\n');
  const growSrc = readFileSync(growUrl, 'utf8').replace(/\r\n/g, '\n');
  assert.ok(growSrc.includes(GROW_SEAM), 'featureHoldEvo seam present');
  const grow = splitLines(growSrc.replace(GROW_SEAM, '      if (evo) this.evolve(p, evo.to);'));
  const covered = new Set();
  let expectedStart = 1;
  for (const [name, start, end] of SLICES) {
    assert.equal(start, expectedStart, `${name} starts after previous slice`);
    assert.ok(end >= start, `${name} is non-empty`);
    for (let line = start; line <= end; line++) {
      assert.ok(!covered.has(line), `line ${line} covered once`);
      covered.add(line);
    }
    expectedStart = end + 1;
  }
  assert.equal(covered.size, 747);
  assert.deepEqual(
    SLICES.find(([name]) => name === 'prog-grow.js'),
    ['prog-grow.js', 535, 747],
  );

  const bodyStart = grow.indexOf('    gain(p, amt) {');
  assert.ok(bodyStart >= 0, 'factory class opens with gain(p, amt)');
  const legacyBody = legacy.slice(534, 745); // lines 535-745
  const growBody = grow.slice(bodyStart, bodyStart + legacyBody.length);
  assert.deepEqual(growBody.map(asciiOnly), legacyBody.map(asciiOnly));
  assert.equal(asciiOnly(grow[bodyStart + legacyBody.length]), asciiOnly(legacy[745])); // line 746
  assert.equal(grow[bodyStart + legacyBody.length + 1], legacy[746]); // line 747
});

test('WorldProgGrow prototype exposes exactly the eight growth methods', () => {
  const proto = WorldProgGrow(class {}).prototype;
  const methods = Object.getOwnPropertyNames(proto)
    .filter(n => n !== 'constructor')
    .sort();
  assert.deepEqual(methods, ['enforceTypes', 'evolve', 'gain', 'gainBond', 'learn', 'learned', 'levelUp', 'mergeLearned']);
});

function makeBase() {
  const typePoolFor = t => (Array.isArray(t) && t.includes('fire') ? ['spark', 'blaze', 'flame', 'ember', 'growl', 'tackle'] : []);
  return class Base {
    constructor() {
      this.fx = [];
      this.d = {
        species: { 1: { n: 'Eevee', base: 'eevee', evo: [{ lvl: 5, to: 2 }] }, 2: { n: 'Flareon', base: 'flareon' } },
        pokemon: {
          eevee: {
            t: ['fire'],
            m: [
              [1, 'tackle'],
              [2, 'ember'],
              [3, 'growl'],
              [5, 'blaze'],
              [7, 'flame'],
              [7, 'spark'],
            ],
          },
          flareon: {
            t: ['fire'],
            m: [
              [5, 'flame'],
              [6, 'spark'],
              [7, 'blaze'],
            ],
          },
          ditto: { t: ['normal'], m: [] },
        },
        moves: {
          tackle: { n: 'Tackle', t: 'fire', c: 'damage', p: 10 },
          ember: { n: 'Ember', t: 'fire', c: 'damage', p: 20 },
          flame: { n: 'Flame', t: 'fire', c: 'damage', p: 30 },
          blaze: { n: 'Blaze', t: 'fire', c: 'damage', p: 40 },
          spark: { n: 'Spark', t: 'fire', c: 'damage', p: 50 },
          growl: { n: 'Growl', t: 'fire', c: 'status', p: 5 },
          watergun: { n: 'Water Gun', t: 'water', c: 'damage', p: 60 },
        },
      };
    }
    expAt(sp, lvl) {
      return lvl * lvl * 10;
    }
    recalc(p) {
      p.marks = (p.marks || 0) + 1;
    }
    spName(p) {
      return this.d.species[p.sp]?.n || 'Mon';
    }
    label(p) {
      return this.spName(p);
    }
    autoUpgrade(p) {
      p.auto = (p.auto || 0) + 1;
    }
    formFor(to) {
      return this.d.species[to]?.base || 'eevee';
    }
    setScore(pk, list) {
      return list.reduce((sum, mv) => sum + (this.d.moves[mv]?.p ?? 0), 0);
    }
    bestSet(pk, pool) {
      return [...new Set(pool)].sort((a, b) => this.d.moves[b].p - this.d.moves[a].p).slice(0, 4);
    }
    typePool(pk) {
      return typePoolFor(pk.t);
    }
    startMoves() {
      return ['tackle'];
    }
  };
}

const makeMon = (over = {}) => ({
  id: 7,
  name: 'Sparky',
  sp: 1,
  form: 'eevee',
  lvl: 4,
  exp: 150,
  moves: ['tackle', 'ember'],
  cd: [3, 4],
  pts: 0,
  bd: 0,
  bot: false,
  wild: false,
  dead: false,
  temp: null,
  rf: 0,
  iv: [10],
  up: [],
  ...over,
});

function parity(name, run) {
  test(`WorldProgGrow parity: ${name}`, () => {
    const outcomes = [];
    for (const Mixin of [WorldProgression, Base => WorldProgGrow(WorldProgItems(WorldProgMoves(WorldProgCreate(Base))))]) {
      const world = new (Mixin(makeBase()))();
      const p = makeMon();
      try {
        const ret = run(world, p);
        outcomes.push({ ret: clone(ret ?? null), p: clone(p), fx: clone(world.fx) });
      } catch (error) {
        outcomes.push({ threw: error.message, p: clone(p), fx: clone(world.fx) });
      }
    }
    assert.deepEqual(outcomes[1], outcomes[0]);
  });
}

parity('gain levels up, learns and evolves', (world, p) => {
  world.gain(p, 120);
});
parity('gain ignores dead, wild and non-positive amounts', (world, p) => {
  p.dead = true;
  world.gain(p, 500);
  p.dead = false;
  p.wild = true;
  world.gain(p, 500);
  p.wild = false;
  world.gain(p, 0);
  world.gain(p, -10);
});
parity('gain caps at level 100', (world, p) => {
  p.lvl = 100;
  p.exp = 999999;
  world.gain(p, 50);
});
parity('evolve enforces types, learns and floors exp', (world, p) => {
  p.lvl = 6;
  p.moves = ['tackle', 'watergun', 'ember'];
  p.cd = [1, 'x', 5];
  world.evolve(p, 2);
});
parity('learn replaces the weakest slot on a full set', (world, p) => {
  p.lvl = 5;
  p.moves = ['tackle', 'ember', 'growl', 'spark'];
  p.cd = [1, 2, 3, 4];
  world.learn(p, 5);
});
parity('learn handles same-level multi-move chains', (world, p) => {
  p.lvl = 7;
  p.moves = ['tackle', 'ember', 'growl', 'spark'];
  p.cd = [1, 2, 3, 4];
  world.learn(p, 7);
});
parity('learn fills open slots and tracks temporary learns', (world, p) => {
  p.lvl = 2;
  p.moves = ['tackle'];
  p.cd = [0];
  p.temp = { learned: [] };
  world.learn(p, 2);
});
parity('learn ignores unknown pokemon forms', (world, p) => {
  p.form = 'missing';
  world.learn(p, 5);
});
parity('learned emits fx for non-bot mons only', (world, p) => {
  world.learned(p, 'blaze', 'ember');
  world.learned(makeMon({ id: 9, bot: true }), 'blaze', null);
});
parity('mergeLearned appends improving moves into open slots', (world, p) => {
  p.moves = ['tackle'];
  p.cd = [1];
  world.mergeLearned(p, ['tackle', 'ember'], ['blaze', 'watergun', 'ember', 'spark', 'flame']);
});
parity('mergeLearned swaps the weakest slot on a full set', (world, p) => {
  p.moves = ['tackle', 'ember', 'growl', 'spark'];
  p.cd = [1, 2, 3, 4];
  world.mergeLearned(p, ['tackle'], ['flame']);
});
parity('mergeLearned ignores invalid inputs and unknown forms', (world, p) => {
  p.moves = ['tackle'];
  p.cd = [1];
  world.mergeLearned(p, null, ['flame']);
  world.mergeLearned(p, ['tackle'], null);
  p.form = 'missing';
  world.mergeLearned(p, ['tackle'], ['flame']);
});
parity('enforceTypes strips mismatches, dedupes and fills from pool', (world, p) => {
  p.moves = ['tackle', 'watergun', 'tackle', 'ghostmove'];
  p.cd = [2, 3, 4, 5];
  return world.enforceTypes(p);
});
parity('enforceTypes falls back to startMoves without a damage move', (world, p) => {
  p.form = 'ditto';
  p.moves = ['growl'];
  p.cd = [];
  return world.enforceTypes(p);
});
parity('enforceTypes resolves form via species base and tolerates missing pokemon', (world, p) => {
  p.form = 'missing';
  p.sp = 1;
  return world.enforceTypes(p);
});
parity('enforceTypes returns current moves when nothing matches', (world, p) => {
  p.form = 'missing';
  p.sp = 99;
  p.moves = ['tackle'];
  p.cd = [1];
  return world.enforceTypes(p);
});
parity('gainBond clamps, recalculates and announces tier-ups', (world, p) => {
  const before = world.gainBond(p, 255);
  const nan = world.gainBond(p, NaN);
  const ignored = world.gainBond(null, 10);
  return [before, nan, ignored];
});
parity('gainBond ignores bots on tier-up announcements', (world, p) => {
  p.bot = true;
  return world.gainBond(p, 255);
});
