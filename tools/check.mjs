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
