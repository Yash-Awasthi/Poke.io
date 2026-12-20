import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as parent from '../shared/features/type-font.js';
import * as geom from '../shared/features/parts/type-font/geom.js';
import * as hooks from '../shared/features/parts/type-font/hooks.js';
import { REGIONS } from '../shared/regions.js';

const NAMES = [
  'TYPE_KEYS',
  'FONT_R',
  'SHOW_R',
  'SHOW_CAP',
  'ATTUNE_CD',
  'OFFSET',
  'ORB_DX',
  'HUMANS_MAX',
  'FONT_DONE',
  'TXT',
  'hash32',
  'finite',
  'human',
  'trainerName',
  'maskOf',
  'attunedCount',
  'hasFontBit',
  'withFontBit',
  'squaredDistance',
  'withinRadius',
  'validFont',
  'playerCoords',
  'compareFontRegion',
  'compareIds',
  'pushFx',
  'pushTxt',
  'pushFeed',
  'townsForRegion',
  'buildFonts',
  'stateOf',
  'init',
  'rowOf',
  'nearestFont',
  'input',
  'snapshot',
];
const CUTS = {
  geom: [
    [1, 23],
    [27, 176],
    [210, 233],
  ],
  hooks: [
    [25, 25],
    [177, 209],
    [235, 373],
  ],
};

function cutSet(ranges) {
  const out = new Set();
  for (const [a, b] of ranges)
    for (let i = a; i <= b; i++) {
      assert.ok(!out.has(i), `overlap at ${i}`);
      out.add(i);
    }
  return out;
}

function makeWorld(seed = 12345) {
  const towns = [];
  for (let r = 0; r < REGIONS.length; r++) towns.push({ region: r, x: 400, y: 400 });
  return { seed, time: 0, towns, players: new Map() };
}

test('parts partition old lines and own STATE / build+nearest', () => {
  const g = cutSet(CUTS.geom);
  const h = cutSet(CUTS.hooks);
  for (const i of g) assert.ok(!h.has(i), `overlap at ${i}`);
  const covered = [...new Set([...g, ...h])].sort((a, b) => a - b);
  const expected = [];
  for (let i = 1; i <= 373; i++) if (![24, 26, 234].includes(i)) expected.push(i);
  assert.deepEqual(covered, expected);
  assert.equal(g.has(25), false);
  assert.equal(h.has(25), true);
  const gSrc = readFileSync(new URL('../shared/features/parts/type-font/geom.js', import.meta.url), 'utf8');
  const hSrc = readFileSync(new URL('../shared/features/parts/type-font/hooks.js', import.meta.url), 'utf8');
  assert.match(hSrc, /const STATE = new WeakMap\(\);/);
  assert.doesNotMatch(gSrc, /\bSTATE\b/);
  assert.match(gSrc, /export function buildFonts\(/);
  assert.match(gSrc, /export function nearestFont\(/);
  assert.match(hSrc, /from '\.\/geom\.js'/);
});

test('parent re-exports all 35 names once and keeps default hooks', () => {
  assert.equal(NAMES.length, 35);
  const pNames = Object.keys(parent)
    .filter(k => k !== 'default')
    .sort();
  assert.deepEqual(pNames, [...NAMES].sort());
  const g = Object.keys(geom)
    .filter(k => k !== 'default')
    .sort();
  const h = Object.keys(hooks)
    .filter(k => k !== 'default')
    .sort();
  for (const n of g) assert.ok(!h.includes(n), `duplicate ${n}`);
  assert.deepEqual([...g, ...h].sort(), [...NAMES].sort());
  const d = parent.default;
  assert.equal(d.id, 'type-font');
  assert.equal(d.on, true);
  assert.equal(d.init, hooks.init);
  assert.equal(d.input, hooks.input);
  assert.equal(d.snapshot, hooks.snapshot);
  assert.equal(d.init, parent.init);
  assert.equal(d.input, parent.input);
  assert.equal(d.snapshot, parent.snapshot);
});

test('snapshot {f,r} order, SHOW_CAP sort/truncation and undefined branches', () => {
  assert.equal(parent.snapshot(undefined), undefined);
  assert.equal(parent.snapshot({}), undefined);
  const world = makeWorld();
  const fonts = geom.buildFonts(world);
  const first = fonts[0];
  const p = { id: 'p1', name: 'Ash', x: first.x, y: first.y, types: [first.type], fonts: 0 };
  world.players.set(p.id, p);
  assert.equal(parent.snapshot(world), undefined);
  hooks.init(world);
  const snap = parent.snapshot(world);
  assert.deepEqual(Object.keys(snap), ['f', 'r']);
  assert.equal(geom.SHOW_CAP, 6);
  assert.equal(snap.f.length, Math.min(6, fonts.length));
  assert.deepEqual(
    snap.f.map(row => row[0]),
    fonts
      .map(f => f.r)
      .sort((a, b) => a - b)
      .slice(0, 6),
  );
  assert.deepEqual(snap.r, [['p1', 0, first.r, 0, 0]]);
  const empty = makeWorld(7);
  hooks.init(empty);
  assert.equal(parent.snapshot(empty), undefined);
  const noPlayers = { seed: 7, towns: [] };
  hooks.init(noPlayers);
  assert.equal(parent.snapshot(noPlayers), undefined);
});

test('offer attunes nearest font and pushes text then feed', () => {
  const world = makeWorld(99);
  const first = geom.buildFonts(world)[0];
  const p = { id: 'p2', name: 'Misty', x: first.x, y: first.y, types: [first.type], fonts: 0 };
  world.players.set(p.id, p);
  const state = hooks.init(world);
  assert.deepEqual(parent.snapshot(world).r[0], ['p2', 0, 0, 0, 0]);
  parent.input(world, p, { f: 'type-font', op: 'use' });
  assert.equal(p.fonts, 0);
  parent.input(world, p, { f: 'type-font', op: 'offer' });
  assert.equal(p.fonts, geom.withFontBit(0, 0));
  assert.equal(state.rows.get('p2').attuned, 1);
  assert.equal(state.rows.get('p2').cdUntil, geom.ATTUNE_CD);
  assert.deepEqual(
    world.fx.map(e => e.k),
    ['txt', 'feed'],
  );
  assert.equal(world.fx[0].s, geom.TXT.attuned(first.type, 1));
  assert.equal(world.fx[1].s, geom.TXT.worldFirst('Misty', first.type));
  assert.deepEqual(Object.keys(parent.snapshot(world)), ['f', 'r']);
  assert.deepEqual(parent.snapshot(world).r[0], ['p2', 1, 0, 0, 1]);
});
