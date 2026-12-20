import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vows, { VOWS, VOW, vowsOf, init, input, snapshot } from '../shared/features/arena-vows.js';
import { busEmit } from '../shared/event-bus.js';
import client, { drawHud, panel, onSnapshot } from '../public/js/features/arena-vows.js';

function makeWorld(ids = [1, 2]) {
  const players = new Map();
  for (const id of ids) {
    players.set(id, { id, hp: 10, mh: 10, dead: false, bot: false, wild: false, npc: false });
  }
  const gained = [];
  const world = {
    fx: [],
    players,
    gain(p, amount) {
      gained.push([p.id, amount]);
    },
  };
  init(world);
  return { world, gained };
}

function pick(world, p, ids) {
  input(world, p, { f: 'arena-vows', op: 'pick', ids });
}

test('exports and frozen constants match the card contract', () => {
  assert.equal(vows.id, 'arena-vows');
  assert.equal(vows.on, true);
  assert.equal(Object.isFrozen(VOWS), true);
  assert.deepEqual(
    Object.keys(VOWS).map(k => [k, VOWS[k].bit, VOWS[k].label]),
    [
      ['noHeal', 1, 'Healing Vow'],
      ['noStatus', 2, 'Status Vow'],
      ['noCrit', 4, 'Crit Vow'],
      ['fragile', 8, 'Fragile Vow'],
    ],
  );
  assert.deepEqual({ ...VOW }, { maxPick: 2, tierMax: 3, kosPerTier: 2, payout: 4, critCut: 1.5, fragileMul: 1.5, rowCap: 6 });
  assert.equal(Object.isFrozen(VOW), true);
  assert.equal(Object.isFrozen(VOWS.noHeal), true);
});

test('pick validation: unknown, proto, dupes, max, non-live callers', () => {
  const { world } = makeWorld([1, 2, 3, 4]);
  const p1 = world.players.get(1);
  pick(world, p1, ['noHeal']);
  assert.equal(vowsOf(world, 1).mask, 1);
  const fxAfter = world.fx.length;

  pick(world, p1, ['noHeal', 'noStatus', 'noCrit']);
  assert.equal(vowsOf(world, 1).mask, 1);
  assert.equal(world.fx.length, fxAfter + 1);

  pick(world, p1, ['__proto__']);
  assert.equal(vowsOf(world, 1).mask, 1);
  pick(world, p1, ['constructor']);
  assert.equal(vowsOf(world, 1).mask, 1);
  pick(world, p1, 'noHeal');
  assert.equal(vowsOf(world, 1).mask, 1);

  pick(world, p1, ['noStatus', 'noStatus', 'noCrit']);
  assert.equal(vowsOf(world, 1).mask, 6);

  const bot = { id: 99, bot: true, dead: false };
  pick(world, bot, ['noHeal']);
  assert.equal(vowsOf(world, 99), null);
  const dead = world.players.get(2);
  dead.dead = true;
  pick(world, dead, ['noHeal']);
  assert.equal(vowsOf(world, 2), null);
  pick(world, world.players.get(3), ['none']);
  assert.equal(vowsOf(world, 3), null);
  input(world, p1, { f: 'arena-vows', op: 'other', ids: [] });
  assert.equal(vowsOf(world, 1).mask, 6);
});

test('heal and status vetoes count violations only for opted players', () => {
  const { world } = makeWorld();
  const p1 = world.players.get(1);
  pick(world, p1, ['noHeal', 'noStatus']);

  const healOpt = busEmit(world, 'heal', { id: 1, v: 5, by: 0, kind: 'move' });
  assert.equal(healOpt.vetoed, true);
  const healBase = busEmit(world, 'heal', { id: 2, v: 5, by: 0, kind: 'move' });
  assert.equal(healBase.vetoed, false);
  const stOpt = busEmit(world, 'status', { id: 1, ail: 'burn', by: 2 });
  assert.equal(stOpt.vetoed, true);
  const stBase = busEmit(world, 'status', { id: 2, ail: 'burn', by: 1 });
  assert.equal(stBase.vetoed, false);
  assert.equal(vowsOf(world, 1).viol, 2);

  pick(world, p1, ['noHeal']);
  const statusNow = busEmit(world, 'status', { id: 1, ail: 'burn', by: 2 });
  assert.equal(statusNow.vetoed, false);
  assert.equal(busEmit(world, 'heal', { id: 1, v: 1, by: 0, kind: 'move' }).vetoed, true);
  assert.equal(vowsOf(world, 1).viol, 3);
});

