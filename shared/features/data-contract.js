// Shared feature: data contract.
//
// Validates a world's loaded tables once at boot through data-schema.js,
// computes the manifest version plus bounded coded issue list, and flags a
// version mismatch when `world.opts.dataVersion` differs from the manifest.
// Default worlds publish no snapshot fragment; a mismatched world, a player
// who asked for diagnostics, or `world.opts.dataContract === true` does.
//
// Properties:
// - Read-only: reads world.d and world.opts. Never mutates world.d or world state
//   beyond its own WeakMap entry and the per-player `shown` set.
// - Deterministic: zero RNG draws, zero Date/DOM access, no timers.
// - Bounded: at most MAX_ISSUES rows, clipped fields, fragment <= 2 KB UTF-8.

import { validateData, manifestOf } from '../data-schema.js';

export const ID = 'data-contract';
export const MAX_ISSUES = 8;
export const CODE_MAX = 24;
export const RULE_MAX = 32;
export const ID_MAX = 64;
export const PATH_MAX = 64;
export const EXPECT_MAX = 64;
export const FRAGMENT_MAX_BYTES = 2048;

const TABLE_ORDER = ['pokemon', 'species', 'moves', 'types', 'growth', 'abilities'];
const STATE = new WeakMap();

const isWorld = w => w !== null && (typeof w === 'object' || typeof w === 'function');
const isRecord = v => v !== null && typeof v === 'object' && !Array.isArray(v);

function text(v) {
  try {
    return typeof v === 'string' ? v : String(v);
  } catch {
    return '?';
  }
}

function clip(v, max) {
  const s = text(v === undefined || v === null ? '' : v);
  return s.length > max ? s.slice(0, max) : s;
}

function utf8Bytes(str) {
  let n = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

function copyCounts(counts) {
  const out = {};
  for (const name of TABLE_ORDER) {
    const n = isRecord(counts) ? counts[name] : undefined;
    out[name] = typeof n === 'number' && Number.isFinite(n) ? n : 0;
  }
  return out;
}

function issueRow(p) {
  const src = isRecord(p) ? p : {};
  return [clip(src.code, CODE_MAX), clip(src.rule, RULE_MAX), clip(src.id, ID_MAX), clip(src.path, PATH_MAX)];
}

function build(world) {
  const data = isWorld(world) ? world.d : null;
  let report = null;
  let manifest = null;
  try {
    report = validateData(data);
  } catch {
    report = null;
  }
  try {
    manifest = manifestOf(data);
  } catch {
    manifest = null;
  }
  const problems = report && Array.isArray(report.problems) ? report.problems : [];
  const issues = [];
  for (let i = 0; i < problems.length && issues.length < MAX_ISSUES; i++) issues.push(issueRow(problems[i]));
  const opts = isWorld(world) && isRecord(world.opts) ? world.opts : null;
  const expect = opts && typeof opts.dataVersion === 'string' ? opts.dataVersion : undefined;
  const v = manifest && typeof manifest.v === 'string' ? manifest.v : '000000000000';
  return {
    ok: !!(report && report.ok === true),
    v,
    counts: copyCounts(manifest ? manifest.counts : null),
    issues,
    mismatch: expect !== undefined && expect !== v,
    expect,
    shown: new Set(),
  };
}

function stateOf(world) {
  if (!isWorld(world)) return null;
  let st = STATE.get(world);
  if (!st) {
    st = build(world);
    STATE.set(world, st);
  }
  return st;
}

function copyIssues(issues) {
  const out = [];
  for (const row of issues) out.push(row.slice());
  return out;
}

// Returns a copy of the per-world contract state for tools and tests.
export function contractOf(world) {
  const st = stateOf(world);
  if (!st) return null;
  return {
    ok: st.ok,
    v: st.v,
    counts: copyCounts(st.counts),
    issues: copyIssues(st.issues),
    mismatch: st.mismatch,
    expect: st.expect,
    shown: new Set(st.shown),
  };
}

// Returns up to `limit` coded issue rows as `[code, rule, id, path]`.
export function issueList(world, limit = MAX_ISSUES) {
  const st = stateOf(world);
  if (!st) return [];
  let n = typeof limit === 'number' && Number.isFinite(limit) ? Math.floor(limit) : MAX_ISSUES;
  if (n < 0) n = 0;
  if (n > MAX_ISSUES) n = MAX_ISSUES;
  const out = [];
  for (let i = 0; i < st.issues.length && i < n; i++) out.push(st.issues[i].slice());
  return out;
}

function fragmentFrom(st) {
  const frag = {
    ok: st.ok,
    v: st.v,
    counts: copyCounts(st.counts),
    issues: copyIssues(st.issues),
    mismatch: st.mismatch ? 1 : 0,
  };
  if (st.mismatch && st.expect !== undefined) frag.expect = clip(st.expect, EXPECT_MAX);
  while (frag.issues.length > 0 && utf8Bytes(JSON.stringify(frag)) > FRAGMENT_MAX_BYTES) frag.issues.pop();
  return frag;
}

// Builds the client/tools fragment: `{ ok, v, counts, issues, mismatch, expect? }`.
export function contractFragment(world) {
  const st = stateOf(world);
  if (!st) return undefined;
  return fragmentFrom(st);
}

function summaryLine(st) {
  return 'Data: ' + st.v + ' ' + (st.ok ? 'ok' : st.issues.length + ' issue(s)');
}

function checkLine(st) {
  const base = st.mismatch ? 'Data version differs: expected ' + clip(st.expect, EXPECT_MAX) + ', got ' + st.v : summaryLine(st);
  if (st.issues.length === 0) return base;
  const first = st.issues[0];
  return base + ' - first ' + first[0] + ' ' + first[1] + ' ' + first[2];
}

function pushText(world, p, line) {
  if (!isWorld(world) || !world.fx || typeof world.fx.push !== 'function') return;
  const px = p && typeof p.x === 'number' && Number.isFinite(p.x) ? Math.round(p.x) : 0;
  const py = p && typeof p.y === 'number' && Number.isFinite(p.y) ? Math.round(p.y) : 0;
  world.fx.push({ k: 'txt', id: p && p.id !== undefined ? p.id : 0, x: px, y: py, s: text(line) });
}

export function init(world) {
  stateOf(world);
}

export function input(world, p, msg) {
  try {
    if (!isWorld(world) || !msg || msg.f !== ID) return;
    const st = stateOf(world);
    if (!st) return;
    const pid = p && p.id !== undefined ? p.id : undefined;
    if (msg.op === 'show') {
      if (pid === undefined) return;
      st.shown.add(pid);
      pushText(world, p, summaryLine(st));
    } else if (msg.op === 'hide') {
      if (pid !== undefined) st.shown.delete(pid);
    } else if (msg.op === 'check') {
      pushText(world, p, checkLine(st));
    }
  } catch {
    return;
  }
}

export function snapshot(world, p) {
  if (!isWorld(world)) return undefined;
  const st = stateOf(world);
  if (!st) return undefined;
  const opts = isRecord(world.opts) ? world.opts : null;
  const pid = p && p.id !== undefined ? p.id : undefined;
  const visible = st.mismatch || (opts !== null && opts.dataContract === true) || (pid !== undefined && st.shown.has(pid));
  return visible ? fragmentFrom(st) : undefined;
}

export default { id: ID, on: true, init, input, snapshot };
