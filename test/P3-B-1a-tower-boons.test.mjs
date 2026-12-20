import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as purse from '../shared/features/coin-purse.js';
import tower, { FEATURE_ID, TOWER, TXT_BOUGHT, TXT_POOR, TXT_MAX, TXT_TAKEN, TXT_BAD, packStacks, offersFor } from '../shared/features/tower-boons.js';
import client, { onSnapshot, panel, readRow, readOffers, readPurse, coinState, canBuy, sendBuy, unpackStacks } from '../public/js/features/tower-boons.js';
import { hash32 } from '../shared/chunkgen.js';

function makeWorld(seed = 42) {
  const w = {
    seed,
    over: false,
    fx: [],
    gained: [],
    orbs: [],
    gain(p, n) {
      w.gained.push([p.id, n]);
    },
    spawnOrb(k, x, y) {
      w.orbs.push([k, x, y]);
    },
  };
  return w;
}

function human(id, extra = {}) {
  return { id, hp: 10, mh: 100, x: 5, y: 6, duel: true, ...extra };
}

function seedForKind(kindIdx) {
  for (let seed = 0; seed < 500; seed++) {
    if (hash32(seed, 1, 0, 18) % 3 === kindIdx) return seed;
  }
  throw new Error('no seed for kind');
}

function setup(seed, id = 1) {
  const w = makeWorld(seed);
  purse.init(w);
  tower.init(w);
  const p = human(id);
  purse.playerTick(w, p, 100);
  tower.playerTick(w, p, 1);
  return { w, p };
}

test('offers are deterministic per seed and floor', () => {
  const a = setup(42);
  const b = setup(42);
  const sa = tower.snapshot(a.w);
  const sb = tower.snapshot(b.w);
  assert.deepEqual(sa.o, sb.o);
  assert.equal(sa.o.length, 3);
  const h = hash32(42, 1, 0, 18);
  assert.deepEqual(sa.o[0], [0, h % 3, TOWER.costs[(h >>> 2) % 3], TOWER.tiers[(h >>> 4) % 3]]);
  for (const offer of sa.o) {
    assert.ok(offer[1] >= 0 && offer[1] <= 2);
    assert.ok(offer[2] > 0);
    assert.ok(offer[3] >= 1 && offer[3] <= 3);
  }
  assert.deepEqual(sa.p['1'], [1, 0, 0, 0]);
  assert.deepEqual(offersFor({ seed: 42 }, 1), sa.o);
  assert.notDeepEqual(offersFor({ seed: 42 }, 2), sa.o);
  assert.deepEqual(offersFor({ seed: 42 }, 1), offersFor({ seed: 42 }, 1));
});

test('snapshot is undefined until a living human with a purse is tracked', () => {
  const w = makeWorld(7);
  tower.init(w);
  assert.equal(tower.snapshot(w), undefined);
  assert.equal(tower.snapshot(null), undefined);
  purse.init(w);
  const bot = human(2, { bot: true });
  purse.playerTick(w, bot, 100);
  tower.playerTick(w, bot, 1);
  assert.equal(tower.snapshot(w), undefined);
  const p = human(1);
  purse.playerTick(w, p, 100);
  tower.playerTick(w, p, 1);
  const s = tower.snapshot(w);
  assert.ok(s && s.p['1']);
  assert.equal(s.p['2'], undefined);
});

test('buy applies each boon kind once, reserves cost and leaves the purse untouched', () => {
  for (let kind = 0; kind < 3; kind++) {
    const { w, p } = setup(seedForKind(kind), 10 + kind);
    const beforePurse = purse.purseOf(w, p.id);
    const before = tower.snapshot(w);
    const offer = before.o[0];
    const cost = offer[2];
    const tier = offer[3];
    const fxBefore = w.fx.length;
    tower.input(w, p, { f: FEATURE_ID, op: 'buy', ix: 0 });
    assert.equal(w.fx.length, fxBefore + 1);
    assert.deepEqual(w.fx.at(-1), { k: 'txt', id: p.id, s: TXT_BOUGHT });
    const after = tower.snapshot(w);
    assert.equal(after.p[String(p.id)][1], cost);
    assert.equal(after.p[String(p.id)][2], 1);
    assert.equal(unpackStacks(after.p[String(p.id)][3])[kind], 1);
    if (kind === 0) assert.deepEqual(w.gained, [[p.id, TOWER.expBase * tier]]);
    if (kind === 1) assert.equal(p.hp, Math.min(p.mh, 10 + p.mh * TOWER.healFrac * tier));
    if (kind === 2) assert.deepEqual(w.orbs, [[TOWER.orb, 5, 6]]);
    const afterPurse = purse.purseOf(w, p.id);
    assert.equal(afterPurse.coins, beforePurse.coins);
    assert.equal(afterPurse.spent, beforePurse.spent);
    assert.equal(afterPurse.banked, beforePurse.banked);
    assert.equal(afterPurse.earned, beforePurse.earned);
    // same slot again is rejected without changing state or effects
    const snapAfter = JSON.stringify(after);
    const fxMid = w.fx.length;
    const count = kind === 0 ? w.gained.length : kind === 2 ? w.orbs.length : 0;
    tower.input(w, p, { f: FEATURE_ID, op: 'buy', ix: 0 });
    assert.equal(JSON.stringify(tower.snapshot(w)), snapAfter);
    assert.equal(w.fx.length, fxMid + 1);
    assert.equal(w.fx.at(-1).s, TXT_TAKEN);
    if (kind === 0) assert.equal(w.gained.length, count);
    if (kind === 2) assert.equal(w.orbs.length, count);
  }
});

