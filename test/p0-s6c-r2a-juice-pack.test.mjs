import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as mod from '../shared/features/juice-pack.js';

// Pre-split baseline (shared/features/juice-pack.js, 127 lines with trailing newline).
const ORIG = `// Juice pack simulation: hit-stop, heavy-hit knockback accent, pickup magnet and burst flag.
const CELL = 512;
const KEYS = Object.freeze(['hs', 'kb', 'mg', 'lv']);
const MAGNET_R = 110;
const MAGNET_HOLD = 14;
const MAGNET_SPEED = 190;
const SCAN_CAP = 64;

const S = new WeakMap();

function defaults() {
  return { hs: true, kb: true, mg: true, lv: true };
}

function isObject(v) {
  return (typeof v === 'object' && v !== null) || typeof v === 'function';
}

function stateOf(world, create = true) {
  if (!isObject(world)) return defaults();
  let st = S.get(world);
  if (!st && create) {
    st = defaults();
    S.set(world, st);
  }
  return st || defaults();
}

function cellKey(x, y) {
  return ((x / CELL) | 0) * 1000 + ((y / CELL) | 0);
}

function round2(v) {
  return Math.round(v * 100) / 100;
}

export function init(world) {
  if (!isObject(world)) return;
  S.set(world, defaults());
}

export function input(world, p, msg) {
  try {
    if (!isObject(world) || !isObject(msg) || msg.op !== 'set') return;
    const st = stateOf(world);
    for (const k of KEYS) {
      if (typeof msg[k] === 'boolean') st[k] = msg[k];
    }
  } catch {}
}

export function onEvent(world, ev) {
  if (!ev || ev.k !== 'dmg' || !(ev.v > 0)) return;
  if (!(ev.c === 1 || ev.e > 1)) return;
  if (!isObject(world) || !world.players || typeof world.players.get !== 'function') return;

  const q = world.players.get(ev.id);
  if (!q || q.dead) return;
  const a = world.players.get(ev.by);
  const st = stateOf(world);

  if (st.hs) {
    if (!(q.stun > 0.1)) q.stun = Math.max(q.stun || 0, 0.065);
    if (a && !a.dead && !(a.stun > 0.1)) a.stun = Math.max(a.stun || 0, 0.05);
  }

  if (st.kb && a && !a.dead && q.A?.anchor !== true) {
    const angle = Math.atan2(q.y - a.y, q.x - a.x);
    const mag = 70 * Math.max(0.2, Math.min(1.4, 4 / Math.sqrt(q.kg || 4)));
    q.kx = (q.kx || 0) + Math.cos(angle) * mag;
    q.ky = (q.ky || 0) + Math.sin(angle) * mag;
  }
}

export function playerTick(world, p, dt) {
  if (!isObject(world) || !p) return;
  const st = stateOf(world);
  if (!st.mg || p.dead || p.bot || p.wild || p.npc) return;
  if (typeof world.orbsNear !== 'function') return;
  if (!world.orbs || typeof world.orbs.has !== 'function') return;
  if (!world.og || typeof world.og.get !== 'function' || typeof world.og.set !== 'function') return;

  const hold = (Number.isFinite(p.r) ? p.r : 4) + MAGNET_HOLD;
  const maxStep = MAGNET_SPEED * Math.max(0, Number.isFinite(dt) ? dt : 0);
  const near = world.orbsNear(p.x, p.y, MAGNET_R);
  if (!near || typeof near[Symbol.iterator] !== 'function') return;

  const done = new Set();
  let scanned = 0;
  for (const o of near) {
    if (++scanned > SCAN_CAP) break;
    if (!o || done.has(o) || !Number.isFinite(o.x) || !Number.isFinite(o.y)) continue;
    if (!world.orbs.has(o.id)) continue;
    done.add(o);

    const d = Math.hypot(o.x - p.x, o.y - p.y);
    if (!(d > hold && d <= MAGNET_R)) continue;
    const step = Math.min(d - hold, maxStep);
    if (!(step > 0)) continue;

    const ux = (p.x - o.x) / d;
    const uy = (p.y - o.y) / d;
    o.x = round2(o.x + ux * step);
    o.y = round2(o.y + uy * step);

    const nk = cellKey(o.x, o.y);
    if (nk !== o.ck) {
      const old = world.og.get(o.ck);
      if (old && typeof old.delete === 'function') old.delete(o);
      let next = world.og.get(nk);
      if (!next) {
        next = new Set();
        world.og.set(nk, next);
      }
      next.add(o);
      o.ck = nk;
    }
  }
}

export function snapshot(world, p) {
  const st = stateOf(world, false);
  return { s: [st.hs ? 1 : 0, st.kb ? 1 : 0, st.mg ? 1 : 0, st.lv ? 1 : 0] };
}

export default { id: 'juice-pack', on: true, init, playerTick, input, snapshot, onEvent };
`;

