import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ID = 'wanderer-codex';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rel = 'public/js/features/parts/wanderer-codex';
const read = path => readFileSync(path, 'utf8');
const source = {
  parent: read(join(root, 'public/js/features/wanderer-codex.js')),
  state: read(join(root, rel, 'state.js')),
  draw: read(join(root, rel, 'draw.js')),
  panel: read(join(root, rel, 'panel.js')),
};
const stage = mkdtempSync(join(tmpdir(), 'pokeio-wc-'));
after(() => rmSync(stage, { recursive: true, force: true }));
writeFileSync(join(stage, 'package.json'), '{"type":"module"}');
const fileUrl = path => pathToFileURL(path).href;
const rewrite = text => text.replace("'/shared/trainers.js'", `'${fileUrl(join(root, 'shared/trainers.js'))}'`).replace("'../../../tokens.js'", `'${fileUrl(join(root, 'public/js/tokens.js'))}'`);
function stageFile(path, text) {
  const out = join(stage, path);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, rewrite(text));
}
stageFile('public/js/features/wanderer-codex.js', source.parent);
for (const name of ['state', 'draw', 'panel']) stageFile(`${rel}/${name}.js`, source[name]);
const parent = await import(fileUrl(join(stage, 'public/js/features/wanderer-codex.js')));
const stateMod = await import(fileUrl(join(stage, rel, 'state.js')));
const hook = parent.default;

