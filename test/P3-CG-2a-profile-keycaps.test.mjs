import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { migrateProfile, profileSchemaOk, profileRenameMap, PROFILE_SCHEMA_VERSION, RENAMES } from '../shared/profileMigrate.js';
import { Profile } from '../public/js/profile.js';
import keycaps, { detectDevice, keycapsFor, KEYCAP_ROWS } from '../public/js/features/device-keycaps.js';

const DATA = { species: { a: { n: 'Alpha', base: 'A' } }, pokemon: { A: {} } };
const replaySrc = fs.readFileSync(new URL('../public/js/replayview.js', import.meta.url), 'utf8');

function withGlobal(name, value, fn) {
  const prev = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  try {
    return fn();
  } finally {
    if (prev) Object.defineProperty(globalThis, name, prev);
    else delete globalThis[name];
  }
}

function withStorage(entries, fn) {
  const store = new Map(Object.entries(entries || {}));
  let writes = 0;
  const storage = {
    getItem(k) {
      return store.has(k) ? store.get(k) : null;
    },
    setItem(k, v) {
      writes++;
      store.set(k, String(v));
    },
    removeItem(k) {
      store.delete(k);
    },
  };
  return withGlobal('localStorage', storage, () => fn({ storage, store, writes: () => writes }));
}

function makeFakeDom() {
  const byId = new Map();
  let created = 0;
  function el(tag) {
    return {
      tagName: String(tag).toUpperCase(),
      id: '',
      className: '',
      textContent: '',
      dataset: {},
      children: [],
      parentNode: null,
      get firstChild() {
        return this.children[0] || null;
      },
      appendChild(child) {
        child.parentNode = this;
        this.children.push(child);
        if (child.id) byId.set(child.id, child);
        return child;
      },
      removeChild(child) {
        const i = this.children.indexOf(child);
        if (i >= 0) this.children.splice(i, 1);
        if (child.id && byId.get(child.id) === child) byId.delete(child.id);
        child.parentNode = null;
        return child;
      },
    };
  }
  const hud = el('div');
  hud.id = 'hud';
  byId.set('hud', hud);
  const doc = {
    get created() {
      return created;
    },
    createElement(tag) {
      created++;
      return el(tag);
    },
    getElementById(id) {
      return byId.get(id) || null;
    },
  };
  return { doc, hud };
}

function loadReplayHelpers() {
  const start = replaySrc.indexOf('export const FX_FILTER_KINDS');
  const end = replaySrc.indexOf('// replayview runtime');
  assert.ok(start >= 0 && end > start, 'filter helper block present');
  const code = replaySrc.slice(start, end).replace(/\bexport\s+/g, '');
  return new Function('URLSearchParams', `${code}\nreturn { FX_FILTER_KINDS, parseFxFilter, fxKind };`)(URLSearchParams);
}

test('migrateProfile: malformed roots, defaults, version stamp and idempotence', () => {
  for (const raw of [null, undefined, 'x', 42, true, []]) {
    const r = migrateProfile(raw);
    assert.equal(r.changed, true);
    assert.equal(r.from, 0);
    assert.equal(r.to, PROFILE_SCHEMA_VERSION);
    assert.equal(r.dropped, 1);
    assert.equal(r.profile.schemaVersion, PROFILE_SCHEMA_VERSION);
    assert.deepEqual(r.profile.seen, {});
    assert.equal(r.profile.best, 0);
    assert.deepEqual(r.profile.badges, {});
    assert.deepEqual(r.profile.champs, {});
    assert.equal(profileSchemaOk(r.profile), true);
    const again = migrateProfile(r.profile);
    assert.equal(again.changed, false);
    assert.equal(again.from, PROFILE_SCHEMA_VERSION);
    assert.deepEqual(again.profile, r.profile);
  }
  const r = migrateProfile({});
  assert.equal(r.changed, true);
  assert.equal(r.from, 0);
  assert.equal(r.dropped, 0);
  assert.deepEqual(r.profile, migrateProfile(r.profile).profile);
});

