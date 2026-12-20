// Catch duel (BR-CATCH / BR-PARTY, iteration 11): C + attack starts a 1v1 duel with a nearby wild.
// Covers the chord semantics, no-target and eligibility rules, 600-tick third-party isolation in both
// directions, AOE/projectile/strike/zone aiming mid-duel, and follower suppression while dueling.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { World, T, PC_MAX, PARTY_MAX } from '../shared/sim.js';
import { DUEL } from '../shared/rules.js';

// Prefer the fetched data set; fall back to the committed fixture so the file stays green on a fresh clone.
const FULL = new URL('../data/game.json', import.meta.url);
const SOURCE = fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(SOURCE));
const FULL_DATA = SOURCE === FULL;
// Landed intent field for the catch control: public/js/input.js returns `throw`, shared/world/core.js accepts `i.throw || i.catch`.
const C_FIELD = 'throw';

const world = (opts = {}) => {
  const w = new World(data, { seed: 20261219, wilds: 0, ...opts });
  w.solid = () => false;
  w.tile = () => T.GRASS;
  return w;
};

const attackSlot = (w, p) =>
  Math.max(
    0,
    p.moves.findIndex(mv => data.moves[mv] && data.moves[mv].c !== 'status'),
  );

const placePair = (w, a = {}, b = {}) => {
  const p = w.addPlayer('p', a.sp || 'charmander', { lvl: a.lvl ?? 20, at: a.at || [3000, 3000] });
  const gap = b.gap ?? 70;
  const q = w.addPlayer('', b.sp || 'squirtle', { wild: true, lvl: b.lvl ?? 20, at: [p.x + gap, p.y] });
  p.prot = 0;
  q.prot = 0;
  p.aim = 0;
  q.aim = Math.PI;
  p.ad = gap;
  q.ad = gap;
  return { p, q };
};

const cInput = (w, p, extra = {}) => w.setInput(p, { ix: 0, iy: 0, aim: p.aim ?? 0, ad: p.ad ?? 70, use: -1, dodge: false, [C_FIELD]: true, ...extra });

const startDuel = (w, p, q) => {
  cInput(w, p, { use: attackSlot(w, p) });
  w.tick(1 / 30);
  w.flush();
  return !!(p.duel && q.duel && p.duel.id === q.id && q.duel.id === p.id);
};

const drain = (w, n = 1, dt = 1 / 30) => {
  for (let i = 0; i < n; i++) {
    w.tick(dt);
    w.flush();
  }
};

test('C alone near a wild starts no duel and throws nothing', () => {
  const w = world();
  const { p, q } = placePair(w);
  const hp0 = q.hp;
  const fx = [];
  cInput(w, p, { use: -1 });
  for (let i = 0; i < 6; i++) {
    w.tick(1 / 30);
    fx.push(...w.fx);
    w.flush();
  }
  assert.equal(p.duel, null, 'p is not in a duel');
  assert.equal(q.duel, null, 'q is not in a duel');
  assert.equal(w.proj.length, 0, 'no projectile was fired');
  assert.equal(
    w.proj.some(b => b.ball),
    false,
    'no ball projectile',
  );
  assert.equal(
    fx.some(f => f.k === 'throw' || f.k === 'ball'),
    false,
    'no throw or ball fx',
  );
  assert.ok(!q.catching, 'q.catching is unset');
  assert.equal((w.pending ?? []).length, 0, 'no pending catch queue');
  assert.equal(q.hp, hp0, 'q took no damage');
});

test('C held without an attack slot starts no duel', () => {
  const w = world();
  const { p, q } = placePair(w);
  for (const extra of [{ use: -1 }, { use: undefined }, { use: 9 }]) {
    cInput(w, p, extra);
    w.tick(1 / 30);
    w.flush();
  }
  assert.equal(p.duel, null);
  assert.equal(q.duel, null);
  assert.equal(q.hp, q.mh);
  assert.equal(w.proj.length, 0);
  assert.equal((w.pending ?? []).length, 0);
});

test('attack without C performs the normal move and starts no duel', () => {
  const w = world();
  w.sizeEvade = () => 0;
  const { p, q } = placePair(w);
  const slot = attackSlot(w, p),
    mv = p.moves[slot],
    hp0 = q.hp;
  const fx = [];
  cInput(w, p, { use: slot, [C_FIELD]: false });
  for (let i = 0; i < 12; i++) {
    w.tick(1 / 30);
    fx.push(...w.fx);
    w.flush();
  }
  assert.equal(p.duel, null, 'p is not in a duel');
  assert.equal(q.duel, null, 'q is not in a duel');
  assert.ok(
    fx.some(f => f.id === p.id && f.mv === mv),
    `move ${mv} was cast`,
  );
  assert.ok(q.hp < hp0, 'the normal attack damaged the wild');
  assert.equal(
    w.proj.some(b => b.ball),
    false,
    'no ball projectile',
  );
  assert.equal(
    fx.some(f => f.k === 'throw' || f.k === 'ball'),
    false,
    'no throw or ball fx',
  );
});

test('C + attack starts a 1v1 duel with a nearby wild', () => {
  const w = world();
  const { p, q } = placePair(w);
  const slot = attackSlot(w, p),
    mv = p.moves[slot];
  cInput(w, p, { use: slot });
  w.tick(1 / 30);
  const fx = w.fx.slice();
  w.flush();
  assert.ok(p.duel && q.duel, 'both duel objects exist');
  assert.equal(p.duel.id, q.id, 'p.duel.id points at q');
  assert.equal(q.duel.id, p.id, 'q.duel.id points at p');
  assert.equal(q.wild, true, 'the target is wild');
  assert.equal(p.wild, false);
  assert.equal(
    fx.some(f => f.id === p.id && f.mv === mv),
    false,
    'the attack slot is consumed by the duel trigger, not cast',
  );
  assert.equal(q.hp, q.mh, 'the trigger tick deals no damage');
  assert.equal(
    w.proj.every(b => !b.ball),
    true,
    'no ball projectile',
  );
  assert.ok(!p.catching, 'p.catching is unset');
  assert.ok(!q.catching, 'q.catching is unset');
  assert.equal((w.pending ?? []).length, 0, 'no pending catch queue');
  assert.equal(
    fx.some(f => f.k === 'throw' || f.k === 'ball'),
    false,
    'no throw or ball fx',
  );
  const round = x => JSON.parse(JSON.stringify(x));
  const snap = w.snapshot(),
    mine = w.mine(p);
  assert.equal(round(snap).p.find(e => e.id === p.id).dl.id, q.id, 'snapshot dl carries the duel peer');
  assert.equal(round(snap).p.find(e => e.id === q.id).dl.id, p.id, 'snapshot dl on the wild points back');
  assert.equal(round(mine).duel.id, q.id, 'mine().duel carries the duel peer');
});

