import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import counterSwap, { COUNTER, init as csInit, playerTick as csTick, input as csInput, snapshot as csSnap, counterOf } from '../shared/features/counter-swap.js';
import autoSwap, { bestCounter as bestFromParent } from '../shared/features/auto-swap.js';
import { bestCounter as bestFromPart } from '../shared/features/parts/auto-swap/pick.js';
import { busEmit, busListenerCount } from '../shared/event-bus.js';

const TYPES = {
  fire: { grass: 2, water: 0.5, normal: 1, super: 1 },
  water: { fire: 2, grass: 0.5, normal: 1, super: 1 },
  grass: { water: 2, fire: 0.5, normal: 1, super: 1 },
  normal: { fire: 1, water: 1, grass: 1, normal: 1, super: 1 },
  super: { fire: 1, water: 1, grass: 9, normal: 1, super: 1 },
};

const SPECIES = {
  fire: { n: 'Flare', types: ['fire'] },
  water: { n: 'Aqua', types: ['water'] },
  grass: { n: 'Leaf', types: ['grass'] },
  normal: { n: 'Plain', types: ['normal'] },
  super: { n: 'Boom', types: ['super'] },
  notypes: { n: 'Blank' },
  long: { n: 'AVeryLongPartnerNameThatMustBeTruncatedBeforeEightyColumns', types: ['water'] },
};

function mon(sp, hp = 100, mh = 100, extra = {}) {
  return { sp, hp, mh, ...extra };
}

function makePlayer(id, sp, party, extra = {}) {
  return { id, sp, hp: party[0].hp, mh: party[0].mh, party, swapCd: 0, lastHit: 0, ...extra };
}

function makeWorld(opts = {}) {
  const w = {
    d: { types: TYPES, species: SPECIES },
    opts,
    time: 0,
    fx: [],
    players: new Map(),
    swaps: [],
    over: false,
    mode: 'world',
    swapTo(p, idx) {
      const m = p.party[idx];
      if (!m) return false;
      this.swaps.push([p.id, idx]);
      p.sp = m.sp;
      p.hp = m.hp;
      p.mh = m.mh;
      return true;
    },
  };
  return w;
}

function fxTexts(w) {
  return w.fx.filter(e => e.k === 'txt').map(e => e.s);
}

test('parent re-exports the same bestCounter as pick part', () => {
  assert.equal(bestFromParent, bestFromPart);
  assert.equal(typeof counterSwap.playerTick, 'function');
});

test('bestCounter filters unusable bench, scores eff/hp, keeps tie lowest index', () => {
  const w = makeWorld();
  const p = {
    id: 1,
    hp: 100,
    mh: 100,
    party: [mon('fire'), mon('water', 50, 100), mon('grass', 100, 100), mon('water', 100, 100), mon('water', 0, 100), mon('water', 100, 100, { fainted: true })],
  };
  const before = JSON.stringify(p.party);
  assert.deepEqual(bestFromPart(w, p, ['fire']), { idx: 3, eff: 2 });
  assert.equal(JSON.stringify(p.party), before);
  const tie = { id: 2, hp: 100, mh: 100, party: [mon('fire'), mon('water', 80), mon('water', 80)] };
  assert.deepEqual(bestFromPart(w, tie, ['fire']), { idx: 1, eff: 2 });
  const weak = { id: 3, hp: 100, mh: 100, party: [mon('fire'), mon('grass', 100)] };
  assert.deepEqual(bestFromPart(w, weak, ['fire']), { idx: -1, eff: 0 });
  assert.deepEqual(bestFromPart(w, { party: [] }, ['fire']), { idx: -1, eff: 0 });
});

test('bestCounter falls back to mon.types when species has no types', () => {
  const w = makeWorld();
  const p = { id: 1, hp: 100, mh: 100, party: [mon('fire'), mon('notypes', 100, 100, { types: ['water'] })] };
  assert.deepEqual(bestFromPart(w, p, ['fire']), { idx: 1, eff: 2 });
});

