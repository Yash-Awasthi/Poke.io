// P3-A-2a: parity and exact-odds coverage for damage-preview model/intel helpers.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as model from '../shared/features/parts/damage-preview/model.js';
import * as intel from '../shared/features/parts/damage-preview/intel.js';
import { oddsFor } from '../shared/features/odds-card.js';

const MODEL_SRC = fs.readFileSync(new URL('../shared/features/parts/damage-preview/model.js', import.meta.url), 'utf8');
const INTEL_SRC = fs.readFileSync(new URL('../shared/features/parts/damage-preview/intel.js', import.meta.url), 'utf8');

function makeWorld() {
  const players = new Map();
  const world = {
    d: {
      moves: {
        bolt: { t: 'electric', c: 'special', pw: 40, acc: 100 },
        tackle: { t: 'normal', c: 'physical', pw: 40, acc: 95 },
        growl: { t: 'normal', c: 'status', pw: 0, acc: 100 },
      },
      pokemon: {},
      types: {},
    },
    players,
  };
  const p = { id: 1, team: 1, lvl: 10, x: 0, y: 0, hp: 50, mh: 50, moves: ['bolt', 'tackle', 'growl'] };
  const q = { id: 2, team: 2, lvl: 10, x: 10, y: 0, hp: 60, mh: 60, moves: ['tackle'] };
  players.set(p.id, p);
  players.set(q.id, q);
  return { world, p, q };
}

test('model keeps old exports and values', () => {
  assert.equal(model.RANGE, 520);
  assert.equal(model.SLOTS, 4);
  assert.equal(model.SCAN_CD, 1);
  assert.equal(model.MAX_PLAYERS, 6);
  assert.equal(model.MV_MAX, 20);
  assert.equal(model.TYPE_MAX, 8);
  assert.equal(model.MV_ROW_MAX, 24);
  assert.equal(model.TYPE_ROW_MAX, 10);
  assert.equal(model.STATUS_KIND, 0);
  assert.equal(model.PHYSICAL_KIND, 1);
  assert.equal(model.SPECIAL_KIND, 2);
  assert.deepEqual(model.BAND_WORDS, {
    2: 'super effective',
    1: 'effective',
    0: 'neutral',
    '-1': 'resisted',
    '-2': 'no effect',
  });
  assert.deepEqual(model.BAND_TAGS, { 2: 'x2+', 1: 'x1.5+', 0: 'x1', '-1': 'x0.5', '-2': 'x0' });
  assert.equal(model.MSG.none(), 'Scout: no threat in range.');
  assert.equal(model.MSG.cool(3), 'Scout: scanner cooling down (3s).');
  assert.equal(model.MSG.busy(), 'Scout: scanner busy right now.');
  assert.equal(model.MSG.scan('Foe', 5, 'bolt', 'x1', 'neutral'), 'Scout: Foe Lv5 — bolt x1 neutral.');
  assert.equal(model.MSG.scan('Lv5 target', 5, 'bolt', 'x1', 'neutral'), 'Scout: Lv5 target — bolt x1 neutral.');
  assert.equal(model.finite(3, 9), 3);
  assert.equal(model.finite(NaN, 9), 9);
  assert.equal(model.kindOf({ c: 'status' }), 0);
  assert.equal(model.kindOf({ c: 'physical' }), 1);
  assert.equal(model.kindOf({ c: 'special' }), 2);
  assert.equal(model.powerOf({ pw: 30 }), 30);
  assert.equal(model.powerOf({ p: 20 }), 20);
  assert.equal(model.powerOf({}), 0);
  assert.equal(model.bandOf(2), 2);
  assert.equal(model.bandOf(1.5), 1);
  assert.equal(model.bandOf(1), 0);
  assert.equal(model.bandOf(0), -2);
  assert.equal(model.bandOf(0.5), -1);
  assert.equal(model.effectiveness({}, { t: 'x' }, model.STATUS_KIND, []), 1);
});

test('model export set adds only the three odds helpers', () => {
  const oldKeys = [
    'RANGE',
    'SLOTS',
    'SCAN_CD',
    'MAX_PLAYERS',
    'MV_MAX',
    'TYPE_MAX',
    'MV_ROW_MAX',
    'TYPE_ROW_MAX',
    'STATUS_KIND',
    'PHYSICAL_KIND',
    'SPECIAL_KIND',
    'BAND_WORDS',
    'BAND_TAGS',
    'MSG',
    'finite',
    'sendText',
    'isHuman',
    'alive',
    'actor',
    'hostile',
    'nearestTarget',
    'targetTypes',
    'moveOf',
    'kindOf',
    'powerOf',
    'effectiveness',
    'bandOf',
  ];
  const want = oldKeys.concat(['ODDS_LABEL_MAX', 'pctInt', 'oddsTag']).sort();
  assert.deepEqual(Object.keys(model).sort(), want);
});

