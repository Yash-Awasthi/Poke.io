import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Shim the shared feature's three read-only deps so pantry rows and delegation are observable.
const shim = `
export const inCamp = (w, p) => globalThis.__trailTest.inCamp(w, p);
export const snapshot = (w) => globalThis.__trailTest.campSnapshot(w);
export const baseCraft = (id) => globalThis.__trailTest.baseCraft(id);
export const campHasCraft = (c, id) => globalThis.__trailTest.campHasCraft(c, id);
export const input = (w, p, m) => {
  globalThis.__trailTest.calls.push([w, p, m]);
  return globalThis.__trailTest.featureInput(w, p, m);
};
`;
const shimUrl = `data:text/javascript,${encodeURIComponent(shim)}`;
let src = readFileSync(new URL('../shared/features/trail-recipes.js', import.meta.url), 'utf8');
src = src
  .replace("import { inCamp, input as campCook, snapshot as campSnapshot } from './camp-stew.js';", `import { inCamp, input as campCook, snapshot as campSnapshot } from '${shimUrl}';`)
  .replace("import { baseCraft, campHasCraft } from '../bases.js';", `import { baseCraft, campHasCraft } from '${shimUrl}';`);
const mod = await import(`data:text/javascript,${encodeURIComponent(src)}`);
const client = (await import('../public/js/features/trail-recipes.js')).default;
const { RECIPES, TOOLS, OUTCOMES, PERIOD_SPAN, hash32, weightedOutcome } = mod;

function setup(opt = {}) {
  let draws = 0;
  const gains = { bond: 0, exp: 0 };
  const me = { id: 2, camp: {}, campStore: [], campCraft: [], dead: false, bot: false };
  const world = {
    players: new Map([[me.id, me]]),
    day: opt.day ?? 10,
    time: 0,
    seed: opt.seed ?? 7,
    fx: [],
    d: { items: {} },
    gainBond(p, n) {
      gains.bond += n;
    },
    gain(p, e) {
      gains.exp += e;
    },
    lvlChunk() {
      return 10;
    },
    rand() {
      draws++;
      return 0;
    },
  };
  const row = opt.row === null ? null : { oran: 3, sitrus: 3, lum: 3, left: 0, ...opt.row };
  const t = {
    inCamp: () => true,
    campSnapshot: () => (row ? [[2, row.oran, row.sitrus, row.lum, 0, row.left]] : undefined),
    baseCraft: () => true,
    campHasCraft: (c, id) => Array.isArray(c) && c.includes(id),
    calls: [],
    featureInput: () => true,
  };
  for (const k of Object.keys(opt)) if (k in t) t[k] = opt[k];
  globalThis.__trailTest = t;
  mod.init(world);
  return { world, me, gains, t, draws: () => draws };
}

function seedFor(rid, kind) {
  for (let s = 1; s < 10000; s++) if (weightedOutcome(s, 2, rid, 10)?.k === kind) return s;
  throw new Error(`no ${kind} seed for ${rid}`);
}

test('recipes, tools and weighted outcome are frozen, bounded and deterministic', () => {
  assert.ok(RECIPES.length > 0 && RECIPES.length <= 5);
  assert.deepEqual([...TOOLS], ['herb-garden', 'training-post', 'hearth-stone', 'watch-bell']);
  assert.equal(PERIOD_SPAN, 600);
  assert.ok(Object.isFrozen(RECIPES) && Object.isFrozen(TOOLS) && Object.isFrozen(OUTCOMES));
  for (const r of RECIPES) {
    const total = r.need.oran + r.need.sitrus + r.need.lum;
    assert.ok(total >= 3);
    for (const k of ['oran', 'sitrus', 'lum']) assert.ok(r.need[k] >= 0 && r.need[k] <= 3);
    assert.ok(r.tool === null || TOOLS.includes(r.tool));
    assert.ok(r.out.length >= 1 && r.out.length <= 4);
    for (const o of r.out) {
      assert.ok(Number.isInteger(o.w) && o.w >= 1 && o.w <= 20);
      assert.ok(OUTCOMES.includes(o.k));
      assert.ok(o.n >= 1 && o.n <= 3);
      if (o.k === 'store') assert.equal(typeof o.item, 'string');
    }
  }
  const a = weightedOutcome(42, 2, 'berry-mash', 10);
  assert.deepEqual(a, weightedOutcome(42, 2, 'berry-mash', 10));
  assert.equal(weightedOutcome(42, 2, 'nope', 10), null);
  assert.equal(hash32(1, 'a', 2), hash32(1, 'a', 2));
  const counts = {};
  for (let s = 1; s <= 600; s++) {
    const out = weightedOutcome(s, 2, 'hearth-tea', 3);
    counts[out.k] = (counts[out.k] || 0) + 1;
  }
  assert.ok(counts.bond > 0 && counts.exp > 0 && counts.store > 0);
});

