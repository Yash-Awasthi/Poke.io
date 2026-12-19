// Partner assist (BR-ASSIST, user_requirement.md item 11): benched partners randomly add an own-type attack
// when they can supplement the active Pokemon. Covers ASSIST constants, supplement positives and negatives,
// range/fainted/zero-HP/dead/duel/team suppression, and the no-host-randomness static guards.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World, T } from '../shared/sim.js';
import { ASSIST, DUEL, sameTeam, typeMul } from '../shared/rules.js';

// Prefer the fetched data set; fall back to the committed fixture so the file stays green on a fresh clone.
const FULL = new URL('../data/game.json', import.meta.url);
const SOURCE = fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(SOURCE));
const FULL_DATA = SOURCE === FULL;

const DT = 1 / 30;
const SEED = 20261219;

const world = (opts = {}) => {
  const w = new World(data, { seed: SEED, wilds: 0, events: false, ...opts });
  w.solid = () => false;
  w.tile = () => T.GRASS;
  return w;
};

const idle = (w, p, extra = {}) => w.setInput(p, { ix: 0, iy: 0, aim: 0, ad: 70, use: -1, dodge: false, ...extra });

const addOwner = (w, { sp = 'charmander', lvl = 20, at = [3000, 3000], moves, cd, aim = 0 } = {}) => {
  const p = w.addPlayer('p', sp, { lvl, at });
  p.prot = 0;
  if (moves) p.moves = [...moves];
  if (cd) p.cd = [...cd];
  idle(w, p, { aim });
  return p;
};

const addPartner = (w, p, { sp = 'squirtle', lvl = 20, moves, iv = [31, 31, 31, 31, 31, 31], nat = 0, fainted = false } = {}) => {
  const extra = { iv: [...iv], nat };
  if (moves) extra.moves = [...moves];
  const m = w.makeMon(sp, lvl, extra);
  if (fainted) {
    m.fainted = true;
    m.hp = 0;
  }
  const given = w.giveMon(p, m);
  assert.equal(given?.to, 'party', `partner ${sp} joins the party`);
  return p.party[p.party.length - 1];
};

const targetSpot = (p, gap = 80, angle = 0) => [p.x + Math.cos(angle) * gap, p.y + Math.sin(angle) * gap];

const addTarget = (w, p, { sp = 'charmander', lvl = 20, gap = 80, angle = 0, hp, mh, moves = [] } = {}) => {
  const q = w.addPlayer('', sp, { wild: true, lvl, at: targetSpot(p, gap, angle) });
  q.prot = 0;
  q.roll = 0;
  q.shield = 0;
  q.stun = 1e9;
  q.moves = [...moves];
  q.cd = [0, 0, 0, 0];
  q.aim = Math.PI;
  q.ad = gap;
  if (mh !== undefined) q.mh = mh;
  if (hp !== undefined) q.hp = hp;
  else if (mh !== undefined) q.hp = q.mh;
  return q;
};

const rigShoot = w => {
  const created = [];
  const events = [];
  const shoot = w.shoot.bind(w);
  const seen = new WeakSet();
  w.shoot = (...args) => {
    const b = shoot(...args);
    if (b) created.push(b);
    return b;
  };
  const harvest = (dt = DT) => {
    w.tick(dt);
    for (const b of created) {
      if (b.sup && !seen.has(b)) {
        seen.add(b);
        events.push({ t: w.time, id: b.id, mv: b.mv, type: b.t, pw: b.pw, stabTypes: Array.isArray(b.stabTypes) ? [...b.stabTypes] : b.stabTypes, x: b.x, y: b.y, o: b.o, b });
      }
    }
  };
  const tick = (n, dt = DT) => {
    for (let i = 0; i < n; i++) harvest(dt);
  };
  return { created, events, harvest, tick };
};

const eventKey = events => events.map(ev => [ev.t, ev.id, ev.mv, ev.type, ev.pw, ev.stabTypes, ev.x, ev.y, ev.o]);

const runAssist = ({ seed = SEED, ticks = 6000, setup } = {}) => {
  const w = world({ seed });
  const rig = rigShoot(w);
  if (setup) setup(w, rig);
  rig.tick(ticks);
  return { w, rig, created: rig.created, events: rig.events };
};

