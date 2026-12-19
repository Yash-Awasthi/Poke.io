import { RUN_LIMIT, label, parseRuns, score } from '../runs.js';

const SECTION_ID = 'feat-best-runs';
const HEADING_ID = 'feat-best-runs-h';
const LIST_ID = 'feat-best-runs-list';
const EMPTY_ID = 'feat-best-runs-empty';
const CSS_ID = 'feat-start-records-css';
const TITLE = 'Best runs';
const EMPTY_TEXT = 'No finished runs yet - survive, catch and score to set one.';
const JOIN_ARIA = 'Join link for friends on your Wi-Fi';
const COPY_ARIA = 'Copy join link';
const JOIN_HELP = 'Open this link on another device on the same Wi-Fi to join your game.';
const COPY_COPIED = 'Copied';
const COPY_FAILED = 'Copy failed - select the link and copy it';

const MODE_NAMES = Object.freeze({
  ffa: 'Free-for-all',
  br: 'Battle Royale',
  daily: 'Daily',
  team: 'Team',
});

const PANEL_MS = 1000;
const STATUS_MS = 1600;
const POLL_MS = 50;
const POLL_MAX = 80;

const CSS = `
#feat-best-runs { display: grid; gap: var(--pk-sp-2); margin-top: var(--pk-sp-3); padding: var(--pk-sp-3); color: var(--pk-ink); background: var(--pk-paper); border: var(--pk-bw-2) solid var(--pk-trim); border-radius: var(--pk-r-md); }
#feat-best-runs-h { margin: 0; color: var(--pk-muted); font-size: 0.78rem; letter-spacing: 0.06em; text-transform: uppercase; }
#feat-best-runs-list { display: grid; gap: var(--pk-sp-1); margin: 0; padding: 0; list-style: none; }
.feat-best-row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: var(--pk-sp-2); padding: var(--pk-sp-1) var(--pk-sp-2); color: var(--pk-ink); background: var(--pk-surface); border: var(--pk-bw-2) solid var(--pk-trim); border-radius: var(--pk-r-md); font-size: 0.82rem; line-height: 1.25; }
.feat-best-row.feat-best-top { border-color: var(--pk-ink); }
.feat-best-ord { color: var(--pk-muted); font-size: 0.72rem; font-variant-numeric: tabular-nums; white-space: nowrap; }
.feat-best-top .feat-best-ord { color: var(--pk-ink); font-weight: 700; }
.feat-best-line { min-width: 0; overflow-wrap: anywhere; }
.feat-best-mode { color: var(--pk-muted); font-size: 0.7rem; letter-spacing: 0.03em; text-transform: uppercase; white-space: nowrap; }
#feat-best-runs-empty { margin: 0; color: var(--pk-muted); font-size: 0.82rem; }
#feat-best-runs-empty[hidden] { display: none; }
.feat-join-card { display: flex; flex-wrap: wrap; align-items: center; gap: var(--pk-sp-2); padding: var(--pk-sp-3); background: var(--pk-paper); border: var(--pk-bw-2) solid var(--pk-trim); border-radius: var(--pk-r-md); }
.feat-join-card > label { flex: 1 1 12rem; min-width: 0; }
.feat-join-card > label #joinLink { width: 100%; box-sizing: border-box; }
.feat-join-card > button { flex: 0 0 auto; }
.feat-join-help, .feat-join-status { flex-basis: 100%; margin: 0; color: var(--pk-muted); font-size: 0.78rem; line-height: 1.3; }
.feat-join-status { min-height: 1.05em; }
@media (max-width: 420px) {
  .feat-best-row { grid-template-columns: auto minmax(0, 1fr); }
  .feat-best-mode { grid-column: 2; }
}
`;

let booted = false;
let lastKey = null;
let lastPanelAt = 0;
let observerBound = false;
let storageBound = false;
let copyBound = false;
const rowPool = [];
const joinTimers = { poll: null, clear: null };

function queryOne(root, selector) {
  try {
    return root && typeof root.querySelector === 'function' ? root.querySelector(selector) : null;
  } catch {
    return null;
  }
}

function addClass(el, name) {
  if (!el) return;
  if (el.classList && typeof el.classList.add === 'function') {
    el.classList.add(name);
    return;
  }
  const cur = String(el.className || '');
  if (!cur.split(/\s+/).includes(name)) el.className = cur ? `${cur} ${name}` : name;
}

function setHidden(el, hidden) {
  if (!el) return;
  el.hidden = !!hidden;
  try {
    if (hidden) el.setAttribute('hidden', '');
    else el.removeAttribute('hidden');
  } catch {}
}

