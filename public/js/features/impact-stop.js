import { COLORS } from '../tokens.js';

export const ID = 'impact-stop';
const KEY = 'impactStop';
const MODES = Object.freeze(['compose', 'replace', 'off']);
const DEFAULTS = Object.freeze({ on: true, mode: 'compose' });

export const UI = {
  on: true,
  mode: 'compose',
  left: 0,
  count: 0,
  has: false,
  lastT: null,
  now: null,
  pendingSig: '',
  remoteSig: '',
};

let cfg = readCfg();
let lastState = null;
let dom = null;

export function getCfg() {
  return { on: cfg.on, mode: cfg.mode };
}

function cfgSig(c) {
  return (c && c.on ? '1' : '0') + ':' + (c && c.mode === 'replace' ? 'replace' : 'compose');
}

function normMode(mode, fallback) {
  return typeof mode === 'string' && MODES.includes(mode) ? mode : fallback;
}

export function readCfg() {
  const out = { ...DEFAULTS };
  try {
    if (typeof localStorage === 'undefined') return out;
    const raw = localStorage.getItem(KEY);
    if (!raw) return out;
    const saved = JSON.parse(raw);
    if (saved && typeof saved === 'object') {
      if (typeof saved.on === 'boolean') out.on = saved.on;
      if (typeof saved.mode === 'string' && MODES.includes(saved.mode)) out.mode = saved.mode;
    }
  } catch {}
  return out;
}

export function applyDataset() {
  try {
    if (typeof document === 'undefined' || !document.documentElement) return;
    const data = document.documentElement.dataset;
    if (data) data.impactStop = cfg.on && cfg.mode !== 'off' ? 'on' : 'off';
  } catch {}
}

export function applyCfgToDom() {
  if (!dom || !dom.ctrls) return;
  try {
    if (dom.ctrls.on) dom.ctrls.on.checked = !!cfg.on;
    if (dom.ctrls.mode) dom.ctrls.mode.value = cfg.mode === 'replace' ? 'replace' : 'compose';
  } catch {}
}

function persistCfg() {
  UI.remoteSig = UI.remoteSig || '';
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify({ on: cfg.on, mode: cfg.mode }));
  } catch {}
}

function dispatchCfg() {
  try {
    const Ctor = typeof CustomEvent === 'function' ? CustomEvent : typeof window !== 'undefined' ? window.CustomEvent : null;
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof Ctor === 'function') {
      window.dispatchEvent(new Ctor('pk-impact-stop', { detail: { on: cfg.on, mode: cfg.mode } }));
    }
  } catch {}
}

function sendCfg() {
  try {
    if (!lastState || lastState.inGame !== true || lastState.menu === true || lastState.replay === true) return;
    if (typeof lastState.send !== 'function') return;
    lastState.send({ f: ID, op: 'set', on: cfg.on, mode: cfg.mode });
  } catch {}
}

export function writeCfg(next) {
  const prevSig = cfgSig(cfg);
  const on = next && typeof next.on === 'boolean' ? next.on : cfg.on;
  const mode = normMode(next && next.mode, cfg.mode);
  const sig = cfgSig({ on, mode });
  cfg = { on, mode };
  if (sig === prevSig) {
    applyCfgToDom();
    return false;
  }
  UI.pendingSig = sig;
  persistCfg();
  applyDataset();
  applyCfgToDom();
  dispatchCfg();
  sendCfg();
  return true;
}

function readDomCfg() {
  const out = { on: cfg.on, mode: cfg.mode };
  if (!dom || !dom.ctrls) return out;
  if (dom.ctrls.on) out.on = !!dom.ctrls.on.checked;
  if (dom.ctrls.mode) out.mode = normMode(dom.ctrls.mode.value, cfg.mode);
  return out;
}

function onToggle() {
  writeCfg(readDomCfg());
}

function make(tag) {
  return typeof document.createElement === 'function' ? document.createElement(tag) : null;
}

