import { TYPE_UI, STATUS_UI, typeUi, paintType, COLORS } from '../tokens.js';
const STORAGE_KEY = 'cvd',
  EVENT_NAME = 'pk-cvd',
  SVG_NS = 'http://www.w3.org/2000/svg';
const TYPE_NAMES = Object.freeze(Object.keys(TYPE_UI));
const STATUS_KEYS = Object.freeze(Object.keys(STATUS_UI));
export const SHAPES = Object.freeze(['circle', 'triangle', 'square', 'diamond', 'plus', 'cross', 'star', 'hex']);
export const TYPE_SHAPE = Object.freeze({
  normal: 0,
  fire: 1,
  water: 2,
  electric: 3,
  grass: 4,
  ice: 5,
  fighting: 6,
  poison: 7,
  ground: 0,
  flying: 1,
  psychic: 2,
  bug: 3,
  rock: 4,
  ghost: 5,
  dragon: 6,
  dark: 7,
  steel: 0,
  fairy: 1,
});
export const STATUS_SHAPE = Object.freeze({
  burn: 4,
  poison: 6,
  paralysis: 5,
  sleep: 0,
  freeze: 3,
  confusion: 2,
  trap: 7,
  'leech-seed': 3,
});
const CODE_TO_TYPE = Object.create(null),
  BG_TO_TYPE = Object.create(null);
for (const t of TYPE_NAMES) {
  CODE_TO_TYPE[TYPE_UI[t].code] = t;
  BG_TO_TYPE[String(TYPE_UI[t].bg).trim().toLowerCase()] = t;
}
const GLYPH_CSS = `
.feat-cvd-glyph { display: inline-flex; align-items: center; justify-content: center; width: 1.35em; height: 1.35em; margin-right: 3px; vertical-align: middle; }
.feat-cvd-glyph svg { width: 100%; height: 100%; display: block; }
.feat-cvd-legend { position: fixed; right: 12px; bottom: 12px; z-index: 1000; max-width: min(460px, calc(100vw - 24px)); max-height: min(72vh, 600px); overflow: auto; padding: 10px 12px; border: 1px solid var(--pk-border, currentColor); border-radius: 8px; background: var(--pk-panel, Canvas); color: var(--pk-ink, CanvasText); font-size: 12px; }
.feat-cvd-legend[hidden] { display: none; }
.feat-cvd-legend-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 8px; }
.feat-cvd-legend-head h3 { margin: 0; font-size: 1em; }
.feat-cvd-legend-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(122px, 1fr)); gap: 4px 8px; }
.feat-cvd-legend-item { display: flex; align-items: center; gap: 5px; padding: 3px 5px; border-radius: 4px; background: var(--pk-type-bg, Canvas); color: var(--pk-type-fg, CanvasText); }
.feat-cvd-legend-glyph { display: inline-flex; align-items: center; justify-content: center; width: 1.25em; height: 1.25em; flex: none; }
.feat-cvd-legend-glyph svg { width: 100%; height: 100%; display: block; }
.feat-cvd-legend-code { font-weight: 700; }
.feat-cvd-legend-name { opacity: 0.85; }
.feat-cvd-legend-sub { margin: 10px 4px 4px; font-weight: 700; }
.feat-cvd-legend-status { display: flex; flex-wrap: wrap; gap: 4px 8px; }
`.trim();
const UI = {
  on: false,
  inited: false,
  snap: null,
  rawOn: null,
  worldKey: null,
  lastRead: -Infinity,
  lastAnnotate: -Infinity,
  scheduled: null,
  observer: null,
  observed: null,
  legend: null,
  legendOpen: false,
  button: null,
  svgCache: new Map(),
};