function closestRow(node, stop) {
  let cur = node;
  while (cur && cur !== stop) {
    if (cur.classList && typeof cur.classList.contains === 'function' && cur.classList.contains('joinRow')) return cur;
    const cls = cur.className ? String(cur.className) : '';
    if (cls.split(/\s+/).includes('joinRow')) return cur;
    cur = cur.parentNode;
  }
  return null;
}

function injectCss(doc) {
  let existing = null;
  try {
    existing = doc.getElementById(CSS_ID);
  } catch {}
  if (existing) return;
  const head = doc.head || doc.documentElement;
  if (!head) return;
  const style = doc.createElement('style');
  style.id = CSS_ID;
  style.textContent = CSS;
  head.appendChild(style);
}

function findAnchor(doc, stack) {
  const link = doc.getElementById('joinLink');
  if (link) {
    const row = closestRow(link, stack);
    if (row && row.parentNode === stack) return row;
    let node = link;
    while (node && node.parentNode && node.parentNode !== stack) node = node.parentNode;
    if (node && node.parentNode === stack) return node;
  }
  const row = queryOne(stack, '.joinRow');
  if (row && row.parentNode === stack) return row;
  const err = doc.getElementById('menuErr');
  if (err && err.parentNode === stack) return err;
  return stack.lastElementChild || stack.lastChild || null;
}

function buildSection(doc, stack) {
  const section = doc.createElement('section');
  section.id = SECTION_ID;
  section.setAttribute('aria-labelledby', HEADING_ID);

  const heading = doc.createElement('h2');
  heading.id = HEADING_ID;
  heading.textContent = TITLE;

  const list = doc.createElement('ol');
  list.id = LIST_ID;

  const empty = doc.createElement('p');
  empty.id = EMPTY_ID;
  empty.setAttribute('aria-live', 'polite');
  empty.textContent = EMPTY_TEXT;

  section.appendChild(heading);
  section.appendChild(list);
  section.appendChild(empty);

  const anchor = findAnchor(doc, stack);
  if (anchor && anchor.parentNode === stack) stack.insertBefore(section, anchor);
  else stack.appendChild(section);

  lastKey = null;
  rowPool.length = 0;
}

function stopCopyPoll() {
  if (joinTimers.poll !== null) {
    try {
      clearInterval(joinTimers.poll);
    } catch {}
    joinTimers.poll = null;
  }
}

function setJoinStatus(status, message) {
  if (joinTimers.clear !== null) {
    try {
      clearTimeout(joinTimers.clear);
    } catch {}
    joinTimers.clear = null;
  }
  try {
    status.textContent = message || '';
  } catch {}
  if (message) {
    joinTimers.clear = setTimeout(() => {
      joinTimers.clear = null;
      try {
        status.textContent = '';
      } catch {}
    }, STATUS_MS);
  }
}

function readCopyState(btn) {
  const text = String(btn.textContent || '').trim().toUpperCase();
  if (text === 'COPIED') return COPY_COPIED;
  if (text === 'COPY FAILED') return COPY_FAILED;
  return '';
}

function bindCopyFeedback(btn, status) {
  if (copyBound) return;
  copyBound = true;
  btn.addEventListener('click', () => {
    try {
      stopCopyPoll();
      setJoinStatus(status, '');
      const immediate = readCopyState(btn);
      if (immediate) {
        setJoinStatus(status, immediate);
        return;
      }
      let tries = 0;
      joinTimers.poll = setInterval(() => {
        tries++;
        const msg = readCopyState(btn);
        if (msg) {
          stopCopyPoll();
          setJoinStatus(status, msg);
        } else if (tries >= POLL_MAX) {
          stopCopyPoll();
        }
      }, POLL_MS);
    } catch {}
  });
}

function enhanceJoin(doc) {
  const link = doc.getElementById('joinLink');
  if (link && !link.getAttribute('aria-label')) link.setAttribute('aria-label', JOIN_ARIA);

  const btn = doc.getElementById('joinCopyBtn');
  if (btn && !btn.getAttribute('aria-label')) btn.setAttribute('aria-label', COPY_ARIA);

  const row = (link && (closestRow(link, doc.body) || closestRow(link, null))) || queryOne(doc, '.joinRow');
  if (!row) return;
  addClass(row, 'feat-join-card');

  let help = doc.getElementById('feat-join-help');
  if (!help) {
    help = doc.createElement('p');
    help.id = 'feat-join-help';
    help.className = 'feat-join-help';
    help.textContent = JOIN_HELP;
    row.appendChild(help);
  }

  let status = doc.getElementById('feat-join-status');
  if (!status) {
    status = doc.createElement('span');
    status.id = 'feat-join-status';
    status.className = 'feat-join-status';
    status.setAttribute('aria-live', 'polite');
    status.textContent = '';
    row.appendChild(status);
  }

  if (btn && typeof btn.addEventListener === 'function') bindCopyFeedback(btn, status);
}

