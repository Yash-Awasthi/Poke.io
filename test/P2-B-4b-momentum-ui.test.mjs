import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import feature, { onSnapshot, drawHud, panel } from '../public/js/features/momentum-cast.js';
import moveProfiles, { PROFILES, profileFor } from '../shared/features/move-profiles.js';
import sharedMomentum from '../shared/features/momentum-cast.js';
import sharedDelayed from '../shared/features/delayed-attacks.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeEl(tag) {
  const attrs = Object.create(null);
  const el = {
    tagName: tag,
    id: '',
    parentNode: null,
    children: [],
    style: { cssText: '' },
    _text: '',
    writes: 0,
    setAttribute(k, v) {
      attrs[k] = String(v);
    },
    getAttribute(k) {
      return k in attrs ? attrs[k] : null;
    },
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    remove() {
      const p = this.parentNode;
      if (!p) return;
      const i = p.children.indexOf(this);
      if (i >= 0) p.children.splice(i, 1);
      this.parentNode = null;
    },
  };
  Object.defineProperty(el, 'textContent', {
    get() {
      return this._text;
    },
    set(v) {
      this._text = String(v);
      this.writes++;
    },
  });
  return el;
}

function makeDom() {
  const hud = makeEl('div');
  hud.id = 'hud';
  const doc = {
    readyState: 'complete',
    getElementById(id) {
      return id === 'hud' ? hud : null;
    },
    createElement(tag) {
      return makeEl(tag);
    },
  };
  return { doc, hud };
}

function makeState(id = 1) {
  return {
    id,
    me: { id },
    W: 800,
    H: 600,
    send() {
      throw new Error('state.send must not be called by the client feature');
    },
  };
}

function frag(row, id = 1, on = 1) {
  return { 'momentum-cast': { on, p: { [String(id)]: row } } };
}

function makeCtx() {
  const calls = [];
  return {
    calls,
    canvas: { width: 800, height: 600 },
    save() {
      calls.push(['save']);
    },
    restore() {
      calls.push(['restore']);
    },
    fillRect(x, y, w, h) {
      calls.push(['fillRect', x, y, w, h, this.fillStyle, this.globalAlpha]);
    },
    strokeRect(x, y, w, h) {
      calls.push(['strokeRect', x, y, w, h]);
    },
    fillText(text, x, y) {
      calls.push(['fillText', String(text), x, y]);
    },
  };
}

afterEach(() => {
  try {
    panel(null);
  } catch {}
  try {
    onSnapshot(null, null);
  } catch {}
  delete globalThis.document;
  delete globalThis.localStorage;
});

test('fragment parsing: valid row, truncation, local-only cap and malformed rows', () => {
  const { doc } = makeDom();
  globalThis.document = doc;
  const state = makeState(2);

  onSnapshot(state, {
    'momentum-cast': {
      on: 1,
      p: {
        1: ['Other Move', 3, 118, 45],
        2: ['Tackle', 2, 112, 27],
      },
    },
  });
  const el = panel(state);
  assert.ok(el);
  assert.match(el.textContent, /Tackle/);
  assert.match(el.textContent, /ramp 2\/3/);
  assert.match(el.textContent, /x1\.12/);
  assert.match(el.textContent, /2\.7s/);
  assert.equal(el.textContent.includes('Other Move'), false);

  const long = 'X'.repeat(40);
  onSnapshot(state, frag([long, 1, 106, 45], 2));
  const clipped = panel(state).textContent;
  assert.ok(clipped.includes('X'.repeat(24)));
  assert.equal(clipped.includes('X'.repeat(25)), false);

  const bad = [
    null,
    {},
    { 'momentum-cast': null },
    { 'momentum-cast': { on: 2, p: { 2: ['Ok', 1, 106, 45] } } },
    { 'momentum-cast': { on: 1, p: [] } },
    frag(['Ok', 1, 106]),
    frag(['Ok', -1, 106, 45], 2),
    frag(['Ok', 4, 106, 45], 2),
    frag(['Ok', 1.5, 106, 45], 2),
    frag(['Ok', 1, 99, 45], 2),
    frag(['Ok', 1, 121, 45], 2),
    frag(['Ok', 1, 106, -1], 2),
    frag(['Ok', 1, 106, 46], 2),
    frag(['Ok', 1, 106.5, 45], 2),
    frag(['Ok', Number.NaN, 106, 45], 2),
  ];
  for (const f of bad) {
    onSnapshot(state, f);
    assert.equal(panel(state), null);
  }

  onSnapshot(state, frag(['Ok', 0, 100, 45], 2));
  assert.equal(panel(state), null);
  onSnapshot(state, frag(['Ok', 1, 106, 45], 2, 0));
  assert.equal(panel(state), null);

  const meOnly = { me: { id: 5 }, W: 800, H: 600 };
  onSnapshot(meOnly, frag(['Rollout', 3, 118, 10], 5));
  assert.ok(panel(meOnly));
  onSnapshot(meOnly, null);
});

