import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as parent from '../shared/features/team-audit.js';
import * as cover from '../shared/features/parts/team-audit/cover.js';
import * as hooks from '../shared/features/parts/team-audit/hooks.js';

const ROOT = new URL('../shared/features/', import.meta.url);
const src = rel => readFileSync(new URL(rel, ROOT), 'utf8');

const COVER_NAMES = [
  'ID',
  'AUDIT_CD',
  'COV_ALLOW',
  'GRADES',
  'DEFAULT_GRADE',
  'SNAP_MAX',
  'SNAP_COV',
  'SNAP_WEAK',
  'SNAP_BYTES',
  'COV_MAX',
  'WEAK_MAX',
  'TEAM_MAX',
  'MOVES_MAX',
  'MSG',
  'TYPE_ORDER',
  'members',
  'typesOf',
  'coverage',
  'weaknesses',
  'gradeFor',
  'auditOf',
];
const HOOK_NAMES = ['isHuman', 'livingHuman', 'actor', 'input', 'init', 'tick', 'snapshotHumans', 'snapshot'];
const ALL_NAMES = [...COVER_NAMES, ...HOOK_NAMES];

function fixtureWorld() {
  const types = {
    fire: { grass: 2, water: 0.5, fire: 0.5 },
    water: { fire: 2, water: 0.5, grass: 0.5 },
  };
  const pokemon = { a: { t: ['grass'] }, b: { t: ['water'] }, c: { t: ['fire'] } };
  const moves = {
    m1: { t: 'fire', c: 'damage' },
    m2: { t: 'water', c: 'damage' },
    m3: { t: 'fire', c: 'status' },
    m4: { t: 'grass', c: 'damage' },
  };
  const p = {
    id: 1,
    name: 'A',
    sp: 'a',
    moves: ['m1', 'm2', 'm3', 'm4'],
    party: [
      { sp: 'b', moves: ['m2'] },
      { sp: 'c', moves: [] },
    ],
  };
  return { time: 0, fx: [], players: new Map([[1, p]]), d: { pokemon, moves, types } };
}

function bigWorld(ids, len) {
  const types = Array.from({ length: 12 }, (_, i) => `T${String(i).padStart(2, '0')}_${'z'.repeat(len - 4)}`);
  const moves = {};
  types.forEach((t, i) => {
    moves['m' + i] = { t, c: 'damage' };
  });
  const players = ids.map(id => [
    id,
    {
      id,
      name: 'P' + id,
      sp: 'a',
      moves: ['m0', 'm1', 'm2', 'm3'],
      party: [
        { sp: 'a', moves: ['m4', 'm5', 'm6', 'm7'] },
        { sp: 'a', moves: ['m8', 'm9', 'm10', 'm11'] },
      ],
    },
  ]);
  return {
    time: 0,
    fx: [],
    players: new Map(players),
    d: { pokemon: { a: { t: ['normal'] } }, moves, types: {} },
  };
}

test('split partition: old ranges 14-439 covered once, parts own their slices', () => {
  const ranges = [
    [14, 98],
    [100, 163],
    [165, 300],
    [304, 439],
  ];
  let at = 1;
  let covered = 0;
  const gaps = [];
  for (const [a, b] of ranges) {
    assert.ok(a >= at, `overlap at ${a}`);
    if (a > at) gaps.push([at, a - 1]);
    covered += b - a + 1;
    at = b + 1;
  }
  if (at <= 441) gaps.push([at, 441]);
  assert.equal(covered, 421);
  assert.deepEqual(gaps, [
    [1, 13],
    [99, 99],
    [164, 164],
    [301, 303],
    [440, 441],
  ]);

  const coverSrc = src('parts/team-audit/cover.js');
  const hooksSrc = src('parts/team-audit/hooks.js');
  const parentSrc = src('team-audit.js');
  assert.ok(!/WeakMap/.test(coverSrc));
  assert.ok(/const A = new WeakMap\(\)/.test(hooksSrc));
  assert.ok(/function fitSnapshot/.test(hooksSrc));
  assert.ok(!/fitSnapshot/.test(coverSrc));
  assert.ok(/from '\.\/cover\.js'/.test(hooksSrc));
  assert.ok(!/from '[^']*team-audit\.js'/.test(coverSrc));
  assert.ok(!/from '[^']*team-audit\.js'/.test(hooksSrc));
  assert.ok(!/\bfunction\b/.test(parentSrc));
  assert.ok(parentSrc.trim().split('\n').length <= 35);
  assert.match(parentSrc, /export default \{ id: ID, on: true, init, tick, input, snapshot \};/);
});

