import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import mod, * as parentNs from '../public/js/features/weather-fronts.js';
import * as statePart from '../public/js/features/parts/weather-fronts/state.js';
import * as drawPart from '../public/js/features/parts/weather-fronts/draw.js';
import * as hooksPart from '../public/js/features/parts/weather-fronts/hooks.js';

const read = rel => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const parent = read('../public/js/features/weather-fronts.js');
const stateSrc = read('../public/js/features/parts/weather-fronts/state.js');
const drawSrc = read('../public/js/features/parts/weather-fronts/draw.js');
const hooksSrc = read('../public/js/features/parts/weather-fronts/hooks.js');
const parts = [stateSrc, drawSrc, hooksSrc];
const deepFreeze = o => {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
};
const count = (srcs, re) => srcs.reduce((n, s) => n + (s.match(re) || []).length, 0);

function recordCtx() {
  const ops = [];
  const ctx = {
    ops,
    globalAlpha: 0.5,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    font: '',
    createRadialGradient(...args) {
      const g = {
        args,
        stops: [],
        addColorStop(o, c) {
          g.stops.push([o, c]);
        },
      };
      ops.push(['gradient', g]);
      return g;
    },
    save() {
      ops.push(['save']);
    },
    restore() {
      ops.push(['restore']);
    },
    beginPath() {
      ops.push(['beginPath']);
    },
    arc(x, y, r, a, b) {
      ops.push(['arc', x, y, r, a, b]);
    },
    moveTo(x, y) {
      ops.push(['moveTo', x, y]);
    },
    lineTo(x, y) {
      ops.push(['lineTo', x, y]);
    },
    fill() {
      ops.push(['fill', ctx.fillStyle, ctx.globalAlpha]);
    },
    stroke() {
      ops.push(['stroke', ctx.strokeStyle, ctx.globalAlpha, ctx.lineWidth, ctx.lineCap]);
    },
    fillRect(x, y, w, h) {
      ops.push(['fillRect', x, y, w, h, ctx.fillStyle, ctx.globalAlpha]);
    },
    strokeRect(x, y, w, h) {
      ops.push(['strokeRect', x, y, w, h, ctx.strokeStyle, ctx.lineWidth]);
    },
    fillText(t, x, y) {
      ops.push(['fillText', t, x, y, ctx.fillStyle, ctx.font, ctx.textAlign, ctx.textBaseline]);
    },
  };
  return ctx;
}

