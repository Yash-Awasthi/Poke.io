// P0-s7e-1a: client daily-draft and daily-modifiers split into state/draw/panel parts; parity with legacy.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { COLORS } from '../public/js/tokens.js';
import draft, * as draftMod from '../public/js/features/daily-draft.js';
import mods, * as modsMod from '../public/js/features/daily-modifiers.js';

const ROOT = new URL('../public/js/features/', import.meta.url);
const read = rel => fs.readFileSync(new URL(rel, ROOT), 'utf8');
const PARTS = {
  'daily-draft': {
    parent: read('daily-draft.js'),
    state: read('parts/daily-draft/state.js'),
    draw: read('parts/daily-draft/draw.js'),
    panel: read('parts/daily-draft/panel.js'),
  },
  'daily-modifiers': {
    parent: read('daily-modifiers.js'),
    state: read('parts/daily-modifiers/state.js'),
    draw: read('parts/daily-modifiers/draw.js'),
    panel: read('parts/daily-modifiers/panel.js'),
  },
};

// ---- minimal DOM stub (ids, tree, listeners, textContent write counter) ----
function makeDoc() {
  const byId = new Map();
  const doc = { writes: 0 };
  class El {
    constructor(tag) {
      this.tagName = String(tag).toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.attrs = {};
      this.listeners = {};
      this.style = {};
      this.hidden = false;
      this.disabled = false;
      this.className = '';
      this._text = '';
      this._id = '';
      this.classList = {
        toggle: (cls, on) => {
          const set = new Set(this.className.split(/\s+/).filter(Boolean));
          if (on) set.add(cls);
          else set.delete(cls);
          this.className = [...set].join(' ');
        },
      };
    }
    get id() {
      return this._id;
    }
    set id(v) {
      this._id = String(v);
      if (this._id) byId.set(this._id, this);
    }
    get textContent() {
      return this._text;
    }
    set textContent(v) {
      this._text = String(v);
      doc.writes++;
    }
    get firstChild() {
      return this.children[0] || null;
    }
    appendChild(c) {
      c.parentNode = this;
      this.children.push(c);
      return c;
    }
    removeChild(c) {
      const i = this.children.indexOf(c);
      if (i >= 0) this.children.splice(i, 1);
      c.parentNode = null;
      return c;
    }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'id') this.id = String(v);
    }
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    }
    addEventListener(t, fn) {
      (this.listeners[t] ||= []).push(fn);
    }
    click() {
      for (const fn of this.listeners.click || []) fn({ target: this, preventDefault() {} });
    }
  }
  doc.createElement = tag => new El(tag);
  doc.getElementById = id => byId.get(id) || null;
  doc.head = new El('head');
  doc.body = new El('body');
  doc.documentElement = new El('html');
  doc.documentElement.dataset = {};
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.hud = new El('div');
  doc.hud.id = 'hud';
  doc.body.appendChild(doc.hud);
  return doc;
}
const doc = makeDoc();
globalThis.document = doc;

function walk(root, fn) {
  fn(root);
  for (const c of root.children) walk(c, fn);
}
function findAll(root, pred) {
  const out = [];
  walk(root, e => {
    if (pred(e)) out.push(e);
  });
  return out;
}
function findOne(root, pred) {
  const out = findAll(root, pred);
  assert.ok(out.length >= 1, 'expected matching element');
  return out[0];
}
function recCtx() {
  const calls = [];
  return {
    calls,
    canvas: { width: 800, height: 400 },
    fillStyle: '',
    strokeStyle: '',
    font: '',
    textAlign: '',
    textBaseline: '',
    globalAlpha: 1,
    lineWidth: 1,
    save() {
      calls.push(['save']);
    },
    restore() {
      calls.push(['restore']);
    },
    fillRect(x, y, w, h) {
      calls.push(['fillRect', x, y, w, h, this.fillStyle]);
    },
    strokeRect(x, y, w, h) {
      calls.push(['strokeRect', x, y, w, h, this.strokeStyle]);
    },
    beginPath() {},
    rect(x, y, w, h) {
      calls.push(['rect', x, y, w, h]);
    },
    clip() {
      calls.push(['clip']);
    },
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    closePath() {},
    fill() {
      calls.push(['fill', this.fillStyle]);
    },
    stroke() {
      calls.push(['stroke', this.strokeStyle]);
    },
    measureText(t) {
      return { width: String(t).length * 6 };
    },
    fillText(t, x, y) {
      calls.push(['fillText', t, x, y, this.globalAlpha, this.fillStyle, this.font]);
    },
  };
}
const texts = ctx => ctx.calls.filter(c => c[0] === 'fillText');
const lastText = ctx => texts(ctx).map(c => c[1]);

