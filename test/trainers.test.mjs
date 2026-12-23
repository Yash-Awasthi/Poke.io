// BR-NPCTRAINERS (user_requirement.md item 20): travelling NPC trainers who roam seeded town routes,
// battle wild Pokemon and challenge players.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World } from '../shared/sim.js';
import { BOT_TIERS } from '../shared/rules.js';
import { BOT_NAMES } from '../shared/world/util.js';
import { TIER_PAD, WANDER, WANDERERS, WANDER_FEED, WANDER_RULE, hash32, wandererDwell, wandererRoute, wandererSlot } from '../shared/trainers.js';
import { decodeReplay, encodeReplay, makeReplay } from '../shared/replay-player.js';

const FULL = new URL('../data/game.json', import.meta.url);
const SOURCE = fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(SOURCE));

const world = (seed = 20261219, opts = {}) => {
  const w = new World(data, { seed, wilds: 0, events: false, ...opts });
  w.players.clear();
  return w;
};
const anchor = (w, lvl = 5, x = 3000, y = 3000) => {
  const sp = w.starters[0];
  const h = w.addPlayer('Ash', sp, { lvl });
  w.place(h, sp, sp, lvl, x, y);
  h.prot = 0;
  return h;
};
const wandererOf = w => [...w.players.values()].find(p => p.npc?.kind === 'wanderer');
const spawnOne = (w, lvl = 5) => {
  const h = anchor(w, lvl);
  w.tick(0.05);
  const t = wandererOf(w);
  assert.ok(t, 'wanderer spawned for the occupied region');
  return { h, t };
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

test('trainers off by default: zero wanderers, zero extra draws, no snapshot shape change', () => {
  const w1 = world(7);
  const w2 = world(7, { trainers: false });
  assert.equal(w1.trainersOn, false);
  assert.equal(w2.trainersOn, false);
  const h1 = anchor(w1); // h1 and h2 consume the same draws in the same order
  const h2 = anchor(w2);
  for (let i = 0; i < 20; i++) {
    w1.tick(0.05);
    w2.tick(0.05);
    assert.equal(w1.players.size, w2.players.size);
    assert.equal(w1.rand(), w2.rand());
  }
  assert.equal(wandererOf(w1), undefined);
  assert.equal(wandererOf(w2), undefined);
  assert.equal(w1.snapshot().p.find(r => r.id === h1.id).np, undefined);
  assert.equal(w1.mine(h1).wanderWins, 0);
  assert.equal(w1.mine(h2).wanderStreak, 0);
  for (const f of ['shared/trainers.js', 'shared/world/trainers.js']) {
    const src = fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
    assert.ok(!/Math\.random|Date\.now|new Date|performance\.now|window\.|document\./.test(src), `${f} is RNG/clock/DOM free`);
  }
});

test('pure module: frozen roster/constants/feeds, valid types/tiers, no BOT_NAMES collision, hash helpers', () => {
  assert.ok(Object.isFrozen(WANDERERS) && Object.isFrozen(WANDER) && Object.isFrozen(TIER_PAD) && Object.isFrozen(WANDER_FEED));
  assert.equal(WANDERERS.length, 12);
  assert.equal(typeof WANDER_RULE, 'string');
  const bots = new Set(BOT_NAMES);
  const seen = new Set();
  for (const e of WANDERERS) {
    assert.ok(e.n && e.title && e.type && e.tier);
    assert.ok(Object.hasOwn(BOT_TIERS, e.tier), `${e.n} has a valid bot tier`);
    const full = `${e.title} ${e.n}`;
    assert.ok(!bots.has(full) && !seen.has(full), `${full} is an original name`);
    seen.add(full);
  }
  assert.equal(WANDER.partySize, 2);
  assert.equal(WANDER.maxActive, 4);
  assert.equal(WANDER.firstExp, 14);
  assert.equal(WANDER.rematchExp, 6);
  assert.equal(WANDER.cooldown, 90);
  assert.equal(TIER_PAD.easy, 0);
  assert.equal(TIER_PAD.normal, 1);
  assert.equal(TIER_PAD.hard, 2);
  assert.equal(hash32('a', 1), hash32('a', 1));
  assert.notEqual(hash32('a', 1), hash32('a', 2));
  for (let r = 0; r < 25; r++) {
    const s = wandererSlot(20261219, r, 0);
    assert.ok(Number.isInteger(s) && s >= 0 && s < WANDERERS.length);
  }
  const ids = [4, 9, 2, 7, 1];
  const route = wandererRoute(20261219, 0, 0, ids);
  assert.deepEqual(
    [...route].sort((a, b) => a - b),
    [1, 2, 4, 7, 9],
    'route is a permutation',
  );
  assert.deepEqual(route, wandererRoute(20261219, 0, 0, ids), 'route is deterministic');
  assert.deepEqual(wandererRoute(1, 0, 0, []), []);
  assert.deepEqual(wandererRoute(1, 0, 0, null), []);
  const dwell = wandererDwell(20261219, 0, 0, 1);
  assert.ok(dwell >= WANDER.dwellMin && dwell < WANDER.dwellMin + WANDER.dwellSpan);
  assert.equal(typeof WANDER_FEED.spotted('A', 'B'), 'string');
  assert.match(WANDER_FEED.challenge('Wayfarer Neru', 'normal'), /Wandering Wayfarer Neru wants to battle! \(NORMAL\)/);
  assert.match(WANDER_FEED.win('Ash', 'Wayfarer Neru'), /defeated wandering Wayfarer Neru!/);
});

test('spawn and travel: one wanderer per occupied region, valid identity, zero travel/telegraph reason draws', () => {
  const w = world(7, { trainers: true });
  assert.equal(w.trainersOn, true);
  const h = anchor(w);
  w.tick(0.05);
  const t = wandererOf(w);
  const region = w.regionOf(h.x, h.y);
  assert.ok(t && t.npc.kind === 'wanderer' && t.npc.region === region && t.npc.idx === 0);
  const roster = WANDERERS[wandererSlot(7, region, 0)];
  assert.equal(t.name, `${roster.title} ${roster.n}`);
  assert.equal(t.tier, roster.tier);
  assert.equal(t.dormant, true);
  assert.ok(t.npc.route.length > 0);
  // second tick in the same occupied region does not spawn another
  w.tick(0.05);
  assert.equal([...w.players.values()].filter(p => p.npc?.kind === 'wanderer').length, 1);
  // travel/think/telegraph helpers draw zero main-stream values
  const draws = countRand(w);
  const t2 = wandererOf(w);
  t2.npc.dwell = 0;
  t2.cool = 0;
  w.thinkWanderer(t2, 0.5);
  w.stepWanderer(t2, 0.05);
  assert.equal(draws(), 0, 'travel tick and think draw nothing');
  // arriving at the current waypoint advances it and starts a dwell
  const town = w.towns[t2.npc.route[t2.npc.wp]];
  const [tx, ty] = w.wandererTownSpot(town);
  t2.x = tx;
  t2.y = ty;
  t2.npc.dwell = 0;
  t2.npc.tele = 0;
  t2.npc.teleId = 0;
  const beforeWp = t2.npc.wp;
  w.thinkWanderer(t2, 0.5);
  w.stepWanderer(t2, 0.05);
  assert.equal(t2.npc.wp, (beforeWp + 1) % t2.npc.route.length);
  assert.ok(t2.npc.dwell > 0, 'arrival starts a dwell');
  void h;
});

test('wild battle: enters wild mode through real fight path, releases aggro on timeout or leash', () => {
  const w = world(7, { trainers: true });
  const { t } = spawnOne(w);
  t.cool = 100; // block telegraphs while testing wild behaviour
  const wild = w.addPlayer('', w.starters[1], { wild: true, lvl: 5, at: [t.x + 120, t.y] });
  wild.prot = 0;
  t.npc.dwell = 0;
  w.thinkWanderer(t, 0.5);
  assert.equal(t.npc.mode, 'wild');
  assert.equal(wild.aggro, t.id);
  assert.equal(t.prot, 0);
  assert.equal(t.dormant, false);
  t.npc.wildT = 0.05;
  w.stepWanderer(t, 0.1);
  assert.equal(t.npc.mode, 'travel');
  assert.equal(wild.aggro, 0, 'aggro cleared when the wild fight ends');
  assert.equal(t.dormant, true);
  // leash end
  w.thinkWanderer(t, 0.5);
  assert.equal(t.npc.mode, 'wild');
  wild.x = t.x + WANDER.wildLeash + 500;
  w.stepWanderer(t, 0.05);
  assert.equal(t.npc.mode, 'travel');
  assert.equal(t.npc.wildId, 0);
});

test('telegraph then exactly one challenge after WANDER.telegraph seconds', () => {
  const w = world(7, { trainers: true });
  const { h, t } = spawnOne(w);
  h.lvl = WANDER.minLevel;
  h.x = t.x + 40;
  h.y = t.y;
  t.cool = 0;
  t.npc.dwell = 0;
  w.fx.length = 0;
  w.stepWanderer(t, 0.05);
  assert.ok(t.npc.tele > 0 && t.npc.tele <= WANDER.telegraph);
  assert.equal(t.npc.mode, 'travel');
  assert.ok(w.fx.some(f => f.k === 'feed' && f.s === WANDER_FEED.spotted(t.name, h.name)));
  assert.equal(
    w.fx.some(f => f.k === 'challenge'),
    false,
    'no challenge during telegraph',
  );
  for (let i = 0; i < Math.floor((WANDER.telegraph - 0.15) / 0.05); i++) w.stepWanderer(t, 0.05);
  assert.equal(t.npc.mode, 'travel');
  assert.equal(
    w.fx.some(f => f.k === 'challenge'),
    false,
  );
  for (let i = 0; i < 8; i++) w.stepWanderer(t, 0.05);
  assert.equal(t.npc.mode, 'challenge');
  const chs = w.fx.filter(f => f.k === 'challenge');
  assert.equal(chs.length, 1);
  assert.equal(chs[0].id, h.id);
  assert.ok(Number.isFinite(chs[0].x) && Number.isFinite(chs[0].y));
  assert.ok(w.fx.some(f => f.k === 'feed' && f.s === WANDER_FEED.accepted(h.name, t.name)));
});

test('telegraph grace cancel: leaving the grace radius posts a declined feed and starts a cooldown', () => {
  const w = world(7, { trainers: true });
  const { h, t } = spawnOne(w);
  h.lvl = WANDER.minLevel;
  h.x = t.x + 40;
  h.y = t.y;
  t.cool = 0;
  t.npc.dwell = 0;
  w.stepWanderer(t, 0.05);
  assert.ok(t.npc.tele > 0);
  h.x = t.x + WANDER.notice * WANDER.graceMul + 20;
  w.fx.length = 0;
  w.stepWanderer(t, 0.05);
  assert.equal(t.npc.tele, 0);
  assert.equal(t.npc.mode, 'travel');
  assert.ok(t.cool > 0 && t.cool <= WANDER.declineGrace);
  assert.ok(w.fx.some(f => f.k === 'feed' && f.s === WANDER_FEED.declined(h.name, t.name)));
  assert.equal(
    w.fx.some(f => f.k === 'challenge'),
    false,
  );
  h.x = t.x + 40;
  const cool = t.cool;
  w.stepWanderer(t, cool * 0.5);
  assert.equal(t.npc.tele, 0, 'no retrigger during cooldown');
  w.stepWanderer(t, cool);
  assert.ok(t.npc.tele > 0, 'telegraph restarts after cooldown');
});

test('ineligible worlds and players: quiet/br/over and dead/duel/wild/bot/NPC never challenge or spawn', () => {
  const w = world(7, { trainers: true });
  const { h, t } = spawnOne(w);
  h.lvl = WANDER.minLevel;
  h.x = t.x + 40;
  h.y = t.y;
  t.cool = 0;
  const tryBlocked = () => {
    w.fx.length = 0;
    const ok = w.wandererChallenge(t, h);
    return ok;
  };
  h.duel = { id: 999, t: 0 };
  assert.equal(tryBlocked(), false);
  h.duel = null;
  h.dead = true;
  assert.equal(tryBlocked(), false);
  h.dead = false;
  h.bot = true;
  assert.equal(tryBlocked(), false);
  h.bot = false;
  const savedWild = h.wild;
  h.wild = true;
  assert.equal(tryBlocked(), false);
  h.wild = savedWild;
  w.quiet = true;
  assert.equal(tryBlocked(), false);
  w.quiet = false;
  w.over = 1;
  assert.equal(tryBlocked(), false);
  w.over = 0;
  w.mode = 'br';
  assert.equal(tryBlocked(), false);
  w.mode = 'ffa';
  const qw = world(7, { trainers: true, quiet: true });
  anchor(qw);
  qw.tick(0.05);
  assert.equal(wandererOf(qw), undefined, 'quiet worlds spawn no wanderers');
  const bw = world(7, { trainers: true, mode: 'br' });
  anchor(bw);
  bw.tick(0.05);
  assert.equal(wandererOf(bw), undefined, 'battle royale spawns no wanderers');
});

test('challenge builds a scaled 2-mon own-type party with tier padding and hidden party', () => {
  const w = world(7, { trainers: true });
  const h = anchor(w, 5);
  w.tick(0.05);
  const t = wandererOf(w);
  t.cool = 0;
  h.x = t.x + 40;
  h.y = t.y;
  assert.equal(w.wandererChallenge(t, h), true);
  assert.equal(t.npc.mode, 'challenge');
  assert.equal(t.party.length, WANDER.partySize - 1, 'one bench partner');
  const pad = TIER_PAD[t.npc.tier] ?? 1;
  assert.equal(t.lvl, 5 + pad);
  assert.equal(t.party[0].lvl, 5 + pad + 1);
  assert.equal(t.challenger, h.id);
  assert.equal(t.dormant, false);
  assert.equal(t.prot, 0);
  assert.ok(t.chT > 0 && t.chT <= WANDER.chT);
  assert.equal(w.legendSet.has(t.sp), false, 'wanderer ace is not a legendary');
  assert.equal(w.legendSet.has(t.party[0].sp), false, 'bench partner is not a legendary');
  // L20 human in a fresh world scales up
  const w2 = world(7, { trainers: true });
  const h2 = anchor(w2, 20);
  w2.tick(0.05);
  const t2 = wandererOf(w2);
  t2.cool = 0;
  h2.x = t2.x + 40;
  h2.y = t2.y;
  assert.equal(w2.wandererChallenge(t2, h2), true);
  assert.equal(t2.lvl, 20 + (TIER_PAD[t2.npc.tier] ?? 1));
});

test('first win rewards: EXP, rare-candy + hashed held-item orbs, heal, streak, one ko and one win fx', () => {
  const w = world(7, { trainers: true });
  const { h, t } = spawnOne(w, 5);
  h.x = t.x + 40;
  h.y = t.y;
  t.cool = 0;
  assert.equal(w.wandererChallenge(t, h), true);
  const exp0 = h.exp;
  const chunk = w.lvlChunk(h);
  const hp0 = (h.hp = Math.round(h.mh * 0.4));
  const orbs0 = w.orbs.size;
  for (const m of t.party) {
    m.fainted = true;
    m.hp = 0;
  }
  w.fx.length = 0;
  w.ko(t, h);
  assert.equal(t.npc.mode, 'travel');
  assert.equal(t.dormant, true);
  assert.equal(t.party.length, 0);
  assert.equal(t.cool, WANDER.cooldown);
  assert.equal(t.npc.won, true);
  assert.ok(h.exp >= exp0 + chunk * WANDER.firstExp - 1e-9, `first win EXP share (${h.exp - exp0} vs ${chunk * WANDER.firstExp})`);
  assert.ok(h.hp > hp0, 'winner healed 25% max HP');
  assert.equal(h.wanderWins, 1);
  assert.equal(h.wanderStreak, 1);
  const newOrbs = [...w.orbs.values()].slice(orbs0 ? undefined : 0);
  assert.ok(
    [...w.orbs.values()].some(o => o.k === 'rare-candy'),
    'first win drops a rare candy orb',
  );
  assert.ok(
    [...w.orbs.values()].some(o => o.k !== 'rare-candy' && o.k !== 'x' && o.k !== 'e'),
    'first win drops a held-item orb',
  );
  assert.equal(w.fx.filter(f => f.k === 'ko').length, 1, 'exactly one ko fx from combat.ko');
  const wins = w.fx.filter(f => f.k === 'win');
  assert.equal(wins.length, 1);
  assert.equal(wins[0].id, h.id);
  assert.ok(Number.isFinite(wins[0].x) && Number.isFinite(wins[0].y));
  assert.match(wins[0].s, /defeated wandering/);
  void newOrbs;
});

test('rematch pays less with no new orbs; withdraw pays nothing; respawn resets streak but keeps wins', () => {
  const w = world(7, { trainers: true });
  const { h, t } = spawnOne(w, 5);
  h.x = t.x + 40;
  h.y = t.y;
  t.cool = 0;
  w.wandererChallenge(t, h);
  for (const m of t.party) {
    m.fainted = true;
    m.hp = 0;
  }
  w.ko(t, h);
  const wins1 = h.wanderWins;
  // rematch after cooldown
  t.cool = 0;
  t.party = [];
  h.x = t.x + 40;
  h.y = t.y;
  assert.equal(w.wandererChallenge(t, h), true);
  h.hp = Math.round(h.mh * 0.4);
  const hpBefore = h.hp;
  const exp0 = h.exp;
  const chunk = w.lvlChunk(h);
  const rare0 = [...w.orbs.values()].filter(o => o.k === 'rare-candy').length;
  for (const m of t.party) {
    m.fainted = true;
    m.hp = 0;
  }
  w.ko(t, h);
  assert.ok(h.exp >= exp0 + chunk * WANDER.rematchExp - 1e-9, 'rematch EXP share');
  assert.equal([...w.orbs.values()].filter(o => o.k === 'rare-candy').length, rare0, 'rematch pays no new rare candy');
  assert.equal(t.npc.won, true);
  assert.ok(h.hp > hpBefore);
  assert.equal(h.wanderWins, wins1 + 1);
  assert.equal(h.wanderStreak, 2);
  // withdraw: no rewards, cool = withdrawCool, feed emitted
  t.cool = 0;
  t.party = [];
  h.x = t.x + 40;
  h.y = t.y;
  assert.equal(w.wandererChallenge(t, h), true);
  const expW = h.exp;
  const winsW = h.wanderWins;
  w.fx.length = 0;
  t.chT = 0.01;
  w.stepWanderer(t, 0.05);
  assert.equal(t.npc.mode, 'travel');
  assert.equal(t.cool, WANDER.withdrawCool);
  assert.equal(h.exp, expW);
  assert.equal(h.wanderWins, winsW);
  assert.ok(w.fx.some(f => f.k === 'feed' && /withdrew from the challenge/.test(f.s)));
  // respawn resets streak only
  w.reset(h, h.pref, 5, [h.x, h.y]);
  assert.equal(h.wanderStreak, 0);
  assert.equal(h.wanderWins, winsW);
});

test('snapshot np tuple, mine fields, leader shape unchanged, determinism and fixture fallback', () => {
  const w = world(7, { trainers: true });
  const { h, t } = spawnOne(w, 5);
  let snap = w.snapshot();
  let row = snap.p.find(r => r.id === t.id);
  assert.deepEqual(row.np, [3, t.npc.region, t.npc.idx, 1, 0, 0], 'travelling wanderer np tuple');
  assert.equal(row.n, t.name);
  assert.equal(row.bt, 1);
  assert.equal(w.mine(h).wanderWins, 0);
  assert.equal(w.mine(h).wanderStreak, 0);
  t.cool = 5;
  row = w.snapshot().p.find(r => r.id === t.id);
  assert.equal(row.np[4], 1, 'cooling wanderer is busy');
  t.cool = 0;
  h.x = t.x + 40;
  h.y = t.y;
  w.wandererChallenge(t, h);
  row = w.snapshot().p.find(r => r.id === t.id);
  assert.equal(row.np[3], 0, 'challenging wanderer is awake');
  assert.equal(row.np[4], 1, 'challenging wanderer is busy');
  for (const m of t.party) {
    m.fainted = true;
    m.hp = 0;
  }
  w.ko(t, h);
  row = w.snapshot().p.find(r => r.id === t.id);
  assert.equal(row.np[5], 1, 'defeated wanderer remembers won');
  assert.equal(w.mine(h).wanderWins, 1);
  // leader tuples keep their shape
  const lw = new World(data, { seed: 7, wilds: 0, events: false });
  const leader = [...lw.players.values()].find(p => p.npc && p.npc.kind !== 'wanderer');
  assert.ok(leader, 'world still has leaders');
  const lrow = lw.snapshot().p.find(r => r.id === leader.id);
  assert.ok([1, 2].includes(lrow.np[0]) && lrow.np.length === 6);
  // determinism: same seed/human spawns the same wanderer
  const a = world(11, { trainers: true });
  const b = world(11, { trainers: true });
  anchor(a);
  anchor(b);
  a.tick(0.05);
  b.tick(0.05);
  const ta = wandererOf(a),
    tb = wandererOf(b);
  assert.equal(ta.name, tb.name);
  assert.equal(ta.id, tb.id);
  assert.deepEqual([ta.x, ta.y, ta.npc.route], [tb.x, tb.y, tb.npc.route]);
});

test('replay helper records the optional trainers flag and defaults off', () => {
  const base = { seed: 5, players: [{ name: 'a', sp: 'charmander' }], log: [] };
  const off = makeReplay(base);
  assert.equal(Object.hasOwn(off, 'trainers'), false);
  assert.equal(decodeReplay(encodeReplay(off)).trainers, undefined);
  const on = makeReplay({ ...base, trainers: true });
  assert.equal(on.trainers, true);
  assert.equal(decodeReplay(encodeReplay(on)).trainers, true);
});
