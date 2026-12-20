import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as mystery from '../public/js/features/relic-mystery.js';
import * as offer from '../public/js/features/relic-offer.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

function readFeature(rel) {
  return fs.readFileSync(path.join(root, 'public', 'js', 'features', rel), 'utf8');
}

function countOccurrences(text, needle) {
  let count = 0;
  let from = 0;
  for (;;) {
    const at = text.indexOf(needle, from);
    if (at === -1) break;
    count++;
    from = at + needle.length;
  }
  return count;
}

function importsOf(src) {
  const out = [];
  const re = /from\s+['"]([^'"]+)['"]/g;
  let match = null;
  while ((match = re.exec(src))) out.push(match[1]);
  return out;
}

function makeNode(tag) {
  const node = {
    tagName: String(tag).toUpperCase(),
    id: '',
    style: {},
    children: [],
    parentNode: null,
    textContent: '',
    type: '',
    listeners: null,
    appendChild(child) {
      if (child) child.parentNode = node;
      node.children.push(child);
      return child;
    },
    removeChild(child) {
      const i = node.children.indexOf(child);
      if (i >= 0) node.children.splice(i, 1);
      if (child) child.parentNode = null;
      return child;
    },
    replaceChildren(...nodes) {
      for (const c of node.children) if (c) c.parentNode = null;
      node.children.length = 0;
      for (const n of nodes) node.appendChild(n);
    },
    setAttribute(k, v) {
      node[k] = v;
    },
    addEventListener(type, fn) {
      if (!node.listeners) node.listeners = {};
      node.listeners[type] = fn;
    },
    click() {
      if (typeof node.onclick === 'function') node.onclick();
      if (node.listeners && typeof node.listeners.click === 'function') node.listeners.click();
    },
  };
  Object.defineProperty(node, 'childNodes', { get: () => node.children });
  return node;
}

function makeDoc() {
  const doc = {
    created: [],
    byId: Object.create(null),
    createElement(tag) {
      const node = makeNode(tag);
      doc.created.push(node);
      return node;
    },
    getElementById(id) {
      return Object.prototype.hasOwnProperty.call(doc.byId, id) ? doc.byId[id] : null;
    },
  };
  doc.body = makeNode('body');
  doc.hud = makeNode('div');
  doc.hud.id = 'hud';
  doc.byId.hud = doc.hud;
  return doc;
}

function flatten(node, out = []) {
  if (!node) return out;
  if (node.textContent) out.push(node.textContent);
  if (Array.isArray(node.children)) for (const c of node.children) flatten(c, out);
  return out;
}

function buttonsOf(node, out = []) {
  if (!node) return out;
  if (node.tagName === 'BUTTON') out.push(node);
  if (Array.isArray(node.children)) for (const c of node.children) buttonsOf(c, out);
  return out;
}

function recordingCtx() {
  const calls = [];
  const ctx = {
    canvas: { width: 800, height: 600 },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textAlign: '',
    textBaseline: '',
    calls,
    save() {
      calls.push({ op: 'save' });
    },
    restore() {
      calls.push({ op: 'restore' });
    },
    beginPath() {
      calls.push({ op: 'beginPath' });
    },
    arc(x, y, r, s, e) {
      calls.push({ op: 'arc', x, y, r, s, e });
    },
    stroke() {
      calls.push({ op: 'stroke', style: ctx.strokeStyle, alpha: ctx.globalAlpha, lineWidth: ctx.lineWidth });
    },
    moveTo(x, y) {
      calls.push({ op: 'moveTo', x, y });
    },
    lineTo(x, y) {
      calls.push({ op: 'lineTo', x, y });
    },
    closePath() {
      calls.push({ op: 'closePath' });
    },
    fill() {
      calls.push({ op: 'fill', style: ctx.fillStyle });
    },
    fillRect(x, y, w, h) {
      calls.push({ op: 'fillRect', x, y, w, h, style: ctx.fillStyle });
    },
    strokeRect(x, y, w, h) {
      calls.push({ op: 'strokeRect', x, y, w, h, style: ctx.strokeStyle });
    },
    fillText(text, x, y) {
      calls.push({ op: 'fillText', text, x, y, style: ctx.fillStyle, font: ctx.font, align: ctx.textAlign, baseline: ctx.textBaseline });
    },
    strokeText(text, x, y) {
      calls.push({ op: 'strokeText', text, x, y, style: ctx.strokeStyle });
    },
  };
  return ctx;
}

