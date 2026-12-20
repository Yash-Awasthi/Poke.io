import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const paths = {
  parent: path.join(root, 'public/js/features/trait-field.js'),
  state: path.join(root, 'public/js/features/parts/trait-field/state.js'),
  draw: path.join(root, 'public/js/features/parts/trait-field/draw.js'),
  panel: path.join(root, 'public/js/features/parts/trait-field/panel.js'),
};
const src = Object.fromEntries(Object.entries(paths).map(([k, p]) => [k, readFileSync(p, 'utf8')]));
const parts = { state: src.state, draw: src.draw, panel: src.panel };

const sharedBase = pathToFileURL(path.join(root, 'shared')).href + '/';
const loader = `export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('/shared/')) return { url: ${JSON.stringify(sharedBase)} + specifier.slice(8), shortCircuit: true };
  return nextResolve(specifier, context);
}`;
register('data:text/javascript,' + encodeURIComponent(loader), import.meta.url);

const mod = await import(pathToFileURL(paths.parent).href);
const state = await import(pathToFileURL(paths.state).href);
const draw = await import(pathToFileURL(paths.draw).href);
const panelMod = await import(pathToFileURL(paths.panel).href);
const { TRAITS, traitInfo } = await import(pathToFileURL(path.join(root, 'shared/personality.js')).href);
const { COLORS } = await import(pathToFileURL(path.join(root, 'public/js/tokens.js')).href);

const T0 = TRAITS[0];
const TI = TRAITS.length > 1 ? 1 : 0;
const T1 = TRAITS[TI];
const DEG = Math.PI / 180;

function deepFreeze(obj) {
  if (obj && typeof obj === 'object' && !Object.isFrozen(obj)) {
    Object.freeze(obj);
    for (const v of Object.values(obj)) deepFreeze(v);
  }
  return obj;
}

function makeCtx() {
  const calls = [];
  const ctx = {
    canvas: { width: 800, height: 600 },
    calls,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textBaseline: '',
    textAlign: '',
    save: () => calls.push({ op: 'save' }),
    restore: () => calls.push({ op: 'restore' }),
    beginPath: () => calls.push({ op: 'beginPath' }),
    closePath: () => calls.push({ op: 'closePath' }),
    moveTo: (...a) => calls.push({ op: 'moveTo', a }),
    arcTo: (...a) => calls.push({ op: 'arcTo', a }),
    arc(...a) {
      calls.push({ op: 'arc', a, fillStyle: this.fillStyle, strokeStyle: this.strokeStyle, lineWidth: this.lineWidth });
    },
    fill() {
      calls.push({ op: 'fill', fillStyle: this.fillStyle });
    },
    stroke() {
      calls.push({ op: 'stroke', strokeStyle: this.strokeStyle, lineWidth: this.lineWidth });
    },
    setLineDash: d => calls.push({ op: 'setLineDash', d: [...d] }),
    fillText(text, x, y) {
      calls.push({ op: 'fillText', text, x, y, fillStyle: this.fillStyle, textAlign: this.textAlign });
    },
  };
  return ctx;
}

const count = (source, name) => [...source.matchAll(/(?:export\s+)?(?:const|function)\s+([A-Za-z_$][\w$]*)/g)].filter(m => m[1] === name).length;

test('partition: old state, draw and panel symbols land in their part exactly once', () => {
  const owners = {
    state: [
      'MAX_SPARK',
      'SEGMENT_SPARK',
      'SEGMENTS',
      'SEG_DEG',
      'GAP_DEG',
      'RING_OFFSET',
      'HALO_OFFSET',
      'KINDRED_RANGE',
      'KINDRED_CAP',
      'KINDRED_GAP',
      'DASH_ON',
      'DASH_OFF',
      'PANEL_ID',
      'SPECTATE_TEXT',
      'HUD_X',
      'HUD_W',
      'HUD_H',
      'HUD_BOTTOM',
      'HUD_RADIUS',
      'HUD_PAD',
      'BAR_OFFSET_X',
      'BAR_OFFSET_Y',
      'BAR_W',
      'BAR_H',
      'BAR_RADIUS',
      'DEG',
      'TAU',
      'START_DEG',
      'UI',
      'finite',
      'clampSpark',
      'validTraitId',
      'traitFromIndex',
      'activeTrait',
      'sparkFor',
      'masteredFor',
      'resetDerived',
      'readFragment',
      'onSnapshot',
    ],
    draw: ['roundRect', 'drawSparkRing', 'drawKindred', 'drawWorld', 'drawHud'],
    panel: ['ensurePanel', 'panelText', 'panel', 'keys'],
  };
  for (const [owner, names] of Object.entries(owners)) {
    for (const name of names) {
      assert.equal(count(src[owner], name), 1, `${name} defined once in ${owner}.js`);
      for (const other of ['state', 'draw', 'panel', 'parent']) if (other !== owner) assert.equal(count(src[other], name), 0, `${name} leaked to ${other}`);
    }
  }
  assert.equal(/\b(?:const|function)\b/.test(src.parent), false);
});

