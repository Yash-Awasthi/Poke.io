import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World, T } from '../shared/sim.js';
import { MOVE_TRAITS, classifyMove, traitFor, runMoveTrait, isInertStatus } from '../shared/move-traits.js';
import feature, { init, snapshot, onEvent, pickTarget, isTraitNarration, narrationsOf, ID, HUMANS_MAX } from '../shared/features/move-fx.js';
import client, { onSnapshot, drawHud, panel, chipText } from '../public/js/features/move-fx.js';

const FULL = new URL('../data/game.json', import.meta.url);
const SOURCE = fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(SOURCE));
// The committed fixture omits two status moves used by the trait cases; fill them with their data rows so the
// suite exercises the same behaviour with or without fetched full data.
for (const row of [
  { id: 'aromatherapy', n: 'Aromatherapy', t: 'grass', p: null, pp: 5, c: 'status', tg: 'user-and-allies', ail: 'none', ac: 0, dr: 0, hl: 0, cr: 0, fl: 0, sc: [], sp: 0, mh: [1, 1] },
  { id: 'taunt', n: 'Taunt', t: 'dark', p: null, pp: 20, c: 'status', tg: 'selected-pokemon', ail: 'none', ac: 0, dr: 0, hl: 0, cr: 0, fl: 0, sc: [], sp: 0, mh: [1, 1] },
])
  if (!data.moves[row.id]) data.moves[row.id] = row;

const dead = o => ({ c: 'status', hl: 0, ail: 'none', sc: [], p: null, ...o });

function makeWorld(seed = 20261220) {
  const d = { ...data, moves: { ...data.moves } };
  const w = new World(d, { seed, wilds: 0 });
  w.solid = () => false;
  w.tile = () => T.GRASS;
  w.sizeEvade = () => 0;
  return w;
}

function caster(w, moves, at = [3000, 3000]) {
  const p = w.addPlayer('hero', 'charmander', { lvl: 20, at });
  p.moves = moves.slice();
  p.cd = moves.map(() => 0);
  p.prot = 0;
  return p;
}

function foe(w, at) {
  const q = w.addPlayer('', 'rattata', { wild: true, lvl: 20, at });
  q.prot = 0;
  q.stun = 1e9;
  q.moves = [];
  return q;
}

test('move trait table: frozen schema, null prototype, pure classifier and no-proto safety', () => {
  assert.equal(Object.isFrozen(MOVE_TRAITS), true);
  assert.equal(Object.getPrototypeOf(MOVE_TRAITS), null);
  const keys = Object.keys(MOVE_TRAITS);
  assert.ok(keys.length > 0 && keys.length <= 12);
  for (const key of keys) {
    const row = MOVE_TRAITS[key];
    assert.equal(Object.isFrozen(row), true);
    assert.equal(row.id, key);
    assert.equal(typeof row.needs, 'function');
    assert.equal(typeof row.apply, 'function');
  }
  assert.equal(MOVE_TRAITS.__proto__, undefined);
  assert.equal(MOVE_TRAITS['__proto__'], undefined);
  assert.equal(traitFor(null), null);
  assert.equal(traitFor(undefined, 'rest'), null);
  assert.equal(traitFor(dead({ tg: 'selected-pokemon', t: 'dark', k: 'proj' }), '__proto__'), null);
  assert.equal(traitFor(dead({ tg: 'selected-pokemon', t: 'dark', k: 'proj' }), 'constructor'), null);
  assert.equal(traitFor(dead({ tg: 'somewhere-else', t: 'dark', k: 'proj' }), 'odd'), null);

  const cases = [
    [dead({ tg: 'entire-field', t: 'ice', k: 'aoe' }), 'field'],
    [dead({ tg: 'users-field', t: 'psychic', k: 'self' }), 'guard'],
    [dead({ tg: 'user', t: 'grass', k: 'self' }), 'cleanse'],
    [dead({ tg: 'user-and-allies', t: 'grass', k: 'self' }), 'cleanse'],
    [dead({ tg: 'user', t: 'normal', k: 'self' }), 'heal'],
    [dead({ tg: 'all-allies', t: 'normal', k: 'self' }), 'heal'],
    [dead({ tg: 'selected-pokemon', t: 'dark', k: 'proj' }), 'tempo'],
    [dead({ tg: 'all-opponents', t: 'normal', k: 'aoe' }), 'tempo'],
  ];
  for (const [m, want] of cases) {
    const before = JSON.stringify(m);
    const id = classifyMove(m, 'test-move');
    assert.equal(id, want);
    assert.equal(traitFor(m, 'test-move').id, want);
    assert.equal(JSON.stringify(m), before, 'classifier is pure');
  }
  // Implemented status moves and damaging moves never classify.
  assert.equal(classifyMove(dead({ tg: 'user', t: 'normal', k: 'heal', hl: 25 }), 'wish'), null);
  assert.equal(classifyMove(dead({ tg: 'selected-pokemon', t: 'normal', k: 'proj', ail: 'sleep' }), 'sing'), null);
  assert.equal(classifyMove(dead({ tg: 'user', t: 'normal', k: 'self', sc: [['attack', 1]] }), 'growth'), null);
  assert.equal(classifyMove(dead({ tg: 'user', t: 'normal', k: 'shield' }), 'protect'), null);
  assert.equal(classifyMove(dead({ tg: 'entire-field', t: 'water', k: 'weather' }), 'rain-dance'), null);
  assert.equal(classifyMove(dead({ tg: 'selected-pokemon', t: 'ground', k: 'zone' }), 'spikes'), null);
  assert.equal(classifyMove({ c: 'physical', tg: 'selected-pokemon', t: 'normal', p: 40 }, 'tackle'), null);
  assert.equal(classifyMove(null, 'tackle'), null);
});

