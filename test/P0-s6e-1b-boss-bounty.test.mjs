import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import feature, * as mod from '../shared/features/boss-bounty.js';
const { bountyTier, bountyFor, init, snapshot, onEvent } = mod;

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'shared', 'features');
const readSrc = rel => readFileSync(join(root, rel), 'utf8');
const TABLE = readSrc('parts/boss-bounty/table.js');
const REWARD = readSrc('parts/boss-bounty/reward.js');
const HOOKS = readSrc('parts/boss-bounty/hooks.js');
const PARENT = readSrc('boss-bounty.js');

const countDefs = (src, name) => (src.match(new RegExp(`(?:^|\\n)(?:export\\s+)?(?:function|const)\\s+${name}\\b`, 'g')) || []).length;

test('parts partition old boss-bounty symbols exactly once (table <- reward <- hooks <- parent)', () => {
  const tableDefs = ['BOUNTY', 'MSG', 'S', 'clampLevel', 'tierForLevel', 'bountyTier', 'bountyFor'];
  const rewardDefs = [
    'isTrainer',
    'human',
    'coord',
    'stateFor',
    'rowOf',
    'remember',
    'playerOf',
    'eventAllowed',
    'bossLevel',
    'chunkFor',
    'expFor',
    'payExp',
    'orbPos',
    'dropOrbs',
    'speciesName',
    'bossNameFor',
    'killerName',
    'pushFx',
    'pushRewardFx',
  ];
  const hookDefs = ['record', 'compareIds', 'livingHumans', 'rowEntry', 'buildSnapshot', 'init', 'snapshot', 'onEvent'];
  const all = {};
  for (const [file, src, names] of [
    ['table.js', TABLE, tableDefs],
    ['reward.js', REWARD, rewardDefs],
    ['hooks.js', HOOKS, hookDefs],
  ]) {
    for (const n of names) {
      assert.equal(countDefs(TABLE, n) + countDefs(REWARD, n) + countDefs(HOOKS, n), 1, `${n} defined exactly once across parts`);
      assert.equal(countDefs(src, n), 1, `${n} lives in ${file}`);
    }
  }
  assert.equal(countDefs(PARENT, 'BOUNTY') + countDefs(PARENT, 'stateFor') + countDefs(PARENT, 'onEvent'), 0);
});

