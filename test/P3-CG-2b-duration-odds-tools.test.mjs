// P3-CG-2b duration-odds memo + release drift gate + player-report ledger tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import feature, { MEMO, memoFor } from '../shared/features/duration-odds.js';
import { recordRoll } from '../shared/features/roll-ledger.js';
import clientMod, { onSnapshot, panel } from '../public/js/features/duration-odds.js';
import { checkRelease, loadReleaseConfig, validateAllowlist, validateFeedbackDoc, validatePlayerReports, RELEASE_PATHS, REQUIRED_SECTIONS } from '../tools/check-release.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function mkWorld() {
  return {
    time: 0,
    d: {
      moves: {
        tackle: { n: 'Tackle', t: 'normal', p: 40, c: 'physical' },
        ember: { n: 'Ember', t: 'fire', p: 40, c: 'special' },
        growl: { n: 'Growl', t: 'normal', p: 0, c: 'status' },
        slam: { n: 'Slam', t: 'normal', p: 120, c: 'physical' },
      },
      pokemon: { b: { t: ['normal'] } },
      types: {},
    },
    players: new Map(),
  };
}

function addHuman(world, id, x = 0, y = 0) {
  const p = { id, team: 1, hp: 100, lvl: 10, x, y, moves: ['tackle', 'ember', 'growl', 'slam'] };
  world.players.set(id, p);
  return p;
}

function addFoe(world, id = 99, x = 10, y = 0, wild = false) {
  const q = { id, team: 2, hp: 30, lvl: 10, x, y, sp: 'b' };
  if (wild) q.wild = true;
  world.players.set(id, q);
  return q;
}

function fakeDoc() {
  const nodes = new Map();
  const make = tag => {
    const el = { tagName: String(tag).toUpperCase(), children: [], parentNode: null, style: {}, hidden: false, className: '', id: '', attrs: {} };
    let text = '';
    Object.defineProperty(el, 'textContent', {
      get() {
        return text;
      },
      set(v) {
        text = String(v);
        if (text === '') el.children.length = 0;
      },
    });
    el.appendChild = child => {
      el.children.push(child);
      child.parentNode = el;
      return child;
    };
    el.setAttribute = (k, v) => {
      el.attrs[k] = String(v);
    };
    el.removeAttribute = k => {
      delete el.attrs[k];
    };
    return el;
  };
  const hud = make('div');
  hud.id = 'hud';
  nodes.set('hud', hud);
  return { hud, getElementById: id => nodes.get(id) || null, createElement: tag => make(tag) };
}

test('duration-odds shared memo: deterministic compact rows and frozen copy', () => {
  const run = () => {
    const w = mkWorld();
    const me = addHuman(w, 1);
    addFoe(w, 2);
    feature.init(w);
    feature.playerTick(w, me, 0.016);
    return { w, me, snap: feature.snapshot(w, me) };
  };
  const a = run();
  const b = run();
  assert.equal(MEMO.rows, 4);
  assert.equal(MEMO.cap, 6);
  assert.equal(MEMO.tickMs, 33);
  assert.deepEqual(a.snap, b.snap);
  const row = a.snap.p['1'];
  assert.ok(Array.isArray(row) && row.length === 5);
  for (const v of row) assert.ok(Number.isInteger(v));
  assert.ok(row[0] >= 0 && row[0] < 4);
  assert.ok(row[1] >= 0 && row[1] <= 100);
  assert.ok(row[2] >= 0 && row[2] <= 100);
  assert.ok(row[3] >= 1 && row[3] <= 99);
  assert.ok(row[4] >= 0 && row[4] <= 99);
  const memo = memoFor(a.w, 1);
  assert.ok(Object.isFrozen(memo) && Object.isFrozen(memo[0]));
  assert.ok(memo.length <= MEMO.rows);
  assert.equal(memoFor(a.w, 404), null);
  assert.equal(JSON.stringify(a.snap).length <= 2048, true);
});

