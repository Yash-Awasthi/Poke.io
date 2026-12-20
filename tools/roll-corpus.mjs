#!/usr/bin/env node
// Seeded scenario corpus CLI: node tools/roll-corpus.mjs [--dir dir] [--fixture path] [--json]
// Auto-discovers test/fixtures/roll-corpus/*.json; exits 1 with a replay command on any failure.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CORPUS_DIR, corpusPath, discoverCorpus, formatFailure, loadGameData, relPath, runCase } from '../test/helpers/roll-corpus.mjs';
import { decodeFixture } from '../shared/features/roll-fixture.js';

function parseArgs(argv) {
  const args = { dir: CORPUS_DIR, fixture: null, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') args.json = true;
    else if (a === '--dir') args.dir = argv[++i] ?? CORPUS_DIR;
    else if (a === '--fixture') args.fixture = argv[++i] ?? null;
    else if (a === '--help' || a === '-h') args.help = true;
    else throw new Error(`unknown argument: ${a}`);
  }
  return args;
}

function failRecord(entry, data) {
  const fixture = entry.fixture;
  const file = entry.path;
  if (entry.problems && entry.problems.length) {
    const err = new Error(entry.problems.map(p => `${p.code} ${p.path || '$'}: ${p.message}`).join('; '));
    err.problems = entry.problems;
    return { id: entry.id, path: file, ok: false, fixture, err };
  }
  try {
    if (!fixture) throw new Error('fixture could not be decoded');
    const res = runCase(data, fixture);
    if (res.ok) return { id: res.id, path: file, ok: true, fixture, res };
    const err = new Error(res.error || 'fixture failed');
    err.actualDigest = res.actualDigest;
    return { id: res.id, path: file, ok: false, fixture, err, res };
  } catch (e) {
    return { id: entry.id, path: file, ok: false, fixture, err: e };
  }
}

function readSingleFixture(file) {
  const abs = path.resolve(file);
  const decoded = decodeFixture(fs.readFileSync(abs, 'utf8'));
  return {
    id: decoded.fixture?.id || path.basename(abs, '.json'),
    path: abs,
    fixture: decoded.fixture,
    problems: decoded.problems,
  };
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    return 1;
  }
  if (args.help) {
    console.log('usage: node tools/roll-corpus.mjs [--dir dir] [--fixture path] [--json]');
    return 0;
  }
  let data;
  try {
    data = loadGameData();
  } catch (e) {
    console.error(`roll-corpus: ${e.message}`);
    return 1;
  }
  let entries;
  if (args.fixture) {
    try {
      entries = [readSingleFixture(args.fixture)];
    } catch (e) {
      const rec = { id: path.basename(args.fixture, '.json'), path: path.resolve(args.fixture), ok: false, fixture: null, err: e };
      if (args.json) console.log(JSON.stringify({ ok: false, cases: [{ id: rec.id, path: relPath(rec.path), ok: false, error: e.message }] }, null, 2));
      else console.error(`FAIL ${rec.id}: ${e.message}\n  replay: node tools/roll-corpus.mjs --fixture ${relPath(rec.path)}`);
      return 1;
    }
  } else {
    entries = discoverCorpus(args.dir);
    if (!entries.length) {
      if (args.json) console.log(JSON.stringify({ ok: true, cases: [], count: 0 }, null, 2));
      else console.log(`no corpus fixtures found in ${relPath(corpusPath(args.dir)) || args.dir}`);
      return 0;
    }
  }

  const records = entries.map(entry => failRecord(entry, data));
  const passed = records.filter(r => r.ok).length;
  const failed = records.length - passed;

  if (args.json) {
    const cases = records.map(r => {
      const rel = relPath(r.path);
      if (r.ok) {
        const res = r.res;
        return { id: r.id, path: rel, ok: true, digest: res.digest, actualDigest: res.actualDigest, remaining: res.remaining, ticks: res.ticks };
      }
      const out = { id: r.id, path: rel, ok: false, error: r.err?.message || 'failed' };
      if (r.res) Object.assign(out, { digest: r.res.digest, actualDigest: r.res.actualDigest, remaining: r.res.remaining, ticks: r.res.ticks });
      if (Array.isArray(r.err?.problems)) out.problems = r.err.problems;
      return out;
    });
    console.log(JSON.stringify({ ok: failed === 0, count: records.length, passed, failed, cases }, null, 2));
    return failed === 0 ? 0 : 1;
  }

  for (const r of records) {
    const rel = relPath(r.path);
    if (r.ok) {
      console.log(`PASS ${r.id} ${r.res.actualDigest} remaining=${r.res.remaining} ticks=${r.res.ticks} (${rel})`);
    } else {
      const fx = r.fixture || { id: r.id };
      console.error(formatFailure(fx, rel, r.err || new Error('failed')));
    }
  }
  console.log(`${passed} passed, ${failed} failed`);
  return failed === 0 ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = main();
}

export { main };
