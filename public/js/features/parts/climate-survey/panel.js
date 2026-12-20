// Climate survey DOM panel: region rows, inspect button and memoized updates.
import { CLIMATES, CLIMATE_BY_ID, climateSurveyFor, CLIMATE_CODEX_RULE } from '/shared/climates.js';
import { REGIONS } from '/shared/regions.js';
import { COLORS } from '../../../tokens.js';
import { ID, TITLE, IDLE, NONE, HINT, DONE, CSS_TEXT, UI, popcount, climateColor, climateBit, regionIndex, regionName, canInspect } from './state.js';

function el(doc, tag, cls, text) {
  const node = doc.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function ensureDom() {
  if (typeof document === 'undefined') return null;
  const doc = document;
  if (UI.dom && UI.dom.root && UI.dom.root.isConnected) return UI.dom;
  const old = doc.getElementById(ID);
  if (old && old.remove) old.remove();
  if (!doc.getElementById('feat-climate-survey-css')) {
    const style = doc.createElement('style');
    style.id = 'feat-climate-survey-css';
    style.textContent = CSS_TEXT;
    const head = doc.head || doc.documentElement;
    if (head) head.appendChild(style);
  }
  const host = doc.getElementById('hud') || doc.body;
  if (!host) return null;
  const root = doc.createElement('div');
  root.id = 'feat-climate-survey';
  root.setAttribute('aria-live', 'polite');
  const head = el(doc, 'div', 'cs-head');
  const title = el(doc, 'span', 'cs-title', TITLE);
  const toggle = el(doc, 'button', 'cs-toggle', 'Hide');
  toggle.type = 'button';
  head.appendChild(title);
  head.appendChild(toggle);
  root.appendChild(head);
  const body = el(doc, 'div', 'cs-body');
  const season = el(doc, 'p', 'cs-line', '');
  const current = el(doc, 'p', 'cs-line', '');
  const stats = el(doc, 'p', 'cs-line', '');
  const list = el(doc, 'ul', 'cs-list');
  const status = el(doc, 'p', 'cs-line', '');
  const none = el(doc, 'p', 'cs-line', NONE);
  const idle = el(doc, 'p', 'cs-line', IDLE);
  const hint = el(doc, 'p', 'cs-rule', HINT);
  const rule = el(doc, 'p', 'cs-rule', CLIMATE_CODEX_RULE);
  const btn = el(doc, 'button', 'btn small', 'Inspect');
  btn.type = 'button';
  btn.id = 'feat-climate-inspect';
  for (const node of [season, current, stats, list, status, none, idle, hint, rule, btn]) body.appendChild(node);
  root.appendChild(body);
  toggle.addEventListener('click', () => {
    UI.open = !UI.open;
    if (UI.dom) UI.dom.sig = '';
  });
  btn.addEventListener('click', () => {
    const st = UI.lastState;
    if (!canInspect(st)) return;
    st.send({ f: ID, op: 'inspect' });
  });
  host.appendChild(root);
  UI.dom = { root, toggle, body, season, current, stats, list, status, none, idle, hint, rule, btn, sig: '' };
  return UI.dom;
}

export function panel(state) {
  if (state && typeof state === 'object') UI.lastState = state;
  const st = UI.lastState;
  const dom = ensureDom();
  if (!dom) return;
  dom.toggle.textContent = UI.open ? 'Hide' : 'Show';
  dom.body.hidden = !UI.open;
  const my = UI.my;
  const region = regionIndex(st, my);
  const rname = regionName(region);
  const survey = climateSurveyFor(region);
  const rows = survey && Array.isArray(survey.climates) && survey.climates.length ? survey.climates : CLIMATES;
  const inspectOn = canInspect(st) ? 1 : 0;
  const mySig = my ? [my.cmask, my.seasons, my.regionsDone, my.region, my.rmask, my.ci, my.have, my.need].join(',') : '-';
  const sig = [
    UI.open ? 1 : 0,
    UI.seasonName,
    UI.has ? 1 : 0,
    mySig,
    region,
    st && st.id != null ? st.id : '',
    st && st.me ? st.me.climate || '' : '',
    st && st.me ? (st.me.region ?? '') : '',
    st && st.me && st.me.dead ? 1 : 0,
    inspectOn,
  ].join('|');
  if (sig === dom.sig) return;
  dom.sig = sig;
  dom.season.textContent = `Season: ${UI.seasonName}`;
  dom.hint.textContent = HINT;
  dom.rule.textContent = CLIMATE_CODEX_RULE;
  if (my) {
    dom.current.hidden = false;
    dom.stats.hidden = false;
    dom.status.hidden = false;
    dom.list.hidden = false;
    dom.none.hidden = true;
    dom.idle.hidden = true;
    const climateId = st && st.me ? st.me.climate : '';
    dom.current.textContent = `Current: ${(CLIMATE_BY_ID[climateId] && CLIMATE_BY_ID[climateId].n) || climateId || '-'} - ${rname}`;
    dom.stats.textContent = `Regions surveyed: ${my.regionsDone}/${REGIONS.length} - Climates seen: ${popcount(my.cmask)}/${CLIMATES.length} - Seasons seen: ${my.seasons}/4`;
    while (dom.list.firstChild) dom.list.removeChild(dom.list.firstChild);
    const doc = dom.root.ownerDocument || document;
    for (const c of rows) {
      const seen = !!(my.rmask & climateBit(c.id));
      const li = el(doc, 'li', 'cs-row');
      const dot = el(doc, 'span', 'dot');
      const col = seen ? climateColor(c.id) : COLORS.muted;
      dot.style.background = col;
      dot.style.borderColor = col;
      li.appendChild(dot);
      li.appendChild(el(doc, 'span', 'cs-label', `${c.n} ${seen ? 'seen' : 'not seen'}`));
      dom.list.appendChild(li);
    }
    dom.status.textContent = my.need > 0 && my.have >= my.need ? DONE : `${my.have}/${my.need} climates recorded`;
  } else {
    dom.current.hidden = true;
    dom.stats.hidden = true;
    dom.status.hidden = true;
    dom.list.hidden = true;
    dom.none.hidden = false;
    dom.idle.hidden = false;
    dom.none.textContent = NONE;
    dom.idle.textContent = IDLE;
    while (dom.list.firstChild) dom.list.removeChild(dom.list.firstChild);
  }
  dom.btn.disabled = !inspectOn;
}
