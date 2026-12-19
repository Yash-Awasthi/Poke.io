import { COLORS } from '../tokens.js';

const ID = 'relic-offer';
const TITLE = 'Relic Offers';
const RULE = 'Swap up to two relics each side; the other trainer must accept.';
const EMPTY = 'No relic offers. Stand near another trainer and press Offer.';
const MAX_SHOW = 8;
const SPECTATE = 'Relic Offers: spectating';
const LABEL_OFFER = 'Offer to nearest';
const LABEL_CANCEL = 'Cancel';
const LABEL_ACCEPT = 'Accept';
const LABEL_DECLINE = 'Decline';
const CHIP = Object.freeze({ x: 12, lift: 56, cap: 74, w: 158, h: 22, padX: 8, font: 'bold 10px sans-serif' });

const UI = { t: -1, id: null, rows: [], built: false, el: null, html: '' };
let LIVE = null;

function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function resetUI() {
  UI.t = -1;
  UI.id = null;
  UI.rows = [];
  UI.html = '';
  if (!UI.el) return;
  if (typeof UI.el.replaceChildren === 'function') UI.el.replaceChildren();
  else UI.el.textContent = '';
}

function syncCache(state) {
  const snap = state.snap;
  const t = snap && isNum(snap.t) ? snap.t : null;
  const id = state.id != null ? state.id : null;
  const changed = id !== UI.id;
  const rewound = t != null && UI.t >= 0 && t < UI.t;
  if (changed || rewound) resetUI();
  UI.id = id;
  if (t != null) UI.t = t;
}

function parseRow(raw) {
  if (!Array.isArray(raw) || raw.length < 5) return null;
  const [from, to, give, want, left] = raw;
  if (!isNum(from) || !isNum(to) || !isNum(give) || !isNum(want) || !isNum(left)) return null;
  if (from < 0 || to < 0 || give < 0 || want < 0) return null;
  return { from, to, ng: give | 0, nw: want | 0, left: Math.max(0, left) };
}

function readRows(src) {
  const list = src && Array.isArray(src.o) ? src.o : [];
  const rows = [];
  for (let i = 0; i < list.length && rows.length < MAX_SHOW; i++) {
    const row = parseRow(list[i]);
    if (row) rows.push(row);
  }
  return rows;
}

export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  syncCache(state);
  UI.rows = readRows(f && typeof f === 'object' ? f[ID] : null);
}

export function nameOf(state, pid) {
  const list = state && state.snap && Array.isArray(state.snap.p) ? state.snap.p : null;
  if (list) {
    for (let i = 0; i < list.length; i++) {
      const row = list[i];
      if (row && row.id === pid) return row.n || 'Trainer ' + pid;
    }
  }
  return 'Trainer ' + pid;
}

function splitRows(state) {
  const incoming = [];
  const outgoing = [];
  if (state.id == null) return { incoming, outgoing };
  for (let i = 0; i < UI.rows.length; i++) {
    const row = UI.rows[i];
    if (row.to === state.id) incoming.push(row);
    if (row.from === state.id) outgoing.push(row);
  }
  return { incoming, outgoing };
}

export function drawHud(ctx, state) {
  if (!ctx || typeof ctx.fillRect !== 'function') return;
  if (!state || state.id == null || !state.me || !UI.rows.length) return;
  const { incoming, outgoing } = splitRows(state);
  if (!incoming.length && !outgoing.length) return;
  const H = state.H || (ctx.canvas ? ctx.canvas.height : 0) || 0;
  const x = CHIP.x;
  const y = Math.min(H - CHIP.lift, CHIP.cap);
  const waiting = incoming.length > 0;
  const label = waiting
    ? 'RELIC OFFER ' + incoming.length
    : 'OFFER SENT ' + Math.ceil(outgoing[0].left) + 's';
  const border = waiting ? COLORS.gold : COLORS.trim;
  const canSave = typeof ctx.save === 'function';
  const canRestore = typeof ctx.restore === 'function';
  if (canSave) ctx.save();
  try {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, CHIP.w, CHIP.h);
    if (typeof ctx.strokeRect === 'function') {
      ctx.strokeStyle = border;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, CHIP.w - 1, CHIP.h - 1);
    }
    if (typeof ctx.fillText === 'function') {
      ctx.font = CHIP.font;
      ctx.fillStyle = COLORS.onDark;
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x + CHIP.padX, y + CHIP.h / 2);
    }
  } finally {
    if (canRestore) ctx.restore();
  }
}

function docOf() {
  return typeof document !== 'undefined' && document ? document : null;
}

function paint(node, styles) {
  if (!node || !styles || !node.style || typeof node.style !== 'object') return;
  for (const k of Object.keys(styles)) node.style[k] = styles[k];
}

function stylesFor(kind, on) {
  if (kind === 'panel') return { background: COLORS.paper, color: COLORS.ink, border: '1px solid ' + COLORS.trim, borderRadius: '4px', padding: '8px 10px', fontFamily: 'sans-serif', fontSize: '12px', lineHeight: '1.4', maxWidth: '320px', boxSizing: 'border-box' };
  if (kind === 'title') return { color: COLORS.ink, fontWeight: 'bold', fontSize: '13px', marginBottom: '2px' };
  if (kind === 'rule') return { color: COLORS.muted, fontSize: '11px', marginBottom: '6px' };
  if (kind === 'line') return { color: on ? COLORS.ink : COLORS.muted, margin: '4px 0' };
  if (kind === 'row') return { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', margin: '4px 0' };
  return { background: on ? COLORS.gold : COLORS.paper, color: COLORS.ink, border: '1px solid ' + (on ? COLORS.gold : COLORS.trim), borderRadius: '3px', padding: '2px 8px', fontFamily: 'inherit', fontSize: '11px', fontWeight: 'bold', cursor: 'pointer' };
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
  const st = LIVE;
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
      line += '[' + part.buttons.map((b) => b.label + '=' + b.key).join(';') + ']';
    }
    lines.push(line);
  }
  return lines.join('\n');
}

function plainLines(parts) {
  const out = [];
  for (const part of parts) {
    if (part.text) out.push(part.text);
    if (part.buttons && part.buttons.length) out.push(part.buttons.map((b) => '[' + b.label + ']').join(' '));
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
  LIVE = st;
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

export default { id: ID, on: true, onSnapshot, drawHud, panel };
