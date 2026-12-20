import test from 'node:test';
import assert from 'node:assert/strict';
import { SOURCE_CODES, CODE_ORDER, sourcesOf, sourceLabel, moveSources } from '../shared/learnset-source.js';
import feature from '../shared/features/provenance-codes.js';
import client from '../public/js/features/provenance-codes.js';

const data = {
  species: {
    flameling: {
      m: [
        [30, 'flamethrower'],
        [12, 'flame-wheel'],
        [1, 'ember'],
      ],
      t: ['fire'],
      e: ['ember', [10, 'flamethrower']],
      v: ['ember', 'flamethrower'],
      r: ['ember', 'flamethrower'],
    },
    eggy: {
      m: [
        [5, 'x'],
        [5, 'x'],
      ],
      egg: [[3, 'x'], 'x'],
      e: ['x', [7, 'x']],
    },
  },
};

test('learnset-source: codes, ordering, dedupe, fallbacks', () => {
  assert.deepEqual(SOURCE_CODES, { level: 'L', tutor: 'T', egg: 'E', event: 'V', transfer: 'R' });
  assert.deepEqual(CODE_ORDER, ['L', 'T', 'E', 'V', 'R']);
  const src = sourcesOf(data, 'flameling', 'flamethrower');
  assert.deepEqual(
    src.map(s => [s.c, s.lv]),
    [
      ['L', 30],
      ['T', 24],
      ['E', 10],
      ['V', 0],
      ['R', 0],
    ],
  );
  assert.ok(Object.isFrozen(src) && Object.isFrozen(src[0]));
  assert.deepEqual(
    sourcesOf(data, 'eggy', 'x').map(s => [s.c, s.lv]),
    [
      ['L', 5],
      ['E', 0],
      ['E', 3],
      ['E', 7],
    ],
  );
  for (const bad of [null, undefined, {}, 42, []]) {
    const empty = sourcesOf(bad, 'flameling', 'ember');
    assert.ok(Array.isArray(empty) && empty.length === 0 && Object.isFrozen(empty));
  }
  assert.equal(sourcesOf(data, 'missing', 'ember').length, 0);
  assert.equal(sourcesOf(data, 'flameling', null).length, 0);
  assert.equal(sourcesOf({ species: { weird: [] } }, 'weird', 'ember').length, 0);
});

test('learnset-source: labels and moveSources cap', () => {
  const label = sourceLabel(data, 'flameling', 'flamethrower');
  assert.equal(label, 'L30 T24 E10 V0');
  assert.ok(label.length <= 16);
  assert.equal(sourceLabel(data, 'flameling', 'ember'), 'L1 T1 E0 V0 R0');
  assert.equal(sourceLabel(data, 'flameling', 'nope'), '');
  assert.equal(sourceLabel(null, 'x', 'y'), '');
  assert.deepEqual(moveSources(data, 'flameling', ['ember', 'flame-wheel', 'nope', 'flamethrower', 'extra']), ['L1 T1 E0 V0 R0', 'L12 T12', '', 'L30 T24 E10 V0']);
  assert.deepEqual(moveSources(data, 'flameling', null), []);
});

function makeWorld() {
  let calls = 0;
  const world = {
    d: data,
    players: new Map(),
    rand: () => {
      calls++;
      return 0.5;
    },
  };
  return { world, calls: () => calls };
}
const human = (id, moves, extra = {}) => ({ id, moves, sp: 'flameling', form: null, dead: false, bot: false, wild: false, npc: false, ...extra });

test('feature: snapshot, cache refresh, input guards, zero RNG', () => {
  const { world, calls } = makeWorld();
  feature.init(world);
  const p = human(1, ['flame-wheel', 'ember']);
  world.players.set(1, p);
  feature.playerTick(world, p, 0.016);
  let frag = feature.snapshot(world);
  assert.deepEqual(frag, {
    1: [
      0,
      [
        [0, 'L12 T12'],
        [1, 'L1 T1 E0 V0 R0'],
      ],
    ],
  });
  assert.deepEqual(feature.snapshot(world, p), frag);
  p.moves = ['ember'];
  feature.playerTick(world, p, 0.016);
  frag = feature.snapshot(world);
  assert.deepEqual(frag['1'], [0, [[0, 'L1 T1 E0 V0 R0']]]);
  feature.input(world, { id: 1, same: false }, { op: 'slot', slot: 2 });
  feature.input(world, p, { op: 'slot', slot: 9 });
  feature.input(world, p, { op: 'slot', slot: 1.5 });
  feature.input(world, p, { op: 'other', slot: 2 });
  feature.input(world, p, null);
  feature.playerTick(world, p, 0.016);
  assert.equal(feature.snapshot(world)['1'][0], 0);
  feature.input(world, p, { op: 'slot', slot: 2 });
  assert.equal(feature.snapshot(world)['1'][0], 2);
  assert.equal(calls(), 0);
});

