import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import modA from '../public/js/features/ability-link.js';
import * as nsA from '../public/js/features/ability-link.js';
import * as modelA from '../public/js/features/parts/ability-link/model.js';
import * as hooksA from '../public/js/features/parts/ability-link/hooks.js';
import modB from '../public/js/features/biome-native.js';
import * as nsB from '../public/js/features/biome-native.js';
import * as stateB from '../public/js/features/parts/biome-native/state.js';
import * as drawB from '../public/js/features/parts/biome-native/draw.js';
import * as hooksB from '../public/js/features/parts/biome-native/hooks.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const featDir = path.join(root, 'public/js/features');
const read = rel => fs.readFileSync(path.join(featDir, rel), 'utf8');
const importsOf = src => [...src.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(m => m[1]);
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} !~ ${b}`);
const set = (ops, p, v) => ops.filter(o => o[0] === 'set' && o[1] === p && o[2] === v);
const texts = ops => ops.filter(o => o[0] === 'fillText');

function recCtx() {
  const ops = [];
  const ctx = {
    ops,
    save() {
      ops.push(['save']);
    },
    restore() {
      ops.push(['restore']);
    },
    beginPath() {
      ops.push(['beginPath']);
    },
    closePath() {
      ops.push(['closePath']);
    },
    moveTo(...a) {
      ops.push(['moveTo', ...a]);
    },
    lineTo(...a) {
      ops.push(['lineTo', ...a]);
    },
    quadraticCurveTo(...a) {
      ops.push(['quadraticCurveTo', ...a]);
    },
    arc(...a) {
      ops.push(['arc', ...a]);
    },
    rect(...a) {
      ops.push(['rect', ...a]);
    },
    clip() {
      ops.push(['clip']);
    },
    fill() {
      ops.push(['fill']);
    },
    stroke() {
      ops.push(['stroke']);
    },
    fillRect(...a) {
      ops.push(['fillRect', ...a]);
    },
    fillText(...a) {
      ops.push(['fillText', ...a]);
    },
    setLineDash(a) {
      ops.push(['setLineDash', a]);
    },
    translate(...a) {
      ops.push(['translate', ...a]);
    },
  };
  for (const p of ['globalAlpha', 'strokeStyle', 'fillStyle', 'lineWidth', 'lineCap', 'font', 'textBaseline', 'textAlign']) {
    let val;
    Object.defineProperty(ctx, p, {
      get() {
        return val;
      },
      set(v) {
        val = v;
        ops.push(['set', p, v]);
      },
      enumerable: true,
    });
  }
  return ctx;
}

test('partitions: old code blocks live in exactly one expected part', () => {
  const aParent = read('ability-link.js');
  const aModel = read('parts/ability-link/model.js');
  const aHooks = read('parts/ability-link/hooks.js');
  const bParent = read('biome-native.js');
  const bState = read('parts/biome-native/state.js');
  const bDraw = read('parts/biome-native/draw.js');
  const bHooks = read('parts/biome-native/hooks.js');
  const anchors = [
    [
      aModel,
      [aModel, aHooks, aParent],
      [
        'const COLORS = {',
        "field: '#4aa3ff'",
        "power: '#ff7b4a'",
        "guard: '#7bd88f'",
        "spiky: '#c58bff'",
        "const DEFAULT_COLOR = '#e8d7a8';",
        'const BADGE_W = 150;',
        'const BADGE_H = 26;',
        'const BADGE_MARGIN = 12;',
        'const BAR_H = 4;',
        'const COOLDOWN_MAX = 18;',
        'const COOL_LEFT = 12;',
        'const COOL_ALPHA = 0.3;',
        'const GLOW_ALPHA = 0.25;',
        'const RING_PAD = 16;',
        'const RING_PULSE = 3;',
        'const SPARK_COUNT = 4;',
        'const SPARK_R = 2.4;',
        'function clamp(x, lo, hi)',
        'function kindColor(k)',
        'function viewSize(ctx)',
        'function roundRect(ctx, x, y, w, h, r)',
      ],
    ],
    [
      aHooks,
      [aModel, aHooks, aParent],
      [
        'export function onSnapshot(state, f)',
        'export function drawWorld(ctx, cam, state)',
        'export function drawHud(ctx, state)',
        'Quote(state, ev)',
        "state.send({ f: 'ability-link', act: 'cycle' })",
        'ctx.setLineDash([6, 5])',
        'const partner = ',
        'const frac = 1 - clamp(',
      ],
    ],
    [
      bState,
      [bState, bDraw, bHooks, bParent],
      [
        'const BIOME_NAMES = Object.freeze',
        "'Route', 'Forest', 'Volcano'",
        'const TYPE_COLORS = Object.freeze',
        "grass: '#7bd88f'",
        'const TYPE_FALLBACK =',
        'const STRIP_W = 210;',
        'const STRIP_H = 46;',
        'const STRIP_GAP = 200;',
        'const CHIP_W = 48;',
        'const CHIP_H = 14;',
        'const CHIP_GAP = 4;',
        'const DIAL_R = 13;',
        'const COOLDOWN = 25;',
        'const READY_COLOR =',
        'const COOL_COLOR =',
        'const TRACK_COLOR =',
        'const PANEL_COLOR =',
        'const TEXT_COLOR =',
        'const CHIP_TEXT =',
        'const FONT = ',
        'let current = null;',
        'function clamp01(x)',
        'export const S = { v: null };',
        'export function setCurrent(v)',
        'export function getCurrent()',
      ],
    ],
    [
      bDraw,
      [bState, bDraw, bHooks, bParent],
      [
        'function screenSize(ctx, state)',
        'function roundedPath(ctx, x, y, w, h, r)',
        'function biomeName(state, v)',
        'function typeColor(type)',
        'export function drawStrip(ctx, state, v)',
        "ctx.fillText('F2', dialCx, dialCy + 0.5)",
        'ctx.arc(dialCx, dialCy, DIAL_R, -Math.PI / 2',
        'const label = name + ',
      ],
    ],
    [
      bHooks,
      [bState, bDraw, bHooks, bParent],
      ['export function onSnapshot(state, f)', 'export function drawHud(ctx, state)', 'F2(state)', "state.send({ f: 'biome-native', act: 'lure' })", 'this?.v ?? getCurrent()', 'setCurrent(v);'],
    ],
  ];
  for (const [owner, scope, list] of anchors) {
    for (const s of list) {
      assert.ok(owner.includes(s), `missing ${s}`);
      for (const other of scope) if (other !== owner) assert.ok(!other.includes(s), `anchor ${s} leaked`);
    }
  }
  const all = [aModel, aHooks, bState, bDraw, bHooks];
  const countAll = s => all.reduce((n, src) => n + src.split(s).length - 1, 0);
  for (const s of [
    'const COLORS = {',
    'function roundRect(ctx, x, y, w, h, r)',
    'export function drawWorld(ctx, cam, state)',
    'export function setCurrent(v)',
    'function roundedPath(ctx, x, y, w, h, r)',
    'export function drawStrip(ctx, state, v)',
  ])
    assert.equal(countAll(s), 1, s);
});

test('module graph and public surfaces: default-only, exact ids and hooks', () => {
  assert.deepEqual(Object.keys(nsA), ['default']);
  assert.deepEqual(Object.keys(modA), ['id', 'on', 'v', 'onSnapshot', 'drawWorld', 'drawHud', 'keys']);
  assert.deepEqual(Object.keys(nsB), ['default']);
  assert.deepEqual(Object.keys(modB).sort(), ['drawHud', 'id', 'keys', 'on', 'onSnapshot', 'v']);
  assert.equal(modA.id, 'ability-link');
  assert.equal(modA.on, true);
  assert.equal(modA.v, null);
  assert.equal(modA.onSnapshot, hooksA.onSnapshot);
  assert.equal(modA.drawWorld, hooksA.drawWorld);
  assert.equal(modA.drawHud, hooksA.drawHud);
  assert.equal(modA.keys, hooksA.keys);
  assert.deepEqual(Object.keys(modA.keys), ['Quote']);
  assert.equal(modB.id, 'biome-native');
  assert.equal(modB.on, true);
  assert.equal(modB.v, null);
  assert.equal(modB, stateB.S);
  assert.equal(modB.onSnapshot, hooksB.onSnapshot);
  assert.equal(modB.drawHud, hooksB.drawHud);
  assert.equal(modB.keys, hooksB.keys);
  assert.deepEqual(Object.keys(modB.keys), ['F2']);
  assert.deepEqual(Object.keys(modelA).sort(), [
    'BADGE_H',
    'BADGE_MARGIN',
    'BADGE_W',
    'BAR_H',
    'COLORS',
    'COOLDOWN_MAX',
    'COOL_ALPHA',
    'COOL_LEFT',
    'DEFAULT_COLOR',
    'GLOW_ALPHA',
    'RING_PAD',
    'RING_PULSE',
    'SPARK_COUNT',
    'SPARK_R',
    'clamp',
    'kindColor',
    'roundRect',
    'viewSize',
  ]);
  assert.deepEqual(Object.keys(hooksA).sort(), ['drawHud', 'drawWorld', 'keys', 'onSnapshot']);
  assert.deepEqual(Object.keys(stateB).sort(), [
    'BIOME_NAMES',
    'CHIP_GAP',
    'CHIP_H',
    'CHIP_TEXT',
    'CHIP_W',
    'COOLDOWN',
    'COOL_COLOR',
    'DIAL_R',
    'FONT',
    'PANEL_COLOR',
    'READY_COLOR',
    'S',
    'STRIP_GAP',
    'STRIP_H',
    'STRIP_W',
    'TEXT_COLOR',
    'TRACK_COLOR',
    'TYPE_COLORS',
    'TYPE_FALLBACK',
    'clamp01',
    'getCurrent',
    'setCurrent',
  ]);
  assert.deepEqual(Object.keys(drawB), ['drawStrip']);
  assert.deepEqual(Object.keys(hooksB).sort(), ['drawHud', 'keys', 'onSnapshot']);
  assert.deepEqual(importsOf(read('parts/ability-link/model.js')), []);
  assert.deepEqual(importsOf(read('parts/ability-link/hooks.js')), ['./model.js']);
  assert.deepEqual(importsOf(read('parts/biome-native/state.js')), []);
  assert.deepEqual(importsOf(read('parts/biome-native/draw.js')), ['./state.js']);
  assert.deepEqual(importsOf(read('parts/biome-native/hooks.js')).sort(), ['./draw.js', './state.js']);
  assert.deepEqual(importsOf(read('ability-link.js')), ['./parts/ability-link/hooks.js']);
  assert.deepEqual(importsOf(read('biome-native.js')).sort(), ['./parts/biome-native/hooks.js', './parts/biome-native/state.js']);
  assert.ok(!/export\s+(const|let|var|function|class|\{)/.test(read('ability-link.js')));
  assert.ok(!/export\s+(const|let|var|function|class|\{)/.test(read('biome-native.js')));
});

test('ability-link model helpers and constants are verbatim', () => {
  assert.deepEqual(modelA.COLORS, { field: '#4aa3ff', power: '#ff7b4a', guard: '#7bd88f', spiky: '#c58bff' });
  const consts = {
    DEFAULT_COLOR: '#e8d7a8',
    BADGE_W: 150,
    BADGE_H: 26,
    BADGE_MARGIN: 12,
    BAR_H: 4,
    COOLDOWN_MAX: 18,
    COOL_LEFT: 12,
    COOL_ALPHA: 0.3,
    GLOW_ALPHA: 0.25,
    RING_PAD: 16,
    RING_PULSE: 3,
    SPARK_COUNT: 4,
    SPARK_R: 2.4,
  };
  for (const [k, v] of Object.entries(consts)) assert.equal(modelA[k], v, k);
  assert.equal(modelA.clamp(5, 0, 3), 3);
  assert.equal(modelA.clamp(-1, 0, 3), 0);
  assert.equal(modelA.kindColor('spiky'), '#c58bff');
  assert.equal(modelA.kindColor('nope'), '#e8d7a8');
  assert.deepEqual(modelA.viewSize(null), { w: 960, h: 600 });
  assert.deepEqual(modelA.viewSize({ canvas: { width: 1000, height: 500 } }), { w: 1000, h: 500 });
  assert.deepEqual(modelA.viewSize({ canvas: { width: 1000, height: 500 }, getTransform: () => ({ d: 2 }) }), { w: 500, h: 250 });
  assert.deepEqual(modelA.viewSize({ canvas: { width: 0, height: 0 }, getTransform: () => ({ d: 0 }) }), { w: 960, h: 600 });
  const rc = recCtx();
  modelA.roundRect(rc, 10, 20, 40, 20, 8);
  assert.deepEqual(rc.ops, [
    ['beginPath'],
    ['moveTo', 18, 20],
    ['lineTo', 42, 20],
    ['quadraticCurveTo', 50, 20, 50, 28],
    ['lineTo', 50, 32],
    ['quadraticCurveTo', 50, 40, 42, 40],
    ['lineTo', 18, 40],
    ['quadraticCurveTo', 10, 40, 10, 32],
    ['lineTo', 10, 28],
    ['quadraticCurveTo', 10, 20, 18, 20],
    ['closePath'],
  ]);
});

test('ability-link onSnapshot guards, this.v parity and no mutation', () => {
  const frag = { l: 'Spark', k: 'field', t: 1, c: 0, i: 1 };
  const state = Object.freeze({ snap: Object.freeze({}), id: 4 });
  const f = Object.freeze({ 'ability-link': Object.freeze({ v: Object.freeze({ 4: frag }) }) });
  modA.onSnapshot.call(modA, state, f);
  assert.equal(modA.v, frag);
  const alt = { onSnapshot: hooksA.onSnapshot, v: null };
  alt.onSnapshot.call(alt, state, f);
  assert.equal(alt.v, frag);
  const cases = [
    [undefined, f],
    [{ snap: null, id: 4 }, f],
    [{ snap: {}, id: null }, f],
    [{ snap: {}, id: undefined }, f],
    [{ snap: {}, id: 4 }, undefined],
    [{ snap: {}, id: 4 }, { 'ability-link': { v: { 4: 'x' } } }],
    [{ snap: {}, id: 4 }, { 'ability-link': { v: { 4: 42 } } }],
  ];
  for (const [st, ff] of cases) {
    modA.onSnapshot.call(modA, st, ff);
    assert.equal(modA.v, null);
  }
});

test('ability-link drawWorld ring, glow, sparks and cooldown parity', () => {
  const state = { id: 7, now: 180, snap: { p: [{ id: 7, x: 100, y: 50, r: 20 }] } };
  const frag = { l: 'Spark', k: 'field', t: 1, c: 0, i: 0 };
  modA.onSnapshot.call(modA, state, { 'ability-link': { v: { 7: frag } } });
  const radius = 20 + 16 + 3 * Math.sin(180 / 90);
  const ctx = recCtx();
  modA.drawWorld.call(modA, ctx, { x: 0, y: 0 }, state);
  assert.deepEqual(
    ctx.ops.find(o => o[0] === 'translate'),
    ['translate', 100, 50],
  );
  assert.deepEqual(set(ctx.ops, 'lineCap', 'round'), [['set', 'lineCap', 'round']]);
  assert.equal(set(ctx.ops, 'globalAlpha', 0.25).length, 1);
  assert.equal(set(ctx.ops, 'strokeStyle', '#4aa3ff').length, 2);
  assert.equal(set(ctx.ops, 'lineWidth', 7).length, 1);
  assert.equal(set(ctx.ops, 'lineWidth', 2.5).length, 1);
  assert.deepEqual(
    ctx.ops.find(o => o[0] === 'setLineDash'),
    ['setLineDash', [6, 5]],
  );
  const arcs = ctx.ops.filter(o => o[0] === 'arc');
  assert.equal(arcs.length, 6);
  assert.deepEqual(arcs[0], ['arc', 0, 0, radius + 4, 0, Math.PI * 2]);
  assert.deepEqual(arcs[1], ['arc', 0, 0, radius, 0, Math.PI * 2]);
  for (let i = 0; i < 4; i++) {
    const a = 180 / 400 + i * 1.57;
    near(arcs[2 + i][1], Math.cos(a) * radius);
    near(arcs[2 + i][2], Math.sin(a) * radius);
    assert.equal(arcs[2 + i][3], 2.4);
  }
  assert.equal(ctx.ops.filter(o => o[0] === 'fill').length, 4);
  const altCtx = recCtx();
  hooksA.drawWorld.call({ v: frag }, altCtx, {}, state);
  assert.deepEqual(altCtx.ops, ctx.ops);
  modA.onSnapshot.call(modA, state, { 'ability-link': { v: { 7: { ...frag, t: 0, c: 13, k: 'zzz' } } } });
  const coolCtx = recCtx();
  modA.drawWorld.call(modA, coolCtx, {}, state);
  assert.equal(set(coolCtx.ops, 'globalAlpha', 0.3).length, 1);
  assert.equal(set(coolCtx.ops, 'strokeStyle', '#e8d7a8').length, 1);
  assert.equal(coolCtx.ops.filter(o => o[0] === 'arc').length, 1);
  assert.equal(coolCtx.ops.filter(o => o[0] === 'fill').length, 0);
  assert.equal(set(coolCtx.ops, 'globalAlpha', 0.25).length, 0);
  for (const st of [undefined, { id: 7, snap: { p: [] } }]) {
    modA.onSnapshot.call(modA, state, { 'ability-link': { v: { 7: frag } } });
    const empty = recCtx();
    modA.drawWorld.call(modA, empty, {}, st);
    assert.equal(empty.ops.length, 0);
  }
  modA.v = null;
  const none = recCtx();
  modA.drawWorld.call(modA, none, {}, state);
  assert.equal(none.ops.length, 0);
});

test('ability-link drawHud badge, cooldown bar, transform scaling and edge cases', () => {
  modA.v = { l: 'Bond', k: 'power', i: 2, c: 9, t: 0 };
  const ctx = recCtx();
  ctx.canvas = { width: 2000, height: 1400 };
  ctx.getTransform = () => ({ d: 2 });
  modA.drawHud.call(modA, ctx, {});
  assert.equal(set(ctx.ops, 'fillStyle', 'rgba(18,20,28,0.82)').length, 1);
  assert.equal(set(ctx.ops, 'strokeStyle', '#ff7b4a').length, 1);
  assert.deepEqual(texts(ctx.ops), [
    ['fillText', 'Bond', 845, 673],
    ['fillText', 'P3', 981, 673],
  ]);
  assert.deepEqual(
    ctx.ops.filter(o => o[0] === 'fillRect'),
    [
      ['fillRect', 843, 681, 140, 4],
      ['fillRect', 843, 681, 70, 4],
    ],
  );
  modA.v = { k: 'guard', l: '', i: undefined, c: 0 };
  const plain = recCtx();
  modA.drawHud.call(modA, plain, {});
  assert.deepEqual(texts(plain.ops), [
    ['fillText', '', 805, 573],
    ['fillText', 'P1', 941, 573],
  ]);
  assert.deepEqual(
    plain.ops.filter(o => o[0] === 'fillRect'),
    [
      ['fillRect', 803, 581, 140, 4],
      ['fillRect', 803, 581, 140, 4],
    ],
  );
  modA.v = { k: 'guard', l: 'X', i: 0, c: 99 };
  const full = recCtx();
  modA.drawHud.call(modA, full, {});
  assert.equal(full.ops.filter(o => o[0] === 'fillRect').length, 1);
  assert.equal(set(full.ops, 'strokeStyle', '#7bd88f').length, 1);
  modA.v = null;
  const empty = recCtx();
  modA.drawHud.call(modA, empty, {});
  assert.equal(empty.ops.length, 0);
});

test('ability-link Quote key sends cycle via call(mod) and returns true', () => {
  const calls = [];
  assert.equal(modA.keys.Quote.call(modA, { send: m => calls.push(m) }, {}), true);
  assert.deepEqual(calls, [{ f: 'ability-link', act: 'cycle' }]);
  assert.deepEqual(Object.keys(calls[0]), ['f', 'act']);
  assert.equal(modA.keys.Quote.call(modA, {}, {}), true);
  assert.equal(modA.keys.Quote.call(modA, null, {}), true);
  assert.equal(modA.keys.Quote.call(modA, undefined), true);
});

test('biome-native state constants and clamp01', () => {
  assert.ok(Object.isFrozen(stateB.BIOME_NAMES));
  assert.deepEqual([...stateB.BIOME_NAMES], ['Route', 'Forest', 'Volcano', 'Snowfield', 'Marsh', 'Cave', 'Desert', 'Islands', 'Hills', 'City', 'Haunted Grounds', 'Beach']);
  assert.ok(Object.isFrozen(stateB.TYPE_COLORS));
  assert.deepEqual(
    { ...stateB.TYPE_COLORS },
    {
      grass: '#7bd88f',
      bug: '#a3c559',
      fire: '#ff7b4a',
      water: '#4aa3ff',
      ice: '#8fd8ff',
      poison: '#c58bff',
      rock: '#c9a24a',
      dark: '#7a6a8a',
      ground: '#d9b36c',
      fighting: '#d97b6a',
      electric: '#ffe066',
      steel: '#b8c2cc',
      normal: '#e8d7a8',
      flying: '#9fc6ff',
      ghost: '#9a8fbf',
      psychic: '#ff8fb3',
      dragon: '#7b8cff',
      fairy: '#ffb3d9',
    },
  );
  const consts = {
    TYPE_FALLBACK: '#b8b8b8',
    STRIP_W: 210,
    STRIP_H: 46,
    STRIP_GAP: 200,
    CHIP_W: 48,
    CHIP_H: 14,
    CHIP_GAP: 4,
    DIAL_R: 13,
    COOLDOWN: 25,
    READY_COLOR: '#7bd88f',
    COOL_COLOR: '#9aa1ad',
    TRACK_COLOR: 'rgba(255,255,255,0.18)',
    PANEL_COLOR: 'rgba(16,18,26,0.74)',
    TEXT_COLOR: '#f4f1e6',
    CHIP_TEXT: '#14161c',
    FONT: 'ui-sans-serif, system-ui, sans-serif',
  };
  for (const [k, v] of Object.entries(consts)) assert.equal(stateB[k], v, k);
  assert.equal(stateB.clamp01(NaN), 0);
  assert.equal(stateB.clamp01(Infinity), 0);
  assert.equal(stateB.clamp01(-1), 0);
  assert.equal(stateB.clamp01(2), 1);
  assert.equal(stateB.clamp01(0.4), 0.4);
  stateB.setCurrent({ q: 1 });
  assert.deepEqual(stateB.getCurrent(), { q: 1 });
  stateB.setCurrent(null);
  assert.equal(stateB.getCurrent(), null);
});

test('biome-native onSnapshot guards, current sync and no mutation', () => {
  const frag = { b: 1, n: 2, t: ['grass'], c: 0 };
  const state = Object.freeze({ snap: Object.freeze({}), id: 5 });
  const f = Object.freeze({ 'biome-native': Object.freeze({ v: Object.freeze({ 5: frag }) }) });
  modB.onSnapshot.call(modB, state, f);
  assert.equal(modB.v, frag);
  assert.equal(stateB.getCurrent(), frag);
  const alt = { v: null, onSnapshot: hooksB.onSnapshot };
  alt.onSnapshot.call(alt, state, f);
  assert.equal(alt.v, frag);
  assert.equal(stateB.getCurrent(), frag);
  const cases = [
    [null, f],
    [undefined, f],
    [{ snap: null, id: 5 }, f],
    [{ snap: {}, id: null }, f],
    [{ snap: {}, id: undefined }, f],
    [{ snap: {}, id: 5 }, undefined],
    [{ snap: {}, id: 5 }, {}],
  ];
  for (const [st, ff] of cases) {
    modB.onSnapshot.call(modB, st, ff);
    assert.equal(modB.v, null);
    assert.equal(stateB.getCurrent(), null);
  }
});

test('biome-native drawStrip / drawHud chips, label, dial and fallbacks', () => {
  const state = { W: 800, H: 600, me: { biome: 1 } };
  const v = { b: 1, n: 3, t: ['grass', 'fire', 'water'], c: 0 };
  modB.onSnapshot.call(modB, { snap: {}, id: 5 }, { 'biome-native': { v: { 5: v } } });
  const ctx = recCtx();
  modB.drawHud.call(modB, ctx, state);
  assert.equal(set(ctx.ops, 'fillStyle', 'rgba(16,18,26,0.74)').length, 1);
  assert.equal(set(ctx.ops, 'strokeStyle', 'rgba(255,255,255,0.12)').length, 1);
  assert.deepEqual(
    ctx.ops.filter(o => o[0] === 'rect'),
    [['rect', 588, 358, 166, 16]],
  );
  assert.deepEqual(texts(ctx.ops), [
    ['fillText', 'Forest \u00b7 Sightings 3', 588, 366],
    ['fillText', 'grass', 612, 386.5],
    ['fillText', 'fire', 664, 386.5],
    ['fillText', 'water', 716, 386.5],
    ['fillText', 'F2', 771, 377.5],
  ]);
  for (const col of ['#7bd88f', '#ff7b4a', '#4aa3ff']) assert.ok(set(ctx.ops, 'fillStyle', col).length >= 1, col);
  assert.equal(set(ctx.ops, 'fillStyle', '#14161c').length, 3);
  assert.deepEqual(
    ctx.ops.filter(o => o[0] === 'arc'),
    [
      ['arc', 771, 377, 13, 0, Math.PI * 2],
      ['arc', 771, 377, 13, 0, Math.PI * 2],
    ],
  );
  assert.equal(set(ctx.ops, 'strokeStyle', 'rgba(255,255,255,0.18)').length, 1);
  assert.equal(set(ctx.ops, 'strokeStyle', '#7bd88f').length, 1);
  const baseOps = ctx.ops.slice();
  for (const self of [{}, modB]) {
    const altCtx = recCtx();
    hooksB.drawHud.call(self, altCtx, state);
    assert.deepEqual(altCtx.ops, baseOps);
  }
  modB.v = { b: 1, n: 3, t: ['grass'], c: 12.5 };
  const cool = recCtx();
  modB.drawHud.call(modB, cool, state);
  const coolArcs = cool.ops.filter(o => o[0] === 'arc');
  assert.equal(coolArcs.length, 2);
  assert.deepEqual(coolArcs[0], ['arc', 771, 377, 13, 0, Math.PI * 2]);
  assert.equal(coolArcs[1][4], -Math.PI / 2);
  near(coolArcs[1][5], Math.PI / 2);
  assert.equal(set(cool.ops, 'strokeStyle', '#9aa1ad').length, 1);
  assert.ok(!texts(cool.ops).some(o => o[1] === 'F2'));
  modB.v = { b: 1, n: 3, t: ['grass'], c: 50 };
  const maxCool = recCtx();
  modB.drawHud.call(modB, maxCool, state);
  near(maxCool.ops.filter(o => o[0] === 'arc')[1][5], -Math.PI / 2 + Math.PI * 2);
  modB.v = { b: 1, n: 3, t: ['grass'], c: NaN };
  const nanCool = recCtx();
  modB.drawHud.call(modB, nanCool, state);
  assert.ok(texts(nanCool.ops).some(o => o[1] === 'F2'));
  modB.v = { b: 99, n: 2.6, t: ['mystery', '', 'grass', 'fire', 'water'], c: 0 };
  const named = recCtx();
  drawB.drawStrip(named, { W: 800, H: 600, me: { biome: 2 } }, modB.v);
  assert.equal(texts(named.ops)[0][1], 'Volcano \u00b7 Sightings 3');
  assert.equal(texts(named.ops).filter(o => o[1] !== 'F2').length, 3);
  assert.ok(set(named.ops, 'fillStyle', '#b8b8b8').length >= 1);
  const strBiome = recCtx();
  drawB.drawStrip(strBiome, { W: 800, H: 600, me: { biome: 'Meadow' } }, { n: -5, t: 'no', c: 0 });
  assert.equal(texts(strBiome.ops)[0][1], 'Meadow \u00b7 Sightings 0');
  const wilds = recCtx();
  drawB.drawStrip(wilds, { W: 800, H: 600 }, { n: 'x', c: 0 });
  assert.equal(texts(wilds.ops)[0][1], 'Wilds \u00b7 Sightings 0');
  assert.equal(set(wilds.ops, 'fillStyle', '#b8b8b8').length, 0);
  const tctx = recCtx();
  tctx.canvas = { width: 1600, height: 900 };
  tctx.getTransform = () => ({ a: 2, d: 1.5 });
  drawB.drawStrip(tctx, {}, { b: 1, n: 0, t: ['grass'], c: 0 });
  assert.deepEqual(
    tctx.ops.find(o => o[0] === 'moveTo'),
    ['moveTo', 588, 354],
  );
  const rctx = recCtx();
  rctx.canvas = { width: 1600, height: 900 };
  rctx.getTransform = () => ({ a: 2, d: 1.5 });
  rctx.roundRect = (...a) => rctx.ops.push(['roundRect', ...a]);
  drawB.drawStrip(rctx, {}, { b: 1, n: 0, t: ['grass'], c: 0 });
  assert.deepEqual(
    rctx.ops.find(o => o[0] === 'roundRect'),
    ['roundRect', 580, 354, 210, 46, 8],
  );
  const throwCtx = recCtx();
  throwCtx.canvas = { width: 1600, height: 900 };
  throwCtx.getTransform = () => {
    throw new Error('x');
  };
  drawB.drawStrip(throwCtx, {}, { b: 1, n: 0, t: [], c: 0 });
  assert.deepEqual(
    throwCtx.ops.find(o => o[0] === 'moveTo'),
    ['moveTo', 1388, 654],
  );
  const zero = recCtx();
  drawB.drawStrip(zero, { W: 0, H: 600 }, { b: 1, c: 0 });
  assert.equal(zero.ops.length, 0);
  modB.v = null;
  stateB.setCurrent(null);
  const none = recCtx();
  modB.drawHud.call(modB, none, state);
  hooksB.drawHud.call({}, none, state);
  assert.equal(none.ops.length, 0);
});

test('biome-native F2 key guards and lure payload', () => {
  assert.equal(modB.keys.F2.call(modB, null), false);
  assert.equal(modB.keys.F2.call(modB, {}), false);
  assert.equal(modB.keys.F2.call(modB, undefined), false);
  assert.equal(modB.keys.F2.call(modB, { send: null }), false);
  const calls = [];
  assert.equal(modB.keys.F2.call(modB, { send: m => calls.push(m) }), true);
  assert.deepEqual(calls, [{ f: 'biome-native', act: 'lure' }]);
  assert.deepEqual(Object.keys(calls[0]), ['f', 'act']);
});
