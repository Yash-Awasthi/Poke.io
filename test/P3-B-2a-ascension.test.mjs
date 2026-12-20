import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import shared, { ASCEND, init, input, snapshot, onEvent, ascensionFor } from '../shared/features/ascension.js';
import rarity, { init as rarityInit, rarityFor, snapshot as raritySnap } from '../shared/features/rarity-tier.js';
import { hash01 } from '../shared/chunkgen.js';
import client, { TIERS, onSnapshot, drawHud, panel } from '../public/js/features/ascension.js';

function makeWorld() {
  const w = {
    players: new Map(),
    fx: [],
    over: false,
    draws: 0,
    gains: [],
    orbs: [],
    rand() {
      this.draws++;
      return 0.5;
    },
    gain(p, amt) {
      this.gains.push([p.id, amt]);
      p.exp = (p.exp || 0) + amt;
    },
    spawnOrb(k, x, y) {
      this.orbs.push([k, x, y]);
    },
  };
  return w;
}

function addHuman(w, id, extra = {}) {
  const h = { id, hp: 50, mh: 100, x: 12, y: 34, bot: false, wild: false, npc: false, dead: false, ...extra };
  w.players.set(id, h);
  return h;
}

const ko = (id, by, boss = false) => ({ k: 'ko', id, by, b: boss ? 1 : 0 });
const lvl = id => ({ k: 'lvl', id });

function grant(w, id, n) {
  for (let i = 0; i < n; i++) onEvent(w, lvl(id));
}

test('module shape and frozen ASCEND constants', () => {
  assert.equal(shared.id, 'ascension');
  assert.equal(shared.on, true);
  assert.equal(typeof shared.init, 'function');
  assert.equal(typeof shared.input, 'function');
  assert.equal(typeof shared.snapshot, 'function');
  assert.equal(typeof shared.onEvent, 'function');
  assert.equal(Object.isFrozen(ASCEND), true);
  assert.equal(Object.isFrozen(ASCEND.tiers), true);
  assert.deepEqual(ASCEND.tiers, [10, 25, 50, 100, 200]);
  assert.equal(ASCEND.maxTier, 5);
  assert.equal(ASCEND.rowCap, 6);
  assert.equal(ASCEND.orb, 'rare-candy');
});

test('ko, boss, level points, dedupe per fx object, and non-human filters', () => {
  const w = makeWorld();
  init(w);
  const h = addHuman(w, 3);
  const bot = addHuman(w, 4, { bot: true });
  const dead = addHuman(w, 5, { dead: true });
  const self = ko(3, 3);
  onEvent(w, self);
  onEvent(w, ko(9, 4));
  onEvent(w, ko(9, 5));
  assert.equal(snapshot(w), undefined);
  const e1 = ko(9, 3);
  onEvent(w, e1);
  onEvent(w, e1);
  assert.deepEqual(snapshot(w), { p: { 3: [2, 0, 0, 1, 0, 0] } });
  onEvent(w, ko(9, 3, true));
  assert.deepEqual(snapshot(w).p['3'], [8, 0, 0, 2, 0, 0]);
  onEvent(w, lvl(3));
  assert.deepEqual(snapshot(w).p['3'], [9, 0, 0, 2, 0, 1]);
  onEvent(w, lvl(4));
  onEvent(w, lvl(5));
  onEvent(w, lvl(99));
  assert.deepEqual(snapshot(w).p['3'], [9, 0, 0, 2, 0, 1]);
  assert.equal(h.bot, false);
  assert.equal(bot.id, 4);
  assert.equal(dead.dead, true);
  assert.equal(w.draws, 0);
});