test('drawHud renders ramp pips, multiplier text and shrinking ttl bar', () => {
  const state = makeState(1);
  onSnapshot(state, frag(['Tackle', 2, 112, 27]));

  const ctx = makeCtx();
  drawHud(ctx, state);
  const saves = ctx.calls.filter(c => c[0] === 'save').length;
  const restores = ctx.calls.filter(c => c[0] === 'restore').length;
  assert.equal(saves, 1);
  assert.equal(restores, 1);

  const pips = ctx.calls.filter(c => c[0] === 'fillRect' && c[3] === 8 && c[4] === 8);
  assert.equal(pips.length, 3);
  assert.equal(pips.filter(c => c[6] === 1).length, 2);
  assert.equal(pips.filter(c => c[6] === 0.25).length, 1);

  const texts = ctx.calls.filter(c => c[0] === 'fillText').map(c => c[1]);
  assert.ok(texts.includes('x1.12'));

  const bars = ctx.calls.filter(c => c[0] === 'fillRect' && c[4] === 6);
  assert.equal(bars.length, 2);
  const bgW = bars[0][3];
  const fullW = bars[1][3];
  assert.equal(fullW, Math.round(bgW * (27 / 45)));

  const ctx2 = makeCtx();
  onSnapshot(state, frag(['Tackle', 2, 112, 9]));
  drawHud(ctx2, state);
  const bars2 = ctx2.calls.filter(c => c[0] === 'fillRect' && c[4] === 6);
  const shortW = bars2[1][3];
  assert.ok(shortW < fullW);
  assert.equal(shortW, Math.round(bgW * (9 / 45)));

  const ctx3 = makeCtx();
  onSnapshot(state, frag(['Tackle', 3, 118, 0]));
  drawHud(ctx3, state);
  const bars3 = ctx3.calls.filter(c => c[0] === 'fillRect' && c[4] === 6);
  assert.equal(bars3.length, 1);

  const noSave = makeCtx();
  delete noSave.save;
  assert.doesNotThrow(() => drawHud(noSave, state));
  assert.equal(noSave.calls.length, 0);

  const other = makeState(2);
  const idle = makeCtx();
  drawHud(idle, other);
  assert.equal(idle.calls.length, 0);

  const noMe = makeCtx();
  drawHud(noMe, { id: 1, W: 800, H: 600 });
  assert.equal(noMe.calls.length, 0);
});

