// Shared feature-panel dock.
//
// Every `feat-*` panel root mounted under `#hud` starts hidden (`display:none`)
// so a wall of fixed panels can never cover the core HUD. The Panels button
// opens a drawer that lists the mounted feature panels; picking one moves its
// root into the drawer sheet (static flow, no fixed positioning) and closing
// the drawer returns the root to `#hud`, hidden again.
//
// Root contract: panels are direct children of `#hud` with id `feat-<feature-id>`.
// Always-visible overlays opt out of the dock with `data-feat-overlay="1"` on the
// root: they stay visible over the HUD and are never listed or moved by the drawer.

import { HUD_OVERLAYS, allFeatures } from '/shared/core-features.js';
const STYLE_ID = 'feat-panel-dock-css';
const BUTTON_ID = 'feat-panel-dock-btn';
const DRAWER_ID = 'feat-panel-dock-drawer';
const SHEET_ID = 'feat-panel-dock-sheet';
const HEAD_ID = 'feat-panel-dock-head';
const TITLE_ID = 'feat-panel-dock-title';
const LIST_ID = 'feat-panel-dock-list';
const BODY_ID = 'feat-panel-dock-body';
const BACK_ID = 'feat-panel-dock-back';
const CLOSE_ID = 'feat-panel-dock-close';
const FIND_ID = 'feat-panel-dock-find';
const OPEN_CLASS = 'feat-panel-open';
const RESERVED = new Set(['feat-context-hint', 'feat-safe-probe', 'feat-rotate-hint']);
const SELF_IDS = new Set([BUTTON_ID, DRAWER_ID, SHEET_ID, HEAD_ID, TITLE_ID, LIST_ID, BODY_ID, BACK_ID, CLOSE_ID, FIND_ID, STYLE_ID]);

// The attribute alone is not enough: too many modules claim it, and they pile up over the game.
const OVERLAY_ATTR = '[data-feat-overlay="1"]';
const OVERLAY_CSS = allFeatures() ? ':not(' + OVERLAY_ATTR + ')' : [...HUD_OVERLAYS].map(id => ':not(#' + id + ')').join('');

const GROUPS = [
  [
    'Battle',
    /^feat-(ace|aim|arena|boss|bout|combat|damage|drill|emerald|ground|hit|impact|juice|matchup|move|observe|odds|duration|slot|status|sustain|terrain|threat|trait|zone|auto|action|kill|provenance)/,
  ],
  ['Partner', /^feat-(ability|assist|bond|egg|evo|form|fossil|loadout|partner|ranch|coat|team|daily-draft|reward|idle)/],
  ['Camp and items', /^feat-(camp|stew|coin|trail-recipes|activity|lure|relic-offer|tower)/],
  ['Quests and goals', /^feat-(contract|courier|daily|first|hunt|milestone|region|relic|run|seasonal|site-trial|stop|tourney|world-goals|ascension|collection|start|respawn)/],
  ['Settings', /^feat-(audio|cvd|device|input|keyboard|keymap|safe|sound|touch|onboarding|data)/],
];
const groupOf = id => (GROUPS.find(g => g[1].test(id)) || ['World'])[0];

