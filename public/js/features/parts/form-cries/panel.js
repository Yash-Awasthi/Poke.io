import { PANEL_ID, STYLE_ID, TITLE_TEXT, DESC_TEXT, PANEL_CSS, UI, getData, kindLabel, spName, getDomRefs, setDomRefs } from './state.js';

function makeLine(doc, cls, text) {
  const el = doc.createElement('div');
  el.className = cls;
  try {
    el.textContent = text;
  } catch {
    // ignore
  }
  return el;
}

function setText(el, text) {
  if (!el) return;
  try {
    if (el.textContent !== text) el.textContent = text;
  } catch {
    // ignore
  }
}

function ensurePanel() {
  const cur = getDomRefs();
  if (UI.panelEl && cur && cur.el === UI.panelEl) return cur;
  if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return null;
  try {
    const findById = sel => (typeof document.getElementById === 'function' ? document.getElementById(sel) : null);
    if (!findById(STYLE_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = PANEL_CSS;
      const head = document.head || document.documentElement || document.body;
      if (head && typeof head.appendChild === 'function') head.appendChild(style);
    }
    let el = findById(PANEL_ID);
    let title = null;
    let status = null;
    let desc = null;
    let active = null;
    if (el) {
      const query = cls => {
        if (typeof el.querySelector === 'function') {
          try {
            return el.querySelector('.' + cls);
          } catch {
            return null;
          }
        }
        const kids = el.children || [];
        for (let i = 0; i < kids.length; i++) {
          if (kids[i] && kids[i].className === cls) return kids[i];
        }
        return null;
      };
      title = query('fc-title');
      status = query('fc-status');
      desc = query('fc-desc');
      active = query('fc-active');
    } else {
      el = document.createElement('div');
      el.id = PANEL_ID;
      if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
    }
    if (!title) {
      title = makeLine(document, 'fc-title', TITLE_TEXT);
      if (typeof el.appendChild === 'function') el.appendChild(title);
    }
    if (!status) {
      status = makeLine(document, 'fc-status', '');
      if (typeof el.appendChild === 'function') el.appendChild(status);
    }
    if (!desc) {
      desc = makeLine(document, 'fc-desc', DESC_TEXT);
      if (typeof el.appendChild === 'function') el.appendChild(desc);
    }
    if (!active) {
      active = makeLine(document, 'fc-active', '');
      if (typeof el.appendChild === 'function') el.appendChild(active);
    }
    if (!el.parentNode) {
      const parent = findById('hud') || document.body || document.documentElement;
      if (parent && typeof parent.appendChild === 'function') parent.appendChild(el);
    }
    UI.panelEl = el;
    const refs = { el, title, status, desc, active };
    setDomRefs(refs);
    return refs;
  } catch {
    return null;
  }
}

function panel(state) {
  UI.lastState = state || null;
  try {
    const refs = ensurePanel();
    if (!refs) return;
    const data = getData();
    const last = UI.last;
    const temp = state && state.me && state.me.temp && typeof state.me.temp === 'object' ? state.me.temp : null;
    let statusText;
    if (!state || (state.snap == null && state.id == null)) {
      statusText = 'Form Cries: watching your trainer';
    } else if (!last) {
      statusText = 'Last: No form change yet';
    } else if (last.ok) {
      statusText = 'Last: ' + kindLabel(last.kind) + ' - ' + spName(last.sp, data) + ' - stage ' + last.stage + ' - cry ' + last.cryId;
    } else {
      statusText = 'Last: ' + kindLabel(last.kind) + ' - cry unavailable';
    }
    const activeText = temp ? 'Active form: ' + kindLabel(temp.k) + ' (' + Math.ceil(Number(temp.t) || 0) + 's)' : '';
    const idText = state && state.id != null ? String(state.id) : '';
    const sig = idText + '|' + activeText + '|' + statusText;
    if (sig === UI.panelSig) return;
    UI.panelSig = sig;
    setText(refs.status, statusText);
    setText(refs.active, activeText);
  } catch {
    // panel must never throw
  }
}

export { makeLine, setText, ensurePanel, panel };