function own(obj, key) {
  return !!obj && Object.prototype.hasOwnProperty.call(obj, key);
}
function finite(v) {
  return typeof v === 'number' && Number.isFinite(v);
}
function nowMs() {
  try {
    if (typeof performance !== 'undefined' && performance && typeof performance.now === 'function') return performance.now();
  } catch {}
  try {
    return Date.now();
  } catch {
    return 0;
  }
}
function shapeName(shape) {
  if (typeof shape === 'number' && Number.isInteger(shape) && shape >= 0 && shape < SHAPES.length) return SHAPES[shape];
  return typeof shape === 'string' && SHAPES.indexOf(shape) !== -1 ? shape : null;
}
function readEnabledRaw() {
  let on = false;
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEY) === '1') on = true;
  } catch {}
  try {
    const root = typeof document !== 'undefined' && document ? document.documentElement : null;
    if (root && root.dataset && root.dataset.cvd === 'on') on = true;
  } catch {}
  return on;
}
function isConnected(el) {
  if (!el) return false;
  if (typeof el.isConnected === 'boolean') return el.isConnected;
  try {
    return !!(document.documentElement && document.documentElement.contains && document.documentElement.contains(el));
  } catch {
    return false;
  }
}
function svgEl(name, attrs) {
  const node = document.createElementNS(SVG_NS, name);
  if (attrs)
    for (const k of Object.keys(attrs)) {
      try {
        node.setAttribute(k, attrs[k]);
      } catch {}
    }
  return node;
}
function buildShapeSvg(index) {
  const svg = svgEl('svg', { viewBox: '0 0 14 14', width: '14', height: '14', 'aria-hidden': 'true', focusable: 'false' });
  const name = shapeName(index);
  let node = null;
  if (name === 'circle') node = svgEl('circle', { cx: '7', cy: '7', r: '5.2', fill: 'currentColor' });
  else if (name === 'triangle') node = svgEl('polygon', { points: '7,1.4 12.6,12 1.4,12', fill: 'currentColor' });
  else if (name === 'square') node = svgEl('rect', { x: '1.8', y: '1.8', width: '10.4', height: '10.4', rx: '0.6', fill: 'currentColor' });
  else if (name === 'diamond') node = svgEl('polygon', { points: '7,1.2 12.8,7 7,12.8 1.2,7', fill: 'currentColor' });
  else if (name === 'plus') node = svgEl('polygon', { points: '5.4,1.4 8.6,1.4 8.6,5.4 12.6,5.4 12.6,8.6 8.6,8.6 8.6,12.6 5.4,12.6 5.4,8.6 1.4,8.6 1.4,5.4 5.4,5.4', fill: 'currentColor' });
  else if (name === 'star') node = svgEl('polygon', { points: '7,1.2 8.47,4.98 12.52,5.21 9.38,7.77 10.41,11.69 7,9.5 3.59,11.69 4.62,7.77 1.48,5.21 5.53,4.98', fill: 'currentColor' });
  else if (name === 'hex') node = svgEl('polygon', { points: '7,1.2 12.02,4.1 12.02,9.9 7,12.8 1.98,9.9 1.98,4.1', fill: 'currentColor' });
  else if (name === 'cross') {
    const a = { stroke: 'currentColor', 'stroke-width': '2.2', 'stroke-linecap': 'round', fill: 'none' };
    svg.appendChild(svgEl('line', { ...a, x1: '2.6', y1: '2.6', x2: '11.4', y2: '11.4' }));
    node = svgEl('line', { ...a, x1: '11.4', y1: '2.6', x2: '2.6', y2: '11.4' });
  }
  if (node) svg.appendChild(node);
  return svg;
}
function shapeNode(index) {
  try {
    if (typeof document === 'undefined' || !document || typeof document.createElementNS !== 'function') return null;
    const i = finite(index) && index >= 0 && index < SHAPES.length ? Math.floor(index) : 0;
    let base = UI.svgCache.get(i);
    if (!base) {
      base = buildShapeSvg(i);
      UI.svgCache.set(i, base);
    }
    return typeof base.cloneNode === 'function' ? base.cloneNode(true) : base;
  } catch {
    return null;
  }
}

