import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const featurePath = rel => path.join(root, 'public', 'js', 'features', rel);
const readFeature = rel => readFileSync(featurePath(rel), 'utf8');
const importFeature = rel => import(new URL('../public/js/features/' + rel, import.meta.url));

const { COLORS } = await import(new URL('../public/js/tokens.js', import.meta.url));
const social = await importFeature('social-chronicle.js');
const socialModel = await importFeature('parts/social-chronicle/model.js');
const socialDraw = await importFeature('parts/social-chronicle/draw.js');
const socialPanel = await importFeature('parts/social-chronicle/panel.js');
const socialKeys = await importFeature('parts/social-chronicle/keys.js');
const radar = await importFeature('radar-sonar.js');
const radarModel = await importFeature('parts/radar-sonar/model.js');
const radarDraw = await importFeature('parts/radar-sonar/draw.js');
const radarPanel = await importFeature('parts/radar-sonar/panel.js');

function resetSocial() {
  const ui = socialModel.UI;
  ui.t = -1;
  ui.id = null;
  ui.p = {};
  ui.h = [];
  ui.my = null;
  ui.prev = null;
  ui.flashAt = -1e9;
  ui.dom = null;
  ui.statusEl = null;
  ui.histEl = null;
  ui.sumBtn = null;
  ui.lastSig = '';
  ui.lastState = null;
}
function resetRadar() {
  const ui = radarModel.UI;
  ui.t = -1;
  ui.id = null;
  ui.row = null;
  ui.prevPings = 0;
  ui.pingAt = -1e9;
  ui.html = '';
  ui.el = null;
}

function makeEl(tag) {
  const el = {
    tag,
    children: [],
    style: {},
    attrs: {},
    id: '',
    disabled: false,
    onclick: null,
    writes: 0,
    _text: '',
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
  };
  Object.defineProperty(el, 'textContent', {
    get() {
      return el._text;
    },
    set(v) {
      el._text = v;
      el.writes += 1;
    },
  });
  return el;
}
function findById(node, id) {
  if (!node) return null;
  if (node.id === id) return node;
  const kids = node.children || [];
  for (let i = 0; i < kids.length; i++) {
    const hit = findById(kids[i], id);
    if (hit) return hit;
  }
  return null;
}
function stubDocument() {
  const doc = {
    body: makeEl('body'),
    createElement(tag) {
      return makeEl(tag);
    },
    getElementById(id) {
      return findById(doc.body, id);
    },
  };
  return doc;
}
function recordingCtx() {
  const ops = [];
  const ctx = {
    canvas: { width: 800, height: 600 },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textBaseline: '',
    textAlign: '',
    globalAlpha: 1,
    save() {
      ops.push(['save']);
    },
    restore() {
      ops.push(['restore']);
    },
    fillRect(...a) {
      ops.push(['fillRect', ...a, this.fillStyle]);
    },
    strokeRect(...a) {
      ops.push(['strokeRect', ...a, this.strokeStyle, this.lineWidth, this.globalAlpha]);
    },
    fillText(t, x, y) {
      ops.push(['fillText', t, x, y, this.fillStyle]);
    },
    measureText(t) {
      return { width: t.length * 5 };
    },
    beginPath() {
      ops.push(['beginPath']);
    },
    closePath() {
      ops.push(['closePath']);
    },
    moveTo(x, y) {
      ops.push(['moveTo', x, y]);
    },
    lineTo(x, y) {
      ops.push(['lineTo', x, y]);
    },
    fill() {
      ops.push(['fill', this.fillStyle]);
    },
    translate(x, y) {
      ops.push(['translate', x, y]);
    },
    rotate(r) {
      ops.push(['rotate', r]);
    },
  };
  return { ctx, ops };
}
const findOp = (ops, kind, pred = () => true) => ops.find(op => op[0] === kind && pred(op));

