// Daily modifiers client feature: HUD contract strip and compact HUD panel with the accept trigger.
import { COLORS } from '../tokens.js';

const ID = 'daily-modifiers';
const STYLE_ID = 'feat-daily-modifiers-css';
const PANEL_ID = 'feat-daily-modifiers';
const ACCEPT_ID = 'feat-dm-accept';
const TOGGLE_ID = 'feat-dm-toggle';
const MAX_ROWS = 16;
const FLASH_MS = 1400;
const STRIP_MAX_W = 420;
const STRIP_PAD = 24;
const STRIP_H = 30;
const STRIP_Y = 10;
const MIN_W = 240;
const MIN_H = 160;
const BAR_H = 4;
const FONT_PX = 8;

const MOD_LABELS = Object.freeze(['Scavenger', 'Hunter', 'Trail Bond', 'Field Ration', 'Light Step', 'Scholar']);
const MOD_INITIALS = Object.freeze(['S', 'H', 'TB', 'FR', 'LS', 'Sc']);
const MOD_EFFECTS = Object.freeze(['Orb +EXP', 'Wild KO +EXP', '4th pickup +1 bond', 'Calm regen', 'Dodge CD x0.85', 'Level +1 bond']);
const GOAL_LABELS = Object.freeze(['Knock out 4 wild Pokemon', 'Pick up 8 orbs', 'Walk 1200 px']);
const GOAL_SHORT = Object.freeze(['4 wild KOs', '8 orbs', '1200 px']);

const TEXT = Object.freeze({
  title: 'Daily Modifiers', accept: 'Accept daily contract', active: 'Contract active', done: 'Completed today',
  hide: 'Hide', show: 'Show', readyStrip: 'DAILY READY - open panel', doneStrip: 'DAILY CONTRACT DONE',
  complete: 'CONTRACT COMPLETE', rules: 'Daily contract: 3 modifiers, 1 goal, resets at UTC midnight.',
  missing: 'No contract data yet', spectate: 'Spectating', doneStatus: 'Daily contract complete today',
  idleStatus: 'Ready to accept', noDay: 'Day -',
});

const CSS = `
#${PANEL_ID}{box-sizing:border-box;font-family:var(--pk-font);font-size:var(--pk-text);line-height:var(--pk-leading);color:var(--pk-ink);background:var(--pk-surface);border:var(--pk-bw-2) solid var(--pk-trim);border-radius:var(--pk-r-md);box-shadow:var(--pk-shadow-lip);padding:var(--pk-sp-4);pointer-events:auto}
#${PANEL_ID} .feat-dm-head{display:flex;justify-content:space-between;align-items:center;gap:var(--pk-sp-2);cursor:pointer}
#${PANEL_ID} .feat-dm-title{color:var(--pk-ink);font-size:var(--pk-text-lg)}
#${PANEL_ID} .feat-dm-toggle{font:inherit;color:var(--pk-ink);background:var(--pk-paper);border:var(--pk-bw-2) solid var(--pk-trim);border-radius:var(--pk-r-md);padding:var(--pk-sp-1) var(--pk-sp-2);cursor:pointer}
#${PANEL_ID} .feat-dm-body{display:grid;gap:var(--pk-sp-2);margin-top:var(--pk-sp-3)}
#${PANEL_ID} [hidden]{display:none!important}
#${PANEL_ID} .feat-dm-day,#${PANEL_ID} .feat-dm-status{color:var(--pk-ink)}
#${PANEL_ID} .feat-dm-mods{list-style:none;margin:0;padding:0;display:grid;gap:var(--pk-sp-1)}
#${PANEL_ID} .feat-dm-mods li{color:var(--pk-ink)}
#${PANEL_ID} .feat-dm-eff{color:var(--pk-trim)}
#${PANEL_ID} .feat-dm-bar{height:var(--pk-sp-3);background:var(--pk-paper);border:var(--pk-bw-2) solid var(--pk-trim);border-radius:var(--pk-r-md);overflow:hidden}
#${PANEL_ID} .feat-dm-fill{height:100%;width:0%;background:var(--pk-gold);transition:width var(--pk-dur-bar) linear}
#${PANEL_ID} .feat-dm-rules,#${PANEL_ID} .feat-dm-roster{color:var(--pk-ink);opacity:.8}
@media (prefers-reduced-motion:reduce){#${PANEL_ID},#${PANEL_ID} *{animation:none!important;transition:none!important}}
`;