function ensureControls(fs) {
  let cb = null;
  let sel = null;
  try {
    if (typeof document.getElementById === 'function') {
      cb = document.getElementById('featImpactStopOn');
      sel = document.getElementById('featImpactStopMode');
    }
  } catch {}
  if (!cb && typeof fs.querySelector === 'function') cb = fs.querySelector('#featImpactStopOn');
  if (!sel && typeof fs.querySelector === 'function') sel = fs.querySelector('#featImpactStopMode');

  if (!cb) {
    const label = make('label');
    if (label) {
      label.className = 'chk';
      label.htmlFor = 'featImpactStopOn';
      label.style.background = COLORS.paper;
      label.style.color = COLORS.ink;
      cb = make('input');
      if (cb) {
        cb.type = 'checkbox';
        cb.id = 'featImpactStopOn';
        label.appendChild(cb);
        label.appendChild(document.createTextNode(' Freeze on heavy hits'));
      }
      fs.appendChild(label);
    }
  }
  if (!sel) {
    const label = make('label');
    if (label) {
      label.className = 'chk';
      label.htmlFor = 'featImpactStopMode';
      label.style.background = COLORS.paper;
      label.style.color = COLORS.ink;
      sel = make('select');
      if (sel) {
        sel.id = 'featImpactStopMode';
        for (const [value, text] of [
          ['compose', 'Compose with juice'],
          ['replace', 'Replace juice freeze'],
        ]) {
          const opt = make('option');
          if (!opt) continue;
          opt.value = value;
          opt.textContent = text;
          sel.appendChild(opt);
        }
        label.appendChild(sel);
      }
      fs.appendChild(label);
    }
  }
  const ctrls = {};
  if (cb) {
    ctrls.on = cb;
    cb.onchange = onToggle;
  }
  if (sel) {
    ctrls.mode = sel;
    sel.onchange = onToggle;
  }
  return { cb, sel, ctrls };
}

export function ensureDom() {
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return;
  try {
    let box = null;
    try {
      box = document.querySelector('#settings .setBox');
    } catch {}
    if (!box) {
      dom = null;
      return;
    }
    let fs = null;
    if (typeof document.getElementById === 'function') fs = document.getElementById('feat-impact-stop-options');
    if (!fs) {
      fs = make('fieldset');
      if (!fs) {
        dom = null;
        return;
      }
      fs.id = 'feat-impact-stop-options';
      fs.style.border = `1px solid ${COLORS.trim}`;
      fs.style.background = COLORS.sunken;
      fs.style.color = COLORS.ink;
      fs.style.borderRadius = '6px';
      fs.style.padding = '6px 10px';
      fs.style.margin = '8px 0';
      fs.style.display = 'grid';
      fs.style.gap = '2px';

      const legend = make('legend');
      if (legend) {
        legend.textContent = 'Impact stop';
        legend.style.color = COLORS.ink;
        legend.style.fontWeight = '600';
        fs.appendChild(legend);
      }
      const actions = typeof box.querySelector === 'function' ? box.querySelector('.actions') : null;
      if (actions && actions.parentNode === box) box.insertBefore(fs, actions);
      else box.appendChild(fs);
    }
    const { ctrls } = ensureControls(fs);
    dom = { box, fs, ctrls };
    applyCfgToDom();
    applyDataset();
  } catch {}
}

export function parseFragment(f) {
  try {
    const frag = f && typeof f === 'object' ? f[ID] : null;
    const s = frag && typeof frag === 'object' ? frag.s : null;
    if (!Array.isArray(s) || s.length < 4) return null;
    if (s[0] !== 0 && s[0] !== 1) return null;
    if (s[1] !== 0 && s[1] !== 1 && s[1] !== 2) return null;
    if (typeof s[2] !== 'number' || typeof s[3] !== 'number') return null;
    if (!Number.isFinite(s[2]) || !Number.isFinite(s[3]) || s[2] < 0 || s[3] < 0) return null;
    return {
      on: s[0] === 1,
      mi: s[1],
      mode: MODES[s[1]],
      left: Math.min(999, Math.floor(s[2])),
      count: Math.min(999, Math.floor(s[3])),
    };
  } catch {
    return null;
  }
}

function syncRemote(state, parsed) {
  if (!parsed || !state || state.inGame !== true) return;
  const ron = parsed.on && parsed.mode !== 'off';
  const rmode = parsed.mode === 'replace' ? 'replace' : 'compose';
  const rsig = cfgSig({ on: ron, mode: rmode });
  if (UI.pendingSig) {
    if (rsig === UI.pendingSig) {
      UI.pendingSig = '';
      UI.remoteSig = rsig;
      return;
    }
    if (rsig === UI.remoteSig) return;
    UI.pendingSig = '';
  }
  UI.remoteSig = rsig;
  if (rsig === cfgSig(cfg)) return;
  cfg = { on: ron, mode: rmode };
  persistCfg();
  applyCfgToDom();
  applyDataset();
  dispatchCfg();
}

