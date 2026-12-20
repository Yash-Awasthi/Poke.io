import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COLORS } from '../public/js/tokens.js';
import * as parentMod from '../public/js/features/lure-module.js';
import * as statePart from '../public/js/features/parts/lure-module/state.js';
import * as drawPart from '../public/js/features/parts/lure-module/draw.js';
import * as panelPart from '../public/js/features/parts/lure-module/panel.js';

const FEATURES_DIR = fileURLToPath(new URL('../public/js/features/', import.meta.url));
const read = rel => readFileSync(join(FEATURES_DIR, rel), 'utf8');
const PARENT_SRC = read('lure-module.js');
const PART_SRC = {
  state: read('parts/lure-module/state.js'),
  draw: read('parts/lure-module/draw.js'),
  panel: read('parts/lure-module/panel.js'),
};
const count = (src, needle) => src.split(needle).length - 1;

function resetState() {
  statePart.resetCache(null);
  Object.assign(statePart.UI, { t: -1, selected: 0, lastState: null, built: false, el: null, dom: null, lastHtml: '' });
}

function recordingCtx() {
  const calls = [];
  const stack = [];
  return {
    calls,
    canvas: { width: 600, height: 600 },
    globalAlpha: 1,
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: '',
    textBaseline: '',
    save() {
      stack.push(this.globalAlpha);
      calls.push(['save']);
    },
    restore() {
      if (stack.length) this.globalAlpha = stack.pop();
      calls.push(['restore']);
    },
    beginPath() {
      calls.push(['beginPath']);
    },
    arc(x, y, r, a0, a1) {
      calls.push(['arc', x, y, r, a0, a1]);
    },
    stroke() {
      calls.push(['stroke', this.strokeStyle, this.globalAlpha, this.lineWidth]);
    },
    fill() {
      calls.push(['fill', this.fillStyle, this.globalAlpha]);
    },
    fillText(text, x, y) {
      calls.push(['fillText', text, x, y, this.fillStyle, this.globalAlpha]);
    },
    measureText(text) {
      return { width: text.length * 6 };
    },
    fillRect(x, y, w, h) {
      calls.push(['fillRect', x, y, w, h, this.fillStyle, this.globalAlpha]);
    },
  };
}

function makeNode(tag) {
  return {
    tagName: tag,
    style: {},
    children: [],
    dataset: {},
    attrs: {},
    listeners: {},
    textContent: '',
    disabled: false,
    isConnected: false,
    id: '',
    appendChild(child) {
      this.children.push(child);
      child.parent = this;
      if (this.id === 'hud') child.isConnected = true;
      return child;
    },
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
    addEventListener(type, fn) {
      (this.listeners[type] ||= []).push(fn);
    },
  };
}

function installDom() {
  const host = makeNode('div');
  host.id = 'hud';
  const doc = {
    body: null,
    getElementById: id => (id === 'hud' ? host : null),
    createElement: tag => makeNode(tag),
  };
  const prev = globalThis.document;
  globalThis.document = doc;
  return {
    host,
    restore() {
      if (prev === undefined) delete globalThis.document;
      else globalThis.document = prev;
    },
  };
}

