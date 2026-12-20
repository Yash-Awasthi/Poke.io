// P0-s7h-2a: client seasonal-bounty and climate-survey split into state/draw/panel parts; parity checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const PARTS = {
  'seasonal-bounty': {
    parent: read('public/js/features/seasonal-bounty.js'),
    state: read('public/js/features/parts/seasonal-bounty/state.js'),
    draw: read('public/js/features/parts/seasonal-bounty/draw.js'),
    panel: read('public/js/features/parts/seasonal-bounty/panel.js'),
  },
  'climate-survey': {
    parent: read('public/js/features/climate-survey.js'),
    state: read('public/js/features/parts/climate-survey/state.js'),
    draw: read('public/js/features/parts/climate-survey/draw.js'),
    panel: read('public/js/features/parts/climate-survey/panel.js'),
  },
};

const sharedBase = pathToFileURL(path.join(root, 'shared')).href + '/';
const loader = `export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('/shared/')) return { url: ${JSON.stringify(sharedBase)} + specifier.slice(8), shortCircuit: true };
  return nextResolve(specifier, context);
}`;
register('data:text/javascript,' + encodeURIComponent(loader), import.meta.url);

const URL_BASE = pathToFileURL(path.join(root, 'public/js/features')).href + '/';
const sbMod = await import(URL_BASE + 'seasonal-bounty.js');
const csMod = await import(URL_BASE + 'climate-survey.js');
const sb = sbMod.default;
const cs = csMod.default;
const { COLORS } = await import(pathToFileURL(path.join(root, 'public/js/tokens.js')).href);
const { CLIMATES, CLIMATE_BY_ID, SEASON, climateSurveyFor } = await import(pathToFileURL(path.join(root, 'shared/climates.js')).href);
const { REGIONS } = await import(pathToFileURL(path.join(root, 'shared/regions.js')).href);

// ---- minimal DOM stub (ids, tree, listeners, textContent write counter) ----
function makeDoc() {
  const byId = new Map();
  const doc = { writes: 0 };
  class El {
    constructor(tag) {
      this.tagName = String(tag).toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.attrs = {};
      this.listeners = {};
      this.style = {};
      this.hidden = false;
      this.disabled = false;
      this.className = '';
      this._text = '';
      this._id = '';
      this.ownerDocument = doc;
    }
    get isConnected() {
      return this.parentNode != null;
    }
    get id() {
      return this._id;
    }
    set id(v) {
      this._id = String(v);
      if (this._id) byId.set(this._id, this);
    }
    get textContent() {
      return this._text;
    }
    set textContent(v) {
      this._text = String(v);
      doc.writes++;
    }
    get firstChild() {
      return this.children[0] || null;
    }
    appendChild(c) {
      c.parentNode = this;
      this.children.push(c);
      return c;
    }
    removeChild(c) {
      const i = this.children.indexOf(c);
      if (i >= 0) this.children.splice(i, 1);
      c.parentNode = null;
      return c;
    }
    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'id') this.id = String(v);
    }
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    }
    addEventListener(t, fn) {
      (this.listeners[t] ||= []).push(fn);
    }
    click() {
      for (const fn of this.listeners.click || []) fn({ target: this, preventDefault() {} });
    }
  }
  doc.createElement = tag => new El(tag);
  doc.getElementById = id => byId.get(id) || null;
  doc.head = new El('head');
  doc.body = new El('body');
  doc.documentElement = new El('html');
  doc.documentElement.dataset = {};
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.hud = new El('div');
  doc.hud.id = 'hud';
  doc.body.appendChild(doc.hud);
  return doc;
}
const doc = makeDoc();
globalThis.document = doc;

