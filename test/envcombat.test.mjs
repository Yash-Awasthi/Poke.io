// BR-ENVCOMBAT (user_requirement.md item 13): moves react with terrain — Electric conducts through water,
// Fire burns grass/Volcano into a patch, Ice freezes water/Snowfield into a slowing patch.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World, T } from '../shared/sim.js';
import { ENV, ENV_RULE, terrainReaction, surfaceOf } from '../shared/terrainCombat.js';

const FULL = new URL('../data/game.json', import.meta.url);
const SOURCE = fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(SOURCE));

const world = tileFn => {
  const w = new World(data, { seed: 20261219, wilds: 0 });
  w.solid = () => false;
  w.tile = tileFn || (() => T.GRASS);
  w.sizeEvade = () => 0;
  return w;
};
const drain = (w, n) => {
  for (let i = 0; i < n; i++) {
    w.tick(1 / 30);
    w.flush();
  }
};

test('terrainReaction truth table: tiles and biomes map to conduct, firePatch, icePatch or null', () => {
  assert.ok(ENV_RULE.includes('Electric') && ENV.conduct.radius > 0 && ENV.firePatch.time > 0 && ENV.icePatch.slow < 1);
  assert.equal(ENV.conduct.bonus, 1.25);
  assert.equal(surfaceOf({ tile: T.WATER }), 'water');
  assert.equal(surfaceOf({ biome: 'Islands' }), 'water');
  assert.equal(surfaceOf({ tile: T.GRASS }), 'grass');
  assert.equal(surfaceOf({ biome: 'Forest' }), 'grass');
  assert.equal(surfaceOf({ tile: T.SNOW }), 'snow');
  assert.equal(surfaceOf({ tile: T.PATH }), 'none');
  assert.equal(terrainReaction({ tile: T.WATER, type: 'electric', damaging: true })?.kind, 'conduct');
  assert.equal(terrainReaction({ biome: 'Beach', type: 'electric', damaging: true })?.kind, 'conduct');
  assert.equal(terrainReaction({ tile: T.GRASS, type: 'fire', damaging: true })?.kind, 'firePatch');
  assert.equal(terrainReaction({ biome: 'Volcano', type: 'fire', damaging: true })?.kind, 'firePatch');
  assert.equal(terrainReaction({ tile: T.WATER, type: 'ice', damaging: true })?.kind, 'icePatch');
  assert.equal(terrainReaction({ biome: 'Snowfield', type: 'ice', damaging: true })?.kind, 'icePatch');
  assert.equal(terrainReaction({ tile: T.WATER, type: 'electric', damaging: false }), null);
  assert.equal(terrainReaction({ tile: T.PATH, type: 'fire', damaging: true }), null);
  assert.equal(terrainReaction({ tile: T.WATER, type: 'grass', damaging: true }), null);
  assert.equal(terrainReaction(null), null);
});