test('model pctInt clamps and rounds finite values only', () => {
  assert.equal(model.ODDS_LABEL_MAX, 12);
  assert.equal(model.pctInt(-40), 0);
  assert.equal(model.pctInt(0), 0);
  assert.equal(model.pctInt(49.5), 50);
  assert.equal(model.pctInt(100), 100);
  assert.equal(model.pctInt(150), 100);
  assert.equal(model.pctInt(NaN), 0);
  assert.equal(model.pctInt(Infinity), 0);
  assert.equal(model.pctInt(-Infinity), 0);
  assert.equal(model.pctInt('50'), 0);
  assert.equal(model.pctInt(undefined), 0);
  assert.equal(model.pctInt(null), 0);
});

test('model oddsTag thresholds and malformed inputs', () => {
  const base = [0, 'bolt', 'electric', 2, 40, 100, 100, 10, 10, 20, 0];
  assert.equal(model.oddsTag(base), '');
  assert.equal(model.oddsTag(base.map((v, i) => (i === 10 ? 50 : v))), 'KO');
  assert.equal(model.oddsTag(base.map((v, i) => (i === 10 ? 49 : v))), '');
  assert.equal(model.oddsTag(base.map((v, i) => (i === 7 ? 25 : v))), 'CR');
  assert.equal(model.oddsTag(base.map((v, i) => (i === 7 ? 24 : v))), '');
  assert.equal(model.oddsTag(base.map((v, i) => (i === 10 ? 80 : i === 7 ? 30 : v))), 'KO');
  assert.equal(model.oddsTag({ ko: 50, crit: 0 }), 'KO');
  assert.equal(model.oddsTag({ ko: 0, crit: 25 }), 'CR');
  assert.equal(model.oddsTag({ ko: 10, crit: 10 }), '');
  assert.equal(model.oddsTag({}), '');
  assert.equal(model.oddsTag({ ko: 'x', crit: NaN }), '');
  assert.equal(model.oddsTag(null), '');
  assert.equal(model.oddsTag(undefined), '');
  assert.equal(model.oddsTag(42), '');
  const proxy = new Proxy(
    {},
    {
      get() {
        throw new Error('boom');
      },
    },
  );
  assert.equal(model.oddsTag(proxy), '');
});

test('intel keeps old functions byte-identical for slotRows/bestRow/scanLine/snapshotRow', () => {
  const { world, p, q } = makeWorld();
  const rows = intel.slotRows(world, p, q);
  assert.deepEqual(rows, [
    [0, 'bolt', 'electric', 2, 40, 1, 0, 40],
    [1, 'tackle', 'normal', 1, 40, 1, 0, 40],
    [2, 'growl', 'normal', 0, 0, 1, 0, 0],
  ]);
  assert.deepEqual(intel.bestRow(rows), [0, 'bolt', 'electric', 2, 40, 1, 0, 40]);
  assert.equal(intel.bestRow([]), null);
  assert.equal(intel.scanLine(q, rows), 'Scout: Lv10 target — bolt x1 neutral.');
  const named = { id: 3, team: 2, lvl: 12, name: 'Foe', x: 5, y: 5, hp: 30, mh: 30 };
  assert.equal(intel.scanLine(named, rows), 'Scout: Foe Lv12 — bolt x1 neutral.');
  assert.deepEqual(intel.snapshotRow(world, p), {
    pid: 1,
    q: [2, 60, 60, 10],
    m: [
      [0, 'bolt', 'electric', 2, 40, 1, 0, 40],
      [1, 'tackle', 'normal', 1, 40, 1, 0, 40],
      [2, 'growl', 'normal', 0, 0, 1, 0, 0],
    ],
  });
  assert.deepEqual(
    intel.livingHumans(world).map(x => x.id),
    [1, 2],
  );
  assert.equal(intel.fmtCool(2.4), '2');
  assert.equal(intel.fmtCool(0.25), '0.3');
  assert.equal(intel.fmtCool(-1), '0.0');
  assert.equal(intel.busy({ over: true }, {}), true);
  assert.equal(intel.busy({ mode: 'br' }, {}), true);
  assert.equal(intel.busy({ mode: 'duel' }, { duel: true }), true);
  assert.equal(intel.busy({ mode: 'wild' }, { duel: false }), false);

  const solo = makeWorld();
  solo.world.players.delete(2);
  assert.equal(intel.snapshotRow(solo.world, solo.p), null);
  assert.deepEqual(intel.livingHumans({}), []);
});

test('intel export set adds only oddsSlotRows and oddsScanLine', () => {
  const oldKeys = ['slotRows', 'bestRow', 'busy', 'fmtCool', 'scanLine', 'livingHumans', 'snapshotRow'];
  assert.deepEqual(Object.keys(intel).sort(), oldKeys.concat(['oddsSlotRows', 'oddsScanLine']).sort());
});

