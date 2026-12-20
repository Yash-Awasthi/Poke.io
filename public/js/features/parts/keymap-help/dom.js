import { BOUND, CSS_TEXT, KEY_SECTIONS, TEXT_TAGS } from './data.js';

let openAction = null;
let closeAction = null;

export function setKeymapActions(open, close) {
  openAction = typeof open === 'function' ? open : null;
  closeAction = typeof close === 'function' ? close : null;
}

export function hasDom() {
  return typeof document !== 'undefined' && !!document && typeof document.createElement === 'function';
}

export function byId(id) {
  if (!hasDom() || typeof document.getElementById !== 'function') return null;
  try {
    return document.getElementById(id);
  } catch {
    return null;
  }
}

export function safe(fn) {
  try {
    return fn();
  } catch {
    return null;
  }
}

export function bodyEl() {
  try {
    return document.body || null;
  } catch {
    return null;
  }
}

export function activeEl() {
  if (!hasDom()) return null;
  try {
    return document.activeElement;
  } catch {
    return null;
  }
}

export function focusEl(el) {
  if (!el || typeof el.focus !== 'function') return false;
  try {
    el.focus({ preventScroll: true });
  } catch {
    try {
      el.focus();
    } catch {
      return false;
    }
  }
  const now = activeEl();
  // A minimal or fake document may not track activeElement at all.
  return now === undefined || now === null || now === el;
}

export function blurActive() {
  const el = activeEl();
  if (el && typeof el.blur === 'function') {
    try {
      el.blur();
    } catch {
      /* ignore */
    }
  }
}

export function isUsableTarget(el) {
  if (!el || typeof el.focus !== 'function' || el.isConnected === false || el.hidden || el.disabled) return false;
  try {
    return !(typeof el.closest === 'function' && el.closest('[hidden]'));
  } catch {
    return true;
  }
}

export function isEditable(el) {
  if (!el) return false;
  if (el.id === 'chatIn' || el.isContentEditable === true) return true;
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (TEXT_TAGS[tag]) return true;
  try {
    return !!(typeof el.closest === 'function' && el.closest('input, select, textarea, [contenteditable="true"]'));
  } catch {
    return false;
  }
}

export function ensureStyle() {
  const existing = byId('feat-keymap-css');
  if (existing) return existing;
  if (!hasDom()) return null;
  let style = null;
  try {
    style = document.createElement('style');
  } catch {
    return null;
  }
  if (!style) return null;
  style.id = 'feat-keymap-css';
  style.textContent = CSS_TEXT;
  let host = null;
  try {
    host = document.head || bodyEl();
  } catch {
    host = bodyEl();
  }
  if (!host || typeof host.appendChild !== 'function') return null;
  host.appendChild(style);
  return style;
}

export function makeTriggerButton(id, cls, label) {
  if (!hasDom()) return null;
  let btn = null;
  try {
    btn = document.createElement('button');
  } catch {
    return null;
  }
  if (!btn) return null;
  btn.type = 'button';
  btn.id = id;
  btn.className = cls;
  if (typeof btn.setAttribute === 'function') btn.setAttribute('aria-haspopup', 'dialog');
  btn.textContent = label;
  return btn;
}

export function bindOpen(btn) {
  if (!btn || typeof btn.addEventListener !== 'function') return false;
  try {
    if (BOUND.has(btn)) return true;
    BOUND.add(btn);
  } catch {
    /* untracked element: bind anyway */
  }
  btn.addEventListener('click', ev => {
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    if (typeof openAction === 'function') openAction();
  });
  return true;
}

export function ensureMenuButton() {
  const existing = byId('feat-keymap-open-menu');
  if (existing) {
    bindOpen(existing);
    return existing;
  }
  const settings = byId('menuSettingsBtn');
  if (!settings) return null;
  let host = null;
  try {
    host = typeof settings.closest === 'function' ? settings.closest('span') : null;
  } catch {
    host = null;
  }
  if (!host) host = settings.parentElement || settings.parentNode || null;
  if (!host || typeof host.appendChild !== 'function') return null;
  const btn = makeTriggerButton('feat-keymap-open-menu', 'btn small', 'KEYS (F1)');
  if (!btn) return null;
  host.appendChild(btn);
  bindOpen(btn);
  return btn;
}

