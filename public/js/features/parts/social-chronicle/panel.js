import { COLORS } from '../../../tokens.js';
import { UI, TITLE, SUMMARY_TEXT, SPECTATING_TEXT, EMPTY_HISTORY_TEXT, summary, allowed, myHistory, historyLine } from './model.js';
import { isSpectating, statusText } from './draw.js';

export function makeNode(tag, text) {
  try {
    if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return null;
    const el = document.createElement(tag);
    if (!el) return null;
    if (text != null) el.textContent = text;
    return el;
  } catch {
    return null;
  }
}
export function appendNode(parent, child) {
  if (!parent || !child) return false;
  try {
    if (typeof parent.appendChild !== 'function') return false;
    parent.appendChild(child);
    return true;
  } catch {
    return false;
  }
}
export function setStyle(el, prop, value) {
  if (!el) return;
  try {
    if (el.style) el.style[prop] = value;
  } catch {
    return;
  }
}
export function setText(el, text) {
  if (!el) return;
  try {
    el.textContent = text;
  } catch {
    return;
  }
}
export function applyStyles(el, styles) {
  if (!el) return;
  const keys = Object.keys(styles);
  for (let i = 0; i < keys.length; i++) setStyle(el, keys[i], styles[keys[i]]);
}
export function addChild(parent, tag, text, styles) {
  const el = makeNode(tag, text);
  if (!el) return null;
  if (styles) applyStyles(el, styles);
  if (!appendNode(parent, el)) return null;
  return el;
}
export function getPanelRoot() {
  if (typeof document === 'undefined' || !document) return null;
  const hasGet = typeof document.getElementById === 'function';
  if (hasGet) {
    let found = null;
    try {
      found = document.getElementById('feat-social-chronicle');
    } catch {
      found = null;
    }
    if (!found || found !== UI.dom) {
      UI.dom = found || null;
      UI.statusEl = null;
      UI.histEl = null;
      UI.sumBtn = null;
    }
  }
  if (UI.dom) return UI.dom;
  const el = makeNode('div', null);
  if (!el) return null;
  try {
    el.id = 'feat-social-chronicle';
    if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
  } catch {
    return null;
  }
  let host = null;
  if (hasGet) {
    try {
      host = document.getElementById('hud');
    } catch {
      host = null;
    }
  }
  if (!host) host = document.body || null;
  if (!host || !appendNode(host, el)) return null;
  UI.dom = el;
  UI.statusEl = null;
  UI.histEl = null;
  UI.sumBtn = null;
  return el;
}
export function buildPanel(root) {
  if (!root) return false;
  if (UI.statusEl && UI.histEl && UI.sumBtn) return true;
  applyStyles(root, {
    color: COLORS.ink,
    background: COLORS.paper,
    border: '2px solid ' + COLORS.trim,
    padding: '6px 8px',
    font: '12px sans-serif',
    borderRadius: '4px',
    maxWidth: '330px',
    whiteSpace: 'pre-line',
    boxSizing: 'border-box',
  });
  addChild(root, 'div', TITLE, { fontWeight: 'bold', color: COLORS.ink, marginBottom: '2px' });
  UI.statusEl = addChild(root, 'div', '', { color: COLORS.ink, whiteSpace: 'pre-line' });
  UI.histEl = addChild(root, 'div', '', {
    color: COLORS.ink,
    background: COLORS.sunken,
    padding: '3px 5px',
    marginTop: '4px',
    borderRadius: '3px',
    whiteSpace: 'pre-line',
  });
  const button = addChild(root, 'button', SUMMARY_TEXT, {
    marginTop: '5px',
    padding: '3px 8px',
    font: 'inherit',
    color: COLORS.ink,
    background: COLORS.info,
    border: '2px solid ' + COLORS.trim,
    borderRadius: '3px',
  });
  if (button) {
    try {
      button.id = 'featSocialSummaryBtn';
      if (typeof button.setAttribute === 'function') button.setAttribute('type', 'button');
      button.onclick = function onSummaryClick() {
        summary(UI.lastState);
      };
    } catch {
      /* best effort on minimal DOMs */
    }
  }
  UI.sumBtn = button;
  UI.lastSig = '';
  return !!(UI.statusEl && UI.histEl && UI.sumBtn);
}
export function panelSignature(state) {
  const row = UI.my || null;
  const trades = row ? row.trades || 0 : 0;
  const wins = row ? row.wins || 0 : 0;
  const losses = row ? row.losses || 0 : 0;
  const teamWins = row ? row.teamWins || 0 : 0;
  const mask = row ? row.mask || 0 : 0;
  const spectating = isSpectating(state) ? 1 : 0;
  const lines = [];
  if (!spectating) {
    const rows = myHistory(state);
    for (let i = 0; i < rows.length; i++) lines.push(historyLine(rows[i]));
  }
  return JSON.stringify([spectating, allowed(state) ? 1 : 0, trades, wins, losses, teamWins, mask, lines]);
}
export function panel(state) {
  UI.lastState = state || null;
  try {
    const root = getPanelRoot();
    if (!root || !buildPanel(root)) return;
    const current = UI.lastState;
    const sig = panelSignature(current);
    if (sig === UI.lastSig) return;
    UI.lastSig = sig;
    if (isSpectating(current)) {
      setText(UI.statusEl, SPECTATING_TEXT);
      setText(UI.histEl, '');
    } else {
      setText(UI.statusEl, statusText());
      const rows = myHistory(current);
      const lines = [];
      for (let i = 0; i < rows.length; i++) lines.push(historyLine(rows[i]));
      setText(UI.histEl, lines.length ? lines.join('\n') : EMPTY_HISTORY_TEXT);
    }
    const can = allowed(current);
    if (UI.sumBtn) {
      try {
        UI.sumBtn.disabled = !can;
      } catch {
        /* ignore */
      }
      setStyle(UI.sumBtn, 'opacity', can ? '1' : '0.55');
      setStyle(UI.sumBtn, 'cursor', can ? 'pointer' : 'not-allowed');
    }
  } catch {
    return;
  }
}
