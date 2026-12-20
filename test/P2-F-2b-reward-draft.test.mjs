import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import shared, { DRAFT, draftOf } from '../shared/features/reward-draft.js';
import client from '../public/js/features/reward-draft.js';
import { createStreams, fork } from '../shared/rng.js';

const F = 'reward-draft';

function human(id, extra = {}) {
  return { id, hp: 20, mh: 100, x: 12, y: 34, dead: false, bot: false, wild: false, npc: false, ...extra };
}

function makeWorld(seed = 1234, withStream = false) {
  const w = {
    seed,
    over: false,
    fx: [],
    players: new Map(),
    gains: [],
    orbs: [],
    gain(p, amt) {
      this.gains.push({ id: p.id, amt });
    },
    spawnOrb(k, x, y) {
      this.orbs.push({ k, x, y });
    },
  };
  if (withStream) {
    const streams = createStreams(seed);
    w.stream = tag => streams.stream(tag);
    w.streamState = () => streams.states();
  }
  return w;
}

function scriptedWorld(values) {
  const w = makeWorld(1, false);
  let i = 0;
  w.stream = () => ({
    next() {
      if (i >= values.length) throw new Error('scripted stream exhausted');
      return values[i++];
    },
  });
  return w;
}

function add(w, p) {
  w.players.set(p.id, p);
  return p;
}

function send(w, p, op, ix) {
  const msg = ix === undefined ? { f: F, op } : { f: F, op, ix };
  shared.input(w, p, msg);
}

function rowOfSnap(w, id) {
  return shared.snapshot(w)?.p?.[String(id)] || null;
}

function openWith(w, p) {
  send(w, p, 'open');
  return rowOfSnap(w, p.id);
}

test('module shape, frozen constants and weak-map reset on init', () => {
  assert.equal(shared.id, F);
  assert.equal(shared.on, true);
  assert.equal(Object.isFrozen(DRAFT), true);
  assert.deepEqual([DRAFT.size, DRAFT.rerollsMax, DRAFT.tierMax], [3, 2, 3]);
  assert.equal(DRAFT.orb, 'rare-candy');
  const w = makeWorld(5, true);
  const p = add(w, human(1));
  openWith(w, p);
  assert.ok(rowOfSnap(w, 1));
  shared.init(w);
  assert.equal(shared.snapshot(w), undefined);
  assert.equal(draftOf(w, 1), null);
});

test('deterministic choice sequence for fixed seed and stream handle', () => {
  const a = createStreams(77).stream(F);
  const b = fork(77, F);
  for (let i = 0; i < 8; i++) assert.equal(a.next(), b.next());

  const run = () => {
    const w = makeWorld(77, true);
    const p = add(w, human(1));
    const seq = [];
    openWith(w, p);
    seq.push(draftOf(w, 1).choices.map(c => [c.kindIdx, c.tier]));
    send(w, p, 'reroll');
    seq.push(draftOf(w, 1).choices.map(c => [c.kindIdx, c.tier]));
    send(w, p, 'reroll');
    seq.push(draftOf(w, 1).choices.map(c => [c.kindIdx, c.tier]));
    return seq;
  };
  const s1 = run();
  const s2 = run();
  assert.deepEqual(s1, s2);
  assert.equal(s1.length, 3);
  for (const roll of s1) assert.equal(roll.length, 3);

  const w1 = makeWorld(42);
  const w2 = makeWorld(42);
  const p1 = add(w1, human(1));
  const p2 = add(w2, human(2));
  openWith(w1, p1);
  openWith(w2, p2);
  assert.deepEqual(
    draftOf(w1, 1).choices.map(c => [c.kindIdx, c.tier]),
    draftOf(w2, 2).choices.map(c => [c.kindIdx, c.tier]),
  );
});

test('tier rolls stay in 1..3 and weigh low tiers more often at base luck', () => {
  const counts = [0, 0, 0, 0];
  for (let seed = 1; seed <= 400; seed++) {
    const w = makeWorld(seed, true);
    const p = add(w, human(1));
    openWith(w, p);
    const row = rowOfSnap(w, 1);
    for (const c of row[5]) {
      assert.ok(c[1] >= 1 && c[1] <= 3);
      counts[c[1]]++;
    }
  }
  assert.equal(counts[1] + counts[2] + counts[3], 1200);
  assert.ok(counts[1] > counts[2], 'tier 1 should dominate at base luck');
  assert.ok(counts[2] > counts[3], 'tier 2 should beat tier 3 at base luck');
});