test('migrateProfile: renames, version fallback, unknown keys and bounds', () => {
  const base = migrateProfile({}).profile;
  const map = profileRenameMap();
  assert.notEqual(map, RENAMES);
  assert.equal(Object.isFrozen(map), true);
  assert.equal(map.candy_lv, 'candyLv');
  assert.equal(map.stops_legacy, 'stops');
  assert.equal(map.coopMedals_legacy, 'coopMedals');

  const renamed = migrateProfile({ schemaVersion: 1, candy_lv: { a: 4 }, stops_legacy: { town: 5 }, coopMedals_legacy: { wins: 2 } });
  assert.equal(renamed.changed, true);
  assert.equal('candy_lv' in renamed.profile, false);
  assert.equal('stops_legacy' in renamed.profile, false);
  assert.equal('coopMedals_legacy' in renamed.profile, false);
  assert.ok('candyLv' in renamed.profile && 'stops' in renamed.profile && 'coopMedals' in renamed.profile);
  assert.deepEqual(migrateProfile(renamed.profile).profile, renamed.profile);

  const { schemaVersion, ...noVersion } = base;
  const withV = migrateProfile({ ...noVersion, v: 1 });
  assert.equal(withV.from, 1);
  assert.equal(withV.to, PROFILE_SCHEMA_VERSION);
  assert.equal(withV.changed, true);
  assert.equal(withV.profile.v, 1);
  assert.deepEqual(migrateProfile(withV.profile).profile, withV.profile);

  const unknown = { list: [1, 'a', true, null], nested: { ok: 1 } };
  const kept = migrateProfile({ ...base, future: unknown });
  assert.equal(kept.changed, false);
  assert.equal(kept.dropped, 0);
  assert.deepEqual(kept.profile.future, unknown);

  const both = migrateProfile({ ...base, candy_lv: { a: 1 } });
  assert.equal(both.changed, false);
  assert.deepEqual(both.profile.candy_lv, { a: 1 });

  const huge = {};
  for (let i = 0; i < 70; i++) huge[`k${i}`] = i;
  const cyclic = { ...base };
  cyclic.self = cyclic;
  const bounded = migrateProfile({ ...base, huge, deep: { a: { b: { c: { d: { e: 1 } } } } }, bad: undefined, fn: () => 1 });
  assert.ok(bounded.dropped > 0);
  assert.ok(Object.keys(bounded.profile.huge).length <= 64);
  assert.equal(profileSchemaOk(bounded.profile), true);
  assert.equal(migrateProfile(bounded.profile).changed, false);
  const cyc = migrateProfile(cyclic);
  assert.ok(cyc.dropped > 0);
  assert.equal(profileSchemaOk(cyc.profile), true);
  assert.equal(migrateProfile(cyc.profile).changed, false);
});

test('migrateProfile: sanitizers, clamps and profileSchemaOk', () => {
  const base = migrateProfile({}).profile;
  const r = migrateProfile({
    ...base,
    seen: [],
    caught: 'x',
    best: -5,
    wins: 3.7,
    badges: { kanto: [1, 'x', -2, 2.9] },
    champs: { kanto: 'x' },
  });
  assert.equal(r.changed, true);
  assert.equal(r.from, PROFILE_SCHEMA_VERSION);
  assert.deepEqual(r.profile.seen, {});
  assert.deepEqual(r.profile.caught, {});
  assert.equal(r.profile.best, 0);
  assert.equal(r.profile.wins, 3);
  assert.deepEqual(r.profile.badges, { kanto: [1, 0, 2] });
  assert.deepEqual(r.profile.champs, {});
  const again = migrateProfile(r.profile);
  assert.equal(again.changed, false);
  assert.deepEqual(again.profile, r.profile);

  assert.equal(profileSchemaOk(base), true);
  assert.equal(profileSchemaOk(null), false);
  assert.equal(profileSchemaOk([]), false);
  assert.equal(profileSchemaOk({}), false);
  assert.equal(profileSchemaOk({ ...base, schemaVersion: 1 }), false);
  assert.equal(profileSchemaOk({ ...base, seen: [] }), false);
});

