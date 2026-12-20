import { COLORS } from '../../../tokens.js';
import { ID, TITLE, RULE, EMPTY, SPECTATE, LABEL_OFFER, LABEL_CANCEL, LABEL_ACCEPT, LABEL_DECLINE, UI, nameOf, splitRows, setLive, getLive } from './state.js';

function docOf() {
  return typeof document !== 'undefined' && document ? document : null;
}

function paint(node, styles) {
  if (!node || !styles || !node.style || typeof node.style !== 'object') return;
  for (const k of Object.keys(styles)) node.style[k] = styles[k];
}

function stylesFor(kind, on) {
  if (kind === 'panel')
    return {
      background: COLORS.paper,
      color: COLORS.ink,
      border: '1px solid ' + COLORS.trim,
      borderRadius: '4px',
      padding: '8px 10px',
      fontFamily: 'sans-serif',
      fontSize: '12px',
      lineHeight: '1.4',
      maxWidth: '320px',
      boxSizing: 'border-box',
    };
  if (kind === 'title') return { color: COLORS.ink, fontWeight: 'bold', fontSize: '13px', marginBottom: '2px' };
  if (kind === 'rule') return { color: COLORS.muted, fontSize: '11px', marginBottom: '6px' };
  if (kind === 'line') return { color: on ? COLORS.ink : COLORS.muted, margin: '4px 0' };
  if (kind === 'row') return { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', margin: '4px 0' };
  return {
    background: on ? COLORS.gold : COLORS.paper,
    color: COLORS.ink,
    border: '1px solid ' + (on ? COLORS.gold : COLORS.trim),
    borderRadius: '3px',
    padding: '2px 8px',
    fontFamily: 'inherit',
    fontSize: '11px',
    fontWeight: 'bold',
    cursor: 'pointer',
  };
}

function makeEl(doc, tag, styles, text) {
  if (!doc || typeof doc.createElement !== 'function') return null;
  let node = null;
  try {
    node = doc.createElement(tag);
  } catch (err) {
    return null;
  }
  if (!node) return null;
  paint(node, styles);
  if (text != null) node.textContent = text;
  return node;
}

function makeButton(doc, def) {
  const btn = makeEl(doc, 'button', stylesFor('button', def.primary), def.label);
  if (!btn) return null;
  btn.type = 'button';
  btn.onclick = def.click;
  return btn;
}

function appendNode(parent, child) {
  if (!parent || !child || typeof parent.appendChild !== 'function') return;
  try {
    parent.appendChild(child);
  } catch (err) {
    /* tolerate minimal host objects */
  }
}

function ensurePanel() {
  const doc = docOf();
  if (!doc) return null;
  if (UI.built && UI.el) return UI.el;
  let el = null;
  if (typeof doc.getElementById === 'function') {
    try {
      el = doc.getElementById('feat-' + ID);
    } catch (err) {
      el = null;
    }
  }
  if (!el && typeof doc.createElement === 'function') {
    try {
      el = doc.createElement('div');
    } catch (err) {
      el = null;
    }
  }
  if (!el) return null;
  if (el.id !== 'feat-' + ID) el.id = 'feat-' + ID;
  if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
  paint(el, stylesFor('panel'));
  let host = null;
  if (typeof doc.getElementById === 'function') {
    try {
      host = doc.getElementById('hud');
    } catch (err) {
      host = null;
    }
  }
  if (!host) host = doc.body || null;
  if (host && typeof host.appendChild === 'function') {
    try {
      host.appendChild(el);
    } catch (err) {
      /* ignore host append failure */
    }
  }
  UI.el = el;
  UI.built = true;
  UI.html = '';
  return el;
}

function fire(payload) {
  const st = getLive();
  if (!st || typeof st.send !== 'function') return;
  try {
    st.send(payload);
  } catch (err) {
    /* ignore transport failure */
  }
}

function buildModel(st) {
  const parts = [
    { kind: 'title', text: TITLE },
    { kind: 'rule', text: RULE },
  ];
  if (!st.me) {
    parts.push({ kind: 'line', text: SPECTATE, muted: true });
    return parts;
  }
  const { incoming, outgoing } = splitRows(st);
  const toolbar = [{ label: LABEL_OFFER, key: 'offer', primary: true, click: () => fire({ f: ID, op: 'offer' }) }];
  if (outgoing.length) {
    toolbar.push({ label: LABEL_CANCEL, key: 'cancel', primary: false, click: () => fire({ f: ID, op: 'cancel' }) });
  }
  parts.push({ kind: 'actions', text: '', buttons: toolbar });
  for (let i = 0; i < incoming.length; i++) {
    const row = incoming[i];
    const who = nameOf(st, row.from);
    const text = who + ' offers ' + row.ng + ' for ' + row.nw + ' relic(s) — ' + Math.ceil(row.left) + 's';
    parts.push({
      kind: 'incoming',
      text,
      buttons: [
        { label: LABEL_ACCEPT, key: 'accept:' + row.from, primary: true, click: () => fire({ f: ID, op: 'accept', from: row.from }) },
        { label: LABEL_DECLINE, key: 'decline:' + row.from, primary: false, click: () => fire({ f: ID, op: 'decline', from: row.from }) },
      ],
    });
  }
  for (let i = 0; i < outgoing.length; i++) {
    const row = outgoing[i];
    const who = nameOf(st, row.to);
    const text = 'Waiting for ' + who + ': ' + row.ng + ' for ' + row.nw + ' relic(s) — ' + Math.ceil(row.left) + 's';
    parts.push({ kind: 'outgoing', text, buttons: null });
  }
  if (!incoming.length && !outgoing.length) parts.push({ kind: 'line', text: EMPTY, muted: true });
  return parts;
}

function modelKey(parts) {
  const lines = [];
  for (const part of parts) {
    let line = part.kind + ':' + (part.text == null ? '' : part.text);
    if (part.buttons && part.buttons.length) {
      line += '[' + part.buttons.map(b => b.label + '=' + b.key).join(';') + ']';
    }
    lines.push(line);
  }
  return lines.join('\n');
}

function plainLines(parts) {
  const out = [];
  for (const part of parts) {
    if (part.text) out.push(part.text);
    if (part.buttons && part.buttons.length) out.push(part.buttons.map(b => '[' + b.label + ']').join(' '));
  }
  return out.join('\n');
}

function clearPanel(el) {
  if (typeof el.replaceChildren === 'function') {
    try {
      el.replaceChildren();
      return;
    } catch (err) {
      /* fall through */
    }
  }
  if (el.childNodes && typeof el.removeChild === 'function') {
    try {
      while (el.childNodes.length) el.removeChild(el.childNodes[0]);
      return;
    } catch (err) {
      /* fall through */
    }
  }
  el.textContent = '';
}

function renderPanel(el, doc, parts) {
  if (!doc || typeof doc.createElement !== 'function') {
    el.textContent = plainLines(parts);
    return;
  }
  clearPanel(el);
  for (const part of parts) {
    let node = null;
    if (part.kind === 'title') node = makeEl(doc, 'div', stylesFor('title'), part.text);
    else if (part.kind === 'rule') node = makeEl(doc, 'div', stylesFor('rule'), part.text);
    else if (part.kind === 'line') node = makeEl(doc, 'div', stylesFor('line', !part.muted), part.text);
    else if (part.kind === 'actions') {
      node = makeEl(doc, 'div', stylesFor('row'), null);
      if (node && part.buttons) for (const b of part.buttons) appendNode(node, makeButton(doc, b));
    } else if (part.kind === 'incoming' || part.kind === 'outgoing') {
      node = makeEl(doc, 'div', stylesFor('row'), null);
      if (node) {
        appendNode(node, makeEl(doc, 'span', stylesFor('line', part.kind === 'incoming'), part.text));
        if (part.buttons) for (const b of part.buttons) appendNode(node, makeButton(doc, b));
      }
    }
    if (node) appendNode(el, node);
  }
}

export function panel(state) {
  const doc = docOf();
  if (!doc) return null;
  const st = state && typeof state === 'object' ? state : {};
  const el = ensurePanel();
  if (!el) return null;
  setLive(st);
  const parts = buildModel(st);
  const key = modelKey(parts);
  if (key !== UI.html) {
    UI.html = key;
    try {
      renderPanel(el, doc, parts);
    } catch (err) {
      el.textContent = plainLines(parts);
    }
  }
  return el;
}
