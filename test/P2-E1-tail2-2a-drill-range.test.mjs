import test from 'node:test';
import assert from 'node:assert/strict';
import drill, { STEPS, STEP_LABELS, DRILL, PROMPTS, edgeDist } from '../shared/features/drill-range.js';
import panelMod from '../public/js/features/drill-range.js';

function makeWorld() {
  const calls = { gain: 0, gainBond: 0, spawnOrb: 0, rand: 0 };
  const players = new Map();
  const me = { id: 1, name: 'Ash', x: 100, y: 100, hp: 50, mh: 50, dead: false, wild: false, npc: null, bot: false, form: 'pikachu', party: [{ form: 'pidgey' }], swapCd: 0, roll: 0 };
  players.set(1, me);
  const world = {
    time: 0,
    fx: [],
    players,
    d: { species: { mewtwo: { legendary: true }, bulbasaur: { starter: true }, pikachu: {} } },
    addPlayer(name, form, opts) {
      const d = { id: 9, name, form, ...opts, x: 0, y: 0, hp: 10, mh: 10 };
      players.set(9, d);
      return d;
    },
    signatureMoveId: () => 'thunderbolt',
    gain() {
      calls.gain++;
    },
    gainBond() {
      calls.gainBond++;
    },
    spawnOrb() {
      calls.spawnOrb++;
    },
    rand() {
      calls.rand++;
      return 0.5;
    },
  };
  return { world, me, calls, players };
}

test('constants and pure edgeDist', () => {
  assert.deepEqual([...STEPS], ['travel', 'hit', 'roll', 'signature', 'swap', 'catch']);
  assert.equal(STEP_LABELS.length, 6);
  assert.equal(DRILL.maskAll, 63);
  assert.equal(edgeDist({ x: 0, y: 0, r: 5 }, { x: 20, y: 0, r: 5 }), 10);
  for (const s of [...PROMPTS.key, ...PROMPTS.touch]) assert.ok(s.length > 0 && s.length <= 48);
});

test('start creates passive dummy, tags it and ignores guards/malformed input', () => {
  const { world, me, players } = makeWorld();
  drill.init(world);
  drill.input(world, me, null);
  drill.input(world, me, { op: 'bogus' });
  drill.input(world, { id: 1 }, { op: 'start' });
  assert.equal(players.has(9), false);
  drill.input(world, me, { op: 'start' });
  const d = players.get(9);
  assert.equal(d.name, 'Dummy');
  assert.equal(d.form, 'bulbasaur');
  assert.equal(d.bot, true);
  assert.equal(d.wild, false);
  assert.equal(d.npc, null);
  assert.equal(d.hp, 9999);
  assert.equal(d.mh, 9999);
  assert.equal(d.x, 190);
  assert.equal(d.y, 100);
  assert.equal(d.drillDummy, true);
  assert.equal(Object.keys(d).includes('drillDummy'), false);
  assert.equal(world.fx.filter(e => e.k === 'txt').length, 1);
  assert.equal(drill.snapshot(world, me).p['1'].join(','), '0,0,0,190,100');
  drill.input(world, me, { op: 'start' });
  assert.equal(world.fx.filter(e => e.k === 'txt').length, 1);
  drill.input(world, d, { op: 'start' });
  assert.equal(players.size, 2);
});

test('all six steps tick from movement and events, complete without rewards', () => {
  const { world, me, calls, players } = makeWorld();
  drill.init(world);
  drill.input(world, me, { op: 'start' });
  me.x = 360;
  drill.playerTick(world, me, 0.016);
  assert.equal(drill.snapshot(world, me).p['1'][1], 1);
  me.roll = 1;
  drill.playerTick(world, me, 0.016);
  assert.equal(drill.snapshot(world, me).p['1'][1], 5);
  me.swapCd = 1.5;
  drill.playerTick(world, me, 0.016);
  assert.equal(drill.snapshot(world, me).p['1'][1], 21);
  drill.onEvent(world, { k: 'cast', id: 1, move: 'thunderbolt' });
  assert.equal(drill.snapshot(world, me).p['1'][1], 29);
  drill.onEvent(world, { k: 'dmg', by: 1, id: 9 });
  assert.equal(drill.snapshot(world, me).p['1'][1], 31);
  assert.equal(drill.snapshot(world, me).p['1'][0], 5);
  drill.onEvent(world, { k: 'catch', id: 1, win: true });
  assert.equal(players.has(9), false);
  assert.equal(drill.snapshot(world, me).p['1'].slice(0, 3).join(','), '6,63,1');
  assert.equal(world.fx.at(-1).s, 'Drill complete!');
  assert.deepEqual(calls, { gain: 0, gainBond: 0, spawnOrb: 0, rand: 0 });
});

