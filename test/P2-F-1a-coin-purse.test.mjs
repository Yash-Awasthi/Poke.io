// P2-F-1a coin-purse: per-run soft coin wallet shared + client contract tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import coinPurse, { PURSE, init, playerTick, input, snapshot, purseOf } from '../shared/features/coin-purse.js';
import client, { onSnapshot, drawHud, panel } from '../public/js/features/coin-purse.js';

const ROOT = new URL('..', import.meta.url);
const read = rel => fs.readFileSync(new URL(rel, ROOT), 'utf8');

function makePlayer(id, over = {}) {
  return {
    id,
    x: 0,
    y: 0,
    vx: 40,
    vy: 0,
    faceT: 0,
    hp: 40,
    mh: 100,
    dead: false,
    bot: false,
    wild: false,
    npc: false,
    ...over,
  };
}

function makeWorld(players = []) {
  const world = { fx: [], opts: { sentinel: 1 }, featureState: { keep: 1 }, players: new Map(), over: false };
  for (const p of players) world.players.set(p.id, p);
  Object.defineProperty(world, 'rand', {
    value: () => {
      throw new Error('coin-purse must not draw the world RNG');
    },
    enumerable: false,
  });
  return world;
}

test('constants are frozen and an idle world stays empty', () => {
  assert.equal(coinPurse.id, 'coin-purse');
  assert.equal(coinPurse.on, true);
  assert.ok(Object.isFrozen(PURSE));
  assert.deepEqual({ ...PURSE }, { wage: 0.35, activeSpeed: 25, interestEvery: 15, interestRate: 0.02, bankCap: 60, healCost: 12, healFrac: 0.25, rowCap: 6 });
  const world = makeWorld([makePlayer(1)]);
  const keys = Object.keys(world);
  init(world);
  assert.equal(snapshot(world, null), undefined);
  assert.equal(purseOf(world, 1), null);
  assert.deepEqual(Object.keys(world), keys);
});

test('smooth fractional wage accrues whole coins over many small ticks', () => {
  const p = makePlayer(1);
  const world = makeWorld([p]);
  init(world);
  playerTick(world, p, 1 / 60);
  const first = purseOf(world, 1);
  assert.ok(first.frac > 0 && first.frac < 1);
  assert.equal(first.coins, 0);
  for (let i = 1; i < 3600; i++) playerTick(world, p, 1 / 60);
  const row = purseOf(world, 1);
  assert.equal(row.earned, 21);
  assert.equal(row.coins, 21);
  assert.ok(row.frac >= 0 && row.frac < 1);
  assert.ok(Number.isInteger(row.coins));
  assert.ok(Object.isFrozen(row));
});

test('interest fires on the active-time cadence and respects the bank cap', () => {
  const p = makePlayer(1);
  const world = makeWorld([p]);
  init(world);
  for (let i = 0; i < 200; i++) playerTick(world, p, 1);
  const row = purseOf(world, 1);
  assert.equal(row.earned, 70);
  assert.equal(row.banked, PURSE.bankCap);
  assert.ok(row.coins > row.earned);
  assert.ok(row.intT < PURSE.interestEvery);
  assert.ok(row.coins <= 99999);
});

test('large dt bounds interest steps and clamps every wallet field', () => {
  const p = makePlayer(1);
  const world = makeWorld([p]);
  init(world);
  for (let i = 0; i < 150; i++) playerTick(world, p, 1);
  const before = purseOf(world, 1);
  playerTick(world, p, 150);
  const after = purseOf(world, 1);
  const wageBound = Math.floor(150 * PURSE.wage);
  const intBound = 4 * Math.floor(PURSE.bankCap * PURSE.interestRate);
  assert.ok(after.coins - before.coins <= wageBound + intBound + 1);
  assert.ok(after.intT < PURSE.interestEvery);
  assert.ok(after.banked <= PURSE.bankCap);
  playerTick(world, p, 1e6);
  const capped = purseOf(world, 1);
  assert.equal(capped.coins, 99999);
  assert.equal(capped.earned, 99999);
  assert.equal(capped.banked, PURSE.bankCap);
  assert.ok(capped.frac >= 0 && capped.frac < 1);
});

