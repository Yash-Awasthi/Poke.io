// Data-contract diagnostics client feature.
// Shows a compact data-version row and coded issue lines in the panel dock.
// Pure helpers are exported for tests; no shared imports, no network, no storage.

const ID = 'data-contract';
const ROOT_ID = 'feat-data-contract';
const MAX_ISSUES = 8;
const COUNT_KEYS = ['pokemon', 'species', 'moves', 'types', 'growth', 'abilities'];

const CODE_TEXT = {
  DATA_MISSING_TABLE: 'Required data table is missing',
  DATA_BAD_ROW: 'Malformed data row',
  DATA_BAD_TYPE: 'Invalid or unknown type',
  DATA_BAD_RANGE: 'Value out of allowed range',
  DATA_BAD_REF: 'Reference does not resolve',
  DATA_BAD_LEARN: 'Invalid learnset entry',
  DATA_BAD_ABILITY: 'Invalid ability reference',
  DATA_BAD_EVOLUTION: 'Invalid evolution entry',
  DATA_BAD_GROWTH: 'Invalid growth entry',
  DATA_BAD_SHAPE: 'Invalid shape entry',
};

const ST = {
  root: 'font:12px/1.35 monospace;background:rgba(8,14,22,.78);color:#dbe7f3;' + 'border:1px solid rgba(120,160,200,.35);border-radius:6px;padding:4px 8px;' + 'margin:4px 0;max-width:360px',
  line: 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis',
  ok: 'color:#8fe3a1',
  bad: 'color:#ffb36b',
  issue: 'color:#f3d08a;white-space:normal;word-break:break-word',
  warn: 'color:#ff8f6b;font-weight:700;white-space:normal',
};

let lastKey = null;
let lastFrag = null;
let lastSig = '';
let lastHtml = '';
let cachedEl = null;