function legendItem(shape, codeText, nameText, bg, fg) {
  const item = document.createElement('div');
  item.className = 'feat-cvd-legend-item';
  if (bg) {
    try {
      item.style.setProperty('--pk-type-bg', bg);
      item.style.setProperty('--pk-type-fg', fg);
    } catch {}
  }
  const icon = document.createElement('span'),
    code = document.createElement('span'),
    name = document.createElement('span');
  icon.className = 'feat-cvd-legend-glyph';
  icon.setAttribute('aria-hidden', 'true');
  const svg = shapeNode(shape);
  if (svg) icon.appendChild(svg);
  code.className = 'feat-cvd-legend-code';
  code.textContent = codeText;
  name.className = 'feat-cvd-legend-name';
  name.textContent = nameText;
  item.append(icon, code, name);
  return item;
}
function buildLegend() {
  const legend = document.createElement('div');
  legend.id = 'feat-cvd-legend';
  legend.className = 'feat-cvd-legend';
  legend.setAttribute('role', 'dialog');
  legend.setAttribute('aria-modal', 'false');
  legend.setAttribute('aria-labelledby', 'feat-cvd-legend-title');
  legend.hidden = true;
  const head = document.createElement('div'),
    title = document.createElement('h3'),
    close = document.createElement('button');
  head.className = 'feat-cvd-legend-head';
  title.id = 'feat-cvd-legend-title';
  title.textContent = 'Type shapes';
  close.type = 'button';
  close.id = 'feat-cvd-legend-close';
  close.className = 'btn small';
  close.textContent = 'Close';
  close.onclick = () => hideLegend(true);
  head.append(title, close);
  const grid = document.createElement('div');
  grid.className = 'feat-cvd-legend-grid';
  for (const t of TYPE_NAMES) {
    const item = legendItem(TYPE_SHAPE[t] ?? 0, typeUi(t).code, t);
    try {
      paintType(item, t);
    } catch {}
    grid.appendChild(item);
  }
  const sub = document.createElement('div');
  sub.className = 'feat-cvd-legend-sub';
  sub.textContent = 'Status shapes';
  const statusRow = document.createElement('div');
  statusRow.className = 'feat-cvd-legend-status';
  for (const s of STATUS_KEYS) {
    const su = STATUS_UI[s];
    if (su) statusRow.appendChild(legendItem(STATUS_SHAPE[s] ?? 0, su.label, s.replace(/-/g, ' '), su.bg, su.fg));
  }
  legend.append(head, grid, sub, statusRow);
  return legend;
}
function hideLegend(focusBtn) {
  try {
    if (UI.legend) UI.legend.hidden = true;
    UI.legendOpen = false;
    if (UI.button && typeof UI.button.setAttribute === 'function') UI.button.setAttribute('aria-expanded', 'false');
    if (focusBtn && UI.button && typeof UI.button.focus === 'function') UI.button.focus();
  } catch {}
}
function ensureLegend() {
  try {
    let legend = UI.legend;
    if (!legend && typeof document.getElementById === 'function') legend = document.getElementById('feat-cvd-legend');
    if (!legend) legend = buildLegend();
    UI.legend = legend;
    if (!isConnected(legend)) {
      const parent = document.body || document.documentElement;
      if (parent && typeof parent.appendChild === 'function') parent.appendChild(legend);
    }
    if (!UI.legendOpen) legend.hidden = true;
    return legend;
  } catch {
    return null;
  }
}
function toggleLegend() {
  try {
    syncEnabled();
    if (!UI.on) {
      hideLegend(false);
      return;
    }
    mountChrome();
    if (!ensureLegend()) return;
    if (UI.legendOpen) {
      hideLegend(false);
      return;
    }
    UI.legend.hidden = false;
    UI.legendOpen = true;
    if (UI.button) UI.button.setAttribute('aria-expanded', 'true');
  } catch {}
}
function onKeyDown(ev) {
  try {
    if (UI.legendOpen && ev && (ev.key === 'Escape' || ev.key === 'Esc')) {
      hideLegend(true);
      if (typeof ev.preventDefault === 'function') ev.preventDefault();
    }
  } catch {}
}