test('partition: each part range lands once, parts never import parent, parent shell imports parts once', () => {
  const anchors = {
    'daily-draft': {
      state: [
        'const CSS_TEXT',
        'let motionQuery',
        'function prefersReducedMotion',
        'function cleanOffers',
        'function findOwnRow',
        'function updateFlash',
        'export function onSnapshot',
        'function isClaimed',
        'function isOpenRow',
        'function canSend',
      ],
      draw: ['function textWidth', 'export function drawHud'],
      panel: ['function makeEl', 'function onOpenClick', 'function onCardClick', 'function ensureDom', 'export function panel'],
    },
    'daily-modifiers': {
      state: [
        'const MOD_LABELS',
        'const CSS =',
        'const UI =',
        'function readRows',
        'function myRow',
        'function modsFor',
        'function initialsFor',
        'function goalPercent',
        'export function onSnapshot',
        'function hudText',
        'function localInfo',
      ],
      draw: ['function textWidth', 'function roundRect', 'export function drawHud'],
      panel: ['function make', 'function installCss', 'function applyOpen', 'function onAcceptClick', 'function ensureDom', 'function rebuildMods', 'export function panel'],
    },
  };
  for (const feat of ['daily-draft', 'daily-modifiers']) {
    const p = PARTS[feat];
    for (const [part, names] of Object.entries(anchors[feat])) {
      for (const name of names) {
        assert.ok(p[part].includes(name), `${feat}/${part} has ${name}`);
        const all = ['state', 'draw', 'panel'].map(k => (p[k].includes(name) ? 1 : 0)).reduce((a, b) => a + b, 0);
        assert.equal(all, 1, `${feat}: ${name} lands in exactly one part`);
      }
      assert.ok(!new RegExp(`from ['"]\\.\\./\\.\\./${feat}\\.js['"]`).test(p[part]), `${feat}/${part} does not import parent`);
      assert.ok(!new RegExp(`from ['"]\\.\\./\\.\\./\\.\\./features/${feat}\\.js['"]`).test(p[part]));
      assert.ok(!p[part].includes(`/features/${feat}.js`), `${feat}/${part} has no parent path`);
    }
    assert.match(p.draw, /from '\.\.\/\.\.\/\.\.\/tokens\.js'/, `${feat}/draw rebases tokens import`);
    assert.match(p.draw, /from '\.\/state\.js'/);
    assert.match(p.panel, /from '\.\/state\.js'/);
    assert.ok(!p.state.includes('tokens.js'), `${feat}/state needs no COLORS`);
    assert.ok(!/^\s*function /m.test(p.parent) && !/^\s*const /m.test(p.parent), `${feat} parent shell holds no logic`);
    for (const part of ['state', 'draw', 'panel']) {
      const imp = `'./parts/${feat}/${part}.js'`;
      assert.equal(p.parent.split(imp).length - 1, 1, `${feat} parent imports ${part} once`);
    }
  }
});

test('export parity: both parents expose exactly onSnapshot/drawHud/panel plus default id/on/hooks', () => {
  for (const [mod, parent, id] of [
    [draftMod, draft, 'daily-draft'],
    [modsMod, mods, 'daily-modifiers'],
  ]) {
    assert.deepEqual(Object.keys(mod).sort(), ['default', 'drawHud', 'onSnapshot', 'panel']);
    assert.equal(parent.id, id);
    assert.equal(parent.on, true);
    assert.equal(parent.onSnapshot, mod.onSnapshot);
    assert.equal(parent.drawHud, mod.drawHud);
    assert.equal(parent.panel, mod.panel);
    assert.equal(typeof parent.onSnapshot, 'function');
    assert.equal(typeof parent.drawHud, 'function');
    assert.equal(typeof parent.panel, 'function');
  }
  assert.deepEqual(Object.keys(draft).sort(), ['drawHud', 'id', 'on', 'onSnapshot', 'panel']);
  assert.deepEqual(Object.keys(mods).sort(), ['drawHud', 'id', 'on', 'onSnapshot', 'panel']);
});

