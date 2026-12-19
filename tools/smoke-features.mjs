// Exercises the generated shared feature registry end to end against a real world.
import fs from 'node:fs';
import { generateFeatures } from './gen-features.mjs';

const FULL = new URL('../data/game.json', import.meta.url);
const SOURCE = fs.existsSync(FULL) ? FULL : new URL('../test/fixtures/game.fixture.json', import.meta.url);
const LIMIT = 2048;
const fake = { id: 9999, x: 0, y: 0, dead: false, bot: true };
const fakeEv = { k: 'feed', s: 'smoke' };
const failures = [];

function errorText(err) {
  return err?.stack || err?.message || String(err);
}

function pickStarter(raw, i) {
  if (typeof raw === 'string') return raw;
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object'
      ? Object.values(raw)
      : [];
  const value = list.length ? list[i % list.length] : 'charmander';
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') return value.id ?? value.sp ?? value.species ?? value.name;
  return value == null ? 'charmander' : String(value);
}

function fragmentBytes(value) {
  const json = JSON.stringify(value);
  return json === undefined ? 0 : Buffer.byteLength(json, 'utf8');
}

function checkFragment(label, value) {
  let size;
  try {
    size = fragmentBytes(value);
  } catch (err) {
    failures.push(`${label} is not JSON-serializable: ${errorText(err)}`);
    return;
  }
  if (size > LIMIT) failures.push(`${label} is ${size} bytes (limit ${LIMIT})`);
}

async function main() {
  generateFeatures();

  const { World } = await import('../shared/sim.js');
  const data = JSON.parse(fs.readFileSync(SOURCE));
  const world = new World(data, { seed: 1, wilds: 0, trainers: false });
  const starters = data.starters ?? world.starters;

  for (let i = 0; i < 4; i++) world.addPlayer('SmokeBot' + i, pickStarter(starters, i), { bot: true });
  for (let i = 0; i < 600; i++) world.tick(1 / 60);

  const { default: modules } = await import('../shared/features/index.js');
  const list = Array.isArray(modules) ? modules : [];

  for (const mod of list) {
    if (!mod || typeof mod !== 'object') {
      failures.push('feature index contains a non-object module');
      continue;
    }
    const id = mod.id ?? '(missing id)';
    const hooks = [
      ['init', () => mod.init?.(world)],
      ['tick', () => mod.tick?.(world, 1 / 60)],
      ['playerTick', () => mod.playerTick?.(world, fake, 1 / 60)],
      ['input', () => mod.input?.(world, fake, { f: id })],
      ['snapshot', () => mod.snapshot?.(world, fake)],
      ['onEvent', () => mod.onEvent?.(world, fakeEv)],
    ];
    for (const [name, call] of hooks) {
      try {
        const result = call();
        if (name === 'snapshot' && result !== undefined) checkFragment(`features.snapshot(${id})`, result);
      } catch (err) {
        failures.push(`${id}.${name} threw: ${errorText(err)}`);
      }
    }
  }

  try {
    const snap = world.snapshot();
    const fragments = snap && typeof snap.f === 'object' && snap.f ? snap.f : {};
    for (const [id, fragment] of Object.entries(fragments)) checkFragment(`snap.f[${id}]`, fragment);
  } catch (err) {
    failures.push(`world.snapshot() threw: ${errorText(err)}`);
  }

  if (failures.length) {
    console.error(`features smoke: FAILED (${failures.length} problem${failures.length === 1 ? '' : 's'})`);
    for (const failure of failures) console.error('  ' + failure);
    process.exitCode = 1;
    return;
  }
  console.log(`features smoke: ${list.length} modules ok`);
}

main().catch(err => {
  console.error(`features smoke: FAILED: ${errorText(err)}`);
  process.exitCode = 1;
});