const CSS_TEXT = [
  '#hud > [id^="feat-"]:not(.' + OPEN_CLASS + '):not(#feat-context-hint):not(#feat-safe-probe):not(#feat-rotate-hint)' + OVERLAY_CSS + '{display:none!important;}',
  '#' +
    BUTTON_ID +
    '{position:fixed;right:8px;top:50%;transform:translateY(-50%);z-index:70;box-sizing:border-box;min-width:44px;min-height:44px;padding:8px 10px;background:var(--pk-paper,#fff);color:var(--pk-ink,#111);border:2px solid var(--pk-trim,#222);border-radius:8px;font:700 12px/1.2 system-ui,-apple-system,Segoe UI,sans-serif;box-shadow:0 2px 0 rgba(0,0,0,.25);cursor:pointer;}',
  '#' + BUTTON_ID + '[hidden]{display:none!important;}',
  '#' + BUTTON_ID + ':focus-visible,#' + DRAWER_ID + ' button:focus-visible{outline:2px solid var(--pk-ink,#111);outline-offset:2px;}',
  '#' + DRAWER_ID + '{position:fixed;inset:0;z-index:1001;display:flex;justify-content:flex-end;background:rgba(0,0,0,.5);}',
  '#' + DRAWER_ID + '[hidden]{display:none!important;}',
  '#' +
    SHEET_ID +
    '{box-sizing:border-box;display:flex;flex-direction:column;gap:10px;width:min(420px,100vw);height:100%;max-height:100%;padding:12px;background:var(--pk-paper,#fff);color:var(--pk-ink,#111);border-left:2px solid var(--pk-trim,#222);font:13px/1.35 system-ui,-apple-system,Segoe UI,sans-serif;overflow:hidden;}',
  '#' + FIND_ID + '{flex:none;min-height:44px;padding:8px 10px;font:inherit;border:2px solid var(--pk-trim,#222);border-radius:8px;box-sizing:border-box;}',
  '#' + SHEET_ID + ' [hidden]{display:none!important;}',
  '#' + HEAD_ID + '{display:flex;align-items:center;justify-content:space-between;gap:8px;flex:none;}',
  '#' + TITLE_ID + '{margin:0;font-size:15px;line-height:1.2;min-width:0;overflow-wrap:anywhere;}',
  '#' +
    HEAD_ID +
    ' button,#' +
    BACK_ID +
    '{min-width:44px;min-height:44px;padding:6px 10px;background:var(--pk-surface,#f5f5f5);color:var(--pk-ink,#111);border:2px solid var(--pk-trim,#222);border-radius:8px;font:700 12px/1.2 system-ui,sans-serif;cursor:pointer;}',
  '#' + LIST_ID + '{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;overflow:auto;min-height:0;flex:1 1 auto;}',
  '#' +
    LIST_ID +
    ' button{width:100%;min-height:44px;padding:8px 10px;text-align:left;background:var(--pk-surface,#f5f5f5);color:var(--pk-ink,#111);border:2px solid var(--pk-trim,#222);border-radius:8px;font:600 13px/1.2 system-ui,sans-serif;cursor:pointer;}',
  '#' + LIST_ID + ' button:hover{background:var(--pk-gold,#ffe08a);}',
  '#' + LIST_ID + ' li.dock-empty{padding:8px 2px;color:var(--pk-muted,#555);}',
  '#' + BODY_ID + '{display:flex;flex-direction:column;gap:8px;overflow:auto;min-height:0;flex:1 1 auto;}',
  '#' +
    BODY_ID +
    ' > [id^="feat-"]{display:block!important;position:static!important;inset:auto!important;top:auto!important;right:auto!important;bottom:auto!important;left:auto!important;transform:none!important;float:none!important;width:auto!important;height:auto!important;max-width:100%!important;max-height:none!important;margin:0!important;z-index:auto!important;opacity:1!important;visibility:visible!important;pointer-events:auto!important;box-sizing:border-box;}',
  '#' + LIST_ID + ' li.dock-group{margin-top:8px;font-weight:700;color:var(--pk-muted,#555);}',
  '@media (min-width:901px){#' + BUTTON_ID + '{right:252px;top:10px;min-height:32px;padding:6px 8px;transform:none;}}',
  '@media (max-width:480px){#' + SHEET_ID + '{width:100vw;border-left:0;}}',
].join('\n');

const UI = {
  doc: null,
  keyDoc: null,
  style: null,
  button: null,
  drawer: null,
  sheet: null,
  title: null,
  list: null,
  body: null,
  back: null,
  close: null,
  find: null,
  observer: null,
  hudObserved: null,
  selected: null,
  home: null,
  sig: '',
  scheduled: false,
};

function docOf() {
  return typeof document !== 'undefined' && document ? document : null;
}

function addClass(el, cls) {
  try {
    if (el && el.classList) el.classList.add(cls);
    else if (el && typeof el.className === 'string' && el.className.indexOf(cls) < 0) el.className = (el.className + ' ' + cls).trim();
  } catch {}
}

function removeClass(el, cls) {
  try {
    if (el && el.classList) el.classList.remove(cls);
    else if (el && typeof el.className === 'string')
      el.className = el.className
        .split(/\s+/)
        .filter(c => c && c !== cls)
        .join(' ');
  } catch {}
}

