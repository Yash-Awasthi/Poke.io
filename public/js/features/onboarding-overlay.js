// 20-2a: first-run three-step onboarding overlay (Move, Attack, Catch).
// Owns the first-run modal only; contextual hints live in a separate module.

const ID = 'onboarding-overlay';
const LS_KEY = 'pk_onboard_v1';
const DELAY_MS = 600;
const STEP_COUNT = 3;

const STEPS = Object.freeze([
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

const CSS = `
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

const UI = {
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

function readSeen() {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(LS_KEY) === '1';
  } catch (e) {
    return false;
  }
}

function markSeen() {
  UI.done = true;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(LS_KEY, '1');
  } catch (e) {
    // storage may be blocked; the module flag still prevents repeats this session
  }
}

function makeButton(doc, id, label, cls) {
  const b = doc.createElement('button');
  b.type = 'button';
  b.id = id;
  b.className = cls ? `feat-onb-btn ${cls}` : 'feat-onb-btn';
  b.textContent = label;
  return b;
}

function injectStyle(doc) {
  const existing = doc.getElementById('feat-onboarding-css');
  if (existing) return;
  const style = doc.createElement('style');
  style.id = 'feat-onboarding-css';
  style.textContent = CSS;
  const host = doc.head || doc.documentElement;
  if (host) host.appendChild(style);
}

function buildOverlay(doc) {
  const overlay = doc.createElement('div');
  overlay.id = 'feat-onboarding';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'feat-onboarding-title');
  overlay.hidden = true;

  const box = doc.createElement('div');
  box.className = 'feat-onb-box';

  const top = doc.createElement('div');
  top.className = 'feat-onb-top';
  const title = doc.createElement('h2');
  title.id = 'feat-onboarding-title';
  title.className = 'feat-onb-title';
  const skip = makeButton(doc, 'feat-onboarding-skip', 'SKIP');
  top.appendChild(title);
  top.appendChild(skip);

  const body = doc.createElement('div');
  body.id = 'feat-onboarding-body';
  body.className = 'feat-onb-body';
  const text = doc.createElement('p');
  text.className = 'feat-onb-text';
  text.id = 'feat-onboarding-text';
  const stepLine = doc.createElement('span');
  stepLine.className = 'feat-onb-sr';
  stepLine.id = 'feat-onboarding-step';
  stepLine.setAttribute('aria-live', 'polite');
  body.appendChild(text);
  body.appendChild(stepLine);

  const dots = doc.createElement('div');
  dots.id = 'feat-onboarding-dots';
  dots.className = 'feat-onb-dots';
  dots.setAttribute('aria-hidden', 'true');
  const dotEls = [];
  for (let i = 0; i < STEP_COUNT; i++) {
    const dot = doc.createElement('span');
    dot.className = 'feat-onb-dot';
    dots.appendChild(dot);
    dotEls.push(dot);
  }

  const actions = doc.createElement('div');
  actions.className = 'feat-onb-actions';
  const back = makeButton(doc, 'feat-onboarding-back', 'BACK');
  const next = makeButton(doc, 'feat-onboarding-next', 'NEXT', 'primary');
  actions.appendChild(back);
  actions.appendChild(next);

  box.appendChild(top);
  box.appendChild(body);
  box.appendChild(dots);
  box.appendChild(actions);
  overlay.appendChild(box);

  skip.addEventListener('click', () => closeOnboarding());
  back.addEventListener('click', () => showStep(UI.step - 1));
  next.addEventListener('click', () => nextStep());

  UI.overlay = overlay;
  UI.title = title;
  UI.text = text;
  UI.stepLine = stepLine;
  UI.dots = dotEls;
  UI.back = back;
  UI.next = next;
  UI.skip = skip;
  return overlay;
}

function initOnboarding() {
  if (typeof document === 'undefined') return null;
  if (UI.ready && UI.els) return UI.els;
  const doc = document;
  if (!doc.body) return null;
  if (!UI.done && readSeen()) UI.done = true;
  injectStyle(doc);
  let overlay = UI.overlay && UI.overlay.isConnected !== false ? UI.overlay : null;
  if (!overlay) {
    overlay = doc.getElementById('feat-onboarding') || buildOverlay(doc);
    if (overlay.parentNode !== doc.body) doc.body.appendChild(overlay);
    if (!UI.overlay || UI.overlay !== overlay) UI.overlay = overlay;
  }
  if (!UI.els) {
    UI.els = {
      overlay: UI.overlay,
      title: UI.title,
      text: UI.text,
      stepLine: UI.stepLine,
      dots: UI.dots,
      back: UI.back,
      next: UI.next,
      skip: UI.skip,
    };
  }
  UI.ready = true;
  return UI.els;
}

function clampStep(i) {
  const n = Number.isFinite(i) ? Math.trunc(i) : 0;
  if (n < 0) return 0;
  if (n > STEP_COUNT - 1) return STEP_COUNT - 1;
  return n;
}

function focusNext() {
  if (!UI.next || typeof UI.next.focus !== 'function') return;
  try {
    UI.next.focus({ preventScroll: true });
  } catch (e) {
    try {
      UI.next.focus();
    } catch (e2) {
      // focus is best-effort only
    }
  }
}

function showStep(i) {
  if (!UI.overlay) return;
  const step = clampStep(i);
  UI.step = step;
  const info = STEPS[step];
  if (UI.title) UI.title.textContent = info.title;
  if (UI.text) UI.text.textContent = info.body;
  if (UI.stepLine) UI.stepLine.textContent = `Step ${step + 1} of ${STEP_COUNT}`;
  for (let d = 0; d < UI.dots.length; d++) {
    const dot = UI.dots[d];
    if (dot) dot.className = d === step ? 'feat-onb-dot on' : 'feat-onb-dot';
  }
  if (UI.back) UI.back.disabled = step === 0;
  if (UI.next) UI.next.textContent = step < STEP_COUNT - 1 ? 'NEXT' : 'DONE';
  const active = typeof document !== 'undefined' ? document.activeElement : null;
  if (active && UI.overlay.contains && UI.overlay.contains(active)) focusNext();
}

function restoreFocus() {
  const opener = UI.opener;
  UI.opener = null;
  let restored = false;
  const visible =
    opener &&
    opener.isConnected !== false &&
    !opener.hidden &&
    !opener.disabled &&
    !(opener.style && (opener.style.display === 'none' || opener.style.visibility === 'hidden'));
  if (visible && typeof opener.focus === 'function') {
    try {
      opener.focus({ preventScroll: true });
      restored = true;
    } catch (e) {
      restored = false;
    }
  }
  if (!restored && typeof document !== 'undefined') {
    const active = document.activeElement;
    if (active && typeof active.blur === 'function') {
      try {
        active.blur();
      } catch (e) {
        // ignore blur failure
      }
    }
  }
}

function openOnboarding() {
  const els = initOnboarding();
  if (!els || !UI.overlay) return;
  if (UI.open) return;
  UI.opener = typeof document !== 'undefined' && document.activeElement ? document.activeElement : null;
  UI.overlay.hidden = false;
  UI.open = true;
  showStep(0);
  focusNext();
}

function closeOnboarding() {
  if (!UI.overlay) return;
  UI.overlay.hidden = true;
  const wasOpen = UI.open;
  UI.open = false;
  markSeen();
  if (wasOpen) restoreFocus();
}

function nextStep() {
  if (!UI.open) return;
  if (UI.step < STEP_COUNT - 1) showStep(UI.step + 1);
  else closeOnboarding();
}

function show() {
  if (UI.done) return;
  const els = initOnboarding();
  if (!els || UI.open) return;
  if (document.getElementById('feat-onboarding') === UI.overlay && !UI.overlay.hidden) return;
  markSeen();
  openOnboarding();
}

function overlayOpenInDom() {
  if (typeof document === 'undefined') return false;
  const el = document.getElementById('feat-onboarding');
  return !!el && !el.hidden;
}

function keys(state, ev) {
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

function panel(state) {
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

if (typeof document !== 'undefined') {
  initOnboarding();
}

export default { id: ID, on: true, keys, panel };
