// Client dock panel for the Loadout Code feature. Reads state.f['loadout-code'], never mutates state.
const ID = 'loadout-code';
const PANEL_ID = 'feat-loadout-code';
let dom = null;

function make(doc, tag, id) {
  const n = doc.createElement(tag);
  if (id) n.id = id;
  return n;
}

function css(node, value) {
  try {
    if (node && node.style) node.style.cssText = value;
  } catch {
    // styling is cosmetic
  }
}

function setText(node, value) {
  try {
    if (node && node.textContent !== value) node.textContent = value;
  } catch {
    // ignore
  }
}

function listen(node, ev, fn) {
  try {
    if (node && typeof node.addEventListener === 'function') node.addEventListener(ev, fn);
    else if (node) node['on' + ev] = fn;
  } catch {
    // ignore
  }
}

function readRow(state) {
  const all = state && state.f ? state.f[ID] : undefined;
  const map = all && all.p;
  const key = state && state.id !== undefined && state.id !== null ? String(state.id) : '';
  const row = map && key ? map[key] : undefined;
  if (!Array.isArray(row)) return { op: 0, code: '', err: '' };
  return {
    op: typeof row[0] === 'number' ? row[0] : 0,
    code: typeof row[1] === 'string' ? row[1].slice(0, 240) : '',
    err: typeof row[2] === 'string' ? row[2].slice(0, 64) : '',
  };
}

function build(doc, hud) {
  const root = make(doc, 'div', PANEL_ID);
  css(
    root,
    'position:absolute;right:8px;bottom:8px;min-width:220px;max-width:300px;padding:8px;background:var(--pk-surface);color:var(--pk-ink);border:2px solid var(--pk-ink);border-radius:4px;font:11px/1.4 "Courier New",monospace;z-index:20',
  );
  const title = make(doc, 'div', PANEL_ID + '-title');
  setText(title, 'Loadout Code');
  css(title, 'font-weight:bold;margin-bottom:4px');
  const codeEl = make(doc, 'div', PANEL_ID + '-code');
  css(codeEl, 'padding:4px;margin-bottom:4px;background:var(--pk-sunken);border:1px solid var(--pk-ink-soft);user-select:text;-webkit-user-select:text;word-break:break-all;min-height:14px');
  const errEl = make(doc, 'div', PANEL_ID + '-err');
  css(errEl, 'color:var(--pk-ink-soft);margin-bottom:4px;display:none');
  const field = make(doc, 'input', PANEL_ID + '-input');
  field.type = 'text';
  field.placeholder = 'Paste PK1. code';
  field.maxLength = 240;
  css(field, 'width:100%;box-sizing:border-box;margin-bottom:4px;padding:3px;background:var(--pk-paper);color:var(--pk-ink);border:1px solid var(--pk-ink-soft)');
  const bar = make(doc, 'div', PANEL_ID + '-actions');
  css(bar, 'display:flex;gap:4px');
  const copyBtn = make(doc, 'button', PANEL_ID + '-copy');
  copyBtn.type = 'button';
  setText(copyBtn, 'Copy');
  css(copyBtn, 'flex:1;padding:3px 6px;background:var(--pk-sunken);color:var(--pk-ink);border:1px solid var(--pk-ink);border-radius:3px;cursor:pointer');
  const applyBtn = make(doc, 'button', PANEL_ID + '-apply');
  applyBtn.type = 'button';
  setText(applyBtn, 'Apply');
  css(applyBtn, 'flex:1;padding:3px 6px;background:var(--pk-sunken);color:var(--pk-ink);border:1px solid var(--pk-ink);border-radius:3px;cursor:pointer');
  bar.appendChild(copyBtn);
  bar.appendChild(applyBtn);
  root.appendChild(title);
  root.appendChild(codeEl);
  root.appendChild(errEl);
  root.appendChild(field);
  root.appendChild(bar);
  const d = { doc, hud, root, codeEl, errEl, field, code: '', send: null, sig: null };
  listen(copyBtn, 'click', () => {
    try {
      const clip = typeof navigator !== 'undefined' && navigator ? navigator.clipboard : null;
      if (clip && typeof clip.writeText === 'function') {
        const r = clip.writeText(d.code);
        if (r && typeof r.catch === 'function') r.catch(() => {});
      }
    } catch {
      // clipboard is optional
    }
    try {
      if (typeof d.send === 'function') d.send({ f: ID, op: 'copy' });
    } catch {
      // ignore
    }
  });
  listen(applyBtn, 'click', () => {
    try {
      const raw = d.field && d.field.value != null ? String(d.field.value) : '';
      if (!raw.trim()) return;
      if (typeof d.send === 'function') d.send({ f: ID, op: 'paste', code: raw });
    } catch {
      // ignore
    }
  });
  dom = d;
  try {
    if (hud && typeof hud.appendChild === 'function') hud.appendChild(root);
  } catch {
    // ignore
  }
  return d;
}

export function onSnapshot() {}

export function panel(state) {
  if (!state || state.menu || state.replay) {
    if (dom && dom.root && dom.root.style) dom.root.style.display = 'none';
    return null;
  }
  if (typeof document === 'undefined' || !document) return null;
  const doc = document;
  const hud = typeof doc.getElementById === 'function' ? doc.getElementById('hud') : null;
  if (!hud) return null;
  const row = readRow(state);
  const sig = row.op + '|' + row.code + '|' + row.err;
  let d = dom;
  if (!d || d.doc !== doc || d.hud !== hud || !d.root || d.root.parentNode !== hud) d = build(doc, hud);
  d.send = typeof state.send === 'function' ? m => state.send(m) : null;
  d.code = row.code;
  if (d.sig !== sig) {
    d.sig = sig;
    setText(d.codeEl, row.code ? row.code : 'No code yet');
    setText(d.errEl, row.err ? row.err : '');
    try {
      if (d.errEl && d.errEl.style) d.errEl.style.display = row.err ? '' : 'none';
    } catch {
      // ignore
    }
  }
  try {
    if (d.root && d.root.style) d.root.style.display = '';
  } catch {
    // ignore
  }
  return d.root;
}

export default { id: 'loadout-code', on: true, onSnapshot, panel };
