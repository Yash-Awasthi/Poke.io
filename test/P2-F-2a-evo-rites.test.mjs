import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldProgGrow } from '../shared/world/prog-grow.js';
import evoRites, { RITE, riteHold, riteFor } from '../shared/features/evo-rites.js';
import client from '../public/js/features/evo-rites.js';

class Base {
  constructor() {
    this.fx = [];
    this.opts = {};
    this.tickN = 0;
    this.randCalls = 0;
    this.rand = () => {
      this.randCalls++;
      return 0.5;
    };
    this.climate = 2;
    this.climateThrows = false;
    this.climateFn = (x, y) => {
      if (this.climateThrows) throw new Error('climate boom');
      return this.climate;
    };
    this.d = {
      species: {
        a: { n: 'Emberlit', base: 'ba', evo: [{ lvl: 5, to: 'b' }] },
        b: { n: 'Cinderox', base: 'bb' },
      },
      pokemon: {
        ba: { t: ['normal'], m: [], n: 'Emberlit' },
        bb: { t: ['normal'], m: [], n: 'Cinderox' },
      },
      moves: {},
    };
  }
  expAt(sp, lvl) {
    return (lvl - 1) * 100;
  }
  formFor(to) {
    return to === 'b' ? 'bb' : 'ba';
  }
  recalc() {
    this.recals = (this.recals || 0) + 1;
  }
  enforceTypes() {}
  label(p) {
    return this.d.species[p.sp].n;
  }
  spName(p) {
    return this.d.species[p.sp].n;
  }
  setScore() {
    return 0;
  }
  startMoves() {
    return [];
  }
  typePool() {
    return [];
  }
  bestSet() {
    return [];
  }
  learned() {}
  autoUpgrade() {}
}

class TestWorld extends WorldProgGrow(Base) {
  climateAt(x, y) {
    return this.climateFn(x, y);
  }
}

function mkPlayer(id, over = {}) {
  return {
    id,
    sp: 'a',
    form: 'ba',
    lvl: 4,
    exp: 0,
    bd: 0,
    pts: 0,
    moves: [],
    cd: [0, 0, 0, 0],
    item: null,
    party: [],
    iv: [0, 0, 0, 0, 0, 0],
    up: {},
    dead: false,
    bot: false,
    wild: false,
    npc: false,
    x: 1,
    y: 2,
    ...over,
  };
}

function cfx(w, over = {}) {
  w.opts.evoRites = { climate: 2, partyMin: 2, bondMin: 25, item: 'sunstone', ...over };
}

function readyPlayer(id = 1, over = {}) {
  return mkPlayer(id, { bd: 30, party: [{}, {}], item: 'sunstone', ...over });
}

test('off / no handler: levelUp evolution parity with baseline', () => {
  const a = new TestWorld();
  const prov = mkPlayer(1, { bd: 0 });
  a.gain(prov, 400);
  const b = new TestWorld();
  evoRites.init(b);
  const pb = mkPlayer(1, { bd: 0 });
  b.gain(pb, 400);
  assert.equal(prov.sp, 'b');
  assert.equal(pb.sp, 'b');
  for (const k of ['sp', 'form', 'lvl', 'pts', 'bd', 'exp']) assert.deepEqual(pb[k], prov[k]);
  assert.deepEqual(pb.moves, prov.moves);
  assert.deepEqual(pb.cd, prov.cd);
  assert.deepEqual(b.fx, a.fx);
  assert.equal(b.recals, a.recals);
  assert.equal(a.randCalls, 0);
  assert.equal(b.randCalls, 0);
  assert.ok(b.fx.some(f => f.k === 'evo'));
  assert.equal(b.fx.filter(f => f.k === 'lvl').length, 1);

  // opts.evoRites === false leaves the handler installed but inert.
  const c = new TestWorld();
  c.opts.evoRites = false;
  evoRites.init(c);
  assert.equal(typeof c.featureHoldEvo, 'function');
  const pc = mkPlayer(1, { bd: 0 });
  c.gain(pc, 400);
  assert.equal(pc.sp, 'b');
  assert.deepEqual(c.fx, a.fx);
});

