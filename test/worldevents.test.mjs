// BR-WORLDEVENTS (user_requirement.md item 19): seeded rare world events - meteor showers, legendary sightings and unusual weather.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World, T } from '../shared/sim.js';
import { EVENT, EVENT_TABLE, EVENT_RULE, EVENT_FEED, hash32, eventFor, eventDuration, unusualSky } from '../shared/worldevents.js';
import { encodeSnapshot } from '../server/room.mjs';
import { HELD_NAMES } from '../shared/world/util.js';
import { REGIONS } from '../shared/regions.js';
import { BIOMES } from '../shared/biomes.js';

const FULL = new URL('../data/game.json', import.meta.url);
const SOURCE = fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(SOURCE));

const world = (seed = 7, opts = {}) => {
  const w = new World(data, { seed, wilds: 0, quiet: true, ...opts });
  w.players.clear();
  return w;
};
const anchor = (w, x = 3000, y = 3000) => {
  const sp = w.starters[0];
  const p = w.addPlayer('me', sp, { lvl: 20 });
  w.place(p, sp, sp, 20, x, y);
  p.prot = 0;
  return p;
};
const countDraws = w => {
  let n = 0;
  const r = w.rand;
  w.rand = () => {
    n++;
    return r();
  };
  return () => {
    w.rand = r;
    return n;
  };
};
const countProgressRolls = w => {
  let n = 0;
  const orig = w.roll;
  w.roll = function (label, source, consumer) {
    if (source === 'progress') n++;
    return orig.call(this, label, source, consumer);
  };
  return () => {
    delete w.roll;
    return n;
  };
};

test('worldevents module: constants/table/eventFor are pure and source is RNG/clock free', () => {
  assert.ok(Object.isFrozen(EVENT) && Object.isFrozen(EVENT_TABLE) && Object.isFrozen(EVENT_FEED));
  assert.equal(EVENT.cycle, 120);
  assert.equal(EVENT.chance, 0.35);
  assert.equal(EVENT.first, 130);
  assert.equal(EVENT.telegraph, 8);
  assert.equal(EVENT.maxActive, 1);
  assert.equal(EVENT.orbCap, 24);
  assert.equal(typeof EVENT_RULE, 'string');
  assert.deepEqual(Object.keys(EVENT_TABLE).sort(), ['aurora', 'duststorm', 'geyser', 'legend', 'meteor', 'weather']);
  assert.equal(EVENT_TABLE.meteor.ready && EVENT_TABLE.legend.ready && EVENT_TABLE.weather.ready, true);
  assert.equal(EVENT_TABLE.aurora.ready || EVENT_TABLE.duststorm.ready || EVENT_TABLE.geyser.ready, false);
  assert.equal(EVENT_TABLE.meteor.dur, 40);
  assert.equal(EVENT_TABLE.legend.dur, 120);
  assert.equal(EVENT_TABLE.weather.dur, 90);
  assert.equal(eventDuration('meteor', 1), 40);
  assert.equal(eventDuration('nope', 1), 0);
  assert.deepEqual(eventFor(7, 0), eventFor(7, 0));
  assert.notDeepEqual(eventFor(7, 0), eventFor(8, 0));
  assert.equal(hash32('a', 1), hash32('a', 1));
  assert.notEqual(hash32('a', 1), hash32('a', 2));
  const src = fs.readFileSync(new URL('../shared/worldevents.js', import.meta.url), 'utf8');
  assert.ok(!/Math\.random|Date\.now|new Date|performance\.now|window\.|document\./.test(src));
  const esrc = fs.readFileSync(new URL('../shared/world/events.js', import.meta.url), 'utf8');
  assert.ok(!/Math\.random|Date\.now|new Date|performance\.now/.test(esrc));
});

test('schedule: rate sits in the chance band, only ready kinds, cycle/seed change the pick', () => {
  let hits = 0;
  const kinds = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    for (let c = 0; c < 50; c++) {
      const s = eventFor(seed, c);
      if (!s) continue;
      hits++;
      assert.ok(EVENT_TABLE[s.k].ready);
      assert.ok(s.region >= 0 && s.region < 25);
      assert.equal(s.cycle, c);
      assert.ok(Number.isFinite(s.salt));
      kinds.add(s.k);
    }
  }
  const rate = hits / 2000;
  assert.ok(rate > 0.29 && rate < 0.41, `occurrence rate near 0.35 (${rate})`);
  assert.deepEqual([...kinds].sort(), ['legend', 'meteor', 'weather']);
  assert.notDeepEqual(eventFor(7, 0), eventFor(7, 1));
  assert.equal(eventFor(7, 0)?.k, 'weather');
  assert.equal(eventFor(20261126, 0)?.k, 'legend');
});