function walk(node, fn) {
  fn(node);
  for (const c of node.children) walk(c, fn);
}
function findAll(node, pred) {
  const out = [];
  walk(node, e => {
    if (pred(e)) out.push(e);
  });
  return out;
}
function findOne(node, pred) {
  const out = findAll(node, pred);
  assert.ok(out.length >= 1, 'expected matching element');
  return out[0];
}
function recCtx() {
  const calls = [];
  return {
    calls,
    canvas: { width: 800, height: 400 },
    fillStyle: '',
    strokeStyle: '',
    font: '',
    textAlign: '',
    textBaseline: '',
    globalAlpha: 1,
    lineWidth: 1,
    save() {
      calls.push(['save']);
    },
    restore() {
      calls.push(['restore']);
    },
    fillRect(x, y, w, h) {
      calls.push(['fillRect', x, y, w, h, this.fillStyle]);
    },
    strokeRect(x, y, w, h) {
      calls.push(['strokeRect', x, y, w, h, this.strokeStyle]);
    },
    measureText(t) {
      return { width: String(t).length * 6 };
    },
    fillText(t, x, y) {
      calls.push(['fillText', t, x, y, this.globalAlpha, this.fillStyle, this.font, this.textAlign]);
    },
  };
}
const texts = ctx => ctx.calls.filter(c => c[0] === 'fillText');
const lastText = ctx => texts(ctx).map(c => c[1]);

test('partition: each part range lands once, parts never import parent, parent shell imports parts once', () => {
  const anchors = {
    'seasonal-bounty': {
      state: [
        "export const ID = 'seasonal-bounty'",
        'export const CSS =',
        'export const UI =',
        'function clamp',
        'function sanitizeTypes',
        'function findRow',
        'function applyFragment',
        'export function onSnapshot',
        'function maybeSync',
      ],
      draw: ['function reducedMotion', 'function textWidth', 'function fitFont', 'function drawText', 'function drawBox', 'function drawHudInner', 'export function drawHud'],
      panel: ['function mk', 'function btn', 'function ensureDom', 'function updateDom', 'export function panel'],
    },
    'climate-survey': {
      state: [
        "export const ID = 'climate-survey'",
        'export const FEAT',
        'export const TITLE',
        'export const CLIMATE_COLOR_KEYS',
        'export const CLIMATE_BIT',
        'export const MASK10',
        'export const FONT',
        'export const CSS_TEXT',
        'export const UI =',
        'function toInt',
        'function clamp',
        'function popcount',
        'function climateColor',
        'function climateBit',
        'function parseRow',
        'function regionIndex',
        'function regionName',
        'function reducedMotion',
        'function textWidth',
        'function canInspect',
        'function resetSurvey',
        'export function onSnapshot',
      ],
      draw: ['export function drawHud'],
      panel: ['function el', 'function ensureDom', 'export function panel'],
    },
  };
  for (const feat of ['seasonal-bounty', 'climate-survey']) {
    const p = PARTS[feat];
    for (const [part, names] of Object.entries(anchors[feat])) {
      for (const name of names) {
        assert.ok(p[part].includes(name), `${feat}/${part} has ${name}`);
        const hits = ['state', 'draw', 'panel'].filter(k => p[k].includes(name)).length;
        assert.equal(hits, 1, `${feat}: ${name} lands in exactly one part`);
      }
      assert.ok(!p[part].includes(`/features/${feat}.js`), `${feat}/${part} has no parent path`);
      assert.ok(!new RegExp(`from ['"]\\.\\./\\.\\./${feat}\\.js['"]`).test(p[part]), `${feat}/${part} does not import parent`);
    }
    assert.match(p.state, /from '\/shared\/climates\.js'/);
    assert.match(p.draw, /from '\.\.\/\.\.\/\.\.\/tokens\.js'/, `${feat}/draw rebases tokens import`);
    assert.match(p.draw, /from '\.\/state\.js'/);
    assert.match(p.panel, /from '\.\/state\.js'/);
    assert.ok(!p.parent.includes('function ') && !/^\s*const /m.test(p.parent), `${feat} parent shell holds no logic`);
    for (const part of ['state', 'draw', 'panel']) {
      const imp = `'./parts/${feat}/${part}.js'`;
      assert.equal(p.parent.split(imp).length - 1, 1, `${feat} parent imports ${part} once`);
    }
  }
  assert.ok(!PARTS['seasonal-bounty'].state.includes('tokens.js'), 'seasonal-bounty state needs no COLORS');
  assert.match(PARTS['seasonal-bounty'].panel, /from '\/shared\/climates\.js'/);
  assert.match(PARTS['climate-survey'].state, /from '\/shared\/regions\.js'/);
  assert.match(PARTS['climate-survey'].panel, /from '\/shared\/climates\.js'/);
  assert.match(PARTS['climate-survey'].panel, /from '\/shared\/regions\.js'/);
});

