// BR-ASSIST (user_requirement.md item 11): partner Pokemon randomly assist attacks when they can supplement the player.
// Fixture-safe Node tests: trigger/supplement positives and negatives, rate band, seeded determinism, partner identity,
// damage type/STAB, cooldown spacing, snapshot state and static guards. No browser, npm, or host randomness.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { World, T } from '../shared/sim.js';
import { ASSIST, DUEL, typeMul } from '../shared/rules.js';

// Prefer the fetched data set; fall back to the committed fixture so the file stays green on a fresh clone.
const FULL = new URL('../data/game.json', import.meta.url);
const SOURCE = fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(SOURCE));
const FULL_DATA = SOURCE === FULL;

const DT = 1 / 30;
const SEED = 20261219;
const HUGE_HP = 1e9;
const FIRE_ONLY = ['ember', 'flamethrower'];

const world = (opts = {}) => {
  const w = new World(data, { seed: SEED, wilds: 0, ...opts });
  w.solid = () => false;
  w.tile = () => T.GRASS;
  return w;
};

const idle = (w, p, extra = {}) => w.setInput(p, { ix: 0, iy: 0, aim: 0, ad: 70, use: -1, dodge: false, ...extra });

const targetSpot = (p, gap = 80, angle = 0) => [p.x + Math.cos(angle) * gap, p.y + Math.sin(angle) * gap];

const addOwner = (w, { sp = 'charmander', lvl = 20, at = [3000, 3000], moves, cd, aim = 0 } = {}) => {
  const p = w.addPlayer('p', sp, { lvl, at });
  p.prot = 0;
  p.aim = aim;
  p.supT = 0;
  p.supCds = [];
  if (moves) p.moves = moves.slice();
  p.cd = cd ? cd.slice() : [0, 0, 0, 0];
  idle(w, p);
  return p;
};

const addPartner = (w, p, { sp = 'squirtle', lvl = 20, moves, iv = [31, 31, 31, 31, 31, 31], nat = 0, fainted = false } = {}) => {
  const m = w.makeMon(sp, lvl, { iv: iv.slice(), nat, ...(moves ? { moves: moves.slice() } : {}) });
  if (fainted) {
    m.fainted = true;
    m.hp = 0;
  }
  const given = w.giveMon(p, m);
  assert.equal(given?.to, 'party', 'partner joins the party');
  return p.party[p.party.length - 1];
};

const addTarget = (w, p, { sp = 'charmander', lvl = 20, gap = 80, angle = 0, hp, mh, moves = [] } = {}) => {
  const q = w.addPlayer('', sp, { wild: true, lvl, at: targetSpot(p, gap, angle) });
  q.prot = 0;
  q.roll = 0;
  q.shield = 0;
  q.stun = 1e9;
  q.moves = moves.slice();
  q.cd = [0, 0, 0, 0];
  q.aim = Math.PI;
  q.ad = gap;
  if (mh !== undefined) q.mh = mh;
  if (hp !== undefined) q.hp = hp;
  else if (mh !== undefined) q.hp = q.mh;
  return q;
};

// Record every projectile returned by shoot(); after each tick harvest assist shots from the stored references so
// shots that hit or expire during the same tick are still counted. `b.sup` may be assigned after shoot() returns.
const rigShoot = w => {
  const created = [];
  const events = [];
  const orig = w.shoot.bind(w);
  w.shoot = (...args) => {
    const b = orig(...args);
    if (b) created.push(b);
    return b;
  };
  const harvest = (dt = DT) => {
    w.tick(dt);
    for (const b of created) {
      if (!b.sup || b._assistSeen) continue;
      b._assistSeen = true;
      events.push({
        t: w.time,
        id: b.id,
        mv: b.mv,
        type: b.t,
        pw: b.pw,
        stabTypes: Array.isArray(b.stabTypes) ? [...b.stabTypes] : b.stabTypes,
        x: b.x,
        y: b.y,
        o: b.o,
        b,
      });
    }
  };
  const tick = (n, dt = DT) => {
    for (let i = 0; i < n; i++) harvest(dt);
  };
  return { created, events, harvest, tick };
};

