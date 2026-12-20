import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as parent from '../public/js/features/geyser-field.js';
import * as statePart from '../public/js/features/parts/geyser-field/state.js';
import * as worldPart from '../public/js/features/parts/geyser-field/world.js';
import * as panelPart from '../public/js/features/parts/geyser-field/panel.js';
import { COLORS } from '../public/js/tokens.js';

function linesOf(rel) {
  const src = readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const lines = src.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}
const sLines = linesOf('../public/js/features/parts/geyser-field/state.js');
const wLines = linesOf('../public/js/features/parts/geyser-field/world.js');
const pLines = linesOf('../public/js/features/parts/geyser-field/panel.js');
const parentLines = linesOf('../public/js/features/geyser-field.js');

const SRC = { state: sLines.join('\n'), world: wLines.join('\n'), panel: pLines.join('\n') };

test('partition old lines 1-93 + 293 / 95-291 / 295-354 and thin parent', () => {
  assert.equal(sLines.length, 98);
  assert.equal(wLines.length, 201);
  assert.equal(pLines.length, 63);
  assert.ok(parentLines.length <= 16);
  assert.equal(sLines[0], "import { COLORS } from '../../../tokens.js';");
  assert.equal(sLines[2], "export const ID = 'geyser-field';");
  assert.equal(sLines[23], "export const UI = { t: -1, id: null, v: [], near: null, html: '', el: null, open: true };");
  assert.equal(sLines[80], 'export function onSnapshot(state, f) {');
  assert.equal(sLines[96], '');
  assert.equal(sLines[97], 'export const keys = {};');
  assert.equal(wLines[0], "import { COLORS } from '../../../tokens.js';");
  assert.match(wLines[1], /^import \{ .* \} from '\.\/state\.js';$/);
  assert.equal(wLines[3], 'function hasMethods(ctx, methods) {');
  assert.equal(wLines[144], 'export function drawWorld(ctx, cam, state) {');
  assert.equal(wLines[155], 'export function drawHud(ctx, state) {');
  assert.equal(wLines[200], '}');
  assert.equal(pLines[0], "import { COLORS } from '../../../tokens.js';");
  assert.equal(pLines[1], "import { TXT, UI } from './state.js';");
  assert.equal(pLines[3], 'function ensurePanel() {');
  assert.equal(pLines[55], 'export function panel(state) {');
  assert.equal(pLines[62], '}');
  const marks = [
    ['state', /export const UI = /],
    ['state', /export function onSnapshot\(state, f\)/],
    ['state', /export const keys = \{\};/],
    ['world', /function hasMethods\(ctx, methods\)/],
    ['world', /export function drawWorld\(ctx, cam, state\)/],
    ['world', /export function drawHud\(ctx, state\)/],
    ['panel', /function ensurePanel\(\)/],
    ['panel', /export function panel\(state\)/],
  ];
  for (const [home, re] of marks) {
    for (const [name, src] of Object.entries(SRC)) {
      const hits = src.match(re) || [];
      assert.equal(hits.length, name === home ? 1 : 0, `${re} in ${name}`);
    }
  }
});

test('exports, identity and constants match old surface', () => {
  assert.deepEqual(Object.keys(parent).sort(), ['default', 'drawHud', 'drawWorld', 'keys', 'onSnapshot', 'panel']);
  assert.deepEqual(Object.keys(parent.default), ['id', 'on', 'onSnapshot', 'drawWorld', 'drawHud', 'keys', 'panel']);
  assert.equal(parent.default.id, 'geyser-field');
  assert.equal(parent.default.on, true);
  assert.equal(parent.onSnapshot, statePart.onSnapshot);
  assert.equal(parent.drawWorld, worldPart.drawWorld);
  assert.equal(parent.drawHud, worldPart.drawHud);
  assert.equal(parent.keys, statePart.keys);
  assert.equal(parent.panel, panelPart.panel);
  assert.deepEqual(parent.keys, {});
  assert.equal(statePart.RADIUS, 90);
  assert.equal(statePart.NEAR_HUD, 240);
  assert.equal(statePart.PLUME_MS, 1500);
  assert.equal(statePart.MAX_ROWS, 6);
  assert.equal(statePart.FONT, 'bold 12px sans-serif');
  assert.deepEqual(
    statePart.BARS.map(b => [b.w, b.h, b.fill]),
    [
      [12, 72, COLORS.paper],
      [8, 54, COLORS.info],
      [6, 38, COLORS.paper],
    ],
  );
  assert.equal(Object.isFrozen(statePart.BARS[0]), true);
  for (const src of Object.values(SRC)) assert.doesNotMatch(src, /geyser-field\.js/);
});

