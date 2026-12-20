import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as duelMod from '../shared/features/clause-duel.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PARENT = path.join(ROOT, 'shared/features/clause-duel.js');
const PART_DIR = path.join(ROOT, 'shared/features/parts/clause-duel');

const NAMED = [
  'LEVEL_CAP',
  'CODES',
  'CODE_WORD',
  'ROW_CAP',
  'CLAUSES',
  'MSG',
  'stateOf',
  'isHuman',
  'livingHuman',
  'actor',
  'isClauseOn',
  'setClauseOn',
  'team',
  'legality',
  'clauseWord',
  'clauseState',
  'reportLine',
  'init',
  'input',
  'tick',
  'snapshot',
];

function human(id, extra = {}) {
  return {
    id,
    name: `P${id}`,
    bot: false,
    wild: false,
    npc: false,
    dead: false,
    sp: 'pikachu',
    lvl: 10,
    item: `item-${id}`,
    party: [],
    ...extra,
  };
}

function worldWith(...players) {
  return { players: new Map(players.map(p => [p.id, p])), fx: [] };
}

test('parent keeps 21 named exports, id and hooks', () => {
  for (const name of NAMED) {
    assert.ok(Object.hasOwn(duelMod, name), `missing named export ${name}`);
  }
  assert.equal(Object.keys(duelMod).filter(k => k !== 'default').length, 21);
  const d = duelMod.default;
  assert.equal(d.id, 'clause-duel');
  assert.equal(d.on, true);
  for (const hook of ['init', 'input', 'tick', 'snapshot']) {
    assert.equal(d[hook], duelMod[hook]);
    assert.equal(typeof d[hook], 'function');
  }
  assert.equal(duelMod.LEVEL_CAP, 50);
  assert.equal(duelMod.ROW_CAP, 8);
});

test('clauses toggle and check through input', () => {
  const p = human(1);
  const world = worldWith(p);
  duelMod.input(world, p, { op: 'toggle' });
  assert.equal(duelMod.isClauseOn(world, p), true);
  assert.equal(world.fx.at(-1).s, duelMod.MSG.on());
  duelMod.input(world, p, { op: 'toggle' });
  assert.equal(duelMod.isClauseOn(world, p), false);
  assert.equal(world.fx.at(-1).s, duelMod.MSG.off());
  duelMod.input(world, p, { op: 'toggle' });
  duelMod.input(world, p, { op: 'check' });
  assert.equal(world.fx.at(-1).s, duelMod.MSG.ok(1));
  p.lvl = 60;
  duelMod.input(world, p, { op: 'check' });
  assert.equal(world.fx.at(-1).s, 'P1: level cap violation.');
  world.over = true;
  duelMod.input(world, p, { op: 'toggle' });
  assert.equal(world.fx.at(-1).s, duelMod.MSG.busy());
  duelMod.input(world, p, { op: 'nope' });
  assert.equal(world.fx.length, 6);
});

test('team legality rules: species, item, level', () => {
  assert.deepEqual(duelMod.legality(human(1)), { ok: true, code: 0 });
  assert.deepEqual(duelMod.legality(human(1, { party: [human(2, { sp: 'pikachu' })] })), { ok: false, code: 1 });
  assert.deepEqual(duelMod.legality(human(1, { item: 'berry', party: [human(2, { sp: 'bulbasaur', item: 'berry' })] })), { ok: false, code: 2 });
  assert.deepEqual(duelMod.legality(human(1, { lvl: 51 })), { ok: false, code: 3 });
  assert.equal(duelMod.clauseWord(2), 'item clause');
  assert.equal(duelMod.clauseWord(99), 'unknown clause');
  assert.equal(duelMod.team(human(1, { party: [human(2)] })).length, 2);
  const world = worldWith(human(1));
  const p = world.players.get(1);
  duelMod.setClauseOn(world, p, true);
  assert.deepEqual(duelMod.clauseState(world, p), { on: true, ok: true, code: 0 });
});

test('init wraps friendlyDuelWith once per world and enforces clauses', () => {
  let calls = 0;
  const orig = function (p, id) {
    calls++;
    return `duel:${p.id}:${id}`;
  };
  const p = human(1);
  const target = human(2);
  const world = worldWith(p, target);
  world.friendlyDuelWith = orig;
  duelMod.init(world);
  const wrapped = world.friendlyDuelWith;
  assert.notEqual(wrapped, orig);
  duelMod.init(world);
  assert.equal(world.friendlyDuelWith, wrapped);
  assert.equal(world.friendlyDuelWith.call(world, p, 2), 'duel:1:2');
  assert.equal(calls, 1);
  duelMod.setClauseOn(world, p, true);
  p.lvl = 60;
  const fxBefore = world.fx.length;
  assert.equal(world.friendlyDuelWith.call(world, p, 2), false);
  assert.equal(calls, 1);
  assert.equal(world.fx[fxBefore].s, 'P1: level cap violation.');
  p.lvl = 10;
  target.lvl = 60;
  assert.equal(world.friendlyDuelWith.call(world, p, 2), false);
  assert.equal(calls, 1);
  assert.equal(world.fx.at(-1).s, 'P2: level cap violation.');
  target.lvl = 10;
  assert.equal(world.friendlyDuelWith.call(world, p, 2), 'duel:1:2');
  assert.equal(calls, 2);
});