test('export parity: both parents expose exactly onSnapshot/drawHud/panel plus default id/on/hooks', () => {
  for (const [mod, parent, id] of [
    [sbMod, sb, 'seasonal-bounty'],
    [csMod, cs, 'climate-survey'],
  ]) {
    assert.deepEqual(Object.keys(mod).sort(), ['default', 'drawHud', 'onSnapshot', 'panel']);
    assert.equal(parent.id, id);
    assert.equal(parent.on, true);
    assert.equal(parent.onSnapshot, mod.onSnapshot);
    assert.equal(parent.drawHud, mod.drawHud);
    assert.equal(parent.panel, mod.panel);
    assert.equal(typeof parent.onSnapshot, 'function');
    assert.equal(typeof parent.drawHud, 'function');
    assert.equal(typeof parent.panel, 'function');
    assert.deepEqual(Object.keys(parent).sort(), ['drawHud', 'id', 'on', 'onSnapshot', 'panel']);
  }
});

test('hook guards: missing document, null state, me === null tolerate calls without throwing', () => {
  const saved = globalThis.document;
  delete globalThis.document;
  try {
    assert.doesNotThrow(() => sb.panel({ id: 7, me: null, send() {} }));
    assert.doesNotThrow(() => cs.panel({ id: 7, me: null, send() {} }));
  } finally {
    globalThis.document = saved;
  }
  assert.doesNotThrow(() => sb.onSnapshot(null, null));
  assert.doesNotThrow(() => cs.onSnapshot(null, null));
  assert.doesNotThrow(() => sb.drawHud(null, null));
  assert.doesNotThrow(() => cs.drawHud(null, null));
  assert.doesNotThrow(() => sb.panel(null));
  assert.doesNotThrow(() => cs.panel(null));
});

