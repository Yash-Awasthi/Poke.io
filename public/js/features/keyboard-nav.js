// Keyboard navigation and focus trap (U2): Tab trap inside modal dialogs, roving
// arrow/Home/End focus in visible control groups, and a skip-to-controls link.
// Focus ring styling itself lives in public/css/app.css (Block 1) and is not duplicated here.

const CSS_ID = 'feat-kbnav-css';
const SKIP_CLASS = 'feat-kbnav-skip';
const ROOT_ATTR = 'data-kbnav';
const GROUP_ATTR = 'data-kbnav-group';
const FOCUSABLE = 'button, a[href], input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])';
const NAV_KEYS = Object.freeze(['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);
const HUD_GROUPS = Object.freeze([
  Object.freeze({ id: 'tools', sel: '#tools button', self: false }),
  Object.freeze({ id: 'moves', sel: '#moves .move', self: false }),
  Object.freeze({ id: 'upList', sel: '#upList .up', self: false }),
  Object.freeze({ id: 'party', sel: '#party .slot button, #party button', self: false }),
  Object.freeze({ id: 'touchBar', sel: '#touchBar .btn', self: false }),
  Object.freeze({ id: 'dodgeBtn', sel: '#dodgeBtn', self: true }),
]);
const CSS = [
  '.picker .grid, #dexGrid { scroll-padding: 12px; }',
  ':where([data-kbnav-group]) { scroll-margin: 44px; }',
  '.feat-kbnav-skip { position: fixed; top: 8px; left: 8px; z-index: 9999; padding: 8px 12px; border: var(--pk-bw-2) solid var(--pk-ink); border-radius: 8px; background: var(--pk-focus); color: var(--pk-ink); text-decoration: none; transform: translateY(-200%); }',
  '.feat-kbnav-skip:focus, .feat-kbnav-skip:focus-visible { transform: none; }',
].join('\n');

function isEl(x) { if (!x) return false; try { if (typeof Element !== 'undefined') return x instanceof Element; } catch {} return x.nodeType === 1; }

function computedStyle(el) {
  try { if (typeof getComputedStyle === 'function') return getComputedStyle(el); } catch {}
  try { const view = typeof document !== 'undefined' && document && document.defaultView; return view && view.getComputedStyle ? view.getComputedStyle(el) : null; } catch {}
  return null;
}


function visible(el) {
  if (!el) return false;
  try { if (el.hidden === true || (el.getAttribute && el.getAttribute('aria-hidden') === 'true') || (el.style && el.style.display === 'none')) return false; } catch {}
  const cs = computedStyle(el);
  return !(cs && cs.display === 'none');
}

function shown(el) {
  if (!visible(el)) return false;
  try { if (el.closest && el.closest('[hidden]')) return false; } catch {}
  try {
    if (typeof el.getBoundingClientRect === 'function') {
      const r = el.getBoundingClientRect();
      if (r && !(r.width > 0 && r.height > 0)) return false;
    }
  } catch {}
  return true;
}

function enabled(el) {
  if (!el) return false;
  try { if (el.disabled === true || (el.getAttribute && el.getAttribute('aria-disabled') === 'true')) return false; } catch {}
  return true;
}

function collect(nodes) {
  const out = [];
  if (!nodes) return out;
  let n = 0;
  try { n = nodes.length || 0; } catch { return out; }
  for (let i = 0; i < n; i++) {
    const el = nodes[i];
    if (!isEl(el) || !enabled(el)) continue;
    if (typeof el.tabIndex === 'number' && el.tabIndex === -1) continue;
    let hidden = false;
    try { hidden = !!(el.closest && el.closest('[hidden]')); } catch {}
    if (hidden || !shown(el)) continue;
    out.push(el);
  }
  return out;
}

function focusables(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return [];
  try { return collect(root.querySelectorAll(FOCUSABLE)); } catch { return []; }
}

function isNavKey(key) {
  return NAV_KEYS.indexOf(key) !== -1;
}

function forwardKey(key) {
  return key === 'ArrowRight' || key === 'ArrowDown';
}

function nativeEditable(t) {
  if (!isEl(t)) return false;
  const tag = t.tagName ? String(t.tagName).toUpperCase() : '';
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    let type = 'text';
    try { type = String((t.getAttribute && t.getAttribute('type')) || 'text').toLowerCase(); } catch {}
    return /^(text|search|email|url|password|tel|number|range|date|month|week|time|datetime-local)$/.test(type);
  }
  return !!t.isContentEditable;
}

function isFormField(t) {
  if (!isEl(t)) return false;
  const tag = t.tagName ? String(t.tagName).toUpperCase() : '';
  return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || t.isContentEditable === true;
}

function chatTarget(t) {
  if (!isEl(t)) return false;
  try {
    const input = document.getElementById ? document.getElementById('chatIn') : null;
    if (input && t === input) return true;
    if (t.closest && t.closest('#chat')) return isFormField(t) || t.isContentEditable === true;
  } catch {}
  return false;
}

function activeElement() {
  try { return typeof document !== 'undefined' && document ? document.activeElement : null; } catch { return null; }
}

function visibleDialogs() {
  const out = [];
  if (typeof document === 'undefined' || !document || typeof document.querySelectorAll !== 'function') return out;
  let nodes = null;
  try { nodes = document.querySelectorAll('[role="dialog"]'); } catch { return out; }
  if (!nodes) return out;
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    if (isEl(el) && visible(el)) out.push(el);
  }
  return out;
}

