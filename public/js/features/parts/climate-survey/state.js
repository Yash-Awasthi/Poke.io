// Climate survey state: constants, CSS, UI cache, parsers and snapshot reader.
// Climate survey HUD strip and panel (client module for shared feature 'climate-survey').
import { CLIMATES, CLIMATE_BY_ID, climateSurveyFor, CLIMATE_CODEX_RULE, SEASON } from '/shared/climates.js';
import { REGIONS } from '/shared/regions.js';
import { COLORS } from '../../../tokens.js';

export const ID = 'climate-survey';
export const FEAT = ID;

export const TITLE = 'Climate Survey';
export const IDLE = 'Walk through climates to record them in the server-validated survey.';
export const NONE = 'No climate data yet';
export const HINT = 'Each region lists the climates its biomes can produce; visit all of them to complete the region survey.';
export const DONE = 'Survey complete';
export const FLASH = 'SURVEY COMPLETE';

export const CLIMATE_COLOR_KEYS = Object.freeze({
  alpine: 'info',
  highland: 'muted',
  temperate: 'green',
  woodland: 'green',
  wetland: 'info',
  tropical: 'amber',
  arid: 'gold',
  volcanic: 'red',
  cavern: 'purple',
  mist: 'muted',
});

export const CLIMATE_BIT = Object.freeze(Object.fromEntries(CLIMATES.map((c, i) => [c.id, i])));
export const MASK10 = 1023;
export const COUNT_MAX = 99;
export const FLASH_MS = 1800;
export const HUD_Y = 206;
export const HUD_H = 30;
export const HUD_W_MAX = 430;
export const FONT = '8px "Press Start 2P", "Courier New", monospace';
export const FLASH_FONT = '10px "Press Start 2P", "Courier New", monospace';

export const CSS_TEXT = [
  '#feat-climate-survey{position:fixed;left:8px;bottom:320px;max-width:300px;pointer-events:auto;z-index:45;box-sizing:border-box;background:var(--pk-surface);color:var(--pk-ink);border:var(--pk-bw-2) solid var(--pk-trim);border-radius:var(--pk-r-md);box-shadow:var(--pk-shadow-lip);padding:var(--pk-sp-4);font-family:var(--pk-font);font-size:var(--pk-text);line-height:var(--pk-leading);}',
  '#feat-climate-survey .cs-head{display:flex;justify-content:space-between;align-items:center;gap:var(--pk-sp-3);margin-bottom:var(--pk-sp-3);}',
  '#feat-climate-survey .cs-title{color:var(--pk-paper);background:var(--pk-trim);padding:var(--pk-sp-1) var(--pk-sp-2);border-radius:var(--pk-r-xs);}',
  '#feat-climate-survey .cs-toggle,#feat-climate-survey .btn.small{font-family:var(--pk-font);font-size:var(--pk-text);color:var(--pk-ink);background:var(--pk-surface);border:var(--pk-bw-2) solid var(--pk-trim);border-radius:var(--pk-r-sm);box-shadow:var(--pk-shadow-lip);cursor:pointer;padding:var(--pk-sp-2) var(--pk-sp-3);}',
  '#feat-climate-survey .btn.small:disabled{color:var(--pk-disabled-fg);box-shadow:none;cursor:default;opacity:.65;}',
  '#feat-climate-survey .cs-line{margin:0 0 var(--pk-sp-2);}',
  '#feat-climate-survey .cs-list{list-style:none;margin:0 0 var(--pk-sp-3);padding:0;}',
  '#feat-climate-survey .cs-row{display:flex;align-items:center;gap:var(--pk-sp-3);margin:0 0 var(--pk-sp-1);}',
  '#feat-climate-survey .dot{display:inline-block;flex:none;width:8px;height:8px;border:var(--pk-bw-1) solid var(--pk-ink);border-radius:var(--pk-r-xs);}',
  '#feat-climate-survey .cs-rule{margin:var(--pk-sp-2) 0;color:var(--pk-ink);}',
].join('\n');

export const UI = {
  seasonIdx: 0,
  seasonName: SEASON.names[0] || 'Winter',
  has: false,
  my: null,
  flashAt: -Infinity,
  lastRegionsDone: 0,
  lastComplete: false,
  lastId: null,
  open: true,
  lastState: null,
  dom: null,
};

