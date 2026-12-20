import { isEl, visible, focusables, isNavKey, nativeEditable, forwardKey, enabled, shown, HUD_GROUPS, collect, isFormField } from './model.js';

export function activeElement() {
  try {
    return typeof document !== 'undefined' && document ? document.activeElement : null;
  } catch {
    return null;
  }
}

export function visibleDialogs() {
  const out = [];
  if (typeof document === 'undefined' || !document || typeof document.querySelectorAll !== 'function') return out;
  let nodes = null;
  try {
    nodes = document.querySelectorAll('[role="dialog"]');
  } catch {
    return out;
  }
  if (!nodes) return out;
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    if (isEl(el) && visible(el)) out.push(el);
  }
  return out;
}

export function activeDialog() {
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

export function indexOfActive(items, active) {
  if (!active) return -1;
  for (let i = 0; i < items.length; i++) if (items[i] === active) return i;
  if (!isEl(active)) return -1;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it && it.contains && it.contains(active)) return i;
  }
  return -1;
}

export function focusItem(el) {
  if (!el || typeof el.focus !== 'function') return false;
  try {
    el.focus({ preventScroll: false });
    return true;
  } catch {}
  try {
    el.focus();
    return true;
  } catch {}
  return false;
}

export function dialogKey(ev, t, dialog) {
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
    try {
      inside = dialog === active || (dialog.contains && dialog.contains(active));
    } catch {
      inside = false;
    }
  }
  if (!inside) return focusItem(items[0]);
  const at = indexOfActive(items, active);
  if (key === 'Home') return focusItem(items[0]);
  if (key === 'End') return focusItem(items[n - 1]);
  if (forwardKey(key)) return focusItem(items[at < 0 ? 0 : (at + 1) % n]);
  return focusItem(items[at < 0 ? n - 1 : (at - 1 + n) % n]);
}

export function menuButtons(menu) {
  let items = [];
  try {
    if (typeof document.querySelectorAll === 'function') items = collect(document.querySelectorAll('#feat-mode-cards button'));
  } catch {}
  if (items.length) return items;
  if (!menu || typeof menu.querySelectorAll !== 'function') return [];
  try {
    return collect(menu.querySelectorAll('.actions3 button'));
  } catch {
    return [];
  }
}

export function isPlayNow(active) {
  if (!isEl(active)) return false;
  if (active.id === 'feat-play-now') return true;
  try {
    const play = document.getElementById ? document.getElementById('feat-play-now') : null;
    return !!(play && (play === active || (play.contains && play.contains(active))));
  } catch {
    return false;
  }
}

export function menuKey(ev, menu) {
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

export function visibleMenu() {
  let menu = null;
  try {
    menu = typeof document !== 'undefined' && document && document.getElementById ? document.getElementById('menu') : null;
  } catch {}
  if (!menu || !visible(menu)) return null;
  try {
    if (menu.closest && menu.closest('[hidden]')) return null;
  } catch {}
  return menu;
}

export function activeGroup(active) {
  if (!isEl(active)) return null;
  if (typeof document === 'undefined' || !document || !document.getElementById) return null;
  for (let i = 0; i < HUD_GROUPS.length; i++) {
    const entry = HUD_GROUPS[i];
    let group = null;
    try {
      group = document.getElementById(entry.id);
    } catch {}
    if (!group || !isEl(group) || !visible(group)) continue;
    let hidden = false;
    try {
      hidden = !!(group.closest && group.closest('[hidden]'));
    } catch {}
    if (hidden) continue;
    let contains = group === active;
    try {
      if (!contains && group.contains) contains = group.contains(active);
    } catch {}
    if (contains) return { entry, group };
  }
  return null;
}

export function groupItems(entry, group) {
  let nodes = null;
  try {
    if (group && typeof group.querySelectorAll === 'function') nodes = group.querySelectorAll(entry.sel);
  } catch {}
  const items = collect(nodes);
  if (entry.self && items.indexOf(group) < 0 && enabled(group)) {
    let hidden = false;
    try {
      hidden = !!(group.closest && group.closest('[hidden]'));
    } catch {}
    if (!hidden && shown(group)) items.unshift(group);
  }
  return items;
}

export function hudKey(ev, t) {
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