test('held levelUp calls recalc, pushes lvl once, no evo fx; satisfied gate evolves', () => {
  const w = new TestWorld();
  w.opts.evoRites = true;
  evoRites.init(w);
  const p = mkPlayer(1, { bd: 5, party: [] });
  w.gain(p, 400);
  assert.equal(p.lvl, 5);
  assert.equal(p.sp, 'a');
  assert.equal(p.form, 'ba');
  assert.equal(w.recals, 1);
  assert.equal(w.fx.filter(f => f.k === 'lvl').length, 1);
  assert.equal(w.fx.filter(f => f.k === 'evo').length, 0);
  assert.equal(w.randCalls, 0);

  p.bd = 30;
  p.party = [{}, {}];
  evoRites.playerTick(w, p, 0);
  assert.equal(riteFor(w, p.id).reason, null);
  w.gain(p, 100);
  assert.equal(p.lvl, 6);
  assert.equal(p.sp, 'b');
  assert.ok(w.fx.some(f => f.k === 'evo'));
  assert.equal(w.fx.filter(f => f.k === 'lvl').length, 2);
  assert.equal(w.randCalls, 0);
});

test('each of the four gates independently holds and permits', () => {
  for (const bad of ['climate', 'party', 'bond', 'item']) {
    const w = new TestWorld();
    cfx(w);
    evoRites.init(w);
    const p = readyPlayer(1);
    if (bad === 'climate') w.climate = 7;
    if (bad === 'party') p.party = [{}, { dead: true }];
    if (bad === 'bond') p.bd = 20;
    if (bad === 'item') p.item = 'other';
    assert.equal(riteHold(w, p, null), true, bad + ' should hold');
    w.gain(p, 400);
    assert.equal(p.sp, 'a', bad + ' should hold through levelUp');
    evoRites.playerTick(w, p, 0);
    assert.equal(riteFor(w, p.id).reason, bad);
  }
  // all satisfied permits evolution
  const w = new TestWorld();
  cfx(w);
  evoRites.init(w);
  const p = readyPlayer(1);
  assert.equal(riteHold(w, p, null), false);
  w.gain(p, 400);
  assert.equal(p.sp, 'b');
});

test('gate order is climate -> party -> bond -> item', () => {
  const w = new TestWorld();
  cfx(w);
  evoRites.init(w);
  const p = mkPlayer(1, { bd: 0, party: [], item: null });
  w.climate = 1;
  evoRites.playerTick(w, p, 0);
  assert.equal(riteFor(w, p.id).reason, 'climate');
  w.climate = 2;
  evoRites.playerTick(w, p, 0);
  assert.equal(riteFor(w, p.id).reason, 'party');
  p.party = [{}, {}];
  evoRites.playerTick(w, p, 0);
  assert.equal(riteFor(w, p.id).reason, 'bond');
  p.bd = 25;
  evoRites.playerTick(w, p, 0);
  assert.equal(riteFor(w, p.id).reason, 'item');
  p.item = 'sunstone';
  evoRites.playerTick(w, p, 0);
  assert.equal(riteFor(w, p.id).reason, null);
});

test('defaults ignore climate and item; non-eligible players are never held', () => {
  const w = new TestWorld();
  w.opts.evoRites = true;
  w.climateThrows = true;
  evoRites.init(w);
  const p = mkPlayer(1, { bd: 25, party: [{}, {}], item: null });
  assert.equal(riteHold(w, p, null), false);
  for (const over of [{ dead: true }, { bot: true }, { wild: true }, { npc: true }]) {
    const q = readyPlayer(2, over);
    assert.equal(riteHold(w, q, null), false);
    evoRites.playerTick(w, q, 0);
    assert.equal(riteFor(w, q.id), null);
  }
});