test('P0-s7d-2b parent surface and part partition', () => {
  assert.deepEqual(Object.keys(parentMod), ['default']);
  const mod = parentMod.default;
  assert.deepEqual(Object.keys(mod).sort(), ['drawHud', 'drawWorld', 'id', 'keys', 'on', 'onSnapshot', 'panel']);
  assert.equal(mod.id, 'lure-module');
  assert.equal(mod.on, true);
  for (const k of ['onSnapshot', 'drawWorld', 'drawHud', 'panel']) assert.equal(typeof mod[k], 'function');
  assert.equal(typeof mod.keys.Backslash, 'function');
  assert.equal(count(PARENT_SRC, 'function '), 0);
  for (const part of ['state', 'draw', 'panel']) assert.ok(PARENT_SRC.includes(`from './parts/lure-module/${part}.js'`));

  const owners = {
    state: [
      'const ID =',
      'const TAU =',
      'const KIND_IDS =',
      'const KIND_NAMES =',
      'const KIND_COLORS =',
      'const RING_RADIUS =',
      'const RING_FLASH_MS =',
      'const COIL_HEIGHT =',
      'const BURN_SECONDS =',
      'const HUD_W =',
      'const HUD_H =',
      'const HUD_BAR_W =',
      'const UI =',
      'const num =',
      'const clamp =',
      'const nowOf =',
      'function kindColor(',
      'function pips(',
      'function rowCharges(',
      'function resetCache(',
      'function ownRowInSnap(',
      'function readFragmentRow(',
      'function onSnapshot(',
    ],
    draw: ['function drawRing(', 'function drawMotes(', 'function drawCoil(', 'function drawSpawnFlash(', 'function drawHudText(', 'function drawWorld(', 'function drawHud('],
    panel: ['function buttonStyle(', 'function sendLight(', 'function sendInspect(', 'function buildPanel(', 'function panelTexts(', 'const keys =', 'function panel('],
  };
  for (const [owner, markers] of Object.entries(owners)) {
    for (const marker of markers) {
      assert.equal(count(PART_SRC[owner], marker), 1, `${owner} owns ${marker}`);
      for (const other of Object.keys(PART_SRC)) {
        if (other !== owner) assert.equal(count(PART_SRC[other], marker), 0, `${other} must not own ${marker}`);
      }
      assert.equal(count(PARENT_SRC, marker), 0, `parent must not keep ${marker}`);
      const total = Object.values(PART_SRC).reduce((n, src) => n + count(src, marker), 0);
      assert.equal(total, 1, `${marker} appears exactly once across parts`);
    }
  }

  for (const [name, src] of Object.entries(PART_SRC)) assert.ok(!/lure-module\.js/.test(src), `${name} must not import parent`);
  assert.ok(!PART_SRC.state.includes('./draw.js') && !PART_SRC.state.includes('./panel.js'));
  assert.ok(!PART_SRC.draw.includes('./panel.js') && !PART_SRC.panel.includes('./draw.js'));
  assert.ok(PART_SRC.draw.includes("from './state.js'") && PART_SRC.panel.includes("from './state.js'"));
  assert.ok(!PART_SRC.state.includes("from './state.js'"));
  for (const name of ['state', 'draw', 'panel']) assert.ok(PART_SRC[name].includes("from '../../../tokens.js'"));
});

test('P0-s7d-2b aim-lookahead stays unsplit and read-only', () => {
  assert.equal(existsSync(join(FEATURES_DIR, 'parts', 'aim-lookahead')), false);
  const src = read('aim-lookahead.js');
  assert.ok(src.startsWith('// Aim look-ahead'));
  assert.ok(src.includes("const ID = 'aim-lookahead';"));
  assert.ok(src.trimEnd().endsWith('export default { id: ID, on: true, onSnapshot };'));
  assert.ok(!src.includes('parts/'));
});

test('P0-s7d-2b onSnapshot fragment, spawn flash and rewind parity', () => {
  resetState();
  const row = [7, 1, 55, 2, 3];
  const f = { 'lure-module': { a: [row] } };
  statePart.onSnapshot({ id: 7, snap: { t: 10, p: [] }, f, now: 500 }, f);
  assert.deepEqual([statePart.UI.row, statePart.UI.lastSpawned, statePart.UI.spawnFlashAt, statePart.UI.t, statePart.UI.id], [row, 3, 500, 10, 7]);
  statePart.onSnapshot({ id: 7, snap: { t: 11, p: [] }, f, now: 900 }, f);
  assert.equal(statePart.UI.spawnFlashAt, 500);

  const row2 = [7, 1, 40, 2, 4];
  statePart.onSnapshot({ id: 7, snap: { t: 12, p: [] }, now: 900 }, { 'lure-module': { a: [row2] } });
  assert.deepEqual([statePart.UI.row, statePart.UI.spawnFlashAt, statePart.UI.lastSpawned], [row2, 900, 4]);
  statePart.onSnapshot({ id: 7, snap: { t: 13, p: [] }, now: 950 }, { 'lure-module': { a: [[7, -1, 0, 2, 4]] } });
  assert.deepEqual([statePart.UI.lastSpawned, statePart.UI.spawnFlashAt], [0, 900]);

  statePart.onSnapshot({ id: 7, snap: { t: 100, p: [] } });
  assert.deepEqual([statePart.UI.t, statePart.UI.row, statePart.UI.spawnFlashAt], [100, null, 900]);
  const rewindRow = [7, 0, 80, 1, 1];
  statePart.onSnapshot({ id: 7, snap: { t: 5, p: [] }, now: 1200 }, { 'lure-module': { a: [rewindRow] } });
  assert.deepEqual([statePart.UI.t, statePart.UI.row, statePart.UI.lastSpawned, statePart.UI.spawnFlashAt], [5, rewindRow, 1, 1200]);

  statePart.onSnapshot({ id: 8, snap: { t: 6, p: [], f: { 'lure-module': { a: [rewindRow] } } }, now: 1300 });
  assert.deepEqual([statePart.UI.id, statePart.UI.row, statePart.UI.lastSpawned, statePart.UI.spawnFlashAt], [8, null, 0, -1e9]);
  statePart.onSnapshot({ id: 3, f: { 'lure-module': { a: [[3, 0, 12, 1, 0]] } }, snap: { t: 7, p: [] }, now: 1400 });
  assert.deepEqual([statePart.UI.row, statePart.UI.id], [[3, 0, 12, 1, 0], 3]);
  statePart.onSnapshot({ id: null, snap: { t: 8, p: [] }, now: 1500 });
  assert.deepEqual([statePart.UI.row, statePart.UI.lastSpawned], [null, 0]);
  statePart.onSnapshot(null);
  assert.equal(statePart.UI.id, null);
});