function activeDialog() {
  const list = visibleDialogs();
  if (!list.length) return null;
  const active = activeElement();
  if (isEl(active)) {
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      if (d === active || (d.contains && d.contains(active))) return d;
    }
  }
  return list[list.length - 1];
}

function indexOfActive(items, active) {
  if (!active) return -1;
  for (let i = 0; i < items.length; i++) if (items[i] === active) return i;
  if (!isEl(active)) return -1;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it && it.contains && it.contains(active)) return i;
  }
  return -1;
}

function focusItem(el) {
  if (!el || typeof el.focus !== 'function') return false;
  try { el.focus({ preventScroll: false }); return true; } catch {}
  try { el.focus(); return true; } catch {}
  return false;
}

function dialogKey(ev, t, dialog) {
  const items = focusables(dialog);
  if (!items.length) return false;
  const key = ev.key;
  const n = items.length;
  if (key === 'Tab') {
    const active = activeElement();
    const at = indexOfActive(items, active);
    let next;
    if (at < 0) next = ev.shiftKey ? n - 1 : 0;
    else if (ev.shiftKey) next = (at - 1 + n) % n;
    else next = (at + 1) % n;
    focusItem(items[next]);
    return true;
  }
  if (!isNavKey(key)) return false;
  if (nativeEditable(t)) return false;
  const active = activeElement();
  let inside = false;
  if (isEl(active) && dialog) {
    try { inside = dialog === active || (dialog.contains && dialog.contains(active)); } catch { inside = false; }
  }
  if (!inside) return focusItem(items[0]);
  const at = indexOfActive(items, active);
  if (key === 'Home') return focusItem(items[0]);
  if (key === 'End') return focusItem(items[n - 1]);
  if (forwardKey(key)) return focusItem(items[at < 0 ? 0 : (at + 1) % n]);
  return focusItem(items[at < 0 ? n - 1 : (at - 1 + n) % n]);
}

function menuButtons(menu) {
  let items = [];
  try { if (typeof document.querySelectorAll === 'function') items = collect(document.querySelectorAll('#feat-mode-cards button')); } catch {}
  if (items.length) return items;
  if (!menu || typeof menu.querySelectorAll !== 'function') return [];
  try { return collect(menu.querySelectorAll('.actions3 button')); } catch { return []; }
}

function isPlayNow(active) {
  if (!isEl(active)) return false;
  if (active.id === 'feat-play-now') return true;
  try {
    const play = document.getElementById ? document.getElementById('feat-play-now') : null;
    return !!(play && (play === active || (play.contains && play.contains(active))));
  } catch { return false; }
}

function menuKey(ev, menu) {
  const key = ev.key;
  if (!isNavKey(key)) return false;
  const items = menuButtons(menu);
  if (!items.length) return false;
  const active = activeElement();
  const at = indexOfActive(items, active);
  if (at < 0 && !isPlayNow(active)) return false;
  const n = items.length;
  let next;
  if (key === 'Home') next = 0;
  else if (key === 'End') next = n - 1;
  else if (forwardKey(key)) next = at < 0 ? 0 : (at + 1) % n;
  else next = at < 0 ? n - 1 : (at - 1 + n) % n;
  return focusItem(items[next]);
}

function visibleMenu() {
  let menu = null;
  try { menu = typeof document !== 'undefined' && document && document.getElementById ? document.getElementById('menu') : null; } catch {}
  if (!menu || !visible(menu)) return null;
  try { if (menu.closest && menu.closest('[hidden]')) return null; } catch {}
  return menu;
}

function activeGroup(active) {
  if (!isEl(active)) return null;
  if (typeof document === 'undefined' || !document || !document.getElementById) return null;
  for (let i = 0; i < HUD_GROUPS.length; i++) {
    const entry = HUD_GROUPS[i];
    let group = null;
    try { group = document.getElementById(entry.id); } catch {}
    if (!group || !isEl(group) || !visible(group)) continue;
    let hidden = false;
    try { hidden = !!(group.closest && group.closest('[hidden]')); } catch {}
    if (hidden) continue;
    let contains = group === active;
    try { if (!contains && group.contains) contains = group.contains(active); } catch {}
    if (contains) return { entry, group };
  }
  return null;
}

function groupItems(entry, group) {
  let nodes = null;
  try { if (group && typeof group.querySelectorAll === 'function') nodes = group.querySelectorAll(entry.sel); } catch {}
  const items = collect(nodes);
  if (entry.self && items.indexOf(group) < 0 && enabled(group)) {
    let hidden = false;
    try { hidden = !!(group.closest && group.closest('[hidden]')); } catch {}
    if (!hidden && shown(group)) items.unshift(group);
  }
  return items;
}

