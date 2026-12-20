import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as dm from '../shared/features/daily-modifiers.js';

const SRC = {
  parent: readFileSync(new URL('../shared/features/daily-modifiers.js', import.meta.url), 'utf8'),
  plan: readFileSync(new URL('../shared/features/parts/daily-modifiers/plan.js', import.meta.url), 'utf8'),
  state: readFileSync(new URL('../shared/features/parts/daily-modifiers/state.js', import.meta.url), 'utf8'),
  hooks: readFileSync(new URL('../shared/features/parts/daily-modifiers/hooks.js', import.meta.url), 'utf8'),
};

const EXPECTED = ['DM', 'MODS', 'complete', 'ensureRow', 'goalIndex', 'goalText', 'init', 'input', 'onEvent', 'planFor', 'playerTick', 'ready', 'snapshot', 'today'];

function makeWorld(ids) {
  const fx = [];
  const players = new Map();
  const world = {
    players,
    fx: { push: e => fx.push(e) },
    fxList: fx,
    mode: 'normal',
    gain() {},
    gainBond() {},
    lvlChunk: () => 10,
  };
  for (const id of ids) {
    const p = { id, name: `P${id}`, x: id, y: 0 };
    players.set(id, p);
    world[`p${id}`] = p;
  }
  return world;
}

test('ranges partition old daily-modifiers into plan/state/hooks', () => {
  const markers = {
    plan: ['export const DM', 'export function today', 'export function planFor', 'export function ready'],
    state: ['export const S = new WeakMap', 'export function ensureRow', 'export function init', 'export function applyMods', 'export function gainChunk'],
    hooks: ['export function input', 'export function playerTick', 'export function onEvent', 'export function complete', 'export function snapshot'],
  };
  const all = Object.values(SRC).join('\n');
  for (const [part, list] of Object.entries(markers)) {
    for (const marker of list) {
      assert.ok(SRC[part].includes(marker), `${marker} in ${part}`);
      assert.equal(all.split(marker).length - 1, 1, `${marker} appears once`);
    }
  }
  assert.ok(!SRC.plan.includes('new WeakMap'), 'plan has no runtime state');
  assert.ok(!SRC.plan.includes('daily-modifiers.js') && !SRC.state.includes('daily-modifiers.js') && !SRC.hooks.includes('daily-modifiers.js'), 'no part imports parent');
  assert.ok(SRC.parent.split('\n').filter(l => /^(export )?(function|const S)/.test(l)).length === 0, 'parent is a thin shell');
});

test('parent exposes exactly 14 named exports and matching default hooks', () => {
  const named = Object.keys(dm)
    .filter(k => k !== 'default')
    .sort();
  assert.deepEqual(named, EXPECTED);
  assert.deepEqual(Object.keys(dm.default), ['id', 'on', 'init', 'playerTick', 'input', 'snapshot', 'onEvent']);
  assert.equal(dm.default.id, 'daily-modifiers');
  assert.equal(dm.default.on, true);
  assert.equal(dm.default.init, dm.init);
  assert.equal(dm.default.playerTick, dm.playerTick);
  assert.equal(dm.default.input, dm.input);
  assert.equal(dm.default.snapshot, dm.snapshot);
  assert.equal(dm.default.onEvent, dm.onEvent);
});

test('planFor is deterministic for a fixed day and today is a UTC day key', () => {
  assert.match(dm.today(), /^\d{4}-\d{2}-\d{2}$/);
  const a = dm.planFor('2026-01-02');
  const b = dm.planFor('2026-01-02');
  assert.deepEqual(a, b);
  assert.equal(a.day, '2026-01-02');
  assert.equal(a.mods.length, dm.DM.count);
  assert.equal(new Set(a.mods).size, dm.DM.count);
  assert.ok(a.mods.every(i => Number.isInteger(i) && i >= 0 && i < dm.MODS.length));
  assert.equal(a.need, dm.DM.goalNeed[a.goalK]);
});

test('input accepts only accept/inspect and snapshot returns sorted capped { r } rows', () => {
  const empty = makeWorld([1]);
  dm.init(empty);
  assert.equal(dm.snapshot(empty, empty.p1), undefined, 'no rows means undefined');
  dm.input(empty, empty.p1, { op: 'other' });
  dm.input(empty, empty.p1, null);
  assert.equal(empty.fxList.length, 0, 'ignored ops narrate nothing');
  assert.equal(dm.snapshot(empty, empty.p1), undefined, 'ignored ops create no row');
  assert.equal(dm.snapshot(null, null), undefined);

  const one = makeWorld([2]);
  dm.input(one, one.p2, { op: 'accept' });
  assert.equal(one.fxList.length, 1);
  const snap = dm.snapshot(one, one.p2);
  assert.deepEqual(Object.keys(snap), ['r']);
  const plan = dm.planFor(dm.today());
  const mask = plan.mods.reduce((m, i) => m | (1 << i), 0);
  assert.deepEqual(snap.r, [[2, dm.today(), 1, mask, dm.goalIndex(plan.goalK), plan.need, 0]]);

  const ids = Array.from({ length: 20 }, (_, i) => ((i * 7) % 20) + 1);
  const many = makeWorld(ids);
  for (const id of ids) dm.input(many, many[`p${id}`], { op: 'accept' });
  const capped = dm.snapshot(many, many.p1);
  assert.equal(capped.r.length, dm.DM.rowCap);
  assert.deepEqual(
    capped.r.map(r => r[0]),
    Array.from({ length: dm.DM.rowCap }, (_, i) => i + 1),
  );
});