test('gates reject outside camp, low pantry, simmering pot, missing tool and non-owners', () => {
  for (const opt of [{ inCamp: () => false }, { row: { oran: 1, sitrus: 0, lum: 0 } }, { row: { oran: 3, sitrus: 3, lum: 3, left: 4 } }]) {
    const { world, me, gains, t } = setup(opt);
    mod.input(world, me, { op: 'cook', id: 'berry-mash' });
    assert.equal(t.calls.length, 0);
    assert.equal(world.fx.length, 1);
    assert.equal(world.fx[0].k, 'txt');
    assert.equal(world.fx[0].id, me.id);
    assert.equal(gains.bond + gains.exp, 0);
    assert.equal(mod.snapshot(world)?.['2']?.l, undefined);
  }
  const { world, me, t } = setup();
  mod.input(world, me, { op: 'cook', id: 'herb-skillet' });
  assert.equal(t.calls.length, 0);
  assert.match(world.fx.at(-1).s, /herb-garden/);
  mod.input(world, me, { op: 'cook', id: 'missing' });
  assert.equal(t.calls.length, 0);
  mod.input(world, { id: 99 }, { op: 'cook', id: 'berry-mash' });
  me.dead = true;
  mod.input(world, me, { op: 'cook', id: 'berry-mash' });
  me.dead = false;
  mod.input(world, me, { op: 'nope', id: 'berry-mash' });
  mod.input(world, me, { op: 'cook', id: 4 });
  mod.input(world, me, null);
  assert.equal(t.calls.length, 0);
  assert.equal(mod.snapshot(world)?.['2']?.l, undefined);
});

test('pass delegates camp-stew once, grants each outcome, stores byproduct and keeps tools', () => {
  for (const [kind, rid] of [
    ['bond', 'berry-mash'],
    ['exp', 'berry-mash'],
    ['store', 'berry-mash'],
  ]) {
    const day = 10;
    const seed = seedFor(rid, kind);
    const { world, me, gains, t, draws } = setup({ day, seed });
    me.campStore = Array(11).fill('x');
    mod.input(world, me, { op: 'cook', id: rid });
    const expect = weightedOutcome(seed, 2, rid, day);
    assert.equal(t.calls.length, 1);
    assert.deepEqual(t.calls[0][2], { f: 'camp-stew', op: 'cook' });
    assert.equal(world.fx.length, 1);
    assert.match(world.fx[0].s, /^Trail recipe: /);
    assert.deepEqual(mod.snapshot(world)['2'].l, [rid, kind, expect.n, day]);
    if (kind === 'bond') assert.equal(gains.bond, expect.n);
    if (kind === 'exp') assert.equal(gains.exp, 10 * expect.n * 0.5);
    if (kind === 'store') {
      assert.equal(me.campStore.length, 12);
      assert.equal(me.campStore.at(-1), expect.item);
    }
    assert.equal(draws(), 0);
    const keys = Object.keys(world).sort();
    assert.ok(!keys.includes('trailRecipes'));
  }
  const capped = setup({ seed: seedFor('berry-mash', 'store') });
  capped.me.campStore = Array(12).fill('x');
  mod.input(capped.world, capped.me, { op: 'cook', id: 'berry-mash' });
  assert.equal(capped.me.campStore.length, 12);
  const tool = setup();
  tool.me.campStore = ['herb-garden'];
  const s = seedFor('herb-skillet', 'bond');
  tool.world.seed = s;
  mod.input(tool.world, tool.me, { op: 'cook', id: 'herb-skillet' });
  assert.ok(tool.me.campStore.includes('herb-garden'));
  assert.equal(tool.t.calls.length, 1);
});

