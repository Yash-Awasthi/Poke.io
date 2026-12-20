import test from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_RULESET, RULESET_IDS, BASE_TABLE, RULESETS, buildRuleTable, resolveRuleset, ruleDigest, validateTeam, formatRuleProblem } from '../shared/rulesets.js';
import { ARENA, STALEMATE } from '../shared/rules-arena.js';
import { CRIT } from '../shared/rules-core.js';

test('standard profile resolves byte-equal to BASE_TABLE and today constants', () => {
  assert.equal(DEFAULT_RULESET, 'standard');
  const table = buildRuleTable();
  assert.equal(table.id, 'standard');
  assert.deepEqual(table.rules, ['standard']);
  assert.deepEqual(table.extends, []);
  assert.equal(JSON.stringify(table.values), JSON.stringify(BASE_TABLE));
  assert.equal(table.values.dashCharges, ARENA.dashCharges);
  assert.equal(table.values.dashRecharge, ARENA.dashRecharge);
  assert.equal(table.values.iframe, ARENA.iframe);
  assert.equal(table.values.swapCd, ARENA.swapCd);
  assert.equal(table.values.suddenDeath, ARENA.suddenDeath);
  assert.equal(table.values.softImmune, ARENA.soft.immune);
  assert.equal(table.values.softResist2, ARENA.soft.resist2);
  assert.equal(table.values.softSuper, ARENA.soft.super);
  assert.equal(table.values.softStab, ARENA.soft.stab);
  assert.equal(table.values.stalemateStart, STALEMATE.start);
  assert.equal(table.values.stalemateStep, STALEMATE.step);
  assert.equal(table.values.stalemateRamp, STALEMATE.ramp);
  assert.equal(table.values.healMul, STALEMATE.healMul);
  assert.equal(table.values.maxStacks, STALEMATE.maxStacks);
  assert.deepEqual([table.values.crit1, table.values.crit2, table.values.crit3, table.values.crit4], CRIT);
  assert.deepEqual(table.banned, { moves: [], items: [], species: [] });
  assert.deepEqual(table.restricted, { moves: [], items: [], species: [] });
  assert.match(table.digest, /^[0-9a-f]{16}$/);
  assert.ok(Object.isFrozen(table) && Object.isFrozen(table.values) && Object.isFrozen(table.banned.moves) && Object.isFrozen(table.rules));
});

test('frozen ruleset catalogue and profile lineage', () => {
  assert.deepEqual(RULESET_IDS, ['standard', 'arena', 'daily', 'clause-friendly', 'clause-strict']);
  assert.deepEqual(Object.keys(RULESETS), [...RULESET_IDS]);
  assert.ok(Object.isFrozen(RULESETS) && Object.isFrozen(RULESETS['clause-friendly'].ban.moves));
  const strict = buildRuleTable('clause-strict');
  assert.deepEqual(strict.extends, ['clause-friendly']);
  assert.deepEqual(strict.rules, ['standard', 'clause-friendly', 'clause-strict']);
  assert.equal(strict.values.levelCap, 50);
  assert.ok(strict.banned.species.includes('mewtwo'));
  assert.ok(strict.banned.moves.includes('double-team'));
  assert.ok(strict.banned.items.includes('bright-powder'));
  assert.ok(strict.restricted.species.includes('mew'));
  assert.ok(strict.restricted.items.includes('leftovers'));
  assert.notEqual(buildRuleTable('arena').digest, buildRuleTable('standard').digest);
  assert.notEqual(buildRuleTable('daily').digest, buildRuleTable('arena').digest);
});

test('digest is stable across key order and sensitive to content', () => {
  const a = buildRuleTable({ id: 'custom', values: { zeta: 2, alpha: 1 } });
  const b = buildRuleTable({ id: 'custom', values: { alpha: 1, zeta: 2 } });
  const c = buildRuleTable({ id: 'custom', values: { alpha: 1, zeta: 3 } });
  assert.equal(a.digest, b.digest);
  assert.equal(a.digest, ruleDigest(a));
  assert.notEqual(a.digest, c.digest);
  assert.match(a.digest, /^[0-9a-f]{16}$/);
});

