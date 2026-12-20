// P2-B-2b: boss-segments shared bus wrapper + client HUD feature.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import feature, { SEGMENTS, snapshot, segmentsOf } from '../shared/features/boss-segments.js';
import client from '../public/js/features/boss-segments.js';
import { busEmit } from '../shared/event-bus.js';

function boss(over = {}) {
  return { id: 7, boss: true, wild: true, dead: false, hp: 100, mh: 100, x: 500, y: 300, name: 'Boss', ...over };
}

function mkWorld(players, withSpawn = true) {
  const orbs = [];
  const w = { time: 0, players: new Map(players.map(p => [p.id, p])), fx: [] };
  if (withSpawn)
    w.spawnOrb = (k, x, y) => {
      orbs.push({ k, x, y });
    };
  return { w, orbs };
}

function hit(w, q, v, a = 1) {
  return busEmit(w, 'dmg', { a, q, v, e: 1, c: 0 });
}

test('shared feature shape, clean init and empty snapshot', () => {
  assert.equal(feature.id, 'boss-segments');
  assert.equal(feature.on, true);
  assert.equal(typeof feature.init, 'function');
  assert.equal(typeof feature.snapshot, 'function');
  assert.equal(typeof segmentsOf, 'function');
  assert.equal(SEGMENTS, 4);
  const { w } = mkWorld([boss()]);
  const keys = Object.keys(w).sort();
  assert.equal(feature.init(w), undefined);
  assert.deepEqual(Object.keys(w).sort(), keys);
  assert.equal(snapshot(w), undefined);
  assert.equal(segmentsOf(w, 7), null);
  assert.equal(segmentsOf(null, 7), null);
});

test('threshold crossings fire once in order with feed lines and deterministic orbs', () => {
  const { w, orbs } = mkWorld([boss()]);
  let draws = 0;
  w.rand = () => {
    draws++;
    return 0.5;
  };
  feature.init(w);
  const keys = Object.keys(w).sort();

  hit(w, 7, 20);
  assert.equal(w.fx.length, 0);
  assert.equal(orbs.length, 0);
  assert.deepEqual(snapshot(w).b['7'], [4, 80, 0]);

  hit(w, 7, 5);
  assert.deepEqual(snapshot(w).b['7'], [3, 75, 1]);
  assert.deepEqual(w.fx[0], { k: 'feed', s: 'Boss segment broken! 3 left.' });
  hit(w, 7, 25);
  assert.deepEqual(snapshot(w).b['7'], [2, 50, 2]);
  hit(w, 7, 25);
  assert.deepEqual(snapshot(w).b['7'], [1, 25, 3]);
  hit(w, 7, 25);
  assert.deepEqual(snapshot(w).b['7'], [0, 0, 4]);

  assert.deepEqual(
    w.fx.map(f => f.s),
    ['Boss segment broken! 3 left.', 'Boss segment broken! 2 left.', 'Boss segment broken! 1 left.', 'Boss segment broken! 0 left.'],
  );
  assert.deepEqual(orbs, [
    { k: 'rare-candy', x: 500, y: 300 },
    { k: 'rare-candy', x: 524, y: 300 },
    { k: 'rare-candy', x: 548, y: 300 },
    { k: 'rare-candy', x: 572, y: 300 },
  ]);

  // Overkill and non-positive / non-finite values never add breaks or payouts.
  hit(w, 7, 500);
  hit(w, 7, 0);
  hit(w, 7, -10);
  hit(w, 7, NaN);
  hit(w, 7, Infinity);
  assert.equal(w.fx.length, 4);
  assert.equal(orbs.length, 4);
  assert.deepEqual(snapshot(w).b['7'], [0, 0, 4]);

  const seg = segmentsOf(w, 7);
  assert.equal(Object.isFrozen(seg), true);
  assert.deepEqual(seg, [0, 0, 4]);
  assert.equal(seg.dealt, 100);
  assert.equal(seg.max, 100);
  assert.throws(() => {
    seg[0] = 9;
  }, TypeError);
  assert.equal(draws, 0);
  assert.deepEqual(Object.keys(w).sort(), keys);
});

