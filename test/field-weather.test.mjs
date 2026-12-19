// BR-6 (user_requirement.md item 7): field weathers with real gameplay effects — one shared field weather
// with type boosts, speed changes, hazards, heals and status blocking; Rain Dish / Ice Body are weather-gated.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World, T, WEATHER } from '../shared/sim.js';
import {
  FIELD_WEATHER,
  FIELD_WEATHER_RULE,
  fieldBoost,
  skyWeatherKind,
  weatherBlocks,
  weatherHazardChip,
  weatherHeal,
  weatherKind,
  weatherSpeedMul,
  weatherTakenMul,
  weatherType,
} from '../shared/fieldWeather.js';

const FULL = new URL('../data/game.json', import.meta.url);
const SOURCE = fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(SOURCE));

const world = () => {
  const w = new World(data, { seed: 20261219, wilds: 0, events: false });
  w.solid = () => false;
  w.tile = () => T.GRASS;
  w.sizeEvade = () => 0;
  w.skyAt = () => 'clear';
  w.eventSkyAt = () => null;
  w.nearTown = () => null;
  w.towns = [];
  w.spawnOrb = () => {};
  w.field = null;
  return w;
};

// Add an isolated entity: no picked abilities, no party, no spawn protection and a clean field.
const place = (w, name, sp, lvl, x, y, opts = {}) => {
  const p = w.addPlayer(name, sp, { lvl, at: [x, y], ...opts });
  p.A = {};
  p.party = [];
  p.moves = [];
  p.prot = 0;
  p.status = null;
  p.hp = p.mh;
  p.tr = 'calm';
  w.clearWeather();
  return p;
};

const drain = (w, n, dt = 1 / 30) => {
  for (let i = 0; i < n; i++) {
    w.tick(dt);
    w.flush();
  }
};

const WEATHER_MOVES = ['rain-dance', 'sunny-day', 'sandstorm', 'hail', 'snowscape', 'electric-terrain', 'grassy-terrain', 'psychic-terrain', 'misty-terrain'];

