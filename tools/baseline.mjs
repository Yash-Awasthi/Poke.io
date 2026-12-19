// Captures and compares deterministic baseline digests for snapshot, determinism, replay, playtest and client metrics.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { generateFeatures } from './gen-features.mjs';
import { listFeatureFiles } from './feature-files.mjs';
import { filterModules } from './smoke-features.mjs';
import { pageWeight } from './load-report.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUT = 'test/fixtures/phase0-baseline.json';
const FULL_DATA = path.join(ROOT, 'data/game.json');
const FIXTURE_DATA = path.join(ROOT, 'test/fixtures/game.fixture.json');
const FIELDS = [
  'snapshot.worldSha256_16',
  'snapshot.mineSha256_16',
  'snapshot.bytes',
  'snapshot.fragments',
  'snapshot.fragmentBytes',
  'determinism.hash',
  'replay.hash',
  'playtest.digest',
  'playtest.jsonBytes',
  'client.modules',
  'client.menuGraphBytes',
  'smoke.modules',
];

function loadData() {
  const full = fs.existsSync(FULL_DATA);
  return { data: JSON.parse(fs.readFileSync(full ? FULL_DATA : FIXTURE_DATA, 'utf8')), dataMode: full ? 'full' : 'fixture' };
}

const sha = text => crypto.createHash('sha256').update(text).digest('hex');
const sha16 = text => sha(text).slice(0, 16);
const filePath = rel => pathToFileURL(path.join(ROOT, rel)).href;

function captureSnapshot(World, data) {
  const world = new World(data, { seed: 20261219, wilds: 0, events: false, story: false, trainers: false });
  world.players.clear();
  const me = world.addPlayer('Ash', world.starters?.[0] ?? 'charmander', { lvl: 20 });
  const snapJson = JSON.stringify(world.snapshot());
  const mineJson = JSON.stringify(world.mine(me));
  const snap = JSON.parse(snapJson);
  const fragments = snap && snap.f && typeof snap.f === 'object' ? snap.f : {};
  return {
    worldSha256_16: sha16(snapJson),
    mineSha256_16: sha16(mineJson),
    bytes: Buffer.byteLength(snapJson, 'utf8'),
    fragments: Object.keys(fragments).length,
    fragmentBytes: Buffer.byteLength(JSON.stringify(fragments), 'utf8'),
  };
}

function captureDeterminism(World, data) {
  const log = Array.from({ length: 200 }, (_, t) => ({ ix: Math.sin(t / 10), iy: Math.cos(t / 13), aim: t / 20, use: t % 4, dodge: t % 7 === 0, throw: t % 11 === 0 }));
  const world = new World(data, { seed: 20261124 });
  const me = world.addPlayer('me', 'charmander');
  const foe = world.addPlayer('foe', 'squirtle');
  world.addBots(3);
  foe.x = me.x + 120;
  for (let t = 0; t < log.length; t++) {
    world.setInput(me, log[t]);
    world.tick(1 / 30);
    world.flush();
  }
  return { hash: sha(JSON.stringify([world.snapshot(), world.mine(me), world.mine(foe)])) };
}

function captureReplay(World, data, hashWorld) {
  const frames = Array.from({ length: 120 }, (_, t) => ({ ix: Math.sin(t / 9), iy: Math.cos(t / 11), aim: t / 15, use: t % 4, dodge: t % 9 === 0, throw: t % 13 === 0 }));
  const log = frames.map((f, t) => ({ t, n: t % 3 === 2 ? 'foe' : 'me', ...f }));
  const live = new World(data, { seed: 9091 });
  const me = live.addPlayer('me', 'charmander');
  const foe = live.addPlayer('foe', 'squirtle');
  live.addBots(2);
  for (const f of log) {
    live.setInput(f.n === 'me' ? me : foe, f);
    live.tick(1 / 30);
    live.flush();
  }
  return { hash: hashWorld(live, ['me', 'foe']) };
}

async function capturePlaytest(data) {
  const playtest = await import(filePath('tools/playtest.mjs'));
  const metrics = playtest.runScenario(data, 'solo', { seed: playtest.DEFAULT_SEED, ticks: 60 });
  return { digest: playtest.digest(metrics), jsonBytes: Buffer.byteLength(JSON.stringify(metrics), 'utf8') };
}

export async function captureBaseline() {
  const { data, dataMode } = loadData();
  generateFeatures();
  const { World } = await import(filePath('shared/sim.js'));
  const { hashWorld } = await import(filePath('shared/replay.js'));
  const { default: modules } = await import(filePath('shared/features/index.js'));
  const graph = pageWeight(ROOT);
  return {
    version: 1,
    dataMode,
    snapshot: captureSnapshot(World, data),
    determinism: captureDeterminism(World, data),
    replay: captureReplay(World, data, hashWorld),
    playtest: await capturePlaytest(data),
    client: { modules: listFeatureFiles(path.join(ROOT, 'public/js/features')).length, menuGraphBytes: graph.bytes },
    smoke: { modules: filterModules(modules).enabled.length },
  };
}

