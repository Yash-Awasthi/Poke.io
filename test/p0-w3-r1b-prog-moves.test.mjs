import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { WorldProgression } from '../shared/world/progression.js';
import { WorldProgMoves } from '../shared/world/prog-moves.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const legacyLines = readFileSync(path.join(root, 'shared/world/progression.js'), 'utf8').split(/\r?\n/);
const newSrc = readFileSync(path.join(root, 'shared/world/prog-moves.js'), 'utf8');
const newLines = newSrc.split(/\r?\n/);

const MOVES = ['moveScore', 'setScore', 'bestSet', 'typePool', 'startMoves', 'recalc', 'upgrade', 'learnMove'];

function hasSubsequence(hay, needle) {
  if (!needle.length) return true;
  for (let i = 0; i + needle.length <= hay.length; i++) {
    let ok = true;
    for (let j = 0; j < needle.length; j++)
      if (hay[i + j] !== needle[j]) {
        ok = false;
        break;
      }
    if (ok) return true;
  }
  return false;
}

function syntheticWorld() {
  const moves = {
    ember: { t: 'fire', c: 'special', p: 40, pp: 25, mh: [1, 1], dr: 0, ail: 'none', fl: 0 },
    'flame-wheel': { t: 'fire', c: 'physical', p: 60, pp: 25, mh: [1, 1], dr: 0, ail: 'none', fl: 0 },
    'fire-blast': { t: 'fire', c: 'special', p: 90, pp: 5, mh: [1, 1], dr: 0, ail: 'none', fl: 10 },
    tackle: { t: 'normal', c: 'physical', p: 40, pp: 35, mh: [1, 1], dr: 0, ail: 'none', fl: 0 },
    slash: { t: 'normal', c: 'physical', p: 70, pp: 20, mh: [1, 1], dr: 0, ail: 'none', fl: 0 },
    'double-hit': { t: 'normal', c: 'physical', p: 25, pp: 10, mh: [2, 2], dr: 0, ail: 'none', fl: 0 },
    burn: { t: 'fire', c: 'status', pp: 15, hl: 0, k: '', ail: 'none', sc: [] },
    shield: { t: 'normal', c: 'status', pp: 10, hl: 0, k: 'shield', ail: 'none', sc: [] },
    sunny: { t: 'fire', c: 'status', pp: 5, hl: 0, k: 'weather', ail: 'none', sc: [] },
    'self-move': {
      t: 'normal',
      c: 'status',
      pp: 20,
      hl: 0,
      k: 'self',
      ail: 'none',
      sc: [
        ['atk', 1],
        ['spa', 2],
      ],
    },
    snooze: { t: 'normal', c: 'status', pp: 15, hl: 0, k: '', ail: 'sleep', sc: [] },
    'zone-move': { t: 'normal', c: 'status', pp: 10, hl: 0, k: 'zone', ail: 'none', sc: [] },
  };
  const pokemon = {
    flare: {
      t: ['fire'],
      m: [
        [1, 'ember'],
        [8, 'flame-wheel'],
        [20, 'fire-blast'],
        [1, 'tackle'],
        [12, 'slash'],
        [5, 'double-hit'],
        [3, 'burn'],
        [4, 'shield'],
        [6, 'sunny'],
        [7, 'self-move'],
        [9, 'snooze'],
        [10, 'zone-move'],
      ],
      s: [45, 49, 49, 65, 65, 45],
      ab: ['blaze'],
      w: 85,
      h: 6,
    },
    plain: {
      t: ['normal'],
      m: [
        [1, 'tackle'],
        [5, 'slash'],
      ],
      s: [50, 50, 50, 50, 50, 50],
      ab: ['run-away'],
      w: 40,
      h: 3,
    },
    offTypeOnly: {
      t: ['water'],
      m: [
        [1, 'tackle'],
        [7, 'slash'],
        [9, 'double-hit'],
        [2, 'burn'],
      ],
      s: [44, 48, 65, 50, 64, 43],
      ab: ['torrent'],
      w: 90,
      h: 10,
    },
    empty: { t: ['water'], m: [], s: [40, 40, 40, 40, 40, 40], ab: ['torrent'], w: 50, h: 5 },
  };
  return { d: { moves, pokemon } };
}

function mk(Factory) {
  const C = Factory(class {});
  const w = new C();
  Object.assign(w, syntheticWorld());
  return w;
}