test('field weather table: pure kind/type mapping, boosts, speed, hazards, heals and status blocks', () => {
  assert.equal(typeof FIELD_WEATHER_RULE, 'string');
  assert.ok(FIELD_WEATHER_RULE.includes('field weather'));
  assert.equal(FIELD_WEATHER.time, 20);
  assert.equal(weatherKind('water'), 'rain');
  assert.equal(weatherKind('rain'), 'rain');
  assert.equal(weatherKind('fire'), 'sun');
  assert.equal(weatherKind('rock'), 'sand');
  assert.equal(weatherKind('ice'), 'snow');
  assert.equal(weatherKind('grass'), 'grassy');
  assert.equal(weatherKind('fairy'), 'misty');
  assert.equal(weatherKind('nope'), null);
  assert.equal(weatherKind(null), null);
  assert.equal(weatherType('rain'), 'water');
  assert.equal(weatherType('grassy'), 'grass');
  assert.equal(weatherType('misty'), 'fairy');
  assert.equal(weatherType('nope'), null);
  assert.equal(skyWeatherKind('hail'), 'snow');
  assert.equal(skyWeatherKind('rain'), 'rain');
  assert.equal(skyWeatherKind('clear'), null);

  assert.equal(fieldBoost('rain', 'water'), 1.5);
  assert.equal(fieldBoost('rain', 'fire'), 0.5);
  assert.equal(fieldBoost('sun', 'fire'), 1.5);
  assert.equal(fieldBoost('sun', 'water'), 0.5);
  assert.equal(fieldBoost('sand', 'rock'), 1.3);
  assert.equal(fieldBoost('snow', 'ice'), 1.3);
  assert.equal(fieldBoost('electric', 'electric'), 1.3);
  assert.equal(fieldBoost('grassy', 'grass'), 1.3);
  assert.equal(fieldBoost('psychic', 'psychic'), 1.3);
  assert.equal(fieldBoost('misty', 'fairy'), 1.3);
  assert.equal(fieldBoost('rain', 'normal'), 1);
  assert.equal(fieldBoost(null, 'water'), 1);

  assert.equal(weatherSpeedMul('sand', ['fire']), 0.9);
  assert.equal(weatherSpeedMul('sand', ['rock']), 1);
  assert.equal(weatherSpeedMul('sand', ['ground']), 1);
  assert.equal(weatherSpeedMul('sand', ['steel']), 1);
  assert.equal(weatherSpeedMul('snow', ['water']), 0.9);
  assert.equal(weatherSpeedMul('snow', ['ice']), 1);
  assert.equal(weatherSpeedMul('rain', ['fire']), 1);

  assert.equal(weatherHazardChip('sand', ['fire']), 1 / 16);
  assert.equal(weatherHazardChip('sand', ['rock']), 0);
  assert.equal(weatherHazardChip('sand', ['fire'], true), 0);
  assert.equal(weatherHazardChip('snow', ['water']), 1 / 16);
  assert.equal(weatherHazardChip('snow', ['ice']), 0);
  assert.equal(weatherHazardChip('rain', ['fire']), 0);

  assert.equal(weatherHeal('grassy'), 1 / 16);
  assert.equal(weatherHeal('rain'), 0);

  assert.equal(weatherBlocks('electric', 'sleep'), true);
  assert.equal(weatherBlocks('electric', 'burn'), false);
  assert.equal(weatherBlocks('psychic', 'confusion'), true);
  assert.equal(weatherBlocks('psychic', 'burn'), false);
  assert.equal(weatherBlocks('misty', 'burn'), true);
  assert.equal(weatherBlocks('misty', 'poison'), true);
  assert.equal(weatherBlocks('rain', 'burn'), false);
  assert.equal(weatherTakenMul('misty', 'dragon'), 0.5);
  assert.equal(weatherTakenMul('rain', 'dragon'), 1);

  const src = fs.readFileSync(new URL('../shared/fieldWeather.js', import.meta.url), 'utf8');
  assert.equal(/Math\.random|Date\.now|performance\.now/.test(src), false, 'field weather module is pure');
});

test('weather move sets shared field weather for every entity, not a personal aura', () => {
  const mv = WEATHER_MOVES.find(n => data.moves[n]);
  assert.ok(mv, 'a weather move exists in data');
  const expectType = WEATHER[mv] || data.moves[mv].t;
  const expectKind = weatherKind(expectType);
  assert.ok(expectKind, `${mv} maps to a field weather kind`);
  const w = world();
  const p = place(w, 'p', 'charmander', 20, 3000, 3000);
  const q = place(w, 'q', 'squirtle', 20, 3070, 3000);
  p.moves = [mv, mv, mv, mv];
  p.cd = [0, 0, 0, 0];
  p.aim = 0;
  p.ad = 250;
  w.fx.length = 0;
  w.useMove(p, 0);

  assert.ok(w.field, 'field weather state created');
  assert.equal(w.field.k, expectKind);
  assert.equal(w.field.t, FIELD_WEATHER.time);
  assert.equal(p.wx, undefined, 'caster has no personal weather aura');
  assert.equal(q.wx, undefined, 'no entity has a personal weather aura');
  assert.equal(w.weatherAt(q.x, q.y), expectKind, 'field weather applies at another entity');
  assert.equal(w.weatherTypeAt(q), weatherType(expectKind));
  const f = w.fx.find(e => e.k === 'weather');
  assert.ok(f, 'weather cast fx emitted');
  assert.equal(f.mv, mv);
  assert.equal(f.s, FIELD_WEATHER.kinds[expectKind].label);

  const snap = w.snapshot();
  assert.equal(snap.fw.k, expectKind);
  assert.equal(snap.fw.t, FIELD_WEATHER.time);
  for (const id of [p.id, q.id]) {
    const row = snap.p.find(r => r.id === id);
    assert.equal(row.wx, weatherType(expectKind), 'snapshot row mirrors the shared field for display');
  }
  const mineQ = w.mine(q);
  assert.equal(mineQ.wx.t, weatherType(expectKind));
  assert.equal(mineQ.wx.s, FIELD_WEATHER.time);
  assert.deepEqual(mineQ.fw, { k: expectKind, s: FIELD_WEATHER.time });
});

