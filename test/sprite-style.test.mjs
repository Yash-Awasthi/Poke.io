// Pure unit and static checks for the sprite treatment module: frozen tokens,
// geometry formulas, motion gates and parity with the renderer's legacy status cues.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  LIGHT,
  PULSE_MAX_HZ,
  SPRITE_STYLE,
  SPR_ALPHA_CUT,
  SPR_AURA,
  SPR_BACKDROP_L,
  SPR_BADGE_BG,
  SPR_BADGE_OFFSET,
  SPR_BADGE_SIZE,
  SPR_BADGE_SWATCH,
  SPR_BADGE_TEXT,
  SPR_BALL_BASE_Y,
  SPR_BALL_INK,
  SPR_BALL_R,
  SPR_BALL_RED,
  SPR_BALL_WHITE,
  SPR_BUCKETS,
  SPR_BUILDS_PER_FRAME,
  SPR_CACHE_MAX,
  SPR_CACHE_MAX_BYTES,
  SPR_DARK_L,
  SPR_DARK_TILES,
  SPR_DARK_TILE_IDS,
  SPR_FEET_Y,
  SPR_FLASH,
  SPR_FLASH_ALPHA,
  SPR_FLASH_GAP_MS,
  SPR_FLASH_MS,
  SPR_GLINT,
  SPR_GLINT_ALPHA,
  SPR_GLINT_PERIOD_MS,
  SPR_GLINT_PHASE,
  SPR_GLINT_SIZE,
  SPR_GLINT_STATIC_ALPHA,
  SPR_GLINT_WINDOW_MS,
  SPR_HP,
  SPR_INK,
  SPR_INK_DARK,
  SPR_LIGHT_AZIMUTH_DEG,
  SPR_LIGHT_TRAVEL,
  SPR_NAME_FILLS,
  SPR_NAME_STROKE,
  SPR_OUTLINE_OFFSETS,
  SPR_OUTLINE_R,
  SPR_PAD,
  SPR_PROTECT,
  SPR_RIM,
  SPR_RIM_ALPHA,
  SPR_RIM_SHIFT,
  SPR_RIM_WARM,
  SPR_RING_OWN,
  SPR_SHADOW,
  SPR_SHADOW_ALPHA,
  SPR_SHADOW_ALPHA_BOSS,
  SPR_SHADOW_ALPHA_FAINT,
  SPR_SHADOW_ALPHA_ROLL,
  SPR_SHADOW_ALPHA_TAIL,
  SPR_SHADOW_ANCHOR_Y,
  SPR_SHADOW_BOSS,
  SPR_SHADOW_DX,
  SPR_SHADOW_DY,
  SPR_SHADOW_RGB,
  SPR_SHADOW_ROLL_SCALE,
  SPR_SHADOW_RX,
  SPR_SHADOW_RY,
  SPR_SHADOW_STEP_ALPHA,
  SPR_SHADOW_STEP_RX,
  SPR_SHADOW_STEP_RY,
  SPR_SHIELD,
  SPR_STATUS_CODES,
  SPR_STATUS_COLORS,
  SPR_STATUS_DASH,
  SPR_STATUS_RING_ALPHA,
  SPR_STATUS_RING_LINE,
  SPR_STATUS_RING_RX,
  SPR_STATUS_RING_RY,
  SPR_TREATMENT_VERSION,
  bucketFor,
  darkGroundFor,
  depthOrder,
  flashGate,
  glintAlpha,
  modulationFor,
  rimAlphaFor,
  shadowFor,
  snapAnchor,
  spriteScale,
  statusRingFor,
  zFor,
} from '../public/js/sprite-style.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRepo = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const STATUS_KEYS = ['burn', 'poison', 'paralysis', 'sleep', 'freeze', 'confusion', 'trap', 'leech-seed'];
const STATUS_DOT = {
  burn: '#8e5234',
  poison: '#7d3781',
  paralysis: '#79661f',
  sleep: '#5e6376',
  freeze: '#466d87',
  confusion: '#9c4064',
  trap: '#6a6658',
  'leech-seed': '#4e6d43',
};
const STATUS_CODE = {
  burn: 'BRN',
  poison: 'PSN',
  paralysis: 'PAR',
  sleep: 'SLP',
  freeze: 'FRZ',
  confusion: 'CNF',
  trap: 'TRP',
  'leech-seed': 'SED',
};
const STATUS_DASH_TABLE = {
  burn: [],
  poison: [6, 3],
  paralysis: [2, 2],
  sleep: [9, 4],
  freeze: [4, 1.5],
  confusion: [1, 3.5],
  trap: [7, 2, 1.5, 2],
  'leech-seed': [3, 2],
};

const STYLE_KEYS = [
  'SPR_ALPHA_CUT',
  'SPR_AURA',
  'SPR_BACKDROP_L',
  'SPR_BADGE_BG',
  'SPR_BADGE_OFFSET',
  'SPR_BADGE_SIZE',
  'SPR_BADGE_SWATCH',
  'SPR_BADGE_TEXT',
  'SPR_BALL_BASE_Y',
  'SPR_BALL_INK',
  'SPR_BALL_R',
  'SPR_BALL_RED',
  'SPR_BALL_WHITE',
  'SPR_BUCKETS',
  'SPR_BUILDS_PER_FRAME',
  'SPR_CACHE_MAX',
  'SPR_CACHE_MAX_BYTES',
  'SPR_DARK_L',
  'SPR_DARK_TILES',
  'SPR_DARK_TILE_IDS',
  'SPR_FALLBACK',
  'SPR_FEET_Y',
  'SPR_FLASH',
  'SPR_FLASH_ALPHA',
  'SPR_FLASH_GAP_MS',
  'SPR_FLASH_MS',
  'SPR_GLINT',
  'SPR_GLINT_ALPHA',
  'SPR_GLINT_PERIOD_MS',
  'SPR_GLINT_PHASE',
  'SPR_GLINT_SIZE',
  'SPR_GLINT_STATIC_ALPHA',
  'SPR_GLINT_WINDOW_MS',
  'SPR_HP',
  'SPR_INK',
  'SPR_INK_DARK',
  'SPR_LIGHT_AZIMUTH_DEG',
  'SPR_LIGHT_TRAVEL',
  'SPR_NAME_FILLS',
  'SPR_NAME_STROKE',
  'SPR_OUTLINE_OFFSETS',
  'SPR_OUTLINE_R',
  'SPR_PAD',
  'SPR_PROTECT',
  'SPR_RIM',
  'SPR_RIM_ALPHA',
  'SPR_RIM_SHIFT',
  'SPR_RIM_WARM',
  'SPR_RING_OWN',
  'SPR_SHADOW',
  'SPR_SHADOW_ALPHA',
  'SPR_SHADOW_ALPHA_BOSS',
  'SPR_SHADOW_ALPHA_FAINT',
  'SPR_SHADOW_ALPHA_ROLL',
  'SPR_SHADOW_ALPHA_TAIL',
  'SPR_SHADOW_ANCHOR_Y',
  'SPR_SHADOW_BOSS',
  'SPR_SHADOW_DX',
  'SPR_SHADOW_DY',
  'SPR_SHADOW_RGB',
  'SPR_SHADOW_ROLL_SCALE',
  'SPR_SHADOW_RX',
  'SPR_SHADOW_RY',
  'SPR_SHADOW_STEP_ALPHA',
  'SPR_SHADOW_STEP_RX',
  'SPR_SHADOW_STEP_RY',
  'SPR_SHIELD',
  'SPR_STATUS_CODES',
  'SPR_STATUS_COLORS',
  'SPR_STATUS_DASH',
  'SPR_STATUS_RING_ALPHA',
  'SPR_STATUS_RING_LINE',
  'SPR_STATUS_RING_RX',
  'SPR_STATUS_RING_RY',
  'SPR_TREATMENT_VERSION',
];

