import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import parentDefault, * as parentMod from '../public/js/features/juice-burst.js';
import { S, onSnapshot, readReduced, LVL_TICKS, HIT_TICKS, KO_TICKS, TAU } from '../public/js/features/parts/juice-burst/state.js';
import { drawWorld } from '../public/js/features/parts/juice-burst/draw.js';
import { COLORS } from '../public/js/tokens.js';

const parentSrc = readFileSync(new URL('../public/js/features/juice-burst.js', import.meta.url), 'utf8');
const stateSrc = readFileSync(new URL('../public/js/features/parts/juice-burst/state.js', import.meta.url), 'utf8');
const drawSrc = readFileSync(new URL('../public/js/features/parts/juice-burst/draw.js', import.meta.url), 'utf8');
const CFG = { hs: true, kb: true, mg: true, lv: true };
const F = { 'juice-pack': { s: [true, true, true, true] } };
const origGlobals = new Map();

function setGlobal(name, value) {
  if (!origGlobals.has(name)) origGlobals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
}

function useEnv(motion = '', local = null) {
  setGlobal('document', { documentElement: { dataset: { motion } } });
  setGlobal('localStorage', local ? { getItem: k => (k === 'juice' ? JSON.stringify(local) : null) } : undefined);
}

function reset() {
  S.seenT = -1;
  S.lvl.clear();
  S.seenFx.clear();
  S.bursts.length = 0;
  S.frameMs = 0;
  S.lastNow = 0;
  S.reduced = null;
  S.lastId = null;
  S.slowFrames = 0;
  S.fxCap = 64;
  S.burstCap = 10;
}

function stateAt({ id = 1, now = 1000, t = 1, p = [], fx = [], f = F } = {}) {
  return { id, now, snap: { t, p, fx }, f };
}

function count(src, text) {
  return src.split(text).length - 1;
}

function recordingCtx() {
  const calls = [];
  const ctx = {
    canvas: { width: 800, height: 600 },
    globalAlpha: 1,
    globalCompositeOperation: 'multiply',
    textAlign: 'right',
    textBaseline: 'top',
    save() {
      calls.push({ op: 'save' });
    },
    restore() {
      calls.push({ op: 'restore' });
    },
    beginPath() {
      calls.push({ op: 'beginPath' });
    },
    arc(x, y, r) {
      calls.push({ op: 'arc', x, y, r, alpha: this.globalAlpha, col: this.strokeStyle, lw: this.lineWidth });
    },
    moveTo(x, y) {
      calls.push({ op: 'moveTo', x, y, alpha: this.globalAlpha, col: this.strokeStyle });
    },
    lineTo() {
      calls.push({ op: 'lineTo' });
    },
    stroke() {
      calls.push({ op: 'stroke', alpha: this.globalAlpha, col: this.strokeStyle, lw: this.lineWidth });
    },
    strokeText(t, x, y) {
      calls.push({ op: 'strokeText', t, x, y, alpha: this.globalAlpha });
    },
    fillText(t, x, y) {
      calls.push({ op: 'fillText', t, x, y, alpha: this.globalAlpha });
    },
  };
  return { ctx, calls };
}

after(() => {
  for (const [name, desc] of origGlobals) {
    if (desc) Object.defineProperty(globalThis, name, desc);
    else delete globalThis[name];
  }
});

test('juice-burst parent default surface and state/draw partition', () => {
  assert.deepEqual(Object.keys(parentMod).sort(), ['default']);
  assert.deepEqual(Object.keys(parentDefault).sort(), ['drawWorld', 'id', 'on', 'onSnapshot']);
  assert.equal(parentDefault.id, 'juice-burst');
  assert.equal(parentDefault.on, true);
  assert.equal(parentDefault.onSnapshot, onSnapshot);
  assert.equal(parentDefault.drawWorld, drawWorld);
  assert.equal(LVL_TICKS, 8);
  assert.equal(HIT_TICKS, 6);
  assert.equal(KO_TICKS, 10);
  assert.equal(TAU, Math.PI * 2);
  assert.equal(typeof readReduced, 'function');

  const markers = [
    ['const DEFAULT_CFG', stateSrc],
    ['function onJuiceEvent(', stateSrc],
    ['function resolveCfg(', stateSrc],
    ['function readReduced(', stateSrc],
    ['function clearRound(', stateSrc],
    ['function pushBurst(', stateSrc],
    ['function nearLocal(', stateSrc],
    ['function onSnapshot(', stateSrc],
    ['function clamp01(', drawSrc],
    ['function inView(', drawSrc],
    ['function drawRing(', drawSrc],
    ['function drawTicks(', drawSrc],
    ['function drawLevelText(', drawSrc],
    ['function drawReduced(', drawSrc],
    ['function drawLive(', drawSrc],
    ['function drawWorld(', drawSrc],
  ];
  for (const [needle, owner] of markers) {
    const total = count(parentSrc, needle) + count(stateSrc, needle) + count(drawSrc, needle);
    assert.equal(total, 1, `partition once: ${needle}`);
    assert.equal(count(owner, needle), 1, `owner: ${needle}`);
  }
  assert.equal(count(stateSrc, 'ctx.'), 0);
  assert.equal(count(drawSrc, 'S.seenFx'), 0);
  assert.ok(parentSrc.includes("from './parts/juice-burst/state.js'"));
  assert.ok(parentSrc.includes("from './parts/juice-burst/draw.js'"));
  assert.ok(stateSrc.includes("from '../../../tokens.js'"));
  assert.ok(drawSrc.includes("from '../../../tokens.js'"));
  assert.equal(/from\s+['"][^'"]*\.\.\/juice-burst\.js['"]/.test(stateSrc + drawSrc), false);
  assert.equal(/export\s+(?!default)/.test(parentSrc), false);
  assert.equal(parentSrc.trim().split('\n').length, 4);
});