test('chained second holder composes by OR and a throwing handler counts as false', () => {
  // prev holder true, evo-rites off: still held.
  const w1 = new TestWorld();
  w1.featureHoldEvo = () => true;
  evoRites.init(w1);
  const p1 = mkPlayer(1);
  w1.gain(p1, 400);
  assert.equal(p1.sp, 'a');

  // evo-rites holds and prev throws: still held.
  const w2 = new TestWorld();
  w2.featureHoldEvo = () => {
    throw new Error('holder boom');
  };
  w2.opts.evoRites = true;
  evoRites.init(w2);
  const p2 = mkPlayer(1);
  w2.gain(p2, 400);
  assert.equal(p2.sp, 'a');

  // prev throws and own gates pass: evolution proceeds.
  const w3 = new TestWorld();
  w3.featureHoldEvo = () => {
    throw new Error('holder boom');
  };
  w3.opts.evoRites = true;
  evoRites.init(w3);
  const p3 = readyPlayer(1);
  w3.gain(p3, 400);
  assert.equal(p3.sp, 'b');

  // second holder installed after init: order-independent boolean hold.
  const w4 = new TestWorld();
  w4.opts.evoRites = true;
  evoRites.init(w4);
  const prev = w4.featureHoldEvo;
  w4.featureHoldEvo = (p, evo) => true || prev(p, evo);
  const p4 = readyPlayer(1);
  w4.gain(p4, 400);
  assert.equal(p4.sp, 'a');

  // a throwing player property on the held path does not crash and does not block.
  const w5 = new TestWorld();
  w5.opts.evoRites = true;
  evoRites.init(w5);
  const p5 = readyPlayer(1);
  Object.defineProperty(p5, 'party', {
    get() {
      throw new Error('party boom');
    },
  });
  w5.gain(p5, 400);
  assert.equal(p5.sp, 'b');
  assert.equal(w5.fx.filter(f => f.k === 'lvl').length, 1);
});

test('re-init restores previous handler instead of chaining to itself', () => {
  const w = new TestWorld();
  w.opts.evoRites = false;
  const base = () => true;
  w.featureHoldEvo = base;
  evoRites.init(w);
  const first = w.featureHoldEvo;
  evoRites.init(w);
  assert.notEqual(w.featureHoldEvo, first);
  let calls = 0;
  const prev = w.featureHoldEvo;
  w.featureHoldEvo = (p, e) => {
    calls++;
    return prev(p, e);
  };
  assert.equal(w.featureHoldEvo({}, null), true);
  assert.equal(calls, 1);
  const keys = Object.keys(w).filter(k => k !== 'featureHoldEvo');
  assert.ok(!keys.includes('featureHoldEvoState'));
});

test('input on/off pushes one txt, toggling off restores evolution', () => {
  const w = new TestWorld();
  w.opts.evoRites = true;
  evoRites.init(w);
  const p = mkPlayer(1, { bd: 30, party: [{}, {}] });
  const before = w.fx.length;
  evoRites.input(w, p, { f: 'evo-rites', op: 'off' });
  assert.equal(w.fx.length, before + 1);
  assert.equal(w.fx.at(-1).k, 'txt');
  assert.equal(w.featureHoldEvo(p, { to: 'b' }), false);
  w.gain(p, 400);
  assert.equal(p.sp, 'b');

  const p2 = mkPlayer(2, { bd: 30, party: [{}] });
  const fx2 = w.fx.length;
  evoRites.input(w, p2, { f: 'evo-rites', op: 'on' });
  assert.equal(w.fx.length, fx2 + 1);
  evoRites.input(w, p2, { f: 'evo-rites', op: 'bogus' });
  evoRites.input(w, mkPlayer(3, { dead: true }), { f: 'evo-rites', op: 'off' });
  assert.equal(w.fx.length, fx2 + 1);
  w.gain(p2, 400);
  assert.equal(p2.sp, 'a');
});

