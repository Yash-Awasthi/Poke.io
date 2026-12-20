import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CUE_NAMES, FEATURE_CUES, cueForEvent, cueForFeature, cueProfile, sanitizeFeatureCue } from '../public/js/sound.js';
import { Audio } from '../public/js/audio.js';
import handoffFeature, { onSnapshot, onEvent, panel } from '../public/js/features/audio-handoff.js';

function stubAudio() {
  const a = new Audio();
  const calls = [];
  a.on = true;
  a.ctx = { currentTime: 0 };
  a.play = (kind, type) => calls.push([kind, type]);
  return { a, calls };
}

function makeEl(tag) {
  let text = '';
  return {
    tagName: String(tag).toUpperCase(),
    id: '',
    style: {},
    children: [],
    _attrs: {},
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    setAttribute(k, v) {
      this._attrs[k] = String(v);
    },
    getAttribute(k) {
      return Object.hasOwn(this._attrs, k) ? this._attrs[k] : null;
    },
    removeAttribute(k) {
      delete this._attrs[k];
    },
    get firstChild() {
      return this.children[0] || null;
    },
    removeChild(child) {
      const i = this.children.indexOf(child);
      if (i >= 0) this.children.splice(i, 1);
      return child;
    },
    get textContent() {
      return this.children.length ? this.children.map(c => c.textContent).join(' ') : text;
    },
    set textContent(v) {
      text = String(v);
      this.children.length = 0;
    },
  };
}

function fakeDocument() {
  const hud = makeEl('div');
  hud.id = 'hud';
  const created = [];
  return {
    _hud: hud,
    _created: created,
    createElement(tag) {
      const node = makeEl(tag);
      created.push(node);
      return node;
    },
    getElementById(id) {
      if (id === 'hud') return hud;
      for (const node of [...created, ...hud.children]) if (node && node.id === id) return node;
      return null;
    },
  };
}

test('sound: FEATURE_CUES only maps aliases onto existing CUE_NAMES and is frozen', () => {
  assert.ok(Object.isFrozen(FEATURE_CUES));
  const rows = Object.keys(FEATURE_CUES);
  assert.ok(rows.length > 0 && rows.length <= 12);
  for (const src of rows) {
    assert.ok(CUE_NAMES.includes(FEATURE_CUES[src]), `value for ${src} must be an existing cue`);
  }
  assert.equal(FEATURE_CUES.scene, 'self');
  assert.equal(FEATURE_CUES.dialogue, 'item');
  assert.equal(FEATURE_CUES.idle, 'orb');
  assert.equal(FEATURE_CUES.radio, 'cast');
});

test('sound: cueForFeature maps feature-cue, aliases and direct cues; rejects unknown/prototype', () => {
  assert.equal(cueForFeature({ k: 'feature-cue', cue: 'scene', ty: 'fire', id: 1, at: 2 }), 'self');
  assert.equal(cueForFeature({ k: 'feature-cue', cue: 'radio' }), 'cast');
  assert.equal(cueForFeature({ k: 'feature-cue', cue: 'cast' }), 'cast');
  assert.equal(cueForFeature({ k: 'feature-cue', cue: 'breakout' }), 'breakout');
  assert.equal(cueForFeature({ k: 'scene' }), 'self');
  assert.equal(cueForFeature({ k: 'dialogue', cue: 'dialogue' }), 'item');
  assert.equal(cueForFeature({ k: 'idle' }), 'orb');
  assert.equal(cueForFeature({ k: 'radio', cue: 'cast' }), 'cast');
  for (const bad of [
    null,
    undefined,
    'feature-cue',
    42,
    {},
    { k: 'feature-cue' },
    { k: 'feature-cue', cue: 'nope' },
    { k: 'feature-cue', cue: 7 },
    { k: 'feature-cue', cue: '__proto__' },
    { k: 'feature-cue', cue: 'constructor' },
    { k: '__proto__', cue: 'cast' },
    { k: 'constructor', cue: 'cast' },
    { k: 'scene', cue: 'bogus' },
    { k: 'proj', cue: 'cast' },
  ]) {
    assert.equal(cueForFeature(bad), null);
  }
});

