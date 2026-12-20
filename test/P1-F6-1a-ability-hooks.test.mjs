import test from 'node:test';
import assert from 'node:assert/strict';
import { HOOK_NAMES, HOOK_ORDER, defineTrait, createHookRegistry, runHook, traitFor, compileFlatTraits, stateOfTrait, isSuppressed } from '../shared/ability-hooks.js';
import { ABIL } from '../shared/abilities.js';
import { HELD } from '../shared/items.js';

test('hook constants', () => {
  assert.deepEqual(HOOK_NAMES, ['onStart', 'onBeforeHit', 'onBasePower', 'onDamagingHit', 'onModifySpeed', 'onEnd']);
  assert.ok(Object.isFrozen(HOOK_NAMES) && Object.isFrozen(HOOK_ORDER));
  assert.ok(HOOK_ORDER.onStart < HOOK_ORDER.onBeforeHit && HOOK_ORDER.onBasePower < HOOK_ORDER.onDamagingHit);
});

test('defineTrait validates and freezes', () => {
  const t = defineTrait({ id: 'pinch', kind: 'ability', hooks: { onBasePower: c => ({ power: c.power * 1.5 }) } });
  assert.equal(t.order, 0);
  assert.equal(t.state, 'per-instance');
  for (const k of [t, t.hooks, t.flags]) assert.equal(Object.isFrozen(k), true);
  const missing = defineTrait({ kind: 'ability', hooks: {} });
  assert.equal(missing.code, 'TRAIT_BAD');
  assert.equal(missing.path, 'id');
  assert.equal(typeof missing.message, 'string');
  assert.equal(defineTrait({ id: 'x', kind: 'move' }).path, 'kind');
  assert.equal(defineTrait({ id: 'x', kind: 'item', order: 1.5 }).path, 'order');
  assert.equal(defineTrait({ id: 'x', kind: 'item', state: 'global' }).path, 'state');
  assert.equal(defineTrait({ id: 'x', kind: 'item', flags: [] }).path, 'flags');
  assert.equal(defineTrait({ id: 'x', kind: 'item', hooks: { onTick() {} } }).path, 'hooks.onTick');
  assert.equal(defineTrait({ id: 'x', kind: 'item', hooks: { onEnd: 4 } }).path, 'hooks.onEnd');
  assert.throws(
    () => defineTrait({ id: 'x', kind: 'item', hooks: { onTick() {} } }, { strict: true }),
    err => err.code === 'TRAIT_BAD' && err.path === 'hooks.onTick',
  );
});

test('registry ordering, duplicates and mutation', () => {
  let later = 0;
  const reg = createHookRegistry([
    { id: 'b', kind: 'item', order: 1, hooks: { onEnd: () => undefined } },
    { id: 'a', kind: 'item', order: 1, hooks: { onEnd: () => undefined } },
    { id: 'first', kind: 'ability', order: -1, hooks: { onEnd: () => undefined } },
    {
      id: 'first',
      kind: 'ability',
      order: -1,
      hooks: {
        onEnd: () => {
          later++;
          return { bad: 1 };
        },
      },
    },
  ]);
  assert.deepEqual(
    reg.list().map(t => t.id),
    ['first', 'a', 'b'],
  );
  assert.equal(reg.has('first'), true);
  assert.equal(reg.has('missing'), false);
  assert.equal(reg.get('missing'), null);
  assert.equal(traitFor(reg, 'a').kind, 'item');
  assert.equal(traitFor(reg, 'missing'), null);
  assert.equal(reg.get('first').hooks.onEnd(), undefined);
  assert.equal(later, 0);
  assert.equal(reg.add({ id: 'c', kind: 'ability', order: 0, hooks: {} }).id, 'c');
  assert.deepEqual(
    reg.list().map(t => t.id),
    ['first', 'c', 'a', 'b'],
  );
  assert.equal(reg.remove('c'), true);
  assert.equal(reg.remove('c'), false);
  assert.equal(reg.has('c'), false);
  reg.clear();
  assert.deepEqual(reg.list(), []);
});

test('runHook identity when no handler exists', () => {
  const ctx = { power: 1 };
  assert.equal(runHook(createHookRegistry(), 'onBasePower', ctx), ctx);
  const reg = createHookRegistry([{ id: 'speed', kind: 'item', hooks: { onModifySpeed: c => ({ speed: (c.speed ?? 1) * 2 }) } }]);
  assert.equal(runHook(reg, 'onBasePower', ctx), ctx);
  assert.equal(runHook(reg, 'onStart', ctx), ctx);
  assert.equal(runHook(null, 'onStart', ctx), ctx);
});