test('isInertStatus mirrors engine branches and ignores hooked worlds', () => {
  const w = { d: { moves: {} } };
  assert.equal(isInertStatus(w, {}, dead({ tg: 'user', t: 'normal', k: 'self' })), true);
  assert.equal(isInertStatus(w, {}, dead({ tg: 'users-field', t: 'normal', k: 'self' })), true);
  assert.equal(isInertStatus(w, {}, dead({ tg: 'user', t: 'normal', k: 'heal', hl: 20 })), false);
  assert.equal(isInertStatus(w, {}, dead({ tg: 'selected-pokemon', t: 'grass', k: 'proj', ail: 'leech-seed' })), false);
  assert.equal(isInertStatus(w, {}, dead({ tg: 'user', t: 'normal', k: 'self', sc: [['attack', 1]] })), false);
  assert.equal(isInertStatus(w, {}, dead({ tg: 'user', t: 'normal', k: 'shield' })), false);
  assert.equal(isInertStatus(w, {}, dead({ tg: 'entire-field', t: 'water', k: 'weather' })), false);
  assert.equal(isInertStatus(w, {}, dead({ tg: 'entire-field', t: 'rock', k: 'zone' })), false);
  assert.equal(isInertStatus(w, {}, { c: 'special', tg: 'selected-pokemon', k: 'proj', p: 40 }), false);
  assert.equal(isInertStatus(null, {}, dead({ tg: 'user', k: 'self' })), false);
  assert.equal(isInertStatus(w, {}, null), false);
  // Kind fallback from the move table name when m.k is absent.
  w.d.moves.rest = dead({ tg: 'user', t: 'psychic' });
  w.d.moves.protect = dead({ tg: 'user', t: 'normal' });
  assert.equal(isInertStatus(w, {}, w.d.moves.rest), true);
  assert.equal(isInertStatus(w, {}, w.d.moves.protect), false);
  // world.A ability hooks take over status handling.
  assert.equal(isInertStatus({ ...w, A: { onHit: () => {} } }, {}, dead({ tg: 'user', k: 'self' })), false);
  assert.equal(isInertStatus({ ...w, A: {} }, {}, dead({ tg: 'user', k: 'self' })), true);
});

