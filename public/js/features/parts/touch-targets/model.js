// Touch target floor (U4): coarse-pointer controls get a 44px minimum tap area,
// and small controls that cannot grow receive an invisible 44px hit slop.

export const STYLE_ID = 'feat-touch-css';
export const HIT_CLASS = 'feat-hit44';
export const HIT_ATTR = 'featHit';
export const SCAN_CAP = 180;
export const THROTTLE_MS = 400;
export const MIN_SIDE = 43.5;
export const MIN_GAP = 2;
export const COARSE_QUERY = '(pointer: coarse)';
export const TOUCH_WIDTH = 900;

export const INTERACTIVE = [
  'button, .btn, .btn.small, .move, .up, #dodgeBtn, #catchBtn, #touchBar .btn, #tools button',
  'input:not([type="hidden"]), select, label.chk, #joinLink, a[href], [role="button"], [role="tab"]',
].join(', ');

export const ROOTS = ['#menu', '#hud', '[role="dialog"]:not([hidden])', '#feat-start-hub', '#feat-best-runs', '#feat-keymap', '#feat-cvd-legend', '#feat-onboarding', '#feat-context-hint'];

export const STYLE_TEXT = [
  '@media (pointer: coarse), (max-width: 900px) {',
  '  :is(button, .btn, .btn.small, .move, .up, #dodgeBtn, #catchBtn, #touchBar .btn, #tools button, input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), select, label.chk, #joinLink, a[href], [role="button"], [role="tab"]) { min-height: 44px !important; }',
  '  #touchBar .btn, #tools button, .btn.small, #joinCopyBtn, #swapBtn, [role="button"] { min-width: 44px !important; }',
  '  label.chk { display: inline-flex; align-items: center; gap: 8px; padding-block: 4px; }',
  '  input[type="checkbox"], input[type="radio"] { min-width: 24px; min-height: 24px; width: 24px; height: 24px; }',
  '  #tools { max-width: calc(100vw - 16px); flex-wrap: wrap; justify-content: center; }',
  '}',
  '.feat-hit44 { position: relative !important; }',
  ".feat-hit44::after { content: ''; position: absolute; left: 50%; top: 50%; width: max(100%, 44px); height: max(100%, 44px); transform: translate(-50%, -50%); }",
].join('\n');

// Module state: listeners and observers install once; audit work is coalesced.
