import test from 'node:test';
import assert from 'node:assert/strict';
import vigour, { VIGOUR, STRAINS, hash32, init, playerTick, onEvent, input, snapshot } from '../shared/features/training-vigour.js';
import client, { STRAIN_COLORS } from '../public/js/features/training-vigour.js';
import { COLORS } from '../public/js/tokens.js';

function findSeed(pred, max = 400000) {
  for (let s = 1; s <= max; s++) if (pred(s)) return s;
  throw new Error('seed not found');
}

function mkWorld(seed) {
  const world = {
    seed,
    players: new Map(),
    fx: [],
    gains: [],
    bonds: [],
    randCalls: 0,
    lvlChunk: () => 10,
    gain(p, amt) {
      world.gains.push([p.id, amt]);
    },
    gainBond(p, amt) {
      world.bonds.push([p.id, amt]);
    },
    rand() {
      world.randCalls++;
      return 0;
    },
  };
  init(world);
  return world;
}

function human(id, x = 0, y = 0, party = []) {
  return { id, name: 'P' + id, x, y, party, dead: false };
}

const hitKo = { k: 'ko', wild: true, by: 1, sp: 7 };
const hitSeed = () => findSeed(s => hash32(s, 'vigour', 1, 7, 0) % VIGOUR.odds === 0);
const hitSpreadSeed = () => findSeed(s => hash32(s, 'vigour', 1, 7, 0) % VIGOUR.odds === 0 && hash32(s, 'spread', 1, 1) % VIGOUR.spreadOdds === 0);

test('VIGOUR and STRAINS are frozen with deterministic band windows', () => {
  assert.equal(Object.isFrozen(VIGOUR), true);
  assert.equal(VIGOUR.odds, 1024);
  assert.equal(VIGOUR.spreadOdds, 3);
  assert.equal(VIGOUR.capBands, 4);
  assert.equal(Object.isFrozen(STRAINS), true);
  assert.deepEqual(
    STRAINS.map(s => [s.id, s.bands]),
    [
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 1],
    ],
  );
  for (const row of STRAINS) assert.equal(row.bands, (row.id % 4) + 1);
  assert.equal(hash32(7, 'vigour', 1, 7, 0), hash32(7, 'vigour', 1, 7, 0));
  assert.notEqual(hash32(7, 'vigour', 1, 7, 0), hash32(7, 'vigour', 1, 7, 1));
  const h = hash32('a', 1, 'b');
  assert.ok(h >= 0 && h <= 0xffffffff);
  assert.equal(vigour.id, 'training-vigour');
  assert.equal(vigour.on, true);
});

test('infection roll is private-hash rare, deterministic and never draws world.rand', () => {
  const seed = hitSeed();
  const missSeed = findSeed(s => hash32(s, 'vigour', 1, 7, 0) % VIGOUR.odds !== 0);

  const missWorld = mkWorld(missSeed);
  missWorld.players.set(1, human(1));
  onEvent(missWorld, hitKo);
  assert.equal(missWorld.randCalls, 0);
  assert.equal(snapshot(missWorld), undefined);
  assert.equal(missWorld.gains.length, 0);

  const world = mkWorld(seed);
  world.players.set(1, human(1));
  onEvent(world, hitKo);
  const frag = snapshot(world);
  const h = hash32(seed, 'vigour', 1, 7, 0);
  const strain = ((h >>> 12) % STRAINS.length) + 1;
  const left = (strain % 4) + 1;
  assert.deepEqual(frag.p['1'][0], strain);
  assert.deepEqual(frag.p['1'][1], left);
  assert.deepEqual(frag.p['1'][2], [[4, strain, left, 0]]);
  assert.ok(world.fx.some(f => f.k === 'txt' && f.id === 1 && /Vigour spark/.test(f.s)));
  assert.equal(world.randCalls, 0);
  // A second KO does not reroll or replace the existing entry.
  const seq = world.fx.length;
  onEvent(world, hitKo);
  assert.equal(snapshot(world).p['1'][0], strain);
  assert.ok(world.fx.length >= seq);
});