test('snapshot: sorted id asc, capped at 4, bounded ints and size, undefined when off/empty', () => {
  const w = new TestWorld();
  w.opts.evoRites = true;
  evoRites.init(w);
  assert.equal(evoRites.snapshot(w, null), undefined);
  const ids = [10, 2, 7, 3, 5, 1];
  for (const id of ids) evoRites.playerTick(w, readyPlayer(id, { bd: 999, party: new Array(150).fill({}) }), 0);
  evoRites.playerTick(w, readyPlayer(99, { dead: true }), 0);
  const snap = evoRites.snapshot(w, null);
  assert.deepEqual(Object.keys(snap.p), ['1', '2', '3', '5']);
  for (const row of Object.values(snap.p)) {
    assert.equal(row.length, 5);
    assert.equal(row[0], 1);
    assert.ok(Number.isInteger(row[1]) && row[1] >= 0 && row[1] <= 255);
    assert.ok(Number.isInteger(row[2]) && row[2] >= 0 && row[2] <= 99);
    assert.ok(row[3] === 0 || row[3] === 1);
    assert.ok(row[4] === 0 || row[4] === 1);
  }
  assert.deepEqual(snap.p['1'], [1, 255, 99, 1, 1]);
  assert.ok(JSON.stringify(snap).length <= 2048);

  w.featureHoldEvo; // keep reference
  evoRites.input(w, readyPlayer(1), { f: 'evo-rites', op: 'off' });
  assert.equal(evoRites.snapshot(w, null), undefined);
  assert.equal(riteFor(w, 1), null);
});

test('riteFor is a frozen copy and null for unknown ids', () => {
  const w = new TestWorld();
  w.opts.evoRites = true;
  evoRites.init(w);
  evoRites.playerTick(w, readyPlayer(4), 0);
  const r = riteFor(w, 4);
  assert.ok(Object.isFrozen(r));
  assert.equal(r.reason, null);
  assert.throws(() => {
    'use strict';
    r.reason = 'x';
  });
  assert.equal(riteFor(w, 999), null);
  assert.equal(riteFor(new TestWorld(), 4), null);
});

test('two worlds are isolated', () => {
  const a = new TestWorld();
  a.opts.evoRites = true;
  evoRites.init(a);
  const b = new TestWorld();
  evoRites.init(b);
  const pa = mkPlayer(1);
  const pb = mkPlayer(1);
  evoRites.playerTick(a, pa, 0);
  evoRites.playerTick(b, pb, 0);
  assert.ok(evoRites.snapshot(a, null));
  assert.equal(evoRites.snapshot(b, null), undefined);
  a.gain(pa, 400);
  b.gain(pb, 400);
  assert.equal(pa.sp, 'a');
  assert.equal(pb.sp, 'b');
});

test('riteHold and playerTick draw no RNG and read no Date', () => {
  const w = new TestWorld();
  cfx(w);
  evoRites.init(w);
  const p = mkPlayer(1);
  const realNow = Date.now;
  let nowCalls = 0;
  Date.now = () => {
    nowCalls++;
    return 0;
  };
  try {
    riteHold(w, p, null);
    evoRites.playerTick(w, p, 16);
    evoRites.snapshot(w, null);
    riteFor(w, 1);
  } finally {
    Date.now = realNow;
  }
  assert.equal(w.randCalls, 0);
  assert.equal(nowCalls, 0);
  assert.equal(RITE.rowCap, 4);
  assert.ok(Object.isFrozen(RITE));
});

// ---- client ----

function mkEl(tag) {
  return {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    id: '',
    children: [],
    parentNode: null,
    style: {},
    attrs: {},
    disabled: false,
    textContent: '',
    listeners: {},
    appendChild(c) {
      if (c.parentNode) {
        const i = c.parentNode.children.indexOf(c);
        if (i >= 0) c.parentNode.children.splice(i, 1);
      }
      c.parentNode = this;
      this.children.push(c);
      return c;
    },
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    },
    removeAttribute(k) {
      delete this.attrs[k];
    },
    addEventListener(type, fn) {
      (this.listeners[type] ||= []).push(fn);
    },
    click() {
      for (const fn of this.listeners.click || []) fn();
      if (typeof this.onclick === 'function') this.onclick();
    },
  };
}

function makeDoc() {
  const hud = mkEl('div');
  hud.id = 'hud';
  const find = (el, id) => {
    if (el.id === id) return el;
    for (const c of el.children) {
      const r = find(c, id);
      if (r) return r;
    }
    return null;
  };
  return {
    createElement: mkEl,
    getElementById: id => (id === 'hud' ? hud : find(hud, id)),
    body: mkEl('body'),
    hud,
    find,
  };
}