test('relic-mystery and relic-offer split into state, draw and panel parts without parent imports', () => {
  const mState = readFeature('parts/relic-mystery/state.js');
  const mDraw = readFeature('parts/relic-mystery/draw.js');
  const mPanel = readFeature('parts/relic-mystery/panel.js');
  const oState = readFeature('parts/relic-offer/state.js');
  const oDraw = readFeature('parts/relic-offer/draw.js');
  const oPanel = readFeature('parts/relic-offer/panel.js');
  const mParent = readFeature('relic-mystery.js');
  const oParent = readFeature('relic-offer.js');

  const partition = [
    [mState, [mDraw, mPanel], ['clearPanelNodes', 'resetUI', 'playerRow', 'onSnapshot', 'nearest']],
    [mDraw, [mState, mPanel], ['drawRing', 'drawDiamond', 'drawTitle', 'drawWorld', 'drawHud']],
    [mPanel, [mState, mDraw], ['styleNode', 'panelText', 'sendEcho', 'buildPanelBody', 'ensurePanel', 'panel']],
    [oState, [oDraw, oPanel], ['isNum', 'resetUI', 'syncCache', 'parseRow', 'readRows', 'onSnapshot', 'nameOf', 'splitRows']],
    [oDraw, [oState, oPanel], ['drawHud']],
    [
      oPanel,
      [oState, oDraw],
      ['docOf', 'paint', 'stylesFor', 'makeEl', 'makeButton', 'appendNode', 'ensurePanel', 'fire', 'buildModel', 'modelKey', 'plainLines', 'clearPanel', 'renderPanel', 'panel'],
    ],
  ];
  for (const [own, others, names] of partition) {
    for (const name of names) {
      const needle = `function ${name}(`;
      assert.equal(countOccurrences(own, needle), 1, `${name} should be defined once in its part`);
      for (const other of others) assert.equal(countOccurrences(other, needle), 0, `${name} must not leak into another part`);
    }
  }

  assert.ok(mState.includes('const RING_R = 28;'));
  assert.ok(mState.includes('const PULSE_MS = 1400;'));
  assert.ok(mState.includes("const ID = 'relic-mystery';"));
  assert.ok(mDraw.includes('const radius = (RING_R + 4 * pulse) / z;'));
  assert.ok(mPanel.includes("el.id = 'feat-relic-mystery';"));
  assert.ok(oState.includes('Object.freeze({ x: 12, lift: 56, cap: 74, w: 158, h: 22, padX: 8,'));
  assert.ok(oState.includes('row.to === state.id'));
  assert.ok(oDraw.includes("'RELIC OFFER ' + incoming.length"));
  assert.ok(oPanel.includes("'feat-' + ID"));
  assert.ok(mDraw.includes("from '../../../tokens.js'"));
  assert.ok(mPanel.includes("from '../../../tokens.js'"));
  assert.ok(oDraw.includes("from '../../../tokens.js'"));
  assert.ok(oPanel.includes("from '../../../tokens.js'"));

  for (const src of [mState, mDraw, mPanel, oState, oDraw, oPanel]) {
    assert.equal(/from\s+['"][^'"]*relic-mystery\.js['"]/.test(src), false);
    assert.equal(/from\s+['"][^'"]*relic-offer\.js['"]/.test(src), false);
    assert.equal(src.includes('../relic-mystery'), false);
    assert.equal(src.includes('../relic-offer'), false);
  }

  assert.deepEqual(importsOf(mParent), ['./parts/relic-mystery/state.js', './parts/relic-mystery/draw.js', './parts/relic-mystery/panel.js']);
  assert.deepEqual(importsOf(oParent), ['./parts/relic-offer/state.js', './parts/relic-offer/draw.js', './parts/relic-offer/panel.js']);
  for (const name of ['drawRing', 'drawDiamond', 'drawTitle', 'buildPanelBody', 'panelText', 'sendEcho']) {
    assert.equal(countOccurrences(mParent, `function ${name}(`), 0);
  }
  for (const name of ['stylesFor', 'makeEl', 'makeButton', 'renderPanel', 'buildModel']) {
    assert.equal(countOccurrences(oParent, `function ${name}(`), 0);
  }
  assert.ok(mParent.trim().split(/\r?\n/).length <= 20);
  assert.ok(oParent.trim().split(/\r?\n/).length <= 20);
});

