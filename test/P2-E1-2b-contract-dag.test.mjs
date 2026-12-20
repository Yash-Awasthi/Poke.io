import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTRACTS, contractFor, validateContract, topoOrder, stepDone } from '../shared/contracts.js';
import dag, { EXPIRY, STEPS_MAX, stateOf } from '../shared/features/contract-dag.js';
import client from '../public/js/features/contract-dag.js';

function mkWorld(seed = 1, time = 0) {
  const w = { seed, time, txt: [], players: [], paid: [] };
  w.gain = (p, n) => w.paid.push(['gain', p.id, n]);
  w.lvlChunk = p => (p.lvl || 1) * 10;
  w.gainBond = (p, n) => w.paid.push(['bond', p.id, n]);
  return w;
}

function idxFor(seed, region, id) {
  for (let i = 0; i < CONTRACTS.length * 2; i++) if (contractFor(seed, region, i).id === id) return i;
  throw new Error('no idx for ' + id);
}

function mkDom() {
  const mk = tag => ({
    tag,
    id: '',
    className: '',
    textContent: '',
    disabled: false,
    style: {},
    children: [],
    parentNode: null,
    listeners: {},
    appendChild(c) {
      if (c.parentNode) c.parentNode.removeChild(c);
      c.parentNode = this;
      this.children.push(c);
      return c;
    },
    removeChild(c) {
      const i = this.children.indexOf(c);
      if (i >= 0) this.children.splice(i, 1);
      c.parentNode = null;
      return c;
    },
    addEventListener(k, fn) {
      (this.listeners[k] ||= []).push(fn);
    },
    click() {
      for (const fn of this.listeners.click || []) fn();
    },
    get firstChild() {
      return this.children[0] || null;
    },
  });
  const hud = mk('div');
  hud.id = 'hud';
  const walk = (n, id) => {
    if (n.id === id) return n;
    for (const c of n.children) {
      const r = walk(c, id);
      if (r) return r;
    }
    return null;
  };
  const doc = { createElement: mk, getElementById: id => (id === 'hud' ? hud : walk(hud, id)) };
  return { doc, hud };
}

test('contracts are frozen valid DAGs; cycles rejected; stable topo tie-break', () => {
  assert.ok(CONTRACTS.length >= 6);
  const ids = new Set();
  for (const def of CONTRACTS) {
    assert.equal(validateContract(def), true, def.id);
    assert.equal(ids.has(def.id), false);
    ids.add(def.id);
    assert.equal(Object.isFrozen(def), true);
    assert.ok(def.steps.some(s => !s.optional) && def.steps.some(s => s.optional));
    const order = topoOrder(def);
    assert.equal(order.length, def.steps.length);
    for (const s of def.steps) for (const a of s.after) assert.ok(order.indexOf(a) < order.indexOf(s.id));
  }
  const cyclic = {
    id: 'cyc',
    title: 'Cyc',
    steps: [
      { id: 'a', kind: 'ko', target: 0, need: 1, after: ['b'], optional: false },
      { id: 'b', kind: 'catch', target: 0, need: 1, after: ['a'], optional: false },
    ],
  };
  assert.equal(validateContract(cyclic), false);
  assert.equal(topoOrder(cyclic), null);
  assert.equal(validateContract(null), false);
  const sib = {
    id: 'sib',
    title: 'Sib',
    steps: [
      { id: 'r', kind: 'ko', target: 0, need: 1, after: [], optional: false },
      { id: 'b', kind: 'ko', target: 0, need: 1, after: ['r'], optional: false },
      { id: 'a', kind: 'ko', target: 0, need: 1, after: ['r'], optional: false },
    ],
  };
  assert.deepEqual(topoOrder(sib), ['r', 'b', 'a']);
});

test('contractFor is deterministic across seeds/regions and spreads picks', () => {
  const seen = new Set();
  for (let s = 0; s < 40; s++) {
    const d = contractFor(s, s % 4, s % 3);
    assert.equal(contractFor(s, s % 4, s % 3), d);
    assert.equal(validateContract(d), true);
    seen.add(d.id);
  }
  assert.ok(seen.size >= 4, 'picks should spread across contracts');
});

