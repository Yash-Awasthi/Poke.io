import { COLORS } from '../tokens.js';

const ID = 'recast-chain';
const ROOT_ID = 'feat-recast-chain';
const LABEL_MAX = 16;
const PIP_MAX = 8;
const WARN_BELOW = 100;
const OVER_MAX = 4; // shared RECAST.max: n > 4 is overuse (multFor returns overPenalty)
const FONT = 'bold 12px sans-serif';
const PIP_W = 8;
const PIP_H = 10;
const PIP_GAP = 3;
const PAD = 6;
const STRIP_H = 24;

const UI = { row: null, t: -Infinity, stale: false, el: null, html: '', lastSig: '' };

function isObj(v) {
  return !!v && typeof v === 'object';
}

function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function text16(v) {
  if (typeof v === 'string') return v.slice(0, LABEL_MAX);
  if (isNum(v)) return String(v).slice(0, LABEL_MAX);
  return '';
}

function parseRow(raw) {
  if (!Array.isArray(raw) || raw.length < 3) return null;
  if (typeof raw[0] !== 'string' && !isNum(raw[0])) return null;
  if (!isNum(raw[1]) || !isNum(raw[2])) return null;
  let mult100 = raw[2];
  // Merged shared seam emits x10 integer (mult10 = round(mult * 10): 11 => x1.10, 9 => x0.90).
  // Normalize once to x100; tolerate a decimal `mult` or x100 integer in tests/older rows.
  if (!Number.isInteger(mult100)) mult100 = Math.round(mult100 * 100);
  else if (mult100 > 0 && mult100 < 20) mult100 = mult100 * 10;
  const rem = raw.length > 3 && isNum(raw[3]) && raw[3] >= 0 ? raw[3] : null;
  return {
    mv: text16(raw[0]),
    n: Math.max(0, Math.trunc(raw[1])),
    mult10: Math.max(0, Math.round(mult100)),
    rem,
  };
}

function rowFrom(f, id) {
  if (!isObj(f) || id == null) return null;
  const frag = f[ID];
  const map = isObj(frag) ? frag.p : null;
  if (!isObj(map)) return null;
  return parseRow(map[String(id)]);
}

function formatMult(mult10) {
  return ('x' + (mult10 / 100).toFixed(2)).slice(0, 12);
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, ch => {
    if (ch === '&') return '&amp;';
    if (ch === '<') return '&lt;';
    if (ch === '>') return '&gt;';
    if (ch === '"') return '&quot;';
    return '&#39;';
  });
}

function setCtx(ctx, key, value) {
  try {
    ctx[key] = value;
  } catch {}
}

function callCtx(ctx, name, ...args) {
  try {
    if (ctx && typeof ctx[name] === 'function') return ctx[name](...args);
  } catch {}
  return null;
}

export function onSnapshot(state, f) {
  try {
    const snapT = state?.snap?.t;
    if (isNum(snapT)) {
      if (isNum(UI.t) && snapT < UI.t) {
        UI.row = null;
        UI.stale = false;
        UI.lastSig = '';
        UI.html = '';
      }
      UI.t = snapT;
    }
    const id = state?.id;
    if (id == null) {
      UI.row = null;
      UI.stale = true;
      return;
    }
    const row = rowFrom(f, id);
    if (!row) {
      UI.row = null;
      UI.stale = true;
      return;
    }
    UI.row = row;
    UI.stale = false;
  } catch {
    UI.row = null;
    UI.stale = true;
  }
}

export function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me || !UI.row || state.replay === true || state.menu === true) return;
  const row = UI.row;
  const pips = Math.min(PIP_MAX, row.n);
  const warn = row.n > OVER_MAX || row.mult10 < WARN_BELOW;
  const W = isNum(state.W) && state.W > 0 ? state.W : 0;
  const H = isNum(state.H) && state.H > 0 ? state.H : 0;
  const marginX = Math.max(8, Math.min(16, W ? W * 0.02 : 12));
  const marginY = Math.max(8, Math.min(16, H ? H * 0.02 : 12));
  const stripW = PAD * 2 + pips * (PIP_W + PIP_GAP) + 42;
  const x = marginX;
  const y = H > 0 ? Math.max(marginY, H - marginY - STRIP_H) : marginY;
  const pipColor = warn ? COLORS.red : COLORS.info;
  const textColor = warn ? COLORS.red : COLORS.onDark;
  const multText = formatMult(row.mult10);

  callCtx(ctx, 'save');
  setCtx(ctx, 'font', FONT);
  setCtx(ctx, 'textBaseline', 'middle');
  setCtx(ctx, 'fillStyle', COLORS.toastBg);
  callCtx(ctx, 'fillRect', x, y, stripW, STRIP_H);

  setCtx(ctx, 'fillStyle', pipColor);
  const py = y + (STRIP_H - PIP_H) / 2;
  for (let i = 0; i < pips; i++) {
    callCtx(ctx, 'fillRect', x + PAD + i * (PIP_W + PIP_GAP), py, PIP_W, PIP_H);
  }

  setCtx(ctx, 'fillStyle', textColor);
  const tx = x + PAD + pips * (PIP_W + PIP_GAP) + 4;
  callCtx(ctx, 'fillText', multText, tx, y + STRIP_H / 2);
  callCtx(ctx, 'restore');
}

