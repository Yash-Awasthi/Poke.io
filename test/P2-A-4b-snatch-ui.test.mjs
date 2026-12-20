import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import client, { onSnapshot, drawHud, panel } from '../public/js/features/item-snatch.js';
import snatch, { SNATCH, init as initSnatch, snapshot as snatchSnapshot, snatchFor } from '../shared/features/item-snatch.js';
import comeback, { init as initComeback, snapshot as comebackSnapshot } from '../shared/features/comeback-mods.js';
import { busEmit, busOn, busListenerCount, PRIORITY } from '../shared/event-bus.js';
import { hash32 } from '../shared/chunkgen.js';
import * as abilityHooks from '../shared/ability-hooks.js';
import * as conditions from '../shared/conditions.js';

function seedFor(aId, qId, ok = true) {
  for (let s = 1; s < 100000; s++) {
    const r = hash32(s, 'snatch', aId, qId, 1) / 4294967296;
    if (r < SNATCH.rate === ok) return s;
  }
  throw new Error('no seed found');
}

function makeCtx() {
  const texts = [];
  return {
    texts,
    canvas: { width: 640, height: 360 },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: '',
    textBaseline: '',
    globalAlpha: 1,
    saves: 0,
    restores: 0,
    save() {
      this.saves += 1;
    },
    restore() {
      this.restores += 1;
    },
    fillRect() {},
    strokeRect() {},
    beginPath() {},
    arc() {},
    fill() {},
    stroke() {},
    fillText(text) {
      texts.push(String(text));
    },
  };
}

function makeEl(tag) {
  const el = {
    tagName: String(tag).toUpperCase(),
    id: '',
    style: {},
    attrs: Object.create(null),
    parentNode: null,
    children: [],
    writes: 0,
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    },
  };
  let text = '';
  Object.defineProperty(el, 'textContent', {
    enumerable: true,
    get() {
      return text;
    },
    set(v) {
      text = String(v);
      el.writes += 1;
    },
  });
  return el;
}

function makeFakeDoc() {
  const hud = makeEl('div');
  hud.id = 'hud';
  const body = makeEl('body');
  const doc = {
    body,
    createElement(tag) {
      return makeEl(tag);
    },
    getElementById(id) {
      if (id === 'hud') return hud;
      for (const el of hud.children) if (el.id === id) return el;
      return null;
    },
  };
  return { doc, hud };
}