test('social-chronicle export surface and identity exact', () => {
  assert.deepEqual(Object.keys(social).sort(), ['MILESTONE_UI', 'UI', 'allowed', 'default', 'drawHud', 'keys', 'myHistory', 'nameOf', 'onSnapshot', 'panel', 'parseFragment', 'summary']);
  assert.deepEqual(Object.keys(social.default).sort(), ['drawHud', 'id', 'keys', 'on', 'onSnapshot', 'panel']);
  assert.equal(social.default.id, 'social-chronicle');
  assert.equal(social.default.on, true);
  assert.equal(social.default.onSnapshot, social.onSnapshot);
  assert.equal(social.default.drawHud, social.drawHud);
  assert.equal(social.default.keys, social.keys);
  assert.equal(social.default.panel, social.panel);
  assert.equal(social.UI, socialModel.UI);
  assert.equal(social.drawHud, socialDraw.drawHud);
  assert.equal(social.panel, socialPanel.panel);
  assert.equal(social.keys, socialKeys.keys);
  assert.equal(social.MILESTONE_UI, socialModel.MILESTONE_UI);
  assert.equal(social.MILESTONE_UI.length, 4);
  assert.equal(Object.isFrozen(social.MILESTONE_UI), true);
});

test('radar-sonar default-only export surface exact', () => {
  assert.deepEqual(Object.keys(radar), ['default']);
  assert.deepEqual(Object.keys(radar.default).sort(), ['drawHud', 'id', 'keys', 'on', 'onSnapshot', 'panel']);
  assert.equal(radar.default.id, 'radar-sonar');
  assert.equal(radar.default.on, true);
  assert.equal(radar.default.onSnapshot, radarModel.onSnapshot);
  assert.equal(radar.default.drawHud, radarDraw.drawHud);
  assert.equal(radar.default.keys, radarPanel.keys);
  assert.equal(radar.default.panel, radarPanel.panel);
  assert.equal(radarModel.CARD_W, 226);
  assert.equal(radarModel.CARD_H, 64);
  assert.equal(radarModel.SWEEP_MS, 900);
  assert.equal(radarModel.KEY_LABEL, 'Numpad5');
});

test('moved definitions land once and parts never import their parent', () => {
  const scParent = readFeature('social-chronicle.js');
  const radarParent = readFeature('radar-sonar.js');
  assert.doesNotMatch(scParent, /^(?:export\s+)?(?:function|const)\s/m);
  assert.doesNotMatch(radarParent, /^(?:export\s+)?(?:function|const)\s/m);
  const scParts = {
    model: readFeature('parts/social-chronicle/model.js'),
    draw: readFeature('parts/social-chronicle/draw.js'),
    panel: readFeature('parts/social-chronicle/panel.js'),
    keys: readFeature('parts/social-chronicle/keys.js'),
  };
  const radarParts = {
    model: readFeature('parts/radar-sonar/model.js'),
    draw: readFeature('parts/radar-sonar/draw.js'),
    panel: readFeature('parts/radar-sonar/panel.js'),
  };
  const scNames = [
    'ID',
    'MAX_HIST',
    'MAX_ROWS',
    'FLASH_MS',
    'STRIP_X',
    'STRIP_Y',
    'STRIP_W',
    'STRIP_H',
    'STRIP_PAD',
    'STRIP_BORDER',
    'STRIP_FONT',
    'TITLE',
    'SUMMARY_TEXT',
    'SPECTATING_TEXT',
    'EMPTY_HISTORY_TEXT',
    'BLOCKED_KEYS',
    'CODE_LABEL',
    'MILESTONE_UI',
    'UI',
    'nowOf',
    'parseFragment',
    'onSnapshot',
    'allowed',
    'summary',
    'nameOf',
    'myHistory',
    'historyLine',
    'textWidth',
    'prefersReducedMotion',
    'drawHud',
    'isSpectating',
    'statusText',
    'makeNode',
    'appendNode',
    'setStyle',
    'setText',
    'applyStyles',
    'addChild',
    'getPanelRoot',
    'buildPanel',
    'panelSignature',
    'panel',
    'keys',
  ];
  const radarNames = [
    'ID',
    'TITLE',
    'RULE',
    'KEY_LABEL',
    'ROW_CAP',
    'BLIP_CAP',
    'CARD_W',
    'CARD_H',
    'SWEEP_MS',
    'NAME_MAX',
    'DIST_MAX',
    'CD_MAX',
    'CARD_X_PAD',
    'CARD_Y',
    'SWEEP_GROW',
    'UI',
    'resetUI',
    'finite',
    'nowOf',
    'clamp',
    'readBlip',
    'rowFrom',
    'onSnapshot',
    'drawChevron',
    'drawCooldownBar',
    'drawBlips',
    'drawReadyLine',
    'drawSweepRing',
    'drawHud',
    'keys',
    'panelEl',
    'panelLines',
    'panel',
  ];
  const count = (sources, name) => {
    const re = new RegExp('(?:^|\\n)(?:export\\s+)?(?:function|const)\\s+' + name + '\\b', 'g');
    return Object.values(sources).reduce((n, src) => n + (src.match(re) || []).length, 0);
  };
  for (const name of scNames) assert.equal(count(scParts, name), 1, 'social-chronicle ' + name);
  for (const name of radarNames) assert.equal(count(radarParts, name), 1, 'radar-sonar ' + name);
  for (const src of Object.values(scParts)) assert.doesNotMatch(src, /social-chronicle\.js/);
  for (const src of Object.values(radarParts)) assert.doesNotMatch(src, /radar-sonar\.js/);
  for (const file of ['parts/social-chronicle/draw.js', 'parts/social-chronicle/panel.js', 'parts/radar-sonar/draw.js', 'parts/radar-sonar/panel.js']) {
    assert.match(readFeature(file), /from '\.\.\/\.\.\/\.\.\/tokens\.js'/);
    assert.doesNotMatch(readFeature(file), /from '\.\.\/tokens\.js'/);
  }
});

