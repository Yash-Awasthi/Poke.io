// Documented key map overlay (requirement U2).
// F1, ? (Shift+Slash) or the KEYS buttons open a modal key map grouped into
// Movement, Combat, Catching, Panels and Activities. Plain letters, '/' and
// Escape outside the open map are never intercepted.

const ID = 'keymap-help';
const BOUND = new WeakSet();
const TEXT_TAGS = { INPUT: true, SELECT: true, TEXTAREA: true };
const UI = { open: false, opener: null, lastState: null };

const KEY_SECTIONS = Object.freeze([
  { title: 'Movement', rows: [
    ['Mouse / WASD / Gamepad / Touch', 'Move'],
    ['F', 'Toggle mouse steering and WASD movement'],
    ['Space', 'Respawn when knocked out'],
  ] },
  { title: 'Combat', rows: [
    ['1 – 4', 'Use move 1 to 4'],
    ['Click / Right-click / Space / E', 'Attack'],
    ['Q', 'Dodge'],
    ['R', 'Swap party member'],
    ['5 – 0', 'Upgrade stats'],
    ['Shift + 1 – 4', 'Learn a move (when prompted)'],
    ['X', 'Skip learning a move'],
  ] },
  { title: 'Catching', rows: [
    ['Hold C + Attack', 'Duel a wild Pokémon; win the duel to catch it'],
    ['Gamepad LB / Touch CATCH + Attack', 'Hold with an attack to duel and catch'],
  ] },
  { title: 'Panels', rows: [
    ['I', 'Info panel'],
    ['G', 'Challenge a gym leader or the Pokémon League'],
    ['J', 'Journey'],
    ['O', 'World map (click a visited town to Fly)'],
    ['P', 'Photo with seed and score stamp'],
    ['M', 'Mute or unmute sound'],
    ['Enter', 'Open chat (LAN)'],
    ['Esc', 'Close dialogs and options'],
    ['F1 / ?', 'Open or close this key map'],
  ] },
  { title: 'Activities', rows: [
    ['Context keys', 'Only act when their activity, station or NPC is nearby'],
    ['T / Shift + T', 'Race / circuit race'],
    ['L', 'Fishing / relic trade / defend base'],
    ['K', 'Contest / relic hint / travel'],
    ['Z', 'Bracket / base play / invite'],
    ['E', 'Co-op expedition'],
    ['Q', 'Raid'],
    ['V', 'Trade with a nearby trainer'],
    ['U', 'Social duel'],
    ['Y', 'Team'],
    ['H', 'Host a tournament'],
    ['N', 'Host a survey'],
    ['B', 'Base auto'],
    ['G', 'Gift an egg (when no gym prompt)'],
  ] },
]);