test('weather ability sets the shared field weather on trainer entry (not a personal aura)', () => {
  if (!data.pokemon['charizard-mega-y']) return; // fixture without the form: covered on full data
  const w = world();
  const p = place(w, 'p', 'charmander', 20, 3000, 3000);
  const q = place(w, 'q', 'squirtle', 20, 3200, 3000);
  p.form = 'charizard-mega-y';
  w.clearWeather();
  w.recalc(p);
  assert.equal(p.A.weather, 'fire');
  assert.ok(w.field, 'ability created field weather');
  assert.equal(w.field.k, 'sun');
  assert.equal(w.field.t, FIELD_WEATHER.abilityTime);
  assert.equal(p.wx, undefined);
  assert.equal(w.weatherTypeAt(q), 'fire', 'field weather is shared with other entities');
  // A different ability weather overwrites the active field; an expired field is restored on recalc.
  w.clearWeather();
  w.recalc(p);
  assert.equal(w.field.k, 'sun');
});

test('field weather timer ticks once per world tick, expires cleanly and omits idle snapshot/mine keys', () => {
  const w = world();
  const p = place(w, 'p', 'charmander', 20, 3000, 3000);
  place(w, 'q', 'squirtle', 20, 3200, 3000);
  w.setWeather('water', 1, p);
  w.tick(1 / 30);
  assert.ok(Math.abs(w.field.t - (1 - 1 / 30)) < 1e-9, 'one world tick removes exactly dt once, not per player');
  w.setWeather('water', 0.05, p);
  drain(w, 3);
  assert.equal(w.field, null, 'field weather expires');
  assert.equal(w.weatherAt(p.x, p.y), null, 'clear sky + no field = no weather');
  const snap = w.snapshot();
  assert.equal(Object.hasOwn(snap, 'fw'), false, 'idle snapshot has no fw key');
  assert.equal(snap.p.find(r => r.id === p.id).wx, null);
  const mine = w.mine(p);
  assert.equal(mine.wx, null);
  assert.equal(Object.hasOwn(mine, 'fw'), false, 'idle mine has no fw key');
});

