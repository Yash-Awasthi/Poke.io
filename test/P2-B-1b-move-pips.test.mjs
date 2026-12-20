import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import mod, { onSnapshot, drawHud, panel } from '../public/js/features/move-pips.js';

const SRC = readFileSync(new URL('../public/js/features/move-pips.js', import.meta.url), 'utf8');

function makeFrag(over = {}) {
  return {
    'move-profiles': { p: { 7: [0, 'Tackle', 0, 45, 0.5, 20, 40, 60] } },
    'recast-chain': { p: { 7: ['Tackle', 2, 1.05] } },
    'move-tempo': { p: { 7: [3, 'token', 4] } },
    'boss-segments': { b: { 7: [4, 0.75, 1] } },
    ...over,
  };
}

function makeState(over = {}) {
  return { id: 7, me: 7, W: 800, H: 600, now: 1000, snap: {}, ...over };
}

function mockCtx(over = {}) {
  const calls = { fillRect: [], strokeRect: [], fillText: [] };
  return {
    canvas: { width: 800, height: 600 },
    calls,
    save() {},
    restore() {},
    fillRect(...a) {
      calls.fillRect.push(a);
    },
    strokeRect(...a) {
      calls.strokeRect.push(a);
    },
    fillText(...a) {
      calls.fillText.push(a);
    },
    ...over,
  };
}

function makeDocument() {
  const hud = {
    children: [],
    appendChild(el) {
      el.parentNode = hud;
      hud.children.push(el);
    },
  };
  const doc = {
    getElementById(id) {
      return id === 'hud' ? hud : null;
    },
    createElement(tag) {
      const el = {
        tagName: String(tag).toUpperCase(),
        attrs: {},
        style: {},
        textContent: '',
        parentNode: null,
        setAttribute(k, v) {
          el.attrs[k] = v;
        },
        appendChild(c) {
          c.parentNode = el;
        },
        remove() {
          if (!el.parentNode) return;
          const list = el.parentNode.children;
          if (Array.isArray(list)) {
            const i = list.indexOf(el);
            if (i >= 0) list.splice(i, 1);
          }
          el.parentNode = null;
        },
      };
      return el;
    },
  };
  return { doc, hud };
}

test('default export exposes id and hooks without keys', () => {
  assert.equal(mod.id, 'move-pips');
  assert.equal(mod.on, true);
  assert.equal(typeof mod.onSnapshot, 'function');
  assert.equal(typeof mod.drawHud, 'function');
  assert.equal(typeof mod.panel, 'function');
  assert.equal(typeof onSnapshot, 'function');
  assert.equal(typeof drawHud, 'function');
  assert.equal(typeof panel, 'function');
  assert.equal(Object.prototype.hasOwnProperty.call(mod, 'keys'), false);
  assert.equal('keys' in mod, false);
});

test('source imports only tokens and avoids forbidden APIs', () => {
  const imports = [...SRC.matchAll(/from\s+["']([^"']+)["']/g)].map(m => m[1]);
  assert.deepEqual(imports, ['../tokens.js']);
  assert.equal(/\bMath\.random\b/.test(SRC), false);
  assert.equal(/\bDate\b/.test(SRC), false);
  assert.equal(/\.send\s*\(/.test(SRC), false);
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(SRC), false);
});

