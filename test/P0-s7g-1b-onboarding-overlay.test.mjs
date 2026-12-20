import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const feats = new URL('../public/js/features/', import.meta.url);
const parentUrl = new URL('onboarding-overlay.js', feats);
const stateUrl = new URL('parts/onboarding-overlay/state.js', feats);
const overlayUrl = new URL('parts/onboarding-overlay/overlay.js', feats);
const hooksUrl = new URL('parts/onboarding-overlay/hooks.js', feats);

function makeDoc() {
  const doc = { focusLog: [], activeElement: null };
  const mk = tag => ({
    tagName: tag.toUpperCase(),
    id: '',
    className: '',
    textContent: '',
    type: '',
    hidden: false,
    disabled: false,
    style: {},
    attrs: {},
    children: [],
    listeners: {},
    parentNode: null,
    isConnected: false,
    appendChild(c) {
      c.parentNode = this;
      const mark = n => {
        n.isConnected = true;
        (n.children || []).forEach(mark);
      };
      mark(c);
      this.children.push(c);
      return c;
    },
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
    addEventListener(t, f) {
      (this.listeners[t] ||= []).push(f);
    },
    click() {
      for (const f of this.listeners.click || []) f();
    },
    focus(opts) {
      doc.activeElement = this;
      doc.focusLog.push([this, opts]);
    },
    blur() {
      if (doc.activeElement === this) doc.activeElement = doc.body;
    },
    contains(n) {
      return n === this || this.children.some(c => c.contains(n));
    },
  });
  doc.createElement = tag => mk(tag);
  doc.head = mk('head');
  doc.body = mk('body');
  doc.documentElement = mk('html');
  const find = (r, id) => {
    if (r.id === id) return r;
    for (const c of r.children) {
      const hit = find(c, id);
      if (hit) return hit;
    }
    return null;
  };
  doc.getElementById = id => find(doc.head, id) || find(doc.body, id);
  return doc;
}

const doc = makeDoc();
const store = new Map();
const writes = [];
globalThis.document = doc;
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => {
    store.set(k, String(v));
    writes.push([k, String(v)]);
  },
};

const mod = await import(parentUrl.href);
const api = mod.default;
let openerEl = null;