const UI = { my: null, rows: [], prevSt: 0, flashAt: -1e9, open: true, els: null, sig: '', lastState: null, lastDay: 0, hasFrag: false };

function finite(v, fallback = 0) { return typeof v === 'number' && Number.isFinite(v) ? v : fallback; }
function clamp01(v) { return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0; }
function fmtNum(v) { const n = finite(v, 0); return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10); }

function readRows(frag) {
  const out = [];
  if (!frag || !Array.isArray(frag.r)) return out;
  const list = frag.r;
  const n = Math.min(list.length, MAX_ROWS);
  for (let i = 0; i < n; i++) {
    const row = list[i];
    if (!Array.isArray(row) || row.length < 7) continue;
    const pid = row[0];
    if (!Number.isInteger(pid)) continue;
    const st = row[2] === 1 || row[2] === 2 ? row[2] : 0;
    const k = row[4] === 1 || row[4] === 2 ? row[4] : 0;
    const mask = Number.isInteger(row[3]) && row[3] > 0 ? row[3] : 0;
    const day = Number.isInteger(row[1]) && row[1] >= 0 ? row[1] : 0;
    out.push({ pid, day, st, mask, k, need: Math.max(0, finite(row[5], 0)), have: Math.max(0, finite(row[6], 0)) });
  }
  return out;
}

function myRow(rows, id) {
  if (!Number.isInteger(id)) return null;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.pid === id) return { day: r.day, st: r.st, mask: r.mask, k: r.k, need: r.need, have: r.have };
  }
  return null;
}

function modsFor(mask) {
  const out = [];
  const m = Number.isInteger(mask) ? mask : 0;
  for (let i = 0; i < MOD_LABELS.length; i++) {
    if ((m & (1 << i)) !== 0) out.push({ i, label: MOD_LABELS[i], effect: MOD_EFFECTS[i] });
  }
  return out;
}

function initialsFor(mask) {
  const m = Number.isInteger(mask) ? mask : 0;
  const parts = [];
  for (let i = 0; i < MOD_INITIALS.length; i++) if (m & (1 << i)) parts.push(MOD_INITIALS[i]);
  return parts.length ? parts.join(' + ') : '--';
}

function goalLabel(k) { return GOAL_LABELS[k] || 'Daily goal'; }
function goalShort(k) { return GOAL_SHORT[k] || 'Goal'; }

function goalPercent(row) {
  if (!row) return 0;
  if (row.st === 2) return 100;
  return row.need > 0 ? Math.round(clamp01(row.have / row.need) * 100) : 0;
}

export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  const bag = f || state.f || {};
  const frag = bag && typeof bag === 'object' ? bag[ID] : null;
  const rows = readRows(frag);
  const own = myRow(rows, state.id);
  UI.rows = rows;
  UI.my = own;
  UI.hasFrag = !!(frag && typeof frag === 'object' && Array.isArray(frag.r));
  const st = own ? own.st : 0;
  const now = finite(state.now, 0);
  if (UI.prevSt === 1 && st === 2) UI.flashAt = now;
  UI.prevSt = st;
  if (own && Number.isInteger(own.day) && own.day > 0) UI.lastDay = own.day;
  else for (let i = 0; i < rows.length; i++) if (rows[i].day > UI.lastDay) UI.lastDay = rows[i].day;
}