test('delegation failure grants no outcome and playerTick prunes stale last rows', () => {
  const { world, me, gains, t } = setup({ featureInput: () => false });
  mod.input(world, me, { op: 'cook', id: 'berry-mash' });
  assert.equal(t.calls.length, 1);
  assert.equal(gains.bond + gains.exp, 0);
  assert.equal(mod.snapshot(world)?.['2']?.l, undefined);
  const ok = setup({ seed: seedFor('berry-mash', 'bond') });
  mod.input(ok.world, ok.me, { op: 'cook', id: 'berry-mash' });
  assert.ok(ok.world.players.delete(ok.me.id));
  mod.playerTick(ok.world, null, 1);
  assert.equal(mod.snapshot(ok.world), undefined);
});

test('snapshot is sorted, capped at 4, shape-stable and undefined when empty', () => {
  const players = new Map();
  const rows = [];
  for (const id of [5, 4, 3, 2, 1]) {
    players.set(id, { id, camp: {}, campStore: [], campCraft: [], dead: false });
    rows.push([id, 3, 3, 0, 0, 0]);
  }
  const world = { players, day: 2, time: 0, seed: 1, fx: [], d: { items: {} } };
  globalThis.__trailTest = {
    inCamp: () => true,
    campSnapshot: () => rows,
    baseCraft: () => true,
    campHasCraft: () => false,
    calls: [],
    featureInput: () => true,
  };
  mod.init(world);
  const snap = mod.snapshot(world);
  assert.deepEqual(Object.keys(snap), ['1', '2', '3', '4']);
  assert.equal(snap['1'].length, RECIPES.length);
  assert.deepEqual(
    snap['1'].map(r => r[0]),
    RECIPES.map(r => r.id),
  );
  assert.equal(snap['1'].find(r => r[0] === 'berry-mash')[1], 1);
  assert.equal(snap['1'].find(r => r[0] === 'herb-skillet')[1], 0);
  assert.ok(JSON.stringify(snap).length <= 1500);
  assert.equal(mod.snapshot({ players: new Map(), fx: [] }), undefined);
  assert.equal(mod.snapshot(null), undefined);
});

test('client panel lists recipes, disables by can flag and sends the cook payload', () => {
  const makeEl = tag => ({
    tag,
    id: '',
    className: '',
    textContent: '',
    disabled: false,
    hidden: false,
    attrs: {},
    children: [],
    parentNode: null,
    onclick: null,
    appendChild(c) {
      c.parentNode = this;
      this.children.push(c);
      return c;
    },
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
  });
  const hud = makeEl('div');
  hud.id = 'hud';
  globalThis.document = { createElement: makeEl, getElementById: id => (id === 'hud' ? hud : null) };
  const sent = [];
  const state = {
    id: 2,
    menu: false,
    replay: false,
    me: { dead: false },
    f: {
      'trail-recipes': {
        2: [
          ['berry-mash', 1],
          ['herb-skillet', 0],
          ['training-broth', 0],
          ['hearth-tea', 0],
        ],
      },
      'camp-stew': [[2, 3, 2, 1, 0, 0]],
    },
    send(msg) {
      sent.push(msg);
    },
  };
  const root = client.panel(state);
  assert.equal(root.id, 'feat-trail-recipes');
  assert.equal(hud.children.at(-1), root);
  const list = root.children.find(c => c.className === 'trail-list');
  const rows = list.children;
  assert.equal(rows.length, 4);
  assert.equal(rows[0].children[0].textContent, 'Berry Mash');
  assert.match(rows[0].children[1].textContent, /3\/2\/1/);
  const first = rows[0].children[3];
  const second = rows[1].children[3];
  assert.equal(first.disabled, false);
  assert.equal(second.disabled, true);
  first.onclick();
  second.onclick();
  assert.deepEqual(sent, [{ f: 'trail-recipes', op: 'cook', id: 'berry-mash' }]);
  const again = client.panel({ ...state, menu: true });
  assert.equal(again, root);
  assert.equal(again.hidden, true);
  assert.equal(client.panel(null), null);
  delete globalThis.document;
  delete globalThis.__trailTest;
});
