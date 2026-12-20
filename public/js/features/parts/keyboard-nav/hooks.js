import { isEl, chatTarget } from './model.js';
import { activeElement, activeDialog, dialogKey, visibleMenu, menuKey, hudKey } from './nav.js';
import { install } from './skip.js';

export function keys(state, ev) {
  if (!ev || ev.ctrlKey || ev.metaKey || ev.altKey) return false;
  if (typeof document === 'undefined' || !document) return false;
  let target = null;
  try {
    target = isEl(ev.target) ? ev.target : null;
  } catch {
    target = null;
  }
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
  try {
    if (typeof document !== 'undefined' && document) install();
  } catch {}
}