test('onSnapshot accumulates level, hit and KO bursts with local-row filter', () => {
  useEnv('');
  reset();
  onSnapshot(stateAt({ now: 1000, t: 1, p: [{ id: 1, x: 10, y: 20, r: 16, l: 1 }] }), F);
  assert.equal(S.bursts.length, 0);
  const s = stateAt({
    now: 1100,
    t: 2,
    p: [
      { id: 1, x: 10, y: 20, r: 16, l: 2 },
      { id: 2, x: 100, y: 100, l: 1 },
    ],
  });
  Object.freeze(s);
  onSnapshot(s, F);
  assert.equal(S.bursts.length, 1);
  assert.deepEqual(S.bursts[0], {
    kind: 'lvl',
    x: 10,
    y: 20,
    r: 18,
    t0: 1.1,
    life: 0.55,
    col: COLORS.gold,
    strong: true,
    seed: 1,
  });

  reset();
  const fx = [
    { k: 'dmg', id: 9, by: 1, x: 1000, y: 0, v: 5, c: 1, e: 1 },
    { k: 'dmg', id: 8, by: 1, x: 100, y: 0, v: 5, c: 1, e: 1 },
    { k: 'dmg', id: 8, by: 1, x: 100, y: 0, v: 5, c: 1, e: 1 },
    { k: 'dmg', id: 1, by: 1, x: 900, y: 0, v: 5, c: 1, e: 1 },
    { k: 'ko', id: 7, by: 1, x: 50, y: 0, v: 1, b: true },
  ];
  onSnapshot(stateAt({ now: 1000, p: [{ id: 1, x: 0, y: 0, l: 1 }], fx }), F);
  assert.deepEqual(
    S.bursts.map(b => b.kind),
    ['hit', 'hit', 'ko'],
  );
  assert.equal(S.bursts[0].col, COLORS.gold);
  assert.equal(S.bursts[2].r, 46);
  assert.equal(S.bursts[2].col, COLORS.red);
});

test('onSnapshot dedupes fx with 64 signature cap and honours cfg precedence', () => {
  useEnv('');
  reset();
  onSnapshot(stateAt({ fx: [{ k: 'ko', id: 1, by: 2, x: 5, y: 6, v: 1 }] }), F);
  onSnapshot(stateAt({ t: 2, fx: [{ k: 'ko', id: 1, by: 2, x: 5, y: 6, v: 1 }] }), F);
  assert.equal(S.bursts.length, 1);

  reset();
  const fx = Array.from({ length: 70 }, (_, i) => ({ k: 'dmg', id: i, by: 1, x: NaN, y: 0, v: 1, c: 1 }));
  onSnapshot(stateAt({ fx }), F);
  assert.equal(S.seenFx.size, 64);
  assert.equal(S.seenFx.has('dmg:69:1:NaN,0:1'), true);
  assert.equal(S.seenFx.has('dmg:0:1:NaN,0:1'), false);

  reset();
  useEnv('', { hs: false, kb: false, mg: false, lv: false });
  onSnapshot(stateAt({ f: null, p: [{ id: 1, x: 0, y: 0, l: 1 }] }), null);
  onSnapshot(stateAt({ f: null, t: 2, p: [{ id: 1, x: 0, y: 0, l: 2 }] }), null);
  assert.equal(S.bursts.length, 0);
  onSnapshot(stateAt({ t: 3, p: [{ id: 1, x: 0, y: 0, l: 3 }] }), F);
  assert.equal(S.bursts.length, 1);
  assert.equal(S.bursts[0].kind, 'lvl');
});