test('null, missing and malformed state/fragments never throw and draw nothing', () => {
  const ctx = mockCtx();
  assert.doesNotThrow(() => onSnapshot(undefined, undefined));
  assert.doesNotThrow(() => onSnapshot(null, null));
  assert.doesNotThrow(() => onSnapshot({}, 'bad'));
  assert.doesNotThrow(() => onSnapshot({ id: 7 }, []));
  assert.doesNotThrow(() => onSnapshot({ id: 7 }, { 'move-profiles': null }));
  assert.doesNotThrow(() => onSnapshot({ id: 7 }, { 'move-profiles': { p: null } }));
  assert.doesNotThrow(() => onSnapshot({ id: 7 }, { 'move-profiles': { p: { 7: 'nope' } } }));
  assert.doesNotThrow(() => onSnapshot({ id: 7 }, { 'move-profiles': { p: { 7: [0, 'x', NaN, 1, 1, 1, 1, 1] } } }));
  assert.doesNotThrow(() => onSnapshot({ id: 7 }, makeFrag({ 'move-profiles': { p: { 7: [0, 'x', 0, Infinity, 0.5, 1, 1, 1] } } })));
  assert.doesNotThrow(() => drawHud(ctx, makeState()));
  assert.equal(ctx.calls.fillRect.length, 0);
  assert.equal(ctx.calls.fillText.length, 0);
});

test('drawHud guards missing ctx/state/me/id/row/size', () => {
  onSnapshot(makeState(), makeFrag());
  const cases = [
    [null, makeState()],
    [mockCtx(), null],
    [mockCtx(), makeState({ id: null })],
    [mockCtx(), makeState({ me: null })],
    [mockCtx(), makeState({ me: 0 })],
    [mockCtx(), makeState({ id: 99 })],
    [mockCtx(), makeState({ W: 0, H: 0, snap: null })],
  ];
  for (const [ctx, state] of cases) {
    assert.doesNotThrow(() => drawHud(ctx, state));
    if (ctx) {
      assert.equal(ctx.calls.fillRect.length, 0);
      assert.equal(ctx.calls.fillText.length, 0);
    }
  }
  const zero = mockCtx({ canvas: { width: 0, height: 0 } });
  drawHud(zero, makeState({ W: undefined, H: undefined }));
  assert.equal(zero.calls.fillRect.length, 0);
});

test('valid snapshot draws wind/act/rec strip, chain and heat/boss pips', () => {
  const ctx = mockCtx();
  onSnapshot(makeState(), makeFrag());
  drawHud(ctx, makeState());
  assert.ok(ctx.calls.fillRect.length >= 6, 'expected background, segments and pips');
  assert.equal(ctx.calls.strokeRect.length, 1);
  const texts = ctx.calls.fillText.map(a => a[0]);
  assert.ok(texts.some(t => t.includes('Tackle') && t.includes('4.5s')));
  assert.ok(texts.some(t => t.includes('x2')));
  const pips = ctx.calls.fillRect.filter(a => a[2] === 5 && a[3] === 5);
  assert.ok(pips.length <= 6);
  assert.ok(pips.length >= 2);
});

test('text is truncated to 16 characters', () => {
  const ctx = mockCtx();
  const long = 'A'.repeat(40);
  onSnapshot(
    makeState(),
    makeFrag({
      'move-profiles': { p: { 7: [0, long, 1, 5, 0.25, 1, 1, 1] } },
      'recast-chain': { p: { 7: [long, 3, 1.5] } },
    }),
  );
  drawHud(ctx, makeState());
  assert.ok(ctx.calls.fillText.length >= 1);
  for (const [txt] of ctx.calls.fillText) {
    assert.ok(typeof txt === 'string');
    assert.ok(txt.length <= 16, `text too long: ${txt}`);
  }
  assert.ok(ctx.calls.fillText[0][0].includes('AAAAAAAAAAAAAAAA'));
});

test('caps heat pips at 4 and total pips at 6', () => {
  const ctx = mockCtx();
  onSnapshot(
    makeState(),
    makeFrag({
      'move-tempo': { p: { 7: [99, 't', 1] } },
      'boss-segments': { b: { 7: [6, 1, 2] } },
    }),
  );
  drawHud(ctx, makeState());
  const pips = ctx.calls.fillRect.filter(a => a[2] === 5 && a[3] === 5);
  assert.equal(pips.length, 6);
});