test('social-chronicle snapshot, caps, proto guard, names and flash parity', () => {
  resetSocial();
  const sent = [];
  const p = { me: [2, 3, 4, 5, 9], constructor: [1, 1, 1, 1, 1], prototype: [1, 1, 1, 1, 1] };
  Object.defineProperty(p, '__proto__', { value: [9, 9, 9, 9, 9], enumerable: true });
  const h = [];
  for (let i = 0; i < 30; i++) h.push(['me', 'T', 'other', 'e' + i]);
  const frag = { p, h };
  const state = { id: 'me', now: 500, me: { dead: false }, snap: { t: 10, p: [{ id: 'other', n: '  Bob ' }] }, f: { 'social-chronicle': frag }, send: m => sent.push(m) };
  social.onSnapshot(state, null);
  assert.deepEqual(Object.keys(social.UI.p), ['me']);
  assert.deepEqual(social.UI.p.me, { trades: 2, wins: 3, losses: 4, teamWins: 5, mask: 9 });
  assert.equal(Object.prototype.polluted, undefined);
  assert.equal(social.UI.h.length, 24);
  assert.equal(social.UI.h[0].extra, 'e6');
  assert.equal(social.UI.h[23].extra, 'e29');
  assert.equal(social.UI.my.trades, 2);
  const hist = social.myHistory(state);
  assert.equal(hist.length, 3);
  assert.deepEqual(
    hist.map(r => r.extra),
    ['e27', 'e28', 'e29'],
  );
  assert.equal(hist[0].label, 'Trade');
  assert.equal(hist[0].name, 'Bob');
  assert.equal(social.nameOf(state, 99), 'Trainer 99');
  assert.equal(social.UI.prev.trades, 2);

  const grown = { id: 'me', now: 900, snap: { t: 11 }, f: { 'social-chronicle': { p: { me: [3, 3, 4, 5, 9] }, h: [] } } };
  social.onSnapshot(grown, null);
  assert.equal(social.UI.flashAt, 900);
  const same = { id: 'me', now: 1200, snap: { t: 12 }, f: { 'social-chronicle': { p: { me: [3, 3, 4, 5, 9] }, h: [] } } };
  social.onSnapshot(same, null);
  assert.equal(social.UI.flashAt, 900);
  const maskGain = { id: 'me', now: 1300, snap: { t: 13 }, f: { 'social-chronicle': { p: { me: [3, 3, 4, 5, 13] }, h: [] } } };
  social.onSnapshot(maskGain, null);
  assert.equal(social.UI.flashAt, 1300);
  const reset = { id: 'me', now: 1400, snap: { t: 5 }, f: { 'social-chronicle': { p: {}, h: [] } } };
  social.onSnapshot(reset, null);
  assert.equal(social.UI.t, 5);
  assert.deepEqual(social.UI.h, []);
  social.parseFragment({
    id: 'me',
    f: { 'social-chronicle': { p: {}, h: [['me', 'X', 'other', 'bad'], 'not-a-row', ['me', 'W', 'o', 'y'], [null, 'T', 'o', 'z']] } },
  });
  assert.equal(social.UI.h.length, 1);
  assert.deepEqual(social.UI.h[0], { pid: 'me', code: 'W', other: 'o', extra: 'y' });

  assert.equal(social.allowed(null), false);
  assert.equal(social.allowed({ id: 'me', me: { dead: true }, send() {} }), false);
  assert.equal(social.summary(null), false);
  assert.equal(social.summary(state), true);
  assert.deepEqual(sent.pop(), { f: 'social-chronicle', op: 'summary' });
  assert.equal(
    social.summary({
      id: 'me',
      me: { dead: false },
      send() {
        throw new Error('x');
      },
    }),
    false,
  );
  assert.equal(social.keys.NumpadDecimal(state, { repeat: true }), false);
  assert.equal(sent.length, 0);
  assert.equal(social.keys.NumpadDecimal(state, {}), true);
  assert.deepEqual(sent.pop(), { f: 'social-chronicle', op: 'summary' });
  let fallback = null;
  social.parseFragment(null, { 'social-chronicle': { p: { me: [1, 0, 0, 0, 1] }, h: [] } });
  assert.equal(social.UI.my, null);
  assert.equal(social.UI.p.me.trades, 1);
  fallback = social.parseFragment({ id: 'me' }, { 'social-chronicle': { p: { me: [4, 0, 0, 0, 1] }, h: [] } });
  assert.equal(fallback, undefined);
  assert.equal(social.UI.my.trades, 4);
});