test('Profile migrates older storage once, saves once and keeps current profiles clean', () => {
  const old = JSON.stringify({ schemaVersion: 1, seen: { a: 1 }, candy_lv: { a: 3 } });
  withStorage({ 'pokeio-profile': old }, ({ storage, writes }) => {
    const p = new Profile(DATA);
    assert.equal(p.migrated, true);
    assert.deepEqual(p.migrateInfo, { from: 1, to: PROFILE_SCHEMA_VERSION });
    assert.equal(p.dirty, true);
    assert.equal(p.p.schemaVersion, PROFILE_SCHEMA_VERSION);
    assert.equal(p.p.seen.a, 1);
    assert.ok(!('candy_lv' in p.p));
    p.save();
    assert.equal(writes(), 1);
    assert.equal(JSON.parse(storage.getItem('pokeio-profile')).schemaVersion, PROFILE_SCHEMA_VERSION);
    p.save();
    assert.equal(writes(), 1);

    const next = new Profile(DATA);
    assert.equal(next.migrated, false);
    assert.equal(next.dirty, false);
    assert.deepEqual(next.migrateInfo, { from: PROFILE_SCHEMA_VERSION, to: PROFILE_SCHEMA_VERSION });
    next.save();
    assert.equal(writes(), 1);
  });

  const current = migrateProfile({}).profile;
  withStorage({ 'pokeio-profile': JSON.stringify(current) }, ({ storage, writes }) => {
    const p = new Profile(DATA);
    assert.equal(p.migrated, false);
    assert.equal(p.dirty, false);
    p.save();
    assert.equal(writes(), 0);
    p.caught('a', false);
    assert.equal(p.catches('a'), 1);
    assert.equal(p.dirty, true);
    p.save();
    assert.equal(writes(), 1);
    assert.equal(JSON.parse(storage.getItem('pokeio-profile')).lines.a, 1);
  });

  for (const bad of ['not json', 'null', '[]', '42', '"x"']) {
    withStorage({ 'pokeio-profile': bad }, ({ storage, writes }) => {
      const p = new Profile(DATA);
      assert.equal(p.migrated, true);
      assert.equal(p.dirty, true);
      assert.deepEqual(p.p.seen, {});
      p.save();
      assert.equal(writes(), 1);
      assert.equal(JSON.parse(storage.getItem('pokeio-profile')).schemaVersion, PROFILE_SCHEMA_VERSION);
    });
  }
});

test('device-keycaps: detection table, navigator guards and no side-effect hooks', () => {
  assert.equal(keycaps.id, 'device-keycaps');
  assert.equal(keycaps.on, true);
  assert.equal(keycaps.keys, undefined);
  assert.equal(keycaps.send, undefined);
  assert.equal(typeof keycaps.onSnapshot, 'function');
  assert.equal(typeof keycaps.drawHud, 'function');
  assert.equal(typeof keycaps.panel, 'function');
  assert.ok(KEYCAP_ROWS.length <= 14);
  assert.equal(KEYCAP_ROWS.length, 8);

  assert.equal(detectDevice({ inputDevice: 'keyboard' }), 'keyboard');
  assert.equal(detectDevice({ inputDevice: 'touch' }), 'touch');
  assert.equal(detectDevice({ inputDevice: 'controller' }), 'gamepad');
  assert.equal(detectDevice({ gamepadConnected: true }), 'gamepad');
  assert.deepEqual(
    keycapsFor('keyboard').map(r => r[1]),
    ['WASD/Arrows', 'Mouse', '1-4', 'Q', 'C', 'Tab', 'G', 'Esc'],
  );
  assert.deepEqual(
    keycapsFor('gamepad').map(r => r[1]),
    ['LS', 'RS', 'X/Y/A/B', 'RB', 'LB', 'View', 'Y', 'Start'],
  );
  assert.deepEqual(
    keycapsFor('touch').map(r => r[1]),
    ['Stick', 'Tap', 'Move btns', 'DODGE', 'CATCH', 'SWAP', 'G', 'OPTIONS'],
  );

  withGlobal('navigator', { getGamepads: () => [null, { connected: true }], maxTouchPoints: 0 }, () => {
    assert.equal(detectDevice({}), 'gamepad');
  });
  withGlobal('navigator', { getGamepads: () => [], maxTouchPoints: 4 }, () => {
    assert.equal(detectDevice({}), 'touch');
  });
  withGlobal(
    'navigator',
    {
      getGamepads() {
        throw new Error('denied');
      },
      maxTouchPoints: 0,
    },
    () => assert.equal(detectDevice({}), 'keyboard'),
  );
  withGlobal('navigator', undefined, () => assert.equal(detectDevice(null), 'keyboard'));

  const src = fs.readFileSync(new URL('../public/js/features/device-keycaps.js', import.meta.url), 'utf8');
  assert.ok(!/state\.send|localStorage/.test(src));
  assert.ok(!/\bkeys\s*:/.test(src));
});

