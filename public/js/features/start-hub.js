import { COLORS } from '../tokens.js';

const MODE_KEY = 'startMode';
const ROOT_ID = 'feat-start-hub';
const CARDS_ID = 'feat-mode-cards';
const PLAY_ID = 'feat-play-now';
const STYLE_ID = 'feat-start-hub-css';
const DEFAULT_MODE = 'offlineBtn';

const MODES = Object.freeze([
  Object.freeze({ id: 'offlineBtn', title: 'Free-for-all', desc: 'offline vs bots', role: 'red', glyph: '●' }),
  Object.freeze({ id: 'brBtn', title: 'Battle Royale', desc: 'offline · last one standing', role: 'purple', glyph: '★' }),
  Object.freeze({ id: 'lanBtn', title: 'LAN Battle', desc: 'join this server', role: 'blue', glyph: '⇄' }),
  Object.freeze({ id: 'watchBtn', title: 'Watch', desc: 'spectate the LAN game', role: 'slate', glyph: '◉' }),
  Object.freeze({ id: 'dailyBtn', title: 'Daily challenge', desc: 'same seed for everyone today', role: 'gold', glyph: '☀' }),
  Object.freeze({ id: 'teamBtn', title: 'Team battle', desc: 'two sides, friendly fire off', role: 'green', glyph: '⚑' }),
]);

const MODE_IDS = Object.freeze(MODES.map(m => m.id));

const CSS = `
#feat-start-hub { display: flex; flex-direction: column; gap: var(--pk-sp-5); margin-bottom: var(--pk-sp-4); }
#feat-play-now { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--pk-sp-1); width: 100%; padding: 12px 14px; font-size: 16px; line-height: 1.15; border: var(--pk-bw-2) solid var(--pk-ink); border-radius: var(--pk-r-md); background: var(--pk-gold); color: var(--pk-ink); box-shadow: var(--pk-shadow-lip); }
#feat-play-now small { font-size: 11px; line-height: 1.2; opacity: 1; }
#feat-mode-cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.feat-mode-card { display: flex; align-items: stretch; min-width: 0; border: var(--pk-bw-2) solid var(--pk-trim); border-radius: var(--pk-r-md); background: var(--pk-surface); box-shadow: var(--pk-shadow-lip); }
.feat-mode-glyph { display: flex; align-items: center; justify-content: center; flex: 0 0 34px; width: 34px; font-size: 16px; background: var(--pk-paper); border-right: var(--pk-bw-2) solid var(--pk-trim); }
.feat-mode-card .btn { width: 100%; text-align: left; min-height: 44px; border: none; border-radius: 0; box-shadow: none; }
@media (max-width: 419px) { #feat-mode-cards { grid-template-columns: 1fr; } }
`;

let ready = false;
let currentMode = storedMode() || DEFAULT_MODE;

function isModeId(id) {
  return typeof id === 'string' && MODE_IDS.includes(id);
}

function metaFor(id) {
  for (const meta of MODES) {
    if (meta.id === id) return meta;
  }
  return MODES[0];
}

function roleColor(role) {
  let value = '';
  if (typeof role === 'string' && COLORS && typeof COLORS === 'object') {
    value = COLORS[role];
  }
  if (typeof value === 'string' && value.length > 0) return value;
  return 'var(--pk-trim)';
}

function storedMode() {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(MODE_KEY);
    return isModeId(raw) ? raw : null;
  } catch (err) {
    return null;
  }
}

function storeMode(id) {
  if (!isModeId(id)) return false;
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(MODE_KEY, id);
    return true;
  } catch (err) {
    return false;
  }
}

function firstText(btn) {
  if (!btn || !btn.childNodes) return '';
  for (let i = 0; i < btn.childNodes.length; i += 1) {
    const node = btn.childNodes[i];
    if (!node || node.nodeType !== 3) continue;
    const text = String(node.nodeValue || '').trim();
    if (text) return text;
  }
  return '';
}

