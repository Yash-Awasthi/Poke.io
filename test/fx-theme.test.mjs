// Pure unit and static contracts for the Stamped Ink FX theme module and its feedback helpers (U1-U11).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FX_TOKENS,
  FX_STROKE,
  FX_SHADOW,
  FX_TEXT,
  FX_FLASH,
  FX_CAPS,
  FX_LIFE,
  FX_LIGHT,
  FX_STATUS,
  TYPE_FX,
  FX_CLASS,
  FX_PULSE_MAX,
  DAMAGE_SLOT_OFFSETS,
  RESIST_MARK,
  contrast,
  luminance,
  fxColors,
  typeCode,
  lifeFor,
  alphaAt,
  easeOutCubic,
  easeOutQuad,
  pulse,
  damageStyle,
  textStyle,
  labelTier,
  particleBudget,
  damageKey,
  damageSlots,
  safeRect,
  fxTier,
  pushCapped,
  damageMarker,
} from '../public/js/fx-theme.js';
import { prefersReducedMotion, hitFlash, shakeAllowed, damageLabel, FLASH, motionPolicy, motionOK, motionMode, nextMotion } from '../public/js/feedback.js';
import { TYPE_COLORS } from '../shared/rules.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const walk = dir => {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walk(full));
    else if (ent.isFile()) out.push(full);
  }
  return out;
};
const approx = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

const GOLD_TAG = text => ({ text, px: 8, fill: FX_TOKENS.level });

const EXPECTED_TYPE_FX = {
  normal: { fill: '#a8a878', core: '#ffffff', deep: false, code: 'N', shape: 'star6' },
  fire: { fill: '#f08030', core: '#f8f8a0', deep: false, code: 'F', shape: 'comet' },
  water: { fill: '#6890f0', core: '#c8e8ff', deep: false, code: 'W', shape: 'disc' },
  electric: { fill: '#f8d030', core: '#ffffff', deep: false, code: 'E', shape: 'bolt' },
  grass: { fill: '#78c850', core: '#c8f8a0', deep: false, code: 'G', shape: 'leaf' },
  ice: { fill: '#98d8d8', core: '#ffffff', deep: false, code: 'I', shape: 'star4' },
  fighting: { fill: '#c03028', core: '#f8c0a0', deep: true, code: 'FT', shape: 'star8' },
  poison: { fill: '#a040a0', core: '#e0a0e0', deep: true, code: 'P', shape: 'blob' },
  ground: { fill: '#e0c068', core: '#f8e8b0', deep: false, code: 'GD', shape: 'pebble' },
  flying: { fill: '#a890f0', core: '#ffffff', deep: false, code: 'FL', shape: 'arcs' },
  psychic: { fill: '#f85888', core: '#ffd0e8', deep: false, code: 'PS', shape: 'rings' },
  bug: { fill: '#a8b820', core: '#e0f080', deep: false, code: 'B', shape: 'beads' },
  rock: { fill: '#b8a038', core: '#e8d8a0', deep: false, code: 'R', shape: 'hex' },
  ghost: { fill: '#705898', core: '#c8a8f8', deep: true, code: 'GH', shape: 'wisp' },
  dragon: { fill: '#7038f8', core: '#c8b0ff', deep: true, code: 'D', shape: 'halves' },
  dark: { fill: '#705848', core: '#a89888', deep: true, code: 'DK', shape: 'crescent' },
  steel: { fill: '#b8b8d0', core: '#ffffff', deep: false, code: 'S', shape: 'star8' },
  fairy: { fill: '#ee99ac', core: '#fff0f8', deep: false, code: 'FA', shape: 'star5' },
};

test('U1 feedback helpers: legacy contract, hitFlash rearm, motion helpers and FLASH values', () => {
  const mm = q => ({ matches: q === '(prefers-reduced-motion: reduce)' });
  assert.equal(prefersReducedMotion(mm), true);
  assert.equal(
    prefersReducedMotion(() => ({ matches: false })),
    false,
  );
  assert.equal(prefersReducedMotion(null), false);
  assert.equal(prefersReducedMotion(undefined), false);

  // hitFlash legacy defaults (flashAge 0, rearm Infinity) keep the existing feedback test contract.
  assert.equal(hitFlash({ motion: false, fl: true, hurtAge: 1 }), true);
  assert.equal(hitFlash({ motion: false, fl: false, hurtAge: 0.079 }), true);
  assert.equal(hitFlash({ motion: false, fl: false, hurtAge: 0.08 }), false);
  assert.equal(hitFlash({ motion: false, fl: false, hurtAge: 1 }), false);
  assert.equal(hitFlash({ motion: true, fl: true, hurtAge: 0 }), false);
  assert.equal(hitFlash({ motion: true, fl: true, hurtAge: 1 }), false);
  assert.equal(hitFlash(), false);

  // 80 ms flash window and 340 ms rearm window.
  assert.equal(hitFlash({ motion: false, fl: true, hurtAge: 1, flashAge: 0.079, rearm: 1 }), true);
  assert.equal(hitFlash({ motion: false, fl: true, hurtAge: 1, flashAge: 0.08, rearm: 1 }), false);
  assert.equal(hitFlash({ motion: false, fl: false, hurtAge: 1, flashAge: 0.05, rearm: 1 }), false);
  assert.equal(hitFlash({ motion: false, fl: true, hurtAge: 1, flashAge: 0.05, rearm: 0.339 }), false);
  assert.equal(hitFlash({ motion: false, fl: true, hurtAge: 1, flashAge: 0.05, rearm: 0.34 }), true);
  assert.equal(hitFlash({ motion: false, fl: false, hurtAge: 0.05, flashAge: 0, rearm: 0.339 }), false);
  assert.equal(hitFlash({ motion: false, fl: false, hurtAge: 0.05, flashAge: 0, rearm: 0.34 }), true);
  assert.equal(hitFlash({ motion: true, fl: true, hurtAge: 0.05, flashAge: 0.01, rearm: 1 }), false);

  // shakeAllowed
  assert.equal(shakeAllowed({ motion: false, shake: true }), true);
  assert.equal(shakeAllowed({ motion: false, shake: false }), false);
  assert.equal(shakeAllowed({ motion: true, shake: true }), false);
  assert.equal(shakeAllowed({ motion: true, shake: false }), false);
  assert.equal(shakeAllowed(), true);

  // Damage label strings: resisted values carry the ASCII-safe '~' suffix; all other outcomes unchanged.
  assert.equal(damageLabel({ v: 12, e: 1 }), '12');
  assert.equal(damageLabel({ v: 24, e: 2 }), '24!');
  assert.equal(damageLabel({ v: 6, e: 0.5 }), '6~');
  assert.equal(damageLabel({ v: 0, e: 0 }), 'No effect');
  assert.equal(damageLabel({ v: 33, e: 2, c: 1 }), '33! CRIT');
  assert.equal(damageLabel({ v: 5, e: 1, cb: 3 }), '5 x3');
  assert.equal(damageLabel({ v: 5, e: 1, cb: 2 }), '5');
  assert.equal(damageLabel({ v: 9, e: 1, c: 1, cb: 4 }), '9 CRIT x4');

  // Shared flash constants (80 ms pulse, 340 ms rearm).
  assert.equal(typeof FLASH, 'object');
  assert.equal(FLASH.ms, 80);
  assert.equal(FLASH.rearmMs, 340);
  assert.equal(FLASH.ms, FX_FLASH.ms);
  assert.equal(FLASH.rearmMs, FX_FLASH.rearmMs);

  // Dataset motion helpers.
  assert.equal(motionOK({ motion: true }), false);
  assert.equal(motionOK({ motion: false }), true);
  assert.equal(motionOK({}), true);
  assert.equal(motionOK(undefined), true);
  assert.equal(motionOK(null), true);
  assert.equal(motionOK(), true);
  assert.equal(motionOK(true), false);
  assert.equal(motionMode({ motion: true }), 'reduce');
  assert.equal(motionMode({ motion: false }), 'full');
  assert.equal(motionMode({}), 'full');
  assert.equal(motionMode(), 'full');
  assert.equal(motionMode(true), 'reduce');

  // nextMotion({ stored, osReduce, toggle }): toggle > stored override > legacy stored motion > OS preference.
  assert.equal(nextMotion(), false);
  assert.equal(nextMotion({}), false);
  assert.equal(nextMotion({ osReduce: true }), true);
  assert.equal(nextMotion({ osReduce: false }), false);
  assert.equal(nextMotion({ stored: { motion: true, motionUser: true }, osReduce: false }), true);
  assert.equal(nextMotion({ stored: { motion: false, motionUser: true }, osReduce: true }), false);
  assert.equal(nextMotion({ stored: { motion: true }, osReduce: false }), true);
  assert.equal(nextMotion({ stored: { motion: false }, osReduce: true }), false);
  assert.equal(nextMotion({ stored: {}, osReduce: true }), true);
  assert.equal(nextMotion({ stored: {}, osReduce: false }), false);
  assert.equal(nextMotion({ stored: null, osReduce: true }), true);
  assert.equal(nextMotion({ stored: { motion: true, motionUser: true }, osReduce: false, toggle: false }), false);
  assert.equal(nextMotion({ stored: { motion: false, motionUser: true }, osReduce: true, toggle: true }), true);
  assert.equal(nextMotion({ toggle: true }), true);
  assert.equal(nextMotion({ toggle: false }), false);
  assert.equal(nextMotion({ stored: { motion: false, motionUser: false }, osReduce: true }), true);
});

