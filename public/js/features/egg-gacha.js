// Client half of egg-gacha (#36): dock panel with tickets, odds, pity bars, featured flags,
// last-batch grid and pull buttons. Reads only state.f['egg-gacha']; sends paired pull ops.
import { COLORS } from '../tokens.js';
import { EGG_TIERS } from '../../../shared/eggs.js';
import { GACHA } from '../../../shared/features/egg-gacha.js';

const FRAG = 'egg-gacha';
const ROOT_ID = 'feat-egg-gacha';
const MAX_ROWS = 8;
const COLLAPSED = 4;
const SIZES = Object.freeze((Array.isArray(GACHA?.sizes) ? GACHA.sizes : [1, 5, 10]).filter(n => Number.isFinite(n) && n > 0));
const TIER_LABEL = Object.freeze(Object.fromEntries(EGG_TIERS.map(t => [t.tier, t.n])));
const TIER_MAX = Math.max(1, Number.isFinite(GACHA?.tierCap) ? GACHA.tierCap : EGG_TIERS.length);
const TIER_FILL = Object.freeze([COLORS.xp, COLORS.quest, COLORS.gold]);

const UI = {
  present: false,
  tickets: 0,
  pity: [],
  odds: [],
  batch: [],
  featured: [],
  maxBatch: MAX_ROWS,
  nearFlag: null,
  localNear: false,
  batchSig: '',
  gridExpanded: true,
  doc: null,
  el: null,
  lastSig: '',
  state: null,
};

function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function finite(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function clip(v, n) {
  return String(v == null ? '' : v)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, n);
}

function tierOf(v) {
  const n = finite(v);
  if (n == null || !Number.isInteger(n) || n < 0 || n >= TIER_MAX) return null;
  return n;
}

function tierLabel(tier) {
  return TIER_LABEL[tier] || 'Tier ' + tier;
}

function speciesName(state, sp) {
  const key = clip(sp, 24);
  const snap = isObj(state?.snap) ? state.snap : null;
  const maps = [snap?.species, snap?.sp, snap?.data?.species, state?.data?.species];
  for (const m of maps) {
    if (!m || typeof m !== 'object') continue;
    const hit = Array.isArray(m) ? m[key] : m[key];
    if (typeof hit === 'string' && hit.trim()) return clip(hit, 20);
    if (isObj(hit) && typeof hit.n === 'string' && hit.n.trim()) return clip(hit.n, 20);
  }
  return key || '?';
}

// Day-Care proximity from existing snapshot rows only: own player row town flag or a matching site.
function detectNear(state) {
  if (!isObj(state)) return false;
  const snap = isObj(state.snap) ? state.snap : null;
  if (!snap) return false;
  const id = state.me?.id ?? state.id;
  let own = null;
  const p = snap.p;
  if (Array.isArray(p)) {
    for (const r of p) {
      if (!isObj(r)) continue;
      if (r.id === id || r.i === id || (id != null && String(r.id) === String(id))) {
        own = r;
        break;
      }
    }
  } else if (isObj(p) && id != null) {
    const r = p[String(id)];
    if (isObj(r)) own = r;
  }
  if (own && (own.town || own.daycare === 1)) return true;
  const sites = Array.isArray(snap.sites) ? snap.sites : null;
  if (!sites || !own) return false;
  const x = finite(own.x);
  const y = finite(own.y);
  if (x == null || y == null) return false;
  for (const s of sites) {
    if (!isObj(s)) continue;
    const kind = String(s.t || s.n || s.id || '').toLowerCase();
    if (!kind.includes('day') && !kind.includes('town')) continue;
    const sx = finite(s.x);
    const sy = finite(s.y);
    const rad = finite(s.r);
    if (sx == null || sy == null || rad == null || rad <= 0) continue;
    if (Math.hypot(x - sx, y - sy) <= rad) return true;
  }
  return false;
}

