import test from 'node:test';
import assert from 'node:assert/strict';
import shared, { sheetFor, suggestPicks, RANGE } from '../shared/features/matchup-sheet.js';
import client from '../public/js/features/matchup-sheet.js';

const TYPES = {
  fire: { grass: 2, water: 0.5, fire: 0.5, rock: 0.5 },
  water: { fire: 2, grass: 0.5, water: 0.5, rock: 2 },
  grass: { water: 2, fire: 0.5, grass: 0.5, rock: 2 },
  electric: { water: 2, grass: 0.5, electric: 0.5 },
  rock: { fire: 2, flying: 2 },
  flying: { grass: 2, electric: 0.5 },
  dragon: { water: 0.5, fire: 0.5 },
};

function makeWorld(players) {
  const moves = { flame: { type: 'fire', power: 40 }, aqua: { type: 'water', power: 40 }, zap: { type: 'electric', power: 40 } };
  return { d: { types: TYPES, moves, species: {} }, players: new Map(players.map(p => [p.id, p])), fx: [] };
}

function fixture() {
  const me = {
    id: 'me',
    x: 0,
    y: 0,
    lvl: 20,
    party: [
      { id: 'a', sp: { types: ['fire'], spe: 65 }, moves: ['flame'] },
      { id: 'b', sp: { types: ['water'], spe: 40 }, moves: ['aqua'] },
      { id: 'c', sp: { types: ['grass'], spe: 45 }, moves: ['flame'] },
    ],
  };
  const trainer = {
    id: 't1',
    name: 'Brock',
    x: 100,
    y: 0,
    npc: true,
    party: [{ sp: { types: ['grass', 'rock'] } }, { sp: { types: ['water'] } }],
  };
  const boss = { id: 'b1', name: 'Boss', x: 800, y: 0, boss: true, sp: { types: ['dragon'] } };
  const wild = { id: 'w1', x: 20, y: 0, wild: true, sp: { types: ['fire'] } };
  return { world: makeWorld([me, trainer, boss, wild]), me, trainer, boss, wild };
}

test('sheetFor resolves explicit target, nearest fallback and range', () => {
  const { world, me, trainer } = fixture();
  assert.equal(RANGE, 520);
  const s = sheetFor(world, me, 't1');
  assert.equal(s.qid, 't1');
  assert.deepEqual(s.t, ['grass', 'rock', 'water']);
  const near = sheetFor(world, me);
  assert.equal(near.qid, 't1', 'real player picks nearby trainer, not wild');
  assert.equal(sheetFor(world, me, 'missing'), null);
  assert.equal(sheetFor(world, me, 'w1').qid, 'w1');
  const farMe = { ...me, x: 5000, y: 5000 };
  world.players.set('me', farMe);
  assert.equal(sheetFor(world, farMe), null);
  assert.equal(sheetFor(world, farMe, 't1').qid, 't1');
  assert.equal(sheetFor(null, me, 't1'), null);
});

test('sheetFor scores with typeMul, attacker and weakness counts', () => {
  const { world, me, trainer } = fixture();
  trainer.party = [{ sp: { types: ['grass'] } }, { sp: { types: ['water'] } }];
  const s = sheetFor(world, me, 't1');
  assert.deepEqual(s.t, ['grass', 'water']);
  const row = Object.fromEntries(s.rows.map(r => [r[0], r]));
  // a: fire vs grass/water -> best 2x, hits grass only (1), water resists fire and fires back? water vs fire = 2x => weak 1
  assert.equal(row.a[2], 1);
  assert.equal(row.a[3], 1);
  // b: water move vs water slot is 0.5, water hits grass? grass resists water; foe water hits water 0.5, grass 2x => weak 1
  assert.equal(row.b[2], 0);
  assert.equal(row.b[3], 1);
  // c: grass+fire moves; fire hits grass 2x, grass hits water 2x => both slots hit
  assert.equal(row.c[2], 2);
  // sort desc then pid asc and deterministic
  for (let i = 1; i < s.rows.length; i++) {
    assert.ok(s.rows[i - 1][1] > s.rows[i][1] || (s.rows[i - 1][1] === s.rows[i][1] && String(s.rows[i - 1][0]) < String(s.rows[i][0])));
  }
  assert.deepEqual(sheetFor(world, me, 't1'), s);
});

