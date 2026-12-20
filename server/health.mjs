// Process health: a bounded ring of recent tick durations, a JSON snapshot for GET /health, and a one-line
// structured log formatter for the periodic server log. Pure apart from the optional clock/memory readers.
export const TICK_RING = 240;

export function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[i];
}

const round = n => Math.round(n * 100) / 100;

export function createHealth({ startedAt = Date.now(), ring = TICK_RING, memory = () => process.memoryUsage(), now = Date.now } = {}) {
  const ticks = [];
  let total = 0;
  let errors = 0;
  return {
    record(ms) {
      if (!Number.isFinite(ms) || ms < 0) return;
      ticks.push(ms);
      if (ticks.length > ring) ticks.shift();
      total++;
    },
    error() {
      errors++;
    },
    stats() {
      const sorted = [...ticks].sort((a, b) => a - b);
      return {
        n: total,
        window: sorted.length,
        p50: round(percentile(sorted, 0.5)),
        p99: round(percentile(sorted, 0.99)),
        max: round(sorted[sorted.length - 1] ?? 0),
      };
    },
    snapshot(extra = {}) {
      const at = now();
      const mem = memory() || {};
      return {
        ok: true,
        uptimeSec: Math.max(0, Math.round((at - startedAt) / 1000)),
        at: new Date(at).toISOString(),
        tick: this.stats(),
        memoryMB: round((mem.rss || 0) / 1048576),
        heapMB: round((mem.heapUsed || 0) / 1048576),
        errors,
        ...extra,
      };
    },
  };
}

export function formatHealthLog(snap) {
  const t = snap?.tick || {};
  return (
    `health ok=${snap?.ok ? 1 : 0} uptime_s=${snap?.uptimeSec ?? 0}` +
    ` players=${snap?.players ?? 0} viewers=${snap?.viewers ?? 0} bots=${snap?.bots ?? 0} orbs=${snap?.orbs ?? 0}` +
    ` tick_p50_ms=${t.p50 ?? 0} tick_p99_ms=${t.p99 ?? 0} tick_max_ms=${t.max ?? 0}` +
    ` heap_mb=${snap?.heapMB ?? 0} rss_mb=${snap?.memoryMB ?? 0} errors=${snap?.errors ?? 0}`
  );
}
