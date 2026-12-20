// BR-FUN-R1/R2/R3 (user_requirement.md item 6): melee lunge gap closer, catch EXP parity and the
// smart-bot react brain (lead aim, deterministic status scoring, predicted-shot dodge).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World, T, SOLID } from '../shared/sim.js';
import { BOT_FEEL, CATCH, CATCH_RULE, MELEE, MELEE_RULE } from '../shared/rules.js';

const FULL = new URL('../data/game.json', import.meta.url);
const SOURCE = fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(SOURCE));

const flatWorld = () => {
  const w = new World(data, { seed: 20261219, wilds: 0, foeDoctrine: false });
  w.players.clear();
  w.solid = () => false;
  w.tile = () => T.GRASS;
  w.sizeEvade = () => 0;
  return w;
};
const place = (w, sp, lvl, x, y) => {
  const p = w.addPlayer('p' + w.nid, sp, { lvl });
  w.place(p, sp, sp, lvl, x, y);
  p.prot = 0;
  return p;
};
const meleeId = w => {
  const id = Object.keys(w.d.moves).find(k => w.d.moves[k].k === 'melee' && w.d.moves[k].c !== 'status' && (w.d.moves[k].p || 0) > 0);
  assert.ok(id, 'dataset has a damaging melee move');
  return id;
};
const starters = w => w.starters || Object.keys(w.d.species || {});

test('fun rules: MELEE, CATCH and BOT_FEEL constants are frozen with the documented values', () => {
  assert.ok(Object.isFrozen(MELEE) && Object.isFrozen(CATCH) && Object.isFrozen(BOT_FEEL));
  assert.equal(MELEE.lunge, 96);
  assert.equal(MELEE.step, 16);
  assert.equal(MELEE.lunge % MELEE.step, 0);
  assert.equal(typeof MELEE_RULE, 'string');
  assert.match(MELEE_RULE, /96 px/i);
  assert.equal(CATCH.expShare, 0.35);
  assert.equal(typeof CATCH_RULE, 'string');
  assert.deepEqual({ ...BOT_FEEL }, { lead: 0.2, look: 0.25, pad: 12, shieldGap: 4, healBelow: 0.5 });
});

test('melee lunge: darts up to 96 px along aim on open ground and draws no RNG', () => {
  const w = flatWorld();
  const sp = starters(w)[0];
  const p = place(w, sp, 20, 3000, 3000);
  let draws = 0;
  const r = w.rand;
  w.rand = () => {
    draws++;
    return r();
  };
  const x0 = p.x;
  w.meleeLunge(p, 1, 0);
  assert.equal(p.x, x0 + MELEE.lunge);
  assert.equal(p.y, 3000);
  w.meleeLunge(p, -1, 0);
  assert.equal(p.x, x0);
  assert.equal(draws, 0, 'lunge consumes no RNG');
  // A blocked start leaves the Pokemon at its origin.
  w.solid = () => true;
  w.meleeLunge(p, 1, 0);
  assert.equal(p.x, x0);
});

test('melee lunge: stops on the last open tile before walls, lava or non-swimmer water', () => {
  const w = flatWorld();
  const sp = starters(w)[0];
  const p = place(w, sp, 20, 3000, 3000);
  p.swim = false;
  // Wall after 3032 px.
  w.solid = (q, x) => x > 3032;
  w.tile = () => T.GRASS;
  w.meleeLunge(p, 1, 0);
  assert.equal(p.x, 3032);
  // Lava after 3016 px.
  p.x = 3000;
  w.solid = () => false;
  w.tile = x => (x > 3016 ? T.LAVA : T.GRASS);
  w.meleeLunge(p, 1, 0);
  assert.equal(p.x, 3016);
  // Deep water after 3048 px for a non-swimmer (real solid()).
  p.x = 3000;
  w.tile = x => (x > 3048 ? T.WATER : T.GRASS);
  const realSolid = w.solid;
  w.solid = (q, x, y) => SOLID.has(w.tile(x, y)) || (w.tile(x, y) === T.WATER && !q?.swim);
  void realSolid;
  w.meleeLunge(p, 1, 0);
  assert.equal(p.x, 3048);
});

test('melee lunge: melee cast resolves at the landing point and reaches a target beyond old swing range', () => {
  const w = flatWorld();
  const sp = starters(w)[0];
  const foeSp = starters(w)[1];
  const p = place(w, sp, 20, 3000, 3000);
  const id = meleeId(w);
  p.moves = [id, id, id, id];
  p.cd = [0, 0, 0, 0];
  p.aim = 0;
  p.ad = 170;
  p.roll = 0;
  const foe = place(w, foeSp, 20, 3170, 3000);
  foe.prot = 0;
  const hp0 = foe.hp;
  w.useMove(p, 0);
  assert.equal(p.x, 3096, 'caster lunged the full 96 px before the slash');
  assert.equal(p.dash, 0, 'melee cast no longer queues a second dash');
  assert.ok(foe.hp < hp0, `target 170 px away is hit at the landing point (${hp0} -> ${foe.hp})`);
  // A target already inside the standing slash radius skips the lunge and still gets hit (no overshoot).
  const w2 = flatWorld();
  const p2 = place(w2, sp, 20, 3000, 3000);
  p2.moves = [id, id, id, id];
  p2.cd = [0, 0, 0, 0];
  p2.aim = 0;
  p2.ad = 70;
  const near = place(w2, foeSp, 20, 3070, 3000);
  const nhp = near.hp;
  w2.useMove(p2, 0);
  assert.equal(p2.x, 3000, 'close target does not trigger a lunge');
  assert.ok(near.hp < nhp, 'close target is hit without overshooting');
});

