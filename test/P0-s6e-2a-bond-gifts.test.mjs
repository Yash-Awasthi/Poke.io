import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { BOND, clampBond, bondTier } from '../shared/friendship.js';
import { HELD_NAMES } from '../shared/items.js';
import * as featureMod from '../shared/features/bond-gifts.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => readFileSync(join(root, rel), 'utf8');
const PART_DIR = 'shared/features/parts/bond-gifts';

const EXPECTED_DECLS = {
  'shared.js': [
    'FEATURE_ID',
    'GIFT_BOND',
    'GIFT_CD',
    'KEEP_FRIENDLY',
    'KEEP_BONDED',
    'KEEP_STEP_FRIENDLY',
    'KEEP_STEP_BONDED',
    'KEEP_OFFSET_X',
    'KEEP_WINDOW',
    'KEEP_WINDOW_MAX',
    'KEEP_LIVE_MAX',
    'KEEP_DROP_GATE',
    'KEEP_LIVE_ROW_CAP',
    'KEEP_TELEPORT_GUARD',
    'SEPARATE_OFFSET_X',
    'SEPARATE_ORB',
    'HELD_KEYS',
    'KEEPSAKES',
    'TXT_NO_GIFT',
    'TXT_EMPTY',
    'TXT_LOVED',
    'TXT_BOND_GAIN',
    'TXT_PEAK',
    'TXT_SEPARATE',
    'TXT_KEEPSAKE',
    'TXT_INSPECT',
    'activePlayer',
    'S',
    'stateOf',
    'freshRow',
    'rowOf',
    'hash32',
    'nowOf',
    'pxOf',
    'pyOf',
    'monName',
    'trainerName',
    'itemName',
    'pushTxt',
    'pushFeed',
    'spawnTracked',
  ],
  'keepsake.js': ['pruneKeep', 'dropKeepsake'],
  'gift.js': ['gift', 'inspect'],
  'hooks.js': ['init', 'tick', 'playerTick', 'input', 'snapshot'],
};

const EXPECTED_IMPORTS = {
  'shared.js': ['../../../friendship.js', '../../../items.js'],
  'keepsake.js': ['./shared.js'],
  'gift.js': ['../../../friendship.js', './shared.js'],
  'hooks.js': ['../../../friendship.js', './gift.js', './keepsake.js', './shared.js'],
};

