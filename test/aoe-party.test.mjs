// BR-AOE (user_requirement.md item 12): a damaging AOE/quake also hits the caster's own living bench
// for typed, capped collateral (no exp/ko/streak), while ally-target heals cover the own side (tested in heal.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World, T } from '../shared/sim.js';
import { OWN_AOE } from '../shared/rules.js';

const FULL = new URL('../data/game.json', import.meta.url);
const SOURCE = fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(SOURCE));

const world = extra => {
  const w = new World(data, { seed: 20261219, wilds: 0, ...extra });
  w.solid = () => false;
  w.tile = () => T.GRASS;
  w.sizeEvade = () => 0;
  return w;
};
const idle = { ix: 0, iy: 0, aim: 0, ad: 100, use: -1, dodge: false, throw: false };
const cast = (w, p, slot = 0) => {
  p.cd[slot] = 0;
  w.setInput(p, { ...idle, use: slot });
  w.tick(1 / 30);
  w.flush();
  w.setInput(p, idle);
};

test("earthquake hits the caster's own bench partner for typed capped collateral and foes normally", () => {
  assert.ok(data.moves.earthquake, 'earthquake exists in the data set');
  const w = world();
  const p = w.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  const m = w.giveMon(p, w.makeMon('squirtle', 20, { iv: [15, 15, 15, 15, 15, 15], nat: 0 })) && p.party[0];
  const hp0 = m.hp;
  const q = w.addPlayer('', 'rattata', { wild: true, lvl: 20, at: [p.x + 80, p.y] });
  q.prot = 0;
  const qhp = q.hp;
  p.moves = ['earthquake'];
  p.cd = [0, 0, 0, 0];
  const kills0 = p.kills,
    streak0 = p.streak;
  cast(w, p, 0);
  const expected = Math.ceil(m.mh * OWN_AOE.benchScale);
  assert.equal(m.hp, hp0 - expected, `bench partner took ${expected} collateral (${m.hp} vs ${hp0 - expected})`);
  assert.ok(q.hp < qhp, 'wild foe inside the burst still takes damage');
  assert.equal(p.kills, kills0, 'no KO credit from own-bench collateral');
  assert.equal(p.streak, streak0, 'no streak from own-bench collateral');
  assert.ok(!w.fx.some(f => f.k === 'ko' && f.id === m.id), 'no ko fx for bench collateral');
});

test('immune bench partner takes no collateral; fainted partner stays fainted and untouched', () => {
  assert.ok(data.moves.earthquake, 'earthquake exists');
  const w = world();
  const p = w.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  const m = w.giveMon(p, w.makeMon('pidgey', 20)) && p.party[0];
  assert.ok(m, 'pidgey exists in the loaded data');
  const hp0 = m.hp;
  p.moves = ['earthquake'];
  p.cd = [0, 0, 0, 0];
  cast(w, p, 0);
  assert.equal(m.hp, hp0, 'flying partner is immune to ground collateral');
  m.fainted = true;
  m.hp = 0;
  cast(w, p, 0);
  assert.ok(m.hp < m.mh * 0.1, `fainted partner gets no HoT/collateral heal (${m.hp})`);
  assert.equal(m.fainted, true, 'fainted partner stays fainted');
});

test('a low-HP bench partner faints from collateral without KO credit', () => {
  assert.ok(data.moves.earthquake, 'earthquake exists');
  const w = world();
  const p = w.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  const m = w.giveMon(p, w.makeMon('squirtle', 20, { iv: [15, 15, 15, 15, 15, 15], nat: 0 })) && p.party[0];
  m.hp = 1;
  m.fainted = false;
  p.moves = ['earthquake'];
  p.cd = [0, 0, 0, 0];
  const kills0 = p.kills;
  cast(w, p, 0);
  assert.equal(m.hp, 0, 'bench partner fainted at 0 HP');
  assert.equal(m.fainted, true, 'fainted flag set');
  assert.equal(p.kills, kills0, 'no kill credit');
  assert.equal(w.swapTo(p, 0), false, 'fainted partner cannot be swapped in');
});

test('quiet mode and active catch duels skip own-bench collateral', () => {
  assert.ok(data.moves.earthquake, 'earthquake exists');
  // Quiet (explore) mode.
  const wq = world({ quiet: true });
  const pq = wq.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  const mq = wq.giveMon(pq, wq.makeMon('squirtle', 20, { iv: [15, 15, 15, 15, 15, 15], nat: 0 })) && pq.party[0];
  const qhp0 = mq.hp;
  pq.moves = ['earthquake'];
  pq.cd = [0, 0, 0, 0];
  cast(wq, pq, 0);
  assert.equal(mq.hp, qhp0, 'quiet mode skips bench collateral');
  // Catch duel isolation.
  const wd = world();
  const p = wd.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
  const m = wd.giveMon(p, wd.makeMon('squirtle', 20, { iv: [15, 15, 15, 15, 15, 15], nat: 0 })) && p.party[0];
  const q = wd.addPlayer('', 'rattata', { wild: true, lvl: 20, at: [p.x + 70, p.y] });
  p.duel = { id: q.id, t: 0 };
  q.duel = { id: p.id, t: 0 };
  const hp0 = m.hp;
  p.moves = ['earthquake'];
  p.cd = [0, 0, 0, 0];
  cast(wd, p, 0);
  assert.equal(m.hp, hp0, 'duel isolation keeps bench partners out of the blast');
});

test('deterministic: same seed gives identical snapshot hashes before and after own AOE', () => {
  const run = () => {
    const w = world();
    const p = w.addPlayer('p', 'charmander', { lvl: 20, at: [3000, 3000] });
    w.giveMon(p, w.makeMon('squirtle', 20, { iv: [15, 15, 15, 15, 15, 15], nat: 0 }));
    p.moves = ['earthquake'];
    p.cd = [0, 0, 0, 0];
    p.prot = 1e9;
    cast(w, p, 0);
    return JSON.stringify(w.snapshot());
  };
  assert.equal(run(), run());
});