test('off by default: no counter swap, snapshot undefined, auto-swap parity', () => {
  const w = makeWorld({});
  const p = makePlayer(1, 'fire', [mon('fire', 20), mon('normal', 100), mon('water', 90)], { hp: 20, mh: 100 });
  w.players.set(1, p);
  autoSwap.init(w);
  csInit(w);
  autoSwap.input(w, p, { op: 'on' });
  csTick(w, p, 0);
  assert.equal(w.swaps.length, 0);
  csInput(w, p, { op: 'on' });
  csInput(w, p, { op: 'off' });
  assert.equal(csSnap(w, p), undefined);
  busEmit(w, 'dmg', { a: 9, q: 1, e: 4 });
  csTick(w, p, 0);
  assert.equal(w.swaps.length, 0);
  autoSwap.playerTick(w, p, 0);
  assert.equal(w.swaps.length, 1);
  assert.equal(w.swaps[0][1], 1);
});

test('opted in: super-effective dmg bus hit triggers type-counter swap and snapshot row', () => {
  const w = makeWorld({ counterSwap: true });
  const attacker = { id: 2, sp: 'water', party: [mon('water')], hp: 100, mh: 100 };
  const p = makePlayer(1, 'fire', [mon('fire'), mon('grass'), mon('water', 90)]);
  w.players.set(1, p);
  w.players.set(2, attacker);
  csInit(w);
  assert.equal(busListenerCount(w, 'dmg'), 1);
  csInit(w);
  assert.equal(busListenerCount(w, 'dmg'), 1);
  const sent = { a: 2, q: 1, e: 2 };
  busEmit(w, 'dmg', sent);
  csTick(w, p, 0);
  assert.deepEqual(w.swaps, [[1, 1]]);
  assert.equal(p.sp, 'grass');
  assert.deepEqual(csSnap(w, p), { on: 1, p: { 1: [1, 25, 200] } });
  assert.deepEqual(fxTexts(w), ['Counter swap: Leaf (x2)']);
  const c = counterOf(w, 1);
  assert.equal(Object.isFrozen(c), true);
  assert.deepEqual(c, { swaps: 1, block: 2.5, eff: 2 });
  assert.equal(counterOf(w, 99), null);
  const second = csTick(w, p, 0);
  assert.equal(second, undefined);
  assert.equal(w.swaps.length, 1);
});

test('dmg handler accepts player object payload and ignores bot targets', () => {
  const w = makeWorld({ counterSwap: true });
  const attacker = { id: 2, sp: 'water', party: [mon('water')], hp: 100, mh: 100 };
  const p = makePlayer(1, 'fire', [mon('fire'), mon('grass')]);
  const bot = makePlayer(3, 'fire', [mon('fire'), mon('grass')], { bot: true });
  w.players.set(1, p);
  w.players.set(2, attacker);
  w.players.set(3, bot);
  csInit(w);
  busEmit(w, 'dmg', { a: 2, q: p, e: 2 });
  csTick(w, p, 0);
  assert.equal(w.swaps.length, 1);
  w.time = 10;
  busEmit(w, 'dmg', { a: 2, q: 3, e: 2 });
  csTick(w, bot, 0);
  assert.equal(w.swaps.length, 1);
});

test('low HP triggers using foe from p.lastHit; no counter stays safe', () => {
  const w = makeWorld({ counterSwap: true });
  const foe = { id: 2, sp: 'water', party: [mon('water')], hp: 100, mh: 100 };
  const p = makePlayer(1, 'fire', [mon('fire', 20), mon('grass')], { lastHit: 2 });
  w.players.set(1, p);
  w.players.set(2, foe);
  csInit(w);
  csTick(w, p, 0);
  assert.deepEqual(w.swaps, [[1, 1]]);
  const w2 = makeWorld({ counterSwap: true });
  const foe2 = { id: 2, sp: 'fire', party: [mon('fire')], hp: 100, mh: 100 };
  const p2 = makePlayer(1, 'fire', [mon('fire', 20), mon('normal')], { lastHit: 2 });
  w2.players.set(1, p2);
  w2.players.set(2, foe2);
  csInit(w2);
  csTick(w2, p2, 0);
  assert.equal(w2.swaps.length, 0);
  assert.deepEqual(csSnap(w2, p2), { on: 1, p: { 1: [0, 0, 0] } });
});

