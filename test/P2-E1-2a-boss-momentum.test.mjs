import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as bm from '../shared/features/boss-momentum.js';
import client from '../public/js/features/boss-momentum.js';

function mkWorld(t = 10) {
  const players = new Map([
    [1, { id: 1, name: 'Ash', calm: 0 }],
    [2, { id: 2, name: 'Boss', boss: true }],
    [3, { id: 3, name: 'Gary', calm: 95 }],
    [4, { id: 4, name: 'Bot', bot: true }],
    [5, { id: 5, name: 'Wild', wild: true }],
  ]);
  return { time: t, players, fx: [] };
}

test('shared boss-only hits, thresholds 2/4/6, one-time boons and fx text', () => {
  const w = mkWorld();
  bm.init(w);
  const p1 = w.players.get(1);
  const boss = w.players.get(2);
  assert.deepEqual(bm.THRESHOLDS, [2, 4, 6]);
  assert.equal(bm.WINDOW, 4);
  bm.onEvent(w, { k: 'dmg', id: 3, by: 1 });
  bm.onEvent(w, { k: 'dmg', id: 2, by: 4 });
  bm.onEvent(w, { k: 'dmg', id: 2, by: 5 });
  bm.onEvent(w, { k: 'dmg', id: 2, by: 0 });
  bm.onEvent(w, { k: 'dmg', id: 2, by: 2 });
  bm.onEvent(w, { k: 'txt', id: 1, s: 'x' });
  assert.equal(bm.momentumOf(w, 1), undefined);
  assert.equal(w.fx.length, 0);
  bm.onEvent(w, { k: 'dmg', id: 2, by: 1 });
  assert.deepEqual(bm.momentumOf(w, 1), { n: 1, tier: 0, t: 10, max: 1 });
  assert.equal(p1.shield, undefined);
  assert.equal(w.fx.length, 0);
  bm.onEvent(w, { k: 'dmg', id: 2, by: 1 });
  assert.equal(bm.momentumOf(w, 1).n, 2);
  assert.equal(bm.momentumOf(w, 1).tier, 1);
  assert.equal(p1.shield, 1);
  assert.deepEqual(w.fx, [{ k: 'txt', id: 1, s: 'Momentum tier 1!' }]);
  bm.onEvent(w, { k: 'dmg', id: 2, by: 1 });
  assert.equal(bm.momentumOf(w, 1).n, 3);
  assert.equal(bm.momentumOf(w, 1).tier, 1);
  assert.equal(p1.shield, 1);
  assert.equal(w.fx.length, 1);
  bm.onEvent(w, { k: 'dmg', id: 2, by: 1 });
  assert.equal(bm.momentumOf(w, 1).tier, 2);
  assert.equal(p1.calm, 10);
  assert.equal(w.fx.length, 2);
  assert.equal(w.fx[1].s, 'Momentum tier 2!');
  bm.onEvent(w, { k: 'dmg', id: 2, by: 1 });
  assert.equal(p1.calm, 10);
  assert.equal(w.fx.length, 2);
  bm.onEvent(w, { k: 'dmg', id: 2, by: 1 });
  assert.equal(bm.momentumOf(w, 1).n, 6);
  assert.equal(bm.momentumOf(w, 1).tier, 3);
  assert.equal(bm.momentumOf(w, 1).max, 6);
  assert.equal(p1.shield, 2);
  assert.equal(w.fx.length, 3);
  assert.equal(w.fx[2].s, 'Momentum tier 3!');
  bm.onEvent(w, { k: 'dmg', id: 2, by: 1 });
  assert.equal(bm.momentumOf(w, 1).n, 6);
  assert.equal(p1.calm, 10);
  assert.equal(w.fx.length, 3);
  for (let i = 0; i < 4; i++) bm.onEvent(w, { k: 'dmg', id: 2, by: 3 });
  assert.equal(w.players.get(3).calm, 100);
  assert.equal(boss.boss, true);
});