test('spread only fires on the 1/3 hash roll and skips giver and distant players', () => {
  const seed = hitSpreadSeed();
  const world = mkWorld(seed);
  const p = human(1, 100, 100, [{ sp: 1 }, { sp: 2 }]);
  const near = human(2, 150, 100);
  const far = human(3, 400, 100);
  world.players.set(1, p);
  world.players.set(2, near);
  world.players.set(3, far);
  onEvent(world, hitKo, 0);
  const frag = snapshot(world);
  const strain = frag.p['1'][0];
  const left = frag.p['1'][1];
  assert.deepEqual(
    frag.p['1'][2].map(r => r[0]),
    [0, 1, 4],
  );
  assert.deepEqual(frag.p['2'], [strain, left, [[4, strain, left, 0]]]);
  assert.equal(frag.p['3'], undefined);
  assert.equal(world.randCalls, 0);

  const noSpreadSeed = findSeed(s => hash32(s, 'vigour', 1, 7, 0) % VIGOUR.odds === 0 && hash32(s, 'spread', 1, 1) % VIGOUR.spreadOdds !== 0);
  const w2 = mkWorld(noSpreadSeed);
  w2.players.set(1, human(1, 100, 100, [{ sp: 1 }, { sp: 2 }]));
  w2.players.set(2, human(2, 150, 100));
  onEvent(w2, hitKo);
  const f2 = snapshot(w2);
  assert.deepEqual(
    f2.p['1'][2].map(r => r[0]),
    [4],
  );
  assert.equal(f2.p['2'], undefined);
});

test('spread caps at four targets', () => {
  const seed = hitSpreadSeed();
  const world = mkWorld(seed);
  const party = [{ sp: 1 }, { sp: 2 }, { sp: 3 }, { sp: 4 }, { sp: 5 }, { sp: 6 }];
  world.players.set(1, human(1, 100, 100, party));
  world.players.set(2, human(2, 140, 100));
  world.players.set(3, human(3, 150, 100));
  onEvent(world, hitKo);
  const frag = snapshot(world);
  const spreadTxt = world.fx.filter(f => f.k === 'txt' && /passes on/.test(f.s));
  assert.equal(spreadTxt.length, 4);
  assert.equal(frag.p['2'], undefined);
  assert.equal(frag.p['3'], undefined);
  assert.deepEqual(
    frag.p['1'][2].map(r => r[0]),
    [0, 1, 2, 3, 4],
  );
});

test('walking decays bands, jumps over 800 px are ignored, and curing blocks reinfection', () => {
  const seed = findSeed(s => hash32(s, 'vigour', 1, 7, 0) % VIGOUR.odds === 0 && hash32(s, 'spread', 1, 1) % VIGOUR.spreadOdds !== 0);
  const world = mkWorld(seed);
  const p = human(1, 0, 0);
  world.players.set(1, p);
  onEvent(world, hitKo);
  const strain = snapshot(world).p['1'][0];
  let left = snapshot(world).p['1'][1];
  assert.equal(left, (strain % 4) + 1);

  p.x = 100;
  playerTick(world, p, 0.1);
  assert.equal(snapshot(world).p['1'][1], left);

  p.x = 2000;
  playerTick(world, p, 0.1);
  assert.equal(snapshot(world).p['1'][1], left, 'jump ignored');

  p.x = 2100;
  playerTick(world, p, 0.1);
  assert.equal(snapshot(world).p['1'][1], left);
  p.x = 2200;
  playerTick(world, p, 0.1);
  assert.equal(snapshot(world).p['1'][1], left - 1);
  left -= 1;

  let guard = 0;
  while (left > 0 && guard++ < 40) {
    p.x += 100;
    playerTick(world, p, 0.1);
    left = snapshot(world).p['1'][1];
  }
  assert.equal(left, 0);
  const closed = world.fx.filter(f => f.k === 'txt' && /window closed/.test(f.s));
  assert.equal(closed.length, 1);
  const frag = snapshot(world);
  assert.deepEqual(frag.p['1'][0], 0);
  assert.deepEqual(frag.p['1'][1], 0);
  assert.deepEqual(frag.p['1'][2], [[4, strain, 0, 1]]);

  // Extra walking after curing pushes no more close messages.
  for (let i = 0; i < 10; i++) {
    p.x += 100;
    playerTick(world, p, 0.1);
  }
  assert.equal(world.fx.filter(f => f.k === 'txt' && /window closed/.test(f.s)).length, 1);

  // Cured creatures cannot be reinfected, and earn no bonus.
  world.gains.length = 0;
  world.bonds.length = 0;
  onEvent(world, hitKo);
  const after = snapshot(world);
  assert.deepEqual(after.p['1'][2], [[4, strain, 0, 1]]);
  assert.equal(world.gains.length, 0);
  assert.equal(world.bonds.length, 0);
  assert.equal(world.randCalls, 0);
});

