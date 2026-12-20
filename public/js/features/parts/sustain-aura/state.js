// Sustain aura HUD: orbit motes, stack bar, bench mend row and Second Wind pip. Canvas only, no DOM.
export const HOT_GREEN = '#7bd88f';
export const WIND_YELLOW = '#ffe066';
export const WIND_GREY = '#6b7280';
export const BAR_W = 72;
export const BAR_H = 10;
export const SEG_W = BAR_W / 3;
export const RING_MS = 450;

export const S = { v: null, show: true, westAt: -9999, _prevH: 0 };

export function selfOf(ctx) {
  return ctx && typeof ctx === 'object' ? ctx : S;
}