test('malformed optional fragments are ignored', () => {
  const ctx = mockCtx();
  onSnapshot(
    makeState(),
    makeFrag({
      'recast-chain': { p: { 7: ['x'] } },
      'move-tempo': { p: { 7: [NaN, 't', 0] } },
      'boss-segments': { b: { 7: [1, 'no', 0] } },
    }),
  );
  assert.doesNotThrow(() => drawHud(ctx, makeState()));
  assert.ok(ctx.calls.fillRect.length >= 4);
  const texts = ctx.calls.fillText.map(a => a[0]);
  assert.ok(texts.every(t => !t.includes('x2')));
});

test('onSnapshot clears cache when row or fragment is missing', () => {
  const ctx = mockCtx();
  onSnapshot(makeState(), makeFrag());
  drawHud(ctx, makeState());
  assert.ok(ctx.calls.fillRect.length > 0);
  onSnapshot(makeState(), {});
  const ctx2 = mockCtx();
  drawHud(ctx2, makeState());
  assert.equal(ctx2.calls.fillRect.length, 0);
  onSnapshot(makeState(), makeFrag());
  onSnapshot(makeState(), { 'move-profiles': { p: { 7: ['bad'] } } });
  const ctx3 = mockCtx();
  drawHud(ctx3, makeState());
  assert.equal(ctx3.calls.fillRect.length, 0);
});

test('drawing failures are swallowed', () => {
  onSnapshot(makeState(), makeFrag());
  const ctx = mockCtx({
    fillRect() {
      throw new Error('boom');
    },
  });
  assert.doesNotThrow(() => drawHud(ctx, makeState()));
  const ctx2 = mockCtx({ save: undefined, restore: undefined });
  assert.doesNotThrow(() => drawHud(ctx2, makeState()));
});

test('state.send is never called', () => {
  let sent = 0;
  const state = makeState({
    send() {
      sent++;
    },
  });
  onSnapshot(state, makeFrag());
  const ctx = mockCtx();
  drawHud(ctx, state);
  try {
    panel(state);
  } catch {
    /* panel may lack DOM */
  }
  assert.equal(sent, 0);
});

test('panel returns null without DOM or active row', () => {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const prev = globalThis.document;
  try {
    delete globalThis.document;
    onSnapshot(makeState(), makeFrag());
    assert.equal(panel(makeState()), null);
    assert.equal(panel(null), null);
    assert.equal(panel({ id: null }), null);
  } finally {
    if (had) globalThis.document = prev;
    else delete globalThis.document;
  }
});

test('panel builds direct #hud feat-move-pips root with overlay attribute', () => {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const prev = globalThis.document;
  const { doc, hud } = makeDocument();
  try {
    globalThis.document = doc;
    onSnapshot(makeState(), {});
    assert.equal(panel(makeState()), null);
    assert.equal(hud.children.length, 0);

    onSnapshot(makeState(), makeFrag());
    const el = panel(makeState());
    assert.ok(el);
    assert.equal(el.id, 'feat-move-pips');
    assert.equal(el.attrs['data-feat-overlay'], '1');
    assert.equal(el.parentNode, hud);
    assert.equal(hud.children.length, 1);
    assert.equal(hud.children[0], el);
    assert.ok(typeof el.textContent === 'string' && el.textContent.length > 0);
    assert.equal(panel(makeState()), el);
    assert.equal(hud.children.length, 1);

    assert.equal(panel(makeState({ id: 99 })), null);
    assert.equal(hud.children.length, 0);
    assert.equal(panel(null), null);
  } finally {
    onSnapshot({ id: null }, null);
    if (had) globalThis.document = prev;
    else delete globalThis.document;
  }
});

test('no snapshot row in panel mode when fragments absent', () => {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const prev = globalThis.document;
  const { doc } = makeDocument();
  try {
    globalThis.document = doc;
    onSnapshot(makeState(), {});
    assert.equal(panel(makeState()), null);
    onSnapshot(makeState(), makeFrag({ 'move-profiles': null }));
    assert.equal(panel(makeState()), null);
  } finally {
    onSnapshot({ id: null }, null);
    if (had) globalThis.document = prev;
    else delete globalThis.document;
  }
});
