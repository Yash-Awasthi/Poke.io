// Climate survey HUD strip and panel (client module for shared feature 'climate-survey').
import { CLIMATES, CLIMATE_BY_ID, climateSurveyFor, CLIMATE_CODEX_RULE, SEASON } from '/shared/climates.js';
import { REGIONS } from '/shared/regions.js';
import { COLORS } from '../tokens.js';

const ID = 'climate-survey';
const FEAT = ID;

const TITLE = 'Climate Survey';
const IDLE = 'Walk through climates to record them in the server-validated survey.';
const NONE = 'No climate data yet';
const HINT = 'Each region lists the climates its biomes can produce; visit all of them to complete the region survey.';
const DONE = 'Survey complete';
const FLASH = 'SURVEY COMPLETE';

const CLIMATE_COLOR_KEYS = Object.freeze({
  alpine: 'info',
  highland: 'muted',
  temperate: 'green',
  woodland: 'green',
  wetland: 'info',
  tropical: 'amber',
  arid: 'gold',
  volcanic: 'red',
  cavern: 'purple',
  mist: 'muted',
});

const CLIMATE_BIT = Object.freeze(Object.fromEntries(CLIMATES.map((c, i) => [c.id, i])));
const MASK10 = 1023;
const COUNT_MAX = 99;
const FLASH_MS = 1800;
const HUD_Y = 206;
const HUD_H = 30;
const HUD_W_MAX = 430;
const FONT = '8px "Press Start 2P", "Courier New", monospace';
const FLASH_FONT = '10px "Press Start 2P", "Courier New", monospace';

const CSS_TEXT = [
  '#feat-climate-survey{position:fixed;left:8px;bottom:320px;max-width:300px;pointer-events:auto;z-index:45;box-sizing:border-box;background:var(--pk-surface);color:var(--pk-ink);border:var(--pk-bw-2) solid var(--pk-trim);border-radius:var(--pk-r-md);box-shadow:var(--pk-shadow-lip);padding:var(--pk-sp-4);font-family:var(--pk-font);font-size:var(--pk-text);line-height:var(--pk-leading);}',
  '#feat-climate-survey .cs-head{display:flex;justify-content:space-between;align-items:center;gap:var(--pk-sp-3);margin-bottom:var(--pk-sp-3);}',
  '#feat-climate-survey .cs-title{color:var(--pk-paper);background:var(--pk-trim);padding:var(--pk-sp-1) var(--pk-sp-2);border-radius:var(--pk-r-xs);}',
  '#feat-climate-survey .cs-toggle,#feat-climate-survey .btn.small{font-family:var(--pk-font);font-size:var(--pk-text);color:var(--pk-ink);background:var(--pk-surface);border:var(--pk-bw-2) solid var(--pk-trim);border-radius:var(--pk-r-sm);box-shadow:var(--pk-shadow-lip);cursor:pointer;padding:var(--pk-sp-2) var(--pk-sp-3);}',
  '#feat-climate-survey .btn.small:disabled{color:var(--pk-disabled-fg);box-shadow:none;cursor:default;opacity:.65;}',
  '#feat-climate-survey .cs-line{margin:0 0 var(--pk-sp-2);}',
  '#feat-climate-survey .cs-list{list-style:none;margin:0 0 var(--pk-sp-3);padding:0;}',
  '#feat-climate-survey .cs-row{display:flex;align-items:center;gap:var(--pk-sp-3);margin:0 0 var(--pk-sp-1);}',
  '#feat-climate-survey .dot{display:inline-block;flex:none;width:8px;height:8px;border:var(--pk-bw-1) solid var(--pk-ink);border-radius:var(--pk-r-xs);}',
  '#feat-climate-survey .cs-rule{margin:var(--pk-sp-2) 0;color:var(--pk-ink);}',
].join('\n');

const UI = {
  seasonIdx: 0,
  seasonName: SEASON.names[0] || 'Winter',
  has: false,
  my: null,
  flashAt: -Infinity,
  lastRegionsDone: 0,
  lastComplete: false,
  lastId: null,
  open: true,
  lastState: null,
  dom: null,
};

function toInt(v, fallback = 0) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : fallback;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function popcount(mask) {
  let n = 0;
  for (let i = 0; i < CLIMATES.length; i++) {
    if (mask & (1 << i)) n++;
  }
  return n;
}

