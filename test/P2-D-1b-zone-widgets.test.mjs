import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import feature, { WIDGETS, init, tick, input, snapshot, widgetsAt } from '../shared/features/zone-widgets.js';
import client from '../public/js/features/zone-widgets.js';
import { busEmit, busListenerCount } from '../shared/event-bus.js';

function mkPlayer(id, x = 100, y = 100, team = 1) {
  return { id, team, x, y, bot: false, npc: false, dead: false };
}

function mkWorld(extra = {}) {
  return { players: new Map(), teamsOn: false, time: 0, fx: [], ...extra };
}

function addPlayer(world, p) {
  world.players.set(p.id, p);
  return p;
}

function place(world, p, kind, mod = {}) {
  input(world, p, { f: 'zone-widgets', op: 'place', kind, ...mod });
}

test('zone-widgets config is frozen and init registers one early dmg listener without world keys', () => {
  assert.equal(feature.id, 'zone-widgets');
  assert.equal(feature.on, true);
  assert.equal(Object.isFrozen(WIDGETS), true);
  assert.deepEqual(WIDGETS.smoke, { r: 90, t: 6, mul: 0.65 });
  assert.deepEqual(WIDGETS.screen, { r: 100, t: 8, mul: 0.5 });
  assert.deepEqual(WIDGETS.sub, { r: 70, t: 10, hits: 1 });
  assert.deepEqual(WIDGETS.protect, { r: 80, t: 2, hits: 1 });
  assert.equal(WIDGETS.max, 12);
  assert.equal(WIDGETS.cd, 6);
  assert.equal(WIDGETS.rowCap, 6);
  const world = mkWorld();
  const before = Reflect.ownKeys(world).slice();
  init(world);
  init(world);
  assert.equal(busListenerCount(world, 'dmg'), 1);
  assert.deepEqual(Reflect.ownKeys(world), before);
});

test('placement creates snapshot row and ready text, clones to 60 tenths cooldown', () => {
  const world = mkWorld();
  const p = addPlayer(world, mkPlayer(1));
  place(world, p, 'smoke');
  assert.equal(world.fx.length, 1);
  assert.deepEqual(world.fx[0], { k: 'txt', id: 1, s: 'Smoke ready.' });
  const snap = snapshot(world, p);
  assert.deepEqual(snap, { z: [[1, 0, 100, 100, 90, 60]], p: { 1: 60 } });
  assert.ok(JSON.stringify(snap).length <= 2048);
});

test('placement clamps within 220px of player and inside world.inZone', () => {
  const world = mkWorld();
  const p = addPlayer(world, mkPlayer(1, 100, 100));
  place(world, p, 'smoke', { x: 1000, y: 100 });
  assert.equal(snapshot(world, p).z[0][2], 320);

  const zWorld = mkWorld({ inZone: { x: 0, y: 0, r: 100 } });
  const zp = addPlayer(zWorld, mkPlayer(2, 90, 0));
  place(zWorld, zp, 'screen', { x: 1000, y: 0 });
  assert.equal(snapshot(zWorld, zp).z[0][2], 100);
  assert.equal(snapshot(zWorld, zp).z[0][3], 0);
});

test('smoke/screen relay reduced non-mutating damage for matching side only', () => {
  const world = mkWorld({ teamsOn: true });
  const owner = addPlayer(world, mkPlayer(1, 100, 100, 7));
  const ally = addPlayer(world, mkPlayer(2, 145, 100, 7)); // dist 45 / r 90 -> factor .65 + .075 = .725
  addPlayer(world, mkPlayer(3, 145, 100, 8));
  const farAlly = addPlayer(world, mkPlayer(4, 250, 100, 7));
  init(world);
  place(world, owner, 'smoke');
  const original = Object.freeze({ a: 9, q: ally.id, v: 100, e: 4, c: 2, tr: 'keep' });
  const res = busEmit(world, 'dmg', original);
  assert.equal(res.vetoed, false);
  assert.notEqual(res.payload, original);
  assert.equal(res.payload.v, 72);
  assert.equal(res.payload.tr, 'keep');
  assert.equal(res.payload.a, 9);
  assert.equal(original.v, 100);
  const outsider = { a: 9, q: 3, v: 100, e: 4, c: 2 };
  const outRes = busEmit(world, 'dmg', outsider);
  assert.equal(outRes.payload, outsider);
  assert.equal(outRes.payload.v, 100);
  const far = { a: 9, q: farAlly.id, v: 100, e: 4, c: 2 };
  const farRes = busEmit(world, 'dmg', far);
  assert.equal(farRes.payload, far);
  assert.equal(farRes.payload.v, 100);
});

test('out-of-zone target and empty world relay nothing', () => {
  const empty = mkWorld();
  init(empty);
  const p = addPlayer(empty, mkPlayer(1));
  const payload = { a: 1, q: 1, v: 40, e: 1, c: 1 };
  assert.equal(busEmit(empty, 'dmg', payload).payload, payload);
  place(empty, p, 'smoke', { x: 200, y: 100 });
  const payload2 = { a: 1, q: 1, v: 40, e: 1, c: 1 };
  assert.equal(busEmit(empty, 'dmg', payload2).payload, payload2);
});