test('stepDone compares location target ids and counter needs', () => {
  const r = CONTRACTS[0].steps[0];
  assert.equal(stepDone(CONTRACTS[0], r, { region: 0 }), true);
  assert.equal(stepDone(CONTRACTS[0], r, { region: 1 }), false);
  const k = { id: 'k', kind: 'ko', target: 0, need: 2, after: [], optional: false };
  assert.equal(stepDone(null, k, { ko: 1 }), false);
  assert.equal(stepDone(null, k, { ko: 2 }), true);
  const l = { id: 'l', kind: 'relic', target: 0, need: 2, after: [], optional: false };
  assert.equal(stepDone(null, l, { relic: 1 }), false);
  assert.equal(stepDone(null, l, { relic: 2 }), true);
});

test('accept unlocks steps from region/site/catch/town, claim pays once, abandon/expiry reset', () => {
  const w = mkWorld(3, 10);
  const p = { id: 1, region: 0, town: 0, disc: 0, sites: 0, relics: 0, relicTotal: 0, lvl: 2 };
  w.players.push(p);
  dag.init(w);
  const idx = idxFor(w.seed, p.region, 'first-steps');
  dag.input(w, p, { f: 'contract-dag', op: 'accept', idx });
  const st = stateOf(w, 1);
  assert.equal(st.status, 'active');
  assert.equal(st.cid, 'first-steps');
  assert.equal(st.expiresAt, 10 + EXPIRY);
  let snap = dag.snapshot(w, p);
  assert.equal(snap.st, 1);
  assert.deepEqual(
    snap.rows.map(r => r[0]),
    topoOrder(CONTRACTS[0]),
  );
  assert.equal(snap.rows[0][1], 0);
  dag.input(w, p, { f: 'contract-dag', op: 'claim' });
  assert.equal(w.paid.length, 0);
  dag.tick(w, 1);
  assert.equal(st.done.has('greet'), true);
  assert.equal(st.done.has('scout'), false);
  p.sites = 1;
  dag.tick(w, 1);
  assert.equal(st.done.has('scout'), true);
  dag.onEvent(w, { k: 'catch', id: 1 });
  dag.tick(w, 1);
  assert.equal(st.done.has('bonus-catch'), true);
  p.town = 1;
  dag.tick(w, 1);
  assert.equal(st.status, 'done');
  snap = dag.snapshot(w, p);
  assert.equal(snap.st, 2);
  assert.equal(snap.id, 'first-steps');
  assert.equal(snap.left, 0);
  assert.ok(snap.rows.length <= STEPS_MAX);
  for (const row of snap.rows) assert.equal(row.length, 6);
  assert.ok(JSON.stringify(snap).length < 1024);
  dag.input(w, p, { f: 'contract-dag', op: 'claim' });
  dag.input(w, p, { f: 'contract-dag', op: 'claim' });
  assert.deepEqual(w.paid, [
    ['gain', 1, 20],
    ['bond', 1, 1],
  ]);
  dag.input(w, p, { f: 'contract-dag', op: 'nope' });
  dag.input(w, p, { f: 'contract-dag', op: 'abandon' });
  assert.equal(st.status, 'idle');
  assert.equal(dag.snapshot(w, p), undefined);
  dag.input(w, p, { f: 'contract-dag', op: 'accept', idx });
  w.time = 10 + EXPIRY;
  dag.tick(w, 1);
  assert.equal(st.status, 'expired');
  assert.equal(dag.snapshot(w, p).st, 3);
  dag.input(w, p, { f: 'contract-dag', op: 'claim' });
  assert.equal(w.paid.length, 2);
});

