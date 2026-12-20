import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { COLORS, rgba } from '../public/js/tokens.js';
import shared, { RAPPORT, TIERS, MSG, clampScore, tierFor, effectFor, lineFor, rowKey, init, playerTick, input, onEvent, snapshot } from '../shared/features/trainer-rapport.js';

const clientSrc = fs.readFileSync(new URL('../public/js/features/trainer-rapport.js', import.meta.url), 'utf8');
const rewritten = clientSrc
  .replace("from '../tokens.js'", `from '${new URL('../public/js/tokens.js', import.meta.url).href}'`)
  .replace("from '/shared/trainers.js'", `from '${new URL('../shared/trainers.js', import.meta.url).href}'`);
const cmod = await import(`data:text/javascript;base64,${Buffer.from(rewritten).toString('base64')}`);
const client = cmod.default;
const { parseRows, nearestWanderer } = cmod;
const EMPTY = rgba(COLORS.ink, 0.35);

function mkWorld() {
  const world = {
    time: 0,
    seed: 9,
    players: new Map(),
    fx: [],
    randCalls: 0,
    gains: [],
    bonds: [],
    rand() {
      this.randCalls++;
      return 0.25;
    },
    gain(p, n) {
      this.gains.push([p.id, n]);
    },
    gainBond(p, n) {
      this.bonds.push([p.id, n]);
    },
  };
  const me = { id: 1, name: 'Ash', x: 0, y: 0 };
  const w = { id: 10, name: 'Neru', x: 60, y: 0, npc: { kind: 'wanderer', region: 0, idx: 0, mode: 'travel', won: false, challenger: 0 } };
  world.me = me;
  world.w = w;
  world.players.set(me.id, me);
  world.players.set(w.id, w);
  init(world);
  return world;
}

function row(world, region = 0, idx = 0) {
  const out = snapshot(world);
  return (out?.p?.['1'] || []).find(a => a[0] === region && a[1] === idx);
}

function mkDom() {
  const byId = new Map();
  const makeEl = tag => ({
    tag,
    id: '',
    className: '',
    textContent: '',
    children: [],
    style: {},
    hidden: false,
    disabled: false,
    handlers: {},
    appendChild(c) {
      this.children.push(c);
      c.parentNode = this;
      if (c.id) byId.set(c.id, c);
      return c;
    },
    replaceChildren() {
      this.children.length = 0;
      this.textContent = '';
    },
    addEventListener(type, fn) {
      this.handlers[type] = fn;
    },
    removeChild(c) {
      const i = this.children.indexOf(c);
      if (i >= 0) this.children.splice(i, 1);
    },
  });
  const hud = makeEl('div');
  hud.id = 'hud';
  byId.set('hud', hud);
  return { hud, byId, doc: { getElementById: id => byId.get(id) || null, createElement: tag => makeEl(tag) } };
}

function collect(el, tag, out = []) {
  if (el?.tag === tag) out.push(el);
  for (const c of el?.children || []) collect(c, tag, out);
  return out;
}

function textAll(el) {
  return [el?.textContent || '', ...(el?.children || []).map(textAll)].join(' ');
}

test('constants, tiers and pure helpers', () => {
  assert.equal(shared.id, 'trainer-rapport');
  assert.equal(shared.on, true);
  assert.ok(Object.isFrozen(RAPPORT) && Object.isFrozen(TIERS));
  assert.equal(clampScore(NaN), RAPPORT.start);
  assert.equal(clampScore(-5), 0);
  assert.equal(clampScore(500), 100);
  assert.equal(clampScore(33.5), 33.5);
  const bounds = [
    [0, 0],
    [24, 0],
    [25, 1],
    [49, 1],
    [50, 2],
    [74, 2],
    [75, 3],
    [89, 3],
    [90, 4],
    [100, 4],
  ];
  for (const [s, t] of bounds) {
    assert.equal(tierFor(s).id, t);
    assert.equal(tierFor(s).n, TIERS[t].n);
  }
  assert.deepEqual(effectFor(3), { giftMul: 1.5, hint: true, bonusExp: 4, spar: false });
  assert.deepEqual(effectFor(99), effectFor(4));
  const l1 = lineFor(9, 3, 2);
  assert.equal(l1, lineFor(9, 3, 2));
  assert.ok(typeof l1 === 'string' && l1.length > 0);
  assert.ok(typeof lineFor(10, 0, 4) === 'string');
  assert.equal(rowKey(1, 2, 3), '1|2|3');
  for (const key of ['gift', 'decline', 'hail', 'win', 'tierUp', 'spar', 'busy', 'none', 'tierLocked']) {
    assert.equal(typeof MSG[key], 'function');
  }
  assert.equal(typeof MSG.gift('Neru', 28), 'string');
});