test('catch EXP parity: winDuel grants 35% of the wild EXP, keeps kills/streak, and emits Catch EXP!', () => {
  const w = flatWorld();
  const sp = starters(w)[0];
  const foeSp = starters(w)[1];
  const me = place(w, sp, 20, 3000, 3000);
  const q = w.addPlayer('', foeSp, { wild: true, lvl: 20, at: [3120, 3000] });
  me.duel = { id: q.id, t: 0 };
  q.duel = { id: me.id, t: 0 };
  const exp0 = me.exp;
  const qExp = q.exp;
  const kills0 = me.kills;
  const streak0 = me.streak || 0;
  const party0 = me.party.length;
  let draws = 0;
  const r = w.rand;
  w.rand = () => {
    draws++;
    return r();
  };
  w.fx.length = 0;
  const ok = w.winDuel(me, q);
  assert.equal(ok, true);
  assert.equal(q.dead, true);
  assert.equal(w.players.has(q.id), false, 'caught wild leaves the world');
  assert.equal(me.party.length, party0 + 1, 'caught partner joins the party');
  assert.equal(me.kills, kills0, 'catch pays no KO credit');
  assert.equal(me.streak || 0, streak0, 'catch does not change the KO streak');
  assert.ok(qExp > 0);
  assert.ok(Math.abs(me.exp - exp0 - qExp * CATCH.expShare) <= 1, `EXP gained is 35% of ${qExp} (got ${me.exp - exp0})`);
  assert.equal(w.fx.filter(f => f.k === 'catch').length, 1);
  assert.equal(w.fx.filter(f => f.k === 'txt' && f.s === 'Catch EXP!').length, 1);
  assert.equal(draws, 0, 'winDuel draws no RNG');
});

test('catch EXP parity: zero or missing wild EXP still catches silently without Catch EXP!', () => {
  for (const qExp of [0, undefined]) {
    const w = flatWorld();
    const sp = starters(w)[0];
    const me = place(w, sp, 20, 3000, 3000);
    const q = w.addPlayer('', starters(w)[1], { wild: true, lvl: 20, at: [3120, 3000] });
    q.exp = qExp;
    const exp0 = me.exp;
    w.fx.length = 0;
    assert.equal(w.winDuel(me, q), true);
    assert.equal(w.fx.filter(f => f.k === 'txt' && f.s === 'Catch EXP!').length, 0);
    assert.equal(me.party.length, 1, 'mon still caught');
    assert.equal(me.exp, exp0, 'no EXP granted');
  }
});

test('smart statusScore: deterministic heal/shield/weather/ailment values with no RNG', () => {
  const w = flatWorld();
  const p = place(w, starters(w)[0], 20, 3000, 3000);
  p.tier = 'normal';
  p.bot = true;
  const f = place(w, starters(w)[1], 20, 3100, 3000);
  let draws = 0;
  const r = w.rand;
  w.rand = () => {
    draws++;
    return r();
  };
  const heal = { k: 'heal', c: 'status', hl: 30 };
  p.hp = p.mh * 0.3;
  assert.equal(w.statusScore(p, f, heal, 200), 85);
  p.hp = p.mh;
  assert.equal(w.statusScore(p, f, heal, 200), 0);
  const shield = { k: 'shield', c: 'status' };
  assert.equal(w.statusScore(p, f, shield, 150), 80);
  assert.equal(w.statusScore(p, f, shield, 250), 0);
  p.botShieldT = w.time;
  assert.equal(w.statusScore(p, f, shield, 150), 0, 'shield respects the gap');
  p.botShieldT = w.time - BOT_FEEL.shieldGap - 0.01;
  assert.equal(w.statusScore(p, f, shield, 150), 80);
  const weather = { k: 'weather', c: 'status' };
  assert.equal(w.statusScore(p, f, weather, 200), 55);
  w.setWeather('water', 5, p);
  assert.equal(w.statusScore(p, f, weather, 200), 0);
  const ail = { k: 'proj', c: 'status', ail: 'burn' };
  assert.equal(w.statusScore(p, f, ail, 200), 60);
  f.status = 'burn';
  assert.equal(w.statusScore(p, f, ail, 200), 0);
  assert.equal(draws, 0);
});