const old = new Function(ORIG.replace(/^export default .*$/m, '').replace(/^export /gm, '') + '\nreturn { init, input, onEvent, playerTick, snapshot };')();
const read = rel => readFileSync(new URL(rel, import.meta.url), 'utf8');
const parentSrc = read('../shared/features/juice-pack.js');
const impactSrc = read('../shared/features/parts/juice-pack/impact.js');
const magnetSrc = read('../shared/features/parts/juice-pack/magnet.js');
const parentNoImports = parentSrc.replace(/^import .*\n/gm, '');
const lines = ORIG.split('\n');
const block = (a, b) => lines.slice(a - 1, b).join('\n');

test('old lines partition into 1-50 / 52-73 / 75-119 / 121-127 ownership', () => {
  assert.equal(lines.length, 127);
  let cursor = 0;
  for (const [a, b] of [
    [1, 50],
    [52, 73],
    [75, 119],
    [121, 127],
  ]) {
    assert.ok(lines.slice(cursor, a - 1).every(l => l === ''));
    cursor = b;
  }
  assert.ok(lines.slice(cursor).every(l => l === '') && lines[50] === '' && lines[73] === '' && lines[119] === '');
  assert.ok(parentNoImports.startsWith(`${block(1, 50)}\n`) && parentNoImports.includes(block(121, 127)));
  // P2-H #33: the impact part keeps the legacy stun/kb lines and adds the impact-stop compose seam.
  assert.ok(
    impactSrc.includes('export function impactOnEvent') && impactSrc.includes('impactStopRequest') && magnetSrc.replace('    if (world.handsFull?.(p, o)) continue;\n', '').includes(block(76, 119)),
  );
  assert.ok(!parentSrc.includes('world.players.get') && !parentSrc.includes('orbsNear'));
  assert.ok(impactSrc.includes('Math.atan2') && !impactSrc.includes('orbsNear'));
  assert.ok(magnetSrc.includes('world.og.set') && !magnetSrc.includes('Math.atan2'));
  assert.ok(!/^\s*import\s/m.test(magnetSrc) && !magnetSrc.includes('WeakMap') && !magnetSrc.includes('juice-pack.js'));
  assert.ok(!impactSrc.includes('WeakMap') && !impactSrc.includes('juice-pack.js'));
  assert.match(parentSrc, /from '\.\/parts\/juice-pack\/impact\.js'/);
  assert.match(parentSrc, /from '\.\/parts\/juice-pack\/magnet\.js'/);
  assert.equal((parentSrc.match(/new WeakMap/g) || []).length, 1);
});

