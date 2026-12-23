// Client-only keycap labels for the current input device; read-only feature, no actions are sent.
import { CSS_VARS } from '../tokens.js';

const INK = CSS_VARS['--pk-ink'] || '#2b2338';
const PAPER = CSS_VARS['--pk-paper'] || '#fbf6e4';

// action, keyboard, gamepad, touch
export const KEYCAP_ROWS = Object.freeze(
  [
    ['move', 'WASD/Arrows', 'LS', 'Stick'],
    ['aim', 'Mouse', 'RS', 'Tap'],
    ['slot1..4', '1-4', 'X/Y/A/B', 'Move btns'],
    ['dodge', 'Q', 'RB', 'DODGE'],
    ['catch', 'C', 'LB', 'CATCH'],
    ['swap', 'Tab', 'View', 'SWAP'],
    ['challenge', 'G', 'Y', 'G'],
    ['pause', 'Esc', 'Start', 'OPTIONS'],
  ].map(row => Object.freeze(row)),
);

function normalizeDevice(v) {
  if (typeof v !== 'string') return '';
  const s = v.trim().toLowerCase();
  if (s === 'gamepad' || s === 'controller' || s === 'pad') return 'gamepad';
  if (s === 'touch' || s === 'mobile') return 'touch';
  if (s === 'keyboard' || s === 'mouse' || s === 'kb') return 'keyboard';
  return '';
}

function labelOf(device) {
  return device === 'gamepad' ? 'Controller' : device === 'touch' ? 'Touch' : 'Keyboard';
}

function navGamepad() {
  try {
    if (typeof navigator === 'undefined' || !navigator || typeof navigator.getGamepads !== 'function') return false;
    const pads = navigator.getGamepads();
    if (!pads || typeof pads.length !== 'number') return false;
    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i];
      if (pad && pad.connected !== false) return true;
    }
  } catch {}
  return false;
}

function navTouch() {
  try {
    if (typeof navigator !== 'undefined' && navigator && Number(navigator.maxTouchPoints) > 0) return true;
  } catch {}
  return false;
}

export function detectDevice(state) {
  const s = state && typeof state === 'object' ? state : null;
  if (s) {
    const explicit = normalizeDevice(s.inputDevice);
    if (explicit) return explicit;
    if (s.gamepadConnected) return 'gamepad';
    if (s.gamepadConnected === false) return navTouch() ? 'touch' : 'keyboard';
  }
  if (navGamepad()) return 'gamepad';
  if (navTouch()) return 'touch';
  return 'keyboard';
}

export function keycapsFor(device) {
  const d = normalizeDevice(device) || 'keyboard';
  const col = d === 'gamepad' ? 2 : d === 'touch' ? 3 : 1;
  return KEYCAP_ROWS.map(row => [row[0], row[col]]);
}

const ROOT_ID = 'feat-device-keycaps';
let panelDoc = null;
let panelRoot = null;
let panelSig = '';

function docRoot(doc) {
  if (panelDoc !== doc) {
    panelDoc = doc;
    panelRoot = null;
    panelSig = '';
  }
  if (panelRoot && panelRoot.isConnected !== false) return panelRoot;
  let root = null;
  try {
    if (typeof doc.getElementById === 'function') root = doc.getElementById(ROOT_ID);
  } catch {}
  if (!root) {
    let hud = null;
    try {
      if (typeof doc.getElementById === 'function') hud = doc.getElementById('hud');
    } catch {}
    if (!hud || typeof hud.appendChild !== 'function' || typeof doc.createElement !== 'function') return null;
    try {
      root = doc.createElement('div');
      root.id = ROOT_ID;
      root.className = 'feat-panel feat-device-keycaps';
      hud.appendChild(root);
    } catch {
      return null;
    }
  }
  panelRoot = root;
  return root;
}

function panel(state) {
  if (typeof document === 'undefined' || !document) return null;
  const doc = document;
  const device = detectDevice(state);
  const rows = keycapsFor(device);
  const sig = `${device}:${rows.map(r => `${r[0]}=${r[1]}`).join('|')}`;
  const root = docRoot(doc);
  if (!root) return null;
  if (panelRoot === root && panelSig === sig) return root;

  try {
    while (typeof root.removeChild === 'function' && root.firstChild) root.removeChild(root.firstChild);
    if (Array.isArray(root.children)) root.children.length = 0;
  } catch {}
  try {
    root.textContent = '';
    if (!root.dataset) root.dataset = {};
    root.dataset.device = device;
  } catch {}

  if (typeof doc.createElement === 'function' && typeof root.appendChild === 'function') {
    const title = doc.createElement('div');
    title.className = 'feat-kc-title';
    title.textContent = `Device Keycaps - ${labelOf(device)}`;
    root.appendChild(title);
    for (const [action, cap] of rows) {
      const row = doc.createElement('div');
      row.className = 'feat-kc-row';
      row.textContent = `${action}: ${cap}`;
      if (!row.dataset) row.dataset = {};
      row.dataset.action = action;
      row.dataset.device = device;
      root.appendChild(row);
    }
  }
  panelSig = sig;
  return root;
}

function drawHud(ctx, state) {
  if (!ctx || typeof ctx.fillText !== 'function' || !state || !state.me) return;
  if (state.menu || state.replay || state.attract || state.attractMode) return;
  const device = detectDevice(state);
  const rows = keycapsFor(device);
  const cap = name => {
    const hit = rows.find(r => r[0] === name);
    return hit ? hit[1] : '';
  };
  const text = `${labelOf(device)}: ${cap('move')} move  ${cap('dodge')} dodge  ${cap('catch')} catch`;
  const x = 12;
  const height = Number(ctx.canvas && ctx.canvas.height);
  const y = Number.isFinite(height) && height > 20 ? height - 12 : 18;
  const measured = typeof ctx.measureText === 'function' ? Number(ctx.measureText(text)?.width) : 0;
  const w = Number.isFinite(measured) && measured > 0 ? measured : text.length * 6;
  const canSave = typeof ctx.save === 'function';
  try {
    if (canSave) ctx.save();
  } catch {}
  try {
    if (typeof ctx.fillRect === 'function') {
      ctx.fillStyle = INK;
      ctx.fillRect(x - 6, y - 14, w + 12, 18);
    }
    ctx.fillStyle = PAPER;
    ctx.font = '10px monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(text, x, y);
  } finally {
    if (canSave) {
      try {
        ctx.restore();
      } catch {}
    }
  }
}

function onSnapshot() {}

export default { id: 'device-keycaps', on: true, onSnapshot, drawHud, panel };