test('oddsSlotRows maps oddsFor rows deterministically in slot order', () => {
  const { world, p, q } = makeWorld();
  const a = intel.oddsSlotRows(world, p, q);
  const b = intel.oddsSlotRows(world, p, q);
  assert.deepEqual(a, b);
  assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
  const expected = [];
  for (let i = 0; i < model.SLOTS; i++) {
    const r = oddsFor(world, p.id, q.id, i);
    if (!r) continue;
    expected.push([
      r.slot,
      String(r.mv).slice(0, model.MV_MAX),
      String(r.ty).slice(0, model.TYPE_MAX),
      r.kind,
      r.pw,
      model.pctInt(r.eff * 100),
      model.pctInt(r.hit),
      model.pctInt(r.crit),
      Math.max(0, Math.round(r.min)),
      Math.max(0, Math.round(r.max)),
      model.pctInt(r.ko),
    ]);
  }
  assert.deepEqual(a, expected);
  assert.equal(a.length, expected.length);
  assert.ok(a.length >= 1 && a.length <= model.SLOTS);
  for (let i = 0; i < a.length; i++) {
    assert.equal(a[i].length, 11);
    assert.equal(a[i][0], i);
  }
  assert.equal(a[0][1], 'bolt');
  assert.equal(a[0][2], 'electric');
  assert.equal(a[0][3], model.SPECIAL_KIND);
  assert.equal(a[0][5], 100);
  assert.equal(a[0][6], 100);
  assert.equal(a[2][3], model.STATUS_KIND);
});

test('oddsSlotRows skips missing slots and guards bad inputs without throwing', () => {
  const { world, p, q } = makeWorld();
  const short = makeWorld();
  short.p.moves = ['bolt'];
  const rows = intel.oddsSlotRows(short.world, short.p, short.q);
  assert.equal(rows.length, 1);
  assert.equal(rows[0][0], 0);
  assert.deepEqual(intel.oddsSlotRows(world, p, null), []);
  assert.deepEqual(intel.oddsSlotRows(world, p, {}), []);
  assert.deepEqual(intel.oddsSlotRows(world, p, { id: 99 }), []);
  assert.deepEqual(intel.oddsSlotRows(world, null, q), []);
  assert.deepEqual(intel.oddsSlotRows(world, { ...p, id: null }, q), []);
  assert.deepEqual(intel.oddsSlotRows(null, p, q), []);
  assert.deepEqual(intel.oddsSlotRows({}, p, q), []);
  assert.deepEqual(intel.oddsSlotRows({ players: null }, p, q), []);
  const deadA = makeWorld();
  deadA.p.dead = true;
  assert.deepEqual(intel.oddsSlotRows(deadA.world, deadA.p, deadA.q), []);
  const deadQ = makeWorld();
  deadQ.q.hp = 0;
  assert.deepEqual(intel.oddsSlotRows(deadQ.world, deadQ.p, deadQ.q), []);
  const deadQ2 = makeWorld();
  deadQ2.q.dead = true;
  assert.deepEqual(intel.oddsSlotRows(deadQ2.world, deadQ2.p, deadQ2.q), []);
  const bad = {
    players: {
      get() {
        throw new Error('boom');
      },
    },
    d: world.d,
  };
  assert.deepEqual(intel.oddsSlotRows(bad, p, q), []);
  let wrapped = 0;
  const getters = new Proxy(world, {
    get(t, k) {
      wrapped++;
      return t[k];
    },
  });
  assert.doesNotThrow(() => intel.oddsSlotRows(getters, p, q));
  assert.ok(wrapped > 0);
});

test('oddsSlotRows does not mutate players, target or world and draws no RNG', () => {
  const { world, p, q } = makeWorld();
  const pb = JSON.stringify(p);
  const qb = JSON.stringify(q);
  const wb = JSON.stringify(world);
  const realRandom = Math.random;
  Math.random = () => {
    throw new Error('rng drawn');
  };
  try {
    const rows = intel.oddsSlotRows(world, p, q);
    assert.ok(rows.length > 0);
    assert.ok(intel.oddsScanLine(q, rows[0]).startsWith('Scout exact: '));
  } finally {
    Math.random = realRandom;
  }
  assert.equal(JSON.stringify(p), pb);
  assert.equal(JSON.stringify(q), qb);
  assert.equal(JSON.stringify(world), wb);
});