test('ASSIST constants expose the landed cooldown and supplement threshold', () => {
  assert.equal(typeof ASSIST, 'object', 'shared/rules.js exports an ASSIST constants object');
  assert.ok(ASSIST && !Array.isArray(ASSIST), 'ASSIST is a plain constants object');
  assert.ok(Number.isFinite(ASSIST.cooldown) && ASSIST.cooldown > 0, `ASSIST.cooldown must be a finite positive number, got ${ASSIST.cooldown}`);
  assert.ok(Math.abs(ASSIST.cooldown - 3) < 1e-9, `ASSIST.cooldown expected 3.0 s, got ${ASSIST.cooldown}`);
  assert.ok(Number.isFinite(ASSIST.supplement) && ASSIST.supplement > 0, `ASSIST.supplement must be a finite positive number, got ${ASSIST.supplement}`);
  assert.ok(Math.abs(ASSIST.supplement - 1.25) < 1e-9, `ASSIST.supplement expected 1.25, got ${ASSIST.supplement}`);
  for (const key of ['tick', 'chance', 'range', 'power', 'scale', 'cap']) {
    if (key in ASSIST) assert.ok(Number.isFinite(ASSIST[key]) && ASSIST[key] >= 0, `ASSIST.${key} must be finite and non-negative, got ${ASSIST[key]}`);
  }
  if ('chance' in ASSIST) assert.ok(ASSIST.chance > 0 && ASSIST.chance <= 1, `ASSIST.chance must be in (0, 1], got ${ASSIST.chance}`);
  if ('range' in ASSIST) assert.ok(ASSIST.range > 0, `ASSIST.range must be positive, got ${ASSIST.range}`);
  if ('cap' in ASSIST) assert.ok(ASSIST.cap > 0 && ASSIST.cap <= 1, `ASSIST.cap must be in (0, 1], got ${ASSIST.cap}`);
});

test('a super-effective target triggers an assist even when the owner has a matching move ready', () => {
  const w = world();
  assert.equal(data.moves['water-gun']?.t, 'water', 'water-gun is a water move in the loaded data');
  const p = addOwner(w, { sp: 'charmander', lvl: 20, moves: ['water-gun', 'ember'], cd: [0, 0, 0, 0] });
  assert.equal(p.moves[0], 'water-gun', 'the owner has a water move in slot 0');
  assert.equal(p.cd[0], 0, 'the owner matching slot starts ready');
  const partner = addPartner(w, p, { sp: 'squirtle', lvl: 20 });
  assert.ok(
    partner.moves.some(mv => data.moves[mv] && data.moves[mv].c !== 'status' && data.moves[mv].t === 'water'),
    'the partner has an own-type damaging water move',
  );
  addTarget(w, p, { sp: 'charmander', lvl: 20, gap: 80, mh: 1e9, hp: 1e9 });
  const eff = typeMul(data.types, 'water', ['fire']);
  assert.equal(eff, 2, 'water is super effective against fire');
  assert.ok(eff >= ASSIST.supplement, 'the target is weak enough for the super-effective branch');
  const rig = rigShoot(w);
  rig.tick(1800);
  assert.ok(rig.events.length > 0, 'a weak target draws at least one partner assist despite the ready matching slot');
  assert.ok(
    rig.events.every(ev => ev.type === 'water'),
    'every squirtle assist uses the water type',
  );
});