function esc(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function str(value, max) {
  if (typeof value === 'number' && Number.isFinite(value)) value = String(value);
  if (typeof value !== 'string') return '';
  return value.slice(0, max);
}

function plainText(html) {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseFragment(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const rawCounts = input.counts && typeof input.counts === 'object' && !Array.isArray(input.counts) ? input.counts : {};
  const counts = {};
  for (let i = 0; i < COUNT_KEYS.length; i++) {
    const k = COUNT_KEYS[i];
    const n = rawCounts[k];
    counts[k] = typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.min(Math.floor(n), 1000000000) : 0;
  }
  const v = (typeof input.v === 'string' ? input.v.slice(0, 32) : '') || 'unknown';
  const issues = [];
  const rawIssues = Array.isArray(input.issues) ? input.issues : [];
  for (let i = 0; i < rawIssues.length && issues.length < MAX_ISSUES; i++) {
    const it = rawIssues[i];
    if (!it || typeof it !== 'object' || Array.isArray(it)) continue;
    issues.push({
      c: str(it.c, 64) || 'UNKNOWN',
      rule: str(it.rule, 64),
      id: str(it.id, 120),
      path: str(it.path, 120),
    });
  }
  const mismatch = input.mismatch === true;
  const expect = str(input.expect, 32) || (mismatch ? 'unknown' : '');
  return { ok: input.ok === true, v, counts, issues, mismatch, expect };
}

export function versionLine(fragment) {
  const frag = parseFragment(fragment);
  if (!frag) return '';
  let status;
  if (frag.mismatch) status = 'version differs';
  else if (frag.issues.length) status = `${frag.issues.length} issue${frag.issues.length === 1 ? '' : 's'}`;
  else if (frag.ok) status = 'ok';
  else status = 'not ok';
  return `Data: ${frag.v} ${status}`;
}

export function issueLines(fragment, limit = 8) {
  const frag = parseFragment(fragment);
  if (!frag) return [];
  const cap = typeof limit === 'number' && Number.isFinite(limit) ? Math.max(0, Math.min(MAX_ISSUES, Math.floor(limit))) : MAX_ISSUES;
  const out = [];
  for (let i = 0; i < frag.issues.length && i < cap; i++) {
    const it = frag.issues[i];
    const known = Object.prototype.hasOwnProperty.call(CODE_TEXT, it.c);
    let head;
    if (known) head = `${it.c}: ${CODE_TEXT[it.c]}`;
    else head = it.c || 'unknown issue';
    const meta = [];
    if (it.id) meta.push(`id ${it.id}`);
    if (it.path) meta.push(`path ${it.path}`);
    if (it.rule) meta.push(`rule ${it.rule}`);
    const suffix = meta.length ? ` (${meta.join(', ')})` : '';
    out.push(`${head}${suffix}`);
  }
  return out;
}

export function panelHtml(fragment) {
  const frag = parseFragment(fragment);
  if (!frag) return '';
  const parts = [];
  if (frag.mismatch) {
    const expected = frag.expect || 'unknown';
    parts.push(`<div style="${ST.warn}" role="alert">\u26a0 Data version differs ` + `(server ${esc(frag.v)}, expected ${esc(expected)})</div>`);
  }
  const good = frag.ok && !frag.mismatch && frag.issues.length === 0;
  const mark = good ? '\u2713' : '\u2717';
  const markStyle = good ? ST.ok : ST.bad;
  parts.push(
    `<div style="${ST.line}"><span style="${markStyle};font-weight:700">${mark}</span> ` + `Data: ${esc(frag.v)} \u00b7 ${frag.counts.pokemon} pokemon / ` + `${frag.counts.moves} moves</div>`,
  );
  const lines = issueLines(frag, MAX_ISSUES);
  for (let i = 0; i < lines.length; i++) {
    parts.push(`<div style="${ST.issue}">${esc(lines[i])}</div>`);
  }
  return parts.join('');
}

function stateKey(state) {
  if (!state || typeof state !== 'object') return '';
  const id = state.id != null ? state.id : '';
  const seed = state.seed != null ? state.seed : '';
  return `${id}|${seed}`;
}

function pickRaw(state, f) {
  if (f && typeof f === 'object' && !Array.isArray(f)) {
    if (Object.prototype.hasOwnProperty.call(f, 'data-contract')) return f['data-contract'];
    if (f.v !== undefined || f.counts !== undefined || f.issues !== undefined) return f;
  }
  if (state && typeof state === 'object' && state.f && typeof state.f === 'object' && !Array.isArray(state.f) && Object.prototype.hasOwnProperty.call(state.f, 'data-contract')) {
    return state.f['data-contract'];
  }
  return undefined;
}

function sigOf(frag) {
  let sig = `${frag.v}|${frag.ok ? 1 : 0}|${frag.mismatch ? 1 : 0}|${frag.expect}`;
  for (let i = 0; i < frag.issues.length; i++) {
    const it = frag.issues[i];
    sig += `|${it.c},${it.rule},${it.id},${it.path}`;
  }
  return sig;
}

function findRoot() {
  if (typeof document === 'undefined' || !document) return null;
  if (typeof document.getElementById !== 'function') return null;
  const el = document.getElementById(ROOT_ID);
  if (el) cachedEl = el;
  return el || null;
}

function ensureRoot() {
  const existing = findRoot();
  if (existing) return existing;
  if (typeof document === 'undefined' || !document) return null;
  if (typeof document.createElement !== 'function') return null;
  let host = null;
  if (typeof document.getElementById === 'function') host = document.getElementById('hud');
  if (!host || typeof host.appendChild !== 'function') return null;
  const el = document.createElement('div');
  if (!el || typeof el !== 'object') return null;
  el.id = ROOT_ID;
  if (typeof el.setAttribute === 'function') {
    el.setAttribute('id', ROOT_ID);
    el.setAttribute('aria-live', 'polite');
  }
  host.appendChild(el);
  cachedEl = el;
  return el;
}

function applyRoot(el, frag, html) {
  if (!el) return;
  if (el.style && typeof el.style === 'object') el.style.cssText = ST.root;
  else if (typeof el.setAttribute === 'function') el.setAttribute('style', ST.root);
  if (frag && frag.mismatch) {
    if (typeof el.setAttribute === 'function') el.setAttribute('data-contract-mismatch', '1');
  } else if (typeof el.removeAttribute === 'function') {
    el.removeAttribute('data-contract-mismatch');
  } else if (typeof el.setAttribute === 'function') {
    el.setAttribute('data-contract-mismatch', '');
  }
  if (html === '' && lastHtml === '' && el.innerHTML === '') return;
  lastHtml = html || '';
  if ('innerHTML' in el || typeof el.innerHTML === 'string') {
    el.innerHTML = html || '';
  } else if ('textContent' in el) {
    el.textContent = plainText(html || '');
  }
}

function syncExisting(frag) {
  if (typeof document === 'undefined' || !document) return;
  const el = findRoot();
  if (!el) return;
  cachedEl = el;
  if (!frag) {
    applyRoot(el, null, '');
    if (el.style && typeof el.style === 'object') el.style.display = 'none';
    return;
  }
  if (el.style && typeof el.style === 'object') el.style.display = '';
  applyRoot(el, frag, panelHtml(frag));
}

function fragForState(state) {
  if (state == null) return lastFrag;
  const key = stateKey(state);
  if (key !== lastKey) {
    lastKey = key;
    lastFrag = null;
    lastSig = '';
    lastHtml = '';
  }
  const hasF = typeof state === 'object' && state.f && typeof state.f === 'object' && !Array.isArray(state.f);
  if (!hasF) return lastFrag;
  if (!Object.prototype.hasOwnProperty.call(state.f, 'data-contract')) {
    lastFrag = null;
    lastSig = '';
    return null;
  }
  const parsed = parseFragment(state.f['data-contract']);
  if (!parsed) return lastFrag;
  lastFrag = parsed;
  lastSig = sigOf(parsed);
  return parsed;
}

export function onSnapshot(state, f) {
  try {
    const key = stateKey(state);
    if (key !== lastKey) {
      lastKey = key;
      lastFrag = null;
      lastSig = '';
      lastHtml = '';
    }
    const raw = pickRaw(state, f);
    if (raw == null) {
      if (lastFrag) {
        lastFrag = null;
        lastSig = '';
        syncExisting(null);
      }
      return;
    }
    const parsed = parseFragment(raw);
    if (!parsed) return;
    lastFrag = parsed;
    const sig = sigOf(parsed);
    if (sig === lastSig) return;
    lastSig = sig;
    syncExisting(parsed);
  } catch (err) {
    // snapshot hook must never throw into the frame loop
  }
}

export function panel(state) {
  try {
    const frag = fragForState(state);
    if (!frag) {
      const el = findRoot();
      if (el) applyRoot(el, null, '');
      return '';
    }
    const html = panelHtml(frag);
    const el = ensureRoot();
    if (el) applyRoot(el, frag, html);
    return html;
  } catch (err) {
    return '';
  }
}

export default { id: ID, on: true, onSnapshot, panel };