test('state machine: no event before first, telegraph lasts 8 s, one event at a time', () => {
  const w = world(7);
  const p = anchor(w);
  w.time = EVENT.first - 1;
  w.stepEvents(0.05);
  assert.equal(w.ev, null, 'no event before EVENT.first');
  w.time = EVENT.first;
  const before = w.fx.length;
  w.stepEvents(0.05);
  assert.ok(w.ev, 'cycle 0 starts an event at first');
  assert.equal(w.ev.k, 'weather');
  assert.equal(w.ev.ph, 0);
  assert.ok(Math.abs(w.ev.t - EVENT.telegraph) < 1e-9);
  const feeds = w.fx.slice(before).filter(f => f.k === 'feed');
  assert.equal(feeds.length, 1, 'one telegraph feed');
  assert.match(feeds[0].s, /unusual weather is brewing!/);
  assert.equal(w.sky[0].ev, undefined, 'no sky effect during telegraph');
  // Even at a later cycle boundary the active event blocks a second one.
  w.time = EVENT.first + EVENT.cycle * 2;
  const ev0 = w.ev;
  w.stepEvents(EVENT.telegraph + 0.1);
  assert.equal(w.ev, ev0, 'only one active event');
  assert.equal(w.ev.ph, 1, 'telegraph flips to active');
  assert.ok(p);
});

test('weather: unusual sky outside region mix, forced only in region, stepSky cannot overwrite, restores on end', () => {
  const w = world(7);
  const p = anchor(w);
  w.time = EVENT.first;
  w.stepEvents(0.05);
  const ev = w.ev;
  assert.equal(ev.k, 'weather');
  const rn = ev.r;
  const others = (rn + 1) % 25;
  const far = w.world.regionCenter(others);
  assert.equal(w.eventSkyAt(p.x, p.y), null, 'idle during telegraph');
  const saved = { k: w.sky[rn].k, t: w.sky[rn].t };
  w.stepEvents(EVENT.telegraph + 0.1);
  assert.equal(ev.ph, 1);
  assert.equal(w.skyAt(p.x, p.y), ev.sky);
  assert.equal(w.eventSkyAt(p.x, p.y), ev.sky);
  assert.equal(w.eventSkyAt(far[0], far[1]), null);
  const mix = w.sky[rn];
  w.stepSky(1000);
  assert.equal(mix.k, ev.sky, 'stepSky does not overwrite the event sky');
  assert.equal(mix.t, Infinity);
  // End the event: saved sky restored and a passed feed emitted.
  const before = w.fx.length;
  w.stepEvents(ev.t + 0.1);
  assert.equal(w.ev, null);
  assert.equal(w.sky[rn].k, saved.k);
  assert.equal(w.sky[rn].t, saved.t);
  assert.equal(Object.hasOwn(w.sky[rn], 'ev'), false);
  assert.ok(w.fx.slice(before).some(f => f.k === 'feed' && /unusual weather has passed/.test(f.s)));
  // unusualSky never picks one of the region's own-climate skies.
  for (let r = 0; r < 25; r++) {
    const sky = unusualSky(r, 12345 + r);
    assert.ok(['rain', 'sun', 'sand', 'snow', 'fog'].includes(sky));
    const mix = (REGIONS[r]?.mix || []).map(b => BIOMES[b]?.n || '');
    const own = [];
    if (mix.includes('Snowfield')) own.push('snow');
    if (mix.includes('Desert')) own.push('sand');
    if (mix.filter(n => n === 'Islands' || n === 'Beach').length) own.push('rain');
    if (mix.includes('Volcano')) own.push('sun');
    assert.ok(!own.includes(sky), `region ${r} unusual sky is not its own climate sky`);
  }
});

test('weather speed: sand slows non-rock/ground/steel and snow slows non-ice inside the event region only', () => {
  const w = world(7);
  const p = anchor(w);
  const base = w.speedMul(p);
  assert.ok(Math.abs(w.speedMul(p) - base) < 1e-9, 'idle speed is stable');
  w.time = EVENT.first;
  w.stepEvents(0.05);
  const ev = w.ev;
  w.stepEvents(EVENT.telegraph + 0.1);
  ev.sky = 'sand';
  const sand = w.speedMul(p);
  if (!['rock', 'ground', 'steel'].some(t => p.types.includes(t))) assert.ok(Math.abs(sand - base * 0.9) < 1e-9, `sand x0.9 (${base} -> ${sand})`);
  ev.sky = 'snow';
  const snow = w.speedMul(p);
  if (!p.types.includes('ice')) assert.ok(Math.abs(snow - base * 0.95) < 1e-9, `snow x0.95 (${base} -> ${snow})`);
  ev.sky = 'rain';
  assert.ok(Math.abs(w.speedMul(p) - base) < 1e-9, 'rain does not change speed');
  // Idle: no event means base speed.
  w.endEvent('done');
  assert.ok(Math.abs(w.speedMul(p) - base) < 1e-9);
});

