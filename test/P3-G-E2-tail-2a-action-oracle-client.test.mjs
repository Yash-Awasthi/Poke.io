import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { oracleState, slotReason, dodgeReason, canSendOracle, sendOracle, oracleSummary, onSnapshot, drawHud, panel } from '../public/js/features/action-oracle.js';
import { COLORS } from '../public/js/tokens.js';

function deepFreeze(v) {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v)) deepFreeze(v[k]);
  }
  return v;
}

function baseState(mod) {
  const sent = [];
  const state = {
    id: 7,
    inGame: true,
    menu: false,
    replay: false,
    spectating: false,
    inDeath: false,
    me: { id: 7, a: 1.25 },
    snap: { p: { 7: { hp: 10, mh: 10, d: 0, rl: 0, pt: 0 } } },
    f: {
      'slot-cast': { p: { 7: { cd: [0, 0, 0, 0], mv: ['Tackle', 'Growl', 'Quick Attack', 'Ember'] } } },
      'emerald-controls': { p: { 7: [1, 0, 0, 0] } },
    },
    send(msg) {
      sent.push(msg);
    },
  };
  if (typeof mod === 'function') mod(state);
  return { state: deepFreeze(state), sent };
}

function makeElement(tag) {
  return {
    tagName: String(tag).toUpperCase(),
    id: '',
    className: '',
    type: '',
    textContent: '',
    title: '',
    disabled: false,
    style: {},
    attrs: {},
    children: [],
    listeners: {},
    parentNode: null,
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
    addEventListener(type, fn) {
      (this.listeners[type] || (this.listeners[type] = [])).push(fn);
    },
    appendChild(child) {
      this.children.push(child);
      child.parentNode = this;
      return child;
    },
    click() {
      for (const fn of this.listeners.click || []) fn();
    },
  };
}

function makeDoc() {
  const hud = makeElement('div');
  hud.id = 'hud';
  const find = (node, id) => {
    if (node.id === id) return node;
    for (const c of node.children || []) {
      const hit = find(c, id);
      if (hit) return hit;
    }
    return null;
  };
  return {
    hud,
    getElementById(id) {
      return find(hud, id);
    },
    createElement(tag) {
      return makeElement(tag);
    },
  };
}

function collectButtons(node) {
  const out = [];
  const walk = n => {
    if (n.tagName === 'BUTTON') out.push(n);
    for (const c of n.children || []) walk(c);
  };
  walk(node);
  return out;
}

test('oracleState classifies legal controls and frozen result', () => {
  const { state } = baseState();
  const res = oracleState(state);
  assert.equal(res.ok, true);
  assert.equal(res.why, '');
  assert.equal(res.slots.length, 4);
  for (let i = 0; i < 4; i++) {
    assert.deepEqual(res.slots[i], { slot: i, mv: state.f['slot-cast'].p[7].mv[i], legal: true, reason: '' });
  }
  assert.deepEqual(res.dodge, { legal: true, reason: '' });
  assert.deepEqual(res.aim, { legal: true, reason: '' });
  assert.ok(Object.isFrozen(res));
  assert.ok(Object.isFrozen(res.slots[0]));
  assert.equal(slotReason(state.snap.p[7], 'Tackle', 0), '');
  assert.equal(dodgeReason(state), '');
  const sum = oracleSummary(state);
  assert.deepEqual({ ...sum }, { ready: 4, total: 4, first: '', label: 'Slots ready 4/4' });
});

