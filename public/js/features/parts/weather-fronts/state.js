// Weather front visuals: world tint discs with drifting particles and a top-left HUD strip.
// Reads the shared weather-fronts fragment; sends only the forecast action from the Period key.

export const ID = 'weather-fronts';
export const FRONT_COOLDOWN = 24;
export const PARTICLE_COUNT = 24;
export const PARTICLE_CAP = 72;
export const CULL_DISTANCE = 1500;
export const HUD_X = 12;
export const HUD_Y = 56;
export const HUD_W = 190;
export const HUD_H = 24;
export const BAR_X = HUD_X + 10;
export const BAR_Y = HUD_Y + 17;
export const BAR_W = HUD_W - 20;
export const BAR_H = 4;

export const KINDS = Object.freeze({
  rain: { hex: '#4aa3ff', rgb: '74,163,255', label: 'Rain' },
  sun: { hex: '#ffb347', rgb: '255,179,71', label: 'Harsh sun' },
  sand: { hex: '#d9b36c', rgb: '217,179,108', label: 'Sandstorm' },
  snow: { hex: '#dff3ff', rgb: '223,243,255', label: 'Snow' },
});

export const clamp01 = n => (n < 0 ? 0 : n > 1 ? 1 : n);
export const rgba = (kind, a) => `rgba(${kind.rgb},${a})`;
