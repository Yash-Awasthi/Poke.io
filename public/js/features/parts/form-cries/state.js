// Client feature: form-cries
// Plays the modern species cry with the right evolution stage when the local
// player enters a temporary Mega Evolution or Dynamax form. Reads the
// authoritative snapshot (`state.me.temp` plus the local row sp/f/tm) rather
// than the fx array, so it works offline and on LAN where fx may be empty.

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

function getLastId() {
  return lastId;
}

function setLastId(id) {
  lastId = id;
}

function getDomRefs() {
  return domRefs;
}

function setDomRefs(refs) {
  domRefs = refs;
}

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

export { ID, PANEL_ID, STYLE_ID, TITLE_TEXT, DESC_TEXT, PANEL_CSS, UI, root, getData, getAudio, kindLabel, spName, findRow, readTemp, getLastId, setLastId, getDomRefs, setDomRefs };
