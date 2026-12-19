// sound-cut: cuts any cry that is still audible the moment the mixer goes muted.
// Wraps audio.cry(id, stage) so every HTMLAudioElement created by the original cry
// implementation is tracked, then polls audio.on every frame (plus a same-tick click
// hook on #muteBtn) so clicks, the M key and external audio.on flips all cut playback.

const ID = 'sound-cut';
const MARK = '__featSoundCutWrapped';
const ORIG_KEY = '__featSoundCutOrig';
const ACTIVE_KEY = '__featSoundCutActive';
const MAX_ACTIVE = 8;

const UI = {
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
function getAudio() {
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
function getWinAudioCtor() {
  try {
    if (typeof window === 'undefined' || !window) return null;
    return typeof window.Audio === 'function' ? window.Audio : null;
  } catch {
    return null;
  }
}

function readOn(a) {
  try {
    return !!a.on;
  } catch {
    return false;
  }
}

function timeNow(state) {
  if (state && typeof state.now === 'number' && Number.isFinite(state.now)) return state.now;
  try {
    return Date.now();
  } catch {
    return 0;
  }
}

function callOrig(a, orig, id, stage) {
  try {
    return orig.call(a, id, stage);
  } catch {
    return undefined;
  }
}

// Stop one tracked cry element: pause, rewind, forget it. Never touches non-cry audio.
function pauseOne(el) {
  if (!el) return false;
  let touched = false;
  try {
    if (typeof el.pause === 'function') {
      el.pause();
      touched = true;
    }
  } catch {}
  try {
    if ('currentTime' in el) {
      el.currentTime = 0;
      touched = true;
    }
  } catch {}
  try {
    UI.active.delete(el);
  } catch {}
  return touched;
}

// Cut every tracked cry. Returns the number of elements actually stopped.
function pauseAll(now) {
  let list;
  try {
    list = [...UI.active];
  } catch {
    list = [];
  }
  let cut = 0;
  for (const el of list) {
    if (pauseOne(el)) cut++;
  }
  try {
    UI.active.clear();
  } catch {}
  if (cut > 0) {
    UI.paused += cut;
    if (typeof now === 'number' && Number.isFinite(now)) UI.lastMutedAt = now;
  }
  return cut;
}

function attachDrop(el) {
  if (!el || typeof el.addEventListener !== 'function') return;
  const drop = () => {
    try {
      UI.active.delete(el);
    } catch {}
  };
  try {
    el.addEventListener('ended', drop, { once: true });
    el.addEventListener('error', drop, { once: true });
  } catch {}
}

// Construct the original Audio element with `new` semantics when Reflect is available.
function construct(Ctor, args) {
  if (typeof Reflect === 'object' && Reflect && typeof Reflect.construct === 'function') {
    return Reflect.construct(Ctor, args, Ctor);
  }
  return new Ctor(...args);
}

// Build the replacement cry method for instance `a`, delegating to the saved original.
function makeWrapper(a, orig) {
  return function wrappedCry(id, stage = 0) {
    // Same guards as audio.js cry(), plus an immediate cut if a stale call lands under mute.
    if (!a.on || !a.ctx || !id) {
      if (a.on === false) {
        pauseAll(timeNow());
        UI.prevOn = false;
        return undefined;
      }
      return callOrig(a, orig, id, stage);
    }
    const origCtor = getWinAudioCtor();
    if (!origCtor) return callOrig(a, orig, id, stage);

    let made = null;
    function TrackedAudio(...args) {
      const el = construct(origCtor, args);
      made = el;
      attachDrop(el);
      return el;
    }
    try {
      TrackedAudio.prototype = origCtor.prototype;
    } catch {}

    // Swap window.Audio only for the synchronous duration of the original cry call.
    let swapped = false;
    try {
      window.Audio = TrackedAudio;
      swapped = window.Audio === TrackedAudio;
    } catch {
      swapped = false;
    }
    if (!swapped) return callOrig(a, orig, id, stage);

    let result;
    try {
      result = orig.call(a, id, stage);
    } catch {
      result = undefined;
    } finally {
      try {
        window.Audio = origCtor;
      } catch {}
    }

    const onAfter = readOn(a);
    if (made) {
      if (!onAfter) {
        // Mute flipped while the cry was being constructed: cut it at once.
        if (pauseOne(made)) UI.paused += 1;
        UI.lastMutedAt = timeNow();
        UI.prevOn = false;
      } else {
        UI.active.add(made);
        UI.prevOn = true;
      }
    }
    if (onAfter) {
      // Cap tracked elements so long sessions with stuck cries cannot grow forever.
      while (UI.active.size > MAX_ACTIVE) {
        const first = UI.active.values().next().value;
        if (first === undefined) break;
        pauseOne(first);
      }
    }
    return result;
  };
}

// Wrap audio.cry on `a` once; hot reloads reuse the stored original and active set.
function install(a) {
  if (!a || typeof a.cry !== 'function') return false;
  if (UI.wrapped && UI.audio === a && UI.wrappedFn === a.cry && a[MARK]) return true;

  let orig = null;
  let storedActive = null;
  try {
    if (a[MARK] && typeof a[ORIG_KEY] === 'function') orig = a[ORIG_KEY];
    if (a[ACTIVE_KEY] instanceof Set) storedActive = a[ACTIVE_KEY];
  } catch {}
  if (!orig) {
    try {
      orig = a.cry;
    } catch {
      return false;
    }
  }
  if (typeof orig !== 'function') return false;

  if (storedActive) UI.active = storedActive;
  else {
    UI.active = new Set();
    try {
      a[ACTIVE_KEY] = UI.active;
    } catch {}
  }

  const wrapped = makeWrapper(a, orig);
  try {
    a[ORIG_KEY] = orig;
    a[ACTIVE_KEY] = UI.active;
    a.cry = wrapped;
    a[MARK] = true;
  } catch {
    UI.instalTries++;
    return false;
  }
  UI.audio = a;
  UI.wrapped = true;
  UI.wrappedFn = wrapped;
  UI.sig = 'wrapped';
  return true;
}

function schedule(fn) {
  try {
    if (typeof queueMicrotask === 'function') {
      queueMicrotask(fn);
      return;
    }
  } catch {}
  try {
    Promise.resolve().then(fn).catch(() => {});
  } catch {}
}

// Cut in the same tick as a #muteBtn click, after main's own handler has toggled audio.on.
function bindMuteButton() {
  if (UI.btnBound) return;
  let btn = null;
  try {
    if (typeof document !== 'undefined' && document && typeof document.querySelector === 'function') {
      btn = document.querySelector('#muteBtn');
    }
  } catch {
    btn = null;
  }
  if (!btn || typeof btn.addEventListener !== 'function') return;
  UI.btnBound = true;
  UI.btn = btn;
  try {
    btn.addEventListener('click', () => {
      schedule(() => {
        const cur = UI.audio;
        if (!cur) return;
        const on = readOn(cur);
        if (!on) {
          if (UI.prevOn !== false || UI.active.size > 0) {
            const now = timeNow();
            pauseAll(now);
            UI.lastMutedAt = now;
          }
          UI.prevOn = false;
        } else {
          UI.prevOn = true;
        }
      });
    });
  } catch {}
}

export function panel(state) {
  let a = null;
  try {
    a = getAudio();
  } catch {
    a = null;
  }
  if (!a) return;

  const installed = UI.wrapped && UI.audio === a && UI.wrappedFn === a.cry && !!a[MARK];
  if (!installed) {
    if (!getWinAudioCtor()) {
      UI.instalTries++;
      return;
    }
    if (!install(a)) return;
  }
  bindMuteButton();

  const on = readOn(a);
  const now = timeNow(state);
  UI.sig = a[MARK] ? 'wrapped' : 'raw';

  if (UI.prevOn === null) {
    UI.prevOn = on;
    if (!on) {
      UI.lastMutedAt = now;
      if (UI.active.size > 0) pauseAll(now);
    }
    return;
  }

  if (!on) {
    if (UI.prevOn !== false) {
      UI.lastMutedAt = now;
      pauseAll(now);
    } else if (UI.active.size > 0) {
      pauseAll(now);
      UI.lastMutedAt = now;
    }
    UI.prevOn = false;
  } else if (UI.prevOn === false) {
    UI.prevOn = true;
  }
}

export default { id: ID, on: true, panel };