function climateColor(id) {
  const key = CLIMATE_COLOR_KEYS[id];
  return (key && COLORS[key]) || COLORS.muted;
}

function climateBit(id) {
  const i = CLIMATE_BIT[id];
  return typeof i === 'number' ? (1 << i) : 0;
}

function parseRow(row) {
  if (!Array.isArray(row)) return null;
  return {
    cmask: toInt(row[1], 0) & MASK10,
    seasons: clamp(toInt(row[2], 0), 0, 4),
    regionsDone: clamp(toInt(row[3], 0), 0, REGIONS.length),
    region: clamp(toInt(row[4], -1), -1, REGIONS.length - 1),
    rmask: toInt(row[5], 0) & MASK10,
    ci: clamp(toInt(row[6], -1), -1, CLIMATES.length - 1),
    have: clamp(toInt(row[7], 0), 0, COUNT_MAX),
    need: clamp(toInt(row[8], 0), 0, COUNT_MAX),
  };
}

function regionIndex(state, my) {
  const r = my ? my.region : -1;
  if (r >= 0 && r < REGIONS.length) return r;
  const mr = toInt(state && state.me ? state.me.region : 0, 0);
  return mr >= 0 && mr < REGIONS.length ? mr : 0;
}

function regionName(r) {
  return (REGIONS[r] && REGIONS[r].n) || ('Region ' + r);
}

function reducedMotion() {
  try {
    if (typeof document !== 'undefined' && document.documentElement && document.documentElement.dataset && document.documentElement.dataset.motion === 'reduce') return true;
    if (typeof globalThis.matchMedia === 'function') return !!globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
  return false;
}

function textWidth(ctx, s) {
  try {
    if (typeof ctx.measureText === 'function') {
      const m = ctx.measureText(s);
      if (m && Number.isFinite(m.width)) return m.width;
    }
  } catch {
    return String(s).length * 6;
  }
  return String(s).length * 6;
}

function canInspect(state) {
  return !!(state && typeof state.send === 'function' && state.me && !state.me.dead && state.id != null);
}

function resetSurvey() {
  UI.has = false;
  UI.my = null;
  UI.flashAt = -Infinity;
  UI.lastRegionsDone = 0;
  UI.lastComplete = false;
  UI.lastId = null;
}

export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  const frag = (state.f && typeof state.f === 'object' && state.f[FEAT]) || (f && typeof f === 'object' && f[FEAT]) || null;
  if (!frag || !Array.isArray(frag.r)) {
    resetSurvey();
    UI.seasonIdx = 0;
    UI.seasonName = SEASON.names[0] || 'Winter';
    return;
  }
  const s = clamp(toInt(frag.s, 0), 0, 3);
  UI.seasonIdx = s;
  UI.seasonName = (typeof frag.sn === 'string' && frag.sn) || SEASON.names[s] || 'Winter';
  UI.has = true;
  const id = state.id ?? null;
  if (id !== UI.lastId) {
    UI.lastId = id;
    UI.flashAt = -Infinity;
    UI.lastRegionsDone = 0;
    UI.lastComplete = false;
  }
  let row = null;
  if (id != null) {
    for (const raw of frag.r) {
      if (Array.isArray(raw) && raw[0] === id) {
        row = raw;
        break;
      }
    }
  }
  if (!row) {
    UI.my = null;
    UI.flashAt = -Infinity;
    UI.lastRegionsDone = 0;
    UI.lastComplete = false;
    return;
  }
  const my = parseRow(row);
  UI.my = my;
  const now = Number.isFinite(state.now) ? state.now : 0;
  const complete = my.need > 0 && my.have >= my.need;
  if (my.regionsDone > UI.lastRegionsDone || (complete && !UI.lastComplete)) {
    UI.flashAt = now;
  }
  UI.lastRegionsDone = my.regionsDone;
  UI.lastComplete = complete;
}

