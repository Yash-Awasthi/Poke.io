// Daily modifiers client feature (panel part): compact HUD panel with modifiers, goal bar and accept button.
import { ID, STYLE_ID, PANEL_ID, ACCEPT_ID, TOGGLE_ID, TEXT, CSS, UI, fmtNum, modsFor, goalLabel, goalPercent, localInfo } from './state.js';

function make(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}

function installCss() {
  let style = document.getElementById(STYLE_ID);
  if (!style) {
    style = document.createElement('style');
    style.id = STYLE_ID;
    const host = document.head || document.documentElement || document.body;
    if (host) host.appendChild(style);
  }
  style.textContent = CSS;
  return style;
}

function applyOpen() {
  const els = UI.els;
  if (!els) return;
  els.body.hidden = !UI.open;
  els.toggle.textContent = UI.open ? TEXT.hide : TEXT.show;
  els.toggle.setAttribute('aria-expanded', UI.open ? 'true' : 'false');
}

function onAcceptClick() {
  const s = UI.lastState;
  if (!s || typeof s.send !== 'function') return;
  if (!Number.isInteger(s.id)) return;
  if (!s.me || s.me.dead || s.me.mode === 'br') return;
  if (!UI.hasFrag) return;
  if (UI.my && (UI.my.st === 1 || UI.my.st === 2)) return;
  s.send({ f: ID, op: 'accept' });
}

function ensureDom() {
  if (UI.els) return UI.els;
  if (typeof document === 'undefined' || !document.createElement) return null;
  installCss();
  const old = document.getElementById(PANEL_ID);
  if (old && old.parentNode) old.parentNode.removeChild(old);
  const root = make('div');
  root.id = PANEL_ID;
  root.setAttribute('aria-live', 'polite');
  Object.assign(root.style, { position: 'fixed', right: '8px', bottom: '96px', maxWidth: '260px', pointerEvents: 'auto', zIndex: '45' });
  const head = make('div', 'feat-dm-head');
  const title = make('span', 'feat-dm-title', TEXT.title);
  const toggle = make('button', 'feat-dm-toggle', TEXT.hide);
  toggle.type = 'button';
  toggle.id = TOGGLE_ID;
  head.appendChild(title);
  head.appendChild(toggle);
  const body = make('div', 'feat-dm-body');
  const day = make('div', 'feat-dm-day', TEXT.noDay);
  const status = make('div', 'feat-dm-status', TEXT.missing);
  const mods = make('ul', 'feat-dm-mods');
  const goal = make('div', 'feat-dm-goal', '');
  const bar = make('div', 'feat-dm-bar');
  const fill = make('div', 'feat-dm-fill');
  bar.appendChild(fill);
  const rules = make('div', 'feat-dm-rules', TEXT.rules);
  const roster = make('div', 'feat-dm-roster', '');
  const accept = make('button', 'btn small', TEXT.accept);
  accept.type = 'button';
  accept.id = ACCEPT_ID;
  accept.disabled = true;
  for (const el of [day, status, mods, goal, bar, rules, roster, accept]) body.appendChild(el);
  root.appendChild(head);
  root.appendChild(body);
  const host = document.getElementById('hud') || document.body;
  if (!host) return null;
  host.appendChild(root);
  head.addEventListener('click', () => {
    UI.open = !UI.open;
    applyOpen();
  });
  accept.addEventListener('click', onAcceptClick);
  UI.els = { root, head, toggle, body, day, status, mods, goal, bar, fill, rules, roster, accept };
  UI.sig = '';
  applyOpen();
  return UI.els;
}

function rebuildMods(ul, list) {
  while (ul.firstChild) ul.removeChild(ul.firstChild);
  for (let i = 0; i < list.length; i++) {
    ul.appendChild(make('li', 'feat-dm-mod', `${list[i].label} - ${list[i].effect}`));
  }
  ul.hidden = list.length === 0;
}

export function panel(state) {
  UI.lastState = state || null;
  if (typeof document === 'undefined' || !document.createElement) return;
  const els = ensureDom();
  if (!els) return;
  const s = state && typeof state === 'object' ? state : null;
  const me = s ? s.me : null;
  const info = localInfo(s);
  const my = UI.my;
  const rows = UI.rows;
  const missingFrag = !UI.hasFrag;
  const spectator = !s || !Number.isInteger(s.id) || !me || !!me.spec;
  let done = 0;
  let active = 0;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].st === 2) done++;
    else if (rows[i].st === 1) active++;
  }
  const dayShown = my && Number.isInteger(my.day) && my.day > 0 ? my.day : UI.lastDay;
  const dayText = dayShown > 0 ? `Day ${dayShown}` : TEXT.noDay;
  const statusText = missingFrag ? TEXT.missing : spectator ? TEXT.spectate : my && my.st === 2 ? TEXT.doneStatus : `${info.name} - ${my && my.st === 1 ? TEXT.active : TEXT.idleStatus}`;
  const showRow = !missingFrag && !spectator && !!my;
  const modList = showRow ? modsFor(my.mask) : [];
  const modsKey = modList.map(m => `${m.i}:${m.label}:${m.effect}`).join(';');
  const goalText = showRow ? `${goalLabel(my.k)} ${fmtNum(my.have)}/${fmtNum(my.need)}` : '';
  const percent = showRow ? goalPercent(my) : 0;
  const rulesShown = missingFrag || spectator;
  const rosterText = !missingFrag && rows.length > 1 ? `Trainers: ${active} active, ${done} done` : '';
  const btnLabel = my && my.st === 1 ? TEXT.active : my && my.st === 2 ? TEXT.done : TEXT.accept;
  const disabled =
    !s || typeof s.send !== 'function' || !Number.isInteger(s.id) || !me || !!me.dead || info.dead || me.mode === 'br' || !!me.spec || missingFrag || !!(my && (my.st === 1 || my.st === 2));
  const sig = [dayText, statusText, modsKey, goalText, percent, btnLabel, disabled ? 1 : 0, rulesShown ? 1 : 0, rosterText].join('|');
  if (sig === UI.sig) return;
  UI.sig = sig;
  els.day.textContent = dayText;
  els.status.textContent = statusText;
  rebuildMods(els.mods, modList);
  els.goal.hidden = !goalText;
  els.goal.textContent = goalText;
  els.bar.hidden = !goalText;
  els.fill.style.width = `${percent}%`;
  els.rules.hidden = !rulesShown;
  els.roster.hidden = !rosterText;
  els.roster.textContent = rosterText;
  els.accept.textContent = btnLabel;
  els.accept.disabled = disabled;
}