test('threshold tier math at 10/25/50/100/200', () => {
  const w = makeWorld();
  init(w);
  addHuman(w, 1);
  const want = { 9: 0, 10: 1, 24: 1, 25: 2, 49: 2, 50: 3, 99: 3, 100: 4, 199: 4, 200: 5, 205: 5 };
  let prev = 0;
  for (let n = 1; n <= 205; n++) {
    onEvent(w, lvl(1));
    if (want[n] !== undefined) {
      assert.equal(ascensionFor(w, 1)[1], want[n], 'tier at ' + n + ' pts');
      if (prev !== want[n]) {
        assert.deepEqual(snapshot(w).p['1'], [n, want[n], 0, 0, 0, n]);
        prev = want[n];
      }
    }
  }
  assert.equal(ascensionFor(w, 1)[0], 205);
});

test('claim rewards per tier, mask bits, one-time, one txt each', () => {
  const w = makeWorld();
  init(w);
  const h = addHuman(w, 1);
  grant(w, 1, 200);
  assert.deepEqual(ascensionFor(w, 1), [200, 5, 0, 0, 0, 200]);
  h.hp = 50;
  const before = w.fx.length;
  input(w, h, { f: 'ascension', op: 'claim', tier: 1 });
  assert.deepEqual(w.gains, [[1, 14]]);
  assert.equal(ascensionFor(w, 1)[2], 1);
  assert.equal(ascensionFor(w, 1)[0], 200, 'points not removed on claim');
  assert.equal(w.fx.length, before + 1);
  assert.deepEqual(w.fx[w.fx.length - 1], { k: 'txt', id: 1, s: 'Ascension tier 1 claimed.' });
  input(w, h, { f: 'ascension', op: 'claim', tier: 2 });
  assert.equal(h.hp, 85);
  assert.equal(ascensionFor(w, 1)[2], 3);
  assert.equal(w.orbs.length, 0);
  input(w, h, { f: 'ascension', op: 'claim', tier: 3 });
  assert.deepEqual(w.gains[1], [1, 42]);
  assert.equal(ascensionFor(w, 1)[2], 7);
  input(w, h, { f: 'ascension', op: 'claim', tier: 4 });
  assert.equal(h.hp, 100);
  assert.deepEqual(w.orbs, [['rare-candy', 12, 34]]);
  assert.equal(ascensionFor(w, 1)[2], 15);
  input(w, h, { f: 'ascension', op: 'claim', tier: 5 });
  assert.deepEqual(w.gains[2], [1, 70]);
  assert.equal(ascensionFor(w, 1)[2], 31);
  assert.equal(w.fx.length, before + 5);
  const gains = w.gains.length;
  input(w, h, { f: 'ascension', op: 'claim', tier: 1 });
  assert.equal(w.gains.length, gains, 'claimed tier pays nothing');
  assert.equal(ascensionFor(w, 1)[2], 31);
  assert.equal(w.fx.length, before + 6, 'rejected claim pushes at most one txt');
  assert.deepEqual(w.fx[w.fx.length - 1], { k: 'txt', id: 1, s: 'Ascension tier 1 already claimed.' });
});