test('an owner without a damaging move of the partner type still gets assisted against a neutral target', () => {
  const w = world();
  const ownerMoves = ['ember', 'flamethrower'].filter(mv => data.moves[mv]);
  assert.ok(ownerMoves.length > 0, 'at least one fire move exists in the loaded data');
  const ownerTypes = ownerMoves.filter(mv => data.moves[mv].c !== 'status').map(mv => data.moves[mv].t);
  assert.equal(ownerTypes.includes('water'), false, 'the owner has no damaging water move');
  const p = addOwner(w, { sp: 'charmander', lvl: 20, moves: ownerMoves, cd: [0, 0, 0, 0] });
  const partner = addPartner(w, p, { sp: 'squirtle', lvl: 20 });
  assert.ok(
    partner.moves.some(mv => data.moves[mv] && data.moves[mv].c !== 'status' && data.moves[mv].t === 'water'),
    'the partner has an own-type damaging water move',
  );
  const q = addTarget(w, p, { sp: 'pidgey', lvl: 20, gap: 80, mh: 1e9, hp: 1e9 });
  assert.deepEqual(q.types, ['normal', 'flying'], 'the target is normal/flying');
  const eff = typeMul(data.types, 'water', ['normal', 'flying']);
  assert.equal(eff, 1, 'water is neutral against pidgey');
  assert.ok(eff > 0 && eff < ASSIST.supplement, 'the target is not weak enough for the super-effective branch');
  const rig = rigShoot(w);
  rig.tick(3000);
  assert.ok(rig.events.length > 0, 'coverage branch: the partner assists because the owner has no water damaging move');
  assert.ok(
    rig.events.every(ev => ev.type === 'water'),
    'every squirtle assist uses the water type',
  );
});

test('an owner whose matching-type slot is on cooldown still gets assisted against a resisted target', () => {
  const w = world();
  const p = addOwner(w, { sp: 'charmander', lvl: 20, moves: ['water-gun', 'ember'], cd: [999, 0, 0, 0] });
  assert.equal(p.moves[0], 'water-gun', 'the matching water move sits in slot 0');
  assert.ok(p.cd[0] > 0, 'the matching slot starts on cooldown');
  const partner = addPartner(w, p, { sp: 'squirtle', lvl: 20 });
  assert.ok(
    partner.moves.some(mv => data.moves[mv] && data.moves[mv].c !== 'status' && data.moves[mv].t === 'water'),
    'the partner has an own-type damaging water move',
  );
  const q = addTarget(w, p, { sp: 'squirtle', lvl: 20, gap: 80, mh: 1e9, hp: 1e9 });
  assert.deepEqual(q.types, ['water'], 'the target is water type');
  const eff = typeMul(data.types, 'water', ['water']);
  assert.equal(eff, 0.5, 'water resists water');
  assert.ok(eff > 0 && eff < ASSIST.supplement, 'the resisted target is below the super-effective branch');
  const rig = rigShoot(w);
  rig.tick(3000);
  assert.ok(rig.events.length > 0, 'the partner assists while the owner matching slot is cooling down');
  assert.ok(
    rig.events.every(ev => ev.type === 'water'),
    'every squirtle assist uses the water type',
  );
  assert.ok(p.cd[0] > 0, 'the owner matching slot is still on cooldown at the end');
});

test('an eligible target behind the owner is still assisted', () => {
  const w = world();
  const p = addOwner(w, { sp: 'charmander', lvl: 20, moves: ['water-gun', 'ember'], cd: [0, 0, 0, 0] });
  addPartner(w, p, { sp: 'squirtle', lvl: 20 });
  const q = addTarget(w, p, { sp: 'charmander', lvl: 20, gap: 80, angle: Math.PI, mh: 1e9, hp: 1e9 });
  assert.ok(Math.hypot(q.x - p.x, q.y - p.y) <= ASSIST.range, 'the target behind the owner starts inside ASSIST.range');
  const rig = rigShoot(w);
  rig.tick(1800);
  assert.ok(rig.events.length > 0, 'a target behind the owner is eligible for a partner assist');
  assert.ok(
    rig.events.every(ev => ev.type === 'water'),
    'every squirtle assist uses the water type',
  );
});

