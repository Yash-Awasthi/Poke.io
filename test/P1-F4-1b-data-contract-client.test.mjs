import test from 'node:test';
import assert from 'node:assert/strict';
import mod, { parseFragment, versionLine, issueLines, panelHtml, onSnapshot, panel } from '../public/js/features/data-contract.js';

const OK = {
  ok: true,
  v: 'abc123def456',
  counts: { pokemon: 151, species: 151, moves: 165, types: 18, growth: 6, abilities: 120 },
  issues: [],
};

const BAD = {
  ok: false,
  v: 'abc123def456',
  counts: { pokemon: 1, moves: 2 },
  issues: [
    { c: 'DATA_BAD_LEARN', rule: 'learnset', id: '25', path: 'learnsets.25' },
    { c: 'DATA_WEIRD_NEW', id: 'x' },
  ],
};

function makeDom() {
  function makeEl(tag, id) {
    const el = {
      tagName: String(tag).toUpperCase(),
      id: id || '',
      children: [],
      attrs: {},
      style: {},
      _html: '',
      writes: 0,
    };
    Object.defineProperty(el, 'innerHTML', {
      get() {
        return this._html;
      },
      set(v) {
        this._html = String(v);
        this.writes++;
      },
    });
    el.setAttribute = function (k, v) {
      this.attrs[k] = String(v);
      if (k === 'id') this.id = String(v);
    };
    el.getAttribute = function (k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    };
    el.removeAttribute = function (k) {
      delete this.attrs[k];
    };
    el.appendChild = function (child) {
      this.children.push(child);
      return child;
    };
    return el;
  }
  const hud = makeEl('div', 'hud');
  const doc = {
    body: makeEl('body'),
    getElementById(id) {
      if (id === 'hud') return hud;
      for (let i = 0; i < hud.children.length; i++) {
        if (hud.children[i].id === id) return hud.children[i];
      }
      return null;
    },
    createElement(tag) {
      return makeEl(tag, '');
    },
  };
  return { doc, hud };
}

test('default export shape', () => {
  assert.equal(mod.id, 'data-contract');
  assert.equal(mod.on, true);
  assert.equal(mod.onSnapshot, onSnapshot);
  assert.equal(mod.panel, panel);
});

test('parseFragment validates defensively without mutating input', () => {
  const raw = {
    ok: true,
    v: 'a1b2c3d4e5f6',
    counts: { pokemon: 151, species: 151, moves: 165.9, types: 18, growth: -1, abilities: 'x' },
    issues: [{ c: 'DATA_BAD_ROW', rule: 'row', id: 25, path: 'species.25.types', extra: 'x' }],
  };
  const before = JSON.stringify(raw);
  const p = parseFragment(raw);
  assert.equal(JSON.stringify(raw), before);
  assert.equal(p.v, 'a1b2c3d4e5f6');
  assert.equal(p.counts.pokemon, 151);
  assert.equal(p.counts.moves, 165);
  assert.equal(p.counts.growth, 0);
  assert.equal(p.counts.abilities, 0);
  assert.equal(p.issues[0].id, '25');
  assert.equal(p.ok, true);
  assert.equal(parseFragment(null), null);
  assert.equal(parseFragment('x'), null);
  assert.equal(parseFragment([]), null);
  const many = parseFragment({
    ok: false,
    v: 'v1',
    counts: {},
    issues: Array.from({ length: 12 }, (_, i) => ({ c: 'DATA_BAD_REF', id: i })),
  });
  assert.equal(many.issues.length, 8);
  const junk = parseFragment({ v: 5, counts: null, issues: 'no', ok: 'yes' });
  assert.equal(junk.v, 'unknown');
  assert.equal(junk.ok, false);
  assert.equal(junk.issues.length, 0);
});

test('versionLine reports ok, issue counts and mismatch', () => {
  assert.equal(versionLine(OK), 'Data: abc123def456 ok');
  assert.equal(versionLine({ ...OK, ok: false, issues: [{ c: 'DATA_BAD_ROW' }] }), 'Data: abc123def456 1 issue');
  assert.equal(versionLine({ ...OK, ok: false, issues: [{ c: 'A' }, { c: 'B' }] }), 'Data: abc123def456 2 issues');
  assert.equal(versionLine({ ...OK, ok: false, mismatch: true, expect: 'ffffffffffff' }), 'Data: abc123def456 version differs');
  assert.equal(versionLine(null), '');
});

