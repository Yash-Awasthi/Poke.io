// Seasonal bounty DOM panel: season target, pips, climate line and accept/inspect actions.
import { CLIMATES, CLIMATE_BY_ID } from '/shared/climates.js';
import { ID, TITLE, IDLE, NONE, HINT, NEED, CSS, UI, clamp, maybeSync, getDom, setDom } from './state.js';

function mk(doc, tag, cls, text) {
  const el = doc.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}
function btn(doc, id, text) {
  const b = mk(doc, 'button', 'btn small', text);
  b.type = 'button';
  b.id = id;
  return b;
}

function ensureDom() {
  const existing = getDom();
  if (existing) return existing;
  if (typeof document === 'undefined') return null;
  const doc = document;
  if (typeof doc.createElement !== 'function') return null;
  const parent = (typeof doc.getElementById === 'function' ? doc.getElementById('hud') : null) || doc.body;
  if (!parent) return null;
  if (typeof doc.getElementById === 'function' && doc.getElementById('feat-seasonal-bounty')) return null;

  if (typeof doc.getElementById !== 'function' || !doc.getElementById('feat-seasonal-bounty-css')) {
    const style = mk(doc, 'style');
    style.id = 'feat-seasonal-bounty-css';
    style.textContent = CSS;
    const head = doc.head || doc.documentElement;
    if (head && typeof head.appendChild === 'function') head.appendChild(style);
  }
  const root = mk(doc, 'div', 'sb-root');
  root.id = 'feat-seasonal-bounty';
  if (typeof root.setAttribute === 'function') root.setAttribute('aria-live', 'polite');
  const head = mk(doc, 'div', 'sb-head');
  head.appendChild(mk(doc, 'span', 'sb-title', TITLE));
  const toggle = btn(doc, 'feat-bounty-toggle', 'Hide');
  head.appendChild(toggle);

  const body = mk(doc, 'div', 'sb-body');
  const season = mk(doc, 'div', 'sb-row'),
    target = mk(doc, 'div', 'sb-row'),
    status = mk(doc, 'div', 'sb-row');
  const pips = mk(doc, 'div', 'sb-pips');
  const pipEls = [];
  for (let i = 0; i < NEED; i++) {
    const pip = mk(doc, 'span', 'sb-pip');
    pipEls.push(pip);
    pips.appendChild(pip);
  }
  const climate = mk(doc, 'div', 'sb-row'),
    idle = mk(doc, 'div', 'sb-row sb-hint');
  const rule = mk(doc, 'div', 'sb-row sb-hint'),
    empty = mk(doc, 'div', 'sb-row');
  const actions = mk(doc, 'div', 'sb-actions');
  const accept = btn(doc, 'feat-bounty-accept', 'Accept bounty');
  const inspect = btn(doc, 'feat-bounty-inspect', 'Inspect');
  actions.appendChild(accept);
  actions.appendChild(inspect);
  [season, target, status, pips, climate, idle, rule, empty, actions].forEach(el => body.appendChild(el));
  root.appendChild(head);
  root.appendChild(body);
  parent.appendChild(root);

  if (typeof toggle.addEventListener === 'function') {
    toggle.addEventListener('click', () => {
      UI.open = !UI.open;
      UI.lastSig = null;
      updateDom(UI.lastState);
    });
  }
  const bindSend = (button, op) => {
    if (typeof button.addEventListener !== 'function') return;
    button.addEventListener('click', () => {
      if (button.disabled) return;
      const st = UI.lastState;
      if (st && typeof st.send === 'function') st.send({ f: ID, op });
    });
  };
  bindSend(accept, 'accept');
  bindSend(inspect, 'inspect');
  const built = { root, toggle, body, season, target, status, pips, pipEls, climate, idle, rule, empty, accept, inspect };
  setDom(built);
  return built;
}