test('P0-s7d-2b Backslash key shift-cycle, light shape and false guards', () => {
  resetState();
  const sent = [];
  const live = { send: m => sent.push(m), me: { dead: false } };
  for (const bad of [null, {}, { send: live.send }, { send: live.send, me: null }, { send: live.send, me: { dead: true } }]) {
    assert.equal(panelPart.keys.Backslash(bad, {}), false);
  }
  assert.deepEqual([sent.length, statePart.UI.selected], [0, 0]);
  for (let i = 1; i <= 4; i++) {
    assert.equal(panelPart.keys.Backslash(live, { shiftKey: true }), true);
    assert.equal(statePart.UI.selected, i % 4);
  }
  assert.equal(sent.length, 0);
  panelPart.keys.Backslash(live, { shiftKey: true });
  panelPart.keys.Backslash(live, { shiftKey: true });
  assert.equal(statePart.UI.selected, 2);
  assert.equal(panelPart.keys.Backslash(live, {}), true);
  assert.deepEqual(sent, [{ f: 'lure-module', op: 'light', kind: 'magnetic' }]);
  assert.equal(statePart.UI.lastState, live);
});

test('P0-s7d-2b panel memoizes text and disables buttons by state', () => {
  const env = installDom();
  try {
    resetState();
    const sent = [];
    const live = { me: { dead: false }, send: m => sent.push(m) };
    panelPart.panel({ me: null, send: live.send });
    const el = env.host.children[0];
    assert.equal(el.id, 'feat-lure-module');
    assert.equal(el.attrs['aria-live'], 'polite');
    assert.equal(env.host.children.length, 1);
    assert.deepEqual(
      statePart.UI.dom.buttons.map(b => b.dataset.kind),
      ['0', '1', '2', '3'],
    );
    assert.equal(statePart.UI.dom.title.textContent, 'Lure module: spectating');
    assert.equal(statePart.UI.dom.status.textContent, 'Charges 1/3\nNo lure burning');
    assert.ok(statePart.UI.dom.buttons.every(b => b.disabled === true));
    assert.equal(statePart.UI.dom.check.disabled, true);

    panelPart.panel(live);
    assert.equal(env.host.children.length, 1);
    assert.equal(statePart.UI.dom.title.textContent, 'Lure module — \\ light normal (Shift+\\ cycles)');
    assert.equal(statePart.UI.dom.status.textContent, 'Charges 1/3\nNo lure burning');
    assert.ok(statePart.UI.dom.buttons.every(b => b.disabled === false));
    assert.equal(statePart.UI.dom.check.disabled, false);

    statePart.UI.dom.title.textContent = 'sentinel';
    panelPart.panel(live);
    assert.equal(statePart.UI.dom.title.textContent, 'sentinel');

    statePart.UI.row = [7, 1, 40.4, 0, 2];
    panelPart.panel(live);
    assert.equal(statePart.UI.dom.title.textContent, 'Lure module — \\ light normal (Shift+\\ cycles)');
    assert.equal(statePart.UI.dom.status.textContent, 'Charges 0/3\nMossy Lure burning · 40s left · 2 drawn');
    assert.ok(statePart.UI.dom.buttons.every(b => b.disabled === true));
    assert.equal(statePart.UI.dom.check.disabled, false);

    statePart.UI.row = [7, -1, 0, 1, 0];
    panelPart.panel(live);
    assert.equal(statePart.UI.dom.status.textContent, 'Charges 1/3\nNo lure burning · press \\ or a button');
    assert.ok(statePart.UI.dom.buttons.every(b => b.disabled === false));
    statePart.UI.row = [7, -1, 0, 0, 0];
    panelPart.panel(live);
    assert.equal(statePart.UI.dom.status.textContent, 'Charges 0/3\nNo lure burning · press \\ or a button');
    assert.ok(statePart.UI.dom.buttons.every(b => b.disabled === true));

    sent.length = 0;
    statePart.UI.dom.buttons[2].listeners.click[0]();
    assert.equal(statePart.UI.selected, 2);
    assert.deepEqual(sent, [{ f: 'lure-module', op: 'light', kind: 'magnetic' }]);
    statePart.UI.dom.check.listeners.click[0]();
    assert.deepEqual(sent[1], { f: 'lure-module', op: 'inspect' });
  } finally {
    env.restore();
  }
});