test('parent export surfaces stay exact and defaults keep id, on and hooks', () => {
  assert.deepEqual(Object.keys(mystery).sort(), ['UI', 'default', 'drawHud', 'drawWorld', 'nearest', 'onSnapshot', 'panel'].sort());
  assert.deepEqual(Object.keys(mystery.default).sort(), ['drawHud', 'drawWorld', 'id', 'on', 'onSnapshot', 'panel'].sort());
  assert.equal(mystery.default.id, 'relic-mystery');
  assert.equal(mystery.default.on, true);
  assert.equal(mystery.default.onSnapshot, mystery.onSnapshot);
  assert.equal(mystery.default.drawWorld, mystery.drawWorld);
  assert.equal(mystery.default.drawHud, mystery.drawHud);
  assert.equal(mystery.default.panel, mystery.panel);
  assert.deepEqual(Object.keys(mystery.UI).sort(), ['built', 'done', 'e', 'el', 'html', 'id', 't', 'total'].sort());

  assert.deepEqual(Object.keys(offer).sort(), ['default', 'drawHud', 'nameOf', 'onSnapshot', 'panel'].sort());
  assert.deepEqual(Object.keys(offer.default).sort(), ['drawHud', 'id', 'on', 'onSnapshot', 'panel'].sort());
  assert.equal(offer.default.id, 'relic-offer');
  assert.equal(offer.default.on, true);
  assert.equal(offer.default.onSnapshot, offer.onSnapshot);
  assert.equal(offer.default.drawHud, offer.drawHud);
  assert.equal(offer.default.panel, offer.panel);
});

test('relic-mystery snapshot caps rows, parses fields and finds nearest', () => {
  const state = {
    id: 7,
    snap: {
      t: 10,
      p: [
        { id: 7, x: 0, y: 0 },
        { id: 8, x: 90, y: 0 },
      ],
    },
  };
  const raw = [
    [0, 40, 0, 1, 2, 'Alpha'],
    [1, 100, 0, 0, 1, 'Beta'],
    [2, 800, 0, 0, 0, 'Far'],
    [3, 800, 0, 1, 4, 'FarReady'],
    'bad',
    [4, 5, 5, 0, 0],
    [5, 500, 0, 0, 0, 'X'.repeat(40)],
    [6, 200, 0, 0, 0, 'G'],
    [7, 300, 0, 0, 0, 'H'],
    [8, 350, 0, 0, 0, 'I'],
    [9, 360, 0, 0, 0, 'J'],
  ];
  mystery.onSnapshot(state, {
    'relic-mystery': {
      e: raw,
      p: [
        [7, 3.4, 25],
        [8, 99, 99],
      ],
    },
  });
  assert.equal(mystery.UI.e.length, 8);
  assert.deepEqual(mystery.UI.e[0], { r: 0, x: 40, y: 0, ready: 1, s: 2, title: 'Alpha' });
  assert.deepEqual(mystery.UI.e[1], { r: 1, x: 100, y: 0, ready: 0, s: 1, title: 'Beta' });
  assert.equal(mystery.UI.e[4].title, 'X'.repeat(32));
  assert.equal(
    mystery.UI.e.some(row => row.title === 'J'),
    false,
  );
  assert.equal(mystery.UI.done, 3);
  assert.equal(mystery.UI.total, 25);
  const near = mystery.nearest(state);
  assert.ok(near);
  assert.equal(near.row, mystery.UI.e[0]);
  assert.equal(near.dist, 40);
  assert.equal(mystery.nearest(null), null);
  assert.equal(mystery.nearest({ id: null }), null);
  assert.equal(mystery.nearest({ id: 7, snap: { p: [] } }), null);

  mystery.onSnapshot(state, {
    'relic-mystery': {
      e: [],
      p: [
        [7, 2.6, 0],
        [8, 5, 10],
      ],
    },
  });
  assert.equal(mystery.UI.e.length, 0);
  assert.equal(mystery.UI.done, 3);
  assert.equal(mystery.UI.total, 25);
  assert.equal(mystery.nearest(state), null);
});

