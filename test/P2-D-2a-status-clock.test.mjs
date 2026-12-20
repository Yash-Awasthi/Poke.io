import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import mod, { CLOCK, init, playerTick, snapshot, clockOf } from '../shared/features/status-clock.js';
import clientMod, { onSnapshot, drawHud, panel } from '../public/js/features/status-clock.js';
import { COLORS } from '../public/js/tokens.js';

function player(id, extra = {}) {
  return {
    id,
    status: 'poison',
    statusT: 4,
    vx: 0,
    vy: 0,
    duel: null,
    dash: 0,
    faceT: 0,
    dead: false,
    wild: false,
    npc: false,
    bot: false,
    ...extra,
  };
}

function worldWith(players = []) {
  const map = new Map();
  for (const p of players) map.set(p.id, p);
  return { players: map, fx: [] };
}

function dtOf(world, p, dt) {
  return world.featurePass('status-clock', 'statusDt', { p, dt });
}

test('metadata and frozen clock constants', () => {
  assert.equal(mod.id, 'status-clock');
  assert.equal(mod.on, true);
  assert.equal(Object.isFrozen(CLOCK), true);
  assert.deepEqual(CLOCK, { idleSpeed: 25, rowCap: 6, activePad: 0.05 });
  assert.equal(clientMod.id, 'status-clock');
  assert.equal(clientMod.on, true);
});

test('statusDt active-time seam bounds and unchanged entity fields', () => {
  const p = player(1);
  const w = worldWith([p]);
  assert.equal(typeof w.featurePass, 'undefined');
  assert.equal(w.featurePass?.('status-clock', 'statusDt', { p, dt: 0.1 }), undefined);
  init(w);
  assert.equal(dtOf(w, p, 0.1), 0);
  p.vx = 26;
  assert.equal(dtOf(w, p, 0.1), 0.1);
  p.vx = 0;
  p.vy = -40;
  assert.equal(dtOf(w, p, 0.2), 0.2);
  p.vy = 0;
  p.dash = 0.01;
  assert.equal(dtOf(w, p, 0.1), 0.1);
  p.dash = 0;
  p.faceT = 0.01;
  assert.equal(dtOf(w, p, 0.1), 0.1);
  p.faceT = 0;
  p.duel = {};
  assert.equal(dtOf(w, p, 0.1), 0.1);
  p.duel = null;
  p.vx = 40;
  p.dead = true;
  assert.equal(dtOf(w, p, 0.1), 0);
  p.dead = false;
  p.bot = true;
  assert.equal(dtOf(w, p, 0.1), 0);
  p.bot = false;
  p.wild = true;
  assert.equal(dtOf(w, p, 0.1), 0);
  p.wild = false;
  p.npc = true;
  assert.equal(dtOf(w, p, 0.1), 0);
  assert.equal(dtOf(w, p, 0), 0);
  assert.equal(dtOf(w, p, -1), 0);
  assert.equal(dtOf(w, p, NaN), 0);
  p.npc = false;
  p.vx = 100;
  assert.equal(dtOf(w, p, 0.1), 0.1);
  p.vx = 0;
  p.status = 'burn';
  p.statusT = 2.25;
  const before = { status: p.status, statusT: p.statusT };
  dtOf(w, p, 0.1);
  playerTick(w, p, 0.1);
  snapshot(w, p);
  assert.equal(p.status, before.status);
  assert.equal(p.statusT, before.statusT);
});

