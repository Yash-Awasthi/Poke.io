// Contextual one-time hints: shows a small toast once per first-time situation,
// persisted forever in localStorage `pk_hints_v1`, throttled with a 3-item queue.

const ID = 'context-hints';
const STORE_KEY = 'pk_hints_v1';
const CHECK_MS = 450;
const SHOW_MS = 6000;
const GAP_MS = 9000;
const QUEUE_MAX = 3;

const HINTS = Object.freeze([
  Object.freeze({ id: 'points', text: 'You have stat points - press 5-0 to spend them.' }),
  Object.freeze({ id: 'party', text: 'Press R to swap your active partner.' }),
  Object.freeze({
    id: 'wild',
    text: 'Hold C (or touch CATCH) then attack a wild Pokémon to start a duel and catch it.',
  }),
  Object.freeze({
    id: 'lowhp',
    text: 'Low HP - back off and press Q to dodge, or step into a Pokémon Center in town to heal.',
  }),
  Object.freeze({ id: 'trainer', text: 'A gym leader or trainer is nearby - press G to challenge.' }),
  Object.freeze({
    id: 'town',
    text: 'Pokémon Centers in towns heal your whole party while you stand in them.',
  }),
  Object.freeze({
    id: 'duel',
    text: 'Win the duel to catch the wild Pokémon - move, dodge and attack in the ring.',
  }),
]);

const HINT_BY_ID = Object.freeze(Object.fromEntries(HINTS.map(h => [h.id, h])));
const HINT_IDS = new Set(HINTS.map(h => h.id));

const CHECK = {
  points(state) {
    return Number(state.me.pts) > 0 && !state.me.dead;
  },
  party(state) {
    return Array.isArray(state.me.party) && state.me.party.length > 1;
  },
  wild(state, mineRow, rows) {
    return nearRow(rows, mineRow, q => q.w === 1 && !q.d, 260);
  },
  lowhp(state, mineRow) {
    return (
      !!mineRow &&
      !mineRow.d &&
      Number.isFinite(mineRow.mh) &&
      mineRow.mh > 0 &&
      Number.isFinite(mineRow.hp) &&
      mineRow.hp / mineRow.mh < 0.35
    );
  },
  trainer(state, mineRow, rows) {
    return nearRow(rows, mineRow, q => Array.isArray(q.np) && !q.np[3] && !q.np[4], 300);
  },
  town(state) {
    return typeof state.me.town === 'string' && state.me.town.length > 0;
  },
  duel(state, mineRow) {
    return !!(state.me.duel || (mineRow && mineRow.dl));
  },
};

const UI = {
  seen: new Set(),
  pending: new Set(),
  queue: [],
  current: null,
  shownAt: 0,
  nextAt: 0,
  lastCheck: 0,
  el: null,
  timer: 0,
  loaded: false,
  styled: false,
};

const CSS = [
  '#feat-context-hint { position: fixed; left: 50%; top: calc(18% + env(safe-area-inset-top, 0px)); transform: translateX(-50%); max-width: min(420px, 92vw); padding: 8px 12px; background: var(--pk-toast-bg); color: var(--pk-paper); border: var(--pk-bw-2) solid var(--pk-trim); border-radius: var(--pk-r-md); font-size: 8px; line-height: 1.5; pointer-events: none; z-index: 900; text-align: center; }',
  '#feat-context-hint[hidden] { display: none; }',
  '@media (prefers-reduced-motion: reduce) { #feat-context-hint { transition: none; animation: none; } }',
].join('\n');

function hasDocument() {
  return typeof document !== 'undefined' && !!document;
}

function byId(id) {
  if (!hasDocument()) return null;
  try {
    return typeof document.getElementById === 'function' ? document.getElementById(id) : null;
  } catch (e) {
    return null;
  }
}

function rowsOf(state) {
  const rows = state && state.snap ? state.snap.p : null;
  return Array.isArray(rows) ? rows : [];
}

function mineRowOf(state, rows) {
  if (!state || state.id == null) return null;
  for (const row of rows) {
    if (row && row.id === state.id) return row;
  }
  return null;
}

function isNear(rows, mineRow, match, radius) {
  if (!mineRow || !Number.isFinite(mineRow.x) || !Number.isFinite(mineRow.y)) return false;
  for (const q of rows) {
    if (!q || typeof q !== 'object') continue;
    if (!match(q)) continue;
    if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) continue;
    if (Math.hypot(q.x - mineRow.x, q.y - mineRow.y) <= radius) return true;
  }
  return false;
}

function nearRow(rows, mineRow, match, radius) {
  return isNear(rows, mineRow, match, radius);
}

function storageGet() {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return null;
    return localStorage.getItem(STORE_KEY);
  } catch (e) {
    return null;
  }
}

function storageSet(value) {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return false;
    localStorage.setItem(STORE_KEY, value);
    return true;
  } catch (e) {
    return false;
  }
}

function parseStored(raw) {
  if (typeof raw !== 'string' || !raw) return [];
  let data;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return [];
  }
  if (Array.isArray(data)) return data;
  if (data && typeof data === 'object') {
    if (Array.isArray(data.seen)) return data.seen;
    if (Array.isArray(data.ids)) return data.ids;
    const out = [];
    for (const key of Object.keys(data)) if (data[key]) out.push(key);
    return out;
  }
  return [];
}

