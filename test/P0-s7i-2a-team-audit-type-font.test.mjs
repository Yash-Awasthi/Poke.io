import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COLORS } from '../public/js/tokens.js';
import teamAudit, * as teamParent from '../public/js/features/team-audit.js';
import * as teamModel from '../public/js/features/parts/team-audit/model.js';
import * as teamPanel from '../public/js/features/parts/team-audit/panel.js';
import typeFont, * as typeParent from '../public/js/features/type-font.js';
import * as typeModel from '../public/js/features/parts/type-font/model.js';
import * as typeDraw from '../public/js/features/parts/type-font/draw.js';
import * as typePanel from '../public/js/features/parts/type-font/panel.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

function makeNode(tag, doc, byId) {
  const n = {
    tagName: tag.toUpperCase(),
    id: '',
    children: [],
    style: {},
    ownerDocument: doc,
    isConnected: true,
    _text: '',
    writes: 0,
    listeners: {},
    setAttribute(k, v) {
      this[k] = v;
    },
    appendChild(c) {
      this.children.push(c);
      if (c.id) byId.set(c.id, c);
      return c;
    },
    addEventListener(e, fn) {
      this.listeners[e] = fn;
    },
    click() {
      if (this.listeners.click) this.listeners.click();
    },
  };
  Object.defineProperty(n, 'textContent', {
    get() {
      return this._text;
    },
    set(v) {
      this._text = String(v);
      this.writes++;
      this.children = [];
    },
  });
  return n;
}

function makeDom() {
  const byId = new Map();
  const doc = { body: null, getElementById: id => byId.get(id) || null, createElement: tag => makeNode(tag, doc, byId) };
  const hud = makeNode('div', doc, byId);
  hud.id = 'hud';
  byId.set('hud', hud);
  doc.body = makeNode('body', doc, byId);
  return { doc, byId, hud };
}