test('U2 type palette parity: TYPE_FX keys, fills, cores, deep set, codes, shapes and fallbacks', () => {
  assert.deepEqual(Object.keys(TYPE_FX).sort(), Object.keys(TYPE_COLORS).sort());
  assert.deepEqual(Object.keys(TYPE_FX).sort(), Object.keys(FX_LIGHT).sort());
  assert.deepEqual(Object.keys(TYPE_FX).sort(), Object.keys(EXPECTED_TYPE_FX).sort());
  assert.equal(Object.keys(TYPE_FX).length, 18);
  assert.ok(Object.isFrozen(TYPE_FX));
  assert.ok(Object.isFrozen(FX_LIGHT));
  assert.equal(Object.keys(FX_LIGHT).length, 18);

  const SHAPES = new Set(['star6', 'comet', 'disc', 'bolt', 'leaf', 'star4', 'star8', 'blob', 'pebble', 'arcs', 'rings', 'beads', 'hex', 'wisp', 'halves', 'crescent', 'star5']);
  const deepSet = [];
  const codes = [];
  for (const t of Object.keys(EXPECTED_TYPE_FX)) {
    const e = TYPE_FX[t];
    assert.deepEqual(e, EXPECTED_TYPE_FX[t], t);
    assert.deepEqual(Object.keys(e).sort(), ['code', 'core', 'deep', 'fill', 'shape'], t + ' keys');
    assert.ok(Object.isFrozen(e), t + ' entry frozen');
    assert.equal(e.fill, TYPE_COLORS[t], t + ' fill parity');
    assert.equal(e.core, FX_LIGHT[t], t + ' core parity');
    assert.equal(FX_LIGHT[t], EXPECTED_TYPE_FX[t].core, t + ' FX_LIGHT value');
    assert.equal(typeof e.deep, 'boolean', t + ' deep boolean');
    if (e.deep) deepSet.push(t);
    assert.ok(SHAPES.has(e.shape), t + ' shape family ' + e.shape);
    assert.equal(fxColors(t), e, t + ' fxColors returns entry');
    assert.equal(typeCode(t), e.code, t + ' typeCode');
    codes.push(e.code);
  }
  assert.deepEqual(deepSet.sort(), ['dark', 'dragon', 'fighting', 'ghost', 'poison']);
  assert.equal(new Set(codes).size, 18, 'type codes unique');

  // Unknown, missing and prototype names fall back to normal without throwing.
  for (const bad of [undefined, null, 42, true, {}, [], '', 'Fire', 'FIRE', 'Normal', 'toString', 'constructor', '__proto__', 'hasOwnProperty', 'valueOf', 'nope']) {
    assert.equal(fxColors(bad), TYPE_FX.normal, 'fxColors(' + String(bad) + ')');
    assert.equal(typeCode(bad), 'N', 'typeCode(' + String(bad) + ')');
  }
  assert.equal(fxColors('fire'), TYPE_FX.fire);
  assert.equal(typeCode('fire'), 'F');
  assert.equal(typeCode('fighting'), 'FT');
  assert.equal(typeCode('leech-seed'), 'N');
});

