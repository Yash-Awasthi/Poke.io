// Daily Draft client feature: panel and top-centre HUD strip for the shared daily-draft fragment.
import { COLORS } from '../tokens.js';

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
    if (typeof document !== 'undefined' && document && document.documentElement
      && document.documentElement.dataset && document.documentElement.dataset.motion === 'reduce') return true;
    if (!motionQueryTried) {
      motionQueryTried = true;
      motionQuery = typeof globalThis !== 'undefined' && typeof globalThis.matchMedia === 'function'
        ? globalThis.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    }
    return !!(motionQuery && motionQuery.matches);
  } catch {
    return false;
  }
}

function textWidth(ctx, text) {
  try {
    if (ctx && typeof ctx.measureText === 'function') {
      const m = ctx.measureText(text);
      if (m && Number.isFinite(m.width)) return m.width;
    }
  } catch {}
  return String(text).length * 7;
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
  const claimedRise = (flags & FLAG_CLAIMED) && !(prev & FLAG_CLAIMED);
  const openRise = (flags & FLAG_OPEN) && !(prev & FLAG_OPEN);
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
    const map = f && typeof f === 'object' ? f : (state.f && typeof state.f === 'object' ? state.f : null);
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
  return !!(UI.my && (UI.my.flags & FLAG_CLAIMED));
}
function isOpenRow() {
  return !!(UI.my && (UI.my.flags & FLAG_OPEN));
}
export function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me || !state.snap || !UI.has) return;
  try {
    const cv = ctx.canvas;
    const W = Number.isFinite(state.W) ? state.W : (cv && Number.isFinite(cv.width) ? cv.width : 0);
    const H = Number.isFinite(state.H) ? state.H : (cv && Number.isFinite(cv.height) ? cv.height : 0);
    if (!(W >= MIN_W) || !(H >= MIN_H)) return;
    const w = Math.min(STRIP_MAX_W, W - 28);
    const h = STRIP_H;
    const x = Math.round((W - w) / 2);
    const y = STRIP_Y;
    const claimed = isClaimed();
    const opened = !claimed && isOpenRow();
    let main;
    let color;
    if (claimed) {
      const pick = UI.my ? UI.my.pick : -1;
      const name = pick >= 0 && pick < UI.offers.length ? UI.offers[pick].name : '';
      main = name ? `${CLAIMED} ${name}` : CLAIMED;
      color = COLORS.green;
    } else if (opened) {
      main = OPEN;
      color = COLORS.gold;
    } else {
      main = READY;
      color = COLORS.info;
    }
    const dayText = UI.day ? ` - ${UI.day}` : '';
    ctx.save();
    try {
      ctx.fillStyle = COLORS.toastBg;
      ctx.fillRect(x, y, w, h);
      ctx.lineWidth = 2;
      ctx.strokeStyle = COLORS.trim;
      ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
      ctx.font = '700 13px system-ui, -apple-system, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      const mainW = textWidth(ctx, main);
      const dayW = dayText ? textWidth(ctx, dayText) : 0;
      const total = mainW + dayW;
      const tx = x + Math.max(6, (w - total) / 2);
      const ty = y + h / 2;
      ctx.beginPath();
      ctx.rect(x + 2, y + 2, w - 4, h - 4);
      ctx.clip();
      ctx.fillStyle = color;
      ctx.fillText(main, tx, ty);
      if (dayText) {
        ctx.globalAlpha = 0.7;
        ctx.fillStyle = COLORS.paper;
        ctx.fillText(dayText, tx + mainW, ty);
        ctx.globalAlpha = 1;
      }
    } finally {
      ctx.restore();
    }
    const age = state.now - UI.flashAt;
    if (UI.flashKind && Number.isFinite(age) && age >= 0 && age < FLASH_MS) {
      const label = UI.flashKind === 'claimed' ? FLASH_CLAIMED : FLASH_OPEN;
      const alpha = prefersReducedMotion() ? 1 : Math.max(0, 1 - age / FLASH_MS);
      ctx.save();
      try {
        ctx.globalAlpha = alpha;
        ctx.font = '700 14px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = UI.flashKind === 'claimed' ? COLORS.green : COLORS.gold;
        ctx.fillText(label, W / 2, y + h + 16);
      } finally {
        ctx.restore();
      }
    }
  } catch {}
}

