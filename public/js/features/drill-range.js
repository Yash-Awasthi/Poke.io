// Drill Range client panel (P2-E1 #62b): dock step card driven by snap.f['drill-range'].
import { PROMPTS, STEP_LABELS, STEPS } from '../../../shared/features/drill-range.js';

const KEY = 'pk_drill_range_v1';
const ID = 'drill-range';
let root = null;
let ui = null;
let lastSig = '';
let cur = null;
let touchSeen = false;
let pointerBound = false;

function readDone() {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

function writeDone() {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, '1');
  } catch {}
}

function isTouch() {
  try {
    if (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) return true;
  } catch {}
  return touchSeen;
}

function bindPointer() {
  if (pointerBound) return;
  try {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    pointerBound = true;
    window.addEventListener(
      'pointerdown',
      ev => {
        if (ev && (ev.pointerType === 'touch' || ev.pointerType === 'pen')) touchSeen = true;
      },
      { passive: true },
    );
  } catch {}
}

function rowFor(state) {
  try {
    const frag = state?.f?.[ID];
    const p = frag?.p;
    const id = state?.id;
    if (!p || id == null) return null;
    const row = p[String(id)];
    return Array.isArray(row) ? row : null;
  } catch {
    return null;
  }
}

function send(state, op) {
  try {
    if (state && typeof state.send === 'function') state.send({ f: ID, op });
  } catch {}
}

function css(node, prop, value) {
  try {
    if (node && node.style) node.style[prop] = value;
  } catch {}
}

function make(doc, tag, text) {
  const node = doc.createElement(tag);
  if (text != null) node.textContent = text;
  return node;
}

function wire(node, fn) {
  try {
    if (node && typeof node.addEventListener === 'function') node.addEventListener('click', fn);
    else if (node) node.onclick = fn;
  } catch {}
}

function hideRoot() {
  if (root) css(root, 'display', 'none');
  lastSig = 'hidden';
}

function build(state) {
  try {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return null;
    const hud = document.getElementById('hud');
    if (!hud || typeof hud.appendChild !== 'function') return null;
    const doc = document;
    const el = make(doc, 'div');
    el.id = 'feat-drill-range';
    el.className = 'feat-panel';
    if (typeof el.setAttribute === 'function') el.setAttribute('data-feat', ID);
    css(el, 'background', 'var(--pk-surface)');
    css(el, 'color', 'var(--pk-ink)');
    css(el, 'border', '1px solid var(--pk-trim)');
    css(el, 'borderRadius', 'var(--pk-radius-md, 8px)');
    css(el, 'padding', 'var(--pk-space-2, 8px)');
    css(el, 'fontFamily', "'Press Start 2P', 'Courier New', monospace");
    css(el, 'fontSize', '10px');
    css(el, 'boxSizing', 'border-box');

    const head = make(doc, 'div');
    css(head, 'display', 'flex');
    css(head, 'justifyContent', 'space-between');
    css(head, 'alignItems', 'center');
    css(head, 'marginBottom', '6px');
    const title = make(doc, 'span', 'Drill Range');
    css(title, 'color', 'var(--pk-ink)');
    css(title, 'fontWeight', '700');
    const badge = make(doc, 'span', 'Completed');
    css(badge, 'color', 'var(--pk-trim)');
    head.appendChild(title);
    head.appendChild(badge);
    el.appendChild(head);

    const stepsBox = make(doc, 'div');
    const steps = [];
    for (let i = 0; i < STEPS.length; i++) {
      const row = make(doc, 'div', STEP_LABELS[i]);
      css(row, 'padding', '1px 0 1px 5px');
      css(row, 'borderLeft', '3px solid transparent');
      stepsBox.appendChild(row);
      steps.push(row);
    }
    el.appendChild(stepsBox);

    const prompt = make(doc, 'div');
    css(prompt, 'color', 'var(--pk-ink-soft)');
    css(prompt, 'margin', '6px 0');
    el.appendChild(prompt);

    const controls = make(doc, 'div');
    css(controls, 'display', 'flex');
    css(controls, 'gap', '4px');
    const mk = (label, op) => {
      const b = make(doc, 'button', label);
      css(b, 'background', 'var(--pk-paper)');
      css(b, 'color', 'var(--pk-ink)');
      css(b, 'border', '1px solid var(--pk-trim)');
      css(b, 'borderRadius', 'var(--pk-radius-sm, 4px)');
      css(b, 'padding', '3px 6px');
      css(b, 'fontFamily', 'inherit');
      css(b, 'fontSize', 'inherit');
      css(b, 'cursor', 'pointer');
      wire(b, () => send(cur, op));
      controls.appendChild(b);
      return b;
    };
    const startBtn = mk('Start Practice', 'start');
    const skipBtn = mk('Skip', 'skip');
    const stopBtn = mk('Stop', 'stop');
    el.appendChild(controls);

    if (typeof hud.appendChild === 'function') hud.appendChild(el);
    root = el;
    ui = { badge, steps, prompt, startBtn, skipBtn, stopBtn };
    return ui;
  } catch {
    return null;
  }
}