test('social-chronicle drawHud strip, flash and guard parity', () => {
  resetSocial();
  assert.equal(socialDraw.textWidth({}, 'abcd'), 24);
  assert.equal(socialDraw.statusText().split('\n')[0], 'Trades 0 - Duel 0/0 - Team wins 0');
  assert.equal(socialDraw.isSpectating(null), true);
  assert.equal(socialDraw.isSpectating({ me: { dead: false } }), false);
  const frag = { p: { me: [2, 1, 0, 1, 3] }, h: [] };
  const state = { id: 'me', now: 100, snap: { t: 10 }, me: { dead: false }, W: 800, H: 600, f: { 'social-chronicle': frag } };
  social.onSnapshot(state, null);
  const rec = recordingCtx();
  social.drawHud(rec.ctx, state);
  assert.deepEqual(findOp(rec.ops, 'fillRect'), ['fillRect', 8, 146, 218, 22, COLORS.scrim]);
  assert.deepEqual(findOp(rec.ops, 'strokeRect'), ['strokeRect', 8, 146, 218, 22, COLORS.trim, 2, 1]);
  const text = findOp(rec.ops, 'fillText', op => op[1].startsWith('SOCIAL'));
  assert.deepEqual(text, ['fillText', 'SOCIAL T2 - D1W/0L - C1', 16, 157.5, COLORS.paper]);
  assert.equal(
    findOp(rec.ops, 'fillText', op => op[1] === ' *'),
    undefined,
  );

  const hotState = { id: 'me', now: 1100, snap: { t: 11 }, me: { dead: false }, W: 800, H: 600, f: { 'social-chronicle': { p: { me: [3, 1, 0, 1, 3] }, h: [] } } };
  social.onSnapshot(hotState, null);
  const hot = recordingCtx();
  social.drawHud(hot.ctx, hotState);
  assert.equal(findOp(hot.ops, 'strokeRect')[5], COLORS.gold);
  const star = findOp(hot.ops, 'fillText', op => op[1] === ' *');
  assert.ok(star);
  assert.equal(star[4], COLORS.gold);
  assert.equal(star[2], 16 + 'SOCIAL T3 - D1W/0L - C1'.length * 5);

  assert.doesNotThrow(() => social.drawHud(null, state));
  assert.doesNotThrow(() => social.drawHud(recordingCtx().ctx, null));
  const deadRec = recordingCtx();
  social.drawHud(deadRec.ctx, { id: 'me', now: 1100, me: { dead: true }, W: 800, H: 600 });
  assert.equal(deadRec.ops.length, 0);
  const smallRec = recordingCtx();
  social.drawHud(smallRec.ctx, { id: 'me', now: 1100, me: { dead: false }, W: 100, H: 100 });
  const noMeasure = recordingCtx();
  delete noMeasure.ctx.measureText;
  social.drawHud(noMeasure.ctx, hotState);
  assert.ok(findOp(noMeasure.ops, 'fillText', op => op[1] === ' *'));
});

