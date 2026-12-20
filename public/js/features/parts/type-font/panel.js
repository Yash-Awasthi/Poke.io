import { COLORS } from '../../../tokens.js';
import { UI, TITLE, RULE, PANEL_ID, countBits } from './model.js';

export const keys = {
  Numpad6(state) {
    if (!state || typeof state.send !== 'function' || !state.me || state.me.dead) return false;
    state.send({ f: 'type-font', op: 'offer' });
    return true;
  },
};

export function panelLines(state) {
  const lines = [`${TITLE} — regional elemental shrines`, RULE];
  if (!state || !state.me) {
    lines.push('Type Fonts: spectating');
  } else if (!UI.row) {
    lines.push('No font data yet.');
  } else {
    lines.push(`Attuned: ${countBits(UI.row.mask)}/25`);
    let nearest = 'none within 120px';
    if (UI.nearType) {
      nearest = `${UI.nearType} (${UI.row.nearDist}px)${UI.row.nearDone ? ' — attuned' : ''}`;
    }
    lines.push(`Nearest: ${nearest}`);
  }
  lines.push('Nearby fonts:');
  if (!UI.fonts.length) {
    lines.push('none');
  } else {
    for (let i = 0; i < UI.fonts.length; i++) {
      const x = UI.fonts[i];
      lines.push(`F${x.r} ${x.type} @ ${Math.round(x.x)},${Math.round(x.y)}`);
    }
  }
  return lines;
}

export function stylePanel(el) {
  const s = el && el.style;
  if (!s) return;
  s.color = COLORS.ink;
  s.background = COLORS.paper;
  s.border = `2px solid ${COLORS.trim}`;
  s.padding = '6px 8px';
  s.font = '12px sans-serif';
  s.borderRadius = '4px';
  s.maxWidth = '330px';
  s.whiteSpace = 'pre-line';
}

export function findById(id) {
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return null;
  try {
    return document.getElementById(id);
  } catch {
    return null;
  }
}

export function ensurePanel() {
  if (typeof document === 'undefined') return null;
  if (UI.el) return UI.el;
  let el = findById(PANEL_ID);
  if (el) {
    stylePanel(el);
  } else {
    if (typeof document.createElement !== 'function') return null;
    try {
      el = document.createElement('div');
    } catch {
      el = null;
    }
    if (!el) return null;
    el.id = PANEL_ID;
    if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
    stylePanel(el);
    let host = findById('hud');
    if (!host) {
      try {
        host = document.body || null;
      } catch {
        host = null;
      }
    }
    if (!host || typeof host.appendChild !== 'function') return null;
    try {
      host.appendChild(el);
    } catch {
      return null;
    }
  }
  UI.el = el;
  return el;
}

export function panel(state) {
  const el = ensurePanel();
  if (!el) return;
  const text = panelLines(state).join('\n');
  if (text === UI.html) return;
  UI.html = text;
  try {
    el.textContent = text;
  } catch {
    UI.html = '';
  }
}