const eventKey = events => events.map(ev => [ev.t, ev.id, ev.mv, ev.type, ev.pw, ev.stabTypes, ev.x, ev.y, ev.o]);
const sha = value =>
  crypto
    .createHash('sha256')
    .update(typeof value === 'string' ? value : JSON.stringify(value))
    .digest('hex');

const damagingTypes = (p, moves = p.moves) =>
  moves
    .map(mv => data.moves[mv])
    .filter(m => m && m.c !== 'status')
    .map(m => m.t);

// Runs an eligible fire-target setup (owner fire-only, water partner, fire target with huge HP) for `ticks`.
const eligibleRun = ({ seed = SEED, ticks = 3000, owner = {}, partner = {}, target = {} } = {}) => {
  const w = world({ seed });
  w.sizeEvade = () => 0;
  const p = addOwner(w, { moves: FIRE_ONLY, cd: [0, 0, 0, 0], ...owner });
  const m = addPartner(w, p, { sp: 'squirtle', lvl: 20, ...partner });
  const q = addTarget(w, p, { sp: 'charmander', gap: 80, mh: HUGE_HP, hp: HUGE_HP, ...target });
  const rig = rigShoot(w);
  rig.tick(ticks);
  return { w, p, m, q, rig };
};

test('ASSIST constants expose the landed cooldown and supplement threshold', () => {
  assert.ok(ASSIST && typeof ASSIST === 'object', 'ASSIST is exported from shared/rules.js');
  assert.equal(ASSIST.tick, 0.5, 'assist rolls every 0.5 s');
  assert.equal(ASSIST.chance, 0.25, 'assist chance per roll');
  assert.equal(ASSIST.cooldown, 3.0, 'per-partner assist cooldown');
  assert.equal(ASSIST.range, 380, 'assist target search range');
  assert.equal(ASSIST.power, 0.5, 'assist move power multiplier');
  assert.equal(ASSIST.cap, 0.12, 'assist per-hit damage cap');
  assert.equal(ASSIST.supplement, 1.25, 'super-effective supplement threshold');
});

test('weak fire target triggers assist even when the owner has a matching water move ready', () => {
  const w = world();
  w.sizeEvade = () => 0;
  const p = addOwner(w, { moves: ['water-gun', 'ember'], cd: [0, 0, 0, 0] });
  const m = addPartner(w, p);
  const q = addTarget(w, p, { sp: 'charmander', gap: 80, mh: HUGE_HP, hp: HUGE_HP });
  assert.equal(m.sp, 'squirtle');
  assert.equal(typeMul(data.types, 'water', data.pokemon[q.form].t), 2, 'water is super effective on the fire target');
  assert.ok(2 >= ASSIST.supplement, 'effectiveness meets the supplement threshold');
  assert.equal(p.moves.includes('water-gun'), true, 'owner has a ready water move');
  const rig = rigShoot(w);
  rig.tick(1800);
  assert.ok(rig.events.length > 0, 'a water assist fired at the weak fire target');
  assert.ok(
    rig.events.every(ev => ev.b.sup === true && ev.b.o === p.id),
    'every assist projectile is flagged and owned by the trainer',
  );
  assert.ok(
    rig.events.some(ev => ev.type === 'water'),
    'assist uses the partner move type',
  );
  assert.equal(q.dead, false, 'the high-HP target survives the run');
});

test('owner without a damaging move of the partner type still draws assists', () => {
  const w = world();
  w.sizeEvade = () => 0;
  const p = addOwner(w, { moves: FIRE_ONLY, cd: [0, 0, 0, 0] });
  const m = addPartner(w, p);
  const q = addTarget(w, p, { sp: 'pidgey', gap: 80, mh: HUGE_HP, hp: HUGE_HP });
  assert.equal(m.sp, 'squirtle');
  assert.equal(typeMul(data.types, 'water', data.pokemon[q.form].t), 1, 'water is neutral on pidgey');
  assert.equal(damagingTypes(p).includes('water'), false, 'owner has no damaging water move');
  const rig = rigShoot(w);
  rig.tick(3000);
  assert.ok(rig.events.length > 0, 'the water partner supplements a neutral target the owner cannot cover');
  assert.ok(
    rig.events.some(ev => ev.type === 'water'),
    'supplement shot uses the partner water type',
  );
});

