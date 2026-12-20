import test from 'node:test';
import assert from 'node:assert/strict';
import { STATIONS, RULES, EMOTES, hash32, bulletinFor, emoteFor } from '../shared/radio.js';
import feature from '../shared/features/arena-radio.js';
import client from '../public/js/features/arena-radio.js';

const trailAny = RULES.find(r => r.st === 0 && r.flag === 'any');
const arenaAny = RULES.find(r => r.st === 1 && r.flag === 'any');

function makeWorld(extra = {}) {
  return {
    seed: 11,
    day: 2,
    time: 0,
    fx: [],
    players: new Map(),
    regionOf: () => 1,
    fieldKind: () => null,
    zone: 0,
    sites: [],
    rand() {
      throw new Error('radio must not draw world rand');
    },
    ...extra,
  };
}

function addHuman(world, id, extra = {}) {
  const p = { id, x: 0, y: 0, ...extra };
  world.players.set(id, p);
  return p;
}

function canvasStub() {
  const calls = [];
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
    font: '',
    textAlign: '',
    textBaseline: '',
    save() {},
    restore() {},
    beginPath() {},
    arc(...a) {
      calls.push(['arc', ...a]);
    },
    fill() {
      calls.push(['fill', this.fillStyle]);
    },
    stroke() {
      calls.push(['stroke', this.strokeStyle]);
    },
    fillText(text, x, y) {
      calls.push(['text', text, x, y, this.fillStyle]);
    },
  };
  return { ctx, calls };
}

class El {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.style = {};
    this.textContent = '';
    this.listeners = {};
    this.parentNode = null;
  }
  appendChild(child) {
    this.children.push(child);
    child.parentNode = this;
    return child;
  }
  addEventListener(type, fn) {
    this.listeners[type] = fn;
  }
  click() {
    if (this.listeners.click) this.listeners.click();
  }
}

const texts = el => [el.textContent, ...(el.children || []).flatMap(texts)];

test('radio tables are frozen, ordered and fall back per station', () => {
  assert.ok(Object.isFrozen(STATIONS));
  assert.equal(STATIONS.length, 2);
  assert.ok(RULES.length <= 10);
  assert.ok(RULES.every(r => typeof r.line === 'string' && r.line.length <= 84));
  for (const st of [0, 1]) assert.equal(RULES.filter(r => r.st === st).at(-1).flag, 'any');
  assert.deepEqual([...EMOTES], ['...', '?', '♥', '!', '★', '♪']);
});

test('hash32 and bulletinFor are deterministic and honour first match and region', () => {
  const h = hash32(7, 3, 2);
  assert.equal(h, hash32(7, 3, 2));
  assert.ok(Number.isInteger(h) && h >= 0);
  assert.notEqual(h, hash32(8, 3, 2));
  const weather = bulletinFor(7, 0, { weather: true }, 2);
  assert.deepEqual(weather, { i: 0, text: RULES[0].line, key: '0:0:2' });
  assert.equal(bulletinFor(7, 0, { region: 1, site: true }, 2).i, 1);
  assert.equal(bulletinFor(7, 0, { region: 2, site: true }, 2).i, 2);
  const boss = bulletinFor(7, 1, { boss: true, duel: true }, 2);
  assert.equal(
    boss.i,
    RULES.findIndex(r => r.st === 1 && r.flag === 'boss'),
  );
  const fallback = bulletinFor(7, 'unknown', null, 2);
  assert.equal(fallback.text, trailAny.line);
  assert.equal(fallback.key, '0:' + RULES.indexOf(trailAny) + ':2');
  assert.equal(bulletinFor(9, 1, {}, 3).text, arenaAny.line);
});