test('sheetFor tie-break, cap 6 and zero RNG reliance', () => {
  const world = makeWorld([]);
  let randCalls = 0;
  Object.defineProperty(world, 'rand', {
    get() {
      randCalls++;
      throw new Error('rng');
    },
  });
  const foe = { id: 'f', x: 10, y: 0, npc: true, party: [{ sp: { types: ['grass'] } }] };
  const maker = party => ({ id: 'me', x: 0, y: 0, lvl: 10, party });
  const tieParty = [
    { id: 'z', sp: { types: ['fire'], spe: 50 } },
    { id: 'm', sp: { types: ['fire'], spe: 50 } },
  ];
  for (const m of tieParty) m.lvl = 10;
  const me = maker(tieParty);
  world.players = new Map([
    ['me', me],
    ['f', foe],
  ]);
  const s = sheetFor(world, me, 'f');
  assert.deepEqual(
    s.rows.map(r => r[0]),
    ['m', 'z'],
  );
  const many = [];
  for (let i = 0; i < 9; i++) many.push({ id: 'p' + i, lvl: 10, sp: { types: ['fire'], spe: 10 + i } });
  const big = maker(many);
  world.players = new Map([
    ['me', big],
    ['f', foe],
  ]);
  const s2 = sheetFor(world, big, 'f');
  assert.equal(s2.rows.length, 6);
  assert.ok(s2.picks.length <= 6);
  assert.equal(randCalls, 0);
});

test('suggestPicks penalises duplicate types and allows one legendary', () => {
  const picks = suggestPicks(
    [
      { pid: 'x', score: 100, types: ['fire'] },
      { pid: 'y', score: 90, types: ['fire'] },
      { pid: 'z', score: 60, types: ['water'] },
    ],
    ['grass'],
    3,
  );
  assert.deepEqual(picks, ['x', 'z', 'y']);
  const legends = suggestPicks(
    [
      { pid: 'l1', score: 200, types: ['dragon'], legend: true },
      { pid: 'l2', score: 190, types: ['dragon'], legend: true },
      { pid: 'n1', score: 10, types: ['normal'] },
    ],
    [],
    3,
  );
  assert.deepEqual(legends, ['l1', 'n1']);
  assert.deepEqual(suggestPicks([{ pid: 'a', score: 1, types: [] }], [], 0), []);
  assert.deepEqual(suggestPicks(null, null), []);
});

test('input guards, open/close snapshot shape and fx txt', () => {
  const { world, me } = fixture();
  const intruder = { id: 'me', x: 0, y: 0, party: me.party };
  shared.input(world, intruder, { op: 'open', id: 't1' });
  assert.equal(shared.snapshot(world, me), undefined);
  assert.equal(world.fx.length, 0);
  shared.input(world, me, { op: 'bogus', id: 't1' });
  assert.equal(shared.snapshot(world, me), undefined);
  shared.input(world, me, { op: 'open', id: 't1' });
  assert.equal(world.fx.length, 1);
  assert.deepEqual(world.fx[0], { k: 'txt', id: 'me', s: 'Matchup: Brock' });
  const snap = shared.snapshot(world, me);
  assert.deepEqual(Object.keys(snap).sort(), ['id', 'picks', 'rows', 't']);
  assert.equal(snap.id, 't1');
  assert.ok(snap.t.length <= 4 && snap.rows.length <= 6 && snap.picks.length <= 6);
  assert.ok(JSON.stringify(snap).length < 1024);
  assert.equal(shared.snapshot(world, null), undefined);
  shared.input(world, me, { op: 'close' });
  assert.equal(shared.snapshot(world, me), undefined);
  assert.doesNotThrow(() => shared.input(world, me, null));
  assert.doesNotThrow(() => shared.input(null, me, { op: 'open' }));
  shared.init(world);
  assert.equal(snap.t.length, 3);
});

