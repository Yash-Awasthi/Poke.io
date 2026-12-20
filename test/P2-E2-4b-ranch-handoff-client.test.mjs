import test from 'node:test';
import assert from 'node:assert/strict';
import ranch, { onSnapshot as ranchSnap, drawHud as ranchHud, panel as ranchPanel } from '../public/js/features/ranch-handoff.js';
import evo, { onSnapshot as evoSnap, drawHud as evoHud, panel as evoPanel } from '../public/js/features/evo-defer.js';
import pass, { onSnapshot as passSnap, panel as passPanel } from '../public/js/features/partner-passport.js';
import { COLORS } from '../public/js/tokens.js';

function mkEl(tag, doc) {
  const el = {
    tagName: String(tag).toUpperCase(),
    ownerDocument: doc,
    id: '',
    textContent: '',
    style: {},
    parentNode: null,
    children: [],
    hidden: false,
    disabled: false,
    type: '',
    attrs: {},
    listeners: {},
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
    getAttribute(k) {
      return this.attrs[k];
    },
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    removeChild(child) {
      const i = this.children.indexOf(child);
      if (i >= 0) this.children.splice(i, 1);
      child.parentNode = null;
      return child;
    },
    addEventListener(type, fn) {
      (this.listeners[type] ||= []).push(fn);
    },
    click() {
      if (this.disabled) return;
      for (const fn of this.listeners.click || []) fn({ target: this });
    },
  };
  return el;
}

function withDom(fn) {
  const doc = {
    byId: {},
    createElement(tag) {
      return mkEl(tag, doc);
    },
    getElementById(id) {
      if (this.byId[id]) return this.byId[id];
      const walk = el => {
        for (const c of el.children || []) {
          if (c.id === id) return c;
          const hit = walk(c);
          if (hit) return hit;
        }
        return null;
      };
      return this.byId.hud ? walk(this.byId.hud) : null;
    },
  };
  const hud = mkEl('div', doc);
  hud.id = 'hud';
  doc.byId.hud = hud;
  const oldDoc = globalThis.document;
  const oldNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  globalThis.document = doc;
  try {
    return fn(doc, hud);
  } finally {
    if (oldDoc === undefined) delete globalThis.document;
    else globalThis.document = oldDoc;
    if (oldNav) Object.defineProperty(globalThis, 'navigator', oldNav);
  }
}

function mkState(extra = {}) {
  return {
    id: 7,
    me: {
      id: 7,
      name: 'Ash',
      party: [
        { sp: 'pikachu', lvl: 8 },
        { sp: 'pidgey', lvl: 4 },
      ],
    },
    snap: { t: 10, p: [] },
    W: 480,
    H: 270,
    inGame: true,
    sent: [],
    send(msg) {
      this.sent.push(msg);
    },
    ...extra,
  };
}

function recCtx() {
  const calls = [];
  const ctx = {
    canvas: { width: 480, height: 270 },
    save() {},
    restore() {},
    fillRect(x, y, w, h) {
      calls.push({ op: 'rect', x, y, w, h, fill: ctx.fillStyle });
    },
    fillText(t, x, y) {
      calls.push({ op: 'text', t, x, y, fill: ctx.fillStyle, font: ctx.font });
    },
  };
  return { ctx, calls };
}

function texts(root) {
  return root.children.filter(c => c.tagName === 'DIV').map(c => c.textContent);
}
function buttons(root) {
  return root.children.filter(c => c.tagName === 'BUTTON');
}

test('module shapes expose no keys and expected ids', () => {
  for (const [m, id] of [
    [ranch, 'ranch-handoff'],
    [evo, 'evo-defer'],
    [pass, 'partner-passport'],
  ]) {
    assert.equal(m.id, id);
    assert.equal(m.on, true);
    assert.equal('keys' in m, false);
    assert.equal(typeof m.onSnapshot, 'function');
    assert.equal(typeof m.panel, 'function');
  }
  assert.equal(typeof pass.drawHud, 'undefined');
});