test('issueLines maps known codes and keeps unknown codes raw', () => {
  const lines = issueLines(BAD);
  assert.equal(lines.length, 2);
  assert.match(lines[0], /DATA_BAD_LEARN: Invalid learnset entry/);
  assert.match(lines[0], /id 25/);
  assert.match(lines[0], /path learnsets\.25/);
  assert.match(lines[0], /rule learnset/);
  assert.match(lines[1], /DATA_WEIRD_NEW/);
  assert.equal(issueLines(BAD, 1).length, 1);
  assert.equal(issueLines(BAD, 0).length, 0);
  assert.deepEqual(issueLines(null), []);
});

test('panelHtml shows compact healthy line and escaped mismatch warning', () => {
  const healthy = panelHtml(OK);
  assert.match(healthy, /Data: abc123def456 \u00b7 151 pokemon \/ 165 moves/);
  assert.match(healthy, /\u2713/);
  assert.doesNotMatch(healthy, /version differs/);
  assert.equal(panelHtml(null), '');

  const hostile = {
    ok: false,
    v: '<b>vv</b>',
    mismatch: true,
    expect: '<script>alert(1)</script>',
    counts: { pokemon: 1, moves: 2 },
    issues: [{ c: 'DATA_<img>', id: '<a>', path: '&x"' }],
  };
  const html = panelHtml(hostile);
  assert.match(html, /Data version differs \(server &lt;b&gt;vv&lt;\/b&gt;, expected &lt;script&gt;alert\(1\)&lt;\/script&gt;\)/);
  assert.ok(html.includes('&lt;img&gt;'));
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img>'));
});

test('panel creates direct #hud child root and toggles mismatch attribute', () => {
  const { doc, hud } = makeDom();
  const prev = globalThis.document;
  globalThis.document = doc;
  try {
    assert.equal(panel({ id: 'p1', seed: 7 }), '');
    assert.equal(hud.children.length, 0);
    assert.equal(doc.getElementById('feat-data-contract'), null);

    const state = { id: 'p1', seed: 7, f: { 'data-contract': OK } };
    const before = JSON.stringify(state);
    onSnapshot(state, state.f);
    assert.equal(JSON.stringify(state), before);

    const html = panel(state);
    assert.match(html, /Data: abc123def456/);
    const root = doc.getElementById('feat-data-contract');
    assert.ok(root);
    assert.equal(hud.children[0], root);
    assert.equal(root.id, 'feat-data-contract');
    assert.equal(root.getAttribute('data-contract-mismatch'), null);
    assert.match(root.innerHTML, /Data: abc123def456/);

    const mm = { ...OK, ok: false, mismatch: true, expect: 'ffffffffffff' };
    const st2 = { id: 'p1', seed: 7, f: { 'data-contract': mm } };
    onSnapshot(st2, st2.f);
    assert.equal(root.getAttribute('data-contract-mismatch'), '1');
    assert.match(root.innerHTML, /Data version differs \(server abc123def456, expected ffffffffffff\)/);

    onSnapshot(state, state.f);
    assert.equal(root.getAttribute('data-contract-mismatch'), null);
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
});

test('onSnapshot throttles rewrites, keeps last good fragment, hides when absent', () => {
  const { doc } = makeDom();
  const prev = globalThis.document;
  globalThis.document = doc;
  try {
    const st1 = { id: 'p3', seed: 9, f: { 'data-contract': OK } };
    panel(st1);
    const root = doc.getElementById('feat-data-contract');
    assert.ok(root);
    const w0 = root.writes;

    onSnapshot(st1, st1.f);
    assert.equal(root.writes, w0);

    const st2 = {
      id: 'p3',
      seed: 9,
      f: { 'data-contract': { ...OK, ok: false, issues: [{ c: 'DATA_BAD_ROW', id: '4' }] } },
    };
    onSnapshot(st2, st2.f);
    const w1 = root.writes;
    assert.equal(w1, w0 + 1);
    assert.match(root.innerHTML, /DATA_BAD_ROW: Malformed data row/);

    onSnapshot(st2, st2.f);
    assert.equal(root.writes, w1);

    onSnapshot(st2, { 'data-contract': 'garbage' });
    assert.match(root.innerHTML, /DATA_BAD_ROW/);

    onSnapshot({ id: 'p3', seed: 9, f: {} }, {});
    assert.equal(root.innerHTML, '');
    assert.equal(panel({ id: 'p3', seed: 9, f: {} }), '');

    const p4 = { id: 'p4', seed: 1, f: { 'data-contract': OK } };
    assert.match(panel(p4), /Data: abc123def456/);
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
});

test('safe without document: panel still returns HTML and hooks do not throw', () => {
  assert.equal(typeof document, 'undefined');
  const st = { id: 'p5', seed: 2, f: { 'data-contract': OK } };
  assert.equal(typeof panel(st), 'string');
  assert.match(panel(st), /Data: abc123def456/);
  assert.doesNotThrow(() => onSnapshot(st, st.f));
  assert.doesNotThrow(() => panel(null));
});