test('bad buy inputs push one rejection line and change nothing', () => {
  const w = makeWorld(42);
  purse.init(w);
  tower.init(w);
  const p = human(3);
  tower.playerTick(w, p, 1);
  tower.input(w, p, { f: FEATURE_ID, op: 'buy', ix: 0 });
  assert.equal(tower.snapshot(w), undefined);
  assert.deepEqual(w.fx.at(-1), { k: 'txt', id: 3, s: TXT_POOR });
  const n = w.fx.length;
  tower.input(w, p, { f: FEATURE_ID, op: 'buy', ix: 9 });
  assert.equal(w.fx.at(-1).s, TXT_BAD);
  tower.input(w, p, { f: FEATURE_ID, op: 'buy', ix: -1 });
  assert.equal(w.fx.at(-1).s, TXT_BAD);
  tower.input(w, p, { f: FEATURE_ID, op: 'buy', ix: '0' });
  assert.equal(w.fx.at(-1).s, TXT_BAD);
  tower.input(w, p, { f: FEATURE_ID, op: 'buy', ix: 1.5 });
  assert.equal(w.fx.at(-1).s, TXT_BAD);
  assert.equal(w.fx.length, n + 4);
  tower.input(w, p, { f: FEATURE_ID, op: 'heal', ix: 0 });
  tower.input(w, p, { f: 'other', op: 'buy', ix: 0 });
  tower.input(w, null, { f: FEATURE_ID, op: 'buy', ix: 0 });
  assert.equal(w.fx.length, n + 4);
  // tracked row but too few coins
  const poor = makeWorld(42);
  purse.init(poor);
  tower.init(poor);
  const q = human(4);
  purse.playerTick(poor, q, 10);
  tower.playerTick(poor, q, 1);
  const before = JSON.stringify(tower.snapshot(poor));
  tower.input(poor, q, { f: FEATURE_ID, op: 'buy', ix: 0 });
  assert.equal(JSON.stringify(tower.snapshot(poor)), before);
  assert.equal(poor.fx.at(-1).s, TXT_POOR);
});

test('floor advances on hostile KO and duelEnd once per fx, keeping stacks', () => {
  const w = makeWorld(42);
  purse.init(w);
  tower.init(w);
  const p = human(1);
  const mate = human(2);
  purse.playerTick(w, p, 100);
  purse.playerTick(w, mate, 100);
  tower.playerTick(w, p, 1);
  tower.playerTick(w, mate, 1);
  tower.input(w, p, { f: FEATURE_ID, op: 'buy', ix: 0 });
  const packed = tower.snapshot(w).p['1'][3];
  assert.equal(tower.snapshot(w).p['1'][2], 1);
  tower.onEvent(w, { k: 'ko', id: 1, by: 1 });
  assert.equal(tower.snapshot(w).p['1'][0], 1);
  tower.onEvent(w, { k: 'ko', id: 2, by: 1 });
  assert.equal(tower.snapshot(w).p['1'][0], 1);
  tower.onEvent(w, { k: 'hit', id: 999, by: 1 });
  assert.equal(tower.snapshot(w).p['1'][0], 1);
  const ko = { k: 'ko', id: 999, by: 1 };
  tower.onEvent(w, ko);
  let s = tower.snapshot(w);
  assert.equal(s.p['1'][0], 2);
  assert.equal(s.p['1'][2], 0);
  assert.equal(s.p['1'][3], packed);
  assert.equal(w.fx.at(-1).s, 'Floor 2 reached.');
  const fxCount = w.fx.length;
  tower.onEvent(w, ko);
  assert.equal(tower.snapshot(w).p['1'][0], 2);
  assert.equal(w.fx.length, fxCount);
  const de = { k: 'duelEnd', winner: 1, id: 999 };
  tower.onEvent(w, de);
  assert.equal(tower.snapshot(w).p['1'][0], 3);
  assert.equal(w.fx.at(-1).s, 'Floor 3 reached.');
  p.dead = true;
  tower.playerTick(w, p, 1);
  tower.onEvent(w, { k: 'ko', id: 998, by: 1 });
  assert.equal(tower.snapshot(w).p['1'][0], 3);
  p.dead = false;
  tower.playerTick(w, p, 1);
  tower.onEvent(w, { k: 'ko', id: 998, by: 1 });
  assert.equal(tower.snapshot(w).p['1'][0], 4);
});