test('claim rejection paths: locked, invalid, unknown, non-human, dead, over', () => {
  const w = makeWorld();
  init(w);
  const h = addHuman(w, 4);
  const bot = addHuman(w, 5, { bot: true });
  input(w, h, { f: 'ascension', op: 'claim', tier: 1 });
  assert.equal(w.gains.length, 0);
  assert.equal(snapshot(w), undefined);
  assert.ok(w.fx.length <= 1);
  grant(w, 4, 25);
  const fx0 = w.fx.length;
  input(w, h, { f: 'ascension', op: 'claim', tier: 3 });
  assert.equal(w.gains.length, 0);
  assert.equal(ascensionFor(w, 4)[2], 0);
  assert.equal(w.fx.length, fx0 + 1);
  for (const bad of [0, 6, 1.5, '1', null, undefined]) {
    input(w, h, { f: 'ascension', op: 'claim', tier: bad });
  }
  input(w, h, { f: 'ascension', op: 'unknown', tier: 1 });
  input(w, h, { f: 'other', op: 'claim', tier: 1 });
  input(w, bot, { f: 'ascension', op: 'claim', tier: 1 });
  h.dead = true;
  input(w, h, { f: 'ascension', op: 'claim', tier: 1 });
  h.dead = false;
  w.over = true;
  input(w, h, { f: 'ascension', op: 'claim', tier: 1 });
  w.over = false;
  assert.equal(w.gains.length, 0);
  assert.equal(ascensionFor(w, 4)[2], 0);
  assert.equal(w.fx.length, fx0 + 1);
  input(w, h, { f: 'ascension', op: 'claim', tier: 1 });
  assert.deepEqual(w.gains, [[4, 14]]);
  input(w, h, { f: 'ascension', op: 'claim', tier: 1 });
  assert.equal(w.gains.length, 1);
  h.hp = 100;
  input(w, h, { f: 'ascension', op: 'claim', tier: 2 });
  assert.equal(h.hp, 100);
  assert.equal(w.orbs.length, 0);
  assert.equal(ascensionFor(w, 4)[2], 3);
});

test('rare sync reads rarityFor once per new rare count', () => {
  const species = { a: { base: 'a', evo: [{ to: 'b', lvl: 5 }] }, b: { base: 'b', evo: [] } };
  let seed = 1;
  while (hash01(seed, 1, 0, 'a') >= 0.06) seed++;
  const w = makeWorld();
  w.seed = seed;
  w.d = { species };
  w.formFor = sp => sp;
  w.startMoves = () => [];
  w.recalc = p => {
    p.mh = 100;
  };
  w.maxDepth = sp => (species[sp].evo.length ? 1 : 0);
  w.spawnTiered = p => p;
  rarityInit(w);
  init(w);
  addHuman(w, 1);
  const wild = { id: 'w1', sp: 'a', form: 'a', moves: [], mh: 5, lvl: 100, wild: true, bot: false, dead: false };
  w.players.set('w1', wild);
  w.spawnTiered(wild);
  assert.equal(wild.sp, 'b');
  assert.equal(rarityFor(w, 1).rares, 1);
  const rBefore = raritySnap(w);
  onEvent(w, { k: 'ko', id: 'w1', by: 1, b: 0, w: 1 });
  assert.deepEqual(snapshot(w).p['1'], [6, 0, 0, 1, 1, 0]);
  onEvent(w, { k: 'ko', id: 'w2', by: 1, b: 0, w: 1 });
  assert.deepEqual(snapshot(w).p['1'], [8, 0, 0, 2, 1, 0]);
  assert.deepEqual(rarityFor(w, 1), { pity: 0, luck: 0.06, rares: 1, n: 1 });
  assert.deepEqual(raritySnap(w), rBefore);
  assert.equal(w.draws, 0);
});

test('snapshot order, cap, undefined, isolation, reset, no own keys', () => {
  const w = makeWorld();
  const empty = makeWorld();
  init(empty);
  assert.equal(snapshot(empty), undefined);
  assert.equal(snapshot(w), undefined);
  init(w);
  for (const id of [8, 2, 7, 1, 5, 3, 6, 4]) addHuman(w, id);
  assert.equal(snapshot(w), undefined, 'no rows before any event');
  for (const id of [8, 2, 7, 1, 5, 3, 6, 4]) grant(w, id, 1);
  const snap = snapshot(w);
  assert.deepEqual(Object.keys(snap.p), ['1', '2', '3', '4', '5', '6']);
  assert.deepEqual(snap.p['1'], [1, 0, 0, 0, 0, 1]);
  assert.ok(JSON.stringify(snap).length <= 2048);
  const copy = ascensionFor(w, 7);
  assert.equal(Object.isFrozen(copy), true);
  assert.deepEqual(copy, [1, 0, 0, 0, 0, 1]);
  assert.equal(ascensionFor(w, 99), null);
  assert.equal(ascensionFor(w, null), null);
  assert.equal(snapshot(empty), undefined, 'two worlds isolated');
  assert.equal(Object.hasOwn(w, 'ascension'), false);
  assert.equal(Object.hasOwn(w.players.get(1), 'ascension'), false);
  assert.equal(Object.hasOwn(snap, 'ascension'), false);
  init(w);
  assert.equal(snapshot(w), undefined, 'init resets world state');
  assert.equal(ascensionFor(w, 1), null);
});