function withDocument(doc, fn) {
  const prev = globalThis.document;
  if (doc === undefined) delete globalThis.document;
  else globalThis.document = doc;
  try {
    return fn();
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
}

function fragState(over = {}) {
  const frag = {
    p: { p1: [3, 1, 16], p2: [9, 9, 9] },
    l: { q: 'w1', item: 'leftovers' },
    ...(over.frag || {}),
  };
  return { id: 'p1', f: { 'item-snatch': frag }, ...over.state };
}

test('client module shape, no keys/send/localStorage, no DOM in draw source', () => {
  assert.equal(client.id, 'item-snatch');
  assert.equal(client.on, true);
  assert.equal(typeof client.onSnapshot, 'function');
  assert.equal(typeof client.drawHud, 'function');
  assert.equal(typeof client.panel, 'function');
  assert.equal(client.keys, undefined);
  const src = readFileSync(new URL('../public/js/features/item-snatch.js', import.meta.url), 'utf8');
  assert.equal(/state\.send|localStorage/.test(src), false);
});

test('client parses local row: int caps, one row, last strings truncated to 24', () => {
  const longQ = 'wild-1-very-long-name-abcdef';
  const longItem = 'leftovers-very-long-name-abcdef';
  const state = fragState({
    frag: { p: { p1: [3.9, -2, 12000], p2: [9, 9, 9] }, l: { q: longQ, item: longItem } },
  });
  onSnapshot(state, state.f);
  const ctx = makeCtx();
  drawHud(ctx, state);
  const chip = ctx.texts.join(' ');
  assert.match(chip, /SNATCH 3/);
  assert.ok(chip.includes('leftovers-'));
  assert.equal(ctx.saves, 1);
  assert.equal(ctx.restores, 1);

  const { doc, hud } = makeFakeDoc();
  const calls = { send: 0 };
  state.send = () => {
    calls.send += 1;
  };
  withDocument(doc, () => {
    const el = panel(state);
    assert.ok(el);
    assert.equal(el.id, 'feat-item-snatch');
    assert.equal(el.parentNode, hud);
    assert.equal(el.getAttribute('data-feat-overlay'), '1');
    assert.ok(el.textContent.includes('Stole 3'));
    assert.ok(el.textContent.includes('Denied 0'));
    assert.ok(el.textContent.includes('Healed 9999'));
    assert.ok(el.textContent.includes('leftovers-very-long-name'));
    assert.equal(el.textContent.includes(longItem), false);
    assert.ok(el.textContent.includes('wild-1-very-long-name-a'));
    assert.equal(el.textContent.includes(longQ), false);
    assert.equal(el.textContent.includes('p2'), false);
    assert.equal(el.children.length, 0);
  });
  assert.equal(calls.send, 0);
});

test('client falls back to state.me.id and reads fragment from f or state.f', () => {
  const f = { 'item-snatch': { p: { p7: [2, 4, 5] }, l: { q: 'w9', item: 'oran-berry' } } };
  onSnapshot({ me: { id: 'p7' } }, f);
  const ctx = makeCtx();
  drawHud(ctx, { me: { id: 'p7' } });
  assert.match(ctx.texts.join(' '), /SNATCH 2/);
  assert.ok(ctx.texts.join(' ').includes('oran-berry'));

  const state = { me: { id: 'p7' }, f };
  const ctx2 = makeCtx();
  onSnapshot(state, null);
  drawHud(ctx2, state);
  assert.match(ctx2.texts.join(' '), /SNATCH 2/);
});

test('panel returns null without fragment or DOM; memoises DOM writes', () => {
  assert.equal(panel(null), null);
  assert.equal(panel({ id: 'p1' }), null);
  const state = fragState();
  withDocument(undefined, () => {
    assert.equal(panel(state), null);
  });
  const { doc } = makeFakeDoc();
  withDocument(doc, () => {
    const el = panel(state);
    assert.ok(el);
    assert.equal(el.writes, 1);
    panel(fragState());
    assert.equal(el.writes, 1);
    const changed = fragState({ frag: { p: { p1: [3, 1, 20] }, l: { q: 'w1', item: 'leftovers' } } });
    const again = panel(changed);
    assert.equal(again, el);
    assert.equal(el.writes, 2);
    assert.ok(el.textContent.includes('Healed 20'));
    assert.equal(panel({ id: 'p1', f: { 'item-snatch': { p: { p2: [1, 1, 1] } } } }), null);
    assert.equal(panel({ id: 'p1', f: { 'item-snatch': { p: { p1: [1, 1] } } } }), null);
  });
});

test('drawHud null/empty/missing-ctx guards never throw or draw', () => {
  assert.doesNotThrow(() => onSnapshot(null, null));
  assert.doesNotThrow(() => onSnapshot({}, null));
  assert.doesNotThrow(() => drawHud(null, null));
  assert.doesNotThrow(() => drawHud({}, fragState()));
  assert.doesNotThrow(() => drawHud(makeCtx(), null));
  const empty = { id: 'p1', f: { 'item-snatch': { p: {} } } };
  const ctx = makeCtx();
  drawHud(ctx, empty);
  assert.equal(ctx.texts.length, 0);
  assert.equal(ctx.saves, 0);
  const noRow = fragState({ frag: { p: { p2: [1, 2, 3] } } });
  const ctx2 = makeCtx();
  onSnapshot(noRow, noRow.f);
  drawHud(ctx2, noRow);
  assert.equal(ctx2.texts.length, 0);
  assert.equal(panel(undefined), null);
});

function mkWorld(seed, opts = {}) {
  const world = {
    seed,
    time: 0,
    opts: { ...opts },
    players: new Map(),
    fx: [],
    randCalls: 0,
    rand() {
      world.randCalls += 1;
      return 0.5;
    },
  };
  return world;
}

function addPair(world, aOver = {}, qOver = {}) {
  const a = {
    id: 'p1',
    name: 'Ash',
    bot: false,
    wild: false,
    npc: false,
    dead: false,
    team: 1,
    x: 0,
    y: 0,
    r: 5,
    hp: 25,
    mh: 100,
    item: null,
    face: 0,
    ...aOver,
  };
  const q = {
    id: 'w1',
    name: 'Pidgey',
    bot: true,
    wild: true,
    npc: false,
    dead: false,
    team: 2,
    x: 10,
    y: 0,
    r: 5,
    hp: 30,
    mh: 30,
    item: 'leftovers',
    face: 0,
    ...qOver,
  };
  world.players.set(a.id, a);
  world.players.set(q.id, q);
  return { a, q };
}

test('integration: #15 early relay + #41 late observer compose once without mutation or RNG', () => {
  const world = mkWorld(seedFor('p1', 'w1'));
  initComeback(world);
  initSnatch(world);
  assert.equal(busListenerCount(world, 'dmg'), 2);
  const { a, q } = addPair(world);

  let normalSeen = null;
  let lastSeen = null;
  let relays = 0;
  busOn(
    world,
    'dmg',
    p => {
      normalSeen = p;
      relays += 1;
      return undefined;
    },
    { priority: PRIORITY.normal },
  );
  busOn(
    world,
    'dmg',
    p => {
      lastSeen = p;
      return undefined;
    },
    { priority: PRIORITY.last },
  );

  const payload = { a: 'p1', q: 'w1', v: 100, e: 1, c: 0, tr: [] };
  const before = JSON.stringify(payload);
  const res = busEmit(world, 'dmg', payload);

  assert.equal(res.vetoed, false);
  assert.notEqual(res.payload, payload);
  assert.equal(JSON.stringify(payload), before);
  assert.equal(payload.v, 100);
  assert.equal(payload.tr.length, 0);

  assert.equal(res.payload.v, 130);
  assert.equal(res.payload.tr.length, 1);
  assert.equal(res.payload.tr[0][0], 'comeback');
  assert.equal(normalSeen, res.payload);
  assert.equal(relays, 1);
  assert.equal(lastSeen, normalSeen);
  assert.equal(lastSeen.tr.length, 1);

  assert.equal(q.item, null);
  assert.equal(a.item, 'leftovers');
  assert.equal(a.hp, 25 + Math.max(1, Math.round(130 * SNATCH.drain)));
  assert.equal(a.hp, 41);
  assert.equal(world.fx.length, 1);
  assert.deepEqual(world.fx[0], { k: 'feed', s: "Ash snatched Pidgey's item!" });
  assert.equal(world.randCalls, 0);
  assert.deepEqual(snatchFor(world, 'p1'), { stole: 1, denied: 0, healed: 16 });

  const cbSnap = comebackSnapshot(world, a);
  const snSnap = snatchSnapshot(world, a);
  assert.deepEqual(cbSnap, { on: 1, p: { p1: [75, 10, 1, 130] } });
  assert.deepEqual(snSnap, { p: { p1: [1, 0, 16] }, l: { q: 'w1', item: 'leftovers' } });
  const f = { [comeback.id]: cbSnap, [snatch.id]: snSnap };
  assert.deepEqual(Object.keys(f), ['comeback-mods', 'item-snatch']);
  assert.equal(Object.prototype.hasOwnProperty.call(cbSnap, 'item-snatch'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(snSnap, 'comeback-mods'), false);
  assert.equal(cbSnap.p.p1.length, 4);
  assert.equal(snSnap.p.p1.length, 3);
  assert.ok(JSON.stringify(cbSnap).length <= 2048);
  assert.ok(JSON.stringify(snSnap).length <= 2048);
});

test('integration: P1-F6 exports present; itemSnatch hook refusal denies without item/HP change', () => {
  assert.equal(typeof abilityHooks.createHookRegistry, 'function');
  assert.equal(typeof abilityHooks.defineTrait, 'function');
  assert.equal(typeof abilityHooks.traitFor, 'function');
  const registry = abilityHooks.createHookRegistry();
  assert.equal(typeof registry.has, 'function');
  assert.equal(registry.has('missing'), false);
  assert.ok(Object.isFrozen(abilityHooks.HOOK_NAMES));
  assert.equal(typeof conditions.createConditionSet, 'function');
  assert.equal(typeof conditions.defineCondition, 'function');
  const set = conditions.createConditionSet();
  assert.equal(typeof set.has, 'function');
  assert.equal(set.has('w1', 'burn'), false);
  assert.equal(conditions.getCondition('burn').id, 'burn');

  const world = mkWorld(seedFor('p1', 'w1'));
  initSnatch(world);
  const { a, q } = addPair(world);
  world.abilityHooks = {
    hasHook(target, name) {
      return name === 'itemSnatch' && (target === q || target === q.id);
    },
  };
  const res = busEmit(world, 'dmg', { a: 'p1', q: 'w1', v: 100, e: 1, c: 0 });
  assert.equal(res.vetoed, false);
  assert.deepEqual(snatchFor(world, 'p1'), { stole: 0, denied: 1, healed: 0 });
  assert.equal(a.item, null);
  assert.equal(q.item, 'leftovers');
  assert.equal(a.hp, 25);
  assert.equal(world.fx.length, 0);
  assert.equal(world.randCalls, 0);

  delete world.abilityHooks;
  busEmit(world, 'dmg', { a: 'p1', q: 'w1', v: 100, e: 1, c: 0 });
  assert.equal(a.item, 'leftovers');
  assert.equal(q.item, null);
  assert.equal(a.hp, 37);
  assert.deepEqual(snatchFor(world, 'p1'), { stole: 1, denied: 1, healed: 12 });
});

test('integration: two worlds keep bus, state and snapshots isolated', () => {
  const seed = seedFor('p1', 'w1');
  const wA = mkWorld(seed);
  const wB = mkWorld(seed);
  for (const w of [wA, wB]) {
    initComeback(w);
    initSnatch(w);
  }
  const A = addPair(wA);
  const B = addPair(wB);
  busEmit(wA, 'dmg', { a: 'p1', q: 'w1', v: 100, e: 1, c: 0 });

  assert.equal(A.a.item, 'leftovers');
  assert.equal(A.a.hp, 41);
  assert.equal(wA.fx.length, 1);
  assert.equal(B.a.item, null);
  assert.equal(B.q.item, 'leftovers');
  assert.equal(B.a.hp, 25);
  assert.equal(wB.fx.length, 0);
  assert.equal(snatchFor(wB, 'p1'), null);
  assert.equal(snatchSnapshot(wB, B.a), undefined);
  assert.equal(comebackSnapshot(wB, B.a), undefined);
  assert.equal(wB.randCalls, 0);

  busEmit(wB, 'dmg', { a: 'p1', q: 'w1', v: 100, e: 1, c: 0 });
  assert.equal(B.a.item, 'leftovers');
  assert.equal(B.a.hp, 41);
  assert.equal(snatchFor(wA, 'p1').stole, 1);
  assert.equal(snatchFor(wB, 'p1').stole, 1);
  assert.equal(wA.fx.length, 1);
  assert.equal(wB.fx.length, 1);
});