test('onSnapshot parses rows, picks nearest within 240 px and resets on time/id', () => {
  const st = { id: 'a', snap: { t: 10 }, me: { x: 100, y: 100 } };
  const rows = [
    [1, 100, 100, 1, 2.4, '  Vent One with a very long name  '],
    [2, 200, 100, 2, 0.75, 'Two'],
    [3, 300, 100, 0, 3, 'Three'],
    [4, 340, 100, 1, 0.5, 'Four'],
    [5, 380, 100, 2, 1.1, 'Five'],
    [6, 420, 100, 0, 2, 'Six'],
    [7, 130, 100, 0, 1, 'Seven'],
    ['bad', 0, 0, 0, 1, 'X'],
    [8, 0, 0, 3, 1, 'X'],
    [9, 0, 0, 0, -1, 'X'],
    [10, 0, 0, 0, 1, 7],
    [11.5, 0, 0, 0, 1, 'X'],
    [12, 0, 0, 0, 1],
  ];
  parent.onSnapshot(st, { 'geyser-field': { v: rows } });
  assert.equal(statePart.UI.v.length, 6);
  assert.deepEqual(statePart.UI.v[0], [1, 100, 100, 1, 2.4, 'Vent One with a very']);
  assert.deepEqual(
    statePart.UI.v.slice(1).map(r => r[0]),
    [2, 3, 4, 5, 6],
  );
  assert.equal(statePart.UI.near.row[0], 1);
  assert.equal(statePart.UI.near.d, 0);
  statePart.UI.html = 'stale';
  parent.onSnapshot({ id: 'a', snap: { t: 9 }, me: { x: 180, y: 100 } }, { 'geyser-field': { v: rows.slice(0, 3) } });
  assert.equal(statePart.UI.html, '');
  assert.equal(statePart.UI.t, 9);
  assert.equal(statePart.UI.near.row[0], 2);
  parent.onSnapshot({ id: 'a', snap: { t: 12 }, me: { x: 900, y: 900 } }, { 'geyser-field': { v: rows.slice(0, 3) } });
  assert.equal(statePart.UI.near, null);
  parent.onSnapshot({ id: 'a', snap: { t: 13 }, me: null }, { 'geyser-field': { v: rows.slice(0, 3) } });
  assert.equal(statePart.UI.near, null);
  assert.doesNotThrow(() => parent.onSnapshot(null, null));
});

function makeCtx(width = 800, height = 600) {
  const calls = [];
  const ctx = { calls, canvas: { width, height } };
  for (const m of ['save', 'restore', 'beginPath', 'ellipse', 'arc', 'fill', 'stroke', 'moveTo', 'lineTo', 'fillRect', 'strokeRect', 'strokeText', 'fillText', 'setLineDash']) {
    ctx[m] = (...args) => {
      calls.push([m, ...args]);
    };
  }
  return ctx;
}
const names = calls => calls.map(c => c[0]);
const texts = calls => calls.filter(c => c[0] === 'fillText').map(c => c[1]);

