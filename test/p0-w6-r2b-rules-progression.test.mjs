import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import * as progression from '../shared/rules-progression.js';
import * as core from '../shared/rules-core.js';
import * as bots from '../shared/rules-bots.js';
import * as arena from '../shared/rules-arena.js';
import * as parent from '../shared/rules.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROGRESSION_NAMES = [
  'DUEL',
  'DUEL_RULE',
  'ASSIST',
  'ASSIST_RULE',
  'MELEE',
  'MELEE_RULE',
  'CATCH',
  'CATCH_RULE',
  'HOT',
  'OWN_AOE',
  'SUSTAIN_RULE',
  'SIGNATURE',
  'SIGNATURE_RULE',
  'TEAMS',
  'TEAM_NAMES',
  'onTeam',
  'sameTeam',
  'pickTeam',
  'teamScores',
  'WATER',
  'WATER_RULE',
  'BOSS',
  'BOSS_RULE',
];
const CORE_NAMES = [
  'TYPE_TUTOR',
  'TYPE_COLORS',
  'calcStat',
  'NATURES',
  'natureMul',
  'UPGRADE_MAX',
  'UPGRADE_STEP',
  'calcDamage',
  'typeMul',
  'stageMul',
  'cooldown',
  'CRIT',
  'critFromTable',
  'damageRulesFromTable',
  'WEATHER',
  'FIELD_WEATHER',
  'FIELD_WEATHER_RULE',
  'moveKind',
  'meleeStyle',
  'KIND',
  'prep',
];
const BOTS_NAMES = ['BOT_TIERS', 'BOT_TIER_NAMES', 'BOT_FEEL'];
const ARENA_NAMES = ['STALEMATE', 'STALEMATE_RULE', 'ARENA', 'arenaSoftMul', 'ARENA_RULE', 'arenaFromTable', 'stalemateFromTable'];
const ALL_NAMES = [...CORE_NAMES, ...PROGRESSION_NAMES, ...BOTS_NAMES, ...ARENA_NAMES];
const RULE_TEXTS = {
  DUEL_RULE: 'Catch: hold C + attack a wild Pokémon to start a 1v1 duel; win = catch.',
  ASSIST_RULE: 'Partner assist: benched partners occasionally add an own-type attack when they can supplement the active Pokemon; suppressed during catch duels.',
  MELEE_RULE: 'Melee moves lunge up to 96 px forward before striking.',
  CATCH_RULE: 'Winning a catch duel grants 35% of the wild total EXP as bonus EXP; KO still pays orbs and streak credit.',
  SUSTAIN_RULE: 'AOE attacks also touch your own bench partners; healing moves heal over 4 s.',
  SIGNATURE_RULE: 'Signature moves: each species line has one own-type signature attack that is stronger and crits more often.',
  WATER_RULE: 'A drenched target takes 40% less damage from later water moves until it dries.',
  BOSS_RULE: 'Legendary bosses wind up telegraphed ground slams you can roll through, rest between patterns, and change patterns at 60% and 30% HP.',
};
const EXPORT_DECL_RE = /^export\s+(?:const|function|let|var|class)\s+([A-Za-z_$][\w$]*)/;

function readLines(rel) {
  const text = readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  return (text.endsWith('\n') ? text.slice(0, -1) : text).split('\n');
}

function declaredNames(lines) {
  return lines.map(l => EXPORT_DECL_RE.exec(l)?.[1]).filter(Boolean);
}

test('rules-progression exports exactly the 23 progression names and no default', () => {
  assert.deepEqual(Object.keys(progression).sort(), [...PROGRESSION_NAMES].sort());
  assert.equal('default' in progression, false);
  for (const n of ['onTeam', 'sameTeam', 'pickTeam', 'teamScores']) assert.equal(typeof progression[n], 'function', n);
});