test('meteor: orb kinds only, around the anchor, cap 24, x value = mul*lvlChunk capped, boom lead, cleanup, zero RNG', () => {
  const w = world(7);
  if (!Array.isArray(w.legends) || !w.legends.length) w.legends = [w.starters[0]];
  const p = anchor(w);
  w.isNight = () => true;
  const draws = countDraws(w);
  const fx0 = w.fx.length;
  const ev = w.startEvent({ k: 'meteor', region: w.regionOf(p.x, p.y), cycle: 42, salt: 99 });
  assert.ok(ev && ev.k === 'meteor');
  w.activateEvent(ev);
  ev.ph = 1;
  ev.t = EVENT_TABLE.meteor.dur;
  for (let i = 0; i < 80; i++) w.stepMeteor(ev, 0.25);
  const row = EVENT_TABLE.meteor;
  const orbs = [...w.orbs.values()];
  assert.ok(orbs.length > 0 && orbs.length <= EVENT.orbCap, `shards spawned (${orbs.length})`);
  const allowed = new Set(['x', 'rare-candy', ...HELD_NAMES]);
  for (const o of orbs) {
    assert.ok(allowed.has(o.k), `shard kind ${o.k} is an existing orb kind`);
    const d = Math.hypot(o.x - p.x, o.y - p.y);
    assert.ok(d > 60 && d < 1100, `shard near anchor (${Math.round(d)} px)`);
    if (o.k === 'x') {
      const want = row.mul * w.lvlChunk({ lvl: Math.min(row.capLvl, p.lvl) });
      assert.ok(Math.abs(o.v - want) < 1e-9, `x value is mul*lvlChunk capped (${o.v} vs ${want})`);
    }
  }
  assert.ok(
    w.fx.slice(fx0).some(f => f.k === 'boom'),
    'boom warning fx emitted',
  );
  assert.equal(draws(), 0, 'meteor schedule/shards draw no main RNG');
  const ids = [...w.orbs.keys()];
  w.endEvent('done');
  assert.equal(w.orbs.size, 0, 'uncollected shard orbs removed on end');
  assert.ok(ids.length > 0);
});

test('day fallback and legend skip; eventBoost returns 1.15 for rock/dragon in an active meteor region only', () => {
  const w = world(7);
  const p = anchor(w);
  w.isNight = () => false;
  const ev = w.startEvent({ k: 'meteor', region: w.regionOf(p.x, p.y), cycle: 43, salt: 5 });
  assert.equal(ev.k, 'weather', 'daytime meteor resolves as weather');
  w.endEvent('done');
  w.hasBoss = () => true;
  const feeds = w.fx.length;
  assert.equal(w.startEvent({ k: 'legend', region: 0, cycle: 44, salt: 6 }), null, 'legend skipped while a boss lives');
  assert.equal(w.fx.length, feeds, 'no feed for skipped legend');
  w.hasBoss = () => false;
  const savedLegends = w.legends;
  w.legends = [];
  assert.equal(w.startEvent({ k: 'legend', region: 0, cycle: 44, salt: 6 }), null, 'legend skipped without legends');
  w.legends = savedLegends;
  // eventBoost.
  assert.equal(w.eventBoost(p, 'rock'), 1, 'idle boost is 1');
  w.isNight = () => true;
  const me = w.startEvent({ k: 'meteor', region: w.regionOf(p.x, p.y), cycle: 45, salt: 7 });
  assert.equal(w.eventBoost(p, 'rock'), 1, 'telegraph phase has no boost');
  w.activateEvent(me);
  me.ph = 1;
  assert.equal(w.eventBoost(p, 'rock'), 1.15);
  assert.equal(w.eventBoost(p, 'dragon'), 1.15);
  assert.equal(w.eventBoost(p, 'fire'), 1);
  const other = w.world.regionCenter(w.regionOf(p.x, p.y) === 0 ? 1 : 0);
  assert.equal(w.eventBoost({ x: other[0], y: other[1] }, 'rock'), 1, 'outside region has no boost');
  w.endEvent('done');
});