function makeEl(doc, tag, id, text) {
  const el = doc.createElement(tag);
  if (id) el.id = id;
  if (text != null) el.textContent = text;
  return el;
}

function labelOf(id) {
  const raw = String(id || '')
    .replace(/^feat-/, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  if (!raw) return 'Panel';
  return raw.replace(/\b[a-z]/g, ch => ch.toUpperCase());
}

function ensureStyle(doc) {
  let style = doc.getElementById(STYLE_ID);
  if (style) {
    UI.style = style;
    return style;
  }
  style = makeEl(doc, 'style', STYLE_ID);
  style.textContent = CSS_TEXT;
  const host = doc.head || doc.documentElement || doc.body;
  if (host && typeof host.appendChild === 'function') host.appendChild(style);
  UI.style = style;
  return style;
}

function isOverlay(el) {
  if (!el || el.nodeType !== 1) return false;
  if (!allFeatures()) return HUD_OVERLAYS.has(el.id);
  try {
    if (typeof el.getAttribute === 'function') {
      const v = el.getAttribute('data-feat-overlay');
      if (v === '1' || v === 'true' || v === '') return true;
    }
  } catch {}
  try {
    if (el.dataset && (el.dataset.featOverlay === '1' || el.dataset.featOverlay === 'true')) return true;
  } catch {}
  return false;
}

function isPanelRoot(el) {
  if (!el || el.nodeType !== 1) return false;
  const id = el.id || '';
  if (id.indexOf('feat-') !== 0) return false;
  if (RESERVED.has(id) || SELF_IDS.has(id)) return false;
  if (isOverlay(el)) return false;
  return true;
}

function rootsInHud(doc) {
  const out = [];
  const hud = doc.getElementById('hud');
  if (!hud) return out;
  const kids = hud.children || [];
  for (let i = 0; i < kids.length; i++) {
    if (isPanelRoot(kids[i])) out.push(kids[i]);
  }
  return out;
}

function closestById(node, attr) {
  let cur = node;
  while (cur && cur.nodeType === 1) {
    if (typeof cur.getAttribute === 'function' && cur.getAttribute(attr)) return cur;
    cur = cur.parentNode;
  }
  return null;
}

function resetSheetList() {
  if (!UI.list) return;
  while (UI.list.firstChild) UI.list.removeChild(UI.list.firstChild);
}

function refreshList(doc) {
  if (!UI.list) return;
  const roots = rootsInHud(doc);
  const ids = roots.map(r => r.id).sort();
  const sig = ids.join('|');
  if (sig === UI.sig && UI.list.childNodes.length) return;
  UI.sig = sig;
  resetSheetList();
  if (!ids.length) {
    const li = makeEl(doc, 'li', '', 'No feature panels are mounted.');
    li.className = 'dock-empty';
    UI.list.appendChild(li);
    return;
  }
  const order = [...GROUPS.map(g => g[0]), 'World'];
  if (!allFeatures()) ids.sort((a, b) => order.indexOf(groupOf(a)) - order.indexOf(groupOf(b)) || (a < b ? -1 : 1));
  let group = '';
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (!allFeatures() && groupOf(id) !== group) {
      group = groupOf(id);
      const head = makeEl(doc, 'li', '', group);
      head.className = 'dock-group';
      UI.list.appendChild(head);
    }
    const li = makeEl(doc, 'li');
    const btn = makeEl(doc, 'button', '', labelOf(id));
    btn.type = 'button';
    btn.setAttribute('data-panel-id', id);
    li.appendChild(btn);
    UI.list.appendChild(li);
  }
}

// Hides list rows that do not match, and any group heading left with no rows.
function applyFilter() {
  if (!UI.list || !UI.find) return;
  const q = String(UI.find.value || '')
    .trim()
    .toLowerCase();
  let head = null;
  for (const li of UI.list.children) {
    if (li.className === 'dock-group') {
      head = li;
      head.hidden = q !== '';
      continue;
    }
    li.hidden = q !== '' && !li.textContent.toLowerCase().includes(q);
    if (head && !li.hidden) head.hidden = false;
  }
}

// main.js pauses the game while the drawer covers it.
function announce(open) {
  try {
    UI.doc.dispatchEvent(new CustomEvent('pokeio:drawer', { detail: { open } }));
  } catch {}
}