test('luck base uses bond and held item, clamped', () => {
  const w = makeWorld(9, true);
  const plain = add(w, human(1));
  const bond = add(w, human(2, { bd: 30 }));
  const item = add(w, human(3, { item: 'shiny-charm' }));
  const both = add(w, human(4, { bd: 25, item: 'x' }));
  assert.equal(openWith(w, plain)[2], 8);
  assert.equal(openWith(w, bond)[2], 12);
  assert.equal(openWith(w, item)[2], 10);
  assert.equal(openWith(w, both)[2], 14);
});

test('reroll cap and doubling luck', () => {
  const w = makeWorld(9, true);
  const p = add(w, human(1, { bd: 30, item: 'x' }));
  assert.equal(openWith(w, p)[2], 14);
  send(w, p, 'reroll');
  assert.equal(rowOfSnap(w, 1)[2], 28);
  assert.equal(rowOfSnap(w, 1)[3], 1);
  send(w, p, 'reroll');
  assert.equal(rowOfSnap(w, 1)[2], 50);
  assert.equal(rowOfSnap(w, 1)[3], 2);
  const before = JSON.stringify(w.streamState());
  const fxBefore = w.fx.length;
  send(w, p, 'reroll');
  assert.equal(rowOfSnap(w, 1)[3], 2);
  assert.equal(JSON.stringify(w.streamState()), before, 'capped reroll draws nothing');
  assert.equal(w.fx.length, fxBefore, 'capped reroll adds no txt');
});

test('lock toggles, requires tier >= 2 and pins slot 0 across rerolls', () => {
  const w = scriptedWorld([
    0,
    0.99,
    0,
    0.1,
    0,
    0.1, // open: [{exp,3},{exp,1},{exp,1}] at luck .08
    0.5,
    0.1,
    0.99,
    0.1,
    0.1, // reroll 1: slot0 kind heal tier pinned 3
    0.1,
    0.1,
    0.1,
    0.1,
    0.1,
    0.1, // reroll 2: unlocked, low tier draws
  ]);
  const p = add(w, human(1));
  openWith(w, p);
  assert.equal(draftOf(w, 1).tier, 3);
  send(w, p, 'lock');
  assert.equal(rowOfSnap(w, 1)[4], 3);
  send(w, p, 'reroll');
  let d = draftOf(w, 1);
  assert.equal(d.choices[0].tier, 3, 'locked tier pinned to slot 0');
  assert.equal(d.choices[0].kindIdx, 1);
  assert.equal(d.lock, 3);
  send(w, p, 'lock');
  d = draftOf(w, 1);
  assert.equal(d.lock, null);
  assert.equal(rowOfSnap(w, 1)[4], 0);
  send(w, p, 'reroll');
  assert.equal(draftOf(w, 1).choices[0].tier, 1, 'unlocked slot rolls normally');

  const low = scriptedWorld([0, 0.1, 0, 0.1, 0, 0.1]);
  const q = add(low, human(2));
  openWith(low, q);
  const fxN = low.fx.length;
  send(low, q, 'lock');
  assert.equal(draftOf(low, 2).lock, null);
  assert.equal(low.fx.length, fxN, 'nothing worth locking is a silent no-op');
});

