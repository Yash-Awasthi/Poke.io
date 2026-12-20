// P0-s7f-1b: terrain-react and sustain-aura client part splits.
// Asserts source line partition, parent surface parity, hook/key behaviour and
// recording-context draw parity for both modules.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const load = rel => import(pathToFileURL(path.join(ROOT, rel)).href);

const trParentSrc = read('public/js/features/terrain-react.js');
const trDrawSrc = read('public/js/features/parts/terrain-react/draw.js');
const trHooksSrc = read('public/js/features/parts/terrain-react/hooks.js');
const saParentSrc = read('public/js/features/sustain-aura.js');
const saStateSrc = read('public/js/features/parts/sustain-aura/state.js');
const saDrawSrc = read('public/js/features/parts/sustain-aura/draw.js');
const saHooksSrc = read('public/js/features/parts/sustain-aura/hooks.js');

const [trMod, trDrawMod, trHooksMod, saMod, saStateMod, saDrawMod, saHooksMod] = await Promise.all([
  load('public/js/features/terrain-react.js'),
  load('public/js/features/parts/terrain-react/draw.js'),
  load('public/js/features/parts/terrain-react/hooks.js'),
  load('public/js/features/sustain-aura.js'),
  load('public/js/features/parts/sustain-aura/state.js'),
  load('public/js/features/parts/sustain-aura/draw.js'),
  load('public/js/features/parts/sustain-aura/hooks.js'),
]);

const terrainReact = trMod.default;
const sustainAura = saMod.default;

function linesOf(src) {
  return src.split(/\r?\n/).map(l => l.trim());
}

