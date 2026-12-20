import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import parent, { FRONT, frontsAt } from '../shared/features/weather-fronts.js';
import * as feature from '../shared/features/weather-fronts.js';
import * as hooks from '../shared/features/parts/weather-fronts/hooks.js';

const read = rel => readFileSync(new URL(rel, import.meta.url), 'utf8');
const SEED = 12345;
const TIME = 42;

function human(id, x, y) {
  return { id, name: id, hp: 10, x, y, wet: 0 };
}

function makeWorld() {
  return {
    seed: SEED,
    time: TIME,
    fx: [],
    weather: [],
    kind: null,
    fieldKind() {
      return this.kind;
    },
    setWeather(k, d, p) {
      this.weather.push([k, d, p.id]);
      this.kind = k;
    },
    label(p) {
      return p.name;
    },
  };
}

test('parts partition the original weather-fronts ranges', () => {
  const parentSrc = read('../shared/features/weather-fronts.js');
  const pathSrc = read('../shared/features/parts/weather-fronts/path.js');
  const hooksSrc = read('../shared/features/parts/weather-fronts/hooks.js');

  assert.doesNotMatch(parentSrc, /\bfunction\b|new WeakMap/);
  assert.match(parentSrc, /export\s*\{[^}]*FRONT[^}]*frontsAt[^}]*\}\s*from\s*['"]\.\/parts\/weather-fronts\/path\.js['"]/);

  const ranges = [
    ['12-55', pathSrc, [/export const FRONT/, /const KINDS/, /const EDGE/, /const SPAN/, /const COMPASS/, /MAX_SNAPSHOT_PLAYERS/, /function wrap/, /function compass/]],
    ['56-77', hooksSrc, [/function isHuman/, /function emit/]],
    ['78-101', pathSrc, [/export function frontsAt/]],
    ['127-140', pathSrc, [/function frontAt/]],
    [
      '102-256',
      hooksSrc,
      [
        /const worlds = new WeakMap/,
        /function freshState/,
        /function stateFor/,
        /function playerState/,
        /export function init/,
        /export function playerTick/,
        /export function input/,
        /export function snapshot/,
      ],
    ],
  ];
  for (const [range, src, patterns] of ranges) {
    for (const re of patterns) assert.match(src, re, `${range} missing ${re}`);
  }
  assert.match(hooksSrc, /from ['"]\.\/path\.js['"]/);
  assert.doesNotMatch(pathSrc, /new WeakMap|function (freshState|stateFor|playerState|isHuman|emit|init|playerTick|input|snapshot)\b/);
  assert.doesNotMatch(hooksSrc, /function (wrap|compass|frontsAt|frontAt)\b|export const FRONT\b/);
});

test('parent shell exports exactly FRONT/frontsAt and default hooks', () => {
  assert.deepEqual(
    Object.keys(feature)
      .filter(k => k !== 'default')
      .sort(),
    ['FRONT', 'frontsAt'],
  );
  assert.deepEqual(Object.keys(parent), ['id', 'on', 'init', 'playerTick', 'input', 'snapshot']);
  assert.equal(parent.id, 'weather-fronts');
  assert.equal(parent.on, true);
  for (const key of ['init', 'playerTick', 'input', 'snapshot']) assert.equal(parent[key], hooks[key]);
  assert.deepEqual(FRONT, { count: 3, speed: 22, radiusMin: 720, radiusMax: 1080, fieldTime: 6, cooldown: 24, forecastRange: 2600 });
  assert.ok(Object.isFrozen(FRONT));
});

test('frontsAt is deterministic and keeps frozen record shape', () => {
  const a = frontsAt(SEED, TIME);
  assert.deepEqual(a, frontsAt(SEED, TIME));
  assert.equal(a.length, FRONT.count);
  assert.ok(Object.isFrozen(a));
  a.forEach((f, i) => {
    assert.ok(Object.isFrozen(f));
    assert.deepEqual(Object.keys(f), ['i', 'k', 'x', 'y', 'r']);
    assert.equal(f.i, i);
    assert.ok(['rain', 'sun', 'sand', 'snow'].includes(f.k));
    assert.ok(Number.isInteger(f.x) && Number.isInteger(f.y) && Number.isInteger(f.r));
  });
  assert.notDeepEqual(frontsAt(SEED + 1, TIME), a);
  assert.notDeepEqual(frontsAt(SEED, TIME + 1), a);
});

test('snapshot keeps { fr, v } shape and caps per-player entries', () => {
  const fronts = frontsAt(SEED, TIME);
  const world = makeWorld();
  const st = parent.init(world);
  assert.ok(st.players instanceof Map && st.refs instanceof Map);

  const first = human('p0', fronts[0].x, fronts[0].y);
  parent.playerTick(world, first, 0.016);
  assert.ok(world.fx.some(ev => ev.k === 'txt' && ev.id === 'p0' && / front$/.test(ev.s)));
  assert.equal(world.weather.length, 1);

  const snap = parent.snapshot(world, first);
  assert.deepEqual(Object.keys(snap), ['fr', 'v']);
  assert.deepEqual(
    snap.fr,
    fronts.map(f => ({ k: f.k, x: f.x, y: f.y, r: f.r })),
  );
  assert.deepEqual(Object.keys(snap.fr[0]), ['k', 'x', 'y', 'r']);
  assert.deepEqual(snap.v.p0, { k: fronts[0].k, c: FRONT.cooldown });
  assert.deepEqual(Object.keys(snap.v.p0), ['k', 'c']);

  for (let i = 1; i <= 6; i++) parent.playerTick(world, human(`p${i}`, fronts[0].x, fronts[0].y), 0.016);
  assert.deepEqual(Object.keys(parent.snapshot(world, first).v), ['p0', 'p1', 'p2', 'p3', 'p4', 'p5']);

  const empty = parent.snapshot({ seed: SEED, time: TIME }, null);
  assert.deepEqual(Object.keys(empty), ['fr', 'v']);
  assert.deepEqual(empty.fr, snap.fr);
  assert.deepEqual(empty.v, {});
});

test('input ignores non-forecast acts and reports nearest front on forecast', () => {
  const fronts = frontsAt(SEED, TIME);
  const world = { seed: SEED, time: TIME, fx: [] };
  const p = human('p0', fronts[0].x, fronts[0].y);
  parent.input(world, p, { act: 'emote' });
  parent.input(world, p, null);
  assert.equal(world.fx.length, 0);
  parent.input(world, p, { act: 'forecast' });
  assert.equal(world.fx.length, 1);
  assert.equal(world.fx[0].k, 'txt');
  assert.equal(world.fx[0].id, 'p0');
  assert.match(world.fx[0].s, /^Nearest front: .+, \d+ tiles (E|SE|S|SW|W|NW|N|NE)$/);
});