test('sub/protect absorb one hit then vanish', () => {
  const world = mkWorld({ teamsOn: true });
  const owner = addPlayer(world, mkPlayer(1, 100, 100, 2));
  const ally = addPlayer(world, mkPlayer(2, 120, 100, 2));
  init(world);
  place(world, owner, 'sub');
  assert.equal(widgetsAt(world, 120, 100).length, 1);
  const first = busEmit(world, 'dmg', { a: 1, q: ally.id, v: 80, e: 2, c: 1 });
  assert.equal(first.payload.v, 0);
  assert.equal(first.payload.a, 1);
  assert.equal(widgetsAt(world, 120, 100).length, 0);
  assert.equal(snapshot(world, owner).z.length, 0);
  const second = { a: 1, q: ally.id, v: 80, e: 2, c: 1 };
  assert.equal(busEmit(world, 'dmg', second).payload, second);
});

test('protect also absorbs one hit, tick expires timers, cooldown gates and later clears', () => {
  const world = mkWorld();
  const p = addPlayer(world, mkPlayer(1));
  init(world);
  place(world, p, 'protect'); // t 2, cd 6
  assert.equal(snapshot(world, p).z[0][5], 20);
  assert.equal(widgetsAt(world, 100, 100)[0].kind, 'protect');
  place(world, p, 'smoke');
  assert.equal(snapshot(world, p).z.length, 1);
  tick(world, 2.1);
  assert.equal(widgetsAt(world, 100, 100).length, 0);
  world.time = 3;
  place(world, p, 'smoke');
  assert.equal(snapshot(world, p).z.length, 0);
  assert.match(world.fx.at(-1).s, /cool/i);
  world.time = 6;
  place(world, p, 'smoke');
  assert.equal(snapshot(world, p).z.length, 1);
  assert.equal(world.fx.at(-1).s, 'Smoke ready.');
});

test('cap holds at 12 active zones and snapshot sorts/caps rows and players under 2KB', () => {
  const world = mkWorld();
  init(world);
  for (let i = 1; i <= 13; i++) {
    const p = addPlayer(world, mkPlayer(i, 100 + i, 100));
    place(world, p, 'smoke');
  }
  const snap = snapshot(world, null);
  assert.equal(snap.z.length, 12);
  assert.deepEqual(
    snap.z.map(r => r[0]),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  );
  assert.deepEqual(Object.keys(snap.p), ['1', '2', '3', '4', '5', '6']);
  assert.equal(snap.p['1'], 60);
  assert.ok(JSON.stringify(snap).length <= 2048);
  assert.equal(world.fx.at(-1).s, 'Widget cap reached.');
});

test('unknown/prototype kinds, non-humans and other ops are rejected without a zone', () => {
  const world = mkWorld();
  const p = addPlayer(world, mkPlayer(1));
  init(world);
  for (const kind of ['__proto__', 'constructor', 'toString', 'max', 'cd', 'rowCap', 'nope']) {
    place(world, p, kind);
    assert.equal(snapshot(world, p), undefined);
    assert.ok(world.fx.at(-1).s.length <= 40);
  }
  input(world, p, { f: 'zone-widgets', op: 'remove', kind: 'smoke' });
  input(world, p, { f: 'other', op: 'place', kind: 'smoke' });
  assert.equal(snapshot(world, p), undefined);
  const dead = addPlayer(world, mkPlayer(2, 50, 50));
  dead.dead = true;
  const bot = addPlayer(world, mkPlayer(3, 60, 60));
  bot.bot = true;
  const count = world.fx.length;
  place(world, dead, 'smoke');
  place(world, bot, 'smoke');
  assert.equal(world.fx.length, count);
  assert.equal(snapshot(world, p), undefined);
});

test('snapshot returns undefined when empty, rows only while active or cooling', () => {
  const world = mkWorld();
  init(world);
  assert.equal(snapshot(world, null), undefined);
  const p = addPlayer(world, mkPlayer(1));
  place(world, p, 'sub'); // t 10, cd 6
  world.time = 7;
  tick(world, 10.1);
  assert.equal(snapshot(world, p), undefined);
});

test('widgetsAt is frozen, two worlds are isolated, and shared file draws no RNG/Date/DOM', () => {
  const w1 = mkWorld();
  const w2 = mkWorld();
  const p1 = addPlayer(w1, mkPlayer(1));
  const p2 = addPlayer(w2, mkPlayer(1));
  init(w1);
  init(w2);
  place(w1, p1, 'smoke');
  assert.equal(widgetsAt(w1, 100, 100).length, 1);
  assert.equal(Object.isFrozen(widgetsAt(w1, 100, 100)), true);
  assert.equal(Object.isFrozen(widgetsAt(w1, 100, 100)[0]), true);
  assert.equal(Object.isFrozen(widgetsAt(w1, 900, 900)), true);
  assert.equal(widgetsAt(w2, 100, 100).length, 0);
  place(w2, p2, 'screen');
  assert.equal(snapshot(w1, p1).z[0][1], 0);
  assert.equal(snapshot(w2, p2).z[0][1], 1);
  const src = readFileSync(new URL('../shared/features/zone-widgets.js', import.meta.url), 'utf8');
  assert.equal(/Math\.random|\bDate\b|\bdocument\b|\bwindow\b/.test(src), false);
});