test('oracleState blocks not-playing, menu, replay, spectating, eliminated and respawning in order', () => {
  const cases = [
    [
      s => {
        s.inGame = false;
      },
      'Not playing.',
    ],
    [
      s => {
        s.menu = true;
      },
      'Not playing.',
    ],
    [
      s => {
        s.replay = true;
        s.inGame = false;
      },
      'Watching only.',
    ],
    [
      s => {
        s.spectating = true;
      },
      'Watching only.',
    ],
    [
      s => {
        s.id = null;
      },
      'Eliminated.',
    ],
    [
      s => {
        delete s.snap.p[7];
      },
      'Eliminated.',
    ],
    [
      s => {
        s.snap.p[7].d = 1;
      },
      'Respawning.',
    ],
    [
      s => {
        s.inDeath = true;
      },
      'Respawning.',
    ],
  ];
  for (const [mod, reason] of cases) {
    const { state } = baseState(mod);
    const res = oracleState(state);
    assert.equal(res.ok, false);
    assert.equal(res.why, reason);
    assert.equal(res.dodge.reason, reason);
    assert.equal(res.aim.legal, false);
    assert.equal(res.aim.reason, reason);
    for (const slot of res.slots) {
      assert.equal(slot.legal, false);
      assert.equal(slot.reason, reason);
    }
  }
  const none = oracleState(null);
  assert.equal(none.ok, false);
  assert.equal(none.why, 'Not playing.');
});

test('oracleState fails closed on missing or malformed fragments', () => {
  const noSlots = baseState(s => {
    delete s.f['slot-cast'];
  }).state;
  const a = oracleState(noSlots);
  assert.equal(a.ok, true);
  assert.equal(
    a.slots.every(s => !s.legal && s.reason === 'Waiting for move data.'),
    true,
  );
  assert.equal(a.dodge.legal, true);
  assert.equal(a.why, 'Waiting for move data.');

  const badSlots = baseState(s => {
    s.f['slot-cast'].p[7] = { cd: [0, 0, 0], mv: ['a', 'b', 'c', 'd'] };
  }).state;
  assert.equal(oracleState(badSlots).slots[0].reason, 'Waiting for move data.');

  const noDodge = baseState(s => {
    delete s.f['emerald-controls'];
  }).state;
  const d = oracleState(noDodge);
  assert.equal(d.ok, true);
  assert.equal(d.dodge.legal, false);
  assert.equal(d.dodge.reason, 'Waiting for dodge data.');
  assert.equal(
    d.slots.every(s => s.legal),
    true,
  );

  const badDodge = baseState(s => {
    s.f['emerald-controls'].p[7] = [1, 0, 0];
  }).state;
  assert.equal(oracleState(badDodge).dodge.reason, 'Waiting for dodge data.');
});

test('oracleState slot reasons: missing move, cooling and rolling', () => {
  const missing = baseState(s => {
    s.f['slot-cast'].p[7].mv[2] = '';
  }).state;
  const m = oracleState(missing);
  assert.equal(m.slots[2].legal, false);
  assert.equal(m.slots[2].reason, 'No move in this slot.');
  assert.equal(m.slots[0].legal, true);

  const cooling = baseState(s => {
    s.f['slot-cast'].p[7].cd[1] = 1.2;
  }).state;
  const c = oracleState(cooling);
  assert.equal(c.slots[1].legal, false);
  assert.equal(c.slots[1].reason, 'Cooling down (2s).');
  assert.equal(c.why, 'Cooling down (2s).');
  assert.equal(oracleSummary(cooling).label, 'Slots ready 3/4');

  const rolling = baseState(s => {
    s.snap.p[7].rl = 1;
  }).state;
  const r = oracleState(rolling);
  assert.equal(
    r.slots.every(s => !s.legal && s.reason === 'Rolling.'),
    true,
  );
  assert.equal(r.dodge.reason, 'Already rolling.');
  assert.equal(r.aim.legal, true);
  assert.equal(r.why, 'Rolling.');
});

test('oracleState dodge reasons: cooling, busy aiming and holding keeps slots legal', () => {
  const cooling = baseState(s => {
    s.f['emerald-controls'].p[7] = [1, 0, 0, 1.3];
  }).state;
  const c = oracleState(cooling);
  assert.equal(c.dodge.legal, false);
  assert.equal(c.dodge.reason, 'Dodge cooling down (2s).');
  assert.equal(c.why, 'Dodge cooling down (2s).');

  const noReady = baseState(s => {
    s.f['emerald-controls'].p[7] = [0, 0, 0, 0];
  }).state;
  assert.equal(oracleState(noReady).dodge.reason, 'Dodge cooling down (1s).');

  for (const row of [
    [1, 0.5, 0, 0],
    [1, 0, 1, 0],
  ]) {
    const busy = baseState(s => {
      s.f['emerald-controls'].p[7] = row;
    }).state;
    const b = oracleState(busy);
    assert.equal(b.dodge.legal, false);
    assert.equal(b.dodge.reason, 'Busy aiming.');
    assert.equal(
      b.slots.every(s => s.legal),
      true,
    );
  }
});