test('pick applies exp, heal and orb once then closes the draft', () => {
  const roll = () => [0, 0.94, 0.4, 0.94, 0.8, 0.94]; // kinds 0,1,2 at tier 2

  const we = scriptedWorld(roll());
  const pe = add(we, human(1));
  openWith(we, pe);
  assert.deepEqual(
    draftOf(we, 1).choices.map(c => [c.kindIdx, c.tier]),
    [
      [0, 2],
      [1, 2],
      [2, 2],
    ],
  );
  send(we, pe, 'pick', 0);
  assert.equal(we.gains.length, 1);
  assert.equal(we.gains[0].amt, Math.round(6 * 2 * 1.08));
  assert.equal(rowOfSnap(we, 1)[0], 0);
  assert.deepEqual(rowOfSnap(we, 1)[5], []);
  const fxN = we.fx.length;
  send(we, pe, 'pick', 0);
  assert.equal(we.gains.length, 1, 'second pick is ignored');
  assert.equal(we.fx.length, fxN);

  const wh = scriptedWorld(roll());
  const ph = add(wh, human(1, { hp: 20, mh: 100 }));
  openWith(wh, ph);
  send(wh, ph, 'pick', 1);
  assert.equal(ph.hp, 90);
  const hx = scriptedWorld(roll());
  const px = add(hx, human(1, { hp: 80, mh: 100 }));
  openWith(hx, px);
  send(hx, px, 'pick', 1);
  assert.equal(px.hp, 100, 'heal caps at max hp');

  const wo = scriptedWorld(roll());
  const po = add(wo, human(7));
  openWith(wo, po);
  send(wo, po, 'pick', 2);
  assert.deepEqual(wo.orbs, [{ k: 'rare-candy', x: 12, y: 34 }]);
  assert.equal(draftOf(wo, 7).open, false);
  send(wo, po, 'pick', 2);
  assert.equal(wo.orbs.length, 1, 'orb reward applies exactly once');
});

test('invalid, closed and out-of-range inputs do nothing and draw no RNG', () => {
  const w = makeWorld(31, true);
  const p = add(w, human(1));
  const dead = add(w, human(2, { dead: true }));
  const bot = add(w, human(3, { bot: true }));
  const wild = add(w, human(4, { wild: true }));
  const npc = add(w, human(5, { npc: true }));
  const state0 = () => JSON.stringify(w.streamState());

  send(w, p, 'pick', 0);
  send(w, p, 'reroll');
  send(w, p, 'lock');
  shared.input(w, p, { f: 'other', op: 'open' });
  assert.equal(shared.snapshot(w), undefined);
  assert.equal(w.fx.length, 0);
  assert.equal(state0(), JSON.stringify({}), 'no stream created/drawn while closed');

  openWith(w, p);
  const row = rowOfSnap(w, 1);
  const rng = state0();
  const fx = w.fx.length;
  send(w, p, 'open');
  shared.input(w, p, { f: 'other', op: 'reroll' });
  for (const ix of [-1, 3, 1.5, '0', undefined, null]) send(w, p, 'pick', ix);
  send(w, p, 'bogus');
  for (const q of [dead, bot, wild, npc]) openWith(w, q);
  assert.equal(JSON.stringify(w.streamState()), rng);
  assert.equal(w.fx.length, fx);
  assert.deepEqual(rowOfSnap(w, 1), row);
  assert.equal(shared.snapshot(w).p['2'], undefined);
  assert.equal(shared.snapshot(w).p['3'], undefined);
  assert.equal(shared.snapshot(w).p['4'], undefined);
  assert.equal(shared.snapshot(w).p['5'], undefined);

  w.over = true;
  send(w, p, 'pick', 0);
  assert.deepEqual(rowOfSnap(w, 1), row);
  assert.equal(w.gains.length, 0);
});

test('level-up event opens one draft per human and ignores repeated events', () => {
  const w = makeWorld(13, true);
  const p = add(w, human(1));
  const bot = add(w, human(2, { bot: true }));
  const dead = add(w, human(3, { dead: true }));
  shared.onEvent(w, { k: 'lvl', id: bot.id });
  shared.onEvent(w, { k: 'lvl', id: dead.id });
  shared.onEvent(w, { k: 'ko', id: p.id });
  assert.equal(shared.snapshot(w), undefined);

  shared.onEvent(w, { k: 'lvl', id: p.id });
  const row = rowOfSnap(w, 1);
  assert.equal(row[0], 1);
  assert.equal(row[5].length, 3);
  const rng = JSON.stringify(w.streamState());
  const fx = w.fx.length;
  shared.onEvent(w, { k: 'lvl', id: p.id });
  assert.equal(JSON.stringify(w.streamState()), rng, 'second level-up does not redraw while open');
  assert.equal(w.fx.length, fx);
  assert.deepEqual(rowOfSnap(w, 1), row);
});