test('incoming effectiveness below minEff does not trigger at full HP', () => {
  const w = makeWorld({ counterSwap: true });
  const foe = { id: 2, sp: 'water', party: [mon('water')], hp: 100, mh: 100 };
  const p = makePlayer(1, 'fire', [mon('fire'), mon('grass')]);
  w.players.set(1, p);
  w.players.set(2, foe);
  csInit(w);
  busEmit(w, 'dmg', { a: 2, q: 1, e: 1.2 });
  csTick(w, p, 0);
  assert.equal(w.swaps.length, 0);
});

test('window block, max 2 swaps, swapCd and world guards', () => {
  const w = makeWorld({ counterSwap: true });
  const foe = { id: 2, sp: 'water', party: [mon('water')], hp: 100, mh: 100 };
  const p = makePlayer(1, 'fire', [mon('fire'), mon('grass'), mon('grass')]);
  w.players.set(1, p);
  w.players.set(2, foe);
  csInit(w);
  busEmit(w, 'dmg', { a: 2, q: 1, e: 2 });
  csTick(w, p, 0);
  assert.equal(w.swaps.length, 1);
  w.time = 1;
  p.hp = 20;
  busEmit(w, 'dmg', { a: 2, q: 1, e: 2 });
  csTick(w, p, 0);
  assert.equal(w.swaps.length, 1);
  assert.deepEqual(csSnap(w, p).p['1'], [1, 15, 200]);
  w.time = 3;
  busEmit(w, 'dmg', { a: 2, q: 1, e: 2 });
  csTick(w, p, 0);
  assert.equal(w.swaps.length, 2);
  w.time = 6;
  busEmit(w, 'dmg', { a: 2, q: 1, e: 2 });
  csTick(w, p, 0);
  assert.equal(w.swaps.length, 2);
  const pcd = makePlayer(3, 'fire', [mon('fire', 20), mon('grass')], { swapCd: 2 });
  w.players.set(3, pcd);
  csTick(w, pcd, 0);
  assert.equal(w.swaps.length, 2);
  const over = makeWorld({ counterSwap: true });
  const po = makePlayer(1, 'fire', [mon('fire', 20), mon('grass')], { lastHit: 2 });
  over.players.set(1, po);
  over.players.set(2, foe);
  over.over = true;
  csInit(over);
  csTick(over, po, 0);
  over.over = false;
  over.mode = 'br';
  csTick(over, po, 0);
  over.mode = 'world';
  po.duel = 1;
  csTick(over, po, 0);
  assert.equal(over.swaps.length, 0);
});

test('world.swapTo absent, false or throwing is safe and never counted', () => {
  const foe = { id: 2, sp: 'water', party: [mon('water')], hp: 100, mh: 100 };
  for (const swapTo of [
    undefined,
    () => false,
    () => {
      throw new Error('x');
    },
  ]) {
    const w = makeWorld({ counterSwap: true });
    w.swapTo = swapTo;
    const p = makePlayer(1, 'fire', [mon('fire', 20), mon('grass')], { lastHit: 2 });
    w.players.set(1, p);
    w.players.set(2, foe);
    csInit(w);
    assert.doesNotThrow(() => csTick(w, p, 0));
    assert.equal(counterOf(w, 1).swaps, 0);
    assert.deepEqual(csSnap(w, p), { on: 1, p: { 1: [0, 0, 0] } });
    assert.equal(fxTexts(w).length, 0);
  }
});