test('shared input ops, cooldown, range and malformed guards', () => {
  const world = mkWorld();
  assert.equal(snapshot(world), undefined);
  const wBefore = JSON.stringify(world.w);
  const pBefore = JSON.stringify(world.me);
  const keys = Object.keys(world).sort().join(',');
  input(world, world.me, { op: 'gift' });
  assert.deepEqual(row(world), [0, 0, 28, 1, 0]);
  assert.equal(world.fx.length, 1);
  assert.equal(world.fx[0].k, 'txt');
  input(world, world.me, { op: 'gift' });
  assert.equal(world.fx.at(-1).s, MSG.busy('Neru'));
  assert.deepEqual(row(world), [0, 0, 28, 1, 0]);
  playerTick(world, world.me, 6);
  world.fx.length = 0;
  input(world, world.me, { op: 'gift' });
  assert.deepEqual(row(world), [0, 0, 36, 1, 0]);
  for (let i = 0; i < 2; i++) {
    world.time += 6;
    playerTick(world, world.me, 6);
    world.fx.length = 0;
    input(world, world.me, { op: 'gift' });
  }
  assert.equal(row(world)[2], 52);
  world.time += 6;
  playerTick(world, world.me, 6);
  world.fx.length = 0;
  input(world, world.me, { op: 'gift' });
  assert.equal(row(world)[2], 64);
  assert.equal(row(world)[3], 2);
  world.fx.length = 0;
  world.time = 10;
  input(world, world.me, { op: 'hail' });
  assert.equal(world.fx.length, 1);
  assert.equal(world.fx[0].s, lineFor(world.seed, 0, 2));
  world.time = 11;
  input(world, world.me, { op: 'hail' });
  assert.equal(world.fx.length, 1);
  world.time = 12;
  input(world, world.me, { op: 'hail' });
  assert.equal(world.fx.length, 2);
  assert.equal(row(world)[2], 64);
  const n = world.fx.length;
  assert.doesNotThrow(() => {
    input(world, world.me, null);
    input(world, world.me, { op: 'nope' });
    input(world, world.me, { op: 'gift', id: 999 });
  });
  assert.equal(world.fx.length, n);
  assert.equal(world.randCalls, 0);
  assert.equal(JSON.stringify(world.w), wBefore);
  assert.equal(JSON.stringify(world.me), pBefore);
  assert.equal(Object.keys(world).sort().join(','), keys);
});

test('decline floor, gift range and spar lock', () => {
  const world = mkWorld();
  world.w.x = 300;
  world.me.x = 0;
  input(world, world.me, { op: 'gift' });
  assert.equal(snapshot(world), undefined);
  world.w.x = 60;
  for (let i = 0; i < 5; i++) input(world, world.me, { op: 'decline' });
  assert.equal(row(world)[2], 0);
  assert.equal(world.fx.filter(e => e.k === 'txt').length, 5);
  input(world, world.me, { op: 'spar' });
  assert.equal(world.bonds.length, 0);
  assert.equal(world.fx.at(-1).s, MSG.tierLocked());
});

test('wins, bonus pickup, feed cap and sworn spar bond', () => {
  const world = mkWorld();
  const qBefore = JSON.stringify(world.w);
  const ev = { k: 'win', id: 1, x: 60, y: 0, s: 'raw' };
  const evCopy = JSON.stringify(ev);
  onEvent(world, ev);
  assert.deepEqual(row(world), [0, 0, 26, 1, 1]);
  assert.equal(world.fx.filter(e => e.k === 'txt').length, 1);
  assert.equal(world.fx.filter(e => e.k === 'feed').length, 1);
  assert.equal(world.gains.length, 0);
  onEvent(world, ev);
  assert.deepEqual(row(world), [0, 0, 38, 1, 2]);
  assert.equal(world.fx.filter(e => e.k === 'txt').length, 2);
  assert.equal(world.fx.filter(e => e.k === 'feed').length, 1);
  world.time = 3;
  world.fx.length = 0;
  onEvent(world, ev);
  assert.equal(world.fx.filter(e => e.k === 'feed').length, 1);
  assert.deepEqual(row(world), [0, 0, 50, 2, 3]);
  for (let i = 0; i < 2; i++) {
    world.time += 6;
    onEvent(world, ev);
  }
  assert.equal(row(world)[2], 74);
  assert.equal(world.gains.length, 0);
  world.time += 6;
  onEvent(world, ev);
  assert.equal(row(world)[2], 86);
  assert.equal(row(world)[3], 3);
  assert.deepEqual(world.gains, [[1, 4]]);
  world.time += 6;
  onEvent(world, ev);
  assert.equal(row(world)[2], 98);
  assert.equal(row(world)[3], 4);
  assert.deepEqual(world.gains, [
    [1, 4],
    [1, 4],
  ]);
  assert.equal(world.randCalls, 0);
  assert.equal(JSON.stringify(world.w), qBefore);
  assert.equal(JSON.stringify(ev), evCopy);
  world.time = 100;
  world.fx.length = 0;
  input(world, world.me, { op: 'spar' });
  assert.deepEqual(world.bonds, [[1, 1]]);
  assert.equal(world.fx.at(-1).s, MSG.spar('Neru', 1));
  input(world, world.me, { op: 'spar' });
  assert.equal(world.bonds.length, 1);
  assert.equal(world.fx.at(-1).s, MSG.tierLocked());
  world.time = 130;
  input(world, world.me, { op: 'spar' });
  assert.equal(world.bonds.length, 2);
});

