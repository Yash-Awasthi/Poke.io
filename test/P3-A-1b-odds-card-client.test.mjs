import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import mod, { parseRow, onSnapshot, drawHud, panel } from '../public/js/features/odds-card.js';
import * as ns from '../public/js/features/odds-card.js';
import { COLORS } from '../public/js/tokens.js';

const ROW = [1, 9, 95, 10, 12, 18, 30];
const TARGETS = [
  { id: 7, n: 'Ash', team: 'a' },
  { id: 9, n: 'Misty', team: 'b' },
  { id: 4, n: 'Brock', team: 'b' },
  { id: 5, n: 'Ghost', team: 'b', dead: true },
];

function makeState(over = {}) {
  const state = {
    id: 7,
    W: 800,
    H: 600,
    inGame: true,
    now: 1000,
    replay: false,
    menu: false,
    me: { team: 'a', moves: [{ name: 'Quick Attack' }, { name: 'Thunderbolt' }] },
    snap: { t: 10, p: TARGETS },
    sent: [],
    send(p) {
      this.sent.push(p);
    },
  };
  return Object.assign(state, over);
}

function frag(row, id = 7) {
  return { 'odds-card': { p: { [String(id)]: row } } };
}

function makeCtx() {
  const calls = { fillText: [], fillRect: [] };
  const ctx = {
    fillStyle: '',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    fillRect(...a) {
      calls.fillRect.push(a);
    },
    fillText(t, x, y) {
      calls.fillText.push({ t, x, y, fill: ctx.fillStyle });
    },
    measureText(t) {
      return { width: String(t).length * 6.5 };
    },
    save() {},
    restore() {},
  };
  return { ctx, calls };
}

function makeDoc() {
  function mk(tag) {
    const el = {
      tagName: String(tag).toUpperCase(),
      id: '',
      className: '',
      children: [],
      listeners: {},
      _text: '',
      hidden: false,
      parentNode: null,
      appendChild(c) {
        if (c.parentNode) {
          const p = c.parentNode;
          p.children = p.children.filter(x => x !== c);
        }
        c.parentNode = this;
        this.children.push(c);
        return c;
      },
      addEventListener(type, fn) {
        (this.listeners[type] ||= []).push(fn);
      },
      click() {
        for (const fn of this.listeners.click || []) fn({ target: this });
        if (typeof this.onclick === 'function') this.onclick({ target: this });
      },
      findAll(pred, out = []) {
        if (pred(this)) out.push(this);
        for (const c of this.children) c.findAll(pred, out);
        return out;
      },
      findBy(pred) {
        if (pred(this)) return this;
        for (const c of this.children) {
          const h = c.findBy(pred);
          if (h) return h;
        }
        return null;
      },
    };
    Object.defineProperty(el, 'textContent', {
      get() {
        return el._text;
      },
      set(v) {
        el._text = String(v);
        if (el._text === '') el.children = [];
      },
    });
    return el;
  }
  const hud = mk('div');
  hud.id = 'hud';
  const doc = {
    getElementById(id) {
      return hud.findBy(e => e.id === id);
    },
    createElement: mk,
  };
  return { doc, hud };
}

function withDoc(fn) {
  const prev = globalThis.document;
  const { doc, hud } = makeDoc();
  globalThis.document = doc;
  try {
    return fn(hud, doc);
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
}

function reset() {
  onSnapshot(makeState(), null);
}

function buttons(root) {
  return root.findAll(e => e.tagName === 'BUTTON');
}

function clickBtn(root, label) {
  const b = buttons(root).find(x => x.textContent === label);
  assert.ok(b, 'button ' + label);
  b.click();
}

function deepFreeze(v) {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v)) deepFreeze(v[k]);
  }
  return v;
}