test('production sources use no RNG, time, storage or world.rand', () => {
  const files = ['../shared/features/ascension.js', '../public/js/features/ascension.js'];
  const banned = /Math\.random|Date\.now|new Date|\bDate\b|localStorage|sessionStorage|\bprofile\b|world\.rand/;
  for (const f of files) {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.equal(banned.test(src), false, 'banned token in ' + f);
  }
});

// ---------- client ----------

test('client module shape, onSnapshot parse and HUD guards', () => {
  assert.equal(client.id, 'ascension');
  assert.equal(client.on, true);
  assert.equal('keys' in client, false);
  assert.deepEqual(TIERS, [10, 25, 50, 100, 200]);
  const calls = [];
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    save() {},
    restore() {},
    fillRect(...a) {
      calls.push(['rect', ...a]);
    },
    strokeRect() {},
    measureText(t) {
      return { width: t.length * 7 };
    },
    fillText(t, x, y) {
      calls.push(['text', t, x, y, ctx.fillStyle]);
    },
  };
  const state = { id: 1, me: { id: 1 }, W: 800, H: 600, inGame: true, snap: { t: 1 }, f: { ascension: { p: { 1: [12, 1, 0, 1, 0, 2] } } } };
  onSnapshot(state, state.f);
  drawHud(null, state);
  drawHud(ctx, null);
  drawHud(ctx, { ...state, id: null });
  drawHud(ctx, { ...state, me: null });
  drawHud(ctx, { ...state, replay: true });
  drawHud(ctx, { ...state, menu: true });
  drawHud(ctx, { ...state, W: 0 });
  assert.equal(calls.length, 0);
  drawHud(ctx, state);
  const txt = calls.find(c => c[0] === 'text');
  assert.ok(txt);
  assert.equal(txt[1], 'ASC T1 12pt');
  assert.equal(txt[4], '#f8d030');
  assert.ok(calls.some(c => c[0] === 'rect'));
  assert.equal(ctx.font.indexOf('bold 12px') >= 0, true);
  const bads = [{ p: { 1: [0, 0, 0, 0, 0, 0] } }, { p: { 1: [12, 1, 0] } }, { p: { 1: [12, 1.5, 0, 0, 0, 0] } }, { p: { 1: [12, NaN, 0, 0, 0, 0] } }, { p: {} }, {}];
  for (const bad of bads) {
    onSnapshot({ ...state, f: { ascension: bad } }, null);
    const n = calls.length;
    drawHud(ctx, { ...state, f: { ascension: bad } });
    assert.equal(calls.length, n, 'no draw for invalid row');
  }
  onSnapshot(state, null);
  drawHud(ctx, state);
  assert.ok(
    calls.some(c => c[0] === 'text'),
    'valid row draws again after reset',
  );
});

function fakeDoc() {
  const ids = new Map();
  const doc = {
    ids,
    createElement(tag) {
      const el = {
        tagName: String(tag).toUpperCase(),
        id: '',
        style: {},
        children: [],
        attrs: {},
        listeners: {},
        hidden: false,
        disabled: false,
        textContent: '',
        parentNode: null,
        isConnected: true,
        appendChild(c) {
          c.parentNode = this;
          this.children.push(c);
          if (c.id) ids.set(c.id, c);
          return c;
        },
        setAttribute(k, v) {
          this.attrs[k] = String(v);
        },
        getAttribute(k) {
          return this.attrs[k] ?? null;
        },
        removeAttribute(k) {
          delete this.attrs[k];
        },
        addEventListener(t, fn) {
          (this.listeners[t] || (this.listeners[t] = [])).push(fn);
        },
        click() {
          for (const fn of this.listeners.click || []) fn({ preventDefault() {} });
        },
      };
      return el;
    },
    getElementById(id) {
      return ids.get(id) || null;
    },
  };
  const hud = doc.createElement('div');
  hud.id = 'hud';
  ids.set('hud', hud);
  doc.hud = hud;
  return doc;
}

