import { COLORS } from '../../../tokens.js';
import { ID, TITLE, RULE, UI, VIEW, resetUI, nearest } from './state.js';

function styleNode(node, styles) {
  if (!node || !node.style) return;
  const keys = Object.keys(styles);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    node.style[key] = styles[key];
  }
}

function panelText(state) {
  if (!state.me) return { text: 'Mystery Echoes: spectating', color: COLORS.ink, showButton: false };
  if (!UI.e.length) return { text: 'No echo-ready regions yet.', color: COLORS.ink, showButton: false };
  const near = nearest(state);
  if (!near) return { text: 'No echo-ready regions yet.', color: COLORS.ink, showButton: false };
  const row = near.row;
  const paces = Math.max(1, Math.round(near.dist / 4));
  const tail = row.ready ? 'echo ready' : `season ${row.s + 1} or trainer win needed`;
  return {
    text: `Nearest: ${row.title} â€” ${paces} paces â€” ${tail}`,
    color: row.ready ? COLORS.green : COLORS.ink,
    showButton: true,
  };
}

function sendEcho() {
  const cur = VIEW.state;
  if (cur && typeof cur.send === 'function') cur.send({ f: ID, op: 'echo' });
}

function buildPanelBody(doc, el) {
  el.textContent = '';
  const header = doc.createElement('div');
  styleNode(header, {
    fontWeight: 'bold',
    color: COLORS.ink,
    marginBottom: '2px',
  });
  const rule = doc.createElement('div');
  styleNode(rule, {
    color: COLORS.muted,
    fontSize: '11px',
    marginBottom: '4px',
  });
  rule.textContent = RULE;
  const status = doc.createElement('div');
  styleNode(status, {
    color: COLORS.ink,
    fontSize: '12px',
    marginBottom: '4px',
  });
  const button = doc.createElement('button');
  button.type = 'button';
  button.textContent = 'Echo';
  styleNode(button, {
    background: COLORS.gold,
    color: COLORS.ink,
    border: `1px solid ${COLORS.trim}`,
    borderRadius: '4px',
    padding: '2px 10px',
    font: 'bold 11px sans-serif',
    cursor: 'pointer',
  });
  if (typeof button.addEventListener === 'function') {
    button.addEventListener('click', sendEcho);
  } else {
    button.onclick = sendEcho;
  }
  el.appendChild(header);
  el.appendChild(rule);
  el.appendChild(status);
  el.appendChild(button);
  return { el, header, rule, status, button };
}

function ensurePanel() {
  let doc = document;
  if (!doc) return false;
  let el = UI.el;
  if (!el) {
    if (typeof doc.getElementById === 'function') el = doc.getElementById('feat-relic-mystery');
    if (!el) {
      if (typeof doc.createElement !== 'function') return false;
      el = doc.createElement('div');
      if (!el) return false;
      el.id = 'feat-relic-mystery';
      if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
      const host = (typeof doc.getElementById === 'function' && doc.getElementById('hud')) || doc.body;
      if (!host || typeof host.appendChild !== 'function') return false;
      host.appendChild(el);
    }
    UI.el = el;
  }
  styleNode(el, {
    display: 'block',
    padding: '8px',
    margin: '4px 0',
    background: COLORS.paper,
    color: COLORS.ink,
    border: `1px solid ${COLORS.trim}`,
    borderRadius: '4px',
    maxWidth: '300px',
    font: '12px sans-serif',
  });
  if (!UI.built || !VIEW.nodes || VIEW.nodes.el !== el) {
    if (typeof doc.createElement !== 'function' || typeof el.appendChild !== 'function') return false;
    VIEW.nodes = buildPanelBody(doc, el);
    VIEW.el = el;
    UI.built = true;
    UI.html = '';
  }
  return true;
}

export function panel(state) {
  if (typeof document === 'undefined' || !document) return;
  const st = state || {};
  resetUI(st);
  VIEW.state = st;
  if (!ensurePanel()) return;
  const nodes = VIEW.nodes;
  if (!nodes) return;
  const info = panelText(st);
  const headerText = `${TITLE} â€” ${UI.done}/${UI.total}`;
  const joined = [headerText, RULE, info.text].join('\n');
  if (joined !== UI.html) {
    UI.html = joined;
    nodes.header.textContent = headerText;
    nodes.rule.textContent = RULE;
    nodes.status.textContent = info.text;
    styleNode(nodes.status, { color: info.color });
  }
  styleNode(nodes.button, { display: info.showButton ? 'inline-block' : 'none' });
}