test('seasonal-bounty snapshot/strip: target, accept/complete lines, bar fill, flash alpha and reduced motion', () => {
  const target = CLIMATES[0];
  const typeText = target.types.join('/');
  const fr = over => ({
    'seasonal-bounty': { t: 0, s: 0, sn: 'Winter', n: target.n, ty: target.types.slice(), r: [[7, 0, 0, 0]], ...over },
  });
  const base = { id: 7, me: { dead: false, mode: 'ffa', climate: target.id }, snap: {}, now: 1000, W: 800, H: 400 };

  sb.onSnapshot(base, fr());
  let ctx = recCtx();
  sb.drawHud(ctx, base);
  const ready = texts(ctx).find(c => c[1] === `BOUNTY Winter - ${target.n} [${typeText}] - READY`);
  assert.ok(ready, 'ready strip drawn');
  assert.equal(ready[5], COLORS.paper);
  assert.equal(ready[2], 400, 'centered strip text');
  assert.ok(
    ctx.calls.some(c => c[0] === 'fillRect' && c[5] === COLORS.ink),
    'track drawn',
  );
  assert.ok(!ctx.calls.some(c => c[0] === 'fillRect' && c[5] === COLORS.gold), 'no fill before accept');

  // accept: flash at now, half alpha at half window, 1/3 bar
  sb.onSnapshot(base, fr({ r: [[7, 1, 0, 1]] }));
  ctx = recCtx();
  sb.drawHud(ctx, { ...base, now: 1900 });
  const accepted = texts(ctx).find(c => c[1] === `BOUNTY Winter - ${target.n} [${typeText}] 1/3`);
  assert.ok(accepted, 'accepted strip line');
  const acceptFlash = texts(ctx).find(c => c[1] === 'BOUNTY ACCEPTED');
  assert.ok(acceptFlash, 'accept flash drawn');
  assert.ok(Math.abs(acceptFlash[4] - 0.5) < 1e-9, 'flash alpha halves at half window');
  assert.equal(acceptFlash[5], COLORS.gold);
  const gold = ctx.calls.find(c => c[0] === 'fillRect' && c[5] === COLORS.gold);
  assert.ok(gold);
  assert.ok(Math.abs(gold[3] - 430 / 3) < 1e-9, 'bar fills one third');

  // reduced motion branch forces alpha 1
  doc.documentElement.dataset.motion = 'reduce';
  ctx = recCtx();
  sb.drawHud(ctx, { ...base, now: 1900 });
  doc.documentElement.dataset.motion = '';
  assert.equal(texts(ctx).find(c => c[1] === 'BOUNTY ACCEPTED')[4], 1);

  // done: complete line green, full bar, complete flash
  const later = { ...base, now: 2000, snap: {} };
  sb.onSnapshot(later, fr({ r: [[7, 1, 1, 3]] }));
  ctx = recCtx();
  sb.drawHud(ctx, { ...later, now: 2900 });
  const doneLine = texts(ctx).find(c => c[1] === `BOUNTY ${target.n} COMPLETE`);
  assert.ok(doneLine, 'complete strip line');
  assert.equal(doneLine[5], COLORS.green);
  const doneFlash = texts(ctx).find(c => c[1] === 'BOUNTY COMPLETE');
  assert.ok(doneFlash && Math.abs(doneFlash[4] - 0.5) < 1e-9);
  assert.equal(doneFlash[5], COLORS.green);
  const full = ctx.calls.find(c => c[0] === 'fillRect' && c[5] === COLORS.green && c[4] === 4);
  assert.ok(full);
  assert.ok(Math.abs(full[3] - 430) < 1e-9, 'done bar is full');

  // past flash window draws strip only
  ctx = recCtx();
  sb.drawHud(ctx, { ...later, now: 5000 });
  assert.ok(lastText(ctx).includes(`BOUNTY ${target.n} COMPLETE`));
  assert.ok(!lastText(ctx).includes('BOUNTY COMPLETE'));

  // guards: tiny canvas, missing me, invalid target hides strip
  ctx = recCtx();
  sb.drawHud(ctx, { ...base, now: 1000, W: 100, H: 100 });
  assert.equal(ctx.calls.length, 0);
  ctx = recCtx();
  sb.drawHud(ctx, { id: 7, me: null, snap: {}, now: 1000, W: 800, H: 400 });
  assert.equal(ctx.calls.length, 0);
  sb.onSnapshot(base, fr({ t: 99, r: [] }));
  ctx = recCtx();
  sb.drawHud(ctx, { ...base, now: 3000 });
  assert.equal(texts(ctx).length, 0);

  // types fallback/cap: non-string filtered, capped at 6
  sb.onSnapshot(base, fr({ ty: ['a', '', 3, 'b', 'c', 'd', 'e', 'f', 'g'], r: [] }));
  ctx = recCtx();
  sb.drawHud(ctx, { ...base, now: 3000 });
  assert.ok(texts(ctx).some(c => c[1] === `BOUNTY Winter - ${target.n} [a/b/c/d/e/f] - READY`));
});