test('U3 damageStyle table and textStyle kinds, tiers, strokes and labelTier boundaries', () => {
  const DMG_CASES = [
    [{ v: 12, e: 1 }, 'normal', '12', FX_TOKENS.white, [], '12'],
    [{ v: 24, e: 2 }, 'super', '24!', FX_TOKENS.super, [], '24!'],
    [{ v: 33, e: 2, c: 1 }, 'super', '33!', FX_TOKENS.super, [GOLD_TAG('CRIT')], '33! CRIT'],
    [{ v: 33, e: 2, c: 1, cb: 4 }, 'super', '33!', FX_TOKENS.super, [GOLD_TAG('CRIT'), GOLD_TAG('x4')], '33! CRIT x4'],
    [{ v: 9, e: 1, c: 1, cb: 4 }, 'crit', '9', FX_TOKENS.white, [GOLD_TAG('CRIT'), GOLD_TAG('x4')], '9 CRIT x4'],
    [{ v: 5, e: 1, cb: 3 }, 'combo', '5', FX_TOKENS.white, [GOLD_TAG('x3')], '5 x3'],
    [{ v: 5, e: 1, cb: 2 }, 'normal', '5', FX_TOKENS.white, [], '5'],
    [{ v: 6, e: 0.5 }, 'resisted', '(6)', FX_TOKENS.resist, [], '(6)'],
    [{ v: 0, e: 0 }, 'immune', 'No effect', FX_TOKENS.resist, [], 'No effect'],
    [{ v: 0, e: 0, c: 1, cb: 4 }, 'immune', 'No effect', FX_TOKENS.resist, [], 'No effect'],
    [{ v: -12, e: 1 }, 'heal', '+12', FX_TOKENS.heal, [], '+12'],
    [{ v: 9999, e: 2, c: 1, cb: 9 }, 'super', '9999!', FX_TOKENS.super, [GOLD_TAG('CRIT'), GOLD_TAG('x9')], '9999! CRIT x9'],
    [{ v: 10, e: 2, cb: 3 }, 'super', '10!', FX_TOKENS.super, [GOLD_TAG('x3')], '10! x3'],
    [{ v: 500, e: 0.25 }, 'resisted', '(500)', FX_TOKENS.resist, [], '(500)'],
    [{ v: -3, e: 0 }, 'heal', '+3', FX_TOKENS.heal, [], '+3'],
    [{}, 'normal', '0', FX_TOKENS.white, [], '0'],
  ];
  for (const [input, outcome, main, fill, tags, display] of DMG_CASES) {
    const ds = damageStyle(input);
    assert.equal(ds.outcome, outcome, JSON.stringify(input));
    assert.equal(ds.tier, 16, JSON.stringify(input));
    assert.equal(ds.main, main, JSON.stringify(input));
    assert.equal(ds.fill, fill, JSON.stringify(input));
    assert.deepEqual(ds.tags, tags, JSON.stringify(input));
    assert.equal(ds.display, display, JSON.stringify(input));
    assert.equal(ds.display, [ds.main, ...ds.tags.map(t => t.text)].join(' '), JSON.stringify(input));
    assert.equal(ds.hold, 0.55, JSON.stringify(input));
    assert.ok(Array.isArray(ds.tags));
    for (const tag of ds.tags) {
      assert.equal(tag.px, 8);
      assert.equal(tag.fill, FX_TOKENS.level);
      assert.equal(tag.fill, '#f8d030');
    }
  }
  // Defaults and invalid inputs stay safe.
  const d0 = damageStyle();
  assert.equal(d0.display, '0');
  assert.equal(d0.outcome, 'normal');
  assert.equal(d0.fill, FX_TOKENS.white);
  assert.equal(damageStyle(null).display, '0');
  const dBad = damageStyle({ v: 'x', e: 'y', c: 0, cb: NaN });
  assert.equal(dBad.outcome, 'normal');
  assert.equal(dBad.display, '0');
  assert.deepEqual(dBad.tags, []);
  assert.equal(damageStyle({ v: 7, e: 2, c: 1, cb: 5 }).outcome, 'super');
  assert.equal(damageStyle({ v: 7, e: 2, c: 1, cb: 5 }).display, '7! CRIT x5');
  // Tags arrays are fresh per call.
  const mutable = damageStyle({ v: 1, e: 1, c: 1 });
  mutable.tags.push({ text: 'MUT', px: 8, fill: '#ffffff' });
  assert.equal(damageStyle({ v: 1, e: 1, c: 1 }).tags.length, 1);

  // textStyle: dmg outcomes.
  let s = textStyle({ k: 'dmg', v: 33, e: 2, c: 1, cb: 4 });
  assert.equal(s.kind, 'dmg');
  assert.equal(s.text, '33! CRIT x4');
  assert.equal(s.main, '33!');
  assert.deepEqual(s.tags, [GOLD_TAG('CRIT'), GOLD_TAG('x4')]);
  assert.equal(s.tier, 16);
  assert.equal(s.px, 16);
  assert.equal(s.fill, FX_TOKENS.super);
  assert.equal(s.hold, 0.55);
  assert.equal(s.holdReduced, 0.65);
  assert.equal(s.rise, 28);
  assert.equal(s.base, 24);
  assert.equal(s.align, 'center');
  assert.deepEqual(s.stroke, { paper: 6, ink: 4 });
  assert.equal(s.icon, null);
  assert.equal(s.outcome, 'super');

  s = textStyle({ k: 'dmg', v: 12, e: 1 });
  assert.equal(s.text, '12');
  assert.equal(s.main, '12');
  assert.deepEqual(s.tags, []);
  assert.equal(s.fill, FX_TOKENS.white);
  assert.equal(s.outcome, 'normal');
  assert.equal(s.tier, 16);
  assert.equal(s.px, 16);

  s = textStyle({ k: 'dmg', v: 6, e: 0.5 });
  assert.equal(s.text, '(6)');
  assert.equal(s.main, '(6)');
  assert.equal(s.outcome, 'resisted');
  assert.equal(s.fill, FX_TOKENS.resist);
  assert.equal(s.tier, 16);
  assert.equal(s.px, 16);

  s = textStyle({ k: 'dmg', v: 0, e: 0 });
  assert.equal(s.text, 'No effect');
  assert.equal(s.outcome, 'immune');
  assert.equal(s.fill, FX_TOKENS.resist);
  assert.equal(s.tier, 16);

  s = textStyle({ k: 'dmg', v: -12, e: 1 });
  assert.equal(s.text, '+12');
  assert.equal(s.outcome, 'heal');
  assert.equal(s.fill, FX_TOKENS.heal);
  assert.equal(s.tier, 16);

  // lvl
  s = textStyle({ k: 'lvl' });
  assert.equal(s.kind, 'lvl');
  assert.equal(s.text, 'Lv UP!');
  assert.equal(s.main, 'Lv UP!');
  assert.deepEqual(s.tags, []);
  assert.equal(s.fill, FX_TOKENS.level);
  assert.equal(s.tier, 16);
  assert.equal(s.px, 16);
  assert.equal(s.hold, 0.55);
  assert.equal(s.holdReduced, 0.65);
  assert.equal(s.rise, 28);
  assert.equal(s.base, 24);
  assert.deepEqual(s.stroke, { paper: 6, ink: 4 });
  assert.equal(s.align, 'center');
  assert.equal(s.icon, null);

  // catch
  s = textStyle({ k: 'catch' });
  assert.equal(s.kind, 'catch');
  assert.equal(s.text, 'Gotcha!');
  assert.equal(s.main, 'Gotcha!');
  assert.deepEqual(s.tags, []);
  assert.equal(s.fill, FX_TOKENS.capture);
  assert.equal(s.tier, 16);
  assert.equal(s.px, 16);
  assert.equal(s.hold, 0.65);
  assert.equal(s.rise, 28);
  assert.equal(s.base, 24);
  assert.deepEqual(s.stroke, { paper: 6, ink: 4 });
  assert.equal(s.icon, null);

  // raid
  s = textStyle({ k: 'raid' });
  assert.equal(s.kind, 'raid');
  assert.equal(s.text, 'RAID CLEAR!');
  assert.equal(s.main, 'RAID CLEAR!');
  assert.deepEqual(s.tags, []);
  assert.equal(s.fill, FX_TOKENS.capture);
  assert.equal(s.tier, 16);
  assert.equal(s.px, 16);
  assert.equal(s.hold, 0.65);
  assert.equal(s.rise, 28);
  assert.equal(s.base, 24);
  assert.deepEqual(s.stroke, { paper: 6, ink: 4 });
  assert.equal(s.icon, null);

  // stat
  s = textStyle({ k: 'stat', up: true });
  assert.equal(s.kind, 'stat');
  assert.equal(s.text, 'UP');
  assert.equal(s.main, 'UP');
  assert.deepEqual(s.tags, []);
  assert.equal(s.fill, FX_TOKENS.buff);
  assert.equal(s.tier, 16);
  assert.equal(s.px, 16);
  assert.equal(s.hold, 0.55);
  assert.equal(s.rise, 28);
  assert.equal(s.base, -24);
  assert.deepEqual(s.stroke, { paper: 6, ink: 4 });
  assert.equal(s.icon, 'up');
  s = textStyle({ k: 'stat', up: false });
  assert.equal(s.text, 'DOWN');
  assert.equal(s.fill, FX_TOKENS.debuff);
  assert.equal(s.icon, 'down');
  assert.equal(s.base, -24);
  assert.equal(s.tier, 16);
  s = textStyle({ k: 'stat' });
  assert.equal(s.text, 'DOWN');
  assert.equal(s.fill, FX_TOKENS.debuff);
  assert.equal(s.icon, 'down');

  // weather
  s = textStyle({ k: 'weather', s: 'Sandstorm', t: 'rock' });
  assert.equal(s.kind, 'weather');
  assert.equal(s.text, 'Sandstorm');
  assert.equal(s.main, 'Sandstorm');
  assert.deepEqual(s.tags, []);
  assert.equal(s.tier, 16);
  assert.equal(s.px, 16);
  assert.equal(s.fill, TYPE_FX.rock.core);
  assert.equal(s.hold, 0.65);
  assert.equal(s.holdReduced, 0.65);
  assert.equal(s.rise, 24);
  assert.equal(s.base, 54);
  assert.equal(s.align, 'center');
  assert.deepEqual(s.stroke, { paper: 6, ink: 4 });
  assert.equal(s.icon, null);
  const longWeather = 'A'.repeat(21);
  s = textStyle({ k: 'weather', s: longWeather, t: 'fire' });
  assert.equal(s.tier, 8);
  assert.equal(s.px, 8);
  assert.equal(s.fill, TYPE_FX.fire.core);
  assert.equal(s.hold, 0.65);
  assert.equal(s.rise, 24);
  assert.equal(s.base, 54);
  assert.equal(s.text, longWeather);
  assert.deepEqual(s.stroke, { paper: 4, ink: 2 });
  s = textStyle({ k: 'weather', s: 'Rain', t: 'unknown' });
  assert.equal(s.fill, TYPE_FX.normal.core);
  assert.equal(s.fill, '#ffffff');
  s = textStyle({ k: 'weather', s: 'Rain' });
  assert.equal(s.fill, TYPE_FX.normal.core);
  assert.equal(textStyle({ k: 'weather' }), null);
  assert.equal(textStyle({ k: 'weather', s: '' }), null);
  assert.equal(textStyle({ k: 'weather', s: 123 }), null);

  // txt
  s = textStyle({ k: 'txt', s: 'hello' });
  assert.equal(s.kind, 'txt');
  assert.equal(s.text, 'hello');
  assert.equal(s.main, 'hello');
  assert.deepEqual(s.tags, []);
  assert.equal(s.fill, FX_TOKENS.white);
  assert.equal(s.tier, 16);
  assert.equal(s.px, 16);
  assert.equal(s.hold, 0.55);
  assert.equal(s.holdReduced, 0.65);
  assert.equal(s.rise, 28);
  assert.equal(s.base, 24);
  assert.equal(s.align, 'center');
  assert.deepEqual(s.stroke, { paper: 6, ink: 4 });
  assert.equal(s.icon, null);
  const twenty = 'x'.repeat(20);
  s = textStyle({ k: 'txt', s: twenty });
  assert.equal(s.tier, 16);
  assert.equal(s.px, 16);
  assert.equal(s.base, 24);
  assert.equal(s.text, twenty);
  assert.deepEqual(s.stroke, { paper: 6, ink: 4 });
  const twentyOne = 'x'.repeat(21);
  s = textStyle({ k: 'txt', s: twentyOne });
  assert.equal(s.tier, 8);
  assert.equal(s.px, 8);
  assert.equal(s.base, 16);
  assert.equal(s.text, twentyOne);
  assert.equal(s.rise, 28);
  assert.equal(s.hold, 0.55);
  assert.deepEqual(s.stroke, { paper: 4, ink: 2 });
  assert.equal(textStyle({ k: 'txt' }), null);
  assert.equal(textStyle({ k: 'txt', s: '' }), null);
  assert.equal(textStyle({ k: 'txt', s: null }), null);
  assert.equal(textStyle({ k: 'txt', s: 12 }), null);

  // Kinds without canvas labels return null.
  assert.equal(textStyle({ k: 'free' }), null);
  assert.equal(textStyle({ k: 'nope' }), null);
  assert.equal(textStyle({ k: 'melee' }), null);
  assert.equal(textStyle({}), null);
  assert.equal(textStyle(), null);
  assert.equal(textStyle(null), null);

  // labelTier boundaries.
  assert.equal(labelTier('x'.repeat(20)), 16);
  assert.equal(labelTier('x'.repeat(21)), 8);
  assert.equal(labelTier(''), 16);
  assert.equal(labelTier(null), 16);
  assert.equal(labelTier(undefined), 16);
  assert.equal(labelTier(12345), 16);
  assert.equal(labelTier('y'.repeat(100)), 8);
});

