import { UI, DELAY_MS } from './state.js';
import { initOnboarding, show, closeOnboarding, nextStep, showStep, overlayOpenInDom } from './overlay.js';

export function keys(state, ev) {
  if (!ev || typeof document === 'undefined') return false;
  if (!UI.open) return false;
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return false;
  const key = ev.key;
  const code = ev.code;
  if (key === 'Escape' || code === 'Escape') {
    closeOnboarding();
    return true;
  }
  if (key === 'Tab' || code === 'Tab') return false;
  if (key === 'Enter' || code === 'ArrowRight' || code === 'Space' || key === 'ArrowRight' || key === ' ') {
    nextStep();
    return true;
  }
  if (code === 'ArrowLeft' || key === 'ArrowLeft') {
    if (UI.step > 0) showStep(UI.step - 1);
    return true;
  }
  if ((code === 'Backspace' || key === 'Backspace') && UI.step > 0) {
    showStep(UI.step - 1);
    return true;
  }
  return false;
}

export function panel(state) {
  if (!initOnboarding()) return;
  if (UI.open || overlayOpenInDom()) return;
  if (UI.done) return;
  if (!state || !state.snap || !Array.isArray(state.snap.p) || state.id == null) {
    UI.since = null;
    return;
  }
  const menu = document.getElementById('menu');
  if (menu && !menu.hidden) return;
  const row = state.snap.p.find(p => p && p.id === state.id);
  if (!row || row.d) {
    UI.since = null;
    return;
  }
  const now = typeof state.now === 'number' && Number.isFinite(state.now) ? state.now : NaN;
  if (!Number.isFinite(now)) return;
  if (UI.since == null) {
    UI.since = now;
    return;
  }
  if (now - UI.since < DELAY_MS) return;
  show();
}