test('client panel: root, ladder states, buttons, payload, throttle, overlay, no document', () => {
  const doc = fakeDoc();
  globalThis.document = doc;
  try {
    const sent = [];
    const base = {
      id: 1,
      me: { id: 1 },
      inGame: true,
      snap: { t: 5 },
      send: m => sent.push(m),
      f: { ascension: { p: { 1: [25, 2, 0, 1, 0, 2] } } },
    };
    panel({ ...base, f: undefined });
    assert.equal(doc.hud.children.length, 0, 'panel absent with no points');
    onSnapshot(base, null);
    panel(base);
    const root = doc.hud.children[0];
    assert.ok(root);
    assert.equal(root.id, 'feat-ascension');
    assert.equal(root.parentNode, doc.hud);
    assert.equal(root.hidden, false);
    assert.equal(root.children.length, 6, 'title + five ladder rows');
    const row = i => root.children[i + 1];
    assert.equal(root.children[0].textContent, 'Ascension');
    assert.equal(row(0).children[1].textContent, 'unlocked');
    assert.equal(row(0).children[2].textContent, 'Claim');
    assert.equal(row(0).children[2].disabled, false);
    assert.equal(row(1).children[1].textContent, 'unlocked');
    assert.equal(row(1).children[2].disabled, false);
    assert.equal(row(2).children[1].textContent, 'locked');
    assert.equal(row(2).children[2].disabled, true);
    row(2).children[2].click();
    assert.equal(sent.length, 0, 'locked click sends nothing');
    row(0).children[2].click();
    assert.deepEqual(sent, [{ f: 'ascension', op: 'claim', tier: 1 }]);
    row(0).children[2].click();
    assert.equal(sent.length, 1, 'duplicate click throttled within 400 ms');
    assert.deepEqual(Object.keys(sent[0]), ['f', 'op', 'tier']);
    base.snap.t = 5.5;
    row(0).children[2].click();
    assert.equal(sent.length, 2, 'throttle expires after 400 ms');
    base.f = { ascension: { p: { 1: [25, 2, 1, 1, 0, 2] } } };
    base.snap.t = 6;
    onSnapshot(base, null);
    panel(base);
    assert.equal(row(0).children[1].textContent, 'claimed');
    assert.equal(row(0).children[2].disabled, true);
    row(0).children[2].click();
    assert.equal(sent.length, 2, 'claimed click sends nothing');
    base.overlay = true;
    panel(base);
    assert.equal(root.getAttribute('data-feat-overlay'), '1');
    base.overlay = false;
    panel(base);
    assert.equal(root.getAttribute('data-feat-overlay'), null);
    const off = { ...base, f: { ascension: { p: { 1: [25, 2, 2, 1, 0, 2] } } }, inGame: false };
    onSnapshot(off, null);
    panel(off);
    row(1).children[2].click();
    assert.equal(sent.length, 2, 'not in game sends nothing');
    assert.equal(row(1).children[2].disabled, true);
    const replay = { ...off, inGame: true, replay: true };
    onSnapshot(replay, null);
    panel(replay);
    row(1).children[2].click();
    assert.equal(sent.length, 2, 'replay sends nothing');
    delete globalThis.document;
    panel(base);
    assert.doesNotThrow(() => panel(null));
  } finally {
    delete globalThis.document;
  }
});
