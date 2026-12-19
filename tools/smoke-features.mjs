// Exercises the generated shared feature registry end to end against a real world.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { generateFeatures } from './gen-features.mjs';

const FULL = new URL('../data/game.json', import.meta.url);
const SOURCE = fs.existsSync(FULL) ? FULL : new URL('../test/fixtures/game.fixture.json', import.meta.url);
export const FRAGMENT_LIMIT = 2048;
export const TOTAL_LIMIT = 16384;
const RESERVED_IDS = new Set(['__proto__', 'constructor', 'prototype']);
const fake = { id: 9999, x: 0, y: 0, dead: false, bot: true };
const fakeEv = { k: 'feed', s: 'smoke' };

function errorText(err) {
  return err?.stack || err?.message || String(err);
}

function pickStarter(raw, i) {
  if (typeof raw === 'string') return raw;
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? Object.values(raw) : [];
  const value = list.length ? list[i % list.length] : 'charmander';
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') return value.id ?? value.sp ?? value.species ?? value.name;
  return value == null ? 'charmander' : String(value);
}

// Pure mirror of the shared registry filter, plus strict reporting for smoke.
export function filterModules(entries) {
  const enabled = [];
  const declaredOff = [];
  const duplicates = [];
  const invalid = [];
  if (!Array.isArray(entries)) {
    invalid.push('feature index is not an array');
    return { enabled, declaredOff, duplicates, invalid };
  }
  if (entries.length === 0) invalid.push('feature index is empty');
  const positions = new Map();
  const seenEnabled = new Set();
  entries.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      invalid.push(`entry at position ${index} is not an object`);
      return;
    }
    const id = entry.id;
    if (typeof id !== 'string' || id.length === 0) {
      invalid.push(`entry at position ${index} has invalid id ${JSON.stringify(id)}`);
      return;
    }
    if (RESERVED_IDS.has(id)) {
      invalid.push(`entry at position ${index} has reserved id "${id}"`);
      return;
    }
    if (!positions.has(id)) positions.set(id, []);
    positions.get(id).push(index);
    if (entry.on === false) {
      declaredOff.push(id);
      return;
    }
    if (!seenEnabled.has(id)) {
      seenEnabled.add(id);
      enabled.push(entry);
    }
  });
  for (const [id, pos] of positions) {
    if (pos.length > 1) duplicates.push({ id, positions: pos });
  }
  return { enabled, declaredOff, duplicates, invalid };
}

export function jsonFragmentBytes(value) {
  const json = JSON.stringify(value);
  if (json === undefined) throw new TypeError('value has no JSON representation');
  return Buffer.byteLength(json, 'utf8');
}

// Measures fragments, enforces the per-fragment cap, and optionally the total cap.
export function checkFragments(fragments, label, totalLimit = null) {
  const failures = [];
  let max = 0;
  let total = 0;
  const entries = fragments && typeof fragments === 'object' ? Object.entries(fragments) : [];
  for (const [id, value] of entries) {
    let bytes;
    try {
      bytes = jsonFragmentBytes(value);
    } catch (err) {
      failures.push(`${label}[${id}] is not JSON-serializable: ${errorText(err)}`);
      continue;
    }
    total += bytes;
    if (bytes > max) max = bytes;
    if (bytes > FRAGMENT_LIMIT) failures.push(`${label}[${id}] is ${bytes} bytes (limit ${FRAGMENT_LIMIT})`);
  }
  if (totalLimit != null && total > totalLimit) {
    failures.push(`${label} total is ${total} bytes (limit ${totalLimit})`);
  }
  return { failures, max, total };
}

async function main() {
  generateFeatures();

  const { default: modules } = await import('../shared/features/index.js');
  const { enabled, declaredOff, duplicates, invalid } = filterModules(modules);
  const failures = [];

  for (const reason of invalid) failures.push(reason);
  for (const dup of duplicates) {
    failures.push(`duplicate id "${dup.id}" at positions ${dup.positions.join(', ')}`);
  }

  const { World } = await import('../shared/sim.js');
  const data = JSON.parse(fs.readFileSync(SOURCE));
  const world = new World(data, { seed: 1, wilds: 0, trainers: false });
  const starters = data.starters ?? world.starters;

  for (let i = 0; i < 4; i++) world.addPlayer('SmokeBot' + i, pickStarter(starters, i), { bot: true });
  for (let i = 0; i < 600; i++) world.tick(1 / 60);

  for (const mod of enabled) {
    const id = mod.id;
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
        if (name === 'snapshot' && result !== undefined) {
          failures.push(...checkFragments({ [id]: result }, 'features.snapshot').failures);
        }
      } catch (err) {
        failures.push(`${id}.${name} threw: ${errorText(err)}`);
      }
    }
  }

  let maxFragment = 0;
  let totalFragments = 0;
  try {
    const snap = world.snapshot();
    const fragments = snap && typeof snap.f === 'object' && snap.f ? snap.f : {};
    const checked = checkFragments(fragments, 'snap.f', TOTAL_LIMIT);
    failures.push(...checked.failures);
    maxFragment = checked.max;
    totalFragments = checked.total;
  } catch (err) {
    failures.push(`world.snapshot() threw: ${errorText(err)}`);
  }

  const off = world.featureState?.off;
  const runtimeOff = off && typeof off[Symbol.iterator] === 'function' ? [...off] : [];
  if ((off?.size ?? runtimeOff.length) !== 0) {
    if (runtimeOff.length) {
      for (const id of runtimeOff) failures.push(`runtime-off: ${id} was switched off at runtime`);
    } else {
      failures.push(`runtime-off: ${off?.size ?? 0} module(s) switched off at runtime`);
    }
  }

  if (failures.length) {
    console.error(`features smoke: FAILED (${failures.length} problem${failures.length === 1 ? '' : 's'})`);
    for (const failure of failures) console.error('  ' + failure);
    process.exitCode = 1;
    return;
  }
  console.log(`features smoke: ${enabled.length} modules ok`);
  console.log(`declared-off: ${declaredOff.length} [${declaredOff.join(', ')}]`);
  console.log(`runtime-off: ${runtimeOff.length} [${runtimeOff.join(', ')}]`);
  console.log(`duplicates: ${duplicates.length} [${duplicates.map(d => d.id).join(', ')}]`);
  console.log(`max fragment: ${maxFragment} bytes`);
  console.log(`total fragments: ${totalFragments} bytes`);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  main().catch(err => {
    console.error('features smoke: FAILED (1 problem)');
    console.error('  ' + errorText(err));
    process.exitCode = 1;
  });
}