test('hook guards: missing document, null state, me === null tolerate calls without throwing', () => {
  const saved = globalThis.document;
  delete globalThis.document;
  try {
    assert.doesNotThrow(() => draft.panel({ id: 7, me: null, send() {} }));
    assert.doesNotThrow(() => mods.panel({ id: 7, me: null, send() {} }));
  } finally {
    globalThis.document = saved;
  }
  assert.doesNotThrow(() => draft.onSnapshot(null, null));
  assert.doesNotThrow(() => mods.onSnapshot(null, null));
  assert.doesNotThrow(() => draft.drawHud(null, null));
  assert.doesNotThrow(() => mods.drawHud(null, null));
  assert.doesNotThrow(() => draft.panel(null));
  assert.doesNotThrow(() => mods.panel(null));
});

test('daily-draft snapshot/strip: offers cap, open/claimed flashing, reduced motion, day reset', () => {
  const DAY1 = '2026-12-20';
  const offers = [
    ['', 'Bad'],
    ['a', 'Alpha'],
    ['b', 'Beta'],
    ['c', 'Gamma'],
    ['d', 'Delta'],
  ];
  const base = { id: 7, me: { dead: false }, snap: {} };

  // ready (flags 0)
  draft.onSnapshot(base, { 'daily-draft': { d: DAY1, o: offers, r: [[7, 0, -1]] } });
  let ctx = recCtx();
  draft.drawHud(ctx, { ...base, now: 5000, W: 800, H: 400 });
  assert.ok(lastText(ctx).includes('DRAFT READY - 3 cards'));
  assert.ok(lastText(ctx).includes(` - ${DAY1}`));
  assert.equal(texts(ctx).find(c => c[1] === 'DRAFT READY - 3 cards')[5], COLORS.info);

  // open rise sets flash (same day)
  draft.onSnapshot({ ...base, now: 1000 }, { 'daily-draft': { d: DAY1, o: offers, r: [[7, 1, -1]] } });
  ctx = recCtx();
  draft.drawHud(ctx, { ...base, now: 1750, W: 800, H: 400 });
  assert.ok(lastText(ctx).includes('DRAFT: pick a card'));
  const openFlash = texts(ctx).find(c => c[1] === 'DRAFT OPEN');
  assert.ok(openFlash, 'open flash drawn');
  assert.ok(Math.abs(openFlash[4] - 0.5) < 1e-9, 'flash alpha halves at half window');

  // reduced motion branch forces alpha 1
  doc.documentElement.dataset.motion = 'reduce';
  ctx = recCtx();
  draft.drawHud(ctx, { ...base, now: 1750, W: 800, H: 400 });
  doc.documentElement.dataset.motion = '';
  assert.equal(texts(ctx).find(c => c[1] === 'DRAFT OPEN')[4], 1);

  // claimed rise replaces flash and names picked offer
  draft.onSnapshot({ ...base, now: 2000 }, { 'daily-draft': { d: DAY1, o: offers, r: [[7, 2, 1]] } });
  ctx = recCtx();
  draft.drawHud(ctx, { ...base, now: 2500, W: 800, H: 400 });
  const claimed = texts(ctx).find(c => c[1] === 'DRAFT CLAIMED Beta');
  assert.ok(claimed, 'claimed strip shows picked name');
  assert.equal(claimed[5], COLORS.green);
  const claimedFlash = texts(ctx).find(c => c[1] === 'PARTNER JOINED');
  assert.ok(claimedFlash && claimedFlash[4] > 0 && claimedFlash[4] < 1);
  assert.equal(claimedFlash[5], COLORS.green);

  // past flash window draws main strip only
  ctx = recCtx();
  draft.drawHud(ctx, { ...base, now: 5000, W: 800, H: 400 });
  assert.ok(!lastText(ctx).includes('PARTNER JOINED'));

  // guards: tiny canvas and missing me
  ctx = recCtx();
  draft.drawHud(ctx, { ...base, now: 5000, W: 100, H: 100 });
  assert.equal(ctx.calls.length, 0);
  ctx = recCtx();
  draft.drawHud(ctx, { id: 7, me: null, snap: {}, now: 5000, W: 800, H: 400 });
  assert.equal(ctx.calls.length, 0);

  // new day resets flash and row; empty row means ready
  draft.onSnapshot({ ...base, now: 6000 }, { 'daily-draft': { d: '2026-12-21', o: [['a', 'Alpha']], r: [] } });
  ctx = recCtx();
  draft.drawHud(ctx, { ...base, now: 6050, W: 800, H: 400 });
  assert.ok(lastText(ctx).includes('DRAFT READY - 3 cards'));
  assert.ok(lastText(ctx).includes(' - 2026-12-21'));
  assert.ok(!lastText(ctx).includes('DRAFT OPEN') && !lastText(ctx).includes('PARTNER JOINED'));

  // empty fragment hides the strip
  draft.onSnapshot({ ...base, now: 7000 }, {});
  ctx = recCtx();
  draft.drawHud(ctx, { ...base, now: 7050, W: 800, H: 400 });
  assert.equal(texts(ctx).length, 0);
});