test('input toggles on/off for living humans only with one txt each', () => {
  const w = makeWorld({});
  const p = makePlayer(1, 'fire', [mon('fire')]);
  w.players.set(1, p);
  csInit(w);
  csInput(w, p, { op: 'on' });
  assert.equal(w.opts.counterSwap, true);
  assert.equal(fxTexts(w).length, 1);
  csInput(w, p, { op: 'off' });
  assert.equal(w.opts.counterSwap, false);
  assert.equal(fxTexts(w).length, 2);
  csInput(w, p, { op: 'on' });
  const bot = makePlayer(2, 'fire', [mon('fire')], { bot: true });
  w.players.set(2, bot);
  csInput(w, bot, { op: 'off' });
  assert.equal(w.opts.counterSwap, true);
  csInput(w, p, { op: 'bogus' });
  assert.equal(fxTexts(w).length, 3);
});

test('snapshot caps 6 humans sorted id asc, compact; eff100 clamps to 400', () => {
  const w = makeWorld({ counterSwap: true });
  const ids = [10, 2, 7, 5, 1, 9, 8, 3];
  for (const id of ids) {
    const p = makePlayer(id, 'fire', [mon('fire', 20), mon('fire')]);
    w.players.set(id, p);
  }
  csInit(w);
  for (const id of ids) csTick(w, w.players.get(id), 0);
  const snap = csSnap(w, w.players.get(1));
  assert.deepEqual(Object.keys(snap.p), ['1', '2', '3', '5', '7', '8']);
  assert.equal(JSON.stringify(snap).length <= 2048, true);
  for (const key of Object.keys(snap.p)) assert.deepEqual(snap.p[key], [0, 0, 0]);
  const w2 = makeWorld({ counterSwap: true });
  const foe = { id: 2, sp: 'grass', party: [mon('grass')], hp: 100, mh: 100 };
  const p = makePlayer(1, 'fire', [mon('fire', 20), mon('super')], { lastHit: 2 });
  w2.players.set(1, p);
  w2.players.set(2, foe);
  csInit(w2);
  csTick(w2, p, 0);
  assert.deepEqual(csSnap(w2, p), { on: 1, p: { 1: [1, 25, 400] } });
  assert.equal(counterOf(w2, 1).eff, 4);
});

test('two worlds isolated; no RNG calls; no rand/Math.random/Date in sources', () => {
  const a = makeWorld({ counterSwap: true });
  const b = makeWorld({ counterSwap: true });
  const foe = { id: 2, sp: 'water', party: [mon('water')], hp: 100, mh: 100 };
  const pa = makePlayer(1, 'fire', [mon('fire', 20), mon('grass')], { lastHit: 2 });
  const pb = makePlayer(1, 'fire', [mon('fire', 20), mon('grass')], { lastHit: 2 });
  for (const w of [a, b]) {
    w.players.set(1, w === a ? pa : pb);
    w.players.set(2, foe);
  }
  csInit(a);
  csInit(b);
  let calls = 0;
  const orig = Math.random;
  Math.random = () => {
    calls += 1;
    return orig();
  };
  try {
    csTick(a, pa, 0);
  } finally {
    Math.random = orig;
  }
  assert.equal(calls, 0);
  assert.equal(a.swaps.length, 1);
  assert.equal(b.swaps.length, 0);
  assert.equal(counterOf(b, 1), null);
  assert.deepEqual(csSnap(b, pb), { on: 1, p: {} });
  const files = ['../shared/features/parts/auto-swap/pick.js', '../shared/features/auto-swap.js', '../shared/features/counter-swap.js'];
  const banned = /Math\.random|\bDate\b|world\.rand\b/;
  for (const f of files) {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.equal(banned.test(src), false, f);
  }
  assert.equal(COUNTER.max, 2);
  assert.equal(COUNTER.window, 2.5);
});