test('sound: sanitizeFeatureCue clamps vol and ty, returns null for invalid', () => {
  assert.deepEqual(sanitizeFeatureCue({ k: 'feature-cue', cue: 'scene', ty: 'water' }), {
    cue: 'self',
    ty: 'water',
    vol: 1,
  });
  assert.deepEqual(sanitizeFeatureCue({ k: 'feature-cue', cue: 'cast', ty: 'x'.repeat(40), vol: 9 }), {
    cue: 'cast',
    ty: 'x'.repeat(16),
    vol: 1,
  });
  assert.equal(sanitizeFeatureCue({ k: 'feature-cue', cue: 'cast', vol: -3 }).vol, 0);
  assert.equal(sanitizeFeatureCue({ k: 'feature-cue', cue: 'cast', vol: Number.NaN }).vol, 1);
  assert.equal(sanitizeFeatureCue({ k: 'feature-cue', cue: 'cast', vol: Number.POSITIVE_INFINITY }).vol, 1);
  assert.equal(sanitizeFeatureCue({ k: 'feature-cue', cue: 'cast', ty: 12 }).ty, '');
  assert.equal(sanitizeFeatureCue({ k: 'feature-cue', cue: 'bad' }), null);
  assert.equal(sanitizeFeatureCue(null), null);
});

test('sound: existing cueForEvent branches and exports are preserved', () => {
  const cases = [
    [{ k: 'proj' }, 'cast'],
    [{ k: 'multi' }, 'cast'],
    [{ k: 'zone' }, 'cast'],
    [{ k: 'strike' }, 'cast'],
    [{ k: 'melee' }, 'melee'],
    [{ k: 'aoe' }, 'aoe'],
    [{ k: 'quake' }, 'aoe'],
    [{ k: 'boom' }, 'boom'],
    [{ k: 'beam' }, 'beam'],
    [{ k: 'self' }, 'self'],
    [{ k: 'shield' }, 'self'],
    [{ k: 'weather' }, 'self'],
    [{ k: 'roll' }, 'roll'],
    [{ k: 'throw' }, 'throw'],
    [{ k: 'ball' }, 'shake'],
    [{ k: 'free' }, 'breakout'],
    [{ k: 'dmg', e: 0 }, null],
    [{ k: 'dmg', e: 0.5 }, 'resist'],
    [{ k: 'dmg', e: 1 }, 'hit'],
    [{ k: 'dmg', e: 1, c: true }, 'super'],
    [{ k: 'dmg', e: 2 }, 'super'],
    [{ k: 'dmg' }, 'hit'],
    [{ k: 'feature-cue', cue: 'cast' }, null],
    [{ k: 'scene' }, null],
    [{ k: 'constructor' }, null],
    [null, null],
    [undefined, null],
    ['proj', null],
  ];
  for (const [ev, out] of cases) assert.equal(cueForEvent(ev), out);
  assert.equal(CUE_NAMES.length, 20);
  assert.ok(Object.isFrozen(cueProfile('cast')));
  assert.equal(cueProfile('nope'), null);
  assert.equal(cueProfile('__proto__'), null);
});

test('audio: playCue no-ops before start and while muted', () => {
  const a = new Audio();
  let started = false;
  a.start = () => {
    started = true;
  };
  assert.equal(a.playCue('cast', 'fire'), false);
  a.on = true;
  assert.equal(a.playCue('cast', 'fire'), false);
  assert.equal(started, false);
  const { a: b, calls } = stubAudio();
  b.on = false;
  assert.equal(b.playCue('cast', 'fire'), false);
  assert.equal(calls.length, 0);
  assert.deepEqual(b.cueLog(), []);
});