export function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me || !state.snap || !UI.has || !UI.my) return;
  if (typeof ctx.fillRect !== 'function' || typeof ctx.strokeRect !== 'function' || typeof ctx.fillText !== 'function') return;
  const W = Number.isFinite(state.W) ? state.W : (ctx.canvas && Number.isFinite(ctx.canvas.width) ? ctx.canvas.width : 0);
  const H = Number.isFinite(state.H) ? state.H : (ctx.canvas && Number.isFinite(ctx.canvas.height) ? ctx.canvas.height : 0);
  if (W < 260 || H < 180) return;
  const my = UI.my;
  const region = regionIndex(state, my);
  const name = regionName(region);
  const survey = climateSurveyFor(region);
  const climates = survey && Array.isArray(survey.climates) ? survey.climates.slice(0, CLIMATES.length) : [];
  const w = Math.min(HUD_W_MAX, W - 28);
  const x = Math.round((W - w) / 2);
  const y = HUD_Y;
  const h = HUD_H;
  const now = Number.isFinite(state.now) ? state.now : 0;
  const hasSave = typeof ctx.save === 'function' && typeof ctx.restore === 'function';
  if (hasSave) ctx.save();
  try {
    ctx.fillStyle = COLORS.toastBg;
    ctx.fillRect(x, y, w, h);
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.trim;
    ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
    ctx.textBaseline = 'top';
    ctx.font = FONT;
    ctx.fillStyle = COLORS.paper;
    ctx.textAlign = 'left';
    ctx.fillText(`SURVEY ${name} ${my.have}/${my.need}`, x + 8, y + 5);
    const seasonText = UI.seasonName;
    ctx.textAlign = 'right';
    ctx.fillText(seasonText, x + w - 8, y + 5);
    const size = 10;
    const gap = 2;
    const py = y + h - size - 4;
    let px = x + 8;
    for (const c of climates) {
      const bit = climateBit(c.id);
      const seen = bit !== 0 && (my.rmask & bit) !== 0;
      if (seen) {
        ctx.fillStyle = climateColor(c.id);
        ctx.fillRect(px, py, size, size);
      } else {
        ctx.strokeStyle = COLORS.muted;
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 0.5, py + 0.5, size - 1, size - 1);
      }
      px += size + gap;
    }
    ctx.textAlign = 'left';
    ctx.font = FONT;
    ctx.fillStyle = COLORS.paper;
    const globalText = `climates ${popcount(my.cmask)}/${CLIMATES.length}`;
    if (px + 6 + textWidth(ctx, globalText) <= x + w - 8) {
      ctx.fillText(globalText, px + 6, py - 1);
    }
    const elapsed = now - UI.flashAt;
    if (elapsed >= 0 && elapsed < FLASH_MS) {
      const alpha = reducedMotion() ? 1 : Math.max(0, 1 - elapsed / FLASH_MS);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = COLORS.green;
      ctx.font = FLASH_FONT;
      ctx.textAlign = 'center';
      ctx.fillText(FLASH, Math.round(W / 2), y + h + 12);
    }
  } finally {
    if (hasSave) ctx.restore();
  }
}