test('field weather boosts and weakens move damage for every entity, not only the setter', () => {
  const w = world();
  const p = place(w, 'p', 'charmander', 20, 3000, 3000);
  const q = place(w, 'q', 'squirtle', 20, 3070, 3000);
  const ratio = (field, type, actor) => {
    w.clearWeather();
    const base = w.powMul(actor, { p: 50, t: type }, type, {}, 1);
    w.setWeather(field, 20, p);
    const boosted = w.powMul(actor, { p: 50, t: type }, type, {}, 1);
    w.clearWeather();
    return boosted / base;
  };
  for (const actor of [p, q]) {
    assert.ok(Math.abs(ratio('water', 'water', actor) - 1.5) < 1e-12, 'rain boosts water 1.5x for every entity');
    assert.ok(Math.abs(ratio('water', 'fire', actor) - 0.5) < 1e-12, 'rain weakens fire 0.5x for every entity');
    assert.ok(Math.abs(ratio('fire', 'fire', actor) - 1.5) < 1e-12, 'sun boosts fire 1.5x');
    assert.ok(Math.abs(ratio('fire', 'water', actor) - 0.5) < 1e-12, 'sun weakens water 0.5x');
    assert.ok(Math.abs(ratio('rock', 'rock', actor) - 1.3) < 1e-12, 'sand boosts rock 1.3x');
    assert.ok(Math.abs(ratio('ice', 'ice', actor) - 1.3) < 1e-12, 'snow boosts ice 1.3x');
    assert.ok(Math.abs(ratio('electric', 'electric', actor) - 1.3) < 1e-12, 'electric terrain boosts electric 1.3x');
    assert.ok(Math.abs(ratio('grass', 'grass', actor) - 1.3) < 1e-12, 'grassy terrain boosts grass 1.3x');
    assert.ok(Math.abs(ratio('psychic', 'psychic', actor) - 1.3) < 1e-12, 'psychic terrain boosts psychic 1.3x');
    assert.ok(Math.abs(ratio('fairy', 'fairy', actor) - 1.3) < 1e-12, 'misty terrain boosts fairy 1.3x');
    assert.equal(ratio('water', 'normal', actor), 1, 'unrelated types keep their damage');
  }
  assert.equal(w.field, null);

  // Direct hit integration: rain raises Water damage and lowers Fire damage on the same target.
  const hitDmg = (field, moveName) => {
    const hw = world();
    const a = place(hw, 'a', 'charmander', 20, 3000, 3000);
    const d = place(hw, '', 'pidgey', 20, 3070, 3000, { wild: true });
    a.A = {};
    d.A = {};
    d.prot = 0;
    hw.signatureMove = () => null;
    hw.rand = () => 0.5;
    if (field) hw.setWeather(field, 20, a);
    hw.fx.length = 0;
    hw.hit(a, d, data.moves[moveName], { cap: 1e9 });
    return hw.fx.find(f => f.k === 'dmg' && f.id === d.id)?.v || 0;
  };
  const waterRain = hitDmg('water', 'water-gun');
  const waterClear = hitDmg(null, 'water-gun');
  assert.ok(waterRain > waterClear && waterClear > 0, `rain water hit is stronger (${waterRain} vs ${waterClear})`);
  const fireRain = hitDmg('water', 'ember');
  const fireClear = hitDmg(null, 'ember');
  assert.ok(fireRain < fireClear && fireRain >= 0, `rain fire hit is weaker (${fireRain} vs ${fireClear})`);
});

test('field weather speed: weather speed abilities match field/sky; sand and snow slow unprotected types', () => {
  const w = world();
  const fire = place(w, 'fire', 'charmander', 20, 3000, 3000);
  const rock = place(w, 'rock', 'rhyhorn', 20, 3200, 3000);
  const ice = place(w, 'ice', 'squirtle', 20, 3400, 3000);
  rock.types = ['rock', 'ground'];
  ice.types = ['ice'];

  const clearFire = w.speedMul(fire);
  w.setWeather('sand', 20, fire);
  assert.ok(Math.abs(w.speedMul(fire) / clearFire - 0.9) < 1e-12, 'non-rock slowed 0.9x in sandstorm');
  // Compare the rock type's speed against the same entity with no field.
  w.clearWeather();
  const clearRock = w.speedMul(rock);
  w.setWeather('sand', 20, fire);
  assert.ok(Math.abs(w.speedMul(rock) / clearRock - 1) < 1e-12, 'rock types are immune to sand slow');
  w.clearWeather();
  const clearIce = w.speedMul(ice);
  w.setWeather('snow', 20, fire);
  assert.ok(Math.abs(w.speedMul(ice) / clearIce - 1) < 1e-12, 'ice types are immune to snow slow');
  assert.ok(Math.abs(w.speedMul(fire) / clearFire - 0.9) < 1e-12, 'non-ice slowed 0.9x in snow');
  w.clearWeather();

  // Weather speed abilities: field weather applies to every matching entity, not only the setter.
  const swimmer = place(w, 'swim', 'squirtle', 20, 3600, 3000);
  swimmer.A = { wSpeed: 'water' };
  const otherSwimmer = place(w, 'swim2', 'pikachu', 20, 3700, 3000);
  otherSwimmer.A = { wSpeed: 'water' };
  w.clearWeather();
  const base = w.speedMul(swimmer);
  w.setWeather('water', 20, fire);
  assert.ok(Math.abs(w.speedMul(swimmer) / base - 1.5) < 1e-12, 'Swift Swim 1.5x in field rain');
  w.clearWeather();
  const baseOther = w.speedMul(otherSwimmer);
  w.setWeather('water', 20, fire);
  assert.ok(Math.abs(w.speedMul(otherSwimmer) / baseOther - 1.5) < 1e-12, 'field rain speeds another Swift Swim holder');
  w.setWeather('fire', 20, fire);
  assert.ok(Math.abs(w.speedMul(swimmer) / base - 1) < 1e-12, 'Swift Swim does not trigger in sun');
  w.clearWeather();
  // Regional sky fallback when no field weather is active.
  w.skyAt = () => 'rain';
  assert.ok(Math.abs(w.speedMul(swimmer) / base - 1.5) < 1e-12, 'regional rain sky also satisfies Swift Swim');
  w.skyAt = () => 'clear';
  assert.ok(Math.abs(w.speedMul(swimmer) / base - 1) < 1e-12, 'clear sky does not satisfy Swift Swim');
});

