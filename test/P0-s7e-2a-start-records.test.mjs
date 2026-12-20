import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import parent from '../public/js/features/start-records.js';
import * as parentNs from '../public/js/features/start-records.js';
import * as dom from '../public/js/features/parts/start-records/dom.js';
import * as records from '../public/js/features/parts/start-records/records.js';

const read = rel => readFileSync(new URL(rel, import.meta.url), 'utf8');
const restoreGlobal = (name, prev) => {
  if (prev === undefined) delete globalThis[name];
  else globalThis[name] = prev;
};
const count = (src, needle) => src.split(needle).length - 1;

const RUNS = [
  { peak: 3, kos: 1, cats: 2, dist: 100, mode: 'br', secs: 61 },
  { peak: 7, kos: 4, cats: 3, dist: 250, mode: 'ffa', secs: 125 },
  { peak: 5, kos: 0, cats: 1, dist: 50, mode: 'daily', secs: 30 },
  { peak: 9, kos: 2, cats: 0, dist: 400, mode: 'mystery', secs: 200 },
  { peak: 1, kos: 0, cats: 0, dist: 10, secs: 5 },
  { peak: 8, kos: 9, cats: 9, dist: 900, mode: 'team', secs: 300 },
  { peak: 6, kos: 1, cats: 1, dist: 60, mode: 'br', secs: 70 },
];

function hasClass(el, name) {
  return String(el.className || '')
    .split(/\s+/)
    .includes(name);
}

function query(root, selector) {
  const parts = String(selector).trim().split(/\s+/).filter(Boolean);
  let nodes = [root];
  for (const part of parts) {
    const found = [];
    const match = el => {
      if (part.startsWith('#')) return el.id === part.slice(1);
      if (part.startsWith('.'))
        return part
          .slice(1)
          .split('.')
          .every(c => hasClass(el, c));
      return String(el.tagName).toLowerCase() === part.toLowerCase();
    };
    for (const n of nodes) {
      const walk = [...n.children];
      while (walk.length) {
        const cur = walk.shift();
        if (match(cur)) found.push(cur);
        walk.push(...cur.children);
      }
    }
    nodes = found;
  }
  return nodes[0] || null;
}

function makeElement(tag) {
  const el = {
    tagName: String(tag).toUpperCase(),
    id: '',
    className: '',
    textContent: '',
    hidden: false,
    attrs: Object.create(null),
    children: [],
    parentNode: null,
    listeners: Object.create(null),
  };
  el.classList = {
    add(name) {
      const cur = String(el.className || '')
        .split(/\s+/)
        .filter(Boolean);
      if (!cur.includes(name)) cur.push(name);
      el.className = cur.join(' ');
    },
    contains(name) {
      return hasClass(el, name);
    },
  };
  el.setAttribute = (k, v) => {
    el.attrs[k] = String(v);
    if (k === 'id') el.id = String(v);
  };
  el.getAttribute = k => (Object.prototype.hasOwnProperty.call(el.attrs, k) ? el.attrs[k] : null);
  el.hasAttribute = k => Object.prototype.hasOwnProperty.call(el.attrs, k);
  el.removeAttribute = k => {
    delete el.attrs[k];
  };
  el.appendChild = child => {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = el;
    el.children.push(child);
    return child;
  };
  el.insertBefore = (child, ref) => {
    if (ref == null) return el.appendChild(child);
    if (child.parentNode) child.parentNode.removeChild(child);
    const i = el.children.indexOf(ref);
    child.parentNode = el;
    if (i === -1) el.children.push(child);
    else el.children.splice(i, 0, child);
    return child;
  };
  el.removeChild = child => {
    const i = el.children.indexOf(child);
    if (i !== -1) el.children.splice(i, 1);
    child.parentNode = null;
    return child;
  };
  el.addEventListener = (type, fn) => {
    (el.listeners[type] ||= []).push(fn);
  };
  el.querySelector = sel => query(el, sel);
  Object.defineProperty(el, 'firstChild', { get: () => el.children[0] || null });
  Object.defineProperty(el, 'lastChild', { get: () => el.children[el.children.length - 1] || null });
  Object.defineProperty(el, 'lastElementChild', { get: () => el.children[el.children.length - 1] || null });
  return el;
}