function el(doc, tag, cls, text) {
  const node = doc.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function ensureDom() {
  if (typeof document === 'undefined') return null;
  const doc = document;
  if (UI.dom && UI.dom.root && UI.dom.root.isConnected) return UI.dom;
  const old = doc.getElementById(ID);
  if (old && old.remove) old.remove();
  if (!doc.getElementById('feat-climate-survey-css')) {
    const style = doc.createElement('style');
    style.id = 'feat-climate-survey-css';
    style.textContent = CSS_TEXT;
    const head = doc.head || doc.documentElement;
    if (head) head.appendChild(style);
  }
  const host = doc.getElementById('hud') || doc.body;
  if (!host) return null;
  const root = doc.createElement('div');
  root.id = 'feat-climate-survey';
  root.setAttribute('aria-live', 'polite');
  const head = el(doc, 'div', 'cs-head');
  const title = el(doc, 'span', 'cs-title', TITLE);
  const toggle = el(doc, 'button', 'cs-toggle', 'Hide');
  toggle.type = 'button';
  head.appendChild(title);
  head.appendChild(toggle);
  root.appendChild(head);
  const body = el(doc, 'div', 'cs-body');
  const season = el(doc, 'p', 'cs-line', '');
  const current = el(doc, 'p', 'cs-line', '');
  const stats = el(doc, 'p', 'cs-line', '');
  const list = el(doc, 'ul', 'cs-list');
  const status = el(doc, 'p', 'cs-line', '');
  const none = el(doc, 'p', 'cs-line', NONE);
  const idle = el(doc, 'p', 'cs-line', IDLE);
  const hint = el(doc, 'p', 'cs-rule', HINT);
  const rule = el(doc, 'p', 'cs-rule', CLIMATE_CODEX_RULE);
  const btn = el(doc, 'button', 'btn small', 'Inspect');
  btn.type = 'button';
  btn.id = 'feat-climate-inspect';
  for (const node of [season, current, stats, list, status, none, idle, hint, rule, btn]) body.appendChild(node);
  root.appendChild(body);
  toggle.addEventListener('click', () => {
    UI.open = !UI.open;
    if (UI.dom) UI.dom.sig = '';
  });
  btn.addEventListener('click', () => {
    const st = UI.lastState;
    if (!canInspect(st)) return;
    st.send({ f: ID, op: 'inspect' });
  });
  host.appendChild(root);
  UI.dom = { root, toggle, body, season, current, stats, list, status, none, idle, hint, rule, btn, sig: '' };
  return UI.dom;
}

export function panel(state) {
  if (state && typeof state === 'object') UI.lastState = state;
  const st = UI.lastState;
  const dom = ensureDom();
  if (!dom) return;
  dom.toggle.textContent = UI.open ? 'Hide' : 'Show';
  dom.body.hidden = !UI.open;
  const my = UI.my;
  const region = regionIndex(st, my);
  const rname = regionName(region);
  const survey = climateSurveyFor(region);
  const rows = survey && Array.isArray(survey.climates) && survey.climates.length ? survey.climates : CLIMATES;
  const inspectOn = canInspect(st) ? 1 : 0;
  const mySig = my ? [my.cmask, my.seasons, my.regionsDone, my.region, my.rmask, my.ci, my.have, my.need].join(',') : '-';
  const sig = [
    UI.open ? 1 : 0,
    UI.seasonName,
    UI.has ? 1 : 0,
    mySig,
    region,
    st && st.id != null ? st.id : '',
    st && st.me ? (st.me.climate || '') : '',
    st && st.me ? (st.me.region ?? '') : '',
    st && st.me && st.me.dead ? 1 : 0,
    inspectOn,
  ].join('|');
  if (sig === dom.sig) return;
  dom.sig = sig;
  dom.season.textContent = `Season: ${UI.seasonName}`;
  dom.hint.textContent = HINT;
  dom.rule.textContent = CLIMATE_CODEX_RULE;
  if (my) {
    dom.current.hidden = false;
    dom.stats.hidden = false;
    dom.status.hidden = false;
    dom.list.hidden = false;
    dom.none.hidden = true;
    dom.idle.hidden = true;
    const climateId = st && st.me ? st.me.climate : '';
    dom.current.textContent = `Current: ${(CLIMATE_BY_ID[climateId] && CLIMATE_BY_ID[climateId].n) || climateId || '-'} - ${rname}`;
    dom.stats.textContent = `Regions surveyed: ${my.regionsDone}/${REGIONS.length} - Climates seen: ${popcount(my.cmask)}/${CLIMATES.length} - Seasons seen: ${my.seasons}/4`;
    while (dom.list.firstChild) dom.list.removeChild(dom.list.firstChild);
    const doc = dom.root.ownerDocument || document;
    for (const c of rows) {
      const seen = !!(my.rmask & climateBit(c.id));
      const li = el(doc, 'li', 'cs-row');
      const dot = el(doc, 'span', 'dot');
      const col = seen ? climateColor(c.id) : COLORS.muted;
      dot.style.background = col;
      dot.style.borderColor = col;
      li.appendChild(dot);
      li.appendChild(el(doc, 'span', 'cs-label', `${c.n} ${seen ? 'seen' : 'not seen'}`));
      dom.list.appendChild(li);
    }
    dom.status.textContent = my.need > 0 && my.have >= my.need ? DONE : `${my.have}/${my.need} climates recorded`;
  } else {
    dom.current.hidden = true;
    dom.stats.hidden = true;
    dom.status.hidden = true;
    dom.list.hidden = true;
    dom.none.hidden = false;
    dom.idle.hidden = false;
    dom.none.textContent = NONE;
    dom.idle.textContent = IDLE;
    while (dom.list.firstChild) dom.list.removeChild(dom.list.firstChild);
  }
  dom.btn.disabled = !inspectOn;
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