test('playerTick decay, jump guard, absent wanderer and hints', () => {
  const world = mkWorld();
  input(world, world.me, { op: 'gift' });
  world.fx.length = 0;
  world.time = 20;
  playerTick(world, world.me, 1);
  assert.equal(world.fx.filter(e => e.k === 'txt').length, 1);
  assert.equal(world.fx[0].s, lineFor(world.seed, 0, 1));
  world.me.x = 2000;
  world.time = 21;
  playerTick(world, world.me, 10);
  assert.equal(row(world)[2], 28);
  playerTick(world, world.me, 4);
  assert.equal(row(world)[2], 26);
  world.me.x = 1000;
  playerTick(world, world.me, 4);
  assert.equal(row(world)[2], 26);
  playerTick(world, world.me, 4);
  assert.equal(row(world)[2], 24);
  world.me.x = 60;
  playerTick(world, world.me, 1);
  assert.equal(row(world)[2], 24);
  world.me.x = 2000;
  world.w.dead = true;
  playerTick(world, world.me, 20);
  assert.equal(row(world)[2], 24);
  world.w.dead = false;
  playerTick(world, world.me, 20);
  assert.equal(row(world)[2], 14);
  assert.equal(world.randCalls, 0);
});

test('client parseRows and nearestWanderer', () => {
  assert.deepEqual(parseRows(null), []);
  assert.deepEqual(parseRows({ id: 1 }), []);
  const state = {
    id: 1,
    f: {
      'trainer-rapport': {
        p: {
          1: [
            [1, 2, 40, 1, 3],
            [1, 0, 60, 2, 2],
            [-1, 0, 50, 2, 1],
            [0, 99, 50, 2, 1],
            [0, 0, 101, 2, 1],
            [0, 0, 50, 5, 1],
            [0, 0, 50, 2, 100],
            [0, 0, 50.5, 2, 1],
            'bad',
            [2, 1, 80, 3, 4],
            [3, 3, 70, 2, 5],
            [4, 4, 65, 2, 1],
            [5, 5, 55, 2, 1],
            [6, 6, 45, 2, 1],
          ],
        },
      },
    },
  };
  const before = JSON.stringify(state);
  const rows = parseRows(state);
  assert.equal(rows.length, 6);
  assert.deepEqual(rows[0], { region: 2, idx: 1, score: 80, tier: 3, wins: 4, name: 'Kaeli' });
  assert.deepEqual(
    rows.map(r => r.score),
    [80, 70, 65, 60, 55, 45],
  );
  assert.equal(JSON.stringify(state), before);
  const nstate = {
    snap: {
      p: [
        { id: 5, x: 1, y: 1, np: [1, 2, 3] },
        { id: 7, x: 10, y: 20, np: [3, 2, 3] },
        { id: 8, x: 1, y: 1, np: [3, 2, 4] },
      ],
    },
  };
  assert.deepEqual(nearestWanderer(nstate, 2, 3), { id: 7, x: 10, y: 20, name: 'Sena' });
  assert.equal(nearestWanderer(nstate, 2, 5), null);
  assert.equal(nearestWanderer(null, 0, 0), null);
});