test('runMoveTrait applies heal, cleanse, guard, tempo and field through world methods', () => {
  const calls = [];
  const w = {
    applyHot(t, mv, hl, by) {
      calls.push(['hot', t.id, mv, hl, by.id]);
      return { mv };
    },
    stage(t, i, ch, byOther, by) {
      calls.push(['stage', t.id, i, ch, byOther, by && by.id]);
    },
  };
  const p = { id: 1, status: 'burn', statusT: 5, st: [-1, -2, 0, 0, 0, 0, 0] };
  const q = { id: 2, st: [0, 0, 0, 0, 0, 0, 0] };
  const heal = traitFor(dead({ tg: 'user', t: 'normal', k: 'self' }), 'wish');
  assert.equal(heal.id, 'heal');
  assert.equal(runMoveTrait(w, p, p, { id: 'wish' }, heal), true);
  assert.deepEqual(calls.shift(), ['hot', 1, 'wish', 12, 1]);

  const cleanse = traitFor(dead({ tg: 'user', t: 'grass', k: 'self' }), 'refresh');
  assert.equal(cleanse.id, 'cleanse');
  assert.equal(runMoveTrait(w, p, p, { id: 'refresh' }, cleanse), true);
  assert.equal(p.status, null);
  assert.equal(p.statusT, 0);
  assert.deepEqual(calls.shift(), ['stage', 1, 0, 1, false, 1]);
  assert.deepEqual(calls.shift(), ['stage', 1, 1, 2, false, 1]);

  const guard = traitFor(dead({ tg: 'users-field', t: 'normal', k: 'self' }), 'safeguard');
  assert.equal(guard.id, 'guard');
  assert.equal(runMoveTrait(w, p, p, {}, guard), true);
  assert.deepEqual(calls.shift(), ['stage', 1, 1, 1, false, 1]);

  const tempo = traitFor(dead({ tg: 'selected-pokemon', t: 'dark', k: 'proj' }), 'taunt');
  assert.equal(tempo.id, 'tempo');
  assert.equal(runMoveTrait(w, p, q, {}, tempo), true);
  assert.deepEqual(calls.shift(), ['stage', 2, 4, -1, true, 1]);
  assert.equal(runMoveTrait(w, p, p, {}, 'tempo'), true);
  assert.deepEqual(calls.shift(), ['stage', 1, 4, 1, false, 1]);

  const field = traitFor(dead({ tg: 'entire-field', t: 'ice', k: 'aoe' }), 'haze');
  assert.equal(field.id, 'field');
  assert.equal(runMoveTrait(w, p, p, {}, field), true);
  assert.deepEqual(calls.shift(), ['stage', 1, 3, 1, false, 1]);

  assert.equal(runMoveTrait(w, p, p, {}, '__proto__'), false);
  assert.equal(runMoveTrait(null, p, p, {}, heal), false);
  assert.equal(runMoveTrait(w, p, p, {}, {}), false);
});

test('live casts: dead heal, cleanse, guard and field moves narrate and record once', () => {
  const cases = [
    ['rest', 'heal', 'Heal'],
    ['safeguard', 'guard', 'Guard'],
    ['aromatherapy', 'cleanse', 'Cleanse'],
    ['haze', 'field', 'Field'],
  ];
  for (const [move, traitId, label] of cases) {
    const w = makeWorld(101);
    const p = caster(w, [move]);
    if (traitId === 'cleanse') {
      p.status = 'burn';
      p.statusT = 5;
      p.st[0] = -2;
    }
    init(w);
    w.fx.length = 0;
    const hp0 = p.hp;
    w.useMove(p, 0);
    assert.equal(
      w.fx.some(f => f.k === 'txt' && f.s === `Trait ${label}: ${move}`),
      true,
      move + ' narrates',
    );
    const frag = snapshot(w);
    assert.deepEqual(frag.p[String(p.id)], [move, traitId, 1]);
    assert.equal(p.hp, hp0, move + ' does not change HP instantly');
    if (traitId === 'heal') assert.equal(p.hots.length, 1);
    if (traitId === 'guard') assert.equal(p.st[1], 1);
    if (traitId === 'cleanse') {
      assert.equal(p.status, null);
      assert.equal(p.st[0], 0);
    }
    if (traitId === 'field') assert.equal(p.st[3], 1);
    assert.equal(feature.id, ID);
    assert.equal(feature.on, true);
  }
});

