// P0-s6e-1a: daily-draft split into offers/hooks/snapshot parts; behavior matches the legacy module.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { dayKey, dailySeed } from '../shared/daily.js';
import parent, * as mod from '../shared/features/daily-draft.js';

const ROOT = new URL('../shared/features/', import.meta.url);
const read = rel => fs.readFileSync(new URL(rel, ROOT), 'utf8');
const PARTS = {
  offers: read('parts/daily-draft/offers.js'),
  hooks: read('parts/daily-draft/hooks.js'),
  snapshot: read('parts/daily-draft/snapshot.js'),
};
const PARENT = read('daily-draft.js');

const EXPORTS = ['DRAFT', 'MSG', 'hash32', 'offersFor', 'ready', 'init', 'input', 'todayOffers', 'snapshot'];

// Legacy reference: FNV hash, day-seeded offer choice and day-hashed IV/nature, copied from the unsplit logic.
function fnv(...parts) {
  const text = parts.map(v => (v === null || v === undefined ? '' : String(v))).join('|');
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function refOffers(pool, date) {
  const day = dayKey(date);
  const base = dailySeed(date);
  const out = [];
  const limit = Math.min(3, pool.length);
  for (let slot = 0; slot < 3 && out.length < limit; slot++) {
    let chosen = null;
    for (let a = 0; a < 24; a++) {
      const sp = pool[fnv(day, 'draft', slot, a, base) % pool.length];
      if (sp && !out.includes(sp)) {
        chosen = sp;
        break;
      }
    }
    if (chosen === null) chosen = pool.find(sp => !out.includes(sp)) ?? null;
    if (chosen === null) break;
    out.push(chosen);
  }
  return { day, offers: out };
}

function refExtras(day, pid, sp) {
  const iv = [];
  for (let k = 0; k < 6; k++) iv.push(fnv(day, 'iv', pid, sp, k) % 32);
  return { iv, nat: fnv(day, 'nat', pid, sp) % 25 };
}

function makeWorld() {
  const species = {};
  for (const sp of ['bulbasaur', 'charmander', 'squirtle', 'pikachu', 'eevee']) species[sp] = { n: sp[0].toUpperCase() + sp.slice(1) };
  const me = { id: 7, name: 'Ash', x: 12.4, y: 30.6, party: [], pc: [] };
  const players = new Map([[7, me]]);
  const calls = { make: [], give: [] };
  const world = {
    d: { species },
    starters: ['bulbasaur', 'charmander', 'squirtle', 'pikachu', 'eevee', 'missingno'],
    players,
    fx: [],
    makeMon(sp, lvl, opts) {
      calls.make.push([sp, lvl, opts]);
      return { sp, lvl, iv: opts.iv, nat: opts.nat };
    },
    giveMon(p, mon) {
      const to = p.party.length < 6 ? 'party' : 'pc';
      (to === 'party' ? p.party : p.pc).push(mon);
      calls.give.push([p.id, mon, to]);
      return { to };
    },
  };
  return { world, me, calls };
}

const withDate = (iso, fn) => {
  const Real = globalThis.Date;
  const fixed = new Real(iso);
  globalThis.Date = class extends Real {
    constructor(...a) {
      super(...(a.length ? a : [fixed.getTime()]));
    }
    static now() {
      return fixed.getTime();
    }
  };
  try {
    return fn();
  } finally {
    globalThis.Date = Real;
  }
};

test('partition: parts cover legacy slices once, acyclic, parent is the only importer', () => {
  const anchors = {
    offers: [
      'export const DRAFT',
      'export const MSG',
      'const S = new WeakMap()',
      'export function hash32',
      'function stateOf',
      'function normPid',
      'function clampInt',
      'function isSpecies',
      'function speciesName',
      'function starterPool',
      'function chooseOffers',
      'function ensureDay',
      'export function offersFor',
      'function ensureRow',
      'export function ready',
    ],
    hooks: [
      'function pushTxt',
      'function pushFeed',
      'function draftExtras',
      'function doOpen',
      'function doClose',
      'function doPick',
      'function doInspect',
      'function handleOp',
      'export function init',
      'export function input',
    ],
    snapshot: ['function snapshotRows', 'export function todayOffers', 'export function snapshot'],
  };
  for (const [part, names] of Object.entries(anchors)) {
    for (const name of names) assert.ok(PARTS[part].includes(name), `${part} has ${name}`);
    assert.ok(!/^\s*(import|export)[^;]*['"]\.\.\/\.\.\/daily-draft\.js['"]/m.test(PARTS[part]), `${part} does not import parent`);
  }
  assert.ok(!PARTS.hooks.includes('function snapshotRows') && !PARTS.hooks.includes('todayOffers'));
  assert.ok(!PARTS.snapshot.includes('function pushTxt') && !PARTS.snapshot.includes('const S ='));
  assert.ok(!PARTS.offers.includes('function doPick') && !PARTS.offers.includes('snapshotRows'));
  assert.match(PARTS.offers, /from '\.\.\/\.\.\/\.\.\/daily\.js'/);
  assert.match(PARTS.hooks, /from '\.\/offers\.js'/);
  assert.match(PARTS.snapshot, /from '\.\/offers\.js'/);
  assert.ok(!PARENT.includes('function '), 'parent shell holds no logic');
  for (const imp of ["'./parts/daily-draft/offers.js'", "'./parts/daily-draft/hooks.js'", "'./parts/daily-draft/snapshot.js'"]) {
    assert.ok(PARENT.includes(imp), `parent imports ${imp}`);
    assert.equal(PARENT.split(imp).length - 1, 1, `only parent imports ${imp}`);
  }
});

test('export parity: 9 named exports plus default id and hooks', () => {
  assert.deepEqual(Object.keys(mod).sort(), [...EXPORTS, 'default'].sort());
  assert.equal(parent.id, 'daily-draft');
  assert.equal(parent.on, true);
  assert.equal(parent.init, mod.init);
  assert.equal(parent.input, mod.input);
  assert.equal(parent.snapshot, mod.snapshot);
  assert.equal(typeof parent.init, 'function');
});

test('open/pick: offers, delivered partner, fx and snapshot match the legacy reference', () => {
  withDate('2026-12-20T12:00:00Z', () => {
    const { world, me, calls } = makeWorld();
    const date = new Date();
    const ref = refOffers(
      world.starters.filter(sp => Object.hasOwn(world.d.species, sp)),
      date,
    );
    parent.init(world);
    assert.deepEqual(mod.offersFor(world, { day: ref.day, offers: ref.offers }), { day: ref.day, offers: ref.offers.map(sp => ({ sp, n: world.d.species[sp].n })) });
    const off = mod.todayOffers(world);
    assert.equal(off.day, ref.day);
    assert.deepEqual(
      off.offers.map(c => c.sp),
      ref.offers,
    );

    // open
    parent.input(world, me, { f: 'daily-draft', op: 'open' });
    const names = ref.offers.map(sp => world.d.species[sp].n);
    assert.deepEqual(world.fx, [{ k: 'txt', id: 7, s: `Daily draft: 1) ${names[0]} 2) ${names[1]} 3) ${names[2]} - choose a card in the panel.` }]);

    // pick index 1
    const idx = 1;
    parent.input(world, me, { f: 'daily-draft', op: 'pick', i: idx });
    const sp = ref.offers[idx];
    const extras = refExtras(ref.day, me.id, sp);
    assert.deepEqual(calls.make, [[sp, 5, extras]]);
    assert.equal(calls.give.length, 1);
    assert.deepEqual(calls.give[0][1], { sp, lvl: 5, iv: extras.iv, nat: extras.nat });
    assert.equal(calls.give[0][2], 'party');
    assert.equal(me.party.length, 1);
    assert.deepEqual(world.fx[1], { k: 'txt', id: 7, s: `Drafted ${world.d.species[sp].n}! Joined your party.` });
    assert.deepEqual(world.fx[2], { k: 'feed', s: `Ash drafted ${world.d.species[sp].n} from today's daily draft!`, x: 12, y: 31 });

    // repeat pick refused; snapshot reflects claimed row
    parent.input(world, me, { f: 'daily-draft', op: 'pick', i: 0 });
    assert.equal(calls.give.length, 1);
    assert.deepEqual(world.fx[3], { k: 'txt', id: 7, s: `Daily draft already claimed today: ${world.d.species[sp].n}.` });
    assert.deepEqual(parent.snapshot(world), {
      d: ref.day,
      o: ref.offers.map(s => [s, world.d.species[s].n]),
      r: [[7, 2, idx]],
    });

    // inspect
    parent.input(world, me, { f: 'daily-draft', op: 'inspect' });
    assert.equal(world.fx[4].s, `Daily draft ${ref.day}: 1) ${names[0]} 2) ${names[1]} 3) ${names[2]} - ${world.d.species[sp].n}.`);
  });
});

test('day rollover resets offers and the once-per-day claim', () => {
  const { world, me } = makeWorld();
  let first;
  withDate('2026-12-20T23:59:59Z', () => {
    parent.init(world);
    parent.input(world, me, { f: 'daily-draft', op: 'open' });
    parent.input(world, me, { f: 'daily-draft', op: 'pick', i: 0 });
    first = parent.snapshot(world);
    assert.equal(first.r[0][1], 2);
  });
  let second;
  withDate('2026-12-21T00:00:01Z', () => {
    second = parent.snapshot(world);
    assert.equal(second.d, '2026-12-21');
    assert.notEqual(second.d, first.d);
    assert.equal(second.r[0][1], 0, 'claim cleared on new UTC day');
    assert.equal(second.r[0][2], -1);
    // legacy reference for the new day
    const pool = world.starters.filter(sp => Object.hasOwn(world.d.species, sp));
    assert.deepEqual(
      second.o.map(c => c[0]),
      refOffers(pool, new Date()).offers,
    );
    // picking again works on the new day
    parent.input(world, me, { f: 'daily-draft', op: 'open' });
    parent.input(world, me, { f: 'daily-draft', op: 'pick', i: 1 });
    assert.equal(me.party.length, 2);
    assert.equal(parent.snapshot(world).r[0][1], 2);
  });
  // offers differ across days and reset of offers happened
  assert.notDeepEqual(first.o, second.o);
  assert.equal(mod.ready(world, me), true);
  assert.equal(mod.ready(world, null), false);
});
