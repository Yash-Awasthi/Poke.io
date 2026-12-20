// P3-CG-2b release drift gate: validates the release allowlist, FEEDBACK feature map and player-report ledger.
// Pure exported validators plus a CLI that prints a summary and exits 0/1. No network, no writes, no npm deps.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROLL_LABELS } from '../shared/features/roll-ledger.js';

export const RELEASE_PATHS = Object.freeze({
  allowlist: 'tools/release-allowlist.json',
  feedback: 'docs/FEEDBACK.md',
  ledger: 'test/player-reports/ledger.json',
});
export const REQUIRED_SECTIONS = Object.freeze(['Release drift gate', 'Allowlist policy', 'Player-report ledger', 'Feature map']);
export const REPORT_STATUSES = Object.freeze(['open', 'fixed', 'allowlisted']);
const ALLOW_KEYS = new Set(['feature', 'reason', 'owner', 'note', 'expiry']);
const REPORT_KEYS = new Set(['id', 'feature', 'rollLabel', 'bug', 'status', 'allow', 'reason']);
const MAX_ROWS = 8;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function allowedOf(config) {
  if (isObj(config) && Array.isArray(config.allowed)) return config.allowed;
  if (isObj(config) && isObj(config.allowlist) && Array.isArray(config.allowlist.allowed)) return config.allowlist.allowed;
  return [];
}

function allowedFeatures(config) {
  const set = new Set();
  for (const row of allowedOf(config)) {
    if (isObj(row) && typeof row.feature === 'string' && row.feature.trim() !== '') set.add(row.feature.trim());
  }
  return set;
}

function sectionsOf(text) {
  const found = new Set();
  if (typeof text !== 'string') return found;
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) found.add(m[1].trim().toLowerCase());
  }
  return found;
}

function tokensOf(text) {
  const set = new Set();
  if (typeof text !== 'string') return set;
  for (const t of text.toLowerCase().split(/[^a-z0-9_-]+/)) if (t) set.add(t);
  return set;
}

/** Validate the `tools/release-allowlist.json` object shape and entries. */
export function validateAllowlist(config, opts = {}) {
  const problems = [];
  const p = RELEASE_PATHS.allowlist;
  const fail = detail => problems.push({ code: 'E_ALLOW_SHAPE', path: p, detail });
  if (!isObj(config)) {
    fail('allowlist must be a JSON object');
    return problems;
  }
  for (const key of Object.keys(config)) if (key !== 'version' && key !== 'allowed') fail(`unknown root field "${key}"`);
  if (config.version !== 1) fail('version must be 1');
  if (!Array.isArray(config.allowed)) {
    fail('allowed must be an array');
    return problems;
  }
  if (config.allowed.length < 1) fail('allowed must list at least one feature');
  if (config.allowed.length > MAX_ROWS) fail(`allowed must list at most ${MAX_ROWS} features`);
  const nowRaw = opts && opts.now != null ? Number(opts.now) : NaN;
  const now = Number.isFinite(nowRaw) ? nowRaw : null;
  const seen = new Set();
  for (let i = 0; i < config.allowed.length; i++) {
    const row = config.allowed[i];
    const at = `allowed[${i}]`;
    if (!isObj(row)) {
      fail(`${at} must be an object`);
      continue;
    }
    for (const key of Object.keys(row)) if (!ALLOW_KEYS.has(key)) fail(`${at} unknown field "${key}"`);
    for (const key of ['feature', 'reason', 'owner']) {
      if (typeof row[key] !== 'string' || row[key].trim() === '') fail(`${at}.${key} must be a non-empty string`);
    }
    if (row.note !== undefined && typeof row.note !== 'string') fail(`${at}.note must be a string`);
    if (typeof row.feature === 'string' && row.feature.trim() !== '') {
      if (!ID_RE.test(row.feature)) fail(`${at}.feature must be a plain feature id`);
      const key = row.feature.toLowerCase();
      if (seen.has(key)) fail(`${at}.feature "${row.feature}" is duplicated`);
      seen.add(key);
    }
    if (row.expiry !== undefined) {
      if (typeof row.expiry !== 'string' || !Number.isFinite(Date.parse(row.expiry))) fail(`${at}.expiry must be an ISO date string`);
      else if (now != null && Date.parse(row.expiry) <= now) problems.push({ code: 'E_ALLOW_UNUSED', path: p, detail: `${at} "${row.feature}" expired at ${row.expiry}` });
    }
  }
  return problems;
}