test('ko counter advances optional step via slow dt accumulation; optional never blocks completion', () => {
  const w = mkWorld(5, 0);
  const p = { id: 2, region: 1, town: 0, sites: 0, relics: 0, relicTotal: 2 };
  w.players.push(p);
  dag.input(w, p, { f: 'contract-dag', op: 'accept', idx: idxFor(w.seed, 1, 'relic-seek') });
  const st = stateOf(w, 2);
  dag.onEvent(w, { k: 'ko', by: 2 });
  dag.tick(w, 0.1);
  assert.equal(st.done.has('side-ko'), false);
  dag.tick(w, 0.2);
  assert.equal(st.done.has('side-ko'), true);
  p.relics = new Set(['r1', 'r2']);
  p.town = 2;
  dag.tick(w, 0.25);
  assert.equal(st.done.has('collect'), true);
  assert.equal(st.done.has('report'), true);
  assert.equal(st.status, 'done');
});

test('feature path and client hooks never call Math.random or Date.now', () => {
  const rnd = Math.random;
  const now = Date.now;
  Math.random = () => {
    throw new Error('rng');
  };
  Date.now = () => {
    throw new Error('date');
  };
  const dm = mkDom();
  globalThis.document = dm.doc;
  try {
    const w = mkWorld(11, 0);
    const p = { id: 3, region: 2, town: 1, sites: 1, relics: 0 };
    w.players.push(p);
    dag.input(w, p, { op: 'accept', idx: 1 });
    dag.tick(w, 1);
    dag.onEvent(w, { k: 'catch', id: 3 });
    dag.tick(w, 1);
    dag.snapshot(w, p);
    client.panel({ now: 1, me: { id: 3 }, send() {}, f: {} });
    client.drawHud({ canvas: { width: 320 }, fillText() {} }, { me: { id: 3 }, f: {} });
  } finally {
    Math.random = rnd;
    Date.now = now;
    delete globalThis.document;
  }
});

test('client HUD and panel track progress, send accept/abandon and reuse DOM', () => {
  const { doc, hud } = mkDom();
  globalThis.document = doc;
  try {
    const sent = [];
    const state = {
      now: 5,
      me: { id: 1 },
      send: msg => sent.push(msg),
      f: {
        'contract-dag': {
          id: 'first-steps',
          st: 1,
          left: 12,
          rows: [
            ['greet', 1, 1, 0, 1, 1],
            ['scout', 0, 1, 0, 0, 1],
          ],
        },
      },
    };
    const texts = [];
    const ctx = { canvas: { width: 400 }, fillText: (t, x, y) => texts.push([t, x, y]), save() {}, restore() {} };
    client.drawHud(ctx, state);
    assert.equal(texts.length, 1);
    assert.match(texts[0][0], /First Steps/);
    assert.match(texts[0][0], /1\/2/);
    assert.match(texts[0][0], /12s left/);
    client.panel(state);
    assert.equal(hud.children.length, 1);
    const root = hud.children[0];
    assert.equal(root.id, 'feat-contract-dag');
    const [title, meta, bar, list] = root.children;
    assert.equal(title.textContent, 'First Steps');
    assert.match(meta.textContent, /12s left/);
    assert.equal(list.children.length, 2);
    assert.match(list.children[0].textContent, /greet/);
    assert.match(list.children[1].textContent, /scout/);
    const accept = bar.children[0];
    const abandon = bar.children[1];
    assert.equal(accept.disabled, false);
    assert.equal(abandon.disabled, false);
    accept.click();
    abandon.click();
    assert.deepEqual(sent, [
      { f: 'contract-dag', op: 'accept' },
      { f: 'contract-dag', op: 'abandon' },
    ]);
    const rowNode = list.children[0];
    accept.textContent = 'MUTATED';
    client.panel(state);
    assert.equal(accept.textContent, 'MUTATED');
    client.panel({ ...state, now: 6 });
    assert.equal(hud.children.length, 1);
    assert.equal(list.children.length, 2);
    assert.equal(list.children[0], rowNode);
    client.panel(null);
    client.drawHud(ctx, null);
    client.panel({ now: 7, me: null, f: {} });
    assert.equal(bar.children[0].disabled, true);
  } finally {
    delete globalThis.document;
  }
});