test('dmg relays soften crits and raise fragile damage without mutating payload', () => {
  const { world } = makeWorld();
  const p1 = world.players.get(1);
  const p2 = world.players.get(2);
  pick(world, p1, ['noCrit', 'fragile']);

  const critPayload = { a: 1, q: 2, v: 10, e: 1, c: 1, tr: 'keep' };
  const critRes = busEmit(world, 'dmg', critPayload);
  assert.equal(critRes.vetoed, false);
  assert.deepEqual(critRes.payload, { a: 1, q: 2, v: 6, e: 1, c: 0, tr: 'keep' });
  assert.equal(critPayload.c, 1);
  assert.equal(critPayload.v, 10);

  const fragileRes = busEmit(world, 'dmg', { a: 2, q: 1, v: 10, e: 1, c: 0, tr: 't' });
  assert.deepEqual(fragileRes.payload, { a: 2, q: 1, v: 15, e: 1, c: 0, tr: 't' });

  const bothRes = busEmit(world, 'dmg', { a: 1, q: 1, v: 10, e: 1, c: 1, tr: 'x' });
  assert.equal(bothRes.payload.v, 9);
  assert.equal(bothRes.payload.c, 0);
  assert.equal(bothRes.payload.tr, 'x');

  const base = { a: 2, q: 2, v: 10, e: 1, c: 1, tr: 'same' };
  const baseRes = busEmit(world, 'dmg', base);
  assert.equal(baseRes.payload, base);
  assert.equal(baseRes.payload.v, 10);
  assert.equal(baseRes.payload.c, 1);
  assert.equal(busEmit(world, 'dmg', { a: 1, q: 2, v: 10, e: 1, c: 0 }).payload.v, 10);
  pick(world, p2, ['noCrit']);
  assert.equal(busEmit(world, 'dmg', { a: 2, q: 2, v: 3, e: 1, c: 1 }).payload.v, 2);
});

test('ko tiers pay deterministic exp, count only hostile targets, and cap at tier 3', () => {
  const { world, gained } = makeWorld([1, 2, 7]);
  const p1 = world.players.get(1);
  pick(world, p1, ['fragile']);
  const hostile = { id: 900, by: 1, wild: true, boss: false, sp: 'x' };

  busEmit(world, 'ko', hostile);
  assert.equal(vowsOf(world, 1).tier, 0);
  assert.equal(vowsOf(world, 1).pay, 0);
  assert.equal(gained.length, 0);

  busEmit(world, 'ko', hostile);
  assert.equal(vowsOf(world, 1).tier, 1);
  assert.equal(vowsOf(world, 1).pay, 4);
  assert.deepEqual(gained, [[1, 4]]);
  assert.equal(world.fx.at(-1).k, 'txt');
  assert.equal(world.fx.at(-1).id, 1);
  assert.equal(world.fx.at(-1).s, 'Vow tier 1 (+4 exp).');

  busEmit(world, 'ko', hostile);
  assert.equal(vowsOf(world, 1).pay, 4);
  busEmit(world, 'ko', { id: 7, by: 1, wild: false, boss: false, sp: 'y' });
  world.players.get(7).npc = true;
  busEmit(world, 'ko', { id: 7, by: 1, wild: false, boss: false, sp: 'y' });
  assert.equal(vowsOf(world, 1).tier, 2);
  assert.deepEqual(gained, [
    [1, 4],
    [1, 8],
  ]);

  const nonHostile = busEmit(world, 'ko', { id: 2, by: 1, wild: false, boss: false, sp: 'z' });
  assert.equal(nonHostile.vetoed, false);
  assert.equal(vowsOf(world, 1).tier, 2);

  for (let i = 0; i < 4; i++) busEmit(world, 'ko', hostile);
  assert.equal(vowsOf(world, 1).tier, 3);
  assert.equal(vowsOf(world, 1).pay, 24);
  assert.deepEqual(gained, [
    [1, 4],
    [1, 8],
    [1, 12],
  ]);
  assert.equal(world.fx.at(-1).s, 'Vow tier 3 (+12 exp).');

  const before = world.fx.length;
  busEmit(world, 'ko', { id: 900, by: 2, wild: true, boss: false, sp: 'x' });
  busEmit(world, 'ko', { id: 900, by: 1, wild: true, boss: false, sp: 'x' });
  assert.equal(gained.length, 3);
  assert.equal(vowsOf(world, 1).pay, 24);
  assert.equal(world.fx.length, before);
  assert.equal(vowsOf(world, 2), null);
});

