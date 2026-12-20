import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as feature from '../shared/features/discovery-keep.js';
import { RELIC, STORY } from '../shared/story.js';

const src = rel => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const part = name => src(`shared/features/parts/discovery-keep/${name}`);
const NAMES = ['KEEP', 'MSG', 'init', 'validSiteIds', 'validRelicIds', 'cleanIds', 'cleanMyst', 'findPlayer', 'parseLedger', 'ready', 'mergeLedger', 'input', 'snapshot'];

// Compact legacy reference copy of the restore path for output parity.
function legacyRestore(world, msg) {
  const step = v => (!Number.isInteger(v) || v <= 0 ? 0 : Math.min(STORY.steps, v));
  const clean = (list, rows, max) => {
    const valid = new Set(rows.map(r => r.id));
    const seen = new Set();
    const out = [];
    for (let i = 0; Array.isArray(list) && i < list.length && out.length < max; i++) {
      const v = list[i];
      if (!Number.isInteger(v) || seen.has(v) || !valid.has(v)) continue;
      seen.add(v);
      out.push(v);
    }
    return out.sort((a, b) => a - b);
  };
  return {
    disc: clean(msg?.disc, world.sites, feature.KEEP.maxDisc),
    relics: clean(msg?.relics, world.relics, feature.KEEP.maxRelic),
    myst: Array.from({ length: RELIC.count }, (_, i) => (Array.isArray(msg?.myst) ? step(msg.myst[i]) : 0)),
  };
}

function legacyApply(me, ledger) {
  const union = (key, incoming) => {
    const had = Array.isArray(me[key]);
    const list = had ? me[key].filter(Number.isInteger) : [];
    const have = new Set(list);
    let added = 0;
    for (const id of incoming) {
      if (have.has(id)) continue;
      have.add(id);
      list.push(id);
      added++;
    }
    if (!had || added > 0 || list.length !== me[key].length) me[key] = list;
    return added;
  };
  if (!Array.isArray(me.myst) || me.myst.length !== RELIC.count) {
    me.myst = feature.cleanMyst(me.myst);
  }
  const disc = union('disc', ledger.disc);
  const relic = union('relics', ledger.relics);
  let myst = 0;
  for (let i = 0; i < RELIC.count; i++) {
    const prev = me.myst[i];
    const old = Math.min(STORY.steps, Math.max(0, prev | 0));
    const v = Math.max(old, Math.min(STORY.steps, Math.max(0, ledger.myst[i] | 0)));
    if (v !== old) {
      me.myst[i] = v;
      myst++;
    } else if (prev !== v) me.myst[i] = v;
  }
  for (const id of Array.isArray(me.disc) ? me.disc : []) {
    const r = Number.isInteger(id) && id >= 0 ? Math.floor(id / 2) : -1;
    if (r >= 0 && r < RELIC.count && me.myst[r] === 2) me.myst[r] = STORY.steps;
  }
  return { disc, relic, myst };
}

function fixture() {
  const world = {
    seed: 12345,
    sites: Array.from({ length: RELIC.count * 2 }, (_, id) => ({ id })),
    relics: Array.from({ length: RELIC.count }, (_, id) => ({ id })),
    fx: [],
    players: new Map(),
  };
  world.players.get = Map.prototype.get.bind(world.players);
  world.players.values = Map.prototype.values.bind(world.players);
  const p = { id: 7, exp: 40, balls: 5, disc: [0], relics: [], myst: null };
  world.players.set(7, p);
  return { world, p };
}

test('parts partition old source and stay acyclic', () => {
  const store = part('store.js');
  const apply = part('apply.js');
  const hooks = part('hooks.js');
  const parent = src('shared/features/discovery-keep.js');
  const anchors = {
    store: ['export const KEEP', 'export const MSG', 'export const S = new WeakMap()', 'export function init', 'export function parseLedger'],
    apply: ['export function ready', 'export function mergeLedger', 'export function rowFor'],
    hooks: ['export function input', 'export function snapshot'],
  };
  for (const [name, text] of [
    ['store', store],
    ['apply', apply],
    ['hooks', hooks],
  ]) {
    for (const a of anchors[name]) assert.ok(text.includes(a), `${a} in ${name}.js`);
    assert.ok(!text.includes("'../discovery-keep.js'"), `${name} does not import parent`);
  }
  assert.match(store, /from '\.\.\/\.\.\/\.\.\/story\.js'/);
  assert.match(apply, /from '\.\/store\.js'/);
  assert.match(hooks, /from '\.\/store\.js'/);
  assert.match(hooks, /from '\.\/apply\.js'/);
  assert.ok(!apply.includes('new WeakMap') && !hooks.includes('new WeakMap'));
  for (const p of ['store', 'apply', 'hooks']) assert.ok(parent.includes(`'./parts/discovery-keep/${p}.js'`));
  assert.ok(!/export (const|function) (KEEP|MSG|init|validSiteIds|validRelicIds|cleanIds|cleanMyst|findPlayer|parseLedger|ready|mergeLedger|input|snapshot)/.test(parent));
});