function injectStyle() {
  try {
    if (document.getElementById('feat-cvd-glyph-css')) return;
    const style = document.createElement('style'),
      parent = document.head || document.documentElement;
    style.id = 'feat-cvd-glyph-css';
    style.textContent = GLYPH_CSS;
    if (parent && typeof parent.appendChild === 'function') parent.appendChild(style);
  } catch {}
}
function placeButton(btn) {
  try {
    const anchor = typeof document.getElementById === 'function' ? document.getElementById('menuSettingsBtn') : null;
    const host = typeof document.querySelector === 'function' ? document.querySelector('#menu .profileRow span') : null;
    if (anchor && anchor.parentNode && host && (host === anchor.parentNode || (typeof host.contains === 'function' && host.contains(anchor)))) {
      anchor.parentNode.insertBefore(btn, anchor.nextSibling || null);
      return true;
    }
    const target =
      host ||
      (typeof document.querySelector === 'function' ? document.querySelector('#menu .profileRow') : null) ||
      (typeof document.getElementById === 'function' ? document.getElementById('tools') : null);
    if (target && typeof target.appendChild === 'function') {
      target.appendChild(btn);
      return true;
    }
  } catch {}
  return false;
}
function mountChrome() {
  try {
    if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return false;
    let btn = UI.button;
    if (!btn && typeof document.getElementById === 'function') btn = document.getElementById('feat-cvd-legend-btn');
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'feat-cvd-legend-btn';
      btn.className = 'btn small';
      btn.textContent = 'TYPE SHAPES';
      btn.setAttribute('aria-controls', 'feat-cvd-legend');
    }
    btn.onclick = toggleLegend;
    btn.setAttribute('aria-expanded', UI.legendOpen ? 'true' : 'false');
    UI.button = btn;
    if (!isConnected(btn)) placeButton(btn);
    let legend = UI.legend;
    if (!legend && typeof document.getElementById === 'function') legend = document.getElementById('feat-cvd-legend');
    if (legend) {
      UI.legend = legend;
      if (!UI.legendOpen) legend.hidden = true;
    }
    return true;
  } catch {
    return false;
  }
}
function initGlyphs() {
  try {
    if (UI.inited) {
      mountChrome();
      return true;
    }
    if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return false;
    UI.inited = true;
    injectStyle();
    if (typeof document.addEventListener === 'function') document.addEventListener('keydown', onKeyDown);
    if (!UI.observer && typeof MutationObserver === 'function') {
      try {
        UI.observer = new MutationObserver(() => {
          if (UI.on) scheduleAnnotate();
        });
      } catch {
        UI.observer = null;
      }
    }
    mountChrome();
    if (UI.on) {
      annotate(document.body || document.documentElement || document);
      connectObserver();
    } else {
      hideLegend(false);
      removeGlyphs();
    }
    return true;
  } catch {
    return false;
  }
}
function ensureInit() {
  return UI.inited ? true : initGlyphs();
}

