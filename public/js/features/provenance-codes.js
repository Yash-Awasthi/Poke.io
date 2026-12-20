// Provenance Codes panel: lists the active partner's four move slots with compact source labels.
let root = null;
let refs = null;
let lastKey = '';
let liveState = null;

function ensureRoot(doc) {
  const hud = doc.getElementById?.('hud');
  if (!hud || typeof doc.createElement !== 'function') return false;
  if (root && refs && root._hud === hud) return true;
  root = null;
  refs = null;
  lastKey = '';
  const el = doc.createElement('div');
  el.id = 'feat-provenance-codes';
  el.className = 'feat-panel';
  el._hud = hud;
  const title = doc.createElement('div');
  title.className = 'feat-title';
  title.textContent = 'Provenance Codes';
  el.appendChild(title);
  const buttons = [];
  for (let i = 0; i < 4; i++) {
    const row = doc.createElement('div');
    row.className = 'pc-row';
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'pc-slot';
    btn.addEventListener?.('click', () => {
      try {
        const s = liveState;
        if (!s || s.menu || s.replay || typeof s.send !== 'function') return;
        s.send({ f: 'provenance-codes', op: 'slot', slot: i });
      } catch {}
    });
    row.appendChild(btn);
    el.appendChild(row);
    buttons.push(btn);
  }
  const detail = doc.createElement('div');
  detail.className = 'pc-detail';
  el.appendChild(detail);
  hud.appendChild(el);
  root = el;
  refs = { buttons, detail };
  return true;
}

function rowOf(state) {
  const frag = state?.f?.['provenance-codes'];
  if (Array.isArray(frag)) return frag;
  if (!frag || typeof frag !== 'object' || state.id == null) return null;
  const v = frag[String(state.id)];
  return Array.isArray(v) ? v : null;
}

function onSnapshot(state, f) {
  liveState = state && typeof state === 'object' && !state.menu && !state.replay ? state : null;
}

function panel(state) {
  if (!state || typeof state !== 'object') return null;
  const doc = globalThis.document;
  if (!doc) return null;
  if (state.menu || state.replay) {
    liveState = null;
    if (root?.style) root.style.display = 'none';
    return null;
  }
  if (!ensureRoot(doc)) return null;
  liveState = state;
  if (root.style) root.style.display = '';
  const row = rowOf(state);
  const rawSel = row?.[0];
  const sel = Number.isInteger(rawSel) && rawSel >= 0 && rawSel <= 3 ? rawSel : 0;
  const labels = ['', '', '', ''];
  if (row && Array.isArray(row[1])) {
    for (const pair of row[1].slice(0, 4)) {
      if (!Array.isArray(pair)) continue;
      const i = pair[0];
      if (Number.isInteger(i) && i >= 0 && i <= 3 && typeof pair[1] === 'string') labels[i] = pair[1].slice(0, 16);
    }
  }
  const pid = state.id != null ? String(state.id) : '';
  const cast = state.f?.['slot-cast'];
  const mv = cast && typeof cast === 'object' ? cast.p?.[pid]?.mv : null;
  const names = [0, 1, 2, 3].map(i => (Array.isArray(mv) && typeof mv[i] === 'string' && mv[i] ? mv[i] : 'Slot ' + (i + 1)));
  const texts = names.map((n, i) => i + 1 + ' ' + n + (labels[i] ? ' ' + labels[i] : ''));
  const key = pid + '|' + sel + '|' + texts.join('\u0001');
  if (key === lastKey) return root;
  lastKey = key;
  for (let i = 0; i < 4; i++) {
    const btn = refs.buttons[i];
    btn.textContent = texts[i];
    btn.setAttribute?.('aria-pressed', i === sel ? 'true' : 'false');
  }
  refs.detail.textContent = 'Detail: ' + texts[sel];
  return root;
}

export default { id: 'provenance-codes', on: true, onSnapshot, panel };
