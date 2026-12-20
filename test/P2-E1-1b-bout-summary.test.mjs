import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as bs from '../shared/features/bout-summary.js';
import client from '../public/js/features/bout-summary.js';

function mkWorld(t = 100) {
  const players = new Map([
    [1, { id: 1, name: 'Ash' }],
    [2, { id: 2, name: 'Gary' }],
    [3, { id: 3, name: 'Bot', bot: true }],
  ]);
  return { time: t, players };
}

test('shared accumulates dmg/hits/se/ko, duration and MVP', () => {
  const w = mkWorld();
  bs.init(w);
  const p1 = w.players.get(1);
  bs.onEvent(w, { k: 'dmg', id: 2, by: 1, v: 30, e: 2 });
  bs.onEvent(w, { k: 'dmg', id: 3, by: 1, v: 20, e: 1 });
  bs.onEvent(w, { k: 'txt', id: 1, s: 'x' });
  bs.onEvent(w, { k: 'dmg', id: 2, by: 1, v: NaN, e: 2 });
  bs.onEvent(w, { k: 'dmg', id: 2, by: 3, v: 99, e: 2 });
  let s = bs.snapshot(w, p1);
  assert.equal(s.d, 0);
  assert.equal(s.t, 0);
  assert.equal(s.m, 1);
  assert.deepEqual(s.r, [[1, 'Ash', 50, 0, 2, 1, 50]]);
  w.time = 112.6;
  bs.onEvent(w, { k: 'ko', id: 2, by: 1, w: 0, b: 0, sp: 1 });
  s = bs.snapshot(w, p1);
  assert.equal(s.t, 13);
  assert.deepEqual(s.r[0], [1, 'Ash', 50, 1, 2, 1, 90]);
  assert.equal(s.r.length, 2);
  bs.onEvent(w, { k: 'duelEnd', id: 1, by: 2 });
  s = bs.snapshot(w, p1);
  assert.equal(s.d, 1);
  assert.equal(s.t, 13);
  assert.ok(JSON.stringify(s).length < 1024);
});

test('MVP ties break on lowest pid and win/self-ko finish bouts', () => {
  const w = mkWorld(50);
  bs.init(w);
  bs.onEvent(w, { k: 'dmg', id: 2, by: 1, v: 50, e: 1 });
  bs.onEvent(w, { k: 'dmg', id: 1, by: 2, v: 90, e: 2 });
  bs.onEvent(w, { k: 'ko', id: 3, by: 1, w: 1, b: 0, sp: 1 });
  bs.onEvent(w, { k: 'win', id: 1 });
  const p1 = w.players.get(1);
  let s = bs.snapshot(w, p1);
  assert.equal(s.d, 1);
  assert.equal(s.r[0][0], 1);
  assert.equal(s.r[0][6], 90);
  assert.equal(s.r[1][0], 2);
  assert.equal(s.r[1][5], 1);
  assert.equal(s.m, 1);
  const w2 = mkWorld(10);
  bs.init(w2);
  bs.onEvent(w2, { k: 'dmg', id: 2, by: 2, v: 10, e: 1 });
  bs.onEvent(w2, { k: 'ko', id: 2, by: 0, sp: 1 });
  s = bs.snapshot(w2, w2.players.get(2));
  assert.equal(s.d, 1);
  assert.equal(s.t, 0);
  assert.equal(s.m, 2);
});

test('contributors cap at 8, dismiss/clear and reset work', () => {
  const players = new Map();
  for (let i = 1; i <= 10; i++) players.set(i, { id: i, name: 'P' + i });
  const w = { time: 5, players };
  bs.init(w);
  for (let i = 1; i <= 10; i++) bs.onEvent(w, { k: 'dmg', id: 1, by: i, v: 10, e: 1 });
  let s = bs.snapshot(w, players.get(1));
  assert.equal(s.r.length, 8);
  assert.deepEqual(
    s.r.map(r => r[0]),
    [1, 2, 3, 4, 5, 6, 7, 8],
  );
  bs.onEvent(w, { k: 'duelEnd', id: 1, by: 2 });
  assert.equal(bs.snapshot(w, players.get(1)).d, 1);
  assert.equal(bs.summaryOf(w, 3).d, 0);
  bs.input(w, { id: 1 }, { op: 'dismiss' });
  assert.equal(bs.snapshot(w, players.get(1)).d, 1);
  bs.input(w, players.get(1), { op: 'dismiss' });
  assert.equal(bs.snapshot(w, players.get(1)), undefined);
  bs.input(w, players.get(1), { op: 'nope' });
  assert.equal(bs.resetBout(w, 3), true);
  assert.equal(bs.snapshot(w, players.get(3)), undefined);
});