test('daily-draft panel: DOM built once, offers cap, sends open/pick, claimed lock, toggle, memoized writes', () => {
  const sent = [];
  const state = { id: 7, me: { dead: false }, now: 3000, snap: {}, send: m => sent.push(m) };
  const offers = [
    ['', 'Bad'],
    ['a', 'Alpha'],
    ['b', 'Beta'],
    ['c', 'Gamma'],
    ['d', 'Delta'],
  ];
  const frag = { d: '2026-12-20', o: offers, r: [[7, 0, -1]] };
  draft.onSnapshot(state, { 'daily-draft': frag });
  draft.panel(state);

  const root = doc.getElementById('feat-daily-draft');
  assert.ok(root, 'root built');
  assert.equal(root.parentNode, doc.hud);
  assert.equal(findAll(doc.head, e => e.id === 'feat-daily-draft-css').length, 1);
  const cards = findAll(root, e => e.className.split(/\s+/).includes('feat-dd-card'));
  assert.equal(cards.length, 3);
  assert.deepEqual(
    cards.map(c => c.textContent),
    ['1. Alpha', '2. Beta', '3. Gamma'],
    'cap 3, invalid skipped',
  );
  const openBtn = doc.getElementById('feat-dd-open');
  const status = findOne(root, e => e.className === 'feat-dd-status');
  const idleLine = findOne(root, e => e.className === 'feat-dd-idle');
  assert.equal(openBtn.disabled, false);
  assert.equal(openBtn.textContent, 'Open daily draft');
  assert.equal(status.textContent, "Click Open daily draft to reveal today's three cards");
  assert.equal(idleLine.hidden, true);
  assert.equal(cards[0].disabled, true);

  // memoized: same snapshot/state writes nothing and reuses root
  doc.writes = 0;
  draft.panel(state);
  assert.equal(doc.writes, 0);
  assert.equal(findAll(doc.hud, e => e.id === 'feat-daily-draft').length, 1);
  assert.equal(findAll(doc.head, e => e.id === 'feat-daily-draft-css').length, 1);

  // open click
  openBtn.click();
  assert.deepEqual(sent, [{ f: 'daily-draft', op: 'open' }]);

  // opened row enables cards and sends pick
  draft.onSnapshot(state, { 'daily-draft': { ...frag, r: [[7, 1, -1]] } });
  draft.panel(state);
  assert.equal(openBtn.textContent, 'Draft open');
  assert.equal(openBtn.disabled, true);
  assert.equal(status.textContent, 'Choose one of three cards');
  assert.equal(cards[1].disabled, false);
  cards[1].click();
  assert.deepEqual(sent[sent.length - 1], { f: 'daily-draft', op: 'pick', i: 1 });

  // claimed row locks cards and open button
  draft.onSnapshot(state, { 'daily-draft': { ...frag, r: [[7, 2, 1]] } });
  draft.panel(state);
  assert.equal(cards[1].textContent, 'Beta - CLAIMED');
  assert.equal(cards[1].getAttribute('aria-pressed'), 'true');
  assert.match(cards[1].className, /selected/);
  assert.equal(openBtn.textContent, 'Claimed today');
  assert.equal(openBtn.disabled, true);
  assert.equal(status.textContent, 'Daily draft already claimed today');
  const before = sent.length;
  cards[0].click();
  openBtn.click();
  assert.equal(sent.length, before, 'locked clicks send nothing');

  // hide toggle flips body visibility and label
  const hideBtn = findOne(root, e => e.tagName === 'BUTTON' && (e.textContent === 'Hide' || e.textContent === 'Show'));
  const body = findOne(root, e => e.className === 'feat-dd-body');
  hideBtn.click();
  assert.equal(body.hidden, true);
  assert.equal(hideBtn.textContent, 'Show');
  hideBtn.click();
  assert.equal(body.hidden, false);
  assert.equal(hideBtn.textContent, 'Hide');
});