test('onSnapshot caps match base 10, warm 6 and tight 4', () => {
  useEnv('');
  const fx = Array.from({ length: 20 }, (_, i) => ({ k: 'ko', id: 100 + i, by: 1, x: i, y: 0, v: 1 }));

  reset();
  onSnapshot(stateAt({ now: 1000, t: 1 }), F);
  onSnapshot(stateAt({ now: 1000, t: 2, fx }), F);
  assert.equal(S.bursts.length, 10);

  reset();
  onSnapshot(stateAt({ now: 1000, t: 1 }), F);
  onSnapshot(stateAt({ now: 1020, t: 2 }), F);
  onSnapshot(stateAt({ now: 1020, t: 3, fx }), F);
  assert.equal(S.bursts.length, 6);

  reset();
  onSnapshot(stateAt({ now: 1000, t: 1 }), F);
  let t = 2;
  for (const now of [1020, 1040, 1060]) onSnapshot(stateAt({ now, t: t++ }), F);
  onSnapshot(stateAt({ now: 1080, t: t++, fx }), F);
  assert.equal(S.slowFrames, 4);
  assert.equal(S.bursts.length, 4);
});

test('drawWorld preserves live draw order and resets ctx state', () => {
  useEnv('');
  reset();
  onSnapshot(stateAt({ now: 1000, t: 1, p: [{ id: 1, x: 10, y: 20, r: 16, l: 1 }] }), F);
  onSnapshot(stateAt({ now: 1000, t: 2, p: [{ id: 1, x: 10, y: 20, r: 16, l: 2 }] }), F);
  const { ctx, calls } = recordingCtx();
  drawWorld(ctx, Object.freeze({ x: 10, y: 20, z: 1 }), stateAt({ now: 1100, W: 800, H: 600 }));
  const ops = calls.map(c => c.op);
  assert.equal(ops[0], 'save');
  assert.equal(ops.at(-1), 'restore');
  const arcs = calls.filter(c => c.op === 'arc');
  const ticks = calls.filter(c => c.op === 'moveTo');
  const texts = calls.filter(c => c.op === 'strokeText' || c.op === 'fillText');
  assert.equal(arcs.length, 2);
  assert.equal(ticks.length, LVL_TICKS);
  assert.equal(texts.length, 2);
  assert.ok(ops.indexOf('arc') < ops.indexOf('moveTo'));
  assert.ok(ops.lastIndexOf('moveTo') < ops.indexOf('strokeText'));
  assert.ok(ops.indexOf('strokeText') < ops.indexOf('fillText'));
  assert.equal(ctx.globalAlpha, 1);
  assert.equal(ctx.globalCompositeOperation, 'source-over');
  assert.equal(ctx.textAlign, 'start');
  assert.equal(ctx.textBaseline, 'alphabetic');
});

test('drawWorld reduced-motion branch and null/empty safety', () => {
  useEnv('');
  reset();
  const fx = [{ k: 'dmg', id: 2, by: 2, x: 10, y: 20, v: 5, c: 1, e: 1 }];
  onSnapshot(stateAt({ p: [{ id: 1, x: 0, y: 0, l: 1 }], fx }), F);
  const live = recordingCtx();
  drawWorld(live.ctx, { x: 0, y: 0, z: 1 }, stateAt({ now: 1050, W: 800, H: 600 }));
  assert.equal(live.calls.filter(c => c.op === 'moveTo').length, HIT_TICKS);

  useEnv('reduce');
  reset();
  onSnapshot(stateAt({ p: [{ id: 1, x: 0, y: 0, l: 1 }], fx }), F);
  assert.equal(S.reduced, true);
  const red = recordingCtx();
  drawWorld(red.ctx, { x: 0, y: 0, z: 1 }, stateAt({ now: 1050, W: 800, H: 600 }));
  const arcs = red.calls.filter(c => c.op === 'arc');
  assert.equal(arcs.length, 1);
  assert.equal(red.calls.filter(c => c.op === 'moveTo').length, 0);
  assert.equal(red.calls.filter(c => c.op === 'strokeText' || c.op === 'fillText').length, 0);
  assert.equal(arcs[0].alpha, 0.35);
  assert.equal(arcs[0].lw, 1.6);
  assert.equal(red.ctx.globalAlpha, 1);

  reset();
  assert.doesNotThrow(() => drawWorld(null, { x: 0, y: 0, z: 1 }, stateAt()));
  useEnv('');
  const empty = recordingCtx();
  onSnapshot(stateAt({ id: null, now: 0, t: 2, fx: [{ k: 'ko', id: 1, by: 2, x: 5, y: 6, v: 1 }] }), F);
  assert.equal(S.bursts.length, 1);
  assert.doesNotThrow(() => drawWorld(empty.ctx, null, Object.freeze({})));
  assert.ok(empty.calls.length > 0);
});