test('shared module uses no Math.random or Date', () => {
  const src = readFileSync(new URL('../shared/features/bout-summary.js', import.meta.url), 'utf8');
  assert.ok(!/Math\.random|\bDate\b/.test(src));
  const w = mkWorld();
  bs.init(w);
  const orig = Math.random;
  Math.random = () => {
    throw new Error('rand');
  };
  try {
    bs.onEvent(w, { k: 'dmg', id: 2, by: 1, v: 5, e: 1 });
    assert.equal(bs.snapshot(w, w.players.get(1)).r[0][2], 5);
  } finally {
    Math.random = orig;
  }
});

function mkEl(tag) {
  return {
    tagName: tag.toUpperCase(),
    id: '',
    className: '',
    textContent: '',
    hidden: false,
    children: [],
    parentNode: null,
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
function findByTag(el, tag) {
  if (el.tagName === tag) return el;
  for (const c of el.children) {
    const hit = findByTag(c, tag);
    if (hit) return hit;
  }
  return null;
}
function mkCtx() {
  const calls = [];
  return {
    calls,
    canvas: { width: 800, height: 600 },
    fillRect(...a) {
      calls.push(['fillRect', ...a]);
    },
    strokeRect(...a) {
      calls.push(['strokeRect', ...a]);
    },
    fillText(s) {
      calls.push(['fillText', s]);
    },
    save() {},
    restore() {},
  };
}

test('client panel draws MVP/duration/table and Dismiss sends dismiss', () => {
  const hud = mkEl('div');
  globalThis.document = { createElement: mkEl, getElementById: id => (id === 'hud' ? hud : null) };
  const f = {
    d: 1,
    t: 12,
    m: 1,
    r: [
      [1, 'Ash', 50, 1, 2, 1, 90],
      [2, 'Gary', 20, 0, 1, 0, 20],
    ],
  };
  const state = {
    f: { 'bout-summary': f },
    me: { id: 1 },
    now: 5,
    sent: [],
    send(m) {
      this.sent.push(m);
    },
  };
  client.onSnapshot(state, f);
  client.panel(state);
  const root = hud.children.find(c => c.id === 'feat-bout-summary');
  assert.ok(root);
  assert.equal(root.parentNode, hud);
  assert.equal(root.hidden, false);
  assert.match(withClass(root, 'feat-bout-mvp').textContent, /MVP Ash/);
  assert.equal(withClass(root, 'feat-bout-dur').textContent, '12s');
  const tbody = findByTag(root, 'TBODY');
  assert.equal(tbody.children.length, 2);
  assert.equal(tbody.children[0].className, 'mvp');
  assert.deepEqual(
    tbody.children[0].children.map(c => c.textContent),
    ['Ash', '50', '1', '2', '1', '90'],
  );
  withClass(root, 'feat-bout-dismiss').onclick();
  assert.deepEqual(state.sent, [{ f: 'bout-summary', op: 'dismiss' }]);
  client.panel({ ...state, f: { 'bout-summary': { ...f, d: 0 } }, me: null });
  assert.equal(root.hidden, true);
});

test('client HUD draws only while done and tolerates null/missing state', () => {
  const f = { d: 1, t: 12, m: 1, r: [[1, 'Ash', 50, 1, 2, 1, 90]] };
  const ctx = mkCtx();
  client.drawHud(ctx, { f: { 'bout-summary': f }, me: null, now: 1 });
  const texts = ctx.calls.filter(c => c[0] === 'fillText').map(c => c[1]);
  assert.ok(ctx.calls.some(c => c[0] === 'fillRect'));
  assert.ok(texts.some(t => t.includes('12s')));
  assert.ok(texts.some(t => t.includes('MVP Ash')));
  const off = mkCtx();
  client.drawHud(off, { f: { 'bout-summary': { ...f, d: 0 } } });
  assert.equal(off.calls.length, 0);
  const w = mkWorld();
  bs.init(w);
  bs.onEvent(w, { k: 'dmg', id: 2, by: 1, v: 5, e: 1 });
  const frag = bs.snapshot(w, w.players.get(1));
  const before = JSON.stringify(frag);
  client.panel({ f: { 'bout-summary': { ...frag, d: 1 } }, me: null });
  assert.equal(JSON.stringify(frag), before);
  client.panel(null);
  client.panel({});
  client.drawHud(null, null);
  client.onSnapshot(null, null);
  const saved = globalThis.document;
  globalThis.document = undefined;
  assert.doesNotThrow(() => client.panel({ f: { 'bout-summary': f } }));
  globalThis.document = saved;
});