async function withDom(fn) {
  const dom = makeDom();
  const prev = globalThis.document;
  globalThis.document = dom.doc;
  try {
    return fn(dom);
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
}

function recordingCtx() {
  const ops = [];
  const ctx = {
    canvas: { width: 800, height: 600 },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: '',
    textBaseline: '',
    globalAlpha: 1,
    save() {
      ops.push({ op: 'save' });
    },
    restore() {
      ops.push({ op: 'restore' });
    },
    beginPath() {
      ops.push({ op: 'beginPath' });
    },
    closePath() {
      ops.push({ op: 'closePath' });
    },
    moveTo(x, y) {
      ops.push({ op: 'moveTo', x, y });
    },
    lineTo(x, y) {
      ops.push({ op: 'lineTo', x, y });
    },
    arc(x, y, r) {
      ops.push({ op: 'arc', x, y, r, style: this.strokeStyle });
    },
    fill() {
      ops.push({ op: 'fill', style: this.fillStyle });
    },
    stroke() {
      ops.push({ op: 'stroke', style: this.strokeStyle, width: this.lineWidth });
    },
    fillRect(x, y, w, h) {
      ops.push({ op: 'fillRect', x, y, w, h, style: this.fillStyle });
    },
    strokeRect(x, y, w, h) {
      ops.push({ op: 'strokeRect', x, y, w, h, style: this.strokeStyle });
    },
    fillText(text, x, y) {
      ops.push({ op: 'fillText', text, x, y, style: this.fillStyle, font: this.font, align: this.textAlign, base: this.textBaseline });
    },
    measureText(text) {
      return { width: text.length * 6 };
    },
  };
  return { ctx, ops };
}

test('parents keep default-only surfaces and parts partition the old ranges', () => {
  assert.deepEqual(Object.keys(teamParent), ['default']);
  assert.deepEqual(Object.keys(typeParent), ['default']);
  assert.deepEqual(Object.keys(teamAudit).sort(), ['drawHud', 'id', 'on', 'onSnapshot', 'panel']);
  assert.equal(teamAudit.id, 'team-audit');
  assert.equal(teamAudit.on, true);
  assert.deepEqual(Object.keys(typeFont).sort(), ['drawHud', 'drawWorld', 'id', 'keys', 'on', 'onSnapshot', 'panel']);
  assert.equal(typeFont.id, 'type-font');
  assert.equal(typeFont.on, true);
  assert.deepEqual(Object.keys(typeFont.keys), ['Numpad6']);
  const teamSrc = read('public/js/features/team-audit.js');
  const typeSrc = read('public/js/features/type-font.js');
  for (const src of [teamSrc, typeSrc]) {
    assert.equal((src.match(/^export\b/gm) || []).length, 1);
    assert.match(src, /^export default \{/m);
    assert.ok(!/\bfunction\b/.test(src));
    assert.ok(src.split('\n').length <= 12);
  }
  const parts = {
    'team-audit/model.js': ['const ID', 'function parseRows', 'function syncState', 'function tintOf', 'function normalizeEntry'],
    'team-audit/hooks.js': ['function onSnapshot', 'function canvasSize', 'function drawHud'],
    'team-audit/panel.js': ['function stylePanel', 'function ensureEl', 'function onAudit', 'function panelModel', 'function panel('],
    'type-font/model.js': ['function parseFont', 'function fontsFrom', 'function rowFrom', 'function countBits', 'function onSnapshot'],
    'type-font/draw.js': ['function diamondPath', 'function drawLabel', 'function drawFont', 'function drawWorld', 'function drawHud'],
    'type-font/panel.js': ['const keys', 'function panelLines', 'function ensurePanel', 'function panel('],
  };
  for (const [rel, marks] of Object.entries(parts)) {
    const src = read(`public/js/features/parts/${rel}`);
    for (const mark of marks) assert.equal(src.split(mark).length - 1, 1, `${rel} ${mark}`);
    const imports = [...src.matchAll(/from ['"]([^'"]+)['"]/g)].map(m => m[1]);
    for (const spec of imports) assert.ok(spec === './model.js' || spec === '../../../tokens.js', `${rel} imports ${spec}`);
    assert.ok(!/features\/(team-audit|type-font)\.js/.test(src), rel);
  }
  assert.ok(!/function parseRows/.test(teamSrc) && !/function parseFont/.test(typeSrc));
});

test('team-audit model: caps, normalization, snapshot reset and HUD drawing', () => {
  teamModel.resetUI();
  const many = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, g: 'A', c: ['fire'], w: ['rock'], n: i % 7 }));
  assert.equal(teamModel.parseRows({ a: many }).size, 8);
  assert.equal(teamModel.parseRows(null).size, 0);
  const chips = [' 0123456789abcdef ', 'x', 7, '', 'y', 'z', 'a', 'b', 'c', 'd', 'e', 'f', 'g'];
  const norm = teamModel.normalizeEntry({ id: 1, g: 'S', c: chips, w: ['rock'], n: 6 });
  assert.equal(norm.c.length, 10);
  assert.equal(norm.c[0], '0123456789ab');
  assert.equal(norm.c.includes(7), false);
  assert.equal(teamModel.normalizeEntry({ id: 1, g: 'S', c: ['fire'], w: ['rock'], n: 7 }), null);
  assert.equal(teamModel.normalizeEntry({ id: 1, g: 'Z', c: ['fire'], w: ['rock'], n: 1 }), null);
  assert.equal(teamModel.chipList('nope'), null);
  assert.equal(teamModel.isGrade('C'), true);
  assert.equal(teamModel.isGrade('E'), false);
  teamAudit.onSnapshot({ id: 7, snap: { t: 20 } }, { 'team-audit': { a: [{ id: 7, g: 'S', c: ['fire', 'water'], w: ['rock'], n: 2 }] } });
  assert.equal(teamModel.UI.id, 7);
  assert.equal(teamModel.UI.t, 20);
  assert.equal(teamModel.UI.rows.get(7).c.length, 2);
  const { ctx, ops } = recordingCtx();
  teamAudit.drawHud(ctx, { id: 7, me: {}, W: 800, H: 600 });
  assert.equal(ops.at(-2).op, 'fillText');
  assert.equal(ops.at(-1).op, 'restore');
  assert.deepEqual(
    ops.find(o => o.op === 'fillRect'),
    { op: 'fillRect', x: 12, y: 190, w: 118, h: 22, style: COLORS.scrim },
  );
  assert.deepEqual(
    ops.find(o => o.op === 'strokeRect'),
    { op: 'strokeRect', x: 12.5, y: 190.5, w: 117, h: 21, style: COLORS.gold },
  );
  const text = ops.find(o => o.op === 'fillText');
  assert.equal(text.text, 'TEAM S · 2 types');
  assert.equal(text.x, 19);
  assert.equal(text.y, 201);
  assert.equal(text.style, COLORS.onDark);
  assert.equal(text.font, 'bold 10px sans-serif');
  const narrow = recordingCtx();
  teamAudit.drawHud(narrow.ctx, { id: 7, me: {}, W: 200, H: 600 });
  assert.equal(narrow.ops.length, 0);
  const noMe = recordingCtx();
  teamAudit.drawHud(noMe.ctx, { id: 7, me: null, W: 800, H: 600 });
  assert.equal(noMe.ops.length, 0);
  teamAudit.onSnapshot({ id: 8, snap: { t: 5 } }, null);
  assert.equal(teamModel.UI.rows.size, 0);
  teamModel.resetUI();
});