test('row max captured, updated, cleared and clockOf frozen copy', () => {
  const p = player(1);
  const w = worldWith([p]);
  init(w);
  playerTick(w, p, 0.1);
  const c1 = clockOf(w, 1);
  assert.ok(c1);
  assert.equal(Object.isFrozen(c1), true);
  assert.deepEqual(c1, { status: 'poison', max: 4, active: 4 });
  try {
    c1.active = 99;
  } catch {
    // frozen copy is read-only
  }
  assert.equal(clockOf(w, 1).active, 4);
  assert.deepEqual(snapshot(w), { p: { 1: ['poison', 40, 100, 0] } });
  p.statusT = 2;
  playerTick(w, p, 0.1);
  assert.deepEqual(clockOf(w, 1), { status: 'poison', max: 4, active: 2 });
  assert.deepEqual(snapshot(w), { p: { 1: ['poison', 20, 50, 0] } });
  p.statusT = 6;
  playerTick(w, p, 0.1);
  assert.deepEqual(clockOf(w, 1), { status: 'poison', max: 6, active: 6 });
  p.status = 'burn';
  p.statusT = 3;
  playerTick(w, p, 0.1);
  assert.deepEqual(clockOf(w, 1), { status: 'burn', max: 3, active: 3 });
  p.status = null;
  playerTick(w, p, 0.1);
  assert.equal(clockOf(w, 1), null);
  assert.equal(snapshot(w), undefined);
  assert.equal(clockOf(w, 99), null);
  assert.equal(snapshot(worldWith()), undefined);
});

test('conditions are optional, safe, read-only and update row max next tick', () => {
  const p = player(1);
  const conds = [
    { id: 'burn-mark', max: 5, rem: 3 },
    { id: 'slow', max: 2, rem: 1 },
  ];
  const w = worldWith([p]);
  w.conditionsOf = () => conds;
  init(w);
  const before = JSON.stringify(conds);
  playerTick(w, p, 0.1);
  assert.equal(JSON.stringify(conds), before);
  assert.equal(clockOf(w, 1).max, 5);
  assert.deepEqual(snapshot(w, p).p['1'], ['poison', 40, 80, 2]);
  conds[0].max = 8;
  playerTick(w, p, 0.1);
  assert.equal(clockOf(w, 1).max, 8);
  w.conditionsOf = () => {
    throw new Error('condition failure');
  };
  playerTick(w, p, 0.1);
  assert.deepEqual(clockOf(w, 1), { status: 'poison', max: 8, active: 4 });
  assert.equal(snapshot(w, p).p['1'][3], 0);
  const p2 = player(2, { status: null, statusT: 0 });
  const w2 = worldWith([p2]);
  w2.conditionsOf = () => [{ id: 'marked', max: 6, rem: 2 }];
  init(w2);
  playerTick(w2, p2, 0.1);
  assert.deepEqual(snapshot(w2, p2), { p: { 2: ['marked', 20, 33, 1] } });
  w2.conditionsOf = () => [];
  playerTick(w2, p2, 0.1);
  assert.equal(snapshot(w2, p2), undefined);
});

test('snapshot cap, numeric order, truncation, clamps and size', () => {
  const ps = [10, 2, 1, 7, 3, 5, 4, 8].map(id =>
    player(id, {
      status: id === 1 ? 'abcdefghijklmnopqrstuvwxyz' : 'poison',
      statusT: id === 2 ? 200 : id === 3 ? 0 : 1,
    }),
  );
  const w = worldWith(ps);
  init(w);
  for (const p of ps) playerTick(w, p, 0.01);
  const snap = snapshot(w);
  assert.deepEqual(Object.keys(snap.p), ['1', '2', '3', '4', '5', '7']);
  assert.equal(snap.p['1'][0].length, 16);
  assert.equal(snap.p['2'][1], 999);
  assert.equal(snap.p['3'][2], 0);
  assert.ok(JSON.stringify(snap).length <= 2048);
});

test('two worlds keep isolated rows and pass handlers', () => {
  const pa = player(1, { status: 'burn', statusT: 3 });
  const pb = player(1, { status: 'freeze', statusT: 9 });
  const wa = worldWith([pa]);
  const wb = worldWith([pb]);
  init(wa);
  init(wb);
  playerTick(wa, pa, 0.1);
  playerTick(wb, pb, 0.1);
  assert.equal(snapshot(wa).p['1'][0], 'burn');
  assert.equal(snapshot(wb).p['1'][0], 'freeze');
  assert.equal(clockOf(wa, 1).max, 3);
  assert.equal(clockOf(wb, 1).max, 9);
  assert.equal(dtOf(wa, player(2, { vx: 50 }), 0.1), 0.1);
  assert.equal(dtOf(wb, player(2), 0.1), 0);
});

test('shared module uses no RNG or Date', () => {
  const src = readFileSync(new URL('../shared/features/status-clock.js', import.meta.url), 'utf8');
  assert.equal(/Math\.random/.test(src), false);
  assert.equal(/\bDate\b/.test(src), false);
});

