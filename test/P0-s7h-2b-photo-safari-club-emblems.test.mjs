// P0-s7h-2b: photo-safari and club-emblems client splits (parts, exports, behavior parity).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const lines = rel => read(rel).split('\n').length;

const PHOTO = {
  parent: 'public/js/features/photo-safari.js',
  state: 'public/js/features/parts/photo-safari/state.js',
  draw: 'public/js/features/parts/photo-safari/draw.js',
  keys: 'public/js/features/parts/photo-safari/keys.js',
  panel: 'public/js/features/parts/photo-safari/panel.js',
};
const CLUB = {
  parent: 'public/js/features/club-emblems.js',
  state: 'public/js/features/parts/club-emblems/state.js',
  draw: 'public/js/features/parts/club-emblems/draw.js',
  panel: 'public/js/features/parts/club-emblems/panel.js',
};
const PHOTO_PARTS = [PHOTO.state, PHOTO.draw, PHOTO.keys, PHOTO.panel];
const CLUB_PARTS = [CLUB.state, CLUB.draw, CLUB.panel];

function loadMirror() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pokeio-s7h2b-'));
  fs.cpSync(path.join(ROOT, 'public/js'), path.join(tmp, 'public/js'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'shared'), path.join(tmp, 'shared'), { recursive: true });
  const clubsUrl = pathToFileURL(path.join(tmp, 'shared/clubs.js')).href;
  for (const rel of [CLUB.state, CLUB.draw, CLUB.panel]) {
    const file = path.join(tmp, rel);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replaceAll("'/shared/clubs.js'", JSON.stringify(clubsUrl)));
  }
  return tmp;
}

function makeEl(tag) {
  const el = {
    tagName: tag,
    style: {},
    children: [],
    attrs: {},
    listeners: {},
    id: '',
    type: '',
    disabled: false,
    writes: 0,
    _tc: '',
  };
  Object.defineProperty(el, 'textContent', {
    get() {
      return el._tc;
    },
    set(v) {
      el._tc = String(v);
      el.writes++;
    },
  });
  el.setAttribute = (k, v) => {
    el.attrs[k] = v;
  };
  el.addEventListener = (t, fn) => {
    el.listeners[t] = fn;
  };
  el.appendChild = c => {
    el.children.push(c);
    return c;
  };
  return el;
}

