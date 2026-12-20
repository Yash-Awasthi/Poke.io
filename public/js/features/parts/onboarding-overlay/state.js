// 20-2a: first-run three-step onboarding overlay (Move, Attack, Catch).
// Owns the first-run modal only; contextual hints live in a separate module.

export const ID = 'onboarding-overlay';
export const LS_KEY = 'pk_onboard_v1';
export const DELAY_MS = 600;
export const STEP_COUNT = 3;

export const STEPS = Object.freeze([
  Object.freeze({
    key: 'move',
    title: '1. Move',
    body: 'Move with WASD, hold the mouse to steer, use a gamepad stick, or drag the on-screen stick on touch. Press Q to dodge.',
  }),
  Object.freeze({
    key: 'attack',
    title: '2. Attack',
    body: 'Press 1-4, click or right-click, Space or E to use your moves. Aim with the mouse or right stick; cooldown bars refill each move.',
  }),
  Object.freeze({
    key: 'catch',
    title: '3. Catch',
    body: 'Hold C (or LB / touch CATCH) then attack a wild Pokémon to start a 1v1 duel. Win the duel to catch it; R swaps party and 5-0 spends level points.',
  }),
]);

export const CSS = `
#feat-onboarding {
  position: fixed;
  inset: 0;
  background: var(--pk-scrim);
  display: grid;
  place-items: center;
  z-index: 1000;
  padding: var(--pk-sp-3, 12px);
  box-sizing: border-box;
}
#feat-onboarding[hidden] { display: none; }
#feat-onboarding .feat-onb-box {
  max-width: min(420px, 92vw);
  max-height: calc(100vh - 32px);
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: var(--pk-sp-3, 12px);
  box-sizing: border-box;
  padding: var(--pk-sp-4, 16px);
  background: var(--pk-paper);
  color: var(--pk-ink);
  border: var(--pk-bw-2) solid var(--pk-trim);
  border-radius: var(--pk-r-md);
  box-shadow: var(--pk-shadow-lip);
}
#feat-onboarding .feat-onb-top { display: flex; align-items: center; justify-content: space-between; gap: var(--pk-sp-2, 8px); }
#feat-onboarding .feat-onb-title { margin: 0; font-weight: 800; line-height: 1.2; color: var(--pk-ink); }
#feat-onboarding .feat-onb-body { display: flex; flex-direction: column; gap: var(--pk-sp-2, 8px); min-height: 4.5em; }
#feat-onboarding .feat-onb-text { margin: 0; line-height: 1.45; color: var(--pk-ink); }
#feat-onboarding .feat-onb-sr {
  position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0;
  overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0;
}
#feat-onboarding .feat-onb-dots { display: flex; align-items: center; justify-content: center; gap: var(--pk-sp-2, 8px); }
#feat-onboarding .feat-onb-dot {
  display: block; width: 10px; height: 10px; border-radius: 50%; box-sizing: border-box;
  border: var(--pk-bw-2) solid var(--pk-trim); background: var(--pk-surface);
}
#feat-onboarding .feat-onb-dot.on { background: var(--pk-gold); border-color: var(--pk-ink); }
#feat-onboarding .feat-onb-actions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: var(--pk-sp-2, 8px); }
#feat-onboarding .feat-onb-btn {
  min-height: 32px;
  padding: var(--pk-sp-1, 4px) var(--pk-sp-3, 12px);
  background: var(--pk-surface);
  color: var(--pk-ink);
  border: var(--pk-bw-2) solid var(--pk-trim);
  border-radius: var(--pk-r-md);
  box-shadow: var(--pk-shadow-lip);
  font: inherit;
  font-weight: 700;
  letter-spacing: 0.04em;
  cursor: pointer;
}
#feat-onboarding .feat-onb-btn.primary { background: var(--pk-gold); }
#feat-onboarding .feat-onb-btn:disabled { opacity: 0.5; cursor: default; }
@media (pointer: coarse) {
  #feat-onboarding .feat-onb-btn { min-height: 44px; min-width: 44px; }
}
`;

export const UI = {
  ready: false,
  els: null,
  overlay: null,
  title: null,
  text: null,
  stepLine: null,
  dots: [],
  back: null,
  next: null,
  skip: null,
  open: false,
  done: false,
  step: 0,
  opener: null,
  since: null,
};

export function readSeen() {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(LS_KEY) === '1';
  } catch (e) {
    return false;
  }
}

export function markSeen() {
  UI.done = true;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(LS_KEY, '1');
  } catch (e) {
    // storage may be blocked; the module flag still prevents repeats this session
  }
}

export function makeButton(doc, id, label, cls) {
  const b = doc.createElement('button');
  b.type = 'button';
  b.id = id;
  b.className = cls ? `feat-onb-btn ${cls}` : 'feat-onb-btn';
  b.textContent = label;
  return b;
}

export function injectStyle(doc) {
  const existing = doc.getElementById('feat-onboarding-css');
  if (existing) return;
  const style = doc.createElement('style');
  style.id = 'feat-onboarding-css';
  style.textContent = CSS;
  const host = doc.head || doc.documentElement;
  if (host) host.appendChild(style);
}