function playerRow(state, id) {
  const p = state?.snap?.p;
  if (Array.isArray(p)) {
    for (let i = 0; i < p.length; i++) {
      const r = p[i];
      if (isObj(r) && (r.i === id || r.id === id)) return r;
    }
    if (isNum(id) && isObj(p[id])) return p[id];
    return null;
  }
  if (isObj(p)) return p[String(id)] ?? p[id] ?? null;
  return null;
}

function resolveName(state, row) {
  const id = state?.id ?? (isObj(state?.me) ? state.me.id : state.me);
  const pr = playerRow(state, id);
  const pmv = isObj(pr) && typeof pr.mv === 'string' ? pr.mv : '';
  let mdName = '';
  const tables = [state?.moves, state?.moveData, state?.snap?.m];
  for (let i = 0; i < tables.length && !mdName; i++) {
    const md = tables[i];
    if (!isObj(md)) continue;
    const hit = md[row.mv] ?? md[String(row.mv)];
    if (typeof hit === 'string' && hit) mdName = hit;
    else if (isObj(hit) && typeof hit.name === 'string' && hit.name) mdName = hit.name;
  }
  const fallback = row.mv || String(id ?? '');
  return text16(pmv || mdName || fallback);
}

function resolveRow(state) {
  if (state.menu === true || state.replay === true) return null;
  if (UI.row) return UI.row;
  if (UI.stale) return null;
  const id = state?.id ?? (isObj(state?.me) ? state.me.id : state.me);
  const f = state?.snap?.f ?? state?.f;
  return rowFrom(f, id);
}

function ensureRoot(doc) {
  const hud = typeof doc.getElementById === 'function' ? doc.getElementById('hud') : null;
  if (!hud) return null;
  let root = UI.el;
  if (root && root.parentNode !== hud) root = null;
  if (!root && typeof doc.getElementById === 'function') root = doc.getElementById(ROOT_ID);
  if (!root) {
    if (typeof doc.createElement !== 'function') return null;
    root = doc.createElement('div');
  }
  if (!root) return null;
  try {
    root.id = ROOT_ID;
    if (root.style) {
      root.style.cssText = [
        'padding:6px 8px',
        'border:2px solid ' + COLORS.trim,
        'border-radius:4px',
        'background:' + COLORS.surface,
        'color:' + COLORS.ink,
        'font:bold 8px monospace',
        'line-height:1.5',
      ].join(';');
    }
  } catch {}
  if (root.parentNode !== hud) {
    if (typeof hud.appendChild !== 'function') return null;
    try {
      hud.appendChild(root);
    } catch {
      return null;
    }
  }
  if (UI.el !== root) {
    UI.el = root;
    UI.lastSig = '';
    UI.html = '';
  }
  return root;
}

function buildHtml(row, name) {
  const multText = formatMult(row.mult10);
  const over = row.mult10 < WARN_BELOW;
  const parts = [
    '<div data-k="mv">' + esc(name) + '</div>',
    '<div data-k="stacks">Stacks ' + row.n + '</div>',
    '<div data-k="mult"' + (over ? ' style="color:' + COLORS.red + '"' : '') + '>Multiplier ' + multText + '</div>',
  ];
  if (row.rem != null) parts.push('<div data-k="window">Window ' + esc(row.rem) + '</div>');
  if (over) parts.push('<div data-k="over" style="color:' + COLORS.red + '">Overused</div>');
  return parts.join('');
}

export function panel(state) {
  try {
    if (typeof document === 'undefined' || !document || !state) return null;
    const root = ensureRoot(document);
    if (!root) return null;
    const row = resolveRow(state);
    const name = row ? resolveName(state, row) : '';
    const sig = row ? [row.mv, row.n, row.mult10, row.rem == null ? '' : row.rem, name].join('|') : 'none';
    if (sig !== UI.lastSig) {
      UI.lastSig = sig;
      if (!row) {
        UI.html = '';
        try {
          root.innerHTML = '';
          root.hidden = true;
        } catch {}
      } else {
        const html = buildHtml(row, name);
        UI.html = html;
        try {
          root.innerHTML = html;
          root.hidden = false;
        } catch {}
      }
    }
    return root;
  } catch {
    return null;
  }
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