test('audio: playCue delegates valid cues, ignores unknown and coalesces within 45 ms', () => {
  const { a, calls } = stubAudio();
  assert.equal(a.playCue('cast', 'fire'), true);
  assert.equal(a.playCue('cast', 'fire'), false);
  a.ctx.currentTime = 0.02;
  assert.equal(a.playCue('cast', 'fire'), false);
  assert.equal(a.playCue('cast', 'water'), true);
  a.ctx.currentTime = 0.05;
  assert.equal(a.playCue('cast', 'fire'), true);
  assert.deepEqual(calls, [
    ['cast', 'fire'],
    ['cast', 'water'],
    ['cast', 'fire'],
  ]);
  for (const bad of ['nope', '__proto__', 'constructor', '', null, 5]) {
    assert.equal(a.playCue(bad, 'fire'), false);
  }
  assert.equal(a.playCue('cast', 99), true);
  assert.deepEqual(calls.at(-1), ['cast', '']);
  assert.equal(calls.length, 4);
});

test('audio: playCue queue cap drops oldest and cueLog returns shallow copies', () => {
  const { a, calls } = stubAudio();
  const cues = ['cast', 'melee', 'aoe', 'roll', 'beam', 'boom', 'hit', 'orb'];
  for (let i = 0; i < cues.length; i++) {
    a.ctx.currentTime = i * 0.1;
    assert.equal(a.playCue(cues[i], 'fire'), true);
  }
  assert.equal(calls.length, cues.length);
  const log = a.cueLog();
  assert.deepEqual(
    log.map(r => r.cue),
    cues.slice(-6),
  );
  assert.deepEqual(log[0], { cue: 'aoe', ty: 'fire', atMs: 200 });
  assert.ok(log.every(r => typeof r.atMs === 'number' && Number.isFinite(r.atMs)));
  log[0].cue = 'mutated';
  assert.equal(a.cueLog()[0].cue, 'aoe');
});

test('audio: handoff routes feature-cue events and ignores invalid ones', () => {
  const { a, calls } = stubAudio();
  assert.equal(a.handoff({ k: 'feature-cue', cue: 'scene', ty: 'grass', vol: 0.4 }), true);
  assert.equal(a.handoff({ k: 'feature-cue', cue: 'bad' }), false);
  assert.equal(a.handoff({ k: 'proj' }), false);
  assert.equal(a.handoff(null), false);
  assert.deepEqual(calls, [['self', 'grass']]);
  assert.equal(a.cueLog().length, 1);
  const pre = new Audio();
  assert.equal(pre.handoff({ k: 'feature-cue', cue: 'scene' }), false);
});

test('client: module shape and onEvent filtering/guard/throw safety', () => {
  assert.equal(handoffFeature.id, 'audio-handoff');
  assert.equal(handoffFeature.on, true);
  assert.equal(handoffFeature.onEvent, onEvent);
  assert.equal(handoffFeature.onSnapshot, onSnapshot);
  assert.equal(handoffFeature.panel, panel);
  const seen = [];
  const ev = { k: 'feature-cue', cue: 'scene', ty: 'fire', id: 3, at: 9 };
  const snapshot = JSON.stringify(ev);
  const state = {
    inGame: true,
    audio: {
      handoff(e) {
        seen.push(e);
        return true;
      },
    },
  };
  assert.equal(onEvent(state, ev), true);
  assert.equal(seen.length, 1);
  assert.equal(seen[0], ev);
  assert.equal(JSON.stringify(ev), snapshot);
  assert.equal(onEvent(state, { k: 'proj', t: 'fire' }), false);
  assert.equal(onEvent(state, null), false);
  assert.equal(onEvent({ inGame: false, audio: state.audio }, ev), false);
  assert.equal(onEvent({ inGame: true, replay: true, audio: state.audio }, ev), false);
  assert.equal(onEvent({ inGame: true, menu: true, audio: state.audio }, ev), false);
  assert.equal(onEvent({ inGame: true }, ev), false);
  assert.equal(onEvent({ inGame: true, audio: { handoff: 1 } }, ev), false);
  assert.equal(onEvent(null, ev), false);
  assert.equal(
    onEvent(
      {
        inGame: true,
        audio: {
          handoff() {
            throw new Error('boom');
          },
        },
      },
      ev,
    ),
    false,
  );
  assert.equal(seen.length, 1);
});