test('parent keeps 5 named exports and default metadata/hooks', () => {
  const names = Object.keys(mod)
    .filter(k => k !== 'default')
    .sort();
  assert.deepEqual(names, ['init', 'input', 'onEvent', 'playerTick', 'snapshot']);
  assert.equal((parentSrc.match(/^export (?:function|const|\{)/gm) || []).length, 5);
  assert.deepEqual([mod.default.id, mod.default.on], ['juice-pack', true]);
  assert.deepEqual(Object.keys(mod.default), ['id', 'on', 'init', 'playerTick', 'input', 'snapshot', 'onEvent']);
  for (const k of names) assert.equal(mod.default[k], mod[k]);
});

function playInput(impl) {
  const w = {};
  impl.init(w);
  const out = [impl.snapshot(w)];
  for (const m of [
    { f: 'juice-pack', op: 'set', lv: false },
    { op: 'set', hs: false, kb: false, mg: false },
    { op: 'toggle', hs: true, kb: true, mg: true, lv: true },
    { op: 'set', hs: 'true', kb: 0, mg: null, lv: 1, zz: true },
    { op: 'set', hs: true, lv: true },
    null,
    { op: 'set', kb: true },
  ]) {
    impl.input(w, null, m);
    out.push(impl.snapshot(w));
  }
  impl.input(null, null, { op: 'set', hs: false });
  impl.input(w, null, undefined);
  return { out, snap: impl.snapshot(w), nonObj: impl.snapshot(7) };
}

test('input {op:set} toggles boolean keys only; snapshot keeps {s:[hs,kb,mg,lv]}', () => {
  const cur = playInput(mod);
  assert.deepEqual(cur, playInput(old));
  assert.deepEqual(cur.out, [{ s: [1, 1, 1, 1] }, { s: [1, 1, 1, 0] }, { s: [0, 0, 0, 0] }, { s: [0, 0, 0, 0] }, { s: [0, 0, 0, 0] }, { s: [1, 0, 0, 1] }, { s: [1, 0, 0, 1] }, { s: [1, 1, 0, 1] }]);
  assert.deepEqual(Object.keys(cur.snap), ['s']);
  assert.deepEqual(cur.nonObj, { s: [1, 1, 1, 1] });
  const w = {};
  mod.input(w, null, { op: 'set', hs: false });
  assert.deepEqual(mod.snapshot(w), { s: [0, 1, 1, 1] });
  mod.init(w);
  assert.deepEqual(mod.snapshot(w), { s: [1, 1, 1, 1] });
});

function runEvent(impl, ev, setup, msgs = []) {
  const a = { id: 'a', x: 100, y: 100 };
  const q = { id: 'q', x: 200, y: 100, kg: 4 };
  const w = {
    players: new Map([
      ['a', a],
      ['q', q],
    ]),
    a,
    q,
  };
  impl.init(w);
  for (const m of msgs) impl.input(w, null, m);
  if (setup) setup(w);
  impl.onEvent(w, ev);
  return { a: [w.a.stun, !!w.a.dead], q: [w.q.stun, w.q.kx, w.q.ky, !!w.q.dead] };
}

const HIT = { k: 'dmg', v: 12, c: 1, by: 'a', id: 'q' };

test('dmg-event hitstop/knockback behavior and parity', () => {
  const hit = runEvent(mod, HIT);
  assert.deepEqual(hit, runEvent(old, HIT));
  assert.deepEqual(hit, { a: [0.05, false], q: [0.065, 98, 0, false] });
  const diag = { ...HIT, c: 2, e: 2 };
  const d = runEvent(mod, diag, w => {
    w.q.y = 140;
  });
  assert.deepEqual(
    d,
    runEvent(old, diag, w => {
      w.q.y = 140;
    }),
  );
  assert.ok(d.q[1] > 0 && d.q[2] > 0 && d.q[0] === 0.065);
  const cases = [
    [{ ...HIT, v: 0 }, null, []],
    [{ ...HIT, k: 'heal' }, null, []],
    [{ ...HIT, c: 2, e: 1 }, null, []],
    [
      HIT,
      w => {
        w.q.dead = true;
      },
      [],
    ],
    [
      HIT,
      w => {
        w.q.stun = 0.2;
      },
      [],
    ],
    [
      HIT,
      w => {
        w.q.A = { anchor: true };
      },
      [],
    ],
    [
      HIT,
      w => {
        w.a.dead = true;
      },
      [],
    ],
    [HIT, null, [{ op: 'set', hs: false }]],
    [HIT, null, [{ op: 'set', kb: false }]],
    [HIT, null, [{ op: 'set', hs: false, kb: false, mg: false, lv: false }]],
    [null, null, []],
  ];
  for (const [ev, setup, msgs] of cases) assert.deepEqual(runEvent(mod, ev, setup, msgs), runEvent(old, ev, setup, msgs));
  const hsOff = runEvent(mod, HIT, null, [{ op: 'set', hs: false }]);
  assert.deepEqual([hsOff.a[0], hsOff.q[0], hsOff.q[1]], [undefined, undefined, 98]);
  const kbOff = runEvent(mod, HIT, null, [{ op: 'set', kb: false }]);
  assert.deepEqual([kbOff.q[0], kbOff.q[1], kbOff.q[2]], [0.065, undefined, undefined]);
  assert.equal(
    runEvent(mod, HIT, w => {
      w.q.stun = 0.2;
    }).q[0],
    0.2,
  );
  mod.onEvent(null, HIT);
  mod.onEvent({}, HIT);
  mod.onEvent({ players: new Map() }, HIT);
});

const cellOf = (x, y) => ((x / 512) | 0) * 1000 + ((y / 512) | 0);

function runMagnet(impl, setup, dt = 0.2) {
  const w = {
    p: { x: 470, y: 100, r: 4 },
    orbs: new Map(),
    og: new Map(),
    near: [],
    orbsNear() {
      return this.near;
    },
  };
  impl.init(w);
  setup(w, impl);
  impl.playerTick(w, w.p, dt);
  return w;
}
function addOrb(w, id, x, y) {
  const o = { id, x, y, ck: cellOf(x, y) };
  w.orbs.set(id, o);
  if (!w.og.get(o.ck)) w.og.set(o.ck, new Set());
  w.og.get(o.ck).add(o);
  w.near.push(o);
  return o;
}
const orbState = w => ({
  orbs: w.orbs && typeof w.orbs.values === 'function' ? [...w.orbs.values()].map(o => [o.id, o.x, o.y, o.ck]) : null,
  grid: w.og && typeof w.og.entries === 'function' ? [...w.og.entries()].map(([k, s]) => [k, [...s].map(o => o.id)]).sort((a, b) => a[0] - b[0]) : null,
});
function parityMag(setup, dt) {
  const a = runMagnet(old, setup, dt);
  const b = runMagnet(mod, setup, dt);
  assert.deepEqual(orbState(b), orbState(a));
  return b;
}

test('playerTick magnet move/hold/radius/reindex parity on fixture world', () => {
  const w = parityMag(w2 => {
    w2.main = addOrb(w2, 'o1', 520, 100);
    w2.nearOrb = addOrb(w2, 'o2', 472, 100);
    w2.far = addOrb(w2, 'o3', 1500, 100);
  });
  assert.deepEqual([w.main.x, w.main.y, w.main.ck], [488, 100, 0]);
  assert.deepEqual([w.nearOrb.x, w.far.x], [472, 1500]);
  assert.deepEqual(orbState(w).grid, [
    [0, ['o2', 'o1']],
    [1000, []],
    [2000, ['o3']],
  ]);
});

test('magnet honors mg toggle, player flags, and all-options-off panel message', () => {
  const base = w => {
    w.o = addOrb(w, 'o1', 520, 100);
  };
  let w = parityMag((w2, impl) => {
    base(w2);
    impl.input(w2, null, { f: 'juice-pack', op: 'set', mg: false });
  });
  assert.equal(w.o.x, 520);
  assert.deepEqual(mod.snapshot(w), { s: [1, 1, 0, 1] });
  for (const flag of ['dead', 'bot', 'wild', 'npc']) {
    w = parityMag(w2 => {
      base(w2);
      w2.p[flag] = true;
    });
    assert.equal(w.o.x, 520);
  }
  w = parityMag((w2, impl) => {
    base(w2);
    w2.a = { id: 'a', x: 100, y: 100 };
    w2.q = { id: 'q', x: 200, y: 100 };
    w2.players = new Map([
      ['a', w2.a],
      ['q', w2.q],
    ]);
    impl.input(w2, null, { f: 'juice-pack', op: 'set', hs: false, kb: false, mg: false, lv: false });
    impl.onEvent(w2, { k: 'dmg', v: 10, c: 1, by: 'a', id: 'q' });
  });
  assert.equal(w.o.x, 520);
  assert.deepEqual([w.q.stun, w.q.kx], [undefined, undefined]);
  assert.deepEqual(mod.snapshot(w), { s: [0, 0, 0, 0] });
});

test('magnet scan cap, dedupe, malformed world parity', () => {
  const w1 = parityMag(w => {
    const o = addOrb(w, 'o1', 520, 100);
    w.near.push(o, null, { id: 'ghost', x: 520, y: 100, ck: 1000 }, { id: 'nan', x: NaN, y: 100, ck: 0 });
  }, 0.1);
  assert.equal(w1.orbs.get('o1').x, 501);
  const w2 = parityMag(w => {
    for (let i = 0; i < 65; i++) addOrb(w, `c${i}`, 500 + (i % 10), 100 + (i % 20));
  }, 0.1);
  assert.ok(w2.orbs.get('c63').x < 503);
  assert.deepEqual([w2.orbs.get('c64').x, w2.orbs.get('c64').y], [504, 104]);
  parityMag(w => {
    addOrb(w, 'o1', 520, 100);
    w.orbsNear = undefined;
  });
  parityMag(w => {
    addOrb(w, 'o1', 520, 100);
    w.orbsNear = () => 42;
  });
  parityMag(w => {
    addOrb(w, 'o1', 520, 100);
    w.og = null;
  });
  parityMag(w => {
    addOrb(w, 'o1', 520, 100);
    w.orbs = null;
  });
  parityMag(w => {
    addOrb(w, 'o1', 520, 100);
    w.p.r = NaN;
  }, NaN);
  mod.playerTick(null, null, 0.1);
  mod.playerTick({ orbs: new Map(), og: new Map() }, { x: 0, y: 0 }, 0.1);
});