test('P0-s7d-2b drawWorld guards and recording-ctx parity', () => {
  resetState();
  const ctx = recordingCtx();
  drawPart.drawWorld(null, null, {});
  drawPart.drawWorld(ctx, null, null);
  drawPart.drawWorld(ctx, null, { id: null, snap: { p: [] } });
  drawPart.drawWorld(ctx, null, { id: 7, snap: {} });
  statePart.UI.row = [7, 0, 50, 3, 0];
  drawPart.drawWorld(ctx, null, { id: 8, snap: { p: [{ id: 7, x: 100, y: 200 }] } });
  drawPart.drawWorld(ctx, null, { id: 7, snap: { p: [{ id: 7, x: 100, y: 200, d: 1 }] } });
  drawPart.drawWorld(ctx, null, { id: 7, snap: { p: [{ id: 7, x: 'abc', y: 200 }] } });
  assert.equal(ctx.calls.length, 0);
  statePart.UI.row = [7, -1, 0, 3, 0];
  drawPart.drawWorld(ctx, null, { id: 7, snap: { p: [{ id: 7, x: 100, y: 200 }] } });
  assert.equal(ctx.calls.length, 0);

  resetState();
  statePart.UI.row = [7, 0, 50, 3, 0];
  statePart.UI.spawnFlashAt = 2500;
  const c = recordingCtx();
  drawPart.drawWorld(c, null, { id: 7, snap: { p: [{ id: 7, x: 100, y: 200 }] }, now: 3000 });
  const arcs = c.calls.filter(x => x[0] === 'arc');
  const strokes = c.calls.filter(x => x[0] === 'stroke');
  const fills = c.calls.filter(x => x[0] === 'fill');
  assert.deepEqual([c.calls[0][0], c.calls[c.calls.length - 1][0], c.globalAlpha], ['save', 'restore', 1]);
  assert.equal(arcs.length, 12);
  assert.deepEqual(arcs[0], ['arc', 100, 200, 140, 0, statePart.TAU]);
  assert.deepEqual([arcs[1][3], arcs[8][2], arcs[9][2], arcs[10][2], arcs[11][3]], [3, 172, 177, 182, 32]);
  assert.equal(strokes.length, 5);
  assert.ok(strokes.every(s => s[1] === statePart.KIND_COLORS[0]));
  assert.deepEqual([strokes[0][2], strokes[0][3], strokes[1][2], strokes[4][2]], [0.25 + 0.15 * Math.sin(6), 2, 0.75 + 0.2 * Math.sin(12), 0.7]);
  assert.equal(fills.length, 7);
  assert.ok(fills.every(x => x[1] === statePart.KIND_COLORS[0]));

  const c2 = recordingCtx();
  statePart.UI.row = [7, 0, 5, 3, 0];
  statePart.UI.spawnFlashAt = -1e9;
  drawPart.drawWorld(c2, null, { id: 7, snap: { p: [{ id: 7, x: 100, y: 200 }] }, now: 0 });
  assert.equal(c2.calls.find(x => x[0] === 'stroke')[2], (0.25 + 0.15 * Math.sin(0)) * 0.3);

  const thr = recordingCtx();
  thr.arc = () => {
    throw new Error('boom');
  };
  statePart.UI.row = [7, 0, 50, 3, 0];
  assert.throws(() => drawPart.drawWorld(thr, null, { id: 7, snap: { p: [{ id: 7, x: 100, y: 200 }] }, now: 3000 }), /boom/);
  assert.deepEqual([thr.calls.filter(x => x[0] === 'save').length, thr.calls.filter(x => x[0] === 'restore').length], [1, 1]);
});

