import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as formCries from '../public/js/features/form-cries.js';
import * as koPunch from '../public/js/features/ko-zoom-punch.js';
import * as fcState from '../public/js/features/parts/form-cries/state.js';
import * as fcHooks from '../public/js/features/parts/form-cries/hooks.js';
import * as fcPanel from '../public/js/features/parts/form-cries/panel.js';
import * as koState from '../public/js/features/parts/ko-zoom-punch/state.js';
import * as koPulse from '../public/js/features/parts/ko-zoom-punch/pulse.js';
import * as koHooks from '../public/js/features/parts/ko-zoom-punch/hooks.js';

const src = rel => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const countDefs = (text, name) => (text.match(new RegExp(`\\bfunction\\s+${name}\\s*\\(`, 'g')) || []).length;
const FORM_FILES = ['public/js/features/parts/form-cries/state.js', 'public/js/features/parts/form-cries/hooks.js', 'public/js/features/parts/form-cries/panel.js'];
const KO_FILES = ['public/js/features/parts/ko-zoom-punch/state.js', 'public/js/features/parts/ko-zoom-punch/pulse.js', 'public/js/features/parts/ko-zoom-punch/hooks.js'];

function makeDoc() {
  const byId = new Map();
  const makeEl = tag => ({
    tagName: tag.toUpperCase(),
    id: '',
    className: '',
    textContent: '',
    children: [],
    parentNode: null,
    attrs: {},
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      if (child.id) byId.set(child.id, child);
      return child;
    },
    querySelector(sel) {
      const cls = sel.startsWith('.') ? sel.slice(1) : sel;
      for (const c of this.children) if (c.className === cls) return c;
      return null;
    },
  });
  const head = makeEl('head');
  const body = makeEl('body');
  const hud = makeEl('div');
  hud.id = 'hud';
  byId.set('hud', hud);
  body.appendChild(head);
  body.appendChild(hud);
  return { head, body, documentElement: body, getElementById: id => byId.get(id) || null, createElement: makeEl };
}

test('export surfaces and part partition stay exact', () => {
  assert.deepEqual(Object.keys(formCries).sort(), ['default', 'onSnapshot', 'panel']);
  assert.deepEqual(Object.keys(koPunch).sort(), ['default', 'onSnapshot']);
  assert.equal(formCries.default.id, 'form-cries');
  assert.equal(formCries.default.on, true);
  assert.equal(formCries.default.onSnapshot, formCries.onSnapshot);
  assert.equal(formCries.default.panel, formCries.panel);
  assert.equal(koPunch.default.id, 'ko-zoom-punch');
  assert.equal(koPunch.default.on, true);
  assert.equal(koPunch.default.onSnapshot, koPunch.onSnapshot);
  assert.deepEqual(Object.keys(koPunch.default).sort(), ['id', 'on', 'onSnapshot']);
  assert.equal(formCries.onSnapshot, fcHooks.onSnapshot);
  assert.equal(formCries.panel, fcPanel.panel);
  assert.equal(koPunch.onSnapshot, koHooks.onSnapshot);

  const formNames = ['root', 'getData', 'getAudio', 'kindLabel', 'spName', 'findRow', 'readTemp', 'playFormCry', 'onSnapshot', 'makeLine', 'setText', 'ensurePanel', 'panel'];
  const koNames = [
    'isObject',
    'isFiniteNumber',
    'readDocument',
    'hasDatasetMotionReduce',
    'readMatchMedia',
    'mediaMotionReduce',
    'reducedMotion',
    'getRenderer',
    'getCamera',
    'pulseAge',
    'pulseCurve',
    'strongerPeak',
    'validPulseParams',
    'findMeRow',
    'resetWorld',
    'readLocalId',
    'syncWorld',
    'readNowMs',
    'isKoEvent',
    'koSignature',
    'rememberKo',
    'isNearKo',
    'koPeak',
    'koDuration',
    'refreshWindow',
    'setPulse',
    'acceptKo',
    'scanKoEvents',
    'checkPulseValue',
    'evaluatePunch',
    'applyCamera',
    'hasSnapshotArrays',
    'clearOnMissingState',
    'onSnapshot',
  ];
  const formAll = FORM_FILES.map(src).join('\n');
  const koAll = KO_FILES.map(src).join('\n');
  for (const name of formNames) assert.equal(countDefs(formAll, name), 1, 'form def ' + name);
  for (const name of koNames) assert.equal(countDefs(koAll, name), 1, 'ko def ' + name);
  const formParent = src('public/js/features/form-cries.js');
  const koParent = src('public/js/features/ko-zoom-punch.js');
  assert.ok(!/\bfunction\s/.test(formParent) && !/\bfunction\s/.test(koParent));
  assert.ok(formParent.split('\n').length <= 15 && koParent.split('\n').length <= 15);
});

