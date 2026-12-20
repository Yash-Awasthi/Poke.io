import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const parentPath = path.join(ROOT, 'public/js/features/trade-offers.js');
const modelPath = path.join(ROOT, 'public/js/features/parts/trade-offers/model.js');
const drawPath = path.join(ROOT, 'public/js/features/parts/trade-offers/draw.js');
const panelPath = path.join(ROOT, 'public/js/features/parts/trade-offers/panel.js');

const parent = await import('../public/js/features/trade-offers.js');
const model = await import('../public/js/features/parts/trade-offers/model.js');
const draw = await import('../public/js/features/parts/trade-offers/draw.js');
const panelPart = await import('../public/js/features/parts/trade-offers/panel.js');

const OFFERS = [
  [100, 1, 2, 'item', 20, 'Potion'],
  [101, 2, 1, 'item', 15, 'Ball'],
  [102, 1, 2, 'mon', 9, 'Pikachu'],
];
const ROWS = [
  { id: 1, n: 'Ash', x: 0, y: 0, r: 10 },
  { id: 2, n: 'Misty', x: 100, y: 0, r: 10 },
  { id: 3, n: 'Wild', x: 20, y: 0, w: 1 },
  { id: 4, n: 'Dead', x: 20, y: 0, dead: 1 },
];

function fixture(extra = {}) {
  return {
    id: 1,
    now: 50,
    W: 800,
    H: 600,
    me: { id: 1 },
    snap: { t: 10, p: ROWS },
    f: {
      'trade-offers': {
        o: OFFERS,
        d: [
          [4, 7],
          [1, 3],
        ],
      },
    },
    send(msg) {
      (this.sent ||= []).push(msg);
    },
    ...extra,
  };
}

function recordingCtx() {
  const calls = [];
  const ctx = { canvas: { width: 800, height: 600 }, calls };
  for (const m of ['save', 'restore', 'beginPath', 'moveTo', 'lineTo', 'quadraticCurveTo', 'closePath', 'fill', 'stroke', 'arc', 'fillRect', 'strokeRect', 'fillText', 'setLineDash']) {
    ctx[m] = (...args) => {
      calls.push([m, ...args]);
    };
  }
  ctx.measureText = text => {
    calls.push(['measureText', text]);
    return { width: 30 };
  };
  return ctx;
}

