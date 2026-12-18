// Body size from real species height: the formula, level independence, strict ordering, sanitisation and bounds.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { bodySize, BODY_SIZE_RANGE } from '../shared/world/util.js';

// The formula is the source of truth: for sanitized x in [1, 1000],
// bodySize(x) = 10 + 46 * log1p(x / 10) / log1p(100), computed here independently of util.js.
const formula = x => 10 + (46 * Math.log1p(x / 10)) / Math.log1p(100);
const EPS = 1e-6;

// Expected min ~10.95 (Joltik, h=1) and max 56 (Eternamax Eternatus, h=1000).
const ANCHORS = [1, 3, 7, 10, 17, 45, 145, 280, 1000];
const APPROX = new Map([
  [1, 10.95],
  [3, 12.62],
  [7, 15.29],
  [10, 16.91],
  [17, 19.9],
  [45, 26.99],
  [145, 37.32],
  [280, 43.56],
  [1000, 56],
]);
const DEFAULT_SIZE = formula(10); // ~16.908762228289646
const DATA_URL = new URL('../data/game.json', import.meta.url);

test('bodySize matches the log-like formula at the height anchors', () => {
  assert.ok(Math.abs(DEFAULT_SIZE - 16.908762228289646) < 1e-9);
  for (const h of ANCHORS) {
    const actual = bodySize(h);
    const want = formula(h);
    assert.ok(Number.isFinite(actual), `bodySize(${h}) is finite`);
    assert.ok(Math.abs(actual - want) < EPS, `bodySize(${h}) = ${actual}, expected ~${want}`);
    assert.ok(Math.abs(actual - APPROX.get(h)) < 0.01, `bodySize(${h}) = ${actual}, expected ~${APPROX.get(h)}`);
  }
  // The max is exactly 56: log1p(1000 / 10) cancels the denominator.
  assert.ok(Math.abs(bodySize(1000) - 56) < 1e-12, `bodySize(1000) = ${bodySize(1000)}, expected 56`);
  assert.ok(Math.abs(bodySize(1) - 10.949979151140278) < 1e-9);
});

test('bodySize is strictly compressed: equal additive steps gain less at larger heights', () => {
  const gain = h => bodySize(h + 10) - bodySize(h);
  assert.ok(gain(1) > gain(10), 'gain shrinks as height grows');
  assert.ok(gain(10) > gain(100), 'gain shrinks as height grows');
  assert.ok(gain(100) > gain(500), 'gain shrinks as height grows');
  assert.ok(gain(500) > 0, 'still strictly increasing near the cap');
});

test('bodySize does not change with level', () => {
  assert.equal(bodySize(7, 1), bodySize(7, 20));
  assert.equal(bodySize(7, 20), bodySize(7, 100));
  assert.equal(bodySize(7, 100), bodySize(7));
  assert.equal(bodySize(7, 5), bodySize(7));

  const levels = [1, 5, 20, 50, 100, -3, NaN, undefined];
  for (const h of ANCHORS) {
    const base = bodySize(h);
    for (const lvl of levels) {
      assert.equal(bodySize(h, lvl), base, `level ${String(lvl)} changed size at h=${h}`);
    }
    assert.equal(bodySize(h, 5), base, `level 5 changed size at h=${h}`);
  }

  // h=10 across every kind of level value, including junk levels and no second argument.
  const base10 = bodySize(10);
  for (const lvl of [0, 1, 2, 5, 10, 20, 50, 100, -10, NaN, Infinity, -Infinity, undefined, null, '100']) {
    assert.equal(bodySize(10, lvl), base10, `level ${String(lvl)} changed size at h=10`);
  }
  assert.equal(base10, bodySize(10, 1));
});

test('bodySize is strictly increasing over every integer height from 1 to 1000', () => {
  let prev = bodySize(1);
  assert.ok(Number.isFinite(prev) && !Number.isNaN(prev), 'bodySize(1) is a finite number');
  for (let h = 2; h <= 1000; h++) {
    const cur = bodySize(h);
    assert.ok(Number.isFinite(cur) && !Number.isNaN(cur), `bodySize(${h}) is finite`);
    assert.ok(cur > prev, `strict monotonicity broken at h=${h}: ${cur} <= ${prev}`);
    prev = cur;
  }
});

