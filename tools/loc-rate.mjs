// Reports net counted lines landed on master over 10, 30 and 120 minute windows.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WINDOWS = [10, 30, 120];
const COUNTED = /^(?:shared|server|public\/js)\//;
const GENERATED = new Set(['shared/features/index.js', 'public/js/features/index.js']);
const REFACTOR = /\[refactor\]|refactor:/i;
const LOG_FORMAT = '%x1e%H%x1f%B%x1d';

export function counted(file) {
  if (!COUNTED.test(file) || GENERATED.has(file)) return false;
  if (/^test\//.test(file) || /^data\//.test(file) || /\.md$/i.test(file)) return false;
  return true;
}

// Sums added minus deleted over counted paths for every commit in a first-parent log, then clamps once at 0.
export function sumWindow(log, includeRefactor = false) {
  let totalNet = 0;
  let exemptedCommits = 0;
  for (const chunk of String(log).split('\x1e')) {
    if (!chunk) continue;
    const numstatAt = chunk.indexOf('\x1d');
    const head = numstatAt >= 0 ? chunk.slice(0, numstatAt) : chunk;
    const numstat = numstatAt >= 0 ? chunk.slice(numstatAt + 1) : '';
    const messageAt = head.indexOf('\x1f');
    const message = messageAt >= 0 ? head.slice(messageAt + 1) : '';
    if (!includeRefactor && REFACTOR.test(message)) {
      exemptedCommits++;
      continue;
    }
    for (const line of numstat.split(/\r?\n/)) {
      if (!line) continue;
      const parts = line.split('\t');
      if (parts.length < 3) continue;
      const file = parts.slice(2).join('\t');
      if (!counted(file)) continue;
      const added = Number(parts[0]);
      const deleted = Number(parts[1]);
      if (!Number.isFinite(added) || !Number.isFinite(deleted)) continue;
      totalNet += added - deleted;
    }
  }
  return { lines: Math.max(0, totalNet), exemptedCommits };
}

function windowResult(minutes, includeRefactor) {
  let log = '';
  try {
    log = execFileSync('git', ['log', '--first-parent', '--diff-merges=first-parent', `--since=${minutes} minutes ago`, '--numstat', `--format=${LOG_FORMAT}`, 'master'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return { lines: 0, exemptedCommits: 0 };
  }
  return sumWindow(log, includeRefactor);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (isMain) {
  const includeRefactor = process.argv.includes('--include-refactor');
  const results = WINDOWS.map(minutes => [minutes, windowResult(minutes, includeRefactor)]);
  if (process.argv.includes('--json')) {
    const windows = {};
    for (const [minutes, result] of results) {
      const perMin = Number((result.lines / minutes).toFixed(1));
      windows[String(minutes)] = { lines: result.lines, perMin };
    }
    const exemptedCommits = results[results.length - 1][1].exemptedCommits;
    console.log(JSON.stringify({ windows, exemptedCommits }));
  } else {
    const parts = results.map(([minutes, result]) => `${minutes}m: ${result.lines} (${(result.lines / minutes).toFixed(1)}/min)`);
    console.log(parts.join(' | '));
  }
}