function removeGlyphs() {
  try {
    if (typeof document === 'undefined' || !document || typeof document.querySelectorAll !== 'function') return;
    const glyphs = document.querySelectorAll('.feat-cvd-glyph[data-feat-cvd]');
    for (let i = 0; i < glyphs.length; i++) {
      try {
        if (glyphs[i].parentNode) glyphs[i].parentNode.removeChild(glyphs[i]);
      } catch {}
    }
    const marked = document.querySelectorAll('[data-cvd-glyph]');
    for (let i = 0; i < marked.length; i++) {
      const el = marked[i];
      try {
        if (el.dataset) delete el.dataset.cvdGlyph;
      } catch {}
      try {
        if (typeof el.removeAttribute === 'function') el.removeAttribute('data-cvd-glyph');
      } catch {}
    }
  } catch {}
}
function inlineTypeBg(el) {
  try {
    const st = el && el.style;
    if (st && typeof st.getPropertyValue === 'function') {
      const v = String(st.getPropertyValue('--pk-type-bg') || '')
        .trim()
        .toLowerCase();
      if (v) return v;
    }
  } catch {}
  return '';
}
function typeOfElement(el) {
  try {
    let explicit = '';
    try {
      explicit = (el.dataset && el.dataset.cvdType) || '';
    } catch {}
    if (!explicit && typeof el.getAttribute === 'function') {
      try {
        explicit = el.getAttribute('data-cvd-type') || '';
      } catch {}
    }
    if (explicit && own(TYPE_UI, explicit)) return explicit;
    const bg = inlineTypeBg(el);
    if (bg) return BG_TO_TYPE[bg] || null;
    let text = '';
    try {
      text = String(el.textContent || '').trim();
    } catch {}
    if (text) return CODE_TO_TYPE[text] || CODE_TO_TYPE[text.toUpperCase()] || null;
  } catch {}
  return null;
}
function candidates(root) {
  const out = [];
  if (!root) return out;
  const sel = '[data-cvd-type]:not([data-cvd-glyph]), .badge:not([data-cvd-glyph]), .move:not([data-cvd-glyph])';
  try {
    if (root.nodeType === 1 && typeof root.matches === 'function' && !(root.hasAttribute && root.hasAttribute('data-cvd-glyph')) && root.matches(sel)) out.push(root);
  } catch {}
  try {
    if (typeof root.querySelectorAll === 'function') {
      const list = root.querySelectorAll(sel);
      for (let i = 0; i < list.length; i++) out.push(list[i]);
    }
  } catch {}
  return out;
}
function annotate(root) {
  try {
    if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return 0;
    let added = 0;
    for (const el of candidates(root || document.body || document.documentElement || document)) {
      if (!el || (typeof el.hasAttribute === 'function' && el.hasAttribute('data-cvd-glyph'))) continue;
      const type = typeOfElement(el);
      if (!type) continue;
      const svg = shapeNode(TYPE_SHAPE[type] ?? 0);
      if (!svg) continue;
      const glyph = document.createElement('span');
      glyph.className = 'feat-cvd-glyph';
      glyph.setAttribute('aria-hidden', 'true');
      glyph.setAttribute('data-feat-cvd', '1');
      glyph.appendChild(svg);
      try {
        if (typeof el.insertBefore === 'function') el.insertBefore(glyph, el.firstChild || null);
        else if (typeof el.appendChild === 'function') el.appendChild(glyph);
        else continue;
      } catch {
        continue;
      }
      try {
        if (el.dataset) el.dataset.cvdGlyph = type;
      } catch {}
      try {
        if (typeof el.setAttribute === 'function') el.setAttribute('data-cvd-glyph', type);
      } catch {}
      added++;
    }
    return added;
  } catch {
    return 0;
  }
}
function scheduleAnnotate() {
  if (UI.scheduled !== null) return;
  const run = () => {
    UI.scheduled = null;
    if (!UI.on) return;
    try {
      annotate(document.body || document.documentElement || document);
    } catch {}
  };
  try {
    if (typeof requestAnimationFrame === 'function') UI.scheduled = requestAnimationFrame(run);
    else if (typeof setTimeout === 'function') UI.scheduled = setTimeout(run, 16);
    else run();
  } catch {
    UI.scheduled = null;
    run();
  }
}
function connectObserver() {
  try {
    const root = typeof document !== 'undefined' && document ? document.body || document.documentElement : null;
    if (!UI.observer || !UI.on || !root || UI.observed === root) return;
    disconnectObserver();
    UI.observer.observe(root, { childList: true, subtree: true });
    UI.observed = root;
  } catch {}
}
function disconnectObserver() {
  try {
    if (UI.observer) UI.observer.disconnect();
  } catch {}
  UI.observed = null;
}