test('electric hits on a water tile wet the target and deal 1.25x; conduct chains up to two nearby targets', () => {
  const m = data.moves['thunder-shock'] || data.moves['ember'];
  assert.ok(m, 'electric fixture move exists');
  const electric = data.moves['thunder-shock'] ? 'thunder-shock' : null;
  if (!electric) return; // fixture without electric move: covered on full data in CI
  const dmg = water => {
    const w = world(() => (water ? T.WATER : T.GRASS));
    const p = w.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
    const q = w.addPlayer('', 'rattata', { wild: true, lvl: 20, at: [p.x + 70, p.y] });
    q.prot = 0;
    w.signatureMove = () => null;
    w.rand = () => 0.5;
    w.fx.length = 0;
    const hp0 = q.hp;
    w.hit(p, q, data.moves[electric], {});
    return { dmg: hp0 - q.hp, wet: q.wet };
  };
  const wet = dmg(true);
  const dry = dmg(false);
  assert.ok(wet.dmg > dry.dmg, `water hit is stronger (${wet.dmg} vs ${dry.dmg})`);
  // Integer damage floors: compare against the 1.25x target with a 1 HP / 6% tolerance instead of a raw ratio.
  assert.ok(Math.abs(wet.dmg - dry.dmg * ENV.conduct.bonus) <= Math.max(1, dry.dmg * 0.06), `about 1.25x damage (${wet.dmg} vs ${dry.dmg})`);
  assert.equal(wet.wet, ENV.conduct.wet, 'water target becomes wet');
  assert.equal(dry.wet, 0, 'land target does not become wet');

  const w = world(() => T.WATER);
  const p = w.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  p.moves = [electric, electric, electric, electric];
  p.cd = [0, 0, 0, 0];
  const targets = [];
  for (let i = 0; i < 4; i++) {
    const q = w.addPlayer('', 'rattata', { wild: true, lvl: 20, at: [p.x + 80 + i * 15, p.y] });
    q.prot = 0;
    q.stun = 1e9;
    q.moves = [];
    targets.push(q);
  }
  const hp0 = targets.map(q => q.hp);
  w.rand = () => 0.5;
  w.useMove(p, 0);
  let sawConduct = false;
  for (let i = 0; i < 25; i++) {
    w.tick(1 / 30);
    if (w.fx.some(f => f.k === 'txt' && /conducts/i.test(f.s || ''))) sawConduct = true;
    w.flush();
  }
  const damaged = targets.filter((q, i) => q.hp < hp0[i]);
  assert.ok(damaged.length >= 2, `primary plus at least one chain target damaged (${damaged.length})`);
  assert.ok(damaged.length <= 4);
  assert.ok(sawConduct, 'conduct fx emitted');
});

test('fire on grass leaves a burning patch that ticks damage and burns entities inside only', () => {
  const fire = data.moves.ember ? 'ember' : data.moves.flamethrower;
  assert.ok(fire, 'fire move exists in data');
  const w = world(() => T.GRASS);
  const p = w.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  p.moves = [fire, fire, fire, fire];
  p.cd = [0, 0, 0, 0];
  const inside = w.addPlayer('in', 'squirtle', { lvl: 20, at: [p.x + 15, p.y] });
  const outside = w.addPlayer('out', 'squirtle', { lvl: 20, at: [p.x + 500, p.y] });
  inside.prot = 0;
  outside.prot = 0;
  inside.stun = outside.stun = 1e9;
  inside.moves = outside.moves = [];
  const php0 = p.hp,
    ihp0 = inside.hp,
    ohp0 = outside.hp;
  w.rand = () => 0.5;
  w.useMove(p, 0);
  const patch = w.zones.find(z => z.env === 'fire');
  assert.ok(patch, 'fire patch zone created on grass');
  assert.equal(patch.r, ENV.firePatch.radius);
  assert.ok(w.fx.some(f => f.k === 'txt' && /catches fire/i.test(f.s || '')));
  drain(w, 45); // 1.5 s: three 0.5 s ticks
  assert.ok(inside.hp < ihp0, 'entity inside the patch burned for damage');
  assert.equal(inside.status, 'burn', 'entity inside was set burning');
  assert.equal(outside.hp, ohp0, 'far entity untouched');
  assert.equal(outside.status, null, 'far entity not burned');
  assert.equal(p.hp, php0, 'caster is not hurt by its own patch');
});

test('fire on a non-grass, non-Volcano surface creates no patch; Volcano biome fire does', () => {
  const fire = data.moves.ember ? 'ember' : data.moves.flamethrower;
  const w = world(() => T.PATH);
  w.biomeAt = () => 9; // City: not grass-like, so a fire cast on a path leaves no patch
  const p = w.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  p.moves = [fire, fire, fire, fire];
  p.cd = [0, 0, 0, 0];
  w.useMove(p, 0);
  assert.equal(
    w.zones.some(z => z.env === 'fire'),
    false,
    'no fire patch on city path',
  );
  const w2 = world(() => T.PATH);
  w2.biomeAt = () => 2; // Volcano
  const p2 = w2.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  p2.moves = [fire, fire, fire, fire];
  p2.cd = [0, 0, 0, 0];
  w2.useMove(p2, 0);
  assert.ok(
    w2.zones.some(z => z.env === 'fire'),
    'Volcano fire leaves a patch',
  );
});