test('client hooks are null-safe, expose both draw hooks, and have no keys globals', () => {
  assert.equal(client.id, 'zone-widgets');
  assert.equal(client.on, true);
  assert.equal(client.keys, undefined);
  for (const hook of ['onSnapshot', 'drawWorld', 'drawUnderWorld', 'drawHud', 'panel']) {
    assert.equal(typeof client[hook], 'function');
  }
  assert.doesNotThrow(() => {
    client.onSnapshot(null);
    client.onSnapshot(null, null);
    client.drawWorld(null, null, null);
    client.drawUnderWorld(null, null, null);
    client.drawHud(null, null);
    client.panel(null);
  });
  const ops = [];
  const ctx = {
    beginPath() {
      ops.push('b');
    },
    arc() {
      ops.push('a');
    },
    fill() {
      ops.push('f');
    },
    stroke() {
      ops.push('s');
    },
    fillText() {
      ops.push('t');
    },
    save() {},
    restore() {},
  };
  const frag = { z: [[1, 0, 10, 10, 50, 30], ['bad'], null], p: { 1: 33 } };
  client.onSnapshot({ f: { 'zone-widgets': frag } });
  client.drawWorld(ctx, { x: 0, y: 0, z: 1, sx: 0, sy: 0 }, { id: 1, f: { 'zone-widgets': frag } });
  client.drawHud(ctx, { id: 1, H: 200, f: { 'zone-widgets': frag } });
  assert.ok(ops.includes('f'));
});

class FakeEl {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.id = '';
    this.children = [];
    this.parentNode = null;
    this.parentElement = null;
    this.style = { cssText: '' };
    this.attrs = {};
    this.listeners = {};
    this.textContent = '';
    this.disabled = false;
    this.type = '';
  }
  get firstChild() {
    return this.children[0] || null;
  }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    this.children.push(child);
    child.parentNode = this;
    child.parentElement = this;
    return child;
  }
  removeChild(child) {
    const i = this.children.indexOf(child);
    if (i >= 0) this.children.splice(i, 1);
    child.parentNode = null;
    child.parentElement = null;
    return child;
  }
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }
  setAttribute(name, value) {
    this.attrs[name] = String(value);
  }
  getAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
  }
  addEventListener(type, fn) {
    (this.listeners[type] ||= []).push(fn);
  }
  click() {
    if (this.disabled) return;
    for (const fn of this.listeners.click || []) fn({ target: this });
    if (typeof this.onclick === 'function') this.onclick({ target: this });
  }
}

function mkDoc() {
  const hud = new FakeEl('div');
  hud.id = 'hud';
  function find(el, id) {
    if (el.id === id) return el;
    for (const child of el.children) {
      const hit = find(child, id);
      if (hit) return hit;
    }
    return null;
  }
  const doc = {
    hud,
    createElement(tag) {
      return new FakeEl(tag);
    },
    getElementById(id) {
      return find(hud, id);
    },
  };
  return doc;
}

test('panel creates direct #hud root with overlay attr and paired guarded send buttons', () => {
  const prev = globalThis.document;
  const doc = mkDoc();
  globalThis.document = doc;
  try {
    const sent = [];
    const state = {
      id: 1,
      inGame: true,
      send(msg) {
        sent.push(msg);
      },
      f: { 'zone-widgets': { z: [], p: { 1: 20 } } },
    };
    const root = client.panel(state);
    assert.ok(root);
    assert.equal(root.id, 'feat-zone-widgets');
    assert.equal(root.parentNode, doc.hud);
    assert.equal(root.getAttribute('data-feat-overlay'), '1');
    assert.equal(client.panel(state), root);
    const smoke = doc.getElementById('feat-zone-widgets-smoke');
    const screen = doc.getElementById('feat-zone-widgets-screen');
    assert.ok(smoke);
    assert.ok(screen);
    assert.equal(smoke.disabled, false);
    smoke.click();
    assert.deepEqual(sent, [{ f: 'zone-widgets', op: 'place', kind: 'smoke' }]);
    state.inGame = false;
    client.panel(state);
    assert.equal(screen.disabled, true);
    screen.click();
    assert.equal(sent.length, 1);
    const noSend = { id: 2, inGame: true };
    client.panel(noSend);
    assert.doesNotThrow(() => doc.getElementById('feat-zone-widgets-sub').click());
    assert.equal(sent.length, 1);
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
});