export function onSnapshot(state, f) {
  lastState = state || null;
  try {
    const snapT = state && state.snap ? state.snap.t : undefined;
    let backwards = false;
    if (typeof snapT === 'number' && Number.isFinite(snapT)) {
      if (UI.lastT !== null && snapT < UI.lastT) backwards = true;
      UI.lastT = snapT;
    }
    if (state && typeof state.now === 'number' && Number.isFinite(state.now)) UI.now = state.now;
    const hasF = f && typeof f === 'object' && ID in f;
    const fragObj = hasF ? f : state && state.f && typeof state.f === 'object' && ID in state.f ? state.f : null;
    const parsed = fragObj ? parseFragment(fragObj) : null;
    syncRemote(state, parsed);
    if (parsed) {
      UI.has = !backwards;
      UI.on = parsed.on;
      UI.mode = parsed.mode;
      UI.left = backwards ? 0 : parsed.left;
      UI.count = backwards ? 0 : parsed.count;
    } else {
      UI.has = false;
      UI.on = cfg.on;
      UI.mode = cfg.mode;
      UI.left = 0;
      UI.count = 0;
    }
  } catch {}
}

function paint(ctx, method, args) {
  try {
    const fn = ctx && ctx[method];
    if (typeof fn === 'function') fn.apply(ctx, args);
  } catch {}
}

function setProp(ctx, key, value) {
  try {
    ctx[key] = value;
  } catch {}
}

export function drawHud(ctx, state) {
  if (!ctx || typeof ctx !== 'object') return;
  if (!state || typeof state !== 'object' || !state.me) return;
  if (state.menu === true || state.replay === true) return;
  if (state.settings && state.settings.motion === true) return;
  if (!UI.has || !(UI.left > 0)) return;
  const W = typeof state.W === 'number' && Number.isFinite(state.W) && state.W > 0 ? state.W : 640;
  const H = typeof state.H === 'number' && Number.isFinite(state.H) && state.H > 0 ? state.H : 360;
  const margin = 12;
  const bw = Math.min(72, Math.max(40, Math.floor(W * 0.12)));
  const bh = 14;
  const cx = W / 2;
  const x = Math.max(margin, Math.min(cx - bw / 2, W - margin - bw));
  const y = Math.min(Math.max(margin, 0), Math.max(0, H - margin - bh));
  const frac = Math.max(0, Math.min(1, UI.left / 999));
  setProp(ctx, 'fillStyle', COLORS.ink);
  paint(ctx, 'fillRect', [x - 1, y - 1, bw + 2, bh + 2]);
  setProp(ctx, 'fillStyle', COLORS.track);
  paint(ctx, 'fillRect', [x, y, bw, bh]);
  setProp(ctx, 'fillStyle', COLORS.gold);
  paint(ctx, 'fillRect', [x, y, Math.max(2, Math.floor((bw - 4) * frac)), bh]);
  let label = 'STOP';
  try {
    if (typeof ctx.measureText === 'function') {
      while (label.length > 1) {
        const m = ctx.measureText(label);
        if (!m || !(m.width > bw - 6)) break;
        label = label.slice(0, -1);
      }
    }
  } catch {}
  setProp(ctx, 'font', '8px monospace');
  setProp(ctx, 'textAlign', 'center');
  setProp(ctx, 'textBaseline', 'middle');
  setProp(ctx, 'fillStyle', COLORS.paper);
  paint(ctx, 'fillText', [label, x + bw / 2, y + bh / 2]);
}

export function panel(state) {
  ensureDom();
  lastState = state || null;
  if (state && state.inGame === true) {
    try {
      const fragObj = state.f && typeof state.f === 'object' && ID in state.f ? state.f : null;
      const parsed = fragObj ? parseFragment(fragObj) : null;
      if (parsed) syncRemote(state, parsed);
    } catch {}
  }
  if (typeof document === 'undefined' || !state) return null;
  try {
    const rootId = 'feat-' + ID;
    let root = typeof document.getElementById === 'function' ? document.getElementById(rootId) : null;
    const hud = typeof document.getElementById === 'function' ? document.getElementById('hud') : null;
    if (!root) {
      if (!hud) return null;
      root = make('div');
      if (!root) return null;
      root.id = rootId;
      root.style.color = COLORS.ink;
      root.style.background = COLORS.sunken;
      root.style.border = `1px solid ${COLORS.trim}`;
      root.style.borderRadius = '4px';
      root.style.padding = '2px 4px';
      root.style.font = '8px monospace';
      root.style.display = 'inline-block';
      hud.appendChild(root);
    }
    const overlay = !!(UI.has && UI.left > 0 && UI.on);
    root.textContent = 'STOP ' + UI.mode + ' ' + UI.left + ' ' + UI.count;
    if (overlay) {
      if (typeof root.setAttribute === 'function') root.setAttribute('data-feat-overlay', '1');
      else if (root.dataset) root.dataset.featOverlay = '1';
    } else if (typeof root.removeAttribute === 'function') root.removeAttribute('data-feat-overlay');
    root.hidden = !overlay;
    return root;
  } catch {
    return null;
  }
}

const mod = { id: ID, on: true, onSnapshot, drawHud, panel };
export default mod;
