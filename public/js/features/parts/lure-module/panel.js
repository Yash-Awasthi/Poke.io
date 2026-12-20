// Lure module panel: DOM panel, light/inspect sends and Backslash key handling.
import { COLORS } from '../../../tokens.js';
import { ID, KIND_IDS, KIND_NAMES, UI, num, rowCharges } from './state.js';

function buttonStyle() {
  return {
    background: COLORS.surface || COLORS.paper,
    color: COLORS.ink,
    border: `1px solid ${COLORS.trim}`,
    padding: '2px 6px',
    margin: '2px 3px 0 0',
    cursor: 'pointer',
  };
}

function sendLight(kind, kindIdx) {
  const st = UI.lastState;
  if (kindIdx != null) UI.selected = ((kindIdx % 4) + 4) % 4;
  if (!st || typeof st.send !== 'function' || !st.me || st.me.dead) return;
  st.send({ f: ID, op: 'light', kind });
}

function sendInspect() {
  const st = UI.lastState;
  if (!st || typeof st.send !== 'function' || !st.me) return;
  st.send({ f: ID, op: 'inspect' });
}

function buildPanel() {
  const doc = document;
  const host = doc.getElementById('hud') || doc.body;
  if (!host) return false;
  let el = UI.el;
  if (!el || !el.isConnected) {
    el = doc.createElement('div');
    el.id = 'feat-lure-module';
    el.setAttribute('aria-live', 'polite');
    Object.assign(el.style, {
      color: COLORS.ink,
      background: COLORS.paper,
      border: `2px solid ${COLORS.trim}`,
      padding: '6px 8px',
      font: '12px sans-serif',
      borderRadius: '4px',
      maxWidth: '300px',
    });

    const title = doc.createElement('div');
    title.style.fontWeight = 'bold';
    title.style.marginBottom = '2px';
    el.appendChild(title);

    const status = doc.createElement('div');
    status.style.whiteSpace = 'pre-line';
    el.appendChild(status);

    const row = doc.createElement('div');
    const buttons = [];
    for (let i = 0; i < KIND_IDS.length; i++) {
      const b = doc.createElement('button');
      b.type = 'button';
      b.setAttribute('aria-label', 'Light ' + KIND_NAMES[i]);
      b.dataset.kind = String(i);
      b.textContent = KIND_NAMES[i];
      Object.assign(b.style, buttonStyle());
      b.addEventListener('click', () => sendLight(KIND_IDS[i], i));
      row.appendChild(b);
      buttons.push(b);
    }
    const check = doc.createElement('button');
    check.type = 'button';
    check.setAttribute('aria-label', 'Check lure status');
    check.textContent = 'Check';
    Object.assign(check.style, buttonStyle());
    check.addEventListener('click', () => sendInspect());
    row.appendChild(check);
    el.appendChild(row);

    UI.el = el;
    UI.dom = { title, status, buttons, check };
    UI.built = true;
    UI.lastHtml = '';
    host.appendChild(el);
  }
  return true;
}

function panelTexts(state) {
  const selected = ((UI.selected % 4) + 4) % 4;
  const spectating = !state?.me;
  const title = spectating ? 'Lure module: spectating' : `Lure module — \\ light ${KIND_IDS[selected]} (Shift+\\ cycles)`;

  const row = UI.row;
  let status;
  if (row) {
    const kindIdx = num(row[1], -1);
    const tLeft = Math.max(0, Math.round(num(row[2], 0)));
    const charges = rowCharges(row);
    const spawned = Math.max(0, Math.round(num(row[4], 0)));
    const head = `Charges ${charges}/3\n`;
    if (kindIdx >= 0) {
      status = head + `${KIND_NAMES[kindIdx & 3]} burning · ${tLeft}s left · ${spawned} drawn`;
    } else {
      status = head + 'No lure burning · press \\ or a button';
    }
  } else {
    status = 'Charges 1/3\nNo lure burning';
  }
  return { title, status, spectating };
}

export const keys = {
  Backslash(state, ev) {
    if (!state?.send || !state?.me || state.me.dead) return false;
    if (ev?.shiftKey) {
      UI.selected = (UI.selected + 1) % 4;
      return true;
    }
    UI.lastState = state;
    state.send({ f: ID, op: 'light', kind: KIND_IDS[UI.selected] });
    return true;
  },
};

export function panel(state) {
  if (typeof document === 'undefined') return;
  const st = state || {};
  UI.lastState = st;
  if (!buildPanel()) return;
  const dom = UI.dom;
  if (!dom) return;

  const texts = panelTexts(st);
  const sig = texts.title + '\n' + texts.status;
  if (sig !== UI.lastHtml) {
    UI.lastHtml = sig;
    dom.title.textContent = texts.title;
    dom.status.textContent = texts.status;
  }

  const row = UI.row;
  const burning = row != null && num(row[1], -1) >= 0;
  const charges = row ? rowCharges(row) : 1;
  const disableLight = !!texts.spectating || burning || charges < 1;
  for (const b of dom.buttons) {
    if (b.disabled !== disableLight) b.disabled = disableLight;
  }
  const disableCheck = !!texts.spectating;
  if (dom.check.disabled !== disableCheck) dom.check.disabled = disableCheck;
}
