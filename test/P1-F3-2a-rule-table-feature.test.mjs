import test from 'node:test';
import assert from 'node:assert/strict';
import ruleTable, { init, input, snapshot, tableOf, activeRuleset, ruleValue, ruleLines } from '../shared/features/rule-table.js';
import { ARENA, STALEMATE, arenaFromTable, stalemateFromTable, arenaSoftMul } from '../shared/rules-arena.js';
import { CRIT, critFromTable, damageRulesFromTable } from '../shared/rules-core.js';
import { buildRuleTable, RULESET_IDS } from '../shared/rulesets.js';

function makeWorld(opts = {}) {
  const world = { opts: { ...opts }, fx: [], d: { sentinel: 1 }, randAbove: 0 };
  Object.defineProperty(world, 'rand', {
    value: () => {
      world.randAbove++;
      throw new Error('init must not draw world RNG');
    },
    enumerable: false,
  });
  return world;
}

test('default standard profile keeps snapshot absent and constants unchanged', () => {
  const world = makeWorld();
  assert.equal(init(world), tableOf(world));
  assert.ok(Object.isFrozen(tableOf(world)));
  assert.equal(world.ruleTable, tableOf(world));
  assert.ok(typeof world.ruleDigest === 'string' && world.ruleDigest.length > 0);
  assert.equal(activeRuleset(world, null), 'standard');
  assert.equal(snapshot(world, null), undefined);
  assert.equal(world.randAbove, 0);
  assert.deepEqual(world.d, { sentinel: 1 });
  assert.ok(!Object.keys(world).includes('ruleTable'));
  assert.ok(!Object.keys(world).includes('ruleDigest'));
  assert.equal(ruleValue(world, 'missing.path', 'fallback'), 'fallback');
  const lines = ruleLines(tableOf(world));
  assert.ok(Array.isArray(lines) && lines.length <= 6 && lines.every(s => typeof s === 'string'));
});

test('table helpers reproduce ARENA, STALEMATE, CRIT and spread defaults', () => {
  const standard = buildRuleTable('standard');
  assert.deepEqual(arenaFromTable(null), ARENA);
  assert.deepEqual(arenaFromTable(standard), ARENA);
  assert.deepEqual(stalemateFromTable(null), STALEMATE);
  assert.deepEqual(stalemateFromTable(standard), STALEMATE);
  assert.equal(critFromTable(null), CRIT);
  assert.equal(critFromTable(standard), CRIT);
  assert.equal(damageRulesFromTable(null).crit, CRIT);
  assert.equal(damageRulesFromTable(standard).crit, CRIT);
  assert.equal(damageRulesFromTable(null).spread, 0.75);
  assert.equal(arenaSoftMul(0, 1), ARENA.soft.immune);
  assert.equal(arenaSoftMul(0.5, 1), ARENA.soft.resist2);
  assert.equal(arenaSoftMul(1, 1.5), ARENA.soft.stab);

  const custom = {
    id: 'custom',
    values: {
      arena: { swapCd: 7, dashCharges: 5, dashRecharge: NaN, iframe: 0.2, soft: { super: 2 } },
      stalemate: { start: 20, step: Infinity },
      damage: { crit: [0.1, 0.2, 0.3, 1], spread: 0.5 },
    },
  };
  const arena = arenaFromTable(custom);
  assert.equal(arena.swapCd, 7);
  assert.equal(arena.dashCharges, 5);
  assert.equal(arena.dashRecharge, ARENA.dashRecharge);
  assert.equal(arena.iframe, 0.2);
  assert.equal(arena.soft.super, 2);
  assert.equal(arena.soft.immune, ARENA.soft.immune);
  const stale = stalemateFromTable(custom);
  assert.equal(stale.start, 20);
  assert.equal(stale.step, STALEMATE.step);
  assert.deepEqual(critFromTable(custom), [0.1, 0.2, 0.3, 1]);
  assert.deepEqual(damageRulesFromTable(custom), { crit: [0.1, 0.2, 0.3, 1], spread: 0.5 });
});

