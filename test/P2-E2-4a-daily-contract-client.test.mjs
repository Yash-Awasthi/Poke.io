import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import mod, { onSnapshot, drawHud, panel } from '../public/js/features/daily-contract.js';

class El {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.children = [];
    this.parentNode = null;
    this.attributes = {};
    this.style = {};
    this.id = '';
    this.className = '';
    this.disabled = false;
    this.type = '';
    this.onclick = null;
    this._text = '';
  }
  get textContent() {
    if (!this.children.length) return this._text;
    return this._text + this.children.map(c => c.textContent).join(' ');
  }
  set textContent(v) {
    this._text = String(v);
    this.children = [];
  }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  removeChild(child) {
    const i = this.children.indexOf(child);
    if (i >= 0) {
      this.children.splice(i, 1);
      child.parentNode = null;
    }
    return child;
  }
  setAttribute(k, v) {
    this.attributes[k] = String(v);
    if (k === 'id') this.id = String(v);
  }
  getAttribute(k) {
    return this.attributes[k] ?? null;
  }
  click() {
    if (!this.disabled && typeof this.onclick === 'function') this.onclick();
  }
  all() {
    return [this, ...this.children.flatMap(c => c.all())];
  }
}

class Doc {
  constructor() {
    this.hud = new El('div', this);
    this.hud.id = 'hud';
  }
  createElement(tag) {
    return new El(tag, this);
  }
  getElementById(id) {
    return this.hud.all().find(n => n.id === id) || null;
  }
}

function withDoc(fn) {
  const prev = globalThis.document;
  const doc = new Doc();
  globalThis.document = doc;
  try {
    fn(doc);
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
}

function reset() {
  onSnapshot({ id: 'p1', snap: { t: -1 } }, null);
  onSnapshot({ id: 'p1', snap: { t: 0 } }, null);
}

function feed(state, frag) {
  onSnapshot(state, { 'daily-contract': frag });
}

function mkState(opts = {}) {
  const sent = [];
  const state = {
    id: 'p1',
    me: { id: 'p1' },
    inGame: true,
    now: 1000,
    W: 800,
    H: 600,
    snap: { t: 1000 },
    send(msg) {
      sent.push(msg);
    },
    ...opts,
  };
  return { state, sent };
}

function mkCtx() {
  const calls = [];
  return {
    canvas: { width: 800, height: 600 },
    calls,
    save() {
      calls.push(['save']);
    },
    restore() {
      calls.push(['restore']);
    },
    fillRect(...a) {
      calls.push(['fillRect', ...a]);
    },
    strokeRect(...a) {
      calls.push(['strokeRect', ...a]);
    },
    fillText(text, x, y) {
      calls.push(['fillText', text, x, y]);
    },
  };
}

function texts(ctx) {
  return ctx.calls.filter(c => c[0] === 'fillText').map(c => c[1]);
}

function rowEls(root) {
  return root.children.filter(c => c.className === 'feat-daily-contract-row');
}

function btnFor(root, uid) {
  const row = rowEls(root).find(r => r.getAttribute('data-uid') === uid);
  return row.children.find(c => c.tagName === 'BUTTON');
}

function deepFreeze(v) {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v)) deepFreeze(v[k]);
  }
  return v;
}

test('client module shape', () => {
  assert.equal(mod.id, 'daily-contract');
  assert.equal(mod.on, true);
  assert.equal(typeof mod.onSnapshot, 'function');
  assert.equal(typeof mod.drawHud, 'function');
  assert.equal(typeof mod.panel, 'function');
  assert.equal(mod.keys, undefined);
});

test('fragment parses, clamps, truncates, caps at 6, and HUD prefers done READY', () => {
  reset();
  const long = 'x'.repeat(40);
  const { state } = mkState();
  const frag = {
    d: '2026-12-20',
    c: [
      ['a', 'Collect', 5, 99, 'active', 'Reward A'],
      ['b', long, 4, -3, 'done', long],
      ['c', 'Third', 2, 1, 'complete', 'R3'],
      ['d', 'Fourth', 1, 1, 3, 'R4'],
      ['bad1'],
      ['', 'No uid', 1, 0, 'active', 'x'],
      ['bad2', 'Zero need', 0, 0, 'active', 'x'],
      ['bad3', 'Bad status', 2, 1, 'weird', 'x'],
      null,
      ['e', 'Fifth', '3', '7', 2, 'R5'],
      ['f', 'Sixth', 2, 0, 'expired', 'R6'],
      ['g', 'Seventh', 2, 0, 'active', 'R7'],
    ],
  };
  withDoc(() => {
    feed(state, frag);
    const root = panel(state);
    assert.ok(root);
    assert.equal(root.id, 'feat-daily-contract');
    assert.equal(root.parentNode, globalThis.document.hud);
    const rows = rowEls(root);
    assert.equal(rows.length, 6);
    assert.equal(rows[0].children[0].textContent, 'Collect');
    assert.equal(rows[0].children[1].textContent, '5/5');
    assert.equal(rows[1].children[0].textContent, 'x'.repeat(28));
    assert.equal(rows[1].children[1].textContent, '0/4');
    assert.equal(rows[1].children[3].textContent, 'x'.repeat(28));
    assert.equal(rows[2].children[2].textContent, 'complete');
    assert.equal(rows[3].children[2].textContent, 'expired');
    assert.equal(rows[4].children[1].textContent, '3/3');
    assert.equal(rows[4].children[2].textContent, 'claimed');
    assert.equal(rows[5].children[2].textContent, 'expired');
  });
  const ctx = mkCtx();
  drawHud(ctx, state);
  const t = texts(ctx);
  assert.equal(t.length, 1);
  assert.ok(t[0].includes('x'.repeat(28)));
  assert.ok(t[0].includes('0/4 READY'));
  assert.equal(ctx.font, 'bold 12px sans-serif');
});

