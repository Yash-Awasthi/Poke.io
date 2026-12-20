import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import terrainReact, * as parentNs from '../shared/features/terrain-react.js';
import { RES, SNAPSHOT_CAP, SNAPSHOT_KEEP, resonate } from '../shared/features/parts/terrain-react/effects.js';
import { stateFor } from '../shared/features/parts/terrain-react/pips.js';
import { ENV } from '../shared/terrainCombat.js';

const read = rel => readFileSync(new URL(rel, import.meta.url), 'utf8');
const human = (id, name = 'P' + id, x = 0, y = 0) => ({
  id,
  name,
  x,
  y,
  dead: false,
  bot: false,
  npc: false,
  wild: false,
});

function arena(list) {
  const fx = [];
  const statuses = [];
  return {
    time: 100,
    fx,
    statuses,
    players: new Map(list.map(q => [q.id, q])),
    label: a => a.name,
    duelOkay: (a, q) => q !== a,
    applyStatus: (q, st, src) => statuses.push({ id: q.id, st, src: src.id }),
  };
}

test('parent is thin with no named exports and parts partition old symbols', () => {
  const parent = read('../shared/features/terrain-react.js');
  const effects = read('../shared/features/parts/terrain-react/effects.js');
  const pips = read('../shared/features/parts/terrain-react/pips.js');
  assert.doesNotMatch(parent, /^export\s+(?!default)/m);
  assert.doesNotMatch(parent, /\bfunction\s+[A-Za-z_$]/);
  for (const sym of ['RES', 'LABEL', 'pushFx', 'applyText', 'nearestFoe', 'resonate']) {
    assert.match(effects, new RegExp('(?:const|function)\\s+' + sym + '\\b'));
  }
  assert.doesNotMatch(effects, /const\s+states\b|function\s+(?:stateFor|init|onEvent|playerTick|input|snapshot)\b/);
  for (const sym of ['states', 'stateFor', 'nowOf', 'isHuman', 'init', 'onEvent', 'playerTick', 'input', 'snapshot']) {
    assert.match(pips, new RegExp('(?:const|function)\\s+' + sym + '\\b'));
  }
  assert.doesNotMatch(pips, /function\s+(?:pushFx|applyText|nearestFoe|resonate)\b/);
});

test('default export keeps id, on, and hook key order', () => {
  assert.deepEqual(Object.keys(parentNs), ['default']);
  assert.deepEqual(Object.keys(terrainReact), ['id', 'on', 'init', 'playerTick', 'input', 'snapshot', 'onEvent']);
  assert.equal(terrainReact.id, 'terrain-react');
  assert.equal(terrainReact.on, true);
  for (const hook of ['init', 'playerTick', 'input', 'snapshot', 'onEvent']) {
    assert.equal(typeof terrainReact[hook], 'function');
  }
});

test('input keeps msg.act === info quirk and resonance text', () => {
  const p = human(1, 'A');
  const world = { time: 4, fx: [], players: new Map([[1, p]]) };
  terrainReact.input(world, p, { f: 'terrain-react', op: 'info' });
  assert.deepEqual(world.fx, []);
  terrainReact.input(world, p, { f: 'terrain-react', act: 'info' });
  assert.deepEqual(world.fx, [{ k: 'txt', id: 1, s: 'Resonance: 0/3 none' }]);
  stateFor(world).chg.set(1, { k: 'conduct', n: 2, t: 4 });
  terrainReact.input(world, p, { f: 'terrain-react', act: 'info' });
  assert.equal(world.fx.length, 2);
  assert.deepEqual(world.fx[1], { k: 'txt', id: 1, s: 'Resonance: 2/3 conduct' });
});

test('snapshot keeps { v } shape, empty branch, inclusion rules, clamp, and cap', () => {
  const world = { time: 100, players: new Map() };
  const p = human(1, 'A');
  world.players.set(1, p);
  assert.deepEqual(terrainReact.snapshot(world, p), { v: {} });
  assert.deepEqual(terrainReact.snapshot(null, p), { v: {} });
  terrainReact.init(world);
  assert.deepEqual(terrainReact.snapshot(world, p), { v: {} });
  const st = stateFor(world);
  st.chg.set(1, { k: 'icePatch', n: 0, t: 100 });
  st.seen.set(1, 100);
  world.players.set(2, human(2));
  st.chg.set(2, { k: 'conduct', n: 0, t: 100 });
  st.seen.set(2, 100 - SNAPSHOT_KEEP - 1);
  world.players.set(3, human(3));
  st.chg.set(3, { k: 'firePatch', n: 5, t: 100 });
  for (let id = 4; id <= 11; id++) {
    world.players.set(id, human(id));
    st.chg.set(id, { k: 'conduct', n: 1, t: 100 });
  }
  const snap = terrainReact.snapshot(world, p);
  assert.deepEqual(Object.keys(snap), ['v']);
  assert.equal(Object.keys(snap.v).length, SNAPSHOT_CAP);
  assert.deepEqual(Object.keys(snap.v), ['1', '3', '4', '5', '6', '7', '8', '9']);
  assert.deepEqual(snap.v[1], { n: 0, k: 'icePatch' });
  assert.deepEqual(snap.v[3], { n: RES.need - 1, k: 'firePatch' });
  assert.equal(snap.v[2], undefined);
});

test('resonate preserves fire/ice/conduct patches, target order, and text', () => {
  const a = human(1, 'A');
  const fire = arena([a, human(3, 'C', 10, 0), human(2, 'B', -10, 0), human(4, 'D', 100, 0)]);
  resonate(fire, a, 'firePatch', { x: 0, y: 0 });
  assert.deepEqual(fire.statuses, [{ id: 2, st: 'burn', src: 1 }]);
  assert.deepEqual(fire.fx, [
    { k: 'txt', id: 1, s: 'Wildfire!' },
    { k: 'feed', s: 'A — Wildfire! (firePatch resonance)' },
  ]);

  const ice = arena([a, human(2, 'B', 5, 0)]);
  resonate(ice, a, 'icePatch', { x: 5, y: 0 });
  assert.deepEqual(ice.statuses, [{ id: 2, st: 'freeze', src: 1 }]);
  assert.deepEqual(ice.fx, [
    { k: 'txt', id: 1, s: 'Deep Freeze!' },
    { k: 'feed', s: 'A — Deep Freeze! (icePatch resonance)' },
  ]);

  const r = ENV.conduct.radius;
  const qs = [
    human(5, 'E', r * 0.9, 0),
    human(2, 'B', r * 0.1, 0),
    human(4, 'D', r * 0.2, 0),
    human(3, 'C', r * 0.3, 0),
    human(6, 'F', r + 10, 0),
  ];
  const storm = arena([a, ...qs]);
  resonate(storm, a, 'conduct', { x: 0, y: 0 });
  assert.deepEqual(qs.map(q => q.wet), [
    undefined,
    ENV.conduct.wet,
    ENV.conduct.wet,
    ENV.conduct.wet,
    undefined,
  ]);
  assert.deepEqual(storm.statuses, []);
  assert.deepEqual(storm.fx, [
    { k: 'txt', id: 1, s: 'Storm Surge!' },
    { k: 'feed', s: 'A — Storm Surge! (conduct resonance)' },
  ]);
});