test('U4 contrast, label tiers, mobile safe-rect widths, status chips and token guardrails', () => {
  // Contrast/luminance helper maths and invalid inputs.
  assert.equal(luminance('#000'), 0);
  assert.equal(luminance('#fff'), 1);
  assert.ok(Math.abs(luminance('#000000')) < 1e-12);
  approx(contrast('#fff', '#000'), 21);
  approx(contrast('#ffffff', '#000000'), 21);
  approx(contrast('#FFF', '#000'), 21);
  approx(contrast('#2b2338', '#2B2338'), 1);
  assert.equal(contrast('nope', '#fff'), 0);
  assert.equal(contrast('#fff', null), 0);
  assert.equal(contrast(undefined, '#fff'), 0);
  assert.equal(contrast('#12345', '#fff'), 0);
  assert.equal(contrast('#ffff', '#000'), 0);
  assert.equal(contrast('#ggg', '#fff'), 0);
  assert.equal(contrast('', ''), 0);
  assert.equal(luminance('bad'), 0);
  assert.equal(luminance(null), 0);
  assert.equal(luminance(123), 0);
  approx(contrast('#a8a878', '#ffffff'), contrast('#ffffff', '#a8a878'));

  const ink = FX_TOKENS.ink;
  assert.equal(ink, '#2b2338');

  // Every label fill vs ink is at least 4.5:1.
  const labelFills = [
    ['white', FX_TOKENS.white],
    ['paper', FX_TOKENS.paper],
    ['level', FX_TOKENS.level],
    ['capture', FX_TOKENS.capture],
    ['resist', FX_TOKENS.resist],
    ['heal', FX_TOKENS.heal],
    ['buff', FX_TOKENS.buff],
    ['debuff', FX_TOKENS.debuff],
    ['super', FX_TOKENS.super],
  ];
  for (const [name, fill] of labelFills) assert.ok(contrast(fill, ink) >= 4.5, name + ' label fill vs ink');
  const spot = { white: 15.0, paper: 13.86, super: 4.79, debuff: 4.89 };
  for (const [name, want] of Object.entries(spot)) {
    const r = contrast(FX_TOKENS[name], ink);
    assert.ok(Math.abs(r - want) <= 0.1, name + ' ratio ' + r + ' vs ' + want + ' +/-0.1');
  }

  // Type fills: light types pass 3:1 vs ink; deep types keep their known fill but carry a >=4.5 core.
  const deep = new Set(['fighting', 'poison', 'ghost', 'dragon', 'dark']);
  for (const [t, e] of Object.entries(TYPE_FX)) {
    const fillRatio = contrast(e.fill, ink);
    const coreRatio = contrast(e.core, ink);
    assert.ok(coreRatio >= 4.5, t + ' core vs ink ' + coreRatio);
    if (deep.has(t)) {
      assert.equal(e.deep, true, t);
      assert.ok(fillRatio < 3.0, t + ' deep fill stays the known failure ' + fillRatio);
    } else {
      assert.equal(e.deep, false, t);
      assert.ok(fillRatio >= 3.0, t + ' fill vs ink ' + fillRatio);
    }
  }

  // 14 terrain colours: the paper+ink rim stays legible on every ground.
  // With the canonical ink #2b2338 and paper #fbf6e4 the tightest rim is CAVE at 3.97 (ASH 4.05, WATER 4.15 via paper),
  // matching design 4.2; the 4.0 target from the legacy-ink audit is arithmetically out of reach for CAVE.
  const TERRAIN = {
    GRASS: '#9cbd84',
    HILL: '#b6b684',
    PATH: '#c8ad8d',
    SAND: '#e0d0b0',
    PAVE: '#bdb9c3',
    SNOW: '#e8edf0',
    ICE: '#b5d5dd',
    ASH: '#908187',
    CAVE: '#8f8174',
    SWAMP: '#869b7c',
    MUD: '#a39277',
    DEADGRASS: '#9b93a6',
    LAVA: '#a84a44',
    WATER: '#527d8c',
  };
  assert.equal(Object.keys(TERRAIN).length, 14);
  for (const [name, t] of Object.entries(TERRAIN)) {
    const best = Math.max(contrast(ink, t), contrast(FX_TOKENS.paper, t));
    assert.ok(best >= 3.9, name + ' rim contrast ' + best);
  }
  assert.ok(contrast(ink, TERRAIN.CAVE) >= 3.9);
  assert.ok(Math.max(contrast(ink, TERRAIN.LAVA), contrast(FX_TOKENS.paper, TERRAIN.LAVA)) >= 4.0);
  assert.ok(Math.max(contrast(ink, TERRAIN.WATER), contrast(FX_TOKENS.paper, TERRAIN.WATER)) >= 4.0);

  // Primary outcomes are T1 16 px; only tags and long auxiliary text use T0 8 px.
  const primary = [
    { k: 'dmg', v: 12, e: 1 },
    { k: 'dmg', v: 24, e: 2 },
    { k: 'dmg', v: 33, e: 2, c: 1, cb: 4 },
    { k: 'dmg', v: 9, e: 1, c: 1, cb: 4 },
    { k: 'dmg', v: 5, e: 1, cb: 3 },
    { k: 'dmg', v: 6, e: 0.5 },
    { k: 'dmg', v: 0, e: 0 },
    { k: 'dmg', v: -12, e: 1 },
    { k: 'lvl' },
    { k: 'catch' },
    { k: 'raid' },
    { k: 'stat', up: true },
    { k: 'stat', up: false },
    { k: 'txt', s: 'x'.repeat(20) },
    { k: 'weather', s: 'y'.repeat(20), t: 'water' },
    { k: 'txt', s: 'short' },
  ];
  for (const input of primary) {
    const s = textStyle(input);
    assert.ok(s, 'textStyle ' + JSON.stringify(input));
    assert.equal(s.tier, 16, JSON.stringify(input));
    assert.equal(s.px, 16, JSON.stringify(input));
    assert.equal(s.holdReduced, 0.65);
    assert.equal(s.align, 'center');
    assert.deepEqual(s.stroke, { paper: 6, ink: 4 });
    for (const tag of s.tags) {
      assert.equal(tag.px, 8);
      assert.equal(tag.fill, FX_TOKENS.level);
    }
  }
  for (const input of [
    { k: 'dmg', v: 10, e: 2, c: 1, cb: 5 },
    { k: 'dmg', v: 9, e: 1, c: 1, cb: 4 },
    { k: 'dmg', v: 5, e: 1, cb: 3 },
  ]) {
    for (const tag of textStyle(input).tags) assert.equal(tag.px, 8);
  }
  for (const input of [
    { k: 'txt', s: 'x'.repeat(21) },
    { k: 'weather', s: 'y'.repeat(21), t: 'water' },
  ]) {
    const s = textStyle(input);
    assert.equal(s.tier, 8);
    assert.equal(s.px, 8);
    assert.deepEqual(s.stroke, { paper: 4, ink: 2 });
  }

  // Monospace-grid width estimate (char advance = px) fits inside the 360x640 safe rect (344 px wide).
  const rect = safeRect(360, 640);
  assert.equal(rect[2] - rect[0], 344);
  const visualWidth = s => {
    let w = String(s.main).length * s.px;
    for (const tag of s.tags) w += FX_TEXT.gap + String(tag.text).length * tag.px;
    return w;
  };
  const longest = ['9999! CRIT x9', 'RAID CLEAR!', 'No effect', '(9999) CRIT x9'];
  const styles = [textStyle({ k: 'dmg', v: 9999, e: 2, c: 1, cb: 9 }), textStyle({ k: 'raid' }), textStyle({ k: 'dmg', v: 0, e: 0 }), textStyle({ k: 'dmg', v: 9999, e: 0.5, c: 1, cb: 9 })];
  assert.deepEqual(
    styles.map(s => s.text),
    longest,
  );
  for (const s of styles) {
    const w = visualWidth(s);
    assert.ok(w > 0 && w <= 344, s.text + ' width ' + w + ' fits the 344 px mobile safe rect');
  }

  // Status chips: 8 entries, exact codes, dot:bg and fg:bg >= 4.5.
  const STATUS_EXPECTED = {
    burn: { code: 'BRN', dot: '#8e5234', bg: '#fbdabf', fg: '#2b2338' },
    poison: { code: 'PSN', dot: '#7d3781', bg: '#e4c8de', fg: '#2b2338' },
    paralysis: { code: 'PAR', dot: '#79661f', bg: '#f4eab1', fg: '#2b2338' },
    sleep: { code: 'SLP', dot: '#5e6376', bg: '#dee1e0', fg: '#2b2338' },
    freeze: { code: 'FRZ', dot: '#466d87', bg: '#d5eef2', fg: '#2b2338' },
    confusion: { code: 'CNF', dot: '#9c4064', bg: '#fdcfd7', fg: '#2b2338' },
    trap: { code: 'TRP', dot: '#6a6658', bg: '#e7e5d3', fg: '#2b2338' },
    'leech-seed': { code: 'SED', dot: '#4e6d43', bg: '#d9eec8', fg: '#2b2338' },
  };
  assert.deepEqual(FX_STATUS, STATUS_EXPECTED);
  assert.equal(Object.keys(FX_STATUS).length, 8);
  assert.ok(Object.isFrozen(FX_STATUS));
  for (const [k, e] of Object.entries(STATUS_EXPECTED)) {
    assert.ok(Object.isFrozen(FX_STATUS[k]), k + ' entry frozen');
    assert.equal(FX_STATUS[k].code, e.code);
    assert.ok(contrast(e.dot, e.bg) >= 4.5, k + ' dot:bg ' + contrast(e.dot, e.bg));
    assert.ok(contrast(e.fg, e.bg) >= 4.5, k + ' fg:bg ' + contrast(e.fg, e.bg));
  }

  // Master token guardrails: ink, no forbidden legacy hexes, no pure-black rgba, exact aliases.
  assert.ok(Object.isFrozen(FX_TOKENS));
  const FORBIDDEN = ['#202020', '#383838', '#e83838'];
  for (const [name, val] of Object.entries(FX_TOKENS)) {
    assert.equal(typeof val, 'string', name);
    for (const bad of FORBIDDEN) assert.ok(!val.toLowerCase().includes(bad), name + ' has forbidden ' + bad);
    assert.ok(!/^rgba?\(\s*0\s*,\s*0\s*,\s*0(?:\s*,|\s*\))/.test(val), name + ' pure black');
  }
  const TOKENS_EXPECTED = {
    ink: '#2b2338',
    paper: '#fbf6e4',
    white: '#ffffff',
    ballRed: '#e83030',
    super: '#f86030',
    resist: '#c8c8c8',
    level: '#f8d030',
    capture: '#f8e030',
    captureRed: '#f85858',
    heal: '#4fc46a',
    healCore: '#d8f8e0',
    buff: '#f8b030',
    debuff: '#6090f8',
    shield: '#78f8c8',
    shieldFill: 'rgba(120,248,200,0.15)',
    danger: '#c4302f',
    dangerHot: '#f83838',
    br: '#c060ff',
    brFill: 'rgba(110,30,160,0.30)',
    brInner: 'rgba(255,255,255,0.70)',
    focus: '#5890f8',
    magic: '#d8a8ff',
    orbExp: '#f8f0a0',
    orbXp: '#c0e8ff',
    orbMega: '#e060e8',
    orbDmax: '#f84060',
    reticle: 'rgba(255,253,246,0.85)',
    orbExpHalo: 'rgba(248,232,120,0.35)',
    orbXpHalo: 'rgba(120,200,248,0.40)',
    orbItemHalo: 'rgba(255,255,255,0.40)',
    playerRing: 'rgba(255,255,255,0.70)',
    ground: '#181028',
    shadow: 'rgba(24,16,40,0.30)',
    ballShadow: 'rgba(24,16,40,0.18)',
    brDot: '#806040',
    crack: '#584020',
  };
  for (const [k, v] of Object.entries(TOKENS_EXPECTED)) assert.equal(FX_TOKENS[k], v, 'FX_TOKENS.' + k);
});

