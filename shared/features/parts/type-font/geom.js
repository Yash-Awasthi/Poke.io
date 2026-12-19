import { TYPE_COLORS } from '../../../rules.js';
import { REGIONS } from '../../../regions.js';
import { TILE } from '../../../map.js';

export const TYPE_KEYS = Object.freeze(Object.keys(TYPE_COLORS));
export const FONT_R = TILE * 3.75;
export const SHOW_R = TILE * 16.25;
export const SHOW_CAP = 6;
export const ATTUNE_CD = 1.5;
export const OFFSET = TILE * 1.5;
export const ORB_DX = TILE * 0.75;
export const HUMANS_MAX = 4;
export const FONT_DONE = 1;
export const TXT = Object.freeze({
  noFont: 'No type fonts in this world.',
  noNear: 'No type font nearby — find the shrine beside a region town.',
  already: type => `The ${type} font is already attuned.`,
  mismatch: type => `Your partner must share the ${type} type to attune this font.`,
  attuned: (type, count) => `Attuned to the ${type} font! (${count}/${REGIONS.length})`,
  cooldown: seconds => `Font hums… wait ${seconds}s.`,
  worldFirst: (name, type) => `${name} lit the ${type} font!`,
  noTypes: 'No partner type to offer.',
});

export function hash32(...parts) {
  let h = 0x811c9dc5;
  for (let i = 0; i < parts.length; i++) {
    const s = String(parts[i]);
    for (let j = 0; j < s.length; j++) {
      h ^= s.charCodeAt(j);
      h = Math.imul(h, 0x01000193);
    }
    h ^= 0x1f;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function finite(v) {
  return Number.isFinite(v) ? v : 0;
}

export function human(p) {
  return !!p && !p.wild && !p.npc && !p.bot && p.id != null;
}

export function trainerName(p) {
  return String(p?.name || 'Trainer').slice(0, 14);
}

export function maskOf(p) {
  if (!p) return 0;
  return Number.isFinite(p.fonts) ? p.fonts >>> 0 : 0;
}

export function attunedCount(mask) {
  const bits = Number.isFinite(mask) ? mask >>> 0 : 0;
  let count = 0;
  for (let r = 0; r < REGIONS.length; r++) {
    if ((bits & (1 << r)) !== 0) count++;
  }
  return count;
}

export function hasFontBit(mask, r) {
  if (!Number.isInteger(r) || r < 0 || r >= REGIONS.length) return false;
  return (Number(mask) & (1 << r)) !== 0;
}

export function withFontBit(mask, r) {
  return (Number(mask) | (1 << r)) >>> 0;
}

export function squaredDistance(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

export function withinRadius(ax, ay, bx, by, radius) {
  return squaredDistance(ax, ay, bx, by) <= radius * radius;
}

export function validFont(f) {
  return !!f && Number.isFinite(f.x) && Number.isFinite(f.y);
}

export function playerCoords(p) {
  const x = finite(p && p.x);
  const y = finite(p && p.y);
  return { x, y };
}

export function compareFontRegion(a, b) {
  const ar = a && Number.isFinite(a.r) ? a.r : Infinity;
  const br = b && Number.isFinite(b.r) ? b.r : Infinity;
  return ar - br;
}

export function compareIds(a, b) {
  const x = a && a.id;
  const y = b && b.id;
  if (x === y) return 0;
  if (typeof x === 'number' && typeof y === 'number') return x - y;
  const sx = String(x);
  const sy = String(y);
  if (sx < sy) return -1;
  if (sx > sy) return 1;
  return 0;
}

export function pushFx(world, item) {
  if (!world || typeof world !== 'object' || !item) return false;
  if (!Array.isArray(world.fx)) world.fx = [];
  world.fx.push(item);
  return true;
}

export function pushTxt(world, p, s) {
  return pushFx(world, { k: 'txt', id: p && p.id, s });
}

export function pushFeed(world, s) {
  return pushFx(world, { k: 'feed', s });
}

export function townsForRegion(towns, r) {
  if (!Array.isArray(towns)) return [];
  const list = [];
  for (let i = 0; i < towns.length; i++) {
    const t = towns[i];
    if (!t || t.region !== r) continue;
    if (!Number.isFinite(t.x) || !Number.isFinite(t.y)) continue;
    list.push(t);
  }
  return list;
}

function fontOffset(seed, salt, r) {
  const span = OFFSET * 2 + 1;
  return (hash32(seed, salt, r) % span) - OFFSET;
}

function fontTypeFor(seed, r) {
  const idx = hash32(seed, 'font-type', r) % TYPE_KEYS.length;
  return TYPE_KEYS[idx];
}

function makeFont(r, type, town, dx, dy) {
  return {
    r,
    type,
    x: Math.round(finite(town.x) + dx),
    y: Math.round(finite(town.y) + dy),
  };
}

export function buildFonts(world) {
  const seed = world && world.seed;
  const towns = world && Array.isArray(world.towns) ? world.towns : [];
  const fonts = [];
  for (let r = 0; r < REGIONS.length; r++) {
    const list = townsForRegion(towns, r);
    if (!list.length) continue;
    const idx = hash32(seed, 'font-town', r) % list.length;
    const town = list[idx];
    const dx = fontOffset(seed, 'font-dx', r);
    const dy = fontOffset(seed, 'font-dy', r);
    const type = fontTypeFor(seed, r);
    fonts.push(makeFont(r, type, town, dx, dy));
  }
  return fonts;
}

export function nearestFont(fonts, x, y, radius = FONT_R) {
  if (!Array.isArray(fonts) || !fonts.length) return null;
  const px = finite(x);
  const py = finite(y);
  let best = null;
  let bestD2 = Infinity;
  let bestR = Infinity;
  for (let i = 0; i < fonts.length; i++) {
    const f = fonts[i];
    if (!validFont(f)) continue;
    const d2 = squaredDistance(f.x, f.y, px, py);
    const fr = Number.isFinite(f.r) ? f.r : Infinity;
    const closer = d2 < bestD2;
    const tie = d2 === bestD2 && fr < bestR;
    if (!closer && !tie) continue;
    best = f;
    bestD2 = d2;
    bestR = fr;
  }
  if (!best) return null;
  const dist = Math.sqrt(bestD2);
  if (dist > radius) return null;
  return { font: best, dist, d2: bestD2 };
}