// Frozen shared fragment: { t, p: [[tier, pity, need]], o: [[tier, pct]], b: [[tier, sp, shiny]], f: [0|1], n }.
function parseFragment(raw) {
  if (!isObj(raw)) return null;
  const t = finite(raw.t);
  if (t == null || t < 0) return null;
  const tickets = Math.min(999999, Math.floor(t));
  const odds = [];
  if (Array.isArray(raw.o)) {
    for (const r of raw.o) {
      if (odds.length >= MAX_ROWS) break;
      if (!Array.isArray(r) || r.length < 2) continue;
      const tier = tierOf(r[0]);
      const pct = finite(r[1]);
      if (tier == null || pct == null || pct < 0 || pct > 100) continue;
      odds.push({ tier, pct });
    }
  }
  const pity = [];
  if (Array.isArray(raw.p)) {
    for (const r of raw.p) {
      if (pity.length >= MAX_ROWS) break;
      if (!Array.isArray(r) || r.length < 3) continue;
      const tier = tierOf(r[0]);
      const have = finite(r[1]);
      const need = finite(r[2]);
      if (tier == null || have == null || need == null || have < 0 || need <= 0) continue;
      pity.push({ tier, have: Math.max(0, have), need });
    }
  }
  const featured = [];
  if (Array.isArray(raw.f)) {
    for (let i = 0; i < raw.f.length && i < MAX_ROWS; i++) {
      const v = raw.f[i];
      const n = finite(v);
      if (typeof v === 'boolean') featured[i] = v ? 1 : 0;
      else if (n != null) featured[i] = n ? 1 : 0;
      else featured[i] = 0;
    }
  } else if (isObj(raw.f)) {
    for (const k of Object.keys(raw.f)) {
      const tier = tierOf(k);
      const n = finite(raw.f[k]);
      if (tier != null && n != null) featured[tier] = n ? 1 : 0;
    }
  }
  const maxRaw = finite(raw.n);
  const maxBatch = maxRaw != null && maxRaw > 0 ? Math.min(99, Math.floor(maxRaw)) : MAX_ROWS;
  const batchLimit = Math.min(MAX_ROWS, maxBatch);
  const batch = [];
  if (Array.isArray(raw.b)) {
    for (const r of raw.b) {
      if (batch.length >= batchLimit) break;
      if (!Array.isArray(r) || r.length < 3) continue;
      const tier = tierOf(r[0]);
      if (tier == null || typeof r[1] !== 'string' || r[1].trim() === '') continue;
      if (r[2] !== 0 && r[2] !== 1) continue;
      batch.push({ tier, sp: clip(r[1], 24), shiny: r[2] === 1 });
    }
  }
  let nearFlag = null;
  if (typeof raw.near === 'boolean') nearFlag = raw.near;
  else if (raw.near === 0 || raw.near === 1) nearFlag = raw.near === 1;
  return { present: true, tickets, odds, pity, batch, featured, maxBatch, nearFlag };
}

function sync(state, f) {
  if (isObj(state)) {
    UI.state = state;
    UI.localNear = detectNear(state);
  }
  const source = isObj(f) ? f : isObj(state?.f) ? state.f : null;
  const parsed = parseFragment(source ? source[FRAG] : null);
  if (!parsed) {
    UI.present = false;
    UI.tickets = 0;
    UI.pity = [];
    UI.odds = [];
    UI.batch = [];
    UI.featured = [];
    UI.maxBatch = MAX_ROWS;
    UI.nearFlag = null;
    if (UI.batchSig !== '') {
      UI.batchSig = '';
      UI.gridExpanded = true;
    }
    return;
  }
  const sig = parsed.batch.map(r => r.tier + ':' + r.sp + ':' + (r.shiny ? 1 : 0)).join('|');
  if (sig !== UI.batchSig) {
    UI.batchSig = sig;
    UI.gridExpanded = true;
  }
  UI.present = true;
  UI.tickets = parsed.tickets;
  UI.odds = parsed.odds;
  UI.pity = parsed.pity;
  UI.batch = parsed.batch;
  UI.featured = parsed.featured;
  UI.maxBatch = parsed.maxBatch;
  UI.nearFlag = parsed.nearFlag;
}

