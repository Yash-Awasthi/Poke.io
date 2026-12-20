import { SKIP_CLASS, ROOT_ATTR, GROUP_ATTR, CSS_ID, CSS, HUD_GROUPS, isEl, visible, enabled, shown, focusables } from './model.js';
import { activeDialog, visibleMenu, menuButtons, groupItems, focusItem } from './nav.js';

export function skipTarget() {
  const modal = activeDialog();
  if (modal) {
    const items = focusables(modal);
    if (items.length) return items[0];
    try {
      if (modal.setAttribute && !modal.hasAttribute('tabindex')) modal.setAttribute('tabindex', '-1');
    } catch {}
    return modal;
  }
  const menu = visibleMenu();
  if (menu) {
    let play = null;
    try {
      play = document.getElementById ? document.getElementById('feat-play-now') : null;
    } catch {}
    if (play && isEl(play) && enabled(play) && shown(play)) return play;
    const buttons = menuButtons(menu);
    if (buttons.length) return buttons[0];
    const all = focusables(menu);
    return all.length ? all[0] : null;
  }
  for (let i = 0; i < HUD_GROUPS.length; i++) {
    const entry = HUD_GROUPS[i];
    let group = null;
    try {
      group = document.getElementById ? document.getElementById(entry.id) : null;
    } catch {}
    if (!group || !isEl(group) || !visible(group)) continue;
    let hidden = false;
    try {
      hidden = !!(group.closest && group.closest('[hidden]'));
    } catch {}
    if (hidden) continue;
    const items = groupItems(entry, group);
    if (items.length) return items[0];
  }
  return null;
}

export function onSkip(ev) {
  try {
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
  } catch {}
  try {
    const target = skipTarget();
    if (target) focusItem(target);
  } catch {}
}

export function installSkip() {
  if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return;
  if (!document.body || typeof document.body.insertBefore !== 'function') return;
  try {
    if (typeof document.querySelector === 'function' && document.querySelector('.' + SKIP_CLASS)) return;
  } catch {}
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

export function tagGroups() {
  if (typeof document === 'undefined' || !document || !document.getElementById) return;
  for (let i = 0; i < HUD_GROUPS.length; i++) {
    let el = null;
    try {
      el = document.getElementById(HUD_GROUPS[i].id);
    } catch {}
    if (!el || !isEl(el)) continue;
    try {
      if (el.setAttribute && el.getAttribute(GROUP_ATTR) !== '1') el.setAttribute(GROUP_ATTR, '1');
    } catch {}
  }
}

export function install() {
  if (typeof document === 'undefined' || !document) return;
  try {
    const root = document.documentElement;
    if (root && root.setAttribute && root.getAttribute && root.getAttribute(ROOT_ATTR) !== '1') root.setAttribute(ROOT_ATTR, '1');
  } catch {}
  try {
    if (typeof document.getElementById === 'function' && !document.getElementById(CSS_ID) && typeof document.createElement === 'function') {
      const style = document.createElement('style');
      style.id = CSS_ID;
      style.textContent = CSS;
      const host = document.head || document.documentElement;
      if (host && typeof host.appendChild === 'function') host.appendChild(style);
    }
  } catch {}
  try {
    installSkip();
  } catch {}
  try {
    tagGroups();
  } catch {}
}
