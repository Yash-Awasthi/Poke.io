// DOM panel and key handling for the trait field client feature.
import { traitInfo } from '/shared/personality.js';
import { COLORS } from '../../../tokens.js';
import { MAX_SPARK, PANEL_ID, SPECTATE_TEXT, UI, activeTrait, finite, masteredFor, sparkFor } from './state.js';

/** Lazily create and style the DOM panel once; returns the element or null without a DOM. */
function ensurePanel() {
  if (UI.el) return UI.el;
  if (typeof document === 'undefined') return null;
  let el = null;
  try {
    if (typeof document.getElementById === 'function') el = document.getElementById(PANEL_ID);
    if (!el && typeof document.createElement === 'function') el = document.createElement('div');
  } catch {
    return null;
  }
  if (!el) return null;
  el.id = PANEL_ID;
  if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
  if (el.style) {
    el.style.color = COLORS.ink;
    el.style.background = COLORS.paper;
    el.style.border = `2px solid ${COLORS.trim}`;
    el.style.padding = '4px 8px';
    el.style.font = '12px sans-serif';
    el.style.borderRadius = '4px';
    el.style.pointerEvents = 'none';
    el.style.whiteSpace = 'pre-line';
  }
  if (!el.parentNode) {
    let host = null;
    try {
      host = typeof document.getElementById === 'function' ? document.getElementById('hud') : null;
    } catch {
      host = null;
    }
    if (!host) host = document.body;
    if (!host || typeof host.appendChild !== 'function') return null;
    host.appendChild(el);
  }
  UI.el = el;
  return el;
}

/** Build the panel text block from the cache and the local mine object. */
export function panelText(state) {
  const me = state?.me;
  if (!me) return SPECTATE_TEXT;
  const active = activeTrait(state);
  const info = traitInfo(active);
  const spark = sparkFor(state);
  const mastered = masteredFor(state);
  const lines = [];
  if (active) lines.push(`Trait: ${info.n} — ${info.d}`);
  else lines.push('Trait: none');
  lines.push(mastered ? `Spark ${spark}/${MAX_SPARK} (Mastered)` : `Spark ${spark}/${MAX_SPARK}`);
  const party = Array.isArray(me.party) ? me.party : [];
  for (let i = 0; i < party.length; i++) {
    const m = party[i];
    if (!m || typeof m !== 'object') continue;
    const mi = traitInfo(m.tr);
    const bond = Math.max(0, Math.floor(finite(m.bd, 0)));
    lines.push(`${mi.n} · bond ${bond}`);
  }
  return lines.join('\n');
}

/** Panel hook: update the DOM panel text only when the computed block changed. */
export function panel(state) {
  if (typeof document === 'undefined') return;
  const el = ensurePanel();
  if (!el) return;
  const text = panelText(state);
  if (text === UI.html) return;
  UI.html = text;
  el.textContent = text;
}

/** Key handlers: Semicolon asks the shared feature to narrate the active trait. */
export const keys = {
  Semicolon(state, ev) {
    if (!state?.send || !state?.me) return false;
    state.send({ f: 'trait-field', op: 'inspect' });
    return true;
  },
};