test('canSendOracle accepts only valid cast/dodge shapes with transport guards', () => {
  const { state } = baseState();
  const cast = { f: 'slot-cast', op: 'cast', slot: 1, aim: 1.25 };
  const okCast = canSendOracle(state, cast);
  assert.equal(okCast.ok, true);
  assert.deepEqual(okCast.msg, cast);
  const okDodge = canSendOracle(state, { f: 'emerald-controls', op: 'dodge' });
  assert.equal(okDodge.ok, true);
  assert.deepEqual(okDodge.msg, { f: 'emerald-controls', op: 'dodge' });

  for (const slot of [4, -1, 1.5, '1', null]) {
    assert.equal(canSendOracle(state, { ...cast, slot }).ok, false);
  }
  for (const aim of [NaN, Infinity, 8, -8, '1']) {
    assert.equal(canSendOracle(state, { ...cast, aim }).ok, false);
  }
  assert.equal(canSendOracle(state, { ...cast, op: 'hold' }).ok, false);
  assert.equal(canSendOracle(state, { ...cast, f: 'emerald-controls' }).ok, false);
  assert.equal(canSendOracle(state, { ...cast, op: 'dodge' }).ok, false);
  assert.equal(canSendOracle(state, { t: 'in', ix: 0, iy: 0, aim: 0 }).ok, false);
  assert.equal(canSendOracle(state, { ...cast, e: -1 }).ok, false);
  assert.equal(canSendOracle(state, { ...cast, e: 1.5 }).ok, false);
  const withTransport = canSendOracle(state, { ...cast, q: 2, n: 3, e: 4 });
  assert.equal(withTransport.ok, true);
  assert.deepEqual(withTransport.msg, { ...cast, q: 2, n: 3, e: 4 });

  const cooling = baseState(s => {
    s.f['slot-cast'].p[7].cd[0] = 2;
  }).state;
  assert.equal(canSendOracle(cooling, { ...cast, slot: 0 }).ok, false);
  assert.equal(canSendOracle(cooling, { ...cast, slot: 1 }).ok, true);
  const dead = baseState(s => {
    s.snap.p[7].d = 1;
  }).state;
  assert.equal(canSendOracle(dead, cast).ok, false);
  assert.equal(canSendOracle(dead, { f: 'emerald-controls', op: 'dodge' }).ok, false);

  assert.doesNotThrow(() => canSendOracle(null, cast));
  assert.equal(canSendOracle(null, cast).ok, false);
  assert.equal(canSendOracle(state, null).ok, false);
  assert.equal(sendOracle(state, { ...cast, op: 'hold' }).ok, false);
});