test('a kind reaching max stacks refuses further buys', () => {
  const w = makeWorld(42);
  purse.init(w);
  tower.init(w);
  const p = human(1);
  for (let i = 0; i < 12; i++) purse.playerTick(w, p, 1000);
  assert.ok(purse.purseOf(w, p.id).coins > 2520);
  tower.playerTick(w, p, 1);
  let hit = false;
  for (let floor = 0; floor < 60 && !hit; floor++) {
    const offers = tower.snapshot(w).o;
    for (const offer of offers) {
      const ix = offer[0];
      const kind = offer[1];
      const s = tower.snapshot(w);
      if (unpackStacks(s.p['1'][3])[kind] >= TOWER.maxStacks) {
        const before = JSON.stringify(s);
        const fxBefore = w.fx.length;
        tower.input(w, p, { f: FEATURE_ID, op: 'buy', ix });
        assert.equal(JSON.stringify(tower.snapshot(w)), before);
        assert.equal(w.fx.length, fxBefore + 1);
        assert.equal(w.fx.at(-1).s, TXT_MAX);
        hit = true;
        break;
      }
      tower.input(w, p, { f: FEATURE_ID, op: 'buy', ix });
    }
    if (hit) break;
    tower.onEvent(w, { k: 'ko', id: 999, by: 1 });
  }
  assert.ok(hit, 'expected one boon kind to reach the stack cap');
});

test('snapshot rows are sorted numeric id ascending and capped at six', () => {
  const w = makeWorld(42);
  purse.init(w);
  tower.init(w);
  for (const id of [8, 3, 10, 1, 7, 2, 9, 4]) {
    const p = human(id);
    purse.playerTick(w, p, 100);
    tower.playerTick(w, p, 1);
  }
  const s = tower.snapshot(w);
  assert.deepEqual(Object.keys(s.p), ['1', '2', '3', '4', '7', '8']);
  assert.equal(s.o.length, 3);
  assert.equal(packStacks([5, 5, 5]), 215);
  assert.ok(JSON.stringify(s).length < 400);
});

test('shared source avoids world rand, clocks, storage and DOM; client avoids clocks', () => {
  const shared = readFileSync(new URL('../shared/features/tower-boons.js', import.meta.url), 'utf8');
  assert.equal(/Math\.random|world\.rand|\bDate\b|localStorage|document/.test(shared), false);
  const src = readFileSync(new URL('../public/js/features/tower-boons.js', import.meta.url), 'utf8');
  assert.equal(/\bDate\b|Math\.random/.test(src), false);
});

function cstate(id, extra = {}) {
  return {
    id,
    inGame: true,
    replay: false,
    menu: false,
    attract: false,
    sent: [],
    send(msg) {
      this.sent.push(msg);
    },
    f: {
      'tower-boons': {
        p: { [String(id)]: [2, 4, 1, 7] },
        o: [
          [0, 0, 6, 1],
          [1, 1, 10, 2],
          [2, 2, 14, 3],
        ],
      },
      'coin-purse': { p: { [String(id)]: [10, 2, 10, 3] } },
    },
    ...extra,
  };
}

test('client parses fragment, purse and offers read-only', () => {
  const s = cstate(101);
  const snap = JSON.stringify(s.f);
  assert.deepEqual(readRow(s), [2, 4, 1, 7]);
  assert.deepEqual(unpackStacks(7), [1, 1, 0]);
  assert.deepEqual(readPurse(s), [10, 2, 10, 3]);
  assert.deepEqual(coinState(s), { coins: 10, reserved: 4, available: 6 });
  assert.deepEqual(readOffers(s), [
    [0, 0, 6, 1],
    [1, 1, 10, 2],
    [2, 2, 14, 3],
  ]);
  assert.equal(canBuy(s, 0), true);
  assert.equal(canBuy(s, 1), false);
  assert.equal(canBuy(s, 2), false);
  assert.equal(canBuy(s, 9), false);
  assert.equal(JSON.stringify(s.f), snap);
  assert.equal(readRow(null), null);
  assert.equal(readRow({}), null);
  assert.equal(readPurse(null), null);
  assert.deepEqual(readOffers({ f: {} }), []);
  assert.ok(Array.isArray(clipOffers(s)));
});

function clipOffers(s) {
  return readOffers({ f: { 'tower-boons': { o: [[9, 0, 6, 1], [0, 5, 6, 1], [1, 1, 0, 1], 'x'] } } });
}