export function onSnapshot(state, f) {
  try {
    sync(state, f);
  } catch {
    UI.present = false;
    UI.tickets = 0;
    UI.pity = [];
    UI.odds = [];
    UI.batch = [];
    UI.featured = [];
    UI.nearFlag = null;
  }
}

function canSend(state) {
  return (
    isObj(state) &&
    typeof state.send === 'function' &&
    state.menu !== true &&
    state.replay !== true &&
    state.attract !== true &&
    state.spectating !== true &&
    state.inGame !== false &&
    (state.me === undefined || state.me === null || isObj(state.me))
  );
}

function canPull(state, n) {
  if (!UI.present || !SIZES.includes(n) || UI.tickets < n) return false;
  if (UI.nearFlag === false) return false;
  return canSend(state);
}

function sendPull(n) {
  const s = UI.state;
  if (!canPull(s, n)) return false;
  try {
    s.send({ f: FRAG, op: 'pull', n });
    return true;
  } catch {
    return false;
  }
}

function setAttr(el, name, value) {
  if (!el) return;
  try {
    if (typeof el.setAttribute === 'function') el.setAttribute(name, value);
    else el[name] = value;
  } catch {}
}

function on(el, fn) {
  if (!el) return;
  if (typeof el.addEventListener === 'function') el.addEventListener('click', fn);
  else el.onclick = fn;
}

function mk(doc, tag, text, cls, css) {
  if (!doc || typeof doc.createElement !== 'function') return null;
  const el = doc.createElement(tag);
  if (!el) return null;
  if (cls) el.className = cls;
  if (text != null) el.textContent = String(text);
  if (css && el.style) {
    try {
      el.style.cssText = css;
    } catch {}
  }
  return el;
}

function add(root, child) {
  if (root && child && typeof root.appendChild === 'function') root.appendChild(child);
}

function toggleGrid() {
  UI.gridExpanded = !UI.gridExpanded;
  UI.lastSig = '';
  panel(UI.state);
}

function ensureRoot(doc) {
  if (UI.doc !== doc) {
    UI.doc = doc;
    UI.el = null;
    UI.lastSig = '';
  }
  if (UI.el) return UI.el;
  let root = typeof doc.getElementById === 'function' ? doc.getElementById(ROOT_ID) : null;
  if (!root) {
    const hud = typeof doc.getElementById === 'function' ? doc.getElementById('hud') : null;
    if (!hud || typeof hud.appendChild !== 'function' || typeof doc.createElement !== 'function') return null;
    root = doc.createElement('div');
    if (!root) return null;
    root.id = ROOT_ID;
    root.className = 'feat-egg-gacha';
    setAttr(root, 'role', 'region');
    setAttr(root, 'aria-label', 'Egg Gacha');
    setAttr(root, 'data-feat', FRAG);
    if (root.style) {
      root.style.cssText =
        'display:flex;flex-direction:column;gap:4px;padding:6px 8px;background:' +
        COLORS.paper +
        ';color:' +
        COLORS.ink +
        ';border:2px solid ' +
        COLORS.trim +
        ';border-radius:4px;font:11px/1.35 sans-serif;max-width:340px;box-sizing:border-box;';
    }
    if (typeof hud.appendChild === 'function') {
      try {
        hud.appendChild(root);
      } catch {
        return null;
      }
    }
  }
  UI.el = root;
  UI.lastSig = '';
  return root;
}

