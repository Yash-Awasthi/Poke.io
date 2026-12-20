import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BIOMES, SKY_BOOST } from '../shared/world/util.js';
import { CLIMATE_BOOST } from '../shared/climates.js';
import { BOND } from '../shared/friendship.js';
import { WorldCombat } from '../shared/world/combat.js';
import { WorldCombatMath } from '../shared/world/combat-math.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const norm = s => s.replace(/\r\n/g, '\n');
const oldLines = norm(readFileSync(path.join(root, 'shared/world/combat.js'), 'utf8')).split('\n');
const newSrc = norm(readFileSync(path.join(root, 'shared/world/combat-math.js'), 'utf8'));
const EXPECTED_METHODS = ['atkMul', 'defMul', 'persona', 'powMul', 'takeMul', 'combo'];

test('combat-math owns the six legacy math methods with F6 hooks and P2-A trace support', () => {
  assert.equal(oldLines[668], '    atkMul(a, phys) {');
  assert.equal(oldLines[667].trim(), '}');
  assert.equal(oldLines[769], '    }');
  assert.match(oldLines[770], /^    hit\(/);
  const slice = oldLines.slice(668, 770).join('\n');
  const names = [...slice.matchAll(/^ {4}([A-Za-z_$][\w$]*)\(/gm)].map(m => m[1]);
  assert.deepEqual(names, EXPECTED_METHODS);
  // F6 declarative ability/item hooks and P2-A damage trace rows extend the methods; the six legacy
  // method names and signatures remain, with behavioral parity covered by the matrix tests below.
  for (const name of EXPECTED_METHODS) assert.match(newSrc, new RegExp(`^ {4}${name}\\(`, 'm'), `${name} method present`);
  assert.match(newSrc, /powMul\(a, m, type, o, eff, tr = null\)/);
  assert.match(newSrc, /takeMul\(q, a, type, eff, o, tr = null\)/);
  assert.match(newSrc, /runTrait/);
});

test('P0-w1 line partition has no gaps or overlaps and math slice is 669-770', () => {
  const ranges = [
    [1, 279],
    [280, 668],
    [669, 770],
    [771, 991],
    [992, 1080],
  ];
  let next = 1;
  for (const [s, e] of ranges) {
    assert.equal(s, next);
    assert.ok(e >= s);
    next = e + 1;
  }
  assert.equal(next, 1081);
  assert.deepEqual(
    ranges.filter(([s, e]) => s <= 669 && e >= 770),
    [[669, 770]],
  );
  assert.ok(oldLines.length === 1080 || (oldLines.length === 1081 && oldLines[1080] === ''));
});

test('WorldCombatMath prototype exposes exactly the moved methods in order', () => {
  class Base {}
  const Proto = WorldCombatMath(Base).prototype;
  assert.deepEqual(
    Object.getOwnPropertyNames(Proto).filter(n => n !== 'constructor'),
    EXPECTED_METHODS,
  );
});

test('combat-math imports TRAIT_LIST from combat-util and never combat.js', () => {
  assert.match(newSrc, /import \{ TRAIT_LIST \} from '\.\/combat-util\.js';/);
  assert.ok(!/from ['"]\.\/combat\.js['"]/.test(newSrc));
  assert.ok(!/\bWorldCombat\(/.test(newSrc));
});

const BIOME_KEYS = Object.keys(BIOMES);
const SKY_KEYS = Object.keys(SKY_BOOST);
const CLIMATE_KEYS = Object.keys(CLIMATE_BOOST);
const TYPE_SET = new Set(['normal', 'fire', 'water', 'electric', 'grass', 'ice', 'dragon', 'ghost', 'dark', 'rock']);
for (const k of BIOME_KEYS) for (const t of BIOMES[k].types || []) TYPE_SET.add(t);
for (const k of SKY_KEYS) for (const t of Object.keys(SKY_BOOST[k] || {})) TYPE_SET.add(t);
for (const k of CLIMATE_KEYS) for (const t of Object.keys(CLIMATE_BOOST[k] || {})) TYPE_SET.add(t);
const TYPES = [...TYPE_SET];

// Deterministic stand-in for the world helpers read by the math methods; no RNG.
class TestBase {
  constructor() {
    this.d = { species: { 1: { evo: [2] }, 2: { evo: [] }, 3: {} } };
    this.time = 10;
    this.fx = [];
    this.staleN = 0;
    this.biomeKey = BIOME_KEYS[0];
    this.skyKey = SKY_KEYS[0];
    this.climateKey = CLIMATE_KEYS[0];
    this.night = false;
    this.event = 1;
    this.signature = false;
    this.groundedFlag = true;
    this.field = null;
    this.weather = 'fire';
    this.mulType = null;
  }
  held(p) {
    return p.I || {};
  }
  weatherTypeAt() {
    return this.weather;
  }
  biomeAt() {
    return this.biomeKey;
  }
  skyAt() {
    return this.skyKey;
  }
  climateAt() {
    return this.climateKey;
  }
  isNight() {
    return this.night;
  }
  eventBoost() {
    return this.event;
  }
  // Real WorldCombat.isSignature exists on the legacy mixin and returns false for these moves; keep the stub aligned.
  isSignature() {
    return false;
  }
  grounded() {
    return this.groundedFlag;
  }
  fieldKind() {
    return this.field;
  }
  fieldMul(type) {
    return this.mulType === type ? 1.5 : 1;
  }
}

class Legacy extends WorldCombat(TestBase) {}
class Mine extends WorldCombatMath(TestBase) {}

const WORLDS = [
  {
    biomeKey: BIOME_KEYS[0],
    skyKey: SKY_KEYS[0],
    climateKey: CLIMATE_KEYS[0],
    night: false,
    event: 1,
    signature: false,
    staleN: 0,
    weather: 'fire',
    groundedFlag: true,
    field: null,
    mulType: TYPES[0],
    time: 10,
  },
  {
    biomeKey: BIOME_KEYS[BIOME_KEYS.length - 1],
    skyKey: SKY_KEYS[SKY_KEYS.length - 1],
    climateKey: CLIMATE_KEYS[CLIMATE_KEYS.length - 1],
    night: true,
    event: 1.5,
    signature: true,
    staleN: 2,
    weather: 'rain',
    groundedFlag: true,
    field: 'misty',
    mulType: TYPES[1] ?? null,
    time: 20,
  },
  {
    biomeKey: BIOME_KEYS[Math.min(1, BIOME_KEYS.length - 1)],
    skyKey: SKY_KEYS[Math.min(1, SKY_KEYS.length - 1)],
    climateKey: CLIMATE_KEYS[Math.min(1, CLIMATE_KEYS.length - 1)],
    night: true,
    event: 1,
    signature: false,
    staleN: 5,
    weather: 'fire',
    groundedFlag: false,
    field: 'misty',
    mulType: TYPES[2] ?? null,
    time: 30,
  },
];

const fresh = (Cls, cfg) => Object.assign(new Cls(), cfg, { fx: [] });

const attackerFactories = [
  () => ({ id: 'a-plain', sp: 1, A: {}, I: {}, status: null, hp: 100, mh: 100, kg: 50, chain: { id: null, t: 0, n: 0 }, bd: 0, ffire: false, tr: null, ab: null, x: 2, y: 3 }),
  () => ({
    id: 'a-solar',
    sp: 1,
    A: { atk: 1.2, spa: 1.15, solar: true, guts: true },
    I: { atk: 1.1, spa: 1.05 },
    status: 'burn',
    hp: 20,
    mh: 100,
    kg: 80,
    chain: { id: 'q-wet', t: 8, n: 3 },
    bd: BOND.friendly,
    ffire: true,
    tr: 'aggressive',
    ab: null,
    x: 2,
    y: 3,
  }),
  () => ({
    id: 'a-ability',
    sp: 2,
    status: 'paralysis',
    hp: 30,
    mh: 100,
    kg: 120,
    A: {
      power: 1.1,
      pinch: 'fire',
      pinchAll: true,
      defeatist: true,
      boost: ['fire', 1.4],
      technician: true,
      sheerForce: true,
      ironFist: true,
      strongJaw: true,
      sharpness: true,
      toughClaws: true,
      megaLauncher: true,
      reckless: true,
      ate: true,
      tintedLens: true,
      def: 1.15,
      furCoat: true,
      marvel: true,
      iceScales: true,
      resist: ['fire', 'water'],
      multiscale: true,
      filter: true,
      fluffy: true,
      drySkin: true,
      moldBreaker: true,
    },
    I: { power: 1.25, expert: 1.5, spa: 1.2, spd: 1.1, evio: true },
    chain: { id: 'q-status', t: 9.5, n: 5 },
    bd: BOND.friendly + 10,
    ffire: true,
    tr: 'aggressive',
    ab: 'dry-skin',
    x: 2,
    y: 3,
  }),
  () => ({
    id: 'a-low',
    sp: 3,
    A: { atk: 0.9, spa: 0.9, pinchAll: true, defeatist: true, technician: true },
    I: { atk: 0.9, spa: 0.9 },
    status: 'sleep',
    hp: 10,
    mh: 100,
    kg: 5,
    chain: { id: 'q-wet', t: 5, n: 1 },
    bd: 0,
    ffire: false,
    tr: 'unknown-trait',
    ab: null,
    x: 2,
    y: 3,
  }),
];

const defenderFactories = [
  () => ({ id: 'q-plain', sp: 3, A: {}, I: {}, status: null, hp: 100, mh: 100, kg: 50, wet: 0, tr: null, ab: null, chain: { id: null, t: 0, n: 0 }, x: 4, y: 5 }),
  () => ({
    id: 'q-wet',
    sp: 1,
    status: 'burn',
    hp: 100,
    mh: 100,
    kg: 90,
    wet: 2,
    tr: 'protective',
    ab: 'dry-skin',
    chain: { id: null, t: 0, n: 0 },
    x: 4,
    y: 5,
    A: { resist: ['water', 'fire'], multiscale: true, filter: true, fluffy: true, drySkin: true, moldBreaker: false, def: 1.2, furCoat: true, marvel: true, iceScales: true },
    I: { evio: true, spd: 1.2 },
  }),
  () => ({
    id: 'q-status',
    sp: 2,
    A: { resist: ['electric'], multiscale: true, filter: true },
    I: { evio: true },
    status: 'leech-seed',
    hp: 50,
    mh: 100,
    kg: 10,
    wet: 1,
    tr: 'aggressive',
    ab: null,
    chain: { id: 'a1', t: 8, n: 2 },
    x: 4,
    y: 5,
  }),
  () => ({
    id: 'q-sleep',
    sp: 3,
    A: { fluffy: true, iceScales: true },
    I: {},
    status: 'sleep',
    hp: 100,
    mh: 100,
    kg: 1,
    wet: 0,
    tr: 'toString',
    ab: null,
    chain: { id: null, t: 0, n: 0 },
    x: 4,
    y: 5,
  }),
  () => ({
    id: 'q-freeze',
    sp: 3,
    A: { drySkin: true, moldBreaker: true },
    I: {},
    status: 'freeze',
    hp: 1,
    mh: 100,
    kg: 500,
    wet: 0,
    tr: '__proto__',
    ab: null,
    chain: { id: null, t: 0, n: 0 },
    x: 4,
    y: 5,
  }),
];

const MOVES = [
  { p: 50, k: 'melee', st: 'punch', t: 'fire', ail: 'none', sc: [], fl: false, dr: 0 },
  { p: 120, k: 'melee', st: 'bite', t: 'normal', ail: 'burn', sc: ['x'], fl: true, dr: -1 },
  { p: 60, k: 'beam', st: 'claw', t: 'water', ail: 'none', sc: [], fl: false, dr: 100 },
  { p: 80, k: 'special', st: 'none', t: 'electric', ail: 'paralysis', sc: ['a', 'b'], fl: false, dr: 0 },
];
const optionFactories = [() => ({}), q => ({ pw: 40, contact: true, q, stabTypes: null }), q => ({ pw: 80, contact: false, q: { kg: 200, wet: q.wet }, stabTypes: ['fire'] })];

test('persona matches legacy for known, unknown and prototype-name traits', () => {
  const cases = ['aggressive', 'protective', 'unknown', 'toString', '__proto__', 'constructor', '', null, undefined, 42, {}];
  for (const cfg of WORLDS) {
    for (const tr of cases) {
      const legacy = fresh(Legacy, cfg);
      const mine = fresh(Mine, cfg);
      assert.equal(mine.persona({ tr }), legacy.persona({ tr }));
      assert.equal(mine.persona({}), legacy.persona({}));
      assert.equal(mine.persona(null), legacy.persona(null));
      assert.equal(mine.persona(undefined), legacy.persona(undefined));
    }
  }
});

test('atkMul and defMul match legacy across attacker/defender matrix', () => {
  for (const cfg of WORLDS)
    for (const mkA of attackerFactories)
      for (const mkQ of defenderFactories) {
        for (const phys of [true, false]) {
          const legacy = fresh(Legacy, cfg);
          const mine = fresh(Mine, cfg);
          assert.equal(mine.atkMul(mkA(), phys), legacy.atkMul(mkA(), phys));
          assert.equal(mine.defMul(mkQ(), phys), legacy.defMul(mkQ(), phys));
        }
      }
});

test('powMul matches legacy across weather/terrain/status/persona/ability matrix', () => {
  for (const cfg of WORLDS)
    for (const type of TYPES)
      for (const eff of [0.25, 1, 2]) {
        for (const mkA of attackerFactories)
          for (const mkQ of defenderFactories) {
            for (const m of MOVES)
              for (const mkO of optionFactories) {
                const legacy = fresh(Legacy, cfg);
                const mine = fresh(Mine, cfg);
                const r1 = legacy.powMul(mkA(), m, type, mkO(mkQ()), eff);
                const r2 = mine.powMul(mkA(), m, type, mkO(mkQ()), eff);
                assert.equal(r2, r1);
              }
          }
      }
});

test('takeMul matches legacy across defender abilities, mold breaker, terrain and persona', () => {
  for (const cfg of WORLDS)
    for (const type of TYPES)
      for (const eff of [0.5, 1, 2]) {
        for (const mkA of attackerFactories)
          for (const mkQ of defenderFactories) {
            for (const contact of [true, false]) {
              const legacy = fresh(Legacy, cfg);
              const mine = fresh(Mine, cfg);
              assert.equal(mine.takeMul(mkQ(), mkA(), type, eff, { contact }), legacy.takeMul(mkQ(), mkA(), type, eff, { contact }));
            }
          }
      }
});

test('combo matches legacy result, wet/chain side effects and fx text', () => {
  for (const cfg of WORLDS)
    for (const type of TYPES) {
      for (const mkA of attackerFactories)
        for (const mkQ of defenderFactories) {
          const legacy = fresh(Legacy, cfg);
          const mine = fresh(Mine, cfg);
          const a1 = mkA();
          const a2 = mkA();
          const q1 = mkQ();
          const q2 = mkQ();
          const r1 = legacy.combo(a1, q1, type);
          const r2 = mine.combo(a2, q2, type);
          assert.equal(r2, r1);
          assert.equal(q2.wet, q1.wet);
          assert.deepEqual(a2.chain, a1.chain);
          assert.deepEqual(mine.fx, legacy.fx);
        }
    }
});