test('drawWorld records idle/warn/erupt phases and restores in finally', () => {
  const st = { id: 'w1', snap: { t: 1 }, me: { x: 100, y: 100 } };
  parent.onSnapshot(st, {
    'geyser-field': {
      v: [
        [1, 100, 100, 0, 2.5, 'Idle'],
        [2, 300, 100, 1, 2.4, 'Warn'],
        [3, 500, 100, 2, 0.75, 'Erupt'],
      ],
    },
  });
  const ctx = makeCtx();
  parent.drawWorld(ctx, { x: 0, y: 0 }, st);
  const n = names(ctx.calls);
  assert.equal(n[0], 'save');
  assert.equal(n.at(-1), 'restore');
  assert.equal(n.filter(x => x === 'save').length, 1);
  assert.equal(n.filter(x => x === 'restore').length, 1);
  assert.equal(n.filter(x => x === 'ellipse').length, 6);
  assert.equal(n.filter(x => x === 'arc').length, 9);
  assert.equal(n.filter(x => x === 'moveTo').length, 2);
  assert.equal(n.filter(x => x === 'lineTo').length, 2);
  assert.equal(n.filter(x => x === 'fillRect').length, 3);
  assert.equal(n.filter(x => x === 'strokeRect').length, 3);
  assert.deepEqual(texts(ctx.calls), ['GEYSER 3s', 'ERUPT!']);
  assert.deepEqual(
    ctx.calls.find(c => c[0] === 'setLineDash' && c[1].length === 2),
    ['setLineDash', [6, 6]],
  );
  const warnArc = ctx.calls.find(c => c[0] === 'arc' && c[1] === 300);
  assert.equal(warnArc[3], 78);
  const eruptArc = ctx.calls.find(c => c[0] === 'arc' && c[1] === 500);
  assert.equal(eruptArc[3], 90);
  assert.equal(parent.drawWorld(null, null, st), undefined);
  assert.equal(parent.drawWorld({}, null, st), undefined);
  assert.doesNotThrow(() => parent.drawWorld(null, null, null));
  let restored = 0;
  const boom = makeCtx();
  boom.arc = () => {
    throw new Error('boom');
  };
  boom.restore = () => {
    restored++;
  };
  assert.throws(() => parent.drawWorld(boom, null, st), /boom/);
  assert.equal(restored, 1);
});

test('drawHud renders phase lines, GET CLEAR, blast range and guards', () => {
  const mk = (id, row, me, extra = {}) => {
    const st = { id, snap: { t: 1 }, W: 800, H: 600, me, ...extra };
    parent.onSnapshot(st, { 'geyser-field': { v: [row] } });
    return st;
  };
  const warn = mk('h1', [2, 100, 100, 1, 0.8, 'Warn'], { x: 100, y: 100 });
  let ctx = makeCtx();
  parent.drawHud(ctx, warn);
  assert.equal(names(ctx.calls)[0], 'save');
  assert.equal(names(ctx.calls).at(-1), 'restore');
  assert.deepEqual(texts(ctx.calls), ['GEYSER Warn · erupts in 1s', 'GET CLEAR', 'IN BLAST RANGE']);
  assert.equal(ctx.calls.find(c => c[0] === 'fillText' && c[1] === 'GET CLEAR')[0], 'fillText');

  const erupt = mk('h2', [3, 100, 100, 2, 0.75, 'Erupt'], { x: 150, y: 100 });
  ctx = makeCtx();
  parent.drawHud(ctx, erupt);
  assert.deepEqual(texts(ctx.calls), ['GEYSER Erupt — ERUPTING! stay back', 'IN BLAST RANGE']);
  assert.equal(ctx.calls.filter(c => c[0] === 'fillRect').length, 2);

  const idle = mk('h3', [1, 100, 100, 0, 2.5, 'Idle'], { x: 250, y: 100 });
  ctx = makeCtx();
  parent.drawHud(ctx, idle);
  assert.deepEqual(texts(ctx.calls), ['GEYSER Idle · erupts in 3s']);
  assert.equal(ctx.calls.filter(c => c[0] === 'fillRect').length, 1);

  const narrow = mk('h4', [1, 100, 100, 0, 2.5, 'Idle'], { x: 100, y: 100 });
  narrow.W = 200;
  ctx = makeCtx();
  parent.drawHud(ctx, narrow);
  assert.equal(ctx.calls.length, 0);
  assert.equal(parent.drawHud(null, idle), undefined);
  assert.equal(parent.drawHud({}, idle), undefined);
  assert.equal(parent.drawHud(ctx, null), undefined);
  assert.equal(parent.drawHud(ctx, { ...idle, me: null }), undefined);
});