test('oddsScanLine formats the exact deterministic sentence', () => {
  const row = [0, 'bolt', 'electric', 2, 40, 100, 98, 25, 10, 20, 50];
  assert.equal(intel.oddsScanLine({ name: 'Foe', lvl: 7 }, row), 'Scout exact: Foe Lv7 - bolt hit 98% crit 25% dmg 10-20 KO 50%.');
  assert.equal(intel.oddsScanLine({ name: '  Foe  ', lvl: 7 }, row), 'Scout exact: Foe Lv7 - bolt hit 98% crit 25% dmg 10-20 KO 50%.');
  assert.equal(intel.oddsScanLine({ lvl: 7 }, row), 'Scout exact: Lv7 target - bolt hit 98% crit 25% dmg 10-20 KO 50%.');
  assert.equal(intel.oddsScanLine(null, row), 'Scout exact: Lv1 target - bolt hit 98% crit 25% dmg 10-20 KO 50%.');
  assert.match(intel.oddsScanLine({ name: 'Foe', lvl: 150 }, row), /^Scout exact: Foe Lv100 - /);
  assert.match(intel.oddsScanLine({ name: 'Foe', lvl: 0 }, row), /^Scout exact: Foe Lv1 - /);
  assert.match(intel.oddsScanLine({ lvl: 150 }, row), /^Scout exact: Lv100 target - /);
  assert.match(intel.oddsScanLine({ lvl: 0 }, row), /^Scout exact: Lv1 target - /);
  assert.ok(intel.oddsScanLine({ name: 'Lv9 target', lvl: 9 }, row).startsWith('Scout exact: Lv9 target - '));
});

test('oddsScanLine truncates moves, sanitizes newlines, rounds fields and caps length', () => {
  const row = [0, 'x'.repeat(40), 'electric', 2, 40, 100, 50.6, 25.4, 3.6, 9.2, 49.6];
  const text = intel.oddsScanLine({ name: 'A\nB', lvl: 5 }, row);
  assert.equal(text, `Scout exact: A B Lv5 - ${'x'.repeat(20)} hit 51% crit 25% dmg 4-9 KO 50%.`);
  assert.ok(!text.includes('\n'));
  assert.ok(!text.includes('\r'));
  const long = intel.oddsScanLine({ name: 'n'.repeat(300), lvl: 100 }, row);
  assert.ok(long.length <= 160);
  assert.ok(!long.includes('\n'));
  const neg = intel.oddsScanLine({ name: 'Foe', lvl: 5 }, [0, 'bolt', 'electric', 2, 40, 100, 100, 0, -5, -2, 0]);
  assert.equal(neg, 'Scout exact: Foe Lv5 - bolt hit 100% crit 0% dmg 0-0 KO 0%.');
});

test('oddsScanLine returns empty string on malformed rows', () => {
  const good = [0, 'bolt', 'electric', 2, 40, 100, 98, 25, 10, 20, 50];
  const q = { name: 'Foe', lvl: 5 };
  assert.equal(intel.oddsScanLine(q, null), '');
  assert.equal(intel.oddsScanLine(q, undefined), '');
  assert.equal(intel.oddsScanLine(q, []), '');
  assert.equal(intel.oddsScanLine(q, good.slice(0, 10)), '');
  assert.equal(intel.oddsScanLine(q, 'not-a-row'), '');
  for (const idx of [6, 7, 8, 9, 10]) {
    const nan = good.slice();
    nan[idx] = NaN;
    assert.equal(intel.oddsScanLine(q, nan), '');
    const inf = good.slice();
    inf[idx] = Infinity;
    assert.equal(intel.oddsScanLine(q, inf), '');
    const str = good.slice();
    str[idx] = '5';
    assert.equal(intel.oddsScanLine(q, str), '');
    const undef = good.slice();
    undef[idx] = undefined;
    assert.equal(intel.oddsScanLine(q, undef), '');
  }
  const proxy = new Proxy([], {
    get() {
      throw new Error('boom');
    },
  });
  assert.equal(intel.oddsScanLine(q, proxy), '');
});

test('imports stay acyclic and sources use no RNG, Date or DOM', () => {
  assert.equal(model.oddsFor, undefined);
  assert.doesNotMatch(MODEL_SRC, /odds-card/);
  assert.doesNotMatch(MODEL_SRC, /intel\.js/);
  assert.doesNotMatch(MODEL_SRC, /from\s+['"][^'"]*odds-card/);
  assert.match(INTEL_SRC, /import\s*\{\s*oddsFor\s*\}\s*from\s*'\.\.\/\.\.\/odds-card\.js';/);
  const both = MODEL_SRC + '\n' + INTEL_SRC;
  assert.doesNotMatch(both, /Math\.random/);
  assert.doesNotMatch(both, /\bDate\b/);
  assert.doesNotMatch(both, /\bdocument\b/);
  assert.doesNotMatch(both, /\bwindow\b/);
  const modelImports = MODEL_SRC.match(/^import .*$/gm) || [];
  assert.equal(modelImports.length, 2);
  for (const line of modelImports) assert.match(line, /rules\.js/);
});