test('HUD falls back to active and hides for empty, attract, menu, replay or absent me', () => {
  reset();
  const { state } = mkState();
  const ctx = mkCtx();
  feed(state, {
    d: 'd1',
    c: [
      ['u1', 'Walk', 10, 2, 'active', 'R'],
      ['u2', 'Done', 3, 3, 'done', 'R'],
    ],
  });
  drawHud(ctx, state);
  assert.match(texts(ctx)[0], /Done 3\/3 READY/);

  feed(state, {
    d: 'd1',
    c: [
      ['u1', 'Walk', 10, 2, 'active', 'R'],
      ['u3', 'Claim', 1, 1, 'claimed', 'R'],
    ],
  });
  ctx.calls.length = 0;
  drawHud(ctx, state);
  assert.deepEqual(texts(ctx), ['Walk 2/10']);

  for (const bad of [
    { ...state, menu: true },
    { ...state, replay: true },
    { ...state, me: null },
    { ...state, id: null },
  ]) {
    ctx.calls.length = 0;
    drawHud(ctx, bad);
    assert.equal(texts(ctx).length, 0);
  }
  ctx.calls.length = 0;
  drawHud(null, state);
  drawHud({}, state);
  assert.doesNotThrow(() => drawHud({ fillText() {} }, state));
  feed(state, null);
  ctx.calls.length = 0;
  drawHud(ctx, state);
  assert.equal(texts(ctx).length, 0);
});

test('per-player fragment shape adapts for the current player id', () => {
  reset();
  const { state } = mkState({ id: 'p7' });
  withDoc(() => {
    feed(state, {
      d: '2026-12-21',
      p: {
        p7: [['u9', 'Fish', 2, 1, 'active', 'Rod']],
        p8: [['u8', 'Other', 1, 1, 'done', 'X']],
      },
    });
    let root = panel(state);
    let rows = rowEls(root);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].children[0].textContent, 'Fish');

    feed(state, { p: { p7: { d: '2026-12-22', c: [['u10', 'Mine', 1, 1, 'done', 'Badge']] } } });
    root = panel(state);
    assert.ok(root.textContent.includes('2026-12-22'));
    assert.ok(root.textContent.includes('Mine'));
    rows = rowEls(root);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].children[2].textContent, 'complete');
  });
});

test('missing fragment clears UI; null state and missing document never throw', () => {
  reset();
  const { state } = mkState();
  withDoc(doc => {
    feed(state, { d: 'd1', c: [['u1', 'A', 1, 0, 'active', 'R']] });
    assert.ok(panel(state));
    feed(state, null);
    assert.equal(panel(state), null);
    assert.equal(doc.getElementById('feat-daily-contract'), null);
    feed(state, { d: 'd1', c: [] });
    assert.equal(panel(state), null);
  });
  const prev = globalThis.document;
  delete globalThis.document;
  try {
    assert.equal(panel(state), null);
    assert.doesNotThrow(() => onSnapshot(undefined, undefined));
    assert.doesNotThrow(() => drawHud(null, state));
    assert.doesNotThrow(() => drawHud({}, null));
  } finally {
    if (prev !== undefined) globalThis.document = prev;
  }
});