const CSS_TEXT = [
  '#feat-keymap{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:var(--pk-sp-4,8px);background:var(--pk-scrim);}',
  '#feat-keymap[hidden]{display:none;}',
  '#feat-keymap .feat-keymap-box{box-sizing:border-box;width:100%;max-width:min(680px,92vw);max-height:min(80vh,640px);overflow:auto;display:flex;flex-direction:column;gap:var(--pk-sp-6,12px);padding:var(--pk-sp-8,16px);background:var(--pk-paper);color:var(--pk-ink);border:var(--pk-bw-2) solid var(--pk-ink);border-radius:var(--pk-r-md);box-shadow:var(--pk-shadow-lip);}',
  '#feat-keymap .feat-keymap-top{display:flex;align-items:center;justify-content:space-between;gap:var(--pk-sp-6,12px);flex-wrap:wrap;}',
  '#feat-keymap #feat-keymap-title{margin:0;font-size:1.15rem;line-height:1.2;}',
  '#feat-keymap #feat-keymap-body{columns:2;column-gap:var(--pk-sp-10,20px);}',
  '#feat-keymap section{break-inside:avoid;margin:0 0 var(--pk-sp-6,12px);}',
  '#feat-keymap section h3{margin:0 0 var(--pk-sp-2,4px);font-size:.85rem;letter-spacing:.06em;text-transform:uppercase;color:var(--pk-muted);}',
  '#feat-keymap section dl{display:grid;grid-template-columns:minmax(0,auto) minmax(0,1fr);gap:var(--pk-sp-2,4px) var(--pk-sp-4,8px);margin:0;align-items:baseline;}',
  '#feat-keymap section dt{margin:0;} #feat-keymap section dd{margin:0;color:var(--pk-ink);}',
  '#feat-keymap .feat-keymap-kbd{display:inline-block;padding:1px var(--pk-sp-2,4px);background:var(--pk-surface);border:1px solid var(--pk-trim);border-radius:var(--pk-r-md);font-weight:700;color:var(--pk-ink);white-space:nowrap;}',
  '#feat-keymap .feat-keymap-foot{color:var(--pk-muted);font-size:.8rem;line-height:1.35;}',
  '#feat-keymap button:focus-visible,#feat-keymap-open-menu:focus-visible,#feat-keymap-open-hud:focus-visible{outline:var(--pk-bw-2) solid var(--pk-ink);outline-offset:2px;}',
  '@media (max-width:560px),(max-height:480px){#feat-keymap #feat-keymap-body{columns:1;}#feat-keymap .feat-keymap-box{padding:var(--pk-sp-6,12px);}}',
].join('\n');

function hasDom() {
  return typeof document !== 'undefined' && !!document && typeof document.createElement === 'function';
}

function byId(id) {
  if (!hasDom() || typeof document.getElementById !== 'function') return null;
  try { return document.getElementById(id); } catch { return null; }
}

function safe(fn) {
  try { return fn(); } catch { return null; }
}

function bodyEl() {
  try { return document.body || null; } catch { return null; }
}

function activeEl() {
  if (!hasDom()) return null;
  try { return document.activeElement; } catch { return null; }
}

function focusEl(el) {
  if (!el || typeof el.focus !== 'function') return false;
  try { el.focus({ preventScroll: true }); } catch { try { el.focus(); } catch { return false; } }
  const now = activeEl();
  // A minimal or fake document may not track activeElement at all.
  return now === undefined || now === null || now === el;
}

function blurActive() {
  const el = activeEl();
  if (el && typeof el.blur === 'function') { try { el.blur(); } catch { /* ignore */ } }
}

function isUsableTarget(el) {
  if (!el || typeof el.focus !== 'function' || el.isConnected === false || el.hidden || el.disabled) return false;
  try { return !(typeof el.closest === 'function' && el.closest('[hidden]')); } catch { return true; }
}

function isEditable(el) {
  if (!el) return false;
  if (el.id === 'chatIn' || el.isContentEditable === true) return true;
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (TEXT_TAGS[tag]) return true;
  try { return !!(typeof el.closest === 'function' && el.closest('input, select, textarea, [contenteditable="true"]')); } catch { return false; }
}

function ensureStyle() {
  const existing = byId('feat-keymap-css');
  if (existing) return existing;
  if (!hasDom()) return null;
  let style = null;
  try { style = document.createElement('style'); } catch { return null; }
  if (!style) return null;
  style.id = 'feat-keymap-css'; style.textContent = CSS_TEXT;
  let host = null;
  try { host = document.head || bodyEl(); } catch { host = bodyEl(); }
  if (!host || typeof host.appendChild !== 'function') return null;
  host.appendChild(style);
  return style;
}

function makeTriggerButton(id, cls, label) {
  if (!hasDom()) return null;
  let btn = null;
  try { btn = document.createElement('button'); } catch { return null; }
  if (!btn) return null;
  btn.type = 'button'; btn.id = id; btn.className = cls;
  if (typeof btn.setAttribute === 'function') btn.setAttribute('aria-haspopup', 'dialog');
  btn.textContent = label;
  return btn;
}