test('arena profile resolves once with stable digest and snapshot fragment', () => {
  const ids = Array.isArray(RULESET_IDS) ? RULESET_IDS : RULESET_IDS instanceof Set ? [...RULESET_IDS] : Object.keys(RULESET_IDS || {});
  assert.ok(ids.includes('arena'));
  const world = makeWorld({ ruleset: 'arena' });
  init(world);
  assert.equal(activeRuleset(world, null), 'arena');
  const first = snapshot(world, null);
  assert.ok(first);
  assert.equal(first.id, 'arena');
  assert.equal(first.digest, world.ruleDigest);
  assert.equal(typeof first.digest, 'string');
  assert.ok(Number.isFinite(first.values.swapCd));
  assert.ok(Number.isFinite(first.values.dashCharges));
  assert.ok(Number.isFinite(first.values.iframe));
  assert.ok(Array.isArray(first.values.crit));
  assert.ok(Array.isArray(first.ban) && first.ban.every(x => typeof x === 'string'));
  assert.ok(Array.isArray(first.restrict) && first.restrict.every(x => typeof x === 'string'));
  assert.ok(Array.isArray(first.lines) && first.lines.length <= 6);
  assert.deepEqual(JSON.parse(JSON.stringify(first)), first);
  assert.ok(JSON.stringify(first).length <= 2048);
  assert.deepEqual(snapshot(world, null), first);
  assert.equal(world.ruleDigest, snapshot(world, null).digest);
});

test('rules alias selects the world profile and clause-friendly exposes levelCap', () => {
  const alias = makeWorld({ rules: 'arena' });
  init(alias);
  assert.equal(activeRuleset(alias, null), 'arena');
  const clause = makeWorld({ ruleset: 'clause-friendly' });
  init(clause);
  assert.equal(activeRuleset(clause, null), 'clause-friendly');
  const snap = snapshot(clause, null);
  assert.ok(snap && snap.id === 'clause-friendly');
  assert.ok(Number.isFinite(snap.values.levelCap));
  assert.equal(ruleValue(clause, 'clause.levelCap', -1), snap.values.levelCap);
});

test('unknown world profile falls back to standard without throwing', () => {
  const world = makeWorld({ ruleset: 'not-a-real-profile' });
  assert.doesNotThrow(() => init(world));
  assert.equal(activeRuleset(world, null), 'standard');
  assert.equal(snapshot(world, null), undefined);
  assert.ok(typeof world.ruleDigest === 'string');
});

test('player profile input sets choice, fx row and clear returns to world default', () => {
  const world = makeWorld({ ruleset: 'arena' });
  init(world);
  const p = { id: 7 };
  assert.equal(activeRuleset(world, p), 'arena');
  input(world, p, { f: 'rule-table', op: 'profile', id: 'clause-friendly' });
  assert.equal(activeRuleset(world, p), 'clause-friendly');
  assert.equal(world.fx.length, 1);
  assert.equal(world.fx[0].k, 'txt');
  assert.equal(world.fx[0].id, 7);
  const chosen = snapshot(world, p);
  assert.equal(chosen.id, 'clause-friendly');
  assert.equal(world.fx[0].s, `Rules: clause-friendly ${chosen.digest}`);
  assert.ok(Number.isFinite(chosen.values.levelCap));
  input(world, p, { f: 'rule-table', op: 'clear' });
  assert.equal(activeRuleset(world, p), 'arena');
  assert.equal(snapshot(world, p).id, 'arena');
  assert.equal(world.fx.length, 1);
});

test('unknown, bot, dead and hostile profile requests do not change state', () => {
  const world = makeWorld();
  init(world);
  const human = { id: 1 };
  input(world, human, { f: 'rule-table', op: 'profile', id: 'nope' });
  assert.equal(world.fx[0].s, 'Rules: unknown profile');
  assert.equal(activeRuleset(world, human), 'standard');
  for (const p of [
    { id: 2, bot: true },
    { id: 3, dead: true },
    { id: 4, hostile: true },
  ]) {
    input(world, p, { f: 'rule-table', op: 'profile', id: 'arena' });
    assert.equal(activeRuleset(world, p), 'standard');
  }
  assert.equal(world.fx.length, 1);
  input(world, human, { f: 'rule-table', op: 'other', id: 'arena' });
  assert.equal(activeRuleset(world, human), 'standard');
  input(world, human, { f: 'other', op: 'profile', id: 'arena' });
  assert.equal(activeRuleset(world, human), 'standard');
});

test('rulesetShown exposes the standard snapshot fragment when requested', () => {
  const world = makeWorld({ rulesetShown: true });
  init(world);
  const snap = snapshot(world, null);
  assert.ok(snap);
  assert.equal(snap.id, 'standard');
  assert.equal(snap.digest, world.ruleDigest);
  assert.deepEqual(snap.values.crit, CRIT);
  assert.equal(snap.values.swapCd, ARENA.swapCd);
  assert.equal(snap.values.stalemateStart, STALEMATE.start);
  assert.ok(Array.isArray(snap.ban) && Array.isArray(snap.restrict) && Array.isArray(snap.lines));
  assert.equal(ruleTable.id, 'rule-table');
  assert.equal(ruleTable.on, true);
});