test('owner matching slot on cooldown allows assist into a resisted target', () => {
  const w = world();
  w.sizeEvade = () => 0;
  const p = addOwner(w, { moves: ['water-gun', 'ember'], cd: [999, 0, 0, 0] });
  addPartner(w, p);
  const q = addTarget(w, p, { sp: 'squirtle', gap: 80, mh: HUGE_HP, hp: HUGE_HP });
  assert.equal(typeMul(data.types, 'water', data.pokemon[q.form].t), 0.5, 'water is resisted by squirtle');
  assert.ok(0.5 < ASSIST.supplement, 'resisted target is below the supplement threshold');
  const rig = rigShoot(w);
  rig.tick(3000);
  assert.ok(rig.events.length > 0, 'assist fires while the owner water slot is on cooldown');
  assert.ok(
    rig.events.every(ev => ev.type === 'water'),
    'the cooldown supplement shot is the partner water move',
  );
});

test('resisted target with owner matching slot ready gets zero assists over 6000 ticks', () => {
  const w = world();
  w.sizeEvade = () => 0;
  const p = addOwner(w, { moves: ['water-gun', 'ember'], cd: [0, 0, 0, 0] });
  addPartner(w, p);
  const q = addTarget(w, p, { sp: 'squirtle', gap: 80, mh: HUGE_HP, hp: HUGE_HP });
  assert.equal(typeMul(data.types, 'water', data.pokemon[q.form].t), 0.5);
  const rig = rigShoot(w);
  rig.tick(6000);
  assert.equal(rig.events.length, 0, 'no assist is rolled when the owner ready move already covers the resisted target');
  assert.equal(rig.created.filter(b => b.sup).length, 0, 'no assist projectile was created');
  assert.equal(
    w.proj.some(b => b.sup),
    false,
    'no assist projectile is in flight',
  );
  assert.equal(q.hp, HUGE_HP, 'the target took no assist damage');
});

test('immune target with owner matching slot ready gets zero assists over 6000 ticks', () => {
  const w = world();
  w.sizeEvade = () => 0;
  const p = addOwner(w, { moves: ['thunder-shock', 'ember'], cd: [0, 0, 0, 0] });
  const m = addPartner(w, p, { sp: 'pichu', lvl: 20 });
  assert.ok(
    m.moves.some(n => {
      const x = data.moves[n];
      return x && x.c !== 'status' && x.t === 'electric';
    }),
    'pichu has an own-type damaging move',
  );
  const q = addTarget(w, p, { sp: 'diglett', gap: 80, mh: HUGE_HP, hp: HUGE_HP });
  assert.equal(typeMul(data.types, 'electric', data.pokemon[q.form].t), 0, 'electric is immune on the ground target');
  const rig = rigShoot(w);
  rig.tick(6000);
  assert.equal(rig.events.length, 0, 'no assist is rolled against an immune target');
  assert.equal(rig.created.filter(b => b.sup).length, 0, 'no assist projectile was created');
  assert.equal(q.hp, HUGE_HP, 'the immune target took no assist damage');
});

test('partner with only status or off-type moves never assists over 6000 ticks', () => {
  for (const moves of [['growl'], ['ember']]) {
    const w = world();
    w.sizeEvade = () => 0;
    const p = addOwner(w, { moves: FIRE_ONLY, cd: [0, 0, 0, 0] });
    const m = addPartner(w, p, { sp: 'squirtle', lvl: 20, moves });
    assert.deepEqual(m.moves, moves, `partner keeps the test moveset ${moves.join(',')}`);
    addTarget(w, p, { sp: 'charmander', gap: 80, mh: HUGE_HP, hp: HUGE_HP });
    const rig = rigShoot(w);
    rig.tick(6000);
    assert.equal(rig.events.length, 0, `no assist for partner moves ${moves.join(',')}`);
    assert.equal(rig.created.filter(b => b.sup).length, 0, `no assist projectile for partner moves ${moves.join(',')}`);
  }
});

