// sound-cut hooks: mute-button click binding and the per-frame panel hook.
import { UI, MARK, getAudio, getWinAudioCtor, readOn } from './state.js';
import { timeNow, pauseAll, install } from './wrap.js';

export function schedule(fn) {
  try {
    if (typeof queueMicrotask === 'function') {
      queueMicrotask(fn);
      return;
    }
  } catch {}
  try {
    Promise.resolve()
      .then(fn)
      .catch(() => {});
  } catch {}
}

// Cut in the same tick as a #muteBtn click, after main's own handler has toggled audio.on.
export function bindMuteButton() {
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