test('client drawWorld pips, tokens and guards', () => {
  const calls = [];
  const ctx = {
    fillStyle: '',
    fillRect(x, y, w, h) {
      calls.push({ x, y, w, h, fill: this.fillStyle });
    },
  };
  const state = {
    id: 1,
    inGame: true,
    menu: false,
    replay: false,
    me: { x: 0, y: 0 },
    f: { 'trainer-rapport': { p: { 1: [[0, 0, 52, 2, 3]] } } },
    snap: {
      p: [
        { id: 10, x: 100, y: 120, np: [3, 0, 0], d: 0 },
        { id: 11, x: 200, y: 200, np: [3, 0, 0], d: 1 },
      ],
    },
  };
  const before = JSON.stringify(state);
  client.onSnapshot(state, state.f);
  client.drawWorld(ctx, {}, { ...state, menu: true });
  client.drawWorld(ctx, {}, { ...state, replay: true });
  client.drawWorld(null, {}, state);
  assert.equal(calls.length, 0);
  client.drawWorld(ctx, {}, state);
  const gold = calls.filter(c => c.fill === COLORS.gold);
  const empty = calls.filter(c => c.fill === EMPTY);
  const trim = calls.filter(c => c.fill === COLORS.trim);
  assert.equal(gold.length, 2);
  assert.equal(empty.length, 3);
  assert.equal(trim.length, 5);
  assert.ok(calls.every(c => c.fill === COLORS.gold || c.fill === EMPTY || c.fill === COLORS.trim));
  assert.equal(gold[0].x, 100 - 14);
  assert.equal(gold[0].y, 120 - 34);
  assert.equal(gold[0].w, 4);
  assert.equal(gold[0].h, 4);
  assert.equal(JSON.stringify(state), before);
  assert.equal(/#[0-9a-f]{3,8}\b/i.test(clientSrc), false);
});

test('client panel rows, buttons, throttle, out of range and null document', () => {
  const dom = mkDom();
  const prevDoc = globalThis.document;
  globalThis.document = dom.doc;
  try {
    const sent = [];
    const state = {
      id: 1,
      inGame: true,
      menu: false,
      replay: false,
      now: 1000,
      send: m => sent.push(m),
      me: { x: 0, y: 0 },
      f: {
        'trainer-rapport': {
          p: {
            1: [
              [0, 0, 52, 2, 3],
              [1, 1, 80, 3, 4],
            ],
          },
        },
      },
      snap: {
        p: [
          { id: 10, x: 50, y: 0, np: [3, 0, 0] },
          { id: 11, x: 500, y: 0, np: [3, 1, 1] },
        ],
      },
    };
    const before = JSON.stringify(state);
    client.onSnapshot(state, state.f);
    const root = client.panel(state);
    assert.ok(root);
    assert.equal(root.id, 'feat-trainer-rapport');
    assert.equal(dom.hud.children.length, 1);
    const txt = textAll(root);
    assert.ok(txt.includes('Trainer Rapport'));
    assert.ok(txt.includes('Neru — Friendly (52/100)'));
    assert.ok(txt.includes('Kaeli — Trusted (80/100)'));
    assert.ok(txt.includes('gift x1.5'));
    assert.ok(txt.includes('+4 EXP on rematch'));
    assert.ok(txt.includes('spar bond'));
    assert.equal(collect(root, 'button').length, 4);
    assert.equal(client.panel(state), root);
    assert.equal(dom.hud.children.length, 1);
    const buttons = collect(root, 'button');
    const gift = buttons.find(b => b.textContent === 'Gift');
    const decline = buttons.find(b => b.textContent === 'Decline');
    assert.ok(gift && decline);
    gift.onclick();
    assert.deepEqual(sent, [{ f: 'trainer-rapport', op: 'gift', id: 10 }]);
    gift.onclick();
    assert.equal(sent.length, 1);
    assert.equal(JSON.stringify(state), before);
    state.now = 1400;
    gift.onclick();
    assert.equal(sent.length, 2);
    decline.onclick();
    assert.equal(sent.length, 3);
    assert.deepEqual(sent[2], { f: 'trainer-rapport', op: 'decline', id: 10 });
    state.me.x = -500;
    client.onSnapshot(state, state.f);
    const root2 = client.panel(state);
    assert.ok(root2);
    assert.equal(collect(root2, 'button').length, 0);
    assert.ok(textAll(root2).includes('Out of range'));
    state.menu = true;
    assert.equal(client.panel(state), null);
    assert.equal(root2.hidden, true);
    state.menu = false;
    assert.equal(client.panel(state), root2);
    assert.equal(root2.hidden, false);
    state.me.x = 0;
    state.inGame = false;
    client.onSnapshot(state, state.f);
    const root3 = client.panel(state);
    const btns3 = collect(root3, 'button');
    assert.equal(btns3.length, 4);
    assert.ok(btns3.every(b => b.disabled));
    const n = sent.length;
    btns3[0].onclick();
    assert.equal(sent.length, n);
    const emptyState = { id: 2, inGame: true, menu: false, replay: false, me: { x: 0, y: 0 }, snap: { p: [] } };
    client.onSnapshot(emptyState, {});
    const root4 = client.panel(emptyState);
    assert.ok(textAll(root4).includes('Win rematches, gift or step back near wandering trainers to build rapport.'));
    globalThis.document = undefined;
    assert.equal(client.panel(state), null);
    globalThis.document = dom.doc;
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});