test('parts contract: imports, rebase, no parent imports, default surface only', () => {
  for (const [name, source] of Object.entries(parts)) {
    assert.doesNotMatch(source, /Trait-field|trait-field\.js['"]/, `${name} never imports parent`);
    assert.doesNotMatch(source, /from\s+['"]\.\.\/tokens\.js['"]/, `${name} rebases tokens`);
    assert.doesNotMatch(source, /from\s+['"][^'"]*features\/parts\//, `${name} imports no other parts`);
  }
  assert.match(src.state, /from\s+'\/shared\/personality\.js'/);
  assert.match(src.panel, /from\s+'\/shared\/personality\.js'/);
  assert.match(src.draw, /from\s+'\.\.\/\.\.\/\.\.\/tokens\.js'/);
  assert.match(src.panel, /from\s+'\.\.\/\.\.\/\.\.\/tokens\.js'/);
  assert.match(src.draw, /from\s+'\.\/state\.js'/);
  assert.match(src.panel, /from\s+'\.\/state\.js'/);
  assert.doesNotMatch(src.state, /from\s+'\.\//);
  assert.deepEqual(
    [...src.parent.matchAll(/from\s+'([^']+)'/g)].map(m => m[1]),
    ['./parts/trait-field/state.js', './parts/trait-field/draw.js', './parts/trait-field/panel.js'],
  );
  assert.equal(/\bexport\s+(?!default\b)/.test(src.parent), false, 'parent adds no named exports');
  assert.deepEqual(Object.keys(mod), ['default']);
  assert.deepEqual(Object.keys(mod.default), ['id', 'on', 'onSnapshot', 'drawWorld', 'drawHud', 'keys', 'panel']);
  assert.equal(mod.default.id, 'trait-field');
  assert.equal(mod.default.on, true);
  assert.equal(mod.default.onSnapshot, state.onSnapshot);
  assert.equal(mod.default.drawWorld, draw.drawWorld);
  assert.equal(mod.default.drawHud, draw.drawHud);
  assert.equal(mod.default.panel, panelMod.panel);
  assert.equal(mod.default.keys, panelMod.keys);
  assert.deepEqual(Object.keys(panelMod.keys), ['Semicolon']);
  assert.equal(typeof panelMod.keys.Semicolon, 'function');
});

test('readFragment and onSnapshot parity on fixture fragments and resets', () => {
  state.resetDerived(null, -Infinity);
  assert.deepEqual(state.readFragment({ id: 7, me: { tr: T0 } }, {}), { row: null, spark: 0, mastered: false, trait: T0 });
  const row = [7, 42, 1, TI];
  const fromStateF = state.readFragment({ id: 7, me: { tr: T0 }, f: { 'trait-field': { r: [row] } } });
  assert.equal(fromStateF.row, row);
  assert.equal(fromStateF.spark, 30);
  assert.equal(fromStateF.mastered, true);
  assert.equal(fromStateF.trait, T1);
  const other = [7, -3, false, 0];
  const explicit = state.readFragment({ id: 7, me: { tr: T0 }, f: { 'trait-field': { r: [row] } } }, { 'trait-field': { r: [other] } });
  assert.equal(explicit.row, other);
  assert.equal(explicit.spark, 0);
  assert.equal(explicit.mastered, false);
  assert.equal(explicit.trait, T0);
  assert.deepEqual(state.readFragment({ id: 8, me: { tr: T0 } }, { 'trait-field': { r: [[7, 10, true, 0]] } }), { row: null, spark: 0, mastered: false, trait: T0 });
  assert.deepEqual(state.readFragment({ id: 7, me: { tr: 'not-a-trait' } }, { 'trait-field': { r: 'nope' } }), { row: null, spark: 0, mastered: false, trait: null });
  const badIdx = state.readFragment({ id: 7, me: { tr: T0 } }, { 'trait-field': { r: [[7, 5, 1, 99]] } });
  assert.deepEqual([badIdx.row[0], badIdx.spark, badIdx.mastered, badIdx.trait], [7, 5, true, null]);
  assert.deepEqual(state.readFragment({ id: null, me: null }, { 'trait-field': { r: [[null, 10, false, 0]] } }), { row: null, spark: 0, mastered: false, trait: null });

  state.resetDerived(null, -Infinity);
  const rowA = [3, 22, true, TI];
  const snapA = deepFreeze({ id: 3, snap: { t: 50 }, me: { tr: T0 }, f: { 'trait-field': { r: [rowA] } } });
  state.onSnapshot(snapA);
  assert.deepEqual([state.UI.id, state.UI.t, state.UI.row], [3, 50, rowA]);
  assert.deepEqual([state.sparkFor(snapA), state.masteredFor(snapA), state.activeTrait(snapA)], [22, true, T1]);
  assert.deepEqual([state.sparkFor({ id: 4 }), state.masteredFor({ id: 4 })], [0, false]);
  const noT = deepFreeze({ id: 3, snap: {}, me: { tr: T0 }, f: { 'trait-field': { r: [[3, 12, 0, 0]] } } });
  state.onSnapshot(noT, noT.f);
  assert.deepEqual([state.UI.t, state.sparkFor(noT), state.masteredFor(noT), state.activeTrait(noT)], [50, 12, false, T0]);
  const stale = deepFreeze({ id: 3, snap: { t: 10 }, me: { tr: T1 }, f: {} });
  state.onSnapshot(stale);
  assert.deepEqual([state.UI.t, state.UI.row, state.sparkFor(stale), state.masteredFor(stale), state.activeTrait(stale)], [10, null, 0, false, T1]);
  const switched = deepFreeze({ id: 9, snap: {}, me: null, f: {} });
  state.onSnapshot(switched);
  assert.deepEqual([state.UI.id, state.UI.t, state.activeTrait(switched)], [9, 0, null]);
  state.onSnapshot(undefined);
  assert.equal(state.UI.id, null);
});

test('panelText lines and Semicolon key send shape with false guards', () => {
  state.resetDerived(null, -Infinity);
  assert.equal(panelMod.panelText({ me: null }), state.SPECTATE_TEXT);
  assert.equal(panelMod.panelText({}), state.SPECTATE_TEXT);
  assert.equal(panelMod.panelText(undefined), state.SPECTATE_TEXT);
  const i0 = traitInfo(T0);
  const i1 = traitInfo(T1);
  const st = deepFreeze({ id: 2, me: { tr: T0, party: [{ tr: T1, bd: 4.9 }, { tr: T0, bd: -2 }, null, 'x'] } });
  assert.equal(panelMod.panelText(st), `Trait: ${i0.n} — ${i0.d}\nSpark 0/30\n${i1.n} · bond 4\n${i0.n} · bond 0`);
  assert.equal(panelMod.panelText({ me: { tr: 'nope' } }), 'Trait: none\nSpark 0/30');
  const masteredState = deepFreeze({ id: 4, snap: { t: 1 }, me: { tr: T0, party: [] }, f: { 'trait-field': { r: [[4, 30, true, TI]] } } });
  state.onSnapshot(masteredState);
  assert.equal(panelMod.panelText(masteredState), `Trait: ${i1.n} — ${i1.d}\nSpark 30/30 (Mastered)`);

  const sent = [];
  const ev = Object.freeze({ code: 'Semicolon' });
  assert.equal(panelMod.keys.Semicolon(deepFreeze({ me: { id: 1 }, send: msg => sent.push(msg) }), ev), true);
  assert.deepEqual(sent, [{ f: 'trait-field', op: 'inspect' }]);
  assert.equal(panelMod.keys.Semicolon(deepFreeze({ me: { id: 1 } }), ev), false);
  let called = false;
  assert.equal(
    panelMod.keys.Semicolon(
      deepFreeze({
        send: () => {
          called = true;
        },
      }),
      ev,
    ),
    false,
  );
  assert.equal(called, false);
  assert.equal(panelMod.keys.Semicolon(deepFreeze({ me: { id: 1 }, send: null }), ev), false);
  assert.equal(panelMod.keys.Semicolon(null), false);
  assert.equal(panelMod.keys.Semicolon(undefined, ev), false);
  assert.deepEqual(sent, [{ f: 'trait-field', op: 'inspect' }]);
});

test('panel creates #feat-trait-field once under #hud and memoizes text', () => {
  state.resetDerived(null, -Infinity);
  state.UI.el = null;
  assert.doesNotThrow(() => panelMod.panel({ me: { tr: T0 } }));
  const byId = new Map();
  const created = [];
  const hud = {
    id: 'hud',
    children: [],
    appendChild(el) {
      el.parentNode = this;
      this.children.push(el);
      if (el.id) byId.set(el.id, el);
      return el;
    },
  };
  byId.set('hud', hud);
  globalThis.document = {
    body: { appendChild: el => el },
    getElementById: id => byId.get(id) || null,
    createElement: tag => {
      const el = {
        tagName: tag.toUpperCase(),
        id: '',
        style: {},
        attrs: {},
        parentNode: null,
        textContent: '',
        setAttribute(k, v) {
          this.attrs[k] = v;
        },
      };
      created.push(el);
      return el;
    },
  };
  try {
    const st = deepFreeze({ id: 5, snap: { t: 1 }, me: { tr: T0, party: [] }, f: { 'trait-field': { r: [[5, 10, false, 0]] } } });
    state.onSnapshot(st);
    panelMod.panel(st);
    assert.equal(created.length, 1);
    assert.equal(hud.children.length, 1);
    const el = hud.children[0];
    assert.deepEqual([el.id, el.parentNode, el.attrs['aria-live']], ['feat-trait-field', hud, 'polite']);
    assert.deepEqual([el.style.color, el.style.background, el.style.border, el.style.pointerEvents], [COLORS.ink, COLORS.paper, `2px solid ${COLORS.trim}`, 'none']);
    assert.equal(el.textContent, panelMod.panelText(st));
    const initialText = el.textContent;
    let writes = 0;
    Object.defineProperty(el, 'textContent', {
      configurable: true,
      get: () => ('_text' in el ? el._text : initialText),
      set: v => {
        writes++;
        el._text = v;
      },
    });
    panelMod.panel(st);
    assert.deepEqual([writes, created.length, hud.children.length], [0, 1, 1]);
    const st2 = deepFreeze({ id: 5, snap: { t: 2 }, me: { tr: T0, party: [] }, f: { 'trait-field': { r: [[5, 20, false, 0]] } } });
    state.onSnapshot(st2);
    panelMod.panel(st2);
    assert.deepEqual([writes, el._text, created.length, hud.children.length], [1, panelMod.panelText(st2), 1, 1]);
  } finally {
    delete globalThis.document;
    state.UI.el = null;
    state.resetDerived(null, -Infinity);
  }
});

test('drawWorld and drawHud guards and recording context parity', () => {
  state.resetDerived(null, -Infinity);
  assert.doesNotThrow(() => draw.drawWorld(null, {}, {}));
  assert.doesNotThrow(() => draw.drawHud(null, {}));
  assert.doesNotThrow(() => draw.drawWorld(makeCtx(), {}, {}));
  assert.doesNotThrow(() => draw.drawWorld(makeCtx(), {}, { id: 1, snap: {} }));
  const noSave = makeCtx();
  draw.drawWorld(noSave, {}, { id: 1, snap: { p: [{ id: 2, x: 0, y: 0 }] } });
  draw.drawWorld(noSave, {}, { id: 1, snap: { p: [{ id: 1, x: 0, y: 0, d: 1 }] } });
  assert.equal(
    noSave.calls.some(c => c.op === 'save'),
    false,
  );
  assert.doesNotThrow(() => draw.drawHud(makeCtx(), { id: null, me: null }));
  const tiny = makeCtx();
  tiny.canvas = { width: 0, height: 0 };
  draw.drawHud(tiny, { id: 1, me: {}, W: 0, H: 0 });
  assert.equal(tiny.calls.length, 0);

  const meRow = { id: 5, x: 100, y: 80, r: 10, d: 0 };
  const st = deepFreeze({
    id: 5,
    snap: {
      t: 3,
      p: [
        meRow,
        { id: 9, x: 150, y: 80, r: 8, w: 1, tr: T1, b: 0, d: 0 },
        { id: 10, x: 500, y: 80, r: 8, w: 1, tr: T1, b: 0, d: 0 },
        { id: 12, x: 105, y: 80, r: 8, w: 1, tr: T1, d: 1 },
        { id: 13, x: 105, y: 80, r: 8, w: 1, tr: T1, b: 1 },
      ],
    },
    me: { tr: T0, party: [] },
    f: { 'trait-field': { r: [[5, 25, true, TI]] } },
  });
  state.onSnapshot(st);
  const ctx = makeCtx();
  draw.drawWorld(ctx, {}, st);
  assert.equal(ctx.calls[0].op, 'save');
  assert.equal(ctx.calls[ctx.calls.length - 1].op, 'restore');
  const ringArcs = ctx.calls.filter(c => c.op === 'arc' && Math.abs(c.a[2] - 24) < 1e-9);
  assert.equal(ringArcs.length, 3);
  const starts = [(-90 + 10) * DEG, (-90 + 120 + 10) * DEG, (-90 + 240 + 10) * DEG];
  ringArcs.forEach((c, i) => {
    assert.ok(Math.abs(c.a[0] - 100) < 1e-9 && Math.abs(c.a[1] - 80) < 1e-9);
    assert.ok(Math.abs(c.a[3] - starts[i]) < 1e-9 && Math.abs(c.a[4] - (starts[i] + 100 * DEG)) < 1e-9);
  });
  assert.equal(ctx.calls.filter(c => c.op === 'fill' && c.fillStyle === COLORS.gold).length, 2);
  assert.equal(ctx.calls.filter(c => c.op === 'stroke' && c.strokeStyle === COLORS.muted && c.lineWidth === 3).length, 1);
  assert.ok(ctx.calls.some(c => c.op === 'arc' && Math.abs(c.a[2] - 30) < 1e-9));
  assert.equal(ctx.calls.filter(c => c.op === 'arc' && Math.abs(c.a[2] - 18) < 1e-9).length, 1);
  assert.ok(ctx.calls.some(c => c.op === 'setLineDash' && c.d.length === 2 && c.d[0] === 6 && c.d[1] === 6));
  assert.ok(ctx.calls.some(c => c.op === 'setLineDash' && c.d.length === 0));

  state.resetDerived(null, -Infinity);
  const info = traitInfo(T1);
  const hudState = deepFreeze({ id: 5, snap: { t: 4 }, me: { tr: T0, party: [] }, f: { 'trait-field': { r: [[5, 20, true, TI]] } }, W: 800, H: 600 });
  state.onSnapshot(hudState);
  const hctx = makeCtx();
  draw.drawHud(hctx, hudState);
  const texts = hctx.calls.filter(c => c.op === 'fillText');
  assert.equal(texts.length, 2);
  assert.deepEqual([texts[0].text, texts[0].x, texts[0].y], [`TRAIT ${info.n} 20/30`, 12 + 8, 600 - 72 + 22 / 2]);
  assert.deepEqual([texts[1].text, texts[1].x, texts[1].y], ['★', 12 + 220 - 8, 600 - 72 + 22 / 2]);
  assert.equal(hctx.calls.filter(c => c.op === 'fill' && c.fillStyle === COLORS.gold).length, 1);
  const fillW = 208 * (20 / 30);
  assert.equal(hctx.calls.filter(c => c.op === 'arcTo' && Math.abs(c.a[0] - (18 + fillW)) < 1e-9).length, 2);
});