function bindOpen(btn) {
  if (!btn || typeof btn.addEventListener !== 'function') return false;
  try {
    if (BOUND.has(btn)) return true;
    BOUND.add(btn);
  } catch { /* untracked element: bind anyway */ }
  btn.addEventListener('click', ev => {
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    openKeymap();
  });
  return true;
}

function ensureMenuButton() {
  const existing = byId('feat-keymap-open-menu');
  if (existing) { bindOpen(existing); return existing; }
  const settings = byId('menuSettingsBtn');
  if (!settings) return null;
  let host = null;
  try { host = typeof settings.closest === 'function' ? settings.closest('span') : null; } catch { host = null; }
  if (!host) host = settings.parentElement || settings.parentNode || null;
  if (!host || typeof host.appendChild !== 'function') return null;
  const btn = makeTriggerButton('feat-keymap-open-menu', 'btn small', 'KEYS (F1)');
  if (!btn) return null;
  host.appendChild(btn);
  bindOpen(btn);
  return btn;
}

function ensureHudButton() {
  const existing = byId('feat-keymap-open-hud');
  if (existing) { bindOpen(existing); return existing; }
  return null;
}

function buildSections() {
  let frag = null;
  try { frag = document.createDocumentFragment(); } catch { return null; }
  for (const section of KEY_SECTIONS) {
    const wrap = document.createElement('section');
    const head = document.createElement('h3');
    head.textContent = section.title;
    const list = document.createElement('dl');
    for (const row of section.rows) {
      const dt = document.createElement('dt');
      const kbd = document.createElement('span');
      kbd.className = 'feat-keymap-kbd'; kbd.textContent = row[0];
      dt.appendChild(kbd);
      const dd = document.createElement('dd'); dd.textContent = row[1];
      list.appendChild(dt); list.appendChild(dd);
    }
    wrap.appendChild(head); wrap.appendChild(list); frag.appendChild(wrap);
  }
  return frag;
}

function buildDialog() {
  const dlg = document.createElement('div');
  dlg.id = 'feat-keymap';
  if (typeof dlg.setAttribute === 'function') {
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-labelledby', 'feat-keymap-title');
  }
  dlg.hidden = true;
  const box = document.createElement('div'); box.className = 'feat-keymap-box';
  const top = document.createElement('div'); top.className = 'feat-keymap-top';
  const title = document.createElement('h2'); title.id = 'feat-keymap-title'; title.textContent = 'Key map';
  const close = document.createElement('button');
  close.type = 'button'; close.id = 'feat-keymap-close'; close.className = 'btn small'; close.textContent = 'CLOSE (Esc)';
  close.addEventListener('click', ev => {
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    closeKeymap();
  });
  top.appendChild(title); top.appendChild(close);
  const body = document.createElement('div'); body.id = 'feat-keymap-body';
  const sections = buildSections();
  if (sections) body.appendChild(sections);
  const foot = document.createElement('div'); foot.className = 'feat-keymap-foot';
  foot.textContent = 'Click, tap, gamepad and all listed keys work together; F1 or ? opens this map.';
  box.appendChild(top); box.appendChild(body); box.appendChild(foot); dlg.appendChild(box);
  // Clicking the dimmed backdrop (not the box) dismisses the map.
  dlg.addEventListener('click', ev => { if (ev && ev.target === dlg) closeKeymap(); });
  return dlg;
}

function ensureDialog() {
  let dlg = byId('feat-keymap');
  if (dlg) {
    // Re-attach if the dialog node was detached by a page rebuild.
    if (dlg.isConnected === false) {
      try { const body = bodyEl(); if (body && typeof body.appendChild === 'function') body.appendChild(dlg); } catch { /* ignore */ }
    }
    return dlg;
  }
  if (!hasDom()) return null;
  const body = bodyEl();
  if (!body || typeof body.appendChild !== 'function') return null;
  try { dlg = buildDialog(); } catch { return null; }
  if (!dlg) return null;
  body.appendChild(dlg);
  return dlg;
}