test('U5 particleBudget: per-event clamp, low/motion one-third rule, decor zeroing and invalid input', () => {
  const low = { particles: 'low' };
  const motion = { motion: true };
  const high = { particles: 'high' };

  // High hit: floor(n) clamped to perEvent 24.
  assert.equal(particleBudget(7), 7);
  assert.equal(particleBudget(7, {}), 7);
  assert.equal(particleBudget(7, high), 7);
  assert.equal(particleBudget(1), 1);
  assert.equal(particleBudget(24), 24);
  assert.equal(particleBudget(30), 24);
  assert.equal(particleBudget(40), 24);
  assert.equal(particleBudget(100), 24);
  assert.equal(particleBudget(2.9), 2);
  assert.equal(particleBudget(0.5), 0);
  assert.equal(particleBudget(0), 0);
  assert.equal(particleBudget(7, {}, 'hit'), 7);
  assert.equal(particleBudget(7, undefined, 'hit'), 7);

  // Low hit: ceil(base/3) capped at 8.
  assert.equal(particleBudget(1, low), 1);
  assert.equal(particleBudget(2, low), 1);
  assert.equal(particleBudget(3, low), 1);
  assert.equal(particleBudget(4, low), 2);
  assert.equal(particleBudget(7, low), 3);
  assert.equal(particleBudget(24, low), 8);
  assert.equal(particleBudget(30, low), 8);
  assert.equal(particleBudget(40, low), 8);
  assert.equal(particleBudget(100, low), 8);
  assert.equal(particleBudget(0.5, low), 0);
  assert.equal(particleBudget(0, low), 0);

  // Reduced motion hit: same one-third rule, capped at 8.
  assert.equal(particleBudget(1, motion), 1);
  assert.equal(particleBudget(2, motion), 1);
  assert.equal(particleBudget(3, motion), 1);
  assert.equal(particleBudget(4, motion), 2);
  assert.equal(particleBudget(7, motion), 3);
  assert.equal(particleBudget(24, motion), 8);
  assert.equal(particleBudget(40, motion), 8);
  assert.equal(particleBudget(0, motion), 0);
  assert.equal(particleBudget(24, { motion: true, particles: 'low' }), 8);

  // Decor particles: full/high, one-third in low, zero under reduced motion.
  assert.equal(particleBudget(10, {}, 'decor'), 10);
  assert.equal(particleBudget(10, high, 'decor'), 10);
  assert.equal(particleBudget(10, low, 'decor'), 4);
  assert.equal(particleBudget(10, motion, 'decor'), 0);
  assert.equal(particleBudget(10, { motion: true, particles: 'low' }, 'decor'), 0);
  assert.equal(particleBudget(30, low, 'decor'), 8);
  assert.equal(particleBudget(1, low, 'decor'), 1);
  assert.equal(particleBudget(2, low, 'decor'), 1);
  assert.equal(particleBudget(4, low, 'decor'), 2);
  assert.equal(particleBudget(24, {}, 'decor'), 24);
  assert.equal(particleBudget(25, {}, 'decor'), 24);
  assert.equal(particleBudget(0, {}, 'decor'), 0);

  // Invalid counts, unknown classes and null opts.
  for (const bad of [-1, -0.5, NaN, Infinity, -Infinity, '7', null, undefined, {}, true]) {
    assert.equal(particleBudget(bad), 0, 'hit ' + String(bad));
    assert.equal(particleBudget(bad, {}, 'decor'), 0, 'decor ' + String(bad));
    assert.equal(particleBudget(bad, low), 0, 'low ' + String(bad));
  }
  for (const cls of ['spark', '', null, 'HIT', 'Decor', 'label']) assert.equal(particleBudget(10, {}, cls), 0, 'cls ' + String(cls));
  assert.equal(particleBudget(10, null, 'hit'), 10);
  assert.equal(particleBudget(10, null, 'decor'), 10);
  assert.equal(particleBudget(10, undefined, undefined), 10);
  // Every result is a non-negative integer within the per-event cap.
  for (const n of [0, 1, 2, 3, 4, 5, 7, 12, 18, 20, 22, 24, 25, 30, 100]) {
    for (const opts of [{}, low, high, motion, { motion: true, particles: 'low' }, { shake: false }]) {
      for (const cls of ['hit', 'decor']) {
        const v = particleBudget(n, opts, cls);
        assert.ok(Number.isInteger(v) && v >= 0 && v <= FX_CAPS.perEvent, `${n} ${JSON.stringify(opts)} ${cls} -> ${v}`);
        if (cls === 'decor' && opts.motion) assert.equal(v, 0);
      }
    }
  }
});

test('U6 motion policy matrix, flash constants and pulse cap', () => {
  const columns = [
    [
      'high',
      {},
      {
        flash: true,
        shake: true,
        wobble: true,
        expand: true,
        spin: true,
        bob: true,
        pulse: true,
        hitScale: 1,
        decorScale: 1,
        trailLen: 6,
        partsCap: 1000,
        ambientDrops: 160,
        labelRise: 28,
        labelHold: 0.55,
        labels: true,
      },
    ],
    [
      'low',
      { particles: 'low' },
      {
        flash: true,
        shake: true,
        wobble: true,
        expand: true,
        spin: true,
        bob: true,
        pulse: true,
        hitScale: 1 / 3,
        decorScale: 1 / 3,
        trailLen: 6,
        partsCap: 400,
        ambientDrops: 50,
        labelRise: 28,
        labelHold: 0.55,
        labels: true,
      },
    ],
    [
      'motion',
      { motion: true },
      {
        flash: false,
        shake: false,
        wobble: false,
        expand: false,
        spin: false,
        bob: false,
        pulse: false,
        hitScale: 1 / 3,
        decorScale: 0,
        trailLen: 3,
        partsCap: 400,
        ambientDrops: 0,
        labelRise: 0,
        labelHold: 0.65,
        labels: true,
      },
    ],
    [
      'shake-false',
      { shake: false },
      {
        flash: true,
        shake: false,
        wobble: false,
        expand: true,
        spin: true,
        bob: true,
        pulse: true,
        hitScale: 1,
        decorScale: 1,
        trailLen: 6,
        partsCap: 1000,
        ambientDrops: 160,
        labelRise: 28,
        labelHold: 0.55,
        labels: true,
      },
    ],
  ];
  for (const [name, opts, want] of columns) {
    const got = motionPolicy(opts);
    for (const [key, val] of Object.entries(want)) {
      if (typeof val === 'number' && !Number.isInteger(val)) {
        assert.ok(typeof got[key] === 'number' && Math.abs(got[key] - val) < 1e-9, name + '.' + key + ' = ' + got[key]);
      } else {
        assert.equal(got[key], val, name + '.' + key);
      }
    }
  }
  assert.deepEqual(motionPolicy(), motionPolicy({}));
  assert.deepEqual(motionPolicy(undefined), motionPolicy({}));
  assert.deepEqual(motionPolicy({ particles: 'high', shake: true }), motionPolicy({}));
  const both = motionPolicy({ motion: true, particles: 'low', shake: false });
  for (const key of ['flash', 'shake', 'wobble', 'expand', 'spin', 'bob', 'pulse']) assert.equal(both[key], false, key);
  assert.equal(both.decorScale, 0);
  approx(both.hitScale, 1 / 3);
  assert.equal(both.ambientDrops, 0);
  assert.equal(both.trailLen, 3);
  assert.equal(both.partsCap, 400);
  assert.equal(both.labelRise, 0);
  assert.equal(both.labelHold, 0.65);
  assert.equal(both.labels, true);

  // Flash timing constants.
  assert.deepEqual(FX_FLASH, { ms: 80, rearmMs: 340, rearm: 0.34, alpha: 0.82, color: '#fff8e8' });
  assert.ok(Object.isFrozen(FX_FLASH));

  // Pulses never exceed 2 Hz.
  assert.equal(FX_PULSE_MAX, 2);
  for (const t of [0, 0.05, 0.1, 0.25, 0.37, 0.5, 0.77, 1.3, 2.5, -0.4]) {
    assert.equal(pulse(t, 5), pulse(t, 2));
    assert.equal(pulse(t, 50), pulse(t, 2));
    assert.equal(pulse(t, -5), pulse(t, 2));
    assert.equal(pulse(t, 2), pulse(t, -2));
    assert.ok(pulse(t, 5) >= 0 && pulse(t, 5) <= 1);
  }
  approx(pulse(0.25, 1), 1);
  assert.equal(pulse(0, 1), 0.5);
  assert.equal(pulse(0, 5), 0.5);
  approx(pulse(0.75, 1), 0);
  assert.equal(pulse(0.1, NaN), 0);
  assert.equal(pulse(NaN, 1), 0);
  assert.equal(pulse(Infinity, 1), 0);
  assert.equal(pulse(0.1, Infinity), 0);
  assert.equal(pulse(0.1, -Infinity), 0);
  approx(pulse(0.25), 1, 1e-12);
});

