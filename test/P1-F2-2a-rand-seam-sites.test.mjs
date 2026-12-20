import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { init as initLedger, input, ledgerOf, snapshot } from '../shared/features/roll-ledger.js';

const TAGS = new Set(['combat', 'award', 'ai', 'spawn', 'world', 'progress']);
const OWNED = {
  'combat-cast.js': { consumer: 'combat-cast', labels: ['status', 'multi-hit', 'spawn', 'zone'], count: 5 },
  'combat-hit.js': { consumer: 'combat-hit', labels: ['accuracy', 'crit', 'damage-roll', 'status', 'secondary'], count: 8 },
  'combat-reward.js': { consumer: 'combat-reward', labels: ['drop', 'award'], count: 2 },
  'ai-spawn.js': { consumer: 'ai-spawn', labels: ['spawn'], count: 18 },
  'ai-behave.js': { consumer: 'ai-behave', labels: ['ai'], count: 10 },
  'movement.js': { consumer: 'movement', labels: ['assist', 'status'], count: 2 },
  'prog-create.js': { consumer: 'prog-create', labels: ['shiny', 'iv', 'nature'], count: 5 },
  'prog-items.js': { consumer: 'prog-items', labels: ['loot'], count: 1 },
};

function source(name) {
  return readFileSync(new URL(`../shared/world/${name}`, import.meta.url), 'utf8');
}

function loadData() {
  const full = new URL('../data/game.json', import.meta.url);
  const fixture = new URL('./fixtures/game.fixture.json', import.meta.url);
  return JSON.parse(readFileSync(existsSync(full) ? full : fixture, 'utf8'));
}

async function makeWorld(seed, extra = {}) {
  const { World } = await import('../shared/sim.js');
  assert.equal(typeof World, 'function');
  return new World(loadData(), {
    seed,
    wilds: 0,
    events: false,
    story: false,
    mapFeatures: false,
    herds: false,
    trainers: false,
    quiet: true,
    ...extra,
  });
}

function rollsIn(text) {
  return [...text.matchAll(/this\.roll\(([^,]+), '([^']+)', '([^']+)'\)/g)].map(m => ({
    label: m[1].startsWith("'") ? m[1].slice(1, -1) : m[1] === 'label' ? 'secondary' : m[1],
    tag: m[2],
    consumer: m[3],
  }));
}

test('owned files route every draw through world.roll with the contract label, stream and consumer', () => {
  for (const [file, spec] of Object.entries(OWNED)) {
    const text = source(file);
    assert.equal(/this\.rand\(\)/.test(text), false, `${file} still calls this.rand()`);
    const rolls = rollsIn(text);
    assert.equal(rolls.length, spec.count, `${file} roll site count`);
    assert.deepEqual([...new Set(rolls.map(r => r.consumer))], [spec.consumer], `${file} consumer`);
    for (const r of rolls) {
      assert.ok(TAGS.has(r.tag), `${file} unknown stream tag ${r.tag}`);
      assert.ok(spec.labels.includes(r.label), `${file} unexpected label ${r.label}`);
    }
    for (const label of spec.labels)
      assert.ok(
        rolls.some(r => r.label === label),
        `${file} misses label ${label}`,
      );
  }
});

test('owned files use the required stream tags per subsystem', () => {
  const tagsByFile = {
    'combat-cast.js': ['combat'],
    'combat-hit.js': ['combat'],
    'combat-reward.js': ['award'],
    'ai-spawn.js': ['ai', 'spawn'],
    'ai-behave.js': ['ai'],
    'movement.js': ['world'],
    'prog-create.js': ['progress'],
    'prog-items.js': ['award'],
  };
  for (const [file, expected] of Object.entries(tagsByFile)) {
    const tags = [...new Set(rollsIn(source(file)).map(r => r.tag))].sort();
    assert.deepEqual(tags, [...expected].sort(), `${file} stream tags`);
  }
  const hit = source('combat-hit.js');
  assert.match(hit, /roll\(m\.ac \|\| \(m\.c === 'status' \? 100 : 0\), 'status'\)/);
});

test('prog-create draws shiny, iv and nature from the progress stream under their labels', async () => {
  const world = await makeWorld(9001);
  initLedger(world);
  const leader = world.addPlayer('P', world.starters[0], {});
  ledgerOf(world).clear();
  const mon = world.makeMon(world.starters[0], 5);
  assert.ok(mon && Array.isArray(mon.iv) && mon.iv.length === 6);
  const l = ledgerOf(world);
  assert.equal(l.counts.iv, 6);
  assert.equal(l.counts.nature, 1);
  for (const row of l.tail()) assert.equal(row.consumer, 'prog-create');
  assert.ok(Number.isInteger(world.rngState().streams.progress));
  ledgerOf(world).clear();
  world.reset(leader, world.starters[0], 5);
  assert.equal(ledgerOf(world).counts.shiny, 1);
  assert.ok(leader);
});