export function toInt(v, fallback = 0) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : fallback;
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function popcount(mask) {
  let n = 0;
  for (let i = 0; i < CLIMATES.length; i++) {
    if (mask & (1 << i)) n++;
  }
  return n;
}

export function climateColor(id) {
  const key = CLIMATE_COLOR_KEYS[id];
  return (key && COLORS[key]) || COLORS.muted;
}

export function climateBit(id) {
  const i = CLIMATE_BIT[id];
  return typeof i === 'number' ? 1 << i : 0;
}

export function parseRow(row) {
  if (!Array.isArray(row)) return null;
  return {
    cmask: toInt(row[1], 0) & MASK10,
    seasons: clamp(toInt(row[2], 0), 0, 4),
    regionsDone: clamp(toInt(row[3], 0), 0, REGIONS.length),
    region: clamp(toInt(row[4], -1), -1, REGIONS.length - 1),
    rmask: toInt(row[5], 0) & MASK10,
    ci: clamp(toInt(row[6], -1), -1, CLIMATES.length - 1),
    have: clamp(toInt(row[7], 0), 0, COUNT_MAX),
    need: clamp(toInt(row[8], 0), 0, COUNT_MAX),
  };
}

export function regionIndex(state, my) {
  const r = my ? my.region : -1;
  if (r >= 0 && r < REGIONS.length) return r;
  const mr = toInt(state && state.me ? state.me.region : 0, 0);
  return mr >= 0 && mr < REGIONS.length ? mr : 0;
}

export function regionName(r) {
  return (REGIONS[r] && REGIONS[r].n) || 'Region ' + r;
}

export function reducedMotion() {
  try {
    if (typeof document !== 'undefined' && document.documentElement && document.documentElement.dataset && document.documentElement.dataset.motion === 'reduce') return true;
    if (typeof globalThis.matchMedia === 'function') return !!globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
  return false;
}

export function textWidth(ctx, s) {
  try {
    if (typeof ctx.measureText === 'function') {
      const m = ctx.measureText(s);
      if (m && Number.isFinite(m.width)) return m.width;
    }
  } catch {
    return String(s).length * 6;
  }
  return String(s).length * 6;
}

export function canInspect(state) {
  return !!(state && typeof state.send === 'function' && state.me && !state.me.dead && state.id != null);
}

export function resetSurvey() {
  UI.has = false;
  UI.my = null;
  UI.flashAt = -Infinity;
  UI.lastRegionsDone = 0;
  UI.lastComplete = false;
  UI.lastId = null;
}

export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  const frag = (state.f && typeof state.f === 'object' && state.f[FEAT]) || (f && typeof f === 'object' && f[FEAT]) || null;
  if (!frag || !Array.isArray(frag.r)) {
    resetSurvey();
    UI.seasonIdx = 0;
    UI.seasonName = SEASON.names[0] || 'Winter';
    return;
  }
  const s = clamp(toInt(frag.s, 0), 0, 3);
  UI.seasonIdx = s;
  UI.seasonName = (typeof frag.sn === 'string' && frag.sn) || SEASON.names[s] || 'Winter';
  UI.has = true;
  const id = state.id ?? null;
  if (id !== UI.lastId) {
    UI.lastId = id;
    UI.flashAt = -Infinity;
    UI.lastRegionsDone = 0;
    UI.lastComplete = false;
  }
  let row = null;
  if (id != null) {
    for (const raw of frag.r) {
      if (Array.isArray(raw) && raw[0] === id) {
        row = raw;
        break;
      }
    }
  }
  if (!row) {
    UI.my = null;
    UI.flashAt = -Infinity;
    UI.lastRegionsDone = 0;
    UI.lastComplete = false;
    return;
  }
  const my = parseRow(row);
  UI.my = my;
  const now = Number.isFinite(state.now) ? state.now : 0;
  const complete = my.need > 0 && my.have >= my.need;
  if (my.regionsDone > UI.lastRegionsDone || (complete && !UI.lastComplete)) {
    UI.flashAt = now;
  }
  UI.lastRegionsDone = my.regionsDone;
  UI.lastComplete = complete;
}