test('partition: old ranges land in state, overlay, hooks once; parent default-only', () => {
  const stateSrc = readFileSync(fileURLToPath(stateUrl), 'utf8');
  const overlaySrc = readFileSync(fileURLToPath(overlayUrl), 'utf8');
  const hooksSrc = readFileSync(fileURLToPath(hooksUrl), 'utf8');
  const parentSrc = readFileSync(fileURLToPath(parentUrl), 'utf8');

  for (const src of [stateSrc, overlaySrc, hooksSrc]) {
    assert.doesNotMatch(src, /onboarding-overlay\.js/);
  }
  assert.match(stateSrc, /export const LS_KEY = 'pk_onboard_v1'/);
  assert.match(stateSrc, /export const DELAY_MS = 600/);
  assert.match(stateSrc, /export const STEP_COUNT = 3/);
  assert.match(stateSrc, /export const STEPS = Object\.freeze\(\[/);
  assert.match(stateSrc, /export const UI = \{/);
  for (const fn of ['readSeen', 'markSeen', 'makeButton', 'injectStyle']) {
    assert.match(stateSrc, new RegExp(`export function ${fn}\\(`));
  }
  assert.doesNotMatch(stateSrc, /function (buildOverlay|initOnboarding|keys|panel)\(/);
  assert.doesNotMatch(overlaySrc, /const UI =/);
  for (const fn of ['buildOverlay', 'initOnboarding', 'clampStep', 'focusNext', 'showStep', 'restoreFocus', 'openOnboarding', 'closeOnboarding', 'nextStep', 'show', 'overlayOpenInDom']) {
    assert.match(overlaySrc, new RegExp(`export function ${fn}\\(`));
    assert.doesNotMatch(stateSrc + hooksSrc, new RegExp(`function ${fn}\\(`));
  }
  assert.doesNotMatch(overlaySrc, /function (keys|panel)\(/);
  assert.match(hooksSrc, /export function keys\(/);
  assert.match(hooksSrc, /export function panel\(/);
  assert.doesNotMatch(hooksSrc, /function (buildOverlay|initOnboarding|show|closeOnboarding|nextStep|showStep)\(/);

  assert.match(parentSrc, /if \(typeof document !== 'undefined'\) \{\n  initOnboarding\(\);\n\}/);
  assert.match(parentSrc, /export default \{ id: ID, on: true, keys, panel \};/);
  assert.doesNotMatch(parentSrc, /export (function|const|let|var|\{)/);
  assert.ok(parentSrc.trim().split('\n').length <= 16);
});

test('parent surface: default-only export with exact shape', async () => {
  assert.deepEqual(Object.keys(mod), ['default']);
  assert.deepEqual(Object.keys(api).sort(), ['id', 'keys', 'on', 'panel']);
  assert.equal(api.id, 'onboarding-overlay');
  assert.equal(api.on, true);
  assert.equal(typeof api.keys, 'function');
  assert.equal(typeof api.panel, 'function');
  const state = await import(stateUrl.href);
  assert.equal(state.ID, 'onboarding-overlay');
  assert.equal(Object.isFrozen(state.STEPS), true);
  assert.deepEqual(
    state.STEPS.map(s => s.key),
    ['move', 'attack', 'catch'],
  );
  state.STEPS.forEach(s => assert.equal(Object.isFrozen(s), true));
});

test('fresh profile: bootstrap builds hidden overlay and style once', () => {
  const overlay = doc.getElementById('feat-onboarding');
  assert.ok(overlay);
  assert.equal(overlay.parentNode, doc.body);
  assert.equal(overlay.hidden, true);
  assert.equal(overlay.attrs.role, 'dialog');
  assert.equal(overlay.attrs['aria-modal'], 'true');
  assert.equal(overlay.attrs['aria-labelledby'], 'feat-onboarding-title');
  const style = doc.getElementById('feat-onboarding-css');
  assert.ok(style);
  assert.match(style.textContent, /#feat-onboarding \{/);
  assert.equal(doc.head.children.filter(c => c.id === 'feat-onboarding-css').length, 1);

  const skip = doc.getElementById('feat-onboarding-skip');
  const back = doc.getElementById('feat-onboarding-back');
  const next = doc.getElementById('feat-onboarding-next');
  assert.equal(skip.textContent, 'SKIP');
  assert.equal(skip.className, 'feat-onb-btn');
  assert.equal(back.textContent, 'BACK');
  assert.equal(next.textContent, 'NEXT');
  assert.equal(next.className, 'feat-onb-btn primary');
  assert.equal(doc.getElementById('feat-onboarding-title').className, 'feat-onb-title');
  assert.equal(doc.getElementById('feat-onboarding-body').className, 'feat-onb-body');
  assert.equal(doc.getElementById('feat-onboarding-dots').attrs['aria-hidden'], 'true');
  const dots = [];
  const walk = n => {
    if (n.className && (n.className === 'feat-onb-dot' || n.className.startsWith('feat-onb-dot '))) dots.push(n);
    n.children.forEach(walk);
  };
  walk(overlay);
  assert.equal(dots.length, 3);
});

test('panel tolerates null/empty state and waits DELAY_MS via state.now', () => {
  assert.doesNotThrow(() => api.panel(null));
  assert.doesNotThrow(() => api.panel({ id: 7, snap: { p: [] }, now: 0 }));
  assert.doesNotThrow(() => api.panel({ id: 7, now: 0 }));

  const opener = doc.createElement('button');
  doc.body.appendChild(opener);
  doc.activeElement = opener;
  openerEl = opener;

  const overlay = doc.getElementById('feat-onboarding');
  const st = { id: 7, snap: { p: [{ id: 7 }] }, now: 1000 };
  api.panel(st);
  assert.equal(overlay.hidden, true);
  st.now = 1599;
  api.panel(st);
  assert.equal(overlay.hidden, true);
  st.now = 1600;
  api.panel(st);
  assert.equal(overlay.hidden, false);
  assert.equal(store.get('pk_onboard_v1'), '1');
  assert.equal(doc.getElementById('feat-onboarding-title').textContent, '1. Move');
  assert.match(doc.getElementById('feat-onboarding-text').textContent, /^Move with WASD/);
  assert.equal(doc.getElementById('feat-onboarding-step').textContent, 'Step 1 of 3');
  const dotEls = [];
  const collect = n => {
    if (n.className && (n.className === 'feat-onb-dot' || n.className.startsWith('feat-onb-dot '))) dotEls.push(n);
    n.children.forEach(collect);
  };
  collect(overlay);
  assert.equal(dotEls.length, 3);
  assert.equal(dotEls[0].className, 'feat-onb-dot on');
  assert.equal(dotEls[1].className, 'feat-onb-dot');
  assert.equal(doc.getElementById('feat-onboarding-back').disabled, true);
  assert.equal(doc.getElementById('feat-onboarding-next').textContent, 'NEXT');
  assert.equal(doc.activeElement, doc.getElementById('feat-onboarding-next'));
  assert.deepEqual(doc.focusLog.at(-1), [doc.getElementById('feat-onboarding-next'), { preventScroll: true }]);
});

test('keys: Enter/ArrowLeft/Space/Backspace/Escape consume and advance; dismiss restores focus', () => {
  const overlay = doc.getElementById('feat-onboarding');
  const title = doc.getElementById('feat-onboarding-title');
  const next = doc.getElementById('feat-onboarding-next');
  const back = doc.getElementById('feat-onboarding-back');
  const stepLine = doc.getElementById('feat-onboarding-step');
  const st = { id: 7, snap: { p: [{ id: 7 }] }, now: 2000 };
  const opener = openerEl;

  assert.equal(api.keys(st, { key: 'Enter', ctrlKey: true }), false);
  assert.equal(api.keys(st, { key: 'Tab' }), false);
  assert.equal(api.keys(st, { key: 'x' }), false);
  assert.equal(overlay.hidden, false);

  assert.equal(api.keys(st, { key: 'Enter' }), true);
  assert.equal(title.textContent, '2. Attack');
  assert.equal(stepLine.textContent, 'Step 2 of 3');
  assert.equal(back.disabled, false);
  assert.equal(next.textContent, 'NEXT');

  assert.equal(api.keys(st, { key: 'ArrowLeft' }), true);
  assert.equal(title.textContent, '1. Move');
  assert.equal(stepLine.textContent, 'Step 1 of 3');

  assert.equal(api.keys(st, { key: ' ', code: 'Space' }), true);
  assert.equal(title.textContent, '2. Attack');

  next.click();
  assert.equal(title.textContent, '3. Catch');
  assert.match(doc.getElementById('feat-onboarding-text').textContent, /^Hold C/);
  assert.equal(stepLine.textContent, 'Step 3 of 3');
  assert.equal(next.textContent, 'DONE');

  assert.equal(api.keys(st, { key: 'Backspace' }), true);
  assert.equal(title.textContent, '2. Attack');
  assert.equal(api.keys(st, { code: 'ArrowRight' }), true);
  assert.equal(title.textContent, '3. Catch');

  assert.equal(api.keys(st, { key: 'Escape' }), true);
  assert.equal(overlay.hidden, true);
  assert.equal(doc.activeElement, opener);
  assert.deepEqual(doc.focusLog.at(-1), [opener, { preventScroll: true }]);
  assert.equal(store.get('pk_onboard_v1'), '1');
  assert.equal(api.keys(st, { key: 'Enter' }), false);

  const before = writes.length;
  st.now = 9000;
  api.panel(st);
  api.panel(st);
  assert.equal(overlay.hidden, true);
  assert.equal(writes.length, before);
});

const STUB = `
const makeDoc = () => {
  const doc = { focusLog: [], activeElement: null };
  const mk = tag => ({
    tagName: tag.toUpperCase(), id: '', className: '', textContent: '', type: '', hidden: false, disabled: false,
    style: {}, attrs: {}, children: [], listeners: {}, parentNode: null, isConnected: false,
    appendChild(c) { c.parentNode = this; const mark = n => { n.isConnected = true; (n.children || []).forEach(mark); }; mark(c); this.children.push(c); return c; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    addEventListener(t, f) { (this.listeners[t] ||= []).push(f); },
    click() { for (const f of this.listeners.click || []) f(); },
    focus(opts) { doc.activeElement = this; doc.focusLog.push([this, opts]); },
    blur() { if (doc.activeElement === this) doc.activeElement = doc.body; },
    contains(n) { return n === this || this.children.some(c => c.contains(n)); },
  });
  doc.createElement = tag => mk(tag);
  doc.head = mk('head'); doc.body = mk('body'); doc.documentElement = mk('html');
  const find = (r, id) => { if (r.id === id) return r; for (const c of r.children) { const h = find(c, id); if (h) return h; } return null; };
  doc.getElementById = id => find(doc.head, id) || find(doc.body, id);
  return doc;
};
const seenStore = (initial) => {
  const m = new Map(initial ? [['pk_onboard_v1', '1']] : []);
  const writes = [];
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); writes.push([k, String(v)]); }, writes };
};
`;

function runChild(body) {
  const code = `${STUB}\nconst url = ${JSON.stringify(parentUrl.href)};\n${body}`;
  return execFileSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' }).trim();
}

test('second profile: Next/Back/SKIP controls close and persist pk_onboard_v1', () => {
  const out = runChild(`
const doc = makeDoc(); globalThis.document = doc; const ls = seenStore(false); globalThis.localStorage = ls;
const api = (await import(url)).default;
const opener = doc.createElement('button'); doc.body.appendChild(opener); doc.activeElement = opener;
const st = { id: 2, snap: { p: [{ id: 2 }] }, now: 100 };
api.panel(st); api.panel({ ...st, now: 700 });
const ov = doc.getElementById('feat-onboarding'); const title = doc.getElementById('feat-onboarding-title');
const next = doc.getElementById('feat-onboarding-next'); const back = doc.getElementById('feat-onboarding-back');
const skip = doc.getElementById('feat-onboarding-skip');
if (ov.hidden) throw new Error('fresh profile did not open after DELAY_MS');
next.click(); if (title.textContent !== '2. Attack') throw new Error('next did not advance');
back.click(); if (title.textContent !== '1. Move') throw new Error('back did not return');
next.click(); next.click(); if (title.textContent !== '3. Catch' || next.textContent !== 'DONE') throw new Error('did not reach DONE');
next.click(); if (!ov.hidden) throw new Error('DONE did not close');
if (ls.getItem('pk_onboard_v1') !== '1') throw new Error('pk_onboard_v1 missing');
if (doc.activeElement !== opener) throw new Error('focus not restored');
if (!skip.listeners.click || !skip.listeners.click.length) throw new Error('skip handler missing');
if (doc.head.children.filter(c => c.id === 'feat-onboarding-css').length !== 1) throw new Error('style duplicated');
console.log('fresh-ok');
`);
  assert.equal(out, 'fresh-ok');
});

test('existing profile: pk_onboard_v1 means overlay never opens and storage is untouched', () => {
  const out = runChild(`
const doc = makeDoc(); globalThis.document = doc; const ls = seenStore(true); globalThis.localStorage = ls;
const api = (await import(url)).default;
const ov = doc.getElementById('feat-onboarding');
if (!ov || !ov.hidden) throw new Error('bootstrap should mount hidden overlay');
const st = { id: 3, snap: { p: [{ id: 3 }] }, now: 0 };
api.panel(st); api.panel({ ...st, now: 5000 }); api.panel({ ...st, now: 20000 });
if (!ov.hidden) throw new Error('seen profile opened overlay');
if (ls.writes.length !== 0) throw new Error('seen profile rewrote storage');
if (!doc.getElementById('feat-onboarding-css')) throw new Error('style missing');
console.log('seen-ok');
`);
  assert.equal(out, 'seen-ok');
});