test('C + attack with no eligible wild in range behaves as a normal attack', () => {
  // No wild at all.
  const w = world(),
    p = w.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  p.prot = 0;
  p.aim = 0;
  p.ad = 70;
  const slot = attackSlot(w, p),
    mv = p.moves[slot];
  cInput(w, p, { use: slot });
  w.tick(1 / 30);
  const fx = w.fx.slice();
  w.flush();
  assert.equal(p.duel, null, 'no duel without a wild');
  assert.ok(
    fx.some(f => f.id === p.id && f.mv === mv),
    'the move still fires',
  );
  // A wild far outside DUEL.range.
  const w2 = world(),
    far = placePair(w2, {}, { gap: 1200 });
  assert.ok(1200 > DUEL.range, 'the far wild is outside the landed duel range');
  const s2 = attackSlot(w2, far.p),
    m2 = far.p.moves[s2];
  cInput(w2, far.p, { use: s2 });
  w2.tick(1 / 30);
  const fx2 = w2.fx.slice();
  w2.flush();
  assert.equal(far.p.duel, null, 'p is not in a duel');
  assert.equal(far.q.duel, null, 'q is not in a duel');
  assert.ok(
    fx2.some(f => f.id === far.p.id && f.mv === m2),
    'the move still fires when the wild is out of range',
  );
});

test('C + attack aimed away from the wild starts no duel', () => {
  const w = world();
  const { p, q } = placePair(w);
  const slot = attackSlot(w, p),
    mv = p.moves[slot];
  cInput(w, p, { aim: p.aim + Math.PI, ad: p.ad, use: slot });
  w.tick(1 / 30);
  const fx = w.fx.slice();
  w.flush();
  assert.equal(p.duel, null, 'p is not in a duel');
  assert.equal(q.duel, null, 'q is not in a duel');
  assert.ok(
    fx.some(f => f.id === p.id && f.mv === mv),
    'the attack falls through to the normal move',
  );
});

test('C + attack near another trainer never starts a duel', () => {
  const w = world();
  const p = w.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  const h = w.addPlayer('h', 'bulbasaur', { lvl: 20, at: [p.x + 70, p.y] });
  p.prot = 0;
  h.prot = 0;
  p.aim = 0;
  h.aim = Math.PI;
  p.ad = 70;
  h.ad = 70;
  const slot = attackSlot(w, p),
    mv = p.moves[slot];
  cInput(w, p, { use: slot });
  w.tick(1 / 30);
  const fx = w.fx.slice();
  w.flush();
  assert.equal(p.duel, null, 'a trainer cannot be dueled');
  assert.equal(h.duel, null, 'the other trainer is not in a duel');
  assert.ok(
    fx.some(f => f.id === p.id && f.mv === mv),
    'the attack falls through to the normal move',
  );
});

test('C + attack near a boss wild never starts a duel', () => {
  const w = world();
  const p = w.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  const b = w.addPlayer('', 'squirtle', { wild: true, boss: true, lvl: 20, at: [p.x + 70, p.y] });
  p.prot = 0;
  b.prot = 0;
  p.aim = 0;
  p.ad = 70;
  const slot = attackSlot(w, p),
    mv = p.moves[slot];
  cInput(w, p, { use: slot });
  w.tick(1 / 30);
  const fx = w.fx.slice();
  w.flush();
  assert.equal(b.boss, true, 'the target is a boss');
  assert.equal(p.duel, null, 'a boss is not duel-eligible');
  assert.equal(b.duel, null, 'the boss is not in a duel');
  assert.ok(
    fx.some(f => f.id === p.id && f.mv === mv),
    'the attack falls through to the normal move',
  );
});

test('duel isolates both duelists from a hostile bystander for 600 ticks', () => {
  const TICKS = 600; // 20 s at 30 Hz, inside the landed DUEL.time
  assert.ok(TICKS / 30 < DUEL.time, 'the isolation window fits inside the landed duel timeout');
  const w = world();
  w.sizeEvade = () => 0;
  const { p, q } = placePair(w);
  q.stun = 1e9;
  q.moves = []; // q stays still and never attacks, so any change on p or q comes from the bystander
  assert.ok(startDuel(w, p, q), 'duel started');
  // A hostile bystander bot 100 px from p: well inside melee reach, fires at p every cooldown for the whole run.
  const b = w.addPlayer('b', 'rattata', { bot: true, lvl: 20, at: [p.x, p.y + 100] });
  Object.assign(b, { prot: 0, roll: 0, shield: 0, stun: 0, think: 1e9, aggro: p.id, aggroT: 1e9, lastHit: p.id });
  const bSlot = attackSlot(w, b),
    bMv = b.moves[bSlot];
  cInput(w, p, { use: -1 }); // p stays idle (C held, no attack slot)
  w.flush();
  const hp = [p.hp, q.hp, b.hp],
    st = [p.st.slice(), q.st.slice(), b.st.slice()],
    status = [p.status, q.status, b.status];
  let casts = 0,
    kos = 0;
  for (let i = 0; i < TICKS; i++) {
    // Re-aim at p's live position every tick, so any duel knockback cannot carry p out of melee reach.
    w.setInput(b, { ix: 0, iy: 0, aim: Math.atan2(p.y - b.y, p.x - b.x), ad: Math.hypot(p.x - b.x, p.y - b.y), use: bSlot, dodge: false });
    w.tick(1 / 30);
    if (w.fx.some(f => f.id === b.id && f.mv === bMv)) casts++;
    if (w.fx.some(f => f.k === 'ko')) kos++;
    w.flush();
  }
  assert.ok(casts > 0, `the bystander attacked ${casts} time(s) during the duel`);
  assert.equal(p.hp, hp[0], 'p took no damage from the bystander');
  assert.equal(q.hp, hp[1], 'q took no damage from the bystander');
  assert.equal(b.hp, hp[2], 'the idle duelists dealt no damage to the bystander');
  assert.deepEqual([p.status, q.status, b.status], status, 'no status changed for any of the three');
  assert.deepEqual(p.st, st[0], 'p stages unchanged');
  assert.deepEqual(q.st, st[1], 'q stages unchanged');
  assert.deepEqual(b.st, st[2], 'bystander stages unchanged');
  assert.equal(kos, 0, 'no knockout during the duel');
  assert.equal(p.duel?.id, q.id, 'duel still active for p after the run');
  assert.equal(q.duel?.id, p.id, 'duel still active for q after the run');

  // Control: the same hostile bystander, same seed and placement, does hurt p when p is not in a duel.
  const wc = world();
  wc.sizeEvade = () => 0;
  const c = placePair(wc);
  c.p.stun = 1e9;
  c.q.stun = 1e9;
  c.q.moves = [];
  const bc = wc.addPlayer('b', 'rattata', { bot: true, lvl: 20, at: [c.p.x, c.p.y + 100] });
  Object.assign(bc, { prot: 0, roll: 0, shield: 0, stun: 0, think: 1e9 });
  const bcSlot = attackSlot(wc, bc),
    ph0 = c.p.hp;
  let cCasts = 0;
  for (let i = 0; i < 90; i++) {
    wc.setInput(bc, { ix: 0, iy: 0, aim: Math.atan2(c.p.y - bc.y, c.p.x - bc.x), ad: Math.hypot(c.p.x - bc.x, c.p.y - bc.y), use: bcSlot, dodge: false });
    wc.tick(1 / 30);
    if (wc.fx.some(f => f.id === bc.id && f.mv === bc.moves[bcSlot])) cCasts++;
    wc.flush();
  }
  assert.ok(cCasts > 0, 'control: the bystander attacks an idle trainer');
  assert.ok(c.p.hp < ph0, 'control: outside a duel the bystander damages p');
});