test('runHook merges modifiers in sorted order without input mutation', () => {
  const calls = [];
  const reg = createHookRegistry([
    {
      id: 'b',
      kind: 'ability',
      order: 1,
      hooks: {
        onBasePower: (ctx, ev, trait) => {
          calls.push(trait.id);
          assert.equal(ctx.stage, 2);
          assert.equal(ev, 'evt');
          return { power: ctx.power * 2 };
        },
      },
    },
    {
      id: 'a',
      kind: 'ability',
      order: 1,
      hooks: {
        onBasePower: (ctx, ev, trait) => {
          calls.push(trait.id);
          assert.equal(ev, 'evt');
          return { stage: ctx.power };
        },
      },
    },
  ]);
  const input = { power: 2 };
  const res = runHook(reg, 'onBasePower', input, 'evt');
  assert.deepEqual(calls, ['a', 'b']);
  assert.deepEqual(input, { power: 2 });
  assert.notEqual(res.ctx, input);
  assert.deepEqual(res.ctx, { power: 4, stage: 2 });
  assert.equal(res.veto, false);
  assert.equal(res.reason, null);
  assert.equal(res.consume, false);
  assert.deepEqual(res.errors, []);
});

test('runHook veto stops and keeps prior modifiers', () => {
  let after = 0;
  const reg = createHookRegistry([
    { id: 'a', kind: 'ability', order: 0, hooks: { onBeforeHit: () => ({ phase: 'checked' }) } },
    { id: 'b', kind: 'ability', order: 1, hooks: { onBeforeHit: () => ({ veto: true, reason: 'blocked' }) } },
    {
      id: 'c',
      kind: 'ability',
      order: 2,
      hooks: {
        onBeforeHit: () => {
          after++;
          return { late: true };
        },
      },
    },
  ]);
  const res = runHook(reg, 'onBeforeHit', { safe: true });
  assert.equal(res.veto, true);
  assert.equal(res.reason, 'blocked');
  assert.deepEqual(res.ctx, { safe: true, phase: 'checked' });
  assert.equal(after, 0);
  const noReason = createHookRegistry([{ id: 'v', kind: 'item', hooks: { onEnd: () => ({ veto: true }) } }]);
  assert.equal(runHook(noReason, 'onEnd', {}).reason, null);
});

test('handler throws are caught and recorded', () => {
  const reg = createHookRegistry([
    {
      id: 'boom',
      kind: 'ability',
      order: 0,
      hooks: {
        onDamagingHit: () => {
          throw new Error('boom');
        },
      },
    },
    { id: 'ok', kind: 'item', order: 1, hooks: { onDamagingHit: () => ({ touched: true }) } },
  ]);
  const res = runHook(reg, 'onDamagingHit', {});
  assert.equal(res.ctx.touched, true);
  assert.equal(res.errors.length, 1);
  assert.equal(res.errors[0].id, 'boom');
  assert.equal(res.errors[0].message, 'boom');
  assert.ok(res.errors[0].error instanceof Error);
  assert.equal(runHook(reg, 'onDamagingHit', {}).errors.length, 1);
});

test('consume requires explicit return and never mutates owner', () => {
  const owner = { item: 'focus-sash' };
  const make = fn => createHookRegistry([{ id: 'focus-sash', kind: 'item', flags: { breakable: true }, hooks: { onDamagingHit: fn } }]);
  const res = runHook(
    make(() => ({ consume: true, saved: 1 })),
    'onDamagingHit',
    {},
    owner,
  );
  assert.equal(res.consume, true);
  assert.equal(res.ctx.saved, 1);
  assert.equal(owner.item, 'focus-sash');
  assert.equal(
    runHook(
      make(() => ({ saved: true })),
      'onDamagingHit',
      {},
    ).consume,
    false,
  );
});

test('stateOfTrait lazy WeakMap state, reset and shared mode', () => {
  const owner = Object.freeze({ id: 'p1' });
  const trait = defineTrait({ id: 'charge', kind: 'ability' });
  const first = stateOfTrait(owner, trait);
  assert.deepEqual(first, {});
  first.turns = 2;
  assert.equal(stateOfTrait(owner, trait).turns, 2);
  const other = {};
  assert.notEqual(stateOfTrait(other, trait), first);
  const reset = stateOfTrait(owner, trait, true);
  assert.deepEqual(reset, {});
  assert.notEqual(reset, first);
  assert.equal(stateOfTrait(owner, trait, { reset: true }).turns, undefined);
  assert.deepEqual(Object.keys(owner), ['id']);
  assert.equal(stateOfTrait(null, trait), null);
  const shared = defineTrait({ id: 'aura-x', kind: 'ability', state: 'shared' });
  assert.equal(stateOfTrait(owner, shared), stateOfTrait(other, shared));
});

