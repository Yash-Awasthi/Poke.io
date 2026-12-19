import { COLORS } from '../tokens.js';

const ID = 'juice-pack';
const KEY = 'juice';
const DEFAULTS = Object.freeze({ hs: true, kb: true, mg: true, lv: true });
const FIELDS = Object.freeze([
  ['hs', 'featJuiceHs', 'Hit-stop on heavy hits'],
  ['kb', 'featJuiceKb', 'Heavy-hit knockback accent'],
  ['mg', 'featJuiceMg', 'Pickup magnet'],
  ['lv', 'featJuiceBurst', 'Level-up burst'],
]);

const UI = { syncedT: Infinity, lastT: null, reset: true, lastSync: '' };
let cfg = readCfg();
let lastState = null;
let dom = null;

function readCfg() {
  const out = { ...DEFAULTS };
  try {
    if (typeof localStorage === 'undefined') return out;
    const raw = localStorage.getItem(KEY);
    if (!raw) return out;
    const saved = JSON.parse(raw);
    if (saved && typeof saved === 'object') {
      for (const [k] of FIELDS) {
        if (typeof saved[k] === 'boolean') out[k] = saved[k];
      }
    }
  } catch {}
  return out;
}

function applyDataset() {
  try {
    if (typeof document === 'undefined' || !document.documentElement) return;
    const data = document.documentElement.dataset;
    if (data) data.juice = cfg.hs || cfg.kb || cfg.mg || cfg.lv ? 'on' : 'off';
  } catch {}
}

function applyCfgToDom() {
  if (!dom || !dom.ctrls) return;
  for (const [k] of FIELDS) {
    const el = dom.ctrls[k];
    if (el) el.checked = !!cfg[k];
  }
}

function readDomCfg() {
  const out = { ...DEFAULTS };
  for (const [k] of FIELDS) {
    const el = dom && dom.ctrls ? dom.ctrls[k] : null;
    out[k] = el ? !!el.checked : !!cfg[k];
  }
  return out;
}

function writeCfg(next) {
  cfg = next;
  const sig = JSON.stringify(cfg);
  UI.lastSync = sig;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, sig);
  } catch {}
  applyDataset();
  try {
    const Ctor = typeof CustomEvent === 'function' ? CustomEvent : typeof window !== 'undefined' ? window.CustomEvent : null;
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof Ctor === 'function') {
      window.dispatchEvent(new Ctor('pk-juice', { detail: cfg }));
    }
  } catch {}
  try {
    if (lastState && typeof lastState.send === 'function') {
      lastState.send({ f: ID, op: 'set', hs: cfg.hs, kb: cfg.kb, mg: cfg.mg, lv: cfg.lv });
    }
  } catch {}
}

function onToggle() {
  writeCfg(readDomCfg());
}

function ensureDom() {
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
    if (typeof document.getElementById === 'function') fs = document.getElementById('feat-juice-options');
    if (!fs) {
      fs = document.createElement('fieldset');
      fs.id = 'feat-juice-options';
      fs.style.border = `1px solid ${COLORS.trim}`;
      fs.style.background = COLORS.sunken;
      fs.style.color = COLORS.ink;
      fs.style.borderRadius = '6px';
      fs.style.padding = '6px 10px';
      fs.style.margin = '8px 0';
      fs.style.display = 'grid';
      fs.style.gap = '2px';

      const legend = document.createElement('legend');
      legend.textContent = 'Juice';
      legend.style.color = COLORS.ink;
      legend.style.fontWeight = '600';
      fs.appendChild(legend);

      for (const [k, id, text] of FIELDS) {
        const label = document.createElement('label');
        label.className = 'chk';
        label.htmlFor = id;
        label.style.background = COLORS.paper;
        label.style.color = COLORS.ink;
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.id = id;
        input.checked = !!cfg[k];
        input.onchange = onToggle;
        label.appendChild(input);
        label.appendChild(document.createTextNode(' ' + text));
        fs.appendChild(label);
      }

      const actions = typeof box.querySelector === 'function' ? box.querySelector('.actions') : null;
      if (actions && actions.parentNode === box) box.insertBefore(fs, actions);
      else box.appendChild(fs);
    }

    const ctrls = {};
    for (const [k, id] of FIELDS) {
      let el = null;
      if (typeof document.getElementById === 'function') el = document.getElementById(id);
      if (!el && typeof fs.querySelector === 'function') el = fs.querySelector('#' + id);
      if (el) {
        ctrls[k] = el;
        el.onchange = onToggle;
      }
    }
    dom = { box, fs, ctrls };
    applyCfgToDom();
  } catch {}
}

function reflectIfVisible() {
  if (!dom || !dom.box) return;
  try {
    if (dom.box.hidden) return;
    const stored = readCfg();
    const sig = JSON.stringify(stored);
    if (sig === UI.lastSync) return;
    cfg = stored;
    UI.lastSync = sig;
    applyCfgToDom();
    applyDataset();
  } catch {}
}

function noteT(state) {
  const snap = state && state.snap;
  if (!snap) return null;
  const t = Number.isFinite(snap.t) ? snap.t : 0;
  if (UI.lastT !== null && t < UI.lastT) {
    UI.syncedT = Infinity;
    UI.reset = true;
  }
  UI.lastT = t;
  return t;
}

export function onSnapshot(state, f) {
  lastState = state || null;
  try {
    noteT(state);
  } catch {}
}

export function panel(state) {
  ensureDom();
  lastState = state || null;
  reflectIfVisible();
  try {
    if (!state || !state.me || !state.snap || typeof state.send !== 'function') return;
    const t = noteT(state);
    if (t === null) return;
    if (UI.reset || t < UI.syncedT) {
      try {
        state.send({ f: ID, op: 'set', hs: cfg.hs, kb: cfg.kb, mg: cfg.mg, lv: cfg.lv });
      } catch {}
      UI.syncedT = t;
      UI.reset = false;
    }
  } catch {}
}

if (typeof document !== 'undefined') {
  try {
    ensureDom();
    applyDataset();
  } catch {}
}

export default { id: ID, on: true, onSnapshot, panel };
