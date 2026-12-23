import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SoloWorld, SOLO, soloExp } from '../shared/solo.js';
import { ELEMENT, ELEMENTS, addElement, ageElements, elementAmount, elementInfo } from '../shared/elements.js';
import { concernsMe, feedConcernsMe, routeText } from '../public/js/relevance.js';

const data = JSON.parse(fs.readFileSync(new URL('./fixtures/game.fixture.json', import.meta.url), 'utf8'));
const setup = () => {
  const w = new SoloWorld(data, { seed: 5, wilds: 0 });
  const me = w.addPlayer('Red', 'charmander', {});
  const foe = w.addPlayer('Rival', 'squirtle', { bot: true });
  me.prot = foe.prot = 0;
  me.el = foe.el = null;
  return { w, me, foe };
};

test('every type in the data has a buff and a debuff with a rule text', () => {
  for (const type of Object.keys(data.types)) {
    for (const side of ['buff', 'debuff']) {
      const info = elementInfo(type, side, 2);
      assert.ok(info?.name && info.rule, `${type} ${side}`);
      assert.ok(ELEMENT[info.effect] > 0, `${type} ${side} effect ${info.effect}`);
    }
  }
  assert.equal(elementInfo('toString', 'buff', 1), null);
});

test('marks stack to the cap, refresh, are replaced by another type and expire', () => {
  const p = {};
  assert.equal(addElement(p, 'fire', 'debuff', 1), 'new');
  for (let i = 0; i < 5; i++) addElement(p, 'fire', 'debuff', 1);
  assert.equal(p.el.d.n, ELEMENT.max);
  assert.equal(elementAmount(p, 'dot'), ELEMENT.dot * ELEMENT.max);
  assert.equal(addElement(p, 'water', 'debuff', 1), 'clear');
  assert.equal(p.el.d, null);
  addElement(p, 'rock', 'debuff', 1);
  addElement(p, 'ghost', 'debuff', 1);
  assert.deepEqual([p.el.d.k, p.el.d.n], ['ghost', 1]);
  ageElements(p, ELEMENT.debuffTime + 0.01);
  assert.equal(p.el, null);
});

test('a hit marks the target and buffs only a same-type attacker', () => {
  const { w, me, foe } = setup();
  w.reactHit(foe, 'fire', false, me);
  assert.equal(foe.el.d.k, 'fire');
  assert.equal(me.el.b.k, 'fire');
  me.el = null;
  w.reactHit(foe, 'rock', true, me);
  assert.equal(foe.el.d.k, 'rock');
  assert.equal(me.el, null);
});

test('power, weaken, guard, expose, haste and slow move the numbers the stated way', () => {
  const { w, me, foe } = setup();
  const move = { t: 'fire', p: 50, c: 'special', k: 'proj', ac: 0 };
  const pow = () => w.powMul(me, move, 'fire', { q: foe }, 1);
  const take = () => w.takeMul(foe, me, 'fire', 1, {});
  const [p0, t0, s0] = [pow(), take(), w.speedMul(me)];
  addElement(me, 'fire', 'buff');
  assert.ok(Math.abs(pow() / p0 - 1 - ELEMENT.power) < 1e-9);
  addElement(me, 'ghost', 'debuff');
  assert.ok(pow() / p0 < 1 + ELEMENT.power);
  addElement(foe, 'steel', 'buff');
  assert.ok(Math.abs(take() / t0 - 1 + ELEMENT.guard) < 1e-9);
  foe.el = null;
  addElement(foe, 'rock', 'debuff');
  assert.ok(take() > t0);
  me.el = null;
  addElement(me, 'flying', 'buff');
  assert.ok(w.speedMul(me) > s0);
  me.el = null;
  addElement(me, 'ice', 'debuff');
  assert.ok(w.speedMul(me) < s0);
});

test('levelling is quicker early, slower late, and a level-up heals', () => {
  assert.ok(soloExp(5) > soloExp(15) && soloExp(15) > soloExp(25) && soloExp(25) > soloExp(60));
  const { w, me } = setup();
  me.hp = 1;
  w.gain(me, w.expAt(me.sp, 6) - me.exp);
  assert.ok(me.lvl >= 6);
  assert.ok(me.hp >= me.mh * SOLO.levelHeal);
});

test('a rival stops levelling a few levels above the player', () => {
  const { w, me, foe } = setup();
  w.gain(foe, 1e6);
  const lead = foe.lvl;
  w.gain(foe, 1e6);
  assert.equal(foe.lvl, lead);
  assert.ok(lead >= me.lvl + SOLO.rivalLead);
});

test('bots leave newcomers and much weaker players alone', () => {
  const { w, me, foe } = setup();
  me.lvl = SOLO.safeLevel - 1;
  foe.lvl = me.lvl;
  assert.equal(w.leavesAlone(foe, me), true);
  me.lvl = 20;
  foe.lvl = 22;
  assert.equal(w.leavesAlone(foe, me), false);
  foe.lvl = 20 + SOLO.bullyGap + 1;
  assert.equal(w.leavesAlone(foe, me), true);
  assert.equal(w.leavesAlone(me, foe), false);
});

test('a respawn keeps part of the level and starts protected at full health', () => {
  const { w, me } = setup();
  w.gain(me, 20000);
  const was = me.lvl;
  me.dead = true;
  me.deadT = 2;
  w.respawn(me, 'charmander', {});
  assert.equal(me.dead, false);
  assert.equal(me.lvl, Math.max(5, Math.floor(was * SOLO.keepLevel)));
  assert.equal(me.hp, me.mh);
  assert.ok(me.prot >= SOLO.respawnGuard);
});

test('only effects and feed lines about the player get through', () => {
  assert.equal(concernsMe({ k: 'lvl', id: 7 }, 1), false);
  assert.equal(concernsMe({ k: 'lvl', id: 1 }, 1), true);
  assert.equal(concernsMe({ k: 'txt', id: 7, by: 8, s: 'Missed!' }, 1, 7), false);
  assert.equal(concernsMe({ k: 'txt', id: 7, by: 1, s: 'Missed!' }, 1), true);
  assert.equal(concernsMe({ k: 'txt', id: 7, s: 'Intimidate!' }, 1, 7), true);
  assert.equal(concernsMe({ k: 'beam', id: 7 }, 1), true);
  const players = new Map([
    [1, { id: 1, n: 'Red' }],
    [2, { id: 2, n: 'Lass Robin', bt: 1 }],
  ]);
  assert.equal(feedConcernsMe({ s: "Lass Robin's Nosepass KO'd Lass Janice's Larvesta" }, players, 1), false);
  assert.equal(feedConcernsMe({ s: "Lass Robin's Nosepass KO'd Red's Totodile" }, players, 1), true);
  assert.equal(feedConcernsMe({ s: 'Lass Robin cleared a raid', boss: 1 }, players, 1), true);
  assert.equal(feedConcernsMe({ s: 'Johto: The sunlight turned harsh!' }, players, 1, 'Kanto', ['Kanto', 'Johto']), false);
  assert.equal(feedConcernsMe({ s: 'Kanto: It started to rain!' }, players, 1, 'Kanto', ['Kanto', 'Johto']), true);
  assert.equal(routeText({ k: 'txt', id: 1, s: 'Missed!' }, 1), null);
  assert.equal(routeText({ k: 'txt', id: 1, s: 'Data audit: 920 moves, 1351 learnsets' }, 1), '');
  assert.equal(routeText({ k: 'txt', id: 1, s: 'Codex: Neru the Wayfarer recorded' }, 1), 'Codex: Neru the Wayfarer recorded');
});
