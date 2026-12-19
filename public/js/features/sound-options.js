// Sound options: pause music while the Options dialog is open, and add accessible
// valuetext/output readouts plus a polite live status region for the audio sliders.
import { channelGains } from '../sound.js';

export const ID = 'sound-options';

const STATUS_THROTTLE_MS = 250;
const CSS_ID = 'feat-sound-options-css';
const STATUS_ID = 'feat-sound-status';
const OUT_CLASS = 'feat-sound-value';
const MSG_MUTED = 'Muted';
const MSG_ON = 'Sound on';

const SLIDERS = Object.freeze([
  Object.freeze({ id: 'setMusic', key: 'music', label: 'Music' }),
  Object.freeze({ id: 'setSfx', key: 'sfx', label: 'Sound effects' }),
  Object.freeze({ id: 'setCries', key: 'cries', label: 'Cries' }),
  Object.freeze({ id: 'feat-master-volume', key: 'volume', label: 'Master volume' }),
]);

const MIX_STATUS = Object.freeze([
  Object.freeze({ key: 'music', label: 'Music' }),
  Object.freeze({ key: 'sfx', label: 'Sound effects' }),
  Object.freeze({ key: 'cries', label: 'Cries' }),
]);

const MASTER_STATUS = Object.freeze({ key: 'master', label: 'Master volume' });

const CSS_TEXT = [
  '.feat-sound-value{display:inline-block;margin-left:var(--pk-sp-1, 6px);min-width:3.5ch;color:var(--pk-muted);font-size:0.9em;font-variant-numeric:tabular-nums}',
  '#feat-sound-status{position:fixed;left:-9999px;top:auto;width:1px;height:1px;margin:0;padding:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;border:0}',
].join('\n');

const UI = {
  audio: null,
  prevOn: null,
  musicPaused: false,
  savedMusicGain: null,
  prev: { music: null, sfx: null, cries: null, master: null },
  values: {},
  statusEl: null,
  statusText: '',
  lastStatusAt: -1e9,
  cssDone: false,
  enhanced: new WeakSet(),
  outMap: new WeakMap(),
  lastState: null,
  lastSig: '',
};