test('tick prunes state and snapshot keeps rows/order/cap', () => {
  const players = [];
  for (let i = 1; i <= 10; i++) players.push(human(i, { item: `i${i}` }));
  const world = worldWith(...players);
  world.players.set(11, human(11, { dead: true }));
  world.players.set(12, human(12, { bot: true }));
  duelMod.setClauseOn(world, world.players.get(1), true);
  const snap = duelMod.snapshot(world, null);
  assert.equal(snap.p.length, 8);
  assert.deepEqual(snap.p[0], [1, 1, 1, 0]);
  assert.deepEqual(snap.p[1], [2, 0, 1, 0]);
  assert.deepEqual(
    snap.p.map(r => r[0]),
    [1, 2, 3, 4, 5, 6, 7, 8],
  );
  assert.deepEqual(duelMod.snapshot(null, null), { p: [] });
  world.players.delete(1);
  duelMod.tick(world, 0);
  assert.equal(duelMod.isClauseOn(world, human(1)), false);
  assert.ok(duelMod.stateOf(world).on.get(1) === undefined);
});

function readLines(file) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

function stripImports(lines) {
  let i = 0;
  while (i < lines.length && lines[i].startsWith('import ')) {
    while (i < lines.length && !lines[i].includes("from './model.js';")) i++;
    i++;
    if (lines[i] === '') i++;
  }
  return lines.slice(i);
}

test('range partition 5-36,38-196 / 198-295 / 296-363 holds', () => {
  const model = stripImports(readLines(path.join(PART_DIR, 'model.js')));
  const guard = stripImports(readLines(path.join(PART_DIR, 'guard.js')));
  const snap = stripImports(readLines(path.join(PART_DIR, 'snapshot.js')));
  assert.equal(model.length, 32 + 159 - 1);
  assert.equal(guard.length, 98 - 1);
  assert.equal(snap.length, 68 - 1);
  // Prettier trims the trailing blank separator from each moved slice.
  assert.equal(model.length + guard.length + snap.length, 364 - 7 - 3);
  assert.equal(model[0], 'export const LEVEL_CAP = 50;');
  assert.equal(guard[0], 'function isBusy(world, me) {');
  assert.equal(snap[0], 'function pruneState(st, players) {');

  const owners = {
    model: [
      'LEVEL_CAP',
      'CODES',
      'CODE_WORD',
      'ROW_CAP',
      'CLAUSES',
      'MSG',
      'S',
      'WRAPPED',
      'isObjectLike',
      'createState',
      'stateOf',
      'stOf',
      'hasFx',
      'emitTxt',
      'isHuman',
      'livingHuman',
      'actor',
      'isClauseOn',
      'setClauseOn',
      'validSpecies',
      'normalizeLevel',
      'normalizeItem',
      'monView',
      'pushMon',
      'team',
      'checkSpecies',
      'checkItem',
      'checkLevel',
      'legality',
      'clauseWord',
      'clauseState',
      'reportLine',
    ],
    guard: ['isBusy', 'parseOp', 'eligibleCaller', 'toggleClause', 'reportClause', 'targetPlayer', 'firstViolation', 'targetViolation', 'guardCall', 'installGuard', 'init', 'input'],
    snapshot: ['pruneState', 'tick', 'compareId', 'finiteId', 'collectHumans', 'playersOf', 'rowOf', 'snapshot'],
  };
  const bodies = { model, guard, snapshot: snap };
  const decl = name => new RegExp(`^(?:export )?(?:const|function) ${name}\\b`);
  for (const [part, names] of Object.entries(owners)) {
    for (const name of names) {
      for (const [other, lines] of Object.entries(bodies)) {
        const hits = lines.filter(l => decl(name).test(l)).length;
        assert.equal(hits, other === part ? 1 : 0, `${name} in ${other}, expected only ${part}`);
      }
    }
  }

  const modelSrc = fs.readFileSync(path.join(PART_DIR, 'model.js'), 'utf8');
  const guardSrc = fs.readFileSync(path.join(PART_DIR, 'guard.js'), 'utf8');
  const snapSrc = fs.readFileSync(path.join(PART_DIR, 'snapshot.js'), 'utf8');
  const parentSrc = fs.readFileSync(PARENT, 'utf8');
  assert.ok(!/^import /m.test(modelSrc), 'model must not import');
  assert.ok(!guardSrc.includes('clause-duel.js') && !snapSrc.includes('clause-duel.js'));
  assert.ok(guardSrc.includes("from './model.js'") && snapSrc.includes("from './model.js'"));
  assert.ok(/const S = new WeakMap\(\);\nexport const WRAPPED = new WeakSet\(\);\nexport function isObjectLike/.test(modelSrc));
  assert.ok(/import \{[\s\S]*\bWRAPPED\b[\s\S]*\} from '\.\/model\.js';/.test(guardSrc));
  assert.ok(guardSrc.includes('WRAPPED.add(world)'));
  assert.ok(!parentSrc.includes('WRAPPED') && !snapSrc.includes('WRAPPED'));
  const reexports = parentSrc.match(/export \{([^}]*)\} from '\.\/parts\/clause-duel\/model\.js'/);
  assert.ok(reexports);
  const modelNames = reexports[1]
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  assert.deepEqual(modelNames, NAMED.slice(0, 17));
  assert.ok(parentSrc.includes('export { init, input, tick, snapshot };'));
  assert.ok(/export default \{ id: 'clause-duel', on: true, init, tick, input, snapshot \};/.test(parentSrc));
});