test('client: onSnapshot caches cueLog defensively and caps rows at 6', () => {
  const rows = Array.from({ length: 9 }, (_, i) => ({ cue: CUE_NAMES[i % 20], ty: 'fire', atMs: i * 100 }));
  rows.push({ cue: '', ty: 'fire', atMs: 1 }, { cue: 'cast', ty: 5, atMs: 'x' }, null);
  const state = { inGame: true, audio: { on: true, ctx: {}, cueLog: () => rows } };
  onSnapshot(state, {});
  const doc = fakeDocument();
  const prev = globalThis.document;
  globalThis.document = doc;
  try {
    const root = panel(state);
    assert.ok(root);
    assert.equal(root.id, 'feat-audio-handoff');
    assert.equal(root.tagName, 'DIV');
    assert.equal(root.children[0].textContent, 'Audio Handoff');
    assert.ok(root.textContent.includes('cast'));
    assert.ok(root.textContent.includes('boom'));
    assert.ok(!root.textContent.includes('not started'));
    const rowEls = root.children.slice(1);
    assert.ok(rowEls.length >= 1 && rowEls.length <= 6);
    // No state.audio mutation and no throw on hostile shapes.
    assert.equal(
      onSnapshot({
        inGame: true,
        audio: {
          cueLog: () => {
            throw new Error('x');
          },
        },
      }),
      undefined,
    );
    assert.equal(onSnapshot({ inGame: true, audio: { cueLog: 'nope' } }), undefined);
    assert.equal(onSnapshot(null), undefined);
    assert.equal(onSnapshot({ menu: true, audio: state.audio }), undefined);
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
});

test('client: panel shows muted/not-started hints, memoizes and handles missing document', () => {
  const prev = globalThis.document;
  try {
    delete globalThis.document;
    assert.equal(panel({ inGame: true, audio: null }), null);
    assert.doesNotThrow(() => panel(null));
    const doc = fakeDocument();
    globalThis.document = doc;
    const state = { inGame: true, audio: { on: true, ctx: {}, cueLog: () => [{ cue: 'self', ty: '', atMs: 10 }] } };
    onSnapshot(state, {});
    const root = panel(state);
    assert.equal(root, doc._hud.children[0]);
    assert.equal(root.getAttribute('data-feat-overlay'), null);
    assert.ok(!root.textContent.includes('muted'));
    const createdAfterFirst = doc._created.length;
    assert.equal(panel(state), root);
    assert.equal(doc._created.length, createdAfterFirst);
    state.audio.on = false;
    onSnapshot(state, {});
    panel(state);
    assert.ok(root.textContent.includes('muted'));
    state.audio = { on: true, ctx: undefined, cueLog: () => [] };
    onSnapshot(state, {});
    panel(state);
    assert.ok(root.textContent.includes('not started'));
    const overlayState = { inGame: true, overlay: true, audio: state.audio };
    const overlayRoot = panel(overlayState);
    assert.equal(overlayRoot.getAttribute('data-feat-overlay'), '1');
    assert.equal(panel({ menu: true, audio: state.audio }), null);
    assert.equal(panel({ replay: true, audio: state.audio }), null);
    assert.equal(panel({ attract: true, audio: state.audio }), null);
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
});

test('client: audio-handoff feature stays side-effect free', () => {
  const src = fs.readFileSync(new URL('../public/js/features/audio-handoff.js', import.meta.url), 'utf8');
  assert.ok(!/localStorage|sessionStorage|Date\.now|performance\.now|Math\.random/.test(src));
  assert.ok(!/\bdrawHud\b|\bdrawWorld\b|\bsend\s*\(/.test(src));
  assert.ok(src.includes("'feature-cue'"));
});