function importsOf(src) {
  return [...src.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(m => m[1]);
}

function assertPartition(parts, groups) {
  for (const [part, sigs] of Object.entries(groups)) {
    for (const sig of sigs) {
      assert.equal(linesOf(parts[part]).filter(l => l === sig).length, 1, `${part} must contain once: ${sig}`);
      for (const [other, src] of Object.entries(parts)) {
        if (other === part) continue;
        assert.equal(linesOf(src).filter(l => l === sig).length, 0, `${other} must not contain: ${sig}`);
      }
    }
  }
}

function recorder(width = 1000, height = 600, transform = null) {
  const calls = [];
  const ctx = {
    canvas: { width, height },
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    save() {
      calls.push(['save']);
    },
    restore() {
      calls.push(['restore']);
    },
    beginPath() {
      calls.push(['beginPath']);
    },
    closePath() {
      calls.push(['closePath']);
    },
    moveTo(x, y) {
      calls.push(['moveTo', x, y]);
    },
    lineTo(x, y) {
      calls.push(['lineTo', x, y]);
    },
    arc(x, y, r) {
      calls.push(['arc', x, y, r]);
    },
    fill() {
      calls.push(['fill', this.fillStyle]);
    },
    stroke() {
      calls.push(['stroke', this.strokeStyle, this.lineWidth, this.globalAlpha]);
    },
    fillRect(x, y, w, h) {
      calls.push(['fillRect', x, y, w, h, this.fillStyle]);
    },
    strokeRect(x, y, w, h) {
      calls.push(['strokeRect', x, y, w, h, this.strokeStyle]);
    },
    fillText(t, x, y) {
      calls.push(['fillText', t, x, y]);
    },
  };
  if (transform) ctx.getTransform = () => transform;
  return { ctx, calls };
}

test('terrain-react old ranges 1-149 and 158-236 partition into draw and hooks parts', () => {
  assertPartition(
    { draw: trDrawSrc, hooks: trHooksSrc },
    {
      draw: [
        '// Terrain resonance HUD.',
        'export const TAU = Math.PI * 2;',
        'export const FLASH_MS = 500;',
        'export const FLASH_ALPHA = 0.7;',
        'export const PIP_COUNT = 3;',
        'export const PIP_RADIUS = 4;',
        'export const HUD_STACK_CLEAR = 64;',
        "export const HUD_DIM = 'rgba(184, 184, 184, 0.28)';",
        "conduct: '#ffe066',",
        "export const DEFAULT_COLOR = '#b8b8b8';",
        "conduct: 'Surge',",
        'export function kindColor(kind) {',
        'return COLORS[kind] || DEFAULT_COLOR;',
        'export function kindLabel(kind) {',
        "return LABEL[kind] || String(kind || '');",
        'export function chargeCount(v) {',
        'export function rowFor(state) {',
        'export function saveCtx(ctx) {',
        'export function restoreCtx(ctx, saved) {',
        'export function viewSize(ctx) {',
        'export function drawPips(ctx, row, v, color) {',
        'export function drawFlashRing(ctx, row, color, state) {',
        'export function drawTickBar(ctx, x, y, n, color) {',
      ],
      hooks: [
        'export function onSnapshot(state, f) {',
        'if (prev && prev.k && prevN > 0 && nextN === 0) {',
        'this.flashAt = state && Number.isFinite(state.now) ? state.now : 0;',
        'export function drawWorld(ctx, cam, state) {',
        'drawFlashRing.call(this, ctx, row, color, state);',
        'export function drawHud(ctx, state) {',
        "const label = kindLabel(v.k) + ' ' + n + '/' + PIP_COUNT;",
        "state.send({ f: 'terrain-react', act: 'info' });",
        'export const keys = {',
        'Slash(state) {',
      ],
    },
  );
  assert.deepEqual(importsOf(trDrawSrc), []);
  assert.deepEqual(importsOf(trHooksSrc), ['./draw.js']);
  assert.deepEqual(importsOf(trParentSrc), ['./parts/terrain-react/hooks.js']);
  assert.ok(!trParentSrc.includes('const TAU = Math.PI * 2;'));
  assert.ok(!trParentSrc.includes('function rowFor(state)'));
});

test('terrain-react parent is default-only with exact keys and named hook bindings', () => {
  assert.deepEqual(Object.keys(trMod), ['default']);
  assert.deepEqual(Object.keys(terrainReact), ['id', 'on', 'v', 'prevN', 'flashAt', 'onSnapshot', 'drawWorld', 'drawHud', 'keys']);
  assert.equal(terrainReact.id, 'terrain-react');
  assert.equal(terrainReact.on, true);
  assert.equal(terrainReact.v, null);
  assert.equal(terrainReact.prevN, 0);
  assert.equal(terrainReact.flashAt, -9999);
  assert.equal(terrainReact.onSnapshot, trHooksMod.onSnapshot);
  assert.equal(terrainReact.drawWorld, trHooksMod.drawWorld);
  assert.equal(terrainReact.drawHud, trHooksMod.drawHud);
  assert.equal(terrainReact.keys, trHooksMod.keys);
});

test('terrain-react draw helpers keep palette, labels and geometry guards', () => {
  assert.equal(trDrawMod.kindColor('conduct'), '#ffe066');
  assert.equal(trDrawMod.kindColor('firePatch'), '#ff7b4a');
  assert.equal(trDrawMod.kindColor('icePatch'), '#8fd8ff');
  assert.equal(trDrawMod.kindColor('other'), '#b8b8b8');
  assert.equal(trDrawMod.kindLabel('conduct'), 'Surge');
  assert.equal(trDrawMod.kindLabel('firePatch'), 'Wildfire');
  assert.equal(trDrawMod.kindLabel('icePatch'), 'Freeze');
  assert.equal(trDrawMod.kindLabel('other'), 'other');
  assert.equal(trDrawMod.kindLabel(null), '');
  assert.equal(trDrawMod.chargeCount(null), 0);
  assert.equal(trDrawMod.chargeCount({ n: 'bad' }), 0);
  assert.equal(trDrawMod.chargeCount({ n: 0 }), 0);
  assert.equal(trDrawMod.chargeCount({ n: 2.9 }), 2);
  assert.equal(trDrawMod.chargeCount({ n: 9 }), 3);
  assert.equal(trDrawMod.rowFor(null), null);
  assert.equal(trDrawMod.rowFor({ id: 'a', snap: {} }), null);
  assert.equal(trDrawMod.rowFor({ id: 'a', snap: { p: [{ id: 'b' }] } }), null);
  assert.equal(trDrawMod.rowFor({ id: 'a', snap: { p: [{ id: 'b' }, { id: 'a' }] } }).id, 'a');
  assert.equal(trDrawMod.saveCtx(null), false);
  assert.equal(trDrawMod.saveCtx({}), false);
  trDrawMod.restoreCtx(null, true);
  assert.deepEqual(trDrawMod.viewSize({ canvas: { width: 800, height: 600 }, getTransform: () => ({ a: 2, d: 3 }) }), {
    w: 400,
    h: 200,
  });
  assert.deepEqual(
    trDrawMod.viewSize({
      canvas: { width: 800, height: 600 },
      getTransform: () => {
        throw new Error('no');
      },
    }),
    { w: 800, h: 600 },
  );
  assert.deepEqual(trDrawMod.viewSize(null), { w: 0, h: 0 });
});

test('terrain-react onSnapshot tracks charges and detonation flash timing', () => {
  terrainReact.v = null;
  terrainReact.prevN = 0;
  terrainReact.flashAt = -9999;
  const f1 = Object.freeze({
    'terrain-react': Object.freeze({ v: Object.freeze({ p1: Object.freeze({ k: 'conduct', n: 2 }) }) }),
  });
  terrainReact.onSnapshot({ id: 'p1', now: 100 }, f1);
  assert.deepEqual(terrainReact.v, { k: 'conduct', n: 2 });
  assert.equal(terrainReact.prevN, 2);
  assert.equal(terrainReact.flashAt, -9999);

  // Cap at PIP_COUNT; drop to zero while still charged does not fire.
  terrainReact.onSnapshot({ id: 'p1', now: 150 }, { 'terrain-react': { v: { p1: { k: 'firePatch', n: 9 } } } });
  assert.equal(terrainReact.prevN, 3);
  assert.equal(terrainReact.flashAt, -9999);

  // Discharge of a charged resonance fires the flash at state.now.
  terrainReact.onSnapshot({ id: 'p1', now: 420 }, { 'terrain-react': { v: { p1: { k: 'firePatch', n: 0 } } } });
  assert.equal(terrainReact.prevN, 0);
  assert.equal(terrainReact.flashAt, 420);
  assert.deepEqual(terrainReact.v, { k: 'firePatch', n: 0 });

  // Missing/empty fragments and non-finite now fall back safely.
  terrainReact.v = null;
  terrainReact.prevN = 0;
  terrainReact.flashAt = -9999;
  terrainReact.onSnapshot(null, null);
  assert.equal(terrainReact.v, null);
  assert.equal(terrainReact.prevN, 0);
  terrainReact.onSnapshot({ id: 'p1' }, { 'terrain-react': { v: { p1: 5 } } });
  assert.equal(terrainReact.v, null);
  terrainReact.onSnapshot({ id: 'p1', now: 10 }, { 'terrain-react': { v: { p1: { k: 'icePatch', n: 1 } } } });
  terrainReact.onSnapshot({ id: 'p1', now: NaN }, { 'terrain-react': { v: { p1: { k: 'icePatch', n: 0 } } } });
  assert.equal(terrainReact.flashAt, 0);
});

test('terrain-react keys.Slash sends info and always returns true', () => {
  const sent = [];
  const state = { send: m => sent.push(m) };
  assert.equal(terrainReact.keys.Slash.call(terrainReact, state), true);
  assert.deepEqual(sent, [{ f: 'terrain-react', act: 'info' }]);
  assert.equal(terrainReact.keys.Slash.call(terrainReact, {}), true);
  assert.equal(terrainReact.keys.Slash.call(terrainReact, null), true);
  assert.equal(sent.length, 1);
  assert.equal(terrainReact.keys.Slash.call(terrainReact, { send: null }), true);
});

test('terrain-react drawWorld and drawHud recording parity (pips, flash ring, label, ticks)', () => {
  terrainReact.v = { k: 'conduct', n: 2 };
  terrainReact.prevN = 2;
  terrainReact.flashAt = 1000;
  const row = { id: 'p1', x: 10, y: 20, r: 20 };
  const state = Object.freeze({ id: 'p1', now: 1100, snap: { p: [row] } });

  const world = recorder(1000, 600);
  terrainReact.drawWorld(world.ctx, null, state);
  assert.equal(world.calls[0][0], 'save');
  assert.equal(world.calls[world.calls.length - 1][0], 'restore');
  const arcs = world.calls.filter(c => c[0] === 'arc');
  assert.equal(arcs.length, 4);
  for (let i = 0; i < 3; i++) assert.equal(arcs[i][3], 4);
  assert.ok(Math.abs(arcs[3][3] - (20 + 12 + 100 / 8)) < 1e-9);
  assert.deepEqual(arcs[3].slice(1, 3), [10, 20]);
  assert.equal(world.calls.filter(c => c[0] === 'fill').length, 2);
  const strokes = world.calls.filter(c => c[0] === 'stroke');
  assert.equal(strokes.length, 2);
  assert.deepEqual(strokes[1].slice(1, 3), ['#ffe066', 3]);
  assert.ok(Math.abs(strokes[1][3] - 0.7 * (1 - 100 / 500)) < 1e-9);

  // Flash ring expired at FLASH_MS; null ctx and missing row draw nothing.
  const late = recorder(1000, 600);
  terrainReact.drawWorld(late.ctx, null, { id: 'p1', now: 1500, snap: { p: [row] } });
  assert.equal(late.calls.filter(c => c[0] === 'arc').length, 3);
  const none = recorder(1000, 600);
  terrainReact.drawWorld(null, null, state);
  terrainReact.drawWorld(none.ctx, null, { id: 'p1', now: 1100, snap: { p: [{ id: 'other' }] } });
  assert.equal(none.calls.length, 0);

  terrainReact.flashAt = -9999;
  const hud = recorder(1000, 600);
  terrainReact.drawHud(hud.ctx, { id: 'p1' });
  const texts = hud.calls.filter(c => c[0] === 'fillText');
  assert.equal(texts.length, 1);
  assert.deepEqual(texts[0].slice(1), ['Surge 2/3', 906, 510]);
  const rects = hud.calls.filter(c => c[0] === 'fillRect');
  assert.equal(rects.length, 4);
  assert.deepEqual(rects[0].slice(1), [900, 508, 90, 18, 'rgba(10, 14, 20, 0.72)']);
  assert.equal(rects[1][5], '#ffe066');
  assert.equal(rects[2][5], '#ffe066');
  assert.equal(rects[3][5], 'rgba(184, 184, 184, 0.28)');
  const srect = hud.calls.filter(c => c[0] === 'strokeRect');
  assert.deepEqual(srect[0].slice(1), [900.5, 508.5, 89, 17, '#ffe066']);

  // Scaled transform shrinks the view size used for HUD placement.
  const scaled = recorder(1000, 600, { a: 2, d: 2 });
  terrainReact.drawHud(scaled.ctx, { id: 'p1' });
  assert.deepEqual(scaled.calls.filter(c => c[0] === 'fillText')[0].slice(1), ['Surge 2/3', 406, 210]);

  // Zero charge or null ctx: no HUD draw.
  terrainReact.v = { k: 'conduct', n: 0 };
  const quiet = recorder(1000, 600);
  terrainReact.drawHud(quiet.ctx, { id: 'p1' });
  terrainReact.drawHud(null, { id: 'p1' });
  assert.equal(quiet.calls.length, 0);
  terrainReact.v = null;
});

test('sustain-aura old ranges 1-12, 14-95 and 104-176 partition into state, draw and hooks parts', () => {
  assertPartition(
    { state: saStateSrc, draw: saDrawSrc, hooks: saHooksSrc },
    {
      state: [
        '// Sustain aura HUD: orbit motes, stack bar, bench mend row and Second Wind pip. Canvas only, no DOM.',
        "export const HOT_GREEN = '#7bd88f';",
        "export const WIND_YELLOW = '#ffe066';",
        "export const WIND_GREY = '#6b7280';",
        'export const BAR_W = 72;',
        'export const BAR_H = 10;',
        'export const SEG_W = BAR_W / 3;',
        'export const RING_MS = 450;',
        'export const S = { v: null, show: true, westAt: -9999, _prevH: 0 };',
        'export function selfOf(ctx) {',
        "return ctx && typeof ctx === 'object' ? ctx : S;",
      ],
      draw: [
        'export function screenSize(ctx) {',
        'export function activeHots(me) {',
        'export function drawDiamond(ctx, cx, cy, r, fill) {',
        'export function drawStackPanel(ctx, state, v, x, y) {',
        'const labels = activeHots(state.me);',
        'ctx.strokeRect(x - 1.5, y - 1.5, BAR_W + 3, BAR_H + 3);',
        'const party = Array.isArray(state.me?.party) ? state.me.party : [];',
      ],
      hooks: [
        'export function onSnapshot(state, f) {',
        "const v = f?.['sustain-aura']?.v?.[state?.id] || null;",
        'if (v && self._prevH >= 3 && h < 3) self.westAt = state?.now ?? 0;',
        'if (!Number.isFinite(self.westAt)) self.westAt = -9999;',
        'export function drawHud(ctx, state) {',
        'if (self.show !== false) drawStackPanel(ctx, state, v, x, y);',
        'drawDiamond(ctx, x + BAR_W + (self.show !== false ? 112 : 10), y + BAR_H / 2, 6, ready ? WIND_YELLOW : WIND_GREY);',
        'export function drawWorld(ctx, cam, state) {',
        'const age = now - (self.westAt ?? -9999);',
        'export const keys = {',
        'F3(state, ev) {',
        'self.show = self.show === false;',
        "if (typeof state?.send === 'function') state.send({ f: 'sustain-aura', act: 'info' });",
      ],
    },
  );
  assert.equal(linesOf(saHooksSrc).filter(l => l === 'const self = selfOf(this);').length, 4);
  assert.deepEqual(importsOf(saStateSrc), []);
  assert.deepEqual(importsOf(saDrawSrc), ['./state.js']);
  assert.deepEqual(importsOf(saHooksSrc), ['./state.js', './draw.js']);
  assert.deepEqual(importsOf(saParentSrc), ['./parts/sustain-aura/state.js', './parts/sustain-aura/hooks.js']);
  assert.ok(!saParentSrc.includes("const HOT_GREEN = '#7bd88f';"));
  assert.ok(!saParentSrc.includes('drawStackPanel'));
});

test('sustain-aura parent is the single default object S with exact keys and no named exports', () => {
  assert.deepEqual(Object.keys(saMod), ['default']);
  assert.equal(sustainAura, saStateMod.S);
  assert.deepEqual(Object.keys(sustainAura), ['v', 'show', 'westAt', '_prevH', 'id', 'on', 'onSnapshot', 'drawHud', 'drawWorld', 'keys']);
  assert.equal(sustainAura.id, 'sustain-aura');
  assert.equal(sustainAura.on, true);
  assert.equal(sustainAura.onSnapshot, saHooksMod.onSnapshot);
  assert.equal(sustainAura.drawHud, saHooksMod.drawHud);
  assert.equal(sustainAura.drawWorld, saHooksMod.drawWorld);
  assert.equal(sustainAura.keys, saHooksMod.keys);
  assert.equal(saStateMod.selfOf(null), sustainAura);
  assert.equal(saStateMod.selfOf(undefined), sustainAura);
  assert.equal(saStateMod.selfOf('x'), sustainAura);
  assert.equal(saStateMod.selfOf(sustainAura), sustainAura);
  const other = { v: 1 };
  assert.equal(saStateMod.selfOf(other), other);
});

test('sustain-aura draw helpers keep screen defaults and hot label filtering', () => {
  assert.deepEqual(saDrawMod.activeHots(null), []);
  assert.deepEqual(saDrawMod.activeHots({ hots: 'nope' }), []);
  assert.deepEqual(saDrawMod.activeHots({ hots: ['a', { mv: 'b' }, null, '', { mv: '' }] }), ['a', 'b']);
  assert.deepEqual(saDrawMod.screenSize(null), { W: 960, H: 540 });
  assert.deepEqual(saDrawMod.screenSize({ canvas: { width: 800, height: 600 }, getTransform: () => ({ a: 2, d: 2 }) }), {
    W: 400,
    H: 300,
  });
  assert.deepEqual(
    saDrawMod.screenSize({
      canvas: { width: 800, height: 600 },
      getTransform: () => {
        throw new Error('no');
      },
    }),
    { W: 800, H: 600 },
  );
});

function resetSustain() {
  sustainAura.v = null;
  sustainAura.show = true;
  sustainAura.westAt = -9999;
  sustainAura._prevH = 0;
}

test('sustain-aura onSnapshot tracks westAt transition, non-finite guard and never sends', () => {
  resetSustain();
  const sent = [];
  const send = m => sent.push(m);
  const snap = (h, now) => ({ 'sustain-aura': { v: { p1: Object.freeze({ h, b: 0, w: 2 }) } } });

  sustainAura.onSnapshot({ id: 'p1', now: 700, send, me: null }, snap(3, 700));
  assert.deepEqual(sustainAura.v, { h: 3, b: 0, w: 2 });
  assert.equal(sustainAura._prevH, 3);
  assert.equal(sustainAura.westAt, -9999);

  sustainAura.onSnapshot({ id: 'p1', now: 800, send }, snap(3, 800));
  assert.equal(sustainAura.westAt, -9999);

  sustainAura.onSnapshot({ id: 'p1', now: 900, send }, snap(2, 900));
  assert.equal(sustainAura._prevH, 2);
  assert.equal(sustainAura.westAt, 900);
  assert.deepEqual(sent, []);

  // Rising back to 3 does not move westAt; a later drop to 0 from full does.
  sustainAura.onSnapshot({ id: 'p1', now: 950, send }, snap(3, 950));
  assert.equal(sustainAura.westAt, 900);
  sustainAura.onSnapshot({ id: 'p1', now: 1000, send }, snap(0, 1000));
  assert.equal(sustainAura.westAt, 1000);
  assert.equal(sustainAura._prevH, 0);

  // Missing fragment clears v and h, leaves westAt alone.
  sustainAura.onSnapshot({ id: 'p1', now: 1200, send }, null);
  assert.equal(sustainAura.v, null);
  assert.equal(sustainAura._prevH, 0);
  assert.equal(sustainAura.westAt, 1000);

  // Non-finite state.now sets NaN, then the finite guard resets westAt.
  sustainAura.onSnapshot({ id: 'p1', now: 1300, send }, snap(3, 1300));
  sustainAura.onSnapshot({ id: 'p1', now: NaN, send }, snap(1, NaN));
  assert.equal(sustainAura.westAt, -9999);

  // Unbound this falls back to the default object S; undefined trigger is 0.
  resetSustain();
  saHooksMod.onSnapshot.call(undefined, { id: 'p1' }, { 'sustain-aura': { v: { p1: { h: 3 } } } });
  assert.deepEqual(sustainAura.v, { h: 3 });
  assert.equal(sustainAura._prevH, 3);
  sustainAura.onSnapshot({ id: 'p1' }, { 'sustain-aura': { v: { p1: { h: 2 } } } });
  assert.equal(sustainAura.westAt, 0);
  assert.deepEqual(sent, []);
});

test('sustain-aura keys.F3 toggles show on default object and sends info', () => {
  resetSustain();
  const sent = [];
  const state = { send: m => sent.push(m) };
  assert.equal(sustainAura.keys.F3.call(sustainAura, state, {}), true);
  assert.equal(sustainAura.show, false);
  assert.deepEqual(sent, [{ f: 'sustain-aura', act: 'info' }]);
  assert.equal(sustainAura.keys.F3.call(sustainAura, {}, {}), true);
  assert.equal(sustainAura.show, true);
  assert.equal(sent.length, 1);
  // Registry-style call without a bound object still resolves S.
  assert.equal(sustainAura.keys.F3.call(undefined, undefined, {}), true);
  assert.equal(sustainAura.show, false);
  assert.equal(sustainAura.keys.F3.call(null, null, null), true);
  assert.equal(sustainAura.show, true);
  assert.equal(sent.length, 1);
});

test('sustain-aura drawHud and drawWorld recording parity (panel, label, dots, diamond, motes, ring)', () => {
  resetSustain();
  sustainAura.v = { h: 2, b: 0, w: 0 };
  sustainAura.westAt = 1000;
  sustainAura._prevH = 2;
  const state = {
    id: 'p1',
    now: 1100,
    me: { hots: ['ember', { mv: 'mend' }, 'longer-than-fourteen-chars'], party: [{ ht: 2 }, { ht: 0 }] },
    snap: { p: [{ id: 'p1', x: 50, y: 60, r: 20 }] },
  };

  const hud = recorder(800, 600);
  sustainAura.drawHud(hud.ctx, state);
  assert.equal(hud.calls[0][0], 'save');
  assert.equal(hud.calls[hud.calls.length - 1][0], 'restore');
  const rects = hud.calls.filter(c => c[0] === 'fillRect');
  assert.equal(rects.length, 4);
  assert.deepEqual(rects[0].slice(1), [10, 448, 76, 14, 'rgba(10, 18, 14, 0.72)']);
  assert.deepEqual(rects[1].slice(1), [13, 450, 22, 10, '#7bd88f']);
  assert.deepEqual(rects[2].slice(1), [37, 450, 22, 10, '#7bd88f']);
  assert.deepEqual(rects[3].slice(1), [61, 450, 22, 10, 'rgba(123, 216, 143, 0.16)']);
  const srect = hud.calls.filter(c => c[0] === 'strokeRect');
  assert.deepEqual(srect[0].slice(1), [10.5, 448.5, 75, 13, 'rgba(123, 216, 143, 0.55)']);
  const text = hud.calls.filter(c => c[0] === 'fillText');
  assert.equal(text.length, 1);
  assert.deepEqual(text[0].slice(1), ['ember, mend', 92, 455]);
  const arcs = hud.calls.filter(c => c[0] === 'arc');
  assert.equal(arcs.length, 2);
  assert.deepEqual(arcs[0].slice(1, 4), [17, 472, 4]);
  assert.deepEqual(arcs[1].slice(1, 4), [31, 472, 4]);
  assert.deepEqual(hud.calls.filter(c => c[0] === 'moveTo')[0].slice(1), [196, 449]);
  assert.equal(hud.calls.filter(c => c[0] === 'fill' && c[1] === '#ffe066').length, 1);
  assert.equal(hud.calls.filter(c => c[0] === 'stroke' && c[1] === 'rgba(123, 216, 143, 0.6)').length, 1);

  // show=false hides the panel; a ready Second Wind diamond still draws left.
  resetSustain();
  sustainAura.show = false;
  sustainAura.v = { h: 2, b: 0, w: 0 };
  const hidden = recorder(800, 600);
  sustainAura.drawHud(hidden.ctx, state);
  assert.equal(hidden.calls.filter(c => c[0] === 'fillRect').length, 0);
  assert.equal(hidden.calls.filter(c => c[0] === 'fillText').length, 0);
  assert.deepEqual(hidden.calls.filter(c => c[0] === 'moveTo')[0].slice(1), [94, 449]);
  assert.equal(hidden.calls.filter(c => c[0] === 'fill' && c[1] === '#ffe066').length, 1);

  // show=false and not ready draws nothing at all.
  resetSustain();
  sustainAura.show = false;
  sustainAura.v = { h: 2, b: 0, w: 1 };
  const none = recorder(800, 600);
  sustainAura.drawHud(none.ctx, state);
  assert.deepEqual(
    none.calls.map(c => c[0]),
    ['save', 'restore'],
  );

  // Inactive aura and null me draw nothing.
  resetSustain();
  sustainAura.v = { h: 0, b: 0, w: 1 };
  const idle = recorder(800, 600);
  sustainAura.drawHud(idle.ctx, { id: 'p1', me: { party: [] } });
  sustainAura.drawHud(idle.ctx, { id: 'p1', me: null });
  assert.equal(idle.calls.length, 0);

  resetSustain();
  sustainAura.v = { h: 2, b: 0, w: 0 };
  sustainAura.westAt = 1000;
  const world = recorder(800, 600);
  sustainAura.drawWorld(world.ctx, null, state);
  assert.equal(world.calls[0][0], 'save');
  assert.equal(world.calls[world.calls.length - 1][0], 'restore');
  const wArcs = world.calls.filter(c => c[0] === 'arc');
  assert.equal(wArcs.length, 4);
  assert.equal(wArcs[0][3], 3);
  assert.ok(Math.abs(wArcs[3][3] - (20 + 10 + (100 / 450) * 40)) < 1e-9);
  const ring = world.calls.filter(c => c[0] === 'stroke');
  assert.equal(ring.length, 1);
  assert.deepEqual(ring[0].slice(1, 3), ['#ffe066', 2]);
  assert.ok(Math.abs(ring[0][3] - (1 - 100 / 450) * 0.85) < 1e-9);

  // Ring expires at RING_MS; missing player row returns before ctx.save.
  const late = recorder(800, 600);
  sustainAura.drawWorld(late.ctx, null, { ...state, now: 1500 });
  assert.equal(late.calls.filter(c => c[0] === 'arc').length, 3);
  const missing = recorder(800, 600);
  sustainAura.drawWorld(missing.ctx, null, { id: 'p1', now: 1100, snap: { p: [] } });
  assert.equal(missing.calls.length, 0);
  assert.deepEqual(state.me.hots, ['ember', { mv: 'mend' }, 'longer-than-fourteen-chars']);
  assert.deepEqual(state.snap.p, [{ id: 'p1', x: 50, y: 60, r: 20 }]);
});