function hudText() {
  const my = UI.my;
  if (!my) return '';
  if (my.st === 1) return `DAILY ${initialsFor(my.mask)}  ${goalShort(my.k)} ${fmtNum(my.have)}/${fmtNum(my.need)}`;
  if (my.st === 2) return TEXT.doneStrip;
  return TEXT.readyStrip;
}

function textWidth(ctx, text, fallbackPx) {
  try {
    const m = typeof ctx.measureText === 'function' ? ctx.measureText(text) : null;
    if (m && Number.isFinite(m.width)) return m.width;
  } catch {}
  return text.length * fallbackPx;
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

export function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me || !state.snap || !UI.my) return;
  const W = Number.isFinite(state.W) ? state.W : (ctx.canvas && ctx.canvas.width) || 0;
  const H = Number.isFinite(state.H) ? state.H : (ctx.canvas && ctx.canvas.height) || 0;
  if (W < MIN_W || H < MIN_H) return;
  const my = UI.my;
  const label = hudText();
  if (!label) return;
  const w = Math.min(STRIP_MAX_W, W - STRIP_PAD);
  if (w <= 0) return;
  const x = Math.round((W - w) / 2);
  const y = STRIP_Y;
  const h = STRIP_H;
  const cx = x + w / 2;
  const now = finite(state.now, 0);
  const age = now - UI.flashAt;
  const flashing = age >= 0 && age < FLASH_MS;
  ctx.save();
  try {
    roundRect(ctx, x, y, w, h, 6);
    ctx.fillStyle = COLORS.toastBg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.trim;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${FONT_PX}px "Press Start 2P", monospace`;
    const room = Math.max(0, w - 16);
    const needW = textWidth(ctx, label, FONT_PX * 0.65);
    if (needW > room && room > 0 && needW > 0) {
      const fit = Math.max(5, Math.floor((FONT_PX * room) / needW));
      if (fit < FONT_PX) ctx.font = `${fit}px "Press Start 2P", monospace`;
    }
    ctx.fillStyle = my.st === 2 ? COLORS.gold : COLORS.paper;
    ctx.fillText(label, cx, y + 12);
    const bx = x + 8;
    const bw = room;
    const by = y + h - 10;
    const ratio = my.st === 2 ? 1 : my.need > 0 ? clamp01(my.have / my.need) : 0;
    ctx.fillStyle = COLORS.track;
    ctx.fillRect(bx, by, bw, BAR_H);
    const fw = Math.round(bw * ratio);
    if (fw > 0) {
      ctx.fillStyle = COLORS.gold;
      ctx.fillRect(bx, by, fw, BAR_H);
    }
    if (flashing) {
      ctx.globalAlpha = clamp01(1 - age / FLASH_MS);
      ctx.fillStyle = COLORS.green;
      ctx.font = `${FONT_PX}px "Press Start 2P", monospace`;
      ctx.fillText(TEXT.complete, cx, y + h + 12);
      ctx.globalAlpha = 1;
    }
  } finally {
    ctx.restore();
  }
}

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

function localInfo(state) {
  const id = state ? state.id : null;
  if (!Number.isInteger(id)) return { name: '', dead: false };
  const out = { name: 'Trainer ' + id, dead: false };
  const list = state.snap && Array.isArray(state.snap.p) ? state.snap.p : null;
  const row = list ? list.find(p => p && p.id === id) : null;
  if (row) {
    if (typeof row.n === 'string' && row.n.trim()) out.name = row.n.trim().slice(0, 24);
    if (row.d || row.dead) out.dead = true;
  }
  if (state.me && state.me.dead) out.dead = true;
  return out;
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
  const statusText = missingFrag
    ? TEXT.missing
    : spectator
      ? TEXT.spectate
      : my && my.st === 2
        ? TEXT.doneStatus
        : `${info.name} - ${my && my.st === 1 ? TEXT.active : TEXT.idleStatus}`;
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

export default { id: ID, on: true, onSnapshot, drawHud, panel };
