// 27-1a Run nodes: deterministic five-depth roguelike node path and finale.
// Offers come from hash32 only (zero world RNG); per-world state lives in S @ WeakMap.
// Player stats are written only through world.gain / world.gainBond / world.spawnOrb.

export const RUN = Object.freeze({
  depths: 5,
  chooseDepth: 4,
  bossNeed: 3,
  expBase: 2,
  expStep: 1,
  bossExpMul: 10,
  bondNode: 1,
  bondFinal: 3,
  orbFinal: 'rare-candy',
  orbDx: 28,
  rowCap: 16,
  historyCap: 4,
});

export const ROOMS = Object.freeze([
  Object.freeze({ id: 'skirmish', n: 'Skirmish', need: 2, desc: 'KO 2 wild Pokemon' }),
  Object.freeze({ id: 'harvest', n: 'Harvest', need: 4, desc: 'Pick up 4 orbs' }),
  Object.freeze({ id: 'explore', n: 'Explore', need: 1, desc: 'Discover 1 exploration site' }),
  Object.freeze({ id: 'duel', n: 'Duel', need: 1, desc: 'Win 1 catch duel' }),
  Object.freeze({ id: 'boss', n: 'Boss Rush', need: 3, desc: 'KO 3 wild Pokemon' }),
]);

export function roomName(i) {
  const r = ROOMS[i];
  return r ? r.n : 'Room';
}

export function inspectText(row) {
  if (!row || typeof row !== 'object') return 'Idle. Wins 0, fails 0.';
  const wins = Math.max(0, row.wins | 0);
  const fails = Math.max(0, row.fails | 0);
  if (row.active) {
    const depth = Math.max(0, row.depth | 0);
    if (row.room != null) {
      const info = ROOMS[row.room | 0];
      if (info) {
        return `Depth ${depth + 1}/${RUN.depths}: ${info.n} ${row.have | 0}/${row.need | 0} (${info.desc})`;
      }
    }
    if (Array.isArray(row.offer) && row.offer.length >= 2) {
      const a = ROOMS[row.offer[0] | 0];
      const b = ROOMS[row.offer[1] | 0];
      if (a && b) return `Depth ${depth + 1}/${RUN.depths}: [0] ${a.n} (${a.desc}) or [1] ${b.n} (${b.desc})`;
    }
    return `Depth ${depth + 1}/${RUN.depths}: run active.`;
  }
  return `Idle. Wins ${wins}, fails ${fails}.`;
}

export const MSG = Object.freeze({
  start: 'Run started! Pick a room for depth 1.',
  choose: (rowA, rowB) => `Choose a room: [0] ${rowA} or [1] ${rowB}`,
  picked: (name, need) => `${name} selected: ${need} to clear.`,
  progress: (name, have, need) => `${name} ${have}/${need}`,
  cleared: (name, exp) => `${name} cleared! +${Math.round(Number(exp) || 0)} EXP`,
  finale: () => `Boss Rush finale: KO ${RUN.bossNeed} wild Pokemon!`,
  complete: exp => `Run complete! +${Math.round(Number(exp) || 0)} EXP, +${RUN.bondFinal} bond and a Rare Candy!`,
  failed: depth => `Run failed at depth ${(depth | 0) + 1}. No reward.`,
  abandoned: name => `${name} abandoned the run.`,
  busy: () => 'Run unavailable right now.',
  badChoice: () => 'Pick room 0 or 1.',
  notActive: mode => (mode === 'start' ? 'A run is already active; finish or abandon it first.' : 'No active run.'),
  feedWin: (who, n) => `${who} cleared a full run! (${n | 0} run wins)`,
  inspect: row => inspectText(row),
});

export function isObj(v) {
  return (typeof v === 'object' && v !== null) || typeof v === 'function';
}

// FNV-1a 32-bit over all parts; no RNG, no Date.
export function hash32(...parts) {
  let h = 2166136261 >>> 0;
  for (let k = 0; k < parts.length; k++) {
    const s = String(parts[k]);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    h ^= 31;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function clampInt(v, lo, hi) {
  const n = Math.trunc(Number(v));
  if (!Number.isFinite(n)) return lo;
  if (n < lo) return lo;
  if (n > hi) return hi;
  return n;
}

export function offerFor(world, p, depth, runId) {
  if ((depth | 0) >= RUN.chooseDepth) return null;
  const seed = world ? world.seed : 0;
  const pid = p ? p.id : 0;
  const a = hash32(seed, 'run', runId, depth, 'a', pid) % 4;
  const b = (a + 1 + (hash32(seed, 'run', runId, depth, 'b', pid) % 3)) % 4;
  return [a, b];
}

export function chunkFor(world, p) {
  if (!world || !p || typeof world.lvlChunk !== 'function') return 0;
  const v = world.lvlChunk(p);
  return Number.isFinite(v) && v > 0 ? v : 0;
}
