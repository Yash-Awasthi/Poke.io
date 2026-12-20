import { COLORS, SPACE, RADIUS } from '../tokens.js';
import { metres, score, label } from '../runs.js';

export const CARD = Object.freeze({
  id: 'respawn-card',
  storeKey: 'pk_respawn_card_v1',
  maxSecs: 999999,
  liveEvery: 1,
  lbTop: 3,
  rowCap: 6,
  rankCap: 8,
  compactH: 44,
});

const FRESH_MS = 4000;

const EMPTY = Object.freeze({
  valid: false,
  secs: 0,
  peak: 1,
  kos: 0,
  cats: 0,
  dist: 0,
  metres: 0,
  badges: 0,
  score: 0,
  line: '',
});

export function formatSecs(secs) {
  if (!Number.isFinite(secs) || secs < 0) return '0m 0s';
  const total = Math.floor(Math.min(CARD.maxSecs, secs));
  return Math.floor(total / 60) + 'm ' + (total % 60) + 's';
}

function count(v) {
  return Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
}

function clampSecs(v) {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(CARD.maxSecs, v));
}

export function runSummary(life, now, moveStats) {
  if (!life || typeof life !== 'object' || !Number.isFinite(life.t0)) return EMPTY;
  let secs = 0;
  if (Number.isFinite(life.secsLive) && life.secsLive > 0) secs = life.secsLive;
  else if (Number.isFinite(now)) secs = (now - life.t0) / 1000;
  secs = clampSecs(secs);
  const peak = Math.max(1, Number.isFinite(life.peak) ? life.peak : 1);
  const kos = count(life.kos);
  const cats = count(life.cats);
  const dist = Number.isFinite(life.dist) ? Math.max(0, life.dist) : 0;
  const badges = count(life.badges);
  const clean = { peak, kos, cats, dist };
  const m = metres(clean);
  const rawScore = Number(score(clean));
  const total = Number.isFinite(rawScore) ? Math.round(rawScore) : 0;
  return Object.freeze({
    valid: true,
    secs,
    peak,
    kos,
    cats,
    dist,
    metres: m,
    badges,
    score: total,
    line: label(clean, secs),
  });
}

export function rankLine(life, lb, name) {
  const who = name == null ? '' : String(name);
  if (!Array.isArray(lb)) return { rank: 0, total: 0, row: null };
  const valid = [];
  for (let i = 0; i < lb.length; i++) {
    const r = lb[i];
    if (!r || typeof r !== 'object') continue;
    if (typeof r.n !== 'string' || !Number.isFinite(r.p)) continue;
    valid.push({ n: r.n, p: Math.trunc(r.p), m: Number.isFinite(r.m) ? Math.trunc(r.m) : 0 });
  }
  const total = Math.min(CARD.rankCap, valid.length);
  const idx = valid.findIndex(r => r.n === who);
  if (idx < 0) return { rank: 0, total, row: null };
  const hit = valid[idx];
  return { rank: idx + 1, total, row: { n: hit.n, p: hit.p, m: hit.m } };
}

const UI = {
  doc: null,
  el: null,
  sig: '',
  state: null,
  wasDead: false,
  fresh: false,
  freshUntil: 0,
  last: undefined,
  frozen: null,
  mem: 'on',
};

const BOUND = new WeakSet();

function isDead(state) {
  return !!(state && (state.inDeath || (state.me && state.me.d === 1)));
}

export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  const now = Number.isFinite(state.now) ? state.now : 0;
  const dead = isDead(state);
  const life = state.life;
  if (dead) {
    if (!UI.wasDead) {
      const s = runSummary(life, now);
      UI.frozen = s.valid ? s : null;
      if (s.valid) {
        UI.fresh = true;
        UI.freshUntil = now + FRESH_MS;
      }
    } else if (!UI.frozen) {
      const s = runSummary(life, now);
      if (s.valid) {
        UI.frozen = s;
        UI.fresh = true;
        UI.freshUntil = now + FRESH_MS;
      }
    }
    if (UI.fresh && now > UI.freshUntil) UI.fresh = false;
  } else {
    UI.frozen = null;
    UI.fresh = false;
    UI.freshUntil = 0;
  }
  UI.wasDead = dead;
  UI.last = life;
}

function storage() {
  try {
    if (typeof localStorage !== 'undefined' && localStorage) return localStorage;
  } catch {}
  return null;
}

function readEnabled() {
  try {
    const ls = storage();
    if (ls && typeof ls.getItem === 'function') {
      const v = ls.getItem(CARD.storeKey);
      if (v === 'off') return false;
      if (v === 'on') return true;
    }
  } catch {}
  return UI.mem !== 'off';
}

function writeEnabled(on) {
  UI.mem = on ? 'on' : 'off';
  try {
    const ls = storage();
    if (ls && typeof ls.setItem === 'function') ls.setItem(CARD.storeKey, UI.mem);
  } catch {}
}