test('relic-mystery drawWorld and drawHud preserve pulse, near/far and HUD parity', () => {
  const state = {
    id: 21,
    me: { id: 21 },
    W: 800,
    H: 600,
    now: 0,
    snap: { t: 10, p: [{ id: 21, x: 0, y: 0 }] },
  };
  mystery.onSnapshot(state, {
    'relic-mystery': {
      e: [
        [0, 100, 0, 0, 2, 'Cave'],
        [1, 800, 0, 0, 0, 'Far'],
        [2, 500, 0, 1, 4, 'ReadyMid'],
        [3, 50, 0, 1, 4, 'ReadyNear'],
      ],
      p: [[21, 3, 25]],
    },
  });
  const RING = ['save', 'beginPath', 'arc', 'stroke', 'restore'];
  const DIAMOND = ['save', 'beginPath', 'moveTo', 'lineTo', 'lineTo', 'lineTo', 'closePath', 'fill', 'restore'];
  const TITLE = ['save', 'strokeText', 'fillText', 'restore'];
  const expectedOps = ['save', ...RING, ...TITLE, ...RING, ...DIAMOND, ...RING, ...DIAMOND, ...TITLE, 'restore'];
  const ctx = recordingCtx();
  mystery.drawWorld(ctx, { z: 1 }, state);
  assert.deepEqual(
    ctx.calls.map(c => c.op),
    expectedOps,
  );

  const arcs = ctx.calls.filter(c => c.op === 'arc');
  assert.equal(arcs.length, 3);
  const p2 = 0.5 + 0.5 * Math.sin(2);
  const p3 = 0.5 + 0.5 * Math.sin(3);
  assert.equal(arcs[0].x, 100);
  assert.equal(arcs[0].y, 0);
  assert.ok(Math.abs(arcs[0].r - 30) < 1e-9);
  assert.equal(arcs[1].x, 500);
  assert.ok(Math.abs(arcs[1].r - (28 + 4 * p2)) < 1e-9);
  assert.equal(arcs[2].x, 50);
  assert.ok(Math.abs(arcs[2].r - (28 + 4 * p3)) < 1e-9);

  const strokes = ctx.calls.filter(c => c.op === 'stroke');
  assert.equal(strokes.length, 3);
  assert.equal(strokes[0].alpha, 0.25);
  assert.equal(strokes[1].alpha, 0.75);
  assert.equal(strokes[2].alpha, 0.75);
  assert.equal(strokes[0].lineWidth, 2);
  assert.equal(strokes[1].style, strokes[2].style);
  assert.notEqual(strokes[0].style, strokes[1].style);
  const fills = ctx.calls.filter(c => c.op === 'fill');
  assert.equal(fills.length, 2);
  assert.equal(fills[0].style, fills[1].style);
  const labels = ctx.calls.filter(c => c.op === 'fillText');
  assert.deepEqual(
    labels.map(c => c.text),
    ['Cave', 'ReadyNear'],
  );
  assert.deepEqual(
    labels.map(c => c.x),
    [100, 50],
  );
  assert.deepEqual(
    labels.map(c => c.y),
    [-40, -40],
  );
  assert.equal(labels[0].font, 'bold 10px sans-serif');
  assert.equal(labels[0].align, 'center');
  assert.equal(labels[0].baseline, 'alphabetic');
  const outlines = ctx.calls.filter(c => c.op === 'strokeText');
  assert.deepEqual(
    outlines.map(c => c.text),
    ['Cave', 'ReadyNear'],
  );

  const zctx = recordingCtx();
  mystery.drawWorld(zctx, { z: 2 }, state);
  const zarcs = zctx.calls.filter(c => c.op === 'arc');
  assert.ok(Math.abs(zarcs[0].r - 15) < 1e-9);
  assert.ok(Math.abs(zarcs[1].r - (28 + 4 * p2) / 2) < 1e-9);
  const zstrokes = zctx.calls.filter(c => c.op === 'stroke');
  assert.equal(zstrokes[0].lineWidth, 1);

  const hctx = recordingCtx();
  mystery.drawHud(hctx, state);
  const rect = hctx.calls.find(c => c.op === 'fillRect');
  assert.deepEqual({ x: rect.x, y: rect.y, w: rect.w, h: rect.h }, { x: 12, y: 96, w: 150, h: 22 });
  const srect = hctx.calls.find(c => c.op === 'strokeRect');
  assert.deepEqual({ x: srect.x, y: srect.y, w: srect.w, h: srect.h }, { x: 12, y: 96, w: 150, h: 22 });
  const text = hctx.calls.find(c => c.op === 'fillText');
  assert.equal(text.text, 'ECHOES 3/25');
  assert.equal(text.x, 20);
  assert.equal(text.y, 107);
  assert.equal(text.font, 'bold 10px sans-serif');
  assert.equal(text.align, 'left');
  assert.equal(text.baseline, 'middle');

  const low = recordingCtx();
  mystery.drawHud(low, { ...state, H: 100 });
  assert.equal(low.calls.find(c => c.op === 'fillRect').y, 66);
});