function withDoc(fn) {
  const hud = makeEl('div');
  const body = makeEl('body');
  const created = [];
  const document = {
    body,
    getElementById(id) {
      if (id === 'hud') return hud;
      return created.find(e => e.id === id) || null;
    },
    createElement(tag) {
      const el = makeEl(tag);
      created.push(el);
      return el;
    },
  };
  const prev = globalThis.document;
  globalThis.document = document;
  try {
    return fn({ hud, body, created });
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
}

function recCtx() {
  const log = [];
  const ctx = { canvas: { width: 800, height: 600 }, log };
  for (const name of ['save', 'restore', 'translate', 'rotate', 'beginPath', 'arc', 'rect', 'moveTo', 'lineTo', 'closePath', 'setLineDash']) {
    ctx[name] = (...a) => {
      log.push([name, ...a]);
    };
  }
  ctx.fill = () => log.push(['fill', ctx.fillStyle, ctx.globalAlpha]);
  ctx.stroke = () => log.push(['stroke', ctx.strokeStyle, ctx.lineWidth, ctx.globalAlpha]);
  ctx.fillRect = (...a) => log.push(['fillRect', ...a, ctx.fillStyle]);
  ctx.strokeRect = (...a) => log.push(['strokeRect', ...a, ctx.strokeStyle]);
  ctx.fillText = (...a) => log.push(['fillText', ...a, ctx.fillStyle, ctx.font]);
  ctx.strokeText = (...a) => log.push(['strokeText', ...a, ctx.strokeStyle, ctx.lineWidth]);
  ctx.measureText = t => ({ width: String(t).length * 7 });
  return ctx;
}

const textOf = log => log.filter(e => e[0] === 'fillText' || e[0] === 'strokeText').map(e => e[1]);

test('photo-safari partition: old slices land once, parents stay thin, parts never import parent', () => {
  const st = read(PHOTO.state),
    dr = read(PHOTO.draw),
    ky = read(PHOTO.keys),
    pn = read(PHOTO.panel),
    parent = read(PHOTO.parent);
  for (const a of [
    'TIME = 60',
    'SHOTS = 3',
    'FLASH_MS = 1500',
    'MAX_BOARD = 8',
    'RING_R = 34',
    'TITLE =',
    'RULES =',
    'function resetCache',
    'function syncFrame',
    'function prim(',
    'function copyA',
    'function copyB',
    'function onSnapshot',
  ]) {
    assert.ok(st.includes(a), `state has ${a}`);
  }
  for (const a of ["from '../../../tokens.js'", 'function drawPips', 'function drawStyledText', 'function drawWorld', 'function drawHud']) assert.ok(dr.includes(a), `draw has ${a}`);
  assert.ok(ky.includes('const keys =') && ky.includes('F2(state, ev)'));
  assert.ok(pn.includes('function ensurePanel') && pn.includes('function panel'));
  for (const a of ['function resetCache', 'function copyA', 'function drawPips', 'function drawWorld', 'F2(state, ev)', 'function ensurePanel', 'function panel']) {
    assert.ok(!parent.includes(a), `parent must not define ${a}`);
  }
  const all = PHOTO_PARTS.map(read).join('\n');
  for (const sym of ['function onSnapshot(', 'function drawWorld(', 'function drawHud(', 'function panel(', 'const keys =']) {
    assert.equal(all.split(sym).length - 1, 1, `${sym} appears once across parts`);
  }
  for (const part of PHOTO_PARTS) {
    const src = read(part);
    assert.ok(!/from\s+['"][^'"]*photo-safari\.js['"]/.test(src), `${part} must not import parent`);
    assert.ok(!/^\s*export\s+default\b/m.test(src), `${part} has no default export`);
  }
  assert.ok(parent.includes('./parts/photo-safari/'));
  assert.ok(lines(PHOTO.parent) <= 25, 'photo-safari parent is a thin shell');
  const total = PHOTO_PARTS.reduce((n, p) => n + lines(p), 0);
  assert.ok(total >= 385 && total <= 450, `photo-safari parts ~399 lines (got ${total})`);
});

test('club-emblems partition: old slices land once, parent default-only, parts never import parent', () => {
  const st = read(CLUB.state),
    dr = read(CLUB.draw),
    pn = read(CLUB.panel),
    parent = read(CLUB.parent);
  for (const a of [
    "from '/shared/clubs.js'",
    'WEEKLY_LABEL = Object.freeze',
    'WEEKLY_NEED = Object.freeze([6, 10, 20, 40])',
    'function resetData',
    'function copyRows',
    'function copyMap',
    'function findClubRow',
    'function clubRow',
    'function memberIds',
    'function memberNames',
    'function progressBarText',
    'function onSnapshot',
  ]) {
    assert.ok(st.includes(a), `state has ${a}`);
  }
  for (const a of ["from '../../../tokens.js'", 'function paintShape', 'function drawEmblem', 'function drawWorld', 'function drawHud']) assert.ok(dr.includes(a), `draw has ${a}`);
  for (const a of ['const keys =', 'Equal(state, ev)', 'function makeButton', 'function buildPanel', 'function panel']) assert.ok(pn.includes(a), `panel has ${a}`);
  for (const a of ['function resetData', 'function drawEmblem', 'const keys =', 'function buildPanel']) {
    assert.ok(!parent.includes(a), `parent must not define ${a}`);
  }
  assert.equal((parent.match(/^\s*export\s+(?!default\b)/gm) || []).length, 0, 'zero named exports');
  const all = CLUB_PARTS.map(read).join('\n');
  for (const sym of ['function onSnapshot(', 'function drawWorld(', 'function drawHud(', 'const keys =', 'function panel(']) {
    assert.equal(all.split(sym).length - 1, 1, `${sym} appears once across parts`);
  }
  for (const part of CLUB_PARTS) {
    const src = read(part);
    assert.ok(!/from\s+['"][^'"]*club-emblems\.js['"]/.test(src), `${part} must not import parent`);
    assert.ok(!/^\s*export\s+default\b/m.test(src), `${part} has no default export`);
  }
  assert.ok(parent.includes('./parts/club-emblems/'));
  assert.ok(lines(CLUB.parent) <= 20, 'club-emblems parent is a thin shell');
  const total = CLUB_PARTS.reduce((n, p) => n + lines(p), 0);
  assert.ok(total >= 390 && total <= 450, `club-emblems parts ~400 lines (got ${total})`);
});

test('photo-safari export surface, snapshot/draw/keys/panel parity', async () => {
  const tmp = loadMirror();
  try {
    const mod = await import(pathToFileURL(path.join(tmp, PHOTO.parent)).href);
    assert.deepEqual(Object.keys(mod).sort(), ['default', 'drawHud', 'drawWorld', 'keys', 'onSnapshot', 'panel']);
    assert.equal(mod.default.id, 'photo-safari');
    assert.equal(mod.default.on, true);
    assert.equal(mod.default.keys, mod.keys);

    const sends = [];
    const state = {
      id: 1,
      me: {},
      now: 1000,
      W: 800,
      H: 600,
      send: m => sends.push(m),
      snap: { t: 1, p: [{ id: 1, n: 'Ash', x: 100, y: 100, r: 10 }] },
    };
    const f = { 'photo-safari': { a: { 1: [1, 10, 60, 1, 2, 3, 'Pidgey', 5, 7, 100, 120, 'w'] }, b: [[1, 3, 4]] } };
    mod.onSnapshot(state, f);
    const ctx = recCtx();
    mod.drawWorld(ctx, { x: 0, y: 0 }, state);
    const texts = textOf(ctx.log);
    assert.ok(texts.includes('SHOTS 1/3'), 'world shot text');
    assert.ok(texts.includes('Pidgey +5'), 'snap flash text');
    assert.ok(ctx.log.some(e => e[0] === 'stroke' && e[1] && e[1] !== undefined && (e[2] === 2 || e[2] === 3)));
    mod.drawHud(ctx, state);
    assert.ok(textOf(ctx.log).includes('SAFARI 1/3 · 2-3 · 50s'), 'HUD strip text');

    assert.equal(mod.keys.F2(state, {}), true);
    assert.deepEqual(sends.pop(), { f: 'photo-safari', op: 'snap' });
    assert.equal(mod.keys.F2(state, { shiftKey: true }), true);
    assert.deepEqual(sends.pop(), { f: 'photo-safari', op: 'cancel' });
    assert.equal(mod.keys.F2({ ...state, me: { dead: true } }, {}), false);
    const idle = { ...state, id: 2, snap: { t: 1, p: [{ id: 2, n: 'Misty', x: 1, y: 1, r: 8 }] } };
    mod.onSnapshot(idle, { 'photo-safari': { a: {}, b: [] } });
    assert.equal(mod.keys.F2(idle, {}), true);
    assert.deepEqual(sends.pop(), { f: 'photo-safari', op: 'start' });

    mod.onSnapshot(state, f);
    withDoc(({ hud }) => {
      mod.panel(state);
      mod.panel(state);
      assert.equal(hud.children.length, 1, 'panel mounts once');
      const html = hud.children[0].textContent;
      assert.ok(html.includes('Field Safari - F2 start/snap, Shift+F2 cancel'));
      assert.ok(html.includes('Active: 2 vs 3 · 1/3 shots · 50s'));
      assert.ok(html.includes('1. Ash — 3 wins, best 4'));
      mod.panel(null);
      assert.ok(hud.children[0].textContent.includes('Field Safari: spectating'));
    });
    assert.doesNotThrow(() => mod.panel(state));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('club-emblems export surface, snapshot/draw/keys/panel parity', async () => {
  const tmp = loadMirror();
  try {
    const mod = await import(pathToFileURL(path.join(tmp, CLUB.parent)).href);
    assert.deepEqual(Object.keys(mod), ['default']);
    assert.equal(mod.default.id, 'club-emblems');
    assert.equal(mod.default.on, true);
    const clubs = (await import(pathToFileURL(path.join(tmp, 'shared/clubs.js')).href)).CLUBS;

    const sends = [];
    const state = {
      id: 1,
      me: {},
      now: 1000,
      W: 800,
      H: 600,
      send: m => sends.push(m),
      snap: {
        t: 1,
        p: [
          { id: 1, n: 'Ash', x: 100, y: 100, r: 10 },
          { id: 2, n: 'Misty', x: 200, y: 200, r: 10 },
        ],
      },
    };
    const f = {
      'club-emblems': {
        wk: 2,
        c: [
          [0, 3, 6, 2, 0],
          [1, 1, 10, 1, 1],
        ],
        m: [
          [1, 0],
          [2, 0],
        ],
        cl: [[1, 0]],
      },
    };
    mod.default.onSnapshot(state, f);
    const ctx = recCtx();
    mod.default.drawWorld(ctx, { x: 0, y: 0 }, state);
    assert.ok(
      ctx.log.some(e => e[0] === 'rotate'),
      'rotated diamond emblem drawn',
    );
    assert.ok(
      ctx.log.some(e => e[0] === 'arc' && e[3] === 14),
      'owner halo drawn',
    );
    mod.default.drawHud(ctx, state);
    const hudText = textOf(ctx.log).find(t => t.startsWith('CLUB '));
    assert.ok(hudText && hudText.endsWith('3/6 · 2 members'), 'club HUD badge text');

    assert.equal(mod.default.keys.Equal(state, {}), true);
    assert.deepEqual(sends.pop(), { f: 'club-emblems', op: 'claim' });
    assert.equal(mod.default.keys.Equal(state, { shiftKey: true }), true);
    assert.deepEqual(sends.pop(), { f: 'club-emblems', op: 'inspect' });
    assert.equal(mod.default.keys.Equal({ ...state, me: { dead: true } }, {}), false);
    assert.equal(mod.default.keys.Equal({ ...state, me: null }, {}), false);

    withDoc(({ hud }) => {
      assert.doesNotThrow(() => mod.default.panel(state));
      const root = hud.children.find(e => e.id === 'feat-club-emblems');
      assert.ok(root, 'panel root mounted');
      const title = root.children[0];
      assert.equal(title.textContent, 'LAN Club page — week 3');
      const buttons = [];
      const walk = el => {
        if (el.tagName === 'button') buttons.push(el);
        for (const c of el.children) walk(c);
      };
      walk(root);
      const join = buttons.find(b => b.attrs['aria-label'] === 'Join ' + clubs[0].n);
      const claim = buttons.find(b => b.attrs['aria-label'] === 'Claim weekly club reward');
      const leave = buttons.find(b => b.attrs['aria-label'] === 'Leave club');
      assert.ok(join && claim && leave);
      assert.equal(join.disabled, true);
      assert.equal(join.textContent, 'Current');
      assert.equal(claim.disabled, true);
      join.listeners.click();
      assert.deepEqual(sends.pop(), { f: 'club-emblems', op: 'join', club: clubs[0].id });
      leave.listeners.click();
      assert.deepEqual(sends.pop(), { f: 'club-emblems', op: 'leave' });
      claim.listeners.click();
      assert.deepEqual(sends.pop(), { f: 'club-emblems', op: 'claim' });

      const titleWrites = title.writes;
      mod.default.panel(state);
      assert.equal(title.writes, titleWrites, 'panel output memoised on unchanged state');
      const doneFrag = { 'club-emblems': { wk: 2, c: [[0, 6, 6, 2, 1]], m: [[1, 0]], cl: [[1, 0]] } };
      mod.default.onSnapshot({ ...state, snap: { ...state.snap, t: 2 } }, doneFrag);
      mod.default.panel(state);
      assert.equal(claim.disabled, false, 'done unclaimed week enables Claim');
      assert.equal(leave.disabled, false);
      assert.ok(title.writes > titleWrites, 'panel updates when state changes');
    });
    assert.doesNotThrow(() => mod.default.panel(state));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