test('non-boss targets, dead bosses and invalid health never enter the ledger', () => {
  const players = [
    { id: 2, boss: false, wild: true, dead: false, hp: 80, mh: 80, x: 10, y: 20, name: 'Rat' },
    { id: 3, boss: true, wild: true, dead: true, hp: 0, mh: 100, x: 10, y: 20, name: 'Dead' },
    { id: 4, boss: true, wild: true, dead: false, hp: 0, mh: 0, x: 10, y: 20, name: 'Bad' },
    { id: 5, boss: true, wild: true, dead: false, hp: 50, mh: Infinity, x: 10, y: 20, name: 'Inf' },
    boss({ id: 6 }),
  ];
  const { w, orbs } = mkWorld(players);
  feature.init(w);
  for (const id of [2, 3, 4, 5]) hit(w, id, 50);
  hit(w, 6, 0);
  hit(w, 6, -5);
  hit(w, 6, NaN);
  assert.equal(snapshot(w), undefined);
  assert.equal(w.fx.length, 0);
  assert.equal(orbs.length, 0);
  for (const id of [2, 3, 4, 5, 6]) assert.equal(segmentsOf(w, id), null);
  busEmit(w, 'ko', { id: 2, by: 1, wild: true, boss: false, sp: 1 });
  assert.equal(snapshot(w), undefined);
});

test('ko removes the row, counts an unbroken final segment and never double pays', () => {
  const { w, orbs } = mkWorld([boss()]);
  feature.init(w);
  hit(w, 7, 50);
  assert.equal(w.fx.length, 2);
  assert.equal(orbs.length, 2);

  const ko = { id: 7, by: 1, wild: true, boss: true, sp: 1 };
  busEmit(w, 'ko', ko);
  assert.equal(snapshot(w), undefined);
  assert.equal(segmentsOf(w, 7), null);
  assert.equal(w.fx.length, 4);
  assert.deepEqual(
    orbs.map(o => o.x),
    [500, 524, 548, 572],
  );

  busEmit(w, 'ko', ko);
  busEmit(w, 'ko', ko);
  assert.equal(w.fx.length, 4);
  assert.equal(orbs.length, 4);

  // Fully broken before death: ko only removes the row.
  const full = mkWorld([boss({ id: 8 })]);
  feature.init(full.w);
  hit(full.w, 8, 999);
  assert.equal(full.w.fx.length, 4);
  assert.equal(full.orbs.length, 4);
  busEmit(full.w, 'ko', { id: 8, by: 1, wild: true, boss: true, sp: 1 });
  assert.equal(snapshot(full.w), undefined);
  assert.equal(full.w.fx.length, 4);
  assert.equal(full.orbs.length, 4);
});

test('snapshot caps at 6 bosses sorted by numeric id and re-init clears state and hooks', () => {
  const ids = [9, 2, 7, 1, 5, 3, 4];
  const { w, orbs } = mkWorld(ids.map(id => boss({ id, x: id * 10, y: 20 })));
  feature.init(w);
  for (const id of [9, 7, 5, 3, 2, 1, 4]) hit(w, id, 25);
  const snap = snapshot(w, null);
  assert.ok(snap && snap.b);
  const keys = Object.keys(snap.b);
  assert.deepEqual(keys, ['1', '2', '3', '4', '5', '7']);
  for (const k of keys) assert.deepEqual(snap.b[k], [3, 75, 1]);
  assert.ok(JSON.stringify(snap).length <= 2048);
  assert.equal(orbs.length, 7);

  assert.equal(feature.init(w), undefined);
  assert.equal(snapshot(w), undefined);
  const beforeFx = w.fx.length;
  hit(w, 1, 50);
  assert.equal(w.fx.length - beforeFx, 2);
  assert.deepEqual(Object.keys(snapshot(w).b), ['1']);
  assert.deepEqual(snapshot(w).b['1'], [2, 50, 2]);
});

test('missing spawnOrb keeps feed lines and does not throw', () => {
  const { w } = mkWorld([boss()], false);
  assert.equal(typeof w.spawnOrb, 'undefined');
  feature.init(w);
  assert.doesNotThrow(() => hit(w, 7, 100));
  assert.equal(w.fx.length, 4);
  assert.deepEqual(snapshot(w).b['7'], [0, 0, 4]);
});

