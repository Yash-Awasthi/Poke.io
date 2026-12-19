// Client feature: form-cries
// Plays the modern species cry with the right evolution stage when the local
// player enters a temporary Mega Evolution or Dynamax form. Reads the
// authoritative snapshot (`state.me.temp` plus the local row sp/f/tm) rather
// than the fx array, so it works offline and on LAN where fx may be empty.

import { evolutionStage } from '../sound.js';

const ID = 'form-cries';
const PANEL_ID = 'feat-form-cries';
const STYLE_ID = 'feat-form-cries-css';
const TITLE_TEXT = 'Form Cries';
const DESC_TEXT = 'Watches Mega Evolution and Dynamax form changes for your trainer.';

const PANEL_CSS = `#feat-form-cries {
  position: fixed;
  right: 8px;
  bottom: 520px;
  max-width: 260px;
  pointer-events: none;
  z-index: 44;
  display: flex;
  flex-direction: column;
  gap: var(--pk-sp-1);
  padding: var(--pk-sp-2) var(--pk-sp-3);
  background: var(--pk-surface);
  color: var(--pk-ink);
  border: var(--pk-bw-2) solid var(--pk-trim);
  border-radius: var(--pk-r-md);
  box-shadow: var(--pk-shadow-lip);
  font: inherit;
  font-size: 12px;
  line-height: 1.3;
}
#feat-form-cries .fc-title {
  font-weight: 700;
  color: var(--pk-ink);
}
#feat-form-cries .fc-status,
#feat-form-cries .fc-active {
  color: var(--pk-ink);
}
#feat-form-cries .fc-desc {
  color: var(--pk-paper);
  font-size: 11px;
}
#feat-form-cries .fc-active:empty {
  display: none;
}`;

const UI = {
  data: null,
  audio: null,
  prevKind: null,
  prevSp: '',
  prevForm: '',
  lastKey: '',
  last: null,
  flashAt: -1e9,
  panelEl: null,
  panelSig: '',
  lastState: null,
  seen: 0,
};

let lastId = null;
let domRefs = null;

function root() {
  try {
    if (typeof window !== 'undefined' && window) return window;
    if (typeof globalThis !== 'undefined' && globalThis) return globalThis;
  } catch {
    // ignore
  }
  return null;
}

function getData() {
  try {
    const r = root();
    const p = r && r.__pokeio;
    const renderer = p && p.renderer;
    const d = renderer && renderer.d;
    return d && typeof d === 'object' ? d : null;
  } catch {
    return null;
  }
}

function getAudio() {
  try {
    const r = root();
    const p = r && r.__pokeio;
    const a = p && p.audio;
    return a && typeof a.cry === 'function' ? a : null;
  } catch {
    return null;
  }
}

function kindLabel(kind) {
  if (kind === 'mega') return 'Mega Evolved';
  if (kind === 'gmax') return 'Dynamaxed';
  return 'Form';
}

function spName(sp, data) {
  try {
    const table = data && data.species;
    const entry = table && sp ? table[sp] : null;
    const name = entry && typeof entry === 'object' ? entry.n : null;
    if (typeof name === 'string' && name) return name;
  } catch {
    // fall through
  }
  if (typeof sp === 'string' && sp) return sp;
  return 'Partner';
}

function findRow(state) {
  if (!state || typeof state !== 'object' || state.id == null) return null;
  const snap = state.snap;
  const list = snap && Array.isArray(snap.p) ? snap.p : null;
  if (!list) return null;
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (r && r.id === state.id) return r;
  }
  return null;
}

function readTemp(state) {
  if (!state || typeof state !== 'object') return null;
  const mine = state.me;
  const temp = mine && typeof mine === 'object' ? mine.temp : null;
  if (temp && typeof temp === 'object') {
    if (temp.k === 'mega' || temp.k === 'gmax') return temp.k;
    if (typeof temp.k === 'string' && temp.k !== '') return null;
  }
  const row = findRow(state);
  const tm = row && typeof row === 'object' ? row.tm : null;
  if (tm === 'mega' || tm === 'gmax') return tm;
  return null;
}

function playFormCry(kind, sp, form, state) {
  const now = state && typeof state.now === 'number' && Number.isFinite(state.now) ? state.now : 0;
  const data = getData();
  const audio = getAudio();
  UI.data = data;
  UI.audio = audio;
  if (!data || !audio) {
    UI.last = { kind, sp, form, stage: 0, cryId: 0, ok: false, at: now };
    return false;
  }
  const speciesTable = data.species && typeof data.species === 'object' ? data.species : null;
  const species = speciesTable && sp ? speciesTable[sp] : null;
  const base = species && typeof species === 'object' ? species.base : null;
  const pokemon = data.pokemon && typeof data.pokemon === 'object' ? data.pokemon : null;
  const mon = base != null && pokemon ? pokemon[base] : null;
  const rawId = mon && typeof mon === 'object' ? mon.id : null;
  const cryId = typeof rawId === 'number' && Number.isFinite(rawId) && Number.isInteger(rawId) && rawId > 0 ? rawId : 0;
  if (!cryId) {
    UI.last = { kind, sp, form, stage: 0, cryId: 0, ok: false, at: now };
    return false;
  }
  let stage = 0;
  try {
    stage = evolutionStage(sp, speciesTable, 2);
  } catch {
    stage = 0;
  }
  if (typeof stage !== 'number' || !Number.isFinite(stage) || stage < 0) stage = 0;
  try {
    audio.cry(cryId, stage);
  } catch {
    // A muted or absent audio context must not break snapshot handling.
  }
  UI.last = { kind, sp, form, stage, cryId, ok: true, at: now };
  UI.flashAt = now;
  UI.seen++;
  return true;
}