test('module shape and source hygiene', () => {
  assert.equal(mod.id, 'odds-card');
  assert.equal(mod.on, true);
  assert.equal(typeof onSnapshot, 'function');
  assert.equal(typeof drawHud, 'function');
  assert.equal(typeof panel, 'function');
  assert.equal('keys' in mod, false);
  assert.equal('keys' in ns, false);
  const src = readFileSync(new URL('../public/js/features/odds-card.js', import.meta.url), 'utf8');
  assert.equal(/\bDate\b|Math\.random|localStorage|sessionStorage/.test(src), false);
  assert.equal(/=== 'clear'|op:\s*'clear'/.test(src), false);
});

test('parseRow validates fields and caps', () => {
  const row = parseRow(ROW);
  assert.deepEqual(row, { slot: 1, targetId: 9, hitPct: 95, critPct: 10, min: 12, max: 18, koPct: 30 });
  assert.equal(parseRow(null), null);
  assert.equal(parseRow([1, 9, 95]), null);
  assert.equal(parseRow([4, 9, 95, 10, 12, 18, 30]), null);
  assert.equal(parseRow([-1, 9, 95, 10, 12, 18, 30]), null);
  assert.equal(parseRow([1.5, 9, 95, 10, 12, 18, 30]), null);
  assert.equal(parseRow([1, 0, 95, 10, 12, 18, 30]), null);
  assert.equal(parseRow([1, -3, 95, 10, 12, 18, 30]), null);
  assert.equal(parseRow([1, '9', 95, 10, 12, 18, 30]), null);
  assert.equal(parseRow([1, 9, 101, 10, 12, 18, 30]), null);
  assert.equal(parseRow([1, 9, 95, -1, 12, 18, 30]), null);
  assert.equal(parseRow([1, 9, 95, 10, 12, 18, Infinity]), null);
  assert.equal(parseRow([1, 9, 95, 10, 12.5, 18, 30]), null);
  assert.equal(parseRow([1, 9, 95, 10, 20, 18, 30]), null);
  assert.equal(parseRow([1, 9, 0, 0, 0, 0, 0]), null);
  assert.equal(parseRow(new Array(30).fill(1)), null);
});

test('HUD draws nothing without valid row, me, ctx or in menu/replay', () => {
  reset();
  const state = makeState();
  let h = makeCtx();
  drawHud(h.ctx, state);
  assert.equal(h.calls.fillText.length, 0);

  onSnapshot(state, frag(ROW));
  for (const bad of [null, { id: null }, { ...state, me: null }, { ...state, replay: true }, { ...state, menu: true }]) {
    const c = makeCtx();
    drawHud(c.ctx, bad);
    assert.equal(c.calls.fillText.length, 0);
  }
  drawHud({}, state);
  assert.equal(onSnapshot(state, frag([1, 0, 95, 10, 12, 18, 30])), undefined);
  h = makeCtx();
  drawHud(h.ctx, state);
  assert.equal(h.calls.fillText.length, 0);
  onSnapshot(state, frag([1, 9, 0, 0, 0, 0, 0]));
  h = makeCtx();
  drawHud(h.ctx, state);
  assert.equal(h.calls.fillText.length, 0);
});

test('HUD draws compact line and KO warning only at 50+', () => {
  reset();
  const state = makeState();
  onSnapshot(state, frag(ROW));
  let h = makeCtx();
  drawHud(h.ctx, state);
  let text = h.calls.fillText.map(c => c.t).join(' ');
  assert.match(text, /Thunderbolt/);
  assert.match(text, /S2/);
  assert.match(text, /hit 95% crit 10%/);
  assert.match(text, /12-18/);
  assert.equal(text.includes('KO'), false);
  assert.equal(h.ctx.font, 'bold 12px sans-serif');

  onSnapshot(state, frag([1, 9, 95, 10, 12, 18, 60]));
  h = makeCtx();
  drawHud(h.ctx, state);
  text = h.calls.fillText.map(c => c.t).join(' ');
  assert.match(text, /KO 60%/);
  const ko = h.calls.fillText.find(c => c.t === 'KO 60%');
  assert.ok(ko);
  assert.equal(ko.fill, COLORS.red);
});

