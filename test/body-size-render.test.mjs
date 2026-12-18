// Pure render/camera contract tests for normalized body radii (~10.95..56; work-order sketch ~10.97..56):
// geometry helpers from sprite-style.js, height-only bodySize, and static render.js wiring.
// No DOM or browser globals: pure Node ESM.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { bodySize } from '../shared/world/util.js';
import { SPR_BUCKETS, SPR_FEET_Y, bucketFor, depthOrder, shadowFor, snapAnchor, spriteScale, zFor } from '../public/js/sprite-style.js';

const SAMPLE_RADII = Object.freeze([10.97, 11, 12, 15, 17, 19.4, 24, 30, 36.63, 45, 56]);
// Sorted sample radii plus the 0.1/56 inclusive endpoints. 56 is also the largest normalized radius.
const SWEEP_RADII = Object.freeze([0.1, ...SAMPLE_RADII]);
const SHADOW_KINDS = Object.freeze(['mon', 'tail', 'faint', 'boss', 'roll']);
const SHADOW_STEPS = Object.freeze([0, 0.5, 1]);
const SHADOW_FIELDS = Object.freeze(['dx', 'dy', 'rx', 'ry', 'alpha']);
const BOX_DIMS = Object.freeze([32, 64, 96, 128, 160]);

function assertFiniteNumber(value, label) {
  assert.equal(typeof value, 'number', `${label}: expected a number, got ${typeof value}`);
  assert.ok(Number.isFinite(value), `${label}: expected a finite number, got ${value}`);
  assert.ok(!Number.isNaN(value), `${label}: must not be NaN`);
}

function assertNear(actual, expected, eps, label) {
  assertFiniteNumber(actual, label);
  assert.ok(Math.abs(actual - expected) <= eps, `${label}: expected ${expected} ± ${eps}, got ${actual}`);
}

function assertShadowFields(shadow, label) {
  for (const key of SHADOW_FIELDS) {
    assertFiniteNumber(shadow[key], `${label}.${key}`);
  }
}

function readRenderSource() {
  return fs.readFileSync(new URL('../public/js/render.js', import.meta.url), 'utf8');
}

// Static helpers that strip comments and scan balanced parentheses, so an argument containing a
// nested call (e.g. bodySize(pick(pk, 2).h)) cannot hide a second top-level argument.
function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