test('field weather hazards: sandstorm and snow chip unprotected types only; Magic Guard blocks the chip', () => {
  const sandRun = () => {
    const w = world();
    const fire = place(w, 'fire', 'charmander', 20, 3000, 3000);
    const immune = place(w, 'rock', 'rhyhorn', 20, 3200, 3000);
    const guarded = place(w, 'mg', 'charmander', 20, 3400, 3000);
    immune.types = ['rock', 'ground'];
    guarded.A = { magicGuard: 1 };
    w.setWeather('rock', 20, fire);
    const hp0 = [fire.hp, immune.hp, guarded.hp];
    drain(w, 30);
    return { mh: fire.mh, deltas: [hp0[0] - fire.hp, hp0[1] - immune.hp, hp0[2] - guarded.hp] };
  };
  const sand = sandRun();
  assert.ok(sand.deltas[0] > 0, 'non-immune takes sandstorm chip');
  assert.ok(Math.abs(sand.deltas[0] - sand.mh / 16) <= sand.mh * 0.01, `sandstorm chip is 1/16 max HP/s (${sand.deltas[0]} vs ${sand.mh / 16})`);
  assert.equal(sand.deltas[1], 0, 'Rock/Ground/Steel take no sandstorm chip');
  assert.equal(sand.deltas[2], 0, 'Magic Guard blocks sandstorm chip');

  const snowRun = () => {
    const w = world();
    const plain = place(w, 'plain', 'charmander', 20, 3000, 3000);
    const iceMon = place(w, 'ice', 'squirtle', 20, 3200, 3000);
    const guarded = place(w, 'mg', 'charmander', 20, 3400, 3000);
    iceMon.types = ['ice'];
    guarded.A = { magicGuard: 1 };
    w.setWeather('ice', 20, plain);
    const hp0 = [plain.hp, iceMon.hp, guarded.hp];
    drain(w, 30);
    return { mh: plain.mh, deltas: [hp0[0] - plain.hp, hp0[1] - iceMon.hp, hp0[2] - guarded.hp] };
  };
  const snow = snowRun();
  assert.ok(snow.deltas[0] > 0, 'non-Ice takes snow chip');
  assert.ok(Math.abs(snow.deltas[0] - snow.mh / 16) <= snow.mh * 0.01, 'snow chip is 1/16 max HP/s');
  assert.equal(snow.deltas[1], 0, 'Ice types take no snow chip');
  assert.equal(snow.deltas[2], 0, 'Magic Guard blocks snow chip');

  const clearW = world();
  const clearP = place(clearW, 'p', 'charmander', 20, 3000, 3000);
  const hp0 = clearP.hp;
  drain(clearW, 30);
  assert.equal(clearP.hp, hp0, 'clear weather chips nothing');
});