test('social-chronicle panel DOM, signatures, memoisation and click parity', () => {
  resetSocial();
  const doc = stubDocument();
  globalThis.document = doc;
  try {
    const sent = [];
    const frag = {
      p: { me: [2, 1, 0, 1, 3] },
      h: [
        ['me', 'T', 'other', 'x'],
        ['me', 'W', 'other', 'y'],
      ],
    };
    const state = {
      id: 'me',
      now: 50,
      me: { dead: false },
      snap: { t: 20, p: [{ id: 'other', n: 'Bob' }] },
      f: { 'social-chronicle': frag },
      send: m => sent.push(m),
    };
    social.onSnapshot(state, null);
    social.panel(state);
    assert.equal(doc.body.children.length, 1);
    const rootEl = doc.body.children[0];
    assert.equal(rootEl.id, 'feat-social-chronicle');
    assert.equal(rootEl.attrs['aria-live'], 'polite');
    assert.equal(rootEl.children.length, 4);
    assert.equal(rootEl.children[0].textContent, 'Social Chronicle');
    const statusEl = rootEl.children[1];
    const histEl = rootEl.children[2];
    const button = rootEl.children[3];
    assert.ok(statusEl.textContent.startsWith('Trades 2 - Duel 1/0 - Team wins 1'));
    assert.ok(statusEl.textContent.includes('[x] First Trade - 1 trade'));
    assert.ok(statusEl.textContent.includes('[ ] Duelist x3 - 3 duel wins'));
    assert.equal(histEl.textContent, 'T Trade with Bob (x)\nW Duel win with Bob (y)');
    assert.equal(button.id, 'featSocialSummaryBtn');
    assert.equal(button.attrs.type, 'button');
    assert.equal(button.textContent, 'Summary');
    assert.equal(button.style.background, COLORS.info);
    assert.equal(rootEl.style.background, COLORS.paper);
    assert.equal(button.disabled, false);
    assert.equal(button.style.cursor, 'pointer');

    const writesBefore = statusEl.writes;
    social.panel(state);
    assert.equal(statusEl.writes, writesBefore);
    assert.equal(doc.body.children.length, 1);

    const next = {
      id: 'me',
      now: 60,
      me: { dead: false },
      snap: { t: 21 },
      f: { 'social-chronicle': { p: { me: [5, 1, 0, 1, 3] }, h: frag.h } },
      send: m => sent.push(m),
    };
    social.onSnapshot(next, null);
    social.panel(next);
    assert.ok(statusEl.textContent.startsWith('Trades 5 - Duel 1/0 - Team wins 1'));
    assert.equal(statusEl.writes, writesBefore + 1);
    button.onclick();
    assert.deepEqual(sent, [{ f: 'social-chronicle', op: 'summary' }]);

    const dead = { id: 'me', now: 70, me: { dead: true }, snap: { t: 22 }, f: { 'social-chronicle': { p: {}, h: [] } } };
    social.panel(dead);
    assert.equal(statusEl.textContent, 'Social chronicle: spectating');
    assert.equal(histEl.textContent, '');
    assert.equal(button.disabled, true);
    assert.equal(button.style.cursor, 'not-allowed');
    assert.equal(button.style.opacity, '0.55');

    const emptyState = {
      id: 'me',
      now: 80,
      me: { dead: false },
      snap: { t: 23 },
      f: { 'social-chronicle': { p: { me: [5, 1, 0, 1, 3] }, h: [] } },
    };
    social.onSnapshot(emptyState, null);
    social.panel(emptyState);
    assert.equal(histEl.textContent, socialModel.EMPTY_HISTORY_TEXT);
    assert.equal(button.disabled, true);
    assert.doesNotThrow(() => social.panel(null));
    assert.doesNotThrow(() => social.panel({ id: 1, me: { dead: false } }));
  } finally {
    delete globalThis.document;
  }
  resetSocial();
  assert.doesNotThrow(() => social.panel({ id: 'me', me: { dead: false } }));
  assert.equal(social.UI.dom, null);
});

