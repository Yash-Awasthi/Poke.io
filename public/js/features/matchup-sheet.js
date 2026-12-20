// Client matchup-sheet panel: renders the pre-fight scout sheet and nearby target openers.
const ID = 'matchup-sheet';
const ROOT_ID = 'feat-matchup-sheet';
const RANGE = 520;
const BTN_CSS = 'padding:2px 8px;border:1px solid var(--pk-border,#3a4356);border-radius:4px;' + 'background:var(--pk-btn,#232a3a);color:var(--pk-fg,#e6e9f0);cursor:pointer;';

const ui = { doc: null, root: null, list: null, body: null, sig: '', at: 0 };
let lastState = null;
let near = [];
let openWanted = false;
let sentFor = null;

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

function isNearbyFoe(row, me) {
  if (!row || row.id == null || row.dead) return false;
  if (me && row.id === me.id) return false;
  if (row.wild === true && row.boss !== true) return false;
  const k = String(row.k ?? row.kind ?? '').toLowerCase();
  if (k === 'wild' || k === 'mon' || k === 'mob') return false;
  const mx = num(me?.x);
  const my = num(me?.y);
  const rx = num(row.x);
  const ry = num(row.y);
  if (!Number.isFinite(mx) || !Number.isFinite(my) || !Number.isFinite(rx) || !Number.isFinite(ry)) return false;
  const dx = rx - mx;
  const dy = ry - my;
  return dx * dx + dy * dy <= RANGE * RANGE;
}

function nearTargets(state) {
  const rows = state?.snap?.p;
  const arr = Array.isArray(rows) ? rows : rows && typeof rows === 'object' ? Object.values(rows) : [];
  const me = state?.me;
  const out = [];
  for (const row of arr) {
    if (!isNearbyFoe(row, me)) continue;
    const dx = num(row.x) - num(me.x);
    const dy = num(row.y) - num(me.y);
    out.push({ id: row.id, name: String(row.name ?? row.nm ?? row.id), d: dx * dx + dy * dy });
  }
  out.sort((a, b) => a.d - b.d || (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0));
  return out;
}

function sendMsg(payload) {
  const st = lastState;
  if (st && typeof st.send === 'function') st.send(payload);
}

function onSnapshot(state, f) {
  if (!state) return;
  lastState = state;
  near = nearTargets(state);
  const frag = state.f?.[ID] ?? state.snap?.f?.[ID];
  if (frag && frag.id != null && !openWanted) {
    openWanted = true;
    sentFor = frag.id;
  }
  const top = near.length ? near[0].id : null;
  if (!openWanted) return;
  if (top == null) {
    if (sentFor != null) sendMsg({ f: ID, op: 'close' });
    openWanted = false;
    sentFor = null;
  } else if (sentFor !== top) {
    sentFor = top;
    sendMsg({ f: ID, op: 'open', id: top });
  }
}

function el(doc, tag, props) {
  const node = doc.createElement(tag);
  if (!props) return node;
  for (const k of Object.keys(props)) {
    if (k === 'style') node.style.cssText = props[k];
    else if (k === 'text') node.textContent = props[k];
    else node[k] = props[k];
  }
  return node;
}

function buildRoot(doc, root) {
  root.className = 'feat-panel';
  root.style.cssText =
    'position:relative;margin:6px;padding:8px;border-radius:8px;' +
    'background:var(--pk-panel,#161b26);color:var(--pk-fg,#e6e9f0);' +
    'border:1px solid var(--pk-border,#2c3446);font:12px system-ui,sans-serif;';
  root.textContent = '';
  const title = el(doc, 'div', {
    text: 'Matchup Sheet',
    style: 'font-weight:600;margin-bottom:4px;color:var(--pk-accent,#ffd166);',
  });
  const bar = el(doc, 'div', { style: 'display:flex;gap:6px;align-items:center;flex-wrap:wrap;' });
  const scout = el(doc, 'button', { type: 'button', text: 'Scout', style: BTN_CSS });
  const close = el(doc, 'button', { type: 'button', text: 'Close', style: BTN_CSS });
  const list = el(doc, 'div', { style: 'display:flex;gap:4px;flex-wrap:wrap;margin:4px 0;' });
  const body = el(doc, 'div', { style: 'line-height:1.35;' });
  scout.addEventListener('click', () => {
    const top = near.length ? near[0].id : null;
    if (top == null) return;
    openWanted = true;
    sentFor = top;
    sendMsg({ f: ID, op: 'open', id: top });
  });
  close.addEventListener('click', () => {
    openWanted = false;
    sentFor = null;
    sendMsg({ f: ID, op: 'close' });
  });
  bar.appendChild(scout);
  bar.appendChild(close);
  root.appendChild(title);
  root.appendChild(bar);
  root.appendChild(list);
  root.appendChild(body);
  ui.doc = doc;
  ui.root = root;
  ui.list = list;
  ui.body = body;
  ui.sig = '';
}