test('active vigour adds an EXP bonus chunk and +1 bond once per KO and bondGain event', () => {
  const world = mkWorld(hitSeed());
  const p = human(1);
  world.players.set(1, p);
  onEvent(world, hitKo);
  assert.deepEqual(world.gains, [[1, 5]]);
  assert.deepEqual(world.bonds, [[1, 1]]);

  world.gains.length = 0;
  world.bonds.length = 0;
  onEvent(world, hitKo);
  assert.deepEqual(world.gains, [[1, 5]]);
  assert.deepEqual(world.bonds, [[1, 1]]);

  world.gains.length = 0;
  world.bonds.length = 0;
  onEvent(world, { k: 'bondGain', id: 1, v: 2 });
  assert.deepEqual(world.bonds, [[1, 1]]);
  assert.deepEqual(world.gains, []);

  world.lvlChunk = undefined;
  onEvent(world, hitKo);
  assert.deepEqual(world.gains, [[1, 2]]);

  const bot = { id: 9, bot: true, x: 0, y: 0, party: [] };
  world.players.set(9, bot);
  world.gains.length = 0;
  world.bonds.length = 0;
  onEvent(world, { k: 'ko', wild: true, by: 9, sp: 7 });
  assert.equal(world.gains.length, 0);
  assert.equal(world.bonds.length, 0);
  assert.equal(world.randCalls, 0);
});

test('snapshot shape, caps, 1 KB bound and undefined cases', () => {
  const empty = mkWorld(1);
  empty.players.set(1, human(1));
  assert.equal(snapshot(empty), undefined);
  assert.equal(snapshot(empty, human(1)), undefined);

  const world = mkWorld(hitSpreadSeed());
  const p = human(1, 0, 0, [{ sp: 1 }, { sp: 2 }]);
  world.players.set(1, p);
  onEvent(world, hitKo);
  const frag = snapshot(world);
  assert.ok(frag && typeof frag === 'object' && frag.p && typeof frag.p === 'object');
  const row = frag.p['1'];
  assert.ok(Array.isArray(row) && row.length === 3);
  assert.ok(Array.isArray(row[2]));
  for (const e of row[2]) {
    assert.ok(Array.isArray(e) && e.length === 4);
    assert.ok(e[0] >= 0 && e[0] <= 4);
    assert.ok(e[1] >= 1 && e[1] <= 15);
    assert.ok(e[2] >= 0 && e[2] <= 4);
    assert.ok(e[3] === 0 || e[3] === 1);
  }
  assert.equal(snapshot(world, human(2)), undefined);
  assert.ok(JSON.stringify(frag).length <= 1024);

  const many = mkWorld(hitSpreadSeed());
  for (let id = 1; id <= 7; id++) many.players.set(id, human(id, id * 10, 0));
  onEvent(many, { k: 'ko', wild: true, by: 1, sp: 7 });
  const mf = snapshot(many);
  for (const id of Object.keys(mf.p)) assert.ok(Number(id) >= 1 && Number(id) <= 4);
});