test('seasonal-bounty panel: DOM once, accept/inspect sends, toggle, row states, memoized writes', () => {
  const sent = [];
  const target = CLIMATES[0];
  const state = { id: 7, me: { dead: false, mode: 'ffa', climate: target.id }, snap: {}, now: 1000, send: m => sent.push(m) };
  const fr = over => ({
    'seasonal-bounty': { t: 0, s: 0, sn: 'Winter', n: target.n, ty: target.types.slice(), r: [[7, 0, 0, 0]], ...over },
  });
  sb.onSnapshot(state, fr());
  sb.panel(state);

  const rootEl = doc.getElementById('feat-seasonal-bounty');
  assert.ok(rootEl, 'root built');
  assert.equal(rootEl.parentNode, doc.hud);
  assert.equal(findAll(doc.head, e => e.id === 'feat-seasonal-bounty-css').length, 1);
  const toggle = doc.getElementById('feat-bounty-toggle');
  const accept = doc.getElementById('feat-bounty-accept');
  const inspect = doc.getElementById('feat-bounty-inspect');
  const body = findOne(rootEl, e => e.className === 'sb-body');
  const season = findOne(rootEl, e => e.className === 'sb-row');
  assert.equal(toggle.textContent, 'Hide');
  assert.equal(season.textContent, 'Season: Winter');
  assert.ok(findAll(rootEl, e => e.className === 'sb-row').some(e => e.textContent === `Target: ${target.n} [${target.types.join('/')}]`));
  assert.ok(findAll(rootEl, e => e.className === 'sb-row').some(e => e.textContent === 'Not accepted'));
  assert.equal(findAll(rootEl, e => e.className === 'sb-pips')[0].children.length, 3);
  assert.equal(accept.textContent, 'Accept bounty');
  assert.equal(accept.disabled, false);
  assert.equal(inspect.disabled, false);

  // memoized: same snapshot/state writes nothing and reuses root
  doc.writes = 0;
  sb.panel(state);
  assert.equal(doc.writes, 0, 'signature memoization skips writes');
  assert.equal(findAll(doc.hud, e => e.id === 'feat-seasonal-bounty').length, 1);
  assert.equal(findAll(doc.head, e => e.id === 'feat-seasonal-bounty-css').length, 1);

  accept.click();
  inspect.click();
  assert.deepEqual(sent, [
    { f: 'seasonal-bounty', op: 'accept' },
    { f: 'seasonal-bounty', op: 'inspect' },
  ]);

  toggle.click();
  assert.equal(body.hidden, true);
  assert.equal(toggle.textContent, 'Show');
  toggle.click();
  assert.equal(body.hidden, false);
  assert.equal(toggle.textContent, 'Hide');

  // accepted row: lock accept, pips fill
  sb.onSnapshot(state, fr({ r: [[7, 1, 0, 2]] }));
  sb.panel(state);
  assert.equal(accept.textContent, 'Bounty active');
  assert.equal(accept.disabled, true);
  const pips = findAll(rootEl, e => e.className === 'sb-pips')[0].children;
  assert.deepEqual(
    pips.map(p => p.className),
    ['sb-pip on', 'sb-pip on', 'sb-pip'],
  );
  const before = sent.length;
  accept.click();
  assert.equal(sent.length, before, 'active bounty refuses accept');

  // done row: all pips done
  sb.onSnapshot(state, fr({ r: [[7, 1, 1, 3]] }));
  sb.panel(state);
  assert.equal(accept.textContent, 'Completed this season');
  assert.equal(accept.disabled, true);
  assert.ok(findAll(rootEl, e => e.className === 'sb-pips')[0].children.every(p => p.className === 'sb-pip done'));

  // missing fragment: empty state, accept locked, idle hint
  sb.onSnapshot(state, {});
  sb.panel(state);
  const empty = findOne(rootEl, e => e.className === 'sb-row' && e.textContent === 'No bounty data yet');
  assert.equal(empty.hidden, false);
  assert.equal(accept.disabled, true);
});

