// sound-mix: persisted mute reflection + Master volume slider in Options.
// Client feature module (registry shape: id, on, panel). Works with the global
// window.__pokeio.audio instance created by public/js/main.js. No shared module,
// no keys hook, no canvas hooks, no state writes, no storage access, no timers.
// Missing DOM/audio is tolerated: nothing is injected and nothing throws.

const ID = 'sound-mix';
const SLIDER_ID = 'feat-master-volume';
const VAL_ID = 'feat-master-volume-val';
const BTN_ID = 'muteBtn';
const SETTINGS_ID = 'settings';
const OWN_ATTR = 'data-feat-sound-mix';
const WIRED_ATTR = 'data-feat-sound-mix-wired';

// Frozen UI strings and input attributes (kept small on purpose).
const TXT = Object.freeze({
  on: 'SOUND ON',
  off: 'SOUND OFF',
  label: 'Master volume',
  mute: 'Mute sound',
  unmute: 'Unmute sound',
  muteTip: 'Mute sound (M)',
  unmuteTip: 'Unmute sound (M)',
  min: '0',
  max: '1',
  step: '0.05',
  defaultVol: 0.5,
});

// Module-local UI state. `audio` mirrors the last instance we saw, `btn`/`slider`/
// `wrap`/`valueEl` are the sync targets, `open` means the slider was injected
// (settings box resolved), `lastOn`/`lastVol` cache the last synced values, `sig`
// marks the last injection action and `injecting` re-entrancy guards injectDom.
const UI = {
  audio: null,
  btn: null,
  slider: null,
  wrap: null,
  valueEl: null,
  open: false,
  lastOn: null,
  lastVol: null,
  sig: '',
  injecting: false,
};

// Button whose click listener we already attached; avoids double-wiring even if
// the sync attributes are stripped or replaced by another script.
let wiredBtn = null;

// --- small guarded helpers -------------------------------------------------

function hasDom() {
  return typeof document !== 'undefined' && !!document;
}

function byId(id) {
  if (!hasDom()) return null;
  try {
    return document.getElementById(id);
  } catch {
    return null;
  }
}

// Resolve the live audio instance; undefined before boot or in headless tests.
function audio() {
  try {
    const p = window.__pokeio;
    const a = p && p.audio;
    return a && typeof a.toggle === 'function' ? a : null;
  } catch {
    return null;
  }
}

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

function pct(vol) {
  return Math.round(clamp01(vol) * 100) + '%';
}

// Nearest <label> ancestor of an input, tolerating missing closest().
function labelOf(input) {
  try {
    if (!input) return null;
    if (typeof input.closest === 'function') return input.closest('label');
    let p = input.parentNode;
    while (p) {
      if (p.tagName && String(p.tagName).toLowerCase() === 'label') return p;
      p = p.parentNode;
    }
  } catch {}
  return null;
}

// --- value readout ---------------------------------------------------------

// Update the aria-hidden NN% readout next to the slider when the text changed.
function updateValueEl(vol) {
  try {
    let el = UI.valueEl;
    if (!el || el.isConnected === false) {
      el = byId(VAL_ID);
      UI.valueEl = el;
    }
    if (!el) return;
    const text = pct(vol);
    if (el.textContent !== text) el.textContent = text;
  } catch {}
}

// --- mute button sync ------------------------------------------------------

// Reflect audio.on onto #muteBtn: text SOUND ON/SOUND OFF, aria-pressed true
// when muted (pressed = mute active), and descriptive aria-label/title.
// Never calls audio.toggle() and never dispatches click.
function syncMute(a) {
  try {
    const btn = byId(BTN_ID);
    if (!btn) return;
    UI.btn = btn;
    const on = !!a.on;
    const expected = on ? TXT.on : TXT.off;
    if (btn.textContent !== expected) btn.textContent = expected;
    const label = on ? TXT.mute : TXT.unmute;
    const tip = on ? TXT.muteTip : TXT.unmuteTip;
    if (!btn.hasAttribute(OWN_ATTR)) btn.setAttribute(OWN_ATTR, '1');
    btn.setAttribute('aria-label', label);
    btn.setAttribute('title', tip);
    const pressed = on ? 'false' : 'true';
    if (btn.getAttribute('aria-pressed') !== pressed) btn.setAttribute('aria-pressed', pressed);
    UI.lastOn = on;
  } catch {}
}

// --- slider sync -----------------------------------------------------------

// Mirror audio.volume onto the Master volume slider and its readout. Skip
// writing slider.value while the user is focused on it (active drag); once blur
// happens the next frame converges back to audio.volume.
function syncSlider(a) {
  try {
    let slider = UI.slider;
    if (!slider || slider.isConnected === false) {
      slider = byId(SLIDER_ID);
      UI.slider = slider;
    }
    if (!slider) return;
    const vol = clamp01(a.volume);
    const focused = hasDom() && document.activeElement === slider;
    if (!focused) {
      const sv = String(vol);
      if (slider.value !== sv) slider.value = sv;
    }
    UI.lastVol = vol;
    updateValueEl(vol);
  } catch {}
}

// --- full sync / scheduling ------------------------------------------------

function syncAll() {
  try {
    const a = audio();
    if (!a) return;
    try {
      syncMute(a);
    } catch {}
    try {
      syncSlider(a);
    } catch {}
  } catch {}
}

// queueMicrotask variant, guarded for old engines.
function microSync() {
  try {
    if (typeof queueMicrotask === 'function') queueMicrotask(syncAll);
  } catch {}
}