test('partition and public surface', () => {
  assert.deepEqual(Object.keys(parentNs), ['default']);
  assert.deepEqual(Object.keys(mod), ['id', 'on', 'fr', 'v', 'onSnapshot', 'drawWorld', 'drawHud', 'keys']);
  assert.equal(mod.id, 'weather-fronts');
  assert.equal(mod.on, true);
  assert.deepEqual(mod.fr, []);
  assert.equal(mod.v, null);
  for (const h of ['onSnapshot', 'drawWorld', 'drawHud', 'keys']) assert.equal(mod[h], hooksPart[h]);
  assert.equal(count([parent], /^export\s+/gm), 1);
  assert.match(parent, /^export default \{/m);
  assert.match(parent, /from '\.\/parts\/weather-fronts\/state\.js'/);
  assert.match(parent, /from '\.\/parts\/weather-fronts\/hooks\.js'/);
  assert.doesNotMatch(parent, /\bfunction\s|KINDS|PAINTERS|PARTICLE_|FRONT_COOLDOWN/);
  const consts = ['FRONT_COOLDOWN', 'PARTICLE_COUNT', 'PARTICLE_CAP', 'CULL_DISTANCE', 'HUD_X', 'HUD_Y', 'HUD_W', 'HUD_H', 'BAR_X', 'BAR_Y', 'BAR_W', 'BAR_H', 'KINDS', 'clamp01', 'rgba'];
  for (const n of consts) {
    const re = new RegExp(`\\bconst ${n}\\s*=`, 'g');
    assert.equal(count(parts, re), 1, n);
    assert.match(stateSrc, re, n);
  }
  for (const n of ['visibleFronts', 'paintDisc', 'particleAt', 'paintRain', 'paintSun', 'paintSand', 'paintSnow']) {
    const re = new RegExp(`\\bfunction ${n}\\(`, 'g');
    assert.equal(count(parts, re), 1, n);
    assert.match(drawSrc, re, n);
  }
  for (const n of ['onSnapshot', 'drawWorld', 'drawHud']) {
    const re = new RegExp(`\\bexport function ${n}\\(`, 'g');
    assert.equal(count(parts, re), 1, n);
    assert.match(hooksSrc, re, n);
  }
  assert.equal(count(parts, /\bconst PAINTERS\s*=/g), 1);
  assert.match(drawSrc, /\bconst PAINTERS\s*=/);
  assert.equal(count(parts, /\bexport const keys\s*=/g), 1);
  assert.match(hooksSrc, /\bexport const keys\s*=/);
  for (const s of parts) {
    assert.doesNotMatch(s, /from\s+['"][^'"]*weather-fronts/);
    assert.doesNotMatch(s, /\bimport\s*\(/);
  }
  assert.equal(statePart.ID, 'weather-fronts');
  assert.deepEqual([statePart.FRONT_COOLDOWN, statePart.PARTICLE_COUNT, statePart.PARTICLE_CAP, statePart.CULL_DISTANCE], [24, 24, 72, 1500]);
  assert.deepEqual([statePart.HUD_X, statePart.HUD_Y, statePart.HUD_W, statePart.HUD_H], [12, 56, 190, 24]);
  assert.deepEqual([statePart.BAR_X, statePart.BAR_Y, statePart.BAR_W, statePart.BAR_H], [22, 73, 170, 4]);
  assert.deepEqual(statePart.KINDS, {
    rain: { hex: '#4aa3ff', rgb: '74,163,255', label: 'Rain' },
    sun: { hex: '#ffb347', rgb: '255,179,71', label: 'Harsh sun' },
    sand: { hex: '#d9b36c', rgb: '217,179,108', label: 'Sandstorm' },
    snow: { hex: '#dff3ff', rgb: '223,243,255', label: 'Snow' },
  });
  assert.equal(Object.isFrozen(statePart.KINDS), true);
  assert.equal(statePart.clamp01(-1), 0);
  assert.equal(statePart.clamp01(0.4), 0.4);
  assert.equal(statePart.clamp01(2), 1);
  assert.equal(statePart.rgba(statePart.KINDS.rain, 0.1), 'rgba(74,163,255,0.1)');
  assert.deepEqual(Object.keys(drawPart.PAINTERS), ['rain', 'sun', 'sand', 'snow']);
  assert.equal(Object.isFrozen(drawPart.PAINTERS), true);
  for (const k of ['rain', 'sun', 'sand', 'snow']) assert.equal(drawPart.PAINTERS[k], drawPart[`paint${k[0].toUpperCase()}${k.slice(1)}`]);
});

test('onSnapshot parity and null-snap reset', () => {
  const ID = statePart.ID;
  const frontsA = [{ x: 1, y: 2, r: 10, k: 'rain' }];
  const f1 = deepFreeze({ [ID]: { fr: frontsA, v: { p1: { k: 'rain', c: 5 } } } });
  const st1 = deepFreeze({ id: 'p1', me: null, snap: { f: { [ID]: { fr: [], v: {} } } }, f: { [ID]: { fr: [], v: {} } } });
  hooksPart.onSnapshot.call(mod, st1, f1);
  assert.equal(mod.fr, frontsA);
  assert.equal(mod.v, f1[ID].v.p1);
  const sfFrag = { fr: [{ x: 3, y: 4, r: 20, k: 'sun' }], v: { p2: { k: 'sun', c: 0 } } };
  const st2 = deepFreeze({ id: 'p2', me: null, f: { [ID]: sfFrag }, snap: { f: { [ID]: { fr: [], v: {} } } } });
  hooksPart.onSnapshot.call(mod, st2, deepFreeze({ other: true }));
  assert.equal(mod.fr, st2.f[ID].fr);
  assert.equal(mod.v, st2.f[ID].v.p2);
  const snapFrag = { fr: [{ x: 5, y: 6, r: 30, k: 'snow' }], v: { p3: { k: 'snow', c: 2 } } };
  const st3 = deepFreeze({ id: 'p3', me: null, snap: { f: { [ID]: snapFrag } } });
  hooksPart.onSnapshot.call(mod, st3, null);
  assert.equal(mod.fr, st3.snap.f[ID].fr);
  assert.equal(mod.v, st3.snap.f[ID].v.p3);
  const arrFronts = [{ x: 7, y: 8, r: 40, k: 'sand' }];
  const f4 = deepFreeze({ fr: arrFronts });
  hooksPart.onSnapshot.call(mod, deepFreeze({ id: 'p4', me: null, snap: { f: {} } }), f4);
  assert.equal(mod.fr, arrFronts);
  assert.equal(mod.v, null);
  hooksPart.onSnapshot.call(mod, deepFreeze({ id: 'p5', me: null, snap: { f: { other: 1 } } }), deepFreeze({ other: 2 }));
  assert.deepEqual(mod.fr, []);
  assert.equal(mod.v, null);
  hooksPart.onSnapshot.call(mod, deepFreeze({ id: 'p6', snap: null }), f1);
  assert.deepEqual(mod.fr, []);
  assert.equal(mod.v, null);
  hooksPart.onSnapshot.call(mod, null, f1);
  assert.deepEqual(mod.fr, []);
  assert.equal(mod.v, null);
});

test('visibleFronts and particleAt parity', () => {
  const near = { x: 100, y: 100, r: 10, k: 'rain' };
  const boundary = { x: 1500, y: 100, r: 5, k: 'snow' };
  const far = { x: 1501, y: 100, r: 5, k: 'rain' };
  const input = deepFreeze([near, far, boundary, null, { x: NaN, y: 0, r: 5 }, { x: 0, y: 0, r: 0 }, { x: 0, y: 0, r: Infinity }]);
  const out = drawPart.visibleFronts(input, { x: 0, y: 100 });
  assert.deepEqual(out, [near, boundary]);
  assert.notEqual(out, input);
  assert.deepEqual(drawPart.visibleFronts(null, null), []);
  assert.deepEqual(drawPart.visibleFronts('nope', { x: NaN, y: 5 }), []);
  const pf = { x: 10, y: 20, r: 300 };
  for (const i of [0, 1, 2, 5]) {
    const angle = i * 0.785 + 1234 / (700 + i * 37);
    const dist = (i * 53 + (1234 / 9) * (1 + (i % 3))) % pf.r;
    const p = drawPart.particleAt(pf, 1234, i);
    assert.equal(p.x, pf.x + Math.cos(angle) * dist);
    assert.equal(p.y, pf.y + Math.sin(angle) * dist);
    assert.deepEqual(drawPart.particleAt(pf, 1234, i), p);
  }
});

test('drawWorld recording-ctx parity, cap and null ctx', () => {
  const fronts = deepFreeze([
    { x: 10, y: 0, r: 100, k: 'rain' },
    { x: 100, y: 0, r: 100, k: 'rain' },
    { x: 50, y: 50, r: 40, k: 'hail' },
    { x: 200, y: 0, r: 100, k: 'rain' },
    { x: 300, y: 0, r: 100, k: 'rain' },
    { x: 2000, y: 0, r: 50, k: 'rain' },
  ]);
  const cam = deepFreeze({ x: 0, y: 0 });
  const state = deepFreeze({ now: 1234, me: null });
  mod.fr = fronts;
  const ctx = recordCtx();
  mod.drawWorld.call(mod, ctx, cam, state);
  const grads = ctx.ops.filter(o => o[0] === 'gradient');
  assert.equal(grads.length, 4);
  assert.deepEqual(grads[0][1].args, [10, 0, 20, 10, 0, 100]);
  assert.deepEqual(grads[0][1].stops, [
    [0, 'rgba(74,163,255,0.1)'],
    [1, 'rgba(74,163,255,0)'],
  ]);
  const strokes = ctx.ops.filter(o => o[0] === 'stroke');
  assert.equal(strokes.length, 72);
  assert.deepEqual(strokes[0], ['stroke', '#4aa3ff', 0.78, 2, 'round']);
  const lines = ctx.ops.filter(o => o[0] === 'lineTo');
  const p0 = drawPart.particleAt(fronts[0], 1234, 0);
  assert.equal(lines.length, 72);
  assert.deepEqual(lines[0], ['lineTo', p0.x, p0.y + 6]);
  assert.equal(ctx.ops.filter(o => o[0] === 'fill').length, 4);
  assert.deepEqual(ctx.ops[0], ['save']);
  assert.deepEqual(ctx.ops.at(-1), ['restore']);
  assert.equal(ctx.globalAlpha, 0.5);
  const one = recordCtx();
  mod.fr = [fronts[0]];
  mod.drawWorld.call(mod, one, cam, state);
  assert.equal(one.ops.filter(o => o[0] === 'stroke').length, 24);
  mod.fr = [];
  const empty = recordCtx();
  mod.drawWorld.call(mod, empty, cam, state);
  assert.equal(empty.ops.length, 0);
  assert.doesNotThrow(() => mod.drawWorld.call(mod, null, cam, state));
});

test('drawHud recording-ctx parity and null ctx', () => {
  const state = deepFreeze({ me: null });
  mod.v = deepFreeze({ k: 'rain', c: 7.2 });
  const ctx = recordCtx();
  mod.drawHud.call(mod, ctx, state);
  const ready = 1 - statePart.clamp01(7.2 / 24);
  assert.deepEqual(
    ctx.ops.filter(o => o[0] === 'fillRect'),
    [
      ['fillRect', 12, 56, 190, 24, 'rgba(18,20,30,0.72)', 1],
      ['fillRect', 12, 56, 3, 24, '#4aa3ff', 1],
      ['fillRect', 22, 73, 170, 4, 'rgba(255,255,255,0.16)', 1],
      ['fillRect', 22, 73, 170 * ready, 4, '#4aa3ff', 1],
    ],
  );
  assert.deepEqual(
    ctx.ops.filter(o => o[0] === 'strokeRect'),
    [['strokeRect', 12.5, 56.5, 189, 23, 'rgba(255,255,255,0.14)', 1]],
  );
  assert.deepEqual(
    ctx.ops.filter(o => o[0] === 'fillText'),
    [
      ['fillText', 'Rain', 22, 70, '#f4f7fb', '600 12px sans-serif', 'left', 'alphabetic'],
      ['fillText', 'next in 8s', 194, 70, 'rgba(244,247,251,0.82)', '11px sans-serif', 'right', 'alphabetic'],
    ],
  );
  assert.deepEqual(ctx.ops[0], ['save']);
  assert.deepEqual(ctx.ops.at(-1), ['restore']);
  assert.equal(ctx.globalAlpha, 0.5);
  mod.v = deepFreeze({ k: 'sun', c: 0 });
  const c0 = recordCtx();
  mod.drawHud.call(mod, c0, state);
  assert.equal(c0.ops.filter(o => o[0] === 'fillText').length, 1);
  assert.equal(c0.ops.find(o => o[0] === 'fillText')[1], 'Harsh sun');
  assert.deepEqual(c0.ops.filter(o => o[0] === 'fillRect')[3], ['fillRect', 22, 73, 170, 4, '#ffb347', 1]);
  mod.v = deepFreeze({ k: 'sand', c: 24 });
  const c24 = recordCtx();
  mod.drawHud.call(mod, c24, state);
  assert.deepEqual(c24.ops.filter(o => o[0] === 'fillRect')[3], ['fillRect', 22, 73, 0, 4, '#d9b36c', 1]);
  assert.equal(c24.ops.find(o => o[0] === 'fillText' && /next in/.test(o[1]))[1], 'next in 24s');
  mod.v = deepFreeze({ k: 'snow', c: 'oops' });
  const cBad = recordCtx();
  mod.drawHud.call(mod, cBad, state);
  assert.equal(cBad.ops.filter(o => o[0] === 'fillText').length, 1);
  assert.equal(cBad.ops.find(o => o[0] === 'fillText')[1], 'Snow');
  assert.equal(cBad.ops.filter(o => o[0] === 'fillRect')[3][3], 170);
  mod.v = null;
  const noV = recordCtx();
  mod.drawHud.call(mod, noV, state);
  assert.equal(noV.ops.length, 0);
  mod.v = { k: 'hail', c: 3 };
  const noKind = recordCtx();
  mod.drawHud.call(mod, noKind, state);
  assert.equal(noKind.ops.length, 0);
  assert.doesNotThrow(() => mod.drawHud.call(mod, null, state));
});

test('keys.Period sends forecast and false guard', () => {
  const ev = deepFreeze({ key: 'Period' });
  const sent = [];
  assert.equal(hooksPart.keys.Period.call(mod, { send: msg => sent.push(msg) }, ev), true);
  assert.deepEqual(sent, [{ f: 'weather-fronts', act: 'forecast' }]);
  assert.equal(mod.keys.Period.call(mod, null, ev), false);
  assert.equal(mod.keys.Period.call(mod, {}, ev), false);
  assert.equal(mod.keys.Period.call(mod, { send: 'nope' }, ev), false);
  assert.equal(sent.length, 1);
});