test('input ignores every op silently and hooks survive null inputs', () => {
  assert.doesNotThrow(() => {
    input(null, null, null);
    input(mkWorld(1), human(1), { f: 'training-vigour', op: 'use' });
    init(null);
    playerTick(null, null, 0);
    assert.equal(snapshot(null), undefined);
    onEvent(null, null);
  });
  assert.deepEqual(vigour.input(mkWorld(1), human(1), {}), false);
});

test('client draws a pulsing aura and renders the dock panel with dot, pips and cured tick', () => {
  const mkEl = tag => {
    const el = {
      tagName: String(tag).toUpperCase(),
      id: '',
      className: '',
      style: {},
      dataset: {},
      children: [],
      parentNode: null,
      title: '',
      _text: '',
      get firstChild() {
        return this.children[0] || null;
      },
      get textContent() {
        if (this._text) return this._text;
        return this.children.map(c => c.textContent).join(' ');
      },
      set textContent(v) {
        this._text = String(v);
        this.children.length = 0;
      },
      appendChild(c) {
        c.parentNode = this;
        this.children.push(c);
        return c;
      },
      removeChild(c) {
        const i = this.children.indexOf(c);
        if (i >= 0) this.children.splice(i, 1);
        c.parentNode = null;
        return c;
      },
    };
    return el;
  };
  const hud = mkEl('div');
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement: mkEl,
    getElementById: id => (id === 'hud' ? hud : null),
  };
  try {
    const state = {
      id: 1,
      now: 1000,
      f: {
        'training-vigour': {
          p: {
            1: [
              2,
              2,
              [
                [0, 1, 2, 0],
                [4, 2, 2, 0],
              ],
            ],
          },
        },
      },
      snap: { p: { 1: { x: 40, y: 50 } } },
    };
    client.onSnapshot(state, state.f);
    const ctx = {
      arcs: [],
      save() {},
      restore() {},
      beginPath() {},
      arc(x, y, r) {
        this.arcs.push([x, y, r]);
      },
      stroke() {},
    };
    client.drawWorld(ctx, null, state);
    assert.equal(ctx.arcs.length, 1);
    assert.equal(ctx.arcs[0][0], 40);
    assert.equal(ctx.arcs[0][1], 50);
    assert.ok(ctx.arcs[0][2] >= 18 && ctx.arcs[0][2] <= 24);
    assert.ok(Object.values(COLORS).includes(ctx.strokeStyle));
    const before = ctx.arcs.length;
    client.drawWorld(ctx, null, { ...state, menu: true });
    client.drawWorld(ctx, null, { ...state, replay: true });
    assert.equal(ctx.arcs.length, before);

    const root = client.panel(state);
    assert.equal(root.id, 'feat-training-vigour');
    assert.equal(root.parentNode, hud);
    assert.match(root.textContent, /Training Vigour/);
    assert.match(root.textContent, /Walk to spend vigour bands; KO wild partners to spark it\./);
    assert.match(root.textContent, /\u25cf\u25cf\u25cb\u25cb/);
    const dot = root.children[1].children[0].children[0];
    assert.equal(dot.className, 'tv-dot');
    assert.ok(STRAIN_COLORS.includes(dot.style.background));

    state.f['training-vigour'].p['1'][2].push([4, 2, 0, 1]);
    state.f['training-vigour'].p['1'][0] = 0;
    state.f['training-vigour'].p['1'][1] = 0;
    client.panel(state);
    assert.match(root.textContent, /\u2713 cured S2/);
    assert.equal(root.style.display, 'flex');

    client.panel({ id: 1, f: { 'training-vigour': { p: {} } } });
    assert.equal(root.style.display, 'none');
    assert.equal(client.panel(null), null);
    client.drawWorld(null, null, null);
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});
