import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as legacyModule from '../shared/world/core.js';
import { WorldCoreWeather } from '../shared/world/core-weather.js';
import { WorldCoreSites } from '../shared/world/core-sites.js';

const read = name => readFileSync(new URL(`../shared/world/${name}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const legacySrc = read('core.js');
const weatherSrc = read('core-weather.js');
const sitesSrc = read('core-sites.js');
const legacyLines = legacySrc.split('\n');
const Legacy = (legacyModule.WorldCore ?? legacyModule.default)();
const Mixed = WorldCoreSites(WorldCoreWeather(class {}));

const methodsOf = proto => Object.getOwnPropertyNames(proto).filter(m => m !== 'constructor');
const slice = (from, to) => legacyLines.slice(from - 1, to).join('\n');

test('source partition: weather and sites own old core.js lines 373-573 with no gaps or overlaps', () => {
  const total = legacySrc.trimEnd().split('\n').length;
  assert.equal(total, 573);
  assert.equal(typeof Legacy, 'function');
  // Hidden-sites comment on line 442 travels with the sites slice ahead of stepSites on 443.
  const weatherSlice = slice(373, 441);
  const sitesSlice = slice(442, 573);
  assert.ok(weatherSrc.includes(weatherSlice), 'core-weather.js keeps old lines 373-441 verbatim');
  assert.ok(sitesSrc.includes(sitesSlice), 'core-sites.js keeps old lines 442-573 verbatim');
  assert.ok(sitesSrc.includes('// Hidden sites:'), 'hidden-sites comment preserved in core-sites.js');
  // Partition over the whole file: prior P0-w4 slices end at 372, our slices cover 373-573 exactly.
  const slices = [
    [1, 153],
    [154, 290],
    [291, 308],
    [309, 323],
    [324, 372],
    [373, 441],
    [442, 573],
  ];
  let next = 1;
  for (const [from, to] of slices) {
    assert.equal(from, next, `slice ${from}-${to} must start where the previous one ended`);
    assert.ok(to >= from);
    next = to + 1;
  }
  assert.equal(next - 1, total);
  assert.ok(!weatherSrc.includes('./core.js'));
  assert.ok(!sitesSrc.includes('./core.js'));
  for (const src of [weatherSrc, sitesSrc]) assert.ok(!/\bconstructor\s*\(/.test(src), 'outer mixins omit constructors');
});

test('prototype method sets match the original slice and order', () => {
  const weather = ['daylight', 'isNight', 'stepSky', 'skyAt', 'fieldKind', 'setWeather', 'clearWeather', 'stepField', 'weatherAt', 'weatherTypeAt', 'fieldMul', 'grounded', 'flush'];
  const sites = ['stepSites', 'siteSpot', 'siteHeld', 'siteEdge', 'siteReward', 'siteHazard'];
  const legacy = methodsOf(Legacy.prototype);
  assert.deepEqual(methodsOf(WorldCoreWeather(class {}).prototype), weather);
  assert.deepEqual(methodsOf(WorldCoreSites(class {}).prototype), sites);
  assert.deepEqual(methodsOf(Mixed.prototype), sites);
  assert.deepEqual(methodsOf(Object.getPrototypeOf(Mixed.prototype)), weather);
  for (const name of [...weather, ...sites]) {
    assert.ok(legacy.includes(name), `legacy prototype has ${name}`);
    assert.equal(typeof Mixed.prototype[name], 'function', `composed World has ${name}`);
  }
  assert.equal(weather.filter(n => sites.includes(n)).length, 0);
});

test('deterministic daylight and grounded parity with legacy WorldCore', () => {
  const mk = (Ctor, props) => Object.assign(Object.create(Ctor.prototype), props);
  for (const time of [0, 120, 300, 600, 900, 1200, 2000]) {
    const a = mk(Legacy, { time });
    const b = mk(Mixed, { time });
    assert.equal(b.daylight(), a.daylight());
    assert.equal(b.isNight(), a.isNight());
  }
  const cases = [null, { types: ['fire'] }, { types: ['flying'] }, { types: ['fire'], A: { hover: true } }, { types: ['flying'], A: { hover: true } }, {}];
  for (const p of cases) {
    const a = mk(Legacy, {});
    const b = mk(Mixed, {});
    assert.equal(b.grounded(p), a.grounded(p));
  }
});

test('site hash math, discovery guard and discovery event parity', () => {
  const mk = (Ctor, props) => Object.assign(Object.create(Ctor.prototype), props);
  const tile = () => -1;
  const sites = [
    { id: 'a1', type: 'cave', x: 400, y: 500 },
    { id: 'b2', type: 'ruin', x: 900, y: 700 },
    { id: 'c3', type: 'underwater', x: 150, y: 150 },
    { id: 'd4', type: 'island', x: 1200, y: 300 },
  ];
  const lw = mk(Legacy, { seed: 24680, tile });
  const mw = mk(Mixed, { seed: 24680, tile });
  for (const s of sites) {
    for (const k of [0, 1, 2, 3, 9]) assert.deepEqual(mw.siteSpot(s, k), lw.siteSpot(s, k));
    assert.equal(mw.siteHeld(s), lw.siteHeld(s));
  }

  const makeWorld = Ctor =>
    mk(Ctor, {
      over: false,
      mode: 'survival',
      seed: 13579,
      tile,
      sites: [{ id: 's1', type: 'cave', x: 120, y: 140, n: 'Cave', radius: 70 }],
      fx: [],
      rewarded: [],
      hazarded: [],
      siteReward(p, s) {
        this.rewarded.push([p.id, s.id]);
      },
      siteHazard(p, s) {
        this.hazarded.push([p.id, s.id]);
      },
    });
  const lGuard = makeWorld(Legacy);
  const mGuard = makeWorld(Mixed);
  const wild = { id: 'w1', wild: true, x: 120, y: 140 };
  lGuard.stepSites(wild);
  mGuard.stepSites(wild);
  assert.deepEqual(wild, { id: 'w1', wild: true, x: 120, y: 140 });
  assert.deepEqual(mGuard.fx, lGuard.fx);
  assert.deepEqual(mGuard.rewarded, lGuard.rewarded);
  assert.deepEqual(mGuard.hazarded, lGuard.hazarded);

  const lDisc = makeWorld(Legacy);
  const mDisc = makeWorld(Mixed);
  const pL = { id: 'p1', x: 120, y: 140, disc: [] };
  const pM = { id: 'p1', x: 120, y: 140, disc: [] };
  lDisc.stepSites(pL);
  mDisc.stepSites(pM);
  assert.deepEqual(pM, pL);
  assert.deepEqual(mDisc.fx, lDisc.fx);
  assert.deepEqual(mDisc.rewarded, lDisc.rewarded);
  assert.deepEqual(mDisc.hazarded, lDisc.hazarded);
  assert.deepEqual(pM.disc, ['s1']);
  lDisc.stepSites(pL);
  mDisc.stepSites(pM);
  assert.deepEqual(pM.disc, ['s1']);
});

test('site reward and cave hazard parity with legacy WorldCore', () => {
  const mk = (Ctor, props) => Object.assign(Object.create(Ctor.prototype), props);
  const tile = () => -1;
  for (const type of ['cave', 'ruin', 'underwater', 'island']) {
    const make = Ctor =>
      mk(Ctor, {
        seed: 987654,
        tile,
        spawned: [],
        gained: [],
        spawnOrb(...args) {
          this.spawned.push(args);
        },
        gain(p, amt) {
          this.gained.push(amt);
        },
        lvlChunk() {
          return 3;
        },
      });
    const lw = make(Legacy);
    const mw = make(Mixed);
    const s = { id: `site-${type}`, type, x: 500, y: 600 };
    lw.siteReward({ id: 'p1', lvl: 10 }, s);
    mw.siteReward({ id: 'p1', lvl: 10 }, s);
    assert.deepEqual(mw.spawned, lw.spawned, `${type} orbs`);
    assert.deepEqual(mw.gained, lw.gained, `${type} gain`);
  }

  const makeHaz = Ctor =>
    mk(Ctor, {
      seed: 111,
      tile,
      fx: [],
      damaged: [],
      damage(p, amt, src) {
        this.damaged.push([amt, src]);
      },
    });
  const lh = makeHaz(Legacy);
  const mh = makeHaz(Mixed);
  const hz = { id: 'hc', type: 'cave', x: 200, y: 200 };
  lh.siteHazard({ id: 'p1', mh: 100, A: {}, x: 200, y: 200 }, hz);
  mh.siteHazard({ id: 'p1', mh: 100, A: {}, x: 200, y: 200 }, hz);
  assert.deepEqual(mh.fx, lh.fx);
  assert.deepEqual(mh.damaged, lh.damaged);
});