test('fainted partner never assists over 6000 ticks', () => {
  const w = world();
  w.sizeEvade = () => 0;
  const p = addOwner(w, { moves: FIRE_ONLY, cd: [0, 0, 0, 0] });
  const m = addPartner(w, p, { sp: 'squirtle', lvl: 20, fainted: true });
  addTarget(w, p, { sp: 'charmander', gap: 80, mh: HUGE_HP, hp: HUGE_HP });
  const rig = rigShoot(w);
  // Party regen would revive a 0-HP fainted mon after ~50 s; keep it fainted every tick so the guard is tested for the full run.
  for (let i = 0; i < 6000; i++) {
    m.hp = 0;
    m.fainted = true;
    rig.harvest(DT);
  }
  assert.equal(rig.events.length, 0, 'a fainted partner never fires assist shots');
  assert.equal(rig.created.filter(b => b.sup).length, 0, 'no assist projectile from a fainted partner');
});

test('no target in range means no assist over 6000 ticks', () => {
  const gap = ASSIST.range + 120;
  const w = world();
  w.sizeEvade = () => 0;
  const p = addOwner(w, { moves: FIRE_ONLY, cd: [0, 0, 0, 0] });
  addPartner(w, p);
  const q = addTarget(w, p, { sp: 'charmander', gap, mh: HUGE_HP, hp: HUGE_HP });
  const [fx, fy] = w.followerPos(p, 1);
  assert.ok(Math.hypot(q.x - fx, q.y - fy) > ASSIST.range, 'target sits outside assist range from the follower slot');
  const rig = rigShoot(w);
  rig.tick(6000);
  assert.equal(rig.events.length, 0, 'no assist fires without a target in range');
  assert.equal(rig.created.filter(b => b.sup).length, 0, 'no assist projectile created without a target');
});

