// sound-mix state: DOM ids, input attributes, UI strings and module-local state.
export const ID = 'sound-mix';
export const SLIDER_ID = 'feat-master-volume';
export const VAL_ID = 'feat-master-volume-val';
export const BTN_ID = 'muteBtn';
export const SETTINGS_ID = 'settings';
export const OWN_ATTR = 'data-feat-sound-mix';
export const WIRED_ATTR = 'data-feat-sound-mix-wired';

// Frozen UI strings and input attributes (kept small on purpose).
export const TXT = Object.freeze({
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
export const UI = {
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
export let wiredBtn = null;

export function getWiredBtn() {
  return wiredBtn;
}

export function setWiredBtn(btn) {
  wiredBtn = btn;
}
