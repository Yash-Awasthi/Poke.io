import test from 'node:test';
import assert from 'node:assert/strict';
import mod, { onSnapshot, drawHud, panel, panelState, panelHtml, choosePreset, presetList } from '../public/js/features/clause-forge.js';

const FRAG = {
  id: 'arena',
  digest: 'a1b2c3d4',
  values: { levelCap: 50, clauses: ['species'] },
  ban: ['Mewtwo'],
  restrict: ['Legendary'],
  lines: ['Species clause', 'Level cap 50', 'No duplicate items'],
};

function reset() {
  onSnapshot(null, null);
}

test('default export shape and preset list', () => {
  assert.equal(mod.id, 'clause-forge');
  assert.equal(mod.on, true);
  assert.equal(typeof mod.onSnapshot, 'function');
  assert.equal(typeof mod.drawHud, 'function');
  assert.equal(typeof mod.panel, 'function');
  assert.equal('keys' in mod, false);
  assert.deepEqual(presetList(), ['standard', 'arena', 'daily', 'clause-friendly', 'clause-strict']);
  const copy = presetList();
  copy.push('nope');
  assert.equal(presetList().length, 5);
});

test('onSnapshot stores a valid rule-table fragment and panelState mirrors it', () => {
  reset();
  onSnapshot({ id: 7, f: {} }, { 'rule-table': FRAG });
  const st = panelState();
  assert.equal(st.id, 'arena');
  assert.equal(st.digest, 'a1b2c3d4');
  assert.deepEqual(st.ban, ['Mewtwo']);
  assert.deepEqual(st.restrict, ['Legendary']);
  assert.deepEqual(st.lines, FRAG.lines);
  assert.deepEqual(st.values, { levelCap: 50, clauses: ['species'] });
  st.lines.push('mutated');
  assert.deepEqual(panelState().lines, FRAG.lines);
});

test('missing or malformed fragments clear to standard without throwing', () => {
  onSnapshot(null, { 'rule-table': FRAG });
  assert.equal(panelState().id, 'arena');
  onSnapshot(null, null);
  assert.equal(panelState().id, 'standard');
  assert.equal(panelState().digest, '');
  onSnapshot(null, { 'rule-table': FRAG });
  onSnapshot(null, { 'rule-table': { id: 'arena', digest: 'x', lines: 'bad' } });
  assert.equal(panelState().id, 'standard');
  onSnapshot(null, { 'rule-table': { id: '', digest: 'x', lines: [] } });
  assert.equal(panelState().id, 'standard');
  onSnapshot(null, { 'rule-table': { id: 'arena', digest: 12, lines: [] } });
  assert.equal(panelState().id, 'standard');
  onSnapshot(null, { 'rule-table': [] });
  assert.equal(panelState().id, 'standard');
  onSnapshot(undefined, undefined);
  assert.equal(panelState().id, 'standard');
});

test('panelHtml renders root, profile, escaped lines and active preset button', () => {
  reset();
  const standardHtml = panelHtml(null);
  assert.match(standardHtml, /<div id="feat-clause-forge"/);
  assert.match(standardHtml, /Rules/);
  assert.match(standardHtml, /data-rule-id="standard" aria-pressed="true"/);
  assert.equal((standardHtml.match(/data-rule-id=/g) || []).length, 5);

  onSnapshot(null, {
    'rule-table': {
      id: 'clause-friendly',
      digest: 'd<ig>&"',
      lines: ['<script>alert(1)</script>', 'A & B'],
    },
  });
  const html = panelHtml(null);
  assert.match(html, /<div id="feat-clause-forge"/);
  assert.match(html, /clause-friendly/);
  assert.match(html, /d&lt;ig&gt;&amp;&quot;/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /A &amp; B/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /data-rule-id="clause-friendly" aria-pressed="true"/);
  assert.match(html, /data-rule-id="standard" aria-pressed="false"/);
  assert.equal((html.match(/data-rule-id=/g) || []).length, 5);
  assert.equal(html, panelHtml(null));
});