test('shared 4-second decay, boss/self KO and duelEnd resets, snapshot rows', () => {
  const w = mkWorld(100);
  bm.init(w);
  const p1 = w.players.get(1);
  for (let i = 0; i < 3; i++) bm.onEvent(w, { k: 'dmg', id: 2, by: 1 });
  w.time = 104;
  bm.playerTick(w, p1, 0.016);
  assert.equal(bm.momentumOf(w, 1).n, 3);
  w.time = 104.01;
  bm.playerTick(w, p1, 0.016);
  assert.deepEqual(bm.momentumOf(w, 1), { n: 0, tier: 0, t: 100, max: 3 });
  bm.playerTick(w, p1, 0.016);
  assert.equal(bm.momentumOf(w, 1).n, 0);
  let s = bm.snapshot(w, p1);
  assert.deepEqual(s, { p: [[1, 0, 0, 3, 0]] });
  assert.ok(JSON.stringify(s).length < 1024);
  w.time = 105;
  bm.onEvent(w, { k: 'dmg', id: 2, by: 1 });
  bm.onEvent(w, { k: 'dmg', id: 2, by: 1 });
  assert.equal(bm.momentumOf(w, 1).n, 2);
  bm.onEvent(w, { k: 'ko', id: 3, by: 1, b: 0 });
  assert.equal(bm.momentumOf(w, 1).n, 2);
  bm.onEvent(w, { k: 'duelEnd', id: 1, by: 3 });
  assert.equal(bm.momentumOf(w, 1).n, 0);
  assert.equal(bm.momentumOf(w, 1).tier, 0);
  assert.equal(bm.momentumOf(w, 1).max, 3);
  bm.onEvent(w, { k: 'dmg', id: 2, by: 1 });
  bm.onEvent(w, { k: 'dmg', id: 2, by: 1 });
  bm.onEvent(w, { k: 'ko', id: 2, by: 1, b: 1 });
  assert.equal(bm.momentumOf(w, 1).n, 0);
  assert.equal(bm.momentumOf(w, 1).max, 3);
  bm.onEvent(w, { k: 'dmg', id: 2, by: 1 });
  bm.onEvent(w, { k: 'dmg', id: 2, by: 1 });
  bm.onEvent(w, { k: 'ko', id: 1, by: 0, b: 0 });
  assert.equal(bm.momentumOf(w, 1).n, 0);
  assert.equal(bm.momentumOf(w, 1).tier, 0);
  const empty = mkWorld();
  bm.init(empty);
  assert.equal(bm.snapshot(empty, empty.players.get(1)), undefined);
  assert.equal(bm.snapshot(null, null), undefined);
});

test('shared snapshot sorts pids asc, skips dead players and caps at 8', () => {
  const players = new Map();
  for (let i = 1; i <= 11; i++) players.set(i, { id: i, name: 'P' + i });
  players.set(100, { id: 100, name: 'Boss', boss: true });
  const w = { time: 20, players, fx: [] };
  bm.init(w);
  for (const pid of [11, 10, 9, 8, 7, 6, 5, 4, 3, 1]) bm.onEvent(w, { k: 'dmg', id: 100, by: pid });
  players.get(3).dead = true;
  w.time = 21.2;
  const s = bm.snapshot(w, players.get(3));
  assert.deepEqual(
    s.p.map(r => r[0]),
    [1, 4, 5, 6, 7, 8, 9, 10],
  );
  assert.deepEqual(s.p[0], [1, 1, 0, 1, 3]);
  assert.ok(JSON.stringify(s).length < 1024);
});

test('shared module uses no Math.random, Date or world.rand', () => {
  const src = readFileSync(new URL('../shared/features/boss-momentum.js', import.meta.url), 'utf8');
  assert.ok(!/Math\.random|\bDate\b|world\.rand/.test(src));
  const w = mkWorld();
  bm.init(w);
  const origRand = Math.random;
  const OrigDate = globalThis.Date;
  Math.random = () => {
    throw new Error('rand');
  };
  globalThis.Date = function () {
    throw new Error('date');
  };
  try {
    bm.onEvent(w, { k: 'dmg', id: 2, by: 1 });
    bm.onEvent(w, { k: 'dmg', id: 2, by: 1 });
    bm.playerTick(w, w.players.get(1), 0.016);
    assert.equal(bm.momentumOf(w, 1).tier, 1);
    assert.equal(bm.snapshot(w, w.players.get(1)).p[0][0], 1);
  } finally {
    Math.random = origRand;
    globalThis.Date = OrigDate;
  }
});

