import test from 'node:test';
import assert from 'node:assert/strict';
import mod, { onSnapshot, drawHud, panel } from '../public/js/features/recast-chain.js';
import { COLORS } from '../public/js/tokens.js';

function recCtx() {
  const calls = [];
  let fillStyle = '';
  const ctx = {
    calls,
    font: '',
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(v) {
      fillStyle = v;
      calls.push({ op: 'style', v });
    },
    save() {
      calls.push({ op: 'save' });
    },
    restore() {
      calls.push({ op: 'restore' });
    },
    fillRect(x, y, w, h) {
      calls.push({ op: 'rect', style: fillStyle, x, y, w, h });
    },
    fillText(t, x, y) {
      calls.push({ op: 'text', style: fillStyle, t, x, y });
    },
  };
  return ctx;
}

function rects(ctx, style) {
  return ctx.calls.filter(c => c.op === 'rect' && c.style === style);
}

function texts(ctx) {
  return ctx.calls.filter(c => c.op === 'text');
}

function mkState(over = {}) {
  return {
    id: 7,
    me: { id: 7 },
    W: 800,
    H: 600,
    snap: { t: 10, p: { 7: { i: 7, mv: 'Ember' } } },
    ...over,
  };
}

function mkF(row, id = 7) {
  return { 'recast-chain': { p: { [String(id)]: row } } };
}

test('module shape has no keys hook', () => {
  assert.equal(mod.id, 'recast-chain');
  assert.equal(mod.on, true);
  assert.equal('keys' in mod, false);
  assert.equal(typeof mod.keys, 'undefined');
  assert.equal(typeof mod.onSnapshot, 'function');
  assert.equal(typeof mod.drawHud, 'function');
  assert.equal(typeof mod.panel, 'function');
});

test('valid row draws pips and multiplier, caps pips at 8', () => {
  const st = mkState();
  onSnapshot(st, mkF(['Ember', 3, 124]));
  const ctx = recCtx();
  drawHud(ctx, st);
  assert.equal(rects(ctx, COLORS.info).length, 3);
  assert.equal(texts(ctx).length, 1);
  assert.equal(texts(ctx)[0].t, 'x1.24');
  assert.equal(rects(ctx, COLORS.red).length, 0);

  onSnapshot(st, mkF(['Ember', 20, 150]));
  const ctx2 = recCtx();
  drawHud(ctx2, st);
  assert.equal(rects(ctx2, COLORS.red).length, 8);
  assert.equal(texts(ctx2)[0].t, 'x1.50');
});

test('decimal mult normalizes once and low multiplier uses warning token', () => {
  const st = mkState();
  onSnapshot(st, mkF(['Ember', 2, 1.36]));
  const ctx = recCtx();
  drawHud(ctx, st);
  assert.equal(texts(ctx)[0].t, 'x1.36');
  assert.equal(rects(ctx, COLORS.info).length, 2);
  assert.equal(rects(ctx, COLORS.red).length, 0);

  onSnapshot(st, mkF(['Ember', 2, 0.86]));
  const ctx2 = recCtx();
  drawHud(ctx2, st);
  assert.equal(texts(ctx2)[0].t, 'x0.86');
  assert.equal(rects(ctx2, COLORS.red).length, 2);
});

test('missing or malformed row clears cached chain and draws nothing', () => {
  const st = mkState();
  const bad = [{}, mkF([]), mkF(['Ember']), mkF(['Ember', NaN, 120]), mkF(['Ember', 2, Infinity]), mkF([null, 2, 120]), mkF(['Ember', 2, 120], 99)];
  for (const f of bad) {
    onSnapshot(st, mkF(['Ember', 2, 120]));
    onSnapshot(st, f);
    const ctx = recCtx();
    drawHud(ctx, st);
    assert.equal(ctx.calls.length, 0);
  }
  onSnapshot({ ...st, id: null }, mkF(['Ember', 2, 120]));
  const ctx = recCtx();
  drawHud(ctx, st);
  assert.equal(ctx.calls.length, 0);
});

test('HUD does not draw in replay, menu, attract or null cases', () => {
  const st = mkState();
  onSnapshot(st, mkF(['Ember', 2, 120]));
  const cases = [
    [null, st],
    [recCtx(), null],
    [recCtx(), mkState({ replay: true })],
    [recCtx(), mkState({ menu: true })],
    [recCtx(), mkState({ me: null })],
    [recCtx(), mkState({ id: null })],
  ];
  for (const [ctx, s] of cases) {
    drawHud(ctx, s);
    assert.equal(ctx ? ctx.calls.length : 0, 0);
  }
});