test('P0-s7d-2b drawHud guards, burn bar, lure text and recording-ctx parity', () => {
  resetState();
  const ctx = recordingCtx();
  drawPart.drawHud(null, {});
  drawPart.drawHud(ctx, { id: null, me: {}, W: 400, H: 600 });
  drawPart.drawHud(ctx, { id: 7, me: {}, W: 400, H: 600 });
  statePart.UI.row = [7, 1, 30, 2, 1];
  drawPart.drawHud(ctx, { id: 7, me: null, W: 400, H: 600 });
  drawPart.drawHud(ctx, { id: 7, me: {}, W: 150, H: 600 });
  assert.equal(ctx.calls.length, 0);

  resetState();
  statePart.UI.row = [7, 1, 30, 2, 1];
  statePart.UI.spawnFlashAt = -1e9;
  const c = recordingCtx();
  drawPart.drawHud(c, { id: 7, me: {}, W: 400, H: 600, now: 4000 });
  assert.deepEqual([c.calls[0][0], c.calls[c.calls.length - 1][0]], ['save', 'restore']);
  const rects = c.calls.filter(x => x[0] === 'fillRect');
  const texts = c.calls.filter(x => x[0] === 'fillText');
  assert.deepEqual(rects[0], ['fillRect', 12, 344, 250, 22, COLORS.scrim, 1]);
  assert.deepEqual(rects[1].slice(0, 3), ['fillRect', 18, 361]);
  assert.ok(Math.abs(rects[1][3] - 238 * (60 / 90)) < 1e-9);
  assert.deepEqual(rects[1].slice(4, 6), [3, statePart.KIND_COLORS[1]]);
  assert.deepEqual(texts, [['fillText', 'LURE Mossy Lure 0:30 · ●●○', 18, 355, COLORS.paper, 1]]);

  statePart.UI.spawnFlashAt = 3500;
  const cFlash = recordingCtx();
  drawPart.drawHud(cFlash, { id: 7, me: {}, W: 400, H: 600, now: 4000 });
  const flashTexts = cFlash.calls.filter(x => x[0] === 'fillText');
  assert.equal(flashTexts.length, 2);
  const label = 'LURE Mossy Lure 0:30 · ●●○';
  assert.deepEqual(flashTexts[1], ['fillText', ' · drawn!', 18 + label.length * 6, 355, COLORS.gold, 1]);

  resetState();
  statePart.UI.row = [7, -1, 0, 1, 0];
  statePart.UI.selected = 2;
  const cIdle = recordingCtx();
  drawPart.drawHud(cIdle, { id: 7, me: {}, W: 400, H: 600, now: 4000 });
  const idleRects = cIdle.calls.filter(x => x[0] === 'fillRect');
  const idleTexts = cIdle.calls.filter(x => x[0] === 'fillText');
  assert.deepEqual(idleRects[idleRects.length - 1], ['fillRect', 18, 351, 8, 8, statePart.KIND_COLORS[2], 1]);
  assert.deepEqual(idleTexts[idleTexts.length - 1], ['fillText', 'LURES ●○○ · \\ light Magnetic Lure', 30, 355, COLORS.paper, 1]);

  const thr = recordingCtx();
  thr.fillRect = () => {
    throw new Error('hud boom');
  };
  statePart.UI.row = [7, 1, 30, 2, 1];
  statePart.UI.spawnFlashAt = -1e9;
  assert.throws(() => drawPart.drawHud(thr, { id: 7, me: {}, W: 400, H: 600 }), /hud boom/);
  assert.deepEqual([thr.calls.filter(x => x[0] === 'save').length, thr.calls.filter(x => x[0] === 'restore').length], [1, 1]);
});