function setEnabled(next) {
  UI.on = !!next;
  try {
    if (typeof document === 'undefined' || !document) return UI.on;
    ensureInit();
    mountChrome();
    if (UI.on) {
      annotate(document.body || document.documentElement || document);
      connectObserver();
    } else {
      disconnectObserver();
      removeGlyphs();
      hideLegend(false);
    }
  } catch {}
  return UI.on;
}
function syncEnabled() {
  let raw = false;
  try {
    raw = readEnabledRaw();
  } catch {}
  if (UI.rawOn === null || raw !== UI.rawOn) {
    UI.rawOn = raw;
    if (UI.on !== raw) setEnabled(raw);
  }
  return UI.on;
}
function onCvdEvent(ev) {
  try {
    const d = ev ? ev.detail : undefined;
    let next;
    if (d && typeof d === 'object') {
      if (!own(d, 'on')) return;
      next = !!d.on;
    } else if (typeof d === 'boolean') next = d;
    else return;
    if (UI.rawOn === null) {
      try {
        UI.rawOn = readEnabledRaw();
      } catch {}
    }
    if (next !== UI.on) setEnabled(next);
    else if (next && typeof document !== 'undefined' && document) {
      ensureInit();
      mountChrome();
      annotate(document.body || document.documentElement || document);
      connectObserver();
    }
  } catch {}
}
function onSnapshot(state, f) {
  try {
    syncEnabled();
    const snap = state && typeof state === 'object' && state.snap && typeof state.snap === 'object' ? state.snap : null;
    let key = null;
    if (snap) {
      if (snap.wk !== undefined && snap.wk !== null) key = snap.wk;
      else if (snap.seed !== undefined && snap.seed !== null) key = snap.seed;
      else if (state && state.id !== undefined && state.id !== null) key = state.id;
    }
    if (UI.worldKey !== null && key !== null && key !== UI.worldKey) UI.snap = null;
    UI.worldKey = key;
    UI.snap = snap;
    if (UI.on && !UI.inited) ensureInit();
  } catch {
    try {
      UI.snap = state && typeof state === 'object' && state.snap ? state.snap : null;
    } catch {}
  }
}
function panel(state) {
  try {
    ensureInit();
    const now = nowMs();
    if (now - UI.lastRead >= 500) {
      UI.lastRead = now;
      syncEnabled();
      mountChrome();
      if (UI.on) connectObserver();
    }
    if (UI.on && now - UI.lastAnnotate >= 500) {
      UI.lastAnnotate = now;
      annotate(document.body || document.documentElement || document);
    }
    if (!UI.on && UI.legendOpen) hideLegend(false);
  } catch {}
}

function tracePolygon(ctx, pts) {
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}
export function drawShape(ctx, shape, x, y, r, fill, ink) {
  try {
    const name = shapeName(shape);
    if (!name || !ctx || typeof ctx !== 'object') return false;
    if (!finite(x) || !finite(y) || !finite(r) || r <= 0) return false;
    const req = ['beginPath', 'moveTo', 'lineTo', 'closePath', 'fill', 'stroke'];
    for (const k of req) if (typeof ctx[k] !== 'function') return false;
    ctx.fillStyle = fill;
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(1, r * 0.22);
    try {
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
    } catch {}
    ctx.beginPath();
    if (name === 'circle') {
      if (typeof ctx.arc !== 'function') return false;
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      return true;
    }
    if (name === 'triangle')
      tracePolygon(ctx, [
        [x, y - r],
        [x - r * 0.866, y + r * 0.5],
        [x + r * 0.866, y + r * 0.5],
      ]);
    else if (name === 'square') {
      const s = r * 0.86;
      tracePolygon(ctx, [
        [x - s, y - s],
        [x + s, y - s],
        [x + s, y + s],
        [x - s, y + s],
      ]);
    } else if (name === 'diamond')
      tracePolygon(ctx, [
        [x, y - r],
        [x + r, y],
        [x, y + r],
        [x - r, y],
      ]);
    else if (name === 'plus') {
      const t = r * 0.36;
      tracePolygon(ctx, [
        [x - t, y - r],
        [x + t, y - r],
        [x + t, y - t],
        [x + r, y - t],
        [x + r, y + t],
        [x + t, y + t],
        [x + t, y + r],
        [x - t, y + r],
        [x - t, y + t],
        [x - r, y + t],
        [x - r, y - t],
        [x - t, y - t],
      ]);
    } else if (name === 'cross') {
      const k = r * 0.78;
      ctx.moveTo(x - k, y - k);
      ctx.lineTo(x + k, y + k);
      ctx.moveTo(x + k, y - k);
      ctx.lineTo(x - k, y + k);
      ctx.stroke();
      return true;
    } else if (name === 'star' || name === 'hex') {
      const n = name === 'star' ? 10 : 6,
        pts = [];
      for (let i = 0; i < n; i++) {
        const rad = name === 'star' && i % 2 === 1 ? r * 0.45 : r;
        const a = -Math.PI / 2 + (i * Math.PI * 2) / n;
        pts.push([x + Math.cos(a) * rad, y + Math.sin(a) * rad]);
      }
      tracePolygon(ctx, pts);
    } else return false;
    ctx.fill();
    ctx.stroke();
    return true;
  } catch {
    return false;
  }
}