test('radar-sonar blip validation, row caps, snapshot bumps and resets', () => {
  resetRadar();
  assert.deepEqual(radarModel.readBlip(['VeryLongNameMoreThan14', 9999, -30]), ['VeryLongNameMo', 650, 330]);
  assert.equal(radarModel.readBlip(null), null);
  assert.equal(radarModel.readBlip(['', 1, 1]), null);
  assert.equal(radarModel.readBlip([null, 1, 1]), null);
  assert.equal(radarModel.readBlip(['a', 1]), null);
  assert.equal(radarModel.finite(NaN), 0);
  assert.equal(radarModel.clamp(11, 0, 10), 10);
  const rows = [
    ['p1', 2.9, 3.4, [['Alpha', 100.4, 45], ['Beta', 200, 90], 'bad', ['Gamma', 300, 180], ['Delta', 400, 270]]],
    ['p2', 1, 0, []],
    ['p3', 1, 0, []],
    ['p4', 1, 0, []],
    ['p5', 1, 0, []],
  ];
  const f = { 'radar-sonar': { r: rows } };
  assert.equal(radarModel.rowFrom(f, 'p5'), null);
  assert.deepEqual(radarModel.rowFrom(f, 'p1'), {
    pings: 2,
    cd: 3,
    blips: [
      ['Alpha', 100, 45],
      ['Beta', 200, 90],
      ['Gamma', 300, 180],
    ],
  });
  assert.equal(radarModel.rowFrom(null, 'p1'), null);
  assert.equal(radarModel.rowFrom(f, null), null);
  assert.equal(radarModel.rowFrom({ 'radar-sonar': { r: 'x' } }, 'p1'), null);

  const s1 = { id: 'p1', now: 1000, snap: { t: 10 } };
  radarModel.onSnapshot(s1, f);
  assert.equal(radarModel.UI.pingAt, 1000);
  assert.equal(radarModel.UI.row.pings, 2);
  radarModel.onSnapshot({ id: 'p1', now: 1200, snap: { t: 11 } }, f);
  assert.equal(radarModel.UI.pingAt, 1000);
  const bumped = { 'radar-sonar': { r: [['p1', 3, 1, []]] } };
  radarModel.onSnapshot({ id: 'p1', now: 1500, snap: { t: 12 } }, bumped);
  assert.equal(radarModel.UI.pingAt, 1500);
  assert.equal(radarModel.UI.row.pings, 3);
  const emptyFrag = { 'radar-sonar': { r: [] } };
  radarModel.onSnapshot({ id: 'p1', now: 1600, snap: { t: 5 } }, emptyFrag);
  assert.equal(radarModel.UI.t, 5);
  assert.equal(radarModel.UI.pingAt, -1e9);
  assert.equal(radarModel.UI.prevPings, 0);
  assert.equal(radarModel.UI.row, null);
  radarModel.onSnapshot({ id: 'other', now: 1700, snap: { t: 6 } }, bumped);
  assert.equal(radarModel.UI.id, 'other');
  assert.equal(radarModel.UI.prevPings, 0);
  assert.equal(radarModel.UI.row, null);
  assert.doesNotThrow(() => radarModel.onSnapshot(null, f));
  assert.doesNotThrow(() => radarModel.onSnapshot({ id: 'p1' }, null));
  radarModel.resetUI();
  assert.equal(radarModel.UI.t, -1);
  assert.equal(radarModel.UI.pingAt, -1e9);
});