test('team-audit panel: DOM copy, Audit action, memoisation and tolerating missing document', async () => {
  teamModel.resetUI();
  teamModel.UI.el = null;
  teamModel.UI.html = '';
  teamAudit.onSnapshot({ id: 7, snap: { t: 20 } }, { 'team-audit': { a: [{ id: 7, g: 'S', c: ['fire', 'water'], w: ['rock'], n: 2 }] } });
  const sent = [];
  const state = {
    id: 7,
    snap: { t: 20 },
    me: {
      lvl: 12,
      sp: 'Char',
      party: [
        { lvl: 10, sp: 'Pika' },
        { lvl: 8, sp: 'Squirt', fainted: true },
      ],
    },
    send(m) {
      sent.push(m);
    },
  };
  await withDom(({ doc }) => {
    teamAudit.panel(state);
    const el = doc.getElementById('feat-team-audit');
    assert.ok(el);
    assert.equal(el.style.color, COLORS.ink);
    assert.equal(el.style.background, COLORS.paper);
    assert.equal(el.style.border, `1px solid ${COLORS.trim}`);
    assert.equal(el['aria-live'], 'polite');
    assert.ok(el._text.startsWith('Team Audit\nCoverage counts'));
    assert.equal(el.children[0].textContent, 'Audit');
    assert.equal(el.children[2].textContent, 'Grade S');
    assert.equal(el.children[2].style.color, COLORS.gold);
    const tail = 'Partners: 2\nCoverage: fire, water\nWeak to: rock\nLv12 Char\nLv10 Pika\nLv8 Squirt (fainted)';
    assert.equal(el.children[3].textContent, `\n${tail}`);
    el.children[0].click();
    assert.deepEqual(sent, [{ f: 'team-audit', op: 'audit' }]);
    const writes = el.writes;
    const count = el.children.length;
    teamAudit.panel(state);
    assert.equal(el.writes, writes);
    assert.equal(el.children.length, count);
    teamAudit.panel({ id: 7, snap: { t: 20 }, me: null });
    assert.ok(el._text.includes('Team Audit: spectating'));
    assert.ok(!el.children.some(c => c.tagName === 'BUTTON'));
    teamAudit.panel(null);
  });
  teamModel.UI.el = null;
  teamModel.UI.html = '';
  delete globalThis.document;
  assert.doesNotThrow(() => teamAudit.panel(state));
  assert.equal(teamPanel.panelModel({ id: 7, me: null, snap: { t: 1 } }).gradeText, '');
  assert.equal(teamPanel.panelModel({ id: 7, me: null, snap: { t: 1 } }).tailText, 'No audit data yet.');
  teamModel.resetUI();
});

