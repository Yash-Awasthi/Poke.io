// Radar sonar client: right-edge sonar card, Numpad5 ping key and HUD panel for the
// shared radar-sonar feature fragment `{ r: [[pid, pings, cdLeftSec, [[name, distPx, deg]]]] }`.

export const ID = 'radar-sonar';
export const TITLE = 'Radar Sonar';
export const RULE = 'Press Numpad5 to ping: lists up to 3 nearest living non-boss wilds within 650 px ' + 'with distance and bearing (0° east, 90° south, 180° west, 270° north); 10 s cooldown.';
export const KEY_LABEL = 'Numpad5';
export const ROW_CAP = 4;
export const BLIP_CAP = 3;
export const CARD_W = 226;
export const CARD_H = 64;
export const SWEEP_MS = 900;

export const NAME_MAX = 14;
export const DIST_MAX = 650;
export const CD_MAX = 10;
export const CARD_X_PAD = 12;
export const CARD_Y = 116;
export const SWEEP_GROW = 16;

export const UI = { t: -1, id: null, row: null, prevPings: 0, pingAt: -1e9, html: '', el: null };

/**
 * Reset snapshot-derived cache while keeping the lazily created panel element.
 */
export function resetUI() {
  UI.t = -1;
  UI.id = null;
  UI.row = null;
  UI.prevPings = 0;
  UI.pingAt = -1e9;
}

// Coerce a value to a finite number or 0.
export function finite(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

// Read a finite millisecond timestamp from client state.
export function nowOf(state) {
  return finite(state && state.now);
}

// Clamp a number into the inclusive range.
export function clamp(v, lo, hi) {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

// Validate one fragment blip triple `[name, distPx, deg]`.
export function readBlip(raw) {
  if (!Array.isArray(raw) || raw.length < 3) return null;
  if (raw[0] == null) return null;
  const name = String(raw[0]).slice(0, NAME_MAX);
  if (!name) return null;
  const dist = clamp(Math.round(finite(raw[1])), 0, DIST_MAX);
  const deg = ((Math.round(finite(raw[2])) % 360) + 360) % 360;
  return [name, dist, deg];
}

/**
 * Locate and validate the local player's row in the radar-sonar fragment.
 * @param {object | null | undefined} f snapshot fragment map
 * @param {number | string | null | undefined} id local player id
 * @returns {{ pings: number, cd: number, blips: Array<[string, number, number]> } | null} row
 */
export function rowFrom(f, id) {
  if (id == null || !f || typeof f !== 'object') return null;
  const frag = f[ID];
  const rows = frag && Array.isArray(frag.r) ? frag.r : null;
  if (!rows) return null;
  const cap = Math.min(rows.length, ROW_CAP);
  let raw = null;
  for (let i = 0; i < cap; i++) {
    const row = rows[i];
    if (Array.isArray(row) && row[0] === id) {
      raw = row;
      break;
    }
  }
  if (!raw) return null;
  const pings = Math.max(0, Math.floor(finite(raw[1])));
  const cd = clamp(Math.round(finite(raw[2])), 0, CD_MAX);
  const blips = [];
  const list = Array.isArray(raw[3]) ? raw[3] : [];
  for (let i = 0; i < list.length && blips.length < BLIP_CAP; i++) {
    const blip = readBlip(list[i]);
    if (blip) blips.push(blip);
  }
  return { pings, cd, blips };
}

/**
 * Track snapshot changes, ping bumps and cache resets. Never sends.
 * @param {object} state client state
 * @param {object | null | undefined} f snapshot fragment map
 */
export function onSnapshot(state, f) {
  try {
    if (!state || typeof state !== 'object') return;
    const id = state.id == null ? null : state.id;
    const t = finite(state.snap && state.snap.t);
    if (UI.id !== id || t < UI.t) resetUI();
    UI.t = t;
    UI.id = id;
    const now = nowOf(state);
    const next = rowFrom(f, id);
    if (next && next.pings > UI.prevPings) UI.pingAt = now;
    UI.prevPings = next ? next.pings : 0;
    UI.row = next;
  } catch {
    // Snapshot hooks must never throw into the render loop.
  }
}