test('field terrains: Electric blocks sleep, Psychic blocks confusion, Misty blocks statuses on grounded only and resists Dragon', () => {
  const w = world();
  const p = place(w, 'p', 'charmander', 20, 3000, 3000);
  const q = place(w, 'q', 'squirtle', 20, 3070, 3000);
  w.setWeather('electric', 20, p);
  assert.equal(w.applyStatus(q, 'sleep', p), false, 'Electric Terrain blocks sleep');
  assert.equal(q.status, null);
  assert.equal(w.applyStatus(q, 'burn', p), true, 'Electric Terrain allows other statuses');
  q.status = null;

  w.setWeather('psychic', 20, p);
  assert.equal(w.applyStatus(q, 'confusion', p), false, 'Psychic Terrain blocks confusion');
  assert.equal(w.applyStatus(q, 'poison', p), true, 'Psychic Terrain allows poison');
  q.status = null;

  w.setWeather('misty', 20, p);
  for (const ail of ['burn', 'poison', 'paralysis', 'sleep', 'freeze', 'confusion']) {
    assert.equal(w.applyStatus(q, ail, p), false, `Misty Terrain blocks ${ail}`);
    assert.equal(q.status, null);
  }
  // Flying types and levitators are not grounded, so terrain status blocks and Dragon resist skip them.
  q.types = ['water', 'flying'];
  assert.equal(w.applyStatus(q, 'burn', p), true, 'flying target is not blocked by Misty Terrain');
  q.status = null;
  q.types = ['water'];
  q.A = { hover: 1 };
  assert.equal(w.applyStatus(q, 'burn', p), true, 'levitating target is not blocked by Misty Terrain');
  q.status = null;
  q.A = {};

  assert.equal(w.takeMul(q, p, 'dragon', 1, {}), 0.5, 'Misty Terrain resists Dragon on grounded targets');
  w.setWeather('rain', 20, p);
  assert.equal(w.takeMul(q, p, 'dragon', 1, {}), 1, 'other weather does not resist Dragon');
  w.setWeather('misty', 20, p);
  assert.equal(w.takeMul(q, p, 'dragon', 1, {}), 0.5, 'Misty Terrain resists Dragon again');
  q.types = ['water', 'flying'];
  assert.equal(w.takeMul(q, p, 'dragon', 1, {}), 1, 'flying target ignores Misty Terrain Dragon resist');
});

