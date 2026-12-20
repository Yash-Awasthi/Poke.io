// Share pictures: the live frame plus a band underneath naming the world, the run and the moment.
// The stamp text is built apart from the canvas so the wording is testable without a browser.
import { setupCanvas } from './canvas.js';
import { label } from './runs.js';
import { COLORS, THEME } from './tokens.js';

const FONT = THEME.type.font;
export const BAND = 46; // band height at 1x, in the same 8px pixel type as the HUD

// Stamp palette in the shared --pk-* token grammar: warm paper band, ink rules and text, trim accent line.
export const STAMP = Object.freeze({
  bg: COLORS.paper,
  rule: COLORS.trim,
  rows: Object.freeze([COLORS.ink, COLORS.inkSoft, COLORS.muted]),
});

const pad = n => String(n).padStart(2, '0');

// Top to bottom: the world, the run, the moment. Defaults keep a picture taken before the first frame readable.
// BR-QUESTLINE-S2: an optional trail stamp (questlineStamp) is appended to the run row; empty keeps the default rows.
export function stampRows({ seed = 0, mode = 'ffa', name = '', run = { peak: 1, kos: 0, cats: 0, dist: 0 }, secs = 0, when = new Date(), trail = '' } = {}) {
  const stamp = typeof trail === 'string' && trail.trim() ? ` · ${trail.trim()}` : '';
  return [`PokeIO · ${mode} · seed ${seed}`, `${name || 'Trainer'} · ${label(run, secs)}${stamp}`, `${when.toISOString().slice(0, 10)} ${pad(when.getUTCHours())}:${pad(when.getUTCMinutes())}`];
}

// Copy the frame and paint the band under it. The output canvas is sized through setupCanvas like every other screen.
export function composeShot(source, { width, height, rows, dpr = 1, band = BAND }) {
  const out = document.createElement('canvas');
  const g = setupCanvas(out, { width, height: height + band, dpr });
  const W = Math.round(width * dpr);
  const top = Math.round(height * dpr);
  g.drawImage(source, 0, 0, W, top);
  g.fillStyle = STAMP.bg;
  g.fillRect(0, top, W, Math.round(band * dpr));
  g.fillStyle = STAMP.rule;
  g.fillRect(0, top, W, Math.max(1, Math.round(2 * dpr)));
  g.textAlign = 'left';
  g.textBaseline = 'top';
  const style = [
    [7, STAMP.rows[0], 8],
    [6, STAMP.rows[1], 20],
    [5, STAMP.rows[2], 31],
  ];
  style.forEach(([px, ink, dy], i) => {
    g.font = `${Math.round(px * dpr)}px ${FONT}`;
    g.fillStyle = ink;
    g.fillText(rows[i] ?? '', Math.round(8 * dpr), top + Math.round(dy * dpr));
  });
  return out;
}
