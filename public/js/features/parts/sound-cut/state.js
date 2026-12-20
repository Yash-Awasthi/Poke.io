// sound-cut state: wrapper keys, UI bookkeeping and guarded audio lookups.
export const ID = 'sound-cut';
export const MARK = '__featSoundCutWrapped';
export const ORIG_KEY = '__featSoundCutOrig';
export const ACTIVE_KEY = '__featSoundCutActive';
export const MAX_ACTIVE = 8;

export const UI = {
  audio: null,
  wrapped: false,
  wrappedFn: null,
  active: new Set(),
  prevOn: null,
  lastMutedAt: -1e9,
  instalTries: 0,
  sig: '',
  paused: 0,
  btnBound: false,
  btn: null,
};

// Resolve the live Audio instance through window.__pokeio.audio, guarding missing globals.
export function getAudio() {
  try {
    if (typeof window === 'undefined' || !window) return null;
    const poke = window.__pokeio;
    const a = poke && poke.audio;
    if (!a) return null;
    if (typeof a !== 'object' && typeof a !== 'function') return null;
    if (typeof a.cry !== 'function') return null;
    return a;
  } catch {
    return null;
  }
}

// Browser Audio constructor (audio.js uses window.Audio only). Headless tests may omit it.
export function getWinAudioCtor() {
  try {
    if (typeof window === 'undefined' || !window) return null;
    return typeof window.Audio === 'function' ? window.Audio : null;
  } catch {
    return null;
  }
}

export function readOn(a) {
  try {
    return !!a.on;
  } catch {
    return false;
  }
}