const getPath = (obj, field) => field.split('.').reduce((value, key) => (value == null ? undefined : value[key]), obj);

function validateBaseline(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('root must be an object');
  if (value.version !== 1) throw new Error(`unsupported version ${JSON.stringify(value.version)} (expected 1)`);
  if (value.dataMode !== 'full' && value.dataMode !== 'fixture') throw new Error(`invalid dataMode ${JSON.stringify(value.dataMode)}`);
  for (const field of FIELDS) {
    const current = getPath(value, field);
    if (current === undefined || current === null) throw new Error(`missing field ${field}`);
    if (typeof current === 'string') {
      if (!current) throw new Error(`empty field ${field}`);
    } else if (typeof current !== 'number' || !Number.isFinite(current)) throw new Error(`invalid field ${field}: ${JSON.stringify(current)}`);
  }
}

export function compareBaselines(oldBaseline, newBaseline, allowModeMismatch = false) {
  const mismatches = [];
  if (oldBaseline.dataMode !== newBaseline.dataMode && !allowModeMismatch) mismatches.push({ field: 'dataMode', old: oldBaseline.dataMode, new: newBaseline.dataMode });
  for (const field of FIELDS) {
    const oldValue = getPath(oldBaseline, field);
    const newValue = getPath(newBaseline, field);
    if (oldValue !== newValue) mismatches.push({ field, old: oldValue, new: newValue });
  }
  return mismatches;
}

function parseCli(argv) {
  let command = null;
  let out = null;
  let json = false;
  let allowModeMismatch = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === 'capture' || arg === 'compare') {
      if (command) throw new Error(`multiple commands: ${command} and ${arg}`);
      command = arg;
    } else if (arg === '--json') json = true;
    else if (arg === '--allow-mode-mismatch') allowModeMismatch = true;
    else if (arg === '--out' || arg.startsWith('--out=')) {
      const value = arg === '--out' ? argv[++i] : arg.slice(6);
      if (!value) throw new Error('--out needs a path');
      out = value;
    } else throw new Error(`unknown option: ${arg}`);
  }
  return { command: command || 'capture', out: out ? path.resolve(process.cwd(), out) : path.join(ROOT, DEFAULT_OUT), json, allowModeMismatch };
}

async function main() {
  const opts = parseCli(process.argv.slice(2));
  if (opts.command === 'capture') {
    const baseline = await captureBaseline();
    fs.mkdirSync(path.dirname(opts.out), { recursive: true });
    fs.writeFileSync(opts.out, JSON.stringify(baseline, null, 2) + '\n');
    if (opts.json) process.stdout.write(JSON.stringify(baseline, null, 2) + '\n');
    else console.log(`baseline: captured ${baseline.dataMode} -> ${opts.out}`);
    return;
  }
  if (!fs.existsSync(opts.out)) throw new Error(`fixture not found: ${opts.out}`);
  let fixture;
  try {
    fixture = JSON.parse(fs.readFileSync(opts.out, 'utf8'));
    validateBaseline(fixture);
  } catch (err) {
    throw new Error(`invalid fixture ${opts.out}: ${err && err.message ? err.message : err}`);
  }
  const fresh = await captureBaseline();
  const mismatches = compareBaselines(fixture, fresh, opts.allowModeMismatch);
  if (opts.json) process.stdout.write(JSON.stringify({ ok: mismatches.length === 0, dataMode: fresh.dataMode, fixtureDataMode: fixture.dataMode, mismatches }) + '\n');
  else if (mismatches.length === 0) console.log('baseline: ok');
  else {
    console.log(`baseline: mismatch (${mismatches.length} field${mismatches.length === 1 ? '' : 's'})`);
    for (const item of mismatches) console.log(`  ${item.field}: old=${JSON.stringify(item.old)} new=${JSON.stringify(item.new)}`);
  }
  if (mismatches.length) process.exitCode = 1;
}

function isMain() {
  const invoked = process.argv[1] && path.resolve(process.argv[1]);
  if (!invoked) return false;
  const self = fileURLToPath(import.meta.url);
  return process.platform === 'win32' ? invoked.toLowerCase() === self.toLowerCase() : invoked === self;
}

if (isMain()) {
  main().catch(err => {
    console.error(`baseline: ${err && err.message ? err.message : err}`);
    process.exitCode = 1;
  });
}