function makeElement(tag) {
  return {
    tagName: tag.toUpperCase(),
    style: {},
    children: [],
    parentNode: null,
    id: '',
    textContent: '',
    disabled: false,
    isConnected: true,
    listeners: {},
    setAttribute(k, v) {
      this[k] = v;
    },
    appendChild(child) {
      if (child.parentNode) child.parentNode.children = child.parentNode.children.filter(x => x !== child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    addEventListener(type, fn) {
      this.listeners[type] = fn;
    },
  };
}

function makeDocument() {
  const hud = makeElement('div');
  hud.id = 'hud';
  const body = makeElement('body');
  return {
    body,
    createElement: makeElement,
    getElementById(id) {
      return id === 'hud' ? hud : null;
    },
  };
}

test('partition: each original region symbol lives in exactly one part', () => {
  const sources = {
    model: fs.readFileSync(modelPath, 'utf8'),
    draw: fs.readFileSync(drawPath, 'utf8'),
    panel: fs.readFileSync(panelPath, 'utf8'),
  };
  const markers = {
    model: [
      'const ID =',
      'const RANGE = 240',
      'function resetUI',
      'function resetIfNeeded',
      'function isHuman',
      'function humans',
      'function nearestHuman',
      'function incoming',
      'function outgoing',
      'function newest',
      'function rowName',
      'function sendMsg',
      'function onSnapshot',
    ],
    draw: ['function roundRectPath', 'function drawBubble', 'function drawHourglass', 'function drawWorld', 'function stripBox', 'function drawHud'],
    panel: [
      'function keyBracketLeft',
      'function keyBracketRight',
      'function keyBackslash',
      'export const keys',
      'function stylePanel',
      'function styleButton',
      'function makeButton',
      'function ensurePanel',
      'function panel',
    ],
  };
  for (const [owner, list] of Object.entries(markers)) {
    for (const marker of list) {
      for (const [part, src] of Object.entries(sources)) {
        const count = src.split(marker).length - 1;
        assert.equal(count, owner === part ? 1 : 0, `${marker} should be in ${owner} only (${part}=${count})`);
      }
    }
  }
  const parentSrc = fs.readFileSync(parentPath, 'utf8');
  assert.equal(parentSrc.split('parts/trade-offers/model.js').length - 1, 1);
  assert.equal(parentSrc.split('parts/trade-offers/draw.js').length - 1, 1);
  assert.equal(parentSrc.split('parts/trade-offers/panel.js').length - 1, 1);
  for (const marker of [...markers.model, ...markers.draw, ...markers.panel]) assert.ok(!parentSrc.includes(marker), `parent should not define ${marker}`);
  for (const [part, src] of Object.entries(sources)) {
    assert.ok(!/from\s+['"][^'"]*\/trade-offers\.js['"]/.test(src), `${part} must not import the parent`);
    assert.ok(!/['"]\.\.\/trade-offers\.js['"]/.test(src), `${part} must not reference the parent`);
  }
  assert.ok(sources.draw.includes("from '../../../tokens.js'"));
  assert.ok(sources.panel.includes("from '../../../tokens.js'"));
  assert.ok(!sources.model.includes('tokens.js'));
});

test('exports: exact named surface, default identity and keys identity', () => {
  const named = Object.keys(parent)
    .filter(k => k !== 'default')
    .sort();
  assert.deepEqual(named, ['drawHud', 'drawWorld', 'keys', 'onSnapshot', 'panel']);
  assert.equal(parent.onSnapshot, model.onSnapshot);
  assert.equal(parent.drawWorld, draw.drawWorld);
  assert.equal(parent.drawHud, draw.drawHud);
  assert.equal(parent.panel, panelPart.panel);
  assert.equal(parent.keys, panelPart.keys);
  assert.deepEqual(Object.keys(parent.keys).sort(), ['Backslash', 'BracketLeft', 'BracketRight']);
  assert.equal(parent.default.id, 'trade-offers');
  assert.equal(parent.default.on, true);
  assert.equal(parent.default.onSnapshot, parent.onSnapshot);
  assert.equal(parent.default.drawWorld, parent.drawWorld);
  assert.equal(parent.default.drawHud, parent.drawHud);
  assert.equal(parent.default.keys, parent.keys);
  assert.equal(parent.default.panel, parent.panel);
});

test('model: snapshot, filters, names and resets preserve parity', () => {
  assert.equal(model.RANGE, 240);
  assert.equal(model.ID, 'trade-offers');
  const state = fixture();
  model.onSnapshot(state, state.f);
  assert.equal(model.UI.t, 10);
  assert.equal(model.UI.id, 1);
  assert.equal(model.UI.done, 3);
  assert.equal(model.UI.offers.length, 3);
  assert.equal(model.UI.sentAt, 50);
  assert.deepEqual([...model.UI.selfIds], [100, 102]);
  assert.deepEqual(
    model.incoming(state).map(o => o[0]),
    [101],
  );
  assert.deepEqual(
    model.outgoing(state).map(o => o[0]),
    [100, 102],
  );
  assert.equal(model.newest(model.incoming(state))[0], 101);
  assert.equal(model.newest(model.outgoing(state))[0], 102);
  assert.equal(model.newest([]), null);
  assert.equal(model.rowName(state, 1), 'Ash');
  assert.equal(model.rowName(state, 2), 'Misty');
  assert.equal(model.rowName(state, 99), 'Trainer');
  assert.equal(model.rowName({ id: 5, snap: { p: [] } }, 5), 'You');
  assert.deepEqual(
    model.humans(state).map(r => r.id),
    [1, 2, 4],
  );
  assert.equal(model.nearestHuman(state, ROWS[0]).id, 2);
  model.onSnapshot(state, state.f);
  assert.equal(model.UI.sentAt, 50);
  state.now = 80;
  const fresh = fixture({ now: 80 });
  fresh.f['trade-offers'].o = [...OFFERS, [103, 1, 2, 'item', 5, 'Antidote']];
  model.onSnapshot(fresh, fresh.f);
  assert.equal(model.UI.sentAt, 80);
  model.onSnapshot(fresh, { 'trade-offers': { o: [], d: [] } });
  assert.equal(model.UI.offers.length, 0);
  assert.equal(model.UI.done, 0);
  const back = fixture({ snap: { t: 5, p: ROWS } });
  model.onSnapshot(back, back.f);
  assert.equal(model.UI.t, 5);
  assert.equal(model.UI.offers.length, 3);
  model.onSnapshot(null, null);
  model.onSnapshot({ id: 9, snap: { t: 1, p: [] } }, {});
  assert.equal(model.UI.id, 9);
  assert.equal(model.UI.offers.length, 0);
  assert.equal(model.UI.done, 0);
});

test('keys: payloads, shift branches and false guards', () => {
  const state = fixture();
  model.onSnapshot(state, state.f);
  assert.equal(parent.keys.BracketLeft(state, {}), true);
  assert.deepEqual(state.sent.pop(), { f: 'trade-offers', op: 'offer', to: 2, kind: 'item' });
  assert.equal(parent.keys.BracketLeft(state, { shiftKey: true }), true);
  assert.deepEqual(state.sent.pop(), { f: 'trade-offers', op: 'offer', to: 2, kind: 'mon' });
  assert.equal(parent.keys.BracketRight(state), true);
  assert.deepEqual(state.sent.pop(), { f: 'trade-offers', op: 'accept', from: 2 });
  assert.equal(parent.keys.Backslash(state, {}), true);
  assert.deepEqual(state.sent.pop(), { f: 'trade-offers', op: 'decline', from: 2 });
  assert.equal(parent.keys.Backslash(state, { shiftKey: true }), true);
  assert.deepEqual(state.sent.pop(), { f: 'trade-offers', op: 'cancel' });
  assert.equal(parent.keys.Backslash(state, { shiftKey: true }), true);
  assert.deepEqual(state.sent.pop(), { f: 'trade-offers', op: 'cancel' });
  assert.equal(parent.keys.BracketLeft(null, {}), false);
  assert.equal(parent.keys.BracketLeft({ id: 1 }, {}), false);
  assert.equal(parent.keys.Backslash(null, {}), false);
  assert.equal(parent.keys.Backslash({ id: null }, {}), false);
  const far = fixture({
    snap: {
      t: 20,
      p: [
        { id: 1, x: 0, y: 0 },
        { id: 2, x: 1000, y: 0 },
      ],
    },
  });
  model.onSnapshot(far, far.f);
  far.f = { 'trade-offers': { o: [[200, 2, 1, 'item', 5, 'Ball']], d: [] } };
  model.onSnapshot(far, far.f);
  assert.equal(parent.keys.BracketLeft(far, {}), false);
  assert.equal(far.sent?.length || 0, 0);
  const outOnly = fixture();
  outOnly.f = { 'trade-offers': { o: [[300, 1, 2, 'item', 5, 'Ball']], d: [] } };
  model.onSnapshot(outOnly, outOnly.f);
  assert.equal(parent.keys.BracketRight(outOnly), false);
  assert.equal(parent.keys.Backslash(outOnly, {}), false);
  const none = fixture();
  model.onSnapshot(none, { 'trade-offers': { o: [], d: [] } });
  assert.equal(parent.keys.Backslash(none, { shiftKey: true }), false);
  assert.equal(none.sent?.length || 0, 0);
});

test('draw: world and HUD recording parity plus empty-state guards', () => {
  const state = fixture();
  model.onSnapshot(state, state.f);
  const ctx = recordingCtx();
  draw.drawWorld(ctx, null, state);
  assert.equal(ctx.calls[0][0], 'save');
  assert.equal(ctx.calls.at(-1)[0], 'restore');
  const names = ctx.calls.map(c => c[0]);
  assert.ok(names.includes('arc'));
  assert.ok(names.includes('quadraticCurveTo'));
  assert.ok(ctx.calls.some(c => c[0] === 'setLineDash' && c[1].length === 2 && c[1][0] === 6));
  assert.ok(names.filter(n => n === 'stroke').length >= 2);
  assert.ok(names.filter(n => n === 'fill').length >= 4);
  draw.drawWorld(recordingCtx(), null, { id: null, snap: { p: [] } });
  draw.drawWorld(recordingCtx(), null, null);
  draw.drawWorld(null, null, state);

  const hudCtx = recordingCtx();
  draw.drawHud(hudCtx, state);
  assert.equal(hudCtx.calls[0][0], 'save');
  assert.equal(hudCtx.calls.at(-1)[0], 'restore');
  const texts = hudCtx.calls.filter(c => c[0] === 'fillText').map(c => c[1]);
  assert.ok(texts.includes('Misty offers partner Ball — [ accept / \\ decline  (15s)'));
  assert.ok(texts.includes('Trades confirmed: 3'));
  assert.equal(hudCtx.calls.find(c => c[0] === 'fillRect')[0], 'fillRect');

  const outState = fixture({ now: 60 });
  outState.f = { 'trade-offers': { o: [[400, 1, 2, 'item', 12, 'Potion']], d: [] } };
  model.onSnapshot(outState, outState.f);
  const outCtx = recordingCtx();
  draw.drawHud(outCtx, outState);
  const outTexts = outCtx.calls.filter(c => c[0] === 'fillText').map(c => c[1]);
  assert.ok(outTexts.includes('Waiting for Misty · 12s · Shift+\\ cancel'));
  assert.ok(outTexts.includes('Sent!'));

  const emptyCtx = recordingCtx();
  draw.drawHud(emptyCtx, { id: 1, me: null });
  draw.drawHud(emptyCtx, { id: 1, me: {}, W: 100, H: 100 });
  draw.drawHud(emptyCtx, null);
  draw.drawHud(null, state);
  assert.equal(emptyCtx.calls.length, 0);
});

test('panel: DOM contract, disabled state, memoization and button wiring', () => {
  const doc = makeDocument();
  globalThis.document = doc;
  try {
    model.resetUI(1, 10);
    Object.assign(model.UI, { el: null, span: null, accept: null, decline: null });
    const state = fixture();
    model.onSnapshot(state, state.f);
    parent.panel(state);
    const root = doc.body ? doc.getElementById('hud').children.find(c => c.id === 'feat-trade-offers') : null;
    assert.ok(root, 'panel root exists');
    assert.equal(root.parentNode, doc.getElementById('hud'));
    assert.equal(root.getAttribute?.('aria-live') ?? root['aria-live'], 'polite');
    const [span, accept, decline] = root.children;
    assert.equal(root.children.length, 3);
    assert.equal(accept.type, 'button');
    assert.equal(accept.textContent, 'Accept');
    assert.equal(decline.textContent, 'Decline');
    assert.equal(accept.disabled, false);
    assert.equal(decline.disabled, false);
    assert.match(span.textContent, /Trade history: 3 confirmed\./);
    assert.ok(span.textContent.includes('Incoming: Misty → Ball (15s)'));
    assert.ok(span.textContent.includes('Outgoing: Potion → Misty (20s)'));
    assert.ok(span.textContent.includes('Outgoing: Pikachu → Misty (9s)'));
    accept.listeners.click();
    assert.deepEqual(state.sent.pop(), { f: 'trade-offers', op: 'accept', from: 2 });
    decline.listeners.click();
    assert.deepEqual(state.sent.pop(), { f: 'trade-offers', op: 'decline', from: 2 });
    const rootRef = root;
    parent.panel(state);
    assert.equal(doc.getElementById('hud').children.filter(c => c.id === 'feat-trade-offers').length, 1);
    assert.equal(model.UI.el, rootRef);
    const quietState = fixture();
    model.onSnapshot(quietState, { 'trade-offers': { o: [], d: [] } });
    parent.panel(quietState);
    assert.equal(accept.disabled, true);
    assert.equal(decline.disabled, true);
    assert.ok(span.textContent.includes('No trade offers. Stand near a trainer: [ item, Shift+[ partner.'));
    parent.panel({ id: 1, snap: { t: 20 }, me: null });
    assert.equal(span.textContent, 'Trade offers: spectating');
    assert.equal(accept.disabled, true);
    assert.equal(decline.disabled, true);
  } finally {
    delete globalThis.document;
  }
  assert.doesNotThrow(() => parent.panel(null));
});
