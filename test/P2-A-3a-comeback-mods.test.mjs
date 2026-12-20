import test from 'node:test';
import assert from 'node:assert/strict';
import { busEmit } from '../shared/event-bus.js';
import comeback, { COME, init, input, snapshot, modsFor } from '../shared/features/comeback-mods.js';
import hitExplain, { init as initExplain, traceFor } from '../shared/features/hit-explain.js';

function mkWorld(opts = {}) {
  const w = {
    players: new Map(),
    opts: { ...opts },
    time: 2.5,
    randCalls: 0,
    rand() {
      w.randCalls++;
      return 0.5;
    },
  };
  return w;
}

function addHuman(w, id, x, y, hp = 100, mh = 100, face = 0) {
  const p = { id, x, y, r: 10, hp, mh, face, dead: false };
  w.players.set(id, p);
  return p;
}

function addWild(w, id, x, y, face = 0, extra = {}) {
  const p = { id, x, y, r: 12, hp: 99999, mh: 99999, face, dead: false, wild: true, ...extra };
  w.players.set(id, p);
  return p;
}

function dmg(a, q, v = 100, tr) {
  const p = { a, q, v, e: 1, c: 0 };
  if (tr !== undefined) p.tr = tr;
  return p;
}

function hit(w, payload) {
  const res = busEmit(w, 'dmg', payload);
  const out = res && res.payload ? res.payload : payload;
  return { res, out };
}

test('neutral full-HP front mid-range hit returns undefined and leaves payload/trace untouched', () => {
  const w = mkWorld();
  init(w);
  addHuman(w, 1, 0, 0, 100, 100);
  addWild(w, 2, 200, 0, Math.PI);
  const tr = [
    ['stab', 1],
    ['eff', 1],
  ];
  const p = dmg(1, 2, 40, tr);
  const { out } = hit(w, p);
  assert.equal(out.v, 40);
  assert.equal(out.tr, tr);
  assert.equal(tr.length, 2);
  assert.equal(
    tr.some(r => r[0] === 'comeback'),
    false,
  );
  assert.equal(snapshot(w), undefined);
  assert.equal(modsFor(w, 1), null);
});

test('HP deficit alone scales damage to the full hpMax at or below hpRef', () => {
  const w = mkWorld();
  init(w);
  addHuman(w, 1, 0, 0, 25, 100);
  addWild(w, 2, 200, 0, Math.PI);
  const p = dmg(1, 2, 100, [['stab', 1]]);
  const { out } = hit(w, p);
  assert.equal(out.v, 118);
  assert.deepEqual(out.tr, [
    ['stab', 1],
    ['comeback', 1.18],
  ]);
  assert.equal(p.v, 100);
  assert.equal(snapshot(w).p['1'][3], 118);
  assert.deepEqual(snapshot(w).p['1'], [75, 0, 0, 118]);
});

test('HP deficit is partial between hpRef and full HP and zero at full HP', () => {
  const w = mkWorld();
  init(w);
  addHuman(w, 1, 0, 0, 50, 100);
  addWild(w, 2, 200, 0, Math.PI);
  const { out } = hit(w, dmg(1, 2, 100));
  // deficit 0.5 -> 0.18 * min(1, 0.5 / 0.75) = 0.12
  assert.equal(out.v, 112);
  assert.deepEqual(out.tr, [['comeback', 1.12]]);
});

test('flank alone adds COME.flank when the attacker is behind the target', () => {
  const w = mkWorld();
  init(w);
  addHuman(w, 1, 0, 0, 100, 100);
  addWild(w, 2, 200, 0, 0); // faces +x, attacker lies at -x
  const { out } = hit(w, dmg(1, 2, 100, [['stab', 1]]));
  assert.equal(out.v, 108);
  assert.deepEqual(out.tr[out.tr.length - 1], ['comeback', 1.08]);
});

test('flank falls back to q.aim when q.face is not finite', () => {
  const w = mkWorld();
  init(w);
  addHuman(w, 1, 0, 0, 100, 100);
  addWild(w, 2, 200, 0, undefined, { face: undefined, aim: 0 });
  const { out } = hit(w, dmg(1, 2, 100));
  assert.equal(out.v, 108);
});

test('close and far distance bands apply only at or beyond their thresholds', () => {
  const cases = [
    [110, 105],
    [110.5, 100],
    [320, 92],
    [319.5, 100],
  ];
  for (const [dx, expected] of cases) {
    const w = mkWorld();
    init(w);
    addHuman(w, 1, 0, 0, 100, 100);
    addWild(w, 2, dx, 0, Math.PI); // facing attacker: front, no flank
    const { out } = hit(w, dmg(1, 2, 100, [['stab', 1]]));
    assert.equal(out.v, expected, `dx=${dx}`);
  }
});