test('implemented and damaging moves stay identical to baseline in fx, HP and RNG draws', () => {
  const cast = (move, withFeature) => {
    const w = makeWorld(777);
    const p = caster(w, [move]);
    const q = foe(w, [p.x + 80, p.y]);
    let draws = 0;
    const base = w.rand.bind(w);
    w.rand = (...a) => {
      draws++;
      return base(...a);
    };
    if (withFeature) init(w);
    w.fx.length = 0;
    const hp0 = q.hp;
    w.useMove(p, 0);
    return { fx: JSON.stringify(w.fx), hp: q.hp - hp0, draws, cd: p.cd[0], snap: snapshot(w) };
  };
  for (const move of ['tackle', 'ember', 'growth', 'thunder-wave']) {
    const base = cast(move, false);
    const feat = cast(move, true);
    assert.deepEqual(feat, base, move + ' unchanged with move-fx');
    assert.equal(base.snap, undefined);
  }
});

test('tempo picks the nearest hostile in range with an id tie-break; no-trait inert move does nothing', () => {
  const w = makeWorld(303);
  const p = caster(w, ['taunt']);
  const qA = foe(w, [p.x + 100, p.y]);
  const qB = foe(w, [p.x - 100, p.y]);
  qA.id = 10;
  qB.id = 2;
  const far = foe(w, [p.x + 600, p.y]);
  far.id = 1;
  init(w);
  w.fx.length = 0;
  w.useMove(p, 0);
  assert.equal(qB.st[4], -1, 'tie at equal distance goes to the smaller id');
  assert.equal(qA.st[4], 0);
  assert.equal(far.st[4], 0, 'target outside KIND range is ignored');
  assert.equal(pickTarget(w, p, { tg: 'user', k: 'self' }), p);
  assert.equal(pickTarget(w, p, { tg: 'selected-pokemon', k: 'proj' }), qB);

  const w2 = makeWorld(304);
  w2.d.moves['odd-move'] = { id: 'odd-move', n: 'Odd', t: 'normal', p: null, pp: 10, c: 'status', tg: 'self-odd', k: 'proj', ail: 'none', hl: 0, sc: [], ac: 100 };
  const p2 = caster(w2, ['odd-move']);
  init(w2);
  w2.fx.length = 0;
  w2.useMove(p2, 0);
  assert.equal(isInertStatus(w2, p2, w2.d.moves['odd-move']), true);
  assert.equal(traitFor(w2.d.moves['odd-move'], 'odd-move'), null);
  assert.equal(
    w2.fx.some(f => isTraitNarration(f)),
    false,
  );
  assert.equal(snapshot(w2), undefined);
});

test('fire counts, rejected cooldown casts, narration cap and two-world isolation', () => {
  const w1 = makeWorld(909);
  const p = caster(w1, ['rest']);
  init(w1);
  init(w1);
  w1.fx.length = 0;
  for (let i = 0; i < 5; i++) {
    p.cd[0] = 0;
    w1.useMove(p, 0);
  }
  const key = String(p.id);
  assert.equal(snapshot(w1).p[key][2], 5);
  assert.equal(w1.fx.filter(isTraitNarration).length, 5);
  w1.useMove(p, 0);
  assert.equal(snapshot(w1).p[key][2], 5, 'cast on cooldown is rejected');
  assert.equal(w1.fx.filter(isTraitNarration).length, 5);

  for (let i = 0; i < 6; i++) onEvent(w1, { k: 'txt', id: 100 + i, s: `Trait Heal: rest` });
  onEvent(w1, { k: 'txt', s: 'plain line' });
  const narr = narrationsOf(w1);
  assert.equal(narr.length, 4);
  assert.deepEqual(
    narr.map(e => e[0]),
    ['102', '103', '104', '105'],
  );

  const w2 = makeWorld(910);
  assert.equal(snapshot(w2), undefined);
  init(w2);
  const p2 = caster(w2, ['rest']);
  w2.useMove(p2, 0);
  assert.equal(snapshot(w2).p[String(p2.id)][2], 1);
  assert.equal(snapshot(w1).p[key][2], 5);
  assert.equal(narrationsOf(w2).length, 0);
  assert.equal(snapshot(null), undefined);
});