test('feature: party fallback, non-humans, pruning, snapshot cap and undefined', () => {
  const { world, calls } = makeWorld();
  feature.init(world);
  assert.equal(feature.snapshot(world), undefined);
  const dead = human(1, ['ember'], { dead: true });
  const bot = human(2, ['ember'], { bot: true });
  const party = human(3, undefined);
  party.party = [{ moves: ['flame-wheel'] }];
  for (const pl of [dead, bot, party]) world.players.set(pl.id, pl);
  for (const pl of [dead, bot, party]) feature.playerTick(world, pl, 0.016);
  assert.deepEqual(Object.keys(feature.snapshot(world)), ['3']);
  assert.deepEqual(feature.snapshot(world)['3'][1], [[0, 'L12 T12']]);
  for (let i = 10; i < 18; i++) {
    const h = human(i, ['ember']);
    world.players.set(i, h);
    feature.playerTick(world, h, 0.016);
  }
  const frag = feature.snapshot(world);
  assert.deepEqual(Object.keys(frag), ['10', '11', '12', '13']);
  assert.ok(JSON.stringify(frag).length <= 1024);
  world.players.delete(10);
  feature.playerTick(world, world.players.get(11), 0.016);
  assert.equal(feature.snapshot(world)['10'], undefined);
  assert.equal(calls(), 0);
});

class El {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.style = {};
    this.listeners = {};
    this.attrs = {};
    this._text = '';
    this.sets = 0;
  }
  set textContent(v) {
    this._text = String(v);
    this.sets++;
  }
  get textContent() {
    return this._text;
  }
  appendChild(c) {
    this.children.push(c);
    return c;
  }
  addEventListener(t, fn) {
    this.listeners[t] = fn;
  }
  setAttribute(k, v) {
    this.attrs[k] = v;
  }
}
const all = (el, tag, out = []) => {
  if (el.tagName === tag) out.push(el);
  for (const c of el.children) all(c, tag, out);
  return out;
};

test('client panel: dock root, slot text, send payload, memoisation, guards', () => {
  const hud = new El('div');
  globalThis.document = { getElementById: id => (id === 'hud' ? hud : null), createElement: tag => new El(tag) };
  const sent = [];
  const state = {
    id: 7,
    menu: false,
    replay: false,
    send: msg => sent.push(msg),
    f: {
      'provenance-codes': {
        7: [
          1,
          [
            [0, 'L1 T1 E0 V0 R0'],
            [1, 'L12 T12'],
          ],
        ],
      },
      'slot-cast': { p: { 7: { mv: ['Ember', 'Flame Wheel'] } } },
    },
  };
  const before = JSON.stringify(state);
  const root = client.panel(state);
  assert.equal(root.id, 'feat-provenance-codes');
  assert.equal(hud.children[0], root);
  const buttons = all(root, 'button');
  assert.equal(buttons.length, 4);
  assert.equal(buttons[0].textContent, '1 Ember L1 T1 E0 V0 R0');
  assert.equal(buttons[1].textContent, '2 Flame Wheel L12 T12');
  assert.equal(buttons[2].textContent, '3 Slot 3');
  assert.match(all(root, 'div').at(-1).textContent, /Detail: 2 Flame Wheel L12 T12/);
  assert.equal(buttons[1].attrs['aria-pressed'], 'true');
  buttons[2].listeners.click();
  assert.deepEqual(sent, [{ f: 'provenance-codes', op: 'slot', slot: 2 }]);
  buttons[2].listeners.click();
  assert.equal(sent.length, 2);
  for (const el of [root, ...all(root, 'button'), ...all(root, 'div')]) el.sets = 0;
  assert.equal(client.panel(state), root);
  assert.equal(
    [root, ...all(root, 'button'), ...all(root, 'div')].reduce((n, e) => n + e.sets, 0),
    0,
  );
  client.onSnapshot(state, state.f);
  assert.equal(JSON.stringify(state), before);
  const noSend = { ...state, send: undefined, f: { 'provenance-codes': { 7: [0, []] } } };
  all(client.panel(noSend), 'button')[0].listeners.click();
  assert.equal(client.panel(null), null);
  assert.equal(client.panel({ ...state, menu: true }), null);
  assert.equal(root.style.display, 'none');
  assert.equal(client.panel({ ...state, f: undefined, menu: false, replay: false }), root);
  assert.equal(all(root, 'button')[0].textContent, '1 Slot 1');
});
