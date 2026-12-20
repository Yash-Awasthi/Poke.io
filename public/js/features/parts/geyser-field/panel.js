import { COLORS } from '../../../tokens.js';
import { TXT, UI } from './state.js';

function ensurePanel() {
  if (typeof document === 'undefined' || !document) return null;
  if (UI.el) return UI.el;
  if (typeof document.createElement !== 'function') return null;
  const el = document.createElement('div');
  if (!el) return null;
  el.id = 'feat-geyser-field';
  if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
  const s = el.style || {};
  s.color = COLORS.ink;
  s.background = COLORS.paper;
  s.border = '2px solid ' + COLORS.trim;
  s.padding = '6px 8px';
  s.font = '12px sans-serif';
  s.borderRadius = '4px';
  s.maxWidth = '320px';
  s.whiteSpace = 'pre-line';
  const root = (typeof document.getElementById === 'function' && document.getElementById('hud')) || document.body;
  if (root && typeof root.appendChild === 'function') root.appendChild(el);
  UI.el = el;
  return el;
}

function nearestLine() {
  if (!UI.near) return 'Nearest: ' + TXT.nearestNone;
  return 'Nearest: ' + UI.near.row[5] + ' (' + Math.round(UI.near.d) + ' px)';
}

function phaseName(ph) {
  if (ph === 2) return 'ERUPTING';
  if (ph === 1) return 'warning';
  return 'idle';
}

function panelText(state) {
  const me = state ? state.me : null;
  const lines = [TXT.title, TXT.rule];
  if (!me) {
    lines.push(TXT.spectating);
  } else if (!UI.v.length) {
    lines.push(TXT.noVents);
  } else {
    lines.push('Vents: ' + UI.v.length);
    lines.push(nearestLine());
    for (const row of UI.v) {
      const phase = phaseName(row[3]);
      lines.push(row[5] + ' (' + row[1] + ', ' + row[2] + ') — ' + phase + ' ' + row[4].toFixed(1) + 's');
    }
  }
  return lines.join('\n');
}

export function panel(state) {
  const el = ensurePanel();
  if (!el) return;
  const text = panelText(state);
  if (text === UI.html) return;
  UI.html = text;
  el.textContent = text;
}