test('owner in a duel gets no assist and followers keeps the early duel guard', () => {
  // Static guard: followers() keeps its early p.duel return before the assist shot.
  const src = fs.readFileSync(new URL('../shared/world/movement.js', import.meta.url), 'utf8');
  const at = src.indexOf('followers(p, dt) {');
  assert.ok(at >= 0, 'followers(p, dt) exists in shared/world/movement.js');
  const end = src.indexOf('\n    fly(', at);
  assert.ok(end > at, 'followers() body is followed by fly()');
  const body = src.slice(at, end);
  assert.ok(body.length > 0, 'followers() body was located');
  assert.match(body, /if\s*\(\s*p\.duel\s*\)\s*\{?\s*return\b/, 'followers() guards on p.duel');
  const guard = body.search(/if\s*\(\s*p\.duel\s*\)\s*\{?\s*return\b/);
  const shootAt = body.indexOf('this.shoot(');
  assert.ok(shootAt > guard, 'the p.duel return precedes the assist shoot call');

  const w = world();
  w.sizeEvade = () => 0;
  const p = addOwner(w, { moves: FIRE_ONLY, cd: [0, 0, 0, 0] });
  addPartner(w, p);
  const q = addTarget(w, p, { sp: 'charmander', gap: 80, mh: HUGE_HP, hp: HUGE_HP });
  p.duel = { id: q.id, t: 0 };
  q.duel = { id: p.id, t: 0 };
  p.supT = 0;
  p.supCds = [];
  const ticks = 600; // 20 s: fits inside DUEL.time and keeps the pair inside DUEL.leash
  assert.ok(ticks * DT < DUEL.time, 'duel test window fits inside the landed duel timeout');
  assert.ok(80 < DUEL.leash, 'the target stays inside the landed duel leash');
  const rig = rigShoot(w);
  rig.tick(ticks);
  assert.equal(rig.events.length, 0, 'no assist fires while the owner is in a duel');
  assert.equal(rig.created.filter(b => b.sup).length, 0, 'no assist projectile during the duel');
  assert.equal(
    w.proj.some(b => b.sup),
    false,
    'no assist projectile in flight during the duel',
  );
  assert.equal(q.hp, HUGE_HP, 'the duel target took no assist damage');
  assert.equal(p.duel?.id, q.id, 'duel is still active for the owner');
  assert.equal(q.duel?.id, p.id, 'duel is still active for the target');

  // Control: once the duel ends, the same eligible setup does assist.
  w.endDuel(p, 'gone');
  p.supT = 0;
  p.supCds = [];
  rig.tick(600);
  assert.ok(rig.events.length > 0, 'assists fire once the duel is over');
});

test('teammate-only nearby target in teams mode never draws an assist', () => {
  const w = world({ teams: true });
  w.sizeEvade = () => 0;
  const p = addOwner(w, { moves: FIRE_ONLY, cd: [0, 0, 0, 0] });
  const h = w.addPlayer('mate', 'squirtle', { lvl: 20, at: [p.x + 80, p.y] });
  h.prot = 0;
  h.roll = 0;
  h.shield = 0;
  h.stun = 1e9;
  h.moves = [];
  h.cd = [0, 0, 0, 0];
  h.aim = Math.PI;
  h.ad = 80;
  h.team = p.team;
  assert.ok(p.team && h.team === p.team, 'the nearby trainer is on the same side');
  addPartner(w, p, { sp: 'squirtle', lvl: 20 });
  const rig = rigShoot(w);
  rig.tick(6000);
  assert.equal(rig.events.length, 0, 'no assist is rolled against a same-team target');
  assert.equal(rig.created.filter(b => b.sup).length, 0, 'no assist projectile against a teammate');
  assert.equal(
    w.proj.some(b => b.sup),
    false,
    'no assist projectile in flight',
  );
  assert.equal(h.hp, h.mh, 'the teammate took no damage');
});

test('assist source uses only seeded randomness and no host clock', () => {
  for (const file of ['../shared/world/movement.js', '../shared/world/combat.js']) {
    const src = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.equal((src.match(/Math\.random/g) ?? []).length, 0, `${file} must not use Math.random`);
    for (const clock of ['Date.now', 'performance.now', 'new Date']) {
      assert.equal(src.includes(clock), false, `${file} must not read ${clock}`);
    }
  }
});

// ---- Leaf B: rate, determinism, identity, cooldown, snapshot ----

test('assist rate over 6000 ticks stays in the cooldown-gated band', () => {
  const w = world({ seed: SEED });
  w.sizeEvade = () => 0;
  const p = addOwner(w, { moves: FIRE_ONLY, cd: [0, 0, 0, 0] });
  addPartner(w, p, { sp: 'squirtle', lvl: 20 });
  addTarget(w, p, { sp: 'charmander', link: undefined, gap: 80, mh: HUGE_HP, hp: HUGE_HP });
  const rig = rigShoot(w);
  const N = 6000;
  rig.tick(N);
  const seconds = N * DT;
  const maxShots = Math.ceil(seconds / ASSIST.cooldown) + 1;
  const count = rig.events.length;
  assert.ok(count > 0, `assists fired over ${seconds}s: ${count}`);
  assert.ok(count >= 5, `assist count ${count} is inside the reasonable rate band (>= 5)`);
  assert.ok(count <= maxShots, `assist count ${count} respects the cooldown-gated ceiling ${maxShots}`);
  assert.ok(count <= 68, `assist count ${count} fits the 200 s / 3 s cooldown ceiling`);
  assert.ok(
    rig.events.every(ev => ev.b.sup === true),
    'every counted event is an assist projectile',
  );
  assert.ok(
    rig.events.every(ev => Number.isFinite(ev.pw) && ev.pw > 0),
    'every assist projectile has finite positive power',
  );
  assert.ok(
    rig.events.every(ev => ev.o === p.id),
    'every assist projectile belongs to the owner',
  );
});

test('same seed and ticks produce identical assist shot events and world hashes', () => {
  const run = seed => {
    const w = world({ seed });
    w.sizeEvade = () => 0;
    const p = addOwner(w, { moves: FIRE_ONLY, cd: [0, 0, 0, 0] });
    addPartner(w, p, { sp: 'squirtle', lvl: 20 });
    addTarget(w, p, { sp: 'charmander', gap: 80, mh: HUGE_HP, hp: HUGE_HP });
    const rig = rigShoot(w);
    rig.tick(1800);
    return {
      events: rig.events,
      eventHash: sha(JSON.stringify(eventKey(rig.events))),
      worldHash: sha(JSON.stringify([w.snapshot(), w.mine(p)])),
      count: rig.events.length,
    };
  };
  const a = run(SEED);
  const b = run(SEED);
  assert.ok(a.count > 0, 'the same-seed run produced assist shots');
  assert.equal(a.count, b.count, 'assist shot counts match for the same seed');
  assert.equal(a.eventHash, b.eventHash, 'assist shot event hashes match for the same seed');
  assert.equal(a.worldHash, b.worldHash, 'snapshot+mine world hashes match for the same seed');
  assert.deepEqual(eventKey(a.events), eventKey(b.events), 'assist shot timings, positions and types match');
  assert.match(a.worldHash, /^[0-9a-f]{64}$/, 'the world hash is a sha256 hex digest');
});

test('different seeds produce different assist timings or counts', () => {
  const run = seed => {
    const w = world({ seed });
    w.sizeEvade = () => 0;
    const p = addOwner(w, { moves: FIRE_ONLY, cd: [0, 0, 0, 0] });
    addPartner(w, p, { sp: 'squirtle', lvl: 20 });
    addTarget(w, p, { sp: 'charmander', gap: 80, mh: HUGE_HP, hp: HUGE_HP });
    const rig = rigShoot(w);
    rig.tick(6000);
    return { events: rig.events, count: rig.events.length, hash: sha(JSON.stringify(eventKey(rig.events))) };
  };
  const a = run(20261219);
  const b = run(20261220);
  assert.ok(a.count > 0, 'seed A produced assists');
  assert.ok(b.count > 0, 'seed B produced assists');
  assert.notEqual(a.hash, b.hash, 'different seeds produce different assist event timings/counts');
  assert.notDeepEqual(eventKey(a.events), eventKey(b.events), 'different seeds do not replay the same assist events');
});

test('at most one assist projectile is created per tick with two eligible partners', () => {
  const w = world({ seed: SEED });
  w.sizeEvade = () => 0;
  const p = addOwner(w, { moves: FIRE_ONLY, cd: [0, 0, 0, 0] });
  const m0 = addPartner(w, p, { sp: 'squirtle', lvl: 20, moves: ['water-gun'] });
  const m1 = addPartner(w, p, { sp: 'squirtle', lvl: 20, moves: ['water-gun'] });
  assert.equal(p.party.length, 2, 'two partners are benched');
  assert.equal(m0.sp, 'squirtle');
  assert.equal(m1.sp, 'squirtle');
  addTarget(w, p, { sp: 'charmander', gap: 80, mh: HUGE_HP, hp: HUGE_HP });
  const rig = rigShoot(w);
  let maxPerTick = 0;
  let maxTick = -1;
  for (let i = 0; i < 1800; i++) {
    const before = rig.events.length;
    rig.harvest(DT);
    const createdThisTick = rig.events.length - before;
    if (createdThisTick > maxPerTick) {
      maxPerTick = createdThisTick;
      maxTick = i;
    }
    assert.ok(createdThisTick <= 1, `tick ${i}: ${createdThisTick} assist projectiles created in one tick`);
  }
  assert.ok(rig.events.length > 0, 'two-partner setup produced at least one assist shot');
  assert.ok(maxPerTick <= 1, `maximum assist projectiles per tick ${maxPerTick} at tick ${maxTick}`);
});

test('cooldown blocks repeat assists from the same partner slot inside ASSIST.cooldown', () => {
  const { rig } = eligibleRun({ ticks: 6000 });
  assert.ok(rig.events.length >= 2, `at least two assists fired: ${rig.events.length}`);
  for (let i = 1; i < rig.events.length; i++) {
    const gap = rig.events[i].t - rig.events[i - 1].t;
    assert.ok(gap >= ASSIST.cooldown - 1e-6, `assist gap ${gap}s at event ${i} is at least ASSIST.cooldown ${ASSIST.cooldown}s`);
  }
  assert.ok(
    rig.events.every(ev => ev.o === rig.events[0].o),
    'all shots belong to the same partner owner',
  );
});

test('assist projectile carries partner identity and level-scaled power', () => {
  const firstShot = partnerLvl => {
    const w = world({ seed: SEED });
    w.sizeEvade = () => 0;
    const p = addOwner(w, { lvl: 20, moves: FIRE_ONLY, cd: [0, 0, 0, 0] });
    const m = addPartner(w, p, { sp: 'squirtle', lvl: partnerLvl, moves: ['water-gun'] });
    const q = addTarget(w, p, { sp: 'charmander', gap: 80, mh: HUGE_HP, hp: HUGE_HP });
    const rig = rigShoot(w);
    for (let i = 0; i < 3000 && rig.events.length === 0; i++) rig.harvest(DT);
    assert.ok(rig.events.length > 0, `partner level ${partnerLvl} fired an assist`);
    return { p, m, q, ev: rig.events[0], b: rig.events[0].b };
  };
  const base = firstShot(20);
  const high = firstShot(50);
  const low = firstShot(5);
  for (const [label, shot] of [
    ['base', base],
    ['high', high],
    ['low', low],
  ]) {
    const { b, p, m } = shot;
    assert.equal(b.sup, true, `${label}: assist projectile is flagged with sup === true`);
    assert.ok(Number.isFinite(b.pw) && b.pw > 0, `${label}: b.pw is finite and positive (${b.pw})`);
    assert.equal(b.t, 'water', `${label}: projectile type is the partner water type`);
    assert.equal(b.mv, 'water-gun', `${label}: projectile move is the partner move`);
    assert.equal(b.o, p.id, `${label}: projectile owner is the trainer`);
    assert.deepEqual(b.stabTypes, data.pokemon[m.form].t, `${label}: stabTypes match the partner form types`);
    assert.deepEqual(b.stabTypes, ['water'], `${label}: partner STAB types are water`);
    assert.ok(b.stabTypes.includes(b.t), `${label}: projectile move type is own-type for the partner`);
    assert.ok(p.types.includes('fire') && !p.types.includes('water'), `${label}: owner type differs from partner type`);
  }
  const highRatio = high.b.pw / base.b.pw;
  const lowRatio = low.b.pw / base.b.pw;
  assert.ok(Math.abs(highRatio - 1.5) < 1e-6, `level 50 partner power ratio ${highRatio} is capped at 1.5x`);
  assert.ok(Math.abs(lowRatio - 0.5) < 1e-6, `level 5 partner power ratio ${lowRatio} is floored at 0.5x`);
});

test('assist damage uses partner move type and STAB, not the owner type', () => {
  const w = world({ seed: SEED });
  w.sizeEvade = () => 0;
  const p = addOwner(w, { lvl: 20, moves: ['ember'], cd: [0, 0, 0, 0] });
  addPartner(w, p, { sp: 'squirtle', lvl: 20, moves: ['water-gun'] });
  const q = addTarget(w, p, { sp: 'rhyhorn', lvl: 20, gap: 80 });
  assert.deepEqual([...q.types].sort(), ['ground', 'rock'], 'target is a ground/rock Pokemon');
  assert.equal(typeMul(data.types, 'water', q.types), 4, 'water is 4x effective on the target');
  assert.equal(typeMul(data.types, 'fire', q.types), 0.5, 'owner fire is resisted by the target');
  assert.ok(p.types.includes('fire') && !p.types.includes('water'), 'owner fire type differs from partner water type');
  assert.equal(q.hp, q.mh, 'target starts at full HP');
  w.flush();
  const rig = rigShoot(w);
  const hp0 = q.hp;
  const seen = [];
  for (let i = 0; i < 1800 && q.hp === hp0; i++) {
    rig.harvest(DT);
    for (const f of w.fx) seen.push(f);
    w.flush();
  }
  assert.ok(rig.events.length > 0, 'the water partner fired an assist at the target');
  assert.ok(q.hp < hp0, 'the target lost HP to the assist');
  const ev = rig.events[0];
  assert.equal(ev.b.t, 'water', 'assist projectile is water-typed');
  assert.equal(ev.b.mv, 'water-gun');
  assert.deepEqual(ev.b.stabTypes, ['water'], 'assist projectile carries the partner water STAB types');
  const dmgFx = seen.filter(f => f.k === 'dmg' && f.id === q.id);
  assert.ok(dmgFx.length > 0, 'the assist produced a damage event on the target');
  assert.ok(
    dmgFx.some(f => f.by === p.id && f.e === 4 && f.v > 0),
    `assist damage is super effective water (4x), not resisted owner fire; got ${JSON.stringify(dmgFx.map(f => ({ by: f.by, e: f.e, v: f.v })))}`,
  );
  assert.equal(
    dmgFx.some(f => f.e === 0.5),
    false,
    'no resisted fire damage was dealt to the target',
  );
  assert.equal(q.dead, false, 'the target survives the first assist hit');
  assert.equal(w.players.has(q.id), true, 'the target remains in the world');
});

test('snapshot and mine expose assist cooldown state as JSON-serializable data', () => {
  const w = world({ seed: SEED });
  w.sizeEvade = () => 0;
  const p = addOwner(w, { moves: FIRE_ONLY, cd: [0, 0, 0, 0] });
  addPartner(w, p, { sp: 'squirtle', lvl: 20 });
  addTarget(w, p, { sp: 'charmander', gap: 80, mh: HUGE_HP, hp: HUGE_HP });

  const s0 = w.snapshot();
  const pe0 = s0.p.find(e => e.id === p.id);
  assert.ok(pe0 && pe0.sup && typeof pe0.sup === 'object', 'snapshot player entry exposes sup');
  assert.ok(Array.isArray(pe0.sup.cd), 'initial snapshot sup.cd is an array');
  assert.ok(
    pe0.sup.cd.every(v => v === 0),
    'initial snapshot sup.cd entries are zero',
  );
  assert.equal(typeof pe0.sup.t, 'number', 'initial snapshot sup.t is a number');
  assert.equal(pe0.sup.t, 0, 'initial snapshot sup.t is zero');
  const round0 = JSON.parse(JSON.stringify(s0));
  assert.deepEqual(round0.p.find(e => e.id === p.id).sup, pe0.sup, 'initial snapshot sup survives JSON round trip');
  const mine0 = w.mine(p);
  assert.ok(mine0.sup && typeof mine0.sup === 'object', 'mine exposes sup');
  assert.ok(Array.isArray(mine0.sup.cd) && mine0.sup.cd.every(v => v === 0), 'initial mine sup.cd entries are zero');
  assert.equal(mine0.sup.t, 0, 'initial mine sup.t is zero');
  assert.deepEqual(JSON.parse(JSON.stringify(mine0)).sup, mine0.sup, 'initial mine sup survives JSON round trip');

  const rig = rigShoot(w);
  for (let i = 0; i < 3000 && rig.events.length === 0; i++) rig.harvest(DT);
  assert.ok(rig.events.length > 0, 'an assist fired');
  const s1 = w.snapshot();
  const pe1 = s1.p.find(e => e.id === p.id);
  const mine1 = w.mine(p);
  assert.ok(pe1 && pe1.sup && typeof pe1.sup === 'object', 'snapshot player entry still exposes sup');
  assert.ok(Array.isArray(pe1.sup.cd), 'snapshot sup.cd remains an array');
  assert.ok(pe1.sup.cd.length >= 1, 'snapshot sup.cd records the partner cooldown slot');
  assert.ok(
    pe1.sup.cd.every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0),
    'snapshot sup.cd values are finite non-negative numbers',
  );
  assert.ok(
    pe1.sup.cd.some(v => v > 0),
    `snapshot sup.cd shows an active cooldown after an assist: ${JSON.stringify(pe1.sup.cd)}`,
  );
  assert.ok(typeof pe1.sup.t === 'number' && Number.isFinite(pe1.sup.t) && pe1.sup.t > 0, `snapshot sup.t advances after an assist roll: ${pe1.sup.t}`);
  const round1 = JSON.parse(JSON.stringify(s1));
  assert.deepEqual(round1.p.find(e => e.id === p.id).sup, pe1.sup, 'active snapshot sup survives JSON round trip');
  assert.ok(mine1.sup && Array.isArray(mine1.sup.cd), 'mine exposes active sup.cd');
  assert.ok(
    mine1.sup.cd.some(v => typeof v === 'number' && v > 0),
    'mine sup.cd shows an active cooldown after an assist',
  );
  assert.deepEqual(mine1.sup, pe1.sup, 'mine.sup and snapshot player sup agree on the cooldown state');
  assert.deepEqual(JSON.parse(JSON.stringify(mine1)).sup, mine1.sup, 'active mine sup survives JSON round trip');
});
