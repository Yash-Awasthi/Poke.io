import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { OVERLAY_VERSION, applyOverlay, applyDataPatch, createDex, overlayProblems, overlayDigest } from '../shared/data-overlay.js';

const BASE = JSON.parse(fs.readFileSync(new URL('./fixtures/game.fixture.json', import.meta.url), 'utf8'));
const baseSnapshot = JSON.stringify(BASE);

test('applyOverlay patches records without mutating base data', () => {
  const overlay = {
    v: OVERLAY_VERSION,
    id: 'daily-boost',
    tables: {
      moves: {
        $patch: {
          tackle: { p: 55, t: 'fire' },
          snarl: null,
          'new-move': { n: 'New Move', t: 'normal', p: 10 },
        },
      },
    },
  };
  const res = applyOverlay(BASE, overlay);
  assert.deepEqual(res.problems, []);
  assert.equal(res.dex.moves.tackle.p, 55);
  assert.equal(res.dex.moves.tackle.t, 'fire');
  assert.equal(res.dex.moves.tackle.n, 'Tackle', 'absent keys inherit');
  assert.equal('snarl' in res.dex.moves, false, 'null deletes the entry');
  assert.deepEqual(res.dex.moves['new-move'], { n: 'New Move', t: 'normal', p: 10 });
  assert.equal(res.dex.pokemon, BASE.pokemon, 'untouched tables share references');
  assert.equal(JSON.stringify(BASE), baseSnapshot, 'base untouched');
  assert.match(res.digest, /^[0-9a-f]{16}$/);
  assert.deepEqual(res.changed.map(c => `${c.table}:${c.id}:${c.op}`).sort(), ['moves:new-move:add', 'moves:snarl:delete', 'moves:tackle:merge']);
});

test('direct table map, wrapper map, $patch, remove list and order composition', () => {
  const direct = { moves: { tackle: { p: 70 } } };
  assert.equal(applyOverlay(BASE, direct).dex.moves.tackle.p, 70);
  assert.equal(applyOverlay(BASE, direct).dex.moves.tackle.n, 'Tackle');

  const wrapped = { tables: { moves: { tackle: { p: 70 } } } };
  assert.equal(applyOverlay(BASE, wrapped).dex.moves.tackle.p, 70);

  const removed = applyOverlay(BASE, { remove: ['moves.tackle', 'moves:snarl'] });
  assert.equal('tackle' in removed.dex.moves, false);
  assert.equal('snarl' in removed.dex.moves, false);
  assert.deepEqual(
    removed.changed.map(c => c.op),
    ['delete', 'delete'],
  );

  const res = applyDataPatch(BASE, [{ moves: { tackle: { p: 50 } } }, { moves: { tackle: { p: 80 } } }]);
  assert.equal(res.dex.moves.tackle.p, 80, 'later overlay wins');
  assert.equal(BASE.moves.tackle.p, 40, 'base stays unchanged');
});

test('inherit merges nested fields one level; plain objects replace nested fields', () => {
  const first = { moves: { 'nested-move': { n: 'Nested', data: { a: 1, b: 2 } } } };
  const second = {
    moves: {
      'nested-move': {
        inherit: true,
        data: { inherit: true, b: 9, c: 3 },
        sc: [1, 2],
      },
    },
  };
  const res = applyDataPatch(BASE, [first, second]);
  assert.deepEqual(res.problems, []);
  const m = res.dex.moves['nested-move'];
  assert.deepEqual(m.data, { a: 1, b: 9, c: 3 }, 'inherit:true merges one level onto parent nested object');
  assert.deepEqual(m.sc, [1, 2], 'arrays replace');
  assert.equal('inherit' in m, false);
  assert.equal('inherit' in m.data, false);

  const replaced = applyDataPatch(BASE, [first, { moves: { 'nested-move': { data: { c: 4 } } } }]);
  assert.deepEqual(replaced.dex.moves['nested-move'].data, { c: 4 }, 'plain nested object replaces');

  const growth = applyOverlay(BASE, { growth: { fast: [0, 1, 2] } });
  assert.deepEqual(growth.dex.growth.fast, [0, 1, 2]);
  assert.deepEqual(growth.dex.growth.slow, BASE.growth.slow);
});

test('undefined inherits, null deletes fields, new ids create records without flags', () => {
  const res = applyOverlay(BASE, {
    moves: {
      tackle: { p: undefined, pp: null, c: 'special' },
      'fake-move': { inherit: true, n: 'Fake', t: 'water', p: 1 },
    },
  });
  assert.deepEqual(res.problems, []);
  assert.equal(res.dex.moves.tackle.p, BASE.moves.tackle.p);
  assert.equal('pp' in res.dex.moves.tackle, false);
  assert.equal(res.dex.moves.tackle.c, 'special');
  assert.deepEqual(res.dex.moves['fake-move'], { n: 'Fake', t: 'water', p: 1 });
  const noop = applyOverlay(BASE, { moves: { tackle: {} } });
  assert.deepEqual(noop.changed, []);
});

