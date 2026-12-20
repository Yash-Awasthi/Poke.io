// Syntax gate: parses every source file in the tree with `node --check`, portable to Windows and Linux.
// Run with `npm run lint:syntax`. Prettier handles formatting; this handles "does it even parse".
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKIP = new Set(['node_modules', '.git', '.cache', 'data', 'sprites', 'items', 'cries', 'fixtures']);

const args = process.argv.slice(2);
let dataFileArg = null;
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === '--data-file') {
    const next = args[i + 1];
    if (next === undefined || next.startsWith('--')) {
      console.error('data-contract: error: --data-file requires a path');
      process.exit(1);
    }
    dataFileArg = next;
    i++;
  } else if (arg.startsWith('--data-file=')) {
    dataFileArg = arg.slice('--data-file='.length);
    if (!dataFileArg) {
      console.error('data-contract: error: --data-file requires a path');
      process.exit(1);
    }
  }
}
const dataCheck = args.includes('--data') || process.env.CHECK_DATA === '1';

const walk = dir =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    if (SKIP.has(e.name)) return [];
    const full = path.join(dir, e.name);
    return e.isDirectory() ? walk(full) : /\.(m?js)$/.test(e.name) ? [full] : [];
  });

const files = ['server.mjs', ...walk(ROOT).map(f => path.relative(ROOT, f))].map(f => path.resolve(ROOT, f));
const unique = [...new Set(files)];
const sequential = process.argv.includes('--sequential') || process.env.CHECK_CONCURRENCY === '1';
const defaultConcurrency = Math.min(8, os.availableParallelism?.() ?? os.cpus().length);
const concurrency = sequential ? 1 : Math.max(1, defaultConcurrency);
const results = new Array(unique.length).fill(null);
let next = 0;

async function worker() {
  for (;;) {
    const index = next++;
    if (index >= unique.length) return;
    const file = unique[index];
    try {
      await execFileAsync(process.execPath, ['--check', file], { encoding: 'utf8' });
    } catch (e) {
      results[index] = `${path.relative(ROOT, file)}: ${String(e.stderr || e.message).split('\n')[0]}`;
    }
  }
}

await Promise.all(Array.from({ length: Math.min(concurrency, unique.length) }, worker));
const failures = results.filter(Boolean);

if (failures.length) {
  console.error(`syntax: ${failures.length} file(s) failed to parse`);
  for (const f of failures) console.error('  ' + f);
  process.exit(1);
}
console.log(`syntax: ${unique.length} files parse`);

if (dataCheck) {
  let formatProblem, defaultDataPath, loadDataFile, runDataContract;
  try {
    ({ formatProblem } = await import('../shared/data-schema.js'));
    ({ defaultDataPath, loadDataFile, runDataContract } = await import('./data-contract.mjs'));
  } catch (e) {
    console.error('data-contract: error: ' + String(e && e.message ? e.message : e).split('\n')[0]);
    process.exit(1);
  }
  const target = dataFileArg ? path.resolve(process.cwd(), dataFileArg) : defaultDataPath(ROOT);
  const loaded = loadDataFile(target);
  if (!loaded.ok) {
    console.error('data-contract: ' + String(loaded.error).replace(/\s+/g, ' ').trim());
    process.exit(1);
  }
  const report = runDataContract(loaded.data);
  if (!report.ok) {
    for (const problem of report.problems) console.log(formatProblem(problem));
    console.log(report.line);
    process.exit(1);
  }
  console.log(report.line);
}