test('onSnapshot resolves target and move fallbacks and clears on reset', () => {
  reset();
  const state = makeState();
  onSnapshot(state, frag(ROW));
  let h = makeCtx();
  drawHud(h.ctx, state);
  assert.match(h.calls.fillText.map(c => c.t).join(' '), /Thunderbolt/);

  const noMove = makeState({ me: { team: 'a' }, snap: { t: 11, p: [{ id: 7, mv: [{ name: 'Tackle' }, { name: 'Ember' }] }, ...TARGETS] } });
  onSnapshot(noMove, frag(ROW));
  h = makeCtx();
  drawHud(h.ctx, noMove);
  assert.match(h.calls.fillText.map(c => c.t).join(' '), /Ember/);

  const bare = makeState({ me: { team: 'a' }, snap: { t: 12, p: [{ id: 7 }] } });
  onSnapshot(bare, frag(ROW));
  h = makeCtx();
  drawHud(h.ctx, bare);
  const txt = h.calls.fillText.map(c => c.t).join(' ');
  assert.match(txt, /Slot 2/);
  assert.match(txt, /hit 95%/);

  onSnapshot(state, null);
  h = makeCtx();
  drawHud(h.ctx, state);
  assert.equal(h.calls.fillText.length, 0);
});

test('panel renders direct #hud child, ordered rows, fallback names and memoizes', () => {
  reset();
  withDoc(hud => {
    const state = makeState();
    onSnapshot(state, frag(ROW));
    const root = panel(state);
    assert.ok(root);
    assert.equal(root.id, 'feat-odds-card');
    assert.equal(root.parentNode, hud);
    assert.ok(hud.children.includes(root));

    const texts = root.children.map(c => c.textContent);
    const idx = name => texts.findIndex(t => t.startsWith(name));
    assert.ok(idx('Hit 95%') >= 0);
    assert.ok(idx('Crit 10%') > idx('Hit 95%'));
    assert.ok(idx('Damage 12-18') > idx('Crit 10%'));
    assert.ok(idx('KO 30%') > idx('Damage 12-18'));
    const head = root.children.find(c => c.className === 'odds-head');
    assert.match(head.textContent, /Thunderbolt/);
    assert.match(head.textContent, /Misty/);
    assert.match(head.textContent, /Slot 2/);
    assert.deepEqual(
      buttons(root).map(b => b.textContent),
      ['Prev target', 'Next target', 'Slot -', 'Slot +'],
    );

    const count = root.children.length;
    assert.equal(panel(state), root);
    assert.equal(root.children.length, count);
    assert.equal(panel(state), root);

    const bare = makeState({ id: 7, me: { team: 'a' }, snap: { t: 13, p: [{ id: 7 }, { id: 9, team: 'b' }] } });
    onSnapshot(bare, frag(ROW));
    const root2 = panel(bare);
    assert.equal(root2, root);
    assert.match(root2.children[0].textContent, /Slot 2/);
    assert.match(root2.children[0].textContent, /Target 9/);

    onSnapshot(bare, null);
    assert.equal(panel(bare), null);
    assert.equal(root.hidden, true);
  });
  reset();
  delete globalThis.document;
  const state = makeState();
  onSnapshot(state, frag(ROW));
  assert.equal(panel(state), null);
  assert.equal(panel(null), null);
});