test('a resisted target draws no assist when the owner has the matching move ready', () => {
  const w = world();
  const p = addOwner(w, { sp: 'charmander', lvl: 20, moves: ['water-gun', 'ember'], cd: [0, 0, 0, 0] });
  addPartner(w, p, { sp: 'squirtle', lvl: 20 });
  const q = addTarget(w, p, { sp: 'squirtle', lvl: 20, gap: 80, mh: 1e9, hp: 1e9 });
  const eff = typeMul(data.types, 'water', ['water']);
  assert.equal(eff, 0.5, 'water resists water');
  assert.ok(eff > 0 && eff < ASSIST.supplement, 'the resisted target is below ASSIST.supplement');
  assert.equal(p.moves[0], 'water-gun', 'the owner has a damaging water move in slot 0');
  assert.equal(p.cd[0], 0, 'the matching slot is ready');
  const rig = rigShoot(w);
  rig.tick(6000);
  assert.equal(rig.events.length, 0, 'no assist fires when the target resists and the owner matching move is ready');
  assert.equal(
    w.proj.some(b => b.sup),
    false,
    'no assist projectile is live after the run',
  );
  assert.ok(w.players.has(q.id), 'the target is still in the world');
});

test('an immune target draws no assist even when the partner has a damaging move', () => {
  const w = world();
  assert.ok(data.moves['thunder-shock'], 'thunder-shock exists in the loaded data');
  assert.equal(data.moves['thunder-shock'].t, 'electric', 'thunder-shock is an electric move');
  const p = addOwner(w, { sp: 'charmander', lvl: 20, moves: ['thunder-shock', 'ember'], cd: [0, 0, 0, 0] });
  const partner = addPartner(w, p, { sp: 'pichu', lvl: 20 });
  assert.ok(
    partner.moves.some(mv => data.moves[mv] && data.moves[mv].c !== 'status' && data.moves[mv].t === 'electric'),
    'the partner has an own-type damaging electric move',
  );
  const q = addTarget(w, p, { sp: 'diglett', lvl: 20, gap: 80, mh: 1e9, hp: 1e9 });
  assert.deepEqual(q.types, ['ground'], 'the target is ground type');
  const eff = typeMul(data.types, 'electric', ['ground']);
  assert.equal(eff, 0, 'electric is immune against ground');
  const rig = rigShoot(w);
  rig.tick(6000);
  assert.equal(rig.events.length, 0, 'an immune target never draws an assist');
  assert.equal(
    w.proj.some(b => b.sup),
    false,
    'no assist projectile is live after the run',
  );
  assert.ok(w.players.has(q.id), 'the target is still in the world');
});

test('a partner with only a status move never assists', () => {
  const w = world();
  assert.ok(data.moves.growl && data.moves.growl.c === 'status', 'growl is a status move in the loaded data');
  const p = addOwner(w, { sp: 'charmander', lvl: 20, moves: ['water-gun', 'ember'], cd: [0, 0, 0, 0] });
  const partner = addPartner(w, p, { sp: 'squirtle', lvl: 20, moves: ['growl'] });
  assert.deepEqual(partner.moves, ['growl'], 'the partner only knows growl');
  addTarget(w, p, { sp: 'charmander', lvl: 20, gap: 80, mh: 1e9, hp: 1e9 });
  const rig = rigShoot(w);
  rig.tick(3000);
  assert.equal(rig.events.length, 0, 'a status-only partner fires no assist');
  assert.equal(
    w.proj.some(b => b.sup),
    false,
    'no assist projectile is live after the run',
  );
});

test('a partner with only an off-type damaging move never assists', () => {
  const w = world();
  assert.ok(data.moves.ember && data.moves.ember.c !== 'status' && data.moves.ember.t === 'fire', 'ember is a damaging fire move in the loaded data');
  // The owner knows no fire move, so only the partner own-type check blocks its off-type ember against a fire target.
  const p = addOwner(w, { sp: 'charmander', lvl: 20, moves: ['water-gun'], cd: [0, 0, 0, 0] });
  assert.equal(
    p.moves.some(mv => data.moves[mv].c !== 'status' && data.moves[mv].t === 'fire'),
    false,
    'the owner has no fire move',
  );
  const partner = addPartner(w, p, { sp: 'squirtle', lvl: 20, moves: ['ember'] });
  assert.deepEqual(partner.moves, ['ember'], 'the partner only knows the off-type ember');
  assert.deepEqual(data.pokemon[partner.form].t, ['water'], 'the partner form is water type');
  addTarget(w, p, { sp: 'charmander', lvl: 20, gap: 80, mh: 1e9, hp: 1e9 });
  const rig = rigShoot(w);
  rig.tick(3000);
  assert.equal(rig.events.length, 0, 'an off-type partner move fires no assist');
  assert.equal(
    w.proj.some(b => b.sup),
    false,
    'no assist projectile is live after the run',
  );
});