test('relic-mystery panel renders Echo text, sends echo and memoises updates', () => {
  const doc = makeDoc();
  globalThis.document = doc;
  try {
    const sent = [];
    const state = {
      id: 31,
      me: { id: 31 },
      snap: { t: 50, p: [{ id: 31, x: 0, y: 0 }] },
      send(payload) {
        sent.push(payload);
      },
    };
    mystery.onSnapshot(state, { 'relic-mystery': { e: [[0, 100, 0, 0, 2, 'Cave']], p: [[31, 4, 25]] } });
    mystery.panel(state);
    assert.equal(doc.hud.children.length, 1);
    const el = doc.hud.children[0];
    assert.equal(el.id, 'feat-relic-mystery');
    assert.equal(el['aria-live'], 'polite');
    assert.equal(el.style.display, 'block');
    assert.equal(el.style.maxWidth, '300px');
    assert.equal(el.children.length, 4);
    assert.equal(el.children[0].textContent, 'Mystery Echoes â€” 4/25');
    assert.equal(el.children[1].textContent, 'Finish a region mystery, then return to its relic in the matching season or after beating a travelling trainer.');
    assert.equal(el.children[2].textContent, 'Nearest: Cave â€” 25 paces â€” season 3 or trainer win needed');
    assert.equal(el.children[3].textContent, 'Echo');
    assert.equal(el.children[3].type, 'button');
    assert.equal(el.children[3].style.display, 'inline-block');
    const inkColor = el.children[2].style.color;
    el.children[3].click();
    assert.deepEqual(sent, [{ f: 'relic-mystery', op: 'echo' }]);

    const header = el.children[0];
    const status = el.children[2];
    mystery.panel(state);
    assert.equal(el.children[0], header);
    assert.equal(el.children[2], status);
    assert.equal(el.children.length, 4);

    mystery.onSnapshot(state, { 'relic-mystery': { e: [[0, 100, 0, 1, 2, 'Cave']], p: [[31, 4, 25]] } });
    mystery.panel(state);
    assert.equal(status.textContent, 'Nearest: Cave â€” 25 paces â€” echo ready');
    assert.notEqual(status.style.color, inkColor);
    assert.equal(el.children[3].style.display, 'inline-block');

    mystery.panel({ ...state, me: null });
    assert.equal(status.textContent, 'Mystery Echoes: spectating');
    assert.equal(el.children[3].style.display, 'none');

    const savedDoc = globalThis.document;
    delete globalThis.document;
    try {
      assert.equal(mystery.panel(state), undefined);
    } finally {
      globalThis.document = savedDoc;
    }
  } finally {
    delete globalThis.document;
  }
});