function fakeCtx() {
  const calls = { fillRect: 0, fillText: 0, strokeRect: 0 };
  const ctx = {
    canvas: { width: 800, height: 600 },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: '',
    textBaseline: '',
    fillRect() {
      calls.fillRect++;
    },
    strokeRect() {
      calls.strokeRect++;
    },
    fillText() {
      calls.fillText++;
    },
    save() {},
    restore() {},
  };
  return { ctx, calls };
}

test('client exports: id, on, hooks, no keys and no #tools button', () => {
  assert.equal(client.id, 'evo-rites');
  assert.equal(client.on, true);
  for (const k of ['onSnapshot', 'drawHud', 'panel']) assert.equal(typeof client[k], 'function');
  assert.equal('keys' in client, false);
});

test('client null-safe snapshot and drawHud', () => {
  assert.doesNotThrow(() => client.onSnapshot(null, null));
  assert.doesNotThrow(() => client.onSnapshot({ id: 1 }, null));
  assert.doesNotThrow(() => client.drawHud(null, null));
  const { ctx, calls } = fakeCtx();
  assert.doesNotThrow(() => client.drawHud(ctx, null));
  client.drawHud(ctx, { id: 1, me: {}, f: {} });
  assert.equal(calls.fillRect, 0);
  client.onSnapshot({ id: 1 }, { 'evo-rites': { p: {} } });
  client.drawHud(ctx, { id: 1, me: {}, f: { 'evo-rites': { p: {} } }, W: 800, H: 600 });
  assert.equal(calls.fillRect, 0);
  const state = { id: 1, me: {}, f: { 'evo-rites': { p: { 1: [1, 10, 1, 0, 1] } } }, W: 800, H: 600 };
  client.onSnapshot(state, state.f);
  client.drawHud(ctx, state);
  assert.ok(calls.fillRect >= 3);
  assert.ok(calls.fillText >= 4);
});

test('client panel: direct #hud root, overlay attr, send pairing', () => {
  const prevDoc = globalThis.document;
  const doc = makeDoc();
  globalThis.document = doc;
  try {
    assert.equal(client.panel(null), null);
    const sent = [];
    const state = {
      id: 7,
      inGame: true,
      send: m => sent.push(m),
      f: { 'evo-rites': { p: { 7: [0, 12, 1, 0, 1] } } },
    };
    const root = client.panel(state);
    assert.equal(root.id, 'feat-evo-rites');
    assert.equal(root.parentNode, doc.hud);
    assert.equal(doc.hud.children.includes(root), true);
    assert.equal(root.getAttribute('data-feat-overlay'), null);
    const btn = doc.getElementById('feat-evo-rites-toggle');
    assert.ok(btn);
    assert.equal(btn.parentNode, root);
    assert.equal(btn.disabled, false);
    btn.click();
    assert.deepEqual(sent.pop(), { f: 'evo-rites', op: 'on' });
    state.f['evo-rites'].p['7'] = [1, 30, 2, 1, 1];
    client.panel(state);
    btn.click();
    assert.deepEqual(sent.pop(), { f: 'evo-rites', op: 'off' });
    assert.equal(sent.length, 0);

    // overlay opt-out only when state.overlay is set
    client.panel({ ...state, overlay: true });
    assert.equal(doc.getElementById('feat-evo-rites').getAttribute('data-feat-overlay'), '1');
    client.panel(state);
    assert.equal(doc.getElementById('feat-evo-rites').getAttribute('data-feat-overlay'), null);

    // no send / not inGame: disabled and click sends nothing
    const noSend = { id: 7, inGame: true, f: {} };
    client.panel(noSend);
    assert.equal(btn.disabled, true);
    btn.click();
    const offGame = { id: 7, inGame: false, send: m => sent.push(m), f: {} };
    client.panel(offGame);
    assert.equal(btn.disabled, true);
    btn.click();
    assert.equal(sent.length, 0);

    // creating a panel twice reuses the single root
    client.panel(state);
    client.panel(state);
    assert.equal(doc.hud.children.filter(c => c.id === 'feat-evo-rites').length, 1);
  } finally {
    globalThis.document = prevDoc;
  }
});