test('ai-spawn tier draws are labeled spawn and isolated on the spawn stream', async () => {
  const world = await makeWorld(9002);
  initLedger(world);
  world.tier();
  const l = ledgerOf(world);
  assert.ok(l.counts.spawn >= 2);
  for (const row of l.tail()) {
    assert.equal(row.consumer, 'ai-spawn');
    assert.equal(row.label, 'spawn');
  }
  assert.ok(Number.isInteger(world.rngState().streams.spawn));
});

test('combat hit records accuracy, crit and damage-roll labels on the combat stream', async () => {
  const world = await makeWorld(9003);
  initLedger(world);
  const a = world.addPlayer('A', world.starters[0], {});
  const q = world.addPlayer('Q', world.starters[0], { wild: true });
  const m = Object.values(world.d.moves).find(mv => mv && mv.c !== 'status' && mv.p > 0);
  assert.ok(m, 'fixture needs a damaging move');
  ledgerOf(world).clear();
  world.hit(a, q, m);
  const l = ledgerOf(world);
  assert.ok(l.counts.accuracy >= 1);
  assert.ok(l.counts.crit >= 1);
  assert.ok(l.counts['damage-roll'] >= 1);
  for (const row of l.tail()) assert.equal(row.consumer, 'combat-hit');
  assert.ok(Number.isInteger(world.rngState().streams.combat));
});

test('combat-reward exp drops record drop and award labels on the award stream', async () => {
  const world = await makeWorld(9004);
  initLedger(world);
  const p = world.addPlayer('P', world.starters[0], {});
  p.exp = 10;
  p.streak = 0;
  p.r = 14;
  p.x = 0;
  p.y = 0;
  ledgerOf(world).clear();
  world.dropExp(p, 1);
  const rows = ledgerOf(world)
    .tail()
    .filter(r => r.consumer === 'combat-reward');
  assert.ok(rows.length >= 2);
  assert.ok(rows.some(r => r.label === 'drop'));
  assert.ok(rows.some(r => r.label === 'award'));
  assert.ok(Number.isInteger(world.rngState().streams.award));
});

test('feed tail names migrated labels and snapshots the ledger only when opted in', async () => {
  const world = await makeWorld(9005, { rollLedger: true });
  initLedger(world);
  world.tier();
  const me = { id: 'p1' };
  input(world, me, { f: 'roll-ledger', op: 'tail' });
  const spawnFeed = world.fx.filter(e => e.consumer === 'roll-ledger' && typeof e.s === 'string').at(-1);
  assert.ok(spawnFeed && spawnFeed.s.startsWith('Rolls: '));
  assert.match(spawnFeed.s, /spawn=/);
  const p = world.makeMon(world.starters[0], 5);
  assert.ok(p);
  input(world, me, { f: 'roll-ledger', op: 'tail' });
  const feed = world.fx.filter(e => e.consumer === 'roll-ledger' && typeof e.s === 'string').at(-1);
  assert.match(feed.s, /iv=/);
  assert.match(feed.s, /nature=/);
  const frag = snapshot(world, me);
  assert.ok(frag && frag.n === ledgerOf(world).n);
  assert.ok(frag.counts.spawn >= 2);

  const plain = await makeWorld(9005);
  initLedger(plain);
  plain.tier();
  assert.equal(snapshot(plain, me), undefined);
});

test('replay reproduces the same rolls and stream states while another subsystem draws do not shift them', async () => {
  const seed = 9006;
  const run = async () => {
    const world = await makeWorld(seed);
    initLedger(world);
    world.tier();
    world.makeMon(world.starters[0], 5);
    const p = world.addPlayer('P', world.starters[0], {});
    p.exp = 10;
    p.streak = 0;
    p.r = 14;
    p.x = 0;
    p.y = 0;
    world.dropExp(p, 1);
    return { world, state: world.rngState(), rows: ledgerOf(world).tail() };
  };
  const a = await run();
  const b = await run();
  assert.deepEqual(a.state, b.state);
  assert.deepEqual(a.rows, b.rows);

  const before = ledgerOf(a.world).n;
  a.world.rand();
  a.world.rand();
  a.world.stream('visual').next();
  a.world.stream('visual').next();
  a.world.stream('ai').next();
  a.world.makeMon(a.world.starters[0], 5);
  b.world.makeMon(b.world.starters[0], 5);
  const ta = ledgerOf(a.world).tail().slice(-8);
  const tb = ledgerOf(b.world).tail().slice(-8);
  assert.equal(ledgerOf(a.world).n, before + 7);
  assert.deepEqual(ta, tb);
  assert.deepEqual(a.world.rngState().streams.progress, b.world.rngState().streams.progress);
  assert.throws(() => initLedger(null));
});
