// Client contract tracker: one-line HUD tracker and the #feat-contract-dag panel.
const TITLES = {
  'first-steps': 'First Steps',
  'relic-seek': 'Relic Seek',
  'town-watch': 'Town Watch',
  'harbor-run': 'Harbor Run',
  'field-survey': 'Field Survey',
  'battle-circuit': 'Battle Circuit',
};
const ROWS_MAX = 12;

let view = null;
let lastSig = '';

function titleOf(id) {
  return TITLES[id] || (id ? String(id) : 'Contract');
}

function fragOf(state) {
  const f = state?.f?.['contract-dag'];
  return f && typeof f === 'object' ? f : null;
}

function nowOf(state) {
  const n = Number(state?.now);
  return Number.isFinite(n) ? n : 0;
}

function el(doc, tag, text) {
  const node = doc.createElement(tag);
  if (text != null) node.textContent = text;
  return node;
}

function send(op) {
  const s = view && view.state;
  if (s && typeof s.send === 'function') s.send({ f: 'contract-dag', op });
}

function drawHud(ctx, state) {
  try {
    if (!ctx || typeof ctx.fillText !== 'function') return;
    if (!state?.me?.id) return;
    const f = fragOf(state);
    if (!f || f.st !== 1) return;
    const rows = Array.isArray(f.rows) ? f.rows : [];
    let done = 0;
    for (const r of rows) if (r && r[1]) done++;
    const left = Math.max(0, Math.ceil(Number(f.left) || 0));
    const line = titleOf(f.id) + '  ' + done + '/' + rows.length + '  ' + left + 's left';
    const w = Number(ctx.canvas?.width) || 800;
    if (typeof ctx.save === 'function') ctx.save();
    ctx.font = '12px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(line, Math.max(8, w - 12), 12);
    if (typeof ctx.restore === 'function') ctx.restore();
  } catch {}
}

// Build the panel root once per document; later refreshes only touch changed nodes.
function ensure(doc, hud) {
  if (view && view.doc === doc && view.root && view.root.parentNode === hud) return view;
  let root = typeof doc.getElementById === 'function' ? doc.getElementById('feat-contract-dag') : null;
  if (!root) root = doc.createElement('div');
  root.id = 'feat-contract-dag';
  try {
    root.style.cssText = 'color:inherit;background:inherit;font:inherit;padding:4px 6px;';
  } catch {}
  if (root.parentNode !== hud) hud.appendChild(root);
  while (root.firstChild) root.removeChild(root.firstChild);
  const title = el(doc, 'div', 'Contract');
  title.className = 'cd-title';
  const meta = el(doc, 'div', '');
  meta.className = 'cd-meta';
  const bar = el(doc, 'div', '');
  bar.className = 'cd-bar';
  const accept = el(doc, 'button', 'Accept');
  accept.type = 'button';
  const abandon = el(doc, 'button', 'Abandon');
  abandon.type = 'button';
  const btnStyle = 'color:inherit;background:transparent;border:1px solid currentColor;border-radius:4px;cursor:pointer;font:inherit;margin-right:4px;';
  try {
    accept.style.cssText = btnStyle;
    abandon.style.cssText = btnStyle;
  } catch {}
  accept.addEventListener('click', () => send('accept'));
  abandon.addEventListener('click', () => send('abandon'));
  bar.appendChild(accept);
  bar.appendChild(abandon);
  const list = el(doc, 'div', '');
  list.className = 'cd-rows';
  root.appendChild(title);
  root.appendChild(meta);
  root.appendChild(bar);
  root.appendChild(list);
  view = { doc, root, title, meta, accept, abandon, list, rows: [], state: null };
  lastSig = '';
  return view;
}

function panel(state) {
  try {
    if (typeof document === 'undefined' || !document) return;
    const hud = typeof document.getElementById === 'function' ? document.getElementById('hud') : null;
    if (!hud) return;
    const v = ensure(document, hud);
    const s = state && typeof state === 'object' ? state : null;
    v.state = s;
    const me = s?.me;
    const f = fragOf(s);
    const st = f && Number.isFinite(Number(f.st)) ? Number(f.st) : 0;
    const id = f && typeof f.id === 'string' ? f.id : '';
    const left = f ? Math.max(0, Math.ceil(Number(f.left) || 0)) : 0;
    const rows = f && Array.isArray(f.rows) ? f.rows.slice(0, ROWS_MAX) : [];
    const canSend = !!(s && typeof s.send === 'function');
    const hasMe = !!(me && me.id != null);
    const nowTick = Math.floor(nowOf(s));
    const sig = [me?.id ?? '', st, id, left, nowTick, JSON.stringify(rows), canSend ? 1 : 0].join('|');
    if (sig === lastSig) return;
    lastSig = sig;
    v.title.textContent = st === 0 || !id ? 'Contract' : titleOf(id);
    v.meta.textContent = st === 1 ? 'Active - ' + left + 's left' : st === 2 ? 'Complete' : st === 3 ? 'Expired' : 'Pick a local contract.';
    v.accept.disabled = !(hasMe && canSend);
    v.abandon.disabled = !(st === 1 && hasMe && canSend);
    v.accept.title = 'Accept the local contract';
    v.abandon.title = 'Abandon the active contract';
    while (v.rows.length < rows.length) {
      const row = el(document, 'div', '');
      row.className = 'cd-row';
      v.list.appendChild(row);
      v.rows.push(row);
    }
    for (let i = 0; i < v.rows.length; i++) {
      const row = v.rows[i];
      const r = rows[i];
      if (!Array.isArray(r)) {
        if (row.textContent !== '') row.textContent = '';
        try {
          row.style.display = 'none';
        } catch {}
        continue;
      }
      try {
        row.style.display = '';
      } catch {}
      const sid = String(r[0] ?? '');
      const done = !!r[1];
      const req = !!r[2];
      const opt = !!r[3];
      const cur = Number.isFinite(Number(r[4])) ? Number(r[4]) : 0;
      const need = Number.isFinite(Number(r[5])) && Number(r[5]) > 0 ? Number(r[5]) : 1;
      const mark = done ? '[x]' : opt ? '[+]' : '[ ]';
      const tag = opt ? ' (side)' : req ? '' : ' (main)';
      const text = mark + ' ' + sid + tag + ' ' + cur + '/' + need + (done ? ' done' : '');
      if (row.textContent !== text) row.textContent = text;
    }
  } catch {}
}

function onSnapshot(state, f) {
  // The fragment is read live by drawHud/panel; touch both args so missing frames stay harmless.
  if (state == null || f == null) return;
}

export default { id: 'contract-dag', on: true, onSnapshot, drawHud, panel };
