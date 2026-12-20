const ID = 'relic-mystery';
const RING_R = 28;
const PULSE_MS = 1400;
const TITLE = 'Mystery Echoes';
const RULE = 'Finish a region mystery, then return to its relic in the matching season or after beating a travelling trainer.';
const MAX_ROWS = 8;
const FAR_PX = 700;
const NEAR_PX = 420;

export const UI = {
  t: -1,
  id: null,
  e: [],
  done: 0,
  total: 25,
  built: false,
  el: null,
  html: '',
};

export const VIEW = {
  el: null,
  nodes: null,
  state: null,
};

function clearPanelNodes() {
  if (UI.el && UI.el.parentNode && typeof UI.el.parentNode.removeChild === 'function') {
    UI.el.parentNode.removeChild(UI.el);
  }
  VIEW.el = null;
  VIEW.nodes = null;
  VIEW.state = null;
}

export function resetUI(state) {
  const id = state && state.id != null ? state.id : null;
  const rawT = state && state.snap ? state.snap.t : null;
  const t = Number.isFinite(rawT) ? rawT : null;
  const idChanged = UI.id !== id;
  const wentBack = t != null && UI.t >= 0 && t < UI.t;
  if (!idChanged && !wentBack) {
    if (t != null) UI.t = t;
    return false;
  }
  clearPanelNodes();
  UI.t = t == null ? -1 : t;
  UI.id = id;
  UI.e = [];
  UI.done = 0;
  UI.total = 25;
  UI.built = false;
  UI.el = null;
  UI.html = '';
  return true;
}

export function playerRow(state) {
  if (!state || state.id == null || !state.snap || !Array.isArray(state.snap.p)) return null;
  const rows = state.snap.p;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row && row.id === state.id && Number.isFinite(row.x) && Number.isFinite(row.y)) {
      return row;
    }
  }
  return null;
}

export function onSnapshot(state, f) {
  const st = state || {};
  resetUI(st);
  const src = f && typeof f === 'object' ? f[ID] : null;
  const rows = [];
  if (src && Array.isArray(src.e)) {
    for (let i = 0; i < src.e.length && rows.length < MAX_ROWS; i++) {
      const entry = src.e[i];
      if (!Array.isArray(entry) || entry.length < 6) continue;
      const r = entry[0];
      const x = entry[1];
      const y = entry[2];
      const ready = entry[3];
      const seasonIdx = entry[4];
      const title = entry[5];
      if (!Number.isFinite(r) || !Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (!Number.isFinite(ready) || !Number.isFinite(seasonIdx)) continue;
      if (typeof title !== 'string') continue;
      rows.push({
        r,
        x,
        y,
        ready: ready ? 1 : 0,
        s: seasonIdx | 0,
        title: title.slice(0, 32),
      });
    }
  }
  UI.e = rows;
  let done = 0;
  let total = 25;
  if (src && Array.isArray(src.p) && st.id != null) {
    for (let i = 0; i < src.p.length; i++) {
      const row = src.p[i];
      if (!Array.isArray(row) || row[0] !== st.id) continue;
      done = Number.isFinite(row[1]) ? Math.round(row[1]) : 0;
      total = Number.isFinite(row[2]) && row[2] > 0 ? Math.round(row[2]) : 25;
      break;
    }
  }
  UI.done = done;
  UI.total = total;
}

export function nearest(state) {
  if (!state || state.id == null) return null;
  const me = playerRow(state);
  if (!me) return null;
  let best = null;
  let bestDist = Infinity;
  for (let i = 0; i < UI.e.length; i++) {
    const row = UI.e[i];
    if (!row || !Number.isFinite(row.x) || !Number.isFinite(row.y)) continue;
    const dist = Math.hypot(row.x - me.x, row.y - me.y);
    if (Number.isFinite(dist) && dist < bestDist) {
      bestDist = dist;
      best = row;
    }
  }
  return best ? { row: best, dist: bestDist } : null;
}

export { ID, RING_R, PULSE_MS, TITLE, RULE, FAR_PX, NEAR_PX };