test('snapshot caps 4 rows sorted by id, undefined when empty, frozen draft copy, isolated worlds', () => {
  const w = makeWorld(17, true);
  assert.equal(shared.snapshot(w), undefined);
  for (const id of [7, 2, 9, 1, 5]) {
    const p = add(w, human(id));
    openWith(w, p);
  }
  const snap = shared.snapshot(w);
  assert.deepEqual(Object.keys(snap.p), ['1', '2', '5', '7']);
  assert.ok(JSON.stringify(snap).length <= 2048);
  for (const row of Object.values(snap.p)) {
    assert.equal(row[0], 1);
    assert.equal(row[5].length, 3);
    for (const c of row[5]) assert.ok(c[0] >= 0 && c[0] <= 2 && c[1] >= 1 && c[1] <= 3);
  }
  const d = draftOf(w, 2);
  assert.equal(Object.isFrozen(d), true);
  assert.equal(Object.isFrozen(d.choices), true);
  assert.equal(Object.isFrozen(d.choices[0]), true);
  assert.equal(draftOf(w, 999), null);

  const w2 = makeWorld(17, true);
  assert.equal(shared.snapshot(w2), undefined);
  assert.equal(draftOf(w2, 1), null);
  const p2 = add(w2, human(1));
  openWith(w2, p2);
  assert.deepEqual(Object.keys(shared.snapshot(w2).p), ['1']);
  assert.equal(shared.snapshot(w).p['1'].length, 6);
});

test('no clock/host randomness/profile storage and no extra own keys', () => {
  const files = [new URL('../shared/features/reward-draft.js', import.meta.url), new URL('../public/js/features/reward-draft.js', import.meta.url)];
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    assert.equal(/Math\.random|\bDate\b|localStorage|sessionStorage|world\.featureState/.test(src), false, String(f));
  }
  const w = makeWorld(21, true);
  const p = add(w, human(1, { bd: 25 }));
  const wk = Object.keys(w).sort();
  const pk = Object.keys(p).sort();
  openWith(w, p);
  send(w, p, 'reroll');
  send(w, p, 'lock');
  send(w, p, 'pick', 0);
  assert.deepEqual(Object.keys(w).sort(), wk);
  assert.deepEqual(Object.keys(p).sort(), pk);
});

test('client module guards keys, sends paired actions and draws/skips cards', () => {
  assert.equal(client.id, F);
  assert.equal(client.on, true);
  assert.equal(typeof client.onSnapshot, 'function');
  assert.equal(typeof client.panel, 'function');

  const row = [
    1,
    2,
    8,
    0,
    0,
    [
      [0, 2],
      [1, 2],
      [2, 3],
    ],
  ];
  const mk = (r, extra = {}) => {
    const sent = [];
    return { state: { id: 3, inGame: true, W: 800, H: 600, f: r ? { [F]: { p: { 3: r } } } : {}, send: m => sent.push(m), ...extra }, sent };
  };

  let { state, sent } = mk(row);
  assert.equal(client.keys.Digit1(state), true);
  assert.equal(client.keys.Digit2(state), true);
  assert.equal(client.keys.Digit3(state), true);
  assert.equal(client.keys.KeyR(state), true);
  assert.equal(client.keys.KeyL(state), true);
  assert.deepEqual(sent, [
    { f: F, op: 'pick', ix: 0 },
    { f: F, op: 'pick', ix: 1 },
    { f: F, op: 'pick', ix: 2 },
    { f: F, op: 'reroll' },
    { f: F, op: 'lock' },
  ]);

  ({ state, sent } = mk([0, 0, 8, 0, 0, []]));
  for (const k of Object.keys(client.keys)) assert.ok(!client.keys[k](state));
  assert.equal(sent.length, 0, 'closed draft sends nothing');
  ({ state, sent } = mk(row, { inGame: false }));
  for (const k of Object.keys(client.keys)) assert.ok(!client.keys[k](state));
  ({ state, sent } = mk(row, { send: null }));
  for (const k of Object.keys(client.keys)) assert.ok(!client.keys[k](state));
  assert.equal(client.keys.Digit1(null), false);
  assert.equal(client.keys.KeyR(undefined), false);
  ({ state, sent } = mk([
    1,
    2,
    50,
    2,
    3,
    [
      [0, 2],
      [1, 2],
      [2, 3],
    ],
  ]));
  assert.ok(!client.keys.KeyR(state), 'reroll at cap is not sent');
  assert.equal(sent.length, 0);

  const ctxTexts = [];
  const ctx = {
    canvas: { width: 800, height: 600 },
    texts: ctxTexts,
    rects: 0,
    save() {},
    restore() {},
    fillRect() {
      this.rects++;
    },
    strokeRect() {},
    fillText(t) {
      ctxTexts.push(String(t));
    },
  };
  const closed = mk(null);
  client.drawHud(ctx, closed.state);
  client.drawHud(ctx, mk([0, 0, 8, 0, 0, []]).state);
  assert.equal(ctx.rects, 0);
  assert.equal(ctxTexts.length, 0);
  client.drawHud(ctx, mk(row).state);
  assert.equal(ctx.rects, 3);
  const joined = ctxTexts.join('|');
  assert.ok(joined.includes('EXP') && joined.includes('HEAL') && joined.includes('ORB'));
  assert.ok(joined.includes('[1]') && joined.includes('[3]') && joined.includes('T3'));
  assert.ok(joined.includes('R reroll 0/2') && joined.includes('luck 8%'));
  client.drawHud(null, mk(row).state);
  client.drawHud(ctx, null);
  client.panel(null);
  client.onSnapshot(null);
});