const decls = src => [...src.matchAll(/^(?:export\s+)?(?:function|const|let|class)\s+([A-Za-z0-9_$]+)/gm)].map(m => m[1]);
const imports = src => [...src.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(m => m[1]);

test('bond-gifts partition: parent shell and acyclic parts', () => {
  const parent = read('shared/features/bond-gifts.js');
  assert.deepEqual(imports(parent), ['./parts/bond-gifts/shared.js', './parts/bond-gifts/hooks.js']);
  assert.equal(decls(parent).length, 0);
  assert.match(parent, /export default\s*\{\s*id: FEATURE_ID,\s*on: true,\s*init,\s*tick,\s*playerTick,\s*input,\s*snapshot,?\s*\};?/);
  for (const [file, expected] of Object.entries(EXPECTED_DECLS)) {
    const src = read(`${PART_DIR}/${file}`);
    assert.deepEqual(decls(src), expected, `${file} declarations in source order`);
    assert.deepEqual(imports(src), EXPECTED_IMPORTS[file], `${file} imports`);
    assert.doesNotMatch(src, /features\/bond-gifts\.js|\.\.\/\.\.\/bond-gifts\.js/, `${file} must not import parent`);
    const total = Object.values(EXPECTED_DECLS)
      .flat()
      .filter(n => new RegExp(`^(?:export\\s+)?(?:function|const|let|class)\\s+${n}\\b`, 'm').test(src)).length;
    assert.ok(total > 0);
  }
});

test('bond-gifts parent default surface unchanged', () => {
  assert.deepEqual(Object.keys(featureMod), ['default']);
  const f = featureMod.default;
  assert.deepEqual(Object.keys(f), ['id', 'on', 'init', 'tick', 'playerTick', 'input', 'snapshot']);
  assert.equal(f.id, 'bond-gifts');
  assert.equal(f.on, true);
  for (const k of ['init', 'tick', 'playerTick', 'input', 'snapshot']) assert.equal(typeof f[k], 'function');
});

// Compact copy of the pre-split legacy behavior used as the parity oracle.
function makeLegacy() {
  const S = new WeakMap();
  const held = Object.freeze((Array.isArray(HELD_NAMES) ? HELD_NAMES : Object.keys(HELD_NAMES || {})).slice(0, 6));
  const KE = Object.freeze(['e', 'e', 'e', 'x', 'e', 'rare-candy', ...held]);
  const TXT = {
    noGift: 'is still happy about the last gift.',
    empty: 'You have nothing to give',
    loved: 'loved the',
    gain: '(+12 bond)',
    peak: 'could not be closer to you.',
    sep: 'are inseparable!',
    keep: 'brought you a keepsake!',
    inspect: 'Bond with',
  };
  const stateOf = w => {
    let st = S.get(w);
    if (!st) {
      st = { rows: new Map() };
      S.set(w, st);
    }
    return st;
  };
  const fresh = p => ({ lx: Number.isFinite(p.x) ? p.x : 0, ly: Number.isFinite(p.y) ? p.y : 0, dist: 0, drops: 0, gT: 0, cd: 0, ribbon: false, gifts: 0, keep: [], dropT: 0, winT: 0, winN: 0 });
  const rowOf = (w, p) => {
    const rows = stateOf(w).rows;
    let row = rows.get(p.id);
    if (!row) {
      row = fresh(p);
      rows.set(p.id, row);
    }
    return row;
  };
  const hash = (...parts) => {
    let h = 0x811c9dc5;
    for (const part of parts) {
      const s = String(part);
      for (let j = 0; j < s.length; j++) {
        h ^= s.charCodeAt(j);
        h = Math.imul(h, 0x01000193);
      }
      h ^= 0x1f;
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  };
  const nowOf = w => (w && Number.isFinite(w.time) ? w.time : 0);
  const px = p => (Number.isFinite(p.x) ? p.x : 0);
  const py = p => (Number.isFinite(p.y) ? p.y : 0);
  const mon = (w, p) => {
    let n = '';
    if (w && typeof w.spName === 'function') {
      try {
        n = w.spName(p);
      } catch {
        n = '';
      }
    }
    if (!n && p && typeof p.name === 'string' && p.name) n = p.name;
    return String(n || 'Partner');
  };
  const trainer = p => (p && typeof p.name === 'string' && p.name ? p.name : 'Trainer');
  const itemName = id => (HELD_NAMES && !Array.isArray(HELD_NAMES) && typeof HELD_NAMES === 'object' && typeof HELD_NAMES[id] === 'string' && HELD_NAMES[id] ? HELD_NAMES[id] : String(id));
  const pushTxt = (w, p, s) => {
    if (w && Array.isArray(w.fx)) w.fx.push({ k: 'txt', id: p.id, s });
  };
  const pushFeed = (w, s) => {
    if (w && Array.isArray(w.fx)) w.fx.push({ k: 'feed', s });
  };
  const spawnTracked = (w, kind, x, y) => {
    if (!w || typeof w.spawnOrb !== 'function') return null;
    let sp = null;
    try {
      sp = w.spawnOrb(kind, x, y);
    } catch {
      return null;
    }
    if (sp && typeof sp === 'object' && Number.isFinite(sp.id)) return sp.id;
    const orbs = w.orbs;
    if (!orbs || typeof orbs.keys !== 'function') return null;
    let best = null;
    for (const k of orbs.keys()) {
      const n = Number(k);
      if (Number.isFinite(n) && (best === null || n > best)) best = n;
    }
    return best;
  };
  const prune = (w, row) => {
    const orbs = w && w.orbs;
    if (!row.keep || !row.keep.length) return;
    if (!orbs || typeof orbs.has !== 'function') {
      row.keep = [];
      return;
    }
    row.keep = row.keep.filter(id => orbs.has(id));
  };
  const drop = (w, p, row) => {
    const h = hash(w.seed, 'keepsake', p.id, row.drops);
    const kind = KE[h % KE.length];
    const orbId = spawnTracked(w, kind, Math.round(px(p)) + 36, Math.round(py(p)));
    if (orbId !== null) row.keep.push(orbId);
    row.drops++;
    row.winN++;
    pushTxt(w, p, `${mon(w, p)} ${TXT.keep}`);
  };
  const gift = (w, p, row) => {
    const now = nowOf(w);
    const m = mon(w, p);
    if (now < row.cd) return pushTxt(w, p, `${m} ${TXT.noGift}`);
    if (typeof p.item !== 'string' || !p.item) return pushTxt(w, p, `${TXT.empty} ${m}.`);
    if (clampBond(p.bd) >= BOND.max) return pushTxt(w, p, `${m} ${TXT.peak}`);
    const gave = p.item;
    p.item = null;
    row.gT = now;
    row.gifts++;
    row.cd = now + 20;
    w.gainBond(p, 12);
    pushTxt(w, p, `${m} ${TXT.loved} ${itemName(gave)}! ${TXT.gain}`);
    if (clampBond(p.bd) >= BOND.max && !row.ribbon) {
      row.ribbon = true;
      pushFeed(w, `${trainer(p)} and ${m} ${TXT.sep}`);
      spawnTracked(w, 'rare-candy', Math.round(px(p)) - 30, Math.round(py(p)));
    }
  };
  const inspect = (w, p, row) => {
    const bd = clampBond(p.bd);
    const tier = bondTier(bd);
    pushTxt(w, p, `${TXT.inspect} ${mon(w, p)}: ${bd}/${BOND.max} (${tier.n}). Gifts: ${row.gifts}. Keepsakes: ${row.drops}.`);
  };
  const active = (w, p) => {
    if (!w || typeof w !== 'object' || !p || typeof p !== 'object') return null;
    const map = w.players;
    if (!map || typeof map.get !== 'function') return null;
    const me = map.get(p.id);
    if (!me || me !== p) return null;
    if (p.bot || p.wild || p.npc || p.dead) return null;
    return me;
  };
  return {
    init(w) {
      if (w && typeof w === 'object') stateOf(w);
    },
    tick(w) {
      if (!w || typeof w !== 'object') return;
      const st = S.get(w);
      if (!st) return;
      const ps = w.players;
      for (const pid of Array.from(st.rows.keys())) if (!ps || typeof ps.has !== 'function' || !ps.has(pid)) st.rows.delete(pid);
    },
    playerTick(w, p) {
      if (!active(w, p)) return;
      const row = rowOf(w, p);
      const x = px(p);
      const y = py(p);
      const d = Math.hypot(x - row.lx, y - row.ly);
      row.lx = x;
      row.ly = y;
      if (!(d > 0) || d > 300) return;
      if (p.duel || p.race || w.over || w.mode === 'br') return;
      const bd = clampBond(p.bd);
      if (bd < BOND.friendly) return;
      row.dist += d;
      const interval = bd >= BOND.bonded ? 350 : 500;
      if (row.dist < interval) return;
      const now = nowOf(w);
      if (now - row.winT >= 60) {
        row.winT = now;
        row.winN = 0;
      }
      if (row.winN >= 3) return;
      prune(w, row);
      if (row.keep.length >= 6) return;
      if (now < row.dropT) return;
      row.dist -= interval;
      row.dropT = now + 1;
      drop(w, p, row);
    },
    input(w, p, msg) {
      if (!active(w, p) || !msg || typeof msg !== 'object') return;
      if (msg.op === 'gift') gift(w, p, rowOf(w, p));
      else if (msg.op === 'inspect') inspect(w, p, rowOf(w, p));
    },
    snapshot(w) {
      if (!w || typeof w !== 'object') return undefined;
      const st = S.get(w);
      if (!st || !st.rows.size) return undefined;
      const ps = w.players;
      if (!ps || typeof ps.get !== 'function') return undefined;
      const rows = [];
      for (const [pid, row] of st.rows) {
        if (rows.length >= 16) break;
        const pl = ps.get(pid);
        if (!pl) continue;
        if (!(row.drops || row.gifts || row.ribbon)) continue;
        rows.push([pid, clampBond(pl.bd), row.drops, row.gifts, row.ribbon ? 1 : 0]);
      }
      if (!rows.length) return undefined;
      return { g: rows };
    },
  };
}

function fixture() {
  const world = { time: 0, seed: 99, players: new Map(), fx: [], orbs: new Map(), oid: 1, spawns: [] };
  world.spName = p => p.sp || 'Bulbasaur';
  world.gainBond = (p, n) => {
    p.bd = clampBond((Number.isFinite(p.bd) ? p.bd : 0) + n);
  };
  world.spawnOrb = (kind, x, y) => {
    const id = world.oid++;
    world.orbs.set(id, { kind, x, y });
    world.spawns.push([kind, x, y]);
    return { id };
  };
  const p = { id: 'p1', x: 0, y: 0, bd: 0, item: 'potion', name: 'Ash', sp: 'Bulbasaur' };
  world.players.set(p.id, p);
  return { world, p };
}

function observe(F, w, p) {
  return JSON.stringify({
    fx: w.fx,
    bd: p.bd,
    item: p.item,
    snap: F.snapshot(w),
    spawns: w.spawns,
    orbs: [...w.orbs.entries()].map(([id, o]) => [id, o.kind, o.x, o.y]),
  });
}

const SCENARIOS = {
  'gift, cooldown, ready again': (F, w, p) => {
    F.init(w);
    F.input(w, p, { op: 'gift' });
    p.item = 'potion';
    F.input(w, p, { op: 'gift' });
    w.time = 19.5;
    p.item = 'potion';
    F.input(w, p, { op: 'gift' });
    w.time = 20;
    F.input(w, p, { op: 'gift' });
  },
  'empty held item': (F, w, p) => {
    p.item = null;
    F.init(w);
    F.input(w, p, { op: 'gift' });
  },
  'peak bond': (F, w, p) => {
    p.bd = BOND.max;
    F.init(w);
    F.input(w, p, { op: 'gift' });
  },
  'ribbon drop at max': (F, w, p) => {
    p.bd = BOND.max - 5;
    p.x = 10;
    p.y = 20;
    F.init(w);
    F.input(w, p, { op: 'gift' });
  },
  'friendly keepsake walk': (F, w, p) => {
    p.bd = BOND.friendly;
    F.init(w);
    p.x = 250;
    F.playerTick(w, p, 0.1);
    p.x = 500;
    F.playerTick(w, p, 0.1);
  },
  'bonded keepsake teleport guard': (F, w, p) => {
    p.bd = BOND.bonded;
    F.init(w);
    p.x = 1000;
    F.playerTick(w, p, 0.1);
  },
  'keepsake prune + second drop': (F, w, p) => {
    p.bd = BOND.bonded;
    F.init(w);
    p.x = 200;
    F.playerTick(w, p, 0.1);
    p.x = 400;
    F.playerTick(w, p, 0.1);
    w.orbs.delete(1);
    w.time = 2;
    p.x = 600;
    F.playerTick(w, p, 0.1);
    p.x = 800;
    F.playerTick(w, p, 0.1);
  },
  'inspect after gift and keepsake': (F, w, p) => {
    p.bd = BOND.friendly;
    F.init(w);
    F.input(w, p, { op: 'gift' });
    p.x = 350;
    F.playerTick(w, p, 0.1);
    p.x = 700;
    F.playerTick(w, p, 0.1);
    F.input(w, p, { op: 'inspect' });
  },
  'inactive players ignored': (F, w, p) => {
    p.bot = true;
    F.init(w);
    F.input(w, p, { op: 'gift' });
    F.input(w, { id: 'ghost', item: 'potion', bd: 0 }, { op: 'gift' });
    p.bot = false;
    p.x = 500;
    p.bd = BOND.bonded;
    F.playerTick(w, p, 0.1);
    w.players.delete(p.id);
    F.tick(w);
    F.playerTick(w, p, 0.1);
  },
  'snapshot empty and invalid worlds': (F, w, p) => {
    assert.equal(F.snapshot(undefined), undefined);
    assert.equal(F.snapshot({}), undefined);
    F.init(w);
    assert.equal(F.snapshot(w), undefined);
  },
};

for (const [name, run] of Object.entries(SCENARIOS)) {
  test(`bond-gifts parity with legacy: ${name}`, () => {
    const legacy = makeLegacy();
    const a = fixture();
    run(featureMod.default, a.world, a.p);
    const b = fixture();
    run(legacy, b.world, b.p);
    assert.equal(observe(featureMod.default, a.world, a.p), observe(legacy, b.world, b.p));
  });
}

test('bond-gifts trigger messages, bond, keepsake orb and snapshot shape', () => {
  const F = featureMod.default;
  const { world: w, p } = fixture();
  F.init(w);
  assert.equal(F.snapshot(w), undefined);
  F.input(w, p, { op: 'gift' });
  const itemLabel = typeof HELD_NAMES.potion === 'string' && HELD_NAMES.potion ? HELD_NAMES.potion : 'potion';
  assert.equal(p.bd, 12);
  assert.equal(p.item, null);
  assert.deepEqual(w.fx[0], { k: 'txt', id: 'p1', s: `Bulbasaur loved the ${itemLabel}! (+12 bond)` });
  assert.deepEqual(F.snapshot(w), { g: [['p1', 12, 0, 1, 0]] });

  p.bd = BOND.friendly;
  w.time = 30;
  w.fx.length = 0;
  for (const x of [200, 400, 600, 800]) {
    p.x = x;
    F.playerTick(w, p, 0.1);
  }
  assert.equal(w.spawns.length, 1);
  assert.equal(w.fx.at(-1).s, 'Bulbasaur brought you a keepsake!');
  assert.deepEqual(F.snapshot(w), { g: [['p1', BOND.friendly, 1, 1, 0]] });

  F.input(w, p, { op: 'inspect' });
  const tier = bondTier(clampBond(p.bd));
  assert.equal(w.fx.at(-1).s, `Bond with Bulbasaur: ${clampBond(p.bd)}/${BOND.max} (${tier.n}). Gifts: 1. Keepsakes: 1.`);
});
