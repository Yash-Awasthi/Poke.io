// Club emblems keys and DOM panel: club page cards, weekly progress and action buttons.
import { CLUBS } from '/shared/clubs.js';
import { COLORS } from '../../../tokens.js';
import { UI, WEEKLY_LABEL, clubRow, memberNames, progressBarText } from './state.js';

export const keys = {
  Equal(state, ev) {
    if (!state?.send || !state?.me || state.me.dead) return false;
    if (ev?.shiftKey) {
      state.send({ f: 'club-emblems', op: 'inspect' });
      return true;
    }
    state.send({ f: 'club-emblems', op: 'claim' });
    return true;
  },
};

function makeButton(label, ariaLabel) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.setAttribute('aria-label', ariaLabel);
  button.style.background = COLORS.surface || COLORS.paper;
  button.style.color = COLORS.ink;
  button.style.border = '1px solid ' + COLORS.trim;
  button.style.padding = '2px 6px';
  button.style.marginLeft = '4px';
  button.style.cursor = 'pointer';
  return button;
}

function buildPanel() {
  if (UI.built) return;
  const host = document.getElementById('hud') || document.body;
  if (!host) return;
  const el = document.createElement('div');
  el.id = 'feat-club-emblems';
  el.setAttribute('aria-live', 'polite');
  el.style.color = COLORS.ink;
  el.style.background = COLORS.paper;
  el.style.border = '2px solid ' + COLORS.trim;
  el.style.padding = '6px 8px';
  el.style.font = '12px sans-serif';
  el.style.borderRadius = '4px';
  el.style.maxWidth = '320px';
  const title = document.createElement('div');
  title.style.fontWeight = 'bold';
  el.appendChild(title);
  const cards = [];
  for (let i = 0; i < CLUBS.length && i < 4; i++) {
    const block = document.createElement('div');
    const name = document.createElement('div');
    name.style.fontWeight = 'bold';
    const motto = document.createElement('div');
    motto.style.color = COLORS.muted;
    const week = document.createElement('div');
    const prog = document.createElement('div');
    prog.style.fontFamily = 'monospace';
    const mem = document.createElement('div');
    mem.style.color = COLORS.muted;
    const join = makeButton('Join', 'Join ' + CLUBS[i].n);
    join.addEventListener('click', () => {
      const st = UI.lastState;
      if (st?.send) st.send({ f: 'club-emblems', op: 'join', club: CLUBS[i].id });
    });
    block.appendChild(name);
    block.appendChild(motto);
    block.appendChild(week);
    block.appendChild(prog);
    block.appendChild(mem);
    block.appendChild(join);
    el.appendChild(block);
    cards.push({ name, motto, week, prog, mem, join });
    UI.buttons.push(join);
  }
  const footer = document.createElement('div');
  footer.style.marginTop = '6px';
  const leave = makeButton('Leave', 'Leave club');
  leave.addEventListener('click', () => {
    const st = UI.lastState;
    if (st?.send) st.send({ f: 'club-emblems', op: 'leave' });
  });
  const claim = makeButton('Claim', 'Claim weekly club reward');
  claim.addEventListener('click', () => {
    const st = UI.lastState;
    if (st?.send) st.send({ f: 'club-emblems', op: 'claim' });
  });
  footer.appendChild(leave);
  footer.appendChild(claim);
  el.appendChild(footer);
  UI.buttons.push(leave, claim);
  host.appendChild(el);
  UI.el = el;
  UI.dom = { title, cards, leave, claim };
  UI.built = true;
}

export function panel(state) {
  UI.lastState = state;
  if (typeof document === 'undefined') return;
  if (!UI.built) buildPanel();
  if (!UI.dom) return;
  const st = state || {};
  const me = st.me || null;
  const cardData = [];
  for (let i = 0; i < CLUBS.length && i < 4; i++) {
    const row = clubRow(i);
    const have = row[1];
    const need = row[2];
    const members = row[3];
    const done = row[4] ? 1 : 0;
    const names = memberNames(st, i);
    const joinDisabled = UI.own === i || !me;
    const joinText = UI.own === i ? 'Current' : 'Join';
    const weekText = WEEKLY_LABEL[i] + ' ' + have + '/' + need + (done ? ' ✓' : '');
    const progText = progressBarText(have, need);
    const memText = members + ' members' + (names.length ? ': ' + names.join(', ') : '');
    cardData.push([CLUBS[i].n, CLUBS[i].motto, weekText, progText, memText, joinDisabled, joinText]);
  }
  const ownRow = UI.own >= 0 ? clubRow(UI.own) : null;
  const ownDone = !!(ownRow && ownRow[4]);
  const leaveDisabled = UI.own < 0 || !me;
  const claimDisabled = !(UI.own >= 0 && ownDone && (UI.mask & (1 << UI.own)) === 0) || !me;
  const titleText = me ? `LAN Club page — week ${UI.wk + 1}` : 'Club emblems: spectating';
  const signature = JSON.stringify([titleText, cardData, leaveDisabled, claimDisabled]);
  if (signature === UI.html) return;
  UI.html = signature;
  const dom = UI.dom;
  dom.title.textContent = titleText;
  for (let i = 0; i < dom.cards.length; i++) {
    const card = dom.cards[i];
    const data = cardData[i];
    card.name.textContent = data[0];
    card.motto.textContent = data[1];
    card.week.textContent = data[2];
    card.prog.textContent = data[3];
    card.mem.textContent = data[4];
    card.join.disabled = data[5];
    card.join.textContent = data[6];
  }
  dom.leave.disabled = leaveDisabled;
  dom.claim.disabled = claimDisabled;
}