function canSend(state) {
  return !!(state && typeof state === 'object' && typeof state.send === 'function'
    && state.id != null && state.me && !state.me.dead);
}
function makeEl(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}
function onOpenClick() {
  try {
    const state = UI.cur;
    if (!canSend(state) || !UI.has || !UI.my) return;
    if (UI.my.flags & (FLAG_OPEN | FLAG_CLAIMED)) return;
    state.send({ f: ID, op: 'open' });
  } catch {}
}
function onCardClick(i) {
  try {
    const state = UI.cur;
    if (!canSend(state) || !UI.has || !UI.my) return;
    if (UI.my.flags & FLAG_CLAIMED) return;
    if (!(UI.my.flags & FLAG_OPEN)) return;
    if (!(i >= 0 && i < 3 && UI.offers[i])) return;
    state.send({ f: ID, op: 'pick', i });
  } catch {}
}
function ensureDom() {
  if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return null;
  if (UI.els && UI.els.root && UI.els.root.parentNode) return UI.els;
  const host = document.getElementById('hud') || document.body;
  if (!host) return null;
  let css = document.getElementById('feat-daily-draft-css');
  if (!css) {
    css = document.createElement('style');
    css.id = 'feat-daily-draft-css';
    css.textContent = CSS_TEXT;
    const head = document.head || document.documentElement || host;
    head.appendChild(css);
  }
  let root = document.getElementById('feat-daily-draft');
  if (!root) {
    root = document.createElement('div');
    root.id = 'feat-daily-draft';
    host.appendChild(root);
  }
  root.setAttribute('aria-live', 'polite');
  while (root.firstChild) root.removeChild(root.firstChild);
  const head = makeEl('div', 'feat-dd-head');
  const title = makeEl('span', 'feat-dd-title', TITLE);
  const hideBtn = makeEl('button', 'btn small', HIDE_LABEL);
  hideBtn.type = 'button';
  head.appendChild(title);
  head.appendChild(hideBtn);

  const body = makeEl('div', 'feat-dd-body');
  const dayLine = makeEl('div', 'feat-dd-day', `${DAY} -`);
  const hint = makeEl('div', 'feat-dd-hint', HINT);
  const cards = makeEl('div', 'feat-dd-cards');
  const cardEls = [];
  for (let i = 0; i < 3; i++) {
    const btn = makeEl('button', 'btn small feat-dd-card', `${i + 1}. -`);
    btn.type = 'button';
    btn.disabled = true;
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', () => onCardClick(i));
    cardEls.push(btn);
    cards.appendChild(btn);
  }
  const openBtn = makeEl('button', 'btn small', OPEN_LABEL);
  openBtn.type = 'button';
  openBtn.id = 'feat-dd-open';
  openBtn.disabled = true;
  openBtn.addEventListener('click', onOpenClick);
  const status = makeEl('div', 'feat-dd-status', NONE);
  const idleLine = makeEl('div', 'feat-dd-idle', IDLE);

  body.appendChild(dayLine);
  body.appendChild(hint);
  body.appendChild(cards);
  body.appendChild(openBtn);
  body.appendChild(status);
  body.appendChild(idleLine);
  root.appendChild(head);
  root.appendChild(body);

  hideBtn.addEventListener('click', () => {
    UI.open = !UI.open;
    hideBtn.textContent = UI.open ? HIDE_LABEL : SHOW_LABEL;
    body.hidden = !UI.open;
    UI.sig = '';
  });

  UI.els = { root, body, hideBtn, dayLine, cards: cardEls, openBtn, status, idleLine };
  UI.sig = '';
  return UI.els;
}
export function panel(state) {
  try {
    UI.cur = state && typeof state === 'object' ? state : null;
    const els = ensureDom();
    if (!els) return;
    const st = UI.cur;
    const usable = canSend(st);
    const claimed = isClaimed();
    const opened = isOpenRow();
    const flags = UI.my ? UI.my.flags : 0;
    const pick = UI.my ? UI.my.pick : -1;
    const sigFlags = UI.my ? UI.my.flags : -1;
    const offersKey = UI.offers.map(o => `${o.sp}:${o.name}`).join(',');
    const sig = `${UI.has ? 1 : 0}|${UI.day}|${offersKey}|${sigFlags}|${pick}|${UI.open ? 1 : 0}|${usable ? 1 : 0}`;
    if (sig === UI.sig) return;
    UI.sig = sig;

    els.hideBtn.textContent = UI.open ? HIDE_LABEL : SHOW_LABEL;
    els.body.hidden = !UI.open;
    els.dayLine.textContent = `${DAY} ${UI.day || '-'}`;

    for (let i = 0; i < 3; i++) {
      const offer = UI.offers[i] || null;
      const name = offer ? offer.name : '-';
      const picked = claimed && pick === i;
      const cardEnabled = usable && UI.has && !!UI.my && !!(flags & FLAG_OPEN)
        && !(flags & FLAG_CLAIMED) && !!offer;
      const btn = els.cards[i];
      btn.textContent = picked ? `${name} - CLAIMED` : `${i + 1}. ${name}`;
      btn.disabled = !cardEnabled;
      btn.setAttribute('aria-pressed', picked ? 'true' : 'false');
      btn.classList.toggle('selected', picked);
      btn.setAttribute('aria-label', offer ? `Pick ${name}` : `Card ${i + 1} unavailable`);
    }

    let openLabel = OPEN_LABEL;
    let openDisabled = true;
    if (claimed) {
      openLabel = CLAIMED_LABEL;
    } else if (opened) {
      openLabel = OPENED_LABEL;
    } else {
      openDisabled = !(usable && UI.has && !!UI.my);
    }
    els.openBtn.textContent = openLabel;
    els.openBtn.disabled = openDisabled;

    let statusText;
    if (!UI.has) statusText = NONE;
    else if (!usable) statusText = IDLE;
    else if (claimed) statusText = ST_CLAIMED;
    else if (opened) statusText = ST_CHOOSE;
    else statusText = ST_BEFORE;
    els.status.textContent = statusText;
    els.idleLine.textContent = IDLE;
    els.idleLine.hidden = UI.has;
  } catch {}
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