test('smart bots lead moving targets and score status without RNG while wilds keep old aim and draws', () => {
  const w = flatWorld();
  const [sp, foeSp] = starters(w);
  const id = meleeId(w);
  const wild = w.addPlayer('', foeSp, { wild: true, lvl: 20, at: [3100, 3000] });
  w.place(wild, foeSp, foeSp, 20, 3100, 3000);
  const target = place(w, sp, 20, 3300, 3000);
  target.vx = 100;
  target.vy = 0;
  const moves = w.d.moves;
  const statusMv = Object.keys(moves).find(k => moves[k].c === 'status' && moves[k].k !== 'heal' && moves[k].k !== 'shield' && moves[k].k !== 'weather' && moves[k].k !== 'self');
  const shieldMv = Object.keys(moves).find(k => moves[k].k === 'shield');
  wild.moves = [id, statusMv || id, shieldMv || id, id];
  wild.cd = [0, 0, 0, 0];
  wild.tier = null;
  wild.npc = null;
  let draws = 0;
  const r = w.roll;
  w.roll = function (...args) {
    draws++;
    return r.apply(this, args);
  };
  w.fight(wild, target, 150);
  const straight = Math.atan2(target.y - wild.y, target.x - wild.x);
  assert.ok(Math.abs(wild.aim - straight) < 1e-9, 'wild aims where the target is now');
  assert.ok(draws > 0, 'wild shield/status path keeps its labeled roll draws');

  const bot = place(w, sp, 20, 3100, 3000);
  bot.tier = 'normal';
  bot.bot = true;
  bot.moves = [id, statusMv || id, shieldMv || id, id];
  bot.cd = [0, 0, 0, 0];
  bot.shield = 0;
  target.vx = 0;
  target.vy = 150;
  draws = 0;
  w.fight(bot, target, 150);
  const lead = Math.min(BOT_FEEL.lead, 150 / 520);
  const straightNow = Math.atan2(target.y - bot.y, target.x - bot.x);
  const led = Math.atan2(target.y + target.vy * lead - bot.y, target.x + target.vx * lead - bot.x);
  assert.ok(Math.abs(bot.aim - led) < 1e-9, 'trained bot leads the moving target');
  assert.ok(Math.abs(bot.aim - straightNow) > 1e-3);
  assert.equal(draws, 0, 'smart bot fight is deterministic (no RNG draws)');
});

test('trained bots roll away from predicted incoming shots and ignore their own shots', () => {
  const w = flatWorld();
  const [sp, foeSp] = starters(w);
  const me = place(w, sp, 20, 3000, 3000);
  const bot = w.addPlayer('bot', foeSp, { bot: true, tier: 'normal', lvl: 20 });
  w.place(bot, foeSp, foeSp, 20, 3300, 3000);
  bot.prot = 0;
  bot.think = 1e9;
  bot.dodgeCd = 0;
  bot.wantDodge = false;
  bot.dodgeDir = null;
  // Own shot is ignored.
  w.proj = [{ id: 900, o: bot.id, x: bot.x + 100, y: bot.y, vx: -500, vy: 0, r: 7 }];
  w.reactShot(bot);
  assert.equal(bot.wantDodge, false);
  // An enemy shot heading straight at the bot within look time triggers a perpendicular roll.
  w.proj = [{ id: 901, o: me.id, x: bot.x + 100, y: bot.y, vx: -500, vy: 0, r: 7 }];
  w.reactShot(bot);
  assert.equal(bot.wantDodge, true);
  assert.ok(bot.dodgeDir && Math.abs(bot.dodgeDir.ix) < 1e-9 && Math.abs(Math.abs(bot.dodgeDir.iy) - 1) < 1e-9, 'rolls sideways to the shot');
  w.fx.length = 0;
  w.step(bot, 1 / 60);
  assert.ok(bot.roll > 0 && bot.dodgeCd > 0, 'bot rolled');
  assert.ok(w.fx.some(f => f.k === 'roll' && f.id === bot.id));
  assert.equal(bot.wantDodge, false, 'wantDodge cleared after rolling');
  assert.equal(bot.dodgeDir, null);
  // A far shot or a shot passing far away does not trigger a dodge.
  w.proj = [{ id: 902, o: me.id, x: bot.x + 120, y: bot.y + 300, vx: -500, vy: 0, r: 7 }];
  bot.dodgeCd = 0;
  w.reactShot(bot);
  assert.equal(bot.wantDodge, false);
  // Leaders and wilds never get the roll reaction.
  bot.npc = { kind: 'gym' };
  bot.tier = null;
  w.proj = [{ id: 903, o: me.id, x: bot.x + 100, y: bot.y, vx: -500, vy: 0, r: 7 }];
  w.reactShot(bot);
  assert.equal(bot.wantDodge, true, 'direct call still computes geometry');
  bot.npc = null;
  bot.tier = null;
  bot.wantDodge = true;
  w.think(bot, 0.01);
  assert.equal(bot.wantDodge, false, 'wild/untrained think path clears wantDodge');
});
