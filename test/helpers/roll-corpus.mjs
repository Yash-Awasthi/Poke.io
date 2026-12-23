// Corpus runner helpers: discover fixture JSON cases, build a seeded world from game data,
// drive it through the roll-fixture codec, and format copy-paste replay failures.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { World } from '../../shared/sim.js';
import { decodeFixture, driveFixture } from '../../shared/features/roll-fixture.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '../..');
export const CORPUS_DIR = path.join(ROOT, 'test', 'fixtures', 'roll-corpus');
const FULL_DATA = path.join(ROOT, 'data', 'game.json');
const FIXTURE_DATA = path.join(ROOT, 'test', 'fixtures', 'game.fixture.json');

// Snapshots carry the daily draft, so the pinned digests only hold for the day they were recorded.
const CORPUS_NOW = Date.UTC(2026, 11, 20, 12);

function atCorpusDate(fn) {
  const RealDate = globalThis.Date;
  globalThis.Date = class extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [CORPUS_NOW]));
    }
    static now() {
      return CORPUS_NOW;
    }
  };
  try {
    return fn();
  } finally {
    globalThis.Date = RealDate;
  }
}

let cachedData = null;

export function loadGameData() {
  if (cachedData) return cachedData;
  const file = fs.existsSync(FULL_DATA) ? FULL_DATA : FIXTURE_DATA;
  if (!fs.existsSync(file)) throw new Error(`game data not found: ${FULL_DATA} or ${FIXTURE_DATA}`);
  cachedData = JSON.parse(fs.readFileSync(file, 'utf8'));
  return cachedData;
}

export function relPath(file) {
  const abs = path.resolve(file);
  const rel = path.relative(ROOT, abs);
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return rel.split(path.sep).join('/');
  return abs.split(path.sep).join('/');
}

export function corpusPath(file) {
  return path.isAbsolute(file) ? file : path.resolve(process.cwd(), file);
}

// Decode all *.json cases in dir (sorted by filename). Invalid cases stay in the list with problems.
export function discoverCorpus(dir = CORPUS_DIR) {
  const base = corpusPath(dir);
  let names;
  try {
    names = fs
      .readdirSync(base)
      .filter(n => n.endsWith('.json'))
      .sort();
  } catch {
    return [];
  }
  return names.map(name => {
    const file = path.join(base, name);
    const decoded = decodeFixture(fs.readFileSync(file, 'utf8'));
    return {
      id: decoded.fixture?.id || name.replace(/\.json$/, ''),
      path: file,
      fixture: decoded.fixture,
      problems: decoded.problems,
    };
  });
}

// Build a fresh seeded world, run the fixture, and compare the canonical digest / scripted rolls.
export function runCase(gameData, fixture) {
  const decoded = decodeFixture(fixture);
  if (!decoded.ok) {
    const err = new Error(decoded.problems.map(p => `${p.code} at ${p.path || '$'}: ${p.message}`).join('; '));
    err.problems = decoded.problems;
    throw err;
  }
  const f = decoded.fixture;
  const { actualDigest, remaining, ticks } = atCorpusDate(() => {
    const world = new World(gameData, { seed: f.seed, mode: f.mode || 'ffa' });
    for (const pl of f.players) {
      world.addPlayer(pl.name, pl.sp, pl.opts ? { opts: pl.opts } : undefined);
    }
    return driveFixture(world, f);
  });
  // The full dataset and the compact committed fixture seed different world layouts; each dataset pins its digest.
  const fixtureDataset = Object.keys(gameData?.pokemon ?? {}).length < 200;
  const expected = (fixtureDataset && f.expect?.fixtureDigest) || f.expect?.digest || null;
  let ok = true;
  let error = null;
  if (Array.isArray(f.rolls) && remaining !== 0) {
    ok = false;
    error = `unconsumed scripted rolls: ${remaining} of ${f.rolls.length} remaining`;
  }
  if (ok && expected && expected !== actualDigest) {
    ok = false;
    error = `digest mismatch: expected ${expected}, got ${actualDigest}`;
  }
  const out = { ok, digest: expected ?? actualDigest, actualDigest, remaining, ticks, id: f.id };
  if (error) out.error = error;
  return out;
}

export function formatFailure(fixture, file, err) {
  const rel = relPath(file || '');
  const id = fixture?.id || path.basename(rel || 'fixture', '.json');
  const msg = err?.message || String(err);
  const lines = [`FAIL ${id}: ${msg}`, `  fixture: ${rel}`, `  seed: ${fixture?.seed ?? '?'}  ticks: ${fixture?.expect?.ticks ?? 0}`];
  if (fixture?.expect?.digest) lines.push(`  expected digest: ${fixture.expect.digest}`);
  if (err?.actualDigest) lines.push(`  actual digest: ${err.actualDigest}`);
  if (Array.isArray(err?.problems) && err.problems.length) {
    for (const p of err.problems) lines.push(`  ${p.code} ${p.path || '$'}: ${p.message}`);
  }
  lines.push(`  replay: node tools/roll-corpus.mjs --fixture ${rel}`);
  return lines.join('\n');
}
