import test from 'node:test';
import assert from 'node:assert/strict';
import { CODE_PREFIX, CODE_MAX, TEAM_MAX, packLoadout, unpackLoadout, loadoutSummary } from '../shared/team-code.js';
import feat, { loadoutRow } from '../shared/features/loadout-code.js';
import client from '../public/js/features/loadout-code.js';

const data = {
  species: { pikachu: {}, bulbasaur: {}, mewtwo: {} },
  moves: { thunderbolt: {}, 'quick-attack': {}, growl: {}, tackle: {}, 'double-team': {} },
  items: { leftovers: {}, berry: {} },
};

function mkWorld(extra = {}) {
  return {
    d: data,
    players: new Map(),
    fx: [],
    rand: {
      calls: 0,
      next() {
        this.calls++;
        return 0;
      },
    },
    ...extra,
  };
}

function mkPlayer(id, more = {}) {
  return { id, sp: 'pikachu', lvl: 25, moves: ['thunderbolt', 'growl'], item: '', party: [], ...more };
}

test('pack/unpack round trip and summary', () => {
  const team = [{ sp: 'pikachu', lvl: 25, ab: 'static', item: 'leftovers', moves: ['thunderbolt', 'quick-attack'] }];
  const code = packLoadout(team, data);
  assert.ok(code.startsWith(CODE_PREFIX));
  assert.ok(code.length <= CODE_MAX);
  const res = unpackLoadout(code, data);
  assert.equal(res.ok, true);
  assert.equal(res.error, '');
  assert.deepEqual(res.team, team);
  const bare = packLoadout([{ sp: 'bulbasaur', lvl: 5, moves: [] }], data);
  assert.match(bare, /,5,-,-,$/);
  assert.deepEqual(unpackLoadout(bare, data).team[0], { sp: 'bulbasaur', lvl: 5, ab: '', item: '', moves: [] });
  assert.equal(loadoutSummary(team), 'pikachu L25 leftovers thunderbolt+quick-attack');
  assert.ok(loadoutSummary([{ sp: 'x'.repeat(80), lvl: 5, moves: [] }]).length <= 80);
  assert.equal(loadoutSummary(null), '');
});

test('pack and unpack validation errors', () => {
  assert.equal(packLoadout([], data), '');
  assert.equal(packLoadout([{ sp: 'Pikachu', lvl: 5 }], data), '');
  assert.equal(packLoadout([{ sp: 'missingno', lvl: 5 }], data), '');
  assert.equal(packLoadout([{ sp: 'pikachu', lvl: 0 }], data), '');
  assert.equal(packLoadout([{ sp: 'pikachu', lvl: 5, moves: ['nope'] }], data), '');
  const cases = [
    [42, 'code must be text'],
    ['', 'empty code'],
    ['PK2.pikachu,5,-,-,', 'missing PK1. prefix'],
    ['PK1.' + 'a'.repeat(CODE_MAX), 'code too long'],
    ['PK1.missingno,5,-,-,', 'unknown species: missingno'],
    ['PK1.pikachu,101,-,-,', 'level must be 1-100'],
    ['PK1.pikachu,5,-,-,nope', 'unknown move: nope'],
  ];
  for (const [code, err] of cases) {
    const r = unpackLoadout(code, data);
    assert.equal(r.ok, false);
    assert.equal(r.error, err);
    assert.ok(r.error.length <= 64);
    assert.deepEqual(r.team, []);
  }
  const tooMany =
    'PK1.' +
    Array(TEAM_MAX + 1)
      .fill('pikachu,5,-,-,')
      .join('.');
  assert.equal(unpackLoadout(tooMany, data).error, 'too many builds');
  assert.equal(unpackLoadout('PK1.pikachu,5,-,-,x,extra', data).error, 'bad build fields');
});

test('ruleset soft gate', () => {
  const ruleset = { levelCap: 50, allowSpecies: id => id !== 'mewtwo', allowMove: id => id !== 'double-team' };
  const ok = packLoadout([{ sp: 'pikachu', lvl: 50, moves: ['thunderbolt'] }], data, { ruleset });
  assert.ok(ok.startsWith(CODE_PREFIX));
  assert.equal(unpackLoadout(ok, data, { ruleset }).ok, true);
  const deny = (team, key) => {
    const code = packLoadout(team, data);
    return unpackLoadout(code, data, { ruleset }).error;
  };
  assert.equal(deny([{ sp: 'mewtwo', lvl: 40 }]), 'species not allowed: mewtwo');
  assert.equal(deny([{ sp: 'pikachu', lvl: 40, moves: ['double-team'] }]), 'move not allowed: double-team');
  assert.equal(deny([{ sp: 'pikachu', lvl: 51 }]), 'level above cap');
  assert.equal(packLoadout([{ sp: 'pikachu', lvl: 51 }], data, { ruleset }), '');
});