test('U7 fxTier: essential kinds always full, ambient kinds full only near/high/no-motion, unknown off', () => {
  const combos = [];
  for (const near of [true, false]) for (const particles of ['high', 'low']) for (const motion of [false, true]) combos.push({ near, particles, motion });
  assert.equal(combos.length, 8);

  assert.deepEqual(FX_CLASS.essential, Object.keys(FX_LIFE));
  for (const kind of FX_CLASS.essential) {
    for (const c of combos) assert.equal(fxTier({ kind, ...c }), 'full', `${kind} ${JSON.stringify(c)}`);
    assert.equal(fxTier({ kind }), 'full', kind + ' defaults');
  }

  for (const kind of FX_CLASS.ambient) {
    for (const c of combos) {
      const want = c.near === true && c.particles === 'high' && c.motion === false ? 'full' : 'off';
      assert.equal(fxTier({ kind, ...c }), want, `${kind} ${JSON.stringify(c)}`);
    }
    assert.equal(fxTier({ kind }), 'full', kind + ' default is near/high/no-motion');
    assert.equal(fxTier({ kind, particles: 'low' }), 'off');
    assert.equal(fxTier({ kind, motion: true }), 'off');
    assert.equal(fxTier({ kind, near: false }), 'off');
  }

  for (const bad of [
    { kind: 'nope' },
    { kind: 'toString' },
    { kind: '__proto__' },
    { kind: '' },
    { kind: 123 },
    { kind: null },
    {},
    null,
    undefined,
    'dmg',
    42,
    { kind: 'feed' },
    { kind: 'win' },
    { kind: 'proj' },
  ]) {
    assert.equal(fxTier(bad), 'off', JSON.stringify(bad));
  }
});

test('U8 FX_CAPS table, DAMAGE_SLOT_OFFSETS length and pushCapped eviction/validation', () => {
  const CAPS_EXPECTED = {
    shapes: 48,
    priorityShapes: 16,
    labels: 32,
    priorityLabels: 8,
    labelSlots: 6,
    partsHigh: 1000,
    partsLow: 400,
    perEvent: 24,
    emitPerFrame: 240,
    trails: 6,
    trailReduced: 3,
    detailedProj: 24,
    drawnProj: 96,
    detailedZones: 12,
    drawnZones: 64,
    fullOrbs: 48,
    drawnOrbs: 96,
    entities: 48,
    weatherHigh: 160,
    weatherLow: 50,
    nightLights: 20,
    mapEntries: 256,
    backlog: 96,
    dialogQ: 12,
  };
  assert.deepEqual(FX_CAPS, CAPS_EXPECTED);
  assert.deepEqual(Object.keys(FX_CAPS).sort(), Object.keys(CAPS_EXPECTED).sort());
  assert.equal(Object.keys(FX_CAPS).length, 24);
  assert.ok(Object.isFrozen(FX_CAPS));
  for (const [k, v] of Object.entries(FX_CAPS)) {
    assert.ok(Number.isInteger(v) && v > 0, k + ' positive integer');
  }
  assert.ok(FX_CAPS.priorityShapes < FX_CAPS.shapes);
  assert.ok(FX_CAPS.priorityLabels < FX_CAPS.labels);
  assert.ok(FX_CAPS.perEvent <= 24);
  assert.equal(FX_CAPS.labelSlots, DAMAGE_SLOT_OFFSETS.length);
  assert.ok(FX_CAPS.trails > FX_CAPS.trailReduced);
  assert.ok(FX_CAPS.drawnProj > FX_CAPS.detailedProj);
  assert.ok(FX_CAPS.drawnZones > FX_CAPS.detailedZones);
  assert.ok(FX_CAPS.partsHigh > FX_CAPS.partsLow);
  assert.ok(FX_CAPS.weatherHigh > FX_CAPS.weatherLow);

  // pushCapped: cap 3 over 1..5 keeps the newest three in place and returns the same array.
  const list = [];
  for (let i = 1; i <= 5; i++) assert.equal(pushCapped(list, i, 3), list);
  assert.deepEqual(list, [3, 4, 5]);
  assert.equal(pushCapped(list, 6, 3), list);
  assert.deepEqual(list, [4, 5, 6]);
  assert.equal(pushCapped(list, 7, 3), list);
  assert.deepEqual(list, [5, 6, 7]);

  // cap 0 / negative / NaN / Infinity empties the list in place.
  for (const cap of [0, -1, NaN, Infinity, -Infinity, undefined, 'nope']) {
    const l = [1, 2, 3];
    assert.equal(pushCapped(l, 4, cap), l);
    assert.deepEqual(l, [], 'cap ' + String(cap));
  }
  for (const cap of [1, 3.9, '3']) {
    const l = [];
    for (let i = 1; i <= 5; i++) pushCapped(l, i, cap);
    const want = Math.floor(Number(cap));
    assert.deepEqual(
      l,
      Array.from({ length: want }, (_, i) => 5 - want + 1 + i),
      'cap ' + String(cap),
    );
  }
  const one = [];
  pushCapped(one, 'a', 1);
  pushCapped(one, 'b', 1);
  assert.deepEqual(one, ['b']);

  // Rejected items leave the list untouched.
  const guard = [1, 2, 3];
  for (const bad of [null, undefined, NaN, Infinity, -Infinity, { x: NaN }, { x: 1, y: Infinity }, [1, NaN], { a: { b: NaN } }]) {
    if (bad && typeof bad === 'object' && 'a' in bad) continue;
    assert.equal(pushCapped(guard, bad, 3), guard);
    assert.deepEqual(guard, [1, 2, 3], 'rejected ' + String(bad));
  }
  // Nested non-finite numbers are not top-level own numeric fields, so that item is accepted and evicts the oldest.
  assert.equal(pushCapped(guard, { a: { b: NaN } }, 3), guard);
  assert.deepEqual(guard, [2, 3, { a: { b: NaN } }]);
  // Valid non-number items pass.
  const mixed = [];
  for (const ok of ['x', true, false, 0, -1, { v: 1, s: 'ok', b: true }, [1, 2, 3]]) pushCapped(mixed, ok, 10);
  assert.equal(mixed.length, 7);
  assert.equal(mixed[0], 'x');
  assert.equal(mixed[1], true);
  assert.equal(mixed[2], false);
  assert.equal(mixed[3], 0);
  assert.equal(mixed[4], -1);
  assert.deepEqual(mixed[5], { v: 1, s: 'ok', b: true });
  assert.deepEqual(mixed[6], [1, 2, 3]);

  // 10,000 pushes stay bounded and keep the newest entries.
  const big = [];
  for (let i = 1; i <= 10000; i++) pushCapped(big, i, 96);
  assert.equal(big.length, 96);
  assert.equal(big[0], 10000 - 96 + 1);
  assert.equal(big[95], 10000);
  assert.ok(big.every(Number.isFinite));

  // Non-array input is tolerated and returned unchanged.
  assert.equal(pushCapped(null, 1, 3), null);
  assert.equal(pushCapped(undefined, 1, 3), undefined);
  assert.equal(pushCapped('abc', 1, 3), 'abc');
  const obj = { length: 0 };
  assert.equal(pushCapped(obj, 1, 3), obj);
  assert.deepEqual(obj, { length: 0 });
});