test('a fainted partner never assists', () => {
  const w = world();
  const p = addOwner(w, { sp: 'charmander', lvl: 20, moves: ['water-gun', 'ember'], cd: [0, 0, 0, 0] });
  const partner = addPartner(w, p, { sp: 'squirtle', lvl: 20, fainted: true });
  assert.equal(partner.fainted, true, 'the partner starts fainted');
  assert.equal(partner.hp, 0, 'the fainted partner starts at zero HP');
  addTarget(w, p, { sp: 'charmander', lvl: 20, gap: 80, mh: 1e9, hp: 1e9 });
  const rig = rigShoot(w);
  // Party HP regenerates each tick, so keep the partner fainted at zero HP before every tick.
  for (let i = 0; i < 6000; i++) {
    partner.fainted = true;
    partner.hp = 0;
    rig.harvest();
  }
  assert.equal(rig.events.length, 0, 'a fainted partner fires no assist across 6000 ticks');
  assert.equal(
    w.proj.some(b => b.sup),
    false,
    'no assist projectile is live after the run',
  );
});

test('a zero-HP partner without the fainted flag never assists', () => {
  const w = world();
  const p = addOwner(w, { sp: 'charmander', lvl: 20, moves: ['water-gun', 'ember'], cd: [0, 0, 0, 0] });
  const partner = addPartner(w, p, { sp: 'squirtle', lvl: 20 });
  // Party regen adds 1% max HP per second before followers() runs; zero max HP keeps hp at 0 through each tick.
  partner.fainted = false;
  partner.mh = 0;
  partner.hp = 0;
  addTarget(w, p, { sp: 'charmander', lvl: 20, gap: 80, mh: 1e9, hp: 1e9 });
  const rig = rigShoot(w);
  rig.tick(300);
  assert.equal(rig.events.length, 0, 'a partner at zero HP fires no assist even without the fainted flag');
  assert.equal(
    w.proj.some(b => b.sup),
    false,
    'no assist projectile is live after the run',
  );
  assert.equal(partner.hp, 0, 'party regen cannot lift a zero-max-HP partner above zero');
});

test('no assist fires when the only target is beyond ASSIST.range', () => {
  const w = world();
  assert.ok(Number.isFinite(ASSIST.range) && ASSIST.range > 0, 'ASSIST.range is a finite positive number');
  const gap = ASSIST.range + 200;
  const p = addOwner(w, { sp: 'charmander', lvl: 20, moves: ['water-gun', 'ember'], cd: [0, 0, 0, 0] });
  addPartner(w, p, { sp: 'squirtle', lvl: 20 });
  const q = addTarget(w, p, { sp: 'charmander', lvl: 20, gap, mh: 1e9, hp: 1e9 });
  assert.ok(Math.hypot(q.x - p.x, q.y - p.y) > ASSIST.range, 'the target starts beyond ASSIST.range');
  const rig = rigShoot(w);
  rig.tick(6000);
  assert.equal(rig.events.length, 0, 'no assist fires when no target is inside ASSIST.range');
  assert.equal(
    w.proj.some(b => b.sup),
    false,
    'no assist projectile is live after the run',
  );
  assert.ok(w.players.has(q.id), 'the target is still in the world');
  assert.ok(Math.hypot(q.x - p.x, q.y - p.y) > ASSIST.range, 'the target stayed beyond ASSIST.range for the whole run');
});