test('relic-offer drawHud keeps chip geometry and spectate/outgoing labels', () => {
  const state = {
    id: 51,
    me: { id: 51 },
    H: 600,
    snap: {
      t: 1,
      p: [
        { id: 51, n: 'Ash' },
        { id: 52, n: 'Bo' },
      ],
    },
  };
  offer.onSnapshot(state, { 'relic-offer': { o: [[52, 51, 1, 2, 4.2]] } });
  const ctx = recordingCtx();
  offer.drawHud(ctx, state);
  const rect = ctx.calls.find(c => c.op === 'fillRect');
  assert.deepEqual({ x: rect.x, y: rect.y, w: rect.w, h: rect.h }, { x: 12, y: 74, w: 158, h: 22 });
  const srect = ctx.calls.find(c => c.op === 'strokeRect');
  assert.deepEqual({ x: srect.x, y: srect.y, w: srect.w, h: srect.h }, { x: 12.5, y: 74.5, w: 157, h: 21 });
  let text = ctx.calls.find(c => c.op === 'fillText');
  assert.equal(text.text, 'RELIC OFFER 1');
  assert.equal(text.x, 20);
  assert.equal(text.y, 85);
  assert.equal(text.font, 'bold 10px sans-serif');
  assert.equal(text.baseline, 'middle');
  const incomingBorder = srect.style;

  offer.onSnapshot(state, { 'relic-offer': { o: [[51, 52, 1, 2, 4.2]] } });
  const octx = recordingCtx();
  offer.drawHud(octx, state);
  text = octx.calls.find(c => c.op === 'fillText');
  assert.equal(text.text, 'OFFER SENT 5s');
  assert.notEqual(octx.calls.find(c => c.op === 'strokeRect').style, incomingBorder);

  const low = recordingCtx();
  offer.drawHud(low, { ...state, H: 100 });
  assert.equal(low.calls.find(c => c.op === 'fillRect').y, 44);

  const spec = recordingCtx();
  offer.drawHud(spec, { ...state, me: null });
  assert.equal(spec.calls.length, 0);
  const noRows = recordingCtx();
  offer.drawHud(noRows, { id: 99, me: { id: 99 }, H: 600 });
  assert.equal(noRows.calls.length, 0);
});

test('relic-offer panel caps rows, renders split offers, sends payloads and memoises', () => {
  const doc = makeDoc();
  globalThis.document = doc;
  try {
    const capState = {
      id: 61,
      me: { id: 61 },
      snap: {
        t: 10,
        p: [
          { id: 61, n: 'Ash' },
          { id: 62, n: 'Bo' },
          { id: 63, n: '' },
        ],
      },
      sent: [],
      send(payload) {
        this.sent.push(payload);
      },
    };
    const raw = [];
    for (let i = 0; i < 9; i++) raw.push([70 + i, 61, 1, 1, 2.2]);
    raw.splice(1, 0, 'junk', [61, 62, -1, 1, 2], [61, 62, 1, 1, 4], ['a', 61, 1, 1, 1], [61, 62, 1, 1]);
    offer.onSnapshot(capState, { 'relic-offer': { o: raw } });
    const capEl = offer.panel(capState);
    assert.equal(capEl.id, 'feat-relic-offer');
    assert.equal(capEl['aria-live'], 'polite');
    const capTexts = flatten(capEl).join('\n');
    assert.equal(capTexts.split(' offers ').length - 1, 7);
    assert.ok(capTexts.includes('Trainer 70 offers 1 for 1 relic(s) — 3s'));
    assert.ok(capTexts.includes('Waiting for Bo: 1 for 1 relic(s) — 4s'));
    assert.equal(capTexts.includes('Trainer 77 offers'), false);
    assert.equal(capTexts.includes('Trainer 78'), false);
    const capButtons = buttonsOf(capEl);
    assert.equal(capButtons.filter(b => b.textContent === 'Offer to nearest').length, 1);
    assert.equal(capButtons.filter(b => b.textContent === 'Accept').length, 7);
    assert.equal(capButtons.filter(b => b.textContent === 'Cancel').length, 1);

    const state = {
      id: 41,
      me: { id: 41 },
      snap: {
        t: 5,
        p: [
          { id: 41, n: 'Ash' },
          { id: 42, n: 'Bo' },
        ],
      },
      sent: [],
      send(payload) {
        this.sent.push(payload);
      },
    };
    offer.onSnapshot(state, {
      'relic-offer': {
        o: [
          [42, 41, 3, 2, 4.2],
          [41, 42, 1, 1, 9.7],
        ],
      },
    });
    const el = offer.panel(state);
    assert.equal(el.id, 'feat-relic-offer');
    const texts = flatten(el);
    assert.ok(texts.includes('Relic Offers'));
    assert.ok(texts.includes('Swap up to two relics each side; the other trainer must accept.'));
    assert.ok(texts.includes('Bo offers 3 for 2 relic(s) — 5s'));
    assert.ok(texts.includes('Waiting for Bo: 1 for 1 relic(s) — 10s'));

    let buttons = buttonsOf(el);
    assert.deepEqual(
      buttons.map(b => b.textContent),
      ['Offer to nearest', 'Cancel', 'Accept', 'Decline'],
    );
    for (const b of buttons) b.click();
    assert.deepEqual(state.sent, [
      { f: 'relic-offer', op: 'offer' },
      { f: 'relic-offer', op: 'cancel' },
      { f: 'relic-offer', op: 'accept', from: 42 },
      { f: 'relic-offer', op: 'decline', from: 42 },
    ]);

    const firstTitle = el.children[0];
    const childCount = el.children.length;
    offer.panel(state);
    assert.equal(el.children[0], firstTitle);
    assert.equal(el.children.length, childCount);

    offer.onSnapshot(state, {
      'relic-offer': {
        o: [
          [42, 41, 3, 2, 9.9],
          [41, 42, 1, 1, 9.7],
        ],
      },
    });
    const updated = offer.panel(state);
    assert.equal(updated, el);
    assert.ok(flatten(el).includes('Bo offers 3 for 2 relic(s) — 10s'));
    buttons = buttonsOf(el);
    buttons[2].click();
    assert.deepEqual(state.sent[4], { f: 'relic-offer', op: 'accept', from: 42 });

    const spectated = offer.panel({ ...state, me: null });
    assert.equal(spectated, el);
    const specTexts = flatten(el);
    assert.ok(specTexts.includes('Relic Offers: spectating'));
    assert.equal(buttonsOf(el).length, 0);

    state.snap.t = 4;
    offer.onSnapshot(state, { 'relic-offer': { o: [] } });
    offer.panel(state);
    assert.ok(flatten(el).includes('No relic offers. Stand near another trainer and press Offer.'));
    assert.deepEqual(
      buttonsOf(el).map(b => b.textContent),
      ['Offer to nearest'],
    );

    assert.equal(offer.nameOf(state, 41), 'Ash');
    assert.equal(offer.nameOf(state, 42), 'Bo');
    assert.equal(offer.nameOf(capState, 63), 'Trainer 63');
    assert.equal(offer.nameOf(state, 999), 'Trainer 999');
    assert.equal(offer.nameOf(null, 7), 'Trainer 7');

    assert.doesNotThrow(() => offer.panel({}));
    assert.ok(flatten(el).includes('Relic Offers: spectating'));

    const savedDoc = globalThis.document;
    delete globalThis.document;
    try {
      assert.equal(offer.panel(state), null);
      assert.equal(offer.panel(null), null);
    } finally {
      globalThis.document = savedDoc;
    }
  } finally {
    delete globalThis.document;
  }
});

