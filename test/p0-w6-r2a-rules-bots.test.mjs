import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as part from '../shared/rules-bots.js';
import * as parent from '../shared/rules.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const partPath = path.join(root, 'shared', 'rules-bots.js');
const parentPath = path.join(root, 'shared', 'rules.js');

const EXPORT_NAMES = ['BOT_TIERS', 'BOT_TIER_NAMES', 'BOT_FEEL'].sort();
const { BOT_TIERS, BOT_TIER_NAMES, BOT_FEEL } = part;

function normalize(src) {
  return src.replace(/\r\n/g, '\n');
}

function exportDecls(src) {
  const names = [];
  for (const m of src.matchAll(/export\s+(?:const|let|var)\s+([^;]+);/g)) {
    let depth = 0;
    let cur = '';
    const parts = [];
    for (const ch of m[1]) {
      if ('([{'.includes(ch)) depth++;
      else if (')]}'.includes(ch)) depth--;
      if (ch === ',' && depth === 0) {
        parts.push(cur);
        cur = '';
      } else cur += ch;
    }
    parts.push(cur);
    for (const part of parts) {
      const id = part.trim().match(/^([A-Za-z_$][\w$]*)/);
      if (id) names.push(id[1]);
    }
  }
  for (const m of src.matchAll(/export\s+(?:function|class)\s+([A-Za-z_$][\w$]*)/g)) names.push(m[1]);
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const piece of m[1].split(',')) {
      const t = piece.trim();
      if (!t) continue;
      names.push(
        t
          .split(/\s+as\s+/)
          .pop()
          .trim(),
      );
    }
  }
  return names;
}

test('rules-bots exports exactly the three bot names once, with no default', () => {
  assert.deepEqual(Object.keys(part).sort(), EXPORT_NAMES);
  assert.equal('default' in part, false);
  for (const name of EXPORT_NAMES) {
    assert.equal(typeof part[name], 'object', `${name} is an object`);
  }
});

test('rules-bots source declares each export once and has no default export', async () => {
  const src = normalize(await readFile(partPath, 'utf8'));
  for (const name of EXPORT_NAMES) {
    const hits = src.match(new RegExp(`export\\s+const\\s+${name}\\b`, 'g')) || [];
    assert.equal(hits.length, 1, `${name} declared exactly once`);
  }
  assert.equal(/export\s+default\b/.test(src), false);
  assert.deepEqual(exportDecls(src).sort(), EXPORT_NAMES);
});