test('emoteFor maps actor state read-only', () => {
  assert.equal(emoteFor({ id: 1, np: [3, 0, 0, 1, 0, 0] }, 2), 0);
  assert.equal(emoteFor({ id: 1, np: [3, 0, 0, 0, 1, 0] }, 2), 1);
  assert.equal(emoteFor({ id: 1, np: [3, 0, 0, 0, 0, 1] }, 2), 2);
  assert.equal(emoteFor({ id: 1, challenge: true }, 2), 3);
  assert.equal(emoteFor({ id: 1, b: 1 }, 2), 4);
  assert.equal(emoteFor({ id: 1, dl: { t: 1 } }, 2), 3);
  assert.equal(emoteFor({ id: 1, b: 1, d: 1 }, 2), null);
  assert.equal(emoteFor({ id: 1, b: 1 }, 1), null);
  assert.equal(emoteFor({ id: 1 }, 2), null);
});

test('shared feature emits one bulletin per rule and period', () => {
  const world = makeWorld();
  const p = addHuman(world, 'h1');
  feature.init(world);
  feature.playerTick(world, p, 0.016);
  assert.deepEqual(world.fx, [
    { k: 'txt', id: 'h1', s: 'Radio: ' + trailAny.line },
    { k: 'feature-cue', cue: 'orb', ty: 'radio', id: 'h1' },
  ]);
  assert.deepEqual(feature.snapshot(world, p), { p: { h1: [0, trailAny.line] }, e: [] });
  feature.playerTick(world, p, 0.016);
  assert.equal(world.fx.length, 2);
  world.day = 3;
  feature.playerTick(world, p, 0.016);
  assert.equal(world.fx.length, 4);
  feature.init(world);
  feature.playerTick(world, p, 0.016);
  assert.equal(world.fx.length, 6);
});

test('shared feature input tunes, cycles, mutes and ignores bad callers', () => {
  const world = makeWorld();
  const p = addHuman(world, 'h1');
  feature.init(world);
  feature.playerTick(world, p, 0.016);
  world.fx.length = 0;
  feature.input(world, { id: 'h1' }, { f: 'arena-radio', op: 'tune', st: 1 });
  feature.input(world, p, { f: 'arena-radio', op: 'tune', st: 7 });
  feature.input(world, p, { f: 'arena-radio', op: 'bogus' });
  feature.input(world, null, null);
  feature.playerTick(world, p, 0.016);
  assert.equal(world.fx.length, 0);
  feature.input(world, p, { f: 'arena-radio', op: 'tune', st: 1 });
  feature.playerTick(world, p, 0.016);
  assert.equal(world.fx.length, 2);
  assert.equal(world.fx[0].s, 'Radio: ' + arenaAny.line);
  assert.equal(feature.snapshot(world, p).p.h1[0], 1);
  feature.playerTick(world, p, 0.016);
  assert.equal(world.fx.length, 2);
  feature.input(world, p, { f: 'arena-radio', op: 'next' });
  feature.playerTick(world, p, 0.016);
  assert.equal(world.fx.length, 4);
  assert.equal(world.fx[2].s, 'Radio: ' + trailAny.line);
  world.fx.length = 0;
  feature.input(world, p, { f: 'arena-radio', op: 'mute' });
  assert.deepEqual(world.fx, [{ k: 'txt', id: 'h1', s: '' }]);
  world.fx.length = 0;
  feature.playerTick(world, p, 0.016);
  assert.equal(world.fx.length, 0);
  feature.input(world, p, { f: 'arena-radio', op: 'mute' });
  assert.deepEqual(world.fx, [{ k: 'txt', id: 'h1', s: 'Radio: ' + trailAny.line }]);
  feature.playerTick(world, p, 0.016);
  assert.equal(world.fx.length, 1);
});