test('snapshot caps at four living humans sorted by id', () => {
  const w = makeWorld(404);
  init(w);
  const ids = [];
  for (let i = 0; i < 5; i++) {
    const p = caster(w, ['rest'], [3000 + i * 60, 3000]);
    ids.push(p.id);
    assert.equal(snapshot(w) === undefined, i === 0);
    w.useMove(p, 0);
  }
  const frag = snapshot(w);
  const keys = Object.keys(frag.p);
  assert.equal(keys.length, HUMANS_MAX);
  const want = ids
    .slice()
    .sort((a, b) => a - b)
    .slice(0, 4)
    .map(String);
  assert.deepEqual(
    keys.slice().sort((a, b) => Number(a) - Number(b)),
    want,
  );
  assert.equal(keys.includes(String(ids[4])), false);
  assert.deepEqual(frag.p[String(ids[0])], ['rest', 'heal', 1]);
});

test('client move-fx hooks guard null/empty state and never throw', () => {
  assert.equal(client.id, 'move-fx');
  assert.equal(client.on, true);
  assert.equal('keys' in client, false);
  assert.doesNotThrow(() => onSnapshot(null, null));
  assert.equal(chipText(), '');
  onSnapshot({}, null);
  assert.equal(chipText(), '');
  onSnapshot({ id: 1 }, { 'move-fx': { p: {} } });
  assert.equal(chipText(), '');
  onSnapshot({ id: 1 }, { 'move-fx': { p: { 1: ['rest', 'heal', 3] } } });
  assert.match(chipText(), /Heal/);
  assert.match(chipText(), /rest/);
  assert.match(chipText(), /x3/);
  onSnapshot({ id: 1, f: { 'move-fx': { p: { 1: ['taunt', 'tempo', 2] } } } }, null);
  assert.match(chipText(), /Tempo/);

  const texts = [];
  const ctx = {
    canvas: { width: 640, height: 480 },
    fillRect() {},
    strokeRect() {},
    measureText(t) {
      return { width: t.length * 6 };
    },
    fillText(t) {
      texts.push(t);
    },
    save() {},
    restore() {},
  };
  assert.doesNotThrow(() => drawHud(null, null));
  assert.doesNotThrow(() => drawHud(ctx, null));
  assert.doesNotThrow(() => drawHud(ctx, { id: 1 }));
  assert.doesNotThrow(() => drawHud(ctx, { id: 1, snap: null }));
  assert.equal(texts.length, 0);
  drawHud(ctx, { id: 1, snap: {}, W: 640, H: 480 });
  assert.equal(texts.length, 1);
  assert.match(texts[0], /Tempo/);
});

test('client panel returns null without DOM-ready and mounts feat-move-fx under #hud', () => {
  onSnapshot({ id: 1 }, { 'move-fx': { p: { 1: ['rest', 'heal', 3] } } });
  const prev = globalThis.document;
  delete globalThis.document;
  assert.equal(panel({ id: 1 }), null);
  const byId = new Map();
  const children = [];
  const hud = {
    id: 'hud',
    appendChild(el) {
      el.parentNode = hud;
      children.push(el);
      byId.set(el.id, el);
    },
  };
  byId.set('hud', hud);
  const create = () => ({
    id: '',
    style: {},
    attrs: {},
    parentNode: null,
    textContent: '',
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
  });
  globalThis.document = {
    readyState: 'loading',
    getElementById: id => byId.get(id) || null,
    createElement: create,
  };
  try {
    assert.equal(panel({ id: 1 }), null);
    globalThis.document.readyState = 'complete';
    const el = panel({ id: 1 });
    assert.ok(el && el.id === 'feat-move-fx');
    assert.equal(el.parentNode, hud);
    assert.equal(el.attrs['data-feat-overlay'], '1');
    assert.equal(byId.has('tools'), false);
    assert.match(el.textContent, /Heal trait: rest/);
    assert.equal(children.length, 1);
    panel({ id: 1 });
    assert.equal(children.length, 1);
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
});