function hudKey(ev, t) {
  const key = ev.key;
  if (!isNavKey(key) || isFormField(t)) return false;
  const active = activeElement();
  if (!isEl(active) || isFormField(active)) return false;
  try {
    if (active === document.body || active.id === 'game' || active.id === 'chatIn') return false;
  } catch {}
  if (t && t.closest && t.closest('#chat')) return false;
  const found = activeGroup(active);
  if (!found) return false;
  const items = groupItems(found.entry, found.group);
  if (items.length < 2) return false;
  const at = indexOfActive(items, active);
  if (at < 0) return false;
  const n = items.length;
  let next;
  if (key === 'Home') next = 0;
  else if (key === 'End') next = n - 1;
  else if (forwardKey(key)) next = (at + 1) % n;
  else next = (at - 1 + n) % n;
  return focusItem(items[next]);
}

function skipTarget() {
  const modal = activeDialog();
  if (modal) {
    const items = focusables(modal);
    if (items.length) return items[0];
    try { if (modal.setAttribute && !modal.hasAttribute('tabindex')) modal.setAttribute('tabindex', '-1'); } catch {}
    return modal;
  }
  const menu = visibleMenu();
  if (menu) {
    let play = null;
    try { play = document.getElementById ? document.getElementById('feat-play-now') : null; } catch {}
    if (play && isEl(play) && enabled(play) && shown(play)) return play;
    const buttons = menuButtons(menu);
    if (buttons.length) return buttons[0];
    const all = focusables(menu);
    return all.length ? all[0] : null;
  }
  for (let i = 0; i < HUD_GROUPS.length; i++) {
    const entry = HUD_GROUPS[i];
    let group = null;
    try { group = document.getElementById ? document.getElementById(entry.id) : null; } catch {}
    if (!group || !isEl(group) || !visible(group)) continue;
    let hidden = false;
    try { hidden = !!(group.closest && group.closest('[hidden]')); } catch {}
    if (hidden) continue;
    const items = groupItems(entry, group);
    if (items.length) return items[0];
  }
  return null;
}

function onSkip(ev) {
  try { if (ev && typeof ev.preventDefault === 'function') ev.preventDefault(); } catch {}
  try { const target = skipTarget(); if (target) focusItem(target); } catch {}
}

function installSkip() {
  if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return;
  if (!document.body || typeof document.body.insertBefore !== 'function') return;
  try { if (typeof document.querySelector === 'function' && document.querySelector('.' + SKIP_CLASS)) return; } catch {}
  try {
    const link = document.createElement('a');
    link.className = SKIP_CLASS;
    link.setAttribute('href', '#menu');
    link.setAttribute('data-kbnav-skip', '1');
    link.textContent = 'Skip to controls';
    if (typeof link.addEventListener === 'function') link.addEventListener('click', onSkip);
    document.body.insertBefore(link, document.body.firstChild || null);
  } catch {}
}

function tagGroups() {
  if (typeof document === 'undefined' || !document || !document.getElementById) return;
  for (let i = 0; i < HUD_GROUPS.length; i++) {
    let el = null;
    try { el = document.getElementById(HUD_GROUPS[i].id); } catch {}
    if (!el || !isEl(el)) continue;
    try { if (el.setAttribute && el.getAttribute(GROUP_ATTR) !== '1') el.setAttribute(GROUP_ATTR, '1'); } catch {}
  }
}

function install() {
  if (typeof document === 'undefined' || !document) return;
  try {
    const root = document.documentElement;
    if (root && root.setAttribute && root.getAttribute && root.getAttribute(ROOT_ATTR) !== '1') root.setAttribute(ROOT_ATTR, '1');
  } catch {}
  try {
    if (typeof document.getElementById === 'function' && !document.getElementById(CSS_ID) && typeof document.createElement === 'function') {
      const style = document.createElement('style');
      style.id = CSS_ID; style.textContent = CSS;
      const host = document.head || document.documentElement;
      if (host && typeof host.appendChild === 'function') host.appendChild(style);
    }
  } catch {}
  try { installSkip(); } catch {}
  try { tagGroups(); } catch {}
}

// Public key hook: return true only when focus moved or Tab was trapped.
export function keys(state, ev) {
  if (!ev || ev.ctrlKey || ev.metaKey || ev.altKey) return false;
  if (typeof document === 'undefined' || !document) return false;
  let target = null;
  try { target = isEl(ev.target) ? ev.target : null; } catch { target = null; }
  const active = activeElement();
  const t = target || (isEl(active) ? active : null);
  const modal = activeDialog();
  if (modal) return dialogKey(ev, t, modal);
  if (chatTarget(t)) return false;
  const menu = visibleMenu();
  if (menu) return menuKey(ev, menu);
  return hudKey(ev, t);
}

export function panel(state) {
  try { if (typeof document !== 'undefined' && document) install(); } catch {}
}

if (typeof document !== 'undefined' && document) {
  try {
    if (document.body) install();
    else if (typeof document.addEventListener === 'function') document.addEventListener('DOMContentLoaded', install, { once: true });
  } catch {}
}

export default { id: 'keyboard-nav', on: true, keys, panel };