function fakeCtx() {
  const calls = { arc: [], stroke: [], fillText: [], save: 0, restore: 0, styles: [] };
  const ctx = {
    lineWidth: 0,
    lineCap: '',
    textAlign: '',
    textBaseline: '',
    font: '',
    _strokeStyle: '',
    _fillStyle: '',
    save() {
      calls.save += 1;
    },
    restore() {
      calls.restore += 1;
    },
    beginPath() {},
    arc(x, y, r, a, b) {
      calls.arc.push([x, y, r, a, b]);
    },
    stroke() {
      calls.stroke.push(this._strokeStyle);
    },
    fillText(text) {
      calls.fillText.push(String(text));
    },
  };
  Object.defineProperty(ctx, 'strokeStyle', {
    get() {
      return this._strokeStyle;
    },
    set(v) {
      this._strokeStyle = v;
      calls.styles.push(v);
    },
  });
  Object.defineProperty(ctx, 'fillStyle', {
    get() {
      return this._fillStyle;
    },
    set(v) {
      this._fillStyle = v;
      calls.styles.push(v);
    },
  });
  return { ctx, calls };
}

function fakeEl(tag) {
  return {
    tagName: String(tag).toUpperCase(),
    id: '',
    parentNode: null,
    children: [],
    style: {},
    textContent: '',
    attrs: {},
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    },
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
  };
}

function fakeDoc() {
  const hud = fakeEl('div');
  hud.id = 'hud';
  const body = fakeEl('body');
  const find = (node, id) => {
    if (!node) return null;
    if (node.id === id) return node;
    for (const child of node.children) {
      const hit = find(child, id);
      if (hit) return hit;
    }
    return null;
  };
  return {
    body,
    createElement(tag) {
      return fakeEl(tag);
    },
    getElementById(id) {
      if (id === 'hud') return hud;
      return find(hud, id) || find(body, id);
    },
  };
}

test('client hooks are null-safe, ring draws, panel root contract holds', () => {
  for (const hook of ['onSnapshot', 'drawHud', 'panel']) assert.equal(typeof clientMod[hook], 'function');
  onSnapshot(null);
  onSnapshot({});
  drawHud(null, null);
  drawHud({}, {});
  drawHud(null, { id: 1 });
  panel(null);
  const { ctx, calls } = fakeCtx();
  let sent = 0;
  const state = {
    id: 5,
    send() {
      sent += 1;
    },
    f: { 'status-clock': { p: { 5: ['poison', 25, 63, 2] } } },
  };
  onSnapshot(state);
  drawHud(ctx, state);
  assert.ok(calls.save >= 1);
  assert.equal(calls.restore, calls.save);
  assert.ok(calls.arc.length >= 2);
  assert.ok(calls.fillText.includes('63%'));
  assert.ok(calls.fillText.includes('POISON'));
  assert.ok(calls.stroke.includes(COLORS.purple));
  assert.ok(calls.stroke.includes(COLORS.track));
  const arcs = calls.arc.length;
  drawHud(ctx, { id: 5, f: { 'status-clock': { p: {} } } });
  drawHud(ctx, { id: 5 });
  drawHud(ctx, null);
  assert.equal(calls.arc.length, arcs);
  const doc = fakeDoc();
  globalThis.document = doc;
  try {
    panel(state);
    const el = doc.getElementById('feat-status-clock');
    assert.ok(el);
    assert.equal(el.id, 'feat-status-clock');
    assert.equal(el.parentNode, doc.getElementById('hud'));
    assert.equal(el.getAttribute('data-feat-overlay'), '1');
    assert.equal(el.getAttribute('aria-live'), 'polite');
    assert.match(el.textContent, /poison/i);
    assert.match(el.textContent, /63%/);
    assert.match(el.textContent, /\+2/);
    panel({ id: 5, f: { 'status-clock': { p: { 5: ['burn', 10, 40, 0] } } } });
    assert.match(el.textContent, /burn/i);
    panel(null);
    assert.equal(el.textContent, '');
  } finally {
    delete globalThis.document;
  }
  assert.equal(sent, 0);
});