test('combined modifiers clamp to mulMax and round the replacement damage >= 1', () => {
  const w = mkWorld();
  init(w);
  addHuman(w, 1, 0, 0, 10, 100);
  addWild(w, 2, 50, 0, 0); // behind + close + full hp deficit bonus: 1.31 -> 1.3
  const { out } = hit(w, dmg(1, 2, 100, [['stab', 1]]));
  assert.equal(out.v, 130);
  assert.deepEqual(out.tr[out.tr.length - 1], ['comeback', 1.3]);
  assert.equal(COME.mulMax, 1.3);

  const w2 = mkWorld();
  init(w2);
  addHuman(w2, 1, 0, 0, 100, 100);
  addWild(w2, 2, 400, 0, Math.PI);
  const low = hit(w2, dmg(1, 2, 1, [])).out;
  assert.equal(low.v, 1);
  assert.ok(low.v >= 1);

  const rounded = hit(w2, dmg(1, 2, 37, [])).out;
  // far alone: 1 - 0.08 = 0.92 -> 37 * 0.92 = 34.04 -> 34
  assert.equal(rounded.v, 34);
});

test('min clamp bound keeps every computed mul >= mulMin', () => {
  const w = mkWorld();
  init(w);
  addHuman(w, 1, 0, 0, 100, 100);
  addWild(w, 2, 400, 0, Math.PI);
  const { out } = hit(w, dmg(1, 2, 100));
  assert.equal(out.tr[out.tr.length - 1][1], 0.92);
  assert.ok(0.92 >= COME.mulMin);
});

test('payload and payload.tr are never mutated; frozen input is safe', () => {
  const w = mkWorld();
  init(w);
  addHuman(w, 1, 0, 0, 25, 100);
  addWild(w, 2, 200, 0, Math.PI);
  const tr = Object.freeze([Object.freeze(['stab', 1])]);
  const p = Object.freeze({ a: 1, q: 2, v: 100, e: 1, c: 0, tr });
  const { out } = hit(w, p);
  assert.notEqual(out, p);
  assert.notEqual(out.tr, tr);
  assert.equal(out.v, 118);
  assert.equal(p.v, 100);
  assert.equal(tr.length, 1);
  assert.deepEqual(out.tr, [
    ['stab', 1],
    ['comeback', 1.18],
  ]);
});

test('trace rows append, preserve prior rows and cap at COME.traceMax', () => {
  const w = mkWorld();
  init(w);
  addHuman(w, 1, 0, 0, 25, 100);
  addWild(w, 2, 200, 0, Math.PI);
  const eleven = Array.from({ length: 11 }, (_, i) => ['r' + i, i]);
  const a = hit(w, dmg(1, 2, 100, eleven)).out;
  assert.equal(a.tr.length, 12);
  assert.equal(a.tr[0][0], 'r0');
  assert.deepEqual(a.tr[11], ['comeback', 1.18]);

  const twelve = Array.from({ length: 12 }, (_, i) => ['r' + i, i]);
  const b = hit(w, dmg(1, 2, 100, twelve)).out;
  assert.equal(b.tr.length, 12);
  assert.equal(b.tr[0][0], 'r1');
  assert.deepEqual(b.tr[11], ['comeback', 1.18]);
  assert.equal(twelve.length, 12);

  const noTr = hit(w, dmg(1, 2, 100)).out;
  assert.deepEqual(noTr.tr, [['comeback', 1.18]]);
  assert.equal(COME.traceMax, 12);
});

