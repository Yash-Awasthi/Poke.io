// Club emblems client state: weekly club progress, membership and snapshot parsing.
import { CLUBS } from '/shared/clubs.js';

export const WEEKLY_LABEL = Object.freeze(['Discover 6 sites or relics', 'Collect 10 treat orbs', 'Knock out 20 wild Pokemon', 'Pick up 40 orbs']);
export const WEEKLY_NEED = Object.freeze([6, 10, 20, 40]);

export const UI = {
  t: -1,
  id: null,
  c: [],
  m: new Map(),
  cl: new Map(),
  wk: -1,
  own: -1,
  mask: 0,
  html: '',
  el: null,
  built: false,
  buttons: [],
  dom: null,
  lastState: null,
};

function resetData() {
  UI.c = [];
  UI.m = new Map();
  UI.cl = new Map();
  UI.wk = -1;
  UI.own = -1;
  UI.mask = 0;
  UI.html = '';
}

function copyRows(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (let i = 0; i < raw.length && out.length < 4; i++) {
    const row = raw[i];
    if (!Array.isArray(row)) continue;
    const ci = Math.trunc(Number(row[0]));
    if (!Number.isInteger(ci) || ci < 0 || ci >= CLUBS.length) continue;
    const have = Math.max(0, Number(row[1]) || 0),
      need = Math.max(0, Number(row[2]) || 0);
    const members = Math.max(0, Number(row[3]) || 0);
    const done = row[4] === 1 || row[4] === true ? 1 : 0;
    out.push([ci, have, need, members, done]);
  }
  return out;
}

function copyMap(raw) {
  const map = new Map();
  if (!Array.isArray(raw)) return map;
  for (let i = 0; i < raw.length; i++) {
    const pair = raw[i];
    if (!Array.isArray(pair) || pair.length < 2 || pair[0] == null) continue;
    const value = Number(pair[1]);
    if (!Number.isFinite(value)) continue;
    map.set(pair[0], Math.trunc(value));
  }
  return map;
}

export function findClubRow(ci) {
  for (let i = 0; i < UI.c.length; i++) {
    if (UI.c[i] && UI.c[i][0] === ci) return UI.c[i];
  }
  return null;
}

export function clubRow(ci) {
  const row = findClubRow(ci);
  if (row) return row;
  return [ci, 0, WEEKLY_NEED[ci] || 1, 0, 0];
}

function memberIds(ci) {
  const ids = [];
  if (!(UI.m instanceof Map)) return ids;
  for (const [pid, club] of UI.m) {
    if (club !== ci) continue;
    ids.push(pid);
    if (ids.length >= 16) break;
  }
  return ids;
}

export function memberNames(state, ci) {
  const rows = Array.isArray(state?.snap?.p) ? state.snap.p : [];
  return memberIds(ci).map(pid => {
    const row = rows.find(p => p && p.id === pid);
    return row && row.n ? String(row.n) : 'Trainer ' + pid;
  });
}

export function progressBarText(have, need) {
  const ratio = need > 0 ? have / need : have > 0 ? 1 : 0;
  const n = Math.max(0, Math.min(16, Math.round(ratio * 16)));
  return '█'.repeat(n) + '░'.repeat(16 - n);
}

export function onSnapshot(state, f) {
  const st = state || {};
  const t = st.snap?.t;
  if (Number.isFinite(t) && t < UI.t) resetData();
  if (Number.isFinite(t)) UI.t = t;
  if (st.id !== UI.id) UI.id = st.id ?? null;
  const source = f !== undefined ? f : st.f;
  const frag = source && typeof source === 'object' ? source['club-emblems'] : null;
  if (frag && typeof frag === 'object') {
    UI.wk = typeof frag.wk === 'number' && Number.isFinite(frag.wk) ? frag.wk : -1;
    UI.c = copyRows(frag.c);
    UI.m = copyMap(frag.m);
    UI.cl = copyMap(frag.cl);
  } else {
    UI.wk = -1;
    UI.c = [];
    UI.m = new Map();
    UI.cl = new Map();
  }
  const own = UI.m.get(st.id);
  UI.own = Number.isInteger(own) && own >= 0 && own < CLUBS.length ? own : -1;
  const mask = UI.cl.get(st.id);
  UI.mask = Number.isFinite(mask) ? mask : 0;
}