test('inactive, dead and non-human ticks never accrue or seed rows', () => {
  const world = makeWorld([]);
  init(world);
  const cases = [
    ['standing', makePlayer(1, { vx: 0, vy: 0, faceT: 0 })],
    ['dead', makePlayer(2, { dead: true })],
    ['bot', makePlayer(3, { bot: true })],
    ['wild', makePlayer(4, { wild: true })],
    ['npc', makePlayer(5, { npc: true })],
  ];
  for (const [name, p] of cases) {
    world.players.set(p.id, p);
    for (let i = 0; i < 120; i++) playerTick(world, p, 1 / 30);
    assert.equal(purseOf(world, p.id), null, name);
  }
  assert.equal(snapshot(world, null), undefined);
});

test('duel and face time count as active while standing still; bad dt is ignored', () => {
  const duelist = makePlayer(1, { vx: 0, vy: 0, duel: true });
  const wd = makeWorld([duelist]);
  init(wd);
  for (let i = 0; i < 10; i++) playerTick(wd, duelist, 1);
  assert.ok(purseOf(wd, 1).coins >= 3);

  const facer = makePlayer(2, { vx: 0, vy: 0, faceT: 0.2 });
  const wf = makeWorld([facer]);
  init(wf);
  for (let i = 0; i < 10; i++) playerTick(wf, facer, 1);
  assert.ok(purseOf(wf, 2).coins >= 3);

  const still = makePlayer(3, { vx: 0, vy: 0, faceT: 0 });
  const ws = makeWorld([still]);
  init(ws);
  for (const dt of [0, -1, NaN, Infinity, 'nope']) playerTick(ws, still, dt);
  assert.equal(purseOf(ws, 3), null);
  playerTick(ws, still, 1);
  assert.equal(purseOf(ws, 3), null);
});

test('heal spends 12 coins, restores 25% max hp, caps at mh, and emits one text', () => {
  const p = makePlayer(1, { hp: 40, mh: 100 });
  const world = makeWorld([p]);
  init(world);
  for (let i = 0; i < 80; i++) playerTick(world, p, 1);
  const before = purseOf(world, 1);
  assert.ok(before.coins >= 24);
  input(world, p, { f: 'coin-purse', op: 'heal' });
  const after = purseOf(world, 1);
  assert.equal(after.coins, before.coins - 12);
  assert.equal(after.banked, Math.max(0, before.banked - 12));
  assert.equal(after.spent, 12);
  assert.equal(after.earned, before.earned);
  assert.equal(p.hp, 65);
  assert.equal(world.fx.length, 1);
  assert.deepEqual(world.fx[0], { k: 'txt', id: 1, s: 'Purse heal: 12 coins.' });

  p.hp = 95;
  input(world, p, { f: 'coin-purse', op: 'heal' });
  assert.equal(p.hp, 100);
  assert.equal(purseOf(world, 1).spent, 24);
  assert.equal(world.fx.length, 2);
});