test('parts graph is acyclic and state owns constants', () => {
  const fc = Object.fromEntries(FORM_FILES.map(f => [f.split('/').pop(), src(f)]));
  const ko = Object.fromEntries(KO_FILES.map(f => [f.split('/').pop(), src(f)]));
  assert.ok(!/from\s+['"]/.test(fc['state.js']));
  assert.deepEqual(
    [...fc['hooks.js'].matchAll(/from\s+'([^']+)'/g)].map(m => m[1]),
    ['../../../sound.js', './state.js'],
  );
  assert.deepEqual(
    [...fc['panel.js'].matchAll(/from\s+'([^']+)'/g)].map(m => m[1]),
    ['./state.js'],
  );
  assert.ok(!/from\s+['"]/.test(ko['state.js']));
  assert.deepEqual(
    [...ko['pulse.js'].matchAll(/from\s+'([^']+)'/g)].map(m => m[1]),
    ['./state.js'],
  );
  assert.deepEqual(
    [...ko['hooks.js'].matchAll(/from\s+'([^']+)'/g)].map(m => m[1]),
    ['./state.js', './pulse.js'],
  );
  for (const [name, text] of [...Object.entries(fc), ...Object.entries(ko)]) {
    assert.ok(!/from\s+['"][^'"]*(form-cries|ko-zoom-punch)\.js['"]/.test(text), 'part imports parent: ' + name);
  }
  assert.equal(fcState.ID, 'form-cries');
  assert.equal(fcState.PANEL_ID, 'feat-form-cries');
  assert.equal(fcState.STYLE_ID, 'feat-form-cries-css');
  assert.equal(fcState.TITLE_TEXT, 'Form Cries');
  assert.equal(fcState.DESC_TEXT, 'Watches Mega Evolution and Dynamax form changes for your trainer.');
  assert.ok(fcState.PANEL_CSS.startsWith('#feat-form-cries {\n  position: fixed;\n  right: 8px;\n  bottom: 520px;'));
  assert.ok(fcState.PANEL_CSS.includes('#feat-form-cries .fc-active:empty {\n  display: none;\n}'));
  assert.equal(koState.ID, 'ko-zoom-punch');
  assert.equal(koState.LERP, 0.05);
  assert.equal(koState.NEAR_DIST, 620);
  assert.equal(koState.SEEN_MAX, 64);
  assert.equal(koState.WINDOW_MS, 250);
  assert.equal(koState.PULSE_CAP, 12);
  assert.equal(koState.REST_DUR, 0.18);
  assert.deepEqual({ ...koState.PEAK }, { boss: 0.095, wild: 0.055, other: 0.07 });
  assert.deepEqual({ ...koState.DUR }, { boss: 0.22, normal: 0.16 });
  assert.ok(Object.isFrozen(koState.PEAK) && Object.isFrozen(koState.DUR));
  assert.deepEqual(Object.keys(koState.S), ['prev', 'punch', 't0', 'dur', 'peak', 'seen', 'lastT', 'lastNow', 'cap', 'lastId', 'win', 'winT']);
  assert.ok(koPulse && koPulse.pulseCurve && koHooks.onSnapshot);
});

test('form-cries plays staged cry on form change and renders panel', () => {
  const calls = [];
  const data = { species: { pika: { n: 'Pikachu', base: 25 } }, pokemon: { 25: { id: 25 } } };
  globalThis.window = { __pokeio: { renderer: { d: data }, audio: { cry: (id, stage) => calls.push([id, stage]) } } };
  globalThis.document = makeDoc();
  try {
    assert.doesNotThrow(() => formCries.onSnapshot(null, null));
    assert.doesNotThrow(() => formCries.onSnapshot({}, {}));
    assert.doesNotThrow(() => formCries.onSnapshot({ id: 1, me: null, snap: null }, {}));
    const row = { id: 1, sp: 'pika', f: 0, tm: null };
    const st = { id: 1, now: 1000, me: { temp: { k: 'mega', t: 12.3 } }, snap: { p: [row] } };
    formCries.onSnapshot(st, {});
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], 25);
    const stage1 = calls[0][1];
    assert.ok(Number.isInteger(stage1) && stage1 >= 0);
    formCries.onSnapshot(st, {});
    assert.equal(calls.length, 1);
    row.f = 1;
    formCries.onSnapshot(st, {});
    assert.equal(calls.length, 2);
    assert.equal(calls[1][1], stage1);
    st.me.temp = { k: 'gmax', t: 4.2 };
    st.now = 2000;
    formCries.onSnapshot(st, {});
    assert.equal(calls.length, 3);
    assert.equal(calls[2][0], 25);
    formCries.panel(st);
    const el = document.getElementById('feat-form-cries');
    assert.ok(el && el.parentNode === document.getElementById('hud'));
    assert.equal(el.children.find(c => c.className === 'fc-title').textContent, 'Form Cries');
    assert.equal(el.children.find(c => c.className === 'fc-desc').textContent, fcState.DESC_TEXT);
    const status = el.children.find(c => c.className === 'fc-status');
    const active = el.children.find(c => c.className === 'fc-active');
    assert.equal(status.textContent, `Last: Dynamaxed - Pikachu - stage ${calls[2][1]} - cry 25`);
    assert.equal(active.textContent, 'Active form: Dynamaxed (5s)');
    const before = status.textContent;
    formCries.panel(st);
    assert.equal(status.textContent, before);
    assert.doesNotThrow(() => {
      formCries.panel(null);
    });
    assert.doesNotThrow(() => {
      formCries.panel({ id: 2, me: { temp: { k: 'mega', t: 9.9 } }, snap: { p: [{ id: 2, sp: 'pika', f: 0 }] } });
    });
    assert.equal(active.textContent, 'Active form: Mega Evolved (10s)');
    assert.doesNotThrow(() => fcHooks.playFormCry('mega', 'pika', '', null));
    delete globalThis.document;
    assert.doesNotThrow(() => formCries.panel(st));
  } finally {
    delete globalThis.window;
    delete globalThis.document;
  }
});

test('form-cries handles missing cry data, row tm fallback and temp kind guard', () => {
  const calls = [];
  globalThis.window = { __pokeio: { renderer: { d: { species: {}, pokemon: {} } }, audio: { cry: (id, stage) => calls.push([id, stage]) } } };
  try {
    assert.equal(fcHooks.playFormCry('mega', 'missing', '', { now: 5 }), false);
    assert.equal(calls.length, 0);
    assert.equal(fcState.readTemp({ id: 1, me: {}, snap: { p: [{ id: 1, tm: 'gmax' }] } }), 'gmax');
    assert.equal(fcState.readTemp({ id: 1, me: { temp: { k: 'other' } }, snap: { p: [{ id: 1, tm: 'gmax' }] } }), null);
    assert.equal(fcState.readTemp({ id: 1, me: null, snap: { p: [] } }), null);
    assert.equal(fcState.spName('pika', null), 'pika');
    assert.equal(fcState.spName('', null), 'Partner');
    assert.equal(fcState.kindLabel('other'), 'Form');
    assert.equal(fcState.findRow({ id: 1, snap: { p: [{ id: 2 }, { id: 1 }] } }).id, 1);
    assert.equal(fcState.findRow({ id: null, snap: { p: [] } }), null);
  } finally {
    delete globalThis.window;
  }
});

test('ko-zoom-punch pulse, dedupe, near window and camera pre-compensation', () => {
  const cam = { z: 2 };
  globalThis.window = { __pokeio: { renderer: { cam } } };
  delete globalThis.document;
  const snapOf = (t, id, fx) => ({ t, p: [{ id, x: 0, y: 0 }], fx });
  try {
    const wild = { k: 'ko', id: 'k1', by: 9, x: 620, y: 0, w: true, sp: 'rattata' };
    koPunch.onSnapshot({ id: 'a', now: 1000, snap: snapOf(10, 'a', [wild]) }, {});
    assert.ok(Math.abs(cam.z - (2 + 0.055 / 0.95)) < 1e-12);
    assert.equal(koState.S.win, 1);
    koPunch.onSnapshot({ id: 'a', now: 1080, snap: snapOf(10, 'a', [wild, wild]) }, {});
    assert.equal(koState.S.win, 1, 'duplicate KO signature ignored');
    const mid = 0.055 * 0.5 * 0.5 * (1 + 0.6 * 0.5);
    assert.ok(Math.abs(cam.z - (2 + 0.055 / 0.95 + mid / 0.95 - 0.055)) < 1e-12);
    const beforeRestore = cam.z;
    koPunch.onSnapshot({ id: 'a', now: 2000, snap: snapOf(10, 'a', [wild]) }, {});
    assert.ok(Math.abs(cam.z - (beforeRestore - mid)) < 1e-12, 'pulse contribution removed');
    assert.equal(koState.S.prev, 0);
    cam.z = 2;

    const far = { k: 'ko', id: 'k2', by: 9, x: 621, y: 0 };
    koPunch.onSnapshot({ id: 'b', now: 3000, snap: snapOf(20, 'b', [far]) }, {});
    assert.equal(cam.z, 2);
    assert.equal(koState.S.win, 0);

    const boss = { k: 'ko', id: 'k3', by: 9, x: 100, y: 0, b: true };
    koPunch.onSnapshot({ id: 'c', now: 4000, snap: snapOf(30, 'c', [boss]) }, {});
    assert.ok(Math.abs(cam.z - (2 + 0.095 / 0.95)) < 1e-12);
  } finally {
    delete globalThis.window;
  }
});

test('ko-zoom-punch caps window and seen set, tolerates missing state and reduced motion', () => {
  const cam = { z: 2 };
  globalThis.window = { __pokeio: { renderer: { cam } } };
  try {
    const fx = [];
    for (let i = 0; i < 70; i++) fx.push({ k: 'ko', id: 'e' + i, by: 1, x: 1 + i, y: 0 });
    koPunch.onSnapshot({ id: 'd', now: 1000, snap: { t: 1, p: [{ id: 'd', x: 0, y: 0 }], fx } }, {});
    assert.equal(koState.S.seen.size, 64);
    assert.equal(koState.S.win, 12);
    assert.ok(Number.isFinite(koState.S.punch) && koState.S.punch > 0);

    assert.doesNotThrow(() => koPunch.onSnapshot(null, null));
    assert.doesNotThrow(() => koPunch.onSnapshot({ id: 'd' }, null));
    assert.equal(koState.S.prev, 0);
    assert.equal(koState.S.punch, 0);

    globalThis.document = { documentElement: { dataset: { motion: 'reduce' } } };
    cam.z = 2;
    let kev = { k: 'ko', id: 'r1', by: 1, x: 1, y: 0 };
    koPunch.onSnapshot({ id: 'e', now: 5000, snap: { t: 1, p: [{ id: 'e', x: 0, y: 0 }], fx: [kev] } }, {});
    assert.equal(cam.z, 2);
    assert.equal(koState.S.punch, 0);

    delete globalThis.document;
    globalThis.matchMedia = () => ({ matches: true });
    kev = { k: 'ko', id: 'r2', by: 1, x: 1, y: 0 };
    koPunch.onSnapshot({ id: 'f', now: 6000, snap: { t: 1, p: [{ id: 'f', x: 0, y: 0 }], fx: [kev] } }, {});
    assert.equal(cam.z, 2);
    assert.equal(koState.S.punch, 0);
    delete globalThis.matchMedia;

    kev = { k: 'ko', id: 'r3', by: 1, x: 1, y: 0 };
    koPunch.onSnapshot({ id: 'g', now: 7000, snap: { t: 1, p: [{ id: 'g', x: 0, y: 0 }], fx: [kev] } }, {});
    assert.ok(cam.z > 2 && Number.isFinite(cam.z));
    delete globalThis.window;
    assert.doesNotThrow(() => koPunch.onSnapshot({ id: 'g', now: 7500, snap: { t: 1, p: [{ id: 'g', x: 0, y: 0 }], fx: [] } }, {}));
    assert.equal(koState.S.prev, 0);
  } finally {
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.matchMedia;
  }
});