test('parent re-exports all 29 named exports once and keeps default hooks', () => {
  assert.equal(new Set(ALL_NAMES).size, 29);
  assert.deepEqual(Object.keys(cover).sort(), [...COVER_NAMES].sort());
  assert.deepEqual(Object.keys(hooks).sort(), [...HOOK_NAMES].sort());
  const names = Object.keys(parent)
    .filter(k => k !== 'default')
    .sort();
  assert.deepEqual(names, [...ALL_NAMES].sort());
  assert.equal(names.length, 29);
  assert.deepEqual(Object.keys(parent.default), ['id', 'on', 'init', 'tick', 'input', 'snapshot']);
  assert.equal(parent.ID, 'team-audit');
  assert.equal(parent.default.id, 'team-audit');
  assert.equal(parent.default.on, true);
  for (const k of ['init', 'tick', 'input', 'snapshot']) {
    assert.equal(parent.default[k], hooks[k]);
  }
  assert.equal(parent.gradeFor, cover.gradeFor);
});

test('coverage, weaknesses, gradeFor and auditOf parity on fixture teams', () => {
  const w = fixtureWorld();
  const p = w.players.get(1);
  const team = parent.members(p);
  assert.equal(team.length, 3);
  assert.deepEqual(parent.coverage(w, team), ['fire', 'water', 'grass']);
  assert.deepEqual(parent.weaknesses(w, team), ['fire', 'water']);
  assert.deepEqual(parent.auditOf(w, p), {
    grade: 'C',
    cov: ['fire', 'water', 'grass'],
    weak: ['fire', 'water'],
    size: 3,
  });
  assert.deepEqual(parent.auditOf(w, { id: 2 }), { grade: 'D', cov: [], weak: [], size: 0 });
  assert.equal(parent.gradeFor(10, 2), 'S');
  assert.equal(parent.gradeFor(6, 0), 'A');
  assert.equal(parent.gradeFor(4, 0), 'B');
  assert.equal(parent.gradeFor(2, 0), 'C');
  assert.equal(parent.gradeFor(1, 1), 'D');
  assert.equal(parent.gradeFor(NaN, undefined), 'D');

  const snap = parent.snapshot(w);
  assert.deepEqual(snap, {
    a: [{ id: 1, g: 'C', c: ['fire', 'water', 'grass'], w: ['fire', 'water'], n: 3 }],
  });
  assert.deepEqual(Object.keys(snap.a[0]), ['id', 'g', 'c', 'w', 'n']);
});

test('audit input action, cooldown/busy/empty messages and non-audit op', () => {
  const w = fixtureWorld();
  const p = w.players.get(1);
  parent.input(w, p, { op: 'other' });
  assert.equal(w.fx.length, 0);
  parent.input(w, p, { op: 'audit' });
  assert.equal(w.fx.length, 1);
  assert.deepEqual(w.fx[0], {
    k: 'txt',
    id: 1,
    s: parent.MSG.audit('C', 3, 'fire', 3, 'fire, water, grass'),
  });
  parent.input(w, p, { op: 'audit' });
  assert.equal(w.fx[1].s, parent.MSG.cool(1));
  w.time = 2;
  parent.input(w, p, { op: 'audit' });
  assert.equal(w.fx[2].s, parent.MSG.audit('C', 3, 'fire', 3, 'fire, water, grass'));
  w.over = true;
  parent.input(w, p, { op: 'audit' });
  assert.equal(w.fx[3].s, parent.MSG.busy());
  w.over = false;
  const empty = { id: 2, name: 'E' };
  w.players.set(2, empty);
  parent.input(w, empty, { op: 'audit' });
  assert.equal(w.fx[4].s, parent.MSG.none());
  parent.input(null, p, { op: 'audit' });
  parent.input(w, { id: 9, bot: true }, { op: 'audit' });
  assert.equal(w.fx.length, 5);
});

test('snapshot fitSnapshot byte shrink: slice c to eight, then pop rows', () => {
  const s2 = parent.snapshot(bigWorld([1, 2], 110));
  assert.deepEqual(
    s2.a.map(r => r.id),
    [1, 2],
  );
  for (const row of s2.a) {
    assert.equal(row.c.length, 8);
    assert.deepEqual(Object.keys(row), ['id', 'g', 'c', 'w', 'n']);
  }
  assert.ok(JSON.stringify(s2).length <= parent.SNAP_BYTES);

  const s6 = parent.snapshot(bigWorld([1, 2, 3, 4, 5, 6], 200));
  assert.equal(s6.a.length, 1);
  assert.equal(s6.a[0].id, 1);
  assert.equal(s6.a[0].c.length, 8);
  assert.ok(JSON.stringify(s6).length <= parent.SNAP_BYTES);
});