function updateDom(state) {
  const dom = getDom();
  if (!dom) return;
  const st = state && typeof state === 'object' ? state : null;
  const me = st && st.me ? st.me : null;
  const hasSend = !!(st && typeof st.send === 'function');
  const hasMe = !!me;
  const alive = hasMe && !me.dead;
  const hasId = !!(st && st.id != null);
  const br = hasMe && me.mode === 'br';
  const spec = hasMe && (me.mode === 'spec' || me.mode === 'spectate');
  const inspectEnabled = hasSend && hasMe && alive && hasId;
  const myAccepted = !!(UI.my && UI.my.accepted);
  const myDone = !!(UI.my && UI.my.done);
  const acceptDisabled = !UI.has || !hasSend || !hasMe || !alive || !hasId || br || myAccepted || myDone;
  const spectator = !inspectEnabled || br || spec;

  const cid = me && me.climate != null ? String(me.climate) : '';
  const cname = cid && CLIMATE_BY_ID[cid] && CLIMATE_BY_ID[cid].n ? CLIMATE_BY_ID[cid].n : cid || 'unknown climate';
  const targetId = CLIMATES[UI.target.idx] ? CLIMATES[UI.target.idx].id : '';
  const climateText = 'You are in ' + cname + (cid && cid === targetId ? ' (target climate)' : '');
  const mySig = UI.my ? (UI.my.accepted ? '1' : '0') + (UI.my.done ? '1' : '0') + ':' + UI.my.have : 'none';
  const sig = [
    UI.has ? '1' : '0',
    UI.seasonName,
    UI.target.idx,
    UI.target.n,
    UI.target.types.join('/'),
    mySig,
    UI.open ? '1' : '0',
    acceptDisabled ? '1' : '0',
    inspectEnabled ? '1' : '0',
    climateText,
    spectator ? '1' : '0',
  ].join('|');
  if (sig === UI.lastSig) return;
  UI.lastSig = sig;

  dom.toggle.textContent = UI.open ? 'Hide' : 'Show';
  dom.body.hidden = !UI.open;
  if (UI.has) {
    dom.season.hidden = false;
    dom.target.hidden = false;
    dom.status.hidden = false;
    dom.pips.hidden = false;
    dom.climate.hidden = false;
    dom.rule.hidden = false;
    dom.empty.hidden = true;
    dom.empty.textContent = '';
    dom.season.textContent = 'Season: ' + UI.seasonName;
    dom.target.textContent = 'Target: ' + UI.target.n + ' [' + UI.target.types.join('/') + ']';
    let statusText = 'Not accepted';
    if (myDone) statusText = 'Bounty complete this season';
    else if (myAccepted) statusText = 'Active - ' + clamp(UI.my ? UI.my.have : 0, 0, 99) + '/' + NEED + ' qualifying Pokemon';
    dom.status.textContent = statusText;
    const filled = myDone ? NEED : myAccepted ? Math.min(NEED, clamp(UI.my ? UI.my.have : 0, 0, 99)) : 0;
    for (let i = 0; i < dom.pipEls.length; i++) {
      dom.pipEls[i].className = 'sb-pip' + (i < filled ? (myDone ? ' done' : ' on') : '');
    }
    dom.climate.textContent = climateText;
    dom.idle.hidden = !spectator;
    dom.idle.textContent = spectator ? IDLE : '';
    dom.rule.textContent = HINT;
  } else {
    dom.season.hidden = true;
    dom.target.hidden = true;
    dom.status.hidden = true;
    dom.pips.hidden = true;
    dom.climate.hidden = true;
    dom.rule.hidden = true;
    dom.empty.hidden = false;
    dom.empty.textContent = NONE;
    dom.idle.hidden = false;
    dom.idle.textContent = IDLE;
  }
  dom.accept.textContent = myDone ? 'Completed this season' : myAccepted ? 'Bounty active' : 'Accept bounty';
  dom.accept.disabled = acceptDisabled;
  dom.inspect.textContent = 'Inspect';
  dom.inspect.disabled = !inspectEnabled;
}

export function panel(state) {
  try {
    if (state && typeof state === 'object') {
      UI.lastState = state;
      maybeSync(state);
    }
    if (typeof document === 'undefined') return;
    if (!ensureDom()) return;
    updateDom(UI.lastState);
  } catch (e) {
    return;
  }
}
