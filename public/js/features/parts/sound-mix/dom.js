// sound-mix DOM helpers: guarded lookups, readout, mute/slider sync and input wiring.
import { SLIDER_ID, VAL_ID, BTN_ID, OWN_ATTR, WIRED_ATTR, TXT, UI, getWiredBtn, setWiredBtn } from './state.js';

export function hasDom() {
  return typeof document !== 'undefined' && !!document;
}

export function byId(id) {
  if (!hasDom()) return null;
  try {
    return document.getElementById(id);
  } catch {
    return null;
  }
}

// Resolve the live audio instance; undefined before boot or in headless tests.
export function audio() {
  try {
    const p = window.__pokeio;
    const a = p && p.audio;
    return a && typeof a.toggle === 'function' ? a : null;
  } catch {
    return null;
  }
}

export function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

export function pct(vol) {
  return Math.round(clamp01(vol) * 100) + '%';
}

// Nearest <label> ancestor of an input, tolerating missing closest().
export function labelOf(input) {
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
export function updateValueEl(vol) {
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
export function syncMute(a) {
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
export function syncSlider(a) {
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

export function syncAll() {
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
export function microSync() {
  try {
    if (typeof queueMicrotask === 'function') queueMicrotask(syncAll);
  } catch {}
}

// Promise.resolve().then variant, guarded for missing Promise.
export function promiseSync() {
  try {
    if (typeof Promise === 'function' && Promise.resolve) Promise.resolve().then(syncAll);
  } catch {}
}

// Our click listener (added only after audio boot; main.js owns onclick which
// performs audio.toggle()). Sync immediately, then again in microtasks so the
// result is correct no matter which handler ran first.
export function onMuteClick() {
  syncAll();
  microSync();
  promiseSync();
}

// Attach the single click listener to #muteBtn once per page/button.
export function wireMute() {
  try {
    const btn = byId(BTN_ID);
    if (!btn) return;
    UI.btn = btn;
    if (getWiredBtn() === btn) return;
    btn.addEventListener('click', onMuteClick);
    setWiredBtn(btn);
  } catch {}
}

// --- slider input handler --------------------------------------------------

// User dragged the slider: clamp, persist via audio.setVolume, resync readout
// from the resulting audio.volume (works even if setVolume throws).
export function onInput() {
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

export function wireInput(input) {
  try {
    if (!input || input.getAttribute(WIRED_ATTR) === '1') return;
    input.addEventListener('input', onInput);
    input.setAttribute(WIRED_ATTR, '1');
  } catch {}
}