function ensureDom(doc) {
  if (ui.doc === doc && ui.root) return ui;
  const hud = doc.getElementById('hud');
  if (!hud) return null;
  let root = doc.getElementById(ROOT_ID);
  if (!root) {
    root = doc.createElement('div');
    root.id = ROOT_ID;
    hud.appendChild(root);
  }
  buildRoot(doc, root);
  return ui;
}

function panel(state) {
  if (!state) return;
  lastState = state;
  near = nearTargets(state);
  const doc = typeof document !== 'undefined' ? document : null;
  if (!doc) return;
  const dom = ensureDom(doc);
  if (!dom) return;
  const frag = state.f?.[ID] ?? state.snap?.f?.[ID] ?? null;
  const sig = JSON.stringify([near.map(t => [t.id, t.name]), frag ? [frag.id, frag.t, frag.rows, frag.picks] : null]);
  if (sig === ui.sig) return;
  ui.sig = sig;
  const now = Number(state.now);
  ui.at = Number.isFinite(now) ? now : 0;

  ui.list.textContent = '';
  for (const t of near.slice(0, 8)) {
    const b = el(doc, 'button', { type: 'button', text: 'Scout ' + t.name, style: BTN_CSS });
    b.addEventListener('click', () => {
      openWanted = true;
      sentFor = t.id;
      sendMsg({ f: ID, op: 'open', id: t.id });
    });
    ui.list.appendChild(b);
  }

  ui.body.textContent = '';
  if (!frag) {
    ui.body.appendChild(
      el(doc, 'div', {
        text: near.length ? 'Pick a nearby target and press Scout.' : 'No trainer or boss within range.',
        style: 'color:var(--pk-muted,#9aa4b8);',
      }),
    );
    return;
  }
  const types = Array.isArray(frag.t) ? frag.t : [];
  ui.body.appendChild(
    el(doc, 'div', {
      text: 'Foe: ' + String(frag.id) + (types.length ? ' [' + types.join('/') + ']' : ''),
      style: 'font-weight:600;color:var(--pk-fg,#e6e9f0);',
    }),
  );
  const rows = Array.isArray(frag.rows) ? frag.rows : [];
  const picks = Array.isArray(frag.picks) ? frag.picks : [];
  const maxHits = rows.reduce((m, r) => Math.max(m, Number(r?.[2]) || 0), 0) || 1;
  for (const r of rows) {
    if (!Array.isArray(r)) continue;
    const hits = Number(r[2]) || 0;
    const weak = Number(r[3]) || 0;
    ui.body.appendChild(
      el(doc, 'div', {
        text: '#' + String(r[0]) + '  ' + hits + '/' + maxHits + ' super-effective  score ' + String(r[1]) + (weak ? '  weak x' + weak : ''),
        style: 'color:var(--pk-fg,#e6e9f0);',
      }),
    );
  }
  if (rows.length) {
    const risky = rows.filter(r => Array.isArray(r) && (Number(r[3]) || 0) > 0).map(r => String(r[0]) + '(' + (Number(r[3]) || 0) + ')');
    ui.body.appendChild(
      el(doc, 'div', {
        text: 'At risk: ' + (risky.length ? risky.join(', ') : 'none'),
        style: 'color:var(--pk-warn,#ffb454);',
      }),
    );
  }
  ui.body.appendChild(
    el(doc, 'div', {
      text: 'Picks: ' + (picks.length ? picks.map(String).join(', ') : 'none'),
      style: 'color:var(--pk-accent,#ffd166);',
    }),
  );
}

export default { id: ID, on: true, onSnapshot, panel };
