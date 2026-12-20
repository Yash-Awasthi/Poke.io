// sound-mix injection and lifecycle: Master volume slider, mute wiring, init.
import { SETTINGS_ID, SLIDER_ID, VAL_ID, TXT, UI } from './state.js';
import { hasDom, byId, audio, clamp01, labelOf, updateValueEl, wireMute, syncAll, wireInput } from './dom.js';

// --- DOM injection ---------------------------------------------------------

// Create the Master volume label/input/value once inside #settings .setBox,
// placed before .actions when present. Idempotent; existing sliders untouched.
export function injectDom() {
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
export function initAudio() {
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
export function init() {
  try {
    if (!hasDom()) return;
    if (!audio()) return;
    initAudio();
  } catch {}
}

// Registry panel hook: runs once per frame. `state` is intentionally unused
// (tolerates null/missing/malformed state). No state/snapshot writes.
export function panel(state) {
  try {
    if (!hasDom()) return;
    if (!audio()) return;
    initAudio();
  } catch {}
}