function showList() {
  if (!UI.list) return;
  if (UI.find) UI.find.hidden = false;
  if (UI.title) UI.title.textContent = 'More';
  UI.list.hidden = false;
  if (UI.body) UI.body.hidden = true;
  if (UI.back) UI.back.hidden = true;
}

function restoreSelected() {
  const doc = UI.doc;
  const id = UI.selected;
  const home = UI.home;
  UI.selected = null;
  UI.home = null;
  if (!doc || !id || !UI.body) return;
  const el = doc.getElementById(id);
  if (!el) return;
  removeClass(el, OPEN_CLASS);
  if (el.parentNode !== UI.body) return;
  const parent = home && home.parent && home.parent.nodeType === 1 ? home.parent : doc.getElementById('hud') || doc.body;
  if (!parent || typeof parent.appendChild !== 'function') return;
  const next = home && home.next && home.next.parentNode === parent ? home.next : null;
  try {
    if (next && typeof parent.insertBefore === 'function') parent.insertBefore(el, next);
    else parent.appendChild(el);
  } catch {
    try {
      parent.appendChild(el);
    } catch {}
  }
}

function selectPanel(id) {
  const doc = UI.doc;
  if (!doc || !id || !UI.body) return;
  restoreSelected();
  const el = doc.getElementById(id);
  if (!el) return;
  UI.home = { parent: el.parentNode, next: el.nextSibling };
  UI.selected = id;
  try {
    UI.body.appendChild(el);
  } catch {
    UI.selected = null;
    UI.home = null;
    return;
  }
  addClass(el, OPEN_CLASS);
  if (UI.title) UI.title.textContent = labelOf(id);
  if (UI.list) UI.list.hidden = true;
  if (UI.find) UI.find.hidden = true;
  if (UI.back) UI.back.hidden = false;
  UI.body.hidden = false;
}

function openDrawer() {
  const doc = UI.doc;
  if (!doc || !UI.drawer) return;
  restoreSelected();
  UI.drawer.hidden = false;
  if (UI.button) UI.button.setAttribute('aria-expanded', 'true');
  showList();
  UI.sig = '';
  if (UI.find) UI.find.value = '';
  refreshList(doc);
  announce(true);
  try {
    if (UI.close && typeof UI.close.focus === 'function') UI.close.focus();
  } catch {}
}

function closeDrawer() {
  if (!UI.drawer) return;
  restoreSelected();
  UI.drawer.hidden = true;
  announce(false);
  if (UI.button) {
    UI.button.setAttribute('aria-expanded', 'false');
    try {
      if (typeof UI.button.focus === 'function') UI.button.focus();
    } catch {}
  }
  showList();
}

function sync() {
  const doc = docOf();
  if (!doc) return;
  if (!buildDom(doc)) return;
  const hud = doc.getElementById('hud');
  if (hud && typeof MutationObserver === 'function') {
    if (UI.hudObserved !== hud && UI.observer) {
      UI.hudObserved = hud;
      try {
        UI.observer.observe(hud, { childList: true });
      } catch {}
    }
  }
  const roots = rootsInHud(doc);
  for (let i = 0; i < roots.length; i++) removeClass(roots[i], OPEN_CLASS);
  if (UI.selected) {
    const sel = doc.getElementById(UI.selected);
    if (!sel) {
      UI.selected = null;
      UI.home = null;
      showList();
    } else if (UI.body && sel.parentNode !== UI.body) {
      try {
        UI.body.appendChild(sel);
      } catch {}
      addClass(sel, OPEN_CLASS);
    }
  }
  const drawerOpen = !!(UI.drawer && !UI.drawer.hidden);
  if (UI.button) {
    let live = false;
    if (hud && !hud.hidden) {
      try {
        live = typeof hud.getClientRects === 'function' ? hud.getClientRects().length > 0 : true;
      } catch {
        live = true;
      }
    }
    UI.button.hidden = !(live || drawerOpen);
  }
  if (drawerOpen && UI.list && !UI.list.hidden) refreshList(doc);
}