function render(root, state, sig) {
  const doc = UI.doc;
  root.textContent = '';
  const note = UI.nearFlag === false ? 'Day-Care not nearby' : 'Pull at the Day-Care';

  const head = mk(doc, 'div', null, 'feat-egg-gacha-head', 'display:flex;justify-content:space-between;align-items:center;gap:8px;');
  add(head, mk(doc, 'span', 'Egg Gacha', 'feat-egg-gacha-title', 'font-weight:bold;color:' + COLORS.ink + ';'));
  add(head, mk(doc, 'span', 'Tickets: ' + UI.tickets, 'feat-egg-gacha-tickets', 'font-weight:bold;color:' + COLORS.amberInk + ';'));
  add(root, head);
  add(root, mk(doc, 'div', note, 'feat-egg-gacha-note', 'color:' + COLORS.muted + ';'));

  if (UI.odds.length) {
    const table = mk(doc, 'table', null, 'feat-egg-gacha-odds', 'width:100%;border-collapse:collapse;font:inherit;');
    const tbody = mk(doc, 'tbody');
    for (const row of UI.odds) {
      const tr = mk(doc, 'tr', null, 'feat-egg-gacha-odds-row');
      setAttr(tr, 'data-tier', String(row.tier));
      add(tr, mk(doc, 'td', tierLabel(row.tier), null, 'padding:0 4px 0 0;color:' + COLORS.ink + ';'));
      add(tr, mk(doc, 'td', Math.round(row.pct) + '%', null, 'padding:0;text-align:right;color:' + COLORS.ink + ';'));
      add(tbody, tr);
    }
    add(table, tbody);
    add(root, table);
  }

  if (UI.pity.length) {
    const wrap = mk(doc, 'div', null, 'feat-egg-gacha-pity', 'display:flex;flex-direction:column;gap:2px;');
    for (const row of UI.pity) {
      const line = mk(doc, 'div', null, 'feat-egg-gacha-pity-row', 'display:flex;align-items:center;gap:4px;');
      setAttr(line, 'data-tier', String(row.tier));
      add(line, mk(doc, 'span', tierLabel(row.tier), null, 'min-width:58px;color:' + COLORS.ink + ';'));
      const track = mk(doc, 'div', null, 'feat-egg-gacha-pity-track', 'flex:1;height:6px;background:' + COLORS.track + ';border-radius:3px;overflow:hidden;');
      setAttr(track, 'role', 'progressbar');
      setAttr(track, 'aria-label', tierLabel(row.tier) + ' pity');
      setAttr(track, 'aria-valuemin', '0');
      setAttr(track, 'aria-valuemax', String(row.need));
      setAttr(track, 'aria-valuenow', String(Math.min(row.have, row.need)));
      const ratio = Math.max(0, Math.min(1, row.have / row.need));
      const fill = mk(doc, 'div', null, 'feat-egg-gacha-pity-fill', 'height:100%;width:' + Math.round(ratio * 100) + '%;background:' + (TIER_FILL[row.tier] || COLORS.gold) + ';');
      add(track, fill);
      add(line, track);
      add(line, mk(doc, 'span', row.have + '/' + row.need, 'feat-egg-gacha-pity-text', 'color:' + COLORS.muted + ';'));
      if (UI.featured[row.tier]) {
        add(line, mk(doc, 'span', 'Featured', 'feat-egg-gacha-featured', 'color:' + COLORS.amberInk + ';font-weight:bold;'));
      }
      add(wrap, line);
    }
    add(root, wrap);
  }

  if (UI.batch.length) {
    const bhead = mk(doc, 'div', null, 'feat-egg-gacha-batch-head', 'display:flex;justify-content:space-between;align-items:center;gap:4px;');
    add(bhead, mk(doc, 'span', 'Last batch', null, 'color:' + COLORS.ink + ';font-weight:bold;'));
    if (UI.batch.length > COLLAPSED) {
      const toggle = mk(
        doc,
        'button',
        UI.gridExpanded ? 'Show fewer' : 'Show all (' + UI.batch.length + ')',
        'feat-egg-gacha-expand',
        'padding:0 4px;font:inherit;background:' + COLORS.surface + ';color:' + COLORS.ink + ';border:1px solid ' + COLORS.trim + ';border-radius:2px;cursor:pointer;',
      );
      if (toggle) {
        toggle.type = 'button';
        setAttr(toggle, 'aria-expanded', UI.gridExpanded ? 'true' : 'false');
        setAttr(toggle, 'aria-label', UI.gridExpanded ? 'Show fewer batch results' : 'Show all batch results');
        on(toggle, toggleGrid);
      }
      add(bhead, toggle);
    }
    add(root, bhead);
    const grid = mk(doc, 'div', null, 'feat-egg-gacha-grid', 'display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px 4px;');
    const visible = UI.gridExpanded ? UI.batch : UI.batch.slice(0, COLLAPSED);
    for (const row of visible) {
      const cell = mk(
        doc,
        'div',
        null,
        'feat-egg-gacha-cell',
        'display:flex;align-items:center;gap:4px;padding:1px 4px;background:' + COLORS.surface + ';border:1px solid ' + COLORS.sunken + ';border-radius:2px;color:' + COLORS.ink + ';',
      );
      setAttr(cell, 'data-tier', String(row.tier));
      setAttr(cell, 'data-shiny', row.shiny ? '1' : '0');
      add(cell, mk(doc, 'span', tierLabel(row.tier), null, 'color:' + COLORS.muted + ';'));
      add(cell, mk(doc, 'span', speciesName(state, row.sp), null, 'font-weight:bold;color:' + COLORS.ink + ';'));
      if (row.shiny) add(cell, mk(doc, 'span', 'Shiny', 'feat-egg-gacha-shiny', 'color:' + COLORS.amberInk + ';font-weight:bold;'));
      add(grid, cell);
    }
    add(root, grid);
  }

  const pulls = mk(doc, 'div', null, 'feat-egg-gacha-pulls', 'display:flex;flex-wrap:wrap;gap:4px;');
  setAttr(pulls, 'role', 'group');
  setAttr(pulls, 'aria-label', 'Egg Gacha pulls');
  for (const n of SIZES) {
    const enabled = canPull(state, n);
    const btn = mk(
      doc,
      'button',
      'Pull ' + n,
      'feat-egg-gacha-pull',
      'padding:3px 7px;font:bold 11px sans-serif;border:2px solid ' +
        COLORS.trim +
        ';border-radius:4px;cursor:' +
        (enabled ? 'pointer' : 'not-allowed') +
        ';background:' +
        (enabled ? COLORS.gold : COLORS.sunken) +
        ';color:' +
        (enabled ? COLORS.ink : COLORS.disabledFg) +
        ';',
    );
    if (!btn) continue;
    btn.type = 'button';
    btn.disabled = !enabled;
    setAttr(btn, 'data-size', String(n));
    setAttr(btn, 'aria-label', 'Pull ' + n + ' egg' + (n === 1 ? '' : 's'));
    on(btn, () => sendPull(n));
    add(pulls, btn);
  }
  add(root, pulls);
  UI.lastSig = sig;
}