test('ice on water creates a slowing patch: non-Ice entities move at 0.5x, Ice types are unaffected, snapshot carries env', () => {
  const ice = data.moves['icy-wind'] ? 'icy-wind' : data.moves.blizzard ? 'blizzard' : null;
  assert.ok(ice, 'ice move exists in data');
  const w = world(() => T.WATER);
  const p = w.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  p.moves = [ice, ice, ice, ice];
  p.cd = [0, 0, 0, 0];
  const inside = w.addPlayer('in', 'squirtle', { lvl: 20, at: [p.x + 20, p.y] });
  const iceMon = w.addPlayer('ice', 'squirtle', { lvl: 20, at: [p.x + 25, p.y] });
  iceMon.types = ['ice'];
  w.useMove(p, 0);
  const patch = w.zones.find(z => z.env === 'ice');
  assert.ok(patch, 'ice patch zone created on water');
  const base = w.speedMul(inside);
  // Compare against the same entity outside the patch by temporarily moving it away.
  inside.x = p.x + 800;
  const far = w.speedMul(inside);
  inside.x = p.x + 20;
  assert.ok(Math.abs(base / far - ENV.icePatch.slow) < 1e-9, `inside speed is 0.5x (${base / far})`);
  assert.ok(Math.abs(w.speedMul(iceMon) / far - 1) < 1e-9, 'Ice type is not slowed');
  const snap = JSON.parse(JSON.stringify(w.snapshot()));
  const z = snap.z.find(e => e.env === 'ice');
  assert.ok(z, 'snapshot zone carries env');
});

test('electric chain hits the two nearest water units, skips a duelist third party and a third unit, and is deterministic', () => {
  const run = () => {
    const w = world(() => T.WATER);
    const p = w.addPlayer('p', 'pikachu', { lvl: 20, at: [3000, 3000] });
    p.prot = 0;
    p.aim = 0;
    p.moves = ['thunderbolt', 'thunderbolt', 'thunderbolt', 'thunderbolt'];
    p.cd = [0, 0, 0, 0];
    w.rand = () => 0.5;
    // Only q sits on the beam axis; every other unit is at |dy| >= 50px, beyond the ~36px beam half-width.
    const make = (dx, dy) => {
      const x = w.addPlayer('', 'rattata', { wild: true, lvl: 20, at: [p.x + dx, p.y + dy] });
      x.prot = 0;
      x.stun = 1e9;
      x.moves = [];
      return x;
    };
    const q = make(100, 0); // primary, 100px away
    const near1 = make(100, 60); // nearest eligible to q: 60px
    const duel1 = make(40, 50); // ~78px from q, but locked in a duel with a far partner
    const near2 = make(60, -70); // ~81px from q: 2nd nearest eligible
    const third = make(100, 110); // 110px from q: 3rd nearest eligible, outside the 2-target cap
    const duel2 = make(600, 300); // duel partner, far away
    duel1.duel = { id: duel2.id, t: 0 };
    duel2.duel = { id: duel1.id, t: 0 };
    const all = [q, near1, near2, third, duel1, duel2];
    const hp0 = all.map(x => x.hp);
    w.useMove(p, 0);
    return { hp0, hp: all.map(x => x.hp), wet: q.wet, body: JSON.stringify(w.snapshot()) };
  };
  const a = run(),
    b = run();
  const [q0, n10, n20, t0, d10, d20] = a.hp0,
    [q1, n11, n21, t1, d11, d21] = a.hp;
  assert.ok(q1 < q0, 'primary on water takes the conducting beam hit');
  assert.ok(a.wet > 0, 'primary on water becomes wet');
  assert.ok(n11 < n10 && n21 < n20, `the two nearest eligible units are chained (${n10 - n11}, ${n20 - n21})`);
  assert.equal(t1, t0, 'third-nearest eligible unit is outside the 2-target chain cap');
  assert.equal(d11, d10, 'duel-blocked unit is never chained');
  assert.equal(d21, d20, 'duel partner is never chained');
  assert.deepEqual(b.hp, a.hp, 'same seed and inputs give identical hp outcomes');
  assert.equal(b.body, a.body, 'same seed and inputs give an identical snapshot JSON');
});