function saveSeen() {
  const list = [];
  for (const hint of HINTS) if (UI.seen.has(hint.id)) list.push(hint.id);
  storageSet(JSON.stringify(list));
}

function loadSeen() {
  if (UI.loaded) return;
  UI.loaded = true;
  let pruned = false;
  for (const item of parseStored(storageGet())) {
    if (typeof item !== 'string' || !HINT_IDS.has(item)) {
      pruned = true;
      continue;
    }
    UI.seen.add(item);
  }
  if (pruned) saveSeen();
}

function markSeen(id) {
  if (UI.seen.has(id)) return;
  UI.seen.add(id);
  saveSeen();
}

function injectStyle() {
  if (UI.styled || !hasDocument()) return;
  const existing = byId('feat-hints-css');
  if (existing) {
    UI.styled = true;
    return;
  }
  if (typeof document.createElement !== 'function') return;
  const head = document.head || document.documentElement;
  if (!head || typeof head.appendChild !== 'function') return;
  const style = document.createElement('style');
  if (!style) return;
  style.id = 'feat-hints-css';
  style.textContent = CSS;
  head.appendChild(style);
  UI.styled = true;
}

function ensureEl() {
  if (!hasDocument()) return null;
  if (UI.el && UI.el.parentNode) return UI.el;
  let el = byId('feat-context-hint');
  if (!el) {
    if (typeof document.createElement !== 'function') return null;
    el = document.createElement('div');
    if (!el) return null;
    el.id = 'feat-context-hint';
    if (typeof el.setAttribute === 'function') {
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      el.setAttribute('data-hint-id', '');
    }
    el.hidden = true;
    const host = byId('hud') || document.body || document.documentElement;
    if (!host || typeof host.appendChild !== 'function') return null;
    host.appendChild(el);
  }
  UI.el = el;
  return el;
}

function initHints() {
  if (!hasDocument()) return;
  injectStyle();
  loadSeen();
  if (byId('hud') || document.body) ensureEl();
}

function hideHint(now) {
  UI.current = null;
  UI.shownAt = 0;
  UI.nextAt = (Number.isFinite(now) ? now : 0) + GAP_MS;
  const el = UI.el || ensureEl();
  if (el) el.hidden = true;
}

function showHint(id, state, now) {
  const hint = HINT_BY_ID[id];
  if (!hint) return false;
  UI.pending.delete(id);
  markSeen(id);
  const el = ensureEl();
  if (el) {
    el.textContent = hint.text;
    if (typeof el.setAttribute === 'function') el.setAttribute('data-hint-id', hint.id);
    el.hidden = false;
  }
  UI.current = id;
  UI.shownAt = now;
  return true;
}

function enqueueHint(id) {
  if (!HINT_BY_ID[id] || UI.seen.has(id) || UI.pending.has(id)) return false;
  if (UI.current === id) return false;
  while (UI.queue.length >= QUEUE_MAX) {
    const dropped = UI.queue.shift();
    if (dropped) UI.pending.delete(dropped);
  }
  UI.queue.push(id);
  UI.pending.add(id);
  return true;
}

function checkCondition(id, state, mineRow, rows) {
  const fn = CHECK[id];
  if (typeof fn !== 'function') return false;
  try {
    return !!fn(state, mineRow, rows);
  } catch (e) {
    return false;
  }
}

function evaluateTriggers(state, mineRow, rows) {
  for (const hint of HINTS) {
    if (UI.seen.has(hint.id) || UI.pending.has(hint.id)) continue;
    if (UI.current === hint.id) continue;
    if (checkCondition(hint.id, state, mineRow, rows)) {
      enqueueHint(hint.id);
      break;
    }
  }
}

function pumpQueue(state, now) {
  if (UI.current || now < UI.nextAt) return;
  while (UI.queue.length) {
    const id = UI.queue.shift();
    if (id) UI.pending.delete(id);
    if (!id || !HINT_BY_ID[id] || UI.seen.has(id)) continue;
    showHint(id, state, now);
    break;
  }
}

function panel(state) {
  if (!hasDocument()) return;
  initHints();
  if (!state || !state.me || !state.snap || state.id == null) return;
  const now = Number.isFinite(state.now) ? state.now : 0;
  const menu = byId('menu');
  if (menu && !menu.hidden) return;
  const onboarding = byId('feat-onboarding');
  if (onboarding && !onboarding.hidden) {
    if (UI.current) hideHint(now);
    return;
  }
  if (UI.current && now - UI.shownAt >= SHOW_MS) hideHint(now);
  const rows = rowsOf(state);
  const mineRow = mineRowOf(state, rows);
  if (mineRow && mineRow.d === 1) {
    pumpQueue(state, now);
    return;
  }
  if (now - UI.lastCheck >= CHECK_MS) {
    UI.lastCheck = now;
    evaluateTriggers(state, mineRow, rows);
  }
  pumpQueue(state, now);
}

if (hasDocument()) initHints();

export default { id: ID, on: true, panel };
