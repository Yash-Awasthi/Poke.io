// @source arena-league.js 284-385
import { CFG, TXT, ready, playerAt, pushTxt, pushFeed, cancel } from './shared.js';
import { resolve } from './bracket.js';

export function openArena(world, st, me, msg) {
  if (!ready(world, me)) {
    pushTxt(world, me, TXT.notNow);
    return;
  }
  if (world.survey || st.cur) {
    pushTxt(world, me, TXT.busy);
    return;
  }
  if ((world.hostCd || 0) > 0) {
    pushTxt(world, me, TXT.cool(world.hostCd));
    return;
  }
  const size = CFG.SIZES.includes(msg.size) ? msg.size : 4;
  const fee = msg.fee === 1 ? 1 : 0;
  if (fee === 1 && !(typeof me.item === 'string' && me.item)) {
    pushTxt(world, me, TXT.noItemOpen);
    return;
  }
  const cur = {
    seq: st.seq++,
    host: me.id,
    size,
    fee,
    reg: 1,
    t: 0,
    lim: CFG.REG_TIME,
    ent: [me.id],
    items: new Map(),
  };
  st.cur = cur;
  if (fee === 1) {
    cur.items.set(me.id, me.item);
    me.item = null;
  }
  pushTxt(world, me, TXT.open(size, fee));
  pushFeed(world, TXT.openFeed(me.name, size), null);
}

export function joinArena(world, st, me) {
  const cur = st.cur;
  if (!cur || cur.reg !== 1) {
    pushTxt(world, me, TXT.closed);
    return;
  }
  if (!ready(world, me)) {
    pushTxt(world, me, TXT.notNow);
    return;
  }
  if (cur.ent.includes(me.id)) {
    pushTxt(world, me, TXT.already);
    return;
  }
  const host = playerAt(world, cur.host);
  const dist = host && Number.isFinite(me.x) && Number.isFinite(me.y) && Number.isFinite(host.x) && Number.isFinite(host.y) ? Math.hypot(me.x - host.x, me.y - host.y) : Infinity;
  if (!(dist <= CFG.RANGE)) {
    pushTxt(world, me, TXT.noTarget);
    return;
  }
  if (cur.fee === 1) {
    if (!(typeof me.item === 'string' && me.item)) {
      pushTxt(world, me, TXT.noItemJoin);
      return;
    }
    cur.items.set(me.id, me.item);
    me.item = null;
  }
  cur.ent.push(me.id);
  pushTxt(world, me, TXT.joined(cur.ent.length, cur.size));
  const at = Number.isFinite(me.x) && Number.isFinite(me.y) ? { x: Math.round(me.x), y: Math.round(me.y) } : null;
  pushFeed(world, TXT.joinedFeed(me.name, cur.ent.length, cur.size), at);
  if (cur.ent.length >= cur.size) resolve(world, st);
}

export function leaveArena(world, st, me) {
  const cur = st.cur;
  if (!cur || !cur.ent.includes(me.id)) {
    pushTxt(world, me, TXT.notReg);
    return;
  }
  if (me.id === cur.host) {
    cancel(world, st, 'host');
    return;
  }
  const i = cur.ent.indexOf(me.id);
  if (i >= 0) cur.ent.splice(i, 1);
  const item = cur.items.get(me.id);
  if (typeof item === 'string' && item) {
    if (typeof world.spawnOrb === 'function') {
      world.spawnOrb(item, Math.round(me.x) + 24, Math.round(me.y));
    }
    cur.items.delete(me.id);
  }
  pushTxt(world, me, TXT.left);
}