test('inheritance merges values and applies ban then unban then restrict', () => {
  const registry = {
    base: { values: { alpha: 1, beta: 2 }, ban: ['move:tackle', 'species:mew'], restrict: ['item:leftovers'] },
    other: { values: { beta: 9, gamma: 3 } },
    child: {
      extends: ['base'],
      ruleset: 'other',
      values: { alpha: 5 },
      ban: { moves: ['protect'], items: ['focus-sash'] },
      unban: ['move:tackle', 'item:leftovers'],
      restrict: ['move:tackle', 'species:rayquaza'],
    },
  };
  const table = buildRuleTable('child', registry);
  assert.equal(table.values.alpha, 5);
  assert.equal(table.values.beta, 9);
  assert.equal(table.values.gamma, 3);
  assert.deepEqual(table.rules, ['base', 'other', 'child']);
  assert.deepEqual(table.extends, ['base', 'other']);
  assert.deepEqual(table.banned, { moves: ['protect'], items: ['focus-sash'], species: ['mew'] });
  assert.deepEqual(table.restricted, { moves: ['tackle'], items: [], species: ['rayquaza'] });
  assert.ok(Object.isFrozen(table) && Object.isFrozen(table.banned.species));
});

test('resolution errors are coded problems and cycles terminate', () => {
  const registry = {
    a: { extends: 'b' },
    b: { extends: 'a' },
    self: { extends: 'self' },
    ghostChild: { extends: 'ghost' },
    badValue: { values: { speed: Infinity } },
    badEntry: { ban: [42] },
    badSection: { restrict: { abilities: ['x'] } },
  };
  const cycle = resolveRuleset('a', registry);
  assert.equal(cycle.code, 'RULE_CYCLE');
  assert.equal(cycle.path, 'a>b>a');
  assert.equal(cycle.id, 'a');
  assert.ok(typeof cycle.rule === 'string' && typeof cycle.message === 'string');
  assert.equal(resolveRuleset('self', registry).code, 'RULE_CYCLE');
  const missing = resolveRuleset('nope', registry);
  assert.equal(missing.code, 'RULE_UNKNOWN');
  assert.equal(missing.id, 'nope');
  const missingBase = resolveRuleset('ghostChild', registry);
  assert.equal(missingBase.code, 'RULE_UNKNOWN');
  assert.equal(missingBase.id, 'ghost');
  assert.equal(missingBase.path, 'ghostChild>ghost');
  assert.equal(resolveRuleset('badValue', registry).code, 'RULE_BAD_VALUE');
  assert.equal(resolveRuleset('badEntry', registry).code, 'RULE_BAD_VALUE');
  assert.equal(resolveRuleset('badSection', registry).code, 'RULE_BAD_VALUE');
  assert.equal(resolveRuleset(null, registry).code, 'RULE_BAD_VALUE');
  const table = buildRuleTable('a', registry);
  assert.equal(table.code, 'RULE_CYCLE');
  assert.ok(Object.isFrozen(table));
});

test('validateTeam standard accepts a legal team and rejects empty or oversized teams', () => {
  const team = [
    { sp: 'pikachu', lvl: 50, item: 'leftovers', moves: ['thunderbolt'] },
    { sp: 'bulbasaur', lvl: 25, item: 'oran-berry', moves: ['vine-whip'] },
  ];
  const ok = validateTeam(team, buildRuleTable());
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.problems, []);
  for (const bad of [undefined, null, {}, [], 'team']) {
    const res = validateTeam(bad, buildRuleTable());
    assert.equal(res.ok, false);
    assert.equal(res.problems[0].code, 'TEAM_SIZE');
    assert.equal(res.problems[0].rule, 'standard.team');
  }
  const big = Array.from({ length: 7 }, (_, i) => ({ sp: `species-${i}`, lvl: 10 }));
  const res = validateTeam(big, buildRuleTable());
  assert.equal(res.ok, false);
  assert.ok(res.problems.some(p => p.code === 'TEAM_SIZE'));
});