test('duration-odds shared memo: best tie-break, roll counts, refresh, read-only', () => {
  const w = mkWorld();
  const me = addHuman(w, 1);
  addFoe(w, 2);
  feature.init(w);
  const keysBefore = Object.keys(w).slice().sort();
  recordRoll(w, 'accuracy', 0.5);
  recordRoll(w, 'crit', 0.5);
  recordRoll(w, 'damage-roll', 0.5);
  recordRoll(w, 'shiny', 0.5);
  feature.playerTick(w, me, 0.016);
  const memo = memoFor(w, 1);
  assert.ok(memo && memo.length >= 1);
  for (const row of memo) {
    assert.equal(row[4], 3);
    assert.ok(row[3] >= 1 && row[3] <= 99);
  }
  const best = feature.snapshot(w, me).p['1'];
  let expected = memo[0];
  for (const r of memo) {
    if (r[2] > expected[2] || (r[2] === expected[2] && (r[1] > expected[1] || (r[1] === expected[1] && r[0] < expected[0])))) expected = r;
  }
  assert.deepEqual(best, expected);
  me.moves[3] = 'tackle';
  feature.input(w, me, { f: 'duration-odds', op: 'refresh' });
  assert.deepEqual(Object.keys(w).slice().sort(), keysBefore);
  assert.notEqual(memoFor(w, 1), null);
  assert.equal(w.rand, undefined);
});

test('duration-odds shared memo: caps, target loss clears, non-humans ignored', () => {
  const w = mkWorld();
  const me = addHuman(w, 1);
  const q = addFoe(w, 99, 10, 0, true);
  feature.init(w);
  feature.playerTick(w, me, 0.016);
  assert.ok(feature.snapshot(w, me));
  q.x = 5000;
  feature.playerTick(w, me, 0.016);
  assert.equal(feature.snapshot(w, me), undefined);
  assert.equal(memoFor(w, 1), null);
  q.x = 10;
  for (let id = 2; id <= 8; id++) {
    const h = addHuman(w, id);
    feature.playerTick(w, h, 0.016);
  }
  feature.playerTick(w, me, 0.016);
  const snap = feature.snapshot(w, me);
  const ids = Object.keys(snap.p);
  assert.equal(ids.length, MEMO.cap);
  assert.deepEqual(ids, ['1', '2', '3', '4', '5', '6']);
  w.players.get(1).bot = true;
  feature.playerTick(w, w.players.get(1), 0.016);
  assert.equal(memoFor(w, 1), null);
});

