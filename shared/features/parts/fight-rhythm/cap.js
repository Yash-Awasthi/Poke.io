export const RHYTHM = Object.freeze({
  open: 0.35,
  step: 0.05,
  max: 0.45,
  crit: 0.05,
  stale: 0.35,
  chainWin: 1.5,
  chainAnnounce: 4,
  best: 4,
});

export const STREAK_TTL = 2.5;
export const ANNOUNCE_COOLDOWN = 6;
export const SNAPSHOT_MAX = 8;
export const SNAPSHOT_N_CAP = 6;

export function hitCap(prevN, crit, stale) {
  if (stale) return RHYTHM.stale;
  const n = Math.max(0, Math.min(RHYTHM.best, prevN | 0));
  return Math.min(RHYTHM.max, RHYTHM.open + RHYTHM.step * n + (crit ? RHYTHM.crit : 0));
}