test('ranch parses merged b rows, caps 4 own rows, draws HUD with safe margins', () => {
  const st = mkState();
  const b = [
    [7, 'pidgey', 4, 2],
    [9, 'rattata', 3, 0],
    [7, 'oddish', 5, 1],
    [7, 'mankey', 6, 0],
    [7, 'spearow', 2, 7],
    [7, 'ekans', 9, 0],
  ];
  ranchSnap(st, { 'ranch-handoff': { b } });
  const rec = recCtx();
  ranchHud(rec.ctx, st);
  const text = rec.calls.find(c => c.op === 'text');
  assert.equal(text.t, 'Ranch: 4 away - pidgey L4');
  assert.equal(text.fill, COLORS.gold);
  const rect = rec.calls.find(c => c.op === 'rect');
  assert.ok(rect.y > 100 && rect.x >= 8);
  assert.ok(rect.y + rect.h <= st.H - 8 + 1);
});

test('ranch ignores malformed rows and no-draws in attract/menu/replay/null', () => {
  const st = mkState();
  ranchSnap(st, { 'ranch-handoff': { b: [['bad'], [7, 'pidgey', NaN, 0], null] } });
  assert.equal(recCtx().calls.length, 0);
  ranchSnap(st, { 'ranch-handoff': { b: [[7, 'pidgey', 4, 0]] } });
  for (const bad of [null, { ...st, me: null }, { ...st, menu: true }, { ...st, replay: true }, { ...st, id: null }]) {
    const rec = recCtx();
    ranchHud(rec.ctx, bad);
    assert.equal(rec.calls.length, 0);
  }
  ranchHud({}, st);
});

test('ranch panel builds direct #hud child, memoizes, and sends deposit/take payloads', () => {
  withDom((doc, hud) => {
    const st = mkState();
    ranchSnap(st, { 'ranch-handoff': { b: [[7, 'pidgey', 4, 2]] } });
    const root = ranchPanel(st);
    assert.equal(root.id, 'feat-ranch-handoff');
    assert.equal(root.parentNode, hud);
    assert.equal(root.getAttribute('data-feat-overlay'), undefined);
    assert.equal(ranchPanel(st), root);
    assert.equal(hud.children.length, 1);
    assert.match(texts(root).join('|'), /Partner pidgey L4 - queue 2/);
    const btns = buttons(root);
    const take = btns.find(b => b.textContent.startsWith('Take'));
    const dep = btns.find(b => b.textContent.startsWith('Deposit'));
    take.click();
    dep.click();
    assert.deepEqual(st.sent, [
      { f: 'ranch-handoff', op: 'take', idx: 0 },
      { f: 'ranch-handoff', op: 'deposit', idx: 1 },
    ]);
  });
});

test('ranch buttons disabled outside game and panel clears without rows', () => {
  withDom(() => {
    const st = mkState({ inGame: false });
    ranchSnap(st, { 'ranch-handoff': { b: [[7, 'pidgey', 4, 0]] } });
    const root = ranchPanel(st);
    assert.ok(buttons(root).every(b => b.disabled));
    const st2 = mkState();
    ranchSnap(st2, { 'ranch-handoff': { b: [] } });
    assert.equal(ranchPanel(st2), null);
  });
});

test('evo-defer parses merged row [pending, toSp, lvl, offered] and draws chip only when pending', () => {
  const st = mkState();
  evoSnap(st, { 'evo-defer': { on: 1, p: { 7: [1, 'raichu', 16, 2] } } });
  const rec = recCtx();
  evoHud(rec.ctx, st);
  const text = rec.calls.find(c => c.op === 'text');
  assert.equal(text.t, 'Evolve raichu? L16');
  assert.equal(text.font, 'bold 12px sans-serif');
  evoSnap(st, { 'evo-defer': { on: 1, p: { 7: [0, '', 0, 2] } } });
  const rec2 = recCtx();
  evoHud(rec2.ctx, st);
  assert.equal(rec2.calls.length, 0);
});

test('evo-defer no-draws attract/menu/replay/malformed and never throws', () => {
  const st = mkState();
  evoSnap(st, { 'evo-defer': { on: 1, p: { 7: [1, 'raichu', 16, 2] } } });
  for (const bad of [null, { ...st, menu: true }, { ...st, replay: true }, { ...st, me: null }]) {
    const rec = recCtx();
    evoHud(rec.ctx, bad);
    assert.equal(rec.calls.length, 0);
  }
  evoSnap(st, { 'evo-defer': { on: 1, p: { 7: [1, 'x'] } } });
  const rec = recCtx();
  evoHud(rec.ctx, st);
  assert.equal(rec.calls.length, 0);
  evoSnap(st, null);
  assert.doesNotThrow(() => evoHud({}, st));
});

