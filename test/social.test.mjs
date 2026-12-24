// BR-SOCIAL (user_requirement.md item 27): trading, friendly duels and team challenges (first slice).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World } from '../shared/sim.js';
import { SOCIAL, SOCIAL_FEED, SOCIAL_RULE, hash32, sparScore, sparWinner, teamName } from '../shared/social.js';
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
const human = (w, name, sp, x, y, lvl = 20, extra = {}) => {
  const p = w.addPlayer(name, sp, { lvl, ...extra });
  w.place(p, sp, sp, lvl, x, y);
  p.prot = 0;
  p.calm = 5;
  return p;
};
const addBench = (w, p, sp, lvl = 10) => {
  w.giveMon(p, w.makeMon(sp, lvl, { iv: IV, nat: 0 }));
  return p.party[0];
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
const wildAt = (w, sp, x, y, lvl = 5) => w.addPlayer('', sp, { wild: true, lvl, at: [x, y] });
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

test('social module: constants, feeds, spar helpers and sources are pure and frozen', () => {
  assert.ok(Object.isFrozen(SOCIAL) && Object.isFrozen(SOCIAL_FEED));
  assert.deepEqual(
    { ...SOCIAL },
    { tradeRange: 220, duelRange: 240, teamRange: 260, tradeCd: 15, friendlyCd: 15, teamCd: 120, teamTime: 90, teamNeed: 10, friendlyHeal: 0.15, winnerBond: 2, loserBond: 1, teamExp: 4, teamBond: 3 },
  );
  assert.equal(typeof SOCIAL_RULE, 'string');
  assert.equal(teamName('red'), 'Team Red');
  assert.equal(teamName('blue'), 'Team Blue');
  assert.match(SOCIAL_FEED.traded('Ash', 'Misty', 'Pikachu', 'Bulbasaur'), /Ash traded Pikachu to Misty for Bulbasaur!/);
  assert.equal(SOCIAL_FEED.duel('Ash', 'Misty', 100, 90), 'Friendly duel: Ash (100) edged out Misty (90)!');
  assert.match(SOCIAL_FEED.duelWin('Misty'), /won the friendly duel against Misty/);
  assert.match(SOCIAL_FEED.duelLose('Ash'), /lost the friendly duel against Ash/);
  assert.match(SOCIAL_FEED.cool('trade', 7.2), /Trade cooldown: 8s left/);
  assert.match(SOCIAL_FEED.cool('duel', 3), /Friendly duel cooldown: 3s left/);
  assert.match(SOCIAL_FEED.teamStart(), /First team to 10 KOs in 90s wins/);
  assert.equal(SOCIAL_FEED.teamWin('red'), 'Team Red won the Team Challenge!');
  assert.match(SOCIAL_FEED.teamTimeout(), /timed out/);
  assert.equal(hash32('spar', 1), hash32('spar', 1));
  assert.notEqual(hash32('spar', 1), hash32('spar', 2));
  // sparScore: deterministic, monotonic in level/bench/bond/health/KOs, clamps junk.
  const base = sparScore({ lvl: 10, bench: 1, bond: 50, hpRatio: 1, kos: 0 });
  assert.equal(base, Math.round((60 + 8 + 50 / 32 + 12) * 100) / 100);
  assert.ok(sparScore({ lvl: 11, bench: 1, bond: 50, hpRatio: 1 }) > base);
  assert.ok(sparScore({ lvl: 10, bench: 2, bond: 50, hpRatio: 1 }) > base);
  assert.ok(sparScore({ lvl: 10, bench: 1, bond: 50, hpRatio: 0.5 }) < base);
  assert.equal(sparScore({ lvl: 10, bench: 1, bond: 50, hpRatio: 5, kos: -3 }), base);
  assert.equal(sparScore(), sparScore({ lvl: 5 }));
  assert.equal(sparWinner(7, 1, 2, 100, 90), 0);
  assert.equal(sparWinner(7, 1, 2, 90, 100), 1);
  const tieA = sparWinner(7, 1, 2, 50, 50),
    tieB = sparWinner(7, 2, 1, 50, 50);
  assert.equal(tieA + tieB, 1, 'tie-break favors exactly one side regardless of argument order');
  assert.equal(sparWinner(7, 1, 2, 50, 50), tieA, 'tie-break is deterministic');
  for (const rel of ['../shared/social.js', '../shared/world/social.js']) {
    const s = src(rel);
    assert.ok(!/Math\.random|Date\.now|new Date|performance\.now|window\.|document\./.test(s), `${rel} is deterministic and DOM-free`);
  }
});

test('tradeWith swaps first benched partners only when both trainers are nearby, ready and have a bench', () => {
  const w = mk();
  const s0 = w.starters[0],
    s1 = w.starters[1],
    s2 = w.starters[2];
  const a = human(w, 'Ash', s0, 3000, 3000);
  const b = human(w, 'Misty', s1, 3060, 3000);
  const unknown = 9999;
  assert.equal(w.tradeWith(a, unknown), false);
  assert.equal(w.tradeWith(a, b.id), false, 'both need a bench');
  assert.equal(w.tradeWith(a, a.id), false, 'cannot trade with self');
  const ba = addBench(w, a, s1),
    bb = addBench(w, b, s2);
  const aSp = ba.sp,
    bSp = bb.sp;
  // Far away refused.
  b.x += 500;
  w.fx.length = 0;
  assert.equal(w.tradeWith(a, b.id), false);
  assert.ok(w.fx.some(f => f.s === SOCIAL_FEED.noTarget()));
  b.x -= 500;
  // Blocked states.
  for (const mutate of [q => (q.dead = true), q => (q.duel = { id: 1, t: 0 }), q => (q.race = { cp: 0, gates: [], t: 0, lim: 60, town: 0 })]) {
    const q = human(w, 'Guard', s0, 3120, 3000);
    addBench(w, q, s2);
    mutate(q);
    assert.equal(w.tradeWith(a, q.id), false, 'blocked target refused');
    assert.equal(q.party[0].sp, s2);
    w.players.delete(q.id);
  }
  // Successful trade.
  const aSup = (a.supCds = [4, 5]);
  const draws = countRand(w);
  w.fx.length = 0;
  assert.equal(w.tradeWith(a, b.id), true);
  assert.equal(a.party[0].sp, bSp, "Ash receives Misty's partner");
  assert.equal(b.party[0].sp, aSp, "Misty receives Ash's partner");
  assert.deepEqual(a.supCds, []);
  assert.equal(a.supT, 0);
  assert.equal(b.supT, 0);
  assert.ok(aSup !== a.supCds);
  assert.equal(a.tradeCd, SOCIAL.tradeCd);
  assert.equal(b.tradeCd, SOCIAL.tradeCd);
  const monA = w.socialMonName({ sp: aSp }),
    monB = w.socialMonName({ sp: bSp });
  assert.ok(w.fx.some(f => f.k === 'feed' && f.s === SOCIAL_FEED.traded('Ash', 'Misty', monA, monB) && Number.isFinite(f.x) && Number.isFinite(f.y)));
  assert.ok(w.fx.some(f => f.k === 'txt' && f.id === a.id && f.s === SOCIAL_FEED.tradeDone(monB, monA)));
  assert.ok(w.fx.some(f => f.k === 'txt' && f.id === b.id && f.s === SOCIAL_FEED.tradeDone(monA, monB)));
  assert.equal(draws(), 0, 'trade draws no RNG');
  // Immediate second trade refused by both cooldowns.
  const before = [a.party[0].sp, b.party[0].sp];
  w.fx.length = 0;
  assert.equal(w.tradeWith(a, b.id), false);
  assert.ok(w.fx.some(f => f.s === SOCIAL_FEED.cool('trade', SOCIAL.tradeCd)));
  assert.deepEqual([a.party[0].sp, b.party[0].sp], before);
});

test('trade cooldowns tick by dt and allow trading again once expired', () => {
  const w = mk();
  const a = human(w, 'Ash', w.starters[0], 3000, 3000);
  const b = human(w, 'Misty', w.starters[1], 3100, 3000);
  addBench(w, a, w.starters[1]);
  addBench(w, b, w.starters[2]);
  assert.equal(w.tradeWith(a, b.id), true);
  assert.equal(w.tradeWith(b, a.id), false, 'target cooldown blocks too');
  w.stepSocialTimers(a, 5);
  assert.equal(a.tradeCd, 10);
  assert.equal(b.tradeCd, 15);
  w.step(b, 0.5);
  assert.ok(Math.abs(b.tradeCd - 14.5) < 1e-9, 'movement step ticks the trade cooldown');
  w.stepSocialTimers(a, 20);
  w.stepSocialTimers(b, 20);
  assert.equal(a.tradeCd, 0);
  assert.equal(b.tradeCd, 0);
  const aSp = a.party[0].sp,
    bSp = b.party[0].sp;
  assert.equal(w.tradeWith(b, a.id), true, 'trade works again after the cooldown');
  assert.equal(b.party[0].sp, aSp);
  assert.equal(a.party[0].sp, bSp);
});

test('friendlyDuelWith compares team scores, heals both, bonds both and sets counters/cooldowns', () => {
  const w = mk();
  const a = human(w, 'Ash', w.starters[0], 3000, 3000, 25);
  const b = human(w, 'Misty', w.starters[1], 3060, 3000, 10);
  a.bd = 50;
  b.bd = 60;
  a.hp = 10;
  b.hp = 10;
  const amh = a.mh,
    bmh = b.mh;
  // Guards.
  assert.equal(w.friendlyDuelWith(a, 9999), false);
  for (const mutate of [q => (q.dead = true), q => (q.duel = { id: 1, t: 0 }), q => (q.race = { cp: 0, gates: [], t: 0, lim: 60, town: 0 })]) {
    const q = human(w, 'Guard', w.starters[2], 3120, 3000, 20);
    mutate(q);
    assert.equal(w.friendlyDuelWith(a, q.id), false);
    w.players.delete(q.id);
  }
  const far = human(w, 'Far', w.starters[2], 3800, 3000, 20);
  assert.equal(w.friendlyDuelWith(a, far.id), false);
  w.players.delete(far.id);
  // Valid duel: Ash is higher level with higher HP ratio and tiny bond edge -> Ash wins.
  const draws = countRand(w);
  w.fx.length = 0;
  assert.equal(w.friendlyDuelWith(a, b.id), true);
  assert.ok(Math.abs(a.hp - Math.min(amh, 10 + amh * SOCIAL.friendlyHeal)) < 1e-9, 'winner healed 15%');
  assert.ok(Math.abs(b.hp - Math.min(bmh, 10 + bmh * SOCIAL.friendlyHeal)) < 1e-9, 'loser healed 15%');
  assert.equal(a.bd, 52, 'winner gains 2 bond');
  assert.equal(b.bd, 61, 'loser gains 1 bond');
  assert.equal(a.friendlyWins, 1);
  assert.equal(a.friendlyLosses, 0);
  assert.equal(b.friendlyWins, 0);
  assert.equal(b.friendlyLosses, 1);
  assert.equal(a.friendlyCd, SOCIAL.friendlyCd);
  assert.equal(b.friendlyCd, SOCIAL.friendlyCd);
  assert.ok(w.fx.some(f => f.k === 'feed' && f.s.startsWith('Friendly duel: Ash (') && f.s.includes('edged out Misty')));
  assert.ok(w.fx.some(f => f.k === 'txt' && f.id === a.id && f.s === SOCIAL_FEED.duelWin('Misty')));
  assert.ok(w.fx.some(f => f.k === 'txt' && f.id === b.id && f.s === SOCIAL_FEED.duelLose('Ash')));
  assert.equal(draws(), 0, 'friendly duel draws no RNG');
  // Cooldown refuses immediately.
  w.fx.length = 0;
  assert.equal(w.friendlyDuelWith(a, b.id), false);
  assert.ok(w.fx.some(f => f.s === SOCIAL_FEED.cool('duel', SOCIAL.friendlyCd)));
  // Timers tick.
  w.stepSocialTimers(a, 15.1);
  w.stepSocialTimers(b, 15.1);
  assert.equal(a.friendlyCd, 0);
  assert.equal(b.friendlyCd, 0);
  // Now Misty (lower level) still loses to Ash, but the lower-scoring side can win if stronger.
  const c = human(w, 'Brock', w.starters[2], 3200, 3000, 5);
  const d = human(w, 'Gary', w.starters[0], 3260, 3000, 40);
  assert.equal(w.friendlyDuelWith(c, d.id), true);
  assert.equal(d.friendlyWins, 1, 'the stronger active trainer wins');
  assert.equal(c.friendlyLosses, 1);
});

test('friendly duels resolve equal scores deterministically by seed', () => {
  const run = seed => {
    const w = mk(seed);
    const a = human(w, 'Ash', w.starters[0], 3000, 3000, 20);
    const b = human(w, 'Misty', w.starters[1], 3050, 3000, 20);
    a.hp = a.mh;
    b.hp = b.mh;
    a.bd = b.bd = 50;
    assert.equal(w.friendlyDuelWith(a, b.id), true);
    return { winner: a.friendlyWins === 1 ? 'a' : 'b', aw: a.friendlyWins, bw: b.friendlyWins, al: a.friendlyLosses, bl: b.friendlyLosses, hp: a.hp, bhp: b.hp };
  };
  const r1 = run(20261219);
  const r2 = run(20261219);
  assert.deepEqual(r1, r2, 'same seed and equal scores give the same winner');
  assert.equal(r1.aw + r1.bw, 1);
  assert.equal(r1.al + r1.bl, 1);
  assert.equal(r1.aw + r1.al, 1);
  assert.equal(r1.bw + r1.bl, 1);
  // Guard states on the starting player.
  const w = mk(7);
  const a = human(w, 'Ash', w.starters[0], 3000, 3000);
  const b = human(w, 'Misty', w.starters[1], 3050, 3000);
  a.dead = true;
  assert.equal(w.friendlyDuelWith(a, b.id), false);
  a.dead = false;
  a.duel = { id: 1, t: 0 };
  assert.equal(w.friendlyDuelWith(a, b.id), false);
  a.duel = null;
  a.race = { cp: 0, gates: [], t: 0, lim: 60, town: 0 };
  assert.equal(w.friendlyDuelWith(a, b.id), false);
  a.race = null;
  a.bot = true;
  assert.equal(w.friendlyDuelWith(a, b.id), false);
  a.bot = false;
  b.bot = true;
  assert.equal(w.friendlyDuelWith(a, b.id), false);
  b.bot = false;
  b.wild = true;
  assert.equal(w.friendlyDuelWith(a, b.id), false);
  b.wild = false;
  w.over = 1;
  assert.equal(w.friendlyDuelWith(a, b.id), false);
});

test('startTeamChallenge validates team mode, teams, guards and cooldowns', () => {
  const solo = mk();
  const p = human(solo, 'Ash', solo.starters[0], 3000, 3000);
  solo.fx.length = 0;
  assert.equal(solo.startTeamChallenge(p), false);
  assert.ok(solo.fx.some(f => f.s === SOCIAL_FEED.needTeam()));
  const w = mk(7, { teams: true });
  const red = human(w, 'Red', w.starters[0], 3000, 3000, 20, { team: 'red' });
  assert.equal(red.team, 'red');
  // Only one team present -> teamOdd.
  w.fx.length = 0;
  assert.equal(w.startTeamChallenge(red), false);
  assert.ok(w.fx.some(f => f.s === SOCIAL_FEED.teamOdd()));
  const blue = human(w, 'Blue', w.starters[1], 3060, 3000, 20, { team: 'blue' });
  assert.equal(blue.team, 'blue');
  // Blocked starting states.
  for (const mutate of [q => (q.dead = true), q => (q.duel = { id: 1, t: 0 }), q => (q.race = { cp: 0, gates: [], t: 0, lim: 60, town: 0 }), q => (q.bot = true)]) {
    const q = human(w, 'Guard', w.starters[2], 3120, 3000, 20, { team: 'red' });
    mutate(q);
    assert.equal(w.startTeamChallenge(q), false);
    w.players.delete(q.id);
  }
  w.over = 1;
  assert.equal(w.startTeamChallenge(red), false);
  w.over = 0;
  // Valid start.
  w.fx.length = 0;
  assert.equal(w.startTeamChallenge(red), true);
  assert.deepEqual(w.tc, { t: 0, lim: SOCIAL.teamTime, need: SOCIAL.teamNeed, score: { red: 0, blue: 0 }, startedBy: red.id });
  assert.ok(w.fx.some(f => f.k === 'feed' && f.s === SOCIAL_FEED.teamStart() && Number.isFinite(f.x)));
  // Busy while active.
  w.fx.length = 0;
  assert.equal(w.startTeamChallenge(blue), false);
  assert.ok(w.fx.some(f => f.s === SOCIAL_FEED.teamActive()));
  // Cooldown after clearing the active challenge by force.
  w.tc = null;
  w.tcCd = 5;
  w.fx.length = 0;
  assert.equal(w.startTeamChallenge(red), false);
  assert.ok(w.fx.some(f => f.s === SOCIAL_FEED.teamCool()));
  w.tcCd = 0;
  const br = mk(8, { teams: true, mode: 'br' });
  const brp = human(br, 'BR', br.starters[0], 3000, 3000, 20);
  br.players.forEach(q => (q.team = q.id === brp.id ? 'red' : 'blue'));
  assert.equal(br.startTeamChallenge(brp), false);
});

test('Team Challenge scores KOs by team through combat.ko and pays the winning team once', () => {
  const w = mk(11, { teams: true });
  const red = human(w, 'Red', w.starters[0], 3000, 3000, 20, { team: 'red' });
  const blue = human(w, 'Blue', w.starters[1], 3060, 3000, 20, { team: 'blue' });
  const redBot = w.addPlayer('Bot', w.starters[2], { bot: true, lvl: 20, team: 'red', at: [3040, 3020] });
  assert.equal(redBot.team, 'red');
  assert.equal(w.startTeamChallenge(red), true);
  const exp0 = { red: red.exp, blue: blue.exp, bot: redBot.exp };
  const bd0 = { red: red.bd, blue: blue.bd };
  // KOs: 3 by Red, 1 by Red's bot, 2 by Blue, plus a wild-on-wild KO that scores nothing.
  for (let i = 0; i < 3; i++) w.ko(wildAt(w, w.starters[2], 3200 + i, 3000), red);
  w.ko(wildAt(w, w.starters[2], 3220, 3000), redBot);
  w.ko(wildAt(w, w.starters[2], 3240, 3000), blue);
  w.ko(wildAt(w, w.starters[2], 3260, 3000), blue);
  const stray = wildAt(w, w.starters[2], 3280, 3000);
  w.ko(wildAt(w, w.starters[2], 3300, 3000), stray);
  assert.equal(w.tc.score.red, 4, 'human and bot KOs on the red team both score');
  assert.equal(w.tc.score.blue, 2);
  w.stepTeamChallenge(0.1);
  assert.equal(w.tc.score.red, 4, 'still below the need, challenge continues');
  // Reach the target and finish.
  for (let i = 0; i < 6; i++) w.ko(wildAt(w, w.starters[2], 3400 + i, 3000), blue);
  assert.equal(w.tc.score.blue, 8);
  for (let i = 0; i < 6; i++) w.ko(wildAt(w, w.starters[2], 3500 + i, 3000), red);
  assert.equal(w.tc.score.red, 10);
  assert.equal(w.tc.score.red >= w.tc.need, true);
  const chunk = w.lvlChunk(red);
  const bdBefore = { red: red.bd, blue: blue.bd };
  w.fx.length = 0;
  w.stepTeamChallenge(0.1);
  assert.equal(w.tc, null);
  assert.equal(w.tcCd, SOCIAL.teamCd);
  assert.ok(Math.abs(red.exp - exp0.red - chunk * SOCIAL.teamExp) < 1e-6, 'winning human gains 4x level-chunk EXP');
  assert.equal(red.bd, bdBefore.red + SOCIAL.teamBond, 'winning human gains 3 bond');
  assert.equal(blue.exp, exp0.blue, 'losing team gains no EXP');
  assert.equal(blue.bd, bdBefore.blue, 'losing team gains no bond');
  assert.ok(w.fx.some(f => f.k === 'feed' && f.s === SOCIAL_FEED.teamWin('red') && Number.isFinite(f.x)));
  assert.ok(w.fx.some(f => f.k === 'txt' && f.id === red.id && f.s === SOCIAL_FEED.teamReward()));
  assert.equal(
    w.fx.some(f => f.k === 'txt' && f.id === blue.id),
    false,
  );
  // Second call does nothing (challenge already cleared).
  const expAfter = red.exp;
  assert.equal(w.finishTeamChallenge('red'), false);
  assert.equal(red.exp, expAfter);
});

test('team challenges time out without reward, respect cooldown and cancel on over or lost team mode', () => {
  const w = mk(13, { teams: true });
  const red = human(w, 'Red', w.starters[0], 3000, 3000, 20, { team: 'red' });
  const blue = human(w, 'Blue', w.starters[1], 3100, 3000, 20, { team: 'blue' });
  assert.equal(w.startTeamChallenge(red), true);
  const e0 = [red.exp, blue.exp];
  w.stepTeamChallenge(SOCIAL.teamTime - 1);
  assert.ok(w.tc && Math.abs(w.tc.t - (SOCIAL.teamTime - 1)) < 1e-9);
  w.fx.length = 0;
  w.stepTeamChallenge(2);
  assert.equal(w.tc, null);
  assert.equal(w.tcCd, SOCIAL.teamCd);
  assert.deepEqual([red.exp, blue.exp], e0);
  assert.ok(w.fx.some(f => f.k === 'feed' && f.s === SOCIAL_FEED.teamTimeout()));
  // Cooldown ticks down even without an active challenge.
  w.stepTeamChallenge(30);
  assert.equal(w.tcCd, 90);
  w.fx.length = 0;
  assert.equal(w.startTeamChallenge(red), false);
  assert.ok(w.fx.some(f => f.s === SOCIAL_FEED.teamCool()));
  w.stepTeamChallenge(200);
  assert.equal(w.tcCd, 0);
  assert.equal(w.startTeamChallenge(red), true);
  // Finished round cancels and resets the cooldown without reward.
  w.over = 1;
  w.stepTeamChallenge(0.1);
  assert.equal(w.tc, null);
  assert.equal(w.tcCd, SOCIAL.teamCd);
  w.over = 0;
  w.stepTeamChallenge(200);
  assert.equal(w.startTeamChallenge(blue), true);
  w.teamsOn = false;
  w.stepTeamChallenge(0.1);
  assert.equal(w.tc, null);
  assert.equal(w.tcCd, SOCIAL.teamCd);
  assert.deepEqual([red.exp, blue.exp], e0);
});

test('snapshots expose tc only while a Team Challenge runs; room encoding and social room actions work', () => {
  const w = mk(20261219, { teams: true });
  const red = human(w, 'Red', w.starters[0], 3000, 3000, 20, { team: 'red' });
  const blue = human(w, 'Blue', w.starters[1], 3060, 3000, 20, { team: 'blue' });
  const idleMine = JSON.stringify(w.mine(red));
  assert.equal(Object.hasOwn(w.snapshot(), 'tc'), false);
  const idleWire = JSON.parse(
    encodeSnapshot(w.snapshot()).for(
      w.snapshot().p.find(r => r.id === red.id),
      '',
      w.mine(red),
    ),
  );
  assert.equal(Object.hasOwn(idleWire.c, 'tc'), false);
  assert.equal(w.startTeamChallenge(red), true);
  const snap = w.snapshot();
  assert.deepEqual(Object.keys(snap.tc).sort(), ['blue', 'lim', 'need', 'red', 't']);
  assert.equal(snap.tc.red, 0);
  assert.equal(snap.tc.blue, 0);
  assert.equal(snap.tc.need, SOCIAL.teamNeed);
  assert.equal(snap.tc.lim, SOCIAL.teamTime);
  assert.equal(JSON.stringify(w.mine(red)), idleMine, 'mine carries no social state');
  const wire = JSON.parse(
    encodeSnapshot(snap).for(
      snap.p.find(r => r.id === red.id),
      '',
      w.mine(red),
    ),
  );
  assert.equal(wire.c.tc.need, SOCIAL.teamNeed);
  assert.ok(!JSON.stringify(wire).includes('undefined'));
  w.tc = null;
  w.tcCd = Number(SOCIAL.teamCd);
  w.stepTeamChallenge(200);
  assert.equal(Object.hasOwn(w.snapshot(), 'tc'), false);
  assert.equal(w.startTeamChallenge(blue), true);
  assert.equal(w.snapshot().tc.blue, 0);

  // Room: join two humans, trade, duel and team challenge via messages; bad ops rejected; spectator ignored.
  const world = mk(9, { teams: true });
  const room = createRoom({ world, bots: 0, log: quiet });
  const wsA = fakeSocket(),
    wsB = fakeSocket();
  room.attach(wsA);
  wsA.fire('message', JSON.stringify({ t: 'join', name: 'Ash', sp: 'charmander', team: 'red' }));
  room.attach(wsB);
  wsB.fire('message', JSON.stringify({ t: 'join', name: 'Misty', sp: 'squirtle', team: 'blue' }));
  const a = world.players.get(wsA.last('init').id),
    b = world.players.get(wsB.last('init').id);
  assert.equal(a.team, 'red');
  assert.equal(b.team, 'blue');
  w.place(a, a.pref, a.pref, 20, 3000, 3000);
  world.place(b, b.pref, b.pref, 20, 3060, 3000);
  a.prot = 0;
  b.prot = 0;
  a.calm = 5;
  b.calm = 5;
  const rej0 = room.stats.rejectedMessage;
  wsA.fire('message', JSON.stringify({ t: 'social', op: 'trade' }));
  wsA.fire('message', JSON.stringify({ t: 'social', op: 'duel', id: 'x' }));
  wsA.fire('message', JSON.stringify({ t: 'social', op: 'bogus', id: b.id }));
  wsA.fire('message', JSON.stringify({ t: 'social', op: 'trade', id: 0 }));
  assert.equal(room.stats.rejectedMessage, rej0 + 4, 'malformed social messages rejected');
  world.giveMon(a, world.makeMon(world.starters[1], 10, { iv: IV, nat: 0 }));
  world.giveMon(b, world.makeMon(world.starters[2], 10, { iv: IV, nat: 0 }));
  wsA.fire('message', JSON.stringify({ t: 'social', op: 'trade', id: b.id }));
  assert.equal(a.tradeCd, SOCIAL.tradeCd);
  assert.equal(b.party[0].sp, world.starters[1]);
  wsA.fire('message', JSON.stringify({ t: 'social', op: 'duel', id: b.id }));
  assert.equal(a.friendlyCd, SOCIAL.friendlyCd);
  assert.equal(a.friendlyWins + b.friendlyWins, 1);
  wsA.fire('message', JSON.stringify({ t: 'social', op: 'team' }));
  assert.ok(world.tc, 'team action started the Team Challenge');
  const view = fakeSocket();
  room.attach(view);
  view.fire('message', JSON.stringify({ t: 'join', name: 'Watcher', sp: 'charmander', spectate: true }));
  assert.equal(room.viewers.has(view), true);
  const beforeView = JSON.stringify(world.snapshot().tc);
  view.fire('message', JSON.stringify({ t: 'social', op: 'team' }));
  view.fire('message', JSON.stringify({ t: 'social', op: 'duel', id: a.id }));
  assert.equal(JSON.stringify(world.snapshot().tc), beforeView, 'spectator messages change nothing');
  assert.equal(world.players.size, 2);
});

test('social actions draw zero main RNG and stay deterministic for the same seed and actions', () => {
  const run = seed => {
    const w = mk(seed, { teams: true });
    const a = human(w, 'Ash', w.starters[0], 3000, 3000, 20, { team: 'red' });
    const b = human(w, 'Misty', w.starters[1], 3060, 3000, 25, { team: 'blue' });
    addBench(w, a, w.starters[1]);
    addBench(w, b, w.starters[2]);
    const draws = countRand(w);
    assert.equal(w.tradeWith(a, b.id), true);
    const d1 = draws();
    w.stepSocialTimers(a, 20);
    w.stepSocialTimers(b, 20);
    assert.equal(w.friendlyDuelWith(a, b.id), true);
    const d2 = draws() - d1;
    assert.equal(w.startTeamChallenge(a), true);
    for (let i = 0; i < 5; i++) w.ko(wildAt(w, w.starters[2], 3400 + i, 3000), a);
    for (let i = 0; i < 10; i++) w.ko(wildAt(w, w.starters[2], 3500 + i, 3000), b);
    const d3 = draws() - d2 - d1;
    w.stepTeamChallenge(0.1);
    const d4 = draws() - d3 - d2 - d1;
    return {
      tradeDraws: d1,
      duelDraws: d2,
      teamDraws: d3,
      finishDraws: d4,
      snap: JSON.stringify(w.snapshot()),
      mineA: JSON.stringify(w.mine(a)),
      mineB: JSON.stringify(w.mine(b)),
      aw: a.friendlyWins,
      bw: b.friendlyWins,
      bd: [a.bd, b.bd],
      exp: [a.exp, b.exp],
    };
  };
  const r1 = run(20261219);
  const r2 = run(20261219);
  assert.deepEqual(r1, r2, 'same seed and same social actions give identical state');
  assert.equal(r1.tradeDraws, 0);
  assert.equal(r1.duelDraws, 0);
  assert.equal(r1.teamDraws, 0);
  assert.equal(r1.finishDraws, 0);
  assert.equal(r1.aw + r1.bw, 1, 'the stronger team (Misty lvl 25) won the friendly duel');
  assert.equal(r1.bw, 1);
  assert.equal(r1.tradeDraws + r1.duelDraws + r1.teamDraws + r1.finishDraws, 0);
});

test('client and room wiring: social keys, nearest-human helper, map line, HUD badge and message schemas', () => {
  const main = src('../public/js/main.js');
  assert.ok(main.includes("import { SOCIAL } from '/shared/social.js'"));
  assert.ok(main.includes('function nearestHuman(range)'));
  assert.ok(main.includes('function socialWith(op, range)'));
  assert.ok(main.includes("else if (e.code === 'KeyV' && !e.repeat) src.swapHeld ? src.swapHeld() : socialWith('trade', SOCIAL.tradeRange);"));
  assert.ok(main.includes("else if (e.code === 'KeyU' && !e.repeat) socialWith('duel', SOCIAL.duelRange);"));
  assert.ok(main.includes("else if (e.code === 'KeyY' && !e.repeat) src.social('team');"));
  assert.ok(main.includes('Social: U friendly duel with nearest trainer, Y team challenge (team mode)'));
  assert.ok(main.includes('Team Challenge: Red ${snap.tc.red}/${snap.tc.need} vs Blue ${snap.tc.blue}/${snap.tc.need}'));
  assert.ok(main.includes('TEAM ${tc.red}/${tc.need} - ${tc.blue}/${tc.need}'));
  assert.ok(main.includes('TC:${snap.tc.red}:${snap.tc.blue}:${Math.ceil(snap.tc.lim - snap.tc.t)}'));
  const off = src('../public/js/offline.js');
  assert.ok(/social\(op, id\)\s*\{\s*this\.w\.socialAction\(this\.me, op, id\);\s*\}/.test(off));
  const net = src('../public/js/net.js');
  assert.ok(net.includes("social(op, id) {\n    this.send({ t: 'social', op, id });\n  }"));
  const room = src('../server/room.mjs');
  assert.ok(room.includes("social: m => m.op === 'team' || ((m.op === 'trade' || m.op === 'duel') && Number.isInteger(m.id) && m.id > 0)"));
  assert.ok(room.includes('social: (m, p) => world.socialAction(p, m.op, m.id)'));
  assert.ok(room.replace(/\s+/g, ' ').includes('ex: snap.ex, tc: snap.tc'));
  const core = src('../shared/world/core.js');
  assert.ok(core.includes('this.tc = null;'));
  assert.ok(core.includes('this.stepTeamChallenge(dt);'));
  const comb = src('../shared/world/combat.js');
  assert.ok(comb.includes("if (this.tc && killer && typeof this.scoreTeamChallenge === 'function') this.scoreTeamChallenge(killer);"));
  const snap = src('../shared/world/snapshot.js');
  assert.ok(snap.includes('...(this.tc ? { tc: this.tcSnapshot() } : {})'));
  const mov = src('../shared/world/movement.js');
  assert.ok(mov.includes('this.stepSocialTimers(p, dt);'));
  const html = src('../public/index.html');
  assert.ok(!/socialBtn|KeyV|KeyU|KeyY/.test(html), 'no new HTML buttons or ids');
});