test('ko payout requires a living owner and an available gain hook', () => {
  const { world, gained } = makeWorld();
  const p1 = world.players.get(1);
  pick(world, p1, ['noCrit']);
  p1.dead = true;
  busEmit(world, 'ko', { id: 901, by: 1, wild: true, boss: false, sp: 'x' });
  busEmit(world, 'ko', { id: 901, by: 1, wild: true, boss: false, sp: 'x' });
  assert.equal(gained.length, 0);
  assert.equal(vowsOf(world, 1).tier, 1);
  assert.equal(vowsOf(world, 1).pay, 0);

  const { world: w2 } = makeWorld();
  delete w2.gain;
  pick(w2, w2.players.get(1), ['noHeal']);
  assert.doesNotThrow(() => {
    busEmit(w2, 'ko', { id: 902, by: 1, wild: true, boss: false, sp: 'x' });
    busEmit(w2, 'ko', { id: 902, by: 1, wild: true, boss: false, sp: 'x' });
  });
  assert.equal(vowsOf(w2, 1).tier, 1);
});

test('none clears mask, tier and viol but keeps the payout total', () => {
  const { world } = makeWorld();
  const p1 = world.players.get(1);
  pick(world, p1, ['noHeal']);
  busEmit(world, 'heal', { id: 1, v: 2, by: 0, kind: 'move' });
  busEmit(world, 'ko', { id: 903, by: 1, wild: true, boss: false, sp: 'x' });
  busEmit(world, 'ko', { id: 903, by: 1, wild: true, boss: false, sp: 'x' });
  assert.equal(vowsOf(world, 1).tier, 1);
  assert.equal(vowsOf(world, 1).pay, 4);
  assert.equal(vowsOf(world, 1).viol, 1);

  pick(world, p1, ['none']);
  const row = vowsOf(world, 1);
  assert.equal(row.mask, 0);
  assert.equal(row.tier, 0);
  assert.equal(row.viol, 0);
  assert.equal(row.pay, 4);
  assert.equal(busEmit(world, 'heal', { id: 1, v: 2, by: 0, kind: 'move' }).vetoed, false);
  assert.equal(snapshot(world).p['1'][0], 0);

  pick(world, p1, []);
  assert.equal(vowsOf(world, 1).pay, 4);
});

test('snapshot: undefined when empty, numeric id order, cap 6, size and caps', () => {
  const { world } = makeWorld([]);
  assert.equal(snapshot(world), undefined);
  const ids = [12, 3, 7, 1, 9, 5, 11];
  for (const id of ids) {
    const ply = { id, hp: 10, mh: 10, dead: false, bot: false, wild: false, npc: false };
    world.players.set(id, ply);
    pick(world, ply, ['noHeal']);
  }
  const snap = snapshot(world);
  assert.deepEqual(Object.keys(snap.p), ['1', '3', '5', '7', '9', '11']);
  for (const v of Object.values(snap.p)) {
    assert.equal(Array.isArray(v), true);
    assert.equal(v.length, 4);
    assert.equal(
      v.every(n => Number.isInteger(n)),
      true,
    );
    assert.equal(v[0], 1);
    assert.equal(v[1] >= 0 && v[1] <= 3, true);
    assert.equal(v[2] <= 9999, true);
    assert.equal(v[3] <= 999, true);
  }
  assert.equal(Buffer.byteLength(JSON.stringify(snap), 'utf8') <= 2048, true);
  assert.equal(snapshot(null), undefined);
  assert.equal(vowsOf(null, 1), null);
  assert.equal(vowsOf(world, '1').mask, 1);
});

test('two worlds keep arena vow state isolated and init registers once', () => {
  const { world: w1 } = makeWorld();
  const { world: w2 } = makeWorld();
  pick(w1, w1.players.get(1), ['noHeal']);
  init(w1);
  assert.equal(busEmit(w1, 'heal', { id: 1, v: 1, by: 0, kind: 'move' }).vetoed, true);
  assert.equal(busEmit(w2, 'heal', { id: 1, v: 1, by: 0, kind: 'move' }).vetoed, false);
  assert.equal(snapshot(w2), undefined);
  pick(w2, w2.players.get(1), ['fragile']);
  assert.equal(vowsOf(w1, 1).mask, 1);
  assert.equal(vowsOf(w2, 1).mask, 8);
  assert.equal(snapshot(w1).p['1'][0], 1);
  assert.equal(snapshot(w2).p['1'][0], 8);
});