// Promise.resolve().then variant, guarded for missing Promise.
function promiseSync() {
  try {
    if (typeof Promise === 'function' && Promise.resolve) Promise.resolve().then(syncAll);
  } catch {}
}

// Our click listener (added only after audio boot; main.js owns onclick which
// performs audio.toggle()). Sync immediately, then again in microtasks so the
// result is correct no matter which handler ran first.
function onMuteClick() {
  syncAll();
  microSync();
  promiseSync();
}

// Attach the single click listener to #muteBtn once per page/button.
function wireMute() {
  try {
    const btn = byId(BTN_ID);
    if (!btn) return;
    UI.btn = btn;
    if (wiredBtn === btn) return;
    btn.addEventListener('click', onMuteClick);
    wiredBtn = btn;
  } catch {}
}

// --- slider input handler --------------------------------------------------

// User dragged the slider: clamp, persist via audio.setVolume, resync readout
// from the resulting audio.volume (works even if setVolume throws).
function onInput() {
  try {
    const a = audio();
    if (!a) return;
    let slider = UI.slider;
    if (!slider || slider.isConnected === false) {
      slider = byId(SLIDER_ID);
      UI.slider = slider;
    }
    if (!slider) return;
    const v = Number(slider.value);
    if (Number.isFinite(v)) {
      try {
        a.setVolume(Math.min(1, Math.max(0, v)));
      } catch {}
    }
    UI.lastVol = clamp01(a.volume);
    updateValueEl(UI.lastVol);
  } catch {}
}

function wireInput(input) {
  try {
    if (!input || input.getAttribute(WIRED_ATTR) === '1') return;
    input.addEventListener('input', onInput);
    input.setAttribute(WIRED_ATTR, '1');
  } catch {}
}

// --- DOM injection ---------------------------------------------------------

// Create the Master volume label/input/value once inside #settings .setBox,
// placed before .actions when present. Idempotent; existing sliders untouched.
function injectDom() {
  if (!hasDom() || UI.injecting) return null;
  try {
    const settings = byId(SETTINGS_ID);
    if (!settings) return null;
    let box = null;
    try {
      box = typeof settings.querySelector === 'function' ? settings.querySelector('.setBox') : null;
    } catch {
      box = null;
    }
    if (!box) return null;

    const existing = byId(SLIDER_ID);
    if (existing) {
      UI.slider = existing;
      UI.wrap = labelOf(existing);
      let val = byId(VAL_ID);
      if (!val) {
        try {
          val = document.createElement('span');
          val.id = VAL_ID;
          val.setAttribute('aria-hidden', 'true');
          try {
            val.style.fontVariantNumeric = 'tabular-nums';
          } catch {}
          const parent = existing.parentNode || null;
          if (parent) parent.insertBefore(val, existing.nextSibling || null);
          else val = null;
        } catch {
          val = null;
        }
      }
      UI.valueEl = val || null;
      if (!existing.hasAttribute('aria-label')) existing.setAttribute('aria-label', TXT.label);
      wireInput(existing);
      UI.open = true;
      UI.sig = 'existing';
      return existing;
    }

    UI.injecting = true;
    try {
      const input = document.createElement('input');
      input.type = 'range';
      input.id = SLIDER_ID;
      input.min = TXT.min;
      input.max = TXT.max;
      input.step = TXT.step;
      if (!input.hasAttribute('aria-label')) input.setAttribute('aria-label', TXT.label);

      const wrap = document.createElement('label');
      wrap.appendChild(document.createTextNode(TXT.label + ' '));
      wrap.appendChild(input);

      const val = document.createElement('span');
      val.id = VAL_ID;
      val.setAttribute('aria-hidden', 'true');
      try {
        val.style.fontVariantNumeric = 'tabular-nums';
      } catch {}
      wrap.appendChild(val);

      let actions = null;
      try {
        actions = typeof box.querySelector === 'function' ? box.querySelector('.actions') : null;
      } catch {
        actions = null;
      }
      if (actions && actions.parentNode === box) box.insertBefore(wrap, actions);
      else box.appendChild(wrap);

      UI.wrap = wrap;
      UI.slider = input;
      UI.valueEl = val;
      UI.open = true;
      UI.sig = 'injected';
      wireInput(input);

      const a = audio();
      const vol = a ? clamp01(a.volume) : TXT.defaultVol;
      input.value = String(vol);
      updateValueEl(vol);
      return input;
    } finally {
      UI.injecting = false;
    }
  } catch {
    try {
      UI.injecting = false;
    } catch {}
    return null;
  }
}

// --- lifecycle -------------------------------------------------------------

// Wire everything once audio exists; all steps are idempotent so panel() can
// call this every frame until the settings slider and button are resolved.
function initAudio() {
  try {
    const a = audio();
    if (!a) return false;
    UI.audio = a;
    injectDom();
    wireMute();
    syncAll();
    return true;
  } catch {
    return false;
  }
}

// Top-level guarded init: audio usually is not assigned yet at import time, so
// this normally no-ops and panel() finishes the installation after boot.
function init() {
  try {
    if (!hasDom()) return;
    if (!audio()) return;
    initAudio();
  } catch {}
}

// Registry panel hook: runs once per frame. `state` is intentionally unused
// (tolerates null/missing/malformed state). No state/snapshot writes.
function panel(state) {
  try {
    if (!hasDom()) return;
    if (!audio()) return;
    initAudio();
  } catch {}
}

if (typeof document !== 'undefined') {
  try {
    init();
  } catch {}
}

export { panel };
export default { id: ID, on: true, panel };
