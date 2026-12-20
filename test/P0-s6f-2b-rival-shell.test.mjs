import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const parentUrl = new URL('../shared/features/rival-pact.js', import.meta.url);
const partUrl = name => new URL(`../shared/features/parts/rival-pact/${name}.js`, import.meta.url);

const parentSrc = readFileSync(parentUrl, 'utf8');
const mod = await import(parentUrl.href);
const model = await import(partUrl('model').href);
const pact = await import(partUrl('pact').href);

function makeWorld(options = {}) {
  const players = new Map();
  const calls = { bond: [], exp: [], duel: [] };
  const p = { id: 7, name: 'Ash', x: 10.2, y: 20, friendlyWins: 0, ...(options.p || {}) };
  const q = { id: 3, name: 'Blair', x: 14, y: 25, friendlyWins: 0, ...(options.q || {}) };
  players.set(p.id, p);
  players.set(q.id, q);
  const world = {
    players,
    fx: [],
    time: 100,
    friendlyDuelWith(target, id) {
      const other = this.players.get(id);
      assert.ok(other, 'duel target exists in world.players');
      calls.duel.push([target.id, id]);
      target.friendlyWins = (target.friendlyWins || 0) + 1;
      return true;
    },
    gainBond(target, bond) {
      calls.bond.push([target.id, bond]);
    },
    gain(target, exp) {
      calls.exp.push([target.id, exp]);
    },
  };
  return { world, p, q, calls };
}

test('parent shell exposes exactly the frozen public surface', () => {
  assert.deepEqual(Object.keys(mod).sort(), ['default', 'rivalKey', 'rivalRecord']);
  assert.equal(mod.rivalKey, model.rivalKey);
  assert.equal(mod.rivalRecord, model.rivalRecord);
  assert.equal(typeof model.rivalKey, 'function');
  assert.equal(typeof model.rivalRecord, 'function');

  assert.deepEqual(Object.keys(mod.default).sort(), ['id', 'init', 'input', 'on', 'snapshot']);
  assert.equal(mod.default.id, 'rival-pact');
  assert.equal(mod.default.on, true);
  assert.equal(mod.default.init, pact.init);
  assert.equal(mod.default.input, pact.input);
  assert.equal(mod.default.snapshot, pact.snapshot);
  assert.equal(typeof pact.init, 'function');
  assert.equal(typeof pact.input, 'function');
  assert.equal(typeof pact.snapshot, 'function');
});

test('parent source is a thin shell with imports, re-exports and default only', () => {
  const specifiers = [...parentSrc.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].map(m => m[1]);
  assert.deepEqual(specifiers.slice().sort(), ['./parts/rival-pact/model.js', './parts/rival-pact/pact.js']);
  for (const spec of specifiers) {
    assert.match(spec, /^\.\/parts\/rival-pact\/[a-z]+\.js$/);
  }

  for (const token of ['WeakMap', 'recordDuel', 'friendlyDuelWith', 'MSG', 'RIVAL', 'PAIR_MAX', 'Rivalry started with', 'function ']) {
    assert.equal(parentSrc.includes(token), false, `parent must not contain moved code: ${token}`);
  }

  const body = parentSrc.replace(/\/\*[\s\S]*?\*\//g, '').trim();
  const statements = body
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);
  assert.equal(statements.length, 4);
  for (const line of statements) {
    assert.match(line, /^(import|export)\b/, `unexpected parent statement: ${line}`);
  }
  assert.ok(statements.filter(line => line.startsWith('import ')).length === 2);
  assert.ok(statements.filter(line => line.startsWith('export ')).length === 2);
});