test('parent re-exports exact surface, caps and default hooks', () => {
  assert.deepEqual(Object.keys(feature).sort(), [...NAMES, 'default'].sort());
  assert.equal(feature.default.id, 'discovery-keep');
  assert.equal(feature.default.on, true);
  for (const k of ['init', 'input', 'snapshot']) assert.equal(feature.default[k], feature[k]);
  assert.equal(typeof feature.mergeLedger({}, null), 'object');
  const ids = [...Array(60).keys()];
  assert.deepEqual(feature.cleanIds(ids, new Set(ids), feature.KEEP.maxDisc).length, feature.KEEP.maxDisc);
});

test('returning trainer restore matches legacy copy and never pays rewards again', () => {
  const { world, p } = fixture();
  const msg = { f: 'discovery-keep', op: 'restore', disc: [3, 999, 1, 'x', 0, 1, 2, 3, -1, 1.5], relics: [1, 999, 1, 0, 2], myst: [2, 3, 999, -1, 1], x: 9999, y: 9999, seed: 1 };
  const ref = fixture();
  const gain = legacyApply(ref.p, legacyRestore(ref.world, msg));

  feature.init(world);
  feature.input(world, { id: 7 }, msg);

  assert.deepEqual(p.disc, ref.p.disc);
  assert.deepEqual(p.relics, ref.p.relics);
  assert.deepEqual(p.myst, ref.p.myst);
  assert.ok(!p.disc.includes(999) && !p.relics.includes(999));
  assert.equal(p.myst[0], STORY.steps);
  assert.equal(p.exp, 40);
  assert.equal(p.balls, 5);

  const total = gain.disc + gain.relic + gain.myst;
  const text = total > 0 ? feature.MSG.restored(gain.disc, gain.relic, gain.myst) : feature.MSG.none();
  assert.deepEqual(world.fx, [{ k: 'txt', id: 7, s: text }]);
  assert.deepEqual(feature.snapshot(world), {
    sd: 12345,
    r: [[7, 1, p.disc.length, p.relics.length, p.myst.filter(v => v > 0).length]],
  });

  const before = JSON.stringify([p.disc, p.relics, p.myst, p.exp, p.balls]);
  feature.input(world, { id: 7 }, msg);
  assert.equal(JSON.stringify([p.disc, p.relics, p.myst, p.exp, p.balls]), before);
  assert.equal(world.fx.length, 2);
  assert.equal(world.fx[1].s, feature.MSG.already());
});

test('invalid and ineligible restore inputs are rejected', () => {
  const { world, p } = fixture();
  feature.init(world);
  feature.input(world, { id: 7 }, { op: 'restore', disc: [1], relics: [1], myst: [2] });
  assert.deepEqual(p.disc, [0, 1]);
  assert.deepEqual(p.relics, [1]);
  assert.equal(p.myst[0], STORY.steps);
  assert.equal(world.fx[0].s, feature.MSG.restored(1, 1, 1));
  const before = JSON.stringify([p.disc, p.relics, p.myst]);
  feature.input(world, { id: 7 }, { op: 'other', disc: [2] });
  feature.input(world, { id: 7 }, { op: 'restore', disc: [999] });
  assert.equal(JSON.stringify([p.disc, p.relics, p.myst]), before);
  const p2 = { id: 8, exp: 0, balls: 0, disc: [0], relics: [], myst: null };
  p2.dead = true;
  world.players.set(8, p2);
  feature.input(world, { id: 8 }, { op: 'restore', disc: [1] });
  assert.deepEqual(p2.disc, [0]);
  assert.equal(world.fx.at(-1).s, feature.MSG.bad());
  assert.deepEqual(feature.parseLedger(world, { disc: [1, 2, 999], relics: [0, 999], myst: ['x', 2] }).disc, [1, 2]);
  assert.deepEqual(feature.snapshot(null), { sd: 0, r: [] });
  assert.deepEqual(
    feature.cleanMyst(undefined),
    Array.from({ length: RELIC.count }, () => 0),
  );
});