function bodySizeCallArgs(src) {
  const code = stripComments(src);
  const calls = [];
  const re = /bodySize\s*\(/g;
  let match;
  while ((match = re.exec(code))) {
    const start = match.index + match[0].length;
    let depth = 1;
    let i = start;
    while (i < code.length && depth > 0) {
      const ch = code[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      i++;
    }
    assert.ok(depth === 0, `unbalanced bodySize( call near offset ${match.index} in render.js`);
    calls.push(code.slice(start, i - 1));
  }
  return calls;
}

function topLevelCommas(args) {
  let depth = 0;
  let commas = 0;
  for (const ch of args) {
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    else if (ch === ',' && depth === 0) commas++;
  }
  return commas;
}

test('bodySize(1) and bodySize(1000) probe the normalized [10.95, 56] radius range', () => {
  for (const h of [1, 1000]) {
    const r = bodySize(h);
    assert.ok(Number.isFinite(r), `bodySize(${h}) must be finite (height-only log1p bodySize in shared/world/util.js; old level-dependent code returned NaN without a level), got ${r}`);
    assert.ok(!Number.isNaN(r), `bodySize(${h}) must not be NaN (regression to the old level-dependent bodySize), got ${r}`);
    assert.ok(r > 0, `bodySize(${h}) must be positive, got ${r}`);
    assert.ok(r >= 10.94 && r <= 56.01, `bodySize(${h}) must lie in [10.94, 56.01] (landed ~10.95..56), got ${r}`);
  }
  assert.ok(bodySize(1) < bodySize(1000), `bodySize must preserve height order: bodySize(1)=${bodySize(1)} vs bodySize(1000)=${bodySize(1000)}`);
});

test('zFor stays finite and in [0.42, 1.3] at 800x800 and is monotone non-increasing across normalized radii', () => {
  const W = 800;
  const H = 800;
  const radii = [0.1, ...SAMPLE_RADII, 1000];
  const zooms = [];
  for (const r of radii) {
    const z = zFor(r, W, H);
    assertFiniteNumber(z, `zFor(${r}, ${W}, ${H})`);
    assert.ok(z >= 0.42 && z <= 1.3, `zFor(${r}, ${W}, ${H}) must be within [0.42, 1.3], got ${z}`);
    zooms.push({ r, z });
  }
  for (let i = 1; i < zooms.length; i++) {
    assert.ok(zooms[i].z <= zooms[i - 1].z, `zFor must be non-increasing in radius at 800x800: zFor(${zooms[i - 1].r})=${zooms[i - 1].z}, zFor(${zooms[i].r})=${zooms[i].z}`);
  }
  const unclamped = SAMPLE_RADII.filter(r => r >= 24);
  for (let i = 1; i < unclamped.length; i++) {
    const prev = zFor(unclamped[i - 1], W, H);
    const cur = zFor(unclamped[i], W, H);
    assert.ok(prev > cur, `zFor must strictly decrease for bigger radius where not clamped: r=${unclamped[i - 1]}->${prev}, r=${unclamped[i]}->${cur}`);
  }
  assert.ok(zFor(10.97, W, H) > zFor(56, W, H), `zFor(10.97) must be strictly greater than zFor(56): ${zFor(10.97, W, H)} vs ${zFor(56, W, H)}`);
  const z194 = zFor(19.4, W, H);
  assert.ok(z194 >= 1.25 && z194 <= 1.3, `zFor(19.4, 800, 800) must be in [1.25, 1.3], got ${z194}`);
  const z56 = zFor(56, W, H);
  assert.ok(z56 >= 0.8 && z56 <= 0.95, `zFor(56, 800, 800) must be in [0.8, 0.95], got ${z56}`);
  assertNear(z56, 0.875, 1e-12, 'zFor(56, 800, 800) formula 1.35-(56-18)/80');
});

test('zFor scales with other viewports within [0.273, 1.56], stays monotone and keeps tiny zoom >= giant zoom', () => {
  const viewports = [
    [390, 844],
    [1280, 720],
    [320, 568],
    [2560, 1440],
  ];
  const minZoom = 0.42 * 0.65;
  const maxZoom = 1.3 * 1.2;
  const radii = [...SWEEP_RADII, 1000];
  for (const [W, H] of viewports) {
    let prev = null;
    for (const r of radii) {
      const z = zFor(r, W, H);
      assertFiniteNumber(z, `zFor(${r}, ${W}, ${H})`);
      assert.ok(z > 0, `zFor(${r}, ${W}, ${H}) must be positive, got ${z}`);
      assert.ok(z >= minZoom - 1e-12 && z <= maxZoom + 1e-12, `zFor(${r}, ${W}, ${H}) must lie in [${minZoom}, ${maxZoom}], got ${z}`);
      if (prev !== null) {
        assert.ok(z <= prev.z, `zFor must be non-increasing in radius for viewport ${W}x${H}: r=${prev.r}->${prev.z}, r=${r}->${z}`);
      }
      prev = { r, z };
    }
    assert.ok(zFor(10.97, W, H) >= zFor(56, W, H), `zFor(10.97) must be >= zFor(56) on ${W}x${H}: ${zFor(10.97, W, H)} vs ${zFor(56, W, H)}`);
  }
});

test('zFor defaults non-finite inputs and clamps zero or negative viewport dimensions', () => {
  const defaultZ = zFor(18, 800, 800);
  assertFiniteNumber(defaultZ, 'zFor(18, 800, 800)');
  assert.equal(defaultZ, 1.3, 'zFor(18, 800, 800) must clamp the 1.35 base to 1.3');
  for (const badR of [NaN, Infinity, -Infinity, undefined]) {
    const z = zFor(badR, 800, 800);
    assertFiniteNumber(z, `zFor(${String(badR)}, 800, 800)`);
    assert.equal(z, defaultZ, `non-finite radius ${String(badR)} must default to r=18`);
  }
  for (const bad of [NaN, Infinity, -Infinity, undefined]) {
    assertFiniteNumber(zFor(56, bad, 800), `zFor(56, ${String(bad)}, 800)`);
    assert.equal(zFor(56, bad, 800), zFor(56, 800, 800), `non-finite W ${String(bad)} must default to 800`);
    assertFiniteNumber(zFor(56, 800, bad), `zFor(56, 800, ${String(bad)})`);
    assert.equal(zFor(56, 800, bad), zFor(56, 800, 800), `non-finite H ${String(bad)} must default to 800`);
    assertFiniteNumber(zFor(bad, bad, bad), `zFor(${String(bad)}, ${String(bad)}, ${String(bad)})`);
    assert.equal(zFor(bad, bad, bad), defaultZ, `non-finite r/W/H ${String(bad)} must fall back to 18/800/800`);
  }
  for (const r of [NaN, Infinity, -Infinity, undefined, null, '18']) {
    for (const W of [NaN, Infinity, -Infinity, undefined, 0, -50]) {
      for (const H of [NaN, Infinity, -Infinity, undefined, 0, -50]) {
        const z = zFor(r, W, H);
        assertFiniteNumber(z, `zFor(${String(r)}, ${String(W)}, ${String(H)})`);
        assert.ok(!Number.isNaN(z), `zFor must never return NaN for invalid inputs (${String(r)}, ${String(W)}, ${String(H)})`);
      }
    }
  }
  for (const dim of [0, -1, -50]) {
    for (const r of [0.1, 10.97, 56]) {
      const z = zFor(r, dim, dim);
      assertFiniteNumber(z, `zFor(${r}, ${dim}, ${dim})`);
      assert.ok(z > 0, `zFor(${r}, ${dim}, ${dim}) must stay positive`);
      assertNear(z, zFor(r, 800, 800) * 0.65, 1e-12, `zFor(${r}, ${dim}, ${dim}) must use the 0.65 viewport floor`);
    }
  }
});

test('bucketFor maps normalized-radius target sizes and box scales into SPR_BUCKETS without NaN', () => {
  assert.deepEqual(SPR_BUCKETS, [32, 64, 96, 128, 160]);
  const targets = [];
  for (const r of SWEEP_RADII) {
    for (const multiplier of [2.7, 2.0, 1.5, 5]) targets.push(r * multiplier);
  }
  for (const box of BOX_DIMS) {
    for (const factor of [0.5, 1, 2.6, 2.7, 3]) targets.push(box * factor);
  }
  for (const S0 of targets) {
    const b = bucketFor(S0);
    assertFiniteNumber(b, `bucketFor(${S0})`);
    assert.ok(SPR_BUCKETS.includes(b), `bucketFor(${S0}) must be a member of SPR_BUCKETS [${SPR_BUCKETS}], got ${b}`);
    assert.ok(b >= SPR_BUCKETS[0] && b <= SPR_BUCKETS[SPR_BUCKETS.length - 1], `bucketFor(${S0}) must be within [32, 160], got ${b}`);
  }
  const sorted = targets.slice().sort((a, b) => a - b);
  for (let i = 1; i < sorted.length; i++) {
    const prev = bucketFor(sorted[i - 1]);
    const cur = bucketFor(sorted[i]);
    assert.ok(cur >= prev, `bucketFor must be non-decreasing in S0: S0=${sorted[i - 1]}->${prev}, S0=${sorted[i]}->${cur}`);
  }
  let last = 0;
  for (let i = 1; i <= 5000; i++) {
    const S0 = i / 10;
    const b = bucketFor(S0);
    assertFiniteNumber(b, `bucketFor(${S0})`);
    assert.ok(SPR_BUCKETS.includes(b), `bucketFor(${S0}) must be a member of SPR_BUCKETS, got ${b}`);
    assert.ok(b >= last, `bucketFor dense sweep must be non-decreasing at S0=${S0}: ${b} < ${last}`);
    last = b;
  }
  const edges = [
    [0, 32],
    [-5, 32],
    [-0.5, 32],
    [NaN, 32],
    [Infinity, 32],
    [-Infinity, 32],
    [undefined, 32],
    [99999, 160],
  ];
  for (const [input, expected] of edges) {
    const b = bucketFor(input);
    assertFiniteNumber(b, `bucketFor(${String(input)})`);
    assert.equal(b, expected, `bucketFor(${String(input)}) must be ${expected}, got ${b}`);
  }
  assert.equal(bucketFor(32), 32, 'exact lower bucket edge 32 maps to 32');
  assert.equal(bucketFor(32.1), 64, 'just above 32 maps to 64');
  assert.equal(bucketFor(160), 160, 'exact upper bucket edge 160 maps to 160');
});

test('shadowFor returns finite positive geometry for normalized radii, kinds and steps, strictly increasing with radius', () => {
  for (const kind of SHADOW_KINDS) {
    for (const step of SHADOW_STEPS) {
      let prev = null;
      for (const r of SWEEP_RADII) {
        const shadow = shadowFor(r, { kind, step });
        const label = `shadowFor(${r}, { kind: '${kind}', step: ${step} })`;
        assertShadowFields(shadow, label);
        assert.ok(shadow.rx > 0, `${label}.rx must be > 0, got ${shadow.rx}`);
        assert.ok(shadow.ry > 0, `${label}.ry must be > 0, got ${shadow.ry}`);
        assert.ok(shadow.dy > 0, `${label}.dy must be > 0, got ${shadow.dy}`);
        assert.ok(shadow.dx > 0, `${label}.dx must be > 0, got ${shadow.dx}`);
        assert.ok(shadow.alpha > 0 && shadow.alpha <= 1, `${label}.alpha must be in (0, 1], got ${shadow.alpha}`);
        if (prev) {
          assert.ok(shadow.rx > prev.rx, `${label}.rx must strictly increase with radius: ${shadow.rx} <= ${prev.rx} at r=${r}`);
          assert.ok(shadow.ry > prev.ry, `${label}.ry must strictly increase with radius: ${shadow.ry} <= ${prev.ry} at r=${r}`);
        }
        prev = shadow;
      }
    }
  }
  const tiny = shadowFor(10.97);
  assertShadowFields(tiny, 'shadowFor(10.97)');
  assert.ok(tiny.rx >= 9.8 && tiny.rx <= 10.0, `shadowFor(10.97).rx should be ~9.87, got ${tiny.rx}`);
  assert.ok(tiny.ry >= 3.2 && tiny.ry <= 3.4, `shadowFor(10.97).ry should be ~3.29, got ${tiny.ry}`);
  assertNear(tiny.rx, 0.9 * 10.97, 1e-9, 'shadowFor(10.97).rx formula 0.9r');
  assertNear(tiny.ry, 0.3 * 10.97, 1e-9, 'shadowFor(10.97).ry formula 0.3r');
  const giant = shadowFor(56);
  assertShadowFields(giant, 'shadowFor(56)');
  assert.ok(giant.rx >= 49 && giant.rx <= 52, `shadowFor(56).rx should be ~50.4, got ${giant.rx}`);
  assertNear(giant.rx, 0.9 * 56, 1e-9, 'shadowFor(56).rx formula 0.9r');
  for (const r of SWEEP_RADII) {
    for (const step of SHADOW_STEPS) {
      const tail = shadowFor(r, { kind: 'tail', step });
      assertShadowFields(tail, `tail shadow r=${r} step=${step}`);
      assert.ok(tail.alpha > 0, `tail shadow alpha must be > 0 at r=${r} step=${step}, got ${tail.alpha}`);
    }
  }
});

test('shadowFor keeps ball shadow independent of radius, falls back to mon for unknown kinds and zeroes invalid radii', () => {
  const ballTiny = shadowFor(10.97, { kind: 'ball' });
  const ballGiant = shadowFor(56, { kind: 'ball' });
  assertShadowFields(ballTiny, 'shadowFor(10.97, ball)');
  assert.deepEqual(ballTiny, ballGiant, 'ball shadow geometry must be independent of body radius');
  for (const key of SHADOW_FIELDS) {
    assert.ok(ballTiny[key] > 0, `ball shadow ${key} must be positive, got ${ballTiny[key]}`);
  }
  assert.ok(ballTiny.alpha > 0 && ballTiny.alpha <= 1, `ball shadow alpha must be in (0, 1], got ${ballTiny.alpha}`);
  for (const step of SHADOW_STEPS) {
    assert.deepEqual(shadowFor(10.97, { kind: 'ball', step }), shadowFor(56, { kind: 'ball', step }), `ball shadow must be independent of r at step ${step}`);
  }
  for (const r of [0.1, 10.97, 56, 0, -5, NaN, Infinity, undefined]) {
    const ball = shadowFor(r, { kind: 'ball' });
    assertShadowFields(ball, `ball shadow r=${String(r)}`);
    assert.deepEqual(ball, ballTiny, `ball shadow geometry must ignore r=${String(r)}`);
  }
  for (const r of SWEEP_RADII) {
    for (const step of SHADOW_STEPS) {
      assert.deepEqual(shadowFor(r, { kind: 'unknown', step }), shadowFor(r, { kind: 'mon', step }), `unknown kind must fall back to mon at r=${r} step=${step}`);
    }
    assert.deepEqual(shadowFor(r, { kind: 'unknown' }), shadowFor(r, { kind: 'mon' }), `unknown kind equals mon at r=${r}`);
  }
  for (const kind of SHADOW_KINDS) {
    for (const bad of [0, -5, NaN, Infinity, -Infinity, undefined]) {
      const zero = shadowFor(bad, { kind });
      const label = `shadowFor(${String(bad)}, { kind: '${kind}' })`;
      assert.deepEqual(zero, { dx: 0, dy: 0, rx: 0, ry: 0, alpha: 0 }, `${label} must return all-zero finite fields with alpha 0`);
      for (const key of SHADOW_FIELDS) {
        assert.equal(zero[key], 0, `${label}.${key} must be 0`);
        assert.ok(Number.isFinite(zero[key]), `${label}.${key} must be finite`);
        assert.ok(!Object.is(zero[key], -0), `${label}.${key} must not be -0`);
      }
    }
  }
});

test('shadowFor defaults non-finite steps to 0 and clamps out-of-range steps to [0, 1]', () => {
  for (const r of [0.1, 10.97, 56]) {
    for (const kind of [...SHADOW_KINDS, 'ball']) {
      const base = shadowFor(r, { kind, step: 0 });
      const full = shadowFor(r, { kind, step: 1 });
      for (const badStep of [NaN, Infinity, -Infinity, undefined]) {
        const shadow = shadowFor(r, { kind, step: badStep });
        const label = `shadowFor(${r}, { kind: '${kind}', step: ${String(badStep)} })`;
        assertShadowFields(shadow, label);
        assert.deepEqual(shadow, base, `non-finite step ${String(badStep)} must default to 0 for kind ${kind} r=${r}`);
      }
      for (const high of [1.5, 2, 99]) {
        const shadow = shadowFor(r, { kind, step: high });
        assertShadowFields(shadow, `shadowFor(${r}, { kind: '${kind}', step: ${high} })`);
        assert.deepEqual(shadow, full, `step ${high} must clamp to 1 for kind ${kind} r=${r}`);
      }
      for (const low of [-0.5, -3]) {
        const shadow = shadowFor(r, { kind, step: low });
        assertShadowFields(shadow, `shadowFor(${r}, { kind: '${kind}', step: ${low} })`);
        assert.deepEqual(shadow, base, `step ${low} must clamp to 0 for kind ${kind} r=${r}`);
      }
      for (const mid of [0, 0.25, 0.5, 0.75, 1]) {
        const shadow = shadowFor(r, { kind, step: mid });
        assertShadowFields(shadow, `shadowFor(${r}, { kind: '${kind}', step: ${mid} })`);
        assert.ok(shadow.alpha > 0 && shadow.alpha <= 1, `step ${mid} alpha must stay in (0, 1] for kind ${kind} r=${r}, got ${shadow.alpha}`);
      }
    }
  }
});

test('spriteScale stays finite and positive, is linear in radius and increases with radius', () => {
  const factors = [2.7, 2.6];
  const extraScales = [0.5, 1, 1.4];
  for (const r of SWEEP_RADII) {
    for (const boxW of BOX_DIMS) {
      for (const boxH of BOX_DIMS) {
        for (const factor of factors) {
          for (const sc of extraScales) {
            const label = `spriteScale(${r}, ${boxW}, ${boxH}, ${factor}, ${sc})`;
            const out = spriteScale(r, boxW, boxH, factor, sc);
            assertFiniteNumber(out, label);
            assert.ok(out > 0, `${label} must be > 0, got ${out}`);
            const doubled = spriteScale(2 * r, boxW, boxH, factor, sc);
            assertFiniteNumber(doubled, `spriteScale(${2 * r}, ${boxW}, ${boxH}, ${factor}, ${sc})`);
            const expectedDouble = 2 * out;
            const relErr = Math.abs(doubled - expectedDouble) / Math.abs(expectedDouble);
            assert.ok(
              relErr <= 1e-9,
              `spriteScale must be linear in r: spriteScale(${2 * r}, ${boxW}, ${boxH}, ${factor}, ${sc})=${doubled} vs 2*spriteScale(${r}, ...)=${expectedDouble} (rel err ${relErr})`,
            );
          }
        }
      }
    }
  }
  for (const boxW of BOX_DIMS) {
    for (const boxH of BOX_DIMS) {
      for (const factor of factors) {
        for (const sc of extraScales) {
          let prev = null;
          for (const r of SWEEP_RADII) {
            const out = spriteScale(r, boxW, boxH, factor, sc);
            if (prev !== null) {
              assert.ok(out > prev.value, `spriteScale must increase with r for box ${boxW}x${boxH} factor ${factor} scale ${sc}: r=${r} gave ${out}, previous r=${prev.r} gave ${prev.value}`);
            }
            prev = { r, value: out };
          }
        }
      }
    }
  }
});

test('spriteScale returns 0 (never NaN) for invalid radii, box dimensions, factors or scales', () => {
  const invalid = [
    [0, 80, 64, 2.7, 1],
    [-1, 80, 64, 2.7, 1],
    [NaN, 80, 64, 2.7, 1],
    [Infinity, 80, 64, 2.7, 1],
    [20, 0, 64, 2.7, 1],
    [20, -1, 64, 2.7, 1],
    [20, NaN, 64, 2.7, 1],
    [20, Infinity, 64, 2.7, 1],
    [20, 80, 0, 2.7, 1],
    [20, 80, -1, 2.7, 1],
    [20, 80, NaN, 2.7, 1],
    [20, 80, Infinity, 2.7, 1],
    [20, 80, 64, 0, 1],
    [20, 80, 64, -1, 1],
    [20, 80, 64, NaN, 1],
    [20, 80, 64, 2.7, 0],
    [20, 80, 64, 2.7, -1],
    [20, 80, 64, 2.7, NaN],
  ];
  for (const args of invalid) {
    const label = `spriteScale(${args.map(String).join(', ')})`;
    const out = spriteScale(...args);
    assert.ok(!Number.isNaN(out), `${label} must never return NaN, got ${out}`);
    assert.ok(Number.isFinite(out), `${label} must be finite, got ${out}`);
    assert.equal(out, 0, `${label} must return 0, got ${out}`);
    assert.ok(!Object.is(out, -0), `${label} must not return -0`);
  }
});

test('depthOrder orders normalized radii 10.97..56 by feet with antisymmetry on finite pairs', () => {
  assert.equal(SPR_FEET_Y, 0.85);
  const tiny = { x: 0, y: 100, r: 10.97, id: 1, kind: 'body' };
  const giant = { x: 0, y: 100, r: 56, id: 2, kind: 'body' };
  assert.ok(giant.y + SPR_FEET_Y * giant.r > tiny.y + SPR_FEET_Y * tiny.r, 'giant feet must sit lower than tiny feet at identical y');
  assert.equal(depthOrder(tiny, giant), -1, 'at equal y tiny (higher feet) must sort before giant');
  assert.equal(depthOrder(giant, tiny), 1, 'at equal y giant (lower feet) must sort after tiny');
  assert.equal(depthOrder(tiny, tiny), 0, 'identical tiny object must return 0');
  assert.equal(depthOrder(giant, giant), 0, 'identical giant object must return 0');
  assert.equal(depthOrder({ ...tiny }, { ...tiny }), 0, 'identical fields must return 0');

  const items = [
    tiny,
    giant,
    { x: 0, y: 100, r: 0.1, id: 0, kind: 'body' },
    { x: 0, y: 100, r: 1000, id: 99, kind: 'boss' },
    ...SWEEP_RADII.map((r, i) => ({ x: (i % 3) * 7, y: 20 + i * 6.5, r, id: i + 1, kind: i % 3 === 0 ? 'tail' : i % 3 === 1 ? 'grass' : 'body' })),
    { x: 4, y: 50, r: 24, id: 7, kind: 'body' },
    { x: 4, y: 50, r: 24, id: 8, kind: 'body' },
    { x: 4, y: 50, r: 24, id: 7, kind: 'tail' },
  ];
  const feetOf = v => (Number.isFinite(v?.y) ? v.y : 0) + SPR_FEET_Y * (Number.isFinite(v?.r) ? v.r : 0);
  for (const a of items) {
    for (const b of items) {
      const ab = depthOrder(a, b);
      const ba = depthOrder(b, a);
      const label = `depthOrder(a=${JSON.stringify(a)}, b=${JSON.stringify(b)})`;
      assert.ok(ab === -1 || ab === 0 || ab === 1, `${label} must return -1, 0 or 1, got ${ab}`);
      assert.ok(!Number.isNaN(ab), `${label} must never return NaN`);
      assert.ok(ab === -ba, `${label} must be antisymmetric: ${ab} vs ${ba}`);
      if (a === b) assert.equal(ab, 0, `${label} identical object must return 0`);
      if (feetOf(a) !== feetOf(b)) {
        assert.equal(ab, feetOf(a) < feetOf(b) ? -1 : 1, `${label} must order by finite feet y + 0.85r`);
      }
    }
  }
});

test('depthOrder never returns NaN and reads missing or non-finite fields as 0', () => {
  const tiny = { x: 0, y: 100, r: 10.97, id: 1, kind: 'body' };
  const giant = { x: 0, y: 100, r: 56, id: 2, kind: 'body' };
  const weird = [
    { r: NaN, y: NaN, x: undefined },
    null,
    undefined,
    {},
    { x: Infinity, y: -Infinity, r: Infinity, id: NaN, kind: NaN },
    { x: 'x', y: 'y', r: 'r', id: 'id', kind: 'unknown' },
    tiny,
    giant,
  ];
  for (const a of weird) {
    for (const b of weird) {
      const out = depthOrder(a, b);
      const label = `depthOrder(a=${JSON.stringify(a)}, b=${JSON.stringify(b)})`;
      assert.ok(out === -1 || out === 0 || out === 1, `${label} must return -1, 0 or 1, got ${out}`);
      assert.ok(!Number.isNaN(out), `${label} must never return NaN, got ${out}`);
      assert.ok(Number.isFinite(out), `${label} must be finite, got ${out}`);
    }
  }
  assert.equal(depthOrder(null, null), 0);
  assert.equal(depthOrder(null, {}), 0);
  assert.equal(depthOrder({}, {}), 0);
  assert.equal(depthOrder({ r: NaN, y: NaN, x: undefined }, {}), 0, 'all non-finite or missing fields read as 0');
  assert.equal(depthOrder({ r: NaN, y: NaN, x: undefined }, tiny), -1, 'weird object with 0 feet sorts before tiny whose feet are positive');
  assert.equal(depthOrder(tiny, { r: NaN, y: NaN, x: undefined }), 1, 'tiny with positive feet sorts after weird object with 0 feet');
});

test('snapAnchor stays finite at zoom extremes for radii 10.97 and 56 and zeroes invalid inputs', () => {
  const W = 1280;
  const H = 720;
  const cx = 10;
  const cy = -20;
  const worldCoords = [-5000, -123.45, 0, 17.2, 1000, 4321.5];
  for (const r of [10.97, 56]) {
    const z = zFor(r, W, H);
    assertFiniteNumber(z, `zFor(${r}, ${W}, ${H})`);
    assert.ok(z > 0, `zoom for r=${r} must be positive, got ${z}`);
    for (const dpr of [1, 2, 3]) {
      const opts = { cx, cy, z, W, H, dpr };
      for (const ax of worldCoords) {
        for (const ay of worldCoords) {
          const out = snapAnchor(ax, ay, opts);
          const label = `snapAnchor(${ax}, ${ay}) at r=${r} dpr=${dpr}`;
          assertFiniteNumber(out.x, `${label} x`);
          assertFiniteNumber(out.y, `${label} y`);
          assert.ok(!Number.isNaN(out.x) && !Number.isNaN(out.y), `${label} must not yield NaN`);
        }
      }
      const far = snapAnchor(4321.5, -5000, opts);
      assert.ok(Number.isFinite(far.x) && Number.isFinite(far.y), `far snapAnchor at r=${r} dpr=${dpr} must be finite`);
      assert.ok(far.x !== 0 || far.y !== 0, `far snapAnchor at r=${r} dpr=${dpr} must be non-zero, got (${far.x}, ${far.y})`);
    }
  }
  const validOpts = { cx, cy, z: zFor(10.97, W, H), W, H, dpr: 2 };
  const badCases = [
    [NaN, 10, validOpts],
    [Infinity, 10, validOpts],
    [10, NaN, validOpts],
    [10, -Infinity, validOpts],
    [10, 10, null],
    [10, 10, undefined],
    [10, 10, { ...validOpts, z: NaN }],
    [10, 10, { ...validOpts, z: 0 }],
    [10, 10, { ...validOpts, z: Infinity }],
    [10, 10, { ...validOpts, z: undefined }],
    [10, 10, { ...validOpts, dpr: NaN }],
    [10, 10, { ...validOpts, dpr: 0 }],
    [10, 10, { ...validOpts, dpr: Infinity }],
    [10, 10, { ...validOpts, dpr: undefined }],
  ];
  for (const [ax, ay, opts] of badCases) {
    const out = snapAnchor(ax, ay, opts);
    assert.deepEqual(out, { x: 0, y: 0 }, `snapAnchor(${String(ax)}, ${String(ay)}) with invalid options must return { x: 0, y: 0 }`);
    assertFiniteNumber(out.x, 'invalid snapAnchor x');
    assertFiniteNumber(out.y, 'invalid snapAnchor y');
  }
});

test('tail scale bodySize(h) * 0.8 stays finite and bounded across species heights 1..1000', () => {
  const check = h => {
    const value = bodySize(h) * 0.8;
    assert.ok(Number.isFinite(value), `bodySize(${h}) * 0.8 must be finite (height-only bodySize(h) in shared/world/util.js), got ${value}`);
    assert.ok(!Number.isNaN(value), `bodySize(${h}) * 0.8 must not be NaN (regression to the old level-dependent bodySize), got ${value}`);
    assert.ok(value > 0, `bodySize(${h}) * 0.8 must be positive, got ${value}`);
    assert.ok(value <= 64, `bodySize(${h}) * 0.8 must be <= 64 (max [10, 80] * 0.8), got ${value}`);
    assert.ok(value >= 8 && value <= 64, `bodySize(${h}) * 0.8 must stay within [8, 64], got ${value}`);
  };
  for (let h = 1; h <= 1000; h++) check(h);
  for (const h of [7, 17, 280]) check(h);
  const tiny = bodySize(1) * 0.8;
  assert.ok(Number.isFinite(tiny) && tiny >= 8.5 && tiny <= 9.2, `bodySize(1) * 0.8 must be finite and in [8.5, 9.2] (landed ~8.76 for 10.95 * 0.8; work-order sketch ~8.78), got ${tiny}`);
  const giant = bodySize(1000) * 0.8;
  assert.ok(Number.isFinite(giant) && giant >= 42 && giant <= 48, `bodySize(1000) * 0.8 must be finite and in [42, 48] (landed 44.8 for 56 * 0.8), got ${giant}`);
});

test('render.js calls bodySize with a single height argument and never passes a level', () => {
  const calls = bodySizeCallArgs(readRenderSource());
  assert.ok(calls.length >= 1, 'public/js/render.js must call bodySize at least once (tail helper calls height-only bodySize(pk.h))');
  for (const args of calls) {
    const trimmed = args.trim();
    assert.ok(trimmed.length > 0, `public/js/render.js bodySize call must pass one height argument, found bodySize(${args})`);
    assert.equal(topLevelCommas(args), 0, `public/js/render.js must call bodySize with a single height argument and no level (regression to bodySize(pk.h, 20)), found bodySize(${args})`);
  }
});

test('render.js tail scale helper calls height-only bodySize(pk.h) and multiplies by 0.8', () => {
  const src = readRenderSource();
  assert.match(
    src,
    /bodySize\s*\(\s*(?:pk|this\s*\.\s*d\s*\.\s*pokemon\s*\[[^\]]+\]|[A-Za-z_$][\w$]*)\s*\.\s*h\s*\)\s*\*\s*0\.8/,
    'public/js/render.js tail helper must call height-only bodySize on a pokemon form height and multiply by 0.8, e.g. bodySize(pk.h) * 0.8; if the renderer was refactored intentionally, update this structural check',
  );
});

test('render.js camera target zoom passes the entity body radius to zFor', () => {
  const src = readRenderSource();
  assert.match(
    src,
    /zFor\s*\(\s*[A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*\s*\.\s*r\s*,\s*W\s*,\s*H\s*\)/,
    'public/js/render.js camera target zoom must read the entity body radius via zFor(<entity>.r, W, H), as in zFor(mp.r, W, H); if the renderer was refactored intentionally, update this structural check',
  );
});