/** Cross-check FEEDBACK.md headings and allowed feature mentions. */
export function validateFeedbackDoc(text, config) {
  const problems = [];
  const p = RELEASE_PATHS.feedback;
  if (typeof text !== 'string' || text.trim() === '') {
    problems.push({ code: 'E_IO', path: p, detail: 'feedback doc is missing or empty' });
    return problems;
  }
  const headings = sectionsOf(text);
  for (const name of REQUIRED_SECTIONS) {
    if (!headings.has(name.toLowerCase())) problems.push({ code: 'E_FEEDBACK_SECTION', path: p, detail: `missing section "## ${name}"` });
  }
  const tokens = tokensOf(text);
  for (const id of allowedFeatures(config)) {
    if (!tokens.has(id.toLowerCase())) problems.push({ code: 'E_FEEDBACK_MISSING_FEATURE', path: p, detail: `feature "${id}" is not mentioned` });
  }
  return problems;
}

/** Validate the player-report ledger rows against the allowlist and roll labels. */
export function validatePlayerReports(ledger, config) {
  const problems = [];
  const p = RELEASE_PATHS.ledger;
  const fail = detail => problems.push({ code: 'E_REPORT_SHAPE', path: p, detail });
  const allowed = allowedFeatures(config);
  const rolls = new Set(Array.isArray(ROLL_LABELS) ? ROLL_LABELS : []);
  if (!isObj(ledger)) {
    fail('ledger must be a JSON object');
    return problems;
  }
  for (const key of Object.keys(ledger)) if (key !== 'version' && key !== 'reports') fail(`unknown root field "${key}"`);
  if (ledger.version !== 1) fail('version must be 1');
  if (!Array.isArray(ledger.reports)) {
    fail('reports must be an array');
    return problems;
  }
  if (ledger.reports.length < 1) fail('reports must contain at least one row');
  if (ledger.reports.length > MAX_ROWS) fail(`reports must contain at most ${MAX_ROWS} rows`);
  const seen = new Set();
  for (let i = 0; i < ledger.reports.length; i++) {
    const row = ledger.reports[i];
    const at = `reports[${i}]`;
    if (!isObj(row)) {
      fail(`${at} must be an object`);
      continue;
    }
    for (const key of Object.keys(row)) if (!REPORT_KEYS.has(key)) fail(`${at} unknown field "${key}"`);
    for (const key of ['id', 'feature', 'rollLabel', 'bug']) {
      if (typeof row[key] !== 'string' || row[key].trim() === '') fail(`${at}.${key} must be a non-empty string`);
    }
    if (typeof row.allow !== 'boolean') fail(`${at}.allow must be a boolean`);
    if (row.reason !== undefined && typeof row.reason !== 'string') fail(`${at}.reason must be a string`);
    if (!REPORT_STATUSES.includes(row.status)) fail(`${at}.status must be one of ${REPORT_STATUSES.join('|')}`);
    if (typeof row.id === 'string' && row.id.trim() !== '') {
      const key = row.id.toLowerCase();
      if (seen.has(key)) fail(`${at}.id "${row.id}" is duplicated`);
      seen.add(key);
    }
    if (typeof row.rollLabel === 'string' && row.rollLabel !== '' && !rolls.has(row.rollLabel)) {
      problems.push({ code: 'E_REPORT_ROLL', path: p, detail: `${at}.rollLabel "${row.rollLabel}" is not a known roll label` });
    }
    const feature = typeof row.feature === 'string' ? row.feature.trim() : '';
    const explicit = row.allow === true && typeof row.reason === 'string' && row.reason.trim() !== '';
    if (feature && !allowed.has(feature) && !explicit) {
      problems.push({ code: 'E_REPORT_FEATURE', path: p, detail: `${at}.feature "${feature}" is not in the release allowlist` });
    }
    if ((row.status === 'open' || row.status === 'allowlisted') && row.allow !== true) {
      problems.push({ code: 'E_REPORT_OPEN', path: p, detail: `${at} is ${row.status} but not allowlisted` });
    }
  }
  return problems;
}

function readText(cwd, rel, problems) {
  const full = path.join(cwd, rel);
  try {
    if (!fs.existsSync(full)) {
      problems.push({ code: 'E_IO', path: rel, detail: 'missing file' });
      return undefined;
    }
    return fs.readFileSync(full, 'utf8');
  } catch (err) {
    problems.push({ code: 'E_IO', path: rel, detail: err && err.message ? String(err.message) : 'read failed' });
    return undefined;
  }
}

function readJson(cwd, rel, problems) {
  const text = readText(cwd, rel, problems);
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text);
  } catch (err) {
    problems.push({ code: 'E_IO', path: rel, detail: 'invalid JSON: ' + (err && err.message ? err.message : 'parse error') });
    return undefined;
  }
}

