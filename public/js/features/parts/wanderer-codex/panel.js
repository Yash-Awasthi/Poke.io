import { COLORS, ID, ROSTER_SIZE, SPAR_RANGE, UI, countBits, nearest, syncUI, wandererAt } from './state.js';

export const keys = {
  BracketLeft(state, ev) {
    if (typeof state?.send !== 'function' || !state?.me || state.me.dead) return false;
    if (ev?.shiftKey) {
      try {
        state.send({ f: ID, op: 'inspect' });
        return true;
      } catch {
        return false;
      }
    }
    const near = nearest(state);
    if (!near || near.dist > SPAR_RANGE) return false;
    try {
      state.send({ f: ID, op: 'spar', id: near.row.id });
      return true;
    } catch {
      return false;
    }
  },
};

function stylePanel(el) {
  if (!el || !el.style) return;
  const s = el.style;
  s.color = COLORS.ink;
  s.background = COLORS.paper;
  s.border = `2px solid ${COLORS.trim}`;
  s.padding = '4px 8px';
  s.font = '12px sans-serif';
  s.borderRadius = '4px';
  s.pointerEvents = 'none';
  s.maxWidth = '300px';
  s.whiteSpace = 'pre-line';
}

function ensurePanelEl() {
  if (UI.el && UI.el.isConnected !== false) return UI.el;
  if (typeof document === 'undefined' || !document) return null;
  let el = null;
  try {
    const parent = (typeof document.getElementById === 'function' && document.getElementById('hud')) || document.body;
    if (!parent || typeof parent.appendChild !== 'function') return null;
    if (typeof document.getElementById === 'function') el = document.getElementById('feat-wanderer-codex');
    if (!el && typeof document.createElement === 'function') {
      el = document.createElement('div');
      if (!el) return null;
      el.id = 'feat-wanderer-codex';
      parent.appendChild(el);
    }
  } catch {
    return null;
  }
  if (!el) return null;
  if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
  stylePanel(el);
  UI.el = el;
  return el;
}

function panelText(state) {
  if (!state?.me) return 'Wanderer codex: spectating';
  const lines = [`Wanderer codex ${countBits(UI.bested)}/12`];
  for (let i = 0; i < ROSTER_SIZE; i++) {
    const info = wandererAt(i);
    const seen = ((UI.seen >>> i) & 1) === 1;
    const bested = ((UI.bested >>> i) & 1) === 1;
    const mark = bested ? '[x]' : '[ ]';
    const status = bested ? 'bested' : seen ? 'seen' : 'unknown';
    lines.push(`${mark} ${info.n} — ${info.title} (${status})`);
  }
  lines.push('Press [ near a wanderer (240 px) to spar.');
  return lines.join('\n');
}

export function panel(state) {
  if (typeof document === 'undefined') return;
  syncUI(state);
  const previous = UI.el;
  const el = ensurePanelEl();
  if (!el) return;
  if (el !== previous) UI.html = '';
  const text = panelText(state);
  if (text !== UI.html) {
    UI.html = text;
    el.textContent = text;
  }
}
