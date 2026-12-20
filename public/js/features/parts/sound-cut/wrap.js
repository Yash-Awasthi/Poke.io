// sound-cut wrapper: tracks cry Audio elements and pauses them on mute.
import { UI, MARK, ORIG_KEY, ACTIVE_KEY, MAX_ACTIVE, getWinAudioCtor, readOn } from './state.js';

export function timeNow(state) {
  if (state && typeof state.now === 'number' && Number.isFinite(state.now)) return state.now;
  try {
    return Date.now();
  } catch {
    return 0;
  }
}

export function callOrig(a, orig, id, stage) {
  try {
    return orig.call(a, id, stage);
  } catch {
    return undefined;
  }
}

// Stop one tracked cry element: pause, rewind, forget it. Never touches non-cry audio.
export function pauseOne(el) {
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
export function pauseAll(now) {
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

export function attachDrop(el) {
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
export function construct(Ctor, args) {
  if (typeof Reflect === 'object' && Reflect && typeof Reflect.construct === 'function') {
    return Reflect.construct(Ctor, args, Ctor);
  }
  return new Ctor(...args);
}

// Build the replacement cry method for instance `a`, delegating to the saved original.
export function makeWrapper(a, orig) {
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
export function install(a) {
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
