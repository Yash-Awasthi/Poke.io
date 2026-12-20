// Keyboard navigation and focus trap (U2): Tab trap inside modal dialogs, roving
// arrow/Home/End focus in visible control groups, and a skip-to-controls link.
// Focus ring styling itself lives in public/css/app.css (Block 1) and is not duplicated here.

export const CSS_ID = 'feat-kbnav-css';
export const SKIP_CLASS = 'feat-kbnav-skip';
export const ROOT_ATTR = 'data-kbnav';
export const GROUP_ATTR = 'data-kbnav-group';
export const FOCUSABLE = 'button, a[href], input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])';
export const NAV_KEYS = Object.freeze(['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);
export const HUD_GROUPS = Object.freeze([
  Object.freeze({ id: 'tools', sel: '#tools button', self: false }),
  Object.freeze({ id: 'moves', sel: '#moves .move', self: false }),
  Object.freeze({ id: 'upList', sel: '#upList .up', self: false }),
  Object.freeze({ id: 'party', sel: '#party .slot button, #party button', self: false }),
  Object.freeze({ id: 'touchBar', sel: '#touchBar .btn', self: false }),
  Object.freeze({ id: 'dodgeBtn', sel: '#dodgeBtn', self: true }),
]);
export const CSS = [
  '.picker .grid, #dexGrid { scroll-padding: 12px; }',
  ':where([data-kbnav-group]) { scroll-margin: 44px; }',
  '.feat-kbnav-skip { position: fixed; top: 8px; left: 8px; z-index: 9999; padding: 8px 12px; border: var(--pk-bw-2) solid var(--pk-ink); border-radius: 8px; background: var(--pk-focus); color: var(--pk-ink); text-decoration: none; transform: translateY(-200%); }',
  '.feat-kbnav-skip:focus, .feat-kbnav-skip:focus-visible { transform: none; }',
].join('\n');

export function isEl(x) {
  if (!x) return false;
  try {
    if (typeof Element !== 'undefined') return x instanceof Element;
  } catch {}
  return x.nodeType === 1;
}

export function computedStyle(el) {
  try {
    if (typeof getComputedStyle === 'function') return getComputedStyle(el);
  } catch {}
  try {
    const view = typeof document !== 'undefined' && document && document.defaultView;
    return view && view.getComputedStyle ? view.getComputedStyle(el) : null;
  } catch {}
  return null;
}

export function visible(el) {
  if (!el) return false;
  try {
    if (el.hidden === true || (el.getAttribute && el.getAttribute('aria-hidden') === 'true') || (el.style && el.style.display === 'none')) return false;
  } catch {}
  const cs = computedStyle(el);
  return !(cs && cs.display === 'none');
}

export function shown(el) {
  if (!visible(el)) return false;
  try {
    if (el.closest && el.closest('[hidden]')) return false;
  } catch {}
  try {
    if (typeof el.getBoundingClientRect === 'function') {
      const r = el.getBoundingClientRect();
      if (r && !(r.width > 0 && r.height > 0)) return false;
    }
  } catch {}
  return true;
}

export function enabled(el) {
  if (!el) return false;
  try {
    if (el.disabled === true || (el.getAttribute && el.getAttribute('aria-disabled') === 'true')) return false;
  } catch {}
  return true;
}

export function collect(nodes) {
  const out = [];
  if (!nodes) return out;
  let n = 0;
  try {
    n = nodes.length || 0;
  } catch {
    return out;
  }
  for (let i = 0; i < n; i++) {
    const el = nodes[i];
    if (!isEl(el) || !enabled(el)) continue;
    if (typeof el.tabIndex === 'number' && el.tabIndex === -1) continue;
    let hidden = false;
    try {
      hidden = !!(el.closest && el.closest('[hidden]'));
    } catch {}
    if (hidden || !shown(el)) continue;
    out.push(el);
  }
  return out;
}

export function focusables(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return [];
  try {
    return collect(root.querySelectorAll(FOCUSABLE));
  } catch {
    return [];
  }
}

export function isNavKey(key) {
  return NAV_KEYS.indexOf(key) !== -1;
}

export function forwardKey(key) {
  return key === 'ArrowRight' || key === 'ArrowDown';
}

export function nativeEditable(t) {
  if (!isEl(t)) return false;
  const tag = t.tagName ? String(t.tagName).toUpperCase() : '';
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    let type = 'text';
    try {
      type = String((t.getAttribute && t.getAttribute('type')) || 'text').toLowerCase();
    } catch {}
    return /^(text|search|email|url|password|tel|number|range|date|month|week|time|datetime-local)$/.test(type);
  }
  return !!t.isContentEditable;
}

export function isFormField(t) {
  if (!isEl(t)) return false;
  const tag = t.tagName ? String(t.tagName).toUpperCase() : '';
  return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || t.isContentEditable === true;
}

export function chatTarget(t) {
  if (!isEl(t)) return false;
  try {
    const input = document.getElementById ? document.getElementById('chatIn') : null;
    if (input && t === input) return true;
    if (t.closest && t.closest('#chat')) return isFormField(t) || t.isContentEditable === true;
  } catch {}
  return false;
}
