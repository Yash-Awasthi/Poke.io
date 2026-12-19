// BR-HOSTED (user_requirement.md item 28): player-hosted tournaments and shared exploration events (first slice).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World } from '../shared/sim.js';
import { HOSTED, HOSTED_FEED, HOSTED_RULE, bracketSeeds, hash32, hostedSeed } from '../shared/hosted.js';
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
const farPoint = (w, site) => {
  for (const [dx, dy] of [
    [420, 0],
    [0, 420],
    [-420, 0],
    [0, -420],
    [700, 700],
    [-700, -700],
  ]) {
    const p = { x: site.x + dx, y: site.y + dy };
    if (!w.hostedSiteAt(p)) return [p.x, p.y];
  }
  throw new Error('no far point');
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

test('hosted module: constants, feeds, bracket helpers and sources are pure and frozen', () => {
  assert.ok(Object.isFrozen(HOSTED) && Object.isFrozen(HOSTED_FEED));
  assert.deepEqual(
    { ...HOSTED },
    {
      hostRange: 320,
      surveyRange: 300,
      siteRange: 140,
      tourneySize: 4,
      tourneyCooldown: 90,
      surveyTime: 60,
      surveyNeed: 2,
      surveyCooldown: 90,
      tourneyExp: 6,
      tourneyBond: 3,
      runnerBond: 1,
      surveyExp: 6,
      surveyBond: 2,
    },
  );
  assert.equal(typeof HOSTED_RULE, 'string');
  assert.deepEqual(
    bracketSeeds(4).map(p => [...p]),
    [
      [0, 1],
      [2, 3],
    ],
  );
  assert.deepEqual(
    bracketSeeds(2).map(p => [...p]),
    [[0, 1]],
  );
  assert.deepEqual([...bracketSeeds(3)], []);
  assert.ok(Object.isFrozen(bracketSeeds(4)) && Object.isFrozen(bracketSeeds(4)[0]));
  assert.equal(hostedSeed(7, 0), hostedSeed(7, 0));
  assert.notEqual(hostedSeed(7, 0), hostedSeed(7, 1));
  assert.notEqual(hostedSeed(7, 1), hostedSeed(8, 1));
  assert.equal(hash32('host', 1), hash32('host', 1));
  assert.notEqual(hash32('host', 1), hash32('host', 2));
  assert.match(HOSTED_FEED.tourneyStart('Ash', 4), /Ash hosted a 4-trainer tournament!/);
  assert.equal(HOSTED_FEED.tourneyWin('Ash', 'Misty'), 'Ash won the hosted tournament, beating Misty in the final!');
  assert.match(HOSTED_FEED.needFour(), /needs 4 trainers nearby/);
  assert.match(HOSTED_FEED.cool(12.2), /13s left/);
  assert.match(HOSTED_FEED.surveyStart('Ash', 'Hidden Cave'), /Ash started a Shared Survey at Hidden Cave! Discover 2 sites or relics in 60 s/);
  assert.equal(HOSTED_FEED.surveyFound('Ash', 1, 2), 'Survey find 1/2 by Ash!');
  assert.match(HOSTED_FEED.surveyClear('Ash, Misty', 'Hidden Cave'), /Shared survey cleared near Hidden Cave! Ash, Misty found every spot\./);
  assert.match(HOSTED_FEED.surveyTimeout('Hidden Cave'), /ran out of time/);
  for (const rel of ['../shared/hosted.js', '../shared/world/hosted.js']) {
    const s = src(rel);
    assert.ok(!/Math\.random|Date\.now|new Date|performance\.now|window\.|document\./.test(s), `${rel} is deterministic and DOM-free`);
  }
});

test('hostTournament needs four valid trainers in range and refuses blocked states', () => {
  const w = mk();
  const p = human(w, 'Host', w.starters[0], 3000, 3000, 20);
  w.fx.length = 0;
  assert.equal(w.hostTournament(p), false, 'no other trainers nearby');
  assert.ok(w.fx.some(f => f.s === HOSTED_FEED.needFour()));
  const far = human(w, 'Far', w.starters[1], 3400, 3000, 20);
  const b = human(w, 'B', w.starters[2], 3020, 3000, 20);
  const c = human(w, 'C', w.starters[0], 3040, 3000, 20);
  assert.equal(w.hostTournament(p), false, 'the far trainer is outside hostRange');
  far.x = 3060;
  far.y = 3000;
  for (const mutate of [
    q => (q.dead = true),
    q => (q.duel = { id: 1, t: 0 }),
    q => (q.race = { cp: 0, gates: [], t: 0, lim: 60, town: 0 }),
    q => (q.bot = true),
    q => (q.wild = true),
    q => (q.npc = { kind: 'gym' }),
  ]) {
    const q = human(w, 'Guard', w.starters[0], 3060, 3000, 20);
    mutate(q);
    assert.equal(w.hostTournament(q), false, 'blocked host refused');
    w.players.delete(q.id);
  }
  // Active survey blocks hosting; cooldown blocks hosting.
  const site = w.sites[0];
  p.x = site.x;
  p.y = site.y;
  b.x = site.x + 20;
  b.y = site.y;
  c.x = site.x + 40;
  c.y = site.y;
  far.x = site.x + 60;
  far.y = site.y;
  assert.equal(w.startSurvey(p), true);
  w.fx.length = 0;
  assert.equal(w.hostTournament(p), false);
  assert.ok(w.fx.some(f => f.s === HOSTED_FEED.busy()));
  w.over = 1;
  assert.equal(w.hostTournament(p), false);
  w.over = 0;
  w.survey = null;
  w.hostCd = 10;
  w.fx.length = 0;
  assert.equal(w.hostTournament(p), false);
  assert.ok(w.fx.some(f => f.s === HOSTED_FEED.cool(10)));
  w.hostCd = 0;
  // All three nearby humans + host = four entrants.
  w.fx.length = 0;
  assert.equal(w.hostTournament(p), true);
  assert.equal(w.hostCd, HOSTED.tourneyCooldown);
});

test('hosted tournament resolves a deterministic four-entrant bracket and rewards champion and runner-up', () => {
  const w = mk(20261219);
  const host = human(w, 'Host', w.starters[0], 3000, 3000, 10);
  const a = human(w, 'Ace', w.starters[1], 3010, 3000, 20);
  const b = human(w, 'Bea', w.starters[2], 3020, 3000, 30);
  const c = human(w, 'Cy', w.starters[0], 3030, 3000, 40);
  // Distinct distances/ids make entrants [Host, Ace, Bea, Cy]: semis Host-Ace (Ace wins), Bea-Cy (Cy wins); Cy beats Ace in the final.
  const before = new Map([host, a, b, c].map(p => [p.id, { exp: p.exp, bd: p.bd, lvl: p.lvl }]));
  const chunkC = w.lvlChunk(c);
  const draws = countRand(w);
  w.fx.length = 0;
  assert.equal(w.hostTournament(host), true);
  assert.equal(draws(), 0, 'hosted tournament draws no RNG');
  const champion = [host, a, b, c].find(p => w.fx.some(f => f.k === 'txt' && f.id === p.id && f.s === HOSTED_FEED.tourneyChamp()));
  assert.equal(champion, c, 'the strongest entrant wins the bracket');
  assert.ok(Math.abs(c.exp - before.get(c.id).exp - chunkC * HOSTED.tourneyExp) < 1e-6, 'champion gains 6x level-chunk EXP');
  assert.equal(c.bd, (before.get(c.id).bd ?? 0) + HOSTED.tourneyBond, 'champion gains 3 bond');
  assert.ok(w.fx.some(f => f.k === 'feed' && f.s === HOSTED_FEED.tourneyStart('Host', 4) && Number.isFinite(f.x)));
  assert.ok(w.fx.some(f => f.k === 'feed' && f.s === HOSTED_FEED.tourneyWin('Cy', 'Ace') && Number.isFinite(f.x)));
  const runner = [host, a, b, c].find(p => p !== c && w.fx.some(f => f.k === 'txt' && f.id === p.id && f.s === HOSTED_FEED.tourneyFinal()));
  assert.equal(runner, a, 'Ace reaches the final from the other semifinal');
  assert.equal(a.bd, (before.get(a.id).bd ?? 0) + HOSTED.runnerBond, 'runner-up gains 1 bond');
  for (const p of [host, b]) {
    assert.equal(p.exp, before.get(p.id).exp, 'semifinal losers gain no EXP');
    assert.equal(p.bd, before.get(p.id).bd, 'semifinal losers gain no bond');
    assert.ok(w.fx.some(f => f.k === 'txt' && f.id === p.id && f.s === HOSTED_FEED.tourneySemi()));
  }
  assert.equal(w.hostCd, HOSTED.tourneyCooldown);
});

test('bots fill open tournament seats and the same seed gives the same champion', () => {
  const run = seed => {
    const w = mk(seed);
    const host = human(w, 'Host', w.starters[0], 3000, 3000, 20);
    w.addPlayer('Bot1', w.starters[1], { bot: true, lvl: 20, at: [3010, 3000] });
    w.addPlayer('Bot2', w.starters[2], { bot: true, lvl: 25, at: [3020, 3000] });
    w.players.get(host.id).bot = false;
    let ok = w.hostTournament(host);
    const withTwoBots = ok;
    // Two bots + host = 3 trainers -> refused; add a third bot and it succeeds.
    assert.equal(withTwoBots, false);
    w.addPlayer('Bot3', w.starters[0], { bot: true, lvl: 15, at: [3030, 3000] });
    ok = w.hostTournament(host);
    assert.equal(ok, true);
    const winner = w.fx.find(f => f.k === 'feed' && /won the hosted tournament/.test(f.s));
    return { winner: winner.s, snap: JSON.stringify(w.snapshot()), mine: JSON.stringify(w.mine(host)) };
  };
  const r1 = run(20261219);
  const r2 = run(20261219);
  assert.deepEqual(r1, r2, 'same seed and entrants give the same bracket');
  assert.match(r1.winner, /won the hosted tournament/);
  // A human-only fourth seat close by is preferred over a bot for the remaining slot.
  const w = mk(5);
  const host = human(w, 'Host', w.starters[0], 3000, 3000, 20);
  human(w, 'Human2', w.starters[1], 3100, 3000, 20);
  human(w, 'Human3', w.starters[2], 3120, 3000, 20);
  w.addPlayer('BotNear', w.starters[0], { bot: true, lvl: 20, at: [3005, 3000] });
  assert.equal(w.hostTournament(host), true);
  assert.equal(w.fx.filter(f => f.k === 'txt').length, 4, 'four entrant result lines (host, two humans and the fill bot)');
});

test('equal-strength tournament brackets are deterministic and repeatable by seed', () => {
  const run = (seed, seq = 0) => {
    const w = mk(seed);
    w.hostSeq = seq;
    const host = human(w, 'Host', w.starters[0], 3000, 3000, 20);
    for (let i = 1; i <= 3; i++) human(w, `Peer${i}`, w.starters[i % w.starters.length], 3000 + i * 10, 3000, 20);
    assert.equal(w.hostTournament(host), true);
    const win = w.fx.find(f => f.k === 'feed' && /won the hosted tournament/.test(f.s)).s;
    return win;
  };
  assert.equal(run(77), run(77), 'same seed and sequence give the same champion');
  assert.match(run(77, 1), /won the hosted tournament/);
  assert.notEqual(run(77, 0), run(77, 1), 'a new tournament sequence uses a fresh salted bracket');
});

test('startSurvey requires a nearby hidden site and valid host state; host cooldown ticks', () => {
  const w = mk();
  const site = w.sites[0];
  const p = human(w, 'Host', w.starters[0], 3000, 3000, 20);
  const [fx, fy] = farPoint(w, site);
  p.x = fx;
  p.y = fy;
  w.fx.length = 0;
  assert.equal(w.startSurvey(p), false);
  assert.equal(w.survey, null);
  assert.ok(w.fx.some(f => f.s === HOSTED_FEED.surveyNoSite()));
  p.x = site.x;
  p.y = site.y;
  for (const mutate of [q => (q.dead = true), q => (q.duel = { id: 1, t: 0 }), q => (q.race = { cp: 0, gates: [], t: 0, lim: 60, town: 0 })]) {
    const q = human(w, 'Guard', w.starters[1], site.x, site.y, 20);
    mutate(q);
    assert.equal(w.startSurvey(q), false);
    w.players.delete(q.id);
  }
  const br = mk(3, { mode: 'br' });
  const bp = human(br, 'BR', br.starters[0], br.sites[0].x, br.sites[0].y);
  assert.equal(br.startSurvey(bp), false);
  w.over = 1;
  assert.equal(w.startSurvey(p), false);
  w.over = 0;
  w.fx.length = 0;
  assert.equal(w.startSurvey(p), true);
  const s = w.survey;
  assert.deepEqual(
    { t: s.t, lim: s.lim, need: s.need, have: s.have, site: s.site, x: s.x, y: s.y, region: s.region },
    { t: 0, lim: HOSTED.surveyTime, need: HOSTED.surveyNeed, have: 0, site: site.id, x: site.x, y: site.y, region: site.region },
  );
  assert.deepEqual([...s.members], [p.id]);
  assert.match(w.fx.find(f => f.k === 'feed').s, /started a Shared Survey/);
  w.fx.length = 0;
  const p2 = human(w, 'Second', w.starters[2], site.x, site.y, 20);
  assert.equal(w.startSurvey(p2), false, 'busy while a survey is active');
  assert.ok(w.fx.some(f => f.s === HOSTED_FEED.busy()));
  // Timeout and cooldown.
  w.stepHosted(HOSTED.surveyTime + 0.01);
  assert.equal(w.survey, null);
  assert.equal(w.hostCd, HOSTED.surveyCooldown);
  assert.ok(w.fx.some(f => f.k === 'feed' && f.s === HOSTED_FEED.surveyTimeout(s.siteName)));
  w.fx.length = 0;
  assert.equal(w.startSurvey(p), false);
  assert.ok(w.fx.some(f => f.s === HOSTED_FEED.cool(HOSTED.surveyCooldown)));
  w.stepHosted(30);
  assert.equal(w.hostCd, HOSTED.surveyCooldown - 30, 'cooldown ticks with dt');
  w.stepHosted(100);
  assert.equal(w.hostCd, 0);
});

test('shared survey auto-joins nearby humans, ignores far/bots/wilds and cancels when empty or BR/over', () => {
  const w = mk(9);
  const site = w.sites[0];
  const host = human(w, 'Host', w.starters[0], site.x, site.y, 20);
  assert.equal(w.startSurvey(host), true);
  const s = w.survey;
  const near = human(w, 'Near', w.starters[1], site.x + 60, site.y, 20);
  const far = human(w, 'Far', w.starters[2], site.x + 500, site.y, 20);
  const bot = w.addPlayer('Bot', w.starters[0], { bot: true, lvl: 20, at: [site.x + 30, site.y] });
  w.fx.length = 0;
  w.stepHosted(0.1);
  assert.equal(s.members.has(host.id), true);
  assert.equal(s.members.has(near.id), true, 'nearby human joins');
  assert.equal(s.members.has(far.id), false, 'far human does not join');
  assert.equal(s.members.has(bot.id), false, 'bot does not join');
  assert.ok(w.fx.some(f => f.k === 'txt' && f.id === near.id && f.s === HOSTED_FEED.surveyJoin('Near')));
  assert.ok(s.t > 0.09);
  // Members only in survey can die: if all members die the survey ends with no reward.
  host.dead = true;
  near.dead = true;
  w.fx.length = 0;
  w.stepHosted(0.1);
  assert.equal(w.survey, null);
  assert.ok(w.fx.some(f => f.k === 'feed' && f.s === HOSTED_FEED.surveyLeft(s.siteName)));
  // Finished round and Battle Royale cancel too.
  const w2 = mk(10);
  const s2 = w2.sites[0];
  const h2 = human(w2, 'H2', w2.starters[0], s2.x, s2.y, 20);
  w2.startSurvey(h2);
  w2.over = 1;
  w2.stepHosted(0.1);
  assert.equal(w2.survey, null);
  const br = mk(11, { mode: 'br' });
  const sb = br.sites[0];
  const hb = human(br, 'HB', br.starters[0], sb.x, sb.y, 20);
  br.startSurvey(hb);
  br.mode = 'br';
  br.stepHosted(0.1);
  assert.equal(br.survey, null);
});

test('survey discoveries advance the rally; clearing pays finders and skips bystanders', () => {
  const w = mk(12);
  const site = w.sites[0];
  const host = human(w, 'Host', w.starters[0], site.x, site.y, 20);
  const mate = human(w, 'Mate', w.starters[1], site.x + 50, site.y, 20);
  const idle = human(w, 'Idle', w.starters[2], site.x + 70, site.y, 20);
  assert.equal(w.startSurvey(host), true);
  const s = w.survey;
  w.stepHosted(0.1); // Mate and Idle join
  assert.equal(s.members.size, 3);
  const exp0 = { host: host.exp, mate: mate.exp, idle: idle.exp };
  const bd0 = { host: host.bd, mate: mate.bd, idle: idle.bd };
  // Non-members never advance the rally.
  const stranger = human(w, 'Stranger', w.starters[0], site.x + 2000, site.y, 20);
  assert.equal(w.noteSurveyDiscovery(stranger), false);
  assert.equal(s.have, 0);
  // First find by Host.
  w.fx.length = 0;
  assert.equal(w.noteSurveyDiscovery(host), true);
  assert.equal(w.survey, s, 'one find is not enough for a need of two');
  assert.equal(s.have, 1);
  assert.ok(w.fx.some(f => f.k === 'txt' && f.id === host.id && f.s === HOSTED_FEED.surveyFound('Host', 1, 2)));
  // A bot member (forced into the set) cannot score, nor can the dead.
  s.members.add(stranger.id);
  stranger.bot = true;
  assert.equal(w.noteSurveyDiscovery(stranger), false);
  mate.dead = true;
  assert.equal(w.noteSurveyDiscovery(mate), false);
  mate.dead = false;
  // Second find by Mate clears the rally and pays both finders only.
  const chunk = { host: w.lvlChunk(host), mate: w.lvlChunk(mate) };
  w.fx.length = 0;
  assert.equal(w.noteSurveyDiscovery(mate), true);
  assert.equal(w.survey, null);
  assert.equal(w.hostCd, HOSTED.surveyCooldown);
  assert.ok(Math.abs(host.exp - exp0.host - chunk.host * HOSTED.surveyExp) < 1e-6, 'finder Host gains 6x level-chunk EXP');
  assert.ok(Math.abs(mate.exp - exp0.mate - chunk.mate * HOSTED.surveyExp) < 1e-6, 'finder Mate gains 6x level-chunk EXP');
  assert.equal(host.bd, (bd0.host ?? 0) + HOSTED.surveyBond, 'finder Host gains 2 bond');
  assert.equal(mate.bd, (bd0.mate ?? 0) + HOSTED.surveyBond, 'finder Mate gains 2 bond');
  assert.equal(idle.exp, exp0.idle, 'joined bystander with no find is not paid');
  assert.equal(idle.bd, bd0.idle);
  assert.ok(w.fx.some(f => f.k === 'feed' && f.s === HOSTED_FEED.surveyClear('Host, Mate', s.siteName) && Number.isFinite(f.x)));
  assert.equal(w.fx.filter(f => f.s === HOSTED_FEED.surveyReward()).length, 2);
  // Direct clear with no finders falls back to paying living members.
  w.hostCd = 0;
  host.x = site.x;
  host.y = site.y;
  assert.equal(w.startSurvey(host), true);
  w.survey.foundBy = [];
  const expAfter = host.exp;
  const c2 = w.lvlChunk(host);
  assert.equal(w.clearSurvey(), true);
  assert.ok(Math.abs(host.exp - expAfter - c2 * HOSTED.surveyExp) < 1e-6, 'fallback pays living members');
});

test('tick wiring advances a survey on real site and relic discoveries', () => {
  const w = new World(data, { seed: 20261219, wilds: 0, events: false, trainers: false, story: true });
  w.players.clear();
  const site = w.sites[0];
  const sp = w.starters[0];
  const p = w.addPlayer('Hero', sp, { lvl: 20 });
  w.place(p, sp, sp, 20, site.x, site.y);
  p.prot = 0;
  p.disc = [];
  p.relics = [];
  assert.equal(w.startSurvey(p), true);
  assert.equal(w.survey.have, 0);
  w.tick(0.05);
  assert.equal(p.disc.length >= 1, true, 'standing on the site discovers it');
  assert.equal(w.survey.have >= 1, true, 'tick hook credits the discovery to the survey');
  if (w.survey) {
    // Move to an undiscovered relic and tick: discovery clears the survey (need 2).
    const r = w.relics.find(x => !p.relics.includes(x.id));
    assert.ok(r);
    p.x = r.x;
    p.y = r.y;
    w.tick(0.05);
    assert.equal(p.relics.includes(r.id), true);
    assert.equal(w.survey, null, 'first site + first relic clears the survey');
    assert.ok(Math.abs(w.hostCd - (HOSTED.surveyCooldown - 0.05)) < 1e-6, 'cooldown set then ticked by the same tick');
  }
});

test('snapshots expose sv only while a survey runs; room encoding and hosted actions/rejections/spectator work', () => {
  const w = mk(20261219);
  const site = w.sites[0];
  const host = human(w, 'Host', w.starters[0], site.x, site.y, 20);
  const idleMine = JSON.stringify(w.mine(host));
  assert.equal(Object.hasOwn(w.snapshot(), 'sv'), false);
  const row = w.snapshot().p.find(r => r.id === host.id);
  const idleWire = JSON.parse(encodeSnapshot(w.snapshot()).for(row, '', w.mine(host)));
  assert.equal(Object.hasOwn(idleWire.c, 'sv'), false);
  assert.equal(w.startSurvey(host), true);
  const snap = w.snapshot();
  assert.deepEqual(Object.keys(snap.sv).sort(), ['have', 'lim', 'members', 'need', 'r', 'region', 'site', 't', 'x', 'y']);
  assert.equal(snap.sv.have, 0);
  assert.equal(snap.sv.need, HOSTED.surveyNeed);
  assert.equal(snap.sv.lim, HOSTED.surveyTime);
  assert.equal(snap.sv.r, HOSTED.surveyRange);
  assert.equal(JSON.stringify(w.mine(host)), idleMine, 'mine carries no survey state');
  const wire = JSON.parse(encodeSnapshot(snap).for(row, '', w.mine(host)));
  assert.equal(wire.c.sv.need, HOSTED.surveyNeed);
  assert.ok(!JSON.stringify(wire).includes('undefined'));
  w.survey = null;
  w.hostCd = 0;
  assert.equal(Object.hasOwn(w.snapshot(), 'sv'), false);

  // Room: four trainers join, host runs tournament, host runs survey at a site; malformed rejected; spectator ignored.
  const world = mk(9);
  const room = createRoom({ world, bots: 0, log: quiet });
  const socks = [];
  const names = ['Ash', 'Misty', 'Brock', 'May'];
  for (let i = 0; i < 4; i++) {
    const ws = fakeSocket();
    socks.push(ws);
    room.attach(ws);
    ws.fire('message', JSON.stringify({ t: 'join', name: names[i], sp: 'charmander' }));
  }
  const players = socks.map(ws => world.players.get(ws.last('init').id));
  const site2 = world.sites[0];
  players.forEach((p, i) => {
    world.place(p, p.pref, p.pref, 20, site2.x + i * 10, site2.y);
    p.prot = 0;
    p.calm = 5;
  });
  const rej0 = room.stats.rejectedMessage;
  socks[0].fire('message', JSON.stringify({ t: 'hosted', op: 'bogus' }));
  socks[0].fire('message', JSON.stringify({ t: 'hosted' }));
  socks[0].fire('message', JSON.stringify({ t: 'hosted', op: 7 }));
  assert.ok(room.stats.rejectedMessage >= rej0 + 1, 'malformed hosted messages are rejected');
  const exp0 = players[0].exp;
  socks[0].fire('message', JSON.stringify({ t: 'hosted', op: 'tournament' }));
  assert.equal(world.hostCd, HOSTED.tourneyCooldown, 'tournament action ran');
  assert.ok(players[0].exp >= exp0);
  world.hostCd = 0;
  socks[0].fire('message', JSON.stringify({ t: 'hosted', op: 'survey' }));
  assert.ok(world.survey, 'survey action started the rally');
  const view = fakeSocket();
  room.attach(view);
  view.fire('message', JSON.stringify({ t: 'join', name: 'Watcher', sp: 'charmander', spectate: true }));
  assert.equal(room.viewers.has(view), true);
  const svBefore = JSON.stringify(world.snapshot().sv);
  view.fire('message', JSON.stringify({ t: 'hosted', op: 'tournament' }));
  assert.equal(JSON.stringify(world.snapshot().sv), svBefore, 'spectator cannot alter hosted state');
});

test('hosted actions draw zero main RNG and are deterministic for the same seed', () => {
  const w = mk(7);
  const host = human(w, 'Host', w.starters[0], 3000, 3000, 20);
  const p2 = human(w, 'P2', w.starters[1], 3010, 3000, 22);
  const p3 = human(w, 'P3', w.starters[2], 3020, 3000, 18);
  const p4 = human(w, 'P4', w.starters[0], 3030, 3000, 19);
  assert.ok(p4);
  addBench(w, p2, w.starters[0]);
  addBench(w, p3, w.starters[1]);
  const draws = countRand(w);
  assert.equal(w.hostTournament(host), true);
  assert.equal(draws(), 0, 'tournament bracket and rewards draw no RNG');
  w.hostCd = 0;
  const site = w.sites[0];
  host.x = site.x;
  host.y = site.y;
  p2.x = site.x + 10;
  p2.y = site.y;
  p3.x = site.x + 20;
  p3.y = site.y;
  p4.x = site.x + 30;
  p4.y = site.y;
  assert.equal(w.startSurvey(host), true);
  w.stepHosted(0.1);
  assert.equal(w.noteSurveyDiscovery(host), true);
  assert.equal(w.noteSurveyDiscovery(p2), true);
  assert.equal(draws(), 0, 'survey start, join, discoveries, rewards and cleanup draw no RNG');
  // Same-seed determinism across tournament + survey sequence.
  const run = seed => {
    const ww = mk(seed);
    const h = human(ww, 'Host', ww.starters[0], 3000, 3000, 20);
    const a = human(ww, 'P2', ww.starters[1], 3010, 3000, 22);
    const b = human(ww, 'P3', ww.starters[2], 3020, 3000, 18);
    const c4 = human(ww, 'P4', ww.starters[0], 3030, 3000, 19);
    ww.hostTournament(h);
    ww.hostCd = 0;
    const s = ww.sites[0];
    h.x = s.x;
    h.y = s.y;
    a.x = s.x + 10;
    a.y = s.y;
    b.x = s.x + 20;
    b.y = s.y;
    c4.x = s.x + 30;
    c4.y = s.y;
    ww.startSurvey(h);
    ww.stepHosted(0.1);
    ww.noteSurveyDiscovery(h);
    ww.noteSurveyDiscovery(a);
    return { snap: JSON.stringify(ww.snapshot()), mine: JSON.stringify(ww.mine(h)), exp: [h.exp, a.exp, b.exp, c4.exp], bd: [h.bd, a.bd, b.bd, c4.bd] };
  };
  assert.deepEqual(run(123), run(123), 'same seed and hosted actions give identical state');
});

test('client and room wiring: hosted keys, HUD badge, map line, wrappers and schemas', () => {
  const main = src('../public/js/main.js');
  assert.ok(main.includes("else if (e.code === 'KeyH' && !e.repeat) src.hosted('tournament');"));
  assert.ok(main.includes("else if (e.code === 'KeyN' && !e.repeat) src.hosted('survey');"));
  assert.ok(main.includes('SURVEY ${sv.have}/${sv.need} ${Math.max(0, Math.ceil(sv.lim - sv.t))}s'));
  assert.ok(main.includes('SV:${snap.sv.have}:${snap.sv.need}:${Math.ceil(snap.sv.lim - snap.sv.t)}'));
  assert.ok(main.includes('Host: H tournament, N survey rally at a hidden site'));
  assert.ok(main.includes('Shared Survey: ${snap.sv.have}/${snap.sv.need} found - ${Math.max(0, Math.ceil(snap.sv.lim - snap.sv.t))}s left'));
  const off = src('../public/js/offline.js');
  assert.ok(/hosted\(op\)\s*\{\s*this\.w\.hostedAction\(this\.me, op\);\s*\}/.test(off));
  const net = src('../public/js/net.js');
  assert.ok(net.includes("hosted(op) {\n    this.send({ t: 'hosted', op });\n  }"));
  const room = src('../server/room.mjs');
  assert.ok(room.includes("hosted: m => m.op === 'tournament' || m.op === 'survey'"));
  assert.ok(room.includes('hosted: (m, p) => world.hostedAction(p, m.op)'));
  assert.ok(room.replace(/\s+/g, ' ').includes('tc: snap.tc, sv: snap.sv'));
  const core = src('../shared/world/core.js');
  assert.ok(core.includes('this.survey = null;'));
  assert.ok(core.includes('this.hostCd = 0;'));
  assert.ok(core.includes('this.hostSeq = 0;'));
  assert.ok(core.includes('this.noteSurveyDiscovery(p)'));
  assert.ok(core.includes('this.stepHosted(dt);'));
  const snap = src('../shared/world/snapshot.js');
  assert.ok(snap.includes('...(this.survey ? { sv: this.surveySnapshot() } : {})'));
  const html = src('../public/index.html');
  assert.ok(!/hostedBtn|KeyH|KeyN/.test(html), 'no new HTML buttons or ids');
});
