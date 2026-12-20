import { UI } from './data.js';
import {
  activeEl,
  blurActive,
  bodyEl,
  byId,
  dialogBox,
  ensureDialog,
  ensureHudButton,
  ensureMenuButton,
  ensureStyle,
  focusEl,
  hasDom,
  initKeymap,
  isEditable,
  isUsableTarget,
  safe,
  setKeymapActions,
} from './dom.js';

export function openKeymap() {
  try {
    if (!hasDom()) return false;
    if (UI.open) return true;
    const body = bodyEl();
    if (!body || typeof body.appendChild !== 'function') return false;
    initKeymap();
    const dlg = ensureDialog();
    if (!dlg) return false;
    const active = activeEl();
    UI.opener = active || null;
    dlg.hidden = false;
    UI.open = true;
    if (focusEl(byId('feat-keymap-close'))) return true;
    const box = dialogBox(dlg);
    if (box) {
      try {
        box.tabIndex = -1;
      } catch {
        if (typeof box.setAttribute === 'function') box.setAttribute('tabindex', '-1');
      }
      focusEl(box);
    }
    return true;
  } catch {
    return false;
  }
}

export function closeKeymap() {
  try {
    if (!hasDom()) {
      UI.open = false;
      UI.opener = null;
      return false;
    }
    const dlg = byId('feat-keymap');
    if (dlg) dlg.hidden = true;
    UI.open = false;
    const opener = UI.opener;
    UI.opener = null;
    if (isUsableTarget(opener) && focusEl(opener)) return true;
    blurActive();
    return true;
  } catch {
    UI.open = false;
    UI.opener = null;
    return false;
  }
}

export function isF1(ev) {
  return ev.code === 'F1' || ev.key === 'F1';
}
export function isEscape(ev) {
  return ev.key === 'Escape' || ev.key === 'Esc' || ev.code === 'Escape';
}
export function isQuestion(ev) {
  return ev.key === '?' || (ev.code === 'Slash' && ev.shiftKey === true);
}

export function handleKey(ev) {
  if (!ev || !hasDom()) return false;
  // Leave browser and OS chords alone; Shift stays free for '?'.
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return false;
  if (UI.open) {
    if (isEscape(ev) || isF1(ev)) {
      if (ev.repeat) return true; // holding F1 must not toggle it closed again
      closeKeymap();
      return true;
    }
    // Tab, arrows and other keys pass through for the focus trap and page.
    return false;
  }
  if (isEditable(activeEl()) || isEditable(ev.target)) return false;
  if (isF1(ev)) return ev.repeat ? false : openKeymap() === true;
  if (isQuestion(ev)) return ev.repeat ? false : openKeymap() === true;
  return false;
}

export function keys(state, ev) {
  try {
    return handleKey(ev) === true;
  } catch {
    return false;
  }
}

export function panel(state) {
  UI.lastState = state || null;
  try {
    if (!hasDom()) return;
    safe(ensureStyle);
    safe(ensureMenuButton);
    safe(ensureHudButton);
    if (UI.open && !byId('feat-keymap')) {
      const fresh = ensureDialog();
      if (fresh) fresh.hidden = false;
    }
  } catch {
    // DOM retry is best effort and must never disable the feature.
  }
}

setKeymapActions(openKeymap, closeKeymap);