test('bodySize is strictly increasing across fractional heights at or above 1', () => {
  for (const [from, to, step] of [
    [1, 20, 0.5],
    [1, 2, 0.001],
    [990, 1000, 0.25],
  ]) {
    let prevH = from;
    let prev = bodySize(from);
    for (let i = 1; prevH + step * i <= to + 1e-9; i++) {
      const h = from + step * i;
      const cur = bodySize(h);
      assert.ok(Number.isFinite(cur), `bodySize(${h}) is finite`);
      assert.ok(cur > prev, `strict monotonicity broken at h=${h}: ${cur} <= ${prev} (prev h=${prevH})`);
      prevH = h;
      prev = cur;
    }
  }
});

test('invalid or non-positive heights default to 10, low values clamps to 1, high values clamp to 1000', () => {
  const invalid = [0, -5, -0, NaN, Infinity, -Infinity, undefined, null, 'abc', '', '12', true, {}];
  for (const h of invalid) {
    const actual = bodySize(h);
    assert.equal(actual, bodySize(10), `bodySize(${String(h)}) should equal bodySize(10)`);
    assert.ok(Math.abs(actual - DEFAULT_SIZE) < EPS, `bodySize(${String(h)}) = ${actual}, expected default ${DEFAULT_SIZE}`);
    assert.notEqual(actual, bodySize(1), `bodySize(${String(h)}) fell back to the minimum instead of the default 10`);
  }

  assert.equal(bodySize(0.5), bodySize(1));
  assert.equal(bodySize(0.999), bodySize(1));
  assert.equal(bodySize(1), bodySize(1));

  for (const h of [1000.001, 1001, 5000, 1e9]) {
    const actual = bodySize(h);
    assert.equal(actual, bodySize(1000), `bodySize(${h}) should clamp to bodySize(1000)`);
    assert.ok(Math.abs(actual - 56) < 1e-12, `bodySize(${h}) = ${actual}, expected 56`);
  }
});

test('size stays bounded: min ~10.95, max 56, ratio ~5.11, and BODY_SIZE_RANGE is frozen and exact', () => {
  const min = bodySize(1);
  const max = bodySize(1000);
  const ratio = max / min;

  assert.ok(min > 10 && min >= 10, `min ${min} must exceed 10`);
  assert.ok(Math.abs(min - 10.95) < 0.01, `min ${min} should be ~10.95`);
  assert.ok(Math.abs(max - 56) < 1e-12, `max ${max} should be 56`);
  assert.ok(max <= 60, `max ${max} must stay under 60`);
  assert.ok(max / min < 6, `max/min ${ratio} must stay under 6`);
  assert.ok(Math.abs(ratio - 5.11) < 0.01, `max/min ${ratio} should be ~5.11`);
  assert.ok(Math.abs(ratio - 56 / formula(1)) < 1e-9);

  assert.ok(Object.isFrozen(BODY_SIZE_RANGE), 'BODY_SIZE_RANGE is frozen');
  assert.deepEqual(BODY_SIZE_RANGE, { min: bodySize(1), max: bodySize(1000), logCap: 1000 });
  assert.deepEqual(Object.keys(BODY_SIZE_RANGE), ['min', 'max', 'logCap']);
  assert.equal(BODY_SIZE_RANGE.min, min);
  assert.equal(BODY_SIZE_RANGE.max, max);
  assert.equal(BODY_SIZE_RANGE.logCap, 1000);
  assert.ok(Math.abs(BODY_SIZE_RANGE.min - formula(1)) < EPS);
  assert.ok(Math.abs(BODY_SIZE_RANGE.max - 56) < 1e-12);
  assert.throws(() => {
    BODY_SIZE_RANGE.min = 0;
  }, TypeError);
});

