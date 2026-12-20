import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WorldAiLeader } from '../shared/world/ai-leader.js';
import { WorldAi } from '../shared/world/ai.js';

const WORLD_DIR = new URL('../shared/world/', import.meta.url);
const read = name => readFileSync(new URL(name, WORLD_DIR), 'utf8').replace(/\r\n/g, '\n');
const lineCount = s => (s.endsWith('\n') ? s.slice(0, -1) : s).split('\n').length;
const ownMethods = proto => Object.getOwnPropertyNames(proto).filter(n => n !== 'constructor');

const LEADER_METHODS = ['rootOf', 'leaderInfo', 'spawnLeaders', 'idle', 'challenge', 'wake', 'stepLeader', 'thinkLeader', 'leaderDefeated'];

// P0-w2 cut map (.loop/notes/p0-cuts.md): shared/world/ai.js (885 lines) -> 6 files.
const SLICES = {
  'ai-util.js': [[1, 33]],
  'ai-spawn.js': [
    [34, 204],
    [722, 747],
  ],
  'ai-behave.js': [
    [205, 391],
    [474, 587],
  ],
  'ai-boss.js': [[392, 473]],
  'ai-herd.js': [[588, 721]],
  'ai-leader.js': [[748, 885]],
};

test('ai-leader owns exactly lines 748-885 of legacy ai.js', () => {
  assert.deepEqual(SLICES['ai-leader.js'], [[748, 885]]);
  const src = read('ai.js').split('\n');
  assert.equal(lineCount(read('ai.js')), 885);
  assert.match(src[746], /Leagues: gym leaders, Elite Four and champions/);
  assert.equal(src[747], '    rootOf(sp) {');
  assert.equal(src[882], '    }');
  assert.equal(src[883], '  };');
  assert.equal(src[884], '}');
});

test('P0-w2 slices partition ai.js 1-885 with no gaps or overlaps', () => {
  const lines = lineCount(read('ai.js'));
  assert.equal(lines, 885);
  const owner = new Map();
  for (const [file, ranges] of Object.entries(SLICES)) {
    for (const [a, b] of ranges) {
      assert.ok(a >= 1 && b <= lines && a <= b, `${file} range ${a}-${b} in bounds`);
      for (let n = a; n <= b; n++) {
        assert.ok(!owner.has(n), `line ${n} overlap: ${owner.get(n)} and ${file}`);
        owner.set(n, file);
      }
    }
  }
  for (let n = 1; n <= lines; n++) assert.ok(owner.has(n), `gap at line ${n}`);
  assert.equal(owner.size, lines);
});

test('ai-leader imports only helpers its slice uses and no ai chunk', () => {
  const src = read('ai-leader.js');
  const specs = [...src.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(m => m[1]);
  assert.deepEqual(specs.sort(), ['../climates.js', './util.js']);
  for (const spec of specs) assert.ok(!/ai(\.js|-)/.test(spec), `forbidden import ${spec}`);
  assert.ok(!/\bWorldAi\b/.test(src), 'must not reference legacy WorldAi');
});

test('WorldAiLeader prototype method set and order match the slice', () => {
  const Cls = WorldAiLeader(class {});
  assert.equal(typeof Cls, 'function');
  const names = ownMethods(Cls.prototype);
  assert.deepEqual(names, LEADER_METHODS);
  assert.equal(new Set(names).size, names.length);
  for (const n of names) assert.equal(typeof Cls.prototype[n], 'function', n);
});

test('Base composition instantiates and matches legacy WorldAi methods without duplicates', () => {
  class Base {
    constructor() {
      this.base = true;
    }
  }
  const Composed = WorldAiLeader(Base);
  const inst = new Composed();
  assert.ok(inst instanceof Base);
  assert.equal(inst.base, true);

  const chain = [];
  for (let p = Object.getPrototypeOf(inst); p && p !== Object.prototype; p = Object.getPrototypeOf(p)) {
    for (const n of ownMethods(p)) chain.push(n);
  }
  assert.equal(new Set(chain).size, chain.length, 'duplicate method names along prototype chain');
  assert.deepEqual(chain, LEADER_METHODS, 'only the leader methods are mixed in');

  const Legacy = WorldAi(class {});
  const legacyNames = ownMethods(Legacy.prototype);
  assert.equal(new Set(legacyNames).size, legacyNames.length, 'legacy WorldAi duplicate methods');
  for (const n of LEADER_METHODS) assert.ok(legacyNames.includes(n), `legacy WorldAi missing ${n}`);
  const start = legacyNames.indexOf('rootOf');
  assert.deepEqual(legacyNames.slice(start, start + LEADER_METHODS.length), LEADER_METHODS);
});

test('leader method bodies and arity match legacy WorldAi', () => {
  const New = WorldAiLeader(class {});
  const Legacy = WorldAi(class {});
  const norm = fn => fn.toString().replace(/\r\n/g, '\n');
  for (const n of LEADER_METHODS) {
    assert.equal(New.prototype[n].length, Legacy.prototype[n].length, `${n} arity`);
    assert.equal(norm(New.prototype[n]), norm(Legacy.prototype[n]), `${n} body`);
  }
});