test('rules-bots is standalone: no imports from rules.js or sibling rules-*.js', async () => {
  const src = normalize(await readFile(partPath, 'utf8'));
  assert.equal(/^\s*import\b/m.test(src), false, 'no import statements');
  assert.equal(/\bfrom\s+['"]/.test(src), false, 'no from clauses');
  assert.equal(/\bimport\s*\(/.test(src), false, 'no dynamic imports');
  assert.equal(/rules(?:-[a-z]+)?\.js/.test(src), false, 'no reference to parent or siblings');
  assert.equal(/require\s*\(/.test(src), false, 'no require');
});

test('BOT_TIERS tier key order is easy, normal, hard, ace', () => {
  assert.deepEqual(Object.keys(BOT_TIERS), ['easy', 'normal', 'hard', 'ace']);
});

test('BOT_TIERS preserves exact react spreads and aim errors', () => {
  assert.deepEqual(BOT_TIERS, {
    easy: { react: [0.34, 0.14], aim: 0.5 },
    normal: { react: [0.15, 0.1], aim: 0 },
    hard: { react: [0.09, 0.05], aim: 0.04 },
    ace: { react: [0.05, 0.03], aim: 0.015 },
  });
  for (const tier of ['easy', 'normal', 'hard', 'ace']) {
    assert.equal(Array.isArray(BOT_TIERS[tier].react), true, `${tier}.react is an array`);
    assert.equal(BOT_TIERS[tier].react.length, 2, `${tier}.react has lo and span`);
    assert.deepEqual(Object.keys(BOT_TIERS[tier]).sort(), ['aim', 'react']);
  }
});

test('normal tier is the replay-neutral baseline: 0.15 + rand*0.1 and zero aim', () => {
  const normal = BOT_TIERS.normal;
  assert.equal(normal.react[0], 0.15);
  assert.equal(normal.react[1], 0.1);
  assert.equal(normal.aim, 0);
  assert.ok(normal.react[0] + normal.react[1] === 0.25, 'upper bound 0.25 s');
});

test('easy, normal, hard ordering: easy is slowest and least accurate, hard fastest and most accurate', () => {
  const lo = t => BOT_TIERS[t].react[0];
  const span = t => BOT_TIERS[t].react[1];
  const aim = t => BOT_TIERS[t].aim;
  assert.ok(lo('easy') > lo('normal'));
  assert.ok(lo('normal') > lo('hard'));
  assert.ok(span('easy') > span('normal'));
  assert.ok(span('normal') > span('hard'));
  assert.ok(aim('easy') > aim('normal'));
  assert.ok(aim('hard') > aim('normal'));
  assert.ok(aim('easy') > aim('hard'));
  assert.ok(lo('hard') > lo('ace'));
  assert.ok(span('hard') > span('ace'));
  assert.ok(aim('hard') > aim('ace'));
  assert.ok(aim('easy') > aim('ace'));
});

test('BOT_TIER_NAMES equals Object.keys(BOT_TIERS) and joins in easy,normal,hard,ace order', () => {
  assert.deepEqual(BOT_TIER_NAMES, Object.keys(BOT_TIERS));
  assert.deepEqual([...BOT_TIER_NAMES], ['easy', 'normal', 'hard', 'ace']);
  assert.equal(BOT_TIER_NAMES.join(), 'easy,normal,hard,ace');
  assert.equal(BOT_TIER_NAMES.length, 4);
});

test('BOT_FEEL is frozen with exact smart-bot feel values and keys', () => {
  assert.equal(Object.isFrozen(BOT_FEEL), true);
  assert.deepEqual(BOT_FEEL, { lead: 0.2, look: 0.25, pad: 12, shieldGap: 4, healBelow: 0.5 });
  assert.deepEqual(Object.keys(BOT_FEEL), ['lead', 'look', 'pad', 'shieldGap', 'healBelow']);
  for (const [k, v] of Object.entries(BOT_FEEL)) {
    assert.equal(typeof v, 'number', `${k} is numeric`);
    assert.ok(Number.isFinite(v), `${k} is finite`);
  }
  assert.equal(BOT_FEEL.healBelow > 0 && BOT_FEEL.healBelow < 1, true);
});

test('deep equality of all three exports against parent shared/rules.js', () => {
  assert.deepEqual(BOT_TIERS, parent.BOT_TIERS);
  assert.deepEqual(BOT_TIER_NAMES, parent.BOT_TIER_NAMES);
  assert.deepEqual(BOT_FEEL, parent.BOT_FEEL);
  assert.deepEqual(
    Object.keys(part).sort(),
    Object.keys(parent)
      .filter(k => EXPORT_NAMES.includes(k))
      .sort(),
  );
});

test('BOT_FEEL match against parent also holds by identity of values and key order', () => {
  assert.deepEqual(Object.keys(part.BOT_FEEL), Object.keys(parent.BOT_FEEL));
  assert.equal(parent.BOT_FEEL.lead, 0.2);
  assert.equal(parent.BOT_FEEL.look, 0.25);
  assert.equal(parent.BOT_FEEL.pad, 12);
  assert.equal(parent.BOT_FEEL.shieldGap, 4);
  assert.equal(parent.BOT_FEEL.healBelow, 0.5);
});

test('rules-bots does not own water, boss, stalemate or arena slices', async () => {
  const src = normalize(await readFile(partPath, 'utf8'));
  const foreign = ['WATER', 'WATER_RULE', 'BOSS', 'BOSS_RULE', 'STALEMATE', 'STALEMATE_RULE', 'ARENA', 'ARENA_RULE', 'arenaSoftMul'];
  for (const name of foreign) {
    assert.equal(new RegExp(`\\b${name}\\b`).test(src), false, `${name} belongs to another rules part`);
  }
  assert.deepEqual(exportDecls(src).sort(), EXPORT_NAMES);
});

test('slice partition: parent monolith lines 210-223 match rules-bots.js byte-for-byte; neighbors stay outside', async () => {
  const parentSrc = normalize(await readFile(parentPath, 'utf8'));
  const partSrc = normalize(await readFile(partPath, 'utf8')).trimEnd();
  const monolith = /^export const BOT_TIERS\s*=/m.test(parentSrc);
  if (!monolith) {
    // Shell mode (r2b): parent re-exports the bot names from the part; exports are compared above.
    assert.match(parentSrc, /rules-bots\.js/, 'parent shell references rules-bots.js');
    return;
  }
  const lines = parentSrc.split('\n');
  assert.ok(lines.length === 258 || lines.length === 259, 'old parent has 258 lines');
  const slice = lines.slice(209, 223).join('\n').trimEnd();
  assert.equal(partSrc, slice, 'rules-bots.js is old rules.js lines 210-223 verbatim');
  assert.equal(lines[208], '', 'line 209 is the blank separator before the bots slice');
  assert.equal(lines[223], '', 'line 224 is the blank separator after the bots slice');
  assert.match(lines[224], /^\/\/ Waterlogged/, 'line 225 starts the progression slice');
  const before = lines.slice(0, 208).join('\n');
  const after = lines.slice(224).join('\n');
  for (const name of EXPORT_NAMES) {
    assert.equal(new RegExp(`\\b${name}\\b`).test(before), false, `${name} not duplicated before line 210`);
    assert.equal(new RegExp(`\\b${name}\\b`).test(after), false, `${name} not duplicated after line 223`);
  }
  assert.equal(/BOT_TIERS/.test(lines.slice(224, 245).join('\n')), false, 'progression 225-245 has no bot tier');
  assert.equal(/BOT_TIERS/.test(lines.slice(246, 258).join('\n')), false, 'arena 247-258 has no bot tier');
  assert.match(lines[246], /^\/\/ Stalemate pressure/, 'line 247 starts stalemate');
  assert.match(lines[252], /^\/\/ Arena grammar/, 'line 253 starts arena');
});

test('partition across rules parts: no sibling exports a bot name and no gap in parent exports', async () => {
  const names = ['rules-core.js', 'rules-progression.js', 'rules-arena.js'];
  const present = names.filter(f => existsSync(path.join(root, 'shared', f)));
  if (present.length === 0) return;
  const declared = new Map();
  for (const file of ['rules-bots.js', ...present]) {
    const src = normalize(await readFile(path.join(root, 'shared', file), 'utf8'));
    const own = exportDecls(src);
    assert.equal(new Set(own).size, own.length, `${file} declares each name once`);
    for (const name of own) {
      assert.equal(declared.has(name), false, `${name} is declared in both ${declared.get(name)} and ${file}`);
      declared.set(name, file);
    }
  }
  for (const name of EXPORT_NAMES) {
    assert.equal(declared.get(name), 'rules-bots.js', `${name} is owned by rules-bots.js`);
  }
  if (present.length === names.length) {
    for (const name of Object.keys(parent)) {
      assert.equal(declared.has(name), true, `parent export ${name} is owned by exactly one part`);
    }
  }
});
