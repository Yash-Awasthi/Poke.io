import { CSS, CSS_ID, ROOT_ID, IDLE_TEXT, NOTE, UI, hasOwn, sanitizeEntry, emptyEntry, entrySig, getLastState, setLastState, setForgotSig } from './model.js';
import { curFor, writeStore } from './store.js';

export function append(parent, child) {
  try {
    parent.appendChild(child);
  } catch {}
}

export function ensureDom() {
  if (UI.els) return true;
  try {
    if (typeof document === 'undefined' || !document) return false;
    const parent = (typeof document.getElementById === 'function' && document.getElementById('hud')) || document.body;
    if (!parent) return false;
    if (!document.getElementById || !document.getElementById(CSS_ID)) {
      const style = document.createElement('style');
      style.id = CSS_ID;
      style.textContent = CSS;
      append(document.head || document.documentElement, style);
    }
    const root = document.createElement('div');
    root.id = ROOT_ID;
    root.setAttribute('aria-live', 'polite');

    const head = document.createElement('div');
    head.className = 'dk-head';
    const title = document.createElement('strong');
    title.className = 'dk-title';
    title.textContent = 'Discovery Keep';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'btn small';
    toggle.setAttribute('aria-expanded', 'true');
    toggle.textContent = UI.open ? 'Hide' : 'Show';
    append(head, title);
    append(head, toggle);

    const body = document.createElement('div');
    body.className = 'dk-body';
    const line = cls => {
      const el = document.createElement('div');
      el.className = cls;
      return el;
    };
    const idle = line('dk-line dk-idle');
    idle.textContent = IDLE_TEXT;
    const seedLine = line('dk-line dk-seed');
    const savedLine = line('dk-line dk-saved');
    const liveLine = line('dk-line dk-live');
    const statusLine = line('dk-line dk-status');
    const noteLine = line('dk-line dk-note');
    noteLine.textContent = NOTE;
    const actions = document.createElement('div');
    actions.className = 'dk-actions';
    const forget = document.createElement('button');
    forget.type = 'button';
    forget.id = 'feat-keep-forget';
    forget.className = 'btn small';
    forget.textContent = 'Forget saved ledger';
    forget.disabled = true;
    append(actions, forget);
    for (const el of [idle, seedLine, savedLine, liveLine, statusLine, noteLine, actions]) append(body, el);

    append(root, head);
    append(root, body);
    append(parent, root);

    const els = { root, toggle, body, idle, seed: seedLine, saved: savedLine, live: liveLine, status: statusLine, note: noteLine, forget };
    UI.els = els;

    toggle.addEventListener('click', () => {
      try {
        UI.open = !UI.open;
        UI.domSig = '';
        renderPanel(getLastState());
      } catch {}
    });

    forget.addEventListener('click', () => {
      try {
        const key = UI.key;
        if (!key) return;
        if (hasOwn(UI.entries, key)) delete UI.entries[key];
        const idx = UI.order.indexOf(key);
        if (idx >= 0) UI.order.splice(idx, 1);
        writeStore({ v: 1, order: UI.order.slice(), e: UI.entries });
        UI.lastSig = '';
        UI.domSig = '';
        setForgotSig(key + '#' + entrySig(curFor(getLastState())));
        renderPanel(getLastState());
      } catch {}
    });

    return true;
  } catch {
    UI.els = null;
    return false;
  }
}

export function renderPanel(state) {
  const els = UI.els;
  if (!els) return;
  const st = state || getLastState() || null;
  const key = UI.key;
  const hasKey = !!key;
  const hasEntry = hasKey && hasOwn(UI.entries, key);
  const saved = hasEntry ? sanitizeEntry(UI.entries[key]) : emptyEntry();
  const cur = curFor(st);
  const alive = !!(st && st.me && !st.me.dead);
  const canForget = hasEntry && alive;
  const status = UI.applied ? 'Restored this session' : hasEntry ? 'Auto-restoring on reconnect' : 'Saved locally (localStorage)';
  const seedText = `Seed ${UI.seed} - ${UI.name || '-'}`;
  const savedText = `Saved: ${saved.d.length} sites, ${saved.r.length} relics, ${saved.m.length} mystery steps`;
  const liveText = `Live: ${cur.d.length} sites, ${cur.r.length} relics, ${cur.m.length} mystery steps`;
  const sig = [UI.open ? 1 : 0, key, seedText, savedText, liveText, status, canForget ? 1 : 0].join('|');
  if (sig === UI.domSig) return;
  UI.domSig = sig;

  els.body.style.display = UI.open ? '' : 'none';
  els.toggle.textContent = UI.open ? 'Hide' : 'Show';
  els.toggle.setAttribute('aria-expanded', UI.open ? 'true' : 'false');

  const infoDisplay = hasKey ? '' : 'none';
  els.idle.style.display = hasKey ? 'none' : '';
  els.seed.style.display = infoDisplay;
  els.saved.style.display = infoDisplay;
  els.live.style.display = infoDisplay;
  els.status.style.display = infoDisplay;
  els.note.style.display = infoDisplay;
  els.seed.textContent = seedText;
  els.saved.textContent = savedText;
  els.live.textContent = liveText;
  els.status.textContent = status;
  els.note.textContent = NOTE;
  if (els.forget.disabled !== !canForget) els.forget.disabled = !canForget;
}

export function panel(state) {
  if (state) setLastState(state);
  try {
    if (!ensureDom()) return;
    renderPanel(getLastState());
  } catch {}
}