function dialogBox(dlg) {
  if (!dlg) return null;
  try { if (typeof dlg.querySelector === 'function') { const box = dlg.querySelector('.feat-keymap-box'); if (box) return box; } } catch { /* fall through */ }
  return dlg.firstElementChild || dlg.firstChild || null;
}

function initTriggers() {
  if (!hasDom()) return false;
  const body = bodyEl();
  if (!body || typeof body.appendChild !== 'function') return false;
  safe(ensureMenuButton);
  safe(ensureHudButton);
  return true;
}

function initKeymap() {
  if (!hasDom()) return false;
  const body = bodyEl();
  if (!body || typeof body.appendChild !== 'function') return false;
  safe(ensureStyle);
  safe(ensureMenuButton);
  safe(ensureHudButton);
  safe(ensureDialog);
  return true;
}

function openKeymap() {
  try {
    if (!hasDom()) return false;
    if (UI.open) return true;
    const body = bodyEl();
    if (!body || typeof body.appendChild !== 'function') return false;
    initKeymap();
    const dlg = ensureDialog();
    if (!dlg) return false;
    const active = activeEl();
    UI.opener = active || null;
    dlg.hidden = false;
    UI.open = true;
    if (focusEl(byId('feat-keymap-close'))) return true;
    const box = dialogBox(dlg);
    if (box) {
      try { box.tabIndex = -1; } catch { if (typeof box.setAttribute === 'function') box.setAttribute('tabindex', '-1'); }
      focusEl(box);
    }
    return true;
  } catch {
    return false;
  }
}

function closeKeymap() {
  try {
    if (!hasDom()) { UI.open = false; UI.opener = null; return false; }
    const dlg = byId('feat-keymap');
    if (dlg) dlg.hidden = true;
    UI.open = false;
    const opener = UI.opener;
    UI.opener = null;
    if (isUsableTarget(opener) && focusEl(opener)) return true;
    blurActive();
    return true;
  } catch {
    UI.open = false; UI.opener = null;
    return false;
  }
}

function isF1(ev) { return ev.code === 'F1' || ev.key === 'F1'; }
function isEscape(ev) { return ev.key === 'Escape' || ev.key === 'Esc' || ev.code === 'Escape'; }
function isQuestion(ev) { return ev.key === '?' || (ev.code === 'Slash' && ev.shiftKey === true); }

function handleKey(ev) {
  if (!ev || !hasDom()) return false;
  // Leave browser and OS chords alone; Shift stays free for '?'.
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return false;
  if (UI.open) {
    if (isEscape(ev) || isF1(ev)) {
      if (ev.repeat) return true; // holding F1 must not toggle it closed again
      closeKeymap();
      return true;
    }
    // Tab, arrows and other keys pass through for the focus trap and page.
    return false;
  }
  if (isEditable(activeEl()) || isEditable(ev.target)) return false;
  if (isF1(ev)) return ev.repeat ? false : openKeymap() === true;
  if (isQuestion(ev)) return ev.repeat ? false : openKeymap() === true;
  return false;
}

function keys(state, ev) {
  try { return handleKey(ev) === true; } catch { return false; }
}

function panel(state) {
  UI.lastState = state || null;
  try {
    if (!hasDom()) return;
    safe(ensureStyle);
    safe(ensureMenuButton);
    safe(ensureHudButton);
    if (UI.open && !byId('feat-keymap')) {
      const fresh = ensureDialog();
      if (fresh) fresh.hidden = false;
    }
  } catch {
    // DOM retry is best effort and must never disable the feature.
  }
}

try {
  // Keep boot light: only add the trigger button now; the stylesheet is injected
  // on the first panel cycle and the ~40-row dialog is mounted lazily on open.
  initTriggers();
} catch {
  // Top-level init is guarded; hooks retry it from panel().
}

export default { id: ID, on: true, keys, panel };
