// Data-contract CLI: validates loaded game tables, prints coded problems, and emits the compatibility manifest.
// Run with `node tools/data-contract.mjs [--data <path>] [--json] [--manifest]`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateData, manifestOf, formatProblem } from '../shared/data-schema.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TABLE_LIST = ['pokemon', 'species', 'moves', 'types', 'growth', 'abilities'];

const safeText = v => {
  try {
    return typeof v === 'string' ? v : String(v);
  } catch {
    return '?';
  }
};

const oneLine = v => safeText(v).replace(/\s+/g, ' ').trim();

export function defaultDataPath(root = ROOT) {
  const base = root ? path.resolve(root) : ROOT;
  const game = path.join(base, 'data', 'game.json');
  return fs.existsSync(game) ? game : path.join(base, 'test', 'fixtures', 'game.fixture.json');
}

function compareProblems(a, b) {
  for (const field of ['path', 'code', 'rule', 'id', 'message']) {
    const x = safeText(a && a[field] !== undefined ? a[field] : '');
    const y = safeText(b && b[field] !== undefined ? b[field] : '');
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

export function manifestLine(manifest) {
  const m = manifest && typeof manifest === 'object' ? manifest : {};
  const v = typeof m.v === 'string' && m.v ? m.v : 'unknown';
  const counts = m.counts && typeof m.counts === 'object' ? m.counts : {};
  const summary = TABLE_LIST.map(name => {
    const n = counts[name];
    return name + '=' + (typeof n === 'number' && Number.isFinite(n) ? n : 0);
  }).join(' ');
  return 'data-contract: ' + v + ' ' + summary;
}

export function runDataContract(data) {
  const result = validateData(data);
  const rawProblems = result && Array.isArray(result.problems) ? result.problems : [];
  const problems = [...rawProblems].sort(compareProblems);
  const manifest = manifestOf(data);
  const ok = Boolean(result && result.ok === true);
  const line = ok ? 'data-contract: ok ' + manifest.v : 'data-contract: ' + problems.length + ' problem(s)';
  return { ok, problems, manifest, line };
}

export function loadDataFile(file) {
  const target = typeof file === 'string' ? file : '';
  if (!target) return { ok: false, data: null, error: 'missing data file path' };
  try {
    const raw = fs.readFileSync(target, 'utf8');
    try {
      return { ok: true, data: JSON.parse(raw), error: null };
    } catch (e) {
      const message = oneLine(e && e.message ? e.message : e);
      return { ok: false, data: null, error: 'invalid JSON in ' + target + ': ' + message };
    }
  } catch (e) {
    const message = oneLine(e && e.message ? e.message : e);
    return { ok: false, data: null, error: 'cannot read ' + target + ': ' + message };
  }
}

function parseArgs(argv) {
  const opts = { data: null, json: false, manifest: false, error: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') opts.json = true;
    else if (arg === '--manifest') opts.manifest = true;
    else if (arg === '--data') {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        opts.error = '--data requires a path';
        return opts;
      }
      opts.data = next;
      i++;
    } else if (arg.startsWith('--data=')) {
      const value = arg.slice('--data='.length);
      if (!value) {
        opts.error = '--data requires a path';
        return opts;
      }
      opts.data = value;
    }
  }
  return opts;
}

export function runCli(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.error) {
    console.error('data-contract: error: ' + opts.error);
    return 1;
  }
  const target = opts.data ? path.resolve(process.cwd(), opts.data) : defaultDataPath(ROOT);
  const loaded = loadDataFile(target);
  if (!loaded.ok) {
    console.error('data-contract: ' + oneLine(loaded.error));
    return 1;
  }
  const report = runDataContract(loaded.data);
  if (opts.json) {
    console.log(JSON.stringify({ ok: report.ok, problems: report.problems, manifest: report.manifest }, null, 2));
  } else if (opts.manifest) {
    console.log(manifestLine(report.manifest));
  } else if (report.ok) {
    console.log(report.line);
  } else {
    for (const problem of report.problems) console.log(formatProblem(problem));
    console.log(report.line);
  }
  return report.ok ? 0 : 1;
}

const invokedDirectly = () => {
  try {
    return Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
};

if (invokedDirectly()) process.exitCode = runCli();