test('shared and client sources avoid RNG, clocks, storage and Date', () => {
  for (const rel of ['../shared/features/arena-vows.js', '../public/js/features/arena-vows.js']) {
    const src = readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.equal(/Math\.random|Date\.now|new Date|\bDate\(/.test(src), false);
    assert.equal(/performance\.now|setTimeout|setInterval/.test(src), false);
    assert.equal(/localStorage|sessionStorage/.test(src), false);
  }
});

function makeFakeDoc() {
  const byId = new Map();
  function makeEl(tag) {
    const el = {
      tagName: String(tag).toUpperCase(),
      id: '',
      children: [],
      attrs: {},
      style: {},
      textContent: '',
      disabled: false,
      onclick: null,
      setAttribute(k, v) {
        this.attrs[k] = String(v);
      },
      getAttribute(k) {
        return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
      },
      appendChild(child) {
        this.children.push(child);
        if (child.id) byId.set(child.id, child);
        return child;
      },
    };
    return el;
  }
  const hud = makeEl('div');
  hud.id = 'hud';
  byId.set('hud', hud);
  return {
    hud,
    getElementById(id) {
      return byId.get(id) || null;
    },
    createElement(tag) {
      return makeEl(tag);
    },
  };
}

test('client panel mounts under #hud, toggles only inGame, and pairs send payloads', () => {
  const prev = globalThis.document;
  try {
    delete globalThis.document;
    assert.doesNotThrow(() => panel(null));

    const doc = makeFakeDoc();
    globalThis.document = doc;
    const sent = [];
    const state = {
      id: 1,
      inGame: true,
      f: { 'arena-vows': { p: { 1: [5, 1, 4, 2] } } },
      send(msg) {
        sent.push(msg);
      },
    };
    panel(state);
    const root = doc.getElementById('feat-arena-vows');
    assert.equal(root != null, true);
    assert.equal(root.attrs['data-feat-overlay'], '1');
    assert.equal(doc.hud.children.includes(root), true);
    const buttons = root.children.filter(c => c.tagName === 'BUTTON');
    assert.equal(buttons.length, 4);
    assert.equal(buttons[0].attrs['aria-pressed'], 'true');
    assert.equal(buttons[1].attrs['aria-pressed'], 'false');
    assert.equal(buttons[2].attrs['aria-pressed'], 'true');
    assert.equal(buttons[3].attrs['aria-pressed'], 'false');
    const status = doc.getElementById('feat-arena-vows-status');
    assert.equal(/Tier 1/.test(status.textContent), true);
    assert.equal(/\+4 exp/.test(status.textContent), true);
    assert.equal(/2 blocked/.test(status.textContent), true);

    assert.equal(typeof buttons[0].onclick, 'function');
    buttons[0].onclick();
    assert.deepEqual(sent, [{ f: 'arena-vows', op: 'pick', ids: ['noCrit'] }]);

    const idle = { id: 1, inGame: false, f: state.f, send: msg => sent.push(msg) };
    sent.length = 0;
    panel(idle);
    assert.equal(buttons[0].disabled, true);
    buttons[0].onclick();
    assert.equal(sent.length, 0);

    const noSend = { id: 1, inGame: true, f: state.f };
    panel(noSend);
    assert.equal(buttons[0].disabled, true);
    assert.doesNotThrow(() => buttons[0].onclick());
    assert.equal(sent.length, 0);

    panel(state);
    assert.equal(buttons[0].disabled, false);
    assert.doesNotThrow(() => panel(null));
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
});

test('client panel no-ops without a hud root and drawHud/onSnapshot are null-safe', () => {
  const prev = globalThis.document;
  try {
    globalThis.document = {
      getElementById() {
        return null;
      },
      createElement() {
        throw new Error('must not create without a hud root');
      },
    };
    assert.doesNotThrow(() => panel({ id: 1, inGame: true, f: {}, send() {} }));
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }

  assert.doesNotThrow(() => drawHud(null, null));
  const calls = { rects: 0, texts: [] };
  const ctx = {
    canvas: { height: 400 },
    fillStyle: '',
    font: '',
    textBaseline: '',
    save() {},
    restore() {},
    fillRect() {
      calls.rects++;
    },
    fillText(t) {
      calls.texts.push(t);
    },
  };
  assert.doesNotThrow(() => drawHud(ctx, null));
  assert.doesNotThrow(() => drawHud(ctx, { id: 1 }));
  assert.doesNotThrow(() => drawHud(ctx, { id: 1, f: { 'arena-vows': { p: {} } } }));
  assert.equal(calls.rects, 0);
  assert.equal(calls.texts.length, 0);

  drawHud(ctx, { id: 1, f: { 'arena-vows': { p: { 1: [5, 1, 4, 2] } } } });
  assert.equal(calls.rects >= 2, true);
  assert.equal(calls.texts.length, 1);
  assert.equal(/Healing Vow/.test(calls.texts[0]), true);
  assert.equal(/Crit Vow/.test(calls.texts[0]), true);
  assert.equal(/T1/.test(calls.texts[0]), true);

  const before = calls.texts.length;
  drawHud(ctx, { id: 1, f: { 'arena-vows': { p: { 1: [0, 0, 4, 0] } } } });
  assert.equal(calls.texts.length, before);

  assert.doesNotThrow(() => onSnapshot(null, null));
  assert.doesNotThrow(() => onSnapshot({ id: 1 }, { 'arena-vows': { p: { 1: [1, 0, 0, 0] } } }));
  assert.equal(client.id, 'arena-vows');
  assert.equal(client.on, true);
});