test('type-font model: parse caps, snapshot, bit count, key guards and payload', () => {
  typeModel.resetUI();
  assert.deepEqual(typeModel.parseFont([3, ' fire ', 1, 2]), { r: 3, type: 'fire', x: 1, y: 2 });
  assert.equal(typeModel.parseFont([25, 'fire', 0, 0]), null);
  assert.equal(typeModel.parseFont([3, '', 0, 0]), null);
  assert.equal(typeModel.parseFont([3, 'fire', 100000, 0]), null);
  assert.equal(typeModel.parseFont([3, 'abcdefghijklmnop', 0, 0]).type, 'abcdefghijkl');
  const fonts = Array.from({ length: 10 }, (_, i) => [i, `t${i}`, i, i]);
  assert.equal(typeModel.fontsFrom({ 'type-font': { f: fonts } }).length, 6);
  assert.equal(typeModel.fontsFrom(null).length, 0);
  const rows = [0, 1, 2, 3, 4].map(i => [i === 4 ? 42 : i, 1, -1, 0, 0]);
  assert.equal(typeModel.rowFrom({ 'type-font': { r: rows } }, 42), null);
  assert.deepEqual(typeModel.parseRow([42, 5, 3, 180.4, 1], 42), { mask: 5, nearIdx: 3, nearDist: 120, nearDone: 1 });
  assert.equal(typeModel.parseRow(['42', 5, 3, 5, 0], 42), null);
  assert.equal(typeModel.countBits(5), 2);
  assert.equal(typeModel.nearTypeFor({ nearIdx: 3 }, [{ r: 3, type: 'fire' }]), 'fire');
  assert.equal(typeModel.nowOf({ now: 12 }), 12);
  assert.equal(typeModel.nowOf(null), 0);
  const f = { 'type-font': { f: [[3, 'fire', 10.4, 20.6]], r: [[42, 5, 3, 42.4, 0]] } };
  typeFont.onSnapshot({ id: 42, snap: { t: 10 } }, f);
  assert.equal(typeModel.UI.fonts.length, 1);
  assert.equal(typeModel.UI.row.nearDist, 42);
  assert.equal(typeModel.UI.nearType, 'fire');
  typeFont.onSnapshot({ id: 42, snap: { t: 5 } }, null);
  assert.equal(typeModel.UI.fonts.length, 0);
  assert.equal(typeModel.UI.nearType, '');
  assert.equal(typeFont.keys.Numpad6(null), false);
  assert.equal(typeFont.keys.Numpad6({ send() {} }), false);
  assert.equal(typeFont.keys.Numpad6({ me: { dead: true }, send() {} }), false);
  const sent = [];
  assert.equal(
    typeFont.keys.Numpad6({
      me: {},
      send(m) {
        sent.push(m);
      },
    }),
    true,
  );
  assert.deepEqual(sent, [{ f: 'type-font', op: 'offer' }]);
});