function drawWorld(ctx, cam, state) {
  try {
    if (!UI.on || !ctx || typeof ctx !== 'object') return false;
    const snap = UI.snap || (state && typeof state === 'object' ? state.snap : null);
    if (!snap || typeof snap !== 'object' || !Array.isArray(snap.p)) return false;
    const cm = cam && typeof cam === 'object' ? cam : {},
      cx = cm.x,
      cy = cm.y;
    const z = finite(cm.z) && cm.z > 0 ? cm.z : 1;
    let W = 0,
      H = 0;
    try {
      const sw = state ? state.W : 0,
        sh = state ? state.H : 0;
      W = finite(sw) && sw > 0 ? sw : ctx.canvas && finite(ctx.canvas.width) ? ctx.canvas.width : 0;
      H = finite(sh) && sh > 0 ? sh : ctx.canvas && finite(ctx.canvas.height) ? ctx.canvas.height : 0;
    } catch {}
    const canCull = finite(cx) && finite(cy) && W > 0 && H > 0;
    const halfW = canCull ? W / (2 * z) + 32 / z : Infinity,
      halfH = canCull ? H / (2 * z) + 48 / z : Infinity;
    const prevAlpha = typeof ctx.globalAlpha === 'number' ? ctx.globalAlpha : 1;
    let saved = false;
    try {
      if (typeof ctx.save === 'function') {
        ctx.save();
        saved = true;
      }
      try {
        ctx.globalAlpha = 1;
      } catch {}
      let drawn = 0;
      for (let i = 0; i < snap.p.length && drawn < 48; i++) {
        const p = snap.p[i];
        if (!p || typeof p !== 'object' || p.d || !finite(p.x) || !finite(p.y)) continue;
        if (canCull && (p.x < cx - halfW || p.x > cx + halfW || p.y < cy - halfH || p.y > cy + halfH)) continue;
        const pr = finite(p.r) && p.r > 0 ? p.r : 16;
        let rowDrawn = false;
        if (typeof p.s === 'string' && p.s) {
          const shape = own(STATUS_SHAPE, p.s) ? STATUS_SHAPE[p.s] : 0,
            sr = Math.max(4, Math.min(7, pr * 0.3));
          if (drawShape(ctx, shape, p.x + pr * 0.85, p.y - pr * 1.05, sr, COLORS.paper, COLORS.ink)) rowDrawn = true;
        }
        let wx = null;
        if (typeof p.wx === 'string') wx = p.wx;
        else if (p.wx && typeof p.wx === 'object' && typeof p.wx.t === 'string') wx = p.wx.t;
        if (wx && own(TYPE_SHAPE, wx) && drawShape(ctx, TYPE_SHAPE[wx], p.x - pr * 0.9, p.y - pr * 1.05, 4, COLORS.gold, COLORS.ink)) rowDrawn = true;
        if (rowDrawn) drawn++;
      }
      return true;
    } finally {
      if (saved) {
        try {
          ctx.restore();
        } catch {}
      }
      try {
        ctx.globalAlpha = prevAlpha;
      } catch {}
    }
  } catch {
    return false;
  }
}

function boot() {
  try {
    if (typeof window !== 'undefined' && window && typeof window.addEventListener === 'function') window.addEventListener(EVENT_NAME, onCvdEvent);
  } catch {}
  try {
    if (typeof document !== 'undefined' && document) {
      if (document.readyState === 'loading' && typeof document.addEventListener === 'function')
        document.addEventListener(
          'DOMContentLoaded',
          () => {
            try {
              initGlyphs();
              syncEnabled();
            } catch {}
          },
          { once: true },
        );
      else {
        initGlyphs();
        syncEnabled();
      }
    }
  } catch {}
}
boot();
export default { id: 'cvd-glyphs', on: true, onSnapshot, drawWorld, panel };