test('source ranges partition once and parent is the only part importer', () => {
  const expected = {
    state: [
      "import { WANDERERS } from '/shared/trainers.js';",
      'export const ID =',
      'export const UI =',
      'export function toMask(value)',
      'export function countBits(mask)',
      'export function rowsOf(state)',
      'export function nearest(state)',
      'return bestRow ? { row: bestRow, dist: bestDist } : null;',
      'export function onSnapshot(state, f)',
      'UI.bested = row ? toMask(row[2]) : 0;',
    ],
    draw: [
      'function bodyRadius(row)',
      'function drawRing(ctx, row)',
      'function drawNamePlate(ctx, row, dist)',
      'export function drawWorld(ctx, cam, state)',
      'export function drawHud(ctx, state)',
      'ctx.strokeStyle = safeColor(info.type) || COLORS.info;',
      'Wanderers bested ${countBits(UI.bested)}/12',
    ],
    panel: [
      'export const keys = {',
      'BracketLeft(state, ev)',
      'function ensurePanelEl()',
      'function panelText(state)',
      'export function panel(state)',
      "lines.push('Press [ near a wanderer (240 px) to spar.');",
      "el.id = 'feat-wanderer-codex';",
    ],
  };
  const names = Object.keys(expected);
  const texts = names.map(name => source[name]);
  for (const [name, marks] of Object.entries(expected))
    for (const mark of marks)
      assert.deepEqual(
        texts.flatMap((text, i) => (text.includes(mark) ? [names[i]] : [])),
        [name],
        mark,
      );
  assert.ok(source.state.includes("from '/shared/trainers.js'") && source.state.includes("from '../../../tokens.js'"));
  for (const text of texts) assert.ok(!text.includes('wanderer-codex.js'));
  assert.ok(!source.state.includes('./draw.js') && !source.state.includes('./panel.js'));
  assert.ok(!source.draw.includes('./panel.js') && !source.panel.includes('./draw.js'));
  const imports = [...source.parent.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(m => m[1]).sort();
  assert.deepEqual(imports, ['./parts/wanderer-codex/draw.js', './parts/wanderer-codex/panel.js', './parts/wanderer-codex/state.js']);
});

test('parent export surface and default hooks stay exact', () => {
  assert.deepEqual(Object.keys(parent).sort(), ['countBits', 'default', 'nearest', 'rowsOf']);
  assert.equal('keys' in parent, false);
  assert.equal(parent.countBits, stateMod.countBits);
  assert.equal(parent.rowsOf, stateMod.rowsOf);
  assert.equal(parent.nearest, stateMod.nearest);
  assert.equal(hook.id, ID);
  assert.equal(hook.on, true);
  assert.deepEqual(Object.keys(hook), ['id', 'on', 'onSnapshot', 'drawWorld', 'drawHud', 'keys', 'panel']);
  for (const name of ['onSnapshot', 'drawWorld', 'drawHud', 'panel']) assert.equal(typeof hook[name], 'function');
  assert.equal(typeof hook.keys.BracketLeft, 'function');
});

const own = { id: 'me', x: 0, y: 0 };
const wrow = (id, x, y, extra = {}) => ({ id, x, y, r: 20, np: [3, 0, 0, 0, 0, 0], ...extra });
const fixture = (players, extra = {}) => ({
  id: 'me',
  me: { dead: false },
  snap: { t: 1, p: [own, ...players] },
  ...extra,
});

test('countBits, toMask, rowsOf and nearest keep mask and distance parity', () => {
  const { toMask, countBits, rowsOf, nearest } = stateMod;
  assert.deepEqual([toMask(-1), toMask('5'), toMask(NaN), toMask(Infinity)], [0xffffffff, 5, 0, 0]);
  assert.deepEqual([0, 0xfff, (1 << 12) | 1, -1, '3'].map(countBits), [0, 12, 1, 12, 2]);
  assert.equal(parent.countBits(0xfff), 12);
  const players = [null, wrow('a', 10, 0), wrow('b', 0, 0, { w: 1 }), wrow('c', 0, 0, { bt: 1 }), wrow('d', 0, 0, { np: [1] }), wrow('e', 0, 0, { np: null }), wrow('f', 20, 0)];
  assert.deepEqual(
    rowsOf({ snap: { p: players } }).map(r => r.id),
    ['a', 'f'],
  );
  assert.deepEqual([rowsOf({}), rowsOf(null), rowsOf({ snap: { p: null } })], [[], [], []]);
  const st = fixture([wrow('near', 30, 40), wrow('dead', 1, 1, { d: 1 }), wrow('bested', 2, 1, { np: [3, 0, 0, 1] }), wrow('bad', NaN, 0), wrow('tie', 40, 30)]);
  const near = nearest(st);
  assert.deepEqual([near.row.id, near.dist], ['near', 50]);
  assert.equal(nearest({ id: 'none', snap: { p: [wrow('x', 1, 1)] } }), null);
  assert.equal(nearest({ id: 'me', snap: { p: [{ id: 'me', x: NaN, y: 0 }, wrow('x', 1, 1)] } }), null);
  assert.equal(nearest(null), null);
});

test('onSnapshot syncs seen and bested masks and resets cleanly', () => {
  stateMod.resetUI();
  const st = Object.freeze({ id: 'p1', snap: Object.freeze({ t: 10 }), me: {} });
  hook.onSnapshot(
    st,
    Object.freeze({
      [ID]: {
        d: [
          ['p1', 0b101, 0b001],
          ['p2', 7, 7],
        ],
      },
    }),
  );
  assert.deepEqual([stateMod.UI.id, stateMod.UI.t, stateMod.UI.seen, stateMod.UI.bested], ['p1', 10, 0b101, 0b001]);
  hook.onSnapshot({ id: 'p2', snap: { t: 11 }, f: { [ID]: { d: [['p2', 2, 1]] } } });
  assert.deepEqual([stateMod.UI.seen, stateMod.UI.bested], [2, 1]);
  hook.onSnapshot({ id: 'p3', snap: { t: 12 } }, { [ID]: { d: [] } });
  assert.deepEqual([stateMod.UI.seen, stateMod.UI.bested], [0, 0]);
  Object.assign(stateMod.UI, { html: 'stale', el: {}, sparAt: 5, lastSpar: { id: 'x' } });
  hook.onSnapshot({ id: 'p1', snap: { t: 5 } }, { [ID]: { d: [['p1', 3, 2]] } });
  assert.deepEqual([stateMod.UI.html, stateMod.UI.el, stateMod.UI.sparAt, stateMod.UI.lastSpar], ['', null, -1e9, null]);
  assert.deepEqual([stateMod.UI.t, stateMod.UI.seen, stateMod.UI.bested], [5, 3, 2]);
  const bad = {};
  Object.defineProperty(bad, ID, {
    get() {
      throw new Error('boom');
    },
  });
  hook.onSnapshot({ id: 'p1', snap: { t: 6 } }, bad);
  assert.deepEqual([stateMod.UI.seen, stateMod.UI.bested], [0, 0]);
});

test('keys.BracketLeft guards, inspects and spars nearest in range', () => {
  const sent = [];
  const state = fixture([wrow('a', 100, 0), wrow('far', 400, 0)], {
    send(msg) {
      sent.push(msg);
    },
  });
  const { BracketLeft } = hook.keys;
  assert.deepEqual([BracketLeft({}, {}), BracketLeft({ send() {} }, {}), BracketLeft({ send() {}, me: { dead: true } }, {})], [false, false, false]);
  assert.equal(BracketLeft(state, Object.freeze({ shiftKey: true })), true);
  assert.deepEqual(sent.pop(), { f: ID, op: 'inspect' });
  assert.equal(BracketLeft(state, Object.freeze({})), true);
  assert.deepEqual(sent.pop(), { f: ID, op: 'spar', id: 'a' });
  const noNear = { ...state, snap: { t: 1, p: [own] } };
  assert.equal(BracketLeft(noNear, { shiftKey: true }), true);
  assert.deepEqual(sent.pop(), { f: ID, op: 'inspect' });
  assert.equal(BracketLeft(noNear, {}), false);
  const far = { ...state, snap: { t: 1, p: [own, wrow('far', 400, 0)] } };
  assert.equal(BracketLeft(far, {}), false);
  assert.equal(sent.length, 0);
  const boom = {
    ...state,
    send() {
      throw new Error('x');
    },
  };
  assert.deepEqual([BracketLeft(boom, { shiftKey: true }), BracketLeft(boom, {})], [false, false]);
});

function makeCtx() {
  const calls = [];
  const add = (op, extra = {}) => calls.push({ op, ...extra });
  const ctx = {
    canvas: { width: 320, height: 200 },
    lineWidth: 1,
    strokeStyle: '',
    fillStyle: '',
    globalAlpha: 1,
    font: '',
    textAlign: '',
    textBaseline: '',
    dash: [],
    save() {
      add('save');
    },
    restore() {
      add('restore');
    },
    beginPath() {
      add('beginPath');
    },
    setLineDash(dash) {
      this.dash = dash.slice();
      add('setLineDash', { dash: dash.slice() });
    },
    arc(x, y, r) {
      add('arc', { x, y, r, stroke: this.strokeStyle, fill: this.fillStyle, lineWidth: this.lineWidth, alpha: this.globalAlpha, dash: [...this.dash] });
    },
    stroke() {
      add('stroke', { stroke: this.strokeStyle, lineWidth: this.lineWidth, alpha: this.globalAlpha });
    },
    fill() {
      add('fill', { fill: this.fillStyle });
    },
    strokeText(text, x, y) {
      add('strokeText', { text, x, y, stroke: this.strokeStyle, lineWidth: this.lineWidth });
    },
    fillText(text, x, y) {
      add('fillText', { text, x, y, fill: this.fillStyle, font: this.font, align: this.textAlign, baseline: this.textBaseline });
    },
    fillRect(x, y, w, h) {
      add('fillRect', { x, y, w, h, fill: this.fillStyle });
    },
    strokeRect(x, y, w, h) {
      add('strokeRect', { x, y, w, h, stroke: this.strokeStyle, lineWidth: this.lineWidth });
    },
  };
  return { ctx, calls };
}

test('drawWorld and drawHud keep ring, name plate, text and pip order', () => {
  const row = wrow('w', 100, 50, { r: 30 });
  const rec = makeCtx();
  hook.drawWorld(rec.ctx, {}, fixture([row], { me: null }));
  const arc = rec.calls.find(c => c.op === 'arc' && c.r === 40);
  const info = stateMod.wandererAt(0);
  assert.deepEqual([rec.calls[0].op, rec.calls.at(-1).op], ['save', 'restore']);
  assert.deepEqual([arc.stroke, arc.alpha, arc.lineWidth, arc.dash], [stateMod.safeColor(info.type) || stateMod.COLORS.info, 0.85, 2, []]);
  const strokes = rec.calls.filter(c => c.op === 'strokeText');
  assert.deepEqual(
    strokes.map(c => [c.text, c.x, c.y]),
    [
      [`Wanderer ${info.n} · ${info.title}`, 100, -4],
      ['3 paces', 100, 104],
    ],
  );
  assert.ok(rec.calls.indexOf(arc) < rec.calls.indexOf(strokes[0]));
  const fills = rec.calls.filter(c => c.op === 'fillText');
  assert.deepEqual(
    fills.map(c => [c.fill, c.font, c.align]),
    [
      [stateMod.COLORS.paper, '12px sans-serif', 'center'],
      [stateMod.COLORS.paper, '12px sans-serif', 'center'],
    ],
  );
  const dead = makeCtx();
  hook.drawWorld(dead.ctx, {}, fixture([wrow('d', 10, 0, { d: 1 })]));
  assert.equal(dead.calls.length, 0);
  const far = makeCtx();
  hook.drawWorld(far.ctx, {}, fixture([wrow('f', 1000, 0)]));
  assert.ok(far.calls.some(c => c.op === 'arc') && far.calls.every(c => c.op !== 'strokeText'));
  const guard = makeCtx();
  hook.drawWorld(guard.ctx, {}, { id: null, snap: { p: [] } });
  assert.equal(guard.calls.length, 0);

  const hudState = fixture([], { id: 'hud', W: 320, H: 200 });
  hudState.snap.t = 1000;
  hook.onSnapshot(hudState, { [ID]: { d: [['hud', 0b101, 0b001]] } });
  const hud = makeCtx();
  hook.drawHud(hud.ctx, hudState);
  const rects = hud.calls.filter(c => c.op === 'fillRect');
  assert.deepEqual(rects[0], { op: 'fillRect', x: 12, y: 76, w: 220, h: 22, fill: stateMod.COLORS.scrim });
  const pips = rects.slice(1);
  assert.equal(pips.length, 12);
  assert.deepEqual(pips[0], { op: 'fillRect', x: 12, y: 102, w: 14, h: 6, fill: stateMod.COLORS.green });
  assert.deepEqual(pips[2], { op: 'fillRect', x: 46, y: 102, w: 14, h: 6, fill: stateMod.COLORS.muted });
  assert.deepEqual([pips[1].fill, pips[1].x, pips[11].x], ['transparent', 29, 199]);
  const outlines = hud.calls.filter(c => c.op === 'strokeRect');
  assert.equal(outlines.length, 10);
  assert.deepEqual([outlines[0].stroke, outlines[0].lineWidth], [stateMod.COLORS.muted, 1]);
  const text = hud.calls.find(c => c.op === 'fillText');
  assert.deepEqual([text.text, text.x, text.y, text.fill, text.font, text.align], ['Wanderers bested 1/12', 20, 87, stateMod.COLORS.paper, '12px sans-serif', 'left']);
  assert.deepEqual([hud.calls[0].op, hud.calls.at(-1).op], ['save', 'restore']);
  const noMe = makeCtx();
  hook.drawHud(noMe.ctx, { ...hudState, me: null });
  const narrow = makeCtx();
  hook.drawHud(narrow.ctx, { ...hudState, W: 199 });
  assert.deepEqual([noMe.calls.length, narrow.calls.length], [0, 0]);
});

function makeDoc() {
  const byId = new Map();
  const created = [];
  function node(tag) {
    let text = '';
    return {
      tag,
      style: {},
      attrs: {},
      children: [],
      isConnected: true,
      writes: 0,
      get textContent() {
        return text;
      },
      set textContent(value) {
        this.writes += 1;
        text = String(value);
      },
      setAttribute(key, value) {
        this.attrs[key] = value;
      },
      appendChild(child) {
        this.children.push(child);
        if (child.id) byId.set(child.id, child);
        return child;
      },
    };
  }
  const hud = node('div');
  hud.id = 'hud';
  byId.set('hud', hud);
  return {
    doc: {
      body: node('body'),
      getElementById(id) {
        return byId.get(id) || null;
      },
      createElement(tag) {
        const el = node(tag);
        created.push(el);
        return el;
      },
    },
    hud,
    created,
  };
}

test('panel text lists roster, memoizes writes and keeps the direct hud root', () => {
  delete globalThis.document;
  stateMod.resetUI();
  assert.equal(hook.panel({ me: null }), undefined);
  const stub = makeDoc();
  globalThis.document = stub.doc;
  try {
    const st = { id: 'p', snap: { t: 30 }, me: { dead: false } };
    hook.onSnapshot(st, { [ID]: { d: [['p', 0b010, 0b001]] } });
    assert.equal(hook.panel(st), undefined);
    assert.deepEqual([stub.created.length, stub.hud.children.length], [1, 1]);
    const el = stub.hud.children[0];
    assert.equal(el.id, 'feat-wanderer-codex');
    assert.equal(el.attrs['aria-live'], 'polite');
    assert.deepEqual(
      [el.style.color, el.style.background, el.style.border, el.style.pointerEvents, el.style.whiteSpace],
      [stateMod.COLORS.ink, stateMod.COLORS.paper, `2px solid ${stateMod.COLORS.trim}`, 'none', 'pre-line'],
    );
    const lines = el.textContent.split('\n');
    assert.equal(lines.length, 14);
    assert.equal(lines[0], 'Wanderer codex 1/12');
    assert.match(lines[1], /^\[x\] .+ — .+ \(bested\)$/);
    const info1 = stateMod.wandererAt(1);
    assert.equal(lines[2], `[ ] ${info1.n} — ${info1.title} (seen)`);
    assert.match(lines[3], /^\[ \] .+ — .+ \(unknown\)$/);
    assert.equal(lines[13], 'Press [ near a wanderer (240 px) to spar.');
    assert.equal(el.writes, 1);

    hook.panel(st);
    assert.deepEqual([stub.created.length, stub.hud.children.length, el.writes], [1, 1, 1]);
    hook.onSnapshot(st, { [ID]: { d: [['p', 0b110, 0b101]] } });
    hook.panel(st);
    assert.equal(el.writes, 2);
    assert.equal(el.textContent.split('\n')[0], 'Wanderer codex 2/12');
    assert.match(el.textContent.split('\n')[3], /^\[x\] .+ — .+ \(bested\)$/);

    hook.panel({ me: null });
    assert.deepEqual([stub.created.length, stub.hud.children.length, stub.hud.children[0]], [1, 1, el]);
    assert.equal(el.textContent, 'Wanderer codex: spectating');
    const writes = el.writes;
    hook.panel({ me: null });
    assert.equal(el.writes, writes);
  } finally {
    delete globalThis.document;
    stateMod.resetUI();
  }
});