test('panel creates direct #hud overlay root, memoises updates and cleans up', () => {
  const { doc, hud } = makeDom();
  globalThis.document = doc;
  const state = makeState(1);
  onSnapshot(state, frag(['Tackle', 2, 112, 27]));

  const el = panel(state);
  assert.ok(el);
  assert.equal(el.id, 'feat-momentum-cast');
  assert.equal(el.getAttribute('data-feat-overlay'), '1');
  assert.equal(el.parentNode, hud);
  assert.ok(hud.children.includes(el));
  assert.match(el.textContent, /Momentum: Tackle/);
  assert.match(el.textContent, /ramp 2\/3/);
  assert.match(el.textContent, /x1\.12/);
  assert.match(el.textContent, /2\.7s/);
  assert.equal(el.writes, 1);

  onSnapshot(state, frag(['Tackle', 2, 112, 27]));
  const same = panel(state);
  assert.equal(same, el);
  assert.equal(el.writes, 1);

  onSnapshot(state, frag(['Tackle', 3, 118, 45]));
  const upgraded = panel(state);
  assert.equal(upgraded, el);
  assert.equal(el.writes, 2);
  assert.match(el.textContent, /ramp 3\/3/);
  assert.match(el.textContent, /x1\.18/);
  assert.match(el.textContent, /4\.5s/);

  onSnapshot(state, frag([]));
  assert.equal(panel(state), null);
  assert.equal(hud.children.includes(el), false);

  onSnapshot(state, frag(['Tackle', 1, 106, 45]));
  assert.ok(panel(state));
  delete globalThis.document;
  assert.equal(panel(state), null);
});

test('module shape: no keys, no state.send, no localStorage, null-safe hooks', () => {
  assert.equal(feature.id, 'momentum-cast');
  assert.equal(feature.on, true);
  assert.equal('keys' in feature, false);
  assert.equal(typeof feature.onSnapshot, 'function');
  assert.equal(typeof feature.drawHud, 'function');
  assert.equal(typeof feature.panel, 'function');

  globalThis.localStorage = {
    getItem() {
      throw new Error('localStorage must not be read');
    },
    setItem() {
      throw new Error('localStorage must not be written');
    },
  };
  const state = makeState(1);
  assert.doesNotThrow(() => onSnapshot(state, frag(['Tackle', 1, 106, 45])));
  assert.doesNotThrow(() => drawHud(makeCtx(), state));
  assert.doesNotThrow(() => panel(state));

  assert.doesNotThrow(() => onSnapshot(null, null));
  assert.doesNotThrow(() => onSnapshot({}, undefined));
  assert.doesNotThrow(() => onSnapshot(undefined, 'nope'));
  assert.doesNotThrow(() => drawHud(null, null));
  assert.doesNotThrow(() => drawHud({}, {}));
  assert.doesNotThrow(() =>
    drawHud(
      {
        save() {
          throw new Error('boom');
        },
      },
      state,
    ),
  );
  assert.doesNotThrow(() => panel(null));
  assert.doesNotThrow(() => panel({}));

  const { doc } = makeDom();
  globalThis.document = doc;
  onSnapshot(state, frag(['Tackle', 1, 106, 45]));
  const other = makeState(9);
  assert.equal(panel(other), null);
});

test('#39 folded: move-profiles exposes wind/act/rec/phase timing row', () => {
  assert.equal(moveProfiles.id, 'move-profiles');
  assert.equal(typeof moveProfiles.snapshot, 'function');
  assert.equal(typeof profileFor, 'function');
  assert.ok(Object.isFrozen(PROFILES.melee));

  const prof = profileFor('melee', null);
  assert.ok(prof.wind > 0 && prof.act > 0 && prof.rec > 0);

  const world = { time: 20, players: new Map([[7, { id: 7 }]]) };
  moveProfiles.init(world);
  moveProfiles.onEvent(world, { k: 'cast', id: 7, slot: 1, mv: 'Vine Whip', ty: 'grass', kind: 'melee' });
  world.time = 20.05;
  moveProfiles.tick(world, 0.05);
  const snap = moveProfiles.snapshot(world, { id: 7 });
  assert.ok(snap && snap.p);
  assert.deepEqual(Object.keys(snap), ['p']);
  assert.equal('move-timings' in snap, false);

  const row = snap.p['7'];
  assert.ok(Array.isArray(row));
  assert.equal(row.length, 8);
  assert.equal(row[0], 1);
  assert.equal(row[1], 'Vine Whip');
  assert.equal(row[2], 'wind');
  assert.ok(['wind', 'act', 'rec'].includes(row[2]));
  assert.ok(Number.isInteger(row[3]));
  assert.ok(Number.isInteger(row[4]));
  assert.ok(Number.isFinite(row[5]) && row[5] > 0);
  assert.ok(Number.isFinite(row[6]) && row[6] > 0);
  assert.ok(Number.isFinite(row[7]) && row[7] > 0);
  assert.deepEqual([row[5], row[6], row[7]], [prof.wind, prof.act, prof.rec]);
});

