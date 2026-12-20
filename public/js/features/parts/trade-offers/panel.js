import { COLORS } from '../../../tokens.js';
import { UI, lastState, setLastState, resetIfNeeded, nearestHuman, incoming, outgoing, newest, rowName, sendMsg } from './model.js';

function keyBracketLeft(state, ev) {
  if (!state || state.id == null || !state.snap) return false;
  const rows = Array.isArray(state.snap.p) ? state.snap.p : [];
  const own = rows.find(r => r && r.id === state.id) || null;
  const near = nearestHuman(state, own);
  if (!near) return false;
  sendMsg(state, { op: 'offer', to: near.id, kind: ev?.shiftKey ? 'mon' : 'item' });
  return true;
}

function keyBracketRight(state) {
  const o = newest(incoming(state));
  if (!o) return false;
  sendMsg(state, { op: 'accept', from: o[1] });
  return true;
}

function keyBackslash(state, ev) {
  if (!state || state.id == null) return false;
  if (ev?.shiftKey) {
    const o = newest(outgoing(state));
    if (!o) return false;
    sendMsg(state, { op: 'cancel' });
    return true;
  }
  const o = newest(incoming(state));
  if (!o) return false;
  sendMsg(state, { op: 'decline', from: o[1] });
  return true;
}

export const keys = { BracketLeft: keyBracketLeft, BracketRight: keyBracketRight, Backslash: keyBackslash };

function stylePanel(el) {
  const s = el.style;
  s.color = COLORS.ink;
  s.background = COLORS.paper;
  s.border = `2px solid ${COLORS.trim}`;
  s.padding = '4px 8px';
  s.font = '12px sans-serif';
  s.borderRadius = '4px';
  s.maxWidth = '280px';
  s.whiteSpace = 'pre-line';
}

function styleButton(btn) {
  const s = btn.style;
  s.color = COLORS.ink;
  s.background = COLORS.paper;
  s.border = `1px solid ${COLORS.trim}`;
  s.borderRadius = '3px';
  s.font = '11px sans-serif';
  s.marginLeft = '6px';
  s.cursor = 'pointer';
}

function makeButton(text, onWire) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = text;
  btn.disabled = true;
  styleButton(btn);
  if (typeof btn.addEventListener === 'function') btn.addEventListener('click', onWire);
  return btn;
}

function ensurePanel() {
  if (typeof document === 'undefined') return false;
  let el = UI.el;
  if (!el || el.isConnected === false) {
    const found = typeof document.getElementById === 'function' ? document.getElementById('feat-trade-offers') : null;
    el = found || el || null;
  }
  if (!el) {
    el = document.createElement('div');
    el.id = 'feat-trade-offers';
    if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
    stylePanel(el);
  }
  UI.el = el;
  if (!UI.span || UI.span.parentNode !== el) {
    const accept = makeButton('Accept', () => {
      const o = newest(incoming(lastState));
      if (o) sendMsg(lastState, { op: 'accept', from: o[1] });
    });
    const decline = makeButton('Decline', () => {
      const o = newest(incoming(lastState));
      if (o) sendMsg(lastState, { op: 'decline', from: o[1] });
    });
    const span = document.createElement('span');
    el.appendChild(span);
    el.appendChild(accept);
    el.appendChild(decline);
    UI.span = span;
    UI.accept = accept;
    UI.decline = decline;
  }
  const host = (typeof document.getElementById === 'function' && document.getElementById('hud')) || document.body || null;
  if (host && el.parentNode !== host) host.appendChild(el);
  return true;
}

export function panel(state) {
  setLastState(state || null);
  if (typeof document === 'undefined') return;
  resetIfNeeded(state);
  if (!ensurePanel()) return;
  const s = state || {};
  const inc = incoming(s);
  const out = outgoing(s);
  let text;
  if (!s.me) {
    text = 'Trade offers: spectating';
  } else {
    const lines = [`Trade history: ${UI.done} confirmed.`];
    for (const o of inc) lines.push(`Incoming: ${rowName(s, o[1])} → ${o[5]} (${o[4]}s)`);
    for (const o of out) lines.push(`Outgoing: ${o[5]} → ${rowName(s, o[2])} (${o[4]}s)`);
    if (!inc.length && !out.length) lines.push('No trade offers. Stand near a trainer: [ item, Shift+[ partner.');
    text = lines.join('\n');
  }
  if (UI.html !== text) {
    if (UI.span) UI.span.textContent = text;
    UI.html = text;
  }
  const dis = !s.me || inc.length === 0;
  if (UI.accept && UI.accept.disabled !== dis) UI.accept.disabled = dis;
  if (UI.decline && UI.decline.disabled !== dis) UI.decline.disabled = dis;
}