function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  const id = state.id;
  if (id == null || !state.me || !state.snap) {
    UI.prevKind = null;
    UI.prevSp = '';
    UI.prevForm = '';
    return;
  }
  if (lastId !== id) {
    lastId = id;
    UI.prevKind = null;
    UI.prevSp = '';
    UI.prevForm = '';
    UI.lastKey = '';
  }
  const row = findRow(state);
  const kind = readTemp(state);
  const sp = row && typeof row.sp === 'string' ? row.sp : '';
  const form = row && row.f != null ? String(row.f) : '';
  if (kind === null) {
    if (UI.prevKind !== null) {
      UI.prevKind = null;
      UI.lastKey = '';
    }
    UI.prevSp = sp;
    UI.prevForm = form;
    return;
  }
  const entered = UI.prevKind !== kind || UI.prevSp !== sp || UI.prevForm !== form;
  if (!entered) {
    UI.prevSp = sp;
    UI.prevForm = form;
    return;
  }
  const key = kind + '|' + sp + '|' + form;
  if (key !== UI.lastKey) {
    UI.lastKey = key;
    playFormCry(kind, sp, form, state);
  }
  UI.prevKind = kind;
  UI.prevSp = sp;
  UI.prevForm = form;
}

function makeLine(doc, cls, text) {
  const el = doc.createElement('div');
  el.className = cls;
  try {
    el.textContent = text;
  } catch {
    // ignore
  }
  return el;
}

function setText(el, text) {
  if (!el) return;
  try {
    if (el.textContent !== text) el.textContent = text;
  } catch {
    // ignore
  }
}

function ensurePanel() {
  if (UI.panelEl && domRefs && domRefs.el === UI.panelEl) return domRefs;
  if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return null;
  try {
    const findById = sel => (typeof document.getElementById === 'function' ? document.getElementById(sel) : null);
    if (!findById(STYLE_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = PANEL_CSS;
      const head = document.head || document.documentElement || document.body;
      if (head && typeof head.appendChild === 'function') head.appendChild(style);
    }
    let el = findById(PANEL_ID);
    let title = null;
    let status = null;
    let desc = null;
    let active = null;
    if (el) {
      const query = cls => {
        if (typeof el.querySelector === 'function') {
          try {
            return el.querySelector('.' + cls);
          } catch {
            return null;
          }
        }
        const kids = el.children || [];
        for (let i = 0; i < kids.length; i++) {
          if (kids[i] && kids[i].className === cls) return kids[i];
        }
        return null;
      };
      title = query('fc-title');
      status = query('fc-status');
      desc = query('fc-desc');
      active = query('fc-active');
    } else {
      el = document.createElement('div');
      el.id = PANEL_ID;
      if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
    }
    if (!title) {
      title = makeLine(document, 'fc-title', TITLE_TEXT);
      if (typeof el.appendChild === 'function') el.appendChild(title);
    }
    if (!status) {
      status = makeLine(document, 'fc-status', '');
      if (typeof el.appendChild === 'function') el.appendChild(status);
    }
    if (!desc) {
      desc = makeLine(document, 'fc-desc', DESC_TEXT);
      if (typeof el.appendChild === 'function') el.appendChild(desc);
    }
    if (!active) {
      active = makeLine(document, 'fc-active', '');
      if (typeof el.appendChild === 'function') el.appendChild(active);
    }
    if (!el.parentNode) {
      const parent = findById('hud') || document.body || document.documentElement;
      if (parent && typeof parent.appendChild === 'function') parent.appendChild(el);
    }
    UI.panelEl = el;
    domRefs = { el, title, status, desc, active };
    return domRefs;
  } catch {
    return null;
  }
}

function panel(state) {
  UI.lastState = state || null;
  try {
    const refs = ensurePanel();
    if (!refs) return;
    const data = getData();
    const last = UI.last;
    const temp = state && state.me && state.me.temp && typeof state.me.temp === 'object' ? state.me.temp : null;
    let statusText;
    if (!state || (state.snap == null && state.id == null)) {
      statusText = 'Form Cries: watching your trainer';
    } else if (!last) {
      statusText = 'Last: No form change yet';
    } else if (last.ok) {
      statusText = 'Last: ' + kindLabel(last.kind) + ' - ' + spName(last.sp, data) + ' - stage ' + last.stage + ' - cry ' + last.cryId;
    } else {
      statusText = 'Last: ' + kindLabel(last.kind) + ' - cry unavailable';
    }
    const activeText = temp ? 'Active form: ' + kindLabel(temp.k) + ' (' + Math.ceil(Number(temp.t) || 0) + 's)' : '';
    const idText = state && state.id != null ? String(state.id) : '';
    const sig = idText + '|' + activeText + '|' + statusText;
    if (sig === UI.panelSig) return;
    UI.panelSig = sig;
    setText(refs.status, statusText);
    setText(refs.active, activeText);
  } catch {
    // panel must never throw
  }
}

export { onSnapshot, panel };
export default { id: ID, on: true, onSnapshot, panel };