function mk(doc, tag, text) {
  const el = doc.createElement(tag);
  if (!el) return null;
  if (text != null) el.textContent = String(text);
  if (el.style) {
    el.style.boxSizing = 'border-box';
    el.style.position = 'absolute';
    el.style.right = SPACE[4] + 'px';
    el.style.bottom = SPACE[4] + 'px';
    el.style.maxWidth = 'min(320px, 92vw)';
    el.style.padding = SPACE[4] + 'px ' + SPACE[6] + 'px';
    el.style.background = COLORS.surface;
    el.style.color = COLORS.ink;
    el.style.borderRadius = RADIUS.md + 'px';
    el.style.font = '12px/1.35 system-ui,-apple-system,Segoe UI,sans-serif';
    el.style.overflowWrap = 'anywhere';
    el.style.zIndex = '5';
  }
  return el;
}

function line(doc, text, color, size, weight) {
  const el = mk(doc, 'div', text);
  if (!el) return null;
  if (el.style) {
    el.style.position = 'static';
    el.style.maxWidth = 'none';
    el.style.padding = '0';
    el.style.background = 'transparent';
    el.style.borderRadius = '0';
    el.style.zIndex = 'auto';
    if (color) el.style.color = color;
    if (size) el.style.fontSize = size;
    if (weight) el.style.fontWeight = weight;
  }
  return el;
}

function button(doc, text, act) {
  const el = mk(doc, 'button', text);
  if (!el) return null;
  el.type = 'button';
  if (typeof el.setAttribute === 'function') el.setAttribute('data-act', act);
  if (el.style) {
    el.style.position = 'static';
    el.style.maxWidth = 'none';
    el.style.padding = SPACE[2] + 'px ' + SPACE[5] + 'px';
    el.style.minHeight = '32px';
    el.style.background = COLORS.goldTint;
    el.style.color = COLORS.ink;
    el.style.border = '2px solid ' + COLORS.trim;
    el.style.borderRadius = RADIUS.sm + 'px';
    el.style.font = '700 12px/1.2 system-ui,-apple-system,Segoe UI,sans-serif';
    el.style.cursor = 'pointer';
    el.style.zIndex = 'auto';
    el.style.marginTop = SPACE[3] + 'px';
  }
  return el;
}

function syncOverlay(root, state) {
  if (!root || typeof root.setAttribute !== 'function') return;
  const ov = !state || (state.overlay !== false && state.overlay !== 0 && state.overlay !== '0');
  if (ov) root.setAttribute('data-feat-overlay', '1');
  else if (typeof root.removeAttribute === 'function') root.removeAttribute('data-feat-overlay');
}

function onClick(ev) {
  let t = ev && ev.target;
  let act = '';
  while (t && t !== UI.el) {
    if (typeof t.getAttribute === 'function') {
      const a = t.getAttribute('data-act');
      if (a) {
        act = a;
        break;
      }
    }
    t = t.parentNode || null;
  }
  if (!act) return;
  if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
  writeEnabled(act === 'show');
  UI.sig = '';
  if (UI.state) panel(UI.state);
}

function ensureRoot(doc) {
  if (UI.el && UI.doc === doc) return UI.el;
  const rootId = 'feat-' + CARD.id;
  let root = typeof doc.getElementById === 'function' ? doc.getElementById(rootId) : null;
  if (!root) {
    const model = mk(doc, 'div');
    root = model || doc.createElement('div');
    if (!root) return null;
    root.id = rootId;
    root.textContent = '';
    if (root.style) {
      root.style.boxSizing = 'border-box';
      root.style.position = 'absolute';
      root.style.right = SPACE[4] + 'px';
      root.style.bottom = SPACE[4] + 'px';
      root.style.maxWidth = 'min(320px, 92vw)';
      root.style.padding = SPACE[4] + 'px ' + SPACE[6] + 'px';
      root.style.background = COLORS.surface;
      root.style.color = COLORS.ink;
      root.style.borderRadius = RADIUS.md + 'px';
      root.style.font = '12px/1.35 system-ui,-apple-system,Segoe UI,sans-serif';
      root.style.overflowWrap = 'anywhere';
      root.style.zIndex = '5';
    }
    if (typeof root.setAttribute === 'function') root.setAttribute('data-feat-overlay', '1');
    const host = (typeof doc.getElementById === 'function' && doc.getElementById('hud')) || doc.body || null;
    if (!host || typeof host.appendChild !== 'function') return null;
    host.appendChild(root);
  }
  if (!BOUND.has(root) && typeof root.addEventListener === 'function') {
    root.addEventListener('click', onClick);
    BOUND.add(root);
  }
  UI.el = root;
  UI.doc = doc;
  UI.sig = '';
  return root;
}