test('pin buttons compute wrap-around target and slot and send exact payload', () => {
  reset();
  withDoc(() => {
    let state = makeState();
    onSnapshot(state, frag(ROW));
    let root = panel(state);
    clickBtn(root, 'Next target');
    assert.equal(state.sent.length, 1);
    assert.deepEqual(state.sent[0], { f: 'odds-card', op: 'pin', target: 4, slot: 1 });
    assert.deepEqual(Object.keys(state.sent[0]).sort(), ['f', 'op', 'slot', 'target']);
    clickBtn(root, 'Next target');
    assert.equal(state.sent.length, 1);
    state.now = 1399;
    clickBtn(root, 'Next target');
    assert.equal(state.sent.length, 1);
    state.now = 1400;
    clickBtn(root, 'Next target');
    assert.equal(state.sent.length, 2);

    state = makeState({ now: 2000 });
    onSnapshot(state, frag([1, 4, 95, 10, 12, 18, 30]));
    root = panel(state);
    clickBtn(root, 'Prev target');
    assert.equal(state.sent.length, 1);
    assert.equal(state.sent[0].target, 9);
    assert.equal(state.sent[0].slot, 1);

    state = makeState({ now: 3000 });
    onSnapshot(state, frag([0, 9, 95, 10, 12, 18, 30]));
    root = panel(state);
    clickBtn(root, 'Slot -');
    assert.deepEqual(state.sent[0], { f: 'odds-card', op: 'pin', target: 9, slot: 3 });
    assert.match(root.children[0].textContent, /Slot 1/);

    state = makeState({ now: 4000 });
    onSnapshot(state, frag([3, 9, 95, 10, 12, 18, 30]));
    root = panel(state);
    clickBtn(root, 'Slot +');
    assert.deepEqual(state.sent[0], { f: 'odds-card', op: 'pin', target: 9, slot: 0 });

    state = makeState({ now: 5000, snap: { t: 10, p: [{ id: 7, n: 'Ash', team: 'a' }] } });
    onSnapshot(state, frag(ROW));
    root = panel(state);
    clickBtn(root, 'Next target');
    assert.deepEqual(state.sent[0], { f: 'odds-card', op: 'pin', target: 9, slot: 1 });
  });
});

test('pin guards and throttle reset on row change or time reset', () => {
  reset();
  withDoc(() => {
    const off = makeState({ inGame: false });
    onSnapshot(off, frag(ROW));
    let root = panel(off);
    clickBtn(root, 'Next target');
    assert.equal(off.sent.length, 0);

    const noSend = makeState({
      snap: {
        t: 10,
        p: [
          { id: 7, n: 'Ash', team: 'a' },
          { id: 9, n: 'Other', team: 'b' },
        ],
      },
    });
    delete noSend.send;
    onSnapshot(noSend, frag(ROW));
    root = panel(noSend);
    clickBtn(root, 'Next target');
    assert.equal(noSend.sent.length, 0);

    const state = makeState({ now: 1000 });
    onSnapshot(state, frag(ROW));
    root = panel(state);
    clickBtn(root, 'Next target');
    assert.equal(state.sent.length, 1);
    state.replay = true;
    clickBtn(root, 'Next target');
    assert.equal(state.sent.length, 1);
    state.replay = false;
    state.menu = true;
    clickBtn(root, 'Next target');
    assert.equal(state.sent.length, 1);
    state.menu = false;

    onSnapshot(state, frag([1, 9, 95, 10, 12, 18, 55]));
    root = panel(state);
    clickBtn(root, 'Next target');
    assert.equal(state.sent.length, 2);

    state.now = 1010;
    state.snap = { t: 9, p: TARGETS };
    onSnapshot(state, frag([1, 9, 95, 10, 12, 18, 55]));
    root = panel(state);
    clickBtn(root, 'Next target');
    assert.equal(state.sent.length, 3);
  });
});

test('state, f and snap are not mutated', () => {
  reset();
  withDoc(() => {
    const state = makeState();
    const f = frag(ROW);
    const snap = state.snap;
    const before = JSON.stringify({ state, f });
    deepFreeze(state);
    deepFreeze(f);
    deepFreeze(snap);
    onSnapshot(state, f);
    const h = makeCtx();
    drawHud(h.ctx, state);
    const root = panel(state);
    assert.ok(root);
    assert.equal(JSON.stringify({ state, f }), before);
  });
});