test('AOE cast during a duel hits only the duel target', () => {
  assert.ok(data.moves.earthquake && data.moves.earthquake.tg === 'all-other-pokemon', 'earthquake is in the loaded data set');
  const w = world();
  const { p, q } = placePair(w);
  q.stun = 1e9; // frozen target: it takes the burst but never hits back
  q.moves = [];
  assert.ok(startDuel(w, p, q), 'duel started');
  const b = w.addPlayer('b', 'rattata', { bot: true, lvl: 20, at: [p.x, p.y + 100] });
  Object.assign(b, { prot: 0, roll: 0, shield: 0, stun: 0, think: 1e9 });
  p.moves = ['earthquake'];
  p.cd = [0, 0, 0, 0];
  const qhp = q.hp,
    bhp = b.hp,
    bst = b.st.slice(),
    bstatus = b.status,
    radius = 130 + p.r * 1.5;
  assert.ok(Math.hypot(q.x - p.x, q.y - p.y) < radius + q.r, 'duel target inside the burst radius');
  assert.ok(Math.hypot(b.x - p.x, b.y - p.y) <= radius + b.r, 'bystander inside the burst radius');
  cInput(w, p, { [C_FIELD]: false, use: 0 });
  w.tick(1 / 30);
  const fx = w.fx.slice();
  w.flush();
  assert.ok(
    fx.some(f => f.id === p.id && f.mv === 'earthquake' && f.k === 'quake'),
    'earthquake was cast inside the duel',
  );
  assert.ok(q.hp < qhp, 'the duel target took the AOE damage');
  assert.equal(b.hp, bhp, 'the bystander inside the burst took no AOE damage');
  assert.equal(b.status, bstatus, 'the bystander gained no status from the burst');
  assert.deepEqual(b.st, bst, 'the bystander stages are unchanged');
  assert.equal(p.duel?.id, q.id, 'duel still active for p');
  assert.equal(q.duel?.id, p.id, 'duel still active for q');
});

test('moves aimed at a bystander during a duel leave the bystander untouched', () => {
  const cases = ['earth-power', 'sand-tomb', 'water-gun'].filter(mv => data.moves[mv]);
  assert.equal(cases.length, 3, 'projectile, zone and beam moves are present in the loaded data set');
  const w = world();
  w.sizeEvade = () => 0;
  const { p, q } = placePair(w);
  q.stun = 1e9; // frozen target: it takes no part in the fight beyond being the duel peer
  q.moves = [];
  assert.ok(startDuel(w, p, q), 'duel started');
  const b = w.addPlayer('b', 'rattata', { bot: true, lvl: 20, at: [p.x, p.y + 100] });
  Object.assign(b, { prot: 0, roll: 0, shield: 0, stun: 0, think: 1e9 });
  const bhp = b.hp,
    bst = b.st.slice(),
    qhp = q.hp;
  const castAtBystander = mv => {
    // Aim at the bystander's live position each cast (the opening duel tick can knock p back a little).
    const aim = Math.atan2(b.y - p.y, b.x - p.x),
      ad = Math.hypot(b.x - p.x, b.y - p.y);
    p.moves = [mv];
    p.cd = [0, 0, 0, 0];
    cInput(w, p, { [C_FIELD]: false, aim, ad, use: 0 });
    w.tick(1 / 30);
    const fired = w.fx.some(f => f.id === p.id && f.mv === mv);
    w.flush();
    cInput(w, p, { [C_FIELD]: false, use: -1 });
    drain(w, 36); // 1.2 s: projectiles cross the gap and expire, strikes land, zones tick twice
    return fired;
  };
  for (const mv of cases) {
    assert.ok(castAtBystander(mv), `${mv} was cast during the duel`);
    assert.equal(b.hp, bhp, `${mv} aimed at the bystander left it at full HP`);
    assert.equal(b.status, null, `${mv} left the bystander without status`);
    assert.deepEqual(b.st, bst, `${mv} left the bystander stages unchanged`);
    assert.equal(q.hp, qhp, `${mv} aimed at the bystander left the duel target untouched`);
    assert.equal(p.duel?.id, q.id, `duel still active for p after ${mv}`);
    assert.equal(q.duel?.id, p.id, `duel still active for q after ${mv}`);
  }

  // Control: outside a duel the same shot aimed at the same bystander does damage.
  const wc = world();
  wc.sizeEvade = () => 0;
  const c = placePair(wc);
  c.q.stun = 1e9;
  c.q.moves = [];
  const bc = wc.addPlayer('b', 'rattata', { bot: true, lvl: 20, at: [c.p.x, c.p.y + 100] });
  // Untrained bystander: the smart-bot dodge reaction does not apply, so the control shot must land.
  Object.assign(bc, { prot: 0, roll: 0, shield: 0, stun: 0, think: 1e9, tier: null });
  c.p.moves = ['earth-power'];
  c.p.cd = [0, 0, 0, 0];
  const bcHp = bc.hp;
  cInput(wc, c.p, { [C_FIELD]: false, aim: Math.atan2(bc.y - c.p.y, bc.x - c.p.x), ad: Math.hypot(bc.x - c.p.x, bc.y - c.p.y), use: 0 });
  drain(wc, 12);
  assert.ok(bc.hp < bcHp, 'control: outside a duel the same shot damages the bystander');
});