test('duration-odds client: parse, panel root, memo, null/no-DOM, no send or keys', () => {
  assert.equal(clientMod.id, 'duration-odds');
  assert.equal(clientMod.on, true);
  assert.equal(clientMod.keys, undefined);
  assert.equal(clientMod.send, undefined);
  const sends = { n: 0 };
  onSnapshot({ id: 1, snap: { t: 3 } }, { 'duration-odds': { p: { 1: [1, 80, 25, 27, 3] } } });
  assert.equal(panel({ id: 1, send: () => sends.n++ }), null);
  const doc = fakeDoc();
  const prev = globalThis.document;
  globalThis.document = doc;
  try {
    const state = { id: 1, overlay: true, snap: { t: 4 }, send: () => sends.n++ };
    const el = panel(state);
    assert.ok(el);
    assert.equal(el.id, 'feat-duration-odds');
    assert.equal(el.parentNode, doc.hud);
    assert.equal(el.attrs['data-feat-overlay'], '1');
    const text = el.children.map(c => c.textContent).join('\n');
    assert.ok(text.includes('Slot 2: hit 80% KO 25% ~27 ticks (rolls 3)'));
    assert.equal(panel(state), el);
    assert.equal(el.children.length, 2);
    assert.equal(panel({ ...state, replay: true }), null);
    assert.equal(el.hidden, true);
    assert.equal(panel({ ...state, menu: true }), null);
    onSnapshot(state, { 'duration-odds': { p: { 1: [1, 80] } } });
    assert.equal(panel(state), null);
    onSnapshot(state, { 'duration-odds': { p: { 1: [1, 'x', 25, 27, 3] } } });
    assert.equal(panel(state), null);
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
  assert.equal(sends.n, 0);
  onSnapshot(null, null);
  assert.equal(panel(null), null);
});

test('duration-odds modules avoid RNG, Date, localStorage and world mutations', () => {
  const shared = fs.readFileSync(path.join(ROOT, 'shared/features/duration-odds.js'), 'utf8');
  const client = fs.readFileSync(path.join(ROOT, 'public/js/features/duration-odds.js'), 'utf8');
  for (const src of [shared, client]) {
    assert.equal(/Math\.random\(|Date\.now\(|new Date\(|localStorage|sessionStorage|world\.rand\(/.test(src), false);
  }
  assert.equal(/keys\s*:/.test(client), false);
});

const goodAllow = () => ({ version: 1, allowed: [{ feature: 'alpha', reason: 'why', owner: 'P3', note: 'note' }] });
const goodFeedback = () =>
  [
    '# Feedback',
    '',
    '## Release drift gate',
    'Run the gate.',
    '',
    '## Allowlist policy',
    'Policy text.',
    '',
    '## Player-report ledger',
    'Ledger text.',
    '',
    '## Feature map',
    '- `alpha`: example feature.',
  ].join('\n');
const goodLedger = () => ({ version: 1, reports: [{ id: 'PR-1', feature: 'alpha', rollLabel: 'accuracy', bug: 'summary', status: 'fixed', allow: false }] });

test('check-release: repo config passes and CLI exits 0', () => {
  const res = checkRelease({ cwd: ROOT });
  assert.equal(res.ok, true, JSON.stringify(res.problems));
  assert.deepEqual(res.problems, []);
  assert.equal(res.checked.features, 4);
  assert.equal(res.checked.feedback, 4);
  assert.ok(res.checked.reports >= 1 && res.checked.reports <= 8);
  const loaded = loadReleaseConfig({ cwd: ROOT });
  assert.deepEqual(loaded.problems, []);
  assert.ok(Array.isArray(loaded.allowlist.allowed) && typeof loaded.feedback === 'string');
  const cli = spawnSync(process.execPath, [path.join(ROOT, 'tools/check-release.mjs')], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(cli.status, 0);
  assert.ok(cli.stdout.includes('release: ok'));
  const cliJson = spawnSync(process.execPath, [path.join(ROOT, 'tools/check-release.mjs'), '--json'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(cliJson.status, 0);
  assert.equal(JSON.parse(cliJson.stdout).ok, true);
});

test('check-release: allowlist shape, expiry and feedback checks', () => {
  assert.deepEqual(validateAllowlist(goodAllow()), []);
  const codes = (cfg, opts) => validateAllowlist(cfg, opts).map(p => p.code);
  assert.ok(codes({ ...goodAllow(), version: 2 }).includes('E_ALLOW_SHAPE'));
  assert.ok(codes({ version: 1, allowed: [] }).includes('E_ALLOW_SHAPE'));
  const dup = goodAllow();
  dup.allowed.push({ ...dup.allowed[0] });
  assert.ok(codes(dup).includes('E_ALLOW_SHAPE'));
  const empty = goodAllow();
  empty.allowed[0].feature = '  ';
  assert.ok(codes(empty).includes('E_ALLOW_SHAPE'));
  const extra = goodAllow();
  extra.allowed[0].extra = true;
  assert.ok(codes(extra).includes('E_ALLOW_SHAPE'));
  const exp = goodAllow();
  exp.allowed[0].expiry = '2020-01-01T00:00:00.000Z';
  assert.deepEqual(codes(exp), []);
  assert.ok(codes(exp, { now: Date.parse('2021-01-01T00:00:00.000Z') }).includes('E_ALLOW_UNUSED'));
  assert.deepEqual(validateFeedbackDoc(goodFeedback(), goodAllow()), []);
  assert.ok(validateFeedbackDoc(goodFeedback().replace('## Allowlist policy', '## Other'), goodAllow()).some(p => p.code === 'E_FEEDBACK_SECTION'));
  const missing = validateFeedbackDoc(goodFeedback(), { version: 1, allowed: [{ ...goodAllow().allowed[0], feature: 'beta' }] });
  assert.equal(
    missing.some(p => p.code === 'E_FEEDBACK_MISSING_FEATURE'),
    true,
  );
  assert.equal(validateFeedbackDoc('', goodAllow())[0].code, 'E_IO');
});

test('check-release: player-report ledger validation and problem codes', () => {
  assert.deepEqual(validatePlayerReports(goodLedger(), goodAllow()), []);
  const codes = (ledger, allow = goodAllow()) => validatePlayerReports(ledger, allow).map(p => p.code);
  const badStatus = goodLedger();
  badStatus.reports[0].status = 'weird';
  assert.ok(codes(badStatus).includes('E_REPORT_SHAPE'));
  const dup = goodLedger();
  dup.reports.push({ ...dup.reports[0] });
  assert.ok(codes(dup).includes('E_REPORT_SHAPE'));
  const extra = goodLedger();
  extra.reports[0].extra = 1;
  assert.ok(codes(extra).includes('E_REPORT_SHAPE'));
  const badRoll = goodLedger();
  badRoll.reports[0].rollLabel = 'not-a-roll';
  assert.ok(codes(badRoll).includes('E_REPORT_ROLL'));
  const unknown = goodLedger();
  unknown.reports[0].feature = 'beta';
  assert.ok(codes(unknown).includes('E_REPORT_FEATURE'));
  const explicit = goodLedger();
  explicit.reports[0].feature = 'beta';
  explicit.reports[0].allow = true;
  explicit.reports[0].reason = 'temporary';
  assert.equal(codes(explicit).includes('E_REPORT_FEATURE'), false);
  const open = goodLedger();
  open.reports[0].status = 'open';
  assert.ok(codes(open).includes('E_REPORT_OPEN'));
  const openOk = goodLedger();
  openOk.reports[0].status = 'open';
  openOk.reports[0].allow = true;
  assert.deepEqual(codes(openOk), []);
  const allowlisted = goodLedger();
  allowlisted.reports[0].status = 'allowlisted';
  assert.ok(codes(allowlisted).includes('E_REPORT_OPEN'));
  const crit = goodLedger();
  crit.reports[0].rollLabel = 'crit';
  assert.deepEqual(codes(crit), []);
});

test('check-release: manifest drift, E_IO and CLI exit 1 on missing files', () => {
  const ok = checkRelease({ manifest: { allowlist: goodAllow(), feedback: goodFeedback(), ledger: goodLedger() } });
  assert.equal(ok.ok, true, JSON.stringify(ok.problems));
  assert.deepEqual(ok.checked, { features: 1, allow: 1, reports: 1, feedback: 4 });
  const drifted = { version: 1, allowed: [...goodAllow().allowed, { feature: 'beta', reason: 'new', owner: 'P3', note: 'n' }] };
  const bad = checkRelease({ manifest: { allowlist: drifted, feedback: goodFeedback(), ledger: goodLedger() } });
  assert.equal(bad.ok, false);
  assert.equal(
    bad.problems.some(p => p.code === 'E_FEEDBACK_MISSING_FEATURE'),
    true,
  );
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pokeio-release-'));
  try {
    const res = checkRelease({ cwd: tmp });
    assert.equal(res.ok, false);
    assert.equal(res.problems.length, 3);
    assert.equal(
      res.problems.every(p => p.code === 'E_IO'),
      true,
    );
    const cli = spawnSync(process.execPath, [path.join(ROOT, 'tools/check-release.mjs'), '--cwd', tmp], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(cli.status, 1);
    assert.ok(cli.stdout.includes('E_IO'));
    const di = spawnSync(process.execPath, [path.join(ROOT, 'tools/check-release.mjs'), '--cwd', tmp, '--json'], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(di.status, 1);
    assert.equal(JSON.parse(di.stdout).ok, false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  assert.ok(RELEASE_PATHS.allowlist.endsWith('release-allowlist.json'));
});

test('check-release: owned config, docs and ledger fixtures stay in shape', () => {
  const allow = JSON.parse(fs.readFileSync(path.join(ROOT, RELEASE_PATHS.allowlist), 'utf8'));
  const ledger = JSON.parse(fs.readFileSync(path.join(ROOT, RELEASE_PATHS.ledger), 'utf8'));
  const doc = fs.readFileSync(path.join(ROOT, RELEASE_PATHS.feedback), 'utf8');
  assert.equal(allow.version, 1);
  assert.ok(Array.isArray(allow.allowed) && allow.allowed.length >= 1 && allow.allowed.length <= 8);
  for (const row of allow.allowed) {
    assert.equal(typeof row.feature, 'string');
    assert.equal(typeof row.reason, 'string');
    assert.equal(typeof row.owner, 'string');
  }
  assert.equal(ledger.version, 1);
  assert.ok(Array.isArray(ledger.reports) && ledger.reports.length >= 1 && ledger.reports.length <= 8);
  for (const row of ledger.reports) {
    assert.ok(['open', 'fixed', 'allowlisted'].includes(row.status));
    assert.equal(typeof row.allow, 'boolean');
  }
  assert.ok(doc.split(/\r?\n/).length <= 40);
  assert.equal(/^[\x00-\x7F]*$/.test(doc), true);
  for (const name of REQUIRED_SECTIONS) assert.ok(doc.includes('## ' + name));
});