test('device-keycaps: panel root, memoization, HUD gating and no-DOM safety', () => {
  const { doc, hud } = makeFakeDom();
  withGlobal('document', doc, () => {
    const root = keycaps.panel({ inputDevice: 'gamepad' });
    assert.equal(root.id, 'feat-device-keycaps');
    assert.equal(root.parentNode, hud);
    let rows = root.children.filter(c => c.className === 'feat-kc-row');
    assert.equal(rows.length, 8);
    let text = rows.map(r => r.textContent).join('|');
    for (const cap of ['LS', 'RS', 'X/Y/A/B', 'RB', 'LB', 'View', 'Y', 'Start']) assert.ok(text.includes(cap));

    const created = doc.created;
    assert.equal(keycaps.panel({ gamepadConnected: true }), root);
    assert.equal(doc.created, created);

    assert.equal(keycaps.panel({ inputDevice: 'touch' }), root);
    assert.ok(doc.created > created);
    rows = root.children.filter(c => c.className === 'feat-kc-row');
    assert.equal(rows.length, 8);
    text = rows.map(r => r.textContent).join('|');
    assert.ok(text.includes('OPTIONS') && text.includes('CATCH'));
  });

  withGlobal('document', undefined, () => {
    assert.equal(keycaps.panel(null), null);
    assert.doesNotThrow(() => keycaps.panel({ inputDevice: 'touch' }));
  });

  const calls = [];
  const ctx = {
    canvas: { height: 200 },
    fillStyle: '',
    font: '',
    textAlign: '',
    textBaseline: '',
    save() {},
    restore() {},
    measureText(t) {
      return { width: t.length * 5 };
    },
    fillRect() {},
    fillText(t, x, y) {
      calls.push([t, x, y]);
    },
  };
  keycaps.drawHud(ctx, { me: { id: 1 }, inputDevice: 'keyboard' });
  assert.equal(calls.length, 1);
  assert.ok(calls[0][0].includes('WASD/Arrows'));
  for (const st of [
    { me: null, inputDevice: 'keyboard' },
    { me: {}, inputDevice: 'keyboard', replay: true },
    { me: {}, inputDevice: 'keyboard', menu: true },
    { me: {}, inputDevice: 'keyboard', attract: true },
  ]) {
    keycaps.drawHud(ctx, st);
  }
  assert.equal(calls.length, 1);
});

test('replayview: fx filter parser and static replay context guards', () => {
  const { FX_FILTER_KINDS, parseFxFilter, fxKind } = loadReplayHelpers();
  assert.ok(Array.isArray(FX_FILTER_KINDS));
  assert.ok(FX_FILTER_KINDS.length <= 20);
  assert.ok(FX_FILTER_KINDS.includes('hit') && FX_FILTER_KINDS.includes('dmg'));
  assert.deepEqual([...parseFxFilter('hit,dmg')], ['hit', 'dmg']);
  assert.deepEqual([...parseFxFilter('hit, bogus, dmg, hit')], ['hit', 'dmg']);
  assert.deepEqual([...parseFxFilter('?r=/x&fx=hit,dmg')], ['hit', 'dmg']);
  assert.equal(parseFxFilter(''), null);
  assert.equal(parseFxFilter(null), null);
  assert.equal(parseFxFilter('bogus'), null);
  assert.equal(fxKind({ kind: 'Hit' }), 'hit');
  assert.equal(fxKind({ k: 'dmg' }), 'dmg');
  assert.equal(fxKind({ type: 'catch' }), 'catch');
  assert.equal(fxKind({ t: 'heal' }), 'heal');
  assert.equal(fxKind(null), '');

  assert.match(replaySrc, /renderer\.featureContext\s*=\s*Object\.freeze\(\{/);
  assert.match(replaySrc, /replay:\s*true/);
  assert.match(replaySrc, /runMode:\s*'replay'/);
  assert.match(replaySrc, /inGame:\s*false/);
  assert.match(replaySrc, /spectating:\s*false/);
  assert.match(replaySrc, /life:\s*null/);
  assert.ok(!/featureOnSnapshot|featureOnEvent|featurePanel/.test(replaySrc));
  assert.match(replaySrc, /e\.code !== 'Space'/);
  assert.match(replaySrc, /paused = !paused/);
  assert.match(replaySrc, /end - space to play again/);
  assert.match(replaySrc, /space to pause/);
  assert.match(replaySrc, /if \(fxSet && !fxSet\.has\(fxKind\(fx\)\)\) continue;/);
  assert.match(replaySrc, /renderer\.addFx\(fx, players, focusId\(snap\)\)/);
  assert.ok(replaySrc.indexOf('renderer.featureContext') < replaySrc.indexOf('renderer.draw('));
});
