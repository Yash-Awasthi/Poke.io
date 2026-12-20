// Field Safari DOM panel: rules, live status and win board.
import { COLORS } from '../../../tokens.js';
import { MAX_BOARD, RULES, SHOTS, TITLE, UI, isFn, isNum, nameOf, ptsOf, rivalOf, secondsLeft, shotsOf } from './state.js';

function ensurePanel() {
  if (UI.el) return UI.el;
  let el = null;
  if (isFn(document.getElementById)) el = document.getElementById('feat-photo-safari');
  if (!el) {
    el = document.createElement('div');
    el.id = 'feat-photo-safari';
    if (isFn(el.setAttribute)) el.setAttribute('aria-live', 'polite');
    const host = document.getElementById('hud') || document.body;
    if (host && isFn(host.appendChild)) host.appendChild(el);
  }
  el.style.color = COLORS.ink;
  el.style.background = COLORS.paper;
  el.style.border = `2px solid ${COLORS.trim}`;
  el.style.padding = '6px 8px';
  el.style.font = '12px sans-serif';
  el.style.borderRadius = '4px';
  el.style.maxWidth = '320px';
  el.style.whiteSpace = 'pre-line';
  UI.el = el;
  return el;
}

export function panel(state) {
  if (typeof document === 'undefined') return;
  let el = null;
  try {
    el = ensurePanel();
  } catch (_) {
    return;
  }
  if (!el) return;

  const lines = [TITLE, RULES];
  if (UI.my) {
    lines.push(`Active: ${ptsOf()} vs ${rivalOf()} · ${shotsOf()}/${SHOTS} shots · ${secondsLeft()}s`);
  }
  if (!state?.me) lines.push('Field Safari: spectating');
  lines.push('Board:');
  if (!UI.b.length) {
    lines.push('No safari wins yet.');
  } else {
    const n = Math.min(UI.b.length, MAX_BOARD);
    for (let i = 0; i < n; i++) {
      const row = UI.b[i];
      const pid = row[0];
      const wins = isNum(row[1]) ? Math.floor(row[1]) : 0;
      const best = isNum(row[2]) ? Math.floor(row[2]) : 0;
      lines.push(`${i + 1}. ${nameOf(state, pid)} — ${wins} wins, best ${best}`);
    }
  }
  const html = lines.join('\n');
  if (UI.html !== html) {
    UI.html = html;
    el.textContent = html;
  }
}
