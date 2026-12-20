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

export const UI = { t: -1, id: null, rows: [], built: false, el: null, html: '' };
let LIVE = null;

export function setLive(state) {
  LIVE = state;
}

export function getLive() {
  return LIVE;
}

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

export function splitRows(state) {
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

export { ID, TITLE, RULE, EMPTY, SPECTATE, LABEL_OFFER, LABEL_CANCEL, LABEL_ACCEPT, LABEL_DECLINE, CHIP };