test('panel renders rows, memoizes DOM, and sets disabled states without mutating frozen state/f', () => {
  reset();
  const sent = [];
  const frag = {
    d: '2026-12-20',
    c: [
      ['a', 'Active task', 2, 1, 'active', 'Small prize'],
      ['b', 'Done task', 3, 3, 'done', 'Big prize'],
      ['c', 'Claimed task', 1, 1, 'claimed', 'Old prize'],
      ['e', 'Expired task', 4, 1, 'expired', 'Lost prize'],
    ],
  };
  const state = {
    id: 'p1',
    me: { id: 'p1' },
    inGame: true,
    now: 1000,
    W: 800,
    H: 600,
    snap: { t: 1000 },
    f: { 'daily-contract': frag },
    send(m) {
      sent.push(m);
    },
  };
  deepFreeze(frag);
  deepFreeze(state);
  withDoc(doc => {
    onSnapshot(state, state.f);
    const root1 = panel(state);
    assert.ok(root1);
    assert.equal(root1.id, 'feat-daily-contract');
    assert.equal(root1.parentNode, doc.hud);
    assert.equal(root1.getAttribute('data-feat-overlay'), null);
    assert.ok(root1.textContent.includes('2026-12-20'));
    const rows = rowEls(root1);
    assert.equal(rows.length, 4);
    const buttons = rows.map(r => r.children.find(c => c.tagName === 'BUTTON'));
    assert.deepEqual(
      buttons.map(b => b.disabled),
      [true, false, true, true],
    );
    assert.ok(rows[0].textContent.includes('1/2'));
    assert.ok(rows[0].textContent.includes('active'));
    assert.ok(rows[0].textContent.includes('Small prize'));
    assert.equal(panel(state), root1);
    drawHud(mkCtx(), state);

    const rootOff = panel({ ...state, inGame: false });
    assert.equal(rootOff, root1);
    assert.deepEqual(
      rowEls(rootOff).map(r => r.children.find(c => c.tagName === 'BUTTON').disabled),
      [true, true, true, true],
    );
    const rootNoSend = panel({ ...state, send: undefined });
    assert.equal(btnFor(rootNoSend, 'b').disabled, true);
  });
  assert.deepEqual(
    frag.c.map(r => r.slice()),
    [
      ['a', 'Active task', 2, 1, 'active', 'Small prize'],
      ['b', 'Done task', 3, 3, 'done', 'Big prize'],
      ['c', 'Claimed task', 1, 1, 'claimed', 'Old prize'],
      ['e', 'Expired task', 4, 1, 'expired', 'Lost prize'],
    ],
  );
  assert.equal(sent.length, 0);
});

test('claim sends exact payload once and throttles until 500ms, signature change or day rollover', () => {
  reset();
  const sent = [];
  const make = (day, status, now) => ({
    id: 'p1',
    me: { id: 'p1' },
    inGame: true,
    now,
    W: 800,
    H: 600,
    snap: { t: now },
    send(msg) {
      sent.push(msg);
    },
  });
  withDoc(() => {
    let state = make('2026-12-20', 'done', 1000);
    feed(state, {
      d: '2026-12-20',
      c: [
        ['u1', 'Task', 2, 2, 'done', 'Reward'],
        ['u2', 'Other', 1, 1, 'active', 'R'],
      ],
    });
    let root = panel(state);
    let btn = btnFor(root, 'u1');
    assert.equal(btn.disabled, false);
    btn.click();
    assert.deepEqual(sent, [{ f: 'daily-contract', op: 'claim', uid: 'u1' }]);
    btn.click();
    btn.onclick();
    assert.equal(sent.length, 1);

    state = make('2026-12-20', 'done', 1499);
    root = panel(state);
    btn = btnFor(root, 'u1');
    btn.click();
    assert.equal(sent.length, 1);

    state = make('2026-12-20', 'done', 1500);
    root = panel(state);
    btn = btnFor(root, 'u1');
    btn.click();
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[1], { f: 'daily-contract', op: 'claim', uid: 'u1' });

    feed(state, { d: '2026-12-20', c: [['u1', 'Task', 2, 1, 'done', 'Reward']] });
    root = panel(state);
    btn = btnFor(root, 'u1');
    btn.click();
    assert.equal(sent.length, 3);

    const next = make('2026-12-21', 'done', 1500);
    feed(next, { d: '2026-12-21', c: [['u1', 'Task', 2, 2, 'done', 'Reward']] });
    root = panel(next);
    btn = btnFor(root, 'u1');
    btn.click();
    assert.equal(sent.length, 4);
    assert.deepEqual(sent[3], { f: 'daily-contract', op: 'claim', uid: 'u1' });
  });
});

test('non-done rows never send; menu/replay hide panel; not-in-game or spectating disables claim', () => {
  reset();
  const { state, sent } = mkState();
  withDoc(doc => {
    feed(state, {
      d: 'd1',
      c: [
        ['a', 'A', 1, 1, 'active', 'R'],
        ['b', 'B', 1, 1, 'done', 'R'],
        ['c', 'C', 1, 1, 'claimed', 'R'],
        ['e', 'E', 1, 1, 'expired', 'R'],
      ],
    });
    let root = panel(state);
    for (const uid of ['a', 'c', 'e']) {
      const b = btnFor(root, uid);
      assert.equal(b.disabled, true);
      b.click();
      b.onclick();
    }
    assert.equal(btnFor(root, 'b').disabled, false);
    assert.equal(sent.length, 0);

    for (const flags of [{ menu: true }, { replay: true }]) {
      assert.equal(panel({ ...state, ...flags }), null);
      assert.equal(doc.getElementById('feat-daily-contract'), null);
    }
    for (const flags of [{ spectating: true }, { inGame: false }, { send: undefined }]) {
      const r = panel({ ...state, ...flags });
      assert.ok(r);
      const b = btnFor(r, 'b');
      assert.equal(b.disabled, true);
      b.click();
      b.onclick();
    }
    assert.equal(sent.length, 0);
  });
});

test('source avoids clock, RNG and storage APIs', () => {
  const src = readFileSync(new URL('../public/js/features/daily-contract.js', import.meta.url), 'utf8');
  assert.equal(/\bDate\b/.test(src), false);
  assert.equal(/Math\.random/.test(src), false);
  assert.equal(/localStorage|sessionStorage/.test(src), false);
});