function mkEl(tag) {
  return {
    tagName: tag.toUpperCase(),
    id: '',
    className: '',
    textContent: '',
    hidden: false,
    style: {},
    children: [],
    parentNode: null,
    attrs: {},
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
    appendChild(c) {
      c.parentNode = this;
      this.children.push(c);
      return c;
    },
    removeChild(c) {
      const i = this.children.indexOf(c);
      if (i >= 0) this.children.splice(i, 1);
      c.parentNode = null;
      return c;
    },
    get firstChild() {
      return this.children[0] || null;
    },
  };
}
function withClass(el, cls) {
  if (el.className === cls) return el;
  for (const c of el.children) {
    const hit = withClass(c, cls);
    if (hit) return hit;
  }
  return null;
}
function allText(el) {
  let out = el.textContent || '';
  for (const c of el.children) out += '|' + allText(c);
  return out;
}
function mkCtx() {
  const calls = [];
  return {
    calls,
    canvas: { width: 800, height: 600 },
    fillRect(...a) {
      calls.push({ op: 'fillRect', style: this.fillStyle, a });
    },
    strokeRect(...a) {
      calls.push({ op: 'strokeRect', style: this.strokeStyle, a });
    },
    fillText(text, ...a) {
      calls.push({ op: 'fillText', text, style: this.fillStyle, a });
    },
    save() {},
    restore() {},
  };
}

test('client HUD pips/bar and panel parity, memoisation and tolerance', () => {
  const frag = { p: [[1, 4, 2, 4, 3]] };
  const state = { f: { 'boss-momentum': frag }, me: { id: 1 }, W: 800, H: 600, now: 5 };
  const before = JSON.stringify(state);
  client.onSnapshot(state, null);
  const ctx = mkCtx();
  client.drawHud(ctx, state);
  const pips = ctx.calls.filter(c => c.op === 'fillRect' && c.a[2] === 8 && c.a[3] === 8);
  assert.equal(pips.length, 4);
  assert.ok(pips.every(c => c.style === '#f8d030'));
  const emptyPips = ctx.calls.filter(c => c.op === 'strokeRect' && c.a[2] === 7 && c.a[3] === 7);
  assert.equal(emptyPips.length, 2);
  const bars = ctx.calls.filter(c => c.op === 'fillRect' && c.a[3] === 4);
  assert.equal(bars.length, 2);
  assert.equal(bars[1].a[2], 120);
  assert.equal(bars[1].style, '#f8d030');
  assert.ok(ctx.calls.some(c => c.op === 'fillText' && c.text.includes('T2 4/6 3s')));
  const noMe = mkCtx();
  client.drawHud(noMe, { f: state.f, me: null });
  assert.equal(noMe.calls.length, 0);
  const noFrag = mkCtx();
  client.drawHud(noFrag, { me: { id: 1 } });
  assert.equal(noFrag.calls.length, 0);

  const hud = mkEl('div');
  globalThis.document = { createElement: mkEl, getElementById: id => (id === 'hud' ? hud : null) };
  client.panel(state);
  const root = hud.children.find(c => c.id === 'feat-boss-momentum');
  assert.ok(root);
  assert.equal(root.parentNode, hud);
  assert.equal(root.hidden, false);
  assert.match(withClass(root, 'bm-status').textContent, /Stacks: 4\/6 - Tier 2 - Time left: 3s - Best: 4/);
  assert.match(withClass(root, 'bm-tier').textContent, /Tier 1/);
  const text1 = allText(root);
  const kids1 = root.children.length;
  client.panel(state);
  client.panel({ ...state });
  assert.equal(root.children.length, kids1);
  assert.equal(allText(root), text1);
  assert.equal(JSON.stringify(state), before);
  client.panel({ ...state, me: null });
  assert.equal(root.hidden, true);
  assert.equal(hud.children.filter(c => c.id === 'feat-boss-momentum').length, 1);
  client.panel(null);
  client.panel({});
  client.onSnapshot(null, null);
  client.drawHud(null, null);
  const saved = globalThis.document;
  globalThis.document = undefined;
  assert.doesNotThrow(() => client.panel(state));
  globalThis.document = saved;
});