test('daily-modifiers snapshot/strip: row cap, initials, goal bar and complete flash', () => {
  const state = { id: 7, me: { dead: false }, snap: {} };
  const rows = [[7, 5, 0, 5, 1, 10, 0]];
  for (let i = 1; i < 18; i++) rows.push([100 + i, 5, i >= 16 ? 2 : 0, 1, 0, 4, 0]);
  mods.onSnapshot(state, { 'daily-modifiers': { r: rows } });

  // ready strip
  let ctx = recCtx();
  mods.drawHud(ctx, { ...state, now: 100, W: 800, H: 400 });
  let main = texts(ctx).find(c => c[1] === 'DAILY READY - open panel');
  assert.ok(main, 'ready strip drawn');
  assert.equal(main[5], COLORS.paper);
  assert.ok(ctx.calls.some(c => c[0] === 'fillRect' && c[5] === COLORS.track));
  assert.ok(!ctx.calls.some(c => c[0] === 'fillRect' && c[5] === COLORS.gold), 'zero progress draws no fill');

  // active row: initials from bits 0+2, goal short label
  mods.onSnapshot(state, { 'daily-modifiers': { r: [[7, 5, 1, 5, 1, 10, 4]] } });
  ctx = recCtx();
  mods.drawHud(ctx, { ...state, now: 200, W: 800, H: 400 });
  main = texts(ctx).find(c => c[1] === 'DAILY S + TB  8 orbs 4/10');
  assert.ok(main, 'active strip label');
  const fill = ctx.calls.find(c => c[0] === 'fillRect' && c[5] === COLORS.gold);
  assert.ok(fill);
  assert.equal(fill[3], 162, 'bar width rounds 40% of 404');

  // done row flash (prev st 1 -> 2 at now 1000)
  mods.onSnapshot({ ...state, now: 1000 }, { 'daily-modifiers': { r: [[7, 5, 2, 5, 1, 10, 4]] } });
  ctx = recCtx();
  mods.drawHud(ctx, { ...state, now: 1700, W: 800, H: 400 });
  main = texts(ctx).find(c => c[1] === 'DAILY CONTRACT DONE');
  assert.ok(main);
  assert.equal(main[5], COLORS.gold);
  const flash = texts(ctx).find(c => c[1] === 'CONTRACT COMPLETE');
  assert.ok(flash);
  assert.ok(Math.abs(flash[4] - 0.5) < 1e-9);
  const full = ctx.calls.find(c => c[0] === 'fillRect' && c[5] === COLORS.gold);
  assert.equal(full[3], 404, 'done bar is full');

  // guards: tiny canvas, missing me, no own row
  ctx = recCtx();
  mods.drawHud(ctx, { ...state, now: 1700, W: 100, H: 100 });
  assert.equal(ctx.calls.length, 0);
  ctx = recCtx();
  mods.drawHud(ctx, { id: 7, me: null, snap: {}, now: 1700, W: 800, H: 400 });
  assert.equal(ctx.calls.length, 0);
  mods.onSnapshot(state, { 'daily-modifiers': { r: [[99, 5, 1, 1, 0, 4, 1]] } });
  ctx = recCtx();
  mods.drawHud(ctx, { ...state, now: 1700, W: 800, H: 400 });
  assert.equal(texts(ctx).length, 0);
});