/** Deterministic 32-bit PRNG (mulberry32) so every sweep and shuffle repeats exactly. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function assertNear(actual, expected, eps, label) {
  assert.ok(Number.isFinite(actual), `${label}: expected finite, got ${actual}`);
  assert.ok(Math.abs(actual - expected) <= eps, `${label}: expected ${expected} ± ${eps}, got ${actual}`);
}

function assertAllFiniteNumbers(value, label) {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `${label} is finite (${value})`);
    assert.ok(!Object.is(value, -0), `${label} is not -0`);
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) assertAllFiniteNumbers(child, `${label}.${key}`);
  }
}

test('tokens are deeply frozen, light is a unit upper-left vector and master ink values are reconciled', () => {
  assert.equal(SPR_TREATMENT_VERSION, 1);
  assert.equal(PULSE_MAX_HZ, 3);
  assert.equal(SPRITE_STYLE.SPR_TREATMENT_VERSION, 1);
  assert.equal(Object.keys(SPRITE_STYLE).length, STYLE_KEYS.length);
  assert.deepEqual(Object.keys(SPRITE_STYLE).slice().sort(), STYLE_KEYS.slice().sort());

  assert.ok(Object.isFrozen(SPRITE_STYLE));
  for (const [key, value] of Object.entries(SPRITE_STYLE)) {
    if (value && typeof value === 'object') assert.ok(Object.isFrozen(value), `SPRITE_STYLE.${key} is frozen`);
  }
  for (const key of [
    'SPR_RIM_ALPHA',
    'SPR_SHADOW_BOSS',
    'SPR_STATUS_COLORS',
    'SPR_STATUS_DASH',
    'SPR_STATUS_CODES',
    'SPR_RING_OWN',
    'SPR_PROTECT',
    'SPR_SHIELD',
    'SPR_AURA',
    'SPR_HP',
    'SPR_NAME_STROKE',
    'SPR_NAME_FILLS',
    'SPR_BACKDROP_L',
  ]) {
    const obj = SPRITE_STYLE[key];
    assert.ok(Object.isFrozen(obj), `${key} frozen`);
    for (const [k, v] of Object.entries(obj)) {
      if (v && typeof v === 'object') assert.ok(Object.isFrozen(v), `${key}.${k} frozen`);
    }
  }
  assert.ok(Object.isFrozen(SPR_OUTLINE_OFFSETS));
  assert.ok(SPR_OUTLINE_OFFSETS.every(off => Array.isArray(off) && off.length === 2 && Object.isFrozen(off)));
  assert.equal(SPR_RIM_ALPHA, SPRITE_STYLE.SPR_RIM_ALPHA);
  assert.equal(SPR_STATUS_COLORS, SPRITE_STYLE.SPR_STATUS_COLORS);
  assert.equal(SPR_STATUS_DASH, SPRITE_STYLE.SPR_STATUS_DASH);
  assert.equal(SPR_OUTLINE_OFFSETS, SPRITE_STYLE.SPR_OUTLINE_OFFSETS);

  // Strict ESM: assigning to a frozen token throws and leaves the table unchanged.
  assert.throws(() => {
    SPRITE_STYLE.SPR_INK = '#000000';
  }, TypeError);
  assert.throws(() => {
    SPRITE_STYLE.SPR_RIM_ALPHA.normal = 1;
  }, TypeError);
  assert.throws(() => {
    SPRITE_STYLE.SPR_BUCKETS.push(192);
  }, TypeError);
  assert.throws(() => {
    SPRITE_STYLE.SPR_BUCKETS[0] = 64;
  }, TypeError);
  assert.throws(() => {
    SPRITE_STYLE.SPR_OUTLINE_OFFSETS[0][0] = 9;
  }, TypeError);
  assert.throws(() => {
    LIGHT.travel[0] = 1;
  }, TypeError);
  assert.equal(SPRITE_STYLE.SPR_INK, '#2b2338');
  assert.deepEqual(SPRITE_STYLE.SPR_BUCKETS, [32, 64, 96, 128, 160]);
  assert.deepEqual(LIGHT.travel, [Math.SQRT1_2, Math.SQRT1_2]);

  assert.ok(Object.isFrozen(LIGHT));
  assert.ok(Object.isFrozen(LIGHT.travel));
  assert.equal(LIGHT.azimuthDeg, -135);
  assert.equal(LIGHT.azimuthDeg, SPR_LIGHT_AZIMUTH_DEG);
  assert.ok(LIGHT.x < 0 && LIGHT.y < 0);
  assert.ok(Math.abs(Math.hypot(LIGHT.x, LIGHT.y) - 1) <= 1e-9);
  assert.ok(Math.abs(LIGHT.travel[0] + LIGHT.x) <= 1e-12);
  assert.ok(Math.abs(LIGHT.travel[1] + LIGHT.y) <= 1e-12);
  assert.ok(LIGHT.travel[0] > 0 && LIGHT.travel[1] > 0);
  assert.deepEqual(SPR_LIGHT_TRAVEL, [0.7071, 0.7071]);

  assert.equal(SPR_INK, '#2b2338');
  assert.equal(SPR_INK_DARK, '#cfc7e8');
  assert.equal(SPR_RIM, '#fff3c4');
  assert.equal(SPR_RIM_WARM, '#ffe08a');
  assert.equal(SPR_SHADOW, '#181028');
  assert.deepEqual(SPR_SHADOW_RGB, [24, 16, 40]);
  assert.equal(SPR_BALL_INK, SPR_INK);
  assert.equal(SPR_BALL_RED, '#e83030');
  assert.equal(SPR_BALL_WHITE, '#f8f8f8');
  assert.equal(SPR_BADGE_BG, 'rgba(43,35,56,0.92)');
  assert.equal(SPR_BADGE_TEXT, '#fff8e8');
  assert.equal(SPR_NAME_STROKE.color, SPR_INK);
  assert.equal(SPR_RING_OWN.ink, SPR_INK);
  assert.equal(SPR_RING_OWN.cream, '#fff8e8');
  assert.equal(SPR_HP.track, '#241f3d');
  assert.equal(SPR_HP.border, '#fff8e8');
  assert.equal(SPR_FLASH, '#fff8e8');
  assert.equal(SPR_BADGE_TEXT, SPR_FLASH);
  assert.equal(SPR_GLINT, '#ffe08a');
  assert.equal(SPR_GLINT, SPR_RIM_WARM);

  const src = readRepo('public/js/sprite-style.js');
  for (const legacy of ['#1b1630', '#1e1836', '#202020', '#141d18', '#1b1626']) {
    assert.equal(src.includes(legacy), false, `sprite-style.js carries no legacy literal ${legacy}`);
  }
});

test('bucketFor snaps target sizes to 32..160 working-pixel buckets and defaults invalid input to 32', () => {
  const table = [
    [25.1, 32],
    [38.6, 64],
    [45.6, 64],
    [70.2, 96],
    [75.5, 96],
    [80.7, 96],
    [95.8, 96],
    [116.1, 128],
    [124.2, 128],
    [147.4, 160],
    [200, 160],
    [0, 32],
    [-5, 32],
    [NaN, 32],
    [Infinity, 32],
    [-Infinity, 32],
    [undefined, 32],
    [null, 32],
    ['64', 32],
    [32, 32],
    [32.0001, 64],
    [160, 160],
    [160.1, 160],
    [1e9, 160],
  ];
  for (const [input, expected] of table) {
    assert.equal(bucketFor(input), expected, `bucketFor(${String(input)})`);
  }
  for (let i = -40; i <= 400; i++) {
    const b = bucketFor(i + 0.37);
    assert.ok(SPR_BUCKETS.includes(b), `bucketFor(${i + 0.37}) in bucket list (${b})`);
  }
});

test('shadowFor matches the exact mon rows, stays monotonic over r 0..169 and keeps the 0.60 cast ratio from the anchor', () => {
  const rows = [
    [11, 1.98, 12.1, 9.9, 3.3],
    [20, 3.6, 22.0, 18.0, 6.0],
    [40, 7.2, 44.0, 36.0, 12.0],
    [80, 14.4, 88.0, 72.0, 24.0],
    [130, 23.4, 143.0, 117.0, 39.0],
  ];
  for (const [r, dx, dy, rx, ry] of rows) {
    const s = shadowFor(r);
    assertNear(s.dx, dx, 1e-9, `r=${r} dx`);
    assertNear(s.dy, dy, 1e-9, `r=${r} dy`);
    assertNear(s.rx, rx, 1e-9, `r=${r} rx`);
    assertNear(s.ry, ry, 1e-9, `r=${r} ry`);
    assertNear(s.alpha, 0.34, 1e-12, `r=${r} alpha`);
  }

  let prev = null;
  for (let r = 0; r <= 169; r += 0.5) {
    const s = shadowFor(r);
    assertAllFiniteNumbers(s, `shadowFor(${r})`);
    if (r === 0) {
      assert.deepEqual(s, { dx: 0, dy: 0, rx: 0, ry: 0, alpha: 0 });
    } else {
      assert.ok(s.dx > 0 && s.dy > 0 && s.rx > 0 && s.ry > 0, `positive shadow at r=${r}`);
      // Shadow centre is offset (+0.18r, +0.30r) from the contact anchor (p.x, p.y + 0.80r): ratio 0.60.
      const castDy = s.dy - SPR_SHADOW_ANCHOR_Y * r;
      assertNear(castDy, 0.3 * r, 1e-9, `r=${r} cast dy`);
      assertNear(s.dx / castDy, 0.6, 1e-9, `r=${r} cast ratio dx/dy`);
      assertNear(s.dy, 1.1 * r, 1e-9, `r=${r} dy = 1.10r`);
      assertNear(s.dx, 0.18 * r, 1e-9, `r=${r} dx = 0.18r`);
      assertNear(s.rx, 0.9 * r, 1e-9, `r=${r} rx = 0.90r`);
      assertNear(s.ry, 0.3 * r, 1e-9, `r=${r} ry = 0.30r`);
      if (prev) {
        assert.ok(s.dx > prev.dx && s.dy > prev.dy && s.rx > prev.rx && s.ry > prev.ry, `strictly increasing at r=${r}`);
      }
    }
    prev = s;
  }
  const gmaxBoss = shadowFor(169, { kind: 'boss' });
  assertAllFiniteNumbers(gmaxBoss, 'gmax boss shadow');
  assertNear(gmaxBoss.alpha, 0.38, 1e-12, 'gmax boss alpha');
  assertNear(gmaxBoss.rx, 0.9 * 169 * 1.06, 1e-9, 'gmax boss rx');
  assertNear(gmaxBoss.ry, 0.3 * 169 * 1.05, 1e-9, 'gmax boss ry');
  assertNear(gmaxBoss.dx, 0.18 * 169, 1e-9, 'gmax boss dx unchanged');
  assertNear(gmaxBoss.dy, 1.1 * 169, 1e-9, 'gmax boss dy unchanged');
});

test('shadowFor clamps step, applies per-kind radii and alpha, uses ball radius 12 and zeroes invalid radii', () => {
  const r = 40;
  const base = shadowFor(r);
  assert.deepEqual(base, shadowFor(r, { step: 0, kind: 'mon' }));
  assert.equal(base.alpha, 0.34);

  const stepped = shadowFor(r, { step: 1 });
  assert.ok(stepped.rx < base.rx && stepped.ry < base.ry && stepped.alpha < base.alpha);
  assertNear(stepped.rx, 36 * 0.9, 1e-9, 'step rx');
  assertNear(stepped.ry, 12 * 0.94, 1e-9, 'step ry');
  assertNear(stepped.alpha, 0.34 * 0.92, 1e-12, 'step alpha');
  assert.deepEqual(shadowFor(r, { step: 2 }), stepped);
  assert.deepEqual(shadowFor(r, { step: 99 }), stepped);
  assert.deepEqual(shadowFor(r, { step: -3 }), base);
  assert.deepEqual(shadowFor(r, { step: NaN }), base);
  assert.deepEqual(shadowFor(r, { step: Infinity }), base);
  assert.deepEqual(shadowFor(r, { step: -Infinity }), base);
  assert.deepEqual(shadowFor(r, { step: '1' }), base);

  const tail = shadowFor(r, { kind: 'tail' });
  assert.equal(tail.alpha, 0.3);
  assert.equal(tail.rx, base.rx);
  assert.equal(tail.ry, base.ry);
  assert.equal(tail.dx, base.dx);
  assert.equal(tail.dy, base.dy);
  assertNear(shadowFor(r, { kind: 'tail', step: 1 }).alpha, 0.3 * 0.92, 1e-12, 'tail step alpha');

  const faint = shadowFor(r, { kind: 'faint' });
  assert.equal(faint.alpha, 0.2);
  assert.equal(faint.rx, base.rx);
  assert.equal(shadowFor(r, { kind: 'faint', step: 1 }).alpha, 0.2);

  const boss = shadowFor(r, { kind: 'boss' });
  assert.equal(boss.alpha, 0.38);
  assertNear(boss.rx, base.rx * 1.06, 1e-9, 'boss rx');
  assertNear(boss.ry, base.ry * 1.05, 1e-9, 'boss ry');
  assert.equal(boss.dx, base.dx);
  assert.equal(boss.dy, base.dy);
  const bossStep = shadowFor(r, { kind: 'boss', step: 0.5 });
  assertNear(bossStep.rx, 36 * 0.95 * 1.06, 1e-9, 'boss stepped rx');
  assertNear(bossStep.ry, 12 * 0.97 * 1.05, 1e-9, 'boss stepped ry');
  assert.equal(bossStep.alpha, 0.38);

  const roll = shadowFor(r, { kind: 'roll' });
  assert.equal(roll.alpha, 0.26);
  assertNear(roll.rx, base.rx * 0.86, 1e-9, 'roll rx');
  assertNear(roll.ry, base.ry * 0.86, 1e-9, 'roll ry');
  assert.equal(roll.dx, base.dx);
  assert.equal(roll.dy, base.dy);
  assert.equal(shadowFor(r, { kind: 'roll', step: 1 }).alpha, 0.26);

  for (const arg of [40, 0, -7, NaN, undefined, Infinity]) {
    const ball = shadowFor(arg, { kind: 'ball' });
    assertNear(ball.dx, 2.16, 1e-9, 'ball dx');
    assertNear(ball.dy, 13.2, 1e-9, 'ball dy');
    assertNear(ball.rx, 10.8, 1e-9, 'ball rx');
    assertNear(ball.ry, 3.6, 1e-9, 'ball ry');
    assertNear(ball.alpha, 0.34, 1e-12, 'ball alpha');
  }
  const ballStep = shadowFor(40, { kind: 'ball', step: 1 });
  assertNear(ballStep.rx, 10.8 * 0.9, 1e-9, 'ball stepped rx');
  assertNear(ballStep.ry, 3.6 * 0.94, 1e-9, 'ball stepped ry');
  assertNear(ballStep.alpha, 0.34 * 0.92, 1e-12, 'ball stepped alpha');
  assertNear(ballStep.dx, 2.16, 1e-9, 'ball dx unaffected by step');
  assertNear(ballStep.dy, 13.2, 1e-9, 'ball dy unaffected by step');

  for (const kind of ['mon', 'tail', 'faint', 'boss', 'roll']) {
    for (const bad of [0, -1, -40, NaN, -Infinity, Infinity, undefined]) {
      const zero = shadowFor(bad, { kind });
      assert.deepEqual(zero, { dx: 0, dy: 0, rx: 0, ry: 0, alpha: 0 }, `${kind} r=${String(bad)}`);
      for (const v of Object.values(zero)) assert.ok(!Object.is(v, -0));
    }
  }

  assert.deepEqual(shadowFor(40, { kind: 'unknown' }), base);
  assert.deepEqual(shadowFor(40, { kind: 'BALL' }), base);
  assert.deepEqual(shadowFor(40, { kind: null }), base);
  assert.deepEqual(shadowFor(40, { kind: 7 }), base);
  assert.deepEqual(shadowFor(40, null), base);
  assert.deepEqual(shadowFor(40, undefined), base);
  assert.deepEqual(shadowFor(40), base);
});

test('spriteScale follows the legacy body and tail formulas and zeroes every invalid input', () => {
  const cases = [
    [20, 80, 64, 2.7, 1],
    [11, 96, 96, 2.7, 1],
    [40, 60, 90, 2.7, 1.1],
    [130, 96, 64, 2.7, 0.85],
    [17.5, 63, 31, 2.6, 1],
    [12, 1, 1, 2.7, 1],
  ];
  for (const [r, w, h, factor, sc] of cases) {
    assert.equal(spriteScale(r, w, h, factor, sc), (r * factor * sc) / Math.max(w, h));
  }
  assert.equal(spriteScale(20, 80, 64), (20 * 2.7) / 80);
  assert.equal(spriteScale(20, 80, 64, 2.6), (20 * 2.6) / 80);
  assert.equal(spriteScale(20, 80, 64, 2.6, 1.1), (20 * 2.6 * 1.1) / 80);

  const invalid = [
    [0, 80, 64],
    [-5, 80, 64],
    [NaN, 80, 64],
    [Infinity, 80, 64],
    [20, 0, 64],
    [20, -1, 64],
    [20, NaN, 64],
    [20, 80, 0],
    [20, 80, -2],
    [20, 80, Infinity],
    [20, 80, 64, 0],
    [20, 80, 64, -2.7],
    [20, 80, 64, NaN],
    [20, 80, 64, 2.7, 0],
    [20, 80, 64, 2.7, -1],
    [20, 80, 64, 2.7, Infinity],
    [undefined, 80, 64],
    [20, undefined, 64],
    [20, 80, undefined],
  ];
  for (const args of invalid) {
    const out = spriteScale(...args);
    assert.equal(out, 0, `spriteScale(${args.map(String).join(', ')})`);
    assert.ok(!Object.is(out, -0));
  }
});

test('snapAnchor property: device position is an integer, shift is bounded, re-snap is idempotent', () => {
  const rnd = mulberry32(0x0ddba11);
  const viewports = [
    [1280, 800],
    [360, 640],
  ];
  let checked = 0;
  for (let i = 0; i < 30; i++) {
    const ax = (rnd() - 0.5) * 4000 + rnd();
    const ay = (rnd() - 0.5) * 4000 + rnd();
    for (const z of [0.42, 1.0, 1.3]) {
      for (const dpr of [1, 2, 3]) {
        for (const [W, H] of viewports) {
          const cx = ax + (rnd() - 0.5) * 600;
          const cy = ay + (rnd() - 0.5) * 600;
          const withShift = (i + checked) % 3 === 0;
          const sx = withShift ? (rnd() - 0.5) * 60 : 0;
          const sy = withShift ? (rnd() - 0.5) * 60 : 0;
          const opts = { cx, cy, z, W, H, dpr, sx, sy };
          const { x, y } = snapAnchor(ax, ay, opts);
          const label = `case ${checked} (ax=${ax} ay=${ay} z=${z} dpr=${dpr} W=${W} H=${H})`;
          assert.ok(Number.isFinite(x) && Number.isFinite(y), label);
          assert.ok(!Object.is(x, -0) && !Object.is(y, -0), `${label} no -0`);
          const devX = dpr * (z * (x - cx) + W / 2 + sx);
          const devY = dpr * (z * (y - cy) + H / 2 + sy);
          assert.ok(Math.abs(devX - Math.round(devX)) <= 1e-9, `${label} devX integer (${devX})`);
          assert.ok(Math.abs(devY - Math.round(devY)) <= 1e-9, `${label} devY integer (${devY})`);
          assert.ok(Math.abs(x - ax) <= 0.5 / (dpr * z) + 1e-9, `${label} x shift bound`);
          assert.ok(Math.abs(y - ay) <= 0.5 / (dpr * z) + 1e-9, `${label} y shift bound`);
          const again = snapAnchor(x, y, opts);
          assert.ok(Math.abs(again.x - x) <= 1e-9, `${label} idempotent x`);
          assert.ok(Math.abs(again.y - y) <= 1e-9, `${label} idempotent y`);
          checked++;
        }
      }
    }
  }
  assert.equal(checked, 30 * 3 * 3 * 2);
});

test('snapAnchor returns zeros for non-finite or degenerate inputs and never yields -0', () => {
  const good = { cx: 10, cy: 20, z: 1.3, W: 1280, H: 800, dpr: 2, sx: 3, sy: -4 };
  const bads = [
    [NaN, 5, good],
    [5, NaN, good],
    [Infinity, 5, good],
    [5, -Infinity, good],
    [1, 2, undefined],
    [1, 2, null],
    [1, 2, { ...good, cx: NaN }],
    [1, 2, { ...good, cy: Infinity }],
    [1, 2, { ...good, z: NaN }],
    [1, 2, { ...good, W: NaN }],
    [1, 2, { ...good, H: Infinity }],
    [1, 2, { ...good, dpr: NaN }],
    [1, 2, { ...good, sx: NaN }],
    [1, 2, { ...good, sy: Infinity }],
    [1, 2, { ...good, sx: null }],
    [1, 2, { ...good, z: 0 }],
    [1, 2, { ...good, dpr: 0 }],
  ];
  for (const [ax, ay, opts] of bads) {
    const out = snapAnchor(ax, ay, opts);
    assert.deepEqual(out, { x: 0, y: 0 });
    assert.ok(!Object.is(out.x, -0) && !Object.is(out.y, -0));
  }
  const zero = snapAnchor(0, 0, { cx: 0, cy: 0, z: 1, W: 0, H: 0, dpr: 1 });
  assert.deepEqual(zero, { x: 0, y: 0 });
  assert.ok(!Object.is(zero.x, -0) && !Object.is(zero.y, -0));
  // Defaults sx = 0, sy = 0 apply when omitted.
  assert.deepEqual(snapAnchor(0, 0, { cx: 0, cy: 0, z: 1, W: 1280, H: 800, dpr: 1 }), { x: 0, y: 0 });
  // A device position that rounds to -0 still normalises to +0.
  const roundedNeg = snapAnchor(-0.1, -0.1, { cx: 0, cy: 0, z: 1, W: 0, H: 0, dpr: 1, sx: 0, sy: 0 });
  assert.deepEqual(roundedNeg, { x: 0, y: 0 });
  assert.equal(Object.is(roundedNeg.x, -0), false);
  assert.equal(Object.is(roundedNeg.y, -0), false);
});

test('zFor matches the renderer camera formula and clamped values on both viewports', () => {
  const ref = (r, W, H) => Math.max(0.42, Math.min(1.3, 1.35 - (r - 18) / 80)) * Math.min(1.2, Math.max(0.65, Math.min(W, H) / 800));
  const desktop = [
    [11, 1.3],
    [20, 1.3],
    [18, 1.3],
    [40, 1.075],
    [80, 0.575],
    [130, 0.42],
    [169, 0.42],
  ];
  const mobile = [
    [11, 0.845],
    [20, 0.845],
    [18, 0.845],
    [40, 0.69875],
    [80, 0.37375],
    [130, 0.273],
    [169, 0.273],
  ];
  for (const [r, expected] of desktop) {
    assertNear(zFor(r, 1280, 800), expected, 1e-12, `zFor(${r},1280,800)`);
    assertNear(zFor(r, 1280, 800), ref(r, 1280, 800), 1e-12, `zFor ref desktop r=${r}`);
  }
  for (const [r, expected] of mobile) {
    assertNear(zFor(r, 360, 640), expected, 1e-12, `zFor(${r},360,640)`);
    assertNear(zFor(r, 360, 640), ref(r, 360, 640), 1e-12, `zFor ref mobile r=${r}`);
  }
  for (const r of [-50, 0, 5, 18, 33.3, 40, 60, 95, 130, 250]) {
    for (const [W, H] of [
      [1280, 800],
      [360, 640],
      [1920, 1080],
      [640, 360],
      [800, 800],
      [2400, 1600],
      [100, 100],
    ]) {
      assertNear(zFor(r, W, H), ref(r, W, H), 1e-12, `zFor(${r},${W},${H})`);
    }
  }
  // Non-finite inputs fall back to r = 18 and W = H = 800.
  assert.equal(zFor(NaN, 1280, 800), zFor(18, 1280, 800));
  assert.equal(zFor(Infinity, 1280, 800), zFor(18, 1280, 800));
  assert.equal(zFor(-Infinity, 1280, 800), zFor(18, 1280, 800));
  assert.equal(zFor(40, NaN, NaN), zFor(40, 800, 800));
  assert.equal(zFor(40, Infinity, 800), zFor(40, 800, 800));
  assert.equal(zFor(40, 1280, -Infinity), zFor(40, 1280, 800));
});

test('darkGroundFor and rimAlphaFor follow the per-tile ink and rim alpha tables', () => {
  assert.equal(darkGroundFor({ biome: 'Cave' }), true);
  assert.equal(darkGroundFor({ biome: 'Cave', tile: 'GRASS' }), true);
  assert.equal(darkGroundFor({ biome: 'Cave', tile: 0 }), true);
  assert.equal(darkGroundFor({ biome: 'Cave', tile: 99 }), true);
  for (const tile of SPR_DARK_TILES) {
    assert.equal(darkGroundFor({ tile }), true, `tile ${tile}`);
    assert.equal(darkGroundFor({ biome: 'Route', tile }), true, `biome Route tile ${tile}`);
  }
  assert.deepEqual(SPR_DARK_TILES, ['CAVE', 'ASH', 'SWAMP', 'DEADGRASS']);
  assert.deepEqual(SPR_DARK_TILE_IDS, [13, 7, 12, 22]);
  for (const id of [13, 7, 12, 22]) assert.equal(darkGroundFor({ tile: id }), true, `tile id ${id}`);
  for (const tile of [
    'GRASS',
    'TALL',
    'TREE',
    'WATER',
    'SAND',
    'FLOWER',
    'PATH',
    'LAVA',
    'ROCK',
    'SNOW',
    'SNOWTREE',
    'CACTUS',
    'MUD',
    'BUILD',
    'HILL',
    'ICE',
    'PAVE',
    'HOUSE',
    'GRAVE',
    'DEADTREE',
    'PALM',
    'cave',
    'Ash',
    'deadgrass',
    '',
  ]) {
    assert.equal(darkGroundFor({ tile }), false, `tile ${tile}`);
    assert.equal(darkGroundFor({ biome: 'Route', tile }), false, `biome Route tile ${tile}`);
  }
  for (const id of [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 14, 15, 16, 17, 18, 19, 20, 21, 23, 24, -13, 13.5, NaN]) {
    assert.equal(darkGroundFor({ tile: id }), false, `tile id ${id}`);
  }
  assert.equal(darkGroundFor({ biome: 'cave' }), false);
  assert.equal(darkGroundFor({ biome: 'Volcano', tile: 'LAVA' }), false);
  assert.equal(darkGroundFor(), false);
  assert.equal(darkGroundFor(undefined), false);
  assert.equal(darkGroundFor(null), false);
  assert.equal(darkGroundFor({}), false);
  assert.equal(darkGroundFor({ biome: null, tile: null }), false);
  assert.equal(SPR_DARK_L, 0.15);

  assert.deepEqual(SPR_RIM_ALPHA, { normal: 0.55, dark: 0.85, warm: 0.78, warmDark: 0.85, faint: 0 });
  assert.equal(rimAlphaFor({}), 0.55);
  assert.equal(rimAlphaFor(), 0.55);
  assert.equal(rimAlphaFor(undefined), 0.55);
  assert.equal(rimAlphaFor(null), 0.55);
  assert.equal(rimAlphaFor({ normal: true }), 0.55);
  assert.equal(rimAlphaFor({ warm: false, dark: false, faint: false }), 0.55);
  assert.equal(rimAlphaFor({ dark: true }), 0.85);
  assert.equal(rimAlphaFor({ warm: true }), 0.78);
  assert.equal(rimAlphaFor({ warm: true, dark: true }), 0.85);
  assert.equal(rimAlphaFor({ faint: true }), 0);
  assert.equal(rimAlphaFor({ faint: true, warm: true }), 0);
  assert.equal(rimAlphaFor({ faint: true, dark: true }), 0);
  assert.equal(rimAlphaFor({ faint: true, warm: true, dark: true }), 0);
});

test('flashGate is edge-triggered, hurt-gated, rearmed at 334 ms and silent under motion', () => {
  assert.deepEqual(flashGate(), { start: false, active: false });
  assert.deepEqual(flashGate({}), { start: false, active: false });
  assert.deepEqual(flashGate(null), { start: false, active: false });

  // Edge only: holding fl does not retrigger.
  assert.deepEqual(flashGate({ fl: true, prevFl: false }), { start: true, active: true });
  assert.deepEqual(flashGate({ fl: true, prevFl: true }), { start: false, active: false });
  assert.deepEqual(flashGate({ fl: false, prevFl: false }), { start: false, active: false });
  assert.deepEqual(flashGate({ fl: 1, prevFl: 0 }), { start: true, active: true });

  // Hurt window: strictly under 0.08 s.
  assert.deepEqual(flashGate({ hurtAge: 0.079 }), { start: true, active: true });
  assert.deepEqual(flashGate({ hurtAge: 0 }), { start: true, active: true });
  assert.deepEqual(flashGate({ hurtAge: -0.01 }), { start: true, active: true });
  assert.deepEqual(flashGate({ hurtAge: 0.08 }), { start: false, active: false });
  assert.deepEqual(flashGate({ hurtAge: 0.5 }), { start: false, active: false });
  assert.deepEqual(flashGate({ hurtAge: Infinity }), { start: false, active: false });
  assert.deepEqual(flashGate({ hurtAge: NaN }), { start: false, active: false });

  // Rearm gap: 0.334 s minus 1e-9 slop.
  assert.deepEqual(flashGate({ fl: true, prevFl: false, sinceStart: 0.333 }), { start: false, active: false });
  assert.deepEqual(flashGate({ fl: true, prevFl: false, sinceStart: 0.334 }), { start: true, active: true });
  assert.deepEqual(flashGate({ fl: true, prevFl: false, sinceStart: SPR_FLASH_GAP_MS / 1000 - 1e-9 }), { start: true, active: true });
  assert.deepEqual(flashGate({ fl: true, prevFl: false, sinceStart: SPR_FLASH_GAP_MS / 1000 - 2e-9 }), { start: false, active: false });
  assert.deepEqual(flashGate({ fl: true, prevFl: false, sinceStart: Infinity }), { start: true, active: true });

  // Reduced motion suppresses every trigger path.
  assert.equal(SPR_FLASH_GAP_MS, 334);
  assert.equal(SPR_FLASH_MS, 80);
  assert.equal(SPR_FLASH_ALPHA, 0.82);
  assert.deepEqual(flashGate({ motion: true, fl: true, prevFl: false, sinceStart: Infinity }), { start: false, active: false });
  assert.deepEqual(flashGate({ motion: true, hurtAge: 0, sinceStart: Infinity }), { start: false, active: false });
  assert.deepEqual(flashGate({ motion: true, fl: true, hurtAge: 0.01, sinceStart: 10 }), { start: false, active: false });
});

function traceFlash({ motion, frames, flAt, hurtAt }) {
  let prevFl = false;
  let flashStart = -9;
  let flashUntil = -9;
  const starts = [];
  const activeFrames = [];
  for (let i = 0; i < frames; i++) {
    const now = i / 60;
    const fl = flAt(now, i);
    const hurtAge = hurtAt ? hurtAt(now) : Infinity;
    const gate = flashGate({ motion, fl, prevFl, hurtAge, sinceStart: now - flashStart });
    if (gate.start) {
      flashStart = now;
      flashUntil = now + SPR_FLASH_MS / 1000;
      starts.push(now);
    }
    prevFl = fl;
    if (now < flashUntil) activeFrames.push(now);
  }
  return { starts, activeFrames };
}

function maxInWindow(starts, width = 1) {
  let best = 0;
  for (let i = 0; i < starts.length; i++) {
    let count = 0;
    for (let j = i; j < starts.length; j++) if (starts[j] - starts[i] < width - 1e-12) count++;
    best = Math.max(best, count);
  }
  return best;
}

test('flashGate 60 Hz trace: at most 3 starts per second, 6 starts per 2 s burst, 0 under motion', () => {
  // fl toggles every frame: an edge every other frame, rearm limits the restarts.
  const toggling = traceFlash({ motion: false, frames: 120, flAt: (now, i) => i % 2 === 0 });
  assert.ok(toggling.starts.length >= 5 && toggling.starts.length <= 6, `toggling fl starts=${toggling.starts.join(',')}`);
  assert.equal(maxInWindow(toggling.starts, 1), 3);
  assert.ok(toggling.starts.every((s, i) => i === 0 || s - toggling.starts[i - 1] >= SPR_FLASH_GAP_MS / 1000 - 1e-9));
  assert.ok(toggling.activeFrames.length <= toggling.starts.length * 5);

  // 20-hit burst: a hit every 50 ms for 2 s, fl held 150 ms per hit, hurt refreshed each hit.
  const hits = [];
  for (let k = 0; k * 0.05 < 2; k++) hits.push(k * 0.05);
  const lastHit = now => {
    let found = -Infinity;
    for (const h of hits) {
      if (h <= now + 1e-9) found = h;
      else break;
    }
    return found;
  };
  const burst = traceFlash({
    motion: false,
    frames: 120,
    flAt: now => {
      const h = lastHit(now);
      return Number.isFinite(h) && now - h < 0.15 - 1e-9;
    },
    hurtAt: now => {
      const h = lastHit(now);
      return Number.isFinite(h) ? now - h : Infinity;
    },
  });
  assert.equal(burst.starts.length, 6, `burst starts at ${burst.starts.join(', ')}`);
  assert.equal(burst.starts[0], 0);
  for (let i = 1; i < burst.starts.length; i++) {
    assert.ok(burst.starts[i] - burst.starts[i - 1] >= SPR_FLASH_GAP_MS / 1000 - 1e-9, 'gap between starts');
    assert.ok(burst.starts[i] - burst.starts[i - 1] <= 0.334 + 1 / 60 + 1e-9, 'start fires within one frame of rearm');
  }
  assert.equal(maxInWindow(burst.starts, 1), 3);
  assert.ok(burst.starts.every(s => s < 2));

  // Reduced motion: identical traces produce zero starts and zero active frames.
  const burstMotion = traceFlash({
    motion: true,
    frames: 120,
    flAt: now => {
      const h = lastHit(now);
      return Number.isFinite(h) && now - h < 0.15 - 1e-9;
    },
    hurtAt: now => {
      const h = lastHit(now);
      return Number.isFinite(h) ? now - h : Infinity;
    },
  });
  assert.equal(burstMotion.starts.length, 0);
  assert.equal(burstMotion.activeFrames.length, 0);
  const togglingMotion = traceFlash({ motion: true, frames: 120, flAt: (now, i) => i % 2 === 0 });
  assert.equal(togglingMotion.starts.length, 0);
  assert.equal(togglingMotion.activeFrames.length, 0);
});

test('modulationFor precedence, alpha, rim, grayscale, protect circle, status and glint shape', () => {
  const empty = { kind: 'none', alpha: 1, grayscale: false, rimWarm: false, protectCircle: null, status: null, glint: null };
  assert.deepEqual(modulationFor(), empty);
  assert.deepEqual(modulationFor({}), empty);
  assert.deepEqual(modulationFor(null), empty);
  assert.deepEqual(modulationFor({}, 0, null), empty);

  // Shiny: kind shiny, warm rim, glint window evaluated at now.
  assert.deepEqual(modulationFor({ shiny: true }, 0), { kind: 'shiny', alpha: 1, grayscale: false, rimWarm: true, protectCircle: null, status: null, glint: 0 });
  const shinyPeak = modulationFor({ shiny: true }, 0.09);
  assert.equal(shinyPeak.kind, 'shiny');
  assert.equal(shinyPeak.rimWarm, true);
  assert.equal(shinyPeak.grayscale, false);
  assertNear(shinyPeak.glint, 0.9, 1e-12, 'shiny glint peak');

  // Boss alone: no kind, warm rim.
  assert.deepEqual(modulationFor({ boss: true }, 0.3), { kind: 'none', alpha: 1, grayscale: false, rimWarm: true, protectCircle: null, status: null, glint: null });
  assert.deepEqual(modulationFor({ shiny: false, boss: true }, 0.3), { kind: 'none', alpha: 1, grayscale: false, rimWarm: true, protectCircle: null, status: null, glint: null });

  // Status alone: no body alpha change, ring descriptor is the canonical dot + dash.
  assert.deepEqual(modulationFor({ status: 'burn' }, 0), {
    kind: 'status',
    alpha: 1,
    grayscale: false,
    rimWarm: false,
    protectCircle: null,
    status: { code: 'BRN', color: '#8e5234', dash: [] },
    glint: null,
  });
  const unknown = modulationFor({ status: 'zzz' }, 0.5);
  assert.equal(unknown.kind, 'none');
  assert.equal(unknown.status, null);
  assert.equal(unknown.alpha, 1);

  // Status + protect at now = 0: protect wins kind, circle alpha is the pulse value, status survives.
  assert.deepEqual(modulationFor({ status: 'poison', protect: true }, 0), {
    kind: 'protect',
    alpha: 0.55,
    grayscale: false,
    rimWarm: false,
    protectCircle: { color: '#fff8e8', radius: 1.3, line: 2, alpha: 0.55 },
    status: { code: 'PSN', color: '#7d3781', dash: [6, 3] },
    glint: null,
  });

  // +roll on top: roll wins kind and alpha, protect circle and status stay present.
  const withRoll = modulationFor({ status: 'poison', protect: true, roll: true }, 0);
  assert.equal(withRoll.kind, 'roll');
  assert.equal(withRoll.alpha, 0.65);
  assert.deepEqual(withRoll.status, { code: 'PSN', color: '#7d3781', dash: [6, 3] });
  assert.equal(withRoll.protectCircle.color, '#fff8e8');
  assertNear(withRoll.protectCircle.alpha, 0.55, 1e-12, 'roll keeps protect pulse alpha at now 0');
  assert.equal(withRoll.grayscale, false);
  assert.equal(withRoll.rimWarm, false);

  // +faint on top: faint wins kind and alpha, grayscale true, rimWarm still per shiny, status/glint preserved.
  const withFaint = modulationFor({ status: 'poison', protect: true, roll: true, faint: true, shiny: true }, 0.09);
  assert.equal(withFaint.kind, 'faint');
  assert.equal(withFaint.alpha, 0.45);
  assert.equal(withFaint.grayscale, true);
  assert.equal(withFaint.rimWarm, true);
  assert.deepEqual(withFaint.status, { code: 'PSN', color: '#7d3781', dash: [6, 3] });
  assertNear(withFaint.protectCircle.alpha, 0.55 + 0.15 * Math.sin(0.09 * 8), 1e-12, 'faint keeps protect circle pulse');
  assertNear(withFaint.glint, 0.9, 1e-12, 'faint shiny keeps glint');

  // +flash on top: flash wins kind, faint alpha/grayscale remain, status/rimWarm preserved, glint suppressed.
  const withFlash = modulationFor({ status: 'poison', protect: true, roll: true, faint: true, shiny: true, flash: true }, 0.09);
  assert.equal(withFlash.kind, 'flash');
  assert.equal(withFlash.alpha, 0.45);
  assert.equal(withFlash.grayscale, true);
  assert.equal(withFlash.rimWarm, true);
  assert.deepEqual(withFlash.status, { code: 'PSN', color: '#7d3781', dash: [6, 3] });
  assert.equal(withFlash.glint, 0);
  assert.equal(withFlash.protectCircle !== null, true);
  assert.equal(modulationFor({ flash: true }, 0.09).kind, 'flash');

  // Faint + roll + protect: faint wins alpha regardless of protect pulse.
  const layered = modulationFor({ faint: true, roll: true, protect: true }, 0.2);
  assert.equal(layered.kind, 'faint');
  assert.equal(layered.alpha, 0.45);
  assert.equal(layered.protectCircle !== null, true);

  // Motion suppresses flash and freezes protect alpha.
  assert.equal(modulationFor({ flash: true }, 0.05, { motion: true }).kind, 'none');
  assert.equal(modulationFor({ flash: true, shiny: true }, 0.09, { motion: true }).kind, 'shiny');
  assert.equal(modulationFor({ flash: true, shiny: true }, 0.09, { motion: true }).glint, 0.85);
  assert.equal(modulationFor({ flash: true, faint: true }, 0.05, { motion: true }).kind, 'faint');
  const protectMotion = modulationFor({ protect: true }, 0.3, { motion: true });
  assert.equal(protectMotion.kind, 'protect');
  assert.equal(protectMotion.alpha, 0.6);
  assert.deepEqual(protectMotion.protectCircle, { color: '#fff8e8', radius: 1.3, line: 2, alpha: 0.6 });

  // Non-finite now stays finite.
  const nanNow = modulationFor({ protect: true, shiny: true }, NaN);
  assertAllFiniteNumbers(nanNow, 'modulationFor NaN now');
  assert.equal(nanNow.glint, 0);
  assert.equal(nanNow.protectCircle.alpha, 0.55);
});

test('protect pulse stays in 0.40..0.70 at 1.27 Hz and freezes at 0.60 under motion', () => {
  let min = Infinity;
  let max = -Infinity;
  let signChanges = 0;
  let lastSign = 0;
  for (let i = 0; i < 200; i++) {
    const now = i * 0.01;
    const mod = modulationFor({ protect: true }, now);
    assert.equal(mod.kind, 'protect');
    assert.ok(mod.alpha >= 0.4 - 1e-12 && mod.alpha <= 0.7 + 1e-12, `protect alpha in range at ${now}: ${mod.alpha}`);
    assert.equal(mod.protectCircle.alpha, mod.alpha);
    assertNear(mod.alpha, 0.55 + 0.15 * Math.sin(now * 8), 1e-12, `protect pulse formula at ${now}`);
    min = Math.min(min, mod.alpha);
    max = Math.max(max, mod.alpha);
    const sign = Math.sign(mod.alpha - 0.55);
    if (sign !== 0 && lastSign !== 0 && sign !== lastSign) signChanges++;
    if (sign !== 0) lastSign = sign;
  }
  assert.ok(min >= 0.4 - 1e-12 && max <= 0.7 + 1e-12);
  assert.ok(min < 0.41, `protect pulse dips near 0.40 (${min})`);
  assert.ok(max > 0.69, `protect pulse peaks near 0.70 (${max})`);
  assert.ok(signChanges >= 4, `protect pulse oscillates (${signChanges} zero crossings)`);
  const period = (2 * Math.PI) / SPR_PROTECT.rate;
  assertNear(period, (2 * Math.PI) / 8, 1e-12, 'protect period');
  assert.ok(Math.abs(SPR_PROTECT.rate / (2 * Math.PI) - 1.27) < 0.01, 'protect frequency near 1.27 Hz');
  assert.equal(SPR_PROTECT.rate, 8);
  for (const now of [0, 0.1, 0.37, 1.2, 2.9]) {
    assertNear(modulationFor({ protect: true }, now + period).alpha, modulationFor({ protect: true }, now).alpha, 1e-9, `periodic at ${now}`);
  }
  for (let i = 0; i < 50; i++) {
    const mod = modulationFor({ protect: true }, i * 0.07, { motion: true });
    assert.equal(mod.alpha, 0.6);
    assert.equal(mod.protectCircle.alpha, 0.6);
  }
});

test('status cues: canonical keys, colours, codes, dash table and statusRingFor copies', () => {
  assert.deepEqual(Object.keys(SPR_STATUS_COLORS), STATUS_KEYS);
  assert.deepEqual(Object.keys(SPR_STATUS_CODES), STATUS_KEYS);
  assert.deepEqual(Object.keys(SPR_STATUS_DASH), STATUS_KEYS);
  assert.deepEqual(SPR_STATUS_COLORS, STATUS_DOT);
  assert.deepEqual(SPR_STATUS_CODES, STATUS_CODE);
  assert.deepEqual(SPR_STATUS_DASH, STATUS_DASH_TABLE);
  assert.deepEqual(SPR_BADGE_SIZE, [30, 11]);
  assert.deepEqual(SPR_BADGE_SWATCH, [3, 6]);
  assert.deepEqual(SPR_BADGE_OFFSET, [2, -2]);
  assert.equal(SPR_STATUS_RING_RX, 0.98);
  assert.equal(SPR_STATUS_RING_RY, 0.34);
  assert.equal(SPR_STATUS_RING_LINE, 2);
  assert.equal(SPR_STATUS_RING_ALPHA, 0.9);

  const seen = new Set();
  for (const key of STATUS_KEYS) {
    const code = SPR_STATUS_CODES[key];
    assert.match(code, /^[A-Z]{3}$/);
    assert.equal(seen.has(code), false, `code ${code} unique`);
    seen.add(code);
    assert.match(SPR_STATUS_COLORS[key], /^#[0-9a-f]{6}$/);
    const dash = SPR_STATUS_DASH[key];
    assert.ok(Array.isArray(dash));
    if (key === 'burn') assert.deepEqual(dash, []);
    else {
      assert.ok(dash.length > 0, `${key} has dash phases`);
      for (const v of dash) assert.ok(typeof v === 'number' && Number.isFinite(v) && v > 0, `${key} dash phase positive`);
      assert.equal(dash.length % 2, 0, `${key} dash phases come in on/off pairs`);
    }
    const ring = statusRingFor(key);
    assert.deepEqual(ring, { code, color: STATUS_DOT[key], dash: dash.slice() });
  }
  assert.equal(seen.size, 8);

  for (const bad of [null, undefined, '', 'nope', 'toString', 'constructor', '__proto__', 'Burn', 'PSN', 0, 13, {}, []]) {
    assert.equal(statusRingFor(bad), null, `statusRingFor(${String(bad)})`);
  }

  // Returned dash arrays are fresh copies; mutating one never leaks into the frozen table or later calls.
  const first = statusRingFor('poison');
  first.dash.push(99);
  assert.deepEqual(statusRingFor('poison').dash, [6, 3]);
  assert.deepEqual(SPR_STATUS_DASH.poison, [6, 3]);
  const b1 = statusRingFor('burn');
  const b2 = statusRingFor('burn');
  assert.notEqual(b1.dash, b2.dash);
  assert.equal(Object.isFrozen(SPR_STATUS_DASH.poison), true);
});

test('render.js legacy STATUS keys and codes stay in parity with SPR_STATUS_CODES', () => {
  const renderSrc = readRepo('public/js/render.js');
  const integrated = renderSrc.includes('./sprite-style.js') || renderSrc.includes('sprite-style.js');
  const blockMatch = renderSrc.match(/const STATUS\s*=\s*\{([\s\S]*?)\};/);
  if (!blockMatch) {
    assert.ok(integrated, 'render.js keeps a STATUS table or imports sprite-style.js');
    for (const hex of ['#f08030', '#a040a0', '#d8b800', '#8898a8', '#68c8e8', '#f85888', '#a8a878', '#78c850']) {
      assert.equal(renderSrc.includes(hex), false, `render.js drops legacy status hex ${hex}`);
    }
    return;
  }
  const body = blockMatch[1];
  const pairs = [...body.matchAll(/'?([a-z][a-z-]*)'?\s*:\s*\[\s*'([A-Z]{3})'\s*,\s*'([^']+)'\s*\]/g)];
  if (pairs.length === 0) {
    // Post-integration derived table: no local hex colours, every key and code still present.
    assert.ok(integrated, 'a non-legacy STATUS map requires sprite-style.js integration');
    assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(body), false, 'derived STATUS map carries no local hex colours');
    for (const key of STATUS_KEYS) {
      assert.ok(body.includes(key), `derived STATUS map mentions ${key}`);
      assert.ok(body.includes(SPR_STATUS_CODES[key]), `derived STATUS map carries ${SPR_STATUS_CODES[key]}`);
    }
    return;
  }
  assert.equal(integrated, false, 'render.js does not keep the legacy local hex STATUS map after sprite-style.js integration');
  assert.equal(pairs.length, 8, 'legacy STATUS map has 8 entries');
  assert.deepEqual(
    pairs.map(m => m[1]),
    STATUS_KEYS,
  );
  assert.deepEqual(Object.fromEntries(pairs.map(m => [m[1], m[2]])), SPR_STATUS_CODES);
});

test('forward parity: tokens.js STATUS_UI drives sprite status colours when present', async t => {
  const tokenPath = path.join(ROOT, 'public/js/tokens.js');
  if (!fs.existsSync(tokenPath)) {
    t.diagnostic('public/js/tokens.js not on disk yet; STATUS_UI forward parity skipped');
    return;
  }
  let mod;
  try {
    mod = await import(pathToFileURL(tokenPath).href);
  } catch (err) {
    t.diagnostic(`public/js/tokens.js not importable yet; STATUS_UI forward parity skipped (${err.message})`);
    return;
  }
  const ui = mod.STATUS_UI;
  if (!ui || typeof ui !== 'object') {
    t.diagnostic('public/js/tokens.js has no STATUS_UI export yet; forward parity skipped');
    return;
  }
  for (const key of STATUS_KEYS) {
    const entry = ui[key];
    assert.ok(entry && typeof entry === 'object', `STATUS_UI.${key} exists`);
    assert.equal(SPR_STATUS_COLORS[key], entry.dot, `STATUS_UI.${key}.dot equals SPR_STATUS_COLORS`);
    const code = typeof entry.code === 'string' ? entry.code : typeof entry.label === 'string' && /^[A-Z]{3}$/.test(entry.label) ? entry.label : null;
    if (code !== null) assert.equal(code, SPR_STATUS_CODES[key], `STATUS_UI.${key} code equals SPR_STATUS_CODES`);
  }
});

test('glintAlpha opens one 180 ms sine window per 1.8 s, phase-shifts by id and freezes under motion', () => {
  assert.equal(SPR_GLINT_PERIOD_MS, 1800);
  assert.equal(SPR_GLINT_WINDOW_MS, 180);
  assert.equal(SPR_GLINT_SIZE, 7);
  assert.equal(SPR_GLINT_ALPHA, 0.9);
  assert.equal(SPR_GLINT_STATIC_ALPHA, 0.85);
  assert.equal(SPR_GLINT_PHASE, 0.37);

  assertNear(glintAlpha(0.09, 0), 0.9, 1e-12, 'glint peak at t=0.09');
  assertNear(glintAlpha(0.09), 0.9, 1e-12, 'glint id defaults to 0');
  assert.equal(glintAlpha(0, 0), 0);
  assert.equal(glintAlpha(0.18, 0), 0);
  assert.equal(glintAlpha(0.1801, 0), 0);
  assert.equal(glintAlpha(0.5, 0), 0);
  assert.equal(glintAlpha(1.79, 0), 0);
  assert.ok(glintAlpha(0.1799, 0) > 0, 'just inside the window end');

  for (let k = 0; k < 6; k++) {
    assertNear(glintAlpha(0.09 + k * 1.8, 0), 0.9, 1e-9, `glint peak at period ${k}`);
    for (const offset of [0.2, 0.5, 0.9, 1.4, 1.79]) assert.equal(glintAlpha(k * 1.8 + offset, 0), 0, `outside window at period ${k}+${offset}`);
    // The window end lands on a floating-point boundary after a wrap; never more than rounding noise.
    assert.ok(glintAlpha(k * 1.8 + 0.18, 0) <= 1e-9, `window end at period ${k}`);
  }

  const rnd = mulberry32(0x61a7);
  for (let i = 0; i < 400; i++) {
    const now = (rnd() - 0.5) * 8;
    const id = Math.floor(rnd() * 6);
    const tRef = (((now + id * SPR_GLINT_PHASE) % 1.8) + 1.8) % 1.8;
    const expected = tRef >= 0.18 ? 0 : 0.9 * Math.sin((Math.PI * tRef) / 0.18);
    const actual = glintAlpha(now, id);
    assert.ok(Number.isFinite(actual) && actual >= 0 && actual <= 0.9 + 1e-12, `glint alpha in range at now=${now} id=${id}`);
    assertNear(actual, expected, 1e-9, `glint formula at now=${now} id=${id}`);
    if (tRef >= 0.18 + 1e-9) assert.equal(actual, 0, `outside window at now=${now} id=${id}`);
    if (tRef > 1e-6 && tRef < 0.17) assert.ok(actual > 0, `inside window at now=${now} id=${id}`);
  }

  // id shifts the window by -id * 0.37 s: the peak sits at now = 1.8 - id*0.37 + 0.09 (mod 1.8).
  for (const id of [1, 2, 3, 5, 9]) {
    const peakNow = 1.8 - id * SPR_GLINT_PHASE + 0.09;
    assertNear(glintAlpha(peakNow, id), 0.9, 1e-9, `phase-shifted peak for id=${id}`);
    assertNear(glintAlpha(peakNow + 1.8, id), 0.9, 1e-9, `phase-shifted peak next period for id=${id}`);
  }
  for (const id of [1, 2, 3, 9]) {
    assert.equal(glintAlpha(0.09, id), 0, `id=${id} window is elsewhere at now=0.09`);
  }

  // Motion: static 0.85 for any finite now/id; flash: 0.
  for (const now of [-3.2, -1.8, -0.5, 0, 0.09, 0.18, 0.5, 1.3, 100]) {
    for (const id of [0, 1, 7]) {
      assert.equal(glintAlpha(now, id, { motion: true }), 0.85, `motion static at now=${now} id=${id}`);
      assert.equal(glintAlpha(now, id, { flash: true }), 0, `flash suppression at now=${now} id=${id}`);
    }
  }
  assert.equal(glintAlpha(0.09, 0, { motion: true, flash: true }), 0.85);
  assert.equal(glintAlpha(0.09, 0, null), 0.9);

  // Non-finite inputs yield 0 and nothing is ever negative or -0. An omitted id defaults to 0.
  for (const bad of [NaN, Infinity, -Infinity, undefined]) {
    assert.equal(glintAlpha(bad, 0), 0);
    assert.equal(glintAlpha(bad, 0, { motion: true }), 0);
  }
  for (const badId of [NaN, Infinity, -Infinity]) {
    assert.equal(glintAlpha(0.09, badId), 0);
    assert.equal(glintAlpha(0.09, badId, { motion: true }), 0);
  }
  assert.equal(glintAlpha(0.09, undefined), 0.9);
  for (let i = -200; i <= 200; i++) {
    const a = glintAlpha(i * 0.05, i % 5);
    assert.ok(Number.isFinite(a) && a >= 0 && a <= 0.9 + 1e-12);
    assert.equal(Object.is(a, -0), false);
  }
});

test('depthOrder sorts by feet, then x, id and kind with antisymmetry and totality', () => {
  assert.equal(SPR_FEET_Y, 0.85);
  const big = { x: 0, y: 100, r: 80, id: 1, kind: 'body' };
  const small = { x: 0, y: 130, r: 12, id: 2, kind: 'body' };
  assert.ok(big.y + 0.85 * big.r > small.y + 0.85 * small.r);
  assert.ok(depthOrder(big, small) > 0, 'big r=80 at y=100 sorts after small r=12 at y=130');
  assert.ok(depthOrder(small, big) < 0);
  assert.equal(depthOrder({ x: 0, y: 100, r: 80, id: 1 }, { x: 0, y: 130, r: 12, id: 2 }), 1);
  assert.equal(depthOrder({ x: 0, y: 130, r: 12, id: 2 }, { x: 0, y: 100, r: 80, id: 1 }), -1);

  // Same feet: smaller x first.
  const xa = { x: 5, y: 10, r: 4, id: 1, kind: 'body' };
  const xb = { x: 3, y: 10, r: 4, id: 2, kind: 'body' };
  assert.equal(depthOrder(xa, xb), 1);
  assert.equal(depthOrder(xb, xa), -1);
  // Different (y, r) with identical feet: y=32, r=10 -> 40.5 and y=40.5, r=0 -> 40.5.
  assert.equal(depthOrder({ x: 2, y: 32, r: 10, id: 5 }, { x: 1, y: 40.5, r: 0, id: 9 }), 1);

  // Same feet and x: smaller id first, missing/non-finite id reads as 0.
  assert.equal(depthOrder({ x: 1, y: 10, r: 0, id: 7 }, { x: 1, y: 10, r: 0, id: 3 }), 1);
  assert.equal(depthOrder({ x: 1, y: 10, r: 0, id: 3 }, { x: 1, y: 10, r: 0, id: 7 }), -1);
  assert.equal(depthOrder({ x: 1, y: 10, r: 0, id: undefined }, { x: 1, y: 10, r: 0, id: -1 }), 1);
  assert.equal(depthOrder({ x: 1, y: 10, r: 0, id: NaN }, { x: 1, y: 10, r: 0, id: 0 }), 0);

  // Same feet, x and id: kind rank tail(-1) < body(0) < grass(1), strings and numbers alike.
  const base = { x: 1, y: 10, r: 0, id: 1 };
  const tail = { ...base, kind: 'tail' };
  const body = { ...base, kind: 'body' };
  const grass = { ...base, kind: 'grass' };
  assert.equal(depthOrder(tail, body), -1);
  assert.equal(depthOrder(body, tail), 1);
  assert.equal(depthOrder(body, grass), -1);
  assert.equal(depthOrder(grass, body), 1);
  assert.equal(depthOrder(tail, grass), -1);
  assert.equal(depthOrder({ ...base, kind: -1 }, body), -1);
  assert.equal(depthOrder({ ...base, kind: 0 }, body), 0);
  assert.equal(depthOrder({ ...base, kind: 1 }, grass), 0);
  assert.equal(depthOrder({ ...base, kind: 2 }, grass), 1);
  assert.equal(depthOrder({ ...base, kind: 'weird' }, body), 0);
  assert.equal(depthOrder({ ...base, kind: 'weird' }, grass), -1);
  assert.equal(depthOrder({ ...base, kind: undefined }, tail), 1);
  assert.equal(depthOrder({ ...base, kind: NaN }, body), 0);

  // Seeded 8-item fixture: antisymmetric, total, closed under transitivity, deterministic sort.
  const fixture = [
    { x: 12, y: 40, r: 20, id: 4, kind: 'body' },
    { x: 10, y: 32, r: 10, id: 9, kind: 'tail' },
    { x: 10, y: 32, r: 10, id: 9, kind: 'body' },
    { x: 10, y: 32, r: 10, id: 9, kind: 'grass' },
    { x: 10, y: 32, r: 10, id: 2, kind: 'body' },
    { x: 10, y: 40.5, r: 0, id: 1, kind: 'body' },
    { x: -4, y: 39.5, r: 1, id: 5, kind: 0 },
    { x: 12, y: 40, r: 20, id: 4, kind: 'body' },
  ];
  const rnd = mulberry32(0x51c0ffee);
  const items = fixture.slice();
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  const feetOf = v => (v.y ?? 0) + SPR_FEET_Y * (v.r ?? 0);
  const rankOf = k => (typeof k === 'number' ? (Number.isFinite(k) ? k : 0) : k === 'tail' ? -1 : k === 'grass' ? 1 : 0);
  const idOf = v => (Number.isFinite(v.id) ? v.id : 0);
  for (const a of items) {
    assert.equal(depthOrder(a, a), 0);
    for (const b of items) {
      const ab = depthOrder(a, b);
      const ba = depthOrder(b, a);
      assert.ok(ab === -ba, 'antisymmetric');
      assert.ok(ab === -1 || ab === 0 || ab === 1, 'ternary result');
      if (ab === 0) {
        assert.ok(feetOf(a) === feetOf(b) && a.x === b.x && idOf(a) === idOf(b) && rankOf(a.kind) === rankOf(b.kind), '0 only when every key matches');
      }
    }
  }
  for (const a of items) {
    for (const b of items) {
      for (const c of items) {
        if (depthOrder(a, b) <= 0 && depthOrder(b, c) <= 0) assert.ok(depthOrder(a, c) <= 0, 'transitive');
      }
    }
  }
  const once = items.slice().sort(depthOrder);
  const twice = once.slice().sort(depthOrder);
  assert.deepEqual(twice, once);
  for (let i = 1; i < once.length; i++) assert.ok(depthOrder(once[i - 1], once[i]) <= 0, 'sorted order is non-decreasing');

  // Missing and non-finite fields are safe and never produce NaN.
  assert.equal(depthOrder({}, {}), 0);
  assert.equal(depthOrder({}, undefined), 0);
  assert.equal(depthOrder(undefined, undefined), 0);
  assert.equal(depthOrder(null, { x: 0, y: 0, r: 0, id: 0, kind: 0 }), 0);
  assert.equal(depthOrder({ x: NaN, y: NaN, r: NaN, id: NaN, kind: NaN }, {}), 0);
  assert.equal(depthOrder({ y: 5 }, { y: 4 }), 1);
  assert.equal(depthOrder({ x: 2, y: 3 }, { x: 1, y: 3 }), 1);
  assert.equal(Object.is(depthOrder({}, {}), -0), false);
});

test('no NaN and no -0 across r, step, time, status and random state sweeps', () => {
  const statuses = [null, undefined, ...STATUS_KEYS, 'bogus', '', 'toString', 7];
  const rnd = mulberry32(0x5eed1234);
  for (let i = 0; i < 250; i++) {
    const state = {
      flash: rnd() < 0.5,
      faint: rnd() < 0.4,
      roll: rnd() < 0.4,
      protect: rnd() < 0.5,
      status: statuses[Math.floor(rnd() * statuses.length)],
      shiny: rnd() < 0.4,
      boss: rnd() < 0.3,
    };
    const now = (rnd() - 0.2) * 20;
    const motion = rnd() < 0.35;
    const mod = modulationFor(state, now, { motion });
    assertAllFiniteNumbers(mod, `modulationFor[${i}]`);
    assert.ok(['flash', 'faint', 'roll', 'protect', 'status', 'shiny', 'none'].includes(mod.kind), `kind at ${i} (${mod.kind})`);
    assert.ok(mod.alpha >= 0.4 - 1e-9 && mod.alpha <= 1, `alpha range at ${i} (${mod.alpha})`);
    if (mod.protectCircle) {
      assertAllFiniteNumbers(mod.protectCircle, `protectCircle[${i}]`);
      assert.ok(mod.protectCircle.alpha >= 0.4 - 1e-9 && mod.protectCircle.alpha <= 0.7 + 1e-9, `protect alpha range at ${i}`);
    }
    if (mod.glint !== null) assert.ok(mod.glint >= 0 && mod.glint <= 0.9 + 1e-12, `glint range at ${i}`);
    if (state.status === null || state.status === undefined || !STATUS_KEYS.includes(state.status)) assert.equal(mod.status, null);
    else assert.deepEqual(mod.status, statusRingFor(state.status));
    const id = Math.floor(rnd() * 10);
    assertAllFiniteNumbers({ g: glintAlpha(now, id, { motion, flash: state.flash }) }, `glintAlpha[${i}]`);
  }

  for (let r = 0; r <= 169; r += 0.5) {
    for (const kind of ['mon', 'tail', 'faint', 'boss', 'roll', 'ball', 'bogus']) {
      for (const step of [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5]) {
        const s = shadowFor(r, { step, kind });
        assertAllFiniteNumbers(s, `shadowFor(${r},${kind},${step})`);
        assert.ok(s.rx >= 0 && s.ry >= 0 && s.dx >= 0 && s.dy >= 0 && s.alpha >= 0, `non-negative shadow at r=${r}`);
      }
    }
  }

  for (let S0 = -50; S0 <= 300; S0 += 1.7) assertAllFiniteNumbers({ b: bucketFor(S0) }, `bucketFor(${S0})`);
  for (let r = -10; r <= 200; r += 0.5) {
    for (const [W, H] of [
      [1280, 800],
      [360, 640],
      [0, 0],
      [1, 1],
      [4000, 3000],
      [NaN, 640],
    ]) {
      const z = zFor(r, W, H);
      assertAllFiniteNumbers({ z }, `zFor(${r},${W},${H})`);
      assert.ok(z >= 0.273 - 1e-9 && z <= 1.56 + 1e-9, `zFor range (${z})`);
    }
  }
  for (let i = 0; i < 100; i++) {
    const ax = (rnd() - 0.5) * 2000;
    const ay = (rnd() - 0.5) * 2000;
    const opts = { cx: (rnd() - 0.5) * 200, cy: (rnd() - 0.5) * 200, z: 0.42 + rnd(), W: 1280, H: 800, dpr: 1 + Math.floor(rnd() * 3), sx: rnd() * 10 - 5, sy: rnd() * 10 - 5 };
    const p = snapAnchor(ax, ay, opts);
    assertAllFiniteNumbers(p, `snapAnchor[${i}]`);
    const bad = snapAnchor(rnd() < 0.5 ? NaN : ax, ay, rnd() < 0.5 ? opts : { ...opts, dpr: 0 });
    assertAllFiniteNumbers(bad, `snapAnchorBad[${i}]`);
    assertAllFiniteNumbers({ s: spriteScale(rnd() * 100 - 10, rnd() * 100 - 10, rnd() * 100 - 10) }, `spriteScale[${i}]`);
  }
  for (const key of STATUS_KEYS) {
    const ring = statusRingFor(key);
    assertAllFiniteNumbers(ring, `statusRingFor(${key})`);
  }
});

test('constants match the documented budgets and geometry caps', () => {
  assert.equal(SPR_CACHE_MAX_BYTES, 24 * 1024 * 1024);
  assert.equal(SPR_CACHE_MAX_BYTES, 25165824);
  assert.ok(164 * 164 * 4 * 256 > SPR_CACHE_MAX_BYTES, 'worst-case 256 largest canvases exceed the byte cap, so the byte cap is required');
  assert.equal(SPR_CACHE_MAX, 256);
  assert.equal(SPR_BUILDS_PER_FRAME, 2);
  assert.ok(SPR_FLASH_GAP_MS / 1000 >= 1 / 3);
  assert.equal(SPR_FLASH_GAP_MS, 334);
  assert.equal(SPR_FLASH_MS, 80);
  assert.ok(SPR_FLASH_MS <= 80);
  assert.equal(SPR_FLASH_ALPHA, 0.82);
  assert.equal(SPR_OUTLINE_R <= SPR_PAD, true);
  assert.equal(SPR_RIM_SHIFT[0] <= SPR_PAD && SPR_RIM_SHIFT[1] <= SPR_PAD, true);
  assert.equal(SPR_PAD, 2);
  assert.equal(SPR_ALPHA_CUT, 96);
  assert.equal(SPR_OUTLINE_R, 2);
  assert.equal(SPR_SHADOW_ALPHA, 0.34);
  assert.equal(SPR_SHADOW_ALPHA_TAIL, 0.3);
  assert.equal(SPR_SHADOW_ALPHA_FAINT, 0.2);
  assert.equal(SPR_SHADOW_ALPHA_ROLL, 0.26);
  assert.equal(SPR_SHADOW_ALPHA_BOSS, 0.38);
  assert.equal(SPR_SHADOW_ANCHOR_Y, 0.8);
  assert.equal(SPR_SHADOW_DX, 0.18);
  assert.equal(SPR_SHADOW_DY, 0.3);
  assert.equal(SPR_SHADOW_RX, 0.9);
  assert.equal(SPR_SHADOW_RY, 0.3);
  assert.equal(SPR_SHADOW_STEP_RX, 0.1);
  assert.equal(SPR_SHADOW_STEP_RY, 0.06);
  assert.equal(SPR_SHADOW_STEP_ALPHA, 0.08);
  assert.equal(SPR_SHADOW_ROLL_SCALE, 0.86);
  assert.deepEqual(SPR_SHADOW_BOSS, { rx: 1.06, ry: 1.05 });
  assert.equal(SPR_BALL_R, 12);
  assert.equal(SPR_BALL_BASE_Y, 0.5);
  assert.equal(SPR_GLINT_SIZE, 7);
  assert.deepEqual(SPR_BUCKETS, [32, 64, 96, 128, 160]);
  assert.deepEqual(SPR_BADGE_SIZE, [30, 11]);
  assert.equal(SPR_RING_OWN.rx, 1.2);
  assert.equal(SPR_RING_OWN.ry, 0.48);
  assert.equal(SPR_RING_OWN.creamPx, 2);
  assert.equal(SPR_RING_OWN.inkPx, 4);
  assert.equal(SPR_RING_OWN.alpha, 0.85);
  assert.deepEqual(SPR_PROTECT, { color: '#fff8e8', radius: 1.3, line: 2, base: 0.55, amp: 0.15, rate: 8, static: 0.6 });
  assert.deepEqual(SPR_SHIELD, { color: '#78f8c8', fillAlpha: 0.15, strokeAlpha: 0.85, line: 3, outer: 1.45, inner: 1.3 });
  assert.equal(SPR_SHIELD.outer, 1.45);
  assert.equal(SPR_SHIELD.inner, 1.3);
  assert.deepEqual(SPR_AURA, {
    inner: 0.3,
    outer: 1.8,
    megaSat: '100%',
    megaLight: '65%',
    megaAlpha: 0.55,
    megaStaticHue: 285,
    gmax: 'rgba(248,40,90,0.55)',
    boss: 'rgba(168,96,248,0.55)',
    weatherAlpha: 0.3,
  });
  assert.deepEqual(SPR_HP, { border: '#fff8e8', borderPx: 1.5, track: '#241f3d', heightPx: 5, green: '#58d080', yellow: '#f8d030', red: '#f85838' });
  assert.deepEqual(SPR_NAME_STROKE, { color: '#2b2338', widthPx: 3 });
  assert.deepEqual(SPR_NAME_FILLS, { own: '#f8f8f8', wild: '#f8a0a0', bot: '#f8d8a0', player: '#c8f0c8', npc: '#f8d030', boss: '#d8a8ff', streak: '#f8a030' });

  assert.deepEqual(SPR_BACKDROP_L, {
    grass: 0.5152,
    tall: 0.3055,
    water: 0.3094,
    sand: 0.7225,
    path: 0.5917,
    snow: 0.9244,
    ash: 0.0754,
    lava: 0.23,
    cave: 0.0541,
    rock: 0.1658,
    swamp: 0.1207,
    deadgrass: 0.1432,
    ice: 0.7028,
    pave: 0.4828,
    hill: 0.4574,
    mud: 0.1659,
  });
  assert.deepEqual(Object.keys(SPR_BACKDROP_L).sort(), ['ash', 'cave', 'deadgrass', 'grass', 'hill', 'ice', 'lava', 'mud', 'path', 'pave', 'rock', 'sand', 'snow', 'swamp', 'tall', 'water']);
  for (const v of Object.values(SPR_BACKDROP_L)) assert.ok(v > 0 && v < 1);

  assert.equal(SPR_OUTLINE_OFFSETS.length, 21);
  const seen = new Set(SPR_OUTLINE_OFFSETS.map(([dx, dy]) => `${dx},${dy}`));
  assert.equal(seen.size, 21, 'outline offsets are unique');
  for (const [dx, dy] of SPR_OUTLINE_OFFSETS) {
    assert.ok(Number.isInteger(dx) && Number.isInteger(dy) && Math.abs(dx) <= 2 && Math.abs(dy) <= 2);
    assert.equal(Math.abs(dx) === 2 && Math.abs(dy) === 2, false, `corner ${dx},${dy} excluded`);
  }
  for (const corner of [
    [-2, -2],
    [2, -2],
    [-2, 2],
    [2, 2],
  ])
    assert.equal(seen.has(corner.join(',')), false, `corner ${corner} excluded`);
  assert.equal(seen.has('0,0'), true);
  assert.equal(seen.size, 25 - 4);
});

test('static: sprite-style.js is DOM-free, import-free and never sizes a canvas from the DPR', () => {
  const src = readRepo('public/js/sprite-style.js');
  for (const forbidden of ['document.', 'window.', 'performance.', 'require(', 'import ', 'process.']) {
    assert.equal(src.includes(forbidden), false, `sprite-style.js contains no ${JSON.stringify(forbidden)}`);
  }
  for (const legacy of ['#1b1630', '#1e1836', '#202020']) {
    assert.equal(src.includes(legacy), false, `sprite-style.js contains no legacy literal ${legacy}`);
  }
  assert.equal(src.includes('toSorted'), false, 'sprite-style.js stays ES2022');
  assert.equal(/\.(?:width|height)\s*=\s*[^;]*(?:this\.dpr|devicePixelRatio|dpr)/.test(src), false, 'sprite-style.js never sets a canvas width or height from the DPR');
});

test('static: mons.js sprite hygiene and render.js integration checks (activate when wired)', t => {
  const monsPath = path.join(ROOT, 'public/js/art/mons.js');
  if (!fs.existsSync(monsPath)) {
    t.diagnostic('public/js/art/mons.js not on disk yet; mons hygiene checks will run once it exists');
  } else {
    const mons = fs.readFileSync(monsPath, 'utf8');
    assert.equal(/\.(?:width|height)\s*=\s*[^;]*(?:this\.dpr|devicePixelRatio|dpr)/.test(mons), false, 'mons.js never sizes a canvas from the DPR');
    assert.equal(/\.filter\s*=/.test(mons), false, 'mons.js never assigns ctx.filter');
    assert.equal(mons.includes('shadowBlur'), false, 'mons.js never uses shadowBlur');
    assert.equal(/grayscale\(/.test(mons), false, 'mons.js never calls grayscale()');
    assert.equal(/brightness\(/.test(mons), false, 'mons.js never calls brightness()');
  }

  const renderSrc = readRepo('public/js/render.js');
  const integrated = renderSrc.includes('./sprite-style.js') || renderSrc.includes('sprite-style.js');
  if (!integrated) {
    t.diagnostic('render.js not yet wired to sprite-style.js; integration static checks activate after R3');
    assert.ok(renderSrc.includes('setupCanvas(this.c'), 'legacy render.js still routes through setupCanvas(this.c...');
    return;
  }
  assert.equal(/\.filter\s*=\s*['"`]/.test(renderSrc), false, 'render.js never assigns ctx.filter to a filter string');
  assert.equal(renderSrc.includes('grayscale('), false, 'render.js has no grayscale() filter');
  assert.equal(renderSrc.includes('brightness('), false, 'render.js has no brightness() filter');
  for (const needle of ['prepStats(', 'variant(', 'depthOrder', 'shadowFor', 'modulationFor', 'flashGate', 'snapAnchor']) {
    assert.ok(renderSrc.includes(needle), `integrated render.js uses ${needle}`);
  }
});

// ---------------------------------------------------------------------------
// art/mons.js: pure pixel pipeline, prepared-variant cache, helpers and depth items
// ---------------------------------------------------------------------------

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

function recordingCtx() {
  const ops = [];
  const state = { fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, globalAlpha: 1, font: '', textAlign: 'left', textBaseline: 'alphabetic', lineDash: [] };
  const stack = [];
  const snap = () => ({ ...state, lineDash: state.lineDash.slice() });
  return {
    ops,
    get fillStyle() {
      return state.fillStyle;
    },
    set fillStyle(v) {
      state.fillStyle = v;
    },
    get strokeStyle() {
      return state.strokeStyle;
    },
    set strokeStyle(v) {
      state.strokeStyle = v;
    },
    get lineWidth() {
      return state.lineWidth;
    },
    set lineWidth(v) {
      state.lineWidth = v;
    },
    get globalAlpha() {
      return state.globalAlpha;
    },
    set globalAlpha(v) {
      state.globalAlpha = v;
    },
    get font() {
      return state.font;
    },
    set font(v) {
      state.font = v;
    },
    get textAlign() {
      return state.textAlign;
    },
    set textAlign(v) {
      state.textAlign = v;
    },
    get textBaseline() {
      return state.textBaseline;
    },
    set textBaseline(v) {
      state.textBaseline = v;
    },
    save() {
      stack.push(snap());
      ops.push({ op: 'save' });
    },
    restore() {
      const s = stack.pop();
      if (s) Object.assign(state, s);
      ops.push({ op: 'restore' });
    },
    setLineDash(d) {
      state.lineDash = Array.from(d);
    },
    beginPath() {},
    closePath() {},
    moveTo(...a) {
      ops.push({ op: 'moveTo', args: a, state: snap() });
    },
    lineTo(...a) {
      ops.push({ op: 'lineTo', args: a, state: snap() });
    },
    quadraticCurveTo(...a) {
      ops.push({ op: 'quadraticCurveTo', args: a, state: snap() });
    },
    arc(...a) {
      ops.push({ op: 'arc', args: a, state: snap() });
    },
    ellipse(...a) {
      ops.push({ op: 'ellipse', args: a, state: snap() });
    },
    fill() {
      ops.push({ op: 'fill', state: snap() });
    },
    stroke() {
      ops.push({ op: 'stroke', state: snap() });
    },
    fillRect(...a) {
      ops.push({ op: 'fillRect', args: a, state: snap() });
    },
    fillText(...a) {
      ops.push({ op: 'fillText', args: a, state: snap() });
    },
    strokeText(...a) {
      ops.push({ op: 'strokeText', args: a, state: snap() });
    },
  };
}

function fakeSpriteMk(src = [200, 100, 50, 255], size = 6, opaque = { x: 1, y: 1, w: 4, h: 4 }) {
  const source = new Uint8ClampedArray(size * size * 4);
  for (let y = opaque.y; y < opaque.y + opaque.h; y++)
    for (let x = opaque.x; x < opaque.x + opaque.w; x++) {
      const i = (y * size + x) * 4;
      source[i] = src[0];
      source[i + 1] = src[1];
      source[i + 2] = src[2];
      source[i + 3] = 255;
    }
  let made = 0;
  const mk = (w, h) => {
    const isSource = made++ === 0;
    const canvas = { width: w, height: h, pixels: null, isSource };
    canvas.getContext = () => ({
      imageSmoothingEnabled: true,
      drawImage() {},
      getImageData(x, y, ww, hh) {
        if (canvas.isSource) return { width: ww, height: hh, data: source };
        const out = new Uint8ClampedArray(ww * hh * 4);
        for (let i = 0; i < ww * hh; i++) {
          out[i * 4] = src[0];
          out[i * 4 + 1] = src[1];
          out[i * 4 + 2] = src[2];
          out[i * 4 + 3] = 255;
        }
        return { width: ww, height: hh, data: out };
      },
      createImageData(ww, hh) {
        return { width: ww, height: hh, data: new Uint8ClampedArray(ww * hh * 4) };
      },
      putImageData(img) {
        canvas.pixels = img.data;
      },
    });
    return canvas;
  };
  return { source, size, mk };
}

function pixelOf(canvas, x, y) {
  const W = canvas.width;
  const i = (y * W + x) * 4;
  return [canvas.pixels[i], canvas.pixels[i + 1], canvas.pixels[i + 2], canvas.pixels[i + 3]];
}

test('mons.js pure pixel pipeline: alpha-cut box, 21-offset ink ring, rim sides and flash silhouette', async () => {
  const mons = await import('../public/js/art/mons.js');
  const { source, size } = fakeSpriteMk();
  assert.deepEqual(mons.cleanBoxFromPixels(source, size, size), { x: 1, y: 1, w: 4, h: 4 });
  const mask = mons.maskFromPixels(source, size, size);
  assert.equal(mask.length, 36);
  assert.equal(
    mask.reduce((a, b) => a + b, 0),
    16,
  );
  assert.equal(mons.cleanBoxFromPixels(new Uint8ClampedArray(16), 2, 2), null);
  assert.equal(mons.cleanBoxFromPixels(null, 2, 2), null);

  // Alpha cut at 96: alpha 95 is cut out, 96 is solid.
  const cut = new Uint8ClampedArray(4 * 4);
  cut[3] = 95;
  cut[7] = 96;
  assert.deepEqual(mons.cleanBoxFromPixels(cut, 2, 2), { x: 1, y: 0, w: 1, h: 1 });

  assert.deepEqual(mons.dimsForBox(4, 4, 32), { w: 32, h: 32 });
  assert.deepEqual(mons.dimsForBox(8, 4, 64), { w: 64, h: 32 });
  assert.deepEqual(mons.dimsForBox(96, 72, 160), { w: 160, h: 120 });
  assert.deepEqual(mons.dimsForBox(0, 5, 32), { w: 32, h: 32 });
  assert.deepEqual(mons.dimsForBox(NaN, 5, 999), { w: 160, h: 160 });
  assert.deepEqual(mons.dimsForBox(8, 4, 1), { w: 32, h: 16 });

  // buildInkPixels on the 4x4 opaque crop at bucket 32: padded 36x36.
  const body = new Uint8ClampedArray(32 * 32 * 4);
  for (let i = 0; i < 32 * 32; i++) {
    body[i * 4] = 200;
    body[i * 4 + 1] = 100;
    body[i * 4 + 2] = 50;
    body[i * 4 + 3] = 255;
  }
  const W = 36;
  const inkRgb = [43, 35, 56];
  const inkDarkRgb = [207, 199, 232];

  const light = mons.buildInkPixels(body, 32, 32, { rimSide: 'UL' });
  assert.equal(light.length, W * W * 4);
  // Corners stay empty (chamfered 21-offset ring), side pixels 2 px out are ink.
  assert.deepEqual([...light.slice(0, 4)], [0, 0, 0, 0]);
  assert.deepEqual([...light.slice((1 * W + 1) * 4, (1 * W + 1) * 4 + 4)], [...inkRgb, 255]);
  assert.deepEqual([...light.slice((0 * W + 2) * 4, (0 * W + 2) * 4 + 4)], [...inkRgb, 255]);
  // Interior keeps exact source RGB.
  assert.deepEqual([...light.slice((10 * W + 10) * 4, (10 * W + 10) * 4 + 4)], [200, 100, 50, 255]);
  // UL rim: left column below the top band is rim, right column is not; top rows are rim in both modes.
  assert.notDeepEqual([...light.slice((5 * W + 2) * 4, (5 * W + 2) * 4 + 3)], [200, 100, 50]);
  assert.deepEqual([...light.slice((5 * W + 33) * 4, (5 * W + 33) * 4 + 4)], [200, 100, 50, 255]);
  const rimLight = [...light.slice((2 * W + 2) * 4, (2 * W + 2) * 4 + 3)];
  assert.deepEqual(rimLight, [Math.round(200 * 0.45 + 255 * 0.55), Math.round(100 * 0.45 + 243 * 0.55), Math.round(50 * 0.45 + 196 * 0.55)]);
  // Alpha is strictly 0 or 255 everywhere.
  for (let i = 3; i < light.length; i += 4) assert.ok(light[i] === 0 || light[i] === 255, 'alpha is cut to 0 or 255');

  const ur = mons.buildInkPixels(body, 32, 32, { rimSide: 'UR' });
  assert.deepEqual([...ur.slice((5 * W + 2) * 4, (5 * W + 2) * 4 + 4)], [200, 100, 50, 255]);
  assert.notDeepEqual([...ur.slice((5 * W + 33) * 4, (5 * W + 33) * 4 + 3)], [200, 100, 50]);
  assert.deepEqual([...ur.slice((1 * W + 1) * 4, (1 * W + 1) * 4 + 4)], [...inkRgb, 255]);

  const dark = mons.buildInkPixels(body, 32, 32, { dark: true, rimSide: 'UL' });
  assert.deepEqual([...dark.slice((1 * W + 1) * 4, (1 * W + 1) * 4 + 4)], [...inkDarkRgb, 255]);
  assert.deepEqual([...dark.slice((10 * W + 10) * 4, (10 * W + 10) * 4 + 4)], [200, 100, 50, 255]);
  const rimDark = [...dark.slice((2 * W + 2) * 4, (2 * W + 2) * 4 + 3)];
  assert.deepEqual(rimDark, [Math.round(200 * 0.15 + 255 * 0.85), Math.round(100 * 0.15 + 243 * 0.85), Math.round(50 * 0.15 + 196 * 0.85)]);
  // No indigo ink pixel remains on the dark variant.
  for (let i = 0; i < dark.length; i += 4) assert.notDeepEqual([dark[i], dark[i + 1], dark[i + 2], dark[i + 3]], [...inkRgb, 255]);

  const warm = mons.buildInkPixels(body, 32, 32, { warm: true, rimSide: 'UL' });
  const rimWarm = [...warm.slice((2 * W + 2) * 4, (2 * W + 2) * 4 + 3)];
  assert.deepEqual(rimWarm, [Math.round(200 * 0.22 + 255 * 0.78), Math.round(100 * 0.22 + 224 * 0.78), Math.round(50 * 0.22 + 138 * 0.78)]);
  assert.ok(rimWarm[0] > rimLight[0] && rimWarm[2] < rimLight[2], 'warm rim is redder than the normal rim');

  const faint = mons.buildInkPixels(body, 32, 32, { faint: true, warm: true, dark: true });
  const gray = Math.round(0.2126 * 200 + 0.7152 * 100 + 0.0722 * 50);
  assert.deepEqual([...faint.slice((2 * W + 2) * 4, (2 * W + 2) * 4 + 4)], [gray, gray, gray, 255]);
  assert.deepEqual([...faint.slice((10 * W + 10) * 4, (10 * W + 10) * 4 + 4)], [gray, gray, gray, 255]);
  assert.deepEqual([...faint.slice((1 * W + 1) * 4, (1 * W + 1) * 4 + 4)], [...inkDarkRgb, 255]);

  const flash = mons.buildFlashPixels(body, 32, 32);
  assert.equal(flash.length, W * W * 4);
  assert.deepEqual([...flash.slice((2 * W + 2) * 4, (2 * W + 2) * 4 + 4)], [255, 248, 232, 255]);
  assert.deepEqual([...flash.slice(0, 4)], [0, 0, 0, 0]);
  assert.deepEqual([...flash.slice((1 * W + 1) * 4, (1 * W + 1) * 4 + 4)], [0, 0, 0, 0]);
  for (let i = 3; i < flash.length; i += 4) assert.ok(flash[i] === 0 || flash[i] === 255, 'flash alpha is 0 or 255');

  assert.equal(mons.buildInkPixels(null, 4, 4).length, 0);
  assert.deepEqual([...mons.buildInkPixels(new Uint8ClampedArray(4 * 4 * 4), 4, 4)], new Array(8 * 8 * 4).fill(0));
});

test('mons.js variant keys, dims and prepared-entry cache: hits, build budget and LRU caps', async () => {
  const mons = await import('../public/js/art/mons.js');
  assert.equal(mons.variantKey('a.png', 'ink', { bucket: 64 }), 'a.png|64|I|UL|C|N|v1');
  assert.equal(mons.variantKey('a.png', 'ink', { bucket: 64, dark: true, rimSide: 'UR', warm: true, faint: true }), 'a.png|64|D|UR|W|G|v1');
  assert.equal(mons.variantKey('a.png', 'flash', { bucket: 96, dark: true }), 'a.png|96|F|v1');
  assert.equal(mons.variantKey(null, 'ink', { bucket: 70 }), '|96|I|UL|C|N|v1');
  assert.equal(mons.canvasBytes(36, 36), 5184);

  const { mk } = fakeSpriteMk();
  const prep = new mons.SpritePrep({ mk });
  const img = { complete: true, naturalWidth: 6, naturalHeight: 6, src: 'fake://a' };
  const entry = prep.prepEntry(img);
  assert.equal(entry.status, 'ready');
  assert.deepEqual(entry.box, { x: 1, y: 1, w: 4, h: 4 });
  assert.equal(entry.mask.length, 36);
  assert.equal(prep.prepEntry(img), entry, 'prepared entry is stable');
  assert.equal(prep.prepEntry({ complete: false, naturalWidth: 0, src: 'fake://pending' }).status, 'pending');
  assert.equal(prep.variant({ complete: false, naturalWidth: 0, src: 'fake://pending' }, 'ink', { bucket: 32 }), null);
  assert.equal(prep.prepEntry({ complete: true, naturalWidth: 0, src: 'fake://empty' }).status, 'broken');
  assert.equal(prep.prepEntry(null).status, 'pending');

  const noCanvas = new mons.SpritePrep({ mk: () => null });
  assert.equal(noCanvas.prepEntry({ complete: true, naturalWidth: 6, naturalHeight: 6, src: 'x' }).status, 'broken');
  assert.equal(noCanvas.variant(img, 'ink', { bucket: 32 }), null);

  // Build once, then hit the same canvas object.
  const a1 = prep.variant(img, 'ink', { bucket: 32, rimSide: 'UL' });
  assert.equal(a1.width, 36);
  assert.equal(a1.height, 36);
  assert.equal(a1.pixels.length, 36 * 36 * 4);
  assert.deepEqual(pixelOf(a1, 0, 0), [0, 0, 0, 0]);
  assert.deepEqual(pixelOf(a1, 1, 1), [43, 35, 56, 255]);
  assert.deepEqual(pixelOf(a1, 10, 10), [200, 100, 50, 255]);
  const a2 = prep.variant(img, 'ink', { bucket: 32, rimSide: 'UL' });
  assert.equal(a2, a1, 'cache hit returns the same canvas');
  assert.equal(prep.stats().builds, 1);
  assert.equal(prep.stats().hits, 1);
  assert.equal(prep.stats().bytes, 5184);

  // Two builds per frame, then the budget blocks a third distinct variant until the next frame.
  const b1 = prep.variant(img, 'ink', { bucket: 32, dark: true });
  assert.ok(b1 && b1 !== a1);
  assert.equal(prep.variant(img, 'ink', { bucket: 32, warm: true }), null, 'third build in the same frame is deferred');
  assert.equal(prep.stats().builds, 2);
  prep.beginFrame();
  const c1 = prep.variant(img, 'ink', { bucket: 32, warm: true });
  assert.ok(c1);
  assert.equal(prep.stats().builds, 3);
  assert.deepEqual(pixelOf(c1, 1, 1), [43, 35, 56, 255]);

  // Flash variant: silhouette in SPR_FLASH, transparent ring.
  prep.beginFrame();
  const f1 = prep.variant(img, 'flash', { bucket: 32 });
  assert.ok(f1);
  assert.deepEqual(pixelOf(f1, 2, 2), [255, 248, 232, 255]);
  assert.deepEqual(pixelOf(f1, 1, 1), [0, 0, 0, 0]);

  // stats() shape and byte accounting.
  const st = prep.stats();
  assert.deepEqual(Object.keys(st).sort(), ['builds', 'bytes', 'hits', 'maxBytes', 'maxVariants', 'prepared', 'variants'].sort());
  assert.equal(st.maxVariants, 256);
  assert.equal(st.maxBytes, 24 * 1024 * 1024);
  let sum = 0;
  for (const v of prep.variants.values()) sum += v.bytes;
  assert.equal(st.bytes, sum);

  // LRU by count and by bytes on a small cache.
  const { mk: mkSmall } = fakeSpriteMk();
  const small = new mons.SpritePrep({ mk: mkSmall, maxVariants: 2 });
  const imgs = ['a', 'b', 'c'].map(s => ({ complete: true, naturalWidth: 6, naturalHeight: 6, src: `fake://${s}` }));
  for (const im of imgs) {
    small.beginFrame();
    assert.ok(small.variant(im, 'ink', { bucket: 32 }));
  }
  assert.equal(small.stats().variants, 2);
  assert.equal(small.variants.has('fake://a|32|I|UL|C|N|v1'), false, 'oldest variant evicted');
  assert.equal(small.variants.has('fake://c|32|I|UL|C|N|v1'), true);
  assert.equal(small.stats().bytes, 2 * 5184);

  const { mk: mkBytes } = fakeSpriteMk();
  const byBytes = new mons.SpritePrep({ mk: mkBytes, maxBytes: 5184 * 2 });
  for (const im of imgs) {
    byBytes.beginFrame();
    assert.ok(byBytes.variant(im, 'ink', { bucket: 32 }));
  }
  assert.equal(byBytes.stats().variants, 2);
  assert.equal(byBytes.stats().bytes, 5184 * 2);
  assert.equal(byBytes.variants.has('fake://a|32|I|UL|C|N|v1'), false, 'byte cap evicts the oldest variant');

  // createPrep factory is equivalent.
  const viaFactory = mons.createPrep({ mk: mkSmall });
  assert.equal(viaFactory instanceof mons.SpritePrep, true);
});

test('mons.js drawing helpers: shadow, status/own rings, glint, protect, shield, badge and HP bar', async () => {
  const mons = await import('../public/js/art/mons.js');
  const p = { x: 100, y: 200, r: 20 };

  const sg = recordingCtx();
  mons.drawGroundShadow(sg, 100, 200, 20, { step: 0 });
  const e = sg.ops.find(o => o.op === 'ellipse');
  assert.ok(e);
  assert.ok(near(e.args[0], 103.6) && near(e.args[1], 222) && near(e.args[2], 18) && near(e.args[3], 6));
  const f = sg.ops.find(o => o.op === 'fill');
  assert.equal(f.state.fillStyle, '#181028');
  assert.ok(near(f.state.globalAlpha, 0.34));

  const bg = recordingCtx();
  mons.drawGroundShadow(bg, 50, 60, 20, { kind: 'ball' });
  const be = bg.ops.find(o => o.op === 'ellipse');
  assert.ok(near(be.args[0], 52.16) && near(be.args[1], 73.2) && near(be.args[2], 10.8) && near(be.args[3], 3.6));

  const sg2 = recordingCtx();
  mons.drawGroundShadow(sg2, 100, 200, 20, { step: 1, kind: 'boss' });
  const be2 = sg2.ops.find(o => o.op === 'ellipse');
  assert.ok(near(be2.args[2], 0.9 * 20 * 0.9 * 1.06) && near(be2.args[3], 0.3 * 20 * 0.94 * 1.05));
  assert.ok(near(sg2.ops.find(o => o.op === 'fill').state.globalAlpha, 0.38));
  assert.equal(sg2.ops[0].op, 'save');
  assert.equal(sg2.ops.at(-1).op, 'restore');

  const ring = recordingCtx();
  mons.drawStatusRing(ring, p, 2, 'poison');
  const rs = ring.ops.find(o => o.op === 'stroke');
  assert.equal(rs.state.strokeStyle, '#7d3781');
  assert.ok(near(rs.state.lineWidth, 1), '2 CSS px at z 2');
  assert.ok(near(rs.state.globalAlpha, 0.9));
  assert.deepEqual(rs.state.lineDash, [3, 1.5]);
  const re = ring.ops.find(o => o.op === 'ellipse');
  assert.ok(near(re.args[0], 103.6) && near(re.args[1], 222) && near(re.args[2], 19.6) && near(re.args[3], 6.8));
  const burn = recordingCtx();
  mons.drawStatusRing(burn, p, 1, 'burn');
  assert.deepEqual(burn.ops.find(o => o.op === 'stroke').state.lineDash, []);
  const none = recordingCtx();
  mons.drawStatusRing(none, p, 1, 'nope');
  assert.equal(none.ops.length, 0);

  const own = recordingCtx();
  mons.drawOwnRing(own, p, 1);
  const strokes = own.ops.filter(o => o.op === 'stroke');
  assert.equal(strokes.length, 2);
  assert.equal(strokes[0].state.strokeStyle, '#2b2338');
  assert.equal(strokes[0].state.lineWidth, 4);
  assert.equal(strokes[1].state.strokeStyle, '#fff8e8');
  assert.equal(strokes[1].state.lineWidth, 2);
  assert.ok(near(strokes[0].state.globalAlpha, 0.85));
  const oe = own.ops.find(o => o.op === 'ellipse');
  assert.ok(near(oe.args[2], 24) && near(oe.args[3], 9.6));

  const gl = recordingCtx();
  mons.drawGlint(gl, p, 1, 0.09, 0);
  const gf = gl.ops.find(o => o.op === 'fill');
  assert.equal(gf.state.fillStyle, '#ffe08a');
  assert.ok(near(gf.state.globalAlpha, 0.9));
  assert.equal(gl.ops.find(o => o.op === 'stroke').state.strokeStyle, '#2b2338');
  const g0 = recordingCtx();
  mons.drawGlint(g0, p, 1, 0, 0);
  assert.equal(g0.ops.length, 0, 'glint is closed outside its 180 ms window');
  const gm = recordingCtx();
  mons.drawGlint(gm, p, 1, 0, 0, { motion: true });
  assert.ok(near(gm.ops.find(o => o.op === 'fill').state.globalAlpha, 0.85));
  const gf2 = recordingCtx();
  mons.drawGlint(gf2, p, 1, 0.09, 0, { flash: true });
  assert.equal(gf2.ops.length, 0, 'flash suppresses the glint');

  const pr = recordingCtx();
  mons.drawProtectRing(pr, p, 2, 0.6);
  const ps = pr.ops.find(o => o.op === 'stroke');
  assert.equal(ps.state.strokeStyle, '#fff8e8');
  assert.ok(near(ps.state.lineWidth, 1) && near(ps.state.globalAlpha, 0.6));
  assert.ok(near(pr.ops.find(o => o.op === 'arc').args[2], 26));

  const sh = recordingCtx();
  mons.drawShieldStar(sh, p, 1, 1.234, { motion: true });
  const mv = sh.ops.find(o => o.op === 'moveTo');
  assert.ok(near(mv.args[0], 100 + 20 * 1.45) && near(mv.args[1], 200), 'rotation frozen at 0 under motion');
  const sh2 = recordingCtx();
  mons.drawShieldStar(sh2, p, 1, 1.234);
  const mv2 = sh2.ops.find(o => o.op === 'moveTo');
  assert.ok(near(mv2.args[0], 100 + 20 * 1.45 * Math.cos(1.234)) && near(mv2.args[1], 200 + 20 * 1.45 * Math.sin(1.234)));
  assert.equal(sh.ops.find(o => o.op === 'stroke').state.lineWidth, 3);

  const bd = recordingCtx();
  mons.drawStatusBadge(bd, p, 1, 'burn', 50, 44, 100);
  const rects = bd.ops.filter(o => o.op === 'fillRect');
  assert.equal(rects.length, 2);
  assert.deepEqual(rects[0].args, [96, 98, 30, 11]);
  assert.equal(rects[0].state.fillStyle, 'rgba(43,35,56,0.92)');
  assert.deepEqual(rects[1].args, [98, 100.5, 3, 6]);
  assert.equal(rects[1].state.fillStyle, '#8e5234');
  const bt = bd.ops.find(o => o.op === 'fillText');
  assert.equal(bt.args[0], 'BRN');
  assert.ok(near(bt.args[1], 103) && near(bt.args[2], 106.5));
  assert.equal(bt.state.fillStyle, '#fff8e8');
  assert.equal(bt.state.font, '8px "Press Start 2P", monospace');
  assert.equal(bt.state.textAlign, 'left');
  assert.equal(bd.ops.at(-1).op, 'restore');
  const bd2 = recordingCtx();
  mons.drawStatusBadge(bd2, p, 2, 'burn', 50, 44, 100);
  assert.deepEqual(bd2.ops.filter(o => o.op === 'fillRect')[0].args, [95, 99, 15, 5.5]);

  const hp = recordingCtx();
  mons.drawHpBar(hp, p, 1, 10, 100, 50, 0.8);
  const hr = hp.ops.filter(o => o.op === 'fillRect');
  assert.equal(hr.length, 3);
  assert.deepEqual(hr[0].args, [8.5, 48.5, 103, 8]);
  assert.equal(hr[0].state.fillStyle, '#fff8e8');
  assert.deepEqual(hr[1].args, [10, 50, 100, 5]);
  assert.equal(hr[1].state.fillStyle, '#241f3d');
  assert.deepEqual(hr[2].args, [10, 50, 80, 5]);
  assert.equal(hr[2].state.fillStyle, '#58d080');
  for (const [ratio, color] of [
    [0.3, '#f8d030'],
    [0.2, '#f85838'],
    [0.1, '#f85838'],
    [0.5, '#f8d030'],
  ]) {
    const g = recordingCtx();
    mons.drawHpBar(g, p, 1, 10, 100, 50, ratio);
    assert.equal(g.ops.filter(o => o.op === 'fillRect')[2].state.fillStyle, color, `ratio ${ratio}`);
  }

  // Every helper is a no-op on a null context and never throws.
  for (const fn of ['drawGroundShadow', 'drawStatusRing', 'drawOwnRing', 'drawGlint', 'drawProtectRing', 'drawShieldStar', 'drawStatusBadge', 'drawHpBar', 'fallbackMon']) {
    assert.doesNotThrow(() => mons[fn](null, p, 1, 'burn', 0, 10, 0, 0.5));
  }
});

test('mons.js depthItems and grassItem: feet sort, tail index mapping and kind tie-break', async () => {
  const mons = await import('../public/js/art/mons.js');
  const trail = Array.from({ length: 10 }, (_, k) => [100 + k, 210 - k]);
  const body = {
    id: 7,
    x: 100,
    y: 200,
    r: 20,
    pf: [
      [1, 0, 0],
      [2, 0, 0],
    ],
  };
  const dead = { id: 8, x: 100, y: 200, r: 20, d: true };
  const other = { id: 3, x: 130, y: 180, r: 12 };
  const items = mons.depthItems([body, dead, other], { tails: new Map([[7, trail]]), tailR: () => 16 });
  assert.equal(items.filter(it => it.p === dead).length, 0, 'dead entities emit no items');
  const tails = items.filter(it => it.kind === -1);
  assert.equal(tails.length, 2);
  assert.deepEqual(
    tails.map(it => [it.i, it.x, it.y, it.r, it.id]).sort((a, b) => a[0] - b[0]),
    [
      [0, 106, 204, 16, 7],
      [1, 103, 207, 16, 7],
    ],
  );
  const bodies = items.filter(it => it.kind === 0);
  assert.equal(bodies.length, 2);
  assert.ok(bodies.some(it => it.p === body && it.x === 100 && it.y === 200 && it.r === 20 && it.id === 7));
  assert.ok(bodies.some(it => it.p === other));
  for (let i = 1; i < items.length; i++) assert.ok(depthOrder(items[i - 1], items[i]) <= 0, 'depthItems output is sorted by depthOrder');

  // Short trail: pieces whose index k < 0 are skipped; object maps are accepted; default tail radius is 0.8 r.
  const short = mons.depthItems([body], { tails: { 7: trail.slice(0, 5) } });
  assert.equal(short.filter(it => it.kind === -1).length, 1);
  assert.equal(short.find(it => it.kind === -1).r, 16);
  assert.equal(mons.depthItems([body]).length, 1, 'no trail map means body items only');
  assert.deepEqual(mons.depthItems(null), []);

  const tie = [
    { y: 0, r: 0, x: 0, id: 1, kind: 1 },
    { y: 0, r: 0, x: 0, id: 1, kind: -1 },
    { y: 0, r: 0, x: 0, id: 1, kind: 0 },
    { y: 0, r: 0, x: 0, id: 2, kind: -1 },
    { y: 0, r: 0, x: 1, id: 0, kind: -1 },
  ];
  const sorted = tie.slice().sort(depthOrder);
  assert.deepEqual(
    sorted.map(it => `${it.x}/${it.id}/${it.kind}`),
    ['0/1/-1', '0/1/0', '0/1/1', '0/2/-1', '1/0/-1'],
  );
  for (const it of tie) assert.equal(depthOrder(it, it), 0);

  const g = mons.grassItem(body);
  assert.equal(g.kind, 1);
  assert.equal(g.p, body);
  assert.equal(mons.grassItem(null), null);
});

test('mons.js integration aliases: monShadow, outlineCanvas, tailSprite and fallbackMon', async () => {
  const mons = await import('../public/js/art/mons.js');
  assert.equal(mons.monShadow, mons.drawGroundShadow);
  const { mk } = fakeSpriteMk();
  const prep = new mons.SpritePrep({ mk });
  const img = { complete: true, naturalWidth: 6, naturalHeight: 6, src: 'fake://alias' };
  const ink = mons.outlineCanvas(prep, img, { bucket: 32 });
  assert.ok(ink);
  assert.equal(mons.outlineCanvas(prep, img, { bucket: 32 }), ink, 'outlineCanvas shares the SpritePrep cache');
  assert.equal(mons.outlineCanvas(null, img), null);
  const faint = mons.tailSprite(prep, img, { bucket: 32, faint: true });
  assert.ok(faint);
  assert.equal(mons.tailSprite(null, img), null);
  assert.notEqual(faint.pixels[0] === 200 && faint.pixels[1] === 100, true, 'faint tail is grayscale');

  const g = recordingCtx();
  mons.fallbackMon(g, 100, 200, 20, { color: '#f08030', code: 'FIR', z: 2 });
  const arcs = g.ops.filter(o => o.op === 'arc');
  assert.equal(arcs.length, 2);
  assert.deepEqual(arcs[0].args.slice(0, 3), [100, 200, 20]);
  const fills = g.ops.filter(o => o.op === 'fill');
  assert.equal(fills[0].state.fillStyle, '#f08030');
  const ringStroke = g.ops.filter(o => o.op === 'stroke')[0];
  assert.equal(ringStroke.state.strokeStyle, '#2b2338');
  assert.equal(ringStroke.state.lineWidth, 1, '2 CSS px ring at z 2');
  const txt = g.ops.find(o => o.op === 'fillText');
  assert.equal(txt.args[0], 'FIR');
  assert.equal(txt.state.fillStyle, '#fff8e8');
  const plain = recordingCtx();
  mons.fallbackMon(plain, 100, 200, 20);
  assert.equal(plain.ops.filter(o => o.op === 'fill')[0].state.fillStyle, '#aaaaaa');
  assert.equal(
    plain.ops.some(o => o.op === 'fillText'),
    false,
  );
  assert.doesNotThrow(() => mons.fallbackMon(null, 100, 200, 20));
});