test('#39 folded: no move-timings module; momentum-cast and delayed-attacks keys stay separate', () => {
  assert.ok(fs.existsSync(path.join(ROOT, 'shared/features/move-profiles.js')));
  assert.equal(fs.existsSync(path.join(ROOT, 'shared/features/move-timings.js')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'public/js/features/move-timings.js')), false);

  assert.equal(sharedMomentum.id, 'momentum-cast');
  assert.equal(sharedDelayed.id, 'delayed-attacks');
  assert.notEqual(sharedMomentum.id, sharedDelayed.id);

  const wm = { time: 5, opts: {}, players: new Map([[3, { id: 3 }]]) };
  sharedMomentum.init(wm);
  const cast = { k: 'cast', id: 3, slot: 0, mv: 'Tackle', ty: 'normal', kind: 'melee' };
  sharedMomentum.onEvent(wm, cast);
  sharedMomentum.onEvent(wm, cast);
  const sm = sharedMomentum.snapshot(wm);
  assert.ok(sm);
  assert.deepEqual(Object.keys(sm).sort(), ['on', 'p']);
  const mrow = sm.p['3'];
  assert.ok(Array.isArray(mrow));
  assert.equal(mrow.length, 4);
  assert.equal(mrow[0], 'Tackle');
  assert.equal(mrow[1], 1);
  assert.equal(mrow[2], 106);
  assert.ok(Number.isInteger(mrow[3]));

  const wd = { time: 0, opts: { delayedAttacks: true }, fx: [], players: new Map([[4, { id: 4 }]]), useMove() {} };
  sharedDelayed.init(wd);
  const sd = sharedDelayed.snapshot(wd);
  assert.ok(sd);
  assert.deepEqual(Object.keys(sd).sort(), ['m', 'on', 'p']);
  assert.equal(sd.on, 1);
  assert.equal(typeof sd.p, 'object');
  assert.ok(Array.isArray(sd.m));
  assert.equal('move-timings' in sd, false);
  assert.equal('m' in sm, false);

  for (const snap of [sm, sd]) {
    for (const k of ['timing', 'wind', 'act', 'rec', 'phase', 'move-timings']) {
      assert.equal(k in snap, false, `snapshot must not carry ${k}`);
    }
  }
});

test('#39 folded: aim-model telegraphFor timing stays local (skipped when absent)', async () => {
  const aimPath = path.join(ROOT, 'shared/features/aim-model.js');
  if (!fs.existsSync(aimPath)) return;
  const aim = await import(pathToFileURL(aimPath).href);
  assert.equal(typeof aim.telegraphFor, 'function');
  assert.equal(aim.telegraphFor(null, 1), null);
  const src = fs.readFileSync(aimPath, 'utf8');
  assert.equal(/move-timings/.test(src), false);
  const start = src.indexOf('export function telegraphFor');
  assert.ok(start >= 0);
  const end = src.indexOf('\nexport ', start + 1);
  const fnSrc = src.slice(start, end > start ? end : src.length);
  assert.equal(/move-timings|move-profiles/.test(fnSrc), false);
});