test('legend: one spawned wild boss lvl 60 with feed, expiry despawns with vanish feed, defeat pays silently', () => {
  const w = world(20261126);
  if (!Array.isArray(w.legends) || !w.legends.length) w.legends = [w.starters[0]]; // fixture fallback
  const p = anchor(w);
  const draws = countProgressRolls(w);
  const ev = w.startEvent({ k: 'legend', region: w.regionOf(p.x, p.y), cycle: 46, salt: 11 });
  assert.ok(ev && ev.k === 'legend');
  assert.equal(ev.ph, 0);
  const feed0 = w.fx.filter(f => f.k === 'feed').pop();
  assert.match(feed0.s, /legendary is on the move/);
  w.activateEvent(ev);
  ev.ph = 1;
  const boss = w.players.get(ev.pid);
  assert.ok(boss && boss.wild && boss.boss);
  assert.equal(boss.lvl, EVENT_TABLE.legend.lvl);
  assert.ok(w.fx.some(f => f.k === 'feed' && /Legendary .* has appeared near .* in /.test(f.s) && f.boss === 1));
  assert.equal(draws(), 8, 'legend spawn draws exactly 8 progress-stream values (reset)');
  // Expiry: despawn with vanish feed, no reward.
  const fxBefore = w.fx.length;
  w.stepEvents(ev.t + 0.1);
  assert.equal(w.ev, null);
  assert.equal(w.players.has(boss.id), false, 'legend despawned on expiry');
  assert.ok(w.fx.slice(fxBefore).some(f => f.k === 'feed' && /vanished into the wilds/.test(f.s)));
  // Defeat: removing the boss ends the event without a vanish feed.
  const ev2 = w.startEvent({ k: 'legend', region: w.regionOf(p.x, p.y), cycle: 47, salt: 12 });
  w.activateEvent(ev2);
  ev2.ph = 1;
  const boss2 = w.players.get(ev2.pid);
  w.players.delete(boss2.id);
  const fx2 = w.fx.length;
  w.stepEvents(0.05);
  assert.equal(w.ev, null, 'event ends when the legendary is defeated');
  assert.equal(
    w.fx.slice(fx2).some(f => f.k === 'feed' && /vanished/.test(f.s)),
    false,
    'no vanish feed on defeat',
  );
});

test('snapshot and room: ev is null idle, {k,r,ph,t} during events, and forwarded by encodeSnapshot', () => {
  const w = world(7);
  const p = anchor(w);
  assert.equal(w.snapshot().ev, null);
  w.time = EVENT.first;
  w.stepEvents(0.05);
  const snap = w.snapshot();
  assert.ok(snap.ev && snap.ev.k === 'weather' && snap.ev.ph === 0);
  assert.equal(typeof snap.ev.r, 'number');
  assert.ok(snap.ev.t >= 0);
  const row = snap.p.find(r => r.id === p.id);
  const encoded = encodeSnapshot(snap).for(row, '', w.mine(p));
  const parsed = JSON.parse(encoded);
  assert.deepEqual(parsed.c.ev, snap.ev);
  assert.ok(!encoded.includes('undefined'));
  w.stepEvents(EVENT.telegraph + 0.1);
  assert.equal(w.snapshot().ev.ph, 1);
});

test('determinism and opt-out: same seed follows the same event sequence; events:false and br emit none', () => {
  const run = seed => {
    const w = world(seed);
    anchor(w);
    const seq = [];
    for (let i = 0; i < 4; i++) {
      w.time = EVENT.first + i * EVENT.cycle + 0.01;
      w.stepEvents(0.05);
      seq.push(w.ev ? `${w.ev.k}@${w.ev.r}` : null);
      if (w.ev) w.endEvent('done');
    }
    return seq;
  };
  const a = run(20261126);
  const b = run(20261126);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, run(77));
  const off = world(7, { events: false });
  anchor(off);
  off.time = EVENT.first;
  const draws = countDraws(off);
  off.stepEvents(0.05);
  assert.equal(draws(), 0, 'events:false evaluates no schedule and draws nothing');
  for (let i = 0; i < 50; i++) off.tick(0.05);
  assert.equal(off.ev, null);
  assert.equal(
    off.fx.some(f => f.k === 'boom'),
    false,
  );
  assert.equal(off.snapshot().ev, null);
  const br = world(7);
  br.mode = 'br';
  anchor(br);
  br.time = EVENT.first;
  br.stepEvents(0.05);
  assert.equal(br.ev, null, 'battle royale has no world events');
});