export function panel(state) {
  if (typeof document === 'undefined' || !document) return;
  const doc = document;
  const root = ensureRoot(doc);
  if (!root) return;
  if (!state || typeof state !== 'object') {
    UI.state = null;
    root.hidden = true;
    syncOverlay(root, null);
    UI.sig = '';
    return root;
  }
  UI.state = state;
  syncOverlay(root, state);
  const dead = isDead(state);
  const fresh = !!(dead && UI.fresh);
  const now = Number.isFinite(state.now) ? state.now : 0;
  const summary = dead ? UI.frozen || runSummary(state.life, now) : runSummary(state.life, now);
  const hidden = !!(state.menu || state.replay || !state.inGame || !summary.valid);
  const enabled = readEnabled();
  const rawLb = state.snap && Array.isArray(state.snap.lb) ? state.snap.lb : [];
  const lb = rawLb.filter(r => r && typeof r === 'object' && typeof r.n === 'string');
  const top = lb.slice(0, CARD.lbTop);
  const own = state.me && state.me.n != null ? String(state.me.n) : '';
  const rl = rankLine(summary.valid ? state.life : null, lb, own);
  const lbSig = top.map(r => r.n + '~' + (Number.isFinite(r.p) ? Math.trunc(r.p) : 0) + '~' + (r.n === own ? 1 : 0)).join(',') + '|' + rl.rank + '/' + rl.total;
  const summarySig = summary.valid ? [summary.secs, summary.peak, summary.kos, summary.cats, summary.dist, summary.metres, summary.badges, summary.score, summary.line].join(',') : '';
  const sig = [
    state.id != null ? String(state.id) : '',
    dead ? 1 : 0,
    fresh ? 1 : 0,
    enabled ? 1 : 0,
    summary.valid ? 1 : 0,
    summarySig,
    lbSig,
    state.inGame ? 1 : 0,
    state.menu ? 1 : 0,
    state.replay ? 1 : 0,
    hidden ? 1 : 0,
  ].join('|');
  root.hidden = hidden;
  if (UI.sig === sig) return root;
  UI.sig = sig;
  root.textContent = '';
  if (hidden) return root;
  if (root.style) {
    root.style.minHeight = dead ? '' : CARD.compactH + 'px';
    root.style.border = '2px solid ' + (dead && fresh ? COLORS.gold : COLORS.trim);
  }
  if (!enabled) {
    const pill = button(doc, 'Run card: off — Show', 'show');
    if (pill) root.appendChild(pill);
    return root;
  }
  if (!dead) {
    root.appendChild(line(doc, 'Run card', COLORS.inkSoft, null, 'bold'));
    root.appendChild(line(doc, 'Score ' + summary.score, COLORS.purpleDeep, '15px', 'bold'));
    root.appendChild(line(doc, 'Lv' + summary.peak + ' — ' + summary.kos + ' KO — ' + summary.cats + ' caught — ' + summary.metres + ' m — ' + summary.badges + ' badges', COLORS.ink));
    root.appendChild(line(doc, formatSecs(summary.secs), COLORS.muted));
    const hide = button(doc, 'Hide run card', 'hide');
    if (hide) root.appendChild(hide);
    return root;
  }
  root.appendChild(line(doc, 'You fainted — Run summary', COLORS.overlayDanger, '13px', 'bold'));
  root.appendChild(line(doc, 'Score ' + summary.score, COLORS.purpleDeep, '18px', 'bold'));
  root.appendChild(line(doc, summary.line, COLORS.inkSoft));
  const grid = mk(doc, 'div');
  if (grid && grid.style) {
    grid.style.position = 'static';
    grid.style.maxWidth = 'none';
    grid.style.padding = SPACE[2] + 'px 0';
    grid.style.background = 'transparent';
    grid.style.borderRadius = '0';
    grid.style.zIndex = 'auto';
    grid.style.display = 'grid';
    grid.style.gridTemplateColumns = 'repeat(2, minmax(0, 1fr))';
    grid.style.gap = SPACE[2] + 'px';
  }
  const cells = [
    ['Time', formatSecs(summary.secs)],
    ['Peak', 'Lv' + summary.peak],
    ['KOs', String(summary.kos)],
    ['Caught', String(summary.cats)],
    ['Distance', summary.metres + ' m'],
    ['Badges', String(summary.badges)],
  ];
  if (grid) {
    for (let i = 0; i < cells.length; i++) {
      const cell = line(doc, cells[i][0] + ': ' + cells[i][1], COLORS.ink);
      if (cell) grid.appendChild(cell);
    }
    root.appendChild(grid);
  }
  root.appendChild(line(doc, 'Session scores', COLORS.inkSoft, null, 'bold'));
  for (let i = 0; i < top.length; i++) {
    const r = top[i];
    const p = Number.isFinite(r.p) ? Math.trunc(r.p) : 0;
    const row = line(doc, r.n + ' — ' + p + ' pts', r.n === own ? COLORS.ink : COLORS.inkSoft, null, r.n === own ? 'bold' : null);
    if (row) {
      if (row.style) row.style.background = r.n === own ? COLORS.goldTint : 'transparent';
      if (typeof row.setAttribute === 'function') row.className = 'feat-respawn-row' + (r.n === own ? ' mine' : '');
      root.appendChild(row);
    }
  }
  root.appendChild(line(doc, rl.rank > 0 ? 'Session rank #' + rl.rank + ' of ' + rl.total : 'Session rank —', COLORS.muted));
  const hide = button(doc, 'Hide run card', 'hide');
  if (hide) root.appendChild(hide);
  return root;
}

export default { id: CARD.id, on: true, onSnapshot, panel };