test('isSuppressed honors suppressors and flags', () => {
  const normal = defineTrait({ id: 'x', kind: 'ability' });
  const unsup = defineTrait({ id: 'y', kind: 'ability', flags: { unsuppressable: true } });
  const optedOut = defineTrait({ id: 'o', kind: 'ability', flags: { suppressable: false } });
  const item = defineTrait({ id: 'z', kind: 'item' });
  assert.equal(isSuppressed(normal, { moldBreaker: true }), true);
  assert.equal(isSuppressed(normal, { gastroAcid: true }), true);
  assert.equal(isSuppressed(normal, {}), false);
  assert.equal(isSuppressed(unsup, { moldBreaker: true, gastroAcid: true }), false);
  assert.equal(isSuppressed(optedOut, { moldBreaker: true }), false);
  assert.equal(isSuppressed(item, { moldBreaker: true }), false);
  assert.equal(isSuppressed(null, { moldBreaker: true }), false);
});

test('compileFlatTraits covers ABIL/HELD and preserves inputs', () => {
  const beforeAbil = JSON.stringify(ABIL);
  const beforeHeld = JSON.stringify(HELD);
  const traits = compileFlatTraits(ABIL, HELD);
  assert.equal(traits.filter(t => t.kind === 'ability').length, Object.keys(ABIL).length);
  assert.equal(traits.filter(t => t.kind === 'item').length, Object.keys(HELD).length);
  for (const t of traits) {
    assert.equal(Object.isFrozen(t), true);
    assert.equal(Object.isFrozen(t.flags.legacy), true);
  }
  const reg = createHookRegistry(traits);
  const hasHook = (id, hook) => typeof traitFor(reg, id).hooks[hook] === 'function';
  for (const id of ['static', 'rough-skin', 'focus-sash', 'rocky-helmet']) assert.equal(hasHook(id, 'onDamagingHit'), true);
  for (const id of ['expert-belt', 'adaptability']) assert.equal(hasHook(id, 'onBasePower'), true);
  assert.equal(hasHook('leftovers', 'onEnd'), true);
  assert.equal(hasHook('choice-scarf', 'onModifySpeed'), true);
  assert.equal(hasHook('water-absorb', 'onBeforeHit'), true);
  assert.equal(traitFor(reg, 'leftovers').flags.legacy.regen, 0.015);
  assert.equal(JSON.stringify(ABIL), beforeAbil);
  assert.equal(JSON.stringify(HELD), beforeHeld);

  const custom = compileFlatTraits({ mystery: { frobnicate: 7, nested: { a: 1 } } });
  assert.deepEqual(custom[0].hooks, {});
  assert.deepEqual(custom[0].flags.legacy, { frobnicate: 7, nested: { a: 1 } });
  assert.deepEqual(custom[0].legacy, custom[0].flags.legacy);
  assert.equal(Object.isFrozen(custom[0].flags.legacy.nested), true);
  const identity = {};
  assert.equal(runHook(createHookRegistry(custom), 'onEnd', identity), identity);

  const compiled = compileFlatTraits({ static: { contact: ['paralysis', 30] } });
  assert.deepEqual(runHook(createHookRegistry(compiled), 'onDamagingHit', {}).ctx, { contact: ['paralysis', 30] });
});

test('trigger: hook traits react deterministically with zero RNG', () => {
  const originalRandom = Math.random;
  Math.random = () => {
    throw new Error('RNG drawn');
  };
  try {
    const reg = createHookRegistry([
      { id: 'pinch', kind: 'ability', order: 1, hooks: { onBasePower: (c, e) => (e?.low ? { power: c.power * 1.5 } : undefined) } },
      { id: 'static', kind: 'ability', order: 2, hooks: { onDamagingHit: (_c, e) => (e?.contact ? { status: 'paralysis', chance: 30 } : undefined) } },
      { id: 'absorb', kind: 'ability', order: 0, hooks: { onBeforeHit: (_c, e) => (e?.type === 'water' ? { absorbed: true, healed: true } : undefined) } },
      { id: 'scarf', kind: 'item', order: 1, hooks: { onModifySpeed: c => ({ speed: (c.speed ?? 1) * 1.3 }) } },
    ]);
    assert.equal(runHook(reg, 'onBeforeHit', { type: 'water' }, { type: 'water' }).ctx.absorbed, true);
    assert.equal(runHook(reg, 'onBasePower', { power: 10 }, { low: true }).ctx.power, 15);
    assert.equal(runHook(reg, 'onDamagingHit', {}, { contact: true }).ctx.status, 'paralysis');
    assert.ok(Math.abs(runHook(reg, 'onModifySpeed', { speed: 10 }, null).ctx.speed - 13) < 1e-9);
    assert.equal(runHook(reg, 'onBasePower', { power: 10 }, { low: true }).ctx.power, 15);
  } finally {
    Math.random = originalRandom;
  }
});