test('climate-survey snapshot/strip: progress bar, squares, flash alpha, reduced motion and guards', () => {
  const state = {
    id: 7,
    me: { dead: false, mode: 'ffa', climate: CLIMATES[0].id, region: 0 },
    snap: {},
    now: 1000,
    W: 800,
    H: 400,
  };
  const survey = climateSurveyFor(0);
  const rows = survey && Array.isArray(survey.climates) && survey.climates.length ? survey.climates : CLIMATES;
  const seen = rows[0];
  const bit = 1 << CLIMATES.findIndex(c => c.id === seen.id);
  const need = rows.length + 1;
  const fr = (have, needV, extra = {}) => ({
    'climate-survey': { s: 0, sn: 'Winter', r: [[7, bit, 1, 1, 0, bit, 0, have, needV]], ...extra },
  });
  const regionLabel = (REGIONS[0] && REGIONS[0].n) || 'Region 0';

  cs.onSnapshot(state, fr(1, need));
  let ctx = recCtx();
  cs.drawHud(ctx, { ...state, now: 1900 });
  assert.ok(
    texts(ctx).some(c => c[1] === `SURVEY ${regionLabel} 1/${need}`),
    'survey strip line',
  );
  assert.ok(
    texts(ctx).some(c => c[1] === 'Winter' && c[7] === 'right'),
    'season label right aligned',
  );
  const bg = ctx.calls.find(c => c[0] === 'fillRect' && c[5] === COLORS.toastBg);
  assert.ok(bg && bg[1] === 185 && bg[2] === 206 && bg[3] === 430 && bg[4] === 30, 'HUD bar geometry');
  const box = ctx.calls.find(c => c[0] === 'strokeRect');
  assert.ok(box && box[1] === 186 && box[2] === 207 && box[3] === 428 && box[4] === 28);
  assert.ok(
    ctx.calls.some(
      c =>
        c[0] === 'fillRect' &&
        c[5] ===
          (COLORS[
            { alpine: 'info', highland: 'muted', temperate: 'green', woodland: 'green', wetland: 'info', tropical: 'amber', arid: 'gold', volcanic: 'red', cavern: 'purple', mist: 'muted' }[seen.id]
          ] || COLORS.muted),
    ),
    'seen climate square filled',
  );
  assert.ok(texts(ctx).some(c => c[1] === `climates 1/${CLIMATES.length}`));
  const flash = texts(ctx).find(c => c[1] === 'SURVEY COMPLETE');
  assert.ok(flash, 'completion flash drawn');
  assert.ok(Math.abs(flash[4] - 0.5) < 1e-9, 'flash alpha halves at half window');
  assert.equal(flash[5], COLORS.green);
  assert.equal(flash[2], 400, 'flash centered');
  assert.equal(flash[3], 248, 'flash below bar');

  doc.documentElement.dataset.motion = 'reduce';
  ctx = recCtx();
  cs.drawHud(ctx, { ...state, now: 1900 });
  doc.documentElement.dataset.motion = '';
  assert.equal(texts(ctx).find(c => c[1] === 'SURVEY COMPLETE')[4], 1);

  ctx = recCtx();
  cs.drawHud(ctx, { ...state, now: 5000 });
  assert.ok(!lastText(ctx).includes('SURVEY COMPLETE'));

  // completion sets a fresh flash when regionsDone stays flat
  const later = { ...state, now: 6000, snap: {} };
  cs.onSnapshot(later, fr(need, need));
  ctx = recCtx();
  cs.drawHud(ctx, { ...later, now: 6900 });
  const doneFlash = texts(ctx).find(c => c[1] === 'SURVEY COMPLETE');
  assert.ok(doneFlash && Math.abs(doneFlash[4] - 0.5) < 1e-9);

  // guards: tiny canvas, missing me, missing fragment
  ctx = recCtx();
  cs.drawHud(ctx, { ...state, now: 7000, W: 100, H: 100 });
  assert.equal(ctx.calls.length, 0);
  ctx = recCtx();
  cs.drawHud(ctx, { id: 7, me: null, snap: {}, now: 7000, W: 800, H: 400 });
  assert.equal(ctx.calls.length, 0);
  cs.onSnapshot(state, {});
  ctx = recCtx();
  cs.drawHud(ctx, { ...state, now: 7000 });
  assert.equal(texts(ctx).length, 0);
});