test('insufficient heal and ignored inputs leave state unchanged', () => {
  const p = makePlayer(1, { hp: 40, mh: 100 });
  const world = makeWorld([p]);
  init(world);
  const pkeys = Object.keys(p);
  input(world, p, { f: 'coin-purse', op: 'heal' });
  assert.equal(p.hp, 40);
  assert.equal(purseOf(world, 1), null);
  assert.deepEqual(world.fx, [{ k: 'txt', id: 1, s: 'Not enough coins.' }]);
  assert.deepEqual(Object.keys(p), pkeys);
  world.fx.length = 0;

  for (let i = 0; i < 10; i++) playerTick(world, p, 1);
  const weak = purseOf(world, 1);
  assert.ok(weak.coins < 12);
  input(world, p, { f: 'coin-purse', op: 'heal' });
  assert.equal(p.hp, 40);
  assert.deepEqual(purseOf(world, 1), weak);
  assert.deepEqual(world.fx, [{ k: 'txt', id: 1, s: 'Not enough coins.' }]);
  world.fx.length = 0;

  input(world, p, { f: 'coin-purse', op: 'spend' });
  input(world, p, { f: 'other', op: 'heal' });
  input(world, makePlayer(2, { dead: true }), { f: 'coin-purse', op: 'heal' });
  world.over = true;
  input(world, p, { f: 'coin-purse', op: 'heal' });
  world.over = false;
  input(world, makePlayer(3, { bot: true }), { f: 'coin-purse', op: 'heal' });
  assert.equal(world.fx.length, 0);
  assert.equal(p.hp, 40);
  assert.deepEqual(purseOf(world, 1), weak);
});

test('snapshot caps at six rows sorted by numeric id and stays small', () => {
  const ids = [10, 2, 7, 30, 1, 20, 3];
  const players = ids.map(id => makePlayer(id));
  const world = makeWorld(players);
  init(world);
  for (const p of players) for (let i = 0; i < 10; i++) playerTick(world, p, 1);
  const snap = snapshot(world, null);
  assert.ok(snap && snap.p && typeof snap.p === 'object');
  assert.deepEqual(Object.keys(snap.p), ['1', '2', '3', '7', '10', '20']);
  for (const key of Object.keys(snap.p)) {
    const row = snap.p[key];
    assert.equal(row.length, 4);
    assert.ok(row.every(Number.isInteger));
  }
  assert.ok(Buffer.byteLength(JSON.stringify(snap), 'utf8') <= 2048);
});

test('worlds are isolated and init resets a world to zero', () => {
  const pA = makePlayer(1);
  const pB = makePlayer(1);
  const a = makeWorld([pA]);
  const b = makeWorld([pB]);
  init(a);
  init(b);
  for (let i = 0; i < 20; i++) playerTick(a, pA, 1);
  assert.ok(purseOf(a, 1).coins > 0);
  assert.equal(purseOf(b, 1), null);
  assert.equal(snapshot(b, null), undefined);
  for (let i = 0; i < 5; i++) playerTick(b, pB, 1);
  assert.ok(purseOf(b, 1).coins < purseOf(a, 1).coins);
  init(a);
  assert.equal(purseOf(a, 1), null);
  assert.equal(snapshot(a, null), undefined);
});

test('no persistent storage, RNG, clock, DOM or world-key side effects', () => {
  const src = read('shared/features/coin-purse.js');
  const clientSrc = read('public/js/features/coin-purse.js');
  const forbidden = [/Math\.random/, /\bDate\b/, /localStorage/, /sessionStorage/, /profile/, /world\.featureState/, /world\.opts/, /world\.rand/, /cookie/];
  for (const bad of forbidden) assert.ok(!bad.test(src), `shared source must not match ${bad}`);
  assert.ok(!/localStorage|sessionStorage|\bDate\b|Math\.random/.test(clientSrc));

  const p = makePlayer(1);
  const world = makeWorld([p]);
  const wkeys = Object.keys(world);
  const pkeys = Object.keys(p);
  init(world);
  for (let i = 0; i < 80; i++) playerTick(world, p, 1);
  input(world, p, { f: 'coin-purse', op: 'heal' });
  assert.deepEqual(Object.keys(world), wkeys);
  assert.deepEqual(Object.keys(p), pkeys);
  assert.deepEqual(world.opts, { sentinel: 1 });
  assert.deepEqual(world.featureState, { keep: 1 });
});

