import { UI, STEPS, STEP_COUNT, makeButton, injectStyle, readSeen, markSeen } from './state.js';

export function buildOverlay(doc) {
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

export function initOnboarding() {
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

export function clampStep(i) {
  const n = Number.isFinite(i) ? Math.trunc(i) : 0;
  if (n < 0) return 0;
  if (n > STEP_COUNT - 1) return STEP_COUNT - 1;
  return n;
}

export function focusNext() {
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

export function showStep(i) {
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

export function restoreFocus() {
  const opener = UI.opener;
  UI.opener = null;
  let restored = false;
  const visible = opener && opener.isConnected !== false && !opener.hidden && !opener.disabled && !(opener.style && (opener.style.display === 'none' || opener.style.visibility === 'hidden'));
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

export function openOnboarding() {
  const els = initOnboarding();
  if (!els || !UI.overlay) return;
  if (UI.open) return;
  UI.opener = typeof document !== 'undefined' && document.activeElement ? document.activeElement : null;
  UI.overlay.hidden = false;
  UI.open = true;
  showStep(0);
  focusNext();
}

export function closeOnboarding() {
  if (!UI.overlay) return;
  UI.overlay.hidden = true;
  const wasOpen = UI.open;
  UI.open = false;
  markSeen();
  if (wasOpen) restoreFocus();
}

export function nextStep() {
  if (!UI.open) return;
  if (UI.step < STEP_COUNT - 1) showStep(UI.step + 1);
  else closeOnboarding();
}

export function show() {
  if (UI.done) return;
  const els = initOnboarding();
  if (!els || UI.open) return;
  if (document.getElementById('feat-onboarding') === UI.overlay && !UI.overlay.hidden) return;
  markSeen();
  openOnboarding();
}

export function overlayOpenInDom() {
  if (typeof document === 'undefined') return false;
  const el = document.getElementById('feat-onboarding');
  return !!el && !el.hidden;
}
