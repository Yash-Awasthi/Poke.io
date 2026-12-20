import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import * as arena from '../shared/rules-arena.js';
import * as parent from '../shared/rules.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARENA_NAMES = ['STALEMATE', 'STALEMATE_RULE', 'ARENA', 'arenaSoftMul', 'ARENA_RULE'];
const EXPORT_RE = /^export\s+(?:const|function|let|var|class)\s+([A-Za-z_$][\w$]*)/;

function readLines(rel) {
  const text = readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  return (text.endsWith('\n') ? text.slice(0, -1) : text).split('\n');
}

test('rules-arena exports exactly the five arena names and no default', () => {
  assert.deepEqual(Object.keys(arena).sort(), [...ARENA_NAMES].sort());
  assert.equal('default' in arena, false);
  assert.equal(typeof arena.arenaSoftMul, 'function');
});

test('rules-arena is standalone with no imports, sibling references or default export', () => {
  const src = readLines('shared/rules-arena.js').join('\n');
  assert.doesNotMatch(src, /^\s*import\b/m);
  assert.doesNotMatch(src, /\bfrom\s+['"]/);
  assert.doesNotMatch(src, /\brequire\s*\(/);
  assert.doesNotMatch(src, /rules(?:-[\w-]+)?\.js/);
  assert.doesNotMatch(src, /^\s*export\s+default\b/m);
  const names = [...src.matchAll(/^export\s+(?:const|function)\s+([A-Za-z_$][\w$]*)/gm)].map(m => m[1]);
  assert.deepEqual(names, ARENA_NAMES);
  assert.equal(new Set(names).size, names.length);
});

test('rules-arena.js is the verbatim 12-line arena slice', () => {
  const arenaLines = readLines('shared/rules-arena.js');
  assert.equal(arenaLines.length, 12);
  const expected = [
    '// Stalemate pressure (user_requirement.md item 6 / BR-FUN-FS): in a two-trainer bout with no living wilds, 32 s without',
    '// a knockout starts pressure: every attack gains +30% damage every 6 s (capped) and healing moves are halved, and bots',
    '// hunt each other across the bout instead of drifting apart.',
    'export const STALEMATE = Object.freeze({ start: 32, step: 6, ramp: 0.3, healMul: 0.5, maxStacks: 12 });',
    "export const STALEMATE_RULE = 'In a two-trainer bout with no wilds, 32 s without a knockout starts stalemate pressure: damage rises 30% every 6 s, healing is halved and rolls no longer negate hits.';",
    '',
    "// Arena grammar (user_requirement.md item 30): adopted from the 7 reference repos' arena ideas, softened against",
    "// pokeio's current rules. 3 dash charges recharging every 3 s with 0.35 s i-frames, 4 s swap cooldown (was 1.5 s),",
    '// softened effectiveness multipliers, 180 s sudden-death trial, 4 AI tiers and 25 tower stages.',
    'export const ARENA = Object.freeze({ dashCharges: 3, dashRecharge: 3, iframe: 0.35, swapCd: 4, suddenDeath: 180, towerStages: 25, tiers: 4, soft: Object.freeze({ immune: 0.33, resist2: 0.5, super: 1.33, stab: 1.25 }), compared: Object.freeze({ pokeioSwapCd: 1.5, pokeioDash: 1, pokeioCrit: [1/24, 1/8, 1/2, 1], pokeioStalemateStart: 32 }) });',
    'export function arenaSoftMul(mul, stab = 1) { const m = Number.isFinite(mul) ? mul : 1, s = Number.isFinite(stab) ? stab : 1; if (m <= 0) return ARENA.soft.immune; if (m < 1) return ARENA.soft.resist2; if (m > 1) return ARENA.soft.super; return s > 1 ? ARENA.soft.stab : 1; }',
    "export const ARENA_RULE = 'Arena grammar: 3 dash charges (3 s recharge, 0.35 s i-frames), 4 s swap cooldown, softened multipliers (0.33 immunity, 0.5 double resist, 1.33 super, 1.25 STAB), 180 s sudden-death trial, 4 AI tiers and a 25-stage tower structure.';",
  ];
  assert.equal(arenaLines.join('\n'), expected.join('\n'));
});

test('arena exports live only in rules-arena.js; parent is either full legacy file or thin shell', () => {
  const lines = readLines('shared/rules.js');
  const shipped = lines.filter(l => l.trim() && !/^\s*\/\//.test(l));
  const isShell = shipped.every(l => /^export\s+\*\s+from\s+['"]\.\/rules-[a-z]+\.js['"];$/.test(l));
  if (isShell) {
    assert.ok(shipped.length >= 4 && shipped.every(l => !/const|function/.test(l)));
    const arenaExports = readLines('shared/rules-arena.js').filter(l => EXPORT_RE.test(l));
    assert.deepEqual(arenaExports.map(l => EXPORT_RE.exec(l)[1]), ARENA_NAMES);
    return;
  }
  const found = new Map();
  for (const [i, line] of lines.entries()) {
    const m = EXPORT_RE.exec(line);
    if (!m) continue;
    const name = m[1];
    const n = i + 1;
    if (ARENA_NAMES.includes(name)) {
      assert.ok(n >= 247 && n <= 258, `${name} escaped the arena slice to line ${n}`);
      found.set(name, [...(found.get(name) ?? []), n]);
    } else {
      const inCore = n >= 1 && n <= 147;
      const inBots = n >= 210 && n <= 223;
      const inProgression = (n >= 149 && n <= 208) || (n >= 225 && n <= 245);
      assert.ok(inCore || inBots || inProgression, `${name} at line ${n} is outside the declared partitions`);
    }
  }
  assert.deepEqual(Object.fromEntries(found), {
    STALEMATE: [250],
    STALEMATE_RULE: [251],
    ARENA: [256],
    arenaSoftMul: [257],
    ARENA_RULE: [258],
  });
  for (let n = 247; n <= 258; n++) {
    const line = lines[n - 1];
    if (/^export\b/.test(line)) {
      const m = EXPORT_RE.exec(line);
      assert.ok(m && ARENA_NAMES.includes(m[1]), `non-arena export at line ${n}`);
      continue;
    }
    assert.match(line, /^\s*(?:\/\/.*)?$/, `unexpected line ${n} inside arena slice`);
  }
});

test('STALEMATE and STALEMATE_RULE match the old parent values', () => {
  assert.deepEqual(arena.STALEMATE, parent.STALEMATE);
  assert.equal(arena.STALEMATE_RULE, parent.STALEMATE_RULE);
  assert.deepEqual(Object.keys(arena.STALEMATE), ['start', 'step', 'ramp', 'healMul', 'maxStacks']);
  assert.deepEqual({ ...arena.STALEMATE }, { start: 32, step: 6, ramp: 0.3, healMul: 0.5, maxStacks: 12 });
  assert.equal(JSON.stringify(arena.STALEMATE), JSON.stringify(parent.STALEMATE));
  assert.ok(Object.isFrozen(arena.STALEMATE));
});

test('ARENA matches the old parent including key order, literals and freeze nesting', () => {
  assert.deepEqual(arena.ARENA, parent.ARENA);
  assert.deepEqual(Object.keys(arena.ARENA), [
    'dashCharges', 'dashRecharge', 'iframe', 'swapCd', 'suddenDeath',
    'towerStages', 'tiers', 'soft', 'compared',
  ]);
  assert.deepEqual(Object.keys(arena.ARENA.soft), ['immune', 'resist2', 'super', 'stab']);
  assert.deepEqual(Object.keys(arena.ARENA.compared), [
    'pokeioSwapCd', 'pokeioDash', 'pokeioCrit', 'pokeioStalemateStart',
  ]);
  assert.equal(JSON.stringify(arena.ARENA), JSON.stringify(parent.ARENA));
  assert.ok(Object.isFrozen(arena.ARENA));
  assert.ok(Object.isFrozen(arena.ARENA.soft));
  assert.ok(Object.isFrozen(arena.ARENA.compared));
  assert.ok(Object.isFrozen(parent.ARENA));
  assert.ok(Object.isFrozen(parent.ARENA.soft));
  assert.ok(Object.isFrozen(parent.ARENA.compared));
  assert.deepEqual(arena.ARENA.soft, { immune: 0.33, resist2: 0.5, super: 1.33, stab: 1.25 });
  assert.equal(arena.ARENA.dashCharges, 3);
  assert.equal(arena.ARENA.dashRecharge, 3);
  assert.equal(arena.ARENA.iframe, 0.35);
  assert.equal(arena.ARENA.swapCd, 4);
  assert.equal(arena.ARENA.suddenDeath, 180);
  assert.equal(arena.ARENA.towerStages, 25);
  assert.equal(arena.ARENA.tiers, 4);
  assert.equal(arena.ARENA.compared.pokeioSwapCd, 1.5);
  assert.equal(arena.ARENA.compared.pokeioDash, 1);
  assert.equal(arena.ARENA.compared.pokeioStalemateStart, 32);
  assert.deepEqual(arena.ARENA.compared.pokeioCrit, [1 / 24, 1 / 8, 1 / 2, 1]);
});

test('frozen arena objects reject mutation', () => {
  assert.throws(() => { arena.ARENA.tiers = 5; }, TypeError);
  assert.throws(() => { arena.ARENA.soft.immune = 1; }, TypeError);
  assert.throws(() => { arena.ARENA.compared.pokeioDash = 2; }, TypeError);
  assert.throws(() => { arena.STALEMATE.start = 0; }, TypeError);
});

test('rule strings are byte-identical to the old parent and keep their numbers', () => {
  assert.equal(arena.STALEMATE_RULE, parent.STALEMATE_RULE);
  assert.equal(arena.ARENA_RULE, parent.ARENA_RULE);
  for (const phrase of ['32 s', '30%', 'every 6 s', 'halved', 'rolls no longer negate hits']) {
    assert.ok(arena.STALEMATE_RULE.includes(phrase), phrase);
  }
  for (const phrase of [
    '3 dash charges', '3 s recharge', '0.35 s i-frames', '4 s swap cooldown',
    '0.33 immunity', '0.5 double resist', '1.33 super', '1.25 STAB',
    '180 s sudden-death trial', '4 AI tiers', '25-stage tower structure',
  ]) {
    assert.ok(arena.ARENA_RULE.includes(phrase), phrase);
  }
});

const { immune, resist2, super: superMul, stab: stabMul } = arena.ARENA.soft;

test('arenaSoftMul non-finite inputs default to 1 even with stab', () => {
  for (const bad of [NaN, Infinity, -Infinity, undefined, null, '1.25', {}]) {
    assert.equal(arena.arenaSoftMul(bad), 1, `bad mul ${String(bad)} defaults to neutral`);
    assert.equal(arena.arenaSoftMul(bad, 1.5), stabMul, `bad mul ${String(bad)} defaults m=1 then stab`);
    assert.equal(arena.arenaSoftMul(1, bad), 1, `bad stab ${String(bad)} defaults to 1`);
    assert.equal(arena.arenaSoftMul(2, bad), superMul);
    assert.equal(arena.arenaSoftMul(0.5, bad), resist2);
    assert.equal(arena.arenaSoftMul(0, bad), immune);
  }
});

test('arenaSoftMul branch order: immune, resist2, super, stab, neutral', () => {
  const cases = [
    [0, undefined, immune, 'm=0 immune'],
    [-1, undefined, immune, 'negative immune'],
    [0, 2, immune, 'immune beats stab'],
    [-0.5, 2, immune, 'negative immune beats stab'],
    [0.5, undefined, resist2, 'm<1 resist2'],
    [0.99, undefined, resist2, 'just below neutral resist2'],
    [0.5, 2, resist2, 'resist2 beats stab'],
    [1 / 3, 1.5, resist2, 'resist2 beats stab'],
    [1.0001, undefined, superMul, 'm>1 super'],
    [2, undefined, superMul, 'm=2 super'],
    [2, 2, superMul, 'super beats stab'],
    [1, undefined, 1, 'neutral no stab'],
    [1, 1, 1, 'stab=1 neutral'],
    [1, 0.75, 1, 'stab<1 neutral'],
    [1, 1.5, stabMul, 'neutral with stab'],
    [1, 2, stabMul, 'neutral with boosted stab'],
  ];
  for (const [mul, stab, expected, label] of cases) {
    const actual = arena.arenaSoftMul(mul, stab);
    assert.equal(actual, expected, label);
    assert.equal(actual, parent.arenaSoftMul(mul, stab), `parent parity: ${label}`);
  }
});

test('arenaSoftMul matches the old parent across a dense grid', () => {
  const muls = [NaN, Infinity, -Infinity, -2, -0, 0, 1e-9, 0.33, 0.5, 0.99, 1, 1.0001, 1.33, 2, 100];
  const stabs = [NaN, Infinity, -Infinity, -1, 0, 0.5, 1, 1.0001, 1.25, 1.5, 2, 100];
  const outputs = [immune, resist2, superMul, stabMul, 1];
  for (const mul of muls) {
    for (const stab of stabs) {
      const actual = arena.arenaSoftMul(mul, stab);
      assert.strictEqual(actual, parent.arenaSoftMul(mul, stab), `mul=${mul} stab=${stab}`);
      assert.ok(outputs.includes(actual), `mul=${mul} stab=${stab} -> ${actual}`);
    }
  }
  assert.equal(arena.arenaSoftMul(1, 1.0001), stabMul);
});

test('trigger: two-trainer stalemate starts at 32 s and arena-soft multipliers keep parity', () => {
  const st = arena.STALEMATE;
  assert.equal(st.start, arena.ARENA.compared.pokeioStalemateStart);
  assert.equal(st.start, 32);
  assert.equal(st.step, 6);
  assert.equal(st.ramp, 0.3);
  assert.equal(st.healMul, 0.5);
  assert.equal(st.maxStacks, 12);
  assert.equal(arena.arenaSoftMul(0, 1), arena.ARENA.soft.immune);
  assert.equal(arena.arenaSoftMul(0.5, 1), arena.ARENA.soft.resist2);
  assert.equal(arena.arenaSoftMul(2, 1), arena.ARENA.soft.super);
  assert.equal(arena.arenaSoftMul(1, 1.25), arena.ARENA.soft.stab);
  for (const name of ARENA_NAMES) {
    assert.ok(name in parent, `parent missing ${name}`);
    if (typeof arena[name] !== 'function') assert.deepEqual(parent[name], arena[name]);
  }
  assert.equal(typeof parent.arenaSoftMul, 'function');
});
