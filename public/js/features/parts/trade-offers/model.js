export const ID = 'trade-offers';
export const RANGE = 240;
export const UI = { t: -1, id: null, offers: [], done: 0, html: '', el: null, sentAt: -1e9, selfIds: new Set(), span: null, accept: null, decline: null };
export let lastState = null;
export function setLastState(state) {
  lastState = state;
}

export function resetUI(id, t) {
  UI.t = Number.isFinite(t) ? t : -1;
  UI.id = id;
  UI.offers = [];
  UI.done = 0;
  UI.html = '';
  UI.sentAt = -1e9;
  UI.selfIds = new Set();
}

export function resetIfNeeded(state) {
  const t = Number(state?.snap?.t);
  const id = state?.id ?? null;
  if ((Number.isFinite(t) && t < UI.t) || id !== UI.id) {
    resetUI(id, Number.isFinite(t) ? t : UI.t);
    return true;
  }
  return false;
}

export function isHuman(r) {
  return !!r && typeof r === 'object' && !r.w && !r.bt && !Array.isArray(r.np) && r.d !== 1;
}

export function humans(state) {
  const rows = state?.snap?.p;
  return Array.isArray(rows) ? rows.filter(isHuman) : [];
}

export function nearestHuman(state, ownRow) {
  const rows = state?.snap?.p;
  if (!Array.isArray(rows) || state?.id == null) return null;
  const own = ownRow && ownRow.id === state.id ? ownRow : rows.find(r => r && r.id === state.id);
  if (!own || !Number.isFinite(own.x) || !Number.isFinite(own.y)) return null;
  const maxD = RANGE * RANGE;
  let best = null,
    bestD = Infinity;
  for (const r of rows) {
    if (!isHuman(r) || r.dead || r.id === state.id || r.id === own.id) continue;
    if (!Number.isFinite(r.x) || !Number.isFinite(r.y)) continue;
    const dx = r.x - own.x,
      dy = r.y - own.y,
      d = dx * dx + dy * dy;
    if (d <= maxD && d < bestD) {
      bestD = d;
      best = r;
    }
  }
  return best;
}

export function incoming(state) {
  const id = state?.id;
  return id == null ? [] : UI.offers.filter(o => Array.isArray(o) && o.length >= 6 && o[2] === id);
}

export function outgoing(state) {
  const id = state?.id;
  return id == null ? [] : UI.offers.filter(o => Array.isArray(o) && o.length >= 6 && o[1] === id);
}

export function newest(list) {
  return list.length ? list[list.length - 1] : null;
}

export function rowName(state, id) {
  const rows = state?.snap?.p;
  const row = Array.isArray(rows) ? rows.find(r => r && r.id === id) : null;
  if (row && row.n != null && row.n !== '') return String(row.n);
  return id != null && id === state?.id ? 'You' : 'Trainer';
}

export function sendMsg(state, msg) {
  if (state && typeof state.send === 'function') state.send({ f: ID, ...msg });
}

export function onSnapshot(state, f) {
  if (!state) return;
  resetIfNeeded(state);
  const t = Number(state.snap?.t);
  if (Number.isFinite(t)) UI.t = t;
  const src = f || state.f || {};
  const frag = src[ID] || (state.f && state.f[ID]) || null;
  const raw = Array.isArray(frag?.o) ? frag.o : [];
  const offers = [];
  for (const o of raw) if (Array.isArray(o) && o.length >= 6) offers.push(o);
  UI.offers = offers;
  const id = state.id ?? null;
  const seen = UI.selfIds || new Set();
  const selfIds = new Set();
  let fresh = false;
  if (id != null) {
    for (const o of offers) {
      if (o[1] !== id) continue;
      selfIds.add(o[0]);
      if (!seen.has(o[0])) fresh = true;
    }
  }
  UI.selfIds = selfIds;
  if (fresh) UI.sentAt = Number(state.now) || 0;
  let done = 0;
  if (Array.isArray(frag?.d) && id != null) {
    for (const row of frag.d)
      if (Array.isArray(row) && row[0] === id) {
        done = Number(row[1]) || 0;
        break;
      }
  }
  UI.done = Math.max(0, Math.floor(done));
}
