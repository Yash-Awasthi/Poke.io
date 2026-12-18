// FX art tests: pure fake-2D-context tests that always run, plus one skip-guarded headless browser smoke test.
// Pure tests import only the two FX modules (no DOM, no data, no fs data reads beyond reading the fx.js source text).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as fx from '../public/js/art/fx.js';
import * as theme from '../public/js/fx-theme.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data/game.json');
const FX_SRC_PATH = path.join(ROOT, 'public/js/art/fx.js');

const INITIAL_STATE = {
  fillStyle: '#000000',
  strokeStyle: '#000000',
  lineWidth: 1,
  lineCap: 'butt',
  lineJoin: 'miter',
  globalAlpha: 1,
  font: '10px sans-serif',
  textAlign: 'start',
  textBaseline: 'alphabetic',
  lineDashOffset: 0,
};

function makeCtx() {
  const calls = [];
  const state = { ...INITIAL_STATE, dash: [] };
  const stack = [];
  let depth = 0;
  let bad = 0;
  const chk = (where, args) => {
    for (const a of args) {
      if (typeof a === 'number' && !Number.isFinite(a)) {
        bad++;
        calls.push(['NaN', where, a]);
      }
    }
  };
  const ctx = {
    get calls() {
      return calls;
    },
    get depth() {
      return depth;
    },
    get bad() {
      return bad;
    },
    get state() {
      return { ...state, dash: state.dash.slice() };
    },
    save() {
      stack.push({ ...state, dash: state.dash.slice() });
      depth++;
      calls.push(['save']);
    },
    restore() {
      const s = stack.pop();
      if (s) {
        for (const k of Object.keys(INITIAL_STATE)) state[k] = s[k];
        state.dash = s.dash.slice();
      }
      depth--;
      calls.push(['restore']);
    },
    beginPath() {
      calls.push(['beginPath']);
    },
    closePath() {
      calls.push(['closePath']);
    },
    moveTo(x, y) {
      chk('moveTo', [x, y]);
      calls.push(['moveTo', x, y]);
    },
    lineTo(x, y) {
      chk('lineTo', [x, y]);
      calls.push(['lineTo', x, y]);
    },
    arc(x, y, r, a0, a1, ccw) {
      chk('arc', [x, y, r, a0, a1]);
      calls.push(['arc', x, y, r, a0, a1, !!ccw]);
    },
    ellipse(x, y, rx, ry, rot, a0, a1, ccw) {
      chk('ellipse', [x, y, rx, ry, rot, a0, a1]);
      calls.push(['ellipse', x, y, rx, ry, rot, a0, a1, !!ccw]);
    },
    rect(x, y, w, h) {
      chk('rect', [x, y, w, h]);
      calls.push(['rect', x, y, w, h]);
    },
    translate(x, y) {
      chk('translate', [x, y]);
      calls.push(['translate', x, y]);
    },
    rotate(a) {
      chk('rotate', [a]);
      calls.push(['rotate', a]);
    },
    scale(x, y) {
      chk('scale', [x, y]);
      calls.push(['scale', x, y]);
    },
    fill() {
      calls.push(['fill', state.fillStyle, state.globalAlpha]);
    },
    stroke() {
      calls.push(['stroke', state.strokeStyle, state.lineWidth, state.globalAlpha, state.lineCap, state.lineJoin, state.dash.slice(), state.lineDashOffset]);
    },
    fillRect(x, y, w, h) {
      chk('fillRect', [x, y, w, h]);
      calls.push(['fillRect', x, y, w, h, state.fillStyle, state.globalAlpha]);
    },
    strokeRect(x, y, w, h) {
      chk('strokeRect', [x, y, w, h]);
      calls.push(['strokeRect', x, y, w, h, state.strokeStyle, state.lineWidth, state.globalAlpha]);
    },
    fillText(t, x, y) {
      chk('fillText', [x, y]);
      calls.push(['fillText', String(t), x, y, state.fillStyle, state.globalAlpha, state.font, state.textAlign, state.textBaseline]);
    },
    strokeText(t, x, y) {
      chk('strokeText', [x, y]);
      calls.push(['strokeText', String(t), x, y, state.strokeStyle, state.lineWidth, state.globalAlpha, state.font, state.textAlign, state.textBaseline, state.lineJoin]);
    },
    drawImage(img, x, y, w, h) {
      chk('drawImage', [x, y, w, h]);
      calls.push(['drawImage', x, y, w, h]);
    },
    setLineDash(arr) {
      const d = Array.isArray(arr) ? arr.slice() : [];
      chk('setLineDash', d);
      state.dash = d;
      calls.push(['setLineDash', d.slice()]);
    },
    measureText(text) {
      const m = /(\d+(?:\.\d+)?)px/.exec(state.font);
      const px = m ? parseFloat(m[1]) : 10;
      return { width: String(text).length * px };
    },
  };
  for (const prop of ['fillStyle', 'strokeStyle', 'lineWidth', 'lineCap', 'lineJoin', 'globalAlpha', 'font', 'textAlign', 'textBaseline', 'lineDashOffset']) {
    Object.defineProperty(ctx, prop, {
      get: () => state[prop],
      set: v => {
        if (typeof v === 'number' && !Number.isFinite(v)) {
          bad++;
          calls.push(['NaN', prop, v]);
        }
        state[prop] = v;
      },
    });
  }
  return ctx;
}

function assertClean(g, label = '') {
  assert.equal(g.bad, 0, `${label}: NaN argument recorded: ${JSON.stringify(g.calls.filter(c => c[0] === 'NaN'))}`);
  assert.equal(g.depth, 0, `${label}: unbalanced save/restore`);
  const s = g.state;
  for (const k of Object.keys(INITIAL_STATE)) assert.deepEqual(s[k], INITIAL_STATE[k], `${label}: leaked ${k}`);
  assert.deepEqual(s.dash, [], `${label}: leaked line dash`);
}

function runClean(fn, label = '') {
  const g = makeCtx();
  fn(g);
  assertClean(g, label);
  return g;
}

function calls(g, name) {
  return g.calls.filter(c => c[0] === name);
}

function typesOf(callsList) {
  return callsList.map(c => c[0]);
}

function styleOf(style) {
  return style;
}

// ---------------------------------------------------------------------------------------------------------------
// Module hygiene
// ---------------------------------------------------------------------------------------------------------------
test('fx.js imports in Node with no DOM and exposes the required named helpers', () => {
  const required = [
    'star',
    'zigzagPath',
    'stamp',
    'ring',
    'disc',
    'slash',
    'beam',
    'labelPlate',
    'codePlate',
    'drawBall',
    'drawOrb',
    'drawZoneRing',
    'drawZone',
    'drawProj',
    'drawMelee',
    'drawFxList',
    'drawLabels',
    'drawParticles',
  ];
  for (const name of required) assert.equal(typeof fx[name], 'function', `missing export ${name}`);
  assert.equal(typeof fx.FX_KINDS_DRAWN, 'object');
  assert.deepEqual(Object.keys(fx.FX_KINDS_DRAWN).sort(), Object.keys(theme.FX_LIFE).sort(), 'FX_KINDS_DRAWN covers every FX_LIFE kind');
});

