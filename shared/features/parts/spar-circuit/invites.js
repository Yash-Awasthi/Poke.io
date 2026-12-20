// --- invite -------------------------------------------------------------------------------------

import { INVITE_TIME, MAX_PER_PLAYER, MSG, RANGE, STAKES, capInvites, capPending, cdLeft, dist, dropInvites, nameOf, pidOf, pushFeed, pushTxt, ready } from './state.js';

export function doInvite(world, st, me, msg) {
  const to = pidOf(msg.to);
  const q = world.players.get(to);
  if (!q || q === me || q.id === me.id || !ready(world, q)) {
    pushTxt(world, me, MSG.busy());
    return;
  }
  if (!(dist(me, q) <= RANGE)) {
    pushTxt(world, me, MSG.far());
    return;
  }
  const stake = msg.stake === 2 ? 2 : msg.stake === 1 ? 1 : 0;
  if (stake !== 1 && stake !== 2) {
    pushTxt(world, me, MSG.noStake());
    return;
  }
  if (STAKES.indexOf(stake) < 0 || (me.bd ?? 0) < stake || (q.bd ?? 0) < stake) {
    pushTxt(world, me, MSG.noStake());
    return;
  }
  const left = cdLeft(st, world, me.id);
  if (left > 0) {
    pushTxt(world, me, MSG.cool(left));
    return;
  }
  // One live outgoing invite per inviter; replace any previous one (including a self-pair).
  dropInvites(st, r => r.from === me.id);
  st.invites.push({
    from: me.id,
    to: q.id,
    stake,
    t: INVITE_TIME,
    expiresAt: world.time + INVITE_TIME,
  });
  capInvites(st, r => r.from === me.id, MAX_PER_PLAYER);
  capInvites(st, r => r.to === q.id, MAX_PER_PLAYER);
  capPending(st);
  pushTxt(world, me, MSG.inviteSent(nameOf(q), stake));
  pushTxt(world, q, MSG.inviteGot(nameOf(me), stake));
  const mx = Number.isFinite(me.x) ? me.x : 0;
  const my = Number.isFinite(me.y) ? me.y : 0;
  pushFeed(world, MSG.inviteFeed(nameOf(me), nameOf(q), stake), mx, my);
}