test('radar-sonar key guards, send payload and panel lines parity', () => {
  const sent = [];
  const state = { me: { dead: false }, send: m => sent.push(m) };
  assert.equal(radarPanel.keys.Numpad5(state), true);
  assert.deepEqual(sent, [{ f: 'radar-sonar', op: 'ping' }]);
  assert.equal(radarPanel.keys.Numpad5({ me: { dead: true }, send() {} }), false);
  assert.equal(radarPanel.keys.Numpad5({ send() {} }), false);
  assert.equal(radarPanel.keys.Numpad5(null), false);
  assert.equal(radarPanel.keys.Numpad5({ me: { dead: false } }), false);

  resetRadar();
  radarModel.UI.row = {
    pings: 2,
    cd: 3,
    blips: [
      ['Alpha', 100, 45],
      ['Beta', 200, 90],
    ],
  };
  const lines = radarPanel.panelLines({ me: { dead: false } });
  assert.deepEqual(lines, ['Radar Sonar — 650 px wild ping', radarModel.RULE, 'Pings: 2 · Cooldown: 3s', 'Contact 1: Alpha at 100px bearing 45°', 'Contact 2: Beta at 200px bearing 90°']);
  assert.equal(radarPanel.panelLines(null).at(-1), 'Radar Sonar: spectating');
  radarModel.UI.row = null;
  assert.equal(radarPanel.panelLines({ me: {} }).at(-1), 'No sonar data yet.');
  radarModel.UI.row = { pings: 0, cd: 0, blips: [] };
  assert.equal(radarPanel.panelLines({ me: {} }).at(-1), 'No contacts in current window.');
});

test('radar-sonar drawHud card, sweep, ready/down and guard parity', () => {
  resetRadar();
  const f = {
    'radar-sonar': {
      r: [
        [
          'p',
          1,
          5,
          [
            ['Alpha', 100, 45],
            ['Beta', 200, 90],
          ],
        ],
      ],
    },
  };
  const state = { id: 'p', now: 2000, snap: { t: 20 }, me: { dead: false }, W: 800, H: 600 };
  radarModel.onSnapshot(state, f);
  const drawState = { ...state, now: 2200 };
  const rec = recordingCtx();
  radarDraw.drawHud(rec.ctx, drawState);
  assert.deepEqual(rec.ops[0], ['save']);
  assert.deepEqual(findOp(rec.ops, 'fillRect'), ['fillRect', 562, 116, 226, 64, COLORS.scrim]);
  const border = findOp(rec.ops, 'strokeRect', op => op[6] === 1);
  assert.deepEqual(border, ['strokeRect', 562.5, 116.5, 225, 63, COLORS.trim, 1, 1]);
  assert.deepEqual(
    findOp(rec.ops, 'fillText', op => op[1] === 'RADAR SONAR'),
    ['fillText', 'RADAR SONAR', 570, 121, COLORS.info],
  );
  assert.deepEqual(
    findOp(rec.ops, 'fillText', op => op[1] === 'Pings 1'),
    ['fillText', 'Pings 1', 780, 122, COLORS.muted],
  );
  assert.deepEqual(
    findOp(rec.ops, 'fillText', op => op[1] === 'Sweeping… 5s'),
    ['fillText', 'Sweeping… 5s', 570, 134, COLORS.amber],
  );
  assert.deepEqual(
    findOp(rec.ops, 'fillText', op => op[1] === '1. Alpha 100px 45°'),
    ['fillText', '1. Alpha 100px 45°', 582, 150, COLORS.paper],
  );
  assert.deepEqual(
    findOp(rec.ops, 'fillText', op => op[1] === '2. Beta 200px 90°'),
    ['fillText', '2. Beta 200px 90°', 582, 160, COLORS.paper],
  );
  assert.ok(rec.ops.some(op => op[0] === 'rotate' && Math.abs(op[1] - (45 * Math.PI) / 180) < 1e-12));
  const ring = findOp(rec.ops, 'strokeRect', op => op[6] === 1.5);
  const grow = 2 + ((2200 - 2000) / 900) * 16;
  assert.ok(ring);
  assert.equal(ring[5], COLORS.info);
  assert.ok(Math.abs(ring[1] - (562 - grow)) < 1e-9);
  assert.ok(Math.abs(ring[3] - (226 + grow * 2)) < 1e-9);
  assert.ok(Math.abs(ring[7] - 1 * (1 - 200 / 900)) < 1e-9);

  const noContacts = recordingCtx();
  radarModel.UI.row = { pings: 1, cd: 2, blips: [] };
  radarDraw.drawHud(noContacts.ctx, drawState);
  assert.ok(findOp(noContacts.ops, 'fillText', op => op[1] === 'No contacts'));

  radarModel.UI.row = { pings: 1, cd: 0, blips: [] };
  radarModel.UI.pingAt = -1e9;
  const ready = recordingCtx();
  radarDraw.drawHud(ready.ctx, drawState);
  assert.deepEqual(
    findOp(ready.ops, 'fillText', op => op[1] === 'PING [Numpad5]'),
    ['fillText', 'PING [Numpad5]', 675, 154, COLORS.gold],
  );
  assert.equal(
    findOp(ready.ops, 'strokeRect', op => op[6] === 1.5),
    undefined,
  );
  const down = recordingCtx();
  radarDraw.drawHud(down.ctx, { ...drawState, me: { dead: true } });
  assert.deepEqual(
    findOp(down.ops, 'fillText', op => op[1] === 'DOWN'),
    ['fillText', 'DOWN', 675, 154, COLORS.red],
  );
  assert.doesNotThrow(() => radarDraw.drawHud(null, drawState));
  assert.doesNotThrow(() => radarDraw.drawHud(recordingCtx().ctx, null));
  assert.doesNotThrow(() => radarDraw.drawHud({}, drawState));
  const narrow = recordingCtx();
  radarDraw.drawHud(narrow.ctx, { ...drawState, W: 200 });
  assert.equal(narrow.ops.length, 0);
});