function makeDoc() {
  const doc = {};
  doc.documentElement = makeElement('html');
  doc.head = makeElement('head');
  doc.body = makeElement('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.createElement = tag => makeElement(tag);
  doc.getElementById = id => query(doc.documentElement, `#${id}`);
  doc.querySelector = sel => query(doc.documentElement, sel);
  return doc;
}

function makeMenuDoc() {
  const doc = makeDoc();
  const menu = makeElement('div');
  menu.id = 'menu';
  const stack = makeElement('div');
  stack.className = 'box stack';
  menu.appendChild(stack);
  doc.body.appendChild(menu);
  return { doc, menu, stack };
}

test('split ranges land once in dom/records and imports follow the seam', () => {
  const parentSrc = read('../public/js/features/start-records.js');
  const domSrc = read('../public/js/features/parts/start-records/dom.js');
  const recordsSrc = read('../public/js/features/parts/start-records/records.js');
  const domMarkers = [
    "const SECTION_ID = 'feat-best-runs';",
    'function queryOne(root, selector) {',
    'function addClass(el, name) {',
    'function setHidden(el, hidden) {',
    'function closestRow(node, stop) {',
    'function injectCss(doc) {',
    'function findAnchor(doc, stack) {',
    'function buildSection(doc, stack) {',
    'function stopCopyPoll() {',
    'function setJoinStatus(status, message) {',
    'function readCopyState(btn) {',
    'function bindCopyFeedback(btn, status) {',
    'function enhanceJoin(doc) {',
  ];
  const recordsMarkers = [
    'export function bindObservers(doc) {',
    'function initRecords() {',
    'export function readRuns() {',
    'export function modeName(mode) {',
    'export function rowSlot(doc, index) {',
    'export function fillRow(slot, run, index) {',
    'export function refreshRecords() {',
    'export function panel(state) {',
    "if (typeof document !== 'undefined') initRecords();",
  ];
  for (const m of domMarkers) {
    assert.equal(count(domSrc, m), 1, `dom has once: ${m}`);
    assert.equal(count(recordsSrc, m), 0, `records lacks: ${m}`);
  }
  for (const m of recordsMarkers) {
    assert.equal(count(recordsSrc, m), 1, `records has once: ${m}`);
    assert.equal(count(domSrc, m), 0, `dom lacks: ${m}`);
  }
  assert.match(recordsSrc, /from '\.\.\/\.\.\/\.\.\/runs\.js';/);
  assert.doesNotMatch(recordsSrc, /from '\.\.\/runs\.js'/);
  assert.match(recordsSrc, /from '\.\/dom\.js';/);
  assert.doesNotMatch(domSrc, /^\s*import\s/m);
  assert.doesNotMatch(domSrc, /start-records\.js/);
  assert.doesNotMatch(recordsSrc, /start-records\.js/);
  assert.doesNotMatch(domSrc + recordsSrc, /from '[^']*\/shared\//);
  assert.match(domSrc, /const STATUS_MS = 1600;/);
  assert.match(domSrc, /const POLL_MS = 50;/);
  assert.match(domSrc, /const POLL_MAX = 80;/);
  assert.equal(count(parentSrc, 'export '), 2);
  assert.ok(parentSrc.trim().split('\n').length <= 8);
});

test('parent exports only panel plus default id/on/hooks', () => {
  const named = Object.keys(parentNs)
    .filter(k => k !== 'default')
    .sort();
  assert.deepEqual(named, ['panel']);
  assert.equal(typeof parentNs.panel, 'function');
  assert.equal(parentNs.panel, records.panel);
  assert.equal(parent.id, 'start-records');
  assert.equal(parent.on, true);
  assert.equal(parent.panel, parentNs.panel);
  assert.deepEqual(Object.keys(parent).sort(), ['id', 'on', 'panel']);
});

test('dom constants, ids and copy strings are preserved', () => {
  assert.equal(dom.SECTION_ID, 'feat-best-runs');
  assert.equal(dom.LIST_ID, 'feat-best-runs-list');
  assert.equal(dom.EMPTY_ID, 'feat-best-runs-empty');
  assert.equal(dom.EMPTY_TEXT, 'No finished runs yet - survive, catch and score to set one.');
  assert.deepEqual({ ...dom.MODE_NAMES }, { ffa: 'Free-for-all', br: 'Battle Royale', daily: 'Daily', team: 'Team' });
  assert.equal(Object.isFrozen(dom.MODE_NAMES), true);
  assert.equal(dom.PANEL_MS, 1000);
  const domSrc = read('../public/js/features/parts/start-records/dom.js');
  assert.match(domSrc, /const HEADING_ID = 'feat-best-runs-h';/);
  assert.match(domSrc, /const CSS_ID = 'feat-start-records-css';/);
  assert.match(domSrc, /const TITLE = 'Best runs';/);
  assert.match(domSrc, /const JOIN_ARIA = 'Join link for friends on your Wi-Fi';/);
  assert.match(domSrc, /const COPY_ARIA = 'Copy join link';/);
  assert.match(domSrc, /const JOIN_HELP = 'Open this link on another device on the same Wi-Fi to join your game\.';/);
  assert.match(domSrc, /const COPY_COPIED = 'Copied';/);
  assert.match(domSrc, /const COPY_FAILED = 'Copy failed - select the link and copy it';/);
});

test('buildSection creates feat-best-runs with heading, list, empty and injects CSS once', () => {
  const { doc, stack } = makeMenuDoc();
  dom.injectCss(doc);
  dom.injectCss(doc);
  const styles = doc.head.children.filter(c => c.tagName === 'STYLE');
  assert.equal(styles.length, 1);
  assert.equal(styles[0].id, 'feat-start-records-css');
  assert.match(styles[0].textContent, /#feat-best-runs \{ display: grid;/);
  assert.match(styles[0].textContent, /\.feat-best-row \{ display: grid;/);

  dom.buildSection(doc, stack);
  const section = stack.children[0];
  assert.equal(section.id, 'feat-best-runs');
  assert.equal(section.getAttribute('aria-labelledby'), 'feat-best-runs-h');
  assert.deepEqual(
    section.children.map(c => c.id),
    ['feat-best-runs-h', 'feat-best-runs-list', 'feat-best-runs-empty'],
  );
  const [heading, list, empty] = section.children;
  assert.equal(heading.textContent, 'Best runs');
  assert.equal(list.tagName, 'OL');
  assert.equal(empty.textContent, 'No finished runs yet - survive, catch and score to set one.');
  assert.equal(empty.getAttribute('aria-live'), 'polite');

  const { doc: doc2, stack: stack2 } = makeMenuDoc();
  const err = makeElement('div');
  err.id = 'menuErr';
  stack2.appendChild(err);
  dom.buildSection(doc2, stack2);
  assert.equal(stack2.children.length, 2);
  assert.equal(stack2.children[0].id, 'feat-best-runs');
  assert.equal(stack2.children[1], err);
});

test('refreshRecords fills rows from parseRuns, caps at RUN_LIMIT, reuses slots, handles empty/errors', () => {
  const { doc, stack } = makeMenuDoc();
  dom.injectCss(doc);
  dom.buildSection(doc, stack);
  const prevDoc = globalThis.document;
  const prevStorage = globalThis.localStorage;
  try {
    globalThis.document = doc;
    const raw = JSON.stringify(RUNS);
    globalThis.localStorage = { getItem: key => (key === 'runs' ? raw : null) };
    records.refreshRecords();
    const list = doc.getElementById('feat-best-runs-list');
    const empty = doc.getElementById('feat-best-runs-empty');
    assert.equal(list.children.length, 5);
    assert.equal(empty.hidden, true);
    assert.equal(empty.textContent, '');
    const rows = [...list.children];
    assert.equal(rows[0].className, 'feat-best-row feat-best-top');
    assert.equal(rows[1].className, 'feat-best-row');
    const cells = rows.map(li => li.children.map(c => c.textContent));
    assert.equal(cells[0][0], '#1 BEST');
    assert.equal(cells[0][1], 'Lv9 · 2 KO · 0 caught · 40 m · 3m 20s');
    assert.equal(cells[0][2], 'MYSTERY');
    assert.equal(cells[1][0], '#2');
    assert.equal(cells[1][2], 'Free-for-all');
    assert.equal(cells[2][2], 'Daily');
    assert.equal(cells[4][2], 'Free-for-all');
    assert.deepEqual(
      rows.map(li => li.children[0].textContent),
      ['#1 BEST', '#2', '#3', '#4', '#5'],
    );

    const firstLi = rows[0];
    const raw2 = JSON.stringify([
      { peak: 2, kos: 0, cats: 0, dist: 20, mode: 'team', secs: 10 },
      { peak: 4, kos: 1, cats: 1, dist: 80, mode: 'br', secs: 70 },
    ]);
    globalThis.localStorage = { getItem: key => (key === 'runs' ? raw2 : null) };
    records.refreshRecords();
    assert.equal(list.children.length, 2);
    assert.equal(list.children[0], firstLi);
    assert.equal(list.children[0].children[1].textContent, 'Lv4 · 1 KO · 1 caught · 8 m · 1m 10s');
    assert.equal(list.children[0].children[2].textContent, 'Battle Royale');
    assert.equal(list.children[1].children[2].textContent, 'Team');

    globalThis.localStorage = { getItem: () => '[]' };
    records.refreshRecords();
    assert.equal(list.children.length, 0);
    assert.equal(empty.hidden, false);
    assert.equal(empty.textContent, 'No finished runs yet - survive, catch and score to set one.');

    globalThis.localStorage = {
      getItem: () => {
        throw new Error('denied');
      },
    };
    assert.doesNotThrow(() => records.refreshRecords());
    assert.equal(list.children.length, 0);
    assert.equal(empty.hidden, false);
    assert.equal(empty.textContent, 'No finished runs yet - survive, catch and score to set one.');
  } finally {
    restoreGlobal('document', prevDoc);
    restoreGlobal('localStorage', prevStorage);
  }
});

test('enhanceJoin adds copy feedback; stopCopyPoll and status timers behave as before', () => {
  const doc = makeDoc();
  const row = makeElement('div');
  row.className = 'joinRow';
  const link = makeElement('input');
  link.id = 'joinLink';
  const btn = makeElement('button');
  btn.id = 'joinCopyBtn';
  btn.textContent = 'Copy';
  row.appendChild(link);
  row.appendChild(btn);
  doc.body.appendChild(row);

  const prev = {
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
  };
  const intervals = new Map();
  const clearedIntervals = [];
  const timeouts = new Map();
  let nextId = 1;
  globalThis.setInterval = (fn, ms) => {
    const id = nextId++;
    intervals.set(id, { fn, ms });
    return id;
  };
  globalThis.clearInterval = id => {
    clearedIntervals.push(id);
    intervals.delete(id);
  };
  globalThis.setTimeout = (fn, ms) => {
    const id = nextId++;
    timeouts.set(id, { fn, ms });
    return id;
  };
  globalThis.clearTimeout = id => {
    timeouts.delete(id);
  };
  try {
    dom.enhanceJoin(doc);
    assert.equal(link.getAttribute('aria-label'), 'Join link for friends on your Wi-Fi');
    assert.equal(btn.getAttribute('aria-label'), 'Copy join link');
    assert.equal(row.className, 'joinRow feat-join-card');
    const help = doc.getElementById('feat-join-help');
    const status = doc.getElementById('feat-join-status');
    assert.equal(help.textContent, 'Open this link on another device on the same Wi-Fi to join your game.');
    assert.equal(help.className, 'feat-join-help');
    assert.equal(status.className, 'feat-join-status');
    assert.equal(status.getAttribute('aria-live'), 'polite');
    assert.equal(typeof btn.listeners.click?.[0], 'function');

    const click = () => btn.listeners.click[0]();
    const runTimeout = () => {
      const [id, timer] = [...timeouts.entries()][0];
      timeouts.delete(id);
      assert.equal(timer.ms, 1600);
      timer.fn();
    };

    click();
    assert.equal(intervals.size, 1);
    const [pollId, poll] = [...intervals.entries()][0];
    assert.equal(poll.ms, 50);
    dom.stopCopyPoll();
    assert.deepEqual(clearedIntervals, [pollId]);
    assert.equal(intervals.size, 0);

    click();
    const [pollId2, poll2] = [...intervals.entries()][0];
    btn.textContent = 'Copied';
    poll2.fn();
    assert.deepEqual(clearedIntervals, [pollId, pollId2]);
    assert.equal(status.textContent, 'Copied');
    assert.equal(timeouts.size, 1);
    runTimeout();
    assert.equal(status.textContent, '');
    assert.equal(timeouts.size, 0);

    btn.textContent = 'Copy failed';
    click();
    assert.equal(status.textContent, 'Copy failed - select the link and copy it');
    assert.equal(timeouts.size, 1);
    runTimeout();
    assert.equal(status.textContent, '');

    btn.textContent = 'Copy';
    click();
    const [pollId3, poll3] = [...intervals.entries()][0];
    for (let i = 0; i < 80; i++) poll3.fn();
    assert.equal(clearedIntervals.includes(pollId3), true);
    assert.equal(status.textContent, '');
    assert.equal(intervals.size, 0);
  } finally {
    globalThis.setInterval = prev.setInterval;
    globalThis.clearInterval = prev.clearInterval;
    globalThis.setTimeout = prev.setTimeout;
    globalThis.clearTimeout = prev.clearTimeout;
  }
});

test('bindObservers binds menu observer and storage listener once and refreshes on storage', () => {
  const { doc, menu, stack } = makeMenuDoc();
  dom.buildSection(doc, stack);
  const prev = {
    document: globalThis.document,
    window: globalThis.window,
    MutationObserver: globalThis.MutationObserver,
    localStorage: globalThis.localStorage,
  };
  const observed = [];
  const listeners = [];
  try {
    globalThis.MutationObserver = class {
      constructor(cb) {
        this.cb = cb;
      }
      observe(target, opts) {
        observed.push({ target, opts });
      }
    };
    globalThis.window = {
      addEventListener(type, fn) {
        listeners.push({ type, fn });
      },
    };
    globalThis.document = doc;
    records.bindObservers(doc);
    records.bindObservers(doc);
    records.bindObservers(makeMenuDoc().doc);
    assert.equal(observed.length, 1);
    assert.equal(observed[0].target, menu);
    assert.deepEqual(observed[0].opts, { attributes: true, attributeFilter: ['hidden'] });
    assert.equal(listeners.length, 1);
    assert.equal(listeners[0].type, 'storage');
    const raw = JSON.stringify([{ peak: 6, kos: 1, cats: 0, dist: 30, mode: 'br', secs: 40 }]);
    globalThis.localStorage = { getItem: key => (key === 'runs' ? raw : null) };
    listeners[0].fn({ key: 'runs' });
    const list = doc.getElementById('feat-best-runs-list');
    assert.equal(list.children.length, 1);
    assert.equal(list.children[0].children[1].textContent, 'Lv6 · 1 KO · 0 caught · 3 m · 0m 40s');
  } finally {
    restoreGlobal('document', prev.document);
    restoreGlobal('window', prev.window);
    restoreGlobal('MutationObserver', prev.MutationObserver);
    restoreGlobal('localStorage', prev.localStorage);
  }
});

test('panel throttles with PANEL_MS, boots once, tolerates null state and missing document', () => {
  const prevDoc = globalThis.document;
  const prevStorage = globalThis.localStorage;
  const realNow = Date.now;
  try {
    delete globalThis.document;
    assert.doesNotThrow(() => records.panel(null));
    assert.doesNotThrow(() => parent.panel(undefined));

    const { doc, stack } = makeMenuDoc();
    globalThis.document = doc;
    const raw = JSON.stringify([
      { peak: 3, kos: 1, cats: 2, dist: 100, mode: 'br', secs: 61 },
      { peak: 7, kos: 4, cats: 3, dist: 250, mode: 'ffa', secs: 125 },
      { peak: 5, kos: 0, cats: 1, dist: 50, mode: 'daily', secs: 30 },
    ]);
    globalThis.localStorage = { getItem: key => (key === 'runs' ? raw : null) };
    const base = realNow();
    Date.now = () => base;
    const state = Object.freeze({});
    parent.panel(state);
    assert.equal(stack.children.filter(c => c.id === 'feat-best-runs').length, 1);
    assert.equal(doc.head.children.filter(c => c.id === 'feat-start-records-css').length, 1);
    const list = doc.getElementById('feat-best-runs-list');
    assert.equal(list.children.length, 3);
    assert.equal(list.children[0].children[1].textContent.startsWith('Lv7'), true);

    const raw2 = JSON.stringify([{ peak: 10, kos: 0, cats: 0, dist: 10, mode: 'br', secs: 5 }]);
    globalThis.localStorage = { getItem: key => (key === 'runs' ? raw2 : null) };
    parent.panel(state);
    assert.equal(list.children.length, 3);
    assert.equal(list.children[0].children[1].textContent.startsWith('Lv7'), true);

    Date.now = () => base + 1000;
    parent.panel(state);
    assert.equal(list.children.length, 1);
    assert.equal(list.children[0].children[1].textContent.startsWith('Lv10'), true);
    assert.equal(stack.children.filter(c => c.id === 'feat-best-runs').length, 1);
    assert.equal(doc.head.children.filter(c => c.id === 'feat-start-records-css').length, 1);

    delete globalThis.document;
    assert.doesNotThrow(() => parent.panel(state));
  } finally {
    Date.now = realNow;
    restoreGlobal('document', prevDoc);
    restoreGlobal('localStorage', prevStorage);
  }
});
