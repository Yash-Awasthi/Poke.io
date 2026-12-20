// BR-CLIMATE (user_requirement.md item 9): climate layer, spawn ladder, sky pool, boosts and client wiring.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { B, BIOMES } from '../shared/biomes.js';
import {
  CLIMATES,
  CLIMATE_BOOST,
  CLIMATE_BOOST_MUL,
  CLIMATE_BY_BIOME,
  CLIMATE_BY_ID,
  CLIMATE_RULE,
  climateAt,
  climateById,
  climateFieldsAt,
  climateForBiome,
  regionClimateCounts,
  regionClimates,
  regionSkyPool,
} from '../shared/climates.js';
import { World, REGIONS, SKIES, TILE } from '../shared/sim.js';
import { regionRows } from '../public/js/worldmap.js';

const FULL = new URL('../data/game.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url)));
const root = new URL('../', import.meta.url);

function mkWorld(seed = 7) {
  return new World(data, { seed, wilds: 0, events: false, story: false });
}

function spyRand(w) {
  let n = 0;
  const orig = w.rand;
  w.rand = (...a) => {
    n++;
    return orig.apply(w, a);
  };
  return {
    get n() {
      return n;
    },
    restore() {
      w.rand = orig;
    },
  };
}

test('climates module exports ten frozen climates with valid fields and a small boost table', () => {
  assert.ok(CLIMATES.length >= 8 && CLIMATES.length <= 10, '8-10 climates');
  assert.equal(CLIMATES.length, 10);
  assert.equal(new Set(CLIMATES.map(c => c.id)).size, CLIMATES.length, 'unique climate ids');
  assert.ok(typeof CLIMATE_RULE === 'string' && CLIMATE_RULE.length > 20);
  assert.ok(Object.isFrozen(CLIMATES) && Object.isFrozen(CLIMATE_BY_ID) && Object.isFrozen(CLIMATE_BOOST) && Object.isFrozen(CLIMATE_BY_BIOME));
  for (const c of CLIMATES) {
    assert.ok(Object.isFrozen(c) && Object.isFrozen(c.types), `${c.id} frozen`);
    assert.ok(typeof c.id === 'string' && /^[a-z]+$/.test(c.id), `${c.id} id`);
    assert.ok(typeof c.n === 'string' && c.n.length > 2, `${c.id} display name`);
    assert.ok(Number.isFinite(c.temp) && c.temp > -30 && c.temp < 60, `${c.id} temp`);
    assert.ok(Number.isFinite(c.hum) && c.hum >= 0 && c.hum <= 1, `${c.id} humidity`);
    assert.ok(Number.isFinite(c.alt) && c.alt >= 0 && c.alt <= 3200, `${c.id} altitude`);
    assert.ok(c.types.length >= 2 && c.types.every(t => typeof t === 'string' && t.length >= 3), `${c.id} types`);
    assert.ok(['clear', 'rain', 'sun', 'fog', 'sand', 'snow'].includes(c.sky), `${c.id} sky`);
    assert.equal(CLIMATE_BY_ID[c.id], c);
    const boost = CLIMATE_BOOST[c.id];
    assert.ok(boost && Object.isFrozen(boost));
    assert.deepEqual(Object.keys(boost).sort(), [...c.types].sort(), `${c.id} boost only for its types`);
    for (const t of c.types) assert.equal(boost[t], CLIMATE_BOOST_MUL);
  }
  assert.ok(CLIMATE_BOOST_MUL > 1 && CLIMATE_BOOST_MUL <= 1.2, 'small boost');
});

test('climates module is pure and maps every biome to a baseline climate', () => {
  const src = fs.readFileSync(new URL('../shared/climates.js', import.meta.url), 'utf8');
  for (const banned of ['Math.random', 'Date.now', 'performance.now', 'document', 'window', 'setTimeout']) {
    assert.equal(src.includes(banned), false, `climates.js must not use ${banned}`);
  }
  assert.equal(CLIMATE_BY_BIOME.length, BIOMES.length, 'one baseline climate per biome');
  for (let b = 0; b < BIOMES.length; b++) {
    const c = climateForBiome(b);
    assert.equal(c, CLIMATE_BY_BIOME[b]);
    assert.ok(CLIMATE_BY_ID[c.id] === c);
  }
  assert.equal(climateForBiome(B.ROUTE).id, 'temperate');
  assert.equal(climateForBiome(B.SNOW).id, 'alpine');
  assert.equal(climateForBiome(B.DESERT).id, 'arid');
  assert.equal(climateForBiome(B.VOLCANO).id, 'volcanic');
  assert.equal(climateForBiome(B.SEA).id, 'tropical');
  assert.equal(climateForBiome(B.CAVE).id, 'cavern');
  assert.equal(climateForBiome(B.HAUNTED).id, 'mist');
  for (const bad of [-1, 99, 1.5, 'snow', null, undefined, NaN]) assert.equal(climateForBiome(bad).id, 'temperate');
  for (const bad of ['nope', '__proto__', 'constructor', 'toString', null, undefined, 3]) assert.equal(climateById(bad), null);
  assert.equal(CLIMATE_BY_ID.alpine, climateById('alpine'));
});

test('climateAt is a pure deterministic per-tile lookup with order-independent output', () => {
  const a = climateAt(7, 1234, 5678, B.FOREST);
  const b = climateAt(7, 1234, 5678, B.FOREST);
  assert.equal(a, b);
  assert.ok(CLIMATES.includes(a));
  assert.equal(climateAt(7, 1234, 5678, B.FOREST).id, a.id);
  // Seed and position both matter over a sample grid.
  const sig = seed => {
    let s = '';
    for (let tx = 0; tx < 6000; tx += 173) for (let ty = 0; ty < 6000; ty += 181) s += climateAt(seed, tx, ty, B.FOREST).id[0];
    return s;
  };
  assert.notEqual(sig(7), sig(8));
  // Reverse access order yields identical results.
  const pts = [];
  for (let i = 0; i < 40; i++) pts.push([i * 97, i * 53, (i * 7) % BIOMES.length]);
  const fwd = pts.map(([x, y, bi]) => climateAt(7, x, y, bi).id);
  const rev = pts
    .slice()
    .reverse()
    .map(([x, y, bi]) => climateAt(7, x, y, bi).id)
    .reverse();
  assert.deepEqual(fwd, rev);
  // Junk inputs stay total and return a climate object.
  for (const bad of [NaN, Infinity, -Infinity, undefined, 'x']) {
    const c = climateAt(bad, bad, bad, bad);
    assert.ok(CLIMATES.includes(c));
    assert.ok(Number.isFinite(climateFieldsAt(bad, bad, bad, bad).temp));
  }
});

test('climate fields are bounded and smooth; every climate is reachable while biomes keep their baseline most of the time', () => {
  const counts = Object.fromEntries(CLIMATES.map(c => [c.id, 0]));
  let total = 0;
  for (let b = 0; b < BIOMES.length; b++) {
    const base = climateForBiome(b);
    let same = 0,
      n = 0;
    for (let tx = 10; tx < 6000; tx += 113)
      for (let ty = 10; ty < 6000; ty += 127) {
        const c = climateAt(7, tx, ty, b);
        counts[c.id]++;
        total++;
        n++;
        if (c.id === base.id) same++;
        const f = climateFieldsAt(7, tx, ty, b);
        assert.ok(Number.isFinite(f.temp) && f.temp > -30 && f.temp < 60);
        assert.ok(f.hum >= 0 && f.hum <= 1);
        assert.ok(f.alt >= 0 && f.alt <= 3200);
      }
    assert.ok(same / n > 0.8, `${BIOMES[b].n} keeps its baseline climate mostly (${same}/${n})`);
  }
  for (const c of CLIMATES) assert.ok(counts[c.id] > 0, `${c.id} reachable`);
  // Smooth fields: adjacent tiles differ only slightly.
  const mid = B.ROUTE;
  const f0 = climateFieldsAt(7, 500, 500, mid),
    f1 = climateFieldsAt(7, 501, 500, mid),
    f2 = climateFieldsAt(7, 500, 501, mid);
  assert.ok(Math.abs(f1.temp - f0.temp) < 2 && Math.abs(f1.hum - f0.hum) < 0.05 && Math.abs(f1.alt - f0.alt) < 80);
  assert.ok(Math.abs(f2.temp - f0.temp) < 2 && Math.abs(f2.hum - f0.hum) < 0.05 && Math.abs(f2.alt - f0.alt) < 80);
});

test('region climate histograms, distinct climate lists and sky pools follow the region biome mix', () => {
  assert.equal(regionClimateCounts(null).size, 0);
  const mix = [B.SNOW, B.SNOW, B.DESERT, B.VOLCANO, B.SEA];
  const counts = regionClimateCounts(mix);
  assert.equal(counts.get('alpine'), 2);
  assert.equal(counts.get('arid'), 1);
  const list = regionClimates(mix);
  assert.deepEqual(
    list.map(c => c.id),
    ['alpine', 'tropical', 'arid', 'volcanic'],
    'most common first then climate declaration order',
  );
  const pool = regionSkyPool(mix, SKIES);
  assert.deepEqual(pool.slice(0, SKIES.length), SKIES);
  assert.equal(pool.length, SKIES.length + mix.length);
  assert.deepEqual(pool.slice(SKIES.length), ['snow', 'snow', 'sand', 'sun', 'rain']);
  for (const r of REGIONS) {
    const p = regionSkyPool(r.mix, SKIES);
    assert.equal(p.length, SKIES.length + r.mix.length, `${r.n} pool size`);
    assert.ok(regionClimates(r.mix).length >= 1);
  }
});

test('stepSky rolls once from the climate-weighted pool and draws twice per expired region deterministically', () => {
  const w = mkWorld(7);
  const spy = spyRand(w);
  w.fx.length = 0;
  for (const s of w.sky) s.t = 0;
  w.stepSky(1 / 60);
  spy.restore();
  assert.equal(spy.n, 2 * REGIONS.length, 'one pick + one timer draw per region, unchanged from before');
  const allowed = new Set([...SKIES, ...CLIMATES.map(c => c.sky)]);
  for (const s of w.sky) {
    assert.ok(allowed.has(s.k), `sky ${s.k} in allowed pool`);
    assert.ok(s.t > 70 && s.t <= 150, 'timer reset range');
  }
  // Same seed -> identical skies; different seed can differ.
  const w2 = mkWorld(7);
  for (const s of w2.sky) s.t = 0;
  w2.stepSky(1 / 60);
  assert.deepEqual(
    w2.sky.map(s => s.k),
    w.sky.map(s => s.k),
  );
  // Source wiring uses the climate pool.
  const core = fs.readFileSync(new URL('../shared/world/core.js', import.meta.url), 'utf8');
  assert.ok(core.includes('regionSkyPool(REGIONS[i].mix, SKIES)'));
});

test('typed() and hasRegional() account for regional form typing with region and draw no RNG', () => {
  const w = mkWorld(7);
  const alola = REGIONS.findIndex(r => (r.forms || []).includes('alola')),
    galar = REGIONS.findIndex(r => (r.forms || []).includes('galar')),
    kanto = 0;
  assert.ok(alola >= 0 && galar >= 0 && kanto !== alola);
  assert.equal(w.typed('rattata', ['dark'], kanto), false, 'base rattata is not dark in Kanto');
  assert.equal(w.typed('rattata', ['dark'], alola), true, 'Alolan Rattata is dark in Alola');
  assert.equal(w.typed('rattata', ['dark']), false, 'no region keeps the base form typing');
  assert.equal(w.typed('rattata', ['normal'], kanto), true);
  assert.equal(w.typed('rattata', ['normal'], alola), true, 'base normal typing still matches via regional-capable line');
  assert.equal(w.typed('raichu', ['psychic'], alola), true, 'Alolan Raichu is electric/psychic');
  assert.equal(w.typed('raichu', ['psychic'], kanto), false);
  assert.equal(w.typed('__missing__', ['fire'], kanto), false);
  const spy = spyRand(w);
  w.typed('rattata', ['dark'], alola);
  w.hasRegional('rattata', alola);
  w.hasRegional('rattata', kanto);
  spy.restore();
  assert.equal(spy.n, 0, 'typed/hasRegional are pure lookups');
  assert.equal(w.hasRegional('rattata', alola), true);
  assert.equal(w.hasRegional('rattata', kanto), false);
  assert.equal(w.hasRegional('__missing__', alola), false);
});

test('spawnTiered wild filters follow inGen+biome+climate -> biome -> climate -> inGen -> fallback', () => {
  const w = mkWorld(7);
  let filters = null;
  const orig = {
    tier: w.tier,
    spot: w.spotNearAnchor,
    region: w.regionOf,
    biome: w.biomeAt,
    climate: w.climateAt,
    night: w.isNight,
    inGen: w.inGen,
    typed: w.typed,
    hasRegional: w.hasRegional,
    lineAt: w.lineAt,
    place: w.place,
    regionalSuffix: w.regionalSuffix,
  };
  Object.assign(w, {
    tier: () => ({ lvl: 20, stage: 0, region: 0 }),
    spotNearAnchor: () => [3000, 3000],
    regionOf: () => 0,
    biomeAt: () => B.SNOW, // biome types: ice
    climateAt: () => 'alpine', // climate types: ice, flying, rock
    isNight: () => false,
    inGen: b => String(b).includes('native'),
    typed: (b, types) => types.some(t => String(b).includes(t)),
    hasRegional: () => false,
    lineAt: (stage, ...fs) => {
      filters = fs;
      return { base: 'pidgey', sp: 'pidgey' };
    },
    place: () => {},
    regionalSuffix: () => null,
  });
  const p = w.addPlayer('', 'pidgey', { wild: true });
  w.spawnTiered(p);
  assert.ok(filters && filters.length === 4, 'four explicit wild filters plus lineAt any fallback');
  assert.deepEqual(BIOMES[B.SNOW].types, ['ice']);
  assert.deepEqual(climateById('alpine').types, ['ice', 'flying', 'rock']);
  const first = b => filters.findIndex(f => f(b));
  assert.equal(first('native ice'), 0, 'region gen + biome + climate first');
  assert.equal(first('ice'), 1, 'biome second');
  assert.equal(first('rock'), 2, 'climate third (not biome)');
  assert.equal(first('native'), 3, 'region gen fourth');
  assert.equal(first('grass'), -1, 'fallback handled by lineAt any');
  Object.assign(w, {
    tier: orig.tier,
    spotNearAnchor: orig.spot,
    regionOf: orig.region,
    biomeAt: orig.biome,
    climateAt: orig.climate,
    isNight: orig.night,
    inGen: orig.inGen,
    typed: orig.typed,
    hasRegional: orig.hasRegional,
    lineAt: orig.lineAt,
    place: orig.place,
    regionalSuffix: orig.regionalSuffix,
  });
  // A biome with no native types (Route) skips the biome filter so climate stays the preference after gen+climate.
  Object.assign(w, {
    tier: () => ({ lvl: 20, stage: 0, region: 0 }),
    spotNearAnchor: () => [3000, 3000],
    regionOf: () => 0,
    biomeAt: () => B.ROUTE,
    climateAt: () => 'alpine',
    isNight: () => false,
    inGen: b => String(b).includes('native'),
    typed: (b, types) => types.some(t => String(b).includes(t)),
    hasRegional: () => false,
    lineAt: (stage, ...fs) => {
      filters = fs;
      return { base: 'pidgey', sp: 'pidgey' };
    },
    place: () => {},
    regionalSuffix: () => null,
  });
  w.spawnTiered(w.addPlayer('', 'pidgey', { wild: true }));
  assert.equal(filters.length, 3, 'Route biome has no biome filter: gen+climate -> climate -> gen');
  const routeFirst = b => filters.findIndex(f => f(b));
  assert.equal(routeFirst('native rock'), 0, 'native with climate type first on Route');
  assert.equal(routeFirst('flying'), 1, 'climate second on Route');
  assert.equal(routeFirst('native'), 2, 'gen third on Route');
  assert.equal(routeFirst('grass'), -1, 'fallback any on Route');
  // Night wilds keep the ghost/dark branch and pass the region into typed.
  Object.assign(w, {
    tier: () => ({ lvl: 20, stage: 0, region: 0 }),
    spotNearAnchor: () => [3000, 3000],
    regionOf: () => 0,
    biomeAt: () => B.SNOW,
    climateAt: () => 'alpine',
    isNight: () => true,
    rand: () => 0, // night roll succeeds
    roll: () => 0, // F2 night roll uses the labeled seam
    lineAt: (stage, ...fs) => {
      filters = fs;
      return { base: 'gastly', sp: 'gastly' };
    },
    place: () => {},
    regionalSuffix: () => null,
  });
  w.spawnTiered(w.addPlayer('', 'pidgey', { wild: true }));
  assert.equal(filters.length, 2, 'night branch: native ghost/dark then any ghost/dark');
});

test('real wild spawns respect the regional climate-biome pool and are deterministic', () => {
  const allowed = w => w.starters.filter(b => w.inGen(b, 0) && w.typed(b, ['ice', 'flying', 'rock'], 0));
  const sample = seed => {
    const w = mkWorld(seed);
    const ok = new Set(allowed(w));
    assert.ok(ok.size >= 1, 'fixture has a flying/rock starter in generation 1');
    w.tier = () => ({ lvl: 20, stage: 0, region: 0 });
    w.spotNearAnchor = () => [3000, 3000];
    w.regionOf = () => 0;
    w.biomeAt = () => B.SNOW;
    w.climateAt = () => 'alpine';
    w.isNight = () => false;
    const out = [];
    for (let i = 0; i < 24; i++) {
      const p = w.spawnTiered(w.addPlayer('', 'pidgey', { wild: true }));
      out.push(w.d.species[p.sp].base);
    }
    return { out, ok };
  };
  const a = sample(7),
    b = sample(7);
  for (const base of a.out) assert.ok(a.ok.has(base), `spawn ${base} is in the gen+biome+climate pool`);
  assert.equal(a.out.length, 24);
  assert.ok(a.out.every(x => typeof x === 'string' && x.length > 0));
  assert.deepEqual(b.out, a.out, 'same seed and stubs spawn the same species sequence');
});

test('CLIMATE_BOOST gives a small stacking multiplier in powMul for climate-native move types', () => {
  const w = mkWorld(7);
  const p = w.addPlayer('a', 'charmander', { bot: true });
  p.wx = null;
  const orig = { biomeAt: w.biomeAt, skyAt: w.skyAt, isNight: w.isNight, climateAt: w.climateAt, eventBoost: w.eventBoost };
  w.biomeAt = () => B.ROUTE;
  w.skyAt = () => 'clear';
  w.isNight = () => false;
  w.eventBoost = () => 1;
  const move = { p: 50, t: 'fire' };
  w.climateAt = () => 'temperate'; // not a fire climate
  const neutral = w.powMul(p, move, 'fire', {}, 1);
  w.climateAt = () => 'volcanic'; // fire/rock/dragon climate
  const boosted = w.powMul(p, move, 'fire', {}, 1);
  assert.ok(Math.abs(boosted / neutral - CLIMATE_BOOST_MUL) < 1e-12, `ratio ${boosted / neutral}`);
  const waterMove = { p: 50, t: 'water' };
  w.climateAt = () => 'volcanic';
  const n1 = w.powMul(p, waterMove, 'water', {}, 1);
  w.climateAt = () => 'temperate';
  const n2 = w.powMul(p, waterMove, 'water', {}, 1);
  assert.equal(n1, n2, 'a move type outside the climate keeps its damage');
  Object.assign(w, orig);
  const combat = fs.readFileSync(new URL('../shared/world/combat.js', import.meta.url), 'utf8');
  assert.ok(combat.includes('CLIMATE_BOOST[this.climateAt(a.x, a.y)]'));
});

test('mine exposes the current climate id and remains stable between calls', () => {
  const w = mkWorld(7);
  const p = w.addPlayer('me', 'charmander');
  const m1 = w.mine(p);
  assert.equal(m1.climate, w.climateAt(p.x, p.y));
  assert.ok(Object.hasOwn(CLIMATE_BY_ID, m1.climate), `unknown climate id ${m1.climate}`);
  assert.equal(JSON.stringify(w.mine(p)), JSON.stringify(m1));
  // Moving to a coordinate with a different climate shows up on the next snapshot.
  let found = null;
  const box = w.world.regionBox(0);
  for (let tx = box[0] + 4; tx < box[0] + 60 && !found; tx += 3) {
    for (let ty = box[1] + 4; ty < box[1] + 60 && !found; ty += 3) {
      const x = (tx + 0.5) * TILE,
        y = (ty + 0.5) * TILE;
      if (w.climateAt(x, y) !== m1.climate) found = [x, y, w.climateAt(x, y)];
    }
  }
  if (found) {
    p.x = found[0];
    p.y = found[1];
    assert.equal(w.mine(p).climate, found[2]);
  }
  const snap = fs.readFileSync(new URL('../shared/world/snapshot.js', import.meta.url), 'utf8');
  assert.ok(snap.includes('climate: this.climateAt(p.x, p.y)'));
});

test('worldmap rows and client HUD/area sign/map panel surface climate, documented in docs', () => {
  const w = mkWorld(7);
  const rows = regionRows(data, { towns: w.towns, visited: new Set(), badges: () => [], champs: () => 0, here: 0 });
  assert.equal(rows.length, REGIONS.length);
  for (const row of rows) {
    assert.ok(Array.isArray(row.climates) && row.climates.length >= 1, `${row.name} has climates`);
    assert.ok(row.climates.every(n => typeof n === 'string' && n.length > 2));
    assert.deepEqual(
      row.climates,
      regionClimates(REGIONS[row.i].mix).map(c => c.n),
    );
  }
  const main = fs.readFileSync(new URL('../public/js/main.js', import.meta.url), 'utf8');
  assert.ok(main.includes("from '/shared/climates.js'") && main.includes('climateById'), 'main imports climateById');
  assert.ok(main.includes('me.climate') && main.includes('Climate:'), 'map panel shows the current climate');
  assert.ok(main.includes('Climates:') && main.includes('r.climates'), 'map rows list region climates');
  assert.ok(main.includes('areaClim'), 'area sign/where line includes climate');
  const wm = fs.readFileSync(new URL('../public/js/worldmap.js', import.meta.url), 'utf8');
  assert.ok(wm.includes('regionClimates(r.mix)'));
  const design = fs.readFileSync(new URL('../docs/loop/designs/climates.md', import.meta.url), 'utf8');
  const doc = fs.readFileSync(new URL('../docs/CLIMATES.md', import.meta.url), 'utf8');
  assert.ok(design.includes('item 9') && design.includes('shared/climates.js'));
  assert.ok(doc.includes('shared/climates.js') && doc.includes('climateAt') && doc.includes('test/climate.test.mjs'));
  assert.ok(fs.existsSync(new URL('../shared/climates.js', import.meta.url)));
  void root;
});