function bindObservers(doc) {
  const menu = doc.getElementById('menu');
  if (!observerBound && menu && typeof MutationObserver !== 'undefined') {
    try {
      observerBound = true;
      const obs = new MutationObserver(() => {
        try {
          const hidden = typeof menu.hasAttribute === 'function' ? menu.hasAttribute('hidden') : menu.hidden;
          if (!hidden) refreshRecords();
        } catch {}
      });
      obs.observe(menu, { attributes: true, attributeFilter: ['hidden'] });
    } catch {}
  }
  if (!storageBound && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    storageBound = true;
    window.addEventListener('storage', ev => {
      try {
        if (!ev || ev.key === 'runs' || ev.key === null || ev.key === undefined) refreshRecords();
      } catch {}
    });
  }
}

function initRecords() {
  const doc = typeof document === 'undefined' ? null : document;
  if (!doc) return;
  try {
    if (doc.getElementById(SECTION_ID)) {
      refreshRecords();
      return;
    }
    if (booted) return;
    const stack = queryOne(doc, '#menu .box.stack');
    if (!stack) return;
    booted = true;
    injectCss(doc);
    buildSection(doc, stack);
    enhanceJoin(doc);
    bindObservers(doc);
    refreshRecords();
  } catch {}
}

function readRuns() {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return { ok: false, raw: null };
    return { ok: true, raw: localStorage.getItem('runs') };
  } catch {
    return { ok: false, raw: null };
  }
}

function modeName(mode) {
  const id = typeof mode === 'string' && mode.trim() ? mode.trim().toLowerCase() : 'ffa';
  if (Object.prototype.hasOwnProperty.call(MODE_NAMES, id)) return MODE_NAMES[id];
  return id.toUpperCase();
}

function rowSlot(doc, index) {
  let slot = rowPool[index];
  if (slot) return slot;
  const li = doc.createElement('li');
  const ord = doc.createElement('span');
  ord.className = 'feat-best-ord';
  const line = doc.createElement('span');
  line.className = 'feat-best-line';
  const mode = doc.createElement('span');
  mode.className = 'feat-best-mode';
  li.appendChild(ord);
  li.appendChild(line);
  li.appendChild(mode);
  slot = { li, ord, line, mode };
  rowPool[index] = slot;
  return slot;
}

function fillRow(slot, run, index) {
  const top = index === 0;
  slot.li.className = top ? 'feat-best-row feat-best-top' : 'feat-best-row';
  slot.ord.textContent = top ? '#1 BEST' : `#${index + 1}`;
  slot.line.textContent = label(run, run.secs || 0);
  slot.mode.textContent = modeName(run && run.mode);
}

function refreshRecords() {
  const doc = typeof document === 'undefined' ? null : document;
  if (!doc) return;
  try {
    const list = doc.getElementById(LIST_ID);
    const empty = doc.getElementById(EMPTY_ID);
    if (!list || !empty) return;
    const stored = readRuns();
    const key = stored.ok ? (stored.raw == null ? '' : String(stored.raw)) : '\u0000unreadable';
    if (key === lastKey) return;
    lastKey = key;

    const rows = stored.ok ? parseRuns(stored.raw).slice(0, RUN_LIMIT).sort((a, b) => score(b) - score(a)) : [];
    while (list.firstChild) list.removeChild(list.firstChild);

    if (!rows.length) {
      empty.textContent = EMPTY_TEXT;
      setHidden(empty, false);
      return;
    }

    empty.textContent = '';
    setHidden(empty, true);
    const count = Math.min(rows.length, RUN_LIMIT);
    for (let i = 0; i < count; i++) {
      const slot = rowSlot(doc, i);
      fillRow(slot, rows[i], i);
      if (slot.li.parentNode) slot.li.parentNode.removeChild(slot.li);
      list.appendChild(slot.li);
    }
  } catch {}
}

export function panel(state) {
  try {
    if (typeof document === 'undefined') return;
    const doc = document;
    if (!doc.getElementById('menu')) return;
    const now = Date.now();
    if (lastPanelAt && now - lastPanelAt < PANEL_MS) return;
    lastPanelAt = now;
    initRecords();
    refreshRecords();
  } catch {}
}

if (typeof document !== 'undefined') initRecords();

export default { id: 'start-records', on: true, panel };