test('followers() guards on p.duel before any shoot logic', () => {
  const src = fs.readFileSync(new URL('../shared/world/movement.js', import.meta.url), 'utf8');
  const at = src.indexOf('followers(p, dt) {');
  assert.ok(at >= 0, 'followers(p, dt) exists in shared/world/movement.js');
  const flyAt = src.indexOf('\n    fly(', at);
  assert.ok(flyAt > at, 'fly( follows followers() in shared/world/movement.js');
  const body = src.slice(at, flyAt);
  assert.ok(body.length > 0, 'followers() body was located');
  const guard = body.match(/if\s*\(\s*p\.duel\s*\)\s*\{?\s*return\b/);
  assert.ok(guard, 'followers() guards on p.duel');
  const shootAt = body.indexOf('shoot(');
  if (shootAt >= 0) assert.ok(guard.index < shootAt, 'the p.duel guard runs before any shoot/assist logic');
});

test('an owner in a catch duel draws no assist', () => {
  const w = world();
  const p = addOwner(w, { sp: 'charmander', lvl: 20, moves: ['water-gun', 'ember'], cd: [0, 0, 0, 0] });
  addPartner(w, p, { sp: 'squirtle', lvl: 20 });
  const q = addTarget(w, p, { sp: 'charmander', lvl: 20, gap: 80, mh: 1e9, hp: 1e9 });
  p.duel = { id: q.id, t: 0 };
  q.duel = { id: p.id, t: 0 };
  const ticks = 600;
  assert.ok(ticks * DT < DUEL.time, 'the duel suppression window fits inside DUEL.time');
  assert.ok(80 < DUEL.leash, 'the target stays inside DUEL.leash');
  const rig = rigShoot(w);
  rig.tick(ticks);
  assert.equal(rig.events.length, 0, 'no partner assist fires while the owner is in a duel');
  assert.equal(
    w.proj.some(b => b.sup),
    false,
    'no assist projectile is live after the duel window',
  );
  assert.equal(p.duel?.id, q.id, 'the duel is still active for the owner');
  assert.equal(q.duel?.id, p.id, 'the duel is still active for the target');
});

test('a teammate-only target in teams mode draws no assist', () => {
  const w = world({ teams: true });
  const ownerMoves = ['ember', 'flamethrower'].filter(mv => data.moves[mv]);
  const p = addOwner(w, { sp: 'charmander', lvl: 20, moves: ownerMoves, cd: [0, 0, 0, 0] });
  assert.equal(
    p.moves.some(mv => data.moves[mv].c !== 'status' && data.moves[mv].t === 'water'),
    false,
    'the owner has no water damaging move',
  );
  const h = w.addPlayer('mate', 'squirtle', { lvl: 20, at: [p.x + 80, p.y] });
  h.prot = 0;
  h.stun = 1e9;
  h.moves = [];
  h.team = p.team;
  assert.ok(p.team, 'the owner has a team');
  assert.equal(sameTeam(p, h), true, 'the only nearby target is a teammate');
  addPartner(w, p, { sp: 'squirtle', lvl: 20 });
  assert.ok(typeMul(data.types, 'water', data.pokemon[h.form].t) > 0, 'water is not immune against the teammate, so only the team skip blocks an attempt');
  const rig = rigShoot(w);
  rig.tick(3000);
  assert.equal(rig.events.length, 0, 'a teammate-only target draws no assist in teams mode');
  assert.equal(
    w.proj.some(b => b.sup),
    false,
    'no assist projectile is live after the run',
  );
  assert.equal(h.hp, h.mh, 'the teammate took no damage');
});

test('a dead owner draws no assist', () => {
  const w = world();
  const p = addOwner(w, { sp: 'charmander', lvl: 20, moves: ['water-gun', 'ember'], cd: [0, 0, 0, 0] });
  addPartner(w, p, { sp: 'squirtle', lvl: 20 });
  addTarget(w, p, { sp: 'charmander', lvl: 20, gap: 80, mh: 1e9, hp: 1e9 });
  p.dead = true;
  p.hp = 0;
  const rig = rigShoot(w);
  rig.tick(600);
  assert.equal(rig.events.length, 0, 'no partner assist fires while the owner is dead');
  assert.equal(
    w.proj.some(b => b.sup),
    false,
    'no assist projectile is live after the dead-owner window',
  );
});

test('shared/world assist code uses no host randomness or wall clock', () => {
  for (const rel of ['../shared/world/movement.js', '../shared/world/combat.js']) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.equal(src.includes('Math.random'), false, `${rel} must not use Math.random`);
    for (const clock of ['Date.now', 'performance.now', 'new Date']) assert.equal(src.includes(clock), false, `${rel} must not read ${clock}`);
  }
});