test('shared feature snapshot caps rows and maps nearby actors', () => {
  const world = makeWorld({ sites: [{ id: 's1', x: 100, y: 0 }] });
  const h1 = addHuman(world, 'h1', { disc: ['s1'] });
  const h2 = addHuman(world, 'h2');
  const h3 = addHuman(world, 'h3');
  world.players.set(10, { id: 10, x: 20, y: 0, np: [3, 0, 0, 1, 0, 0] });
  world.players.set(11, { id: 11, x: 20, y: 0, dl: { t: 1 } });
  world.players.set(12, { id: 12, x: 20, y: 0, b: 1 });
  world.players.set(13, { id: 13, x: 20, y: 0, b: 1, d: 1 });
  feature.init(world);
  for (const h of [h3, h1, h2]) feature.playerTick(world, h, 0.016);
  const frag = feature.snapshot(world, h1);
  assert.deepEqual(Object.keys(frag.p), ['h1', 'h2']);
  assert.equal(frag.p.h1[1], RULES[1].line);
  assert.deepEqual(frag.e, [
    [10, 0],
    [11, 3],
    [12, 4],
  ]);
  assert.ok(JSON.stringify(frag).length <= 2048);
  for (let i = 20; i < 30; i++) world.players.set(i, { id: i, x: 0, y: 0, b: 1 });
  assert.equal(feature.snapshot(world, h1).e.length, 10);
  assert.equal(feature.snapshot(makeWorld(), null), undefined);
});

test('client drawWorld draws emotes and skips menu, replay and null', () => {
  const state = {
    id: 'h1',
    now: 500,
    snap: { p: [{ id: 7, x: 100, y: 200, r: 10 }] },
    f: { 'arena-radio': { p: { h1: [0, 'line'] }, e: [[7, 1]] } },
  };
  const { ctx, calls } = canvasStub();
  client.drawWorld(ctx, null, state);
  const arc = calls.find(c => c[0] === 'arc');
  assert.ok(arc);
  assert.equal(arc[1], 100);
  assert.ok(arc[2] < 200);
  assert.ok(calls.some(c => c[0] === 'text' && c[1] === '?'));
  assert.ok(calls.some(c => c[0] === 'fill' && c[1].length > 0));
  const before = calls.length;
  client.drawWorld(ctx, null, null);
  client.drawWorld(ctx, null, { ...state, menu: true });
  client.drawWorld(ctx, null, { ...state, replay: true });
  client.drawWorld(ctx, null, { ...state, f: {} });
  assert.equal(calls.length, before);
  const later = canvasStub();
  client.drawWorld(later.ctx, null, { ...state, now: 900 });
  assert.notEqual(later.calls.find(c => c[0] === 'arc')[2], arc[2]);
});

test('client panel is memoised and wires guarded buttons', t => {
  const previous = globalThis.document;
  const hud = new El('div');
  globalThis.document = {
    getElementById: id => (id === 'hud' ? hud : null),
    createElement: tag => new El(tag),
  };
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
  const sent = [];
  const state = {
    id: 'h1',
    f: { 'arena-radio': { p: { h1: [0, 'Trail word.'] }, e: [] } },
    send: msg => sent.push(msg),
  };
  const root = client.panel(state);
  assert.equal(root, client.panel(state));
  assert.equal(root.id, 'feat-arena-radio');
  assert.equal(root.parentNode, hud);
  assert.equal(hud.children.length, 1);
  assert.ok(texts(root).join(' ').includes('Trail Radio'));
  assert.ok(texts(root).join(' ').includes('Trail word.'));
  const buttons = [];
  const walk = el => {
    if (el.tagName === 'button') buttons.push(el);
    for (const c of el.children) walk(c);
  };
  walk(root);
  assert.deepEqual(
    buttons.map(b => b.textContent),
    ['Tune', 'Next', 'Mute'],
  );
  buttons[0].click();
  buttons[1].click();
  buttons[2].click();
  assert.deepEqual(sent, [
    { f: 'arena-radio', op: 'tune', st: 1 },
    { f: 'arena-radio', op: 'next' },
    { f: 'arena-radio', op: 'mute' },
  ]);
  client.panel({ id: 'h1', f: { 'arena-radio': { p: { h1: [1, 'Arena word.'] }, e: [] } }, send: msg => sent.push(msg) });
  assert.ok(texts(root).join(' ').includes('Arena Radio'));
  buttons[0].click();
  assert.equal(sent.at(-1).st, 0);
  const count = sent.length;
  client.panel({ id: 'h1', f: state.f });
  buttons[0].click();
  buttons[1].click();
  buttons[2].click();
  assert.equal(sent.length, count);
  client.panel(null);
  client.panel({ menu: true });
  client.panel({ replay: true });
  assert.equal(hud.children.length, 1);
});