test('Grassy Terrain heals grounded entities only; Rain Dish/Ice Body/Dry Skin are gated on real field or sky weather', () => {
  // Grassy Terrain heal.
  {
    const w = world();
    const ground = place(w, 'ground', 'squirtle', 20, 3000, 3000);
    const flyer = place(w, 'flyer', 'pidgey', 20, 3200, 3000);
    ground.hp = Math.floor(ground.mh * 0.5);
    flyer.hp = Math.floor(flyer.mh * 0.5);
    w.setWeather('grass', 20, ground);
    const hp0 = [ground.hp, flyer.hp];
    drain(w, 30);
    const healG = ground.hp - hp0[0];
    assert.ok(healG > 0 && Math.abs(healG - ground.mh / 16) <= ground.mh * 0.01, `grounded heals 1/16 max HP/s (${healG})`);
    assert.equal(flyer.hp, hp0[1], 'flying entity is not healed by Grassy Terrain');
  }

  const run = (abil, { sky = 'clear', field = null, ticks = 45, aura = null, types = null } = {}) => {
    const w = world();
    const p = place(w, 'p', 'charmander', 20, 3000, 3000);
    p.A = { ...p.A, ...abil };
    if (aura) p.wx = aura;
    if (types) p.types = types;
    p.hp = Math.floor(p.mh * 0.4);
    w.skyAt = () => sky;
    w.clearWeather();
    if (field) w.setWeather(field, 10, p);
    const hp0 = p.hp;
    drain(w, ticks);
    return { delta: p.hp - hp0, mh: p.mh, dead: p.dead };
  };

  // Rain Dish is gated on rain: field rain or regional rain sky; dry weather and a personal aura heal nothing.
  const rdClear = run({ rainDish: 1 });
  assert.equal(rdClear.delta, 0, 'Rain Dish does not heal in clear weather');
  const rdAura = run({ rainDish: 1 }, { aura: { t: 'water', time: 10 } });
  assert.equal(rdAura.delta, 0, 'a personal p.wx aura is not field weather and heals nothing');
  const rdField = run({ rainDish: 1 }, { field: 'water' });
  assert.ok(rdField.delta > 0 && rdField.delta <= rdField.mh * 0.025, 'Rain Dish heals in field rain');
  const rdSky = run({ rainDish: 1 }, { sky: 'rain' });
  assert.ok(rdSky.delta > 0, 'Rain Dish heals under regional rain sky');
  const rdSun = run({ rainDish: 1 }, { field: 'fire' });
  assert.equal(rdSun.delta, 0, 'Rain Dish does not heal in sun');

  // Ice Body is gated on snow: field snow or regional snow/hail sky; rain/clear heal nothing.
  const ibClear = run({ iceBody: 1 });
  assert.equal(ibClear.delta, 0, 'Ice Body does not heal in clear weather');
  const ibAura = run({ iceBody: 1 }, { aura: { t: 'ice', time: 10 } });
  assert.equal(ibAura.delta, 0, 'a personal p.wx aura is not field weather and heals nothing');
  const ibField = run({ iceBody: 1 }, { field: 'ice', types: ['ice'] });
  assert.ok(ibField.delta > 0 && ibField.delta <= ibField.mh * 0.025, 'Ice Body heals in field snow');
  const ibSky = run({ iceBody: 1 }, { sky: 'snow' });
  assert.ok(ibSky.delta > 0, 'Ice Body heals under regional snow sky');
  const ibRain = run({ iceBody: 1 }, { field: 'water' });
  assert.equal(ibRain.delta, 0, 'Ice Body does not heal in rain');

  // Dry Skin: field rain heals, field sun burns, Magic Guard blocks the sun burn.
  const dsRain = run({ drySkin: 1 }, { field: 'water' });
  assert.ok(dsRain.delta > rdField.delta, 'Dry Skin heals faster than Rain Dish in field rain');
  const dsSun = run({ drySkin: 1 }, { field: 'fire', ticks: 30 });
  assert.ok(dsSun.delta < 0, 'Dry Skin takes damage in field sun');
  const dsSunMg = run({ drySkin: 1, magicGuard: 1 }, { field: 'fire', ticks: 30 });
  assert.equal(dsSunMg.delta, 0, 'Magic Guard blocks Dry Skin field-sun damage');
});

test('field weather determinism: same seed and inputs give identical HP, snapshots and mine rows', () => {
  const run = () => {
    const w = world();
    const p = place(w, 'p', 'charmander', 20, 3000, 3000);
    const q = place(w, 'q', 'rhyhorn', 20, 3080, 3000);
    w.setWeather('rock', 2, p);
    drain(w, 20);
    return {
      hp: [p.hp, q.hp],
      mh: [p.mh, q.mh],
      field: w.field && { ...w.field },
      snap: JSON.stringify(w.snapshot()),
      mine: JSON.stringify(w.mine(p)),
    };
  };
  const a = run();
  const b = run();
  assert.deepEqual(b, a, 'same seed and inputs give identical field weather outcomes');
  assert.ok(a.hp[0] < a.mh[0], 'non-immune entity is chipped by field sandstorm');
  assert.equal(a.hp[1], a.mh[1], 'Rock/Ground entity is immune to field sandstorm chip');
  assert.ok(a.field && a.field.k === 'sand' && a.field.t < 2, 'field still active before expiry');
});