export function ensureHudButton() {
  const existing = byId('feat-keymap-open-hud');
  if (existing) {
    bindOpen(existing);
    return existing;
  }
  return null;
}

export function buildSections() {
  let frag = null;
  try {
    frag = document.createDocumentFragment();
  } catch {
    return null;
  }
  for (const section of KEY_SECTIONS) {
    const wrap = document.createElement('section');
    const head = document.createElement('h3');
    head.textContent = section.title;
    const list = document.createElement('dl');
    for (const row of section.rows) {
      const dt = document.createElement('dt');
      const kbd = document.createElement('span');
      kbd.className = 'feat-keymap-kbd';
      kbd.textContent = row[0];
      dt.appendChild(kbd);
      const dd = document.createElement('dd');
      dd.textContent = row[1];
      list.appendChild(dt);
      list.appendChild(dd);
    }
    wrap.appendChild(head);
    wrap.appendChild(list);
    frag.appendChild(wrap);
  }
  return frag;
}

export function buildDialog() {
  const dlg = document.createElement('div');
  dlg.id = 'feat-keymap';
  if (typeof dlg.setAttribute === 'function') {
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-labelledby', 'feat-keymap-title');
  }
  dlg.hidden = true;
  const box = document.createElement('div');
  box.className = 'feat-keymap-box';
  const top = document.createElement('div');
  top.className = 'feat-keymap-top';
  const title = document.createElement('h2');
  title.id = 'feat-keymap-title';
  title.textContent = 'Key map';
  const close = document.createElement('button');
  close.type = 'button';
  close.id = 'feat-keymap-close';
  close.className = 'btn small';
  close.textContent = 'CLOSE (Esc)';
  close.addEventListener('click', ev => {
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    if (typeof closeAction === 'function') closeAction();
  });
  top.appendChild(title);
  top.appendChild(close);
  const body = document.createElement('div');
  body.id = 'feat-keymap-body';
  const sections = buildSections();
  if (sections) body.appendChild(sections);
  const foot = document.createElement('div');
  foot.className = 'feat-keymap-foot';
  foot.textContent = 'Click, tap, gamepad and all listed keys work together; F1 or ? opens this map.';
  box.appendChild(top);
  box.appendChild(body);
  box.appendChild(foot);
  dlg.appendChild(box);
  // Clicking the dimmed backdrop (not the box) dismisses the map.
  dlg.addEventListener('click', ev => {
    if (ev && ev.target === dlg && typeof closeAction === 'function') closeAction();
  });
  return dlg;
}

export function ensureDialog() {
  let dlg = byId('feat-keymap');
  if (dlg) {
    // Re-attach if the dialog node was detached by a page rebuild.
    if (dlg.isConnected === false) {
      try {
        const body = bodyEl();
        if (body && typeof body.appendChild === 'function') body.appendChild(dlg);
      } catch {
        /* ignore */
      }
    }
    return dlg;
  }
  if (!hasDom()) return null;
  const body = bodyEl();
  if (!body || typeof body.appendChild !== 'function') return null;
  try {
    dlg = buildDialog();
  } catch {
    return null;
  }
  if (!dlg) return null;
  body.appendChild(dlg);
  return dlg;
}

export function dialogBox(dlg) {
  if (!dlg) return null;
  try {
    if (typeof dlg.querySelector === 'function') {
      const box = dlg.querySelector('.feat-keymap-box');
      if (box) return box;
    }
  } catch {
    /* fall through */
  }
  return dlg.firstElementChild || dlg.firstChild || null;
}

export function initTriggers() {
  if (!hasDom()) return false;
  const body = bodyEl();
  if (!body || typeof body.appendChild !== 'function') return false;
  safe(ensureMenuButton);
  safe(ensureHudButton);
  return true;
}

export function initKeymap() {
  if (!hasDom()) return false;
  const body = bodyEl();
  if (!body || typeof body.appendChild !== 'function') return false;
  safe(ensureStyle);
  safe(ensureMenuButton);
  safe(ensureHudButton);
  safe(ensureDialog);
  return true;
}
