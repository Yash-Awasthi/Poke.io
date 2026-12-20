// BR-CLIMATE-S2 (user_requirement.md item 9 depth): seasons, climate codex, treats, wild level/aggro tweaks.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  CLIMATES,
  CLIMATE_AMBIENT,
  CLIMATE_CODEX,
  CLIMATE_LEVEL,
  CLIMATE_AGGRO,
  CLIMATE_TREATS,
  CLIMATE_BOOST,
  SEASON,
  seasonPhase,
  seasonName,
  seasonOffsets,
  climateFieldsAt,
  climateAt,
  climateTreat,
  climateLevelShift,
  climateAggroBonus,
} from '../shared/climates.js';
import { B, BIOMES } from '../shared/biomes.js';
import { World } from '../shared/sim.js';

const FULL = new URL('../data/game.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url)));
const src = rel => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

function mkWorld(seed = 7) {
  return new World(data, { seed, wilds: 0, events: false, story: false });
}

test('season constants and pure phase/name/offset helpers wrap safely', () => {
  assert.equal(SEASON.period, 360);
  assert.deepEqual([...SEASON.names], ['Winter', 'Spring', 'Summer', 'Autumn']);
  assert.ok(Object.isFrozen(SEASON) && Object.isFrozen(SEASON.names));
  assert.equal(seasonPhase(0), 0);
  assert.ok(Math.abs(seasonPhase(90) - 0.25) < 1e-12);
  assert.ok(Math.abs(seasonPhase(-90) - 0.75) < 1e-12, 'negative time wraps');
  assert.equal(seasonPhase(NaN), 0);
  assert.equal(seasonPhase(10, 0), 0);
  assert.equal(seasonName(0), 'Winter');
  assert.equal(seasonName(90), 'Spring');
  assert.equal(seasonName(180), 'Summer');
  assert.equal(seasonName(270), 'Autumn');
  assert.equal(seasonName(359.9), 'Autumn');
  assert.equal(seasonName(0.6, 0, true), 'Summer', 'phase input mode');
  const winter = seasonOffsets(0),
    summer = seasonOffsets(0.5),
    spring = seasonOffsets(0.25);
  assert.ok(Math.abs(winter.temp + SEASON.tempShift) < 1e-12 && Math.abs(winter.hum - SEASON.humShift) < 1e-12);
  assert.ok(Math.abs(summer.temp - SEASON.tempShift) < 1e-12 && Math.abs(summer.hum + SEASON.humShift) < 1e-12);
  assert.ok(Math.abs(spring.temp) < 1e-12 && Math.abs(spring.hum) < 1e-12);
  assert.deepEqual(seasonOffsets(NaN), { season: 0, temp: -SEASON.tempShift, hum: SEASON.humShift });
});

test('seasonal drift shifts climate fields and classification while default calls stay unseasonal', () => {
  const seed = 7;
  let shifted = 0,
    total = 0;
  for (let b = 0; b < BIOMES.length; b++) {
    for (let tx = 10; tx < 6000; tx += 401) {
      for (let ty = 10; ty < 6000; ty += 409) {
        const base = climateFieldsAt(seed, tx, ty, b);
        const win = climateFieldsAt(seed, tx, ty, b, 0);
        const sum = climateFieldsAt(seed, tx, ty, b, 0.5);
        assert.equal(climateFieldsAt(seed, tx, ty, b, null).temp, base.temp, 'null season matches default');
        assert.ok(Math.abs(win.temp - (base.temp - 4)) < 1e-9, 'winter is 4 C colder');
        assert.ok(Math.abs(sum.temp - (base.temp + 4)) < 1e-9, 'summer is 4 C warmer');
        assert.ok(Math.abs(win.alt - base.alt) < 1e-12, 'altitude unaffected by season');
        assert.ok(win.hum >= 0 && win.hum <= 1 && sum.hum >= 0 && sum.hum <= 1);
        // Default climateAt with no season equals null-season fields/classification.
        const plain = climateAt(seed, tx, ty, b);
        assert.ok(CLIMATES.includes(plain));
        assert.equal(climateAt(seed, tx, ty, b, undefined).id, plain.id);
        const cw = climateAt(seed, tx, ty, b, 0).id,
          cs = climateAt(seed, tx, ty, b, 0.5).id;
        total++;
        if (cw !== cs) shifted++;
        assert.ok(CLIMATES.some(c => c.id === cw) && CLIMATES.some(c => c.id === cs));
      }
    }
  }
  assert.ok(total > 100 && shifted > 0, `season changes classification for some tiles (${shifted}/${total})`);
});

test('World.climateAt advances seasonally with deterministic world time and zero RNG', () => {
  const w = mkWorld(7);
  const x = 50 * 32 + 16,
    y = 50 * 32 + 16;
  w.time = 0;
  const winter = w.climateAt(x, y);
  w.time = 180;
  const summer = w.climateAt(x, y);
  assert.notEqual(winter, summer, 'fixture tile shifts from winter to summer climate');
  assert.equal(w.climateAt(x, y), summer);
  w.time = 0;
  assert.equal(w.climateAt(x, y), winter, 'time is the only seasonal input');
  let draws = 0;
  const orig = w.rand;
  w.rand = (...a) => {
    draws++;
    return orig.apply(w, a);
  };
  w.climateAt(x, y);
  w.rand = orig;
  assert.equal(draws, 0, 'climateAt draws no RNG');
});

test('climate-level and aggro tables: harsh climates raise wild level/ambush aggro, mild ones do not', () => {
  for (const c of CLIMATES) {
    assert.equal(typeof climateLevelShift(c.id), 'number');
    assert.equal(typeof climateAggroBonus(c.id), 'number');
    assert.equal(CLIMATE_LEVEL[c.id] ?? 0, climateLevelShift(c.id));
    assert.equal(CLIMATE_AGGRO[c.id] ?? 0, climateAggroBonus(c.id));
  }
  assert.equal(climateLevelShift('volcanic'), 1);
  assert.equal(climateLevelShift('arid'), 1);
  assert.equal(climateLevelShift('temperate'), 0);
  assert.equal(climateLevelShift('__proto__'), 0);
  assert.equal(climateAggroBonus('volcanic'), 2);
  assert.equal(climateAggroBonus('temperate'), 0);
  assert.equal(climateAggroBonus(null), 0);
  // spawnTiered: wilds shift +1 in volcanic, bots/players do not.
  const w = mkWorld(7);
  w.tier = () => ({ lvl: 20, stage: 0, region: 0 });
  w.spotNearAnchor = () => [3000, 3000];
  w.regionOf = () => 0;
  w.biomeAt = () => B.ROUTE;
  w.isNight = () => false;
  w.lineAt = () => ({ base: 'pidgey', sp: 'pidgey' });
  w.place = (p, base, sp, L, x, y) => {
    p.sp = sp;
    p.lvl = L;
    p.x = x;
    p.y = y;
    return p;
  };
  w.climateAt = () => 'volcanic';
  const wildHot = w.spawnTiered(w.addPlayer('', 'pidgey', { wild: true }));
  assert.equal(wildHot.lvl, 21, 'volcanic wild gains +1 level');
  const botHot = w.spawnTiered(w.addPlayer('bot', 'pidgey', { bot: true }));
  assert.equal(botHot.lvl, 20, 'bots are not shifted');
  w.climateAt = () => 'temperate';
  const wildMild = w.spawnTiered(w.addPlayer('', 'pidgey', { wild: true }));
  assert.equal(wildMild.lvl, 20, 'temperate wilds keep the base level');
  // Ambush aggroT gets the climate bonus: +2 volcanic, +0 temperate.
  const a = w.addPlayer('A', 'charmander');
  a.x = 3000;
  a.y = 3000;
  w.place = (p, base, sp, L, x, y) => {
    p.sp = sp;
    p.lvl = L;
    p.x = x;
    p.y = y;
    return p;
  };
  w.climateAt = () => 'volcanic';
  const hot = w.ambush(a, ['normal'], 'test', 3010, 3000);
  assert.equal(hot.aggroT, 8, 'volcanic ambush aggroT 6 + 2');
  w.climateAt = () => 'temperate';
  const mild = w.ambush(a, ['normal'], 'test', 3010, 3000);
  assert.equal(mild.aggroT, 6, 'temperate ambush aggroT 6');
});

test('climate treat table: every climate has monotonic cutoffs and dropTreat uses one roll from the climate table', () => {
  for (const c of CLIMATES) {
    const t = CLIMATE_TREATS[c.id];
    assert.ok(t && Object.isFrozen(t), `${c.id} treat row`);
    assert.ok(t.oran > 0 && t.oran < t.sitrus && t.sitrus < t.lum && t.lum < 1, `${c.id} monotonic cutoffs`);
  }
  assert.equal(Object.keys(CLIMATE_TREATS).length, CLIMATES.length);
  assert.equal(climateTreat('temperate', 0.1), 'oran-berry');
  assert.equal(climateTreat('temperate', 0.6), 'sitrus-berry');
  assert.equal(climateTreat('temperate', 0.8), 'lum-berry');
  assert.equal(climateTreat('temperate', 0.9), 'rare-candy');
  assert.equal(climateTreat('volcanic', 0.4), 'sitrus-berry');
  assert.equal(climateTreat('volcanic', 0.8), 'rare-candy');
  assert.equal(climateTreat('unknown', 0.9), 'rare-candy', 'unknown falls back to temperate');
  assert.equal(climateTreat('__proto__', 0.1), 'oran-berry');
  assert.equal(climateTreat('temperate', NaN), 'sitrus-berry', 'non-finite roll defaults to 0.5');
  // dropTreat: one labeled roll draw, climate-selected orb kind.
  const w = mkWorld(7);
  let draws = 0,
    orb = null;
  const orig = w.roll;
  w.roll = () => {
    draws++;
    return 0.4;
  };
  w.spawnOrb = (k, x, y) => {
    orb = k;
  };
  w.climateAt = () => 'volcanic';
  w.dropTreat({ id: 1, x: 1000, y: 1000 }, 1010, 1000);
  w.roll = orig;
  assert.equal(draws, 1, 'dropTreat draws exactly one labeled RNG value');
  assert.equal(orb, 'sitrus-berry', 'volcanic 0.4 rolls sitrus, not temperate oran');
  w.climateAt = () => 'temperate';
  w.roll = () => 0.4;
  w.dropTreat({ id: 1, x: 1000, y: 1000 }, 1010, 1000);
  w.roll = orig;
  assert.equal(orb, 'oran-berry', 'temperate 0.4 rolls oran');
});

test('climate codex rows and client codex/season UI wiring', () => {
  assert.equal(CLIMATE_CODEX.length, CLIMATES.length);
  for (const row of CLIMATE_CODEX) {
    assert.ok(CLIMATES.some(c => c.id === row.id && c.n === row.n));
    assert.ok(row.ambient.length > 5 && row.boost === CLIMATE_BOOST[row.id]);
    assert.equal(row.levelShift, climateLevelShift(row.id));
    assert.equal(row.aggro, climateAggroBonus(row.id));
    assert.ok(row.treat && row.treat.rare === undefined && row.treat.lum > row.treat.oran);
    assert.ok(Object.isFrozen(row));
  }
  const main = src('../public/js/main.js');
  assert.ok(main.includes('CLIMATES') && main.includes('CLIMATE_AMBIENT') && main.includes('seasonPhase') && main.includes('seasonName'));
  assert.ok(main.includes('function openJourney') && main.includes('Climate codex') && main.includes('(here)'));
  assert.ok(main.includes('Season: ${seasonName(t)}') && main.includes('wilds +${climateLevelShift(c.id)} Lv'));
  const ai = src('../shared/world/ai.js');
  assert.ok(ai.includes('climateTreat(this.climateAt(p.x, p.y), r)') && ai.includes('climateLevelShift(cid)') && ai.includes('climateAggroBonus(cid)'));
  const core = src('../shared/world/core.js');
  assert.ok(core.includes('seasonPhase(this.time)'));
  const design = src('../docs/loop/designs/climate-s2.md');
  assert.ok(design.includes('item 9') && design.includes('season') && design.includes('test/climate-s2.test.mjs'));
  const doc = src('../docs/CLIMATES.md');
  assert.ok(doc.includes('Seasonal drift') || doc.includes('Seasons') || doc.includes('season'));
  assert.ok(doc.includes('Climate codex') || doc.includes('codex'));
});
