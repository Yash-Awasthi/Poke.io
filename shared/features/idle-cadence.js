// Idle cadence: pure helper that maps an entity's status and HP ratio to a motion-cadence
// multiplier. No hooks, no snapshot, no world RNG, no DOM or clock reads.
export const IDLE = Object.freeze({
  frozen: 0,
  slow: 0.5,
  normal: 1,
  lowHpPct: 25,
  slowStatuses: Object.freeze(['sleep', 'paralysis']),
  frozenStatuses: Object.freeze(['freeze']),
});

export const CUE_IDS = Object.freeze([0, 1, 2]);

function normStatus(status) {
  return typeof status === 'string' ? status.trim().toLowerCase() : '';
}

/**
 * Motion cadence for an entity: 0 frozen/static, 0.5 slowed, 1 normal.
 * Never throws; malformed status/hpRatio fall back to normal.
 */
export function cadenceFor(status, hpRatio, reducedMotion = false) {
  const st = normStatus(status);
  const ratio = typeof hpRatio === 'number' && Number.isFinite(hpRatio) && hpRatio >= 0 ? hpRatio : 1;
  if (reducedMotion === true) return IDLE.frozen;
  if (IDLE.frozenStatuses.includes(st)) return IDLE.frozen;
  if (IDLE.slowStatuses.includes(st)) return IDLE.slow;
  if (ratio <= IDLE.lowHpPct / 100) return IDLE.slow;
  return IDLE.normal;
}

/**
 * Sinusoidal cue phase in -1..1 for a cadence and time. Zero cadence or
 * non-finite input stays static at 0; a seed offsets the phase deterministically.
 */
export function phaseFor(cadence, nowMs, seed = 0) {
  if (typeof cadence !== 'number' || !Number.isFinite(cadence) || cadence <= 0) return 0;
  if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) return 0;
  const offset = (typeof seed === 'number' && Number.isFinite(seed) ? seed % 7 : 0) * 0.9;
  const out = Math.sin((nowMs / 1000) * Math.PI * 2 * cadence + offset);
  return Number.isFinite(out) ? Math.max(-1, Math.min(1, out)) : 0;
}

/**
 * Non-colour status cue mode: 'static' for freeze, 'pulse' for pulse-tinted
 * statuses, 'none' otherwise. Pure string, no colour values.
 */
export function statusTintMode(status) {
  const st = normStatus(status);
  if (st === 'freeze') return 'static';
  if (st === 'burn' || st === 'poison' || st === 'paralysis' || st === 'sleep') return 'pulse';
  return 'none';
}

export default { id: 'idle-cadence', on: true };