test('evo-defer panel buttons send paired ops once per row signature and disable otherwise', () => {
  withDom((doc, hud) => {
    const st = mkState();
    evoSnap(st, { 'evo-defer': { on: 1, p: { 7: [1, 'raichu', 16, 2] } } });
    const root = evoPanel(st);
    assert.equal(root.id, 'feat-evo-defer');
    assert.equal(root.parentNode, hud);
    assert.equal(root.getAttribute('data-feat-overlay'), undefined);
    assert.equal(evoPanel(st), root);
    const [defer, evolve] = buttons(root);
    defer.click();
    defer.click();
    evolve.click();
    assert.deepEqual(st.sent, [
      { f: 'evo-defer', op: 'defer' },
      { f: 'evo-defer', op: 'evolve' },
    ]);
    // New snapshot row signature re-allows the op.
    evoSnap(st, { 'evo-defer': { on: 1, p: { 7: [1, 'raichu', 16, 3] } } });
    evoPanel(st);
    const b2 = buttons(evoPanel(st)).find(b => b.textContent === 'Evolve');
    b2.click();
    assert.equal(st.sent.length, 3);
  });
});

test('evo-defer panel disabled when not pending or not in game', () => {
  withDom(() => {
    const st = mkState({ inGame: false });
    evoSnap(st, { 'evo-defer': { on: 1, p: { 7: [1, 'raichu', 16, 2] } } });
    const root = evoPanel(st);
    assert.ok(buttons(root).every(b => b.disabled));
    const st2 = mkState();
    evoSnap(st2, { 'evo-defer': { on: 1, p: { 7: [0, '', 0, 1] } } });
    const r2 = evoPanel(st2);
    assert.ok(buttons(r2).every(b => b.disabled));
  });
});

test('partner-passport parses merged [total, distinct, bondSum], memoizes panel, Copy never throws', () => {
  withDom((doc, hud) => {
    const st = mkState();
    passSnap(st, { 'partner-passport': { p: { 7: [12, 4, 250] } } });
    const root = passPanel(st);
    assert.equal(root.id, 'feat-partner-passport');
    assert.equal(root.parentNode, hud);
    assert.equal(root.getAttribute('data-feat-overlay'), undefined);
    assert.equal(passPanel(st), root);
    assert.match(texts(root).join('|'), /Stamps: 12 - Species: 4/);
    assert.match(texts(root).join('|'), /Bond: 250/);
    assert.match(texts(root).join('|'), /Code: P7-12-4-250/);
    const copy = buttons(root)[0];
    assert.equal(copy.textContent, 'Copy');
    assert.doesNotThrow(() => copy.click());
    assert.equal(copy.textContent, 'Copied');
    assert.equal(st.sent.length, 0);
  });
});

test('partner-passport ignores malformed rows and clears on missing fragment', () => {
  const st = mkState();
  passSnap(st, { 'partner-passport': { p: { 7: [1, 2] } } });
  withDom(() => {
    assert.equal(passPanel(st), null);
    passSnap(st, { 'partner-passport': { p: { 7: [NaN, 2, 3] } } });
    assert.equal(passPanel(st), null);
    passSnap(st, {});
    assert.equal(passPanel(st), null);
  });
  passSnap(null, null);
  assert.doesNotThrow(() => passPanel(null));
});

test('state and fragment are not mutated; no keys or sends outside button clicks', () => {
  const st = mkState();
  const f = {
    'ranch-handoff': { b: [[7, 'pidgey', 4, 2]] },
    'evo-defer': { on: 1, p: { 7: [1, 'raichu', 16, 2] } },
    'partner-passport': { p: { 7: [12, 4, 250] } },
  };
  const beforeS = JSON.stringify(st);
  const beforeF = JSON.stringify(f);
  withDom(() => {
    ranchSnap(st, f);
    evoSnap(st, f);
    passSnap(st, f);
    ranchPanel(st);
    evoPanel(st);
    passPanel(st);
    ranchHud(recCtx().ctx, st);
    evoHud(recCtx().ctx, st);
  });
  assert.equal(JSON.stringify(f), beforeF);
  assert.equal(st.sent.length, 0);
  assert.equal(st.id, 7);
  assert.equal(JSON.parse(beforeS).id, 7);
});