test('panel disables illegal controls, sets title/aria and sends only legal clicks', () => {
  const doc = makeDoc();
  globalThis.document = doc;
  try {
    const { state, sent } = baseState(s => {
      s.f['slot-cast'].p[7].cd[0] = 2.5;
      s.f['emerald-controls'].p[7] = [1, 0, 0, 0.4];
    });
    const root = panel(state);
    assert.ok(root);
    assert.equal(root.id, 'feat-action-oracle');
    assert.equal(root.parentNode, doc.hud);
    let btns = collectButtons(root);
    assert.equal(btns.length, 5);
    assert.equal(btns[0].disabled, true);
    assert.equal(btns[0].title, 'Cooling down (3s).');
    assert.equal(btns[0].attrs['aria-disabled'], 'true');
    assert.equal(btns[0].style.color, COLORS.disabledFg);
    assert.equal(btns[1].disabled, false);
    assert.equal(btns[1].title, '');
    assert.equal(btns[1].attrs['aria-disabled'], 'false');
    assert.equal(btns[1].style.color, COLORS.ink);
    assert.equal(btns[4].disabled, true);
    assert.equal(btns[4].title, 'Dodge cooling down (1s).');
    const why = root.children.find(c => c.className === 'feat-oracle-why');
    assert.equal(why.textContent, 'Why: Cooling down (3s).');

    btns[1].click();
    assert.deepEqual(sent, [{ f: 'slot-cast', op: 'cast', slot: 1, aim: 1.25 }]);
    btns[0].click();
    assert.equal(sent.length, 1);

    const again = panel(state);
    assert.equal(again, root);
    btns = collectButtons(again);
    assert.equal(btns.length, 5);

    const legal = baseState();
    const root2 = panel(legal.state);
    assert.equal(root2, root);
    btns = collectButtons(root2);
    assert.equal(btns[0].disabled, false);
    btns[4].click();
    assert.deepEqual(legal.sent[legal.sent.length - 1], { f: 'emerald-controls', op: 'dodge' });
    btns[0].click();
    assert.deepEqual(legal.sent[legal.sent.length - 1], { f: 'slot-cast', op: 'cast', slot: 0, aim: 1.25 });

    const throwing = baseState(s => {
      s.send = () => {
        throw new Error('boom');
      };
    });
    panel(throwing.state);
    assert.doesNotThrow(() => collectButtons(root)[2].click());

    assert.equal(
      panel(
        baseState(s => {
          s.menu = true;
        }).state,
      ),
      null,
    );
    assert.equal(
      panel(
        baseState(s => {
          s.replay = true;
        }).state,
      ),
      null,
    );
  } finally {
    delete globalThis.document;
  }
  assert.equal(panel(baseState().state), null);
  assert.doesNotThrow(() => panel(null));
});

test('drawHud draws the chip only in active play with a disabled control and clamps to canvas', () => {
  const makeCtx = (w, h) => ({
    canvas: { width: w, height: h },
    fills: [],
    rects: [],
    texts: [],
    fillStyle: '',
    font: '',
    fillRect(x, y, rw, rh) {
      this.fills.push(this.fillStyle);
      this.rects.push([x, y, rw, rh]);
    },
    fillText(t, x, y) {
      this.fills.push(this.fillStyle);
      this.texts.push({ t, x, y });
    },
    save() {},
    restore() {},
  });

  const cooling = baseState(s => {
    s.f['slot-cast'].p[7].cd[0] = 2.5;
  });
  onSnapshot(cooling.state, cooling.state.f);
  const ctx = makeCtx(320, 180);
  drawHud(ctx, cooling.state);
  assert.equal(ctx.rects.length, 1);
  assert.equal(ctx.texts[0].t, 'Slots ready 3/4');
  assert.equal(ctx.texts[1].t, 'Cooling down (3s).');
  assert.ok(ctx.fills.includes(COLORS.scrim));
  assert.ok(ctx.fills.includes(COLORS.onDark));
  assert.ok(ctx.fills.includes(COLORS.gold));
  const [rx, ry, rw, rh] = ctx.rects[0];
  assert.ok(rx >= 0 && ry >= 0 && rx + rw <= 320 && ry + rh <= 180);

  const menuCtx = makeCtx(320, 180);
  drawHud(
    menuCtx,
    baseState(s => {
      s.menu = true;
    }).state,
  );
  assert.equal(menuCtx.rects.length, 0);
  const replayCtx = makeCtx(320, 180);
  drawHud(
    replayCtx,
    baseState(s => {
      s.replay = true;
    }).state,
  );
  assert.equal(replayCtx.rects.length, 0);

  const small = makeCtx(20, 10);
  drawHud(small, cooling.state);
  assert.equal(small.rects.length, 1);
  assert.ok(small.rects[0][0] >= 0 && small.rects[0][1] >= 0);

  const legal = baseState();
  onSnapshot(legal.state, legal.state.f);
  const legalCtx = makeCtx(320, 180);
  drawHud(legalCtx, legal.state);
  assert.equal(legalCtx.rects.length, 0);

  assert.doesNotThrow(() => drawHud(null, cooling.state));
});

test('source uses token palette only, no raw hex or localStorage', () => {
  const src = readFileSync(new URL('../public/js/features/action-oracle.js', import.meta.url), 'utf8');
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(src), false);
  assert.equal(/localStorage/.test(src), false);
  assert.ok(src.includes("from '../tokens.js'"));
});