test('both modules tolerate null, spectate and attract states', () => {
  assert.doesNotThrow(() => mystery.onSnapshot(null, null));
  assert.doesNotThrow(() => mystery.drawWorld(null, null, null));
  assert.doesNotThrow(() => mystery.drawHud(null, null));
  const mctx = recordingCtx();
  assert.doesNotThrow(() => mystery.drawWorld(mctx, null, { id: null, snap: null, now: 0 }));
  assert.doesNotThrow(() => mystery.drawWorld(mctx, null, { id: 5, snap: { p: [] }, now: 0 }));
  assert.doesNotThrow(() => mystery.drawHud(mctx, { id: null, me: null }));
  assert.doesNotThrow(() => mystery.drawHud(mctx, { id: 5, me: { id: 5 }, W: 0, H: 0 }));
  assert.equal(mystery.nearest(null), null);

  assert.doesNotThrow(() => offer.onSnapshot(null, null));
  assert.doesNotThrow(() => offer.onSnapshot({}, null));
  assert.equal(offer.nameOf(null, 9), 'Trainer 9');
  const octx = recordingCtx();
  assert.doesNotThrow(() => offer.drawHud(null, null));
  assert.doesNotThrow(() => offer.drawHud(octx, null));
  assert.doesNotThrow(() => offer.drawHud(octx, { id: null, me: {} }));
  assert.doesNotThrow(() => offer.drawHud(octx, { id: 1, me: null }));
  assert.doesNotThrow(() => offer.drawHud(octx, { id: 1, me: { id: 1 } }));
  assert.equal(octx.calls.length, 0);
});