function firstUnset(mask) {
  for (let i = 0; i < STEPS.length; i++) if (!(mask & (1 << i))) return i;
  return STEPS.length;
}

function render(state, hasRun, row, completed, promptText) {
  if (!root || !ui) return;
  css(root, 'display', '');
  const mask = row ? Math.trunc(Number(row[1]) || 0) : 0;
  const step = hasRun ? Math.max(0, Math.min(STEPS.length, firstUnset(mask))) : STEPS.length;
  for (let i = 0; i < ui.steps.length; i++) {
    const node = ui.steps[i];
    const done = !!(mask & (1 << i));
    const current = hasRun && i === step;
    node.textContent = `${done ? '✓' : current ? '▸' : '·'} ${STEP_LABELS[i]}`;
    css(node, 'color', done ? 'var(--pk-muted)' : current ? 'var(--pk-ink)' : 'var(--pk-ink-soft)');
    css(node, 'fontWeight', current ? '700' : '400');
    css(node, 'borderLeft', current ? '3px solid var(--pk-trim)' : '3px solid transparent');
  }
  ui.prompt.textContent = promptText;
  css(ui.badge, 'display', completed ? '' : 'none');
  css(ui.startBtn, 'display', !hasRun && state.inGame !== false ? '' : 'none');
  css(ui.skipBtn, 'display', hasRun ? '' : 'none');
  css(ui.stopBtn, 'display', hasRun ? '' : 'none');
}

export function onSnapshot(state) {
  try {
    if (!state || typeof state !== 'object') return;
    cur = state;
    const row = rowFor(state);
    if (row && Math.trunc(Number(row[2]) || 0) === 1) writeDone();
  } catch {}
}

export function panel(state) {
  try {
    if (!state || typeof state !== 'object') return;
    cur = state;
    bindPointer();
    if (state.menu || state.replay) {
      hideRoot();
      return;
    }
    const row = rowFor(state);
    const doneFlag = !!(row && Math.trunc(Number(row[2]) || 0) === 1);
    if (doneFlag) writeDone();
    const hasRun = !!row && !doneFlag;
    const completed = doneFlag || readDone();
    if (!hasRun && !completed && state.inGame === false) {
      hideRoot();
      return;
    }
    const touch = isTouch();
    let promptText;
    if (hasRun) {
      const mask = Math.trunc(Number(row[1]) || 0);
      const step = Math.max(0, Math.min(STEPS.length - 1, firstUnset(mask)));
      const list = touch ? PROMPTS.touch : PROMPTS.key;
      promptText = list[step] || '';
    } else if (completed) {
      promptText = 'Drill complete. Start again any time.';
    } else {
      promptText = 'Start a practice run against a dummy.';
    }
    const sig = [
      hasRun ? 1 : 0,
      hasRun ? Math.trunc(Number(row[0]) || 0) : -1,
      hasRun ? Math.trunc(Number(row[1]) || 0) : -1,
      completed ? 1 : 0,
      touch ? 1 : 0,
      state.inGame === false ? 0 : 1,
      promptText,
      String(state.id ?? ''),
    ].join('|');
    if (root && root.isConnected === false) {
      root = null;
      ui = null;
      lastSig = '';
    }
    if (sig === lastSig && root) return;
    if (!root) build(state);
    if (!root || !ui) return;
    lastSig = sig;
    render(state, hasRun, row, completed, promptText);
  } catch {}
}

export default { id: ID, on: true, onSnapshot, panel };