export function panel(state) {
  try {
    const doc = typeof document !== 'undefined' && document ? document : null;
    if (!doc) return null;
    if (isObj(state)) {
      UI.state = state;
      UI.localNear = detectNear(state);
      if (isObj(state.f) && Object.prototype.hasOwnProperty.call(state.f, FRAG)) sync(state, state.f);
    }
    const root = ensureRoot(doc);
    if (!root) return null;
    const batchNames = UI.batch.map(r => speciesName(UI.state, r.sp));
    const sig = [
      UI.present ? 1 : 0,
      UI.tickets,
      UI.nearFlag == null ? '-' : UI.nearFlag ? 1 : 0,
      UI.odds.map(r => r.tier + ':' + r.pct).join(','),
      UI.pity.map(r => r.tier + ':' + r.have + ':' + r.need).join(','),
      UI.featured.map(v => (v ? 1 : 0)).join(''),
      UI.batch.map((r, i) => r.tier + ':' + batchNames[i] + ':' + (r.shiny ? 1 : 0)).join(','),
      UI.gridExpanded ? 1 : 0,
      SIZES.map(n => (canPull(UI.state, n) ? 1 : 0)).join(''),
    ].join('|');
    if (sig !== UI.lastSig) render(root, UI.state, sig);
    if (root.hidden) root.hidden = false;
    return root;
  } catch {
    return null;
  }
}

export default { id: FRAG, on: true, onSnapshot, panel };