function mkDom() {
  const byId = {};
  function mk(tag) {
    const el = {
      tagName: tag.toUpperCase(),
      id: '',
      hidden: false,
      parentNode: null,
      style: {},
      children: [],
      attrs: {},
      _html: '',
      htmlSets: 0,
      appendChild(child) {
        child.parentNode = this;
        this.children.push(child);
        if (child.id) byId[child.id] = child;
        return child;
      },
      setAttribute(k, v) {
        this.attrs[k] = String(v);
      },
    };
    Object.defineProperty(el, 'innerHTML', {
      get() {
        return el._html;
      },
      set(v) {
        el._html = String(v);
        el.htmlSets++;
      },
    });
    return el;
  }
  const hud = mk('div');
  hud.id = 'hud';
  byId.hud = hud;
  const doc = {
    getElementById(id) {
      return byId[id] || null;
    },
    createElement(tag) {
      return mk(tag);
    },
  };
  return { doc, hud, byId };
}

function withDom(doc, fn) {
  const prev = globalThis.document;
  if (doc === undefined) delete globalThis.document;
  else globalThis.document = doc;
  try {
    return fn();
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
}

test('panel creates direct #hud root, rows, overuse note and memoizes', () => {
  const dom = mkDom();
  const st = mkState();
  withDom(dom.doc, () => {
    onSnapshot(st, mkF(['Ember', 3, 124]));
    const root = panel(st);
    assert.equal(root.id, 'feat-recast-chain');
    assert.equal(root.parentNode, dom.hud);
    assert.equal(root.hidden, false);
    assert.ok(dom.hud.children.includes(root));
    assert.match(root.innerHTML, /Ember/);
    assert.match(root.innerHTML, /Stacks 3/);
    assert.match(root.innerHTML, /Multiplier x1\.24/);
    assert.doesNotMatch(root.innerHTML, /Overused/);
    const sets = root.htmlSets;
    panel(st);
    assert.equal(root.htmlSets, sets);
    assert.equal(dom.hud.children.length, 1);

    onSnapshot(st, mkF(['Ember', 9, 86]));
    panel(st);
    assert.equal(root.htmlSets, sets + 1);
    assert.match(root.innerHTML, /Stacks 9/);
    assert.match(root.innerHTML, /Multiplier x0\.86/);
    assert.match(root.innerHTML, /Overused/);
  });
});

test('panel fallback name and hide when row clears', () => {
  const dom = mkDom();
  const st = mkState({ snap: { t: 10, p: {} } });
  withDom(dom.doc, () => {
    onSnapshot(st, mkF(['tackle', 2, 120]));
    const root = panel(st);
    assert.match(root.innerHTML, />tackle</);
    onSnapshot(st, mkF(['', 2, 120]));
    panel(st);
    assert.match(root.innerHTML, />7</);
    onSnapshot(st, {});
    const sets = root.htmlSets;
    const same = panel(st);
    assert.equal(same, root);
    assert.equal(root.hidden, true);
    assert.equal(root.htmlSets, sets + 1);
    panel(st);
    assert.equal(root.htmlSets, sets + 1);
  });
});

test('panel tolerates missing document, missing state and missing #hud', () => {
  const st = mkState();
  withDom(undefined, () => assert.equal(panel(st), null));
  withDom(null, () => assert.equal(panel(st), null));
  const dom = mkDom();
  withDom(dom.doc, () => assert.equal(panel(null), null));
  withDom({ getElementById: () => null, createElement: () => ({}) }, () => assert.equal(panel(st), null));
  withDom(
    {
      getElementById() {
        throw new Error('boom');
      },
    },
    () => assert.equal(panel(st), null),
  );
  assert.doesNotThrow(() => panel(st));
});

test('state and fragment are not mutated', () => {
  const f = mkF(['Ember', 4, 136]);
  const st = mkState({ snap: { t: 10, p: { 7: { i: 7, mv: 'Ember' } }, f } });
  const beforeState = JSON.stringify(st);
  const beforeF = JSON.stringify(f);
  const dom = mkDom();
  withDom(dom.doc, () => {
    onSnapshot(st, f);
    const ctx = recCtx();
    drawHud(ctx, st);
    panel(st);
  });
  assert.equal(JSON.stringify(st), beforeState);
  assert.equal(JSON.stringify(f), beforeF);
});

test('merged shared x10 integer seam normalizes to x1.10 / x0.90 and overuse warning', () => {
  const st = mkState();
  onSnapshot(st, mkF(['Ember', 2, 11]));
  const ctx = recCtx();
  drawHud(ctx, st);
  assert.equal(texts(ctx)[0].t, 'x1.10');
  assert.equal(rects(ctx, COLORS.red).length, 0);
  onSnapshot(st, mkF(['Ember', 5, 9]));
  const ctx2 = recCtx();
  drawHud(ctx2, st);
  assert.equal(texts(ctx2)[0].t, 'x0.90');
  assert.equal(rects(ctx2, COLORS.red).length, 5);
});
