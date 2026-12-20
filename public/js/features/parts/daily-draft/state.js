// Daily Draft client feature (state part): texts, strip/panel constants, snapshot parsing and shared UI state.
const ID = 'daily-draft';
const TITLE = 'Daily Draft';
const HINT = 'One free partner per UTC day. Pick one of three seeded species.';
const READY = 'DRAFT READY - 3 cards';
const OPEN = 'DRAFT: pick a card';
const CLAIMED = 'DRAFT CLAIMED';
const NONE = 'No draft data yet';
const IDLE = "Daily Draft: open the panel in game to see today's three cards.";
const DAY = 'Day';

const FLAG_OPEN = 1;
const FLAG_CLAIMED = 2;
const FLASH_MS = 1500;
const MAX_NAME = 20;
const STRIP_Y = 126;
const STRIP_H = 28;
const STRIP_MAX_W = 400;
const MIN_W = 260;
const MIN_H = 160;
const HIDE_LABEL = 'Hide';
const SHOW_LABEL = 'Show';
const OPEN_LABEL = 'Open daily draft';
const OPENED_LABEL = 'Draft open';
const CLAIMED_LABEL = 'Claimed today';
const ST_CLAIMED = 'Daily draft already claimed today';
const ST_CHOOSE = 'Choose one of three cards';
const ST_BEFORE = "Click Open daily draft to reveal today's three cards";
const FLASH_CLAIMED = 'PARTNER JOINED';
const FLASH_OPEN = 'DRAFT OPEN';
const CSS_TEXT = `
#feat-daily-draft{position:fixed;right:8px;bottom:96px;max-width:320px;pointer-events:auto;z-index:45;background:var(--pk-surface);color:var(--pk-ink);border:var(--pk-bw-2) solid var(--pk-trim);border-radius:var(--pk-r-md);box-shadow:var(--pk-shadow-lip);padding:var(--pk-sp-3);font-size:12px;line-height:1.35}
#feat-daily-draft .feat-dd-head{display:flex;align-items:center;justify-content:space-between;gap:var(--pk-sp-2);margin-bottom:var(--pk-sp-1)}
#feat-daily-draft .feat-dd-title{font-weight:700}
#feat-daily-draft .feat-dd-day{opacity:.8;font-size:11px}
#feat-daily-draft .feat-dd-hint{margin:var(--pk-sp-1) 0 var(--pk-sp-2);opacity:.85}
#feat-daily-draft .feat-dd-cards{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
#feat-daily-draft .feat-dd-card{width:100%;min-height:2.4em;white-space:normal;text-align:left;background:var(--pk-surface);color:var(--pk-ink);transition:outline-color 120ms ease,background-color 120ms ease}
#feat-daily-draft .feat-dd-card[aria-pressed="true"],#feat-daily-draft .feat-dd-card.selected{background:var(--pk-paper);outline:2px solid var(--pk-gold);outline-offset:1px}
#feat-daily-draft .feat-dd-card:disabled{opacity:.62}
#feat-daily-draft #feat-dd-open{margin-top:var(--pk-sp-2)}
#feat-daily-draft .feat-dd-status{margin-top:var(--pk-sp-2);font-weight:600}
#feat-daily-draft .feat-dd-idle{margin-top:var(--pk-sp-1);opacity:.8}
@media (prefers-reduced-motion: reduce){#feat-daily-draft *{transition:none !important;animation:none !important}}
`;
const UI = {
  my: null,
  offers: [],
  day: '',
  has: false,
  flashAt: -Infinity,
  flashKind: '',
  lastFlags: 0,
  lastDay: null,
  open: true,
  cur: null,
  els: null,
  sig: '',
};
let motionQuery = null;
let motionQueryTried = false;
function prefersReducedMotion() {
  try {
    if (typeof document !== 'undefined' && document && document.documentElement && document.documentElement.dataset && document.documentElement.dataset.motion === 'reduce') return true;
    if (!motionQueryTried) {
      motionQueryTried = true;
      motionQuery = typeof globalThis !== 'undefined' && typeof globalThis.matchMedia === 'function' ? globalThis.matchMedia('(prefers-reduced-motion: reduce)') : null;
    }
    return !!(motionQuery && motionQuery.matches);
  } catch {
    return false;
  }
}
function cleanOffers(raw) {
  const out = [];
  if (!Array.isArray(raw)) return out;
  for (let i = 0; i < raw.length && out.length < 3; i++) {
    const e = raw[i];
    if (!Array.isArray(e) || typeof e[0] !== 'string' || typeof e[1] !== 'string') continue;
    const sp = e[0].trim();
    const name = e[1].trim().slice(0, MAX_NAME);
    if (!sp || !name) continue;
    out.push({ sp, name });
  }
  return out;
}
function findOwnRow(frag, id) {
  if (!frag || id == null || !Array.isArray(frag.r)) return null;
  for (let i = 0; i < frag.r.length; i++) {
    const row = frag.r[i];
    if (!Array.isArray(row) || row[0] !== id) continue;
    return {
      flags: Number.isInteger(row[1]) ? row[1] : 0,
      pick: Number.isInteger(row[2]) ? row[2] : -1,
    };
  }
  return null;
}
function updateFlash(now) {
  const flags = UI.my ? UI.my.flags : 0;
  if (UI.day !== UI.lastDay) {
    UI.lastDay = UI.day;
    UI.lastFlags = flags;
    UI.flashAt = -Infinity;
    UI.flashKind = '';
    return;
  }
  const prev = UI.lastFlags;
  const claimedRise = flags & FLAG_CLAIMED && !(prev & FLAG_CLAIMED);
  const openRise = flags & FLAG_OPEN && !(prev & FLAG_OPEN);
  if (claimedRise) {
    UI.flashAt = Number.isFinite(now) ? now : 0;
    UI.flashKind = 'claimed';
  } else if (openRise) {
    UI.flashAt = Number.isFinite(now) ? now : 0;
    UI.flashKind = 'open';
  }
  UI.lastFlags = flags;
}
export function onSnapshot(state, f) {
  try {
    if (!state || typeof state !== 'object') return;
    const map = f && typeof f === 'object' ? f : state.f && typeof state.f === 'object' ? state.f : null;
    const raw = map ? map[ID] : null;
    const frag = raw && typeof raw === 'object' ? raw : null;
    UI.day = frag && typeof frag.d === 'string' ? frag.d.slice(0, 10) : '';
    UI.offers = cleanOffers(frag ? frag.o : null);
    UI.has = !!frag && UI.offers.length > 0;
    UI.my = findOwnRow(frag, state.id);
    updateFlash(state.now || 0);
  } catch {}
}
function isClaimed() {
  return !!(UI.my && UI.my.flags & FLAG_CLAIMED);
}
function isOpenRow() {
  return !!(UI.my && UI.my.flags & FLAG_OPEN);
}
function canSend(state) {
  return !!(state && typeof state === 'object' && typeof state.send === 'function' && state.id != null && state.me && !state.me.dead);
}

export {
  ID,
  TITLE,
  HINT,
  READY,
  OPEN,
  CLAIMED,
  NONE,
  IDLE,
  DAY,
  FLAG_OPEN,
  FLAG_CLAIMED,
  FLASH_MS,
  STRIP_Y,
  STRIP_H,
  STRIP_MAX_W,
  MIN_W,
  MIN_H,
  HIDE_LABEL,
  SHOW_LABEL,
  OPEN_LABEL,
  OPENED_LABEL,
  CLAIMED_LABEL,
  ST_CLAIMED,
  ST_CHOOSE,
  ST_BEFORE,
  FLASH_CLAIMED,
  FLASH_OPEN,
  CSS_TEXT,
  UI,
  prefersReducedMotion,
  isClaimed,
  isOpenRow,
  canSend,
};
