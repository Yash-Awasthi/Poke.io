// --- accept ------------------------------------------------------------------------------------

import { sparWinner } from '../../../social.js';
import { clampBond } from '../../../friendship.js';
import { ACCEPT_SLACK, CD, HIST_MAX, MSG, RANGE, cdLeft, dist, dropInvites, findInvite, heal, nameOf, pidOf, pushFeed, pushTxt, ready, recOf, scoreOf } from './state.js';

export function doAccept(world, st, me, msg) {
  const fromId = pidOf(msg.from);
  const idx = findInvite(st, fromId, me.id);
  if (idx < 0) {
    pushTxt(world, me, MSG.expired());
    return;
  }
  const row = st.invites[idx];
  st.invites = st.invites.filter((_, i) => i !== idx);
  const q = world.players.get(fromId);
  if (!q || !ready(world, q) || !(dist(q, me) <= RANGE + ACCEPT_SLACK)) {
    pushTxt(world, me, MSG.far());
    return;
  }
  const stake = row.stake === 2 ? 2 : 1;
  if ((q.bd ?? 0) < stake || (me.bd ?? 0) < stake) {
    pushTxt(world, me, MSG.noStake());
    return;
  }
  const leftQ = cdLeft(st, world, q.id);
  const leftMe = cdLeft(st, world, me.id);
  if (leftQ > 0 || leftMe > 0) {
    pushTxt(world, me, MSG.cool(Math.max(leftQ, leftMe)));
    return;
  }
  const scoreA = scoreOf(q);
  const scoreB = scoreOf(me);
  const who = sparWinner(world.seed, q.id, me.id, scoreA, scoreB);
  const win = who === 0 ? q : me;
  const lose = who === 0 ? me : q;
  win.bd = clampBond((win.bd ?? 0) + stake);
  lose.bd = clampBond((lose.bd ?? 0) - stake);
  heal(q);
  heal(me);
  st.cds.set(q.id, world.time + CD);
  st.cds.set(me.id, world.time + CD);
  const wr = recOf(st, win.id);
  wr.w = (wr.w || 0) + 1;
  wr.s = (wr.s || 0) + 1;
  const lr = recOf(st, lose.id);
  lr.l = (lr.l || 0) + 1;
  lr.s = 0;
  st.hist.push([win.id, lose.id, stake]);
  while (st.hist.length > HIST_MAX) st.hist.shift();
  st.seq += 1;
  pushTxt(world, win, MSG.win(nameOf(lose), stake));
  pushTxt(world, lose, MSG.lose(nameOf(win), stake));
  const wx = Number.isFinite(win.x) ? win.x : 0;
  const wy = Number.isFinite(win.y) ? win.y : 0;
  pushFeed(world, MSG.feed(nameOf(win), nameOf(lose), stake, wr.w, wr.l), wx, wy);
  if (typeof world.gainBond === 'function') world.gainBond(win, 1);
}

// --- decline / cancel --------------------------------------------------------------------------

export function doDecline(world, st, me, msg) {
  const fromId = pidOf(msg.from);
  const idx = findInvite(st, fromId, me.id);
  if (idx < 0) {
    pushTxt(world, me, MSG.expired());
    return;
  }
  st.invites = st.invites.filter((_, i) => i !== idx);
  const q = world.players.get(fromId);
  if (q) pushTxt(world, q, MSG.declined(nameOf(me)));
  pushTxt(world, me, MSG.declined(q ? nameOf(q) : 'Trainer'));
}

export function doCancel(world, st, me) {
  dropInvites(st, r => r.from === me.id);
}