test('radar-sonar panel DOM, idempotence, memoisation and null document guards', () => {
  resetRadar();
  const doc = stubDocument();
  globalThis.document = doc;
  try {
    radarModel.onSnapshot({ id: 'p', now: 10, snap: { t: 1 } }, { 'radar-sonar': { r: [['p', 2, 3, [['Alpha', 100, 45]]]] } });
    const state = { id: 'p', me: { dead: false } };
    radarPanel.panel(state);
    assert.equal(doc.body.children.length, 1);
    const el = doc.body.children[0];
    assert.equal(el.id, 'feat-radar-sonar');
    assert.equal(el.attrs['aria-live'], 'polite');
    assert.ok(el.style.cssText.includes(`color: ${COLORS.ink}`));
    assert.ok(el.style.cssText.includes(`border: 2px solid ${COLORS.trim}`));
    assert.equal(el.writes, 1);
    assert.equal(el.textContent, ['Radar Sonar — 650 px wild ping', radarModel.RULE, 'Pings: 2 · Cooldown: 3s', 'Contact 1: Alpha at 100px bearing 45°'].join('\n'));
    radarPanel.panel(state);
    assert.equal(el.writes, 1);
    assert.equal(radarPanel.panelEl(), el);
    radarPanel.panel({ id: 'p', me: null });
    assert.equal(el.writes, 2);
    assert.ok(el.textContent.endsWith('Radar Sonar: spectating'));
    radarModel.UI.row = null;
    radarPanel.panel({ id: 'p', me: { dead: false } });
    assert.equal(el.writes, 3);
    assert.ok(el.textContent.endsWith('No sonar data yet.'));
    assert.doesNotThrow(() => radarPanel.panel(null));
  } finally {
    delete globalThis.document;
  }
  resetRadar();
  assert.doesNotThrow(() => radarPanel.panel({ me: { dead: false } }));
  assert.equal(radarModel.UI.el, null);
});
