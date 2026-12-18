// Hit-feedback rules: damage number text, the screen-shake gate and the reduced-motion hit flash gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { prefersReducedMotion, hitFlash, shakeAllowed, damageLabel } from '../public/js/feedback.js';

test('prefersReducedMotion reads the reduce media query and tolerates a missing matchMedia', () => {
  const mm = q => ({ matches: q === '(prefers-reduced-motion: reduce)' });
  assert.equal(prefersReducedMotion(mm), true);
  assert.equal(
    prefersReducedMotion(() => ({ matches: false })),
    false,
  );
  assert.equal(prefersReducedMotion(null), false);
  assert.equal(prefersReducedMotion(undefined), false);
});

test('hit flash is suppressed by reduced motion and otherwise fires on flash or within 80 ms', () => {
  assert.equal(hitFlash({ motion: false, fl: true, hurtAge: 1 }), true);
  assert.equal(hitFlash({ motion: false, fl: false, hurtAge: 0.079 }), true);
  assert.equal(hitFlash({ motion: false, fl: false, hurtAge: 0.08 }), false);
  assert.equal(hitFlash({ motion: false, fl: false, hurtAge: 1 }), false);
  assert.equal(hitFlash({ motion: true, fl: true, hurtAge: 0 }), false);
  assert.equal(hitFlash({ motion: true, fl: true, hurtAge: 1 }), false);
});

test('screen shake follows the toggle and is always off under reduced motion', () => {
  assert.equal(shakeAllowed({ motion: false, shake: true }), true);
  assert.equal(shakeAllowed({ motion: false, shake: false }), false);
  assert.equal(shakeAllowed({ motion: true, shake: true }), false);
  assert.equal(shakeAllowed(), true);
});

test('damage numbers show value, effectiveness, crit and combo tags', () => {
  assert.equal(damageLabel({ v: 12, e: 1 }), '12');
  assert.equal(damageLabel({ v: 24, e: 2 }), '24!');
  assert.equal(damageLabel({ v: 6, e: 0.5 }), '6~');
  assert.equal(damageLabel({ v: 0, e: 0 }), 'No effect');
  assert.equal(damageLabel({ v: 33, e: 2, c: 1 }), '33! CRIT');
  assert.equal(damageLabel({ v: 5, e: 1, cb: 3 }), '5 x3');
  assert.equal(damageLabel({ v: 5, e: 1, cb: 2 }), '5');
  assert.equal(damageLabel({ v: 9, e: 1, c: 1, cb: 4 }), '9 CRIT x4');
});