/** Read allowlist, feedback doc and ledger under `cwd`; returns `{ allowlist, feedback, ledger, problems, paths }`. */
export function loadReleaseConfig({ cwd = process.cwd(), paths = null } = {}) {
  const base = typeof cwd === 'string' && cwd ? cwd : process.cwd();
  const cfgPaths = Object.assign({}, RELEASE_PATHS, isObj(paths) ? paths : null);
  const problems = [];
  const allowlist = readJson(base, cfgPaths.allowlist, problems);
  const feedback = readText(base, cfgPaths.feedback, problems);
  const ledger = readJson(base, cfgPaths.ledger, problems);
  return { allowlist, feedback, ledger, problems, paths: cfgPaths };
}

/** Run the full release drift gate, collecting every problem instead of throwing. */
export function checkRelease({ cwd = process.cwd(), manifest = null, now = null, paths = null } = {}) {
  const problems = [];
  const override = isObj(manifest);
  const complete = override && manifest.allowlist !== undefined && manifest.feedback !== undefined && manifest.ledger !== undefined;
  let loaded;
  if (complete) {
    loaded = { allowlist: manifest.allowlist, feedback: manifest.feedback, ledger: manifest.ledger, problems: [] };
  } else {
    loaded = loadReleaseConfig({ cwd, paths });
    if (override) {
      if (manifest.allowlist !== undefined) {
        loaded.allowlist = manifest.allowlist;
        loaded.problems = loaded.problems.filter(pr => pr.path !== RELEASE_PATHS.allowlist);
      }
      if (manifest.feedback !== undefined) {
        loaded.feedback = manifest.feedback;
        loaded.problems = loaded.problems.filter(pr => pr.path !== RELEASE_PATHS.feedback);
      }
      if (manifest.ledger !== undefined) {
        loaded.ledger = manifest.ledger;
        loaded.problems = loaded.problems.filter(pr => pr.path !== RELEASE_PATHS.ledger);
      }
    }
  }
  problems.push(...loaded.problems);
  if (loaded.allowlist !== undefined) problems.push(...validateAllowlist(loaded.allowlist, { now }));
  if (loaded.feedback !== undefined) problems.push(...validateFeedbackDoc(loaded.feedback, loaded.allowlist));
  if (loaded.ledger !== undefined) problems.push(...validatePlayerReports(loaded.ledger, loaded.allowlist));
  const allowed = allowedFeatures(loaded.allowlist);
  const headings = sectionsOf(loaded.feedback);
  let sections = 0;
  for (const name of REQUIRED_SECTIONS) if (headings.has(name.toLowerCase())) sections++;
  const reportRows = isObj(loaded.ledger) && Array.isArray(loaded.ledger.reports) ? loaded.ledger.reports.length : 0;
  return {
    ok: problems.length === 0,
    problems,
    checked: { features: allowed.size, allow: allowedOf(loaded.allowlist).length, reports: reportRows, feedback: sections },
  };
}

function parseArgs(argv) {
  const opts = { json: false, cwd: process.cwd(), now: null, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') opts.json = true;
    else if (a === '--cwd' && argv[i + 1]) opts.cwd = argv[++i];
    else if (a.startsWith('--cwd=')) opts.cwd = a.slice(6);
    else if (a === '--now' && argv[i + 1]) {
      const t = Date.parse(argv[++i]);
      opts.now = Number.isFinite(t) ? t : null;
    } else if (a.startsWith('--now=')) {
      const t = Date.parse(a.slice(6));
      opts.now = Number.isFinite(t) ? t : null;
    } else if (a === '--help' || a === '-h') opts.help = true;
  }
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log('usage: node tools/check-release.mjs [--json] [--cwd <dir>] [--now <iso>]');
    return;
  }
  const result = checkRelease({ cwd: opts.cwd, now: opts.now });
  if (opts.json) {
    process.stdout.write(JSON.stringify({ ok: result.ok, problems: result.problems }) + '\n');
  } else if (result.ok) {
    console.log(`release: ok (${result.checked.features} feature(s), ${result.checked.allow} allowlist row(s), ${result.checked.reports} report(s))`);
  } else {
    console.log(`release: ${result.problems.length} problem${result.problems.length === 1 ? '' : 's'}`);
    for (const pr of result.problems) console.log(`  ${pr.code} ${pr.path}: ${pr.detail}`);
  }
  process.exitCode = result.ok ? 0 : 1;
}

function isMain() {
  const invoked = process.argv[1] && path.resolve(process.argv[1]);
  if (!invoked) return false;
  const self = fileURLToPath(import.meta.url);
  return process.platform === 'win32' ? invoked.toLowerCase() === self.toLowerCase() : invoked === self;
}

if (isMain()) main();