test('panel text, root creation once and memoization via stub document', () => {
  const hud = {
    children: [],
    appendChild(el) {
      this.children.push(el);
      return el;
    },
  };
  let created = 0;
  let sets = 0;
  const el = { id: '', attrs: {}, style: {}, textContent: '' };
  Object.defineProperty(el, 'textContent', {
    get() {
      return this._text || '';
    },
    set(v) {
      this._text = v;
      sets++;
    },
  });
  el.setAttribute = (k, v) => {
    el.attrs[k] = v;
  };
  const doc = {
    createElement(tag) {
      created++;
      assert.equal(tag, 'div');
      return el;
    },
    getElementById(id) {
      return id === 'hud' ? hud : null;
    },
    body: null,
  };
  const prev = globalThis.document;
  globalThis.document = doc;
  try {
    parent.panel({ me: null });
    assert.equal(created, 1);
    assert.equal(hud.children.length, 1);
    assert.equal(hud.children[0], el);
    assert.equal(el.id, 'feat-geyser-field');
    assert.equal(el.attrs['aria-live'], 'polite');
    assert.equal(el.style.color, COLORS.ink);
    assert.equal(el.style.background, COLORS.paper);
    assert.equal(el.style.border, '2px solid ' + COLORS.trim);
    assert.equal(el.style.padding, '6px 8px');
    assert.equal(el.style.font, '12px sans-serif');
    assert.equal(el.style.borderRadius, '4px');
    assert.equal(el.style.maxWidth, '320px');
    assert.equal(el.style.whiteSpace, 'pre-line');
    assert.match(el.textContent, /Geyser Field — seeded vents/);
    assert.match(el.textContent, /Geyser Field: spectating/);
    assert.equal(sets, 1);

    const st = { id: 'panel', snap: { t: 5 }, me: { x: 100, y: 100 } };
    parent.onSnapshot(st, {
      'geyser-field': {
        v: [
          [1, 100, 100, 0, 2.5, 'Idle Vent'],
          [2, 140, 100, 1, 1.2, 'Warn Vent'],
          [3, 180, 100, 2, 0.75, 'Erupt Vent'],
        ],
      },
    });
    parent.panel(st);
    assert.equal(created, 1);
    assert.equal(sets, 2);
    const expected = [
      'Geyser Field — seeded vents',
      'Vents warn for 3 s then erupt for 1.5 s: within 90 px you are launched and soaked; every third eruption drops a Rare Candy.',
      'Vents: 3',
      'Nearest: Idle Vent (0 px)',
      'Idle Vent (100, 100) — idle 2.5s',
      'Warn Vent (140, 100) — warning 1.2s',
      'Erupt Vent (180, 100) — ERUPTING 0.8s',
    ].join('\n');
    assert.equal(el.textContent, expected);
    parent.panel(st);
    parent.panel(st);
    assert.equal(sets, 2);
    assert.equal(created, 1);

    parent.onSnapshot({ id: 'panel2', snap: { t: 1 }, me: { x: 100, y: 100 } }, { 'geyser-field': { v: [] } });
    parent.panel({ me: { x: 0, y: 0 } });
    assert.equal(sets, 3);
    assert.match(el.textContent, /No geysers in this world\./);
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
});