test('followers do not fire while the player is in a duel', () => {
  // Static guard: followers() returns early while p.duel is set.
  const src = fs.readFileSync(new URL('../shared/world/movement.js', import.meta.url), 'utf8');
  const at = src.indexOf('followers(p, dt) {');
  assert.ok(at >= 0, 'followers(p, dt) exists in shared/world/movement.js');
  const body = src.slice(at, src.indexOf('\n    fly(', at));
  assert.ok(body.length > 0, 'followers() body was located');
  assert.match(body, /if\s*\(\s*p\.duel\s*\)\s*\{?\s*return\b/, 'followers() guards on p.duel');

  const w = world();
  const { p, q } = placePair(w);
  cInput(w, p, { use: -1 });
  const given = w.giveMon(p, w.makeMon('pidgey', 20));
  assert.equal(given?.to, 'party', 'a benched partner is in the party');
  assert.equal(p.party.length, 1);
  q.stun = 1e9;
  q.moves = [];
  assert.ok(startDuel(w, p, q), 'duel started');
  cInput(w, p, { use: -1 });
  // A hostile bystander 100 px from p (and from the follower slot on p's trail), not in the duel.
  const b = w.addPlayer('b', 'rattata', { bot: true, lvl: 20, at: [p.x, p.y + 100] });
  Object.assign(b, { prot: 0, roll: 0, shield: 0, stun: 0, think: 1e9 });
  // Count follower shots: followers() calls shoot(p, mv, type, ang, scale, cap, ox, oy) with oy defined.
  let supShots = 0;
  const shoot = w.shoot.bind(w);
  w.shoot = (...args) => {
    if (args[7] !== undefined) supShots++;
    return shoot(...args);
  };
  const bhp = b.hp;
  let sawSup = false;
  p.supT = 0;
  for (let i = 0; i < 90; i++) {
    w.tick(1 / 30);
    if (w.proj.some(x => x.sup)) sawSup = true;
    w.flush();
  }
  assert.equal(supShots, 0, 'no follower shot during the duel');
  assert.equal(sawSup, false, 'no follower projectile during the duel');
  assert.equal(b.hp, bhp, 'the bystander in follower range took no follower damage');
  assert.equal(p.duel?.id, q.id, 'duel still active for p');
  assert.equal(q.duel?.id, p.id, 'duel still active for q');

  // After the duel ends the same follower fires at a nearby target.
  w.endDuel(p, 'gone');
  w.flush();
  assert.equal(p.duel, null, 'duel released');
  assert.equal(q.duel, null, 'duel released on the wild too');
  p.supT = 0;
  // Seeded chance per ASSIST.tick: wait for enough rolls for "fires after the duel" to be reliable, exit on the first shot.
  for (let i = 0; i < 1200 && !(supShots > 0 || sawSup); i++) {
    w.tick(1 / 30);
    if (w.proj.some(x => x.sup)) sawSup = true;
    w.flush();
  }
  assert.ok(supShots > 0 || sawSup, 'the follower fires once the duel is over');
});

test('defeating the duel target catches it into the party with one catch fx and no KO or streak', () => {
  const w = world();
  w.sizeEvade = () => 0;
  const { p, q } = placePair(w);
  assert.equal(p.party.length, 0, 'the party starts empty');
  assert.ok(startDuel(w, p, q), 'the duel started');
  q.stun = 1e9;
  cInput(w, p, { [C_FIELD]: false, use: -1 });
  const streak0 = p.streak,
    kills0 = p.kills,
    qSp = q.sp,
    qForm = q.form,
    qLvl = q.lvl;
  q.hp = 1;
  // A real own-type damaging move (Charmander's Ember) through the landed attack path.
  p.moves = ['ember'];
  p.cd = [0, 0, 0, 0];
  p.aim = Math.atan2(q.y - p.y, q.x - p.x);
  p.ad = Math.hypot(q.x - p.x, q.y - p.y);
  const seen = [];
  cInput(w, p, { [C_FIELD]: false, use: 0 });
  for (let i = 0; i < 30 && w.players.has(q.id); i++) {
    w.tick(1 / 30);
    seen.push(...w.fx);
    w.flush();
  }
  assert.equal(w.players.has(q.id), false, 'the caught wild is removed from the world');
  const catches = seen.filter(e => e.k === 'catch');
  assert.equal(catches.length, 1, 'exactly one catch fx is emitted');
  assert.equal(catches[0].id, p.id, 'the catch fx belongs to the trainer');
  assert.equal(catches[0].sp, qSp, 'the catch fx names the caught species');
  assert.equal(seen.filter(e => e.k === 'ko' && e.id === q.id).length, 0, 'no KO fx for the caught target');
  assert.equal(p.party.length, 1, 'the caught mon landed in the empty party');
  const mon = p.party[0];
  assert.equal(mon.sp, qSp, 'the party mon has the wild species');
  assert.equal(mon.form, qForm, 'the party mon has the wild form');
  assert.equal(mon.lvl, qLvl, 'the party mon has the wild level');
  assert.equal(mon.hp, mon.mh, 'the party mon is at full health');
  assert.ok(mon.hp > 0 && mon.mh > 0, 'the party mon has positive HP');
  assert.equal(!!mon.fainted, false, 'the party mon is not fainted');
  assert.equal(p.pc.length, 0, 'nothing went to the PC');
  assert.equal(p.streak, streak0, 'streak is unchanged by a duel catch');
  assert.equal(p.kills, kills0, 'kills are unchanged by a duel catch');
  assert.equal(p.duel, null, 'the trainer duel is cleared');
  assert.equal(q.duel, null, 'the target duel is cleared');
  assert.equal(w.snapshot().p.find(e => e.id === p.id).dl, null, 'snapshot dl is cleared for the trainer');
});

test('a win with a full party is stored in the PC instead of being lost', () => {
  const w = world();
  w.sizeEvade = () => 0;
  const { p, q } = placePair(w);
  const g1 = w.giveMon(p, w.makeMon('pidgey', 10));
  const g2 = w.giveMon(p, w.makeMon('rattata', 10));
  assert.equal(g1?.to, 'party', 'the first mon joins the party');
  assert.equal(g2?.to, 'party', 'the second mon joins the party');
  assert.equal(p.party.length, PARTY_MAX, 'the party is full');
  assert.equal(p.pc.length, 0, 'the PC starts empty');
  assert.ok(startDuel(w, p, q), 'the duel started');
  q.stun = 1e9;
  cInput(w, p, { [C_FIELD]: false, use: -1 });
  const qSp = q.sp,
    qForm = q.form,
    qLvl = q.lvl;
  q.hp = 1;
  p.moves = ['ember'];
  p.cd = [0, 0, 0, 0];
  p.aim = Math.atan2(q.y - p.y, q.x - p.x);
  p.ad = Math.hypot(q.x - p.x, q.y - p.y);
  const seen = [];
  cInput(w, p, { [C_FIELD]: false, use: 0 });
  for (let i = 0; i < 30 && w.players.has(q.id); i++) {
    w.tick(1 / 30);
    seen.push(...w.fx);
    w.flush();
  }
  assert.equal(w.players.has(q.id), false, 'the caught wild is removed');
  assert.equal(seen.filter(e => e.k === 'catch').length, 1, 'exactly one catch fx is emitted');
  assert.equal(seen.filter(e => e.k === 'ko' && e.id === q.id).length, 0, 'no KO fx for the caught target');
  assert.equal(p.party.length, PARTY_MAX, 'the party stays full');
  assert.equal(p.pc.length, 1, 'the caught mon went to the PC');
  assert.equal(p.pc[0].sp, qSp, 'the PC mon has the wild species');
  assert.equal(p.pc[0].form, qForm, 'the PC mon has the wild form');
  assert.equal(p.pc[0].lvl, qLvl, 'the PC mon has the wild level');
  assert.equal(p.pc[0].hp, p.pc[0].mh, 'the PC mon is at full health');
  assert.equal(!!p.pc[0].fainted, false, 'the PC mon is not fainted');
  assert.equal(p.duel, null, 'the trainer duel is cleared');
  assert.equal(q.duel, null, 'the target duel is cleared');
});

test('PC overflow keeps at most PC_MAX mons and drops the oldest', () => {
  const w = world();
  w.sizeEvade = () => 0;
  const { p, q } = placePair(w);
  w.giveMon(p, w.makeMon('pidgey', 10));
  w.giveMon(p, w.makeMon('rattata', 10));
  assert.equal(p.party.length, PARTY_MAX, 'the party is full so catches route to the PC');
  for (let i = 0; i < PC_MAX; i++) p.pc.push(w.makeMon('pidgey', 5 + i));
  assert.equal(p.pc.length, PC_MAX, 'the PC is filled to PC_MAX');
  assert.equal(p.pc[0].lvl, 5, 'the oldest PC entry is the level 5 pidgey');
  const oldest = p.pc[0];
  assert.ok(startDuel(w, p, q), 'the duel started');
  q.stun = 1e9;
  cInput(w, p, { [C_FIELD]: false, use: -1 });
  const qSp = q.sp;
  q.hp = 1;
  p.moves = ['ember'];
  p.cd = [0, 0, 0, 0];
  p.aim = Math.atan2(q.y - p.y, q.x - p.x);
  p.ad = Math.hypot(q.x - p.x, q.y - p.y);
  const seen = [];
  cInput(w, p, { [C_FIELD]: false, use: 0 });
  for (let i = 0; i < 30 && w.players.has(q.id); i++) {
    w.tick(1 / 30);
    seen.push(...w.fx);
    w.flush();
  }
  assert.equal(seen.filter(e => e.k === 'catch').length, 1, 'exactly one catch fx is emitted');
  assert.equal(seen.filter(e => e.k === 'ko' && e.id === q.id).length, 0, 'no KO fx for the caught target');
  assert.equal(p.pc.length, PC_MAX, 'the PC never exceeds PC_MAX');
  assert.ok(
    p.pc.every(m => m && typeof m === 'object'),
    'there are no undefined holes in the PC',
  );
  assert.ok(
    p.pc.some(m => m.sp === qSp),
    'the newly caught mon is present in the PC',
  );
  assert.equal(p.pc.includes(oldest), false, 'the oldest entry reference was shifted out');
  assert.equal(
    p.pc.some(m => m.sp === 'pidgey' && m.lvl === 5),
    false,
    'the level 5 pidgey was dropped',
  );
  assert.equal(p.party.length, PARTY_MAX, 'the party is unchanged');
  assert.equal(p.duel, null, 'the trainer duel is cleared');
  assert.equal(q.duel, null, 'the target duel is cleared');
});

test('player death clears the duel and the wild target stays wild', () => {
  const w = world();
  const { p, q } = placePair(w);
  assert.equal(p.party.length, 0, 'there is no bench mon to step in');
  assert.ok(startDuel(w, p, q), 'the duel started');
  q.stun = 1e9;
  cInput(w, p, { [C_FIELD]: false, use: -1 });
  const seen = [];
  // The wild partner deals the lethal blow; landed damage isolation blocks neutral/environmental sources on a duelist.
  w.damage(p, 1e9, q.id);
  seen.push(...w.fx);
  w.flush();
  for (let i = 0; i < 2; i++) {
    w.tick(1 / 30);
    seen.push(...w.fx);
    w.flush();
  }
  assert.ok(p.dead, 'the trainer died');
  assert.equal(p.duel, null, 'the trainer duel is cleared');
  assert.equal(q.duel, null, 'the target duel is cleared');
  assert.equal(w.players.has(q.id), true, 'the wild target stays in the world');
  assert.equal(q.dead, false, 'the wild target is alive');
  assert.equal(q.wild, true, 'the target is still wild');
  assert.ok(
    seen.some(e => e.k === 'duelEnd'),
    'a duelEnd fx is emitted',
  );
  assert.equal(
    seen.some(e => e.k === 'catch'),
    false,
    'no catch fx is emitted on a loss',
  );
});

test('a healthy bench mon steps in when the duelist faints and the duel is still released', () => {
  const w = world();
  const { p, q } = placePair(w);
  const given = w.giveMon(p, w.makeMon('pidgey', 20));
  assert.equal(given?.to, 'party', 'the bench mon starts in the party');
  assert.equal(p.party.length, 1, 'one bench mon is available');
  assert.equal(p.sp, 'charmander', 'Charmander starts active');
  assert.ok(startDuel(w, p, q), 'the duel started');
  q.stun = 1e9;
  cInput(w, p, { [C_FIELD]: false, use: -1 });
  const seen = [];
  w.damage(p, 1e9, q.id);
  seen.push(...w.fx);
  w.flush();
  for (let i = 0; i < 2; i++) {
    w.tick(1 / 30);
    seen.push(...w.fx);
    w.flush();
  }
  assert.equal(p.dead, false, 'the trainer survives on the bench mon');
  assert.equal(p.sp, 'pidgey', 'the healthy bench mon stepped in');
  assert.equal(p.party.length, 1, 'the fainted active mon went to the bench');
  assert.equal(p.party[0].sp, 'charmander', 'the fainted mon is the old active Charmander');
  assert.equal(!!p.party[0].fainted, true, 'the benched active mon is marked fainted');
  assert.equal(p.duel, null, 'the trainer duel is released on the faint');
  assert.equal(q.duel, null, 'the target duel is released on the faint');
  assert.equal(w.players.has(q.id), true, 'the wild target stays in the world');
  assert.equal(q.dead, false, 'the wild target is alive');
  assert.equal(q.wild, true, 'the target is still wild');
  assert.ok(
    seen.some(e => e.k === 'duelEnd'),
    'a duelEnd fx is emitted',
  );
  assert.equal(
    seen.some(e => e.k === 'catch'),
    false,
    'no catch fx is emitted on a loss',
  );
});

test('duel timeout releases the wild with a duelEnd fx', () => {
  const w = world();
  const { p, q } = placePair(w);
  assert.ok(startDuel(w, p, q), 'the duel started');
  q.stun = 1e9;
  cInput(w, p, { [C_FIELD]: false, use: -1 });
  p.duel.t = DUEL.time + 0.01;
  q.duel.t = DUEL.time + 0.01;
  const seen = [];
  for (let i = 0; i < 2; i++) {
    w.tick(1 / 30);
    seen.push(...w.fx);
    w.flush();
  }
  assert.equal(p.duel, null, 'the trainer duel is cleared');
  assert.equal(q.duel, null, 'the target duel is cleared');
  assert.equal(w.players.has(q.id), true, 'the wild stays in the world');
  assert.equal(q.dead, false, 'the wild is alive');
  assert.equal(q.wild, true, 'the wild is still wild');
  assert.ok(
    seen.some(e => e.k === 'duelEnd'),
    'a duelEnd fx is emitted',
  );
  assert.equal(
    seen.some(e => e.k === 'catch'),
    false,
    'no catch fx is emitted',
  );
  assert.equal(
    seen.some(e => e.k === 'ko' && e.id === q.id),
    false,
    'no KO fx for the released wild',
  );
});

test('moving more than the duel leash from the target releases the duel', () => {
  const w = world();
  const { p, q } = placePair(w);
  assert.ok(startDuel(w, p, q), 'the duel started');
  q.stun = 1e9;
  cInput(w, p, { [C_FIELD]: false, use: -1 });
  p.x = q.x + DUEL.leash + 50;
  p.y = q.y;
  const seen = [];
  for (let i = 0; i < 2; i++) {
    w.tick(1 / 30);
    seen.push(...w.fx);
    w.flush();
  }
  assert.equal(p.duel, null, 'the trainer duel is cleared');
  assert.equal(q.duel, null, 'the target duel is cleared');
  assert.equal(w.players.has(q.id), true, 'the wild stays in the world');
  assert.equal(q.dead, false, 'the wild is alive');
  assert.equal(q.wild, true, 'the wild is still wild');
  assert.ok(
    seen.some(e => e.k === 'duelEnd'),
    'a duelEnd fx is emitted',
  );
  assert.equal(
    seen.some(e => e.k === 'catch'),
    false,
    'no catch fx is emitted',
  );
});

test('Fly cancels an active duel and releases the wild', () => {
  const w = world();
  const { p, q } = placePair(w);
  assert.ok(startDuel(w, p, q), 'the duel started');
  q.stun = 1e9;
  cInput(w, p, { [C_FIELD]: false, use: -1 });
  p.pts = 5;
  p.calm = 10;
  p.flyCd = 0;
  const seen = [];
  w.fly(p, 0);
  seen.push(...w.fx);
  w.flush();
  for (let i = 0; i < 2; i++) {
    w.tick(1 / 30);
    seen.push(...w.fx);
    w.flush();
  }
  assert.equal(p.duel, null, 'the trainer duel is cleared');
  assert.equal(q.duel, null, 'the target duel is cleared');
  assert.equal(w.players.has(q.id), true, 'the wild stays in the world');
  assert.equal(q.dead, false, 'the wild is alive');
  assert.equal(q.wild, true, 'the wild is still wild');
  assert.ok(
    seen.some(e => e.k === 'duelEnd'),
    'a duelEnd fx is emitted',
  );
  assert.ok(
    seen.some(e => e.k === 'fly'),
    'the fly fx is emitted',
  );
  assert.equal(
    seen.some(e => e.k === 'catch'),
    false,
    'no catch fx is emitted',
  );
});

test('disconnecting a duelist releases the wild and clears snapshot dl', () => {
  const w = world();
  const { p, q } = placePair(w);
  assert.ok(startDuel(w, p, q), 'the duel started');
  q.stun = 1e9;
  cInput(w, p, { [C_FIELD]: false, use: -1 });
  const seen = [];
  w.removePlayer(p.id);
  seen.push(...w.fx);
  w.flush();
  assert.equal(w.players.has(p.id), false, 'the player was removed');
  assert.equal(p.duel, null, 'the removed player duel is cleared');
  assert.equal(q.duel, null, 'the wild duel is cleared');
  assert.equal(w.players.has(q.id), true, 'the wild stays in the world');
  assert.equal(q.dead, false, 'the wild is alive');
  assert.equal(q.wild, true, 'the wild is still wild');
  assert.ok(
    seen.some(e => e.k === 'duelEnd'),
    'a duelEnd fx is emitted',
  );
  const snap = w.snapshot();
  const round = JSON.parse(JSON.stringify(snap));
  assert.equal(
    round.p.some(e => e.id === p.id),
    false,
    'the removed player is not in the snapshot',
  );
  const qe = round.p.find(e => e.id === q.id);
  assert.ok(qe, 'the wild is in the snapshot');
  assert.equal(qe.dl, null, 'the wild dl is null after the disconnect');
  assert.equal(
    round.p.some(e => e.dl && e.dl.id === p.id),
    false,
    'no snapshot dl points at the removed player',
  );
  assert.deepEqual(
    round.p.map(e => ({ id: e.id, dl: e.dl, pc: e.pc })),
    snap.p.map(e => ({ id: e.id, dl: e.dl, pc: e.pc })),
    'snapshot duel fields survive a JSON round trip',
  );
});

test('target killed by a non-duel source clears the player duel without a catch', () => {
  const w = world();
  const { p, q } = placePair(w);
  assert.ok(startDuel(w, p, q), 'the duel started');
  q.stun = 1e9;
  cInput(w, p, { [C_FIELD]: false, use: -1 });
  // Landed isolation blocks neutral damage to a duelist; verify that lock, then deliver an external dead state.
  const hp0 = q.hp;
  w.damage(q, 1e9, 0);
  assert.equal(q.hp, hp0, 'neutral damage is blocked while the target is in a duel');
  assert.equal(p.duel?.id, q.id, 'the duel is still active after blocked neutral damage');
  const seen = [];
  q.hp = 0;
  q.dead = true;
  q.deadT = 0;
  for (let i = 0; i < 3; i++) {
    w.tick(1 / 30);
    seen.push(...w.fx);
    w.flush();
  }
  assert.equal(p.duel, null, 'the trainer duel is cleared');
  assert.equal(q.duel, null, 'the target duel is cleared');
  assert.equal(w.players.has(q.id), false, 'the dead wild is removed from the world');
  assert.equal(q.dead, true, 'the target is dead');
  assert.equal(p.dead, false, 'the trainer survives');
  assert.equal(p.party.length, 0, 'no mon was caught');
  assert.equal(p.pc.length, 0, 'nothing was stored in the PC');
  assert.equal(
    seen.some(e => e.k === 'catch'),
    false,
    'no catch fx is emitted',
  );
  assert.ok(
    seen.some(e => e.k === 'duelEnd'),
    'a duelEnd fx is emitted',
  );
});

test('snapshot and mine expose duel state and PC counts as JSON-serializable data', () => {
  const w = world();
  const { p, q } = placePair(w);
  w.giveMon(p, w.makeMon('pidgey', 10));
  w.giveMon(p, w.makeMon('rattata', 10));
  const given = w.giveMon(p, w.makeMon('pichu', 10));
  assert.equal(p.party.length, PARTY_MAX, 'the party is full');
  assert.equal(p.pc.length, 1, 'one mon is in the PC');
  assert.equal(given?.to, 'pc', 'the third mon routed to the PC');
  assert.ok(startDuel(w, p, q), 'the duel started');
  q.stun = 1e9;
  cInput(w, p, { [C_FIELD]: false, use: -1 });
  const snap = w.snapshot();
  const pe = snap.p.find(e => e.id === p.id),
    qe = snap.p.find(e => e.id === q.id);
  assert.ok(pe && qe, 'both duelists are in the snapshot');
  assert.equal(pe.dl?.id, q.id, 'the trainer snapshot dl points at the wild');
  assert.equal(qe.dl?.id, p.id, 'the wild snapshot dl points at the trainer');
  assert.equal(typeof pe.dl.t, 'number', 'the snapshot dl carries the elapsed duel clock');
  assert.equal(pe.pc, 1, 'the snapshot pc count reflects the PC');
  assert.equal(qe.pc, 0, 'the wild pc count is zero');
  const round = JSON.parse(JSON.stringify(snap));
  assert.equal(round.p.length, snap.p.length, 'the snapshot survives a JSON round trip');
  assert.deepEqual(
    round.p.map(e => ({ id: e.id, dl: e.dl, pc: e.pc })),
    snap.p.map(e => ({ id: e.id, dl: e.dl, pc: e.pc })),
    'snapshot duel and PC fields survive a JSON round trip',
  );
  const m = w.mine(p);
  assert.equal(m.duel?.id, q.id, 'mine().duel points at the duel target');
  assert.equal(typeof m.duel.t, 'number', 'mine().duel carries the elapsed duel clock');
  assert.equal(m.pc, 1, 'mine().pc reflects the PC count');
  assert.equal(m.party.length, PARTY_MAX, 'mine().party lists the party');
  assert.deepEqual(
    m.party.map(x => x.sp),
    ['pidgey', 'rattata'],
    'mine().party keeps the party order',
  );
  const mr = JSON.parse(JSON.stringify(m));
  assert.equal(mr.duel?.id, q.id, 'mine() survives a JSON round trip');
  assert.equal(mr.pc, 1, 'mine().pc survives a JSON round trip');
  // End the duel and verify the wire fields clear.
  p.duel.t = DUEL.time + 0.01;
  q.duel.t = DUEL.time + 0.01;
  for (let i = 0; i < 2; i++) {
    w.tick(1 / 30);
    w.flush();
  }
  const snap2 = w.snapshot();
  const pe2 = snap2.p.find(e => e.id === p.id),
    qe2 = snap2.p.find(e => e.id === q.id);
  assert.equal(pe2.dl, null, 'the trainer dl clears after the duel');
  assert.equal(qe2.dl, null, 'the wild dl clears after the duel');
  assert.equal(w.mine(p).duel, null, 'mine().duel clears after the duel');
});

test('same seed and same inputs produce an identical duel snapshot hash', () => {
  const run = () => {
    const w = world({ seed: 20261219 });
    w.sizeEvade = () => 0;
    const { p, q } = placePair(w);
    const slot = attackSlot(w, p);
    assert.ok(startDuel(w, p, q), 'the duel started');
    q.stun = 1e9;
    const aim = Math.atan2(q.y - p.y, q.x - p.x),
      ad = Math.hypot(q.x - p.x, q.y - p.y);
    for (let t = 0; t < 45; t++) {
      cInput(w, p, { [C_FIELD]: false, aim, ad, use: t % 10 === 0 ? slot : -1 });
      w.tick(1 / 30);
      w.flush();
    }
    const body = JSON.stringify([w.snapshot(), w.mine(p)]);
    return { body, hash: crypto.createHash('sha256').update(body).digest('hex') };
  };
  const a = run(),
    b = run();
  assert.equal(a.hash, b.hash, `hashes differ: ${a.hash} vs ${b.hash}`);
  assert.ok(a.body.length > 1000, 'the snapshot is not empty');
});

test('makeMon builds a deterministic mon without consuming RNG when iv and nat are supplied', () => {
  const w = world();
  const extra = { iv: [31, 0, 15, 7, 23, 30], nat: 12 };
  const a = w.makeMon('pidgey', 12, extra);
  const b = w.makeMon('pidgey', 12, extra);
  assert.ok(a, 'makeMon returned a mon');
  assert.deepEqual(a, b, 'identical inputs produce identical mons');
  assert.equal(a.sp, 'pidgey', 'species is kept');
  assert.equal(a.form, w.formFor('pidgey', null), 'form is the species base form');
  assert.equal(a.lvl, 12, 'level is kept');
  assert.equal(a.hp, a.mh, 'the mon starts at full health');
  assert.equal(!!a.fainted, false, 'the mon is not fainted');
  assert.equal(a.item, null, 'the mon holds no item');
  assert.equal(a.status, null, 'the mon has no status');
  assert.equal(a.pending, null, 'the mon has no pending move');
  assert.deepEqual(a.iv, extra.iv, 'the supplied IVs are kept');
  assert.equal(a.nat, extra.nat, 'the supplied nature is kept');
  assert.ok(Array.isArray(a.moves) && a.moves.length > 0, 'the mon has a deterministic moveset');
  // Supplying iv and nat must consume zero RNG: the next draw matches a control world of the same seed.
  const wa = world(),
    wb = world();
  wa.makeMon('pidgey', 12, extra);
  assert.equal(wa.rand(), wb.rand(), 'explicit iv/nat makeMon consumed no RNG');
});

test('makeMon default fields roll 6 IV draws and 1 nature draw deterministically', () => {
  const a = world(),
    control = world();
  let progressDraws = 0;
  const origRoll = a.roll;
  a.roll = function (label, source, consumer) {
    if (source === 'progress') progressDraws++;
    return origRoll.call(this, label, source, consumer);
  };
  const ma = a.makeMon('pidgey', 12);
  delete a.roll;
  const mb = world().makeMon('pidgey', 12);
  assert.ok(ma && mb, 'makeMon returned mons');
  assert.deepEqual(ma, mb, 'fresh same-seed worlds produce identical default mons');
  assert.equal(ma.iv.length, 6, 'default IVs have six entries');
  assert.ok(ma.nat >= 0 && ma.nat < 25, 'default nature is in range');
  assert.equal(ma.hp, ma.mh, 'the mon starts at full health');
  assert.equal(!!ma.fainted, false, 'the mon is not fainted');
  // Landed makeMon RNG contract: 6 IV draws then 1 nature draw (7 total) on the progress stream.
  assert.equal(progressDraws, 7, 'default makeMon consumed exactly 7 progress-stream draws');
  for (let i = 0; i < 7; i++) control.stream('progress').next();
  assert.equal(a.stream('progress').next(), control.stream('progress').next(), 'progress stream synchronized after 7 draws');
});

test('giveMon fills party then PC', () => {
  const w = world();
  const { p } = placePair(w);
  assert.equal(p.party.length, 0, 'the party starts empty');
  assert.equal(p.pc.length, 0, 'the PC starts empty');
  const r1 = w.giveMon(p, w.makeMon('pidgey', 10));
  assert.deepEqual(r1, { to: 'party', box: null }, 'the first mon joins the party');
  assert.equal(p.party.length, 1, 'party has one mon');
  assert.equal(p.pc.length, 0, 'PC is still empty');
  assert.equal(p.party[0].sp, 'pidgey', 'first party mon species');
  const r2 = w.giveMon(p, w.makeMon('rattata', 10));
  assert.deepEqual(r2, { to: 'party', box: null }, 'the second mon joins the party');
  assert.equal(p.party.length, PARTY_MAX, 'party is full');
  assert.equal(p.pc.length, 0, 'PC is still empty');
  assert.equal(p.party[1].sp, 'rattata', 'second party mon species');
  const r3 = w.giveMon(p, w.makeMon('pichu', 10));
  assert.deepEqual(r3, { to: 'pc', box: 0 }, 'the third mon routes to the PC');
  assert.equal(p.party.length, PARTY_MAX, 'party stays full');
  assert.equal(p.pc.length, 1, 'PC has one mon');
  assert.equal(p.pc[0].sp, 'pichu', 'PC mon species');
  assert.equal(w.giveMon(p, null), null, 'a missing mon is ignored');
  assert.equal(p.pc.length, 1, 'the ignored mon did not change the PC');
  // PC overflow: the oldest PC entry shifts out once the PC is at PC_MAX.
  for (let i = 0; i < PC_MAX; i++) w.giveMon(p, w.makeMon('pidgey', 5 + i));
  assert.equal(p.pc.length, PC_MAX, 'the PC is capped at PC_MAX');
  assert.equal(p.pc[PC_MAX - 1].sp, 'pidgey', 'the newest PC mon is the last pidgey');
  assert.equal(p.pc[PC_MAX - 1].lvl, 5 + PC_MAX - 1, 'the newest PC mon has the highest pushed level');
  assert.equal(
    p.pc.some(m => m.sp === 'pichu'),
    false,
    'the oldest entry (pichu) shifted out',
  );
  assert.equal(p.pc[0].lvl, 5, 'the oldest remaining entry is the level 5 pidgey');
});

test('swapTo is refused while in a duel', () => {
  const w = world();
  const { p, q } = placePair(w);
  const given = w.giveMon(p, w.makeMon('pidgey', 20));
  assert.equal(given?.to, 'party', 'the bench mon is in the party');
  assert.equal(p.party.length, 1, 'one bench mon is available');
  const sp0 = p.sp;
  assert.equal(sp0, 'charmander', 'Charmander starts active');
  assert.ok(startDuel(w, p, q), 'the duel started');
  q.stun = 1e9;
  cInput(w, p, { [C_FIELD]: false, use: -1 });
  p.swapCd = 0;
  w.flush();
  assert.equal(w.swapTo(p, 0), false, 'the swap is refused during the duel');
  assert.equal(p.sp, sp0, 'the active Pokemon did not change');
  assert.equal(w.fx.filter(e => e.k === 'swap').length, 0, 'no swap fx is emitted');
  assert.equal(p.party[0].sp, 'pidgey', 'the party is unchanged');
  // Release the duel, then the same swap succeeds.
  w.endDuel(p, 'gone');
  w.flush();
  assert.equal(p.duel, null, 'the duel is released');
  assert.equal(q.duel, null, 'the wild duel is released');
  p.swapCd = 0;
  assert.equal(w.swapTo(p, 0), true, 'the swap succeeds once the duel is over');
  assert.equal(p.sp, 'pidgey', 'the bench mon is now active');
  assert.equal(p.party[0].sp, sp0, 'the previous active mon went to the bench');
});