test('feature copy, paste, guards, snapshot cap and zero RNG', () => {
  const world = mkWorld();
  const me = mkPlayer(1, { party: [{ sp: 'bulbasaur', lvl: 12, ability: 'overgrow', item: 'berry', moves: ['tackle'] }] });
  world.players.set(1, me);
  feat.init(world);
  assert.equal(feat.snapshot(world, me), undefined);
  feat.input(world, me, { f: 'loadout-code', op: 'copy' });
  const snap = feat.snapshot(world, me);
  assert.equal(snap.p['1'][0], 1);
  assert.ok(snap.p['1'][1].startsWith('PK1.bulbasaur,12,overgrow,berry,tackle'));
  assert.equal(snap.p['1'][2], '');
  assert.deepEqual(world.fx[0], { k: 'txt', id: 1, s: 'Loadout code ready.' });
  const row = loadoutRow(world, 1);
  assert.ok(Object.isFrozen(row));
  assert.deepEqual([...row], snap.p['1']);
  feat.input(world, { id: 1 }, { f: 'loadout-code', op: 'copy' });
  const dead = mkPlayer(2, { dead: true });
  world.players.set(2, dead);
  feat.input(world, dead, { f: 'loadout-code', op: 'copy' });
  assert.equal(loadoutRow(world, 2), undefined);
  feat.input(world, me, { f: 'loadout-code', op: 'bogus' });
  feat.input(world, me, null);

  const src = packLoadout([{ sp: 'bulbasaur', lvl: 30, ab: 'overgrow', item: 'berry', moves: ['growl', 'quick-attack'] }], data);
  const me2 = mkPlayer(3, { moves: ['tackle'], item: 'leftovers' });
  world.players.set(3, me2);
  feat.input(world, me2, { f: 'loadout-code', op: 'paste', code: '  ' + src + ' ' });
  assert.equal(me2.sp, 'pikachu');
  assert.equal(me2.lvl, 25);
  assert.deepEqual(me2.moves, ['growl', 'quick-attack']);
  assert.equal(me2.item, 'berry');
  assert.deepEqual([...loadoutRow(world, 3)], [2, src, '']);
  assert.equal(world.fx[world.fx.length - 1].s, 'Loadout applied.');
  const unknownItem = packLoadout([{ sp: 'pikachu', lvl: 25, item: 'rare-candy', moves: ['tackle'] }], data);
  feat.input(world, me2, { f: 'loadout-code', op: 'paste', code: unknownItem });
  assert.equal(me2.item, 'berry');
  assert.deepEqual(me2.moves, ['tackle', 'quick-attack']);
  feat.input(world, me2, { f: 'loadout-code', op: 'paste', code: 'PK1.unknown,5,-,-,' });
  assert.equal(loadoutRow(world, 3)[2], 'unknown species: unknown');
  assert.equal(world.fx[world.fx.length - 1].s, 'Loadout: unknown species: unknown');

  const snap2 = feat.snapshot(world, null);
  assert.deepEqual(Object.keys(snap2.p), ['1', '3']);
  assert.equal(world.rand.calls, 0);
});

test('snapshot caps at two humans sorted by id', () => {
  const world = mkWorld();
  feat.init(world);
  for (const id of [3, 1, 2]) {
    const p = mkPlayer(id, { moves: ['tackle'] });
    world.players.set(id, p);
    feat.input(world, p, { f: 'loadout-code', op: 'copy' });
  }
  const snap = feat.snapshot(world, null);
  assert.deepEqual(Object.keys(snap.p), ['1', '2']);
  assert.equal(snap.p['3'], undefined);
});

test('client panel buttons, paste input, error line and memoisation', () => {
  const mkEl = tag => ({
    tagName: String(tag).toUpperCase(),
    id: '',
    type: '',
    value: '',
    textContent: '',
    placeholder: '',
    maxLength: 0,
    style: {},
    children: [],
    parentNode: null,
    handlers: {},
    appendChild(c) {
      this.children.push(c);
      c.parentNode = this;
      return c;
    },
    addEventListener(ev, fn) {
      this.handlers[ev] = fn;
    },
  });
  const hud = mkEl('div');
  hud.id = 'hud';
  const doc = { createElement: tag => mkEl(tag), getElementById: id => (id === 'hud' ? hud : null) };
  const prevDoc = globalThis.document;
  globalThis.document = doc;
  try {
    const calls = [];
    const code = 'PK1.pikachu,25,static,leftovers,thunderbolt';
    const state = { id: 1, f: { 'loadout-code': { p: { 1: [1, code, ''] } } }, send: m => calls.push(m) };
    const root = client.panel(state);
    assert.equal(root.id, 'feat-loadout-code');
    assert.equal(root.parentNode, hud);
    assert.equal(client.panel(state), root);
    const all = [];
    const walk = n => {
      all.push(n);
      for (const c of n.children || []) walk(c);
    };
    walk(root);
    const btn = label => all.find(n => n.tagName === 'BUTTON' && n.textContent === label);
    const inputEl = all.find(n => n.tagName === 'INPUT');
    const copyBtn = btn('Copy');
    const applyBtn = btn('Apply');
    assert.ok(copyBtn && applyBtn && inputEl);
    copyBtn.handlers.click();
    assert.deepEqual(calls[0], { f: 'loadout-code', op: 'copy' });
    applyBtn.handlers.click();
    assert.equal(calls.length, 1);
    inputEl.value = 'PK1.bulbasaur,5,-,-,tackle';
    applyBtn.handlers.click();
    assert.deepEqual(calls[1], { f: 'loadout-code', op: 'paste', code: 'PK1.bulbasaur,5,-,-,tackle' });
    const errState = { ...state, f: { 'loadout-code': { p: { 1: [2, '', 'unknown species: nope'] } } } };
    assert.equal(client.panel(errState), root);
    assert.ok(all.some(n => n.tagName === 'DIV' && n.textContent === 'unknown species: nope'));
    assert.equal(client.panel({ ...state, menu: true }), null);
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});