test('type-font draw: world markers, ring, HUD strip prompts and guards', () => {
  const f = { 'type-font': { f: [[3, 'fire', 10, 20]], r: [[42, 5, 3, 42.4, 0]] } };
  typeFont.onSnapshot({ id: 42, snap: { t: 10 } }, f);
  const state = { id: 42, me: { dead: false }, now: 160, W: 800, H: 600 };
  const { ctx, ops } = recordingCtx();
  typeFont.drawWorld(ctx, { x: 0, y: 0 }, state);
  assert.equal(ops[0].op, 'save');
  assert.equal(ops.at(-1).op, 'restore');
  assert.equal(ops.filter(o => o.op === 'lineTo').length, 3);
  assert.equal(ops.find(o => o.op === 'arc' && o.r === 14).style, COLORS.gold);
  assert.equal(ops.find(o => o.op === 'fillText').text, 'FIRE');
  typeFont.drawWorld(null, null, state);
  typeFont.onSnapshot({ id: 42, snap: { t: 10 } }, null);
  const noFonts = recordingCtx();
  typeFont.drawWorld(noFonts.ctx, null, state);
  assert.equal(noFonts.ops.length, 0);
  typeFont.onSnapshot({ id: 42, snap: { t: 10 } }, f);
  const hud = recordingCtx();
  typeFont.drawHud(hud.ctx, state);
  assert.deepEqual(
    hud.ops.find(o => o.op === 'fillRect'),
    { op: 'fillRect', x: 270, y: 496, w: 260, h: 22, style: COLORS.scrim },
  );
  const prompt = hud.ops.find(o => o.op === 'fillText');
  assert.equal(prompt.text, 'Numpad6: ATTUNE FIRE FONT (42px)');
  assert.equal(prompt.x, 400);
  assert.equal(prompt.y, 507);
  assert.equal(prompt.style, COLORS.gold);
  assert.equal(prompt.font, 'bold 10px sans-serif');
  assert.equal(hud.ops.at(-1).op, 'restore');
  const dead = recordingCtx();
  typeFont.drawHud(dead.ctx, { ...state, me: { dead: true } });
  assert.equal(dead.ops.find(o => o.op === 'fillText').text, 'DOWN');
  assert.equal(dead.ops.find(o => o.op === 'fillText').style, COLORS.red);
  typeFont.onSnapshot({ id: 42, snap: { t: 11 } }, { 'type-font': { f: [[3, 'fire', 10, 20]], r: [[42, 5, 3, 42.4, 1]] } });
  const attuned = recordingCtx();
  typeFont.drawHud(attuned.ctx, state);
  assert.equal(attuned.ops.find(o => o.op === 'fillText').text, 'FIRE FONT ATTUNED');
  assert.equal(attuned.ops.find(o => o.op === 'fillText').style, COLORS.green);
  typeFont.onSnapshot({ id: 42, snap: { t: 12 } }, { 'type-font': { f: [[3, 'fire', 10, 20]], r: [[42, 0, -1, 0, 0]] } });
  const quiet = recordingCtx();
  typeFont.drawHud(quiet.ctx, state);
  assert.equal(quiet.ops.length, 0);
  assert.equal(typeDraw.hudPrompt({ me: {} }, 0).text, 'FONTS 0/25');
  typeModel.resetUI();
});

test('type-font panel: DOM styling, lines, memoisation, spectating and missing document', async () => {
  typeModel.resetUI();
  typeFont.onSnapshot({ id: 42, snap: { t: 10 } }, { 'type-font': { f: [[3, 'fire', 10.4, 20.6]], r: [[42, 5, 3, 42.4, 1]] } });
  const state = { id: 42, me: {}, snap: { t: 10 } };
  await withDom(({ doc }) => {
    typeFont.panel(state);
    const el = doc.getElementById('feat-type-font');
    assert.ok(el);
    assert.equal(el.style.color, COLORS.ink);
    assert.equal(el.style.background, COLORS.paper);
    assert.equal(el.style.border, `2px solid ${COLORS.trim}`);
    assert.equal(el.style.padding, '6px 8px');
    assert.equal(el.style.font, '12px sans-serif');
    assert.equal(el.style.maxWidth, '330px');
    assert.equal(el['aria-live'], 'polite');
    const lines = el.textContent.split('\n');
    assert.equal(lines[0], 'Type Fonts — regional elemental shrines');
    assert.ok(lines.includes('Attuned: 2/25'));
    assert.ok(lines.includes('Nearest: fire (42px) — attuned'));
    assert.ok(lines.includes('F3 fire @ 10,21'));
    assert.equal(el.writes, 1);
    typeFont.panel(state);
    assert.equal(el.writes, 1);
    typeFont.panel({ id: 42, me: null, snap: { t: 10 } });
    assert.equal(el.writes, 2);
    assert.ok(el.textContent.includes('Type Fonts: spectating'));
  });
  assert.doesNotThrow(() => typeFont.panel(state));
  delete globalThis.document;
  assert.doesNotThrow(() => typeFont.panel(state));
  assert.equal(typePanel.findById('nope'), null);
  assert.equal(typeDraw.labelWidth({}, 'abc'), 15);
  typeModel.resetUI();
});