test('source line partition: moves owns legacy tables 10-43 and methods 246-384, no gaps or overlaps', () => {
  assert.equal(legacyLines.length >= 747, true);
  assert.match(legacyLines[9], /^const LEARNSET_SRC = 0,$/);
  assert.match(legacyLines[42], /^\/\*\* @param \{new/);
  assert.match(legacyLines[43], /^export function WorldProgression\(Base\) \{$/);
  assert.match(legacyLines[245], /^\s+moveScore\(pk, mv\) \{$/);
  assert.match(legacyLines[384], /^\s+reward\(p, kind\) \{$/);

  const slices = [
    [1, 245],
    [246, 384],
    [385, 534],
    [535, 747],
  ];
  const seen = new Set();
  for (const [a, b] of slices)
    for (let n = a; n <= b; n++) {
      assert.equal(seen.has(n), false, `overlap at line ${n}`);
      seen.add(n);
    }
  for (let n = 1; n <= 747; n++) assert.equal(seen.has(n), true, `gap at line ${n}`);

  for (const name of MOVES) {
    const re = new RegExp(`^\\s+${name}\\(`);
    const hits = legacyLines.map((l, i) => (re.test(l) ? i + 1 : 0)).filter(Boolean);
    assert.equal(hits.length, 1, `${name} defined once in legacy`);
    assert.equal(hits[0] >= 246 && hits[0] <= 384, true, `${name} inside 246-384`);
    assert.equal(re.test(legacyLines[244]), false);
    assert.equal(re.test(legacyLines[385]), false);
  }

  assert.equal(hasSubsequence(newLines, legacyLines.slice(9, 43)), true, 'tables 10-43 copied verbatim');
  assert.equal(hasSubsequence(newLines, legacyLines.slice(245, 384)), true, 'methods 246-384 copied verbatim');
  assert.equal(/from ['"]\.\/progression\.js['"]/.test(newSrc), false, 'no legacy import');
  assert.equal(/from ['"]\.\/prog-/.test(newSrc), false, 'no sibling chunk import');
  assert.equal(/ownTypePool\s*[,}]/.test(newSrc.replace(/function ownTypePool\(/g, '').replace(/ownTypePool\(/g, '')), false);
  assert.equal(/\bexport\s+(const|let|var|function)\s+(LEARNSET_SRC|TUTOR_SRC|ownTypePool)\b/.test(newSrc), false);
});

test('WorldProgMoves prototype method set equals the 8 owned methods', () => {
  const C = WorldProgMoves(class {});
  const names = Object.getOwnPropertyNames(C.prototype)
    .filter(n => n !== 'constructor')
    .sort();
  assert.deepEqual(names, [...MOVES].sort());
});

test('parity with legacy WorldProgression: startMoves/typePool/moveScore/setScore/bestSet', () => {
  const legacy = mk(WorldProgression);
  const mine = mk(WorldProgMoves);
  const forms = ['flare', 'plain', 'offTypeOnly', 'empty', 'missing'];
  const levels = [1, 5, 8, 12, 20, 50, 100];
  for (const form of forms) {
    for (const lvl of levels) {
      assert.deepEqual(mine.startMoves(form, lvl), legacy.startMoves(form, lvl), `startMoves ${form}@${lvl}`);
      const pk = legacy.d.pokemon[form];
      if (pk) assert.deepEqual(mine.typePool(pk, lvl), legacy.typePool(pk, lvl), `typePool ${form}@${lvl}`);
    }
  }
  const pk = legacy.d.pokemon.flare;
  const pool = [...new Set([...legacy.typePool(pk, 100), 'tackle', 'slash', 'double-hit', 'burn', 'shield', 'sunny', 'self-move', 'snooze', 'zone-move', 'nope'])];
  for (const mv of pool) {
    const a = mine.moveScore(pk, mv),
      b = legacy.moveScore(pk, mv);
    assert.equal(a, b, `moveScore ${mv}`);
    assert.equal(Object.is(a, b), true);
  }
  const sets = [[], ['ember'], ['ember', 'burn'], ['burn', 'shield'], ['tackle', 'slash', 'double-hit'], ['ember', 'ember'], pool.slice(0, 8)];
  for (const s of sets) assert.equal(mine.setScore(pk, s), legacy.setScore(pk, s), `setScore ${s.join('+')}`);
  assert.deepEqual(mine.bestSet(pk, pool), legacy.bestSet(pk, pool));
  assert.deepEqual(mine.bestSet(pk, pool.slice().reverse()), legacy.bestSet(pk, pool.slice().reverse()));
  assert.deepEqual(mine.bestSet(pk, []), legacy.bestSet(pk, []));
});

test('parity with legacy WorldProgression: learnMove in slot and upgrade recalc', () => {
  const legacy = mk(WorldProgression);
  const mine = mk(WorldProgMoves);
  const player = () => ({ moves: ['ember', 'tackle', null, null], cd: [3, 5, 0, 0], pending: 'slash' });
  const a = player(),
    b = player();
  legacy.learnMove(a, 2);
  mine.learnMove(b, 2);
  assert.deepEqual(b, a);
  const c = player(),
    d = player();
  legacy.learnMove(c, 9);
  mine.learnMove(d, 9);
  assert.deepEqual(d, c);
  assert.equal(d.pending, null);
  assert.equal(b.cd[2], 0);
});