test('rules-progression is standalone and declares names in the original order', () => {
  const lines = readLines('shared/rules-progression.js');
  const src = lines.join('\n');
  assert.doesNotMatch(src, /^\s*import\b/m);
  assert.doesNotMatch(src, /\bfrom\s+['"]/);
  assert.doesNotMatch(src, /\brequire\s*\(/);
  assert.doesNotMatch(src, /rules(?:-[\w-]+)?\.js/);
  assert.doesNotMatch(src, /^\s*export\s+default\b/m);
  const names = declaredNames(lines);
  assert.deepEqual(names, PROGRESSION_NAMES);
  assert.equal(new Set(names).size, names.length);
});

test('rules-progression file keeps both source slices with a single blank separator', () => {
  const lines = readLines('shared/rules-progression.js');
  assert.equal(lines.length, 82);
  assert.equal(lines[60], '');
  assert.match(lines[0], /^\/\/ Catch duel \(user_requirement\.md item 10 \/ BR-CATCH\)/);
  assert.equal(lines[81], `export const BOSS_RULE = '${RULE_TEXTS.BOSS_RULE}';`);
  assert.equal(lines[59], '}');
  assert.match(lines[61], /^\/\/ Waterlogged \(user_requirement\.md item 6 \/ BR-FUN-FS\)/);
});

test('part files keep the original rules.js contract and partition its 50 legacy names', () => {
  // F3 reformatted rules-arena.js and appended helpers to rules-core/rules-arena; progression and bots stay line-stable.
  assert.ok(readLines('shared/rules-core.js').length >= 147, 'core keeps its legacy slice and F3 helpers');
  assert.equal(readLines('shared/rules-progression.js').length, 82);
  assert.equal(readLines('shared/rules-bots.js').length, 16);
  assert.ok(readLines('shared/rules-arena.js').length >= 12, 'arena keeps its legacy slice and F3 helpers');
  assert.deepEqual(declaredNames(readLines('shared/rules-bots.js')), BOTS_NAMES);
  assert.deepEqual(declaredNames(readLines('shared/rules-arena.js')), ARENA_NAMES);
  assert.deepEqual(declaredNames(readLines('shared/rules-progression.js')), PROGRESSION_NAMES);
  // Legacy 258-line rules.js spans are still owned by exactly one part (F3 additions are extra exports only).
  const ranges = {
    core: [[1, 147]],
    progression: [
      [149, 208],
      [225, 245],
    ],
    bots: [[210, 223]],
    arena: [[247, 258]],
  };
  const owned = new Map();
  for (const [part, spans] of Object.entries(ranges)) {
    for (const [a, b] of spans) {
      assert.ok(a <= b);
      for (let n = a; n <= b; n++) {
        assert.equal(owned.has(n), false, `line ${n} claimed by ${owned.get(n)} and ${part}`);
        owned.set(n, part);
      }
    }
  }
  const separators = [148, 209, 224, 246];
  assert.equal(owned.size + separators.length, 258);
  for (const n of separators) assert.equal(owned.has(n), false, `separator ${n} inside a part`);
});

test('shared/rules.js is a thin re-export shell over the four parts only', () => {
  const lines = readLines('shared/rules.js');
  assert.ok(lines.length >= 5 && lines.length <= 14, `shell is ${lines.length} lines`);
  const body = lines.filter(l => l.trim() !== '' && !/^\s*\/\//.test(l));
  assert.equal(body.length, 4);
  const paths = [];
  for (const line of body) {
    const m = /^export\s+(?:\*|\{[^}]*\})\s+from\s+['"](\.\/rules-(?:core|progression|bots|arena)\.js)['"];?$/.exec(line);
    assert.ok(m, `unexpected shell line: ${line}`);
    paths.push(m[1]);
  }
  assert.deepEqual(paths, ['./rules-core.js', './rules-progression.js', './rules-bots.js', './rules-arena.js']);
  const src = lines.join('\n');
  assert.doesNotMatch(src, /^\s*import\b/m);
  assert.doesNotMatch(src, /^\s*export\s+(?:const|let|var|function|class|default)\b/m);
  assert.doesNotMatch(src, /\brequire\s*\(/);
});

test('parent re-exports all 54 names (50 legacy plus 4 F3 helpers) exactly once with part identity', () => {
  const parts = { core, progression, bots, arena };
  const seen = new Map();
  for (const [part, mod] of Object.entries(parts)) {
    for (const name of Object.keys(mod)) {
      assert.equal(seen.has(name), false, `${name} exported by ${seen.get(name)} and ${part}`);
      seen.set(name, mod);
    }
  }
  assert.equal(seen.size, 54);
  assert.deepEqual([...seen.keys()].sort(), [...ALL_NAMES].sort());
  assert.deepEqual(Object.keys(parent).sort(), [...ALL_NAMES].sort());
  assert.equal('default' in parent, false);
  for (const name of ALL_NAMES) assert.strictEqual(parent[name], seen.get(name)[name], name);
  for (const name of ['TYPE_TUTOR', 'FIELD_WEATHER', 'FIELD_WEATHER_RULE']) {
    assert.ok(name in parent && name in core, name);
    assert.strictEqual(parent[name], core[name], name);
  }
  assert.equal(Object.keys(core).length, 21);
  assert.equal(Object.keys(progression).length, 23);
  assert.equal(Object.keys(bots).length, 3);
  assert.equal(Object.keys(arena).length, 7);
});

test('TEAMS, TEAM_NAMES, DUEL and BOSS shapes and key order are preserved through the parent', () => {
  assert.deepEqual(progression.TEAMS, ['red', 'blue']);
  assert.deepEqual(Object.keys(progression.TEAM_NAMES), ['red', 'blue']);
  assert.deepEqual(progression.TEAM_NAMES, { red: 'Red', blue: 'Blue' });
  assert.deepEqual(Object.keys(progression.DUEL), ['range', 'leash', 'time', 'aimCone']);
  assert.deepEqual({ ...progression.DUEL }, { range: 260, leash: 360, time: 60, aimCone: 0.9 });
  assert.deepEqual(Object.keys(progression.ASSIST), ['tick', 'chance', 'cooldown', 'range', 'power', 'cap', 'supplement']);
  assert.deepEqual(Object.keys(progression.MELEE), ['lunge', 'step']);
  assert.deepEqual(Object.keys(progression.CATCH), ['expShare']);
  assert.deepEqual(Object.keys(progression.HOT), ['time', 'tick', 'cap', 'maxStacks']);
  assert.deepEqual(Object.keys(progression.OWN_AOE), ['benchScale']);
  assert.deepEqual(Object.keys(progression.SIGNATURE), ['power', 'crit']);
  assert.deepEqual(Object.keys(progression.WATER), ['wet', 'logged']);
  assert.deepEqual(Object.keys(progression.BOSS), ['phase2', 'phase3', 'windup', 'recover', 'cap', 'radius', 'lead', 'spread', 'phaseGuard', 'phasePause']);
  assert.deepEqual(progression.BOSS.windup, [1.1, 0.95, 0.8]);
  assert.deepEqual(progression.BOSS.recover, [1.5, 1.25, 1.0]);
  assert.deepEqual(progression.BOSS.cap, [0.22, 0.2, 0.18]);
  assert.deepEqual(progression.BOSS.radius, [110, 100, 90]);
  for (const n of ['DUEL', 'ASSIST', 'MELEE', 'CATCH', 'HOT', 'OWN_AOE', 'SIGNATURE', 'WATER', 'BOSS']) {
    assert.ok(Object.isFrozen(progression[n]), `${n} frozen`);
    assert.strictEqual(parent[n], progression[n]);
    assert.equal(JSON.stringify(parent[n]), JSON.stringify(progression[n]));
  }
  for (const arr of ['windup', 'recover', 'cap', 'radius']) assert.ok(Object.isFrozen(progression.BOSS[arr]), arr);
});

test('rule strings are byte-identical through the parent', () => {
  assert.deepEqual(Object.keys(RULE_TEXTS).sort(), ['ASSIST_RULE', 'BOSS_RULE', 'CATCH_RULE', 'DUEL_RULE', 'MELEE_RULE', 'SIGNATURE_RULE', 'SUSTAIN_RULE', 'WATER_RULE']);
  for (const [name, text] of Object.entries(RULE_TEXTS)) {
    assert.equal(progression[name], text, name);
    assert.equal(parent[name], text, `parent ${name}`);
    assert.strictEqual(parent[name], progression[name], name);
  }
});

test('pickTeam tie goes to the first side and ignores wilds, npcs and teamless players', () => {
  assert.equal(progression.pickTeam([]), 'red');
  assert.equal(progression.pickTeam(null), 'red');
  assert.equal(progression.pickTeam(undefined), 'red');
  assert.equal(progression.pickTeam([{ team: 'blue' }]), 'red');
  assert.equal(progression.pickTeam([{ team: 'red' }]), 'blue');
  assert.equal(progression.pickTeam([{ team: 'red' }, { team: 'blue' }]), 'red');
  assert.equal(progression.pickTeam([{ team: 'red' }, { team: 'blue' }, { team: 'red' }]), 'blue');
  assert.equal(progression.pickTeam([{ team: 'red' }, { team: 'red', dead: true }, { team: 'blue' }]), 'blue');
  assert.equal(progression.pickTeam([{ team: 'red', wild: true }, { team: 'red', npc: true }, { team: 'blue' }]), 'red');
  assert.strictEqual(parent.pickTeam, progression.pickTeam);
});

test('team membership helpers and teamScores fields order match the parent', () => {
  assert.equal(parent.onTeam({ team: 'red' }, 'red'), true);
  assert.equal(parent.onTeam({ team: 'red', wild: true }, 'red'), false);
  assert.equal(parent.onTeam({ team: 'red', npc: true }, 'red'), false);
  assert.equal(parent.onTeam({ team: 'blue' }, 'red'), false);
  assert.equal(parent.onTeam(null, 'red'), false);
  assert.equal(parent.sameTeam({ team: 'red' }, { team: 'red' }), true);
  assert.equal(parent.sameTeam({ team: 'red' }, { team: 'blue' }), false);
  assert.equal(parent.sameTeam({}, {}), false);
  assert.equal(parent.sameTeam({ team: 'red' }, null), false);

  const players = [
    { team: 'red', lvl: 12, kills: 2 },
    { team: 'red', lvl: 8, kills: 1, dead: true },
    { team: 'blue', lvl: 20, kills: 0, dead: true },
    { team: 'blue', lvl: 5, kills: 3 },
    { team: 'red', lvl: 99, kills: 9, wild: true },
    { team: 'blue', lvl: 99, kills: 9, npc: true },
    { lvl: 50, kills: 5 },
    { team: 'green', lvl: 10, kills: 1 },
  ];
  const scores = progression.teamScores(players);
  assert.deepEqual(Object.keys(scores), ['red', 'blue']);
  assert.deepEqual(Object.keys(scores.red), ['l', 'kos', 'alive', 'members']);
  assert.deepEqual(scores, {
    red: { l: 20, kos: 3, alive: 1, members: 2 },
    blue: { l: 25, kos: 3, alive: 1, members: 2 },
  });
  assert.deepEqual(parent.teamScores(players), scores);
  const empty = progression.teamScores(undefined);
  assert.deepEqual(empty, {
    red: { l: 0, kos: 0, alive: 0, members: 0 },
    blue: { l: 0, kos: 0, alive: 0, members: 0 },
  });
});

test('trigger: catch duel, assist, sustain, team and boss rules come through shared/rules.js unchanged', () => {
  assert.equal(parent.DUEL.range, 260);
  assert.equal(parent.DUEL.leash, 360);
  assert.equal(parent.DUEL.time, 60);
  assert.equal(parent.DUEL.aimCone, 0.9);
  assert.equal(parent.ASSIST.tick, 0.5);
  assert.equal(parent.ASSIST.chance, 0.25);
  assert.equal(parent.ASSIST.cooldown, 3.0);
  assert.equal(parent.ASSIST.power, 0.5);
  assert.equal(parent.ASSIST.supplement, 1.25);
  assert.equal(parent.MELEE.lunge, 96);
  assert.equal(parent.MELEE.step, 16);
  assert.equal(parent.CATCH.expShare, 0.35);
  assert.equal(parent.HOT.time, 4.0);
  assert.equal(parent.HOT.tick, 0.5);
  assert.equal(parent.HOT.cap, 0.1);
  assert.equal(parent.HOT.maxStacks, 3);
  assert.equal(parent.OWN_AOE.benchScale, 0.15);
  assert.equal(parent.SIGNATURE.power, 1.25);
  assert.equal(parent.SIGNATURE.crit, 1);
  assert.equal(parent.WATER.wet, 4);
  assert.equal(parent.WATER.logged, 0.6);
  assert.equal(parent.BOSS.phase2, 0.6);
  assert.equal(parent.BOSS.phase3, 0.3);
  assert.equal(parent.BOSS.lead, 0.35);
  assert.equal(parent.BOSS.spread, 150);
  assert.equal(parent.BOSS.phaseGuard, 0.8);
  assert.equal(parent.BOSS.phasePause, 0.5);
  assert.deepEqual(parent.TEAMS, ['red', 'blue']);
  assert.equal(parent.TEAM_NAMES.red, 'Red');
  assert.equal(parent.TEAM_NAMES.blue, 'Blue');
  assert.equal(parent.pickTeam([{ team: 'red' }, { team: 'blue' }]), 'red');
  assert.equal(parent.DUEL_RULE, RULE_TEXTS.DUEL_RULE);
  assert.equal(parent.ASSIST_RULE, RULE_TEXTS.ASSIST_RULE);
  assert.equal(parent.SUSTAIN_RULE, RULE_TEXTS.SUSTAIN_RULE);
  assert.equal(parent.BOSS_RULE, RULE_TEXTS.BOSS_RULE);
});
