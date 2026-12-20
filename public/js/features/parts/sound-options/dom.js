// Sound options DOM helpers: audio lookup, value clamping and slider readouts.
import { UI, CSS_ID, STATUS_ID, OUT_CLASS, CSS_TEXT } from './state.js';

export function getAudio() {
  try {
    if (typeof window === 'undefined' || !window) return null;
    const api = window.__pokeio;
    if (!api) return null;
    const audio = api.audio;
    if (!audio || typeof audio !== 'object') return null;
    UI.audio = audio;
    return audio;
  } catch {
    return null;
  }
}

export function getDoc() {
  try {
    return typeof document !== 'undefined' && document ? document : null;
  } catch {
    return null;
  }
}

export function clamp01(raw, fallback = 0) {
  const v = Number(raw);
  if (!Number.isFinite(v)) return fallback;
  if (v < 0) return 0;
  if (v > 1) return 1;
  return v;
}

export function pctText(value) {
  return Math.round(clamp01(value, 0) * 100) + '%';
}

export function parseInputValue(el) {
  try {
    if (!el) return 0;
    const v = Number(el.value);
    return Number.isFinite(v) ? clamp01(v, 0) : 0;
  } catch {
    return 0;
  }
}

export function valueFor(a, key, el) {
  try {
    if (key === 'volume') {
      const v = Number(a && a.volume);
      if (Number.isFinite(v)) return clamp01(v, 0);
      return parseInputValue(el);
    }
    const mix = a && a.mix;
    if (mix && mix[key] !== undefined && mix[key] !== null) {
      const v = Number(mix[key]);
      if (Number.isFinite(v)) return clamp01(v, 0);
    }
    return parseInputValue(el);
  } catch {
    return parseInputValue(el);
  }
}

export function ensureCss(doc) {
  if (UI.cssDone || !doc) return;
  try {
    if (doc.getElementById(CSS_ID)) {
      UI.cssDone = true;
      return;
    }
    if (typeof doc.createElement !== 'function') return;
    const host = doc.head || doc.documentElement;
    if (!host || typeof host.appendChild !== 'function') return;
    const style = doc.createElement('style');
    if (!style) return;
    style.id = CSS_ID;
    style.textContent = CSS_TEXT;
    host.appendChild(style);
    UI.cssDone = true;
  } catch {
    // Styling is best effort; retry on a later frame.
  }
}

export function ensureStatus(doc) {
  try {
    if (!doc) return null;
    if (UI.statusEl && UI.statusEl.isConnected !== false) return UI.statusEl;
    let el = doc.getElementById(STATUS_ID);
    if (!el) {
      const host = doc.getElementById('hud') || doc.body;
      if (!host || typeof doc.createElement !== 'function' || typeof host.appendChild !== 'function') return null;
      el = doc.createElement('div');
      if (!el) return null;
      el.id = STATUS_ID;
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      el.setAttribute('aria-atomic', 'true');
      host.appendChild(el);
    }
    UI.statusEl = el;
    return el;
  } catch {
    return null;
  }
}

export function ensureOutput(doc, el, id) {
  try {
    if (!doc || !el) return null;
    let out = UI.outMap.get(el);
    if (out && out.isConnected !== false) return out;
    out = doc.getElementById('feat-sound-out-' + id);
    if (!out) {
      if (typeof doc.createElement !== 'function') return null;
      out = doc.createElement('output');
      if (!out) return null;
      out.className = OUT_CLASS;
      out.id = 'feat-sound-out-' + id;
      out.setAttribute('data-for', id);
      out.setAttribute('aria-hidden', 'true');
      if (typeof el.insertAdjacentElement === 'function') {
        el.insertAdjacentElement('afterend', out);
      } else if (el.parentNode && typeof el.parentNode.appendChild === 'function') {
        el.parentNode.appendChild(out);
      } else {
        return null;
      }
    }
    UI.outMap.set(el, out);
    return out;
  } catch {
    return null;
  }
}