test('client panel mounts a direct #hud overlay root with pick/reroll/lock buttons', () => {
  const prev = globalThis.document;
  const hud = {
    children: [],
    appendChild(c) {
      this.children.push(c);
      return c;
    },
  };
  globalThis.document = {
    getElementById(id) {
      return id === 'hud' ? hud : null;
    },
    createElement(tag) {
      const el = {
        tagName: String(tag).toUpperCase(),
        id: '',
        type: '',
        textContent: '',
        hidden: false,
        disabled: false,
        style: { cssText: '', display: '' },
        attrs: {},
        children: [],
        listeners: {},
        setAttribute(k, v) {
          this.attrs[k] = String(v);
        },
        getAttribute(k) {
          return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
        },
        removeAttribute(k) {
          delete this.attrs[k];
        },
        appendChild(c) {
          this.children.push(c);
          return c;
        },
        addEventListener(ev, fn) {
          (this.listeners[ev] || (this.listeners[ev] = [])).push(fn);
        },
      };
      return el;
    },
  };
  try {
    const sent = [];
    const state = {
      id: 3,
      inGame: true,
      f: {
        [F]: {
          p: {
            3: [
              1,
              2,
              16,
              1,
              2,
              [
                [0, 2],
                [1, 3],
                [2, 1],
              ],
            ],
          },
        },
      },
      send: m => sent.push(m),
    };
    client.panel(state);
    const root = hud.children.find(c => c.id === 'feat-reward-draft');
    assert.ok(root, 'panel root is a direct #hud child');
    assert.equal(root.getAttribute('data-feat-overlay'), '1');
    assert.equal(root.hidden, false);
    const buttons = root.children.filter(c => c.tagName === 'BUTTON');
    assert.ok(buttons.length >= 5);
    const info = root.children.find(c => c.tagName === 'SPAN');
    assert.ok(info.textContent.includes('Luck 16%') && info.textContent.includes('rerolls 1/2') && info.textContent.includes('locked T2'));
    assert.ok(buttons.some(b => b.textContent.includes('EXP') && b.textContent.includes('T2')));
    const pick0 = buttons.find(b => b.textContent.startsWith('1 '));
    pick0.listeners.click[0]();
    assert.deepEqual(sent[0], { f: F, op: 'pick', ix: 0 });
    buttons.find(b => b.textContent === 'Reroll').listeners.click[0]();
    assert.deepEqual(sent[1], { f: F, op: 'reroll' });
    buttons.find(b => b.textContent === 'Unlock').listeners.click[0]();
    assert.deepEqual(sent[2], { f: F, op: 'lock' });

    client.panel({ id: 3, inGame: true, f: {}, send: m => sent.push(m) });
    assert.equal(root.hidden, true);
    assert.equal(root.getAttribute('data-feat-overlay'), null);
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
});