test('client sends the exact buy payload once per signature and honors guards', () => {
  const s = cstate(102);
  assert.equal(sendBuy(s, 0), true);
  assert.deepEqual(s.sent, [{ f: 'tower-boons', op: 'buy', ix: 0 }]);
  assert.equal(sendBuy(s, 0), false);
  assert.equal(s.sent.length, 1);
  s.f['tower-boons'].p['102'][1] = 0;
  assert.equal(sendBuy(s, 0), true);
  assert.equal(s.sent.length, 2);
  s.f['tower-boons'].p['102'][1] = 0;
  s.f['coin-purse'].p['102'][0] = 30;
  assert.equal(sendBuy(s, 1), true);
  assert.deepEqual(s.sent.at(-1), { f: 'tower-boons', op: 'buy', ix: 1 });
  const variants = [
    ['ingame', { inGame: false }],
    ['replay', { replay: true }],
    ['menu', { menu: true }],
    ['attract', { attract: true }],
    ['send', { send: null }],
  ];
  variants.forEach(([name, patch], i) => {
    const b = cstate(110 + i, patch);
    assert.equal(sendBuy(b, 0), false, name);
    assert.equal(b.sent.length, 0, name);
  });
  const poor = cstate(120);
  poor.f['coin-purse'].p['120'] = [5, 0, 5, 0];
  assert.equal(sendBuy(poor, 0), false);
  assert.equal(poor.sent.length, 0);
  assert.equal(sendBuy(poor, 9), false);
});

test('panel and onSnapshot are null-safe without a document and expose no keys', () => {
  assert.doesNotThrow(() => onSnapshot(null, null));
  assert.doesNotThrow(() => panel(null));
  assert.doesNotThrow(() => panel({}));
  assert.doesNotThrow(() => panel(cstate(130)));
  assert.equal(client.keys, undefined);
  assert.equal(client.id, 'tower-boons');
  assert.equal(client.on, true);
});

class FakeEl {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.id = '';
    this.style = {};
    this.children = [];
    this.attrs = {};
    this.handlers = {};
    this.textContent = '';
    this.disabled = false;
    this.isConnected = true;
    this.type = '';
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
  }
  appendChild(c) {
    this.children.push(c);
    c.parent = this;
    return c;
  }
  addEventListener(k, fn) {
    (this.handlers[k] ||= []).push(fn);
  }
  click() {
    for (const fn of this.handlers.click || []) fn({ preventDefault() {} });
  }
}

function fakeDoc() {
  const hud = new FakeEl('div');
  hud.id = 'hud';
  return {
    hud,
    createElement(tag) {
      return new FakeEl(tag);
    },
    getElementById(id) {
      return id === 'hud' ? hud : null;
    },
    body: hud,
  };
}

function buttonsIn(el, out = []) {
  for (const c of el.children || []) {
    if (c.tagName === 'BUTTON') out.push(c);
    buttonsIn(c, out);
  }
  return out;
}

test('panel mounts the dock root with real Buy buttons and guarded clicks', () => {
  const doc = fakeDoc();
  globalThis.document = doc;
  try {
    const s = cstate(140);
    panel(s);
    const root = doc.hud.children.find(c => c.id === 'feat-tower-boons');
    assert.ok(root);
    assert.equal(root.parent, doc.hud);
    assert.equal(root.attrs['data-feat-overlay'], '1');
    const buttons = buttonsIn(root);
    assert.equal(buttons.length, 3);
    assert.equal(buttons[0].disabled, false);
    assert.equal(buttons[1].disabled, true);
    assert.equal(buttons[2].disabled, true);
    buttons[0].click();
    assert.deepEqual(s.sent, [{ f: 'tower-boons', op: 'buy', ix: 0 }]);
    buttons[0].click();
    assert.equal(s.sent.length, 1);
    s.f['tower-boons'].p['140'][1] = 0;
    s.f['coin-purse'].p['140'][0] = 12;
    panel(s);
    const summary = root.children.find(c => c.id === 'feat-tower-boons-summary');
    assert.match(summary.textContent, /Floor 2/);
    assert.match(summary.textContent, /Coins 12\/12/);
    assert.match(summary.textContent, /EXP 1 Heal 1 Orb 0/);
    assert.equal(buttons[0].disabled, false);
    assert.equal(buttons[1].disabled, false);
    assert.equal(buttons[2].disabled, true);
    panel({ ...s, inGame: false });
    assert.equal(root.style.display, 'none');
    assert.equal(canBuy({ ...s, inGame: false }, 1), false);
    panel({ ...s, menu: true });
    assert.equal(root.style.display, 'none');
    panel(null);
    assert.equal(root.style.display, 'none');
  } finally {
    delete globalThis.document;
  }
});
