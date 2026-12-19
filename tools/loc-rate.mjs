// Reports net counted lines landed on master over 10, 30 and 120 minute windows.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WINDOWS = [10, 30, 120];
const COUNTED = /^(?:shared|server|public\/js)\//;
const GENERATED = new Set(['shared/features/index.js', 'public/js/features/index.js']);

function counted(file) {
  if (!COUNTED.test(file) || GENERATED.has(file)) return false;
  if (/^test\//.test(file) || /^data\//.test(file) || /\.md$/i.test(file)) return false;
  return true;
}

function windowLines(minutes) {
  let log = '';
  try {
    log = execFileSync('git', ['log', `--since=${minutes} minutes ago`, '--numstat', '--format=', 'master'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return 0;
  }

  const byPath = new Map();
  for (const line of log.split(/\r?\n/)) {
    if (!line) continue;
    const parts = line.split('\t');
    if (parts.length < 3) continue;
    const file = parts.slice(2).join('\t');
    if (!counted(file)) continue;
    const added = Number(parts[0]);
    const deleted = Number(parts[1]);
    if (!Number.isFinite(added) || !Number.isFinite(deleted)) continue;
    byPath.set(file, (byPath.get(file) ?? 0) + added - deleted);
  }

  let total = 0;
  for (const net of byPath.values()) total += Math.max(0, net);
  return total;
}

const parts = WINDOWS.map(minutes => {
  const lines = windowLines(minutes);
  return `${minutes}m: ${lines} (${(lines / minutes).toFixed(1)}/min)`;
});
console.log(parts.join(' | '));