test('init runs once after merges with (dex, overlay); strings are ignored and reported', () => {
  const calls = [];
  const overlay = { tables: { moves: { tackle: { p: 66 } } }, init: (dex, ov) => calls.push([dex.moves.tackle.p, ov]) };
  const res = applyOverlay(BASE, overlay);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 66);
  assert.equal(calls[0][1], overlay);

  const optCalls = [];
  const res2 = applyDataPatch(BASE, [{ moves: { tackle: { p: 77 } } }], { init: dex => optCalls.push(dex.moves.tackle.p) });
  assert.deepEqual(optCalls, [77]);
  assert.equal(res2.dex.moves.tackle.p, 77);

  const strCalls = [];
  const res3 = applyOverlay(BASE, { moves: { tackle: { p: 88 } }, init: 'notEvaluated' });
  assert.deepEqual(
    res3.problems.map(p => p.code),
    ['OVERLAY_INIT_NOT_FUNCTION'],
  );
  assert.deepEqual(strCalls, []);
});

test('createDex, freeze option, unknown root keys and dataPatch default paths', () => {
  const base = { ...BASE, meta: { build: 7 } };
  const dex = createDex(base, [{ moves: { tackle: { p: 90 } } }]);
  assert.equal(dex.moves.tackle.p, 90);
  assert.equal(dex.meta, base.meta);
  assert.equal(base.moves.tackle.p, 40);
  for (const table of ['pokemon', 'species', 'moves', 'types', 'growth', 'abilities']) assert.equal(typeof dex[table], 'object');

  const frozen = createDex(base, [{ moves: { tackle: { p: 91 } } }], { freeze: true });
  assert.equal(Object.isFrozen(frozen), true);
  assert.equal(Object.isFrozen(frozen.moves), true);
  assert.equal(Object.isFrozen(frozen.moves.tackle), true);
  assert.equal(Object.isFrozen(base.moves), false, 'base is not frozen');
  assert.equal(base.moves.tackle.p, 40);

  const none = applyDataPatch(BASE, undefined);
  assert.deepEqual(none.problems, []);
  assert.deepEqual(none.changed, []);
  assert.notEqual(none.dex, BASE);
  assert.equal(none.dex.moves, BASE.moves);
  assert.deepEqual(applyDataPatch(BASE, null).dex, BASE);
  assert.equal(applyDataPatch(BASE, undefined).digest, overlayDigest(BASE));
});

test('malformed overlays report coded problems, cap at 64 and never throw', () => {
  const codes = overlay => overlayProblems(applyOverlay(BASE, overlay));
  assert.equal(applyOverlay(BASE, null).problems[0].code, 'OVERLAY_BAD_SHAPE');
  assert.equal(applyOverlay(BASE, 'x').problems[0].code, 'OVERLAY_BAD_SHAPE');
  assert.equal(applyOverlay(BASE, []).problems[0].code, 'OVERLAY_BAD_SHAPE');
  assert.ok(codes({ v: 99, tables: {} }).some(p => p.code === 'OVERLAY_BAD_SHAPE'));
  assert.ok(codes({ tables: 'no' }).some(p => p.code === 'OVERLAY_BAD_SHAPE'));
  assert.ok(codes({ remove: 'moves.tackle' }).some(p => p.code === 'OVERLAY_BAD_SHAPE'));
  assert.ok(codes({ tables: { items: {} } }).some(p => p.code === 'OVERLAY_UNKNOWN_TABLE'));
  assert.ok(codes({ moves: 'bad' }).some(p => p.code === 'OVERLAY_BAD_PATCH'));
  assert.ok(codes({ moves: { $patch: 5 } }).some(p => p.code === 'OVERLAY_BAD_PATCH'));
  assert.ok(codes({ moves: { tackle: { p: () => 1 } } }).some(p => p.code === 'OVERLAY_BAD_PATCH'));
  assert.ok(codes({ moves: { 'bad id': { p: 1 } } }).some(p => p.code === 'OVERLAY_BAD_ID'));
  assert.ok(codes({ remove: ['nonsense'] }).some(p => p.code === 'OVERLAY_BAD_ID'));
  assert.ok(codes({ remove: ['items.potion'] }).some(p => p.code === 'OVERLAY_UNKNOWN_TABLE'));
  assert.ok(codes({ init: 'namedHook' }).some(p => p.code === 'OVERLAY_INIT_NOT_FUNCTION'));

  const many = { tables: {} };
  for (let i = 0; i < 90; i++) many.tables[`unknown${i}`] = {};
  const res = applyOverlay(BASE, many);
  assert.equal(res.problems.length, 64);
  assert.equal(res.problems[0].path.includes('tables.unknown0'), true);
  assert.equal(typeof res.digest, 'string');
  const p = overlayProblems(res);
  assert.equal(p.length, 64);
  assert.deepEqual(Object.keys(p[0]).sort(), ['code', 'message', 'path']);
});

test('trigger: daily/format dataPatch is visible in dex while a second world sees base values', () => {
  const patch = { id: 'daily-fire-nerf', tables: { moves: { tackle: { p: 25, t: 'fire' } } } };
  const w1 = applyDataPatch(BASE, patch);
  const w2 = applyDataPatch(BASE, undefined);
  assert.equal(w1.problems.length, 0);
  assert.equal(w1.dex.moves.tackle.p, 25);
  assert.equal(w1.dex.moves.tackle.t, 'fire');
  assert.equal(w2.dex.moves.tackle.p, 40);
  assert.equal(w2.dex.moves.tackle.t, 'normal');
  assert.equal(BASE.moves.tackle.p, 40);
  assert.notEqual(w1.digest, w2.digest);
  assert.equal(overlayDigest(w2.dex), overlayDigest(BASE));
});