test('a sorted height set maps to nondecreasing finite sizes within range, strictly increasing for distinct heights, equal for equal heights', () => {
  // Deterministic samples: every integer height 1..1000, 1351 pseudo-random heights in [1, 1000], and explicit duplicates.
  let seed = 0x9e3779b9;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const heights = [];
  for (let h = 1; h <= 1000; h++) heights.push(h);
  for (let i = 0; i < 1351; i++) heights.push(1 + rand() * 999);
  heights.push(1, 1, 7, 7, 10, 10, 145, 145, 1000, 1000);

  const rows = heights.map(h => ({ h, r: bodySize(h) })).sort((a, b) => a.h - b.h);
  for (let i = 0; i < rows.length; i++) {
    const { h, r } = rows[i];
    assert.ok(Number.isFinite(r) && !Number.isNaN(r), `bodySize(${h}) is finite`);
    assert.ok(r >= BODY_SIZE_RANGE.min && r <= BODY_SIZE_RANGE.max, `bodySize(${h}) = ${r} outside [min, max]`);
    assert.ok(Math.abs(r - formula(Math.min(1000, Math.max(1, h)))) < EPS, `bodySize(${h}) = ${r}, expected ~${formula(h)}`);
    if (i > 0) {
      const prev = rows[i - 1];
      if (h === prev.h) assert.equal(r, prev.r, `equal heights must give equal size at h=${h}`);
      else assert.ok(r > prev.r, `distinct heights must strictly increase: h=${prev.h}->${h}, r=${prev.r}->${r}`);
    }
  }
});

test('real data: every species height maps to a finite bounded size, sorted strictly by height', t => {
  if (!fs.existsSync(DATA_URL)) {
    t.skip('data/game.json not present, skipping real-data scan');
    return;
  }
  const d = JSON.parse(fs.readFileSync(DATA_URL, 'utf8'));
  const entries = Object.entries(d.pokemon);
  assert.equal(entries.length, 1351, 'expected all 1351 pokemon forms');

  let minH = Infinity;
  let maxH = -Infinity;
  const rows = [];
  for (const [name, form] of entries) {
    const h = form.h;
    assert.ok(Number.isFinite(h) && h > 0, `${name} has invalid height ${h}`);
    minH = Math.min(minH, h);
    maxH = Math.max(maxH, h);
    const r = bodySize(h);
    assert.ok(Number.isFinite(r) && !Number.isNaN(r), `${name} height ${h} gave non-finite size ${r}`);
    assert.ok(r >= BODY_SIZE_RANGE.min && r <= BODY_SIZE_RANGE.max, `${name} height ${h} size ${r} outside [min, max]`);
    assert.ok(Math.abs(r - formula(Math.min(1000, Math.max(1, h)))) < EPS, `${name} height ${h} size ${r} disagrees with formula`);
    rows.push({ name, h, r });
  }
  assert.equal(minH, 1, 'minimum species height is 1');
  assert.equal(maxH, 1000, 'maximum species height is 1000');

  assert.equal(d.pokemon.joltik.h, 1);
  assert.ok(Math.abs(bodySize(d.pokemon.joltik.h) - 10.95) < 0.01, 'Joltik is ~10.95');
  assert.ok(Math.abs(bodySize(d.pokemon.joltik.h) - formula(1)) < EPS);
  assert.equal(d.pokemon['eternatus-eternamax'].h, 1000);
  assert.ok(Math.abs(bodySize(d.pokemon['eternatus-eternamax'].h) - 56) < 1e-12, 'Eternamax Eternatus is 56');
  assert.equal(d.pokemon.wailord.h, 145);
  assert.ok(Math.abs(bodySize(d.pokemon.wailord.h) - 37.3186) < 0.01, 'Wailord is ~37.3186');
  assert.ok(Math.abs(bodySize(d.pokemon.wailord.h) - formula(145)) < EPS);

  // Sort a copy with a name tie-break so the ordering check does not depend on JSON key order.
  rows.sort((a, b) => a.h - b.h || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (let i = 1; i < rows.length; i++) {
    const prev = rows[i - 1];
    const cur = rows[i];
    if (cur.h === prev.h) assert.equal(cur.r, prev.r, `equal heights ${cur.h} must give exactly equal size (${prev.name}, ${cur.name})`);
    else assert.ok(cur.r > prev.r, `distinct heights must strictly increase: h=${prev.h}->${cur.h}, r=${prev.r}->${cur.r} (${prev.name}, ${cur.name})`);
  }
});