test('parts keep acyclic imports and S has a single owner in table.js', () => {
  assert.ok(!/^\s*import\s/m.test(TABLE));
  assert.match(TABLE, /export const S = new WeakMap\(\);/);
  assert.equal((TABLE + REWARD + HOOKS + PARENT).match(/new WeakMap\(\)/g).length, 1);
  assert.deepEqual(
    [...REWARD.matchAll(/from\s+'([^']+)'/g)].map(m => m[1]),
    ['./table.js'],
  );
  assert.deepEqual(
    [...HOOKS.matchAll(/from\s+'([^']+)'/g)].map(m => m[1]),
    ['./table.js', './reward.js'],
  );
  for (const src of [TABLE, REWARD, HOOKS]) {
    assert.ok(!/from\s+'[^']*boss-bounty\.js'/.test(src), 'parts never import parent');
    assert.ok(!/from\s+'\.\.\//.test(src), 'parts stay under parts/boss-bounty');
  }
  const parentImports = [...PARENT.matchAll(/from\s+'([^']+)'/g)].map(m => m[1]);
  assert.deepEqual(parentImports, ['./parts/boss-bounty/table.js', './parts/boss-bounty/hooks.js']);
});

test('parent re-exports exactly 5 named exports and default hook object', () => {
  assert.deepEqual(Object.keys(mod).sort(), ['bountyFor', 'bountyTier', 'default', 'init', 'onEvent', 'snapshot']);
  assert.equal(typeof bountyTier, 'function');
  assert.equal(typeof bountyFor, 'function');
  assert.equal(typeof init, 'function');
  assert.equal(typeof snapshot, 'function');
  assert.equal(typeof onEvent, 'function');
  const def = feature;
  assert.deepEqual(Object.keys(def), ['id', 'on', 'init', 'snapshot', 'onEvent']);
  assert.equal(def.id, 'boss-bounty');
  assert.equal(def.on, true);
  assert.equal(def.init, init);
  assert.equal(def.snapshot, snapshot);
  assert.equal(def.onEvent, onEvent);
});

test('tier table thresholds and orb sets unchanged', () => {
  assert.deepEqual(bountyFor(1), { tier: 0, expMul: 2, orbs: ['e', 'e'] });
  assert.deepEqual(bountyFor(29), { tier: 0, expMul: 2, orbs: ['e', 'e'] });
  assert.deepEqual(bountyFor(30), { tier: 1, expMul: 3, orbs: ['rare-candy', 'x'] });
  assert.deepEqual(bountyFor(59), { tier: 1, expMul: 3, orbs: ['rare-candy', 'x'] });
  assert.deepEqual(bountyFor(60), { tier: 2, expMul: 4, orbs: ['rare-candy', 'e', 'e'] });
  assert.deepEqual(bountyFor(100), { tier: 2, expMul: 4, orbs: ['rare-candy', 'e', 'e'] });
  assert.equal(bountyTier(NaN).tier, 2);
  assert.equal(bountyTier(0).tier, 0);
});

// Compact copy of the pre-split reward/snapshot logic used as behavioural oracle.
const L_TIERS = [
  { tier: 0, maxLvl: 29, expMul: 2, orbs: ['e', 'e'] },
  { tier: 1, maxLvl: 59, expMul: 3, orbs: ['rare-candy', 'x'] },
  { tier: 2, maxLvl: 100, expMul: 4, orbs: ['rare-candy', 'e', 'e'] },
];
const L_STATE = new WeakMap();
const lClamp = l => (!Number.isFinite(l) ? 60 : Math.floor(l) < 1 ? 1 : Math.floor(l) > 100 ? 100 : Math.floor(l));
const lTier = lvl => {
  const L = lClamp(lvl);
  for (const t of L_TIERS) if (L <= t.maxLvl) return t;
  return L_TIERS[L_TIERS.length - 1];
};
const lCoord = (a, b, c) => (Number.isFinite(a) ? a : Number.isFinite(b) ? b : Number.isFinite(c) ? c : 0);
function legacyEvent(world, ev) {
  if (ev.k !== 'ko' || ev.b !== 1 || !Number.isInteger(ev.by) || ev.by <= 0 || ev.by === ev.id) return;
  if (world.over || world.mode === 'br') return;
  const boss = world.players.get(ev.id);
  const killer = world.players.get(ev.by);
  if (!killer || killer.wild || killer.npc || killer.bot || killer.dead) return;
  if (!Number.isFinite(killer.x) || !Number.isFinite(killer.y)) return;
  let st = L_STATE.get(world);
  if (!st) L_STATE.set(world, (st = { seen: new Set(), rows: new Map(), n: 0, last: null }));
  const key = String(ev.id) + ':' + String(ev.by);
  if (st.seen.has(key)) return;
  st.seen.add(key);
  const tier = lTier(boss && Number.isFinite(boss.lvl) ? boss.lvl : 60);
  const chunk = typeof world.lvlChunk === 'function' ? world.lvlChunk(killer) : 50;
  const base = Number.isFinite(chunk) && chunk > 0 ? chunk : 50;
  const exp = Math.max(0, Math.round(base * tier.expMul));
  if (exp > 0 && typeof world.gain === 'function') world.gain(killer, exp);
  const bx = lCoord(ev.x, boss ? boss.x : undefined, killer.x);
  const by = lCoord(ev.y, boss ? boss.y : undefined, killer.y);
  tier.orbs.forEach((kind, i) => {
    const even = i % 2 === 0;
    const x = bx + (even ? 22 : -22) * (i + 1);
    const y = by + (even ? -10 : 12);
    if (typeof world.spawnOrb === 'function') world.spawnOrb(kind, x, y);
  });
  let row = st.rows.get(String(killer.id));
  if (!row) st.rows.set(String(killer.id), (row = { count: 0, lastTier: -1, lastT: 0 }));
  row.count++;
  row.lastTier = tier.tier;
  row.lastT = Number.isFinite(world.time) ? world.time : 0;
  st.n++;
  st.last = { tier: tier.tier, exp };
  const name = (boss && boss.sp && world.d && world.d.species[boss.sp] && world.d.species[boss.sp].n) || 'legendary';
  const kname = killer.name || 'A trainer';
  if (Array.isArray(world.fx)) {
    world.fx.push({
      k: 'txt',
      id: killer.id,
      x: Math.round(killer.x),
      y: Math.round(killer.y),
      s: `Boss bounty tier ${tier.tier + 1}: +${exp} EXP, ${tier.orbs.length} orb(s).`,
    });
    world.fx.push({
      k: 'feed',
      s: `${kname} claimed the ${name} bounty.`,
      x: Math.round(bx),
      y: Math.round(by),
      boss: 1,
    });
  }
}
function legacySnapshot(world) {
  const st = L_STATE.get(world);
  if (!st || (st.n === 0 && st.rows.size === 0)) return undefined;
  const ps = [...world.players.values()].filter(q => q && !q.wild && !q.npc && !q.bot && !q.dead && q.id !== undefined && q.id !== null);
  ps.sort((a, b) => (typeof a.id === 'number' && typeof b.id === 'number' ? a.id - b.id : String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0));
  const p = {};
  let kept = 0;
  for (let i = 0; i < ps.length && kept < 8; i++) {
    const row = st.rows.get(String(ps[i].id));
    if (!row) continue;
    p[String(ps[i].id)] = [row.count | 0, row.lastTier, Math.round(row.lastT * 10) / 10];
    kept++;
  }
  return { n: st.n | 0, p };
}

function fixture(lvl) {
  const players = new Map();
  const boss = { id: 1, sp: 'mewtwo', lvl, x: 120.4, y: 80.6 };
  const killer = { id: 2, name: 'Red', x: 100.2, y: 50.4 };
  players.set(1, boss);
  players.set(2, killer);
  const world = {
    players,
    d: { species: { mewtwo: { n: 'Mewtwo' } } },
    fx: [],
    time: 12.34,
    gains: [],
    orbs: [],
    gain(p, exp) {
      this.gains.push([p.id, exp]);
    },
    spawnOrb(kind, x, y) {
      this.orbs.push([kind, x, y]);
    },
  };
  return { world, boss, killer };
}

for (const [lvl, tier, exp] of [
  [10, 0, 100],
  [45, 1, 150],
  [80, 2, 200],
]) {
  test(`ko event payout/fx/snapshot matches legacy for boss lvl ${lvl} (tier ${tier})`, () => {
    const { world, boss } = fixture(lvl);
    const legacy = fixture(lvl).world;
    assert.equal(snapshot(world), undefined);
    init(world);
    assert.equal(snapshot(world), undefined);
    const ev = { k: 'ko', b: 1, id: 1, by: 2 };
    onEvent(world, ev);
    legacyEvent(legacy, ev);
    assert.deepEqual(world.gains, legacy.gains);
    assert.deepEqual(world.orbs, legacy.orbs);
    assert.deepEqual(world.fx, legacy.fx);
    const snap = snapshot(world);
    assert.deepEqual(snap, legacySnapshot(legacy));
    assert.equal(snap.n, 1);
    assert.deepEqual(snap.p['2'], [1, tier, 12.3]);
    assert.equal(world.gains[0][1], exp);
    assert.equal(boss.lvl, lvl);
    onEvent(world, ev);
    legacyEvent(legacy, ev);
    assert.equal(world.gains.length, 1);
    assert.equal(snapshot(world).n, 1);
  });
}

test('rejected events and row cap/rounding unchanged', () => {
  const { world } = fixture(20);
  init(world);
  onEvent(world, { k: 'ko', b: 0, id: 1, by: 2 });
  onEvent(world, { k: 'hit', b: 1, id: 1, by: 2 });
  onEvent(world, { k: 'ko', b: 1, id: 1, by: 1 });
  world.over = true;
  onEvent(world, { k: 'ko', b: 1, id: 1, by: 2 });
  world.over = false;
  world.mode = 'br';
  onEvent(world, { k: 'ko', b: 1, id: 1, by: 2 });
  assert.equal(snapshot(world), undefined);

  const big = fixture(80);
  for (let i = 0; i < 10; i++) {
    const id = 10 + i;
    big.world.players.set(id, { id, name: 'T' + i, x: 10, y: 20 });
  }
  init(big.world);
  for (let i = 0; i < 10; i++) {
    onEvent(big.world, { k: 'ko', b: 1, id: 1, by: 10 + i, x: 5, y: 6 });
    legacyEvent(big.world, { k: 'ko', b: 1, id: 1, by: 10 + i, x: 5, y: 6 });
  }
  onEvent(big.world, { k: 'ko', b: 1, id: 1, by: 2 });
  legacyEvent(big.world, { k: 'ko', b: 1, id: 1, by: 2 });
  const snap = snapshot(big.world);
  assert.deepEqual(snap, legacySnapshot(big.world));
  assert.equal(Object.keys(snap.p).length, 8);
  assert.deepEqual(snap.p['10'], [1, 2, 12.3]);
  assert.equal(snap.p['17'], undefined, 'killer beyond rowCap omitted');
  assert.equal(snap.n, 11);
});