function stubDom() {
  function mk(tag) {
    const node = {
      tagName: tag.toUpperCase(),
      id: '',
      className: '',
      style: {},
      children: [],
      listeners: {},
      _text: '',
      parent: null,
      appendChild(c) {
        this.children.push(c);
        c.parent = this;
        return c;
      },
      addEventListener(t, fn) {
        (this.listeners[t] ||= []).push(fn);
      },
      click() {
        for (const fn of this.listeners.click || []) fn({});
      },
      all() {
        return [this, ...this.children.flatMap(c => c.all())];
      },
      get textContent() {
        return this._text;
      },
      set textContent(v) {
        this._text = String(v);
        this.children.length = 0;
      },
    };
    return node;
  }
  const hud = mk('div');
  hud.id = 'hud';
  function find(n, id) {
    if (n.id === id) return n;
    for (const c of n.children) {
      const r = find(c, id);
      if (r) return r;
    }
    return null;
  }
  return { createElement: mk, getElementById: id => (id === 'hud' ? hud : find(hud, id)) };
}

test('client panel memoises DOM and sends open/close payloads', () => {
  const sent = [];
  const base = {
    me: { id: 'me', x: 0, y: 0 },
    snap: {
      p: [
        { id: 'me', x: 0, y: 0 },
        { id: 't1', x: 100, y: 0, npc: true },
        { id: 'b1', x: 480, y: 0, boss: true },
      ],
    },
    f: {},
    now: 1000,
    send: p => sent.push(p),
  };
  globalThis.document = stubDom();
  try {
    client.onSnapshot(base, null);
    client.panel(base);
    const doc = globalThis.document;
    const hud = doc.getElementById('hud');
    const root = doc.getElementById('feat-matchup-sheet');
    assert.ok(root && root.parent === hud);
    assert.equal(root.style.position, undefined);
    assert.equal(root.style.cssText.includes('position:fixed'), false);
    const before = root.children.length;
    client.panel(base);
    assert.equal(root.children.length, before, 'memoised DOM not duplicated');
    const buttons = root.all().filter(n => n.tagName === 'BUTTON');
    const scout = buttons.find(b => b.textContent === 'Scout');
    assert.ok(scout);
    assert.equal(buttons.filter(b => b.textContent.startsWith('Scout ')).length, 2);
    scout.click();
    assert.deepEqual(sent[0], { f: 'matchup-sheet', op: 'open', id: 't1' });

    const open = {
      ...base,
      f: {
        'matchup-sheet': {
          id: 't1',
          t: ['rock', 'ground'],
          rows: [
            ['a', 200, 2, 0],
            ['b', 120, 1, 2],
          ],
          picks: ['a', 'b'],
        },
      },
      now: 1100,
    };
    client.panel(open);
    const text = root
      .all()
      .map(n => n.textContent)
      .join(' ');
    assert.ok(text.includes('rock/ground'));
    assert.ok(text.includes('2/2 super-effective'));
    assert.ok(text.includes('At risk: b(2)'));
    assert.ok(text.includes('Picks: a, b'));

    const close = root.all().find(n => n.tagName === 'BUTTON' && n.textContent === 'Close');
    close.click();
    assert.deepEqual(sent[sent.length - 1], { f: 'matchup-sheet', op: 'close' });

    // external snapshot marks sheet open; moving out of range sends close
    client.onSnapshot(open, null);
    const away = {
      ...base,
      snap: {
        p: [
          { id: 'me', x: 0, y: 0 },
          { id: 't1', x: 3000, y: 0, npc: true },
        ],
      },
      f: {},
      now: 1200,
    };
    client.onSnapshot(away, null);
    assert.deepEqual(sent[sent.length - 1], { f: 'matchup-sheet', op: 'close' });

    // nearest target changes while open -> refresh with new id
    sent.length = 0;
    client.onSnapshot(base, null);
    scout.click();
    const moved = {
      ...base,
      snap: {
        p: [
          { id: 'me', x: 0, y: 0 },
          { id: 't1', x: 1500, y: 0, npc: true },
          { id: 'b1', x: 50, y: 0, boss: true },
        ],
      },
      now: 1300,
    };
    client.onSnapshot(moved, null);
    assert.deepEqual(sent[sent.length - 1], { f: 'matchup-sheet', op: 'open', id: 'b1' });

    // tolerates null me / missing f
    assert.doesNotThrow(() => client.panel({ ...base, me: null, f: undefined }));
    assert.doesNotThrow(() => client.onSnapshot(null, null));
    assert.doesNotThrow(() => client.panel(null));
  } finally {
    delete globalThis.document;
  }
});
