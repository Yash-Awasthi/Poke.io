import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import SHARED from '../shared/features/index.js';
import { HELD_BACK, HUD_DRAW, allFeatures } from '../shared/core-features.js';

const clientIds = fs.readdirSync(new URL('../public/js/features/', import.meta.url)).map(f => f.replace(/\.js$/, ''));

test('every held-back or HUD id names a real module', () => {
  const ids = new Set([...SHARED.map(m => m.id), ...clientIds]);
  for (const id of [...HELD_BACK, ...HUD_DRAW]) assert.ok(ids.has(id), id);
});

test('the suite runs all features and the game leaves the held-back ones out', () => {
  assert.equal(allFeatures(), true);
  const probe = `
    const { World } = await import('./shared/sim.js');
    const fs = await import('node:fs');
    const w = new World(JSON.parse(fs.readFileSync('test/fixtures/game.fixture.json', 'utf8')), { seed: 1 });
    w.addPlayer('Red', 'charmander', {});
    w.tick(1 / 60);
    console.log(JSON.stringify([...w.featureState.inited]));`;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', probe], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, POKEIO_FEATURES: '' },
    encoding: 'utf8',
  });
  const inited = new Set(JSON.parse(out));
  assert.ok(inited.has('terrain-react'));
  for (const id of HELD_BACK) assert.equal(inited.has(id), false, id);
});