test('panel shows at most 6 rule/ban/restrict lines', () => {
  reset();
  const lines = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8'];
  onSnapshot(null, { 'rule-table': { id: 'arena', digest: 'z', lines, ban: ['b1'], restrict: ['x1'] } });
  const html = panelHtml(null);
  assert.equal((html.match(/data-rule-line=/g) || []).length, 6);
  assert.match(html, /r6/);
  assert.doesNotMatch(html, /r7/);
  assert.doesNotMatch(html, /Ban: b1/);

  reset();
  onSnapshot(null, { 'rule-table': { id: 'arena', digest: 'z', lines: ['base'], ban: ['b1'], restrict: ['x1'] } });
  const html2 = panelHtml(null);
  assert.match(html2, /base/);
  assert.match(html2, /Ban: b1/);
  assert.match(html2, /Restrict: x1/);
});

test('choosePreset sends only rule-table profile input for known presets', () => {
  const sent = [];
  const state = {
    id: 1,
    me: {},
    now: 10,
    snap: {},
    f: {},
    send(msg) {
      sent.push(msg);
    },
  };
  assert.equal(choosePreset(state, 'arena'), true);
  assert.equal(choosePreset(state, 'clause-friendly'), true);
  assert.deepEqual(sent, [
    { f: 'rule-table', op: 'profile', id: 'arena' },
    { f: 'rule-table', op: 'profile', id: 'clause-friendly' },
  ]);
  assert.equal(choosePreset(state, 'unknown'), false);
  assert.equal(choosePreset(state, ''), false);
  assert.equal(choosePreset(state, 1), false);
  assert.equal(sent.length, 2);
  assert.equal(choosePreset(null, 'arena'), false);
  assert.equal(choosePreset({}, 'arena'), false);
  assert.equal(
    choosePreset(
      {
        send() {
          throw new Error('offline');
        },
      },
      'daily',
    ),
    false,
  );
  assert.deepEqual(Object.keys(sent[0]), ['f', 'op', 'id']);
});

test('panel returns HTML without a DOM and never mutates state', () => {
  reset();
  const state = Object.freeze({ id: 3, me: Object.freeze({}), now: 5, snap: Object.freeze({}), f: Object.freeze({}) });
  const html = panel(state);
  assert.equal(typeof html, 'string');
  assert.match(html, /id="feat-clause-forge"/);
  assert.match(html, /Rules/);
  assert.equal(panel(state), html);
});

test('drawHud draws only for non-standard profiles and swallows failures', () => {
  const calls = [];
  const ctx = {
    canvas: { width: 800, height: 600 },
    save() {},
    restore() {},
    fillRect() {
      calls.push('fillRect');
    },
    strokeRect() {
      calls.push('strokeRect');
    },
    fillText() {
      calls.push('fillText');
    },
    measureText(s) {
      return { width: s.length * 6 };
    },
  };
  reset();
  drawHud(ctx, null);
  assert.equal(calls.length, 0);
  drawHud(null, null);
  onSnapshot(null, { 'rule-table': FRAG });
  drawHud(ctx, null);
  assert.ok(calls.includes('fillRect'));
  assert.ok(calls.includes('fillText'));
  assert.ok(calls.includes('strokeRect'));

  onSnapshot(null, { 'rule-table': { ...FRAG, id: 'standard' } });
  const before = calls.length;
  drawHud(ctx, null);
  assert.equal(calls.length, before);

  onSnapshot(null, { 'rule-table': FRAG });
  const badCtx = {
    canvas: { width: 10, height: 10 },
    fillRect() {
      throw new Error('boom');
    },
    fillText() {},
  };
  assert.doesNotThrow(() => drawHud(badCtx, null));
  assert.doesNotThrow(() => drawHud({}, null));
  assert.doesNotThrow(() => drawHud(ctx, { f: { 'rule-table': 'broken' } }));
});
