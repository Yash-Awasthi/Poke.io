import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TEAM_NAMES } from '../shared/rules.js';

const read = rel => readFileSync(new URL(rel, import.meta.url), 'utf8');
const part = {
  shared: read('../shared/features/parts/team-relay/shared.js'),
  score: read('../shared/features/parts/team-relay/score.js'),
  hooks: read('../shared/features/parts/team-relay/hooks.js'),
};
const parent = read('../shared/features/team-relay.js');

// Partition: every legacy helper lives in exactly one part.
const markers = {
  shared: [
    'export const RELAY',
    'export const MSG',
    'const S = new WeakMap()',
    'function blankState()',
    'export function stateOf(',
    'function isSide(',
    'export function sideOf(',
    'function playersOf(',
    'export function getPlayer(',
    'export function isHuman(',
    'export function isParticipant(',
    'export function isScorer(',
    'export function isBlocked(',
    'export function sideHumans(',
    'export function tallySide(',
    'export function active(',
    'function pushFx(',
    'export function pushTxt(',
    'export function pushFeed(',
    'export function clampInt(',
    'export function sideRow(',
  ],
  score: [
    'export function init(',
    'export function tick(',
    'function addPoints(',
    'function scoreKo(',
    'function scoreActor(',
    'export function onEvent(',
    'export function resolveSurges(',
    'function healPlayer(',
    'function boostBond(',
    'function dropOrb(',
    'export function applySurge(',
  ],
  hooks: ['function fallbackId(', 'export function input(', 'export function snapshot('],
};
for (const [owner, list] of Object.entries(markers)) {
  for (const m of list) {
    for (const name of Object.keys(part)) {
      const hits = part[name].split(m).length - 1;
      assert.equal(hits, name === owner ? 1 : 0, `${m} belongs only to ${owner}, found ${hits} in ${name}`);
    }
  }
}
const all = Object.values(part).join('\n');
assert.equal(all.split('new WeakMap').length - 1, 1, 'single WeakMap owner');
assert.equal((all + parent).split('new WeakMap').length - 1, 1, 'parent must not own a WeakMap');
for (const src of [...Object.values(part), parent]) {
  assert.equal(/Math\.random|\bDate\b|\bdocument\b|\bwindow\b/.test(src), false, 'no RNG/Date/DOM');
}
// Imports: parts never import the parent; acyclic shared <- score <- hooks <- parent.
for (const src of Object.values(part)) {
  assert.equal(/from\s+['"][^'"]*team-relay\.js['"]/.test(src), false, 'part imports parent');
}
assert.equal(/from\s+['"]\.\/(score|hooks)\.js['"]/.test(part.shared), false, 'shared imports hooks/score');
assert.equal(/from\s+['"]\.\/hooks\.js['"]/.test(part.score), false, 'score imports hooks');
assert.equal(/from\s+['"][^'"]*parts\/team-relay\/(shared|score|hooks)\.js['"]/.test(parent), true);
assert.equal(/function\s+\w+\s*\(/.test(parent.replace(/\/\/.*$/gm, '')), false, 'parent shell has no logic');

// Export parity: all named exports plus default id/hooks.
const mod = await import(new URL('../shared/features/team-relay.js', import.meta.url).href);
const names = ['RELAY', 'MSG', 'stateOf', 'isHuman', 'isParticipant', 'init', 'tick', 'onEvent', 'resolveSurges', 'applySurge', 'input', 'snapshot'];
assert.deepEqual(Object.keys(mod).sort(), [...names, 'default'].sort());
assert.equal(mod.default.id, 'team-relay');
assert.equal(mod.default.on, true);
assert.equal(mod.default.init, mod.init);
assert.equal(mod.default.tick, mod.tick);
assert.equal(mod.default.input, mod.input);
assert.equal(mod.default.onEvent, mod.onEvent);
assert.equal(mod.default.snapshot, mod.snapshot);
for (const n of names) assert.notEqual(mod[n], undefined, n);

// Fixture world: two red humans (one dead), one blue human, a red bot and a wild.
const p1 = { id: 1, team: 'red', hp: 50, mh: 100, x: 10, y: 20 };
const p2 = { id: 2, team: 'red', hp: 0, mh: 100, dead: true, x: 30, y: 40 };
const p3 = { id: 3, team: 'blue', hp: 100, mh: 100, x: 5, y: 5 };
const p4 = { id: 4, team: 'red', bot: true, hp: 100, mh: 100, x: 1, y: 1 };
const p5 = { id: 5, team: 'red', wild: true, hp: 100, mh: 100 };
const bonds = [];
const orbs = [];
const world = {
  teamsOn: true,
  time: 42,
  over: false,
  mode: 'team',
  fx: [],
  players: new Map([
    [1, p1],
    [2, p2],
    [3, p3],
    [4, p4],
    [5, p5],
  ]),
  gainBond: (q, n) => bonds.push([q.id, n]),
  spawnOrb: (k, x, y, n) => orbs.push([k, x, y, n]),
};
const rn = TEAM_NAMES.red || 'red';

assert.deepEqual(mod.snapshot(world), { r: [0, 0, 0, 0], n: [2, 1, 1, 1], th: 12 });
mod.init(world);
const st = mod.stateOf(world);
assert.equal(st.lastEventT, 0);
mod.onEvent(world, { k: 'ko', by: 1 }); // red +2
mod.onEvent(world, { k: 'pick', id: 1 }); // red +1 -> 3
mod.onEvent(world, { k: 'disc', id: 3 }); // blue +2
assert.equal(st.lastEventT, 42);
// Non-scorers, fake events and partial events are ignored.
mod.onEvent(world, { k: 'ko', by: 4 }); // bot
mod.onEvent(world, { k: 'pick', id: 5 }); // wild
mod.onEvent(world, { k: 'disc', id: 2 }); // dead
mod.onEvent(world, { k: 'ko', by: 0 });
mod.onEvent(world, { k: 'other', by: 1 });
mod.onEvent(world, null);
for (let i = 0; i < 4; i += 1) mod.onEvent(world, { k: 'ko', by: 1 }); // red 3 + 8 = 11
assert.equal(world.fx.length, 0);
mod.onEvent(world, { k: 'pick', id: 1 }); // red 12 -> one surge, red back to 0

assert.equal(p1.hp, 62);
assert.equal(p2.hp, 0);
assert.equal(p3.hp, 100);
assert.deepEqual(bonds, [[1, 1]]);
assert.deepEqual(orbs, [['e', 36, 20, 1]]);
assert.deepEqual(world.fx, [
  { k: 'txt', id: 1, s: `${rn} team surge! +12% HP, +1 bond, EXP orb.` },
  { k: 'feed', s: `${rn} team surge! (1 this battle)` },
]);
assert.deepEqual(mod.snapshot(world), { r: [0, 1, 2, 0], n: [2, 1, 1, 1], th: 12 });

// Inspect input and blocked/malformed replies.
world.fx.length = 0;
mod.input(world, { id: 1 }, { op: 'inspect' });
mod.input(world, p2, { op: 'inspect' });
mod.input(world, { id: 99 }, { op: 'inspect' });
mod.input(world, { id: 1 }, { op: 'nope' });
mod.input(world, { id: 1 }, null);
assert.deepEqual(world.fx, [
  { k: 'txt', id: 1, s: 'Team relay: Red 0/12 (1 surges) | Blue 2/12 (0 surges)' },
  { k: 'txt', id: 2, s: 'Not now.' },
  { k: 'txt', id: 99, s: 'Not now.' },
]);

// Non-team mode: snapshot undefined, no scoring, off message on inspect.
const offWorld = { teamsOn: false, fx: [], players: new Map([[1, p1]]) };
assert.equal(mod.snapshot(offWorld), undefined);
mod.init(offWorld);
mod.onEvent(offWorld, { k: 'ko', by: 1 });
assert.equal(mod.stateOf(offWorld).red.pts, 0);
mod.input(offWorld, { id: 1 }, { op: 'inspect' });
assert.deepEqual(offWorld.fx, [{ k: 'txt', id: 1, s: 'Team Relay only runs in Team battle mode.' }]);
assert.equal(mod.snapshot({ teamsOn: true, players: new Map() }), undefined);
assert.equal(mod.snapshot(null), undefined);
assert.deepEqual(mod.stateOf(null), { red: { pts: 0, surges: 0 }, blue: { pts: 0, surges: 0 }, lastEventT: 0 });

console.log('team-relay split ok');