test('climate-survey panel: DOM once, inspect send, toggle, seen rows, memoized writes', () => {
  const sent = [];
  const state = {
    id: 7,
    me: { dead: false, mode: 'ffa', climate: CLIMATES[0].id, region: 0 },
    snap: {},
    now: 1000,
    send: m => sent.push(m),
  };
  const survey = climateSurveyFor(0);
  const rows = survey && Array.isArray(survey.climates) && survey.climates.length ? survey.climates : CLIMATES;
  const seen = rows[0];
  const bit = 1 << CLIMATES.findIndex(c => c.id === seen.id);
  const need = rows.length + 1;
  const fr = (have, needV) => ({ 'climate-survey': { s: 0, sn: 'Winter', r: [[7, bit, 1, 1, 0, bit, 0, have, needV]] } });
  const regionLabel = (REGIONS[0] && REGIONS[0].n) || 'Region 0';

  cs.onSnapshot(state, fr(1, need));
  cs.panel(state);
  const rootEl = doc.getElementById('feat-climate-survey');
  assert.ok(rootEl, 'root built');
  assert.equal(rootEl.parentNode, doc.hud);
  assert.equal(findAll(doc.head, e => e.id === 'feat-climate-survey-css').length, 1);
  const toggle = rootEl.children[0].children[1];
  const body = findOne(rootEl, e => e.className === 'cs-body');
  const list = findOne(rootEl, e => e.className === 'cs-list');
  const lines = findAll(rootEl, e => e.className === 'cs-line');
  assert.ok(lines.some(p => p.textContent === 'Season: Winter'));
  const climateId = state.me.climate;
  const climateLabel = (CLIMATE_BY_ID[climateId] && CLIMATE_BY_ID[climateId].n) || climateId || '-';
  assert.ok(lines.some(p => p.textContent === `Current: ${climateLabel} - ${regionLabel}`));
  assert.ok(lines.some(p => p.textContent === `Regions surveyed: 1/${REGIONS.length} - Climates seen: 1/${CLIMATES.length} - Seasons seen: 1/4`));
  assert.ok(lines.some(p => p.textContent === `1/${need} climates recorded`));
  assert.equal(list.children.length, rows.length);
  assert.deepEqual(
    list.children[0].children.map(c => c.textContent),
    ['', `${seen.n} seen`],
  );
  assert.ok(list.children.slice(1).every(li => li.children[1].textContent.endsWith('not seen')));
  const inspect = doc.getElementById('feat-climate-inspect');
  assert.equal(inspect.disabled, false);
  assert.equal(toggle.textContent, 'Hide');

  doc.writes = 0;
  cs.panel(state);
  assert.equal(doc.writes, 1, 'signature memoization skips writes');
  assert.equal(findAll(doc.hud, e => e.id === 'feat-climate-survey').length, 1);
  assert.equal(findAll(doc.head, e => e.id === 'feat-climate-survey-css').length, 1);

  inspect.click();
  assert.deepEqual(sent, [{ f: 'climate-survey', op: 'inspect' }]);

  toggle.click();
  cs.panel(state);
  assert.equal(toggle.textContent, 'Show');
  assert.equal(body.hidden, true);
  toggle.click();
  cs.panel(state);
  assert.equal(toggle.textContent, 'Hide');
  assert.equal(body.hidden, false);

  // complete row: done status
  cs.onSnapshot(state, fr(need, need));
  cs.panel(state);
  assert.ok(findAll(rootEl, e => e.className === 'cs-line').some(p => p.textContent === 'Survey complete'));

  // dead player locks inspect
  cs.panel({ ...state, me: { ...state.me, dead: true } });
  assert.equal(inspect.disabled, true);

  // no own row: empty state clears list and shows none/idle
  cs.onSnapshot(state, { 'climate-survey': { s: 0, r: [] } });
  cs.panel(state);
  const after = findAll(rootEl, e => e.className === 'cs-line');
  assert.ok(after.some(p => p.textContent === 'No climate data yet'));
  assert.ok(after.some(p => p.textContent === 'Walk through climates to record them in the server-validated survey.'));
  assert.equal(findOne(rootEl, e => e.className === 'cs-list').children.length, 0);
});
