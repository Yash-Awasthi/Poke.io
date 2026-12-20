// BR-BASES-S2 (user_requirement.md item 24 depth): craft recipes from held items, camp chest/PC access,
// party play, shared/visiting camps, seeded camp defense waves, fast travel and extra decor slots/art.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World, T, PARTY_MAX } from '../shared/sim.js';
import { BASE, BASE_CRAFTS, BASE_DECOR, BASE_FEED, BASE_S2_FEED, BASE_S2_RULE, CAMP, baseCraft, campHasCraft, defenseFoeCount, defenseFoeLevel, travelCooldown } from '../shared/bases.js';
import { BOND } from '../shared/friendship.js';
import { createRoom, encodeSnapshot } from '../server/room.mjs';

const FULL = new URL('../data/game.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url)));
const src = rel => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const quiet = { log() {}, warn() {} };
const IV = [15, 15, 15, 15, 15, 15];

const mk = (seed = 20261219, opts = {}) => {
  const w = new World(data, { seed, wilds: 0, events: false, story: false, trainers: false, ...opts });
  w.players.clear();
  return w;
};
const camper = (w, name = 'Camper', lvl = 20) => {
  const sp = w.starters[0];
  const p = w.addPlayer(name, sp, { lvl });
  p.prot = 0;
  p.calm = 5;
  return p;
};
const openSpot = (w, fromX, fromY) => {
  for (let r = 64; r <= 4000; r += 64) {
    for (let k = 0; k < 24; k++) {
      const a = (k * Math.PI) / 12;
      const x = Math.round(fromX + Math.cos(a) * r),
        y = Math.round(fromY + Math.sin(a) * r);
      if (w.baseSpotWalkable(null, x, y)) return [x, y];
    }
  }
  return null;
};
const countRand = w => {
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
const addBench = (w, p, sp = 'squirtle') => {
  const m = w.giveMon(p, w.makeMon(sp, 20, { iv: IV, nat: 0 })) && p.party[p.party.length - 1];
  assert.ok(m, 'bench partner added');
  return m;
};
function fakeSocket() {
  const handlers = {};
  const sent = [];
  return {
    readyState: 1,
    sent,
    on(ev, fn) {
      handlers[ev] = fn;
    },
    send(s) {
      sent.push(JSON.parse(s));
    },
    close() {
      this.readyState = 3;
    },
    fire(ev, arg) {
      handlers[ev]?.(arg);
    },
    last(type) {
      return sent.filter(m => m.t === type).at(-1);
    },
  };
}
const makeFoe = (w, def, i) => w.players.get(def.foes[i]);
const killDefenseFoes = (w, p) => {
  for (const id of w.defense.foes.slice()) {
    const foe = w.players.get(id);
    assert.equal(w.defenseFoeDefeated(foe, p), true);
    w.players.delete(id);
  }
};

test('bases-s2 module: CAMP, crafted recipes, feeds and pure helpers are frozen and deterministic', () => {
  assert.ok(Object.isFrozen(CAMP) && Object.isFrozen(BASE_CRAFTS) && Object.isFrozen(BASE_S2_FEED));
  assert.deepEqual(
    { ...CAMP },
    {
      craftSlots: 4,
      storeMax: 8,
      playCd: 20,
      playBond: 1,
      playHeal: 0.03,
      visitCd: 15,
      visitHeal: 0.08,
      visitBenchHeal: 0.04,
      visitBond: 1,
      travelCd: 60,
      travelCalm: 2,
      hearthCut: 30,
      defenseCd: 90,
      defenseTime: 90,
      defenseRadius: 190,
      waves: 3,
      defenseFoeMax: 6,
      defenseLvlPad: 1,
      defenseWaveStep: 1,
      defenseExp: 3,
      defenseBond: 2,
      gardenBonus: 0.05,
      postBond: 2,
      bellFoes: 1,
    },
  );
  // The BR-BASES shelf constants stay untouched for the original slice contract.
  assert.equal(BASE.maxDecor, 4);
  assert.equal(BASE_DECOR.length, 6);
  assert.equal(BASE_CRAFTS.length, 4);
  const ids = new Set(),
    names = new Set(),
    needs = new Set();
  for (const d of BASE_CRAFTS) {
    assert.ok(Object.isFrozen(d) && d.id && d.n && d.desc && d.desc.length > 15 && d.need);
    assert.equal(ids.has(d.id), false, `unique id ${d.id}`);
    assert.equal(names.has(d.n), false, `unique name ${d.n}`);
    assert.equal(needs.has(d.need), false, `distinct recipe item ${d.need}`);
    ids.add(d.id);
    names.add(d.n);
    needs.add(d.need);
  }
  assert.deepEqual([...ids], ['herb-garden', 'training-post', 'hearth-stone', 'watch-bell']);
  assert.deepEqual([...needs], ['leftovers', 'choice-band', 'lucky-egg', 'shell-bell']);
  assert.equal(baseCraft(0).id, 'herb-garden');
  assert.equal(baseCraft('watch-bell').need, 'shell-bell');
  assert.equal(baseCraft(4), null);
  assert.equal(baseCraft(-1), null);
  assert.equal(baseCraft('nope'), null);
  assert.equal(baseCraft(null), null);
  assert.equal(campHasCraft(['herb-garden'], 'herb-garden'), true);
  assert.equal(campHasCraft(null, 'herb-garden'), false);
  assert.equal(campHasCraft('herb-garden', 'herb-garden'), false);
  // Pure defense and travel helpers clamp and scale.
  assert.equal(defenseFoeCount(1, false), 2);
  assert.equal(defenseFoeCount(2, false), 3);
  assert.equal(defenseFoeCount(3, false), 4);
  assert.equal(defenseFoeCount(9, false), CAMP.defenseFoeMax);
  assert.equal(defenseFoeCount(1, true), 1);
  assert.equal(defenseFoeCount(1, true), 1, 'never below one foe');
  assert.equal(defenseFoeCount(0, false), 2);
  assert.equal(defenseFoeCount('x', false), 2);
  assert.equal(defenseFoeLevel(20, 1), 21);
  assert.equal(defenseFoeLevel(20, 3), 23);
  assert.equal(defenseFoeLevel(2, 1), 6, 'low levels clamp to 5 then add the pad');
  assert.equal(defenseFoeLevel(100, 3), 100);
  assert.equal(travelCooldown(false), 60);
  assert.equal(travelCooldown(true), 30);
  assert.equal(typeof BASE_S2_RULE, 'string');
  assert.match(BASE_S2_RULE, /Herb Garden|Craft/);
  assert.match(BASE_S2_FEED.crafted('Herb Garden'), /Crafted Herb Garden at camp/);
  assert.match(BASE_S2_FEED.noItem('Watch Bell', 'Shell Bell'), /held Shell Bell/);
  assert.match(BASE_S2_FEED.travelCool(30.2), /31s/);
  assert.match(BASE_S2_FEED.defWave(2, 3, 3), /wave 2\/3: 3 foes/);
  for (const rel of ['../shared/bases.js', '../shared/world/bases.js']) {
    const s = src(rel);
    assert.ok(!/Math\.random|Date\.now|new Date|performance\.now|window\.|document\./.test(s), `${rel} is deterministic and DOM-free`);
  }
});

test('craftBase consumes held items (active first, then bench), fills four crafted slots and keeps the base shelf cap', () => {
  const w = mk();
  const p = camper(w);
  const bench = addBench(w, p);
  // Guards before a camp exists.
  w.fx.length = 0;
  assert.equal(w.craftBase(p, 0), false);
  assert.ok(w.fx.some(f => f.s === BASE_FEED.noBase()));
  w.pitchBase(p);
  // Missing held item does not create a craft or mutate the camp.
  w.fx.length = 0;
  assert.equal(w.craftBase(p, 0), false);
  assert.ok(w.fx.some(f => f.s === BASE_S2_FEED.noItem('Herb Garden', 'Leftovers')));
  assert.equal(p.campCraft, undefined);
  // Unknown recipe returns false silently.
  assert.equal(w.craftBase(p, 99), false);
  assert.equal(w.craftBase(p, 'nope'), false);
  // Active partner's held item is consumed first.
  p.item = 'leftovers';
  w.fx.length = 0;
  assert.equal(w.craftBase(p, 'herb-garden'), true);
  assert.equal(p.item, null);
  assert.deepEqual(p.campCraft, ['herb-garden']);
  assert.ok(w.fx.some(f => f.s === BASE_S2_FEED.crafted('Herb Garden')));
  assert.deepEqual(p.camp, { x: Math.round(p.x), y: Math.round(p.y), region: w.regionOf(p.x, p.y), decor: [], cd: 0, moveCd: 0 }, 'p.camp shape stays unchanged');
  assert.deepEqual(p.camp.decor, [], 'crafted arts live in their own slots, not the base shelf');
  // Duplicate craft is refused without eating a matching held item.
  p.item = 'leftovers';
  w.fx.length = 0;
  assert.equal(w.craftBase(p, 'herb-garden'), false);
  assert.ok(w.fx.some(f => f.s === BASE_S2_FEED.hasCraft()));
  assert.equal(p.item, 'leftovers', 'duplicate refusal keeps the held item');
  p.item = null;
  // Bench partner's held item is consumed when the active partner holds nothing.
  bench.item = 'choice-band';
  assert.equal(w.craftBase(p, 'training-post'), true);
  assert.equal(bench.item, null);
  // Two more crafts bring the camp to the full eight decorations (4 base + 4 crafted).
  assert.equal(w.decorateBase(p, 'lantern'), true);
  assert.equal(w.decorateBase(p, 'cot'), true);
  assert.equal(w.decorateBase(p, 'berry-pot'), true);
  assert.equal(w.decorateBase(p, 'banner'), true);
  assert.equal(w.decorateBase(p, 'signpost'), false, 'base shelf stays capped at four');
  p.item = 'lucky-egg';
  assert.equal(w.craftBase(p, 2), true);
  p.item = 'shell-bell';
  assert.equal(w.craftBase(p, 3), true);
  assert.deepEqual(p.campCraft, ['herb-garden', 'training-post', 'hearth-stone', 'watch-bell']);
  assert.equal(p.camp.decor.length + p.campCraft.length, 8, 'eight decorated slots at a completed camp');
  // Crafted slots refuse a fifth craft even when a malformed list has four entries.
  p.campCraft = ['a', 'b', 'c', 'd'];
  p.item = 'leftovers';
  w.fx.length = 0;
  assert.equal(w.craftBase(p, 'herb-garden'), false);
  assert.ok(w.fx.some(f => f.s === BASE_S2_FEED.craftFull()));
  assert.equal(p.item, 'leftovers', 'full refusal keeps the held item');
  // Far, dead and duelling players cannot craft.
  const q = camper(w, 'Far');
  w.pitchBase(q);
  q.x += 400;
  q.item = 'leftovers';
  w.fx.length = 0;
  assert.equal(w.craftBase(q, 'herb-garden'), false);
  assert.ok(w.fx.some(f => f.s === BASE_FEED.far()));
  q.x = q.camp.x;
  q.y = q.camp.y;
  q.duel = { id: 1, t: 0 };
  assert.equal(w.craftBase(q, 0), false);
  q.duel = null;
  q.dead = true;
  assert.equal(w.craftBase(q, 0), false);
  // Crafted arts travel with a moved camp.
  const spot = openSpot(w, p.x + 240, p.y);
  p.x = spot[0];
  p.y = spot[1];
  assert.equal(w.pitchBase(p), true);
  assert.deepEqual(p.campCraft, ['a', 'b', 'c', 'd']);
});

test('crafted arts add their camp boons: Herb Garden, Training Post, Hearth Stone and Watch Bell', () => {
  const w = mk();
  // Herb Garden adds +5% to active and bench huddle healing.
  const p = camper(w, 'Herb');
  const bench = addBench(w, p);
  w.pitchBase(p);
  p.item = 'leftovers';
  assert.equal(w.craftBase(p, 'herb-garden'), true);
  p.hp = 10;
  p.mh = 100;
  bench.hp = 10;
  const bmh = bench.mh;
  assert.equal(w.huddleBase(p), true);
  assert.ok(Math.abs(p.hp - (10 + 17)) < 1e-9, `active heals 12% + 5% (${p.hp})`);
  assert.ok(Math.abs(bench.hp - (10 + bmh * 0.13)) < 1e-9, 'bench heals 8% + 5%');
  // Training Post adds +2 bond on top of the 3 base bond.
  const q = camper(w, 'Post');
  w.pitchBase(q);
  q.item = 'choice-band';
  assert.equal(w.craftBase(q, 'training-post'), true);
  q.bd = 20;
  assert.equal(w.huddleBase(q), true);
  assert.equal(q.bd, 25, '3 base + 2 Training Post');
  // Hearth Stone shortens camp travel cooldown from 60 s to 30 s.
  const r = camper(w, 'Hearth');
  w.pitchBase(r);
  const spot = openSpot(w, r.x + 400, r.y);
  r.x = spot[0];
  r.y = spot[1];
  r.calm = 5;
  assert.equal(w.travelBase(r), true);
  assert.equal(r.campTravelCd, 60, 'plain camp travel cooldown');
  r.campTravelCd = 0;
  r.item = 'lucky-egg';
  assert.equal(w.craftBase(r, 'hearth-stone'), true);
  r.x = spot[0] + 10;
  r.y = spot[1];
  r.calm = 5;
  assert.equal(w.travelBase(r), true);
  assert.equal(r.campTravelCd, 30, 'Hearth Stone cuts 30 s from camp travel');
  // Watch Bell reduces each defense wave by one foe.
  const b = camper(w, 'Bell');
  w.pitchBase(b);
  b.item = 'shell-bell';
  assert.equal(w.craftBase(b, 'watch-bell'), true);
  assert.equal(w.startDefense(b), true);
  assert.equal(w.defense.foes.length, 1, 'wave 1 normally has two foes; Watch Bell makes it one');
});

test('camp chest stores and takes held items with swap, capacity and guards; zero RNG', () => {
  const w = mk();
  const p = camper(w);
  w.pitchBase(p);
  w.fx.length = 0;
  assert.equal(w.storeBaseItem(p), false);
  assert.ok(w.fx.some(f => f.s === BASE_S2_FEED.noHold()));
  assert.equal(w.takeBaseItem(p), false);
  assert.ok(w.fx.some(f => f.s === BASE_S2_FEED.chestEmpty()));
  p.item = 'choice-band';
  const draws = countRand(w);
  w.fx.length = 0;
  assert.equal(w.storeBaseItem(p), true);
  assert.equal(p.item, null);
  assert.deepEqual(p.campStore, ['choice-band']);
  assert.ok(w.fx.some(f => f.s === BASE_S2_FEED.stored('Choice Band')));
  p.item = 'lucky-egg';
  w.fx.length = 0;
  assert.equal(w.takeBaseItem(p), true);
  assert.equal(p.item, 'choice-band');
  assert.deepEqual(p.campStore, ['lucky-egg'], 'taking while holding swaps the held item into the chest');
  assert.ok(w.fx.some(f => f.s === BASE_S2_FEED.took('Choice Band')));
  // Fill the chest to capacity (the swap above kept one item in it).
  for (let i = p.campStore.length; i < CAMP.storeMax; i++) p.campStore.push('leftovers');
  p.item = 'life-orb';
  w.fx.length = 0;
  assert.equal(w.storeBaseItem(p), false);
  assert.ok(w.fx.some(f => f.s === BASE_S2_FEED.chestFull()));
  assert.equal(p.item, 'life-orb');
  assert.equal(draws(), 0, 'chest store/take draw no main RNG');
  // Out of camp refuses.
  const q = camper(w, 'Far');
  w.pitchBase(q);
  q.x += 400;
  q.item = 'leftovers';
  w.fx.length = 0;
  assert.equal(w.storeBaseItem(q), false);
  assert.ok(w.fx.some(f => f.s === BASE_FEED.far()));
});

test('camp PC deposits and withdraws bench Pokemon with party/PC limits and mine pcs list', () => {
  const w = mk();
  const p = camper(w);
  const bench = addBench(w, p);
  w.pitchBase(p);
  const draws = countRand(w);
  w.fx.length = 0;
  assert.equal(w.depositBasePc(p, 0), true);
  assert.equal(p.party.length, 0);
  assert.equal(p.pc.length, 1);
  assert.equal(p.pc[0], bench);
  assert.ok(w.fx.some(f => f.s.includes('was sent to the camp PC')));
  assert.deepEqual(w.mine(p).camp2.pcs, [[bench.sp, bench.lvl, 0]]);
  // Withdraw back onto the bench.
  w.fx.length = 0;
  assert.equal(w.withdrawBasePc(p, 0), true);
  assert.equal(p.pc.length, 0);
  assert.equal(p.party.length, 1);
  assert.ok(w.fx.some(f => f.s.includes('Withdrew')));
  // Party full refuses withdrawal (bench capacity is PARTY_MAX partners, mirroring giveMon).
  assert.equal(w.depositBasePc(p, 0), true);
  assert.equal(w.withdrawBasePc(p, 0), true);
  assert.ok(w.giveMon(p, w.makeMon('pidgey', 20, { iv: IV, nat: 0 })));
  assert.equal(p.party.length, PARTY_MAX);
  p.pc.push({ sp: bench.sp, lvl: 20, hp: 10, mh: 10, fainted: false });
  w.fx.length = 0;
  assert.equal(w.withdrawBasePc(p, 0), false, 'party already has the maximum bench partners');
  assert.ok(w.fx.some(f => f.s === BASE_S2_FEED.pcNoRoom()));
  // Invalid indices, fainted mons and full PC refuse.
  assert.equal(w.withdrawBasePc(p, 5), false);
  assert.equal(w.withdrawBasePc(p, -1), false);
  assert.equal(w.depositBasePc(p, 5), false);
  p.party[0].fainted = true;
  w.fx.length = 0;
  assert.equal(w.depositBasePc(p, 0), false);
  assert.ok(w.fx.some(f => f.s === BASE_S2_FEED.batchNoRoom()));
  p.party[0].fainted = false;
  p.party[0].hp = 0;
  assert.equal(w.depositBasePc(p, 0), false, 'zero-HP bench partner refused');
  p.party[0].hp = p.party[0].mh;
  p.pc = Array.from({ length: 30 }, () => ({ sp: bench.sp, lvl: 20, hp: 10, mh: 10, fainted: false }));
  w.fx.length = 0;
  assert.equal(w.depositBasePc(p, 0), false);
  assert.ok(w.fx.some(f => f.s === BASE_S2_FEED.pcFull()));
  assert.equal(draws(), 0, 'camp PC actions draw no main RNG');
  // Far from camp refuses.
  p.x += 400;
  w.fx.length = 0;
  assert.equal(w.withdrawBasePc(p, 0), false);
  assert.ok(w.fx.some(f => f.s === BASE_FEED.far()));
});

test('camp play heals a little and builds bond for active and bench on a 20 s cooldown', () => {
  const w = mk();
  const p = camper(w);
  const bench = addBench(w, p);
  w.pitchBase(p);
  p.hp = 10;
  p.mh = 100;
  bench.hp = 10;
  const bmh = bench.mh;
  p.bd = 30;
  const bbd = bench.bd ?? 0;
  w.fx.length = 0;
  assert.equal(w.playBase(p), true);
  assert.ok(Math.abs(p.hp - 13) < 1e-9, `active heals 3% (${p.hp})`);
  assert.ok(Math.abs(bench.hp - (10 + bmh * 0.03)) < 1e-9, 'bench heals 3%');
  assert.equal(p.bd, 31);
  assert.equal(bench.bd, Math.min(255, bbd + CAMP.playBond));
  assert.equal(p.campPlayCd, CAMP.playCd);
  assert.ok(w.fx.some(f => f.k === 'play' && f.id === p.id && f.s === BASE_S2_FEED.play()));
  w.fx.length = 0;
  assert.equal(w.playBase(p), false);
  assert.ok(w.fx.some(f => f.s === BASE_S2_FEED.playCool(CAMP.playCd)));
  w.stepBase(p, 20.01);
  assert.equal(p.campPlayCd, 0);
  // Banner and Training Post boost play bond; Herb Garden boosts play heal.
  p.item = 'leftovers';
  assert.equal(w.craftBase(p, 'herb-garden'), true);
  p.item = 'choice-band';
  assert.equal(w.craftBase(p, 'training-post'), true);
  assert.equal(w.decorateBase(p, 'banner'), true);
  p.hp = 10;
  p.bd = 30;
  assert.equal(w.playBase(p), true);
  assert.ok(Math.abs(p.hp - (10 + 8)) < 1e-9, 'play heals 3% + 5% Herb Garden');
  assert.equal(p.bd, 30 + CAMP.playBond + 2 + 2, 'play bond 1 + Banner 2 + Training Post 2');
  // Guards: no camp, far, dead, duelling, BR.
  const q = camper(w, 'NoCamp');
  w.fx.length = 0;
  assert.equal(w.playBase(q), false);
  assert.ok(w.fx.some(f => f.s === BASE_FEED.noBase()));
  w.pitchBase(q);
  q.x += 400;
  w.fx.length = 0;
  assert.equal(w.playBase(q), false);
  assert.ok(w.fx.some(f => f.s === BASE_FEED.far()));
  const br = mk(7, { mode: 'br' });
  const bp = camper(br);
  br.pitchBase(bp);
  assert.equal(br.playBase(bp), false);
});

test('shared camps: visitors get host lantern rest, visit restores the party and builds bond for host and guest', () => {
  const w = mk();
  const host = camper(w, 'Host');
  const guest = camper(w, 'Guest');
  const guestBench = addBench(w, guest);
  w.pitchBase(host);
  assert.equal(w.decorateBase(host, 'lantern'), true);
  assert.equal(w.decorateBase(host, 'banner'), true);
  host.item = 'leftovers';
  assert.equal(w.craftBase(host, 'herb-garden'), true);
  // Share the host camp coordinates with the guest (no own camp).
  guest.x = host.camp.x;
  guest.y = host.camp.y;
  assert.equal(w.baseHostAt(guest), host);
  assert.equal(w.baseHostAt(host), null, 'your own camp is not a host camp');
  // Shared lantern aura heals the guest and bench while inside the host radius.
  guest.hp = 10;
  guest.mh = 100;
  guestBench.hp = 10;
  const gbmh = guestBench.mh;
  w.stepBase(guest, 10);
  assert.ok(Math.abs(guest.hp - 20) < 1e-6, `host lantern heals the guest (${guest.hp})`);
  assert.ok(Math.abs(guestBench.hp - (10 + gbmh * 0.1)) < 1e-6, 'host lantern heals the guest bench');
  // Visiting heals active 8% + 5% Herb Garden, bench 4% + 5%, and adds 1 + Banner 1 bond to guest and host.
  guest.hp = 10;
  guest.mh = 100;
  guestBench.hp = 10;
  const gb0 = guest.bd,
    hb0 = host.bd;
  w.fx.length = 0;
  assert.equal(w.visitBase(guest), true);
  assert.ok(Math.abs(guest.hp - (10 + 13)) < 1e-9, `visit heals 8% + Herb Garden 5% (${guest.hp})`);
  assert.ok(Math.abs(guestBench.hp - (10 + gbmh * 0.09)) < 1e-9, 'visit heals bench 4% + 5%');
  assert.equal(guest.bd, gb0 + 2);
  assert.equal(host.bd, hb0 + 2);
  assert.equal(guest.visitCd, CAMP.visitCd);
  assert.equal(guest.campVisits, 1);
  assert.equal(host.campGuests, 1);
  assert.ok(w.fx.some(f => f.k === 'txt' && f.id === guest.id && f.s === BASE_S2_FEED.visited('Host')));
  assert.ok(w.fx.some(f => f.k === 'txt' && f.id === host.id && f.s.includes('visited your camp')));
  // Cooldown refuses immediately, then ticks on stepBase/step even without an own camp.
  w.fx.length = 0;
  assert.equal(w.visitBase(guest), false);
  assert.ok(w.fx.some(f => f.s === BASE_S2_FEED.visitCool(CAMP.visitCd)));
  w.stepBase(guest, 5);
  assert.equal(guest.visitCd, 10);
  w.step(guest, 0.5);
  assert.ok(guest.visitCd < 10 && guest.visitCd >= 9.4, 'step ticks the visit cooldown');
  // Outside every host camp refuses with noHost; host camps are not shared with dead or wild hosts.
  guest.x = host.camp.x + 500;
  w.fx.length = 0;
  assert.equal(w.visitBase(guest), false);
  assert.ok(w.fx.some(f => f.s === BASE_S2_FEED.noHost()));
  guest.x = host.camp.x;
  guest.y = host.camp.y;
  guest.visitCd = 0;
  host.dead = true;
  assert.equal(w.baseHostAt(guest), null);
  assert.equal(w.visitBase(guest), false);
});

test('fast travel to camp teleports home with calm, duel/race guards and a 60 s cooldown (30 s with Hearth Stone)', () => {
  const w = mk();
  const p = camper(w);
  // Without a camp travel refuses.
  w.fx.length = 0;
  assert.equal(w.travelBase(p), false);
  assert.ok(w.fx.some(f => f.s === BASE_FEED.noBase()));
  assert.equal(w.pitchBase(p), true);
  const spot = openSpot(w, p.x + 500, p.y + 200);
  assert.ok(spot);
  p.x = spot[0];
  p.y = spot[1];
  p.calm = 5;
  const draws = countRand(w);
  w.fx.length = 0;
  assert.equal(w.travelBase(p), true);
  assert.equal(p.x, p.camp.x);
  assert.equal(p.y, p.camp.y);
  assert.equal(p.prot, 2);
  assert.equal(p.campTravelCd, CAMP.travelCd);
  assert.ok(w.fx.some(f => f.k === 'fly' && f.id === p.id && f.s === BASE_S2_FEED.travel()));
  w.fx.length = 0;
  assert.equal(w.travelBase(p), false);
  assert.ok(w.fx.some(f => f.s === BASE_S2_FEED.travelCool(CAMP.travelCd)));
  // Cooldown ticks by dt.
  w.stepBase(p, 15);
  assert.equal(p.campTravelCd, 45);
  assert.equal(draws(), 0, 'travel draws no main RNG');
  // Guards: low calm, duel, race, dead, BR and over.
  p.campTravelCd = 0;
  p.calm = 1;
  w.fx.length = 0;
  assert.equal(w.travelBase(p), false);
  assert.ok(w.fx.some(f => f.s === BASE_S2_FEED.travelCalm()));
  p.calm = 5;
  p.duel = { id: 999, t: 0 };
  w.fx.length = 0;
  assert.equal(w.travelBase(p), false);
  assert.ok(w.fx.some(f => f.s === BASE_S2_FEED.travelBusy()));
  p.duel = null;
  p.race = { region: 0, town: 0, cp: 0, t: 0, lim: 60, gates: [] };
  assert.equal(w.travelBase(p), false);
  p.race = null;
  p.dead = true;
  assert.equal(w.travelBase(p), false);
  p.dead = false;
  const br = mk(7, { mode: 'br' });
  const bp = camper(br);
  br.pitchBase(bp);
  bp.calm = 5;
  assert.equal(br.travelBase(bp), false);
  w.over = 1;
  assert.equal(w.travelBase(p), false);
});

test('camp defense waves: seeded spawn (8 RNG per foe), three waves, clear payout and cooldown', () => {
  const w = mk(20261219);
  const p = camper(w, 'Defender', 20);
  w.fx.length = 0;
  assert.equal(w.startDefense(p), false, 'needs a camp');
  assert.ok(w.fx.some(f => f.s === BASE_FEED.noBase()));
  w.pitchBase(p);
  // Far from camp refuses.
  const far = openSpot(w, p.x + 500, p.y);
  const ox = p.x,
    oy = p.y;
  p.x = far[0];
  p.y = far[1];
  w.fx.length = 0;
  assert.equal(w.startDefense(p), false);
  assert.ok(w.fx.some(f => f.s === BASE_FEED.far()));
  p.x = ox;
  p.y = oy;
  p.exp = w.expAt(p.sp, p.lvl);
  p.bd = 40;
  const draws = countProgressRolls(w);
  w.fx.length = 0;
  assert.equal(w.startDefense(p), true);
  const def = w.defense;
  assert.equal(def.wave, 1);
  assert.equal(def.waves, 3);
  assert.equal(def.foes.length, 2, 'wave 1 spawns two foes');
  assert.equal(def.owner, p.id);
  assert.equal(draws(), 16, 'two wild foes draw 8 progress-stream values each through addPlayer');
  assert.ok(w.fx.some(f => f.k === 'txt' && f.s === BASE_S2_FEED.defWave(1, 3, 2)));
  const first = makeFoe(w, def, 0);
  assert.equal(first.lvl, 21, 'wave 1 level is reference + 1');
  assert.equal(first.wild, true);
  assert.equal(first.defense, def.seq);
  assert.ok(w.starters.includes(first.sp));
  // Active defense appears in snapshot root def and owner mine.camp2.def, and blocks a second start.
  const snap = w.snapshot();
  assert.deepEqual(Object.keys(snap.def).sort(), ['foes', 'lim', 'owner', 'r', 'region', 't', 'wave', 'waves', 'x', 'y']);
  assert.equal(snap.def.wave, 1);
  assert.equal(snap.def.foes, 2);
  assert.deepEqual(Object.keys(w.mine(p).camp2.def).sort(), ['foes', 'lim', 't', 'wave', 'waves']);
  const wire = JSON.parse(encodeSnapshot(snap).for({ x: p.x, y: p.y }, '', w.mine(p)));
  assert.equal(wire.c.def.wave, 1, 'LAN snapshot meta carries def');
  w.fx.length = 0;
  assert.equal(w.startDefense(p), false);
  assert.ok(w.fx.some(f => f.s === BASE_S2_FEED.defBusy()));
  // Wave 1 -> wave 2 -> wave 3 with rising foe counts and levels; clearing pays EXP and bond and sets cooldown 90 s.
  const exp0 = p.exp,
    bd0 = p.bd,
    lvl0 = p.lvl,
    chunk = w.lvlChunk(p);
  killDefenseFoes(w, p);
  assert.equal(def.foes.length, 0);
  assert.equal(def.kills, 2);
  // step() drives the defense timer through the real tick path; stepDefense advances the wave.
  assert.equal(w.stepDefense(0.1), false);
  assert.equal(def.wave, 2);
  assert.equal(def.foes.length, 3);
  assert.equal(makeFoe(w, def, 0).lvl, 22);
  killDefenseFoes(w, p);
  assert.equal(w.stepDefense(0.1), false);
  assert.equal(def.wave, 3);
  assert.equal(def.foes.length, 4);
  assert.equal(makeFoe(w, def, 0).lvl, 23);
  killDefenseFoes(w, p);
  w.fx.length = 0;
  assert.equal(w.stepDefense(0.1), true, 'empty third wave clears the defense');
  assert.equal(w.defense, null);
  assert.equal(p.exp - exp0, chunk * CAMP.defenseExp * CAMP.waves, 'clear pays 3 level chunks per wave');
  assert.equal(p.bd, bd0 + CAMP.defenseBond + (p.lvl - lvl0) * BOND.lvlGain, 'clear pays defense bond plus level-up bond');
  assert.equal(p.campDefCd, CAMP.defenseCd);
  assert.equal(p.campDefends, 1);
  assert.ok(w.fx.some(f => f.s === BASE_S2_FEED.defClear()));
  assert.equal(Object.hasOwn(w.snapshot(), 'def'), false, 'snapshot def key disappears when idle');
  assert.equal(w.mine(p).camp2.def, null);
  // Cooldown refuses a restart until it ticks down.
  w.fx.length = 0;
  assert.equal(w.startDefense(p), false);
  assert.ok(w.fx.some(f => f.s === BASE_S2_FEED.defCool(CAMP.defenseCd)));
  w.stepBase(p, 90.01);
  assert.equal(p.campDefCd, 0);
  // Same seed and actions reproduce identical defense spawns; different seeds shift them.
  const run = seed => {
    const w2 = mk(seed);
    const q = camper(w2, 'Defender', 20);
    w2.pitchBase(q);
    w2.startDefense(q);
    const d = w2.defense;
    const out = d.foes.map(id => {
      const f = w2.players.get(id);
      return [f.sp, f.lvl, f.x, f.y];
    });
    return { out, def: w2.snapshot().def };
  };
  assert.deepEqual(run(20261219), run(20261219), 'same seed spawns the same wave');
  assert.notDeepEqual(run(20261219).out, run(777).out, 'different seed shifts the wave');
});

test('defense timeout, owner death/flee, real KO hook and cleanup end with no reward and a cooldown', () => {
  const w = mk(11);
  const p = camper(w, 'Hold', 20);
  w.pitchBase(p);
  // Timeout: living foes are removed, no EXP or bond, cooldown is set.
  assert.equal(w.startDefense(p), true);
  const def = w.defense;
  const foeIds = def.foes.slice();
  const exp0 = p.exp,
    bd0 = p.bd;
  w.fx.length = 0;
  assert.equal(w.stepDefense(CAMP.defenseTime + 0.1), true, 'timer expiry ends the defense');
  assert.equal(w.defense, null);
  assert.equal(p.exp, exp0);
  assert.equal(p.bd, bd0);
  assert.equal(p.campDefCd, CAMP.defenseCd);
  for (const id of foeIds) assert.equal(w.players.has(id), false, 'timeout removes living defense foes');
  assert.ok(w.fx.some(f => f.s === BASE_S2_FEED.defTimeout()));
  // Owner death ends the defense.
  p.campDefCd = 0;
  assert.equal(w.startDefense(p), true);
  const def2 = w.defense;
  p.dead = true;
  w.fx.length = 0;
  assert.equal(w.stepDefense(0.1), true);
  assert.equal(w.defense, null);
  assert.equal(p.campDefCd, CAMP.defenseCd);
  assert.ok(w.fx.some(f => f.s === BASE_S2_FEED.defLeft()));
  for (const id of def2.foes) assert.equal(w.players.has(id), false);
  p.dead = false;
  // Owner fleeing far from camp ends the defense.
  p.campDefCd = 0;
  assert.equal(w.startDefense(p), true);
  p.x += 1000;
  assert.equal(w.stepDefense(0.1), true);
  assert.equal(w.defense, null);
  p.x = p.camp.x;
  p.y = p.camp.y;
  // Real combat KO path reports defense foes through ko() -> defenseFoeDefeated.
  p.campDefCd = 0;
  assert.equal(w.startDefense(p), true);
  const def3 = w.defense;
  const target = w.players.get(def3.foes[0]);
  w.damage(target, target.mh + 10, p.id);
  assert.equal(target.dead, true);
  assert.equal(def3.foes.length, 1, 'KO hook removed the defeated defense foe');
  assert.equal(def3.kills, 1);
  // Unrelated foes and missing defense are ignored.
  assert.equal(w.defenseFoeDefeated({ defense: 999 }, p), false);
  w.endDefense('left');
  assert.equal(w.defense, null);
  assert.equal(w.defenseFoeDefeated({}, p), false);
});

test('snapshot and mine compatibility: S2 fields are additive, conditional and clean for camp-less players', () => {
  const w = mk();
  const p = camper(w);
  const other = camper(w, 'Other');
  const rootKeys = Object.keys(w.snapshot()).sort();
  const beforeOther = JSON.stringify(w.snapshot().p.find(r => r.id === other.id));
  const beforeMine = JSON.stringify(w.mine(p));
  assert.equal(Object.hasOwn(w.mine(p), 'camp2'), false);
  assert.equal(Object.hasOwn(w.snapshot(), 'def'), false);
  w.pitchBase(p);
  // Fresh camp: row.camp keeps the original exact shape, campC stays absent, mine.camp2 is a separate object.
  let row = w.snapshot().p.find(r => r.id === p.id);
  assert.deepEqual(row.camp, { x: Math.round(p.x), y: Math.round(p.y), r: BASE.radius, d: [] });
  assert.equal(Object.hasOwn(row, 'campC'), false);
  assert.deepEqual(Object.keys(w.mine(p).camp).sort(), ['cd', 'decor', 'moveCd', 'r', 'region', 'x', 'y']);
  assert.deepEqual(Object.keys(w.mine(p).camp2).sort(), ['craft', 'def', 'defCd', 'guests', 'pcs', 'playCd', 'store', 'travelCd', 'visitCd', 'visits']);
  assert.deepEqual(w.mine(p).camp2.craft, []);
  assert.deepEqual(w.mine(p).camp2.store, []);
  assert.deepEqual(w.mine(p).camp2.pcs, []);
  assert.equal(w.mine(p).camp2.def, null);
  // Crafting exposes campC on the row and craft on camp2; camp itself stays exact.
  w.decorateBase(p, 'lantern');
  p.item = 'leftovers';
  assert.equal(w.craftBase(p, 'herb-garden'), true);
  row = w.snapshot().p.find(r => r.id === p.id);
  assert.deepEqual(row.camp, { x: Math.round(p.x), y: Math.round(p.y), r: BASE.radius, d: ['lantern'] });
  assert.deepEqual(row.campC, ['herb-garden']);
  assert.deepEqual(w.mine(p).camp2.craft, ['herb-garden']);
  // Returned arrays are copies and never alias live state.
  w.mine(p).camp2.craft.push('mutated');
  w.mine(p).camp2.store.push('mutated');
  row.campC.push('mutated');
  assert.deepEqual(p.campCraft, ['herb-garden']);
  assert.equal(p.campStore, undefined);
  assert.equal(Object.keys(w.snapshot()).includes('def'), false);
  assert.deepEqual(Object.keys(w.snapshot()).sort(), rootKeys, 'root keys unchanged while idle');
  assert.equal(JSON.stringify(w.snapshot().p.find(r => r.id === other.id)), beforeOther, 'camp-less other row unchanged');
  const wire = JSON.parse(encodeSnapshot(w.snapshot()).for(row, '', w.mine(p)));
  assert.deepEqual(wire.c.p.find(r => r.id === p.id).campC, ['herb-garden']);
  assert.deepEqual(wire.me.camp2.craft, ['herb-garden']);
  assert.ok(!JSON.stringify(wire).includes('undefined'));
  assert.equal(Object.hasOwn(wire.c, 'def'), false, 'idle wire meta omits def');
  assert.equal(wire.me.camp2.def, null, 'idle camp2 keeps a null defense slot');
  // Removing the camp clears both camp and camp2, restoring the fresh mine object.
  p.camp = null;
  assert.equal(JSON.stringify(w.mine(p)), beforeMine);
});

test('room base schema accepts all S2 ops, rejects malformed indices and ignores spectators', () => {
  const world = mk(9);
  const room = createRoom({ world, bots: 0, log: quiet });
  const ws = fakeSocket();
  room.attach(ws);
  ws.fire('message', JSON.stringify({ t: 'join', name: 'Ash', sp: 'charmander' }));
  const init = ws.last('init');
  const me = world.players.get(init.id);
  me.prot = 0;
  me.duel = null;
  me.calm = 5;
  const rej0 = room.stats.rejectedMessage;
  for (const bad of [
    { t: 'base', op: 'craft', k: 4 },
    { t: 'base', op: 'craft', k: 'herb-garden' },
    { t: 'base', op: 'deposit', k: 2 },
    { t: 'base', op: 'deposit', k: -1 },
    { t: 'base', op: 'withdraw', k: 30 },
    { t: 'base', op: 'withdraw', k: 1.5 },
    { t: 'base', op: 'nope' },
  ]) {
    ws.fire('message', JSON.stringify(bad));
  }
  assert.ok(room.stats.rejectedMessage >= rej0 + 7, 'malformed S2 base messages are rejected');
  // Pitch, craft from held item and store it in the chest through room actions.
  ws.fire('message', JSON.stringify({ t: 'base', op: 'pitch' }));
  assert.ok(me.camp, 'pitch created the camp');
  me.item = 'leftovers';
  ws.fire('message', JSON.stringify({ t: 'base', op: 'craft', k: 0 }));
  assert.deepEqual(me.campCraft, ['herb-garden']);
  assert.equal(me.item, null);
  me.item = 'life-orb';
  ws.fire('message', JSON.stringify({ t: 'base', op: 'store' }));
  assert.deepEqual(me.campStore, ['life-orb']);
  ws.fire('message', JSON.stringify({ t: 'base', op: 'take' }));
  assert.equal(me.item, 'life-orb');
  assert.deepEqual(me.campStore, []);
  ws.fire('message', JSON.stringify({ t: 'base', op: 'play' }));
  assert.equal(me.campPlayCd, CAMP.playCd);
  ws.fire('message', JSON.stringify({ t: 'base', op: 'defend' }));
  assert.ok(world.defense && world.defense.owner === me.id, 'defend started a camp defense');
  ws.fire('message', JSON.stringify({ t: 'base', op: 'defend' }));
  assert.ok(world.defense, 'second defend did not replace the active defense');
  // PC deposit/withdraw through room actions.
  const bench = world.giveMon(me, world.makeMon('squirtle', 20, { iv: IV, nat: 0 })) && me.party[me.party.length - 1];
  assert.ok(bench);
  ws.fire('message', JSON.stringify({ t: 'base', op: 'deposit', k: 0 }));
  assert.equal(me.party.length, 0);
  assert.equal(me.pc.length, 1);
  ws.fire('message', JSON.stringify({ t: 'base', op: 'withdraw', k: 0 }));
  assert.equal(me.party.length, 1);
  assert.equal(me.pc.length, 0);
  // Travel works once the defense has ended and a spot is away from camp.
  world.endDefense('left');
  const spot = openSpot(world, me.x + 500, me.y);
  me.x = spot[0];
  me.y = spot[1];
  me.calm = 5;
  ws.fire('message', JSON.stringify({ t: 'base', op: 'travel' }));
  assert.equal(me.x, me.camp.x);
  assert.equal(me.y, me.camp.y);
  // Visiting a host camp through the room action.
  const host = world.addPlayer('Host', 'squirtle', { lvl: 20 });
  host.prot = 0;
  const hs = openSpot(world, host.x, host.y);
  host.x = hs[0];
  host.y = hs[1];
  world.pitchBase(host);
  world.decorateBase(host, 'banner');
  me.campTravelCd = 0;
  me.visitCd = 0;
  me.x = host.camp.x;
  me.y = host.camp.y;
  ws.fire('message', JSON.stringify({ t: 'base', op: 'visit' }));
  assert.equal(me.campVisits, 1);
  // Spectators never reach base actions.
  const view = fakeSocket();
  room.attach(view);
  view.fire('message', JSON.stringify({ t: 'join', name: 'Watcher', sp: 'charmander', spectate: true }));
  const playersBefore = world.players.size;
  const campsBefore = [...world.players.values()].filter(q => q.camp).length;
  for (const op of ['pitch', 'play', 'defend', 'travel', 'store']) view.fire('message', JSON.stringify({ t: 'base', op }));
  assert.equal(world.players.size, playersBefore, 'spectator creates no player');
  assert.equal([...world.players.values()].filter(q => q.camp).length, campsBefore, 'spectator pitched no camp');
});

test('S2 camp flow is deterministic, draws zero RNG for non-spawn actions and survives reset with 8 draws', () => {
  const setup = seed => {
    const w = mk(seed);
    const p = camper(w);
    addBench(w, p);
    return { w, p };
  };
  const { w, p } = setup(20261219);
  const bench = p.party[0];
  w.pitchBase(p);
  p.item = 'leftovers';
  const draws = countRand(w);
  assert.equal(w.craftBase(p, 'herb-garden'), true);
  assert.equal(w.storeBaseItem(p), false, 'nothing held after crafting');
  p.item = 'lucky-egg';
  assert.equal(w.storeBaseItem(p), true);
  assert.equal(w.takeBaseItem(p), true);
  assert.equal(w.depositBasePc(p, 0), true);
  assert.equal(w.withdrawBasePc(p, 0), true);
  p.campPlayCd = 0;
  assert.equal(w.playBase(p), true);
  const spot = openSpot(w, p.x + 400, p.y);
  p.x = spot[0];
  p.y = spot[1];
  p.calm = 5;
  assert.equal(w.travelBase(p), true);
  w.stepBase(p, 5);
  assert.equal(draws(), 0, 'craft, chest, PC, play and travel draw no main RNG');
  // Same seed and actions give identical snapshot and mine output.
  const run = seed => {
    const { w: w2, p: p2 } = setup(seed);
    w2.pitchBase(p2);
    p2.item = 'choice-band';
    w2.craftBase(p2, 'training-post');
    w2.decorateBase(p2, 'lantern');
    w2.storeBaseItem(p2);
    w2.depositBasePc(p2, 0);
    w2.withdrawBasePc(p2, 0);
    w2.playBase(p2);
    w2.huddleBase(p2);
    for (let i = 0; i < 8; i++) w2.step(p2, 0.1);
    return { snap: JSON.stringify(w2.snapshot()), mine: JSON.stringify(w2.mine(p2)) };
  };
  assert.deepEqual(run(7), run(7), 'same seed and actions match');
  assert.deepEqual(run(21), run(21), 'same seed and actions match on another seed');
  // Reset preserves camp and all S2 camp state with the usual 8 draws.
  const campBefore = JSON.parse(JSON.stringify(p.camp));
  const craftBefore = JSON.parse(JSON.stringify(p.campCraft));
  const storeBefore = JSON.parse(JSON.stringify(p.campStore));
  const travelBefore = p.campTravelCd;
  p.dead = true;
  const resetDraws = countProgressRolls(w);
  w.reset(p, w.starters[0], 5, [p.camp.x, p.camp.y]);
  assert.equal(resetDraws(), 8, 'reset still draws 8 progress-stream values');
  assert.deepEqual(p.camp, campBefore, 'camp survives respawn');
  assert.deepEqual(p.campCraft, craftBefore, 'crafted arts survive respawn');
  assert.deepEqual(p.campStore, storeBefore, 'camp chest survives respawn');
  assert.equal(p.campTravelCd, travelBefore, 'camp travel cooldown survives respawn');
  assert.ok(bench, 'bench helper sanity');
});

test('client, renderer, offline and docs wiring for camp depth', () => {
  const main = src('../public/js/main.js');
  const rend = src('../public/js/render.js');
  const basesSrc = src('../public/js/render-world-art-bases.js');
  const off = src('../public/js/offline.js');
  const net = src('../public/js/net.js');
  const html = src('../public/index.html');
  assert.ok(main.includes("from '/shared/bases.js'") && main.includes('BASE_CRAFTS') && main.includes('CAMP'));
  assert.ok(main.includes('function baseAct(op, k)'));
  for (const op of ['craft', 'store', 'take', 'deposit', 'withdraw']) assert.ok(main.includes(`baseAct('${op}'`), `map panel uses ${op}`);
  for (const label of ['Play with party (Z)', 'Travel to camp (K)', 'Defend camp (L)', 'Visit camp']) assert.ok(main.includes(`addBtn('${label}'`), `map panel action ${label}`);
  assert.ok(main.includes('baseAct(op)'));
  assert.ok(main.includes("e.code === 'KeyK'") && main.includes("e.code === 'KeyZ'") && main.includes("e.code === 'KeyL'"));
  assert.ok(main.includes('Craft ${d.n}') || main.includes('Craft ${d.n} (${itemName})'));
  assert.ok(rend.includes('drawBaseMarker(g, b, now, z, p.campC)'));
  assert.ok(basesSrc.includes('function drawBaseGlyph(') && basesSrc.includes('function drawDefenseMarker('));
  assert.ok(rend.includes('drawDefenseMarker(g, snap.def, now, z)'));
  assert.ok(rend.includes("ev.k === 'play'"));
  const helperStart = basesSrc.indexOf('function drawBaseGlyph(');
  const helperEnd = basesSrc.indexOf('// BR-BASES: camp marker under entities');
  assert.ok(helperStart > 0 && helperEnd > helperStart);
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(basesSrc.slice(helperStart, helperEnd)), 'drawBaseGlyph uses FX_TOKENS only');
  const defStart = basesSrc.indexOf('function drawDefenseMarker(');
  const defEnd = basesSrc.indexOf('\n}\n', defStart) + 3;
  assert.ok(defStart > 0 && defEnd > defStart);
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(basesSrc.slice(defStart, defEnd)), 'drawDefenseMarker has no raw colours');
  for (const op of ['craft', 'store', 'take', 'deposit', 'withdraw', 'play', 'visit', 'travel', 'defend']) assert.ok(off.includes(`op === '${op}'`), `offline dispatches ${op}`);
  assert.ok(net.includes('base(op, k)') && net.includes("{ t: 'base', op, k }"));
  assert.ok(!/id="campNew"/.test(html), 'no new HTML ids required');
  const docs = src('../docs/BASES.md');
  assert.ok(/BR-BASES-S2/.test(docs));
});