test('skip advances, stop/timeout cleanup, dummy never faints and stays passive', () => {
  const { world, me, players } = makeWorld();
  drill.init(world);
  drill.input(world, me, { op: 'start' });
  const d = players.get(9);
  d.hp = 0;
  d.use = 2;
  d.ix = 5;
  d.iy = 5;
  d.aim = 3;
  d.think = 4;
  drill.tick(world, 0.016);
  assert.equal(d.hp, 9999);
  assert.deepEqual([d.use, d.ix, d.iy, d.aim, d.think], [-1, 0, 0, 0, 0]);
  drill.input(world, me, { op: 'skip' });
  assert.equal(drill.snapshot(world, me).p['1'].slice(0, 2).join(','), '1,1');
  drill.input(world, me, { op: 'stop' });
  assert.equal(players.has(9), false);
  assert.equal(world.fx.at(-1).s, 'Drill stopped.');
  assert.equal(drill.snapshot(world, me), undefined);

  drill.input(world, me, { op: 'start' });
  world.time = 91;
  drill.tick(world, 0.016);
  assert.equal(players.has(9), false);
  assert.equal(world.fx.at(-1).s, 'Drill timed out.');
  assert.equal(drill.snapshot(world, me), undefined);

  drill.input(world, me, { op: 'start' });
  me.duel = true;
  drill.tick(world, 0.016);
  assert.equal(players.has(9), false);
  me.duel = false;
});

test('snapshot caps at two sorted living humans and ignores bots', () => {
  const { world, me, players } = makeWorld();
  drill.init(world);
  const other = { id: 2, name: 'Misty', x: 10, y: 10, dead: false, wild: false, npc: null, bot: false, form: 'pikachu', party: [] };
  const third = { id: 3, name: 'Brock', x: 10, y: 10, dead: false, wild: false, npc: null, bot: false, form: 'pikachu', party: [] };
  players.set(2, other);
  players.set(3, third);
  drill.input(world, me, { op: 'start' });
  drill.input(world, other, { op: 'start' });
  drill.input(world, third, { op: 'start' });
  const snap = drill.snapshot(world, me);
  assert.deepEqual(Object.keys(snap.p), ['1', '2']);
});

test('client panel: device prompt, checklist, buttons and persisted completion', () => {
  function el(tag) {
    return {
      tagName: tag.toUpperCase(),
      style: {},
      children: [],
      handlers: {},
      textContent: '',
      id: '',
      className: '',
      isConnected: true,
      appendChild(c) {
        c.parentNode = this;
        this.children.push(c);
        return c;
      },
      addEventListener(t, fn) {
        (this.handlers[t] ||= []).push(fn);
      },
      setAttribute(k, v) {
        this[k] = v;
      },
      click() {
        for (const fn of this.handlers.click || []) fn();
      },
    };
  }
  const hud = el('div');
  globalThis.document = { getElementById: id => (id === 'hud' ? hud : null), createElement: el };
  globalThis.window = { addEventListener() {} };
  let touch = false;
  globalThis.matchMedia = () => ({ matches: touch });
  const store = new Map();
  globalThis.localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
  };
  const all = (node, out = []) => {
    for (const c of node.children || []) {
      out.push(c);
      all(c, out);
    }
    return out;
  };
  const find = text => all(hud).find(n => n.textContent === text && n.tagName === 'BUTTON');
  const sent = [];
  const base = { id: 1, inGame: true, menu: false, replay: false, send: m => sent.push(m) };
  const mk = row => ({ ...base, f: { 'drill-range': { p: { 1: row } } } });

  panelMod.onSnapshot(mk([1, 1, 0, 190, 100]));
  panelMod.panel(mk([1, 1, 0, 190, 100]));
  const root = hud.children.find(c => c.id === 'feat-drill-range');
  assert.ok(root);
  const texts = all(root).map(n => n.textContent);
  assert.ok(texts.some(t => t.includes('✓ Travel 250 px')));
  assert.ok(texts.some(t => t.includes('▸ Land a hit')));
  assert.ok(texts.includes(PROMPTS.key[1]));
  assert.equal(find('Skip').style.display, '');
  assert.equal(find('Start Practice').style.display, 'none');
  find('Skip').click();
  find('Stop').click();
  assert.deepEqual(sent, [
    { f: 'drill-range', op: 'skip' },
    { f: 'drill-range', op: 'stop' },
  ]);

  touch = true;
  panelMod.panel(mk([1, 1, 0, 190, 100]));
  assert.ok(
    all(root)
      .map(n => n.textContent)
      .includes(PROMPTS.touch[1]),
  );

  touch = false;
  panelMod.panel(mk([6, 63, 1, 0, 0]));
  assert.equal(store.get('pk_drill_range_v1'), '1');
  assert.equal(find('Start Practice').style.display, '');
  find('Start Practice').click();
  assert.deepEqual(sent.at(-1), { f: 'drill-range', op: 'start' });
  assert.ok(all(root).some(n => n.textContent === 'Completed' && n.style.display === ''));

  store.clear();
  panelMod.panel({ ...base, inGame: false, f: {} });
  assert.equal(root.style.display, 'none');
  assert.doesNotThrow(() => panelMod.panel(null));
});