function scheduleSync() {
  if (UI.scheduled) return;
  UI.scheduled = true;
  const run = () => {
    UI.scheduled = false;
    sync();
  };
  if (typeof queueMicrotask === 'function') queueMicrotask(run);
  else setTimeout(run, 0);
}

function onKeyDown(ev) {
  if (!UI.drawer || UI.drawer.hidden || !ev) return;
  const key = ev.key;
  const code = ev.code;
  if (key === 'Escape' || key === 'Esc' || code === 'Escape') {
    try {
      ev.preventDefault();
      ev.stopPropagation();
    } catch {}
    closeDrawer();
  }
}

function buildDom(doc) {
  if (!doc || !doc.body) return false;
  if (UI.doc === doc && UI.button && UI.button.parentNode) return true;
  UI.doc = doc;
  UI.sig = '';
  UI.selected = null;
  UI.home = null;
  ensureStyle(doc);

  const button = makeEl(doc, 'button', BUTTON_ID, 'MORE');
  button.type = 'button';
  button.hidden = true;
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', DRAWER_ID);
  button.setAttribute('aria-label', 'Feature panels');
  button.addEventListener('click', () => {
    if (UI.drawer && !UI.drawer.hidden) closeDrawer();
    else openDrawer();
  });
  doc.body.appendChild(button);

  const drawer = makeEl(doc, 'div', DRAWER_ID);
  drawer.hidden = true;
  drawer.setAttribute('role', 'dialog');
  drawer.setAttribute('aria-modal', 'true');
  drawer.setAttribute('aria-labelledby', TITLE_ID);
  drawer.addEventListener('click', ev => {
    if (ev && ev.target === drawer) closeDrawer();
  });

  const sheet = makeEl(doc, 'div', SHEET_ID);
  const head = makeEl(doc, 'div', HEAD_ID);
  const title = makeEl(doc, 'h2', TITLE_ID, 'Feature panels');
  const back = makeEl(doc, 'button', BACK_ID, 'Back');
  back.type = 'button';
  back.hidden = true;
  back.addEventListener('click', () => {
    restoreSelected();
    showList();
    refreshList(doc);
  });
  const close = makeEl(doc, 'button', CLOSE_ID, 'Close');
  close.type = 'button';
  close.addEventListener('click', closeDrawer);
  head.appendChild(title);
  head.appendChild(back);
  head.appendChild(close);

  const list = makeEl(doc, 'ul', LIST_ID);
  list.addEventListener('click', ev => {
    const btn = closestById(ev && ev.target, 'data-panel-id');
    if (!btn) return;
    selectPanel(btn.getAttribute('data-panel-id'));
  });

  const body = makeEl(doc, 'div', BODY_ID);
  body.hidden = true;
  sheet.appendChild(head);
  sheet.appendChild(list);
  sheet.appendChild(body);
  const find = makeEl(doc, 'input', FIND_ID);
  find.type = 'search';
  find.placeholder = 'Find a feature';
  find.setAttribute('aria-label', 'Find a feature');
  find.addEventListener('input', applyFilter);
  if (typeof sheet.insertBefore === 'function') sheet.insertBefore(find, list);
  UI.find = find;
  drawer.appendChild(sheet);
  doc.body.appendChild(drawer);

  UI.button = button;
  UI.drawer = drawer;
  UI.sheet = sheet;
  UI.title = title;
  UI.list = list;
  UI.body = body;
  UI.back = back;
  UI.close = close;

  if (UI.keyDoc !== doc && typeof doc.addEventListener === 'function') {
    UI.keyDoc = doc;
    doc.addEventListener('keydown', onKeyDown, true);
  }
  if (typeof MutationObserver === 'function' && !UI.observer) {
    try {
      UI.observer = new MutationObserver(scheduleSync);
      UI.observer.observe(doc.body, { childList: true });
    } catch {
      UI.observer = null;
    }
  }
  return true;
}

function boot() {
  const doc = docOf();
  if (!doc) return;
  if (!doc.body) {
    if (typeof doc.addEventListener === 'function') doc.addEventListener('DOMContentLoaded', boot, { once: true });
    return;
  }
  if (!buildDom(doc)) return;
  sync();
}

export function panel() {
  boot();
}

if (typeof document !== 'undefined' && document) boot();

export default { id: 'panel-dock', on: true, panel };