function makeDoc() {
  const byId = new Map();
  class El {
    constructor(tag) {
      this.tagName = String(tag).toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.attrs = {};
      this.listeners = {};
      this.style = {};
      this.disabled = false;
      this._text = '';
      this._id = '';
    }
    get id() {
      return this._id;
    }
    set id(v) {
      this._id = String(v);
      if (this._id) byId.set(this._id, this);
    }
    get textContent() {
      return this._text;
    }
    set textContent(v) {
      this._text = String(v);
    }
    appendChild(c) {
      c.parentNode = this;
      this.children.push(c);
      return c;
    }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'id') this.id = String(v);
    }
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    }
    addEventListener(t, fn) {
      (this.listeners[t] ||= []).push(fn);
    }
    click() {
      for (const fn of this.listeners.click || []) fn({ target: this, preventDefault() {} });
    }
  }
  const doc = {
    createElement: tag => new El(tag),
    getElementById: id => byId.get(id) || null,
  };
  doc.body = new El('body');
  const hud = new El('div');
  hud.id = 'hud';
  doc.body.appendChild(hud);
  doc.hud = hud;
  return doc;
}

function walk(root, fn) {
  fn(root);
  for (const c of root.children) walk(c, fn);
}

function makeCtx(texts) {
  return {
    canvas: { width: 800, height: 400 },
    save() {},
    restore() {},
    fillRect() {},
    beginPath() {},
    arc() {},
    fill() {},
    stroke() {},
    fillText(s) {
      texts.push(String(s));
    },
    set fillStyle(v) {},
    set strokeStyle(v) {},
    set lineWidth(v) {},
    set font(v) {},
    set textAlign(v) {},
    set textBaseline(v) {},
    set globalAlpha(v) {},
  };
}

test('client module is null-safe before any state or DOM exists', () => {
  assert.equal(client.id, 'coin-purse');
  assert.equal(client.on, true);
  assert.equal(client.keys, undefined);
  assert.equal(typeof onSnapshot, 'function');
  assert.equal(typeof drawHud, 'function');
  assert.equal(typeof panel, 'function');
  onSnapshot(null, null);
  onSnapshot({}, undefined);
  drawHud(null, null);
  const texts = [];
  drawHud(makeCtx(texts), null);
  drawHud(makeCtx(texts), {});
  drawHud(makeCtx(texts), { id: 1, W: 800, H: 400 });
  assert.deepEqual(texts, []);
  panel(null);
  panel({});
});

test('client HUD chip and panel heal send contract', () => {
  const oldDoc = globalThis.document;
  const doc = makeDoc();
  globalThis.document = doc;
  try {
    panel({ id: 1, inGame: false, send: null });
    const hud = doc.getElementById('hud');
    const root = doc.getElementById('feat-coin-purse');
    assert.ok(root);
    assert.equal(root.parentNode, hud);
    assert.equal(root.getAttribute('data-feat-overlay'), '1');
    const buttons = [];
    walk(root, el => {
      if (el.tagName === 'BUTTON') buttons.push(el);
    });
    assert.equal(buttons.length, 1);

    const sent = [];
    const state = {
      id: 1,
      inGame: true,
      W: 800,
      H: 400,
      send: m => sent.push(m),
      f: { 'coin-purse': { p: { 1: [12, 5, 14, 0] } } },
    };
    buttons[0].click();
    assert.equal(sent.length, 0);

    panel(state);
    onSnapshot(state, state.f);
    buttons[0].click();
    assert.deepEqual(sent, [{ f: 'coin-purse', op: 'heal' }]);

    const texts = [];
    drawHud(makeCtx(texts), state);
    assert.ok(texts.some(t => t.includes('12')));
    assert.ok(texts.some(t => t.includes('5')));

    panel({ id: 1, inGame: true, W: 800, H: 400 });
    buttons[0].click();
    assert.equal(sent.length, 1);
  } finally {
    if (oldDoc === undefined) delete globalThis.document;
    else globalThis.document = oldDoc;
  }
});