test('daily-modifiers panel: DOM once, accept send, toggle, rows cap, statuses, memoized writes', () => {
  const sent = [];
  const state = { id: 7, me: { dead: false, mode: 'ffa' }, now: 500, snap: { p: [{ id: 7, n: 'Ash' }] }, send: m => sent.push(m) };
  const rows = [[7, 5, 0, 5, 1, 10, 4]];
  for (let i = 1; i < 18; i++) rows.push([100 + i, 5, i >= 16 ? 2 : 0, 1, 0, 4, 0]);
  mods.onSnapshot(state, { 'daily-modifiers': { r: rows } });
  mods.panel(state);

  const root = doc.getElementById('feat-daily-modifiers');
  assert.ok(root, 'root built');
  assert.equal(root.parentNode, doc.hud);
  assert.equal(findAll(doc.head, e => e.id === 'feat-daily-modifiers-css').length, 1);
  const accept = doc.getElementById('feat-dm-accept');
  const toggle = doc.getElementById('feat-dm-toggle');
  const head = findOne(root, e => e.className === 'feat-dm-head');
  const body = findOne(root, e => e.className === 'feat-dm-body');
  const status = findOne(root, e => e.className === 'feat-dm-status');
  const roster = findOne(root, e => e.className === 'feat-dm-roster');
  assert.equal(status.textContent, 'Ash - Ready to accept');
  assert.equal(roster.textContent, 'Trainers: 0 active, 0 done', 'readRows cap 16 drops trailing done rows');
  assert.equal(accept.textContent, 'Accept daily contract');
  assert.equal(accept.disabled, false);
  assert.equal(toggle.textContent, 'Hide');

  doc.writes = 0;
  mods.panel(state);
  assert.equal(doc.writes, 0, 'signature memoization skips writes');
  assert.equal(findAll(doc.hud, e => e.id === 'feat-daily-modifiers').length, 1);
  assert.equal(findAll(doc.head, e => e.id === 'feat-daily-modifiers-css').length, 1);

  accept.click();
  assert.deepEqual(sent, [{ f: 'daily-modifiers', op: 'accept' }]);

  head.click();
  assert.equal(body.hidden, true);
  assert.equal(toggle.textContent, 'Show');
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  head.click();
  assert.equal(body.hidden, false);
  assert.equal(toggle.textContent, 'Hide');
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');

  // active row with a second trainer row
  const activeRows = [
    [7, 5, 1, 5, 1, 10, 4],
    [8, 5, 2, 1, 0, 4, 4],
  ];
  mods.onSnapshot(state, { 'daily-modifiers': { r: activeRows } });
  mods.panel(state);
  const day = findOne(root, e => e.className === 'feat-dm-day');
  const modsList = findOne(root, e => e.className === 'feat-dm-mods');
  const goal = findOne(root, e => e.className === 'feat-dm-goal');
  const fill = findOne(root, e => e.className === 'feat-dm-fill');
  const rules = findOne(root, e => e.className === 'feat-dm-rules');
  assert.equal(day.textContent, 'Day 5');
  assert.equal(status.textContent, 'Ash - Contract active');
  assert.deepEqual(
    modsList.children.map(li => li.textContent),
    ['Scavenger - Orb +EXP', 'Trail Bond - 4th pickup +1 bond'],
  );
  assert.equal(modsList.hidden, false);
  assert.equal(goal.textContent, 'Pick up 8 orbs 4/10');
  assert.equal(goal.hidden, false);
  assert.equal(fill.style.width, '40%');
  assert.equal(rules.hidden, true);
  assert.equal(roster.textContent, 'Trainers: 1 active, 1 done');
  assert.equal(roster.hidden, false);
  assert.equal(accept.textContent, 'Contract active');
  assert.equal(accept.disabled, true);
  const before = sent.length;
  accept.click();
  assert.equal(sent.length, before, 'active row refuses accept');

  // complete row
  mods.onSnapshot(
    { ...state, now: 2000 },
    {
      'daily-modifiers': {
        r: [
          [7, 5, 2, 5, 1, 10, 4],
          [8, 5, 2, 1, 0, 4, 4],
        ],
      },
    },
  );
  let ctx = recCtx();
  mods.drawHud(ctx, { ...state, now: 2700, W: 800, H: 400 });
  assert.ok(texts(ctx).some(c => c[1] === 'CONTRACT COMPLETE'));
  mods.panel({ ...state, now: 2000 });
  assert.equal(status.textContent, 'Daily contract complete today');
  assert.equal(accept.textContent, 'Completed today');
  assert.equal(accept.disabled, true);
  assert.equal(fill.style.width, '100%');

  // missing fragment and spectator
  mods.onSnapshot(state, { 'daily-modifiers': null });
  mods.panel(state);
  assert.equal(status.textContent, 'No contract data yet');
  assert.equal(rules.hidden, false);
  assert.equal(accept.disabled, true);
  assert.equal(accept.textContent, 'Accept daily contract');

  mods.onSnapshot(state, { 'daily-modifiers': { r: [[7, 5, 1, 5, 1, 10, 4]] } });
  mods.panel({ id: 7, me: null, snap: {}, send: m => sent.push(m) });
  assert.equal(status.textContent, 'Spectating');
  assert.equal(accept.disabled, true);
  assert.equal(goal.hidden, true);
  assert.equal(fill.style.width, '0%');
});