test('validateTeam clause-friendly names governing rules and paths', () => {
  const table = buildRuleTable('clause-friendly');
  const team = [
    { sp: 'pikachu', lvl: 50, item: 'leftovers', moves: ['thunderbolt'] },
    { sp: 'pikachu', lvl: 51, item: 'leftovers', moves: ['double-team'] },
    { sp: 'mewtwo', lvl: 40 },
    { sp: 'mew', lvl: 40 },
    { sp: 'jirachi', lvl: 40 },
  ];
  const res = validateTeam(team, table);
  assert.equal(res.ok, false);
  const codes = res.problems.map(p => p.code).sort();
  assert.deepEqual(codes, ['ITEM_DUP', 'LEVEL_CAP', 'MOVE_BANNED', 'SPECIES_BANNED', 'SPECIES_DUP', 'SPECIES_RESTRICTED']);
  const byCode = Object.fromEntries(res.problems.map(p => [p.code, p]));
  assert.equal(byCode.SPECIES_DUP.rule, 'clause-friendly.species');
  assert.equal(byCode.SPECIES_DUP.path, 'team[1].sp');
  assert.equal(byCode.SPECIES_DUP.id, 'pikachu');
  assert.equal(byCode.ITEM_DUP.path, 'team[1].item');
  assert.equal(byCode.LEVEL_CAP.rule, 'clause-friendly.level');
  assert.equal(byCode.LEVEL_CAP.path, 'team[1].lvl');
  assert.equal(byCode.MOVE_BANNED.rule, 'clause-friendly.move');
  assert.equal(byCode.MOVE_BANNED.path, 'team[1].moves[0]');
  assert.equal(byCode.SPECIES_BANNED.id, 'mewtwo');
  assert.equal(byCode.SPECIES_RESTRICTED.id, 'jirachi');
  assert.equal(byCode.SPECIES_RESTRICTED.path, 'team[4].sp');
  assert.equal(formatRuleProblem(byCode.MOVE_BANNED), `MOVE_BANNED: clause-friendly.move: ${byCode.MOVE_BANNED.message}`);
});

test('clause-strict inherits bans and limits restricted items', () => {
  const table = buildRuleTable('clause-strict');
  const res = validateTeam(
    [
      { sp: 'pikachu', lvl: 50, item: 'bright-powder', moves: ['baton-pass'] },
      { sp: 'bulbasaur', lvl: 50, item: 'leftovers', moves: ['tackle'] },
      { sp: 'charmander', lvl: 50, item: 'leftovers' },
    ],
    table,
  );
  const codes = res.problems.map(p => p.code);
  assert.ok(codes.includes('ITEM_BANNED'));
  assert.ok(codes.includes('MOVE_BANNED'));
  assert.ok(codes.includes('ITEM_RESTRICTED'));
  assert.ok(codes.includes('ITEM_DUP'));
  assert.ok(res.problems.some(p => p.code === 'ITEM_RESTRICTED' && p.rule === 'clause-strict.item' && p.path === 'team[2].item'));
});

test('validateTeam accepts a player party/team and caps at 64 problems', () => {
  const table = buildRuleTable('clause-friendly');
  const legalParty = [{ sp: 'pikachu', lvl: 20 }];
  const party = validateTeam({ party: legalParty, team: [{ sp: 'mewtwo', lvl: 90 }] }, table);
  assert.equal(party.ok, true);
  const teamOnly = validateTeam({ team: [{ sp: 'mewtwo', lvl: 20 }] }, table);
  assert.equal(teamOnly.problems[0].code, 'SPECIES_BANNED');
  assert.equal(validateTeam({}, table).problems[0].code, 'TEAM_SIZE');

  const spam = Array.from({ length: 6 }, (_, i) => ({
    sp: `species-${i}`,
    lvl: 20,
    moves: Array.from({ length: 20 }, () => 'double-team'),
  }));
  const capped = validateTeam(spam, table);
  assert.equal(capped.problems.length, 64);
  assert.ok(capped.problems.every(p => p.code === 'MOVE_BANNED'));
});
