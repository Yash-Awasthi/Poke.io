// Health endpoint (E1 / M6.1.1): bounded tick ring percentiles, JSON snapshot, one-line structured log, and the real
// server's GET /health plus its periodic log line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHealth, formatHealthLog, percentile } from '../server/health.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = path.join(ROOT, 'test/fixtures/game.fixture.json');

function boot(t, env = {}) {
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: '0', DATA: FIXTURE, BOTS: '0', ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  t.after(() => child.kill());
  let out = '',
    err = '';
  child.stderr.on('data', d => {
    err += d;
  });
  return new Promise((res, rej) => {
    const timer = setTimeout(() => rej(new Error(`server did not report READY in 30s: ${out}${err}`)), 30000);
    child.stdout.on('data', d => {
      out += d;
      const m = /READY (\d+)/.exec(out);
      if (m) {
        clearTimeout(timer);
        res({ port: +m[1], child, log: () => out });
      }
    });
    child.on('exit', c => {
      clearTimeout(timer);
      rej(new Error(`server exited ${c}: ${out}${err}`));
    });
  });
}

const get = (port, p) =>
  new Promise((res, rej) => {
    const req = http.get({ host: '127.0.0.1', port, path: p }, r => {
      let body = '';
      r.setEncoding('utf8');
      r.on('data', d => (body += d));
      r.on('end', () => res({ status: r.statusCode, type: r.headers['content-type'], cache: r.headers['cache-control'], body }));
    });
    req.on('error', rej);
  });

test('createHealth keeps a bounded ring and reports p50/p99/max', () => {
  let now = 10_000;
  const h = createHealth({
    startedAt: 0,
    ring: 4,
    now: () => now,
    memory: () => ({ rss: 200 * 1048576, heapUsed: 50 * 1048576 }),
  });
  h.record();
  h.record(NaN);
  h.record(-1);
  for (const ms of [1, 2, 3, 4, 5]) h.record(ms);
  const stats = h.stats();
  assert.equal(stats.n, 5, 'only valid durations are counted');
  assert.equal(stats.window, 4, 'the ring keeps the newest four');
  assert.deepEqual(stats, { n: 5, window: 4, p50: 3, p99: 5, max: 5 });
  assert.equal(percentile([1, 2, 3, 4], 0.5), 2);
  assert.equal(percentile([], 0.5), 0);
  h.error();
  now = 60_000;
  const snap = h.snapshot({ players: 2, bots: 3 });
  assert.equal(snap.ok, true);
  assert.equal(snap.uptimeSec, 60);
  assert.equal(snap.memoryMB, 200);
  assert.equal(snap.heapMB, 50);
  assert.equal(snap.errors, 1);
  assert.equal(snap.players, 2);
  assert.equal(snap.bots, 3);
  const line = formatHealthLog(snap);
  assert.match(line, /^health ok=1 uptime_s=60 players=2 viewers=0 bots=3 orbs=0 tick_p50_ms=3 tick_p99_ms=5 tick_max_ms=5 heap_mb=50 rss_mb=200 errors=1$/);
});

test('GET /health returns a JSON snapshot and the per-minute log line is structured', async t => {
  const { port, log } = await boot(t, { HEALTH_LOG_MS: '120' });
  await new Promise(r => setTimeout(r, 120));
  const r = await get(port, '/health');
  assert.equal(r.status, 200);
  assert.match(r.type, /application\/json/);
  assert.equal(r.cache, 'no-store');
  const body = JSON.parse(r.body);
  assert.equal(body.ok, true);
  assert.equal(typeof body.uptimeSec, 'number');
  assert.equal(body.mode, 'ffa');
  assert.equal(body.players, 0);
  assert.equal(body.viewers, 0);
  assert.ok(Number.isFinite(body.tick.p50) && Number.isFinite(body.tick.p99) && Number.isFinite(body.tick.max));
  assert.ok(body.tick.n >= 1, 'the tick loop recorded at least one tick');
  assert.ok(body.memoryMB > 0 && body.heapMB > 0);
  assert.equal(typeof body.orbs, 'number');

  const until = Date.now() + 3000;
  while (!/^health ok=1 /m.test(log()) && Date.now() < until) await new Promise(r => setTimeout(r, 50));
  assert.match(log(), /^health ok=1 uptime_s=\d+ players=0 viewers=0 bots=0 orbs=\d+ tick_p50_ms=[\d.]+ tick_p99_ms=[\d.]+ tick_max_ms=[\d.]+ heap_mb=[\d.]+ rss_mb=[\d.]+ errors=0$/m);
});

test('HEALTH_LOG=0 disables the periodic line', async t => {
  const { port, log } = await boot(t, { HEALTH_LOG: '0' });
  await new Promise(r => setTimeout(r, 400));
  assert.equal(/^health ok=/m.test(log()), false);
  const r = await get(port, '/health');
  assert.equal(r.status, 200);
});