function buttonDesc(btn) {
  if (!btn || typeof btn.querySelector !== 'function') return '';
  const small = btn.querySelector('small');
  if (!small) return '';
  return String(small.textContent || '').trim();
}

function modeTitle(doc, id) {
  const meta = metaFor(id);
  if (doc && typeof doc.getElementById === 'function') {
    const btn = doc.getElementById(id);
    const title = firstText(btn);
    if (title) return title;
  }
  if (meta && meta.title) return meta.title;
  return 'Free-for-all';
}

function findModeButton(doc, id) {
  if (!doc || !isModeId(id) || typeof doc.getElementById !== 'function') return null;
  const btn = doc.getElementById(id);
  if (!btn || typeof btn.click !== 'function') return null;
  return btn;
}

function ensureStyle(doc) {
  if (!doc) return;
  if (typeof doc.getElementById === 'function' && doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  const host = doc.head || doc.documentElement || doc.body;
  if (host && typeof host.appendChild === 'function') host.appendChild(style);
}

function refreshPlayLabel(doc, id) {
  if (!doc || typeof doc.getElementById !== 'function') return;
  const root = doc.getElementById(ROOT_ID);
  if (!root) return;
  let play = doc.getElementById(PLAY_ID);
  if (!play && typeof root.querySelector === 'function') {
    play = root.querySelector('.feat-play-now');
  }
  if (!play) return;
  let small = typeof play.querySelector === 'function' ? play.querySelector('small') : null;
  if (!small) {
    small = doc.createElement('small');
    play.appendChild(small);
  }
  const mode = isModeId(id) ? id : currentMode;
  const title = modeTitle(doc, mode);
  if (small.textContent !== title) small.textContent = title;
  play.setAttribute('aria-label', 'Play now: ' + title);
}

function launchRemembered(doc) {
  const remembered = storedMode();
  const id = remembered || (isModeId(currentMode) ? currentMode : DEFAULT_MODE);
  const btn = findModeButton(doc, id) || findModeButton(doc, DEFAULT_MODE);
  if (!btn) return;
  btn.click();
}

function handleCardsClick(ev, cards) {
  if (!ev || !ev.target) return;
  const target = ev.target;
  if (typeof target.closest !== 'function') return;
  const card = target.closest('.feat-mode-card');
  if (!card) return;
  if (!cards || typeof cards.contains !== 'function' || !cards.contains(card)) return;
  const id = card.getAttribute('data-mode-btn');
  if (!isModeId(id)) return;
  currentMode = id;
  storeMode(id);
  const doc = cards.ownerDocument || (typeof document !== 'undefined' ? document : null);
  refreshPlayLabel(doc, id);
}

function bindCards(doc, root) {
  if (!doc || !root) return;
  if (root.getAttribute('data-feat-bound') === '1') return;
  let cards = doc.getElementById(CARDS_ID);
  if (!cards && typeof root.querySelector === 'function') {
    cards = root.querySelector('#' + CARDS_ID);
  }
  if (!cards || typeof cards.addEventListener !== 'function') return;
  cards.addEventListener('click', ev => handleCardsClick(ev, cards), true);
  root.setAttribute('data-feat-bound', '1');
}

function buildGlyph(doc, meta) {
  const glyph = doc.createElement('span');
  glyph.className = 'feat-mode-glyph';
  glyph.setAttribute('aria-hidden', 'true');
  glyph.textContent = meta.glyph;
  glyph.style.color = roleColor(meta.role);
  return glyph;
}

function buildCard(doc, meta) {
  const btn = findModeButton(doc, meta.id);
  if (!btn) return null;
  const title = firstText(btn) || meta.title;
  const desc = buttonDesc(btn) || meta.desc;
  const card = doc.createElement('div');
  card.className = 'feat-mode-card';
  card.setAttribute('data-mode-btn', meta.id);
  card.setAttribute('role', 'group');
  card.setAttribute('aria-label', desc ? title + ': ' + desc : title);
  card.appendChild(buildGlyph(doc, meta));
  card.appendChild(btn);
  return card;
}

function populateCards(doc, cards) {
  let count = 0;
  for (const meta of MODES) {
    const card = buildCard(doc, meta);
    if (!card) continue;
    cards.appendChild(card);
    count += 1;
  }
  return count;
}

function buildPlayButton(doc) {
  const play = doc.createElement('button');
  play.type = 'button';
  play.id = PLAY_ID;
  play.className = 'btn primary feat-play-now';
  const label = doc.createTextNode('PLAY NOW');
  const small = doc.createElement('small');
  small.textContent = modeTitle(doc, currentMode);
  play.appendChild(label);
  play.appendChild(small);
  play.setAttribute('aria-label', 'Play now: ' + small.textContent);
  play.addEventListener('click', () => launchRemembered(play.ownerDocument || doc));
  return play;
}

function configureActions(actions) {
  if (!actions) return;
  if (actions.style) actions.style.display = 'none';
  if (typeof actions.setAttribute === 'function') {
    actions.setAttribute('aria-hidden', 'true');
  }
  if (actions.children && actions.children.length === 0) {
    actions.setAttribute('data-feat-emptied', '1');
  }
}

function createRoot(doc, menu, actions) {
  ensureStyle(doc);
  const root = doc.createElement('div');
  root.id = ROOT_ID;
  root.className = 'feat-start-hub';
  const play = buildPlayButton(doc);
  const cards = doc.createElement('div');
  cards.id = CARDS_ID;
  cards.setAttribute('role', 'group');
  cards.setAttribute('aria-label', 'Game modes');
  const moved = populateCards(doc, cards);
  root.appendChild(play);
  root.appendChild(cards);
  const parent = actions.parentNode || menu;
  if (parent && typeof parent.insertBefore === 'function') {
    parent.insertBefore(root, actions);
  } else if (menu && typeof menu.appendChild === 'function') {
    menu.appendChild(root);
  }
  configureActions(actions);
  bindCards(doc, root);
  refreshPlayLabel(doc, currentMode);
  return { root, moved };
}

export function initMenu() {
  try {
    if (typeof document === 'undefined') return null;
    const doc = document;
    const menu = doc.getElementById('menu');
    if (!menu) return null;
    if (menu.hidden === true) return null;
    const existing = doc.getElementById(ROOT_ID);
    if (existing) {
      ready = true;
      const stored = storedMode();
      if (stored && stored !== currentMode) currentMode = stored;
      bindCards(doc, existing);
      refreshPlayLabel(doc, currentMode);
      return existing;
    }
    const actions = typeof menu.querySelector === 'function' ? menu.querySelector('.actions3') : null;
    if (!actions) return null;
    const built = createRoot(doc, menu, actions);
    ready = true;
    return built ? built.root : null;
  } catch (err) {
    return null;
  }
}

export function panel(state) {
  try {
    void state;
    if (typeof document === 'undefined') return;
    const doc = document;
    const menu = doc.getElementById('menu');
    if (!menu || menu.hidden === true) return;
    const root = doc.getElementById(ROOT_ID);
    if (!root) {
      initMenu();
      return;
    }
    if (!ready) ready = true;
    const stored = storedMode();
    if (stored && stored !== currentMode) {
      currentMode = stored;
      refreshPlayLabel(doc, currentMode);
      return;
    }
    const play = doc.getElementById(PLAY_ID);
    const small = play && typeof play.querySelector === 'function' ? play.querySelector('small') : null;
    const expected = modeTitle(doc, currentMode);
    if (small && small.textContent !== expected) small.textContent = expected;
    bindCards(doc, root);
  } catch (err) {
    void err;
  }
}

if (typeof document !== 'undefined') {
  initMenu();
}

export default { id: 'start-hub', on: true, panel };
