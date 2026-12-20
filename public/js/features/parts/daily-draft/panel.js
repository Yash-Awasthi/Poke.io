// Daily Draft client feature (panel part): DOM panel with three cards, hide toggle and open/claim sends.
import {
  ID,
  TITLE,
  HINT,
  DAY,
  NONE,
  IDLE,
  FLAG_OPEN,
  FLAG_CLAIMED,
  HIDE_LABEL,
  SHOW_LABEL,
  OPEN_LABEL,
  OPENED_LABEL,
  CLAIMED_LABEL,
  ST_CLAIMED,
  ST_CHOOSE,
  ST_BEFORE,
  CSS_TEXT,
  UI,
  isClaimed,
  isOpenRow,
  canSend,
} from './state.js';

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
      const cardEnabled = usable && UI.has && !!UI.my && !!(flags & FLAG_OPEN) && !(flags & FLAG_CLAIMED) && !!offer;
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