test('part files never reference or import the parent path', () => {
  for (const name of ['model', 'roster', 'pact']) {
    const src = readFileSync(partUrl(name), 'utf8');
    assert.doesNotMatch(src, /\brequire\s*\(/, `${name}.js must stay ESM`);
    assert.doesNotMatch(src, /\bimport\s*\(/, `${name}.js must not dynamically import the parent`);
    assert.doesNotMatch(src, /['"][^'"\n]*rival-pact\.js['"]/, `${name}.js must not embed the parent path`);
    const specifiers = [...src.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].map(m => m[1]);
    for (const spec of specifiers) {
      assert.equal(spec.includes('features/rival-pact.js'), false, `${name}.js imports parent`);
      assert.equal(spec.endsWith('/rival-pact.js'), false, `${name}.js imports parent`);
      assert.notEqual(spec, '../rival-pact.js');
      assert.notEqual(spec, '../../rival-pact.js');
    }
  }
});

test('two humans rematch, pay out, open the head request and snapshot', () => {
  const { world, p, q, calls } = makeWorld();
  const originalDuel = world.friendlyDuelWith;

  mod.default.init(world);
  const wrappedDuel = world.friendlyDuelWith;
  assert.notEqual(wrappedDuel, originalDuel);
  mod.default.init(world);
  assert.equal(world.friendlyDuelWith, wrappedDuel, 'init wraps exactly once per world');

  assert.equal(mod.default.snapshot(world), undefined);

  // First duel: Ash (id 7) wins. Pair row keeps lower id 3 in `a`.
  assert.equal(world.friendlyDuelWith(p, q.id), true);
  assert.equal(p.friendlyWins, 1);
  assert.equal(q.friendlyWins, 0);
  assert.deepEqual(calls.bond, []);
  assert.deepEqual(calls.exp, []);
  assert.deepEqual(world.fx, [
    { k: 'txt', id: 7, s: 'Rivalry started with Blair: 1W/0L.' },
    { k: 'txt', id: 3, s: 'Rivalry started with Ash: 0W/1L.' },
  ]);
  assert.deepEqual(mod.default.snapshot(world), { r: [[3, 7, 1, 0, 1]] });

  // Second duel: Blair (id 3) wins the rematch.
  world.time = 110;
  assert.equal(world.friendlyDuelWith(q, p.id), true);
  assert.equal(p.friendlyWins, 1);
  assert.equal(q.friendlyWins, 1);
  assert.deepEqual(calls.duel, [
    [7, 3],
    [3, 7],
  ]);
  assert.deepEqual(calls.bond, [[3, 1]]);
  assert.deepEqual(calls.exp, [[3, 25]]);

  assert.deepEqual(world.fx, [
    { k: 'txt', id: 7, s: 'Rivalry started with Blair: 1W/0L.' },
    { k: 'txt', id: 3, s: 'Rivalry started with Ash: 0W/1L.' },
    { k: 'txt', id: 3, s: 'Rivalry rematch vs Ash: 1W/1L (+1 bond, +25 EXP).' },
    { k: 'txt', id: 7, s: 'Rivalry rematch vs Blair: 1W/1L (+1 bond, +25 EXP).' },
    { k: 'feed', s: 'Rivalry rematch: Blair 1-1 Ash.', x: 12, y: 23 },
  ]);

  const snap = mod.default.snapshot(world);
  assert.deepEqual(snap, { r: [[3, 7, 2, 1, 1]] });
  assert.ok(snap.r[0][0] < snap.r[0][1], 'pair row orders a < b');

  // `head` reports the player's top rivalry.
  const fxBeforeHead = world.fx.length;
  mod.default.input(world, p, { op: 'head' });
  assert.equal(world.fx.length, fxBeforeHead + 1);
  assert.deepEqual(world.fx.at(-1), { k: 'txt', id: 7, s: 'Rival vs Blair: 1W/1L.' });

  mod.default.input(world, q, { op: 'head' });
  assert.deepEqual(world.fx.at(-1), { k: 'txt', id: 3, s: 'Rival vs Ash: 1W/1L.' });

  // Other requests are ignored and do not emit fx.
  const fxAfterHead = world.fx.length;
  mod.default.input(world, p, { op: 'other' });
  mod.default.input(world, p, null);
  assert.equal(world.fx.length, fxAfterHead);
});

test('empty worlds yield undefined snapshot and inert init without duel hook', () => {
  const { world } = makeWorld();
  assert.equal(mod.default.snapshot(world), undefined);
  assert.equal(mod.default.snapshot(null), undefined);

  const inert = { players: new Map(), fx: [], time: 0 };
  assert.doesNotThrow(() => mod.default.init(inert));
  assert.equal(inert.friendlyDuelWith, undefined);
  assert.equal(mod.default.snapshot(inert), undefined);

  const nonHead = makeWorld();
  mod.default.init(nonHead.world);
  mod.default.input(nonHead.world, nonHead.p, { op: 'head' });
  assert.deepEqual(nonHead.world.fx, [{ k: 'txt', id: 7, s: 'No rivalries yet.' }]);
});