test('U9 module hygiene, frozen tables, FX_LIFE/FX_CLASS exact values, shared/server isolation, TYPE_COLORS unchanged', () => {
  const src = read('public/js/fx-theme.js');
  assert.equal(/\bimport\b/.test(src), false, 'fx-theme.js has no import statements');
  assert.equal(/\brequire\s*\(/.test(src), false, 'fx-theme.js has no require() calls');
  assert.equal(/\b(document|window|performance|matchMedia|navigator|requestAnimationFrame)\b/.test(src), false, 'fx-theme.js has no browser globals');
  assert.equal(/\bshadowBlur\b/.test(src), false, 'fx-theme.js has no shadowBlur');
  const lower = src.toLowerCase();
  for (const bad of ['#202020', '#383838', '#e83838']) assert.equal(lower.includes(bad), false, 'forbidden hex ' + bad + ' absent from fx-theme.js');
  assert.equal(/rgba?\(\s*0\s*,\s*0\s*,\s*0\b/.test(src), false, 'no pure-black rgba in fx-theme.js');

  const LIFE_EXPECTED = {
    ball: 0.4,
    free: 0.55,
    catch: 1.6,
    raid: 1.6,
    melee: 0.28,
    aoe: 0.45,
    quake: 0.7,
    self: 0.6,
    shield: 0.4,
    weather: 1.2,
    beam: 0.32,
    strike: 0.5,
    boom: 0.6,
    zone: 0.3,
    pop: 0.3,
    dmg: 0.9,
    ko: 0.9,
    evo: 1.4,
    lvl: 1.2,
    stat: 0.8,
    txt: 1.7,
    form: 1.4,
  };
  assert.deepEqual(FX_LIFE, LIFE_EXPECTED);
  assert.equal(Object.keys(FX_LIFE).length, 22);
  assert.ok(Object.isFrozen(FX_LIFE));

  const CLASS_EXPECTED = {
    priority: ['strike', 'zone', 'shield', 'self', 'catch', 'raid', 'lvl', 'evo', 'form', 'ko'],
    label: ['dmg', 'txt', 'stat', 'weather', 'catch', 'raid', 'lvl'],
    priorityLabel: ['catch', 'raid', 'lvl'],
    dynamicLabel: ['dmg', 'txt', 'stat', 'weather'],
    particleOnly: ['roll', 'rustle', 'splash', 'shake', 'pick'],
    decor: ['roll', 'rustle', 'splash', 'shake', 'pick'],
    essential: Object.keys(LIFE_EXPECTED),
    ambient: ['roll', 'rustle', 'splash', 'shake', 'pick'],
  };
  assert.deepEqual(FX_CLASS, CLASS_EXPECTED);
  assert.ok(Object.isFrozen(FX_CLASS));
  for (const k of Object.keys(CLASS_EXPECTED)) {
    assert.ok(Array.isArray(FX_CLASS[k]), k);
    assert.ok(Object.isFrozen(FX_CLASS[k]), k + ' frozen');
  }
  assert.deepEqual(FX_CLASS.essential, Object.keys(FX_LIFE));

  assert.ok(Object.isFrozen(FX_STROKE));
  for (const k of Object.keys(FX_STROKE)) assert.ok(Object.isFrozen(FX_STROKE[k]), 'FX_STROKE.' + k);
  assert.deepEqual(FX_STROKE, {
    fine: { ink: 4, color: 2, rim: 1 },
    std: { ink: 7, color: 3, rim: 2 },
    bold: { ink: 10, color: 6, rim: 2 },
    text16: { paper: 6, ink: 4, rim: 1 },
    text8: { paper: 4, ink: 2, rim: 1 },
  });

  assert.ok(Object.isFrozen(FX_SHADOW));
  assert.ok(Object.isFrozen(FX_SHADOW.rgb));
  assert.deepEqual(FX_SHADOW, {
    dx: 0.18,
    dy: 1.1,
    color: '#181028',
    rgb: [24, 16, 40],
    alpha: 0.3,
    softAlpha: 0.22,
    ballAlpha: 0.18,
    rx: 0.9,
    ry: 0.3,
    tailRx: 0.8,
    tailRy: 0.3,
  });
  assert.ok(FX_SHADOW.dx > 0 && FX_SHADOW.dy > 0);

  assert.ok(Object.isFrozen(FX_TEXT));
  assert.deepEqual(FX_TEXT, {
    font: '"Press Start 2P", monospace',
    t1: 16,
    t0: 8,
    rise: 28,
    riseReduced: 0,
    baseT1: 24,
    baseT0: 16,
    hold: 0.55,
    holdReduced: 0.65,
    longTxt: 20,
    gap: 4,
    fast: 0.45,
    maxSlots: 6,
    ellipsis: '...',
  });

  // shared/ and server code never reference FX modules.
  const files = [...walk(path.join(ROOT, 'shared')), ...walk(path.join(ROOT, 'server'))];
  const serverFile = path.join(ROOT, 'server.mjs');
  if (fs.existsSync(serverFile)) files.push(serverFile);
  assert.ok(files.length > 0, 'shared/ files found');
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT, file);
    assert.ok(!text.includes('fx-theme'), rel + ' mentions fx-theme');
    assert.ok(!text.includes('art/fx'), rel + ' mentions art/fx');
  }

  // shared/rules.js TYPE_COLORS stays unchanged (18 keys, exact values).
  const TYPE_COLORS_EXPECTED = {
    normal: '#a8a878',
    fire: '#f08030',
    water: '#6890f0',
    electric: '#f8d030',
    grass: '#78c850',
    ice: '#98d8d8',
    fighting: '#c03028',
    poison: '#a040a0',
    ground: '#e0c068',
    flying: '#a890f0',
    psychic: '#f85888',
    bug: '#a8b820',
    rock: '#b8a038',
    ghost: '#705898',
    dragon: '#7038f8',
    dark: '#705848',
    steel: '#b8b8d0',
    fairy: '#ee99ac',
  };
  assert.deepEqual(TYPE_COLORS, TYPE_COLORS_EXPECTED);
  assert.equal(Object.keys(TYPE_COLORS).length, 18);
});