function getAudio() {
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

function getDoc() {
  try {
    return typeof document !== 'undefined' && document ? document : null;
  } catch {
    return null;
  }
}

function clamp01(raw, fallback = 0) {
  const v = Number(raw);
  if (!Number.isFinite(v)) return fallback;
  if (v < 0) return 0;
  if (v > 1) return 1;
  return v;
}

function pctText(value) {
  return Math.round(clamp01(value, 0) * 100) + '%';
}

function parseInputValue(el) {
  try {
    if (!el) return 0;
    const v = Number(el.value);
    return Number.isFinite(v) ? clamp01(v, 0) : 0;
  } catch {
    return 0;
  }
}

function valueFor(a, key, el) {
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

function ensureCss(doc) {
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

function ensureStatus(doc) {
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

function ensureOutput(doc, el, id) {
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

function enhanceSlider(doc, a, desc) {
  try {
    const el = doc.getElementById(desc.id);
    if (!el) return;
    if (!UI.enhanced.has(el)) {
      let existing = null;
      try {
        existing = el.getAttribute('aria-label');
      } catch {
        existing = null;
      }
      if (!existing) {
        try {
          el.setAttribute('aria-label', desc.label);
        } catch {
          // Keep going; the visible label still names the control.
        }
      }
      UI.enhanced.add(el);
    }
    const value = valueFor(a, desc.key, el);
    const pct = pctText(value);
    UI.values[desc.key] = pct;
    const current = el.getAttribute('aria-valuetext');
    if (current !== pct) el.setAttribute('aria-valuetext', pct);
    const out = ensureOutput(doc, el, desc.id);
    if (out && out.textContent !== pct) out.textContent = pct;
  } catch {
    // One malformed slider must not block the others.
  }
}

function musicGainOf(a) {
  try {
    if (!a || !a.music) return null;
    const gain = a.music.gain;
    if (!gain || typeof gain.value !== 'number' || !Number.isFinite(gain.value)) return null;
    return gain;
  } catch {
    return null;
  }
}

function restoreMusicTarget(a) {
  try {
    if (typeof channelGains === 'function') {
      const gains = channelGains(a && a.mix);
      if (gains && typeof gains.music === 'number' && Number.isFinite(gains.music)) {
        return gains.music;
      }
    }
  } catch {
    // Fall through to the saved gain.
  }
  if (typeof UI.savedMusicGain === 'number' && Number.isFinite(UI.savedMusicGain)) {
    return UI.savedMusicGain;
  }
  return 1;
}

function syncMusicPause(doc) {
  try {
    if (!doc) return;
    const settingsEl = doc.getElementById('settings');
    const isOpen = !!settingsEl && !settingsEl.hidden;
    const a = getAudio();
    if (isOpen) {
      const gain = musicGainOf(a);
      if (!gain) return;
      if (!UI.musicPaused) {
        UI.savedMusicGain = gain.value;
        UI.musicPaused = true;
      }
      // applySettings() can rewrite the gain from a slider input while open; keep it silent.
      if (gain.value !== 0) gain.value = 0;
      return;
    }
    if (!UI.musicPaused) return;
    const gain = musicGainOf(a);
    if (gain) {
      const target = restoreMusicTarget(a);
      gain.value = target;
    }
    UI.musicPaused = false;
    UI.savedMusicGain = null;
  } catch {
    // Audio nodes may be torn down mid-frame; nothing to restore.
  }
}

function audioSnapshot(a) {
  try {
    if (!a) return null;
    const mix = a.mix;
    if (!mix || typeof mix !== 'object') return null;
    if (typeof a.on !== 'boolean') return null;
    return {
      on: a.on,
      music: clamp01(mix.music, 0),
      sfx: clamp01(mix.sfx, 0),
      cries: clamp01(mix.cries, 0),
      master: clamp01(a.volume, 0),
    };
  } catch {
    return null;
  }
}

function primeStatus(cur) {
  UI.prevOn = cur.on;
  UI.prev.music = cur.music;
  UI.prev.sfx = cur.sfx;
  UI.prev.cries = cur.cries;
  UI.prev.master = cur.master;
}

function commitStatus(cur) {
  UI.prevOn = cur.on;
  UI.prev.music = cur.music;
  UI.prev.sfx = cur.sfx;
  UI.prev.cries = cur.cries;
  UI.prev.master = cur.master;
}

function changedText(cur) {
  const parts = [];
  if (cur.on !== UI.prevOn) {
    parts.push(cur.on ? MSG_ON : MSG_MUTED);
  }
  for (const desc of MIX_STATUS) {
    const before = UI.prev[desc.key];
    if (before !== cur[desc.key] && Math.abs(cur[desc.key] - before) > 1e-9) {
      parts.push(desc.label + ' ' + pctText(cur[desc.key]));
    }
  }
  const masterBefore = UI.prev[MASTER_STATUS.key];
  if (masterBefore !== cur.master && Math.abs(cur.master - masterBefore) > 1e-9) {
    parts.push(MASTER_STATUS.label + ' ' + pctText(cur.master));
  }
  return parts.join(', ');
}

function updateStatus(doc, a, now) {
  try {
    const cur = audioSnapshot(a);
    if (!cur) return;
    if (UI.prevOn === null) {
      primeStatus(cur);
      return;
    }
    const text = changedText(cur);
    if (!text) return;
    const clock = Number.isFinite(now) && now > 0 ? now : 0;
    if (clock - UI.lastStatusAt < STATUS_THROTTLE_MS) return;
    const statusEl = ensureStatus(doc);
    if (!statusEl) return;
    const currentText = statusEl.textContent || UI.statusText || '';
    if (text !== currentText) {
      statusEl.textContent = text;
      UI.statusText = text;
      // With a real monotonic clock, throttle the next announcement; with a missing
      // clock (now === 0) keep accepting distinct messages on later frames.
      UI.lastStatusAt = clock > 0 ? clock : -1e9;
    }
    commitStatus(cur);
  } catch {
    // Never let status updates break the frame.
  }
}

export function panel(state) {
  try {
    UI.lastState = state || null;
    const doc = getDoc();
    if (!doc) return;
    let now = 0;
    try {
      now = Number.isFinite(state && state.now) ? state.now : 0;
    } catch {
      now = 0;
    }
    try {
      ensureCss(doc);
    } catch {
      // ignore
    }
    try {
      ensureStatus(doc);
    } catch {
      // ignore
    }
    try {
      syncMusicPause(doc);
    } catch {
      // ignore
    }
    try {
      if (doc.getElementById('settings')) {
        const a = getAudio();
        for (const desc of SLIDERS) {
          try {
            enhanceSlider(doc, a, desc);
          } catch {
            // ignore this descriptor
          }
        }
      }
    } catch {
      // ignore slider pass
    }
    try {
      updateStatus(doc, getAudio(), now);
    } catch {
      // ignore status pass
    }
  } catch {
    // hooks must return quietly
  }
}

export default { id: ID, on: true, panel };
