import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import social, * as api from '../shared/features/social-chronicle.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => readFileSync(path.join(root, rel), 'utf8');
const lines = rel => read(rel).trimEnd().split(/\r?\n/);
function fixture() {
  const p = { id: 'p1', name: 'Ash', x: 2.4, y: 3.6, team: 'red', party: [{ sp: 'pika' }], friendlyWins: 0 };
  const q = { id: 'p2', name: 'Misty', x: 5.1, y: 1.2, team: 'red', party: [{ sp: 'squirt' }], friendlyWins: 0 };
  const world = {
    players: new Map([
      [p.id, p],
      [q.id, q],
    ]),
    d: { species: { pika: { n: 'Pikachu' }, squirt: { n: 'Squirtle' } } },
    fx: [],
    bond: 0,
    gainBond() {
      this.bond++;
    },
    tn: 0,
    dn: 0,
    cn: 0,
    tradeWith() {
      this.tn++;
      return true;
    },
    friendlyDuelWith(a) {
      this.dn++;
      a.friendlyWins++;
      return true;
    },
    finishTeamChallenge() {
      this.cn++;
      return true;
    },
  };
  return { world, p, q };
}
test('parts own the old ranges and parent is a thin 4-export shell', () => {
  const base = 'shared/features/parts/social-chronicle/';
  const sL = lines(base + 'shared.js'),
    wL = lines(base + 'wrap.js'),
    hL = lines(base + 'hooks.js');
  const p = read('shared/features/social-chronicle.js');
  const texts = [sL, wL, hL].map(x => x.join('\n'));
  assert.deepEqual([sL.length, wL.length, hL.length], [155, 97, 87]);
  assert.match(sL[0], /^export const CHRON = Object\.freeze\(\{$/);
  assert.equal(sL[154], '}');
  assert.match(wL[0], /^import \{ WRAP, record, speciesName, stateFor \} from '\.\/shared\.js';$/);
  assert.match(wL[2], /^function wrapTrade\(st, orig\) \{$/);
  assert.match(hL[0], /^import \{ CHRON, MSG, human, pushFx, rowOf, stateFor \} from '\.\/shared\.js';$/);
  assert.match(hL[2], /^export function input\(world, p, msg\) \{$/);
  assert.ok(texts[0].includes('export function socialMilestones(row)') && texts[0].includes('const S = new WeakMap();'));
  assert.ok(!texts.some(t => t.includes('export default') || /social-chronicle\.js/.test(t)));
  assert.ok(lines('shared/features/social-chronicle.js').length <= 20 && !/\bfunction\b/.test(p));
  assert.deepEqual(
    Object.keys(api)
      .filter(k => k !== 'default')
      .sort(),
    ['init', 'input', 'snapshot', 'socialMilestones'],
  );
  assert.deepEqual([social.id, social.on, social.init === api.init, social.input === api.input, social.snapshot === api.snapshot], ['social-chronicle', true, true, true, true]);
});
test('init installs each wrapper once and snapshot/summary/milestones match', () => {
  const { world, p, q } = fixture();
  const orig = [world.tradeWith, world.friendlyDuelWith, world.finishTeamChallenge];
  social.init(world);
  const wrapped = [world.tradeWith, world.friendlyDuelWith, world.finishTeamChallenge];
  wrapped.forEach((fn, i) => {
    assert.notEqual(fn, orig[i]);
    const syms = Object.getOwnPropertySymbols(fn);
    assert.equal(syms.length, 1);
    assert.equal(fn[syms[0]], true);
  });
  social.init(world);
  assert.deepEqual([world.tradeWith, world.friendlyDuelWith, world.finishTeamChallenge], wrapped);
  assert.equal(social.snapshot(world, p), undefined);
  social.input(world, p, { f: 'social-chronicle', op: 'other' });
  assert.equal(world.fx.length, 0);
  assert.deepEqual([world.tradeWith(p, q.id), world.friendlyDuelWith(p, q.id), world.finishTeamChallenge('red')], [true, true, true]);
  assert.deepEqual([world.tn, world.dn, world.cn, world.bond], [1, 1, 1, 4]);
  const snap = social.snapshot(world, p);
  assert.deepEqual(Object.keys(snap), ['p', 'h']);
  assert.deepEqual(Object.keys(snap.p), ['p1', 'p2']);
  assert.deepEqual(
    [snap.p.p1, snap.p.p2],
    [
      [1, 1, 0, 1, 9],
      [1, 0, 1, 1, 9],
    ],
  );
  assert.deepEqual(
    snap.h.map(r => [r[0], r[1]]),
    [
      ['p1', 'T'],
      ['p1', 'W'],
      ['p1', 'C'],
      ['p2', 'T'],
      ['p2', 'L'],
      ['p2', 'C'],
    ],
  );
  assert.deepEqual(snap.h[0], ['p1', 'T', 'Misty', 'Pikachu > Squirtle']);
  const before = world.fx.length;
  social.input(world, p, { f: 'social-chronicle', op: 'summary' });
  assert.equal(world.fx.length, before + 1);
  assert.deepEqual(world.fx.at(-1), { k: 'txt', id: 'p1', s: 'Social record: 1 trade(s), 1W/0L duel(s), 1 team win(s).' });
});