test('U10 lifeFor, alphaAt, eases, pulse, safeRect, damageKey, damageSlots, slot offsets and damageMarker', () => {
  // lifeFor: every FX_LIFE kind plus the txt length formula.
  for (const k of Object.keys(FX_LIFE)) {
    if (k === 'txt') continue;
    assert.equal(lifeFor({ k }), FX_LIFE[k], k);
  }
  assert.equal(lifeFor({ k: 'txt' }), 1.0);
  assert.equal(lifeFor({ k: 'txt', s: '' }), 1.0);
  assert.equal(lifeFor({ k: 'txt', s: 'x'.repeat(1) }), 1.0);
  assert.equal(lifeFor({ k: 'txt', s: 'x'.repeat(12) }), 1.0);
  approx(lifeFor({ k: 'txt', s: 'x'.repeat(13) }), 1.03);
  approx(lifeFor({ k: 'txt', s: 'x'.repeat(20) }), 1.24);
  approx(lifeFor({ k: 'txt', s: 'x'.repeat(40) }), 1.7);
  assert.equal(lifeFor({ k: 'txt', s: 'x'.repeat(40) }), 1.7);
  assert.equal(lifeFor({ k: 'txt', s: 'x'.repeat(100) }), 1.7);
  assert.equal(lifeFor({ k: 'txt', s: 123 }), 1.0);
  approx(lifeFor({ k: 'txt', s: 'x'.repeat(22) }), 1.3);
  approx(lifeFor({ k: 'txt', s: 'x'.repeat(35) }), 1.69);
  for (const bad of [{ k: 'nope' }, { k: 'toString' }, { k: '__proto__' }, { k: 123 }, { k: null }, {}, null, undefined, 'dmg', 42, true, []]) {
    assert.equal(lifeFor(bad), 0, JSON.stringify(bad));
  }

  // alphaAt: holdFade.
  assert.equal(alphaAt(0), 1);
  assert.equal(alphaAt(0.54), 1);
  assert.equal(alphaAt(0.55), 1);
  approx(alphaAt(0.775), 0.5);
  approx(alphaAt(0.775, 0.55), 0.5);
  assert.equal(alphaAt(1), 0);
  assert.equal(alphaAt(1.5), 0);
  assert.equal(alphaAt(-1), 1);
  assert.equal(alphaAt(NaN), 0);
  assert.equal(alphaAt(Infinity), 0);
  assert.equal(alphaAt(-Infinity), 0);
  assert.equal(alphaAt(undefined), 0);
  assert.equal(alphaAt('0.5'), 0);
  assert.equal(alphaAt(null), 0);
  assert.equal(alphaAt(0.5, 0.5), 1);
  approx(alphaAt(0.75, 0.5), 0.5);
  assert.equal(alphaAt(1, 0.5), 0);
  assert.equal(alphaAt(0, 0), 1);
  approx(alphaAt(0.5, 0), 0.5);
  assert.equal(alphaAt(1, 0), 0);
  assert.equal(alphaAt(0.9, 0.9), 1);
  approx(alphaAt(0.95, 0.9), 0.5);
  assert.equal(alphaAt(0.999, 1.5), 1);
  approx(alphaAt(0.9995, 1.5), 0.5);
  assert.equal(alphaAt(1, 1.5), 0);
  approx(alphaAt(0.5, -1), 0.5);
  assert.equal(alphaAt(0.55, NaN), 1);
  approx(alphaAt(0.775, NaN), 0.5);
  approx(alphaAt(0.775, 'x'), 0.5);

  // easeOutCubic / easeOutQuad.
  const eases = [
    [0, 0, 0],
    [0.25, 1 - 0.75 ** 3, 1 - 0.75 ** 2],
    [0.5, 0.875, 0.75],
    [0.75, 1 - 0.25 ** 3, 1 - 0.25 ** 2],
    [1, 1, 1],
    [-1, 0, 0],
    [2, 1, 1],
    [NaN, 0, 0],
    [Infinity, 0, 0],
    [undefined, 0, 0],
    ['0.5', 0, 0],
  ];
  for (const [k, c, q] of eases) {
    approx(easeOutCubic(k), c);
    approx(easeOutQuad(k), q);
  }

  // safeRect: fresh arrays with the documented desktop / chat / mobile values.
  const DESKTOP = [272, 46, 1030, 730];
  const CHAT = [320, 486, 1030, 730];
  const MOBILE = [8, 258, 352, 478];
  assert.deepEqual(safeRect(1280, 800), DESKTOP);
  assert.deepEqual(safeRect(1280, 800, false, false), DESKTOP);
  assert.deepEqual(safeRect(1280, 800, false, true), CHAT);
  assert.deepEqual(safeRect(901, 800), DESKTOP);
  assert.deepEqual(safeRect(901, 800, false, true), CHAT);
  assert.deepEqual(safeRect(360, 640), MOBILE);
  assert.deepEqual(safeRect(360, 640, false, true), MOBILE);
  assert.deepEqual(safeRect(900, 640), MOBILE);
  assert.deepEqual(safeRect(1280, 800, true), MOBILE);
  assert.deepEqual(safeRect(1280, 800, true, true), MOBILE);
  assert.deepEqual(safeRect(1280, 800, false, false), DESKTOP);
  assert.deepEqual(safeRect(), MOBILE);
  const r1 = safeRect(1280, 800);
  const r2 = safeRect(1280, 800);
  assert.notEqual(r1, r2);
  r1[0] = 999;
  assert.deepEqual(safeRect(1280, 800), DESKTOP);

  // damageKey: id wins, else quantised 64 px cells.
  assert.equal(damageKey({ id: 0 }), 'id:0');
  assert.equal(damageKey({ id: 7, x: 100, y: 200 }), 'id:7');
  assert.equal(damageKey({ id: 'abc' }), 'id:abc');
  assert.equal(damageKey({ id: null, x: 64, y: 64 }), 'q:1,1');
  assert.equal(damageKey({ id: undefined, x: 64, y: 64 }), 'q:1,1');
  assert.equal(damageKey(), 'q:0,0');
  assert.equal(damageKey(null), 'q:0,0');
  assert.equal(damageKey({}), 'q:0,0');
  assert.equal(damageKey({ x: 63, y: 63 }), 'q:0,0');
  assert.equal(damageKey({ x: 64, y: 64 }), 'q:1,1');
  assert.equal(damageKey({ x: 127, y: 127 }), 'q:1,1');
  assert.equal(damageKey({ x: 128, y: 0 }), 'q:2,0');
  assert.equal(damageKey({ x: -1, y: -65 }), 'q:-1,-2');
  assert.equal(damageKey({ x: NaN, y: Infinity }), 'q:0,0');
  assert.equal(damageKey({ x: '100', y: null }), 'q:0,0');

  // damageSlots: 0..5 distinct live entries then saturates at 5 (cap - 1).
  const key = 'id:7';
  const live = [];
  assert.equal(damageSlots(live, key), 0);
  for (let n = 1; n <= 5; n++) {
    live.push({ k: 'dmg', id: 7 });
    assert.equal(damageSlots(live, key), n, 'n=' + n);
  }
  live.push({ k: 'dmg', id: 7 });
  assert.equal(damageSlots(live, key), 5);
  live.push({ k: 'dmg', id: 7 });
  live.push({ k: 'dmg', id: 7 });
  assert.equal(damageSlots(live, key), 5);
  // Non-dmg entries, null entries and other keys are ignored.
  const mixed = [null, undefined, { k: 'txt', id: 7 }, { k: 'dmg', id: 8 }, { k: 'dmg', id: 7 }, { k: 'dmg', id: 7 }, { k: 'lvl', id: 7 }];
  assert.equal(damageSlots(mixed, key), 2);
  assert.equal(damageSlots(mixed, 'id:8'), 1);
  assert.equal(damageSlots(mixed, 'id:9'), 0);
  // Quantised matching.
  const qLive = [
    { k: 'dmg', x: 100, y: 100 },
    { k: 'dmg', x: 64, y: 127 },
    { k: 'dmg', x: 200, y: 100 },
  ];
  assert.equal(damageSlots(qLive, 'q:1,1'), 2);
  assert.equal(damageSlots(qLive, 'q:3,1'), 1);
  // Non-array live input never throws.
  for (const bad of [null, undefined, 0, 'dmg', { length: 3 }, new Set()]) assert.equal(damageSlots(bad, key), 0);
  // Custom cap is floored and clamped to [1, FX_CAPS.labelSlots].
  const five = [
    { k: 'dmg', id: 7 },
    { k: 'dmg', id: 7 },
    { k: 'dmg', id: 7 },
  ];
  assert.equal(damageSlots(five, key, 2), 1);
  assert.equal(damageSlots(five, key, 2.9), 1);
  assert.equal(damageSlots(five, key, 3), 2);
  assert.equal(damageSlots(five, key, 100), 3);
  assert.equal(damageSlots(five, key, 0), 0);
  assert.equal(damageSlots(five, key, -5), 0);
  assert.equal(damageSlots(five, key, NaN), 3);
  assert.equal(damageSlots(five, key, '2'), 3);
  const six = [...five, { k: 'dmg', id: 7 }, { k: 'dmg', id: 7 }, { k: 'dmg', id: 7 }];
  assert.equal(damageSlots(six, key), 5);
  assert.equal(damageSlots(six, key, 6), 5);
  assert.equal(damageSlots(six, key, 7), 5);
  assert.equal(damageSlots(six, key, 100), 5);
  assert.equal(damageSlots(six, key, Infinity), 5);

  // Slot offsets and resisted plain-text marker.
  assert.deepEqual(DAMAGE_SLOT_OFFSETS, [
    [0, 0],
    [-18, 10],
    [18, 10],
    [-36, 20],
    [36, 20],
    [0, 30],
  ]);
  assert.ok(Object.isFrozen(DAMAGE_SLOT_OFFSETS));
  for (const pair of DAMAGE_SLOT_OFFSETS) assert.ok(Object.isFrozen(pair));

  assert.equal(RESIST_MARK, '~');
  assert.equal(damageMarker({ e: 0.5 }), '~');
  assert.equal(damageMarker({ e: 0.01 }), '~');
  assert.equal(damageMarker({ e: 0.99, v: 6 }), '~');
  assert.equal(damageMarker({ e: 0 }), '');
  assert.equal(damageMarker({ e: 1 }), '');
  assert.equal(damageMarker({ e: 2 }), '');
  assert.equal(damageMarker({ e: -1 }), '');
  assert.equal(damageMarker({ e: NaN }), '');
  assert.equal(damageMarker({ e: '0.5' }), '');
  assert.equal(damageMarker({}), '');
  assert.equal(damageMarker(), '');
  assert.equal(damageMarker(null), '');
});

test('U11 net/offline fx backlog cap is 96 with protocol lines intact', async () => {
  const readWhen = async (rel, ok, ms = 45000) => {
    const deadline = Date.now() + ms;
    let text = read(rel);
    while (!ok(text) && Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 250));
      text = read(rel);
    }
    return text;
  };
  const netOk = t => t.includes('const BACKLOG = 96;') && t.includes('this.fx.splice(0, this.fx.length - BACKLOG)');
  const offOk = t => t.includes('const BACKLOG = 96;') && t.includes('fx.splice(0, fx.length - BACKLOG)');
  const [net, off] = await Promise.all([readWhen('public/js/net.js', netOk), readWhen('public/js/offline.js', offOk)]);

  assert.ok(net.includes('const BACKLOG = 96;'), 'net.js declares BACKLOG = 96');
  assert.ok(net.includes('this.fx.splice(0, this.fx.length - BACKLOG)'), 'net.js drops oldest fx over the backlog cap');
  assert.ok(off.includes('const BACKLOG = 96;'), 'offline.js declares BACKLOG = 96');
  assert.ok(off.includes('fx.splice(0, fx.length - BACKLOG)'), 'offline.js drops oldest fx over the backlog cap');

  // Protocol lines are unchanged.
  assert.ok(net.includes("t: 'orbs'"), "net.js keeps the 'orbs' protocol message");
  assert.ok(off.includes('this.w.flush()'), 'offline.js still flushes world fx after draining');
});