test('input off bypasses all future hits but keeps rows; input on restores; world.opts default on', () => {
  const w = mkWorld();
  init(w);
  const h = addHuman(w, 1, 0, 0, 10, 100);
  addWild(w, 2, 50, 0, 0);
  hit(w, dmg(1, 2, 100, [['stab', 1]]));
  assert.equal(snapshot(w).on, 1);

  input(w, h, { f: 'comeback-mods', op: 'off' });
  assert.equal(w.opts.comebackMods, false);
  const tr = [['stab', 1]];
  const p = dmg(1, 2, 100, tr);
  const off = hit(w, p).out;
  assert.equal(off.v, 100);
  assert.equal(off.tr, tr);
  assert.deepEqual(snapshot(w), { on: 0, p: { 1: [90, 10, 1, 130] } });

  input(w, h, { f: 'comeback-mods', op: 'on' });
  const on = hit(w, dmg(1, 2, 100, [['stab', 1]])).out;
  assert.equal(on.v, 130);
  assert.equal(snapshot(w).on, 1);

  // Invalid input is ignored.
  const wild = w.players.get(2);
  input(w, wild, { f: 'comeback-mods', op: 'off' });
  assert.equal(w.opts.comebackMods, undefined);
  input(w, h, { f: 'comeback-mods', op: 'bogus' });
  assert.equal(w.opts.comebackMods, undefined);
  input(w, h, { f: 'other', op: 'off' });
  assert.equal(w.opts.comebackMods, undefined);

  // Off from the start with no rows yields no snapshot fragment.
  const wOff = mkWorld({ comebackMods: false });
  init(wOff);
  addHuman(wOff, 1, 0, 0, 10, 100);
  addWild(wOff, 2, 50, 0, 0);
  const fresh = dmg(1, 2, 100, [['stab', 1]]);
  const freshOut = hit(wOff, fresh).out;
  assert.equal(freshOut.v, 100);
  assert.equal(freshOut.tr, fresh.tr);
  assert.equal(snapshot(wOff), undefined);
});

test('feature draws no RNG, Math.random or Date calls', () => {
  const w = mkWorld();
  init(w);
  addHuman(w, 1, 0, 0, 10, 100);
  addWild(w, 2, 50, 0, 0);
  const origRandom = Math.random;
  const OrigDate = globalThis.Date;
  let randCalls = 0;
  let dateCalls = 0;
  Math.random = () => {
    randCalls++;
    return origRandom();
  };
  globalThis.Date = class extends OrigDate {
    constructor(...args) {
      dateCalls++;
      super(...args);
    }
    static now() {
      dateCalls++;
      return OrigDate.now();
    }
  };
  try {
    hit(w, dmg(1, 2, 100, [['stab', 1]]));
    hit(w, dmg(1, 2, 100, [['stab', 1]]));
    snapshot(w);
    modsFor(w, 1);
    input(w, w.players.get(1), { f: 'comeback-mods', op: 'off' });
    hit(w, dmg(1, 2, 100, [['stab', 1]]));
  } finally {
    Math.random = origRandom;
    globalThis.Date = OrigDate;
  }
  assert.equal(randCalls, 0);
  assert.equal(dateCalls, 0);
  assert.equal(w.randCalls, 0);
});

test('snapshot caps at 6 humans ordered by numeric id and stays under 2 KB', () => {
  const w = mkWorld();
  init(w);
  addWild(w, 99, 0, 200, -Math.PI / 2);
  for (let id = 1; id <= 8; id++) addHuman(w, id, 0, 0, 50, 100, 0);
  // Hit with ids out of order; id 1 stays neutral so it has no row.
  for (const id of [8, 7, 6, 5, 4, 3, 2]) hit(w, dmg(id, 99, 100, []));
  const snap = snapshot(w);
  assert.deepEqual(Object.keys(snap.p), ['2', '3', '4', '5', '6', '7']);
  assert.equal(snap.on, 1);
  assert.deepEqual(snap.p['2'], [50, 0, 0, 112]);
  assert.equal(snap.p['8'], undefined);
  assert.ok(JSON.stringify(snap).length <= 2048);

  // Fresh world without hits returns undefined.
  const empty = mkWorld();
  init(empty);
  addHuman(empty, 1, 0, 0, 100, 100);
  assert.equal(snapshot(empty), undefined);
});

test('modsFor returns a frozen copy and null for unknown or invalid worlds/ids', () => {
  const w = mkWorld();
  init(w);
  addHuman(w, 1, 0, 0, 10, 100);
  addWild(w, 2, 50, 0, 0);
  hit(w, dmg(1, 2, 100));
  const m = modsFor(w, 1);
  assert.ok(Object.isFrozen(m));
  assert.deepEqual(m, { hp: 90, flank: 10, band: 1, mul: 1.3 });
  const m2 = modsFor(w, 1);
  assert.notEqual(m, m2);
  assert.deepEqual(m2, m);
  assert.equal(modsFor(w, 2), null);
  assert.equal(modsFor(w, 999), null);
  assert.equal(modsFor(w, null), null);
  assert.equal(modsFor(null, 1), null);
  const noState = { players: new Map(), opts: {} };
  assert.equal(modsFor(noState, 1), null);
});