test('client contract: no keys/send, null-safe hooks, HUD segments and panel root', () => {
  assert.equal(client.id, 'boss-segments');
  assert.equal(client.on, true);
  for (const h of ['onSnapshot', 'drawHud', 'panel']) assert.equal(typeof client[h], 'function');
  assert.equal('keys' in client, false);
  const src = fs.readFileSync(new URL('../public/js/features/boss-segments.js', import.meta.url), 'utf8');
  assert.equal(src.includes('state.send'), false);
  assert.doesNotThrow(() => client.onSnapshot(null, null));
  assert.doesNotThrow(() => client.onSnapshot({}, null));
  assert.doesNotThrow(() => client.drawHud(null, null));
  assert.doesNotThrow(() => client.drawHud({ canvas: { width: 0, height: 0 } }, {}));

  const state = {
    id: 1,
    snap: {
      t: 1,
      p: [
        { id: 1, x: 100, y: 100, n: 'Me' },
        { id: 7, x: 500, y: 300, n: 'Boss', b: 1, d: 0 },
      ],
    },
    f: { 'boss-segments': { b: { 7: [2, 50, 2] } } },
  };
  client.onSnapshot(state, state.f);
  const texts = [];
  const rects = [];
  const ctx = {
    canvas: { width: 640, height: 480 },
    save() {},
    restore() {},
    fillRect(x, y, w, h) {
      rects.push([x, y, w, h]);
    },
    strokeRect() {},
    fillText(s) {
      texts.push(String(s));
    },
  };
  client.drawHud(ctx, state);
  assert.deepEqual(
    texts.filter(t => t.startsWith('SEG ')),
    ['SEG 1', 'SEG 2', 'SEG 3', 'SEG 4'],
  );
  assert.ok(texts.some(t => t.includes('Boss') && t.includes('50%')));
  assert.ok(rects.length >= 4);

  const emptyTexts = [];
  const ctx2 = {
    canvas: { width: 640, height: 480 },
    save() {},
    restore() {},
    fillRect() {},
    fillText(s) {
      emptyTexts.push(s);
    },
  };
  client.onSnapshot({ id: 1, snap: { p: [] }, f: {} }, null);
  client.drawHud(ctx2, { id: 1, snap: { p: [] }, f: {} });
  assert.equal(emptyTexts.length, 0);

  // Four bosses: only the nearest survives the <=3 cap.
  const rows = [{ id: 1, x: 0, y: 0, n: 'Me' }];
  const b = {};
  for (const [id, x] of [
    [11, 900],
    [12, 300],
    [13, 50],
    [14, 700],
  ]) {
    rows.push({ id, x, y: 0, n: 'B' + id, b: 1, d: 0 });
    b[id] = [1, 25, 3];
  }
  const many = { id: 1, snap: { p: rows }, f: { 'boss-segments': { b } } };
  const manyTexts = [];
  const ctx3 = {
    canvas: { width: 640, height: 480 },
    save() {},
    restore() {},
    fillRect() {},
    strokeRect() {},
    fillText(s) {
      manyTexts.push(String(s));
    },
  };
  client.drawHud(ctx3, many);
  assert.deepEqual(
    manyTexts.filter(t => t.startsWith('SEG ')),
    ['SEG 1', 'SEG 2', 'SEG 3', 'SEG 4'],
  );
  assert.ok(manyTexts.some(t => t.includes('B13')));

  // Panel root contract with a minimal fake DOM.
  const mkEl = tag => ({
    tagName: tag.toUpperCase(),
    id: '',
    children: [],
    parentNode: null,
    attrs: {},
    style: {},
    textContent: '',
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    },
    appendChild(c) {
      this.children.push(c);
      c.parentNode = this;
      return c;
    },
    remove() {
      if (this.parentNode) {
        this.parentNode.children = this.parentNode.children.filter(x => x !== this);
        this.parentNode = null;
      }
    },
  });
  const hud = mkEl('div');
  hud.id = 'hud';
  const doc = {
    getElementById(id) {
      if (id === 'hud') return hud;
      return hud.children.find(c => c.id === id) || null;
    },
    createElement(tag) {
      return mkEl(tag);
    },
  };
  const prevDoc = globalThis.document;
  globalThis.document = doc;
  try {
    const el = client.panel(state);
    assert.ok(el);
    assert.equal(el.id, 'feat-boss-segments');
    assert.equal(el.parentNode, hud);
    assert.equal(el.getAttribute('data-feat-overlay'), '1');
    assert.equal(hud.children.includes(el), true);
    assert.ok(el.textContent.includes('Boss') && el.textContent.includes('2/4'));
    const gone = client.panel({ id: 1, snap: { p: [] }, f: { 'boss-segments': { b: {} } } });
    assert.equal(gone, null);
    assert.equal(hud.children.length, 0);
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});
