// Daily modifiers client feature (state part): constants, texts, CSS, snapshot parsing and shared UI state.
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
  title: 'Daily Modifiers',
  accept: 'Accept daily contract',
  active: 'Contract active',
  done: 'Completed today',
  hide: 'Hide',
  show: 'Show',
  readyStrip: 'DAILY READY - open panel',
  doneStrip: 'DAILY CONTRACT DONE',
  complete: 'CONTRACT COMPLETE',
  rules: 'Daily contract: 3 modifiers, 1 goal, resets at UTC midnight.',
  missing: 'No contract data yet',
  spectate: 'Spectating',
  doneStatus: 'Daily contract complete today',
  idleStatus: 'Ready to accept',
  noDay: 'Day -',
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

function finite(v, fallback = 0) {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}
function clamp01(v) {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
}
function fmtNum(v) {
  const n = finite(v, 0);
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
}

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

function goalLabel(k) {
  return GOAL_LABELS[k] || 'Daily goal';
}
function goalShort(k) {
  return GOAL_SHORT[k] || 'Goal';
}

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

export {
  ID,
  STYLE_ID,
  PANEL_ID,
  ACCEPT_ID,
  TOGGLE_ID,
  MAX_ROWS,
  FLASH_MS,
  STRIP_MAX_W,
  STRIP_PAD,
  STRIP_H,
  STRIP_Y,
  MIN_W,
  MIN_H,
  BAR_H,
  FONT_PX,
  TEXT,
  CSS,
  UI,
  finite,
  clamp01,
  fmtNum,
  modsFor,
  goalLabel,
  goalPercent,
  hudText,
  localInfo,
};
