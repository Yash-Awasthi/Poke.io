import { COLORS } from '../../../tokens.js';
import { UI, ID, TITLE, RULE } from './model.js';

export const keys = {
  /**
   * Numpad5 sends a sonar ping request when the local player is alive.
   * @param {object} state client state
   * @returns {boolean} whether the key was consumed
   */
  Numpad5(state) {
    if (!state || typeof state.send !== 'function' || !state.me || state.me.dead) return false;
    state.send({ f: ID, op: 'ping' });
    return true;
  },
};

/**
 * Lazily create and attach the shared panel element.
 * @returns {HTMLElement | null} panel element or null without a DOM
 */
export function panelEl() {
  if (UI.el) return UI.el;
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const byId = typeof document.getElementById === 'function' ? document.getElementById('hud') : null;
  const host = byId || document.body;
  if (!host || typeof host.appendChild !== 'function') return null;
  const el = document.createElement('div');
  el.id = 'feat-radar-sonar';
  if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
  if (el.style && typeof el.style === 'object') {
    el.style.cssText =
      `color: ${COLORS.ink}; background: ${COLORS.paper}; ` +
      `border: 2px solid ${COLORS.trim}; padding: 6px 8px; ` +
      'font: 12px sans-serif; border-radius: 4px; max-width: 330px; ' +
      'white-space: pre-line';
  }
  host.appendChild(el);
  UI.el = el;
  UI.html = '';
  return el;
}

/**
 * Build the panel text lines for the current state.
 * @param {object} state client state
 * @returns {string[]} panel lines
 */
export function panelLines(state) {
  const lines = [`${TITLE} — 650 px wild ping`, RULE];
  if (!state || !state.me) {
    lines.push(`${TITLE}: spectating`);
    return lines;
  }
  const row = UI.row;
  if (!row) {
    lines.push('No sonar data yet.');
    return lines;
  }
  lines.push(`Pings: ${row.pings} · Cooldown: ${row.cd}s`);
  if (row.blips.length === 0) {
    lines.push('No contacts in current window.');
  } else {
    for (let i = 0; i < row.blips.length; i++) {
      const blip = row.blips[i];
      lines.push(`Contact ${i + 1}: ${blip[0]} at ${blip[1]}px bearing ${blip[2]}°`);
    }
  }
  return lines;
}

/**
 * Update the explanatory panel when its text actually changes.
 * @param {object} state client state
 */
export function panel(state) {
  try {
    const el = panelEl();
    if (!el) return;
    const html = panelLines(state).join('\n');
    if (html === UI.html) return;
    UI.html = html;
    el.textContent = html;
  } catch {
    // Panel updates must never break the UI loop.
  }
}
