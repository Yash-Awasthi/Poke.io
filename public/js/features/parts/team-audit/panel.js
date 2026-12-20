import { COLORS } from '../../../tokens.js';
import { UI, STYLE, TITLE, RULE, EMPTY, SPECTATING, MAX_PARTY, PANEL_ID, ID, syncState, tintOf, GRADE_TINT, getCurrent, setCurrent } from './model.js';

export function stylePanel(el) {
  if (!el || !el.style) return;
  el.style.color = COLORS.ink;
  el.style.background = COLORS.paper;
  el.style.border = `1px solid ${COLORS.trim}`;
  el.style.padding = STYLE.padding;
  el.style.fontFamily = STYLE.fontFamily;
  el.style.fontSize = STYLE.fontSize;
  el.style.borderRadius = STYLE.borderRadius;
  el.style.maxWidth = STYLE.maxWidth;
  el.style.whiteSpace = STYLE.whiteSpace;
}

export function hostNode() {
  if (typeof document === 'undefined' || !document) return null;
  const hud = typeof document.getElementById === 'function' ? document.getElementById('hud') : null;
  return hud || document.body || null;
}

export function ensureEl() {
  if (typeof document === 'undefined' || !document) return null;
  if (UI.el && (UI.el.isConnected === false || (UI.el.ownerDocument && UI.el.ownerDocument !== document))) {
    UI.el = null;
    UI.html = '';
  }
  if (!UI.el) {
    let el = typeof document.getElementById === 'function' ? document.getElementById(PANEL_ID) : null;
    if (!el && typeof document.createElement === 'function') {
      el = document.createElement('div');
      if (el) {
        el.id = PANEL_ID;
        const host = hostNode();
        if (host && typeof host.appendChild === 'function') host.appendChild(el);
      }
    }
    if (el) {
      UI.el = el;
      UI.html = '';
      if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
      stylePanel(el);
    }
  }
  UI.built = !!UI.el;
  return UI.el || null;
}

export function appendNode(el, node) {
  if (!node || !el || typeof el.appendChild !== 'function') return;
  el.appendChild(node);
}

export function appendSpan(el, text, color) {
  if (!text) return;
  if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return;
  const span = document.createElement('span');
  if (!span) return;
  span.textContent = text;
  if (color && span.style) {
    span.style.color = color;
    span.style.fontWeight = 'bold';
  }
  appendNode(el, span);
}

export function onAudit() {
  const state = getCurrent();
  if (!state || typeof state.send !== 'function') return;
  state.send({ f: ID, op: 'audit' });
}

export function appendButton(el) {
  if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return;
  const button = document.createElement('button');
  if (!button) return;
  button.type = 'button';
  button.textContent = 'Audit';
  if (typeof button.addEventListener === 'function') button.addEventListener('click', onAudit);
  appendNode(el, button);
}

export function lvlOf(value) {
  return Number.isFinite(value) ? value : 0;
}

export function teamLines(me) {
  if (!me || typeof me !== 'object') return [];
  const lines = [];
  const active = `Lv${lvlOf(me.lvl)} ${me.sp || ''}`.trim();
  lines.push(active);
  const party = Array.isArray(me.party) ? me.party : [];
  const limit = Math.min(party.length, MAX_PARTY);
  for (let i = 0; i < limit; i++) {
    const mon = party[i];
    if (!mon || typeof mon !== 'object') continue;
    const fainted = mon.fainted ? ' (fainted)' : '';
    const line = `Lv${lvlOf(mon.lvl)} ${mon.sp || ''}${fainted}`.trim();
    lines.push(line);
  }
  return lines;
}

export function panelModel(state) {
  const me = state.me || null;
  const row = UI.rows.get(state.id) || null;
  const head = [TITLE, RULE];
  if (!me) head.push(SPECTATING);
  const headText = `${head.join('\n')}\n`;
  let gradeText = '';
  let gradeColor = '';
  const tail = [];
  if (!row) {
    tail.push(EMPTY);
  } else {
    gradeText = `Grade ${row.g}`;
    gradeColor = tintOf(GRADE_TINT[row.g]);
    tail.push(`Partners: ${row.n}`);
    tail.push(`Coverage: ${row.c.join(', ') || 'none'}`);
    tail.push(`Weak to: ${row.w.join(', ') || 'none'}`);
    if (me) {
      const local = teamLines(me);
      for (let i = 0; i < local.length; i++) tail.push(local[i]);
    }
  }
  const tailText = tail.join('\n');
  const joined = `${headText}${me ? 'Audit\n' : ''}${gradeText ? `${gradeText}\n` : ''}${tailText}`;
  return { me, row, headText, gradeText, gradeColor, tailText, joined };
}

export function panel(state) {
  const s = state && typeof state === 'object' ? state : {};
  syncState(s);
  setCurrent(s);
  const el = ensureEl();
  if (!el) return;
  const model = panelModel(s);
  if (UI.html === model.joined) return;
  UI.html = model.joined;
  el.textContent = model.headText;
  if (model.me) {
    appendButton(el);
    appendSpan(el, '\n');
  }
  if (model.gradeText) {
    appendSpan(el, model.gradeText, model.gradeColor);
    appendSpan(el, `\n${model.tailText}`);
  } else {
    appendSpan(el, model.tailText);
  }
}