test('two worlds are isolated for listeners, rows and toggles', () => {
  const a = mkWorld();
  const b = mkWorld();
  init(a);
  init(b);
  for (const w of [a, b]) {
    addHuman(w, 1, 0, 0, 10, 100);
    addWild(w, 2, 50, 0, 0);
  }
  hit(a, dmg(1, 2, 100, [['stab', 1]]));
  assert.equal(snapshot(a).on, 1);
  assert.equal(snapshot(b), undefined);
  assert.equal(modsFor(b, 1), null);
  assert.equal(hit(b, dmg(1, 2, 100, [['stab', 1]])).out.v, 130);
  assert.deepEqual(snapshot(b).p['1'], [90, 10, 1, 130]);

  input(a, a.players.get(1), { f: 'comeback-mods', op: 'off' });
  assert.equal(hit(a, dmg(1, 2, 100)).out.v, 100);
  assert.equal(hit(b, dmg(1, 2, 100)).out.v, 130);
  assert.equal(snapshot(a).on, 0);
  assert.equal(snapshot(b).on, 1);
});

test('missing entities, self-hits, dead actors and non-finite values are ignored', () => {
  const w = mkWorld();
  init(w);
  const h = addHuman(w, 1, 0, 0, 10, 100);
  const t = addWild(w, 2, 50, 0, 0);
  const tr = [['stab', 1]];
  const payloads = [
    dmg(404, 2, 100, tr),
    dmg(1, 405, 100, tr),
    dmg(1, 1, 100, tr),
    dmg(1, 2, 0, tr),
    dmg(1, 2, -5, tr),
    dmg(1, 2, NaN, tr),
    dmg(1, 2, Infinity, tr),
    dmg(1, 2, '100', tr),
    { a: NaN, q: 2, v: 100, tr },
  ];
  for (const p of payloads) {
    const { out } = hit(w, p);
    assert.equal(out.v, p.v);
    assert.equal(out.tr, p.tr);
  }
  assert.equal(snapshot(w), undefined);

  h.dead = true;
  assert.equal(hit(w, dmg(1, 2, 100, tr)).out.v, 100);
  h.dead = false;

  t.dead = true;
  assert.equal(hit(w, dmg(1, 2, 100, tr)).out.v, 100);
  t.dead = false;

  h.mh = 0;
  assert.equal(hit(w, dmg(1, 2, 100, tr)).out.v, 100);
  h.mh = 100;

  h.r = 0;
  assert.equal(hit(w, dmg(1, 2, 100, tr)).out.v, 100);
  h.r = 10;

  t.x = NaN;
  assert.equal(hit(w, dmg(1, 2, 100, tr)).out.v, 100);
  t.x = 50;
  assert.equal(snapshot(w), undefined);

  // A valid hit still works after the rejected ones.
  assert.equal(hit(w, dmg(1, 2, 100, tr)).out.v, 130);
});

test('wild attackers are modified but excluded from the human snapshot', () => {
  const w = mkWorld();
  init(w);
  addHuman(w, 1, 50, 0, 100, 100, 0);
  addWild(w, 2, 0, 0, 0, { hp: 10, mh: 100 });
  const { out } = hit(w, dmg(2, 1, 100, [['stab', 1]]));
  assert.equal(out.v, 130);
  assert.equal(snapshot(w), undefined);
  assert.deepEqual(modsFor(w, 2), { hp: 90, flank: 10, band: 1, mul: 1.3 });
});

test('hit-explain late listener stores the relayed damage and the comeback trace row', () => {
  const w = mkWorld();
  init(w);
  initExplain(w);
  addHuman(w, 1, 0, 0, 10, 100);
  addWild(w, 2, 50, 0, 0);
  const { out } = hit(
    w,
    dmg(1, 2, 100, [
      ['stab', 1],
      ['eff', 1],
    ]),
  );
  assert.equal(out.v, 130);
  const trace = traceFor(w, 2);
  assert.ok(trace);
  assert.equal(trace.v, 130);
  assert.equal(trace.a, 1);
  assert.equal(trace.q, 2);
  assert.deepEqual(trace.rows[trace.rows.length - 1], ['comeback', 1.3]);
  assert.equal(trace.rows.length, 3);
  assert.equal(Object.isFrozen(trace), true);
  assert.equal(hitExplain.id, 'hit-explain');
});

test('default export exposes the feature registry shape', () => {
  assert.equal(comeback.id, 'comeback-mods');
  assert.equal(comeback.on, true);
  assert.equal(typeof comeback.init, 'function');
  assert.equal(typeof comeback.input, 'function');
  assert.equal(typeof comeback.snapshot, 'function');
  assert.equal(Object.isFrozen(COME), true);
});
