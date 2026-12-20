// Client HUD strip for biome natives: biome name, native type chips, sighting
// counter and the Lure cooldown dial. No DOM; canvas only.
// State holder: S is the parent default export object; setCurrent/getCurrent
// keep the last snapshot fragment for fallback drawing without `this`.

export const BIOME_NAMES = Object.freeze(['Route', 'Forest', 'Volcano', 'Snowfield', 'Marsh', 'Cave', 'Desert', 'Islands', 'Hills', 'City', 'Haunted Grounds', 'Beach']);

export const TYPE_COLORS = Object.freeze({
  grass: '#7bd88f',
  bug: '#a3c559',
  fire: '#ff7b4a',
  water: '#4aa3ff',
  ice: '#8fd8ff',
  poison: '#c58bff',
  rock: '#c9a24a',
  dark: '#7a6a8a',
  ground: '#d9b36c',
  fighting: '#d97b6a',
  electric: '#ffe066',
  steel: '#b8c2cc',
  normal: '#e8d7a8',
  flying: '#9fc6ff',
  ghost: '#9a8fbf',
  psychic: '#ff8fb3',
  dragon: '#7b8cff',
  fairy: '#ffb3d9',
});
export const TYPE_FALLBACK = '#b8b8b8';

export const STRIP_W = 210;
export const STRIP_H = 46;
export const STRIP_GAP = 200;
export const CHIP_W = 48;
export const CHIP_H = 14;
export const CHIP_GAP = 4;
export const DIAL_R = 13;
export const COOLDOWN = 25;
export const READY_COLOR = '#7bd88f';
export const COOL_COLOR = '#9aa1ad';
export const TRACK_COLOR = 'rgba(255,255,255,0.18)';
export const PANEL_COLOR = 'rgba(16,18,26,0.74)';
export const TEXT_COLOR = '#f4f1e6';
export const CHIP_TEXT = '#14161c';
export const FONT = 'ui-sans-serif, system-ui, sans-serif';

let current = null;

export function clamp01(x) {
  if (!Number.isFinite(x)) return 0;
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

export const S = { v: null };

export function setCurrent(v) {
  current = v;
}

export function getCurrent() {
  return current;
}