test('fx.js static source hygiene: no filters, gradients, blur, Math.random, browser globals, foreign imports', () => {
  const src = fs.readFileSync(FX_SRC_PATH, 'utf8');
  const forbidden = [
    [/\bctx\.filter\b/, 'ctx.filter'],
    [/\.filter\s*=/, '.filter ='],
    [/\bshadowBlur\b/, 'shadowBlur'],
    [/\bcreateRadialGradient\b/, 'createRadialGradient'],
    [/\bcreateLinearGradient\b/, 'createLinearGradient'],
    [/\bMath\.random\b/, 'Math.random'],
    [/\btoSorted\b/, 'toSorted'],
    [/\bglobalCompositeOperation\b/, 'globalCompositeOperation'],
    [/\bdocument\b/, 'document'],
    [/\bwindow\b/, 'window'],
    [/\bperformance\b/, 'performance'],
    [/\bnavigator\b/, 'navigator'],
    [/\bImage\b/, 'Image'],
  ];
  for (const [re, name] of forbidden) assert.equal(re.test(src), false, `fx.js must not contain ${name}`);
  const froms = [...src.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].map(m => m[1]);
  assert.ok(froms.length >= 1, 'imports ../fx-theme.js');
  for (const f of froms) assert.equal(f, '../fx-theme.js', `fx.js must import only ../fx-theme.js (found ${f})`);
  const imports = [...src.matchAll(/^\s*import\b/gm)];
  assert.equal(imports.length, 1, 'exactly one import statement');
  assert.equal(/\bimport\s*\(/.test(src), false, 'no dynamic imports');
});

// ---------------------------------------------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------------------------------------------
test('star and zigzagPath build paths deterministically without state changes', () => {
  const g = makeCtx();
  fx.star(g, 10, 20, 30, 12, 6, 0.25);
  const pts = calls(g, 'lineTo');
  assert.equal(pts.length, 12);
  assert.equal(calls(g, 'beginPath').length, 1);
  assert.equal(calls(g, 'closePath').length, 1);
  const r0 = Math.hypot(pts[0][1] - 10, pts[0][2] - 20);
  const r1 = Math.hypot(pts[1][1] - 10, pts[1][2] - 20);
  assert.ok(Math.abs(r0 - 30) < 1e-9);
  assert.ok(Math.abs(r1 - 12) < 1e-9);
  assertClean(g);

  const a = makeCtx();
  fx.zigzagPath(a, 0, 0, 100, 0, 20, 7, 42);
  const b = makeCtx();
  fx.zigzagPath(b, 0, 0, 100, 0, 20, 7, 42);
  const c = makeCtx();
  fx.zigzagPath(c, 0, 0, 100, 0, 20, 7, '42');
  const d = makeCtx();
  fx.zigzagPath(d, 0, 0, 100, 0, 20, 7, 43);
  assert.deepEqual(a.calls, b.calls);
  assert.deepEqual(a.calls, c.calls, 'numeric string seed coerces to the same uint32');
  assert.notDeepEqual(a.calls, d.calls);
  const zl = calls(a, 'lineTo');
  assert.equal(zl.length, 7, 'segs=7 -> 6 intermediate segments + end point');
  assert.deepEqual(zl[zl.length - 1], ['lineTo', 100, 0]);
  // string seed is deterministic too
  const s1 = makeCtx();
  fx.zigzagPath(s1, 0, 0, 0, 50, 8, 5, 'zone:abc');
  const s2 = makeCtx();
  fx.zigzagPath(s2, 0, 0, 0, 50, 8, 5, 'zone:abc');
  assert.deepEqual(s1.calls, s2.calls);
  assertClean(a);
  assertClean(c);
});

test('stamp geometry, ratios, deep colours, z-scaled ink stroke and ordering', () => {
  const R = 20;
  for (const [n, ratio] of [
    [4, 0.35],
    [6, 0.42],
    [8, 0.45],
  ]) {
    const g = runClean(g => fx.stamp(g, 100, 100, R, '#f08030', '#f8f8a0', { n, rot: 0.5, z: 2 }), `stamp n=${n}`);
    // first star path: 2n lineTo; second star path: 2n lineTo
    const lts = calls(g, 'lineTo');
    assert.equal(lts.length, 4 * n);
    const outer0 = Math.hypot(lts[0][1] - 100, lts[0][2] - 100);
    const outer1 = Math.hypot(lts[1][1] - 100, lts[1][2] - 100);
    assert.ok(Math.abs(outer0 - R) < 1e-9);
    assert.ok(Math.abs(outer1 - ratio * R) < 1e-9);
    const inner0 = Math.hypot(lts[2 * n][1] - 100, lts[2 * n][2] - 100);
    const inner1 = Math.hypot(lts[2 * n + 1][1] - 100, lts[2 * n + 1][2] - 100);
    assert.ok(Math.abs(inner0 - 0.58 * R) < 1e-9);
    assert.ok(Math.abs(inner1 - 0.42 * 0.58 * R) < 1e-9);
    const fills = calls(g, 'fill');
    assert.equal(fills.length, 3);
    assert.equal(fills[0][1], '#f8f8a0', 'outer fill is core');
    assert.equal(fills[1][1], '#f08030', 'inner fill is type fill');
    assert.equal(fills[2][1], '#f8f8a0', 'centre disc core');
    const strokes = calls(g, 'stroke');
    assert.equal(strokes.length, 1);
    assert.equal(strokes[0][1], theme.FX_TOKENS.ink);
    assert.equal(strokes[0][2], 3 / 2, 'ink keyline 3/z');
    const centre = calls(g, 'arc');
    assert.equal(centre.length, 1);
    assert.ok(Math.abs(centre[0][3] - 0.16 * R) < 1e-9);
  }
  const d = runClean(g => fx.stamp(g, 0, 0, 10, '#c03028', '#f8c0a0', { deep: true, n: 6 }));
  const df = calls(d, 'fill');
  assert.equal(df[0][1], theme.FX_TOKENS.paper, 'deep outer uses paper');
  assert.equal(df[1][1], '#c03028');
  assert.equal(df[2][1], theme.FX_TOKENS.white, 'deep centre uses white');
});

test('disc fills only, with alpha multiplied against current globalAlpha, and restores', () => {
  const g = makeCtx();
  g.globalAlpha = 0.5;
  fx.disc(g, 5, 6, 7, '#e83030', 0.4);
  const f = calls(g, 'fill');
  assert.equal(f.length, 1);
  assert.equal(f[0][1], '#e83030');
  assert.ok(Math.abs(f[0][2] - 0.2) < 1e-9);
  assert.equal(calls(g, 'stroke').length, 0);
  assert.equal(g.depth, 0);
  assert.equal(g.globalAlpha, 0.5);
  assert.deepEqual(g.state.dash, []);
});

test('ring draws ink under-stroke then colour, respects z widths, dash and alpha', () => {
  const opts = { color: '#6890f0', inkPx: 7, colorPx: 3, z: 2, alpha: 0.5, dash: [10, 8], dashOffset: -12, a0: 0.5, a1: 2.5 };
  const g = makeCtx();
  g.globalAlpha = 0.5;
  fx.ring(g, 30, 40, 25, opts);
  const st = calls(g, 'stroke');
  assert.equal(st.length, 2);
  assert.equal(st[0][1], theme.FX_TOKENS.ink);
  assert.equal(st[0][2], 7 / 2);
  assert.ok(Math.abs(st[0][3] - 0.25) < 1e-9, 'alpha = current alpha * alpha');
  assert.equal(st[0][4], 'butt');
  assert.equal(st[0][5], 'miter');
  assert.deepEqual(st[0][6], [10, 8], 'dash in world units');
  assert.equal(st[0][7], -12);
  assert.equal(st[1][1], '#6890f0');
  assert.equal(st[1][2], 3 / 2);
  const arcs = calls(g, 'arc');
  assert.equal(arcs.length, 2);
  assert.deepEqual(arcs[1].slice(1, 6), [30, 40, 25, 0.5, 2.5]);
  assert.equal(g.depth, 0);
  assert.equal(g.globalAlpha, 0.5);
  assert.deepEqual(g.state.dash, []);
  assert.equal(g.state.lineDashOffset, 0);
});

test('slash draws round-capped ink, colour and optional core strokes and restores caps', () => {
  const g = makeCtx();
  fx.slash(g, 0, 0, 10, 10, '#78c850', { width: 4, core: '#ffffff', z: 2 });
  const st = calls(g, 'stroke');
  assert.equal(st.length, 3);
  assert.equal(st[0][1], theme.FX_TOKENS.ink);
  assert.equal(st[0][2], (4 + theme.FX_STROKE.fine.ink) / 2);
  assert.equal(st[0][4], 'round');
  assert.equal(st[1][1], '#78c850');
  assert.equal(st[1][2], 4 / 2);
  assert.equal(st[2][1], '#ffffff');
  assert.equal(st[2][2], (0.35 * 4) / 2);
  assert.equal(g.state.lineCap, 'butt');
  assertClean(g);
});

test('beam straight and electric ordering, widths, deterministic zigzag and butt caps', () => {
  const g = makeCtx();
  fx.beam(g, 0, 0, 100, 0, 20, '#f08030', '#f8f8a0', { z: 2, alpha: 0.5 });
  const st = calls(g, 'stroke');
  assert.equal(st.length, 3);
  assert.equal(st[0][1], theme.FX_TOKENS.ink);
  assert.equal(st[0][2], 20 + 4 / 2, 'ink keyline adds 4/z screen px to the world body width');
  assert.equal(st[0][4], 'butt');
  assert.ok(Math.abs(st[0][3] - 0.5) < 1e-9);
  assert.equal(st[1][1], '#f08030');
  assert.equal(st[1][2], 20, 'body keeps world width');
  assert.equal(st[2][1], '#f8f8a0');
  assert.equal(st[2][2], 0.35 * 20, 'core is 0.35w');
  assert.equal(calls(g, 'lineTo').length, 3, 'straight beam traces its line per pass');
  assertClean(g);

  const e1 = makeCtx();
  fx.beam(e1, 0, 0, 100, 0, 20, '#f8d030', '#ffffff', { electric: true, seed: 9, now: 1.2, z: 1 });
  const e2 = makeCtx();
  fx.beam(e2, 0, 0, 100, 0, 20, '#f8d030', '#ffffff', { electric: true, seed: 9, now: 9.9, z: 1 });
  assert.deepEqual(e1.calls, e2.calls, 'electric beam depends only on seed, not now');
  const est = calls(e1, 'stroke');
  assert.equal(est.length, 3);
  assert.equal(est[0][1], theme.FX_TOKENS.ink);
  assert.equal(est[0][2], 0.8 * 20 + 4);
  assert.equal(est[0][4], 'butt');
  assert.equal(est[1][1], '#f8d030');
  assert.equal(est[1][2], 0.8 * 20);
  assert.equal(est[2][1], '#ffffff');
  assert.equal(est[2][2], 0.3 * 20);
  const eLine = calls(e1, 'lineTo');
  assert.equal(eLine.length, 10, 'zigzag with 10 segs emits 9 intermediate + end vertices');
  assertClean(e1);
});

// ---------------------------------------------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------------------------------------------
function textStack(g) {
  return g.calls
    .filter(c => c[0] === 'strokeText' || c[0] === 'fillText')
    .map(c =>
      c[0] === 'strokeText'
        ? { type: 'stroke', text: c[1], x: c[2], y: c[3], color: c[4], width: c[5], alpha: c[6], font: c[7], align: c[8], baseline: c[9], lineJoin: c[10] }
        : { type: 'fill', text: c[1], x: c[2], y: c[3], color: c[4], alpha: c[5], font: c[6], align: c[7], baseline: c[8] },
    );
}

test('labelPlate T1/T0 outline stack, tag typography and return box', () => {
  const style = { text: '33!', main: '33!', tags: ['CRIT', 'x4'], tier: 16, px: 16, fill: '#f86030' };
  const g = makeCtx();
  const box = fx.labelPlate(g, 150.4, 80.6, style, { alpha: 0.8 });
  assert.ok(box);
  assert.equal(Number.isInteger(box.x), true);
  assert.equal(Number.isInteger(box.y), true);
  assert.equal(box.text, '33!');
  // fake measure: main 3*16=48, tags 'CRIT' 4*8=32, 'x4' 2*8=16, gaps 4 -> total 104
  assert.equal(box.width, 104);
  const t = textStack(g);
  // main: paper(6), ink(4), fill; tags shift main left so the whole plate stays centred on x
  const mainCalls = t.slice(0, 3);
  const mainCenter = box.x - box.width / 2 + 48 / 2;
  assert.equal(mainCalls[0].type, 'stroke');
  assert.equal(mainCalls[0].width, theme.FX_STROKE.text16.paper);
  assert.equal(mainCalls[0].font, '16px ' + theme.FX_TEXT.font);
  assert.ok(Math.abs(mainCalls[0].x - mainCenter) < 1e-6, 'main centred in its part of the plate');
  assert.equal(mainCalls[1].width, theme.FX_STROKE.text16.ink);
  assert.equal(mainCalls[2].type, 'fill');
  assert.equal(mainCalls[2].color, '#f86030');
  assert.equal(calls(g, 'strokeText')[0][10], 'round', 'lineJoin round for text strokes');
  // tags at 8px gold, paper 4 / ink 2 / fill, right of main with 4 px gap
  const tagCalls = t.slice(3);
  assert.equal(tagCalls.length, 6);
  for (let i = 0; i < 2; i++) {
    const base = i * 3;
    assert.equal(tagCalls[base].type, 'stroke');
    assert.equal(tagCalls[base].text, i === 0 ? 'CRIT' : 'x4');
    assert.equal(tagCalls[base].width, theme.FX_STROKE.text8.paper);
    assert.equal(tagCalls[base].font, '8px ' + theme.FX_TEXT.font);
    assert.equal(tagCalls[base + 1].width, theme.FX_STROKE.text8.ink);
    assert.equal(tagCalls[base + 2].type, 'fill');
    assert.equal(tagCalls[base + 2].color, theme.FX_TOKENS.level);
  }
  // gap 4 between main right edge and first tag left edge
  const mainRight = mainCenter + 48 / 2;
  const tagLeft0 = tagCalls[0].x - 32 / 2;
  assert.ok(Math.abs(tagLeft0 - (mainRight + 4)) < 1e-6, `gap 4: tag left ${tagLeft0} vs main right ${mainRight}`);
  assertClean(g);

  const g8 = makeCtx();
  const b8 = fx.labelPlate(g8, 50, 50, { text: 'No effect', px: 8, tier: 8, fill: '#c8c8c8', tags: [] });
  const t8 = textStack(g8);
  assert.equal(b8.width, 9 * 8);
  assert.equal(t8[0].width, theme.FX_STROKE.text8.paper);
  assert.equal(t8[1].width, theme.FX_STROKE.text8.ink);
  assert.equal(t8[0].font, '8px ' + theme.FX_TEXT.font);
  assert.equal(t8[0].x, b8.x);
  assert.equal(fx.labelPlate(g8, 0, 0, null), null);
  assert.equal(fx.labelPlate(g8, 0, 0, { text: '', tags: [] }), null);
  assertClean(g8);
});

test('labelPlate clamps the whole box inside a rect and truncates long text with ellipsis', () => {
  const rect = [8, 258, 352, 478];
  const long = 'A very very long label that cannot possibly fit';
  const g = runClean(g => {
    const r1 = fx.labelPlate(g, -9999, -9999, { text: long, px: 8, tier: 8, fill: '#ffffff', tags: [] }, { rect });
    const r2 = fx.labelPlate(g, 9999, 9999, { text: 'x', px: 16, tier: 16, fill: '#ffffff', tags: [] }, { rect });
    return [r1, r2];
  }, 'labelPlate rect clamp');
  // inspect text calls for the first plate
  const st = calls(g, 'strokeText');
  const t0 = st[0];
  const text1 = t0[1];
  const x1 = t0[2];
  const y1 = t0[3];
  const px1 = 8;
  const w1 = text1.length * px1;
  assert.ok(text1.endsWith('...'), `truncated with ellipsis: ${text1}`);
  assert.ok(text1.length < long.length, 'shorter than original');
  assert.ok(text1.length >= 3, 'never truncated below ...');
  assert.ok(x1 - w1 / 2 >= rect[0] - 1e-9, `left ${x1 - w1 / 2} >= ${rect[0]}`);
  assert.ok(x1 + w1 / 2 <= rect[2] + 1e-9, `right ${x1 + w1 / 2} <= ${rect[2]}`);
  assert.ok(y1 - px1 >= rect[1] - 1e-9, `top ${y1 - px1} >= ${rect[1]}`);
  assert.ok(y1 <= rect[3] + 1e-9, `baseline ${y1} <= ${rect[3]}`);
  assert.equal(Number.isInteger(x1), true);
  assert.equal(Number.isInteger(y1), true);
  // second plate: short text clamped to top-right -> integer and fully inside
  const t2 = st[2];
  const x2 = t2[2];
  const y2 = t2[3];
  const w2 = 'x'.length * 16;
  assert.ok(x2 + w2 / 2 <= rect[2] + 1e-9);
  assert.ok(x2 - w2 / 2 >= rect[0] - 1e-9);
  assert.ok(x2 > 300);
  assert.ok(y2 - 16 >= rect[1] - 1e-9 && y2 <= rect[3]);
  const st2 = g.calls.filter(c => c[0] === 'strokeText');
  assert.equal(st2.length, 4, '2 plates x 2 strokes (paper + ink)');
});

test('labelPlate honours custom measure, returns clamped box and falls back to x0 when rect is narrower', () => {
  const measure = (text, px) => text.length * px;
  const g = makeCtx();
  const r1 = fx.labelPlate(g, 500, 500, { text: 'K7', px: 16, tier: 16, fill: '#ffffff' }, { rect: [100, 100, 300, 300], measure });
  const r2 = fx.labelPlate(g, 200, 200, { text: 'K7', px: 16, tier: 16, fill: '#ffffff' }, { rect: [0, 0, 10, 100], measure });
  assertClean(g, 'labelPlate measure');
  assert.equal(r1.x, 300 - 16);
  assert.equal(r1.width, 32);
  assert.ok(r1.y <= 300 && r1.y - 16 >= 100);
  assert.equal(r2.x, 0, 'narrower rect falls back to x0');
});

test('codePlate normalises to 3 chars and selects 16/8 px tiers', () => {
  const g = makeCtx();
  const b16 = fx.codePlate(g, 60, 60, 'FIRE');
  const b8 = fx.codePlate(g, 60, 90, '', { tier: 8, fill: '#f8f8a0', alpha: 0.85 });
  const st = calls(g, 'strokeText');
  assert.equal(b16.text, 'FIR');
  assert.equal(b16.width, 3 * 16);
  assert.equal(st[0][1], 'FIR');
  assert.equal(st[0][7], '16px ' + theme.FX_TEXT.font);
  assert.ok(Math.abs(st[0][6] - 0.9) < 1e-9);
  assert.equal(b8.text, '?');
  assert.equal(b8.width, 1 * 8);
  assert.equal(st[3][1], '?');
  assert.equal(st[3][7], '8px ' + theme.FX_TEXT.font);
  assert.ok(Math.abs(st[3][6] - 0.85) < 1e-9);
  assert.equal(calls(g, 'fillText')[1][4], '#f8f8a0');
  assertClean(g);
});

// ---------------------------------------------------------------------------------------------------------------
// Ball / orb / zone
// ---------------------------------------------------------------------------------------------------------------
test('drawBall draws halves, ink keyline, seam and button and restores state', () => {
  const g = runClean(g => fx.drawBall(g, 40, 50, 10, 0.3, 1.2), 'drawBall');
  assert.equal(calls(g, 'translate').length, 1);
  assert.deepEqual(calls(g, 'translate')[0], ['translate', 40, 50]);
  assert.deepEqual(calls(g, 'rotate')[0], ['rotate', 0.3]);
  const fills = calls(g, 'fill');
  assert.equal(fills[0][1], theme.FX_TOKENS.ballRed);
  assert.equal(fills[1][1], theme.FX_TOKENS.paper);
  assert.equal(fills[2][1], theme.FX_TOKENS.paper);
  const strokes = calls(g, 'stroke');
  assert.equal(strokes.length, 3);
  for (const s of strokes) {
    assert.equal(s[1], theme.FX_TOKENS.ink);
    assert.ok(Math.abs(s[2] - 10 * 0.22) < 1e-9);
  }
});

function arcsFilledWith(g, fillCol) {
  const out = [];
  let lastArc = null;
  for (const c of g.calls) {
    if (c[0] === 'arc') lastArc = c;
    else if (c[0] === 'fill' && c[1] === fillCol && lastArc) out.push(lastArc);
    else if (c[0] === 'beginPath') lastArc = null;
  }
  return out;
}

test('drawOrb energy disc geometry, colours and radii', () => {
  const g = runClean(g => fx.drawOrb(g, { k: 'e', x: 100, y: 80 }, null, 3.3), 'orb e');
  const arcs = calls(g, 'arc');
  assert.equal(arcs.length, 5);
  assert.ok(Math.abs(arcs[0][3] - 7.6) < 1e-9);
  assert.ok(Math.abs(arcs[1][3] - 6.0) < 1e-9);
  assert.ok(Math.abs(arcs[2][3] - 4.0) < 1e-9);
  assert.ok(Math.abs(arcs[3][3] - 3.2) < 1e-9);
  assert.ok(Math.abs(arcs[4][3] - 1.2) < 1e-9);
  assert.ok(Math.abs(arcs[3][1] - 99.5) < 1e-9 && Math.abs(arcs[3][2] - 79.5) < 1e-9);
  assert.ok(Math.abs(arcs[4][1] - 98.5) < 1e-9 && Math.abs(arcs[4][2] - 78.5) < 1e-9);
  const fills = calls(g, 'fill');
  assert.equal(fills[0][1], 'rgba(248,232,120,0.38)');
  assert.equal(fills[1][1], theme.FX_TOKENS.ink);
  assert.equal(fills[2][1], '#f8d848');
  assert.equal(fills[3][1], '#f8e878');
  assert.equal(fills[4][1], '#ffffff');
});

test('drawOrb value rhombus uses the documented radius formula and guards bad v', () => {
  for (const [v, expectR] of [
    [100, Math.min(12, 4 + Math.log10(101) * 1.6)],
    [99, Math.min(12, 4 + 2 * 1.6)],
    [0, 4],
    [NaN, 4],
    [-5, 4],
    [1e9, 12],
  ]) {
    const g = runClean(g => fx.drawOrb(g, { k: 'x', v, x: 50, y: 60 }), `orb x v=${v}`);
    const lts = calls(g, 'lineTo');
    // each rhombus is moveTo + 3 lineTo + closePath; 5 rhombi
    assert.equal(calls(g, 'moveTo').length, 5);
    assert.equal(lts.length, 15);
    const halfDiags = [];
    for (let i = 0; i < 5; i++) {
      const mv = calls(g, 'moveTo')[i];
      const lt = lts[i * 3]; // first lineTo of each rhombus is the +x vertex (cx + d, cy)
      halfDiags.push(Math.abs(lt[1] - mv[1]));
    }
    assert.deepEqual(
      halfDiags.map(d => +d.toFixed(6)),
      [1.9 * expectR, expectR + 2, expectR, 0.6 * expectR, 0.28 * expectR].map(d => +d.toFixed(6)),
    );
    const fills = calls(g, 'fill');
    assert.deepEqual(
      fills.map(f => f[1]),
      ['rgba(120,200,248,0.42)', theme.FX_TOKENS.ink, '#4c9cf0', '#9cdcff', '#ffffff'],
    );
  }
  // hi rhombus centre is (-0.18r, -0.18r) and spec at (-0.35r, -0.35r)
  const r = 4 + Math.log10(100) * 1.6;
  const g = runClean(g => fx.drawOrb(g, { k: 'x', v: 99, x: 100, y: 50 }), 'orb x offsets');
  const mv = calls(g, 'moveTo');
  assert.ok(Math.abs(mv[3][1] - (100 - 0.18 * r)) < 1e-9);
  assert.ok(Math.abs(mv[3][2] - (50 - 0.18 * r - 0.6 * r)) < 1e-9);
  assert.ok(Math.abs(mv[4][1] - (100 - 0.35 * r)) < 1e-9);
});

test('drawOrb item badges are static (no now dependence), fixed colours and fallback chip', () => {
  for (const k of ['mega', 'dmax', 'oran-berry']) {
    const g0 = runClean(g => fx.drawOrb(g, { k, x: 70, y: 70 }, null, 0), `orb ${k} now=0`);
    const g5 = runClean(g => fx.drawOrb(g, { k, x: 70, y: 70 }, null, 5), `orb ${k} now=5`);
    assert.deepEqual(g0.calls, g5.calls, `${k} call sequence independent of now`);
    const fills = calls(g0, 'fill');
    const expectedHalo = k === 'mega' ? 'rgba(224,96,232,0.45)' : k === 'dmax' ? 'rgba(248,64,96,0.45)' : 'rgba(255,255,255,0.40)';
    assert.equal(fills[0][1], expectedHalo);
    const arcs = calls(g0, 'arc');
    assert.ok(Math.abs(arcs[0][3] - 18) < 1e-9, 'halo r 18');
    assert.equal(calls(g0, 'drawImage').length, 0, 'no drawImage without image');
    const rectsFills = calls(g0, 'fillRect');
    assert.equal(rectsFills.length, 2);
    assert.deepEqual(rectsFills[0].slice(1, 5), [65.5, 65.5, 9, 9], '9x9 ink chip centred');
    assert.equal(rectsFills[0][5], theme.FX_TOKENS.ink);
    assert.deepEqual(rectsFills[1].slice(1, 5), [68.5, 68.5, 3, 3], '3x3 dot centred');
    assert.equal(rectsFills[1][5], '#fffbe6');
    if (k === 'mega' || k === 'dmax') {
      const acc = k === 'mega' ? '#e060e8' : '#f84060';
      const ringStroke = calls(g0, 'stroke').find(s => s[1] === acc);
      assert.ok(ringStroke, 'accent ring stroke');
      assert.ok(Math.abs(ringStroke[2] - 2.5) < 1e-9);
      const accArc = arcs.find(a => Math.abs(a[3] - 17.5) < 1e-9);
      assert.ok(accArc, 'accent ring radius 17.5');
      assert.ok(arcs.some(a => Math.abs(a[3] - 15.5) < 1e-9));
      assert.equal(
        arcs.some(a => Math.abs(a[3] - 14) < 1e-9),
        true,
      );
    } else {
      assert.equal(calls(g0, 'stroke').length, 0);
    }
  }
  // with a loaded image: drawImage at (x-14, y-14, 28, 28), no fallback rects
  const img = { complete: true, naturalWidth: 28 };
  const gi = runClean(g => fx.drawOrb(g, { k: 'mega', x: 100, y: 60 }, img, 2), 'orb img');
  const di = calls(gi, 'drawImage');
  assert.equal(di.length, 1);
  assert.deepEqual(di[0].slice(1), [86, 46, 28, 28]);
  assert.equal(calls(gi, 'fillRect').length, 0);
  // incomplete image falls back
  const bad = { complete: false, naturalWidth: 0 };
  const gb = runClean(g => fx.drawOrb(g, { k: 'x', v: 10, x: 10, y: 10 }, bad, 1), 'orb bad img');
  assert.equal(calls(gb, 'drawImage').length, 0);
});

function zoneZn(extra = {}) {
  return { id: 12345, t: 'fire', x: 200, y: 150, r: 60, mv: 'water', ...extra };
}

test('drawZoneRing is deterministic, returns its code plate descriptor and uses seeded decor', () => {
  const zn = zoneZn();
  const g1 = makeCtx();
  const d1 = fx.drawZoneRing(g1, zn, 2.5, 1.5, false);
  const g2 = makeCtx();
  const d2 = fx.drawZoneRing(g2, zn, 2.5, 1.5, false);
  assert.deepEqual(g1.calls, g2.calls);
  assert.deepEqual(d1, d2);
  assertClean(g1);
  assert.equal(d1.code, 'F');
  assert.equal(d1.fill, theme.fxColors('fire').core);
  assert.equal(d1.x, 200);
  assert.equal(d1.y, 150 + 60 - 14);
  // floor disc 0.2 alpha fill
  const fills = calls(g1, 'fill');
  assert.equal(fills[0][1], theme.fxColors('fire').fill);
  assert.ok(Math.abs(fills[0][2] - 0.2) < 1e-9);
  // ring ink 7/z then colour 3/z, dash [10,8], offset -now*30
  const st = calls(g1, 'stroke');
  assert.equal(st[0][1], theme.FX_TOKENS.ink);
  assert.ok(Math.abs(st[0][2] - 7 / 1.5) < 1e-9);
  assert.deepEqual(st[0][6], [10, 8]);
  assert.ok(Math.abs(st[0][7] - -75) < 1e-9);
  assert.equal(st[1][2], 3 / 1.5);
  // 9 bubbles drawn after the ring (fills count = 1 floor + 9 bubbles)
  assert.equal(fills.length, 10);
  const gm = makeCtx();
  const dm = fx.drawZoneRing(gm, zn, 2.5, 1.5, true);
  assertClean(gm);
  assert.deepEqual(dm, d1, 'descriptor independent of motion');
  const ma = calls(gm, 'arc');
  for (let i = 1; i < fills.length; i++) {
    const idx = i - 1;
    assert.equal(fills[i][1], theme.fxColors('fire').core);
    const expectedAlpha = 0.5 + 0.3 * Math.sin(2.5 * 5 + idx);
    assert.ok(Math.abs(fills[i][2] - expectedAlpha) < 1e-9);
    const arc = calls(g1, 'arc')[3 + idx]; // 0: floor, 1: ring ink, 2: ring colour, then bubbles
    const marc = ma[3 + idx];
    // bubbles sit at (x, y - rise) with rise = (now*30 + i*10) % 20; motion has rise 0 so motion y is the base y
    const rise = (2.5 * 30 + idx * 10) % 20;
    assert.ok(Math.abs(arc[2] - (marc[2] - rise)) < 1e-9, `bubble ${idx} falls by ${rise}`);
    assert.ok(Math.abs(arc[1] - marc[1]) < 1e-9, `bubble ${idx} shares seeded x`);
    assert.ok(Math.abs(arc[3] - 4) < 1e-9);
  }
  // unknown type -> N
  const gu = makeCtx();
  const du = fx.drawZoneRing(gu, zoneZn({ t: 'mystery' }), 0, 1, false);
  assert.equal(du.code, 'N');
  assert.equal(du.fill, theme.fxColors('normal').core);
  assertClean(gu);
});

test('drawZoneRing spikes decor draws inked 3-point shards and motion is static', () => {
  const zn = zoneZn({ mv: 'spikes' });
  const g = runClean(g => fx.drawZoneRing(g, zn, 1.0, 2, false), 'zone spikes');
  // 9 shards: each star(3) = 6 lineTo, 9 fills + 9 ink strokes (width 2/z) + ring 2 strokes
  const st = calls(g, 'stroke');
  const shardStrokes = st.filter(s => s[1] === theme.FX_TOKENS.ink && Math.abs(s[2] - 1) < 1e-9);
  assert.equal(shardStrokes.length, 9);
  assert.equal(calls(g, 'lineTo').length, 9 * 6);
  const shardFills = calls(g, 'fill').slice(1); // skip floor disc
  assert.equal(shardFills.length, 9);
  for (const f of shardFills) assert.equal(f[1], theme.fxColors('fire').fill);

  const gm = makeCtx();
  fx.drawZoneRing(gm, zoneZn({ mv: 'water' }), 4.2, 1, true);
  assertClean(gm);
  const mst = calls(gm, 'stroke');
  assert.equal(mst[0][7], 0, 'motion dashOffset 0');
  assert.deepEqual(mst[0][6], [10, 8]);
  const mfills = calls(gm, 'fill').slice(1);
  for (const f of mfills) assert.ok(Math.abs(f[2] - 0.65) < 1e-9, 'motion bubble alpha .65');
  const gm2 = makeCtx();
  fx.drawZoneRing(gm2, zoneZn({ mv: 'water' }), 9.9, 1, true);
  assert.deepEqual(calls(gm, 'arc').slice(3), calls(gm2, 'arc').slice(3), 'motion holds bubble positions (rise 0) regardless of now');
  assert.deepEqual(calls(gm, 'fill').slice(1), calls(gm2, 'fill').slice(1), 'motion holds bubble alpha .65 regardless of now');
});

test('drawZone maps the code plate to screen with opts.screen, or draws a world T0 plate otherwise', () => {
  const zn = zoneZn();
  let mapped = null;
  const gs = makeCtx();
  const ds = fx.drawZone(gs, zn, 1, 2, { screen: (x, y) => ((mapped = [x + 10, y - 10]), [x + 10, y - 10]) });
  assertClean(gs);
  assert.deepEqual(mapped, [210, 186]);
  assert.equal(ds.sx, 210);
  assert.equal(ds.sy, 186);
  assert.equal(ds.code, 'F');
  const sts = calls(gs, 'strokeText');
  assert.equal(sts[0][1], 'F');
  assert.equal(sts[0][2], 210);
  assert.equal(sts[0][3], 186);
  assert.equal(sts[0][7], '8px ' + theme.FX_TEXT.font);
  assert.ok(Math.abs(sts[0][6] - 0.85) < 1e-9);

  const gw = runClean(g => fx.drawZone(g, zn, 1, 2, { code: true }), 'drawZone world');
  const stw = calls(gw, 'strokeText');
  assert.equal(stw.length, 2);
  assert.equal(stw[0][4], theme.FX_TOKENS.paper);
  assert.equal(stw[1][4], theme.FX_TOKENS.ink);
  assert.ok(Math.abs(stw[0][5] - theme.FX_STROKE.text8.paper / 2) < 1e-9);
  assert.ok(Math.abs(stw[1][5] - theme.FX_STROKE.text8.ink / 2) < 1e-9);
  assert.equal(stw[0][7], `${8 / 2}px ${theme.FX_TEXT.font}`);
  assert.equal(stw[0][2], 200);
  assert.ok(Math.abs(stw[0][3] - 196) < 1e-9);

  const gno = runClean(g => fx.drawZone(g, zn, 1, 2, { code: false }), 'drawZone no code');
  assert.equal(calls(gno, 'strokeText').length, 0);
  assert.equal(calls(gno, 'fillText').length, 0);
});

// ---------------------------------------------------------------------------------------------------------------
// Projectiles
// ---------------------------------------------------------------------------------------------------------------
const ALL_TYPES = Object.keys(theme.TYPE_FX);

test('drawProj covers every TYPE_FX type, unknown types and ball without NaN or leaked state', () => {
  assert.equal(ALL_TYPES.length, 18);
  const tr = [
    [1, 2],
    [2, 2],
    [3, 2],
    [4, 2],
    [5, 2],
    [6, 2],
    [7, 2],
    [8, 2],
  ];
  for (const t of [...ALL_TYPES, 'mystery']) {
    for (const motion of [false, true]) {
      const g = runClean(g => fx.drawProj(g, { x: 100, y: 120, r: 10, t, a: 0.7, id: 5, mv: 'x' }, tr, 1.25, 2, { motion }), `proj ${t} motion=${motion}`);
      assert.equal(g.bad, 0);
      assert.ok(calls(g, 'translate').length === 1);
    }
  }
  const gb = runClean(g => fx.drawProj(g, { x: 10, y: 20, ball: true, r: 9 }, tr, 1.5, 1, {}), 'proj ball');
  const fills = calls(gb, 'fill');
  assert.equal(fills[0][1], theme.FX_TOKENS.ballRed);
  assert.deepEqual(calls(gb, 'rotate')[0], ['rotate', 1.5 * 15]);
  const gbm = runClean(g => fx.drawProj(g, { x: 10, y: 20, ball: true, r: 9 }, tr, 1.5, 1, { motion: true }), 'proj ball motion');
  assert.deepEqual(calls(gbm, 'rotate')[0], ['rotate', 0]);
});

test('drawProj trail uses newest samples with formula alpha/radius and motion caps length at 3', () => {
  const tr = Array.from({ length: 10 }, (_, i) => [i * 10, 0]);
  const b = { x: 100, y: 50, r: 10, t: 'water', a: 0, id: 1 };
  const g = makeCtx();
  fx.drawProj(g, b, tr, 1, 1, {});
  assertClean(g);
  const fills = calls(g, 'fill');
  const arcs = calls(g, 'arc');
  // 6 trail discs + halo come before the silhouette
  let trailFills = 0;
  for (const f of fills) {
    if (f[1] === theme.fxColors('water').fill) trailFills++;
    else break;
  }
  assert.equal(trailFills, 6, '6 trail discs');
  for (let i = 0; i < 6; i++) {
    assert.ok(Math.abs(fills[i][2] - (0.1 + (0.3 * i) / 5)) < 1e-9, `trail alpha ${i}`);
    assert.ok(Math.abs(arcs[i][1] - (4 + i) * 10) < 1e-9, `uses newest samples: x=${arcs[i][1]}`);
    assert.ok(Math.abs(arcs[i][3] - 10 * (0.35 + (0.5 * i) / 5)) < 1e-9, `trail radius ${i}`);
  }
  assert.equal(fills[6][1], theme.fxColors('water').core);
  assert.ok(Math.abs(fills[6][2] - 0.25) < 1e-9);
  assert.ok(Math.abs(arcs[6][3] - 16) < 1e-9, 'halo 1.6r');

  const gm = runClean(g => fx.drawProj(g, b, tr, 1, 1, { motion: true }), 'proj trail motion');
  const mf = calls(gm, 'fill');
  const ma = calls(gm, 'arc');
  let mTrail = 0;
  for (const f of mf) {
    if (f[1] === theme.fxColors('water').fill) mTrail++;
    else break;
  }
  assert.equal(mTrail, 3, '3 trail discs under motion');
  for (let i = 0; i < 3; i++) {
    assert.ok(Math.abs(mf[i][2] - (0.1 + (0.3 * i) / 2)) < 1e-9);
    assert.ok(Math.abs(ma[i][1] - (7 + i) * 10) < 1e-9);
    assert.ok(Math.abs(ma[i][3] - 10 * (0.35 + (0.5 * i) / 2)) < 1e-9);
  }
  assert.ok(Math.abs(mf[3][2] - 0.25) < 1e-9, 'halo at index 3 under motion');
  // trailing NaN point skipped without throwing
  const gn = runClean(
    g =>
      fx.drawProj(
        g,
        b,
        [
          [NaN, 0],
          [1, 1],
        ],
        1,
        1,
        {},
      ),
    'proj bad trail',
  );
  assert.ok(calls(gn, 'fill').length >= 2);
  // honours explicit trailLen but clamps to caps
  const gl = runClean(g => fx.drawProj(g, b, tr, 1, 1, { trailLen: 2 }), 'proj trailLen');
  assert.equal(calls(gl, 'arc')[0][1], 80, 'newest 2 samples start at x=80');
  assert.equal(calls(gl, 'arc')[1][1], 90);
  assert.ok(Math.abs(calls(gl, 'arc')[2][3] - 16) < 1e-9, 'halo follows 2 trail discs');
  const gl2 = runClean(g => fx.drawProj(g, b, tr, 1, 1, { trailLen: 99 }), 'proj trailLen clamp');
  assert.equal(calls(gl2, 'arc')[0][1], 40, 'clamped to newest 6 samples');
  assert.ok(Math.abs(calls(gl2, 'arc')[6][3] - 16) < 1e-9, 'halo follows 6 trail discs');
});

test('drawProj deep types carry white/paper core detail >= 0.35r and unknown uses normal fallback', () => {
  const deepTypes = ['fighting', 'poison', 'ghost', 'dragon', 'dark'];
  const tr = [];
  for (const t of deepTypes) {
    const r = 10;
    const g = makeCtx();
    fx.drawProj(g, { x: 0, y: 0, r, t, a: 0.4, id: 3 }, tr, 1, 1, {});
    const detail = [...arcsFilledWith(g, theme.FX_TOKENS.white), ...arcsFilledWith(g, theme.FX_TOKENS.paper)].filter(a => a[3] >= 0.35 * r);
    assert.ok(detail.length > 0, `${t} deep white/paper core detail >= 0.35r`);
  }
  for (const t of ALL_TYPES) {
    if (deepTypes.includes(t)) continue;
    assert.equal(theme.fxColors(t).deep, false, `${t} is not deep`);
  }
  const g = makeCtx();
  fx.drawProj(g, { x: 0, y: 0, r: 10, t: 'mystery', a: 0, id: 1 }, tr, 1, 1, {});
  const fills = calls(g, 'fill').map(f => f[1]);
  assert.ok(fills.includes(theme.fxColors('normal').fill), 'unknown type falls back to normal fill');
  const strokes = calls(g, 'stroke').map(s => s[1]);
  assert.ok(strokes.includes(theme.FX_TOKENS.ink), 'unknown type gets ink keyline');
});

test('drawProj spin: moving shapes rotate by type rate, motion freezes spin, heading-locked types follow heading', () => {
  const tr = [];
  const rotOf = (t, now, motion = false) => {
    const g = runClean(g => fx.drawProj(g, { x: 0, y: 0, r: 10, t, a: 0.6, id: 2 }, tr, now, 1, { motion }), `spin ${t}`);
    const rs = calls(g, 'rotate');
    return rs.map(r => r[1]);
  };
  assert.deepEqual(rotOf('fire', 2), [0.6], 'fire locked to heading');
  assert.deepEqual(rotOf('ice', 2), [0.6], 'ice locked to heading');
  assert.deepEqual(rotOf('flying', 2), [0.6], 'flying locked to heading');
  assert.deepEqual(rotOf('dark', 2), [0.6], 'dark locked to heading');
  assert.ok(rotOf('grass', 2).includes(2 * 10 + 2));
  assert.ok(rotOf('bug', 2).includes(-(2 * 6) + 2));
  assert.ok(rotOf('steel', 2).includes(2 * 3 + 2));
  assert.ok(rotOf('rock', 2).includes(2 * 3.6 + 2));
  assert.ok(rotOf('ground', 2).includes(2 * 3.6 + 2));
  assert.ok(rotOf('dragon', 2).includes(2 * 6 + 2));
  assert.ok(rotOf('fairy', 2).includes(2 * 5 + 2));
  assert.ok(rotOf('normal', 2).includes(2 * 1.6 + 2));
  for (const t of ['grass', 'bug', 'steel', 'rock', 'ground', 'dragon', 'fairy', 'normal']) {
    assert.deepEqual(rotOf(t, 2, true), [0], `${t} spin frozen under motion`);
  }
  for (const t of ['water', 'poison', 'electric', 'ghost']) {
    const g = runClean(g => fx.drawProj(g, { x: 0, y: 0, r: 10, t, a: 0.6, id: 2 }, tr, 2, 1, {}), `no-spin ${t}`);
    assert.equal(calls(g, 'rotate').length, 0, `${t} is heading-locked without spin`);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Melee
// ---------------------------------------------------------------------------------------------------------------
test('drawMelee handles every style at k=0/0.5/1 cleanly and never leaks caps/joins', () => {
  const styles = ['claw', 'bite', 'horn', 'tail', 'kick', 'punch', 'tackle', 'unknown'];
  for (const st of styles) {
    for (const k of [0, 0.5, 1]) {
      const g = runClean(g => fx.drawMelee(g, { x: 50, y: 60, a: 0.4, r: 24, t: 'fire', st }, k, { z: 2 }), `melee ${st} k=${k}`);
      assert.equal(g.state.lineCap, 'butt');
      assert.equal(g.state.lineJoin, 'miter');
    }
  }
});

function hasStampFill(g, core) {
  return calls(g, 'fill').some(f => f[1] === core);
}

test('drawMelee stamp rules: punch always (n=8), claw only when k>0.5, default treated as punch', () => {
  const fire = theme.fxColors('fire');
  const gP0 = makeCtx();
  fx.drawMelee(gP0, { x: 50, y: 60, a: 0.4, r: 24, t: 'fire', st: 'punch' }, 0, {});
  assert.equal(hasStampFill(gP0, fire.core), true, 'punch stamp at k=0');
  const ltsP = calls(gP0, 'lineTo');
  assert.equal(ltsP.length, 32, 'punch stamp outer + inner stars each have 8 points (16 lineTo)');
  assertClean(gP0);

  const gC0 = makeCtx();
  fx.drawMelee(gC0, { x: 50, y: 60, a: 0.4, r: 24, t: 'fire', st: 'claw' }, 0, {});
  assert.equal(hasStampFill(gC0, fire.core), false, 'claw has no stamp at k=0');
  assert.equal(calls(gC0, 'stroke').length, 9, '3 claw lines x (ink, fill, core)');
  assertClean(gC0);

  const gC5 = makeCtx();
  fx.drawMelee(gC5, { x: 50, y: 60, a: 0.4, r: 24, t: 'fire', st: 'claw' }, 0.5, {});
  assert.equal(hasStampFill(gC5, fire.core), false, 'claw stamp only when k > 0.5');
  assertClean(gC5);

  const gC6 = makeCtx();
  fx.drawMelee(gC6, { x: 50, y: 60, a: 0.4, r: 24, t: 'fire', st: 'claw' }, 0.6, {});
  assert.equal(hasStampFill(gC6, fire.core), true, 'claw stamp once k > 0.5');
  assertClean(gC6);

  const gH = makeCtx();
  fx.drawMelee(gH, { x: 50, y: 60, a: 0, r: 20, t: 'fire', st: 'horn' }, 0.5, {});
  const hs = calls(gH, 'stroke');
  assert.equal(hs[0][2], 11, 'horn ink 11');
  assert.equal(hs[1][2], 7, 'horn fill 7');
  assert.equal(hs[2][2], 2.5, 'horn core 2.5');
  assertClean(gH);

  const gD = makeCtx();
  fx.drawMelee(gD, { x: 50, y: 60, a: 0.4, r: 24, t: 'fire', st: 'weird' }, 0, {});
  assert.equal(hasStampFill(gD, fire.core), true, 'unknown style behaves like punch');
  assert.equal(calls(gD, 'lineTo').length, 32);
  assertClean(gD);

  const gT = makeCtx();
  fx.drawMelee(gT, { x: 50, y: 60, a: 0, r: 20, t: 'ice', st: 'tackle' }, 0.5, {});
  const paperStrokes = calls(gT, 'stroke').filter(s => s[1] === theme.FX_TOKENS.paper && s[2] === 2 / 1);
  assert.equal(paperStrokes.length, 5, 'tackle 5 speed lines');
  assertClean(gT);
});

test('drawMelee applies holdFade alpha and motion freezes stamp expansion', () => {
  const g = makeCtx();
  fx.drawMelee(g, { x: 50, y: 60, a: 0, r: 20, t: 'fire', st: 'punch' }, 0.8, {});
  const st = calls(g, 'stroke');
  assert.ok(st[0][3] < 1, 'fades after hold');
  assert.ok(Math.abs(st[0][3] - theme.alphaAt(0.8, 0.6)) < 1e-9);
  assertClean(g);
  const g0 = makeCtx();
  fx.drawMelee(g0, { x: 50, y: 60, a: 0, r: 20, t: 'fire', st: 'punch' }, 0, {});
  const s0 = calls(g0, 'stroke');
  assert.ok(Math.abs(s0[0][3] - 1) < 1e-9, 'opaque during hold');
});

// ---------------------------------------------------------------------------------------------------------------
// drawFxList
// ---------------------------------------------------------------------------------------------------------------
function fxEvent(k, extra = {}) {
  return { k, x: 100, y: 100, t: 'fire', a: 0.5, r: 40, l: 200, w: 20, id: 1, st: 'punch', t0: 0, life: theme.lifeFor({ k, s: 'hi' }), ...extra };
}

test('drawFxList covers every FX_LIFE kind plus every class and returns shapes/labels with no NaN', () => {
  const kinds = Object.keys(theme.FX_LIFE);
  assert.equal(kinds.length, 22);
  for (const k of kinds) {
    const ev = fxEvent(k, { s: 'Status', v: 12, e: 1, c: 0, cb: 1, up: true, mv: 'water' });
    const g = runClean(g => fx.drawFxList(g, [ev], 0.05, 1, {}), `kind ${k}`);
    const res = fx.drawFxList(makeCtx(), [ev], 0.05, 1, {});
    if (k === 'dmg' || k === 'txt' || k === 'stat' || k === 'weather') {
      assert.equal(res.shapes, 0, `${k} draws no world shape`);
      assert.equal(res.labels.length, 1, `${k} produces a label`);
      assert.equal(res.labels[0].kind, k);
    } else {
      assert.equal(res.shapes, 1, `${k} draws one shape`);
    }
    if (k === 'catch' || k === 'raid' || k === 'lvl') assert.equal(res.labels.length, 1, `${k} queues a label`);
    if (k === 'strike') {
      assert.equal(res.labels.length, 1, 'strike queues a code descriptor without a screen fn');
      assert.equal(res.labels[0].kind, 'code');
      assert.equal(res.labels[0].code, 'F');
      assert.equal(res.labels[0].tier, 16);
    }
    if (
      k === 'free' ||
      k === 'evo' ||
      k === 'form' ||
      k === 'melee' ||
      k === 'beam' ||
      k === 'boom' ||
      k === 'aoe' ||
      k === 'quake' ||
      k === 'ball' ||
      k === 'self' ||
      k === 'shield' ||
      k === 'pop' ||
      k === 'ko' ||
      k === 'zone'
    ) {
      assert.equal(res.labels.length, 0, `${k} queues no label`);
    }
    void g;
  }
});

test('drawFxList skips expired and malformed entries', () => {
  const list = [
    null,
    { k: 'aoe', x: 0, y: 0, t: 'fire', r: 30, t0: 0, life: 0.1 },
    { k: 'aoe', x: 0, y: 0, t: 'fire', r: 30, t0: NaN, life: 1 },
    { k: 'aoe', x: 0, y: 0, t: 'fire', r: 30, t0: 0, life: NaN },
    { k: 'aoe', x: 0, y: 0, t: 'fire', r: 30, t0: 0, life: 0 },
    { k: 'dmg', v: 5, x: 0, y: 0, t0: 0, life: 0.1 },
  ];
  const g = runClean(g => fx.drawFxList(g, list, 1, 1, {}), 'drawFxList expired');
  const res = fx.drawFxList(makeCtx(), list, 1, 1, {});
  assert.equal(res.shapes, 0);
  assert.equal(res.labels.length, 0);
  assert.equal(calls(g, 'arc').length + calls(g, 'fillText').length, 0);
});

test('drawFxList enforces shape and label caps and keeps priority kinds over regular ones', () => {
  const list = [];
  for (let i = 0; i < 120; i++) list.push(fxEvent('aoe', { x: 10 + i, y: 20, r: 200 + i, t: 'fire' }));
  const prioKinds = ['strike', 'zone', 'shield', 'self', 'catch', 'raid', 'lvl', 'evo', 'form', 'ko'];
  for (let i = 0; i < 20; i++) {
    const k = prioKinds[i % prioKinds.length];
    list.push(fxEvent(k, { x: 900 + i, y: 900, r: 700 + i, t: 'water' }));
  }
  for (let i = 0; i < 60; i++) list.push(fxEvent('dmg', { x: 5, y: 5, v: 9, e: 1, c: 0, cb: 1, t0: 0, life: 0.9 }));
  const g = makeCtx();
  const res = fx.drawFxList(g, list, 0.1, 1, {});
  assertClean(g);
  assert.ok(res.shapes <= theme.FX_CAPS.shapes, `shapes ${res.shapes} <= ${theme.FX_CAPS.shapes}`);
  assert.ok(res.shapes >= theme.FX_CAPS.priorityShapes, 'priority shapes kept');
  assert.ok(res.labels.length <= theme.FX_CAPS.labels, `labels ${res.labels.length} <= ${theme.FX_CAPS.labels}`);
  // priority events all sit at x 900..919; their ring/stamp arcs are present and span many kinds
  const arcs = calls(g, 'arc');
  const prioArcs = arcs.filter(a => a[1] >= 900 && a[1] < 920);
  assert.ok(prioArcs.length > 0, 'priority shapes drawn');
  const prioXs = new Set(prioArcs.map(a => a[1]));
  assert.ok(prioXs.size >= 8, `multiple priority kinds kept (${prioXs.size})`);
  // none of the regular events from the far end of the 120 aoe list are drawn once 32 regular slots are full
  const regXs = new Set(arcs.filter(a => a[1] >= 10 && a[1] < 130).map(a => a[1]));
  assert.equal(regXs.size, 32, '32 regular shapes kept');
  // only 16 priority events fit
  assert.equal(res.shapes, 48, 'total shapes exactly capped at 48');
  // labels: 8 priority at most + 24 dynamic
  const prioCount = res.labels.filter(l => l.kind === 'catch' || l.kind === 'raid' || l.kind === 'lvl').length;
  const dynCount = res.labels.length - prioCount;
  assert.ok(prioCount <= theme.FX_CAPS.priorityLabels, `priority labels ${prioCount} <= ${theme.FX_CAPS.priorityLabels}`);
  assert.ok(dynCount <= 24, `dynamic labels ${dynCount} <= 24`);
  assert.ok(res.labels.length <= 32);
});

test('drawFxList label caps: 50 dmg -> 24 dynamic; 12 catch -> newest 8 priority kept; opts.labels pushed', () => {
  const many = [];
  for (let i = 0; i < 50; i++) many.push(fxEvent('dmg', { v: i + 1, e: 1, c: 0, cb: 1, x: 100 + i, t0: 0, life: 0.9 }));
  const g = makeCtx();
  const res = fx.drawFxList(g, many, 0.1, 1, {});
  assertClean(g);
  assert.equal(res.labels.length, 24, 'dynamic labels capped at 24');
  assert.equal(res.labels[0].f.v, 27, 'oldest dynamics dropped');
  assert.equal(res.labels[23].f.v, 50);
  const target = [];
  const r2 = fx.drawFxList(makeCtx(), many, 0.1, 1, { labels: target });
  assert.equal(r2.labels, target);
  assert.equal(target.length, 24);

  const catches = [];
  for (let i = 0; i < 12; i++) catches.push(fxEvent('catch', { x: 50 + i, y: 60, t: 'fire', t0: 0, life: 1.6 }));
  for (let i = 0; i < 30; i++) catches.push(fxEvent('dmg', { v: i + 1, e: 1, x: 10, y: 10, t0: 0, life: 0.9 }));
  const g2 = makeCtx();
  const r3 = fx.drawFxList(g2, catches, 0.2, 1, {});
  assertClean(g2);
  const keptCatch = r3.labels.filter(l => l.kind === 'catch');
  const keptDmg = r3.labels.filter(l => l.kind === 'dmg');
  assert.equal(keptCatch.length, 8, 'newest 8 priority labels kept');
  assert.equal(keptCatch[0].f.x, 54, 'oldest 4 catch labels dropped');
  assert.equal(keptDmg.length, 24);
  assert.equal(r3.labels.length, 32);
  // order preserved: catch entries (first in input) come before dmg entries
  assert.equal(r3.labels[0].kind, 'catch');
});

test('drawFxList strike/zone code plates: immediate on screen fn, descriptor otherwise, drawCodes=false suppresses', () => {
  const list = [fxEvent('strike', { x: 300, y: 200, r: 50, t: 'electric', t0: 0, life: 0.5 }), fxEvent('aoe', { x: 10, y: 10, r: 20, t: 'water', t0: 0, life: 0.45 })];
  let mapCalls = 0;
  const gs = makeCtx();
  const rs = fx.drawFxList(gs, list, 0.1, 1, { screen: (x, y) => (mapCalls++, [x + 1, y + 2]) });
  assertClean(gs);
  assert.equal(rs.labels.length, 0, 'no label descriptors when drawn immediately');
  const st = calls(gs, 'strokeText');
  assert.equal(st.length, 2, 'paper + ink strokes for code plate');
  assert.equal(st[0][1], 'E', 'electric code');
  assert.equal(st[0][2], 301);
  assert.equal(st[0][3], 202);
  assert.equal(calls(gs, 'fillText')[0][1], 'E');
  assert.equal(calls(gs, 'fillText')[0][4], theme.fxColors('electric').core);

  const gd = makeCtx();
  const rd = fx.drawFxList(gd, list, 0.1, 1, { drawCodes: false });
  assertClean(gd);
  assert.equal(rd.labels.length, 0, 'drawCodes=false suppresses code descriptor');

  const gm = makeCtx();
  const rm = fx.drawFxList(gm, list, 0.1, 1, { motion: true, screen: (x, y) => [x + 1, y + 2] });
  assertClean(gm);
  assert.equal(rm.labels.length, 0);
  // strike ring dash offset 0 under motion
  const dashStroke = calls(gm, 'stroke').find(s => s[1] === theme.FX_TOKENS.danger);
  assert.ok(dashStroke);
  assert.equal(dashStroke[7], 0);
  assert.deepEqual(dashStroke[6], [12, 8]);
});

test('drawFxList self heal, boom thunder/rocks, quake cracks, form hue and motion variants behave', () => {
  // heal self ring uses heal / healCore
  const gh = makeCtx();
  fx.drawFxList(gh, [fxEvent('self', { r: 30, t: 'water', heal: true, mv: 'recover' })], 0.1, 1, {});
  const hs = calls(gh, 'stroke');
  assert.ok(hs.some(s => s[1] === theme.FX_TOKENS.heal && s[2] === 4));
  const gh2 = makeCtx();
  fx.drawFxList(gh2, [fxEvent('self', { r: 30, t: 'fire', mv: 'recover' })], 0.1, 1, { isHeal: f => f.mv === 'recover' });
  assert.ok(calls(gh2, 'stroke').some(s => s[1] === theme.FX_TOKENS.heal));
  const gn = makeCtx();
  fx.drawFxList(gn, [fxEvent('self', { r: 30, t: 'water', mv: 'calm-mind' })], 0.1, 1, {});
  assert.ok(calls(gn, 'stroke').some(s => s[1] === theme.fxColors('water').fill));
  assertClean(gh);
  assertClean(gh2);
  assertClean(gn);

  // boom thunder: zigzag path, 12 segs -> 11 lineTo (plus none else)
  const gth = runClean(g => fx.drawFxList(g, [fxEvent('boom', { r: 60, t: 'electric', mv: 'x' })], 0.1, 1, {}), 'boom thunder');
  assert.ok(calls(gth, 'lineTo').length >= 11);
  const thSt = calls(gth, 'stroke').filter(s => s[1] === theme.FX_TOKENS.ink && s[2] === 14);
  assert.equal(thSt.length, 1);
  // deterministic bolt position for same input
  const gth2 = makeCtx();
  fx.drawFxList(gth2, [fxEvent('boom', { r: 60, t: 'electric', mv: 'x' })], 0.1, 1, {});
  assert.deepEqual(gth.calls, gth2.calls);
  // motion: fixed seed -> same geometry at any now (alpha still fades)
  const gthM1 = makeCtx();
  fx.drawFxList(gthM1, [fxEvent('boom', { r: 60, t: 'electric', mv: 'x' })], 0.05, 1, { motion: true });
  const gthM2 = makeCtx();
  fx.drawFxList(gthM2, [fxEvent('boom', { r: 60, t: 'electric', mv: 'x' })], 0.15, 1, { motion: true });
  const geom = g => g.calls.filter(c => c[0] === 'moveTo' || c[0] === 'lineTo' || c[0] === 'arc');
  assert.deepEqual(geom(gthM1), geom(gthM2), 'motion holds geometry');
  const boltSt = g =>
    calls(g, 'stroke')
      .filter(s => s[1] === theme.FX_TOKENS.ink && s[2] === 14)
      .map(s => [s[0], s[1], s[2], s[4], s[5], s[6], s[7]]);
  assert.equal(boltSt(gthM1).length, 1);
  assert.deepEqual(boltSt(gthM1), boltSt(gthM2), 'motion bolt fixed seed (alpha still fades)');

  // boom rocks: 5 discs r*.22 + core dots
  const grk = makeCtx();
  fx.drawFxList(grk, [fxEvent('boom', { r: 80, t: 'rock', mv: 'rock-slide' })], 0.15, 1, {});
  const rockArcs = calls(grk, 'arc').filter(a => Math.abs(a[3] - 80 * 0.22) < 1e-9);
  assert.equal(rockArcs.length, 5);
  assertClean(grk);

  // quake cracks: 8 crack paths (3 points each)
  const gq = makeCtx();
  fx.drawFxList(gq, [fxEvent('quake', { r: 100, t: 'ground' })], 0.2, 1, {});
  const crackSt = calls(gq, 'stroke').filter(s => s[1] === theme.FX_TOKENS.crack);
  assert.equal(crackSt.length, 8);
  assert.equal(crackSt[0][2], 3);
  assertClean(gq);

  // form hue: motion static hsl(280...), normal varies with k
  const gf1 = makeCtx();
  fx.drawFxList(gf1, [fxEvent('form', { r: 40, t: 'psychic', t0: 0, life: 1.4 })], 0.35, 1, {});
  const gf2 = makeCtx();
  fx.drawFxList(gf2, [fxEvent('form', { r: 40, t: 'psychic', t0: 0, life: 1.4 })], 0.7, 1, {});
  const hueOf = g => calls(g, 'stroke').find(s => typeof s[1] === 'string' && s[1].startsWith('hsl('));
  assert.ok(hueOf(gf1));
  assert.notEqual(hueOf(gf1)[1], hueOf(gf2)[1]);
  const gfm = makeCtx();
  fx.drawFxList(gfm, [fxEvent('form', { r: 40, t: 'psychic', t0: 0, life: 1.4 })], 0.35, 1, { motion: true });
  assert.equal(hueOf(gfm)[1], 'hsl(280,100%,65%)');
  const formRadii = calls(gfm, 'arc').map(a => a[3]);
  assert.ok(
    formRadii.every(r => Math.abs(r - 160) < 1e-9),
    'motion form ring at final radius 160',
  );
  assertClean(gf1);
  assertClean(gf2);
  assertClean(gfm);

  // aoe motion: final radius, fade only
  const ga = makeCtx();
  fx.drawFxList(ga, [fxEvent('aoe', { r: 120, t: 'fire', t0: 0, life: 0.45 })], 0.1, 1, { motion: true });
  const aArcs = calls(ga, 'arc').map(a => a[3]);
  assert.ok(aArcs.includes(120) && aArcs.includes(84), 'main 120 + echo 84');
  assertClean(ga);

  // free: no label, ring + 4 shards
  const gfr = makeCtx();
  const rfr = fx.drawFxList(gfr, [fxEvent('free', { x: 100, y: 100, t: 'normal', t0: 0, life: 0.55 })], 0.2, 1, {});
  assert.equal(rfr.shapes, 1);
  assert.equal(rfr.labels.length, 0);
  assert.equal(calls(gfr, 'stroke').filter(s => s[1] === theme.FX_TOKENS.ink && Math.abs(s[2] - 2) < 1e-9).length, 4, '4 shards ink 2/z');
  assertClean(gfr);
});

// ---------------------------------------------------------------------------------------------------------------
// drawLabels
// ---------------------------------------------------------------------------------------------------------------
function dmgRecord(extra = {}) {
  return { k: 'dmg', x: 500, y: 300, t: 'fire', v: 33, e: 1, c: 0, cb: 1, id: undefined, ...extra };
}

function labelDesc(f, t0 = 0, life = 0.9, extra = {}) {
  return { kind: f.k, k: f.k, x: f.x, y: f.y, id: f.id, t0, life, f, ...extra };
}

function textOut(g, kind = 'fillText') {
  const idx =
    kind === 'strokeText'
      ? { text: 1, x: 2, y: 3, color: 4, width: 5, alpha: 6, font: 7, align: 8, baseline: 9, lineJoin: 10 }
      : { text: 1, x: 2, y: 3, color: 4, alpha: 5, font: 6, align: 7, baseline: 8 };
  return calls(g, kind).map(c => ({ text: c[idx.text], x: c[idx.x], y: c[idx.y], fill: c[idx.color], alpha: c[idx.alpha], font: c[idx.font], align: c[idx.align], baseline: c[idx.baseline] }));
}

test('drawLabels caps 40 damage labels at the dynamic cap and handles empty input', () => {
  const labels = [];
  for (let i = 0; i < 40; i++) labels.push(labelDesc(dmgRecord({ x: 100, y: 100, v: i + 1 }), 0, 0.9));
  const g = makeCtx();
  const n = fx.drawLabels(g, labels, { now: 0.2, W: 1280, H: 800 });
  assertClean(g, 'drawLabels cap');
  assert.ok(n <= theme.FX_CAPS.labels, `drawn ${n} <= ${theme.FX_CAPS.labels}`);
  assert.ok(n <= theme.FX_CAPS.labels - theme.FX_CAPS.priorityLabels, 'damage labels are dynamic: at most 24');
  assert.equal(calls(g, 'fillText').length, n);
  // oldest dropped: newest 24 kept (v 17..40)
  const drawnVals = textOut(g).map(t => Number(t.text));
  assert.equal(drawnVals[0], 17);
  assert.equal(drawnVals[drawnVals.length - 1], 40);
  assert.equal(fx.drawLabels(makeCtx(), [], { now: 0 }), 0);
  assertClean(makeCtx());
});

test('drawLabels preserves catch/raid/lvl priority labels and uses hold .65', () => {
  const labels = [];
  for (let i = 0; i < 30; i++) labels.push(labelDesc(dmgRecord({ x: 100, y: 100, v: i + 1 }), 0, 0.9));
  for (let i = 0; i < 4; i++) labels.push(labelDesc({ k: 'catch', x: 200 + i, y: 200, t: 'fire' }, 0, 1.6));
  for (let i = 0; i < 4; i++) labels.push(labelDesc({ k: 'raid', x: 300 + i, y: 200, t: 'fire' }, 0, 1.6));
  for (let i = 0; i < 4; i++) labels.push(labelDesc({ k: 'lvl', x: 400 + i, y: 200, t: 'fire' }, 0, 1.2));
  const g = makeCtx();
  const n = fx.drawLabels(g, labels, { now: 0.2, W: 1280, H: 800 });
  assertClean(g, 'drawLabels priority');
  assert.ok(n <= theme.FX_CAPS.labels);
  const texts = textOut(g).map(t => t.text);
  const prioTexts = texts.filter(t => t === 'Gotcha!' || t === 'RAID CLEAR!' || t === 'Lv UP!');
  assert.equal(prioTexts.length, theme.FX_CAPS.priorityLabels, 'newest 8 priority labels preserved');
  // all 4 catch labels are older than the 4 raid + 4 lvl labels, so the newest 8 are raid x4 + lvl x4
  assert.equal(prioTexts.filter(t => t === 'Gotcha!').length, 0);
  assert.equal(prioTexts.filter(t => t === 'RAID CLEAR!').length, 4);
  assert.equal(prioTexts.filter(t => t === 'Lv UP!').length, 4);
  // hold .65 keeps fast label opacity at full alpha early (k = 0.2/1.6 = 0.125)
  const alphaPrio = textOut(g)
    .filter(t => t.text === 'RAID CLEAR!' || t.text === 'Lv UP!')
    .map(t => t.alpha);
  assert.ok(alphaPrio.length === 8 && alphaPrio.every(a => Math.abs(a - 1) < 1e-9), 'priority hold .65 keeps alpha 1 early');
});

test('drawLabels damage slot offsets: 7 labels on one target use slots 0..5 with 7th clamped to 5', () => {
  const labels = [];
  for (let i = 0; i < 7; i++) labels.push(labelDesc(dmgRecord({ id: 77, x: 500, y: 300, v: 33 }), 0, 0.9));
  const g = makeCtx();
  const screen = () => [600, 400];
  const n = fx.drawLabels(g, labels, { now: 0.2, W: 1280, H: 800, screen });
  assertClean(g, 'drawLabels slots');
  assert.equal(n, 7);
  const ft = textOut(g);
  assert.equal(ft.length, 7);
  const k = 0.2 / 0.9;
  const rise = 28 * theme.easeOutCubic(Math.min(1, k / 0.45));
  const baseY = Math.round(400 - 24 - rise);
  const expected = [
    [0, 0],
    [-18, 10],
    [18, 10],
    [-36, 20],
    [36, 20],
    [0, 30],
    [0, 30],
  ];
  for (let i = 0; i < 7; i++) {
    assert.equal(ft[i].x, 600 + expected[i][0], `slot ${i} x`);
    assert.equal(ft[i].y, baseY + expected[i][1], `slot ${i} y`);
  }
});

test('drawLabels clamps every label inside the mobile and desktop safe rects', () => {
  const cases = [
    { W: 360, H: 640, coarse: true, rect: [8, 258, 352, 478] },
    { W: 1280, H: 800, coarse: false, rect: [272, 46, 1030, 730] },
  ];
  for (const c of cases) {
    for (const screen of [() => [-5000, -5000], () => [9000, 9000], () => [c.W / 2, c.H / 2]]) {
      const labels = [
        labelDesc(dmgRecord({ x: 10, y: 10, v: 33, e: 2, c: 1, cb: 4 }), 0, 0.9),
        labelDesc({ k: 'txt', s: 'A very long weather message that should truncate cleanly', x: 10, y: 10 }, 0, 1.7),
        labelDesc({ k: 'catch', x: 10, y: 10, t: 'fire' }, 0, 1.6),
        labelDesc({ k: 'stat', x: 10, y: 10, t: 'fire', up: true }, 0, 0.8),
      ];
      const g = makeCtx();
      fx.drawLabels(g, labels, { now: 0.3, W: c.W, H: c.H, coarse: c.coarse, screen });
      assertClean(g, 'drawLabels clamp');
      const st = calls(g, 'strokeText').filter(s => s[4] === theme.FX_TOKENS.paper);
      assert.ok(st.length > 0);
      for (const s of st) {
        const px = parseFloat(/(\d+(?:\.\d+)?)px/.exec(s[7])[1]);
        const w = s[1].length * px;
        assert.ok(s[2] - w / 2 >= c.rect[0] - 1e-6, `left inside: ${s[2] - w / 2} >= ${c.rect[0]} (${s[1]})`);
        assert.ok(s[2] + w / 2 <= c.rect[2] + 1e-6, `right inside: ${s[2] + w / 2} <= ${c.rect[2]} (${s[1]})`);
        assert.ok(s[3] - px >= c.rect[1] - 1e-6, `top inside: ${s[3] - px} >= ${c.rect[1]} (${s[1]})`);
        assert.ok(s[3] <= c.rect[3] + 1e-6, `baseline inside: ${s[3]} <= ${c.rect[3]} (${s[1]})`);
      }
    }
  }
});

test('drawLabels reduced motion: no rise at k=0.5, same text/tier/fill, alpha holds longer', () => {
  const mk = (now, motion) => {
    const labels = [labelDesc(dmgRecord({ id: 5, x: 500, y: 300, v: 33, e: 1 }), 0, 0.9)];
    const g = makeCtx();
    fx.drawLabels(g, labels, { now, W: 1280, H: 800, motion, screen: () => [500, 400] });
    assertClean(g, 'drawLabels motion');
    return textOut(g)[0];
  };
  const a0 = mk(0, false);
  const m0 = mk(0, true);
  assert.equal(a0.y, m0.y, 'same baseline at k=0');
  assert.equal(a0.text, m0.text);
  assert.equal(a0.font, m0.font);
  assert.equal(a0.fill, m0.fill);
  const a5 = mk(0.45, false);
  const m5 = mk(0.45, true);
  assert.equal(a5.text, m5.text);
  assert.equal(a5.font, m5.font);
  assert.equal(a5.fill, m5.fill);
  assert.equal(m5.y - a5.y, 28, 'motion label sits 28 px lower at k=0.5 (no rise)');
  // alpha: normal holds to .55, motion holds to .65 (style.holdReduced)
  const an = mk(0.72, false).alpha;
  const mn = mk(0.72, true).alpha;
  assert.ok(an > 0 && an < mn, `motion holds longer (${an} < ${mn})`);
  assert.ok(Math.abs(an - theme.alphaAt(0.8, 0.55)) < 1e-9, 'normal hold .55');
  assert.ok(Math.abs(mn - theme.alphaAt(0.8, 0.65)) < 1e-9, 'motion hold .65');
});

test('drawLabels long txt uses 8px tier while short txt uses 16px, and weather/stat/catch use textStyle fills', () => {
  const longTxt = labelDesc({ k: 'txt', s: 'A'.repeat(200), x: 500, y: 300, t: 'fire' }, 0, 1.7);
  const shortTxt = labelDesc({ k: 'txt', s: 'Protected!', x: 500, y: 300, t: 'fire' }, 0, 1.4);
  const weather = labelDesc({ k: 'weather', s: 'Rain!', x: 500, y: 300, t: 'water' }, 0, 1.2);
  const statUp = labelDesc({ k: 'stat', x: 500, y: 300, t: 'fire', up: true }, 0, 0.8);
  const statDn = labelDesc({ k: 'stat', x: 500, y: 300, t: 'fire', up: false }, 0, 0.8);
  const g = makeCtx();
  const n = fx.drawLabels(g, [longTxt, shortTxt, weather, statUp, statDn], { now: 0, W: 1280, H: 800, screen: () => [500, 400] });
  assertClean(g, 'drawLabels txt tiers');
  assert.equal(n, 5);
  const ft = textOut(g);
  const longCall = ft.find(t => t.text.startsWith('AAAA'));
  assert.ok(longCall, 'long txt drawn');
  assert.ok(longCall.font.startsWith('8px '), `long txt uses 8px, got ${longCall.font}`);
  assert.ok(longCall.text.endsWith('...'), 'long txt truncated to fit when needed or kept <= rect');
  const shortCall = ft.find(t => t.text.startsWith('Protected'));
  assert.ok(shortCall.font.startsWith('16px '), `short txt uses 16px, got ${shortCall.font}`);
  const wCall = ft.find(t => t.text === 'Rain!');
  assert.ok(wCall);
  assert.equal(wCall.fill, theme.fxColors('water').core);
  const upCall = ft.find(t => t.text.includes('UP'));
  const dnCall = ft.find(t => t.text.includes('DOWN'));
  assert.ok(upCall && dnCall);
  assert.equal(upCall.fill, theme.FX_TOKENS.buff);
  assert.equal(dnCall.fill, theme.FX_TOKENS.debuff);
  // stat labels sit below anchor (base -24): y > 400
  assert.ok(upCall.y > 400, 'stat label base -24 puts it below anchor');
});

test('drawLabels draws code descriptors, skips expired/malformed labels and transforms through the camera', () => {
  const g = makeCtx();
  const labels = [
    { kind: 'code', k: 'code', code: 'WTR', fill: '#c8e8ff', tier: 8, alpha: 0.85, x: 640, y: 400 },
    labelDesc(dmgRecord({ x: 100, y: 100, v: 7 }), 0, 0.9),
    { f: { k: 'dmg', x: 10, y: 10, v: 9, e: 1 }, t0: 0, life: 0.9 },
  ];
  const n = fx.drawLabels(g, labels, { now: 0.2, W: 1280, H: 800, cam: { x: 0, y: 0, z: 1 }, shakeX: 3, shakeY: -2 });
  assertClean(g, 'drawLabels code');
  assert.equal(n, 3);
  const ft = textOut(g);
  const code = ft.find(t => t.text === 'WTR');
  assert.ok(code, 'code descriptor drawn');
  assert.equal(code.font.startsWith('8px '), true);
  // pre-clamp x = 640 + 640 + 3 = 1283, y = 400 + 400 - 2 = 798; clamped into desktop rect [272,46,1030,730]
  assert.equal(code.x, 1030 - 12, 'camera transform then clamped to desktop right edge');
  assert.equal(code.y, 730, 'camera transform then clamped to desktop bottom edge');
  assert.ok(code.x - (3 * 8) / 2 >= 272 && code.x + (3 * 8) / 2 <= 1030);
  // expired label skipped
  const g2 = makeCtx();
  const n2 = fx.drawLabels(g2, [labelDesc(dmgRecord({ x: 1, y: 1 }), 0, 0.9)], { now: 2, W: 1280, H: 800 });
  assert.equal(n2, 0);
  assertClean(g2);
  // malformed
  const g3 = makeCtx();
  assert.equal(fx.drawLabels(g3, [null, {}, { kind: 'dmg' }], { now: 0.1 }), 0);
  assertClean(g3);
});

// ---------------------------------------------------------------------------------------------------------------
// drawParticles
// ---------------------------------------------------------------------------------------------------------------
test('drawParticles compacts in place, enforces caps by dropping oldest, and returns length', () => {
  const parts = Array.from({ length: 1500 }, (_, i) => ({ x: i, y: 10, vx: 1, vy: 0, t0: 0, life: 10, col: '#fff', size: 4, g: 0 }));
  const ref = parts;
  const g = makeCtx();
  const n = fx.drawParticles(g, parts, 0.1, 0.016, {});
  assert.equal(parts, ref, 'same array reference');
  assert.equal(n, 1000);
  assert.equal(parts.length, theme.FX_CAPS.partsHigh);
  assert.ok(Math.abs(parts[0].x - (500 + 1 * 0.016)) < 1e-9, 'oldest 500 dropped from front, kept particles integrated');
  assertClean(g);

  const low = Array.from({ length: 1500 }, (_, i) => ({ x: i, y: 10, vx: 0, vy: 0, t0: 0, life: 10, col: '#fff', size: 4 }));
  assert.equal(fx.drawParticles(makeCtx(), low, 0.1, 0.016, { particles: 'low' }), theme.FX_CAPS.partsLow);
  assert.equal(low[0].x, 1100);
  const mo = Array.from({ length: 1500 }, (_, i) => ({ x: i, y: 10, vx: 0, vy: 0, t0: 0, life: 10, col: '#fff', size: 4 }));
  assert.equal(fx.drawParticles(makeCtx(), mo, 0.1, 0.016, { motion: true }), theme.FX_CAPS.partsLow);
  const cus = Array.from({ length: 10 }, (_, i) => ({ x: i, y: 0, vx: 0, vy: 0, t0: 0, life: 10, col: '#fff', size: 2 }));
  assert.equal(fx.drawParticles(makeCtx(), cus, 0.1, 0.01, { partsCap: 3 }), 3);
  assert.deepEqual(
    cus.map(p => p.x),
    [7, 8, 9],
  );
});

test('drawParticles removes expired and malformed entries in place', () => {
  const a = { x: 1, y: 1, vx: 0, vy: 0, t0: 0, life: 0.1, col: '#fff', size: 4 };
  const b = { x: 2, y: 2, vx: 0, vy: 0, t0: 0, life: 5, col: '#fff', size: 4 };
  const c = { x: 3, y: 3, vx: 0, vy: 0, t0: 0, life: 5, col: '#fff', size: 4 };
  const d = { x: NaN, y: 0, vx: 0, vy: 0, t0: 0, life: 5, col: '#fff', size: 4 };
  const e = { x: 0, y: 0, vx: 0, vy: 0, t0: 0, life: 5, col: '#fff', size: NaN };
  const f = { x: 4, y: 4, vx: 0, vy: 0, t0: NaN, life: 5, col: '#fff', size: 4 };
  const arr = [a, b, c, d, e, f, null];
  const n = fx.drawParticles(makeCtx(), arr, 1, 0.016, {});
  assert.equal(n, 2);
  assert.equal(arr.length, 2);
  assert.equal(arr[0], b);
  assert.equal(arr[1], c);
});

test('drawParticles integrates velocity/gravity unless motion, and draws plus/star/square shapes', () => {
  const p = { x: 100, y: 100, vx: 10, vy: -20, g: 50, t0: 0, life: 2, col: '#f8f8a0', size: 4, sh: undefined };
  const g = makeCtx();
  fx.drawParticles(g, [p], 0.5, 0.1, {});
  // x += vx*dt = 101; y += vy*dt = 98; vy = (-20 + 50*0.1) * 0.97 = -14.55; vx = 10*0.97 = 9.7
  assert.ok(Math.abs(p.x - 101) < 1e-9);
  assert.ok(Math.abs(p.y - 98) < 1e-9);
  assert.ok(Math.abs(p.vx - 9.7) < 1e-9);
  assert.ok(Math.abs(p.vy - -14.55) < 1e-9);
  const fr = calls(g, 'fillRect');
  assert.equal(fr.length, 1);
  assert.deepEqual(fr[0].slice(1, 5), [99, 96, 4, 4], 'square centered');
  assert.equal(fr[0][5], '#f8f8a0');
  assert.ok(Math.abs(fr[0][6] - 0.75) < 1e-9, 'alpha = 1 - age/life');
  assertClean(g);

  const pm = { x: 50, y: 60, vx: 30, vy: 40, g: 10, t0: 0, life: 2, col: '#fff', size: 4, sh: 'plus' };
  const gm = makeCtx();
  fx.drawParticles(gm, [pm], 0.5, 0.1, { motion: true });
  assert.equal(pm.x, 50);
  assert.equal(pm.y, 60);
  assert.equal(pm.vx, 0);
  assert.equal(pm.vy, 0);
  assert.equal(calls(gm, 'fillRect').length, 2, 'plus draws two rects');
  assertClean(gm);

  const ps = { x: 10, y: 10, vx: 0, vy: 0, t0: 0, life: 1, col: '#ff0', size: 5, sh: 'star' };
  const gs = makeCtx();
  fx.drawParticles(gs, [ps], 0.25, 0.016, {});
  assert.equal(calls(gs, 'lineTo').length, 8, '4-point star path');
  assert.equal(calls(gs, 'fill').length, 1);
  assert.equal(calls(gs, 'stroke').length, 0, 'no keyline on particles');
  assert.deepEqual(calls(gs, 'rotate'), []);
  assertClean(gs);
});

// ---------------------------------------------------------------------------------------------------------------
// Headless browser smoke test (skip-guarded: needs data/game.json and a Chrome binary)
// ---------------------------------------------------------------------------------------------------------------
function findChrome() {
  const candidates = [
    process.env.CHROME_BIN,
    'C:/Users/Yash/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe',
    process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe'),
    process.env['PROGRAMFILES(X86)'] && path.join(process.env['PROGRAMFILES(X86)'], 'Google/Chrome/Application/chrome.exe'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  return candidates.find(p => fs.existsSync(p)) || null;
}

function bootServer() {
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: '0', QUIET: '1', BOTS: '0' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', d => (out += d));
  const stop = () => {
    try {
      child.stdin.end('quit\n');
    } catch {
      // already gone
    }
    setTimeout(() => child.kill(), 2000).unref();
  };
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      stop();
      reject(new Error(`server did not report READY within 20 s:\n${out}`));
    }, 20000);
    child.stdout.on('data', d => {
      out += d;
      const m = /READY (\d+)/.exec(out);
      if (m) {
        clearTimeout(timer);
        resolve({ port: +m[1], stop });
      }
    });
    child.once('exit', code => {
      clearTimeout(timer);
      reject(new Error(`server exited (${code}) before READY:\n${out}`));
    });
  });
}

test('browser: fx-theme and art/fx draw every helper on a real canvas and the offline loop still runs', async t => {
  const chrome = findChrome();
  if (!fs.existsSync(DATA)) return t.skip('data/game.json missing; run npm run fetch');
  if (!chrome) return t.skip('no Chrome binary found; set CHROME_BIN');
  process.env.CHROME_BIN = chrome;
  const { openBrowser } = await import('../tools/browser.mjs');
  const server = await bootServer();
  t.after(() => server.stop());
  const browser = await openBrowser({ width: 1280, height: 800, dpr: 1 });
  t.after(() => browser.close());
  await browser.goto(`http://127.0.0.1:${server.port}/`);
  const r = await browser.evaluate(`(async () => {
    const errs = [];
    addEventListener('error', e => errs.push(String((e.error && e.error.message) || e.message)));
    addEventListener('unhandledrejection', e => errs.push('rejection: ' + String((e.reason && e.reason.message) || e.reason)));
    const bootUntil = performance.now() + 15000;
    while (!window.__pokeio && performance.now() < bootUntil) await new Promise(r => setTimeout(r, 50));
    if (!window.__pokeio) return { started: false, why: 'client did not boot' };
    const btn = document.querySelector('#offlineBtn');
    if (!btn) return { started: false, why: 'no #offlineBtn' };
    let exportsOk = false, themeExportsOk = false, drawsOk = false, pixelSum = 0, shapes = 0, labels = 0;
    try {
      const theme = await import('/js/fx-theme.js');
      const art = await import('/js/art/fx.js');
      const reqTheme = ['FX_TOKENS', 'FX_STROKE', 'FX_SHADOW', 'FX_TEXT', 'FX_FLASH', 'FX_CAPS', 'FX_LIFE', 'FX_CLASS', 'TYPE_FX', 'fxColors', 'typeCode', 'lifeFor', 'alphaAt', 'easeOutCubic', 'easeOutQuad', 'damageStyle', 'damageKey', 'DAMAGE_SLOT_OFFSETS', 'labelTier', 'textStyle', 'particleBudget', 'damageSlots', 'safeRect', 'fxTier', 'pushCapped'];
      const reqArt = ['star', 'zigzagPath', 'stamp', 'ring', 'disc', 'slash', 'beam', 'labelPlate', 'codePlate', 'drawBall', 'drawOrb', 'drawZoneRing', 'drawZone', 'drawProj', 'drawMelee', 'drawFxList', 'drawLabels', 'drawParticles'];
      themeExportsOk = reqTheme.every(k => theme[k] !== undefined);
      exportsOk = reqArt.every(k => typeof art[k] === 'function');
      const c = document.createElement('canvas');
      c.width = 360; c.height = 200;
      const g = c.getContext('2d');
      const st = theme.textStyle({ k: 'dmg', v: '33', e: 2, c: 1, cb: 4 });
      art.stamp(g, 40, 40, 20, theme.fxColors('fire').fill, theme.fxColors('fire').core, { n: 6, rot: 0.2 });
      art.ring(g, 90, 40, 16, { color: theme.fxColors('water').fill });
      art.disc(g, 130, 40, 10, theme.FX_TOKENS.level, 0.8);
      art.slash(g, 150, 20, 190, 60, theme.fxColors('grass').fill, { core: theme.FX_TOKENS.paper });
      art.beam(g, 20, 80, 140, 80, 18, theme.fxColors('fire').fill, theme.fxColors('fire').core, { seed: 3 });
      art.beam(g, 20, 96, 140, 96, 18, theme.fxColors('electric').fill, theme.fxColors('electric').core, { electric: true, seed: 5 });
      art.labelPlate(g, 220, 50, st, { rect: theme.safeRect(360, 200, false, false) });
      art.codePlate(g, 300, 50, 'FIR', { tier: 8, fill: theme.fxColors('fire').core });
      art.drawBall(g, 40, 150, 12, 0.4);
      art.drawOrb(g, { k: 'e', x: 80, y: 160 });
      art.drawOrb(g, { k: 'x', v: 100, x: 110, y: 160 });
      art.drawOrb(g, { k: 'mega', x: 140, y: 160 });
      const znDesc = art.drawZoneRing(g, { id: 7, t: 'fire', x: 200, y: 160, r: 40, mv: 'spikes' }, 1, 1, false);
      art.drawZone(g, { id: 8, t: 'water', x: 270, y: 160, r: 36, mv: 'water' }, 1, 1, { motion: false });
      art.drawProj(g, { x: 60, y: 90, r: 8, t: 'fire', a: 0, id: 2 }, [[50, 90], [55, 90], [60, 90]], 1, 1, {});
      art.drawProj(g, { x: 100, y: 90, r: 8, t: 'poison', a: 0.5, id: 3 }, [[90, 90], [100, 90]], 1, 1, { motion: true });
      art.drawMelee(g, { x: 140, y: 110, r: 20, a: 0.3, t: 'fighting', st: 'punch' }, 0.6, { motion: false });
      const userLabels = [];
      const res = art.drawFxList(g, [
        { k: 'dmg', v: 33, e: 2, c: 1, cb: 4, x: 10, y: 10, t: 'fire', t0: 0, life: 0.9 },
        { k: 'strike', x: 30, y: 30, r: 30, t: 'water', t0: 0, life: 0.5 },
        { k: 'aoe', x: 50, y: 50, r: 40, t: 'grass', t0: 0, life: 0.45 },
        { k: 'catch', x: 70, y: 70, t: 'fire', t0: 0, life: 1.6 },
      ], 0.2, 1, { labels: userLabels, motion: false });
      shapes = res.shapes;
      labels = res.labels.length;
      art.drawLabels(g, res.labels.concat([{ kind: 'code', k: 'code', code: 'FIR', fill: theme.fxColors('fire').core, tier: 8, alpha: 0.85, x: 30, y: 60 }]), { now: 0.2, W: 1280, H: 800, cam: { x: 0, y: 0, z: 1 }, screen: (x, y) => [x + 240, y + 40] });
      const parts = [{ x: 120, y: 120, vx: 10, vy: -5, t0: 0, life: 1, col: '#ffffff', size: 4, sh: 'plus', g: 50 }];
      art.drawParticles(g, parts, 0.1, 0.016, { motion: false });
      const data = g.getImageData(0, 0, 360, 200).data;
      for (let i = 3; i < data.length; i += 4) pixelSum += data[i];
      drawsOk = shapes > 0 && labels > 0 && znDesc.code === 'F' && pixelSum > 0 && g.globalAlpha === 1;
    } catch (e) {
      errs.push('fx: ' + String((e && e.message) || e));
    }
    btn.click();
    const until = performance.now() + 12000;
    let s = window.__pokeio || {};
    while (performance.now() < until && (s.frames || 0) <= 30 && !errs.length) {
      await new Promise(r => setTimeout(r, 100));
      s = window.__pokeio || {};
    }
    return {
      started: true,
      frames: s.frames ?? -1,
      hudVisible: !document.querySelector('#hud').hidden,
      errors: errs.slice(0, 3),
      exportsOk,
      themeExportsOk,
      drawsOk,
      pixelSum,
      shapes,
      labels,
    };
  })()`);
  assert.equal(r.started, true, r.why);
  assert.deepEqual(r.errors, []);
  assert.equal(r.themeExportsOk, true, 'fx-theme exports contract');
  assert.equal(r.exportsOk, true, 'art/fx exports contract');
  assert.equal(r.drawsOk, true, `fx draws ok (pixelSum=${r.pixelSum}, shapes=${r.shapes}, labels=${r.labels})`);
  assert.ok(r.pixelSum > 0, 'canvas has non-blank pixels');
  assert.equal(r.hudVisible, true);
  assert.ok(r.frames > 30, `frames=${r.frames}`);
});
